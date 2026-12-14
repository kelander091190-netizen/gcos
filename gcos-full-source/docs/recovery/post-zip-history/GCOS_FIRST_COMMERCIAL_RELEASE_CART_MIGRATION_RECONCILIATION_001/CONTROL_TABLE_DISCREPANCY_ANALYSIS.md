# Migration 控制表缺失差异分析

- 任务编号：`GCOS-FIRST-COMMERCIAL-RELEASE-CART-MIGRATION-RECONCILIATION-001`
- 分析对象：`public.gcos_migration_applied`、`public.gcos_migration_sha_registry`、`public.gcos_migration_attempt`
- 标签：`VERIFIED` / `INFERRED` / `UNKNOWN` / `NOT TESTED`。

## 1. 结论

[VERIFIED] 三个控制表在现有证据链中从未被创建。`postgres_migration_ledger_control.sql` 是冻结文件级账本定义，不是已执行的数据库 DDL。

[VERIFIED] 当前缺失可由历史执行模型解释：0014/0014a 的真实执行状态由外部冻结账本、原始执行日志/结果 JSON 与 catalog 快照证明，而不是由数据库内控制表证明。外部冻结账本证据逐字写明：`External ledger is NOT a database table; do not conflate the two.`

[UNKNOWN] 没有任何证据表明这些表曾被创建后删除；也没有证据证明不存在未记录的运维操作。任何“曾创建后删除”“数据库重建导致表丢失”“隐藏 schema 导致不可见”“误连另一库”等说法均只能列为假设。

[VERIFIED] Cart 持久化任务的 MIGRATION GATE STOP 是合理的：该任务要求实时账本证据，而控制表缺失使 APPLIED 状态、已执行 SHA、UNKNOWN attempt 和当前结构来源无法通过库内数据核对。

## 2. 控制表的设计角色

[VERIFIED] `postgres_migration_ledger_control.sql` 文件头逐字包含：

```text
FILE CREATION ONLY. NOT EXECUTED. NO DATABASE CONNECTION.
```

[VERIFIED] 该文件定义三张表：

- `gcos_migration_sha_registry`：migration_key、方向、文件路径、期望 SHA-256、step_order；
- `gcos_migration_applied`：与 Migration 同事务写入的 APPLIED 状态、文件 SHA、时间、结果；
- `gcos_migration_attempt`：外部连接记录 attempt、SUCCEEDED/FAILED/UNKNOWN 与人工解决证据。

[VERIFIED] 但若该控制文件未执行，这三张表就不应存在于目标库；执行模型依赖外部 harness 与冻结账本，而非库内表。

## 3. 支持“从未创建”的证据

| 证据 | 逐字/摘要 | 判定 | 标签 |
|---|---|---|---|
| `postgres_migration_ledger_control.sql` 文件头 | `FILE CREATION ONLY. NOT EXECUTED. NO DATABASE CONNECTION.` | 设计层未执行 | VERIFIED |
| `B_FULL_UP_MIGRATION_EXECUTION_REPORT.md` §2 | `未执行 postgres_migration_ledger_control.sql 以创建数据库内账本表；数据库侧 gcos_migration% 表数保持 0` | B 阶段执行前/后均为 0 | VERIFIED |
| `B_FINAL_STATE_VERIFICATION.log` 第 23 行 | `MIGRATION_LEDGER_TABLE_COUNT|0` | B 阶段 step15 回滚后一手日志直接记录 0 | VERIFIED |
| `GCOS_MVP05_S2_POSTGRES_STEP15_17_EXECUTION_REPORT.md` §2 | `数据库内 gcos_migration% 表 0` | step15–17 执行前仍为 0 | VERIFIED |
| `A_INITIAL_ASSUMPTION_A_DB_APPLIED.stderr.txt` | `ERROR: relation "public.gcos_migration_applied" does not exist` | 真实只读查询报错 | VERIFIED |
| `A_INITIAL_ASSUMPTION_A_DB_ATTEMPTS.stderr.txt` | `ERROR: relation "public.gcos_migration_attempt" does not exist` | 真实只读查询报错 | VERIFIED |
| `GCOS_MVP05_S2_T1_T12_POSTGRES_INTEGRATION_EXECUTION_002_REPORT.md` §2.5 | `仅作为文件存在、从未在数据库中创建` | 后续执行仍按外部账本口径 | VERIFIED |
| `GCOS_MVP05_S2_PG16_DATABASE_READONLY_STATE_VERIFICATION_EXTERNAL_SHA256.txt` 第 11–12 行 | `Database-internal gcos_migration% table count: 0`；`External ledger is NOT a database table; do not conflate the two.` | 明确区分外部账本与库内表 | VERIFIED |
| `BACKUP_TOC.stdout.txt`（CART-T1 003 证据） | 包含 `public.cart`、`public.cart_item`，全表无 `gcos_migration` 条目 | 结构备份中不存在相关表 | VERIFIED |
| `DB_READONLY_MIGRATION_CHECK.json` | 三个对象均为 `null`，`ledger_available=false` | 当前只读核验缺失 | VERIFIED |

## 4. 为什么“执行成功但控制表缺失”并不矛盾

[VERIFIED] 历史执行成功的事实来自：

- step15–17 报告 §5.1–5.3 与 `C_STEP_15/16/17_RESULT.json`；
- 0014a 的 `product_id_store_tenant_uq` 约束创建与后置检查；
- 0014 的 `cart`/`cart_item`、RLS/FORCE、策略、索引、GRANT 与 22 项约束检查；
- 0015 后的 Owner/DEFINER 矩阵与 catalog 计数；
- T1–T12、CART-T1 003 报告中持续一致的 33/103/191/33/9/21/21 结构指纹；
- 当前 B 阶段只读核验中 `cart`/`cart_item` 的 RLS+FORCE=true。

[VERIFIED] 历史执行状态的事实来源不是数据库内账本，而是外部冻结账本与执行日志。因此“没有库内控制表”不等于“没有执行成功证据”。

[INFERRED] 该设计降低了数据库内自证风险，但代价是实时库自身无法回答“哪些 migration 已 APPLIED、SHA 是否一致、是否存在 UNKNOWN attempt”。这正是 Cart 任务必须 STOP 的原因。

## 5. 有证据解释 vs 无证据假设

### 5.1 有证据解释

| 解释 | 证据 | 判定 |
|---|---|---|
| 控制表从未在数据库中创建，外部账本才是权威 | 控制文件头、B 报告、step15–17 报告、T1–T12 002 报告、PG16 外部账本证据、Cart 只读 JSON | VERIFIED |
| 控制表缺失不会阻止当时的 Migration 执行 | step15–17 在 `gcos_migration%=0` 状态下真实 COMMIT 并完成对象核验 | VERIFIED |
| 当前 Cart 任务 gate 因无法读取实时账本而 STOP | `ledger_available=false`、`stop_required=true`、`sha_consistent=null` | VERIFIED |

### 5.2 无证据假设

| 假设 | 当前证据 | 判定 |
|---|---|---|
| 控制表曾被创建后被删除 | 无创建记录、无 DELETE/DROP 记录、无审计日志 | UNKNOWN |
| 数据库被重建/快照回滚导致控制表丢失而业务表保留 | 多份报告记录同一容器 ID、卷、端口、库名，无 reset/restore 证据；但不能完全排除未记录操作 | UNKNOWN |
| 控制表位于其他 schema，导致 `to_regclass('public....')` 为 null | 设计只定义 `public` 表；无其他 schema 证据 | UNKNOWN |
| 实时脚本误连另一库 | 当前只读身份断言为 `gcos_mvp05_s2_test`，历史多源同库；无旁证 | UNKNOWN |
| `sha_consistent=false` 或已有 attempt 为 FAILED | 原始 JSON 中两者均为 `null`，不是 `false` | UNKNOWN |

## 6. 对后续处理的约束

[VERIFIED] 本任务不得补建控制表、不得回填 APPLIED 行、不得重放 0014/0014a、不得清理或重置数据库。

[INFERRED] 若创始人接受外部账本口径，应把“库内控制表缺失”作为显式例外写入后续验收口径，并用只读结构复核补强当前态证据。

[INFERRED] 若创始人要求库内账本作为放行条件，必须另案授权受控补建/回填方案；该方案必须证明不重放 Migration、不改变业务对象、不伪造历史时间，并保留 Fail-Closed 门禁。
