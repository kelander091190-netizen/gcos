# 06 — 迁移登记闭环与 Up/Down/Re-Up（R1.3.2）

## 1. 任务要求与回答

任务书要求对 0074 迁移登记闭环给出明确结论。逐条回答如下。

### 1.1 0074 是否进入正式迁移账本？

**否。** 0074 未进入冻结的正式迁移账本，0075 同样未进入。

证据：

- 权威账本控制源 `infrastructure/db/postgres_migration_ledger_control_v2.sql` 的
  `gcos_migration_registry_seed_v2()` 只登记到 `0022_bridge_quote_optional`。
- 权威派生视图 `docs/MIGRATION_EXECUTION_LEDGER_V2.md` 与历史派生视图
  `docs/MIGRATION_EXECUTION_LEDGER.md` 的最高登记编号为 `0042_phase17_buyer_cart_access`。
- 账本核验日志 `verify_migration_ledger.log` 输出 `PASS: 54 migration files verified OK`，
  仅校验已登记文件；0072/0073/0074/0075 不在其中，也不是该 verifier 的校验对象。
- 账本权威状态见 `docs/MIGRATION_LEDGER_AUTHORITY_STATUS.md`：状态为
  `SUCCESSOR_V2_AUTHORITATIVE`，阶段 A 完成、阶段 B（写操作）未授权。

这是 R1.3.1 已确立的既有事实：0073/0074 均以"隔离演练 + 明确标注未登记"方式交付，
本阶段延续同一策略，不擅自修改冻结账本。

### 1.2 当前 runner 是否支持补登记？

**当前 runner 不提供面向 0074/0075 的自动补登记能力，且本轮无权执行写操作。**

- 权威执行器 `scripts/migration_ledger_executor_v2.py` 与
  `scripts/migration_ledger_successor.py` 只能从 successor V2 的 registry seed 读取条目，
  并按其 `expected_sha256` 校验后执行。registry 中没有 0074/0075 条目，执行器不会执行它们。
- 唯一可用的补登记函数是账本控制 SQL 中的
  `gcos_migration_import_legacy_applied_v2()`，但：
  1. 它要求带可审计证据引用；
  2. `MIGRATION_LEDGER_AUTHORITY_STATUS.md` 明确「阶段 B: NOT AUTHORIZED」，
     且兼容边界要求「旧 APPLIED 历史不得静默重写」；
  3. 0074/0075 是新迁移而非旧 APPLIED 历史补录，不属于该函数的适用范围。
- 因此补登记录属于需要创始人单独决策的账本变更（登记 + 重冻结 + 独立复核），
  不在 R1.3.2 授权范围。本轮不修改任何账本控制文件、派生视图或 registry seed。

### 1.3 新迁移执行顺序

按编号与依赖，正式部署时应按以下顺序执行（Up）：

```text
0072_phase38_r1_1_database_quota_reservation      (已存在，R1.1)
0073_phase38_r1_2_security_definer_hardening       (已存在，R1.2/R1.3)
0074_phase38_r1_3_1_merchant_quota_confirm_release (已存在，R1.3.1)
0075_phase38_r1_3_2_trusted_tenant_context         (本轮新增)
```

0075 依赖 0074 的函数签名 `gcos_quota_confirm(CHAR(26), CHAR(26))` 与
`gcos_quota_release(CHAR(26), CHAR(26))`，以及 0072 的
`gcos_quota_release_by_key(CHAR(26), TEXT)`。0075 的 Up 文件开头有显式前置断言：

```sql
IF to_regprocedure('public.gcos_quota_confirm(character,character)') IS NULL
   OR to_regprocedure('public.gcos_quota_release(character,character)') IS NULL THEN
  RAISE EXCEPTION '...';
END IF;
```

若 0074 未先应用，0075 会 fail closed，不会静默降级。

### 1.4 0074 Down 是否恢复不安全状态？

**是。** 0074 Down 把 confirm/release 从 `SECURITY DEFINER` 恢复为 `SECURITY INVOKER`，
并移除固定 `search_path` 与 owner 绑定。该状态是 pre-R1.3.1 的权限状态，商户路径在
缺表级 UPDATE 的前提下会重新出现权限冲突，属于不安全/不可运行状态。

0075 Down 同样恢复不安全状态：它把 0074 的 confirm/release 函数体还原为仅依赖
raw `app.tenant_id` GUC 的脆弱版本，恢复 `gcos_app` 对 `gcos_meter_and_confirm` 的
EXECUTE，并删除 assertion owner、secret 表、verifier 与 gate helper。

因此：

> **0074 Down 之后、或 0075 Down 之后的数据库状态，明确标记为不可用于业务运行。**
> 它们只用于隔离回滚演练与审计证据，不得作为任何生产、预发或验收环境的运行态。

### 1.5 回滚期间如何防止业务继续使用不安全函数？

1. **账本未登记即无自动回滚入口**：0074/0075 不在 runner registry 中，生产 runner
   不会对它们执行自动 DOWN，降低了误回滚概率。
2. **0075 的 fail-closed 语义**：即使在演练中回滚到 0074 状态，只要应用侧仍配置了
   `GCOS_TENANT_ASSERTION_SECRET`，`withTenant()`/`withVerifiedTenant()` 仍会签发
   assertion；但 0074 的旧函数不校验 assertion，此时业务若无额外保护会退回"仅靠 GUC"
   的弱边界。因此演练环境必须与生产网络隔离（本轮使用独立容器 `gcos-r1-3-1-pg16`，
   端口 55436，非生产实例）。
3. **部署顺序保证**：正式部署只按 1.3 的 Up 顺序推进，最终态必须是 0075 Up。
   任何回滚都会使商户配额确认/释放路径进入不可用或不安全状态，须立即停止业务并
   重新执行 0074 Re-Up → 0075 Re-Up 后才允许恢复流量。
4. **权限不回退**：演练证明 0075 最终态下 `gcos_app` 无 `quota_reservation` UPDATE、
   无 HMAC secret SELECT、无 verifier EXECUTE、无 global expire EXECUTE、无
   `gcos_meter_and_confirm` EXECUTE，RLS 仍为 FORCE。回滚才解除这些保护。

### 1.6 正式部署时如何保证最终安全版本？

- 部署清单必须包含 0072→0073→0074→0075 四个 Up 文件按顺序应用，终点为 0075 Up。
- 部署后必须执行权限/状态断言（见 `evidence/pg16_r1_3_2_migration_drill.log` 的
  `AFTER_0075_REUP_FINAL` 状态快照），确认：
  - `gcos_tenant_assert_owner` 为 NOLOGIN / NOSUPERUSER / NOBYPASSRLS；
  - `confirm_prosecdef = true`、`release_prosecdef = true`、owner 为
    `gcos_quota_definer_owner`、固定 `search_path`；
  - `app_update_quota_reservation = false`；
  - `app_read_secret = false`、`app_exec_verifier = false`；
  - `app_exec_global_expire = false`；
  - `quota_reservation` RLS 仍 FORCE；
  - `gcos_app` 无 `gcos_meter_and_confirm` EXECUTE。
- 应用层必须配置 `GCOS_TENANT_ASSERTION_SECRET`（64 位 hex，32 字节），
  且必须与 0075 迁移变量 `tenant_assertion_secret` 一致；否则 `withVerifiedTenant()`
  抛 `TENANT_ASSERTION_SECRET_REQUIRED`，`withTenant()` 不签发 assertion，
  0075 保护函数 fail closed。
- 本轮不执行任何生产迁移、不部署、不修改 main、不改账本。

## 2. 演练记录

### 2.1 环境

- 独立 PG16 容器：`gcos-r1-3-1-pg16`（端口 55436），复用于 R1.3.1/R1.3.2 演练。
- 隔离数据库：`gcos_r1_3_2_pg16_test`（本轮重建）。
- 脚本：`scripts/r1_3_2_pg16_migration_drill.sh`。
- 原始日志：`evidence/pg16_r1_3_2_migration_drill.log`。
- 服务器版本：PostgreSQL 16.x。

### 2.2 步骤与结果

| 步骤 | 文件 | 结果 |
|---|---|---|
| 继承 0072/0073 Up 状态 | 从权威源导出 roles/schema | OK |
| 0074_UP | `0074_...confirm_release.sql` | exit 0 |
| 0075_UP | `0075_...trusted_tenant_context.sql` | exit 0 |
| 0075_DOWN | `0075_...trusted_tenant_context.down.sql` | exit 0 |
| 0074_DOWN | `0074_...confirm_release.down.sql` | exit 0 |
| 0074_REUP | `0074_...confirm_release.sql` | exit 0 |
| 0075_REUP | `0075_...trusted_tenant_context.sql` | exit 0 |

最终标记：`R1_3_2_MIGRATION_DRILL_END status=PASS`。

### 2.3 为什么不跑 0073 Down

与 R1.3.1 相同：0073 Down 会 drop role `gcos_quota_definer_owner`，而 0074/0075 的
函数仍以该 role 为 owner，存在集群级对象依赖，在含 0074 的库里执行 0073 Down 会失败。
本阶段任务范围是 0074/0075 的 Up/Down/Re-Up，不要求也不应重跑 0073 Down；
0073 Up 状态从权威源继承。

## 3. 关键状态快照（摘自带日志）

```text
AFTER_0075_REUP_FINAL:
  verifier_exists=true
  gate_exists=true
  secret_exists=true
  app_read_secret=false
  app_exec_verifier=false
  public_exec_verifier=false
  app_update_quota_reservation=false
  app_exec_global_expire=false
  confirm_prosecdef=true
  release_prosecdef=true
  owner=gcos_quota_definer_owner
  search_path=pg_catalog, public
  rls_forced=true
  app_exec_meter_and_confirm=false
```

## 4. 已知限制

- 0074/0075 未进入正式账本；补登记需创始人单独授权并走账本变更 + 重冻结 + 独立复核。
- 账本阶段 B（写操作）当前未授权，本轮未执行任何账本写操作。
- 部署编排（registry seed 更新、CI 迁移步骤）属于后续部署阶段，不在本轮交付范围。
