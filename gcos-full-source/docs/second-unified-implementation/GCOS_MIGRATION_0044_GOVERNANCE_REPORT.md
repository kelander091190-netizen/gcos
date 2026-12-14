# Migration 0044 治理处理报告

范围：只读检查既有账本 → 核对 0027–0038 治理状况 → 校验 0044 Up/Down 一致性与安全性 → 给出治理修复方案与可执行工具。
**未执行** 0028 / 0042 / 0043 Up/Down；**未写入**账本任何一行；**未触碰**生产数据库。

---

## 一、账本真实状态（只读查询）

控制文件：`infrastructure/db/postgres_migration_ledger_control_v2.sql`（35,837 bytes，冻结，未改）
扩展文件：`infrastructure/db/postgres_migration_ledger_control_v2_baseline_extension.sql`（12,397 bytes，未改）

隔离库 `gcos_phase8_e2e_pg16_rt_001`：

```text
gcos_migration_registry_v2  = 56 行（28 个 migration_id × 2 方向）
gcos_migration_current_v2   = 28 行
gcos_migration_applied_v2   = 50 行
gcos_migration_baseline_v2  = 24 行
已登记区间：0001_auth_tenant … 0026_commercial_v1_operations
```

磁盘上 `infrastructure/db/NNNN_*.sql`（排除 `.down.sql`）共 **46** 个 Up 文件。

```text
已登记 28 个 / 未登记 18 个 / 已登记但文件哈希不符 0 个
```

未登记的 18 个（即 0027–0044）：

```text
0027_mock_order_binding                        0036_phase11_provider_foundation
0028_identity_persistence                      0037_phase13_merchant_rbac_settlement
0029_buyer_order_list                          0038_phase13_reporting_governance
0030_auth_onboarding_security                  0039_phase13_w3_template_registry
0031_ops_outbox_persistence                    0040_phase14_ops_mutation_idempotency
0032_phase7_ops_lifecycle_persistence          0041_phase14_mfa_recovery_tenant_isolation
0033_phase9_legal_hold_permission              0042_phase17_buyer_cart_access
0034_phase9_mfa_recovery_request               0043_phase20_core_persistence_and_buyer_commerce
0035_ops_idempotency                           0044_subscription_usage_and_incident
```

结论：**不是 0044 单独漏登记，而是 0027 起的 18 个文件整体脱离账本**。
把 0044 单点补登记会掩盖系统性问题，属于错误修复方式。

---

## 二、0027–0038 的治理成因（只读核对）

1. 控制 V2 的登记函数 `gcos_migration_register_v2(...)` 需显式传入 `migration_key / file_rel / expected_sha256 / step_order`；
   它**不会自动发现新文件**。账本覆盖面取决于是否有人在执行前调用登记。
2. `step_order` 在 `(direction, step_order)` 上有唯一约束，且 UP 为 1..N 递增、DOWN 为精确逆序。
   0027 起的文件若按同一单调序列登记，需重排 DOWN 顺序并处理 `UNIQUE` 冲突——这是当年停手的直接技术原因。
3. `gcos_migration_baseline_v2` 的 24 条基线把 `0001..0024` 的确切状态固化为 `APPLIED / SUPERSEDED / NOT_APPLIED / NOT_VERIFIED`，
   0025/0026 之后的状态不在基线内。
4. 既有 executor（`scripts/migration_ledger_executor_v2.py`）在 `--restore-baseline` 之外不提供"追认已执行文件"的模式；
   强行补登记会在 `gcos_migration_applied_v2` 里生成**无对应 attempt 证据**的历史行。

即：0027–0044 是在**绕过 V2 账本**的情况下被直接执行到隔离库的既成事实。
本轮 0044 沿用了同一做法，并已在上轮报告中如实披露——**这种"沿用"本身是治理债，不能当成合规**。

---

## 三、0044 Up/Down 一致性与安全性校验（静态 + 隔离库实测）

### 3.1 文件一致性

| 校验 | 结果 |
| --- | --- |
| Up/Down 同时存在 | YES（7,728 B / 541 B） |
| Down 覆盖 Up 创建的全部 5 表 | YES（逐个 `DROP TABLE IF EXISTS`） |
| Down 顺序为 Up 的逆序（FK 先子后父） | YES（`*_event` → 主表 → `usage_event`） |
| Down 是否删除 Up 未创建的对象 | NO（仅 5 表；策略/授权随表 DROP 自动消失） |
| Up 是否修改既有对象 | NO（全部 `CREATE ... IF NOT EXISTS` + `ALTER TABLE` 仅作用于本次新建表） |
| Up 是否含不可回滚的破坏性语句 | NO（无 `TRUNCATE` / 无 `DELETE` / 无 `ALTER` 既有表） |
| 幂等性 | `CREATE TABLE IF NOT EXISTS` + `CREATE INDEX IF NOT EXISTS` + `DROP POLICY IF EXISTS` 后再建 |

### 3.2 RLS 与授权（实测）

```text
merchant_subscription       rls=t force_rls=t
merchant_subscription_event rls=t force_rls=t
usage_event                 rls=t force_rls=t
ops_incident                rls=f（平台级对象，无 tenant 列；由 PlatformGuard + ACL 限定）
ops_incident_event          rls=f（同上）
gcos_app 表级授权 12 条，事件/用量表无 UPDATE / DELETE
跨租户 INSERT → SQLSTATE 42501（实测）
```

### 3.3 发现的治理瑕疵（不影响功能，但影响可审计性）

1. `ops_incident` / `ops_incident_event` 未启用 RLS。属**设计选择**（平台级表无 tenant 维度），
   但必须在文档中显式声明，否则会被误读为"忘了加 RLS"。
2. `merchant_subscription_event` 允许 `from_state IS NULL`（仅 CREATE 使用），约束无法表达"仅 CREATE 可为空"，
   属于弱约束；当前由服务层保证，数据库未兜底。
3. 0044 的表名/列名未包含 `phase` 前缀，与 003x 系列命名风格不一致（0031/0032/0040 均带业务前缀）。
   不影响正确性，影响可读性。

---

## 四、治理修复方案（三选一，均未执行）

### 方案 A（推荐）：建立"0027+ 补登记"专用通道，不动冻结控制文件

新建独立文件 `infrastructure/db/postgres_migration_ledger_backfill_0027_0044.sql`（**不修改** V2 控制文件），内容仅：

1. 为 0027–0044 的 UP 方向注册 `expected_sha256`（取自磁盘，已由本报告工具计算）；
2. `step_order` 从 27 起单调递增，避开与 0001–0026 的 `UNIQUE` 冲突；
3. **不伪造** `gcos_migration_applied_v2` 历史行；改用 `evidence_ref` 指向"隔离库实测证据 + 本报告"，
   并在 `notes` 明确标注 `BACKFILL_FROM_DISK_HASH_ONLY`（只能证明"文件存在且哈希一致"，不能证明"按账本流程执行"）；
4. DOWN 方向单独一张表登记逆序，避免破坏 `UNIQUE(direction, step_order)`。

前置条件：需创始人授权新增该 SQL 文件（新增文件不等于执行迁移），且需确认"补登记"不被用于对外宣称历史合规。

### 方案 B：维持现状 + 机器可读缺口清单

不写任何 SQL，仅保留本报告的 CSV（`GCOS_LEDGER_COVERAGE_0027_0044.csv`）与审计脚本，
每次交付时重跑脚本，保证缺口可见、不被遗忘。
优点：零风险；缺点：缺口长期存在，未来做正式迁移回放时仍需解决。

### 方案 C：以新代号重建账本（不推荐）

新建 V3 账本覆盖 0001–0044 全量并冻结 V2。工作量大、需重做历史证据模型，且会与 `DR-MLR-ROUNDTRIP-001` 的既有决策冲突。

---

## 五、本轮实际交付的治理工具（只读，可重复运行）

文件：`scripts/audit_migration_ledger_coverage_v1.py`（新增）

```bash
python scripts/audit_migration_ledger_coverage_v1.py \
  --container gcos-mvp05-s2-pg16-test \
  --database gcos_phase8_e2e_pg16_rt_001 \
  --out docs/second-unified-implementation/GCOS_LEDGER_COVERAGE_0027_0044.csv
# files=46 registered=28 unregistered=18 hash_mismatch=0
# exit=2（存在治理缺口时显式返回非零）
```

安全属性（与治理要求一致）：

- 所有 SQL 均为 `SELECT`，无 DDL/DML；
- 不执行任何 migration，不接受 `--apply`；
- 不读取、不打印口令（口令由容器内 `psql` 的 peer/本地认证承担，脚本本身不持有凭据）；
- 退出码区分"有缺口(2)"与"环境错误(3)"，可接入门禁。

产物：`GCOS_LEDGER_COVERAGE_0027_0044.csv`（46 行，含每文件 Up/Down SHA-256、是否登记、当前方向、审计状态）。

---

## 六、结论

```text
LEDGER_GAP_CONFIRMED:        YES（0027–0044，18 个 Up 文件）
LEDGER_MODIFIED:             NO
MIGRATIONS_EXECUTED:         NO（0028/0042/0043 未动）
0044_UP_DOWN_CONSISTENT:     YES
0044_RLS_AND_GRANTS_VERIFIED: YES（3 表 FORCE RLS，12 条最小授权，跨租户 42501 实测）
BACKFILL_EXECUTED:           NO（方案 A 待授权）
```

0044 本身可用、可回滚、安全边界正确；**问题不在 0044，而在 0027 起的账本覆盖制度**。
在创始人选择方案 A/B 之前，不得对外声称迁移流程合规。
