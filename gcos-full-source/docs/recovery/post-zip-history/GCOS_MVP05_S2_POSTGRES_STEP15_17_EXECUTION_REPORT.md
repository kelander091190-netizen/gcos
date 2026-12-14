# GCOS MVP-05 S2 PostgreSQL step 15–17 隔离数据库续跑执行报告

- 文件：`GCOS_MVP05_S2_POSTGRES_STEP15_17_EXECUTION_REPORT.md`
- 任务编号：`GCOS-MVP05-S2-POSTGRES-STEP15-17-CONTINUATION-001`
- 授权人：GCOS 创始人
- 授权状态：**APPROVED**
- 授权依据：2026-11-28 创始人明确批准“批准 PostgreSQL step 15–17 隔离数据库续跑。”
- 最新冻结基线：`GCOS-MVP05-S2-0014A-REFREEZE-20261128-ADF51A93-C336F18A`
- 0014a Up SHA-256：`adf51a9315632572a972bc9117f046600fa8ec76905522a17c694d9c597bafed`
- Migration Ledger SHA-256：`c336f18a275dcdd24eac679100c7b2c4a5881f605f08b43ce3efb9f15d066dfa`
- 最终状态：**PASS — STEP 15–17 UP MIGRATIONS COMMITTED AND READ-ONLY VERIFICATION PASSED**

> PASS 仅表示 step 15/16/17 已在既有隔离测试库中按冻结账本真实执行并提交，且执行后只读核验通过。它不表示 G12、T1–T12、CartModule 切换或应用层集成已执行。

---

## 一、授权与边界

| 项目 | 本任务状态 |
|---|---|
| 连接既有隔离 PostgreSQL 测试库 | 已执行 |
| 从 step 15 续跑冻结账本 UP Migration | 已执行 |
| 重复执行 step 1–14 | 未执行 |
| 修改 Migration 文件绕过错误 | 未执行 |
| 自动重试、自动 Down、跳过失败步骤 | 未执行 |
| 手动补建对象、清理/重建/恢复数据库 | 未执行 |
| G12 验收 SQL | 未执行 |
| T1–T12 / 回归测试 | 未执行 |
| CartModule 切换、应用源码修改 | 未执行 |
| Migration Down | 未执行 |
| 生产/云端数据库 | 未连接 |
| 数据库密码轮换 | 未执行 |
| 额外 Migration | 未执行 |

---

## 二、执行前环境身份（阶段 A）

证据：`A_PRE_EXECUTION_GATE.json`、`A_CONTAINER_INSPECT.*`、`A_SERVER_VERSION.*`、`A_DB_IDENTITY.*`

| 项目 | 实测值 |
|---|---|
| Container | `gcos-mvp05-s2-pg16-test` |
| Container ID | `7078212b61c2e4aad78d33ab6807ae6e3ce73236500b0b1680f06bec9edf6273` |
| 期望 Container ID | 同上，匹配 |
| Config.Image | `postgres:16.6` |
| Image ID | `sha256:557fea37a744d5f4c8faab304b0a90858b53ab119735a88c131fd19dab802f36` |
| 状态 / 健康 | `running` / `healthy` |
| 端口绑定 | `127.0.0.1:55432 -> 5432/tcp` |
| Docker Server | `29.9.3` |
| 当前数据库 | `gcos_mvp05_s2_test` |
| 连接角色 / session_user | `gcos_test_admin` / `gcos_test_admin` |
| PostgreSQL 版本 | `16.6 (Debian 16.6-1.pgdg120+1)` |
| 数据库内 `gcos_migration%` 表 | 0 |

结论：目标身份与授权完全一致；未连接生产、云端或其他数据库。

---

## 三、step 14 状态证据

证据：`A_DB_CATALOG.*`、`A_DB_RESIDUAL.*`、`A_B_EVIDENCE_BASELINE.json`、`A_FILE_SHA256.csv`

B 阶段外部执行汇总 `B_EXECUTION_SUMMARY.csv` 显示：

- step 1–14：全部 `PASS`，退出码 0；
- step 15：历史失败 `FAIL`，退出码 3，事务回滚；
- step 16/17：历史未执行。

B 阶段最终只读核验 `B_FINAL_STATE_VERIFICATION.log` 与本次执行前实测一致：

| 项目 | B 阶段 step 15 失败后 | 本次执行前 | 结论 |
|---|---:|---:|---|
| 表数 | 31 | 31 | 一致 |
| 索引数 | 92 | 92 | 一致 |
| 约束数 | 168 | 168 | 一致 |
| 函数数 | 33 | 33 | 一致 |
| 触发器数 | 9 | 9 | 一致 |
| RLS 表数 | 19 | 19 | 一致 |
| Policy 数 | 19 | 19 | 一致 |
| `product_id_store_tenant_uq` | 0 | 0 | step 15 无残留 |
| `cart` / `cart_item` | ABSENT | 0 | step 16 未执行 |
| 四个新 Owner 角色 | false | 0 | step 17 未执行 |
| `gcos_tenant_id()` | 1 | 1 | prior object 正常 |
| `public.quote_access` | 存在 | true | step 14 结果仍在 |
| `gcos_quote_order_finalize()` | 存在 | 1 | 防重放门禁函数仍在 |

本次未重跑 step 1–14，也未创建数据库内账本表；执行状态继续由外部冻结账本、B 阶段日志和 catalog 状态证明。

---

## 四、Migration 文件 SHA 与冻结账本

证据：`A_FILE_SHA256.csv`、`A_LEDGER_STEP_15_17.csv`

| 文件 / 对象 | 角色 | 期望 SHA-256 | 实际 SHA-256 | 结果 |
|---|---|---|---|---|
| `infrastructure/db/postgres_migration_ledger_control.sql` | 冻结账本 | `c336f18a275dcdd24eac679100c7b2c4a5881f605f08b43ce3efb9f15d066dfa` | 一致 | PASS |
| `infrastructure/db/0014a_cart_guard_fix.sql` | step 15 Up | `adf51a9315632572a972bc9117f046600fa8ec76905522a17c694d9c597bafed` | 一致 | PASS |
| `infrastructure/db/0014_cart.sql` | step 16 Up | `5c8291cb0306d136f3ed08c6e4f344edf120cf3309663e13a487b0b4732bcf97` | 一致 | PASS |
| `infrastructure/db/0014_cart.down.sql` | 0014 Down（未执行） | `16265935cceb37adb82d094e03623a95bd8c01ba8a5ba09f5ff39b518871f6e4` | 一致 | PASS |
| `infrastructure/db/0015_security_definer_owner_hardening.sql` | step 17 Up | `9ee0c37a776ed9eb1c6dc623adb2ac185cc8f131046d89a57a8574e7d1c1e6e7` | 一致 | PASS |
| `infrastructure/db/0015_security_definer_owner_hardening.down.sql` | 0015 Down（未执行） | `0f6f07ac9bb429491ce9814ea3ccb5eed23434358c10b54789cba9da18920699` | 一致 | PASS |

冻结账本注册行数 34，step_order 15/16/17 的 migration_id、方向、文件路径和 SHA 全部匹配：

| step | migration_id | 方向 | 文件 |
|---:|---|---|---|
| 15 | `0014a_cart_guard_fix` | UP | `infrastructure/db/0014a_cart_guard_fix.sql` |
| 16 | `0014_cart` | UP | `infrastructure/db/0014_cart.sql` |
| 17 | `0015_security_definer_owner_hardening` | UP | `infrastructure/db/0015_security_definer_owner_hardening.sql` |

0014a 正式文件修复谓词已确认：

```sql
AND p.pronargs = 0;
```

旧谓词 `AND p.proargtypes = '{}'::oid[];` 已不存在。

---

## 五、逐步执行结果

### 5.1 step 15 — `0014a_cart_guard_fix` UP

- 开始 / 结束（UTC）：`2026-11-28T08:42:30Z`
- 文件 SHA：`adf51a9315632572a972bc9117f046600fa8ec76905522a17c694d9c597bafed`
- 连接身份：`gcos_mvp05_s2_test | gcos_test_admin | gcos_test_admin`
- 命令：

```bash
docker exec -i gcos-mvp05-s2-pg16-test sh -c '. /docker-entrypoint-initdb.d/db.env; export PGPASSWORD="$POSTGRES_PASSWORD"; psql -X -v ON_ERROR_STOP=1 -U gcos_test_admin -d gcos_mvp05_s2_test' < infrastructure/db/0014a_cart_guard_fix.sql
```

- 原始 stdout（3 行）：`BEGIN` / `DO` / `COMMIT`
- 原始 stderr：`NOTICE:  0014a: product_id_store_tenant_uq created`
- Migration 退出码：`0`
- 执行后只读核验：
  - `product_id_store_tenant_uq` 约束数：1；
  - 定义：`UNIQUE (id, store_id, tenant_id)`；
  - backing index 数：1；
  - catalog：31 表 / 93 索引 / 169 约束 / 33 函数 / 9 触发器 / 19 RLS / 19 Policy。
- 事务结果：**COMMITTED**
- 结果：**PASS**

### 5.2 step 16 — `0014_cart` UP

- 开始 / 结束（UTC）：`2026-11-28T08:43:00Z`
- Up SHA：`5c8291cb0306d136f3ed08c6e4f344edf120cf3309663e13a487b0b4732bcf97`
- Down SHA：`16265935cceb37adb82d094e03623a95bd8c01ba8a5ba09f5ff39b518871f6e4`
- 执行前状态：`product_uq=1`、`cart_tables=0`
- 原始 stdout 汇总（20 行）：`BEGIN` 1、`DO` 1、`CREATE TABLE` 2、`CREATE INDEX` 3、`ALTER TABLE` 4、`DROP POLICY` 2、`CREATE POLICY` 2、`GRANT` 1、`COMMENT` 3、`COMMIT` 1
- 原始 stderr（2 行）：两个 `DROP POLICY IF EXISTS` 的 NOTICE，提示策略原不存在，属预期行为
- Migration 退出码：`0`
- 执行后只读核验：
  - `cart`、`cart_item` 均存在；
  - 两表 `ENABLE ROW LEVEL SECURITY` 与 `FORCE ROW LEVEL SECURITY` 均为 true；
  - policies：`cart_isolation`、`cart_item_isolation`；
  - indexes：`cart_active_buyer_uq`、`cart_lookup_idx`、`cart_item_cart_idx`；
  - `gcos_app` 对两表均具备 SELECT/INSERT/UPDATE/DELETE；
  - catalog：33 表 / 103 索引 / 191 约束 / 33 函数 / 9 触发器 / 21 RLS / 21 Policy。
- 事务结果：**COMMITTED**
- 结果：**PASS**

### 5.3 step 17 — `0015_security_definer_owner_hardening` UP

- 开始 / 结束（UTC）：`2026-11-28T08:43:27Z` / `2026-11-28T08:43:28Z`
- Up SHA：`9ee0c37a776ed9eb1c6dc623adb2ac185cc8f131046d89a57a8574e7d1c1e6e7`
- Down SHA：`0f6f07ac9bb429491ce9814ea3ccb5eed23434358c10b54789cba9da18920699`
- 执行前状态：`cart_tables=2`、四个新 Owner 角色数 `0`、DEFINER 函数数 `27`
- 原始 stdout 汇总（132 行）：`BEGIN` 1、`DO` 4、`ALTER FUNCTION` 54、`GRANT` 39、`REVOKE` 33、`COMMIT` 1
- 原始 stderr：空
- Migration 退出码：`0`
- 执行后只读核验：
  - 五个 Owner 角色均存在；
  - DEFINER 函数数：27；
  - Owner 分布：`gcos_ops_definer=2`、`gcos_platform_definer=6`、`gcos_platform_definer_rls=8`、`gcos_public_index_definer=2`、`gcos_s1_owner=9`。
- 事务结果：**COMMITTED**
- 结果：**PASS**

完整 stdout、stderr、退出码、命令与前后目录检查保存在：

- `GCOS_BACKUP_SYSTEM/GCOS_MVP05_S2_POSTGRES_STEP15_17_EXECUTION_001/C_STEP_15_0014a_cart_guard_fix.log`
- `GCOS_BACKUP_SYSTEM/GCOS_MVP05_S2_POSTGRES_STEP15_17_EXECUTION_001/C_STEP_16_0014_cart.log`
- `GCOS_BACKUP_SYSTEM/GCOS_MVP05_S2_POSTGRES_STEP15_17_EXECUTION_001/C_STEP_17_0015_security_definer_owner_hardening.log`

---

## 六、阶段 C 只读核验

证据：`C_POST_VERIFICATION_RESULT.json` 与同目录 `C_POST_*.stdout.txt/stderr.txt`。未执行 `postgres_security_acceptance.sql`（G12）。

| 核验项 | 结果 |
|---|---|
| Cart / Cart Item 列集合与 FK/约束/索引 | PASS |
| Cart 两表 RLS + FORCE RLS + isolation policy | PASS |
| `gcos_app` Cart/CartItem DML 权限 | PASS |
| 五个 Owner 角色属性 | PASS |
| Owner 成员关系为 0 | PASS |
| 无意外 SUPERUSER / BYPASSRLS | PASS |
| 27 个 SECURITY DEFINER 函数 Owner / ACL / search_path 矩阵 | PASS |
| 两项 Owner 专用嵌套 EXECUTE GRANT | PASS |
| Owner 表权限正负矩阵 | PASS |
| `website` / `website_publish` 列级 SELECT 精确匹配 | PASS |
| 最终 catalog 计数 | PASS |
| 21 个 RLS 表全部 FORCE | PASS |
| Owner schema USAGE | PASS |

### 6.1 Owner 属性

| Owner | SUPERUSER | BYPASSRLS | INHERIT | LOGIN | DEFINER 函数数 |
|---|---|---|---|---|---:|
| `gcos_platform_definer_rls` | false | **true** | false | false | 8 |
| `gcos_platform_definer` | false | false | false | false | 6 |
| `gcos_ops_definer` | false | false | false | false | 2 |
| `gcos_public_index_definer` | false | false | false | false | 2 |
| `gcos_s1_owner` | false | false | false | false | 9 |

`gcos_app` / `gcos_test_app` 均为非 SUPERUSER、非 BYPASSRLS、可登录。`gcos_test_admin` 仍是迁移管理员（SUPERUSER/BYPASSRLS），不是应用运行时账户。未发现 Owner 成员关系。

### 6.2 EXECUTE ACL

- 27 个 DEFINER 函数中，`gcos_app EXECUTE=true` 21 个、`false` 6 个，与 26E 最终矩阵逐项一致；
- 6 个 false 为：`gcos_sync_public_store_index()`、`gcos_sync_public_website_index()`、`gcos_platform_owner_bootstrap(...)`、`gcos_platform_owner_revoke(...)`、`gcos_quote_order_bind(...)`、`gcos_quote_consume(...)`；
- PUBLIC 与 `gcos_test_app` 对 27 个函数全部 false；
- `gcos_platform_definer_rls` 对 `gcos_platform_require(TEXT,TEXT)` 的嵌套 EXECUTE 为 true；
- `gcos_platform_definer` 对 `gcos_platform_role_permissions(platform_role_name)` 的嵌套 EXECUTE 为 true；
- PUBLIC / `gcos_test_app` 对上述两项嵌套授权均为 false；
- 支撑函数 `gcos_platform_role_permissions(platform_role_name)` 仍为 INVOKER，不计入 27。

### 6.3 RLS、列权限与目录状态

- RLS 表 21 个，全部 `FORCE ROW LEVEL SECURITY`；Policy 21 条；
- `gcos_public_index_definer` 对 `public.website` 的列级 SELECT 精确为 `id, slug, tenant_id, deleted_at`；
- 对 `public.website_publish` 的列级 SELECT 精确为 `website_id, current_release_id, status`；
- 对两表均无整表 SELECT；对 `public_website_index` 无 UPDATE；对 `public_store_index` 为 SELECT/INSERT/UPDATE/DELETE；
- `gcos_app` 对 `public_website_index` 仅保留 SELECT；
- 最终 catalog：33 表 / 103 索引 / 191 约束 / 33 函数 / 9 触发器 / 21 RLS 表 / 21 Policy。

---

## 七、全部异常及处置

本任务没有任何 Migration 执行失败或回滚。以下均为核验脚本/查询作者问题，已保留原始日志并修正判据；未修改数据库状态或 Migration 文件。

1. **阶段 A 初版错误假设数据库内存在账本表**
   - 只读查询 `public.gcos_migration_applied` 返回 `relation does not exist`。
   - B 阶段报告明确未执行 `postgres_migration_ledger_control.sql`，数据库内账本表数应为 0。
   - 原始错误日志：`A_INITIAL_ASSUMPTION_A_DB_APPLIED.stderr.txt`、`A_INITIAL_ASSUMPTION_A_DB_ATTEMPTS.stderr.txt`。
   - 处置：改用 B 阶段外部执行汇总 + 当前 catalog 状态核验 step 14。

2. **阶段 A 角色门禁判定写反**
   - 初版把“四个新 Owner 角色应不存在”写成“应存在”，导致一次 false FAIL。
   - 实测新 Owner 角色数为 0，正是 step 17 前应有状态。
   - 原始误判：`A_PRE_EXECUTION_GATE_INITIAL_FALSE_FAIL.json`。
   - 处置：修正判据后阶段 A PASS。

3. **阶段 C 嵌套 ACL 查询缺少 `FROM pg_proc`**
   - 错误：`missing FROM-clause entry for table "p"`。
   - 原始日志：`C_POST_NESTED_GRANTS_INITIAL_AUTHOR_ERROR.stderr.txt`。
   - 处置：修正 LATERAL ACL 查询后重跑，未改数据库。

4. **阶段 C `json_build_object` 参数超过 100**
   - 错误：`cannot pass more than 100 arguments to a function`。
   - 原始日志：`C_POST_PRIVILEGES_INITIAL_AUTHOR_ERROR.stderr.txt`。
   - 处置：改为 `json_object_agg(... FROM VALUES ...)`，重跑通过。

5. **阶段 C 首轮比较器误判**
   - Cart 列数阈值写成 10/14，实际批准为 9/13；
   - 26E 矩阵解析漏掉 `public.` 前缀与 `search_path=` 标签；
   - 原始误判：`C_POST_VERIFICATION_RESULT_INITIAL_FALSE_FAIL.json`。
   - 处置：修正比较器后 14/14 核验项 PASS。

---

## 八、未执行事项

本任务明确未执行：

- G12 `postgres_security_acceptance.sql`；
- T1–T12、回归测试、应用连接测试；
- CartModule 切换；
- 应用源码、Quote/Cart 应用层集成修改；
- 任何 Migration Down；
- 生产或云端数据库；
- 支付 Provider 或真实支付；
- 数据库密码轮换；
- 数据库清理、重建、快照恢复；
- 任何额外 Migration 或账本表创建。

数据库保持 step 17 已提交状态；本任务没有执行 G12 或集成测试。

---

## 九、证据索引

证据目录：

`GCOS_BACKUP_SYSTEM/GCOS_MVP05_S2_POSTGRES_STEP15_17_EXECUTION_001/`

包含：

- `A_*.json/.csv/.log/.txt`：执行前身份、step 14 状态、SHA、账本、角色与基线；
- `C_STEP_15*`、`C_STEP_16*`、`C_STEP_17*`：逐步原始 stdout/stderr/退出码/结果；
- `C_POST_*.json/.txt`：阶段 C 只读核验原始数据与结果；
- 四项作者错误/误判的原始保留文件。

本任务 SHA 清单：`GCOS_BACKUP_SYSTEM/GCOS_MVP05_S2_POSTGRES_STEP15_17_EXECUTION_SHA256.csv`

---

## 十、最终状态

**PASS — STEP 15–17 UP MIGRATIONS COMMITTED AND READ-ONLY VERIFICATION PASSED**

含义：

- step 15 `0014a_cart_guard_fix`、step 16 `0014_cart`、step 17 `0015_security_definer_owner_hardening` 均按冻结账本顺序真实提交；
- 每步退出码 0，事务 COMMIT，执行后对象检查通过；
- 27 个 DEFINER Owner/ACL 矩阵、21/6 应用权限、列级 SELECT、RLS/FORCE、Owner 属性与成员关系全部通过只读核验；
- 未执行 G12、T1–T12、CartModule 切换或任何 Down/额外 Migration。

完成后立即停止，等待创始人下一阶段指令。
