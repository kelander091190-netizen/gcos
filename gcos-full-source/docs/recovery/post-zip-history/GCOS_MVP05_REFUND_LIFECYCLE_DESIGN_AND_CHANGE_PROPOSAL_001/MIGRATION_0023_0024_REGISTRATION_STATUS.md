# Migration 0023 / 0024 Registration Status — GCOS-MVP05-REFUND-LIFECYCLE-DESIGN-AND-CHANGE-PROPOSAL-001

生成时间：2026-12-03
方法：只读核对权威控制 SQL、baseline extension、隔离库运行验收报告与注册 extension。未连接任何数据库、未执行 SQL。

## 1. 直接结论

| 问题 | 答案 | 依据强度 |
|------|------|----------|
| 0023/0024 源码是否存在？ | 是，`infrastructure/db/0023_*` / `0024_*` Up+Down 齐备 | 文件存在，一手 |
| 0023/0024 是否已在**权威 V2 台账**注册？ | **否**。权威控制 SQL 与 baseline extension 均不含 0023/0024 注册数据 | 全文检索 + 硬校验，一手 |
| 0023/0024 是否在隔离 PG16 测试库执行过？ | 是，经独立 registry extension 追加注册后执行 Up（0024 有完整 Up→Down→Up 生命周期） | 运行验收报告，一手 |
| 0023/0024 是否在生产环境执行？ | 无证据；本任务不接触生产 | 范围内无证据 |
| 隔离库的 extension 注册是否等于权威注册？ | **不等于**。extension 明示"不修改冻结控制 SQL"，且不在 `infrastructure/db/` 冻结序列 | 文件头原文，一手 |

## 2. 权威 V2 台账的构成与边界

### 2.1 权威控制 SQL
`infrastructure/db/postgres_migration_ledger_control_v2.sql`：
- 文件头：`FILE CREATION ONLY. NOT EXECUTED. NO DATABASE CONNECTION.`；`AUTHORITATIVE CONTROL SOURCE UNDER DR-MLR-ROUNDTRIP-001 OPTION B`。
- `postgres_migration_ledger_control.sql`（旧版）明确标注为 `HISTORICAL — NOT AUTHORITATIVE`。
- `:28` `-- Single authoritative registry for 0001-0022.`
- `:653` `-- Single authoritative registry seed: 0001-0022, 48 rows.`
- registry seed 实际最大项：`:688` `0022_bridge_quote_optional:UP`（step_order 24）、`:689` 对应 DOWN。
- **全文检索 `0023` / `0024` 出现次数 = 0**。

### 2.2 baseline extension
`infrastructure/db/postgres_migration_ledger_control_v2_baseline_extension.sql`：
- 文件头：`EXTENSION ONLY. NOT A FROZEN MIGRATION. NOT EXECUTED BY THIS FILE.`；由 executor 在 `--restore-baseline` 模式安装。
- 注释：`baseline state: all 24 registered migration IDs, including NOT_APPLIED`。24 IDs × 2 direction = 48 rows。
- **全文检索 `0023` / `0024` 出现次数 = 0**；它只定义状态模型（`APPLIED/SUPERSEDED/NOT_APPLIED/NOT_VERIFIED`）与 abort/restore 函数，不含 0023/0024 数据。
- 权威 baseline 恢复过程有硬校验 `24 IDs / 48 rows`，结构上无法容纳 0023/0024。

### 2.3 权威派生视图
`docs/MIGRATION_EXECUTION_LEDGER_V2.md`（权威派生）：列出 48 行 registry seed，止于 0022；无 0023/0024。

## 3. 隔离库运行态的注册（非权威）

| 文件 | 位置 | 作用 |
|------|------|------|
| `0023_REGISTRY_EXTENSION_V2.sql` | `docs/recovery/post-zip-history/GCOS_MVP05_PAYMENT_EVENT_PERSISTENCE_PG16_RUNTIME_VALIDATION_001/` | 在隔离库经 V2 正式函数追加 0023 两行（step_order 25） |
| `0024_REGISTRY_EXTENSION_V2.sql` | `docs/recovery/post-zip-history/GCOS_MVP05_FINANCIAL_LEDGER_PG16_RUNTIME_VALIDATION_001/` | 追加 0024 两行（step_order 26） |
| `0023_REGISTRY_EXTENSION.log` / `0024_REGISTRY_EXTENSION*.log` | 同目录 | 执行日志 |

两者文件头原文一致：
> `This file does NOT modify the frozen successor control SQL or baseline extension. It only adds the two 00XX registry rows required by the formal V2 ledger functions.`

运行态结果（0024 验收报告 `:210`）：`registry=52, current=26, applied=26, attempts=3, blocking=0`。即隔离库中 48 + 4 = 52 行，0023/0024 当前方向 UP。

**关键区分**：这是**隔离测试库的运行态**，不是权威控制源。权威执行器 `scripts/migration_ledger_executor_v2.py` 以冻结控制 SQL 为注册源，无 extension 感知；在新库按权威源安装时，只会得到 48 行（0001–0022），不会自动包含 0023/0024。

## 4. 时间线澄清（避免误读）

| 阶段 | 报告 | 声明 | 解读 |
|------|------|------|------|
| 早期 | `GCOS_MVP05_PAYMENT_EVENT_PERSISTENCE_POSTGRES_001/FINAL_ACCEPTANCE_REPORT.md:3,113` | "0023 未登记 Migration Ledger；PG16 未验证" | 源码阶段，尚未授权隔离库执行 |
| 早期 | `GCOS_MVP05_FINANCIAL_LEDGER_FOUNDATION_001/FINAL_ACCEPTANCE_REPORT.md:21,166` | "0024 未执行/草案 DO NOT EXECUTE" | 同上 |
| 后续 | `GCOS_MVP05_PAYMENT_EVENT_PERSISTENCE_PG16_RUNTIME_VALIDATION_001` | 0023 隔离库执行 + extension 注册 | 授权隔离库阶段 |
| 后续 | `GCOS_MVP05_FINANCIAL_LEDGER_PG16_RUNTIME_VALIDATION_001/PG16_RUNTIME_ACCEPTANCE_REPORT.md` | 0024 隔离库执行 + extension 注册，PASS | 授权隔离库阶段 |
| 本任务 | 本文件 | 权威 V2 台账仍未注册 0023/0024 | 权威控制源视角，与上述不矛盾 |

## 5. 对 Migration 0025 的影响

- 0025 将延续 0023/0024 的模式：先有源码文件，再在隔离库通过**新的独立 registry extension**（step_order 27）注册与执行。
- **不得**修改冻结控制 SQL 把 0025 写入 seed（禁止改 0001–0024 及冻结控制源）。
- 0025 注册与执行需单独授权；本任务仅提案，不执行。
- 权威台账要真正纳入 0023/0024/0025，需创始人裁定一个"权威控制源升版"路径（见 `DECISION_REQUESTS.md` DR-REF-008）。

## 6. 核对结论

`MIGRATION 0023/0024 AUTHORITATIVE REGISTRATION STATUS: NOT REGISTERED IN FROZEN V2 CONTROL SQL; RUNTIME-REGISTERED IN ISOLATED PG16 VIA NON-AUTHORITATIVE EXTENSION; PRODUCTION EXECUTION: NO EVIDENCE.`
