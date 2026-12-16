# DECISION_REQUEST_MIG_LEDGER_0056_0057

| 字段 | 内容 |
| --- | --- |
| 决策编号 | `DECISION_REQUEST_MIG_LEDGER_0056_0057` |
| 提出日期 | 2026-12-16 |
| 触发章节 | 任务书 V2.0 §3（仅 7 类情形可提决策请求：权威编号/账本登记无法确定） |
| 当前状态 | **等待创始人决定（不阻塞隔离验证已完成部分）** |
| 关联文件 | `infrastructure/db/0056_phase_unified_tenant_isolation.sql`、`0056_*.down.sql`、`0057_phase_unified_platform_permission_restore.sql`、`0057_*.down.sql`、`scripts/unified_0056_0057_db_verify.sh`、`MIGRATION_EXECUTION_REPORT.md` |

## 1. 问题

任务书授权"建追加 Migration、在隔离 PG16 执行 Up/Down/ReUp 并更新本地/隔离测试 Migration Ledger"，但权威 Migration Ledger 状态为：

- `docs/MIGRATION_LEDGER_AUTHORITY_STATUS.md`：`SUCCESSOR_V2_AUTHORITATIVE`，控制源 `infrastructure/db/postgres_migration_ledger_control_v2.sql`（SHA256 `a1ee16cadfd03d1cfd5099338fe74d3d961128f5582d92a72a4e0a5df09c62c2`）；`PHASE A` 完成、`PHASE B: NOT AUTHORIZED`。
- `scripts/migration_ledger_executor_v2.py:35-37`：Phase B 需要创始人聊天批准、批准登记、唯一目标库、环境变量与在线预检，本轮均未提供。
- V2 账本 seed 仅 0001–0022；现有文件 0052–0055 亦未注册。上一包 DR-MIG-04 明确禁止按文件名推定 "0056 可用"。

因此无法在权威流程内为新 Migration 获取正式 ID 与写入 APPLIED 登记。

## 2. 源码/文档路径与片段

- `docs/MIGRATION_LEDGER_AUTHORITY_STATUS.md` §6：`PHASE B: NOT AUTHORIZED`
- `scripts/migration_ledger_executor_v2.py:35-37`
- `docs/internal-readiness/aftersales-operations-tenant-security/MIGRATION_DECISION_REQUESTS.md`（DR-MIG-04）
- `docs/internal-readiness/aftersales-operations-tenant-security/evidence/db/PROPOSED_NOT_APPLIED/DR_MIG_01..03.sql`

## 3. 调用链/表结构/RLS/API 契约/现有测试

与 DR-MIG-01/02/03/06 相同：三表 `order_access` / `ops_dispute` / `ops_dispute_evidence` 启用 FORCE RLS；`gcos_order_access_resolve` definer 函数；`gcos_platform_role_permissions` 恢复矩阵。API 调用点 `order.service.ts:resolveAccess`、Ops 持久化适配器已同步修改。现有验证：`evidence/db/unified_0056_0057_verify.log`（PASS=86 FAIL=0）。

## 4. 方案

- **方案 A（本轮实际采用，临时）**：文件按现有最大序号顺延为 0056/0057；仅在隔离 scratch 库执行并以其日志为证据；不改控制源、不写 APPLIED；本决策请求登记待办。优点：满足任务书"隔离 PG16 真实执行"，不破坏账本权威；缺点：0056/0057 尚未在 V2 账本登记（与 0052–0055 同样处于未注册态）。
- **方案 B（推荐后续）**：创始人批准 Phase B，并同时把 0052–0057 纳入 successor 注册流程（给出正式 ID/哈希/前置检查/执行环境）；由 `migration_ledger_executor_v2.py` 在指定的唯一隔离验证库逐一登记并生成新的 `MIGRATION_EXECUTION_LEDGER_V2.md` 派生视图与校验。风险：需更新控制源（会产生新的控制源 SHA），需处理 0052–0055 历史缺口。
- **方案 C**：将 0056/0057 合并进新控制源 seed 并重签基线（更激进）。风险：改变权威基线哈希与审计历史，不推荐。

## 5. 迁移影响

- 方案 A：无新增账本写入；文件已存在，冻结 119 文件聚合哈希不变。
- 方案 B：控制源变更需独立评审 + 重新冻结；执行器 Phase B 需唯一目标库（建议专用 `gcos_ledger_phase_b_pg16`）与批准记录。

## 6. 推荐

采用 **方案 A 过渡 + 方案 B 尽快补齐登记**。在 B 获批前，0056/0057 视为"隔离已验证、权威账本待登记"状态，商业发布门禁中 `MIGRATION_STATUS` 记为 `PASS_WITH_GAPS`。

## 7. 被阻断工作

- 权威账本 `APPLIED` 记录与 `docs/MIGRATION_EXECUTION_LEDGER_V2.md` 更新。
- 任何依赖账本的发布/合规证明（`verify-migration-ledger-v2.py` 对 0056/0057 的覆盖校验）。
- 其余已授权工作（安全修复、单测、隔离验证）**未被阻断**，已继续完成。
