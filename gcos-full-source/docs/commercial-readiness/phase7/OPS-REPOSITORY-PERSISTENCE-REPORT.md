# Phase 7 — Ops 业务仓储持久化报告

任务编号：`GCOS-PHASE7-INTERNAL-PLATFORM-CLOSURE-001` / Workstream A

## 结论
`OPS_PERSISTENCE: PASS`（postgres 模式实现与隔离验证完成；默认 rollout 仍为 memory，见总报告边界）

## 从内存态到 PG 权威
Phase 6 的 `OpsMemoryStore`（Map）是 Ops 业务唯一权威，Outbox 事件虽已 PG 持久化但业务行不在 PG，无法与 outbox 同事务。Phase 7 新增 0032 业务表与 `PostgresOpsStore`，把真实写调用点（`BuyerOpsController`）切换到原子路径。

| 模式 | 业务权威 | Outbox | 说明 |
|---|---|---|---|
| memory | OpsMemoryStore | 内存 outbox | Phase 6 默认，行为不变 |
| shadow | OpsMemoryStore | 内存 outbox | 额外执行完整 PG 原子序列后 ROLLBACK，仅投影比较，不发双写权威 |
| postgres | 0032 PG 表 | 0031 PG 表 | 同事务提交，失败 fail-closed，单一权威 |

## 0032 新增表
`ops_dispute`, `ops_dispute_evidence`, `ops_ticket`, `ops_ticket_reply`, `ops_notification`, `ops_audit_entry`（Ops 域）+ `account_lifecycle`, `account_lifecycle_audit`（生命周期域，见生命周期报告）。
- 复用 0031 `ops_outbox_entry`，不重复建表；不修改 0006/0013/0014/0024/0030/0031。
- Buyer 争议/工单行 `tenant_id=NULL`，以 `buyer_ref` + scope 约束（对齐现有领域）。
- `gcos_app`：可变业务表 SELECT/INSERT/UPDATE；evidence/audit 只 SELECT/INSERT；无 DELETE。

## 迁移治理
- `infrastructure/db/0032_phase7_ops_lifecycle_persistence.sql`（Up）/ `.down.sql`（Down）。
- Down 只 drop Phase 7 新增对象，明确注释非空数据 Down 会丢失 Phase 7 行，不为形式 PASS 删除权威数据。
- 隔离 PG16 Up/Down/Up：`UP1=0 DOWN=0 UP2=0`，tables count=9（含复用的 outbox）。
- Down 后 `ops_outbox_entry` 保留（0031 对象未受影响）。

## 未关闭
- merchant/platform 侧 Ops 写调用点未在本次切换（Buyer 写路径已切）；全量 cutover 需单独授权。
- postgres 模式为离线验证态，真实 API 进程默认未切换。
