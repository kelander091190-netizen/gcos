# Phase31 隔离执行登记账本（0043 / 0044）

**性质**：本文件是 Phase31 授权范围内的**隔离执行证据账本**，采用仓库既有账本表结构
（`migration_key / migration_id / direction / file_rel / expected_sha256 / step_order`）
登记 0043、0044 在隔离 PG16 库中的真实执行证据。

**重要边界**：本文件 **不是** `infrastructure/db/postgres_migration_ledger_control_v2.sql`
权威 registry 的新版本，也不替代它。将 0044 写入权威 V2 控制文件需要新增控制文件版本、
同步 baseline 24/48 断言并取得独立书面授权（见
`docs/internal-readiness/phase31/decision-review/01_MIGRATION_0044_LEDGER_REVIEW.md:62-77`、
`05_MIGRATION_0043_0044_0046_EXECUTION_REVIEW.md:87`）；这些超出本次显式授权范围，
故按仓库规则处理为 `REGISTRATION_PENDING_AUTHORITY_DECISION`，不做静默补登。

## 登记范围与环境

| 项 | 值 |
|---|---|
| 容器 | `gcos-migverify-pg16` |
| 数据库 | `gcos_full_mig_verify_008` |
| 主机端口 | 55433 |
| 执行账号 | `migadmin`（`rolsuper=t, rolbypassrls=t`，容器 `POSTGRES_USER`） |
| 执行方式 | 容器内置 `psql -v ON_ERROR_STOP=1 -f -` |
| 执行前表状态 | 9 张目标表全部不存在（`to_regclass` 为 NULL） |
| 前置备份 | `evidence/P31_D_PRE_0043_0044_PGDUMP.sql`（569641 bytes，SHA-256 `fa49e630…`） |

## 账本行（真实重算 SHA-256，结构沿用 V2 既有格式）

| migration_key | migration_id | direction | file_rel | expected_sha256 | step_order |
|---|---|---|---|---|---:|
| `0043_phase20_core_persistence_and_buyer_commerce:UP` | `0043_phase20_core_persistence_and_buyer_commerce` | UP | `infrastructure/db/0043_phase20_core_persistence_and_buyer_commerce.sql` | `fec919d2f43b8d409dcdd304412e72b2fa79d71cceb7f3ea8b6e024699f61fac` | 1 |
| `0044_subscription_usage_and_incident:UP` | `0044_subscription_usage_and_incident` | UP | `infrastructure/db/0044_subscription_usage_and_incident.sql` | `a4424bc005335b14f471cdf8d8d03b359311ce320d016d7841f06188e8b97a24` | 2 |
| `0044_subscription_usage_and_incident:DOWN` | `0044_subscription_usage_and_incident` | DOWN | `infrastructure/db/0044_subscription_usage_and_incident.down.sql` | `cf4d70c76ec854dea9a83db00afc891e2eb78994d97faf7be6bd8f04cf46e3eb` | 1 |
| `0043_phase20_core_persistence_and_buyer_commerce:DOWN` | `0043_phase20_core_persistence_and_buyer_commerce` | DOWN | `infrastructure/db/0043_phase20_core_persistence_and_buyer_commerce.down.sql` | `65df65ef76e4b7871b5887f484d58158679efb39a5ba1ea8e7b4b603d8c8c53d` | 2 |

- UP 顺序：`0043` → `0044`；DOWN 顺序为 UP 的精确逆序：`0044` → `0043`。
- 四个 SHA-256 为本次对磁盘文件逐文件实算，与
  `docs/second-unified-implementation/GCOS_LEDGER_COVERAGE_0027_0044.csv` 及 Phase31
  只读审查的值一致。证据：`evidence/P31_D_0043_0044_SHA256.txt`。

## 执行事件登记（真实执行，非静态推断）

| 序 | 动作 | 结果 | 证据文件 |
|---:|---|---|---|
| 1 | `0043 Up` | 成功（exit 0） | `evidence/P31_D_0043_UP.log` |
| 2 | 0043 表/RLS/函数核验 | 4 表 ENABLE+FORCE RLS、4 policy、2 DEFINER 函数 owner=`gcos_s1_owner` | `evidence/P31_D_0043_VERIFY.log` |
| 3 | `0044 Up` | 成功（exit 0） | `evidence/P31_D_0044_UP.log` |
| 4 | 0044 表/RLS/授权核验 | 5 表存在；前三表 ENABLE+FORCE RLS + 3 policy；`ops_incident*` 无 RLS；授权最小 | `evidence/P31_D_0044_VERIFY.log` |
| 5 | `0044 Down` | 成功；其 5 表剩余 0，0043 的 4 表保留 | `evidence/P31_D_0044_DOWN.log`、`evidence/P31_D_AFTER_0044_DOWN.log` |
| 6 | `0043 Down` | 成功；0043 表/函数/policy 剩余均为 0 | `evidence/P31_D_0043_DOWN.log`、`evidence/P31_D_AFTER_0043_DOWN.log` |
| 7 | 回滚后表清单 diff | 与执行前完全一致（`TABLE_LIST_IDENTICAL_TO_BEFORE`） | `evidence/P31_D_TABLE_LIST_DOWN_DIFF.txt` |
| 8 | `0043 Up` + `0044 Up` 重新恢复 | 成功；4+5 表、4+3 FORCE RLS、3 policy 全部恢复 | `evidence/P31_D_0043_REUP.log`、`evidence/P31_D_0044_REUP.log`、`evidence/P31_D_FINAL_STATE_VERIFY.log` |

## 权威账本核验（修复后验证器）

- `python scripts/verify-migration-ledger-v2.py`：`SUMMARY pass=12 fail=0`，
  `PASS FILE_SHA: checked=48/48 mismatches=none`（真实逐文件重算）。
- `python scripts/migration_ledger_executor_v2.py --verify-registry`：
  `file_sha_all_match=true`、`file_sha_checked=48`、`result=PASS`。
- 证据：`evidence/P31_D_VERIFY_LEDGER_AFTER_FIX.log`、
  `evidence/P31_D_EXECUTOR_VERIFY_REGISTRY.json`。
- 篡改测试：将一个 `expected_sha256` 改为 64 个 0 后验证器输出
  `FAIL FILE_SHA ... expected=0000… actual=fd4dbfb2…`、`VERIFY V2 FAIL`、
  `failures=2 exit_would_be=1`。证据：`evidence/P31_D_VERIFIER_TAMPER_FAIL_DEMO.log`。

## 未决事项（不得写成 PASS）

- **权威 V2 registry 登记 0044：未执行 / 待授权**。原因：需新增控制文件版本、
  重算并固化哈希、同步 `migration_ledger_successor.py` 与 baseline 的 24/48 断言、
  以及独立书面授权；当前授权仅覆盖“账本验证器修复”与“0043/0044 隔离执行”。
- **生产库状态：未核查、无证据**。本次只连接隔离容器 `gcos-migverify-pg16`。
- 0023–0045 的正式登记裁决仍属证据缺口。
