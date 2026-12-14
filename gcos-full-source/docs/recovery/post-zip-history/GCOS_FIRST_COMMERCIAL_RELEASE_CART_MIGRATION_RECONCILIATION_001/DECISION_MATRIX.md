# 创始人裁决矩阵 — 0014/0014a 迁移证据对账

- 任务编号：`GCOS-FIRST-COMMERCIAL-RELEASE-CART-MIGRATION-RECONCILIATION-001`
- 标签：`VERIFIED` / `INFERRED` / `UNKNOWN` / `NOT TESTED`。
- 总体建议：`STOP — FOUNDER DECISION REQUIRED`

## 1. 证据裁决项

| ID | 裁决问题 | 主要证据 | 判定 | 状态 | 对下一步的影响 |
|---|---|---|---|---|---|
| D-01 | 历史 0014 PASS 报告是否存在？ | `GCOS_MVP05_S2_POSTGRES_STEP15_17_EXECUTION_REPORT.md` §5.2；`C_STEP_16_RESULT.json` | 存在，退出码 0、COMMIT、结构核验 PASS | VERIFIED | 支持历史执行事实 |
| D-02 | 历史 0014a PASS 报告是否存在？ | 续跑报告 §5.1；`C_STEP_15_RESULT.json` | 存在，补丁后 SHA `adf51a93...bafed`，退出码 0、COMMIT | VERIFIED | 支持历史执行事实 |
| D-03 | 是否存在 0014/0014a 的早期 FAIL？ | `M25_MIGRATION_UP_RESULT.json`；`B_EXECUTION_SUMMARY.csv` step15 | 存在：24 号空白库 FAIL；B 阶段补丁前 0014a FAIL | VERIFIED | 不允许把历史写成单一 PASS |
| D-04 | 原始执行日志是否存在？ | `GCOS_BACKUP_SYSTEM/M25_*`、`B_STEP_15*`、`C_STEP_15/16/17*` | 存在，但位于 `GCOS_BACKUP_SYSTEM`，不在 `GCOS_WORKSPACE_20261127` 内 | VERIFIED | 可复核；引用路径需明确 |
| D-05 | 当前 0014/0014a 文件 SHA 是否与 PASS 执行一致？ | `MIGRATION_SHA256_COMPARISON.csv` | 0014 Up/Down 与补丁后 0014a Up/Down 全部 MATCH | VERIFIED | 文件身份已关闭 |
| D-06 | 0014a 补丁前后 SHA 差异是否被解释？ | 缺陷分析报告、补丁实施报告、修改前副本与 diff | 单行 `oidvector=oid[]` → `pronargs=0`，账本同步更新 | VERIFIED | 不允许混用 d530 与 adf51 |
| D-07 | 历史库名与当前库名是否一致？ | `A_DB_IDENTITY.stdout.txt`、B 报告、T1–T12 报告、`DB_READONLY_MIGRATION_CHECK.json` | 均为 `gcos_mvp05_s2_test` | VERIFIED | 支持同一逻辑库 |
| D-08 | 历史容器/卷/端口/版本是否一致？ | B 报告 §1.2；step15–17 报告 §2；T1–T12 002/003 报告 | 容器 ID、卷、端口、16.6 多源一致 | VERIFIED（历史）/ NOT TESTED（当前 Docker） | 支持但未在当前轮复核 |
| D-09 | 当前数据库 OID 是否已知？ | B 阶段 `DATABASE_IDENTITY_REPORT.md` §3、`DB_RAW_RESULTS_V3.json` Q02 | `oid=16385` | VERIFIED | 当前库身份强证据 |
| D-10 | 历史执行时数据库 OID 是否记录？ | 所有历史执行报告与原始日志 | 未见数值 OID | UNKNOWN | OID 级同一性不能关闭 |
| D-11 | 三个控制表是否曾创建？ | 控制文件头、B 报告、step15–17 报告、运行态错误、T1–T12 报告、Cart JSON | 证据支持从未创建 | VERIFIED | 解释为外部账本模型 |
| D-12 | 控制表是否被创建后删除？ | 无创建/删除/重置审计证据 | 无证据 | UNKNOWN | 不得写成事实 |
| D-13 | 外部账本与库内账本是否被混同？ | `PG16_DATABASE_READONLY_STATE_VERIFICATION_EXTERNAL_SHA256.txt` 第 11–12 行 | 明确逐字区分：`External ledger is NOT a database table` | VERIFIED | Cart gate 需按口径裁决 |
| D-14 | 历史执行后结构是否得到后续证据支持？ | `C_STEP_16_RESULT.json`、T1–T12 002/003、BACKUP_TOC | 33/103/191/33/9/21/21；cart/cart_item 存在，无 gcos_migration 条目 | VERIFIED | 历史结构可信 |
| D-15 | 当前完整结构是否已复核？ | 本轮只读；B 阶段 Q07 仅 RLS/FORCE；Cart 只读仅 to_regclass | 列/索引/策略/ACL 当前态未复核 | UNKNOWN / NOT TESTED | 不能进入验收 |
| D-16 | 是否可安全继续 PostgreSQL 集成验收？ | D-10、D-11、D-15 | 关键 UNKNOWN 未关闭 | STOP | 不继续 |

## 2. 后续路径裁决

| 路径 | 内容 | 风险 | 本任务是否建议 | 标签 |
|---|---|---|---|---|
| A（推荐但需授权） | 接受外部账本口径；另开只读任务复核当前完整结构（列、约束、索引、RLS/FORCE、策略、ACL）并与 `C_STEP_16_RESULT.json` 比对 | 低；无写、无重放、无补表 | 是，作为最小风险下一步 | INFERRED |
| B（较高风险） | 另案授权受控补建/回填库内控制表，明确不重放、不伪造历史 | 高；可能改变数据库结构并引发新证据链问题 | 仅在创始人明确要求库内账本时考虑 | INFERRED |
| C（不推荐） | 重置/重建隔离库并从 0001 重放到 0015 | 最高；会改变环境并破坏历史连续性 | 否 | INFERRED |
| D（禁止） | 本任务立即补表、重放 0014/0014a、执行 Down 或清理数据库 | 直接违反任务书 | 禁止 | VERIFIED |

## 3. 最终裁决结论

```text
FINAL DECISION: STOP — FOUNDER DECISION REQUIRED
MIGRATION FILE IDENTITY: VERIFIED
HISTORICAL EXECUTION RESULT: VERIFIED
CURRENT LOGICAL DB IDENTITY: VERIFIED
CURRENT DB OID: VERIFIED (16385)
HISTORICAL DB OID: UNKNOWN
CONTROL TABLES: NEVER CREATED BY DESIGN (VERIFIED)
LIVE MIGRATION LEDGER: UNAVAILABLE
CURRENT FULL STRUCTURE: UNKNOWN / NOT TESTED
POSTGRES INTEGRATION ACCEPTANCE: NOT RUN / BLOCKED
COMMERCIAL RELEASE READINESS: BLOCKED
```

[VERIFIED] 创始人必须先裁决是否接受外部账本口径；本任务不自行修复数据库，不把历史 PASS 写成当前 PASS，不解除商业发布阻断。
