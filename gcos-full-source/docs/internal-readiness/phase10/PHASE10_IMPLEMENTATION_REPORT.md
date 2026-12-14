# Phase 10 实施报告

任务编号：`GCOS-PHASE10-INTERNAL-RELIABILITY-CLOSURE-001`  
工作区：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`

## 1. 实施性质

本阶段是 Phase 9 之后的内部可靠性与安全闭合实施，不是生产发布授权。所有运行态证据来自隔离 PG16 容器 `gcos-mvp05-s2-pg16-test`、隔离库 `gcos_phase8_e2e_pg16_rt_001`、真实 API 进程端口 3102 与真实 Worker 进程。未连接生产数据库、真实 Provider、真实资金或真实身份资料。

实施前正式备份：`GCOS_BACKUP_20261207_022251`（34,465 文件 / 3,459,355,079 字节 / 20 ZIP / CRC PASS / 恢复样本 12/12 PASS / `PRUNE_SKIPPED`）。收尾正式完整备份：`GCOS_BACKUP_20261207_031520`（34,559 文件 / 3,471,062,127 字节 / 20 ZIP / CRC PASS / 恢复样本 12/12 PASS / `PRUNE_SKIPPED` / CURRENT 已更新）。

## 2. Workstream A：Ops 请求幂等性

### 2.1 数据库

新增：

- `infrastructure/db/0035_ops_idempotency.sql`
- `infrastructure/db/0035_ops_idempotency.down.sql`

0035 建立 `public.ops_idempotency_request`，以数据库唯一约束 `(scope, principal_id, tenant_key, operation, idempotency_key)` 作为并发保护，只存 canonical request SHA-256 摘要。`gcos_app` 仅 `SELECT, INSERT`，无 `UPDATE/DELETE/TRUNCATE`。未启用 RLS，原因在 `OPS_IDEMPOTENCY_DESIGN.md` 中说明。

0035 已在隔离库应用，并在 scratch 库 `gcos_phase10_migration_safety_001` 完成 Up/Down/Up 验证。

### 2.2 应用源码

修改：

- `apps/api/src/ops/dto/ops.dto.ts`：`CreateDisputeDto` / `CreateTicketDto` 新增 `idempotencyKey?: string`。
- `apps/api/src/common/api-error.ts`：新增 `OPS_IDEMPOTENCY_CONFLICT`。
- `apps/api/src/ops/ops.errors.ts`、`ops.http.ts`：新增领域错误与 409 映射。
- `apps/api/src/ops/persistence/postgres-ops-store.ts`：
  - `canonicalHash()` 生成 order-independent SHA-256。
  - `claimIdempotency()` 使用 `INSERT ... ON CONFLICT DO NOTHING RETURNING id`。
  - 同键同摘要 replay 返回原 `resultRef`，回滚且不写业务/审计/Outbox。
  - 同键不同摘要抛 `OPS_IDEMPOTENCY_CONFLICT`。
  - `createDispute()` / `createTicket()` 在同一事务中写 claim、业务行、审计和 Outbox。
  - 新增 COMMIT 后 `POST_COMMIT` 崩溃钩子，仅用于故障窗口验证。
- `apps/api/src/ops/persistence/ops-atomic.service.ts`：replay 不计入新增 committedWrites。
- `apps/api/src/ops/buyer-ops.controller.ts`：买家争议/工单传入 `dto.idempotencyKey`。
- `apps/api/src/ops/merchant-ops.controller.ts`：商户工单接入同一 `OpsAtomicService.createTicket()` 路径，传入 `ownerScope='MERCHANT'`、`tenantId=actor.id` 与 `idempotencyKey`。

### 2.3 测试

新增或修改：

- `apps/api/src/ops/persistence/phase10-ops-idempotency.test.ts`（6 tests）
- `docs/internal-readiness/phase10/runtime/P10_A_OPS_IDEMPOTENCY.py`（14/14 PASS）
- `docs/internal-readiness/phase10/runtime/P10_A2_MERCHANT_IDEMPOTENCY.py`（5/5 PASS）

## 3. Workstream B：MFA 恢复安全复核

- `apps/api/src/auth/account-security.service.ts`：新增 self-review 防护，申请人不得审批自己的恢复请求。
- `apps/api/src/common/api-error.ts`：新增 `MFA_RECOVERY_SELF_APPROVAL`。
- `apps/api/src/auth/phase10-mfa-review-separation.test.ts`（3 tests）。
- `docs/internal-readiness/phase10/runtime/P10_B_MFA_SECURITY_AUDIT.py`：10 项真实 API 检查全部 PASS。
- 修正测试正则误把 SHA-256 hex 当明文 token 的问题；业务存储语义未变。

## 4. Workstream C：Legal Hold 目标校验

- `apps/api/src/identity/postgres-account-lifecycle.store.ts`：`assertLegalHoldTarget()` 接受三类持久关系证据：membership、app_session、account_lifecycle；拒绝已删除 tenant/user 与任意 tenant/user 猜测。
- `apps/api/src/identity/phase10-legal-hold-target.test.ts`（3 tests）。
- `docs/internal-readiness/phase10/runtime/P10_C_LEGAL_HOLD_SECURITY_AUDIT.py`：9 项检查、10 个真实 HTTP 步骤全部 PASS。

## 5. Workstream D：Migration 治理

- `docs/MIGRATION_EXECUTION_LEDGER.md` 登记 0033/0034/0035 Up/Down。
- `docs/internal-readiness/phase10/runtime/P10_D_MIGRATION_33_34_35_LIFECYCLE.py` 完成隔离 scratch 库快照 → 基线 → Down 0035/0034/0033 → Up 0033/0034/0035 → 复验，共 10 步 PASS。
- `pnpm verify:migration-ledger` PASS，40 files。
- 为避免把可变执行账本误当冻结 SQL，`apps/api/src/buyer/buyer-migrations.static.test.ts` 明确豁免 `docs/MIGRATION_EXECUTION_LEDGER.md`；冻结 Migration SQL 与两个 Guard 文件未豁免。

## 6. Workstream E：合并证据与集中回归

- `P10_E_CONSOLIDATED_EVIDENCE.py` 合并 A/A2/B/C/D 证据并核对 4 个 Outbox ID 全部 SENT。
- `P10_E_SECURITY_REGRESSION.py` 15 项 PG16 安全断言 PASS。
- `P10_E_FROZEN_AND_SECRETS.py`：冻结守卫 2/2 匹配，514 个生产源码文件敏感信息扫描 0 hit。
- 全量测试、typecheck、lint、build、M0 baseline、Migration Ledger 均执行并通过。

## 7. 明确未修改

- 未修改 PAY-SM、支付、退款、Checkout、D-7、FeeLine 语义。
- 未修改 `session.guard.ts` / `platform.guard.ts`，哈希 2/2 与基线一致。
- 未修改默认模式：Ops 仍默认 `memory`，账户生命周期仍默认 `memory`，MFA 商业化 enforce 未启用。
- 未执行生产 Migration，未写生产数据库，未连接真实 Provider/资金/身份资料。
- 未删除历史备份、测试库或业务数据。

## 8. 最终状态

```text
OPS_IDEMPOTENCY: PASS
OUTBOX_ATOMICITY: PASS
MFA_RECOVERY_SECURITY: PASS_WITH_GAPS
LEGAL_HOLD_TARGET_VALIDATION: PASS
MIGRATION_0033_0034_0035: PASS
FULL_REGRESSION: PASS
DEFAULT_MODE_UNCHANGED: PASS
FROZEN_MODULES_INTEGRITY: PASS
PRODUCTION_DATABASE_TOUCHED: NO
REAL_PROVIDER_CONNECTED: NO
REAL_FUNDS_TOUCHED: NO
MFA_COMMERCIAL_ENFORCEMENT: NOT_AUTHORIZED

PHASE10_IMPLEMENTATION: PASS_WITH_GAPS
INTERNAL_RELIABILITY: PASS_WITH_GAPS
INTERNAL_READINESS: PASS_WITH_GAPS
COMMERCIAL_RELEASE: NOT_READY
```
