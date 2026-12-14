# Phase 11 Security and Reliability Closure

任务编号：`GCOS-PHASE11-AIRWALLEX-FIRST-COMMERCIAL-READINESS-001`

## 1. 结论

- `D1 Ops 幂等性: PASS`
- `D2 Merchant Tenant 归属: PASS`
- `D3 MFA 恢复安全: PASS_WITH_GAPS → 已修复两项真实技术缺口，剩余为产品授权边界`
- `PHASE11_SECURITY_RELIABILITY: PASS_WITH_GAPS`
- `COMMERCIAL_RELEASE: NOT_READY`

详细只读审计：`PHASE11_RELIABILITY_AUDIT.md`。

## 2. D1 Ops 幂等性

结论：`PASS`，无需强制把 `idempotencyKey` 改为 required。

证据与理由：

- `OPS_OWNER_IDEMPOTENCY_KEY` / `auto:<sha256>` 已为缺省幂等提供稳定缺省值；optional 字段不会导致空键重复。
- 买家、商户 create 请求入口已覆盖；平台无 create 入口。
- Migration 0035 唯一约束 `(scope, principal_id, tenant_key, operation, idempotency_key)` 生效。
- 同键重放返回原结果，不重复写业务、审计或 Outbox；同键不同摘要返回冲突。
- PRE_COMMIT / POST_COMMIT 崩溃、跨租户、跨操作、Worker 重启证据见 Phase 10。
- 0035 无 RLS 是刻意设计：buyer 无 tenant_id，且无列表/读取 API；服务层通过 `withTenant` / scope / principal 约束隔离，不伪造 tenant_id。

未修改 0035 或相关语义。

## 3. D2 Merchant Tenant 归属

结论：`PASS`，未发现 user_id / tenant_id 混淆。

- `merchantActor(tenantId, userId)` 中 `actor.id` 明确是 tenantId，`role` 才是 userId。
- SessionGuard 从 membership 派生 tenant，并复核会话/membership 关系。
- Phase 10 A2 的 tenant/user fixture 与跨租户隔离证据一致。
- 本阶段不替换 actor 语义；未来若引入多租户成员切换，必须重新审计 actor 构造。

## 4. D3 MFA 恢复安全

### 4.1 已确认的原有缺口

审计报告确认两项真实技术缺口：

1. `reviewMfaRecovery()` 的审批 SQL 未带 `expires_at > now()`，过期 PENDING 请求可被标成 APPROVED，完成阶段才失败。
2. 审批/完成的状态变更与审计写入不在同一事务，进程崩溃可能形成“状态已变但审计缺失”。

### 4.2 已实施修复

仅修改 `apps/api/src/auth/account-security.service.ts`：

1. `audit()` 接受可选 `PoolClient`，允许在同一事务写 `auth_security_event`
2. `reviewMfaRecovery()`：
   - `SELECT ... FOR UPDATE` 读取 `user_id, status, expires_at`
   - 自审拒绝仍保留
   - 非 PENDING 请求 409
   - 过期请求返回 `MFA_RECOVERY_REQUEST_EXPIRED`
   - 状态更新 SQL 增加 `AND expires_at > now()`
   - 审批审计写入同一 client 事务，随后 COMMIT
3. `requestMfaRecovery()`：请求落库与 `MFA_RECOVERY_REQUESTED` 审计同一事务。
4. `completeMfaRecovery()`：`MFA_RECOVERY_COMPLETED` 审计移入 COMMIT 前同一事务。

新增 API-local 错误码：`MFA_RECOVERY_REQUEST_EXPIRED`。未改共享 ErrorCode、冻结守卫或 MFA 商业 enforce。

### 4.3 验证

| 验证 | 结果 |
| --- | --- |
| `provider-foundation.test.ts` 静态断言审批 SQL 与事务内审计 | PASS |
| Phase 10 `P10_B_MFA_SECURITY_AUDIT.py` 真实 API 10 项 | PASS（修复后复跑） |
| `P11_D_MFA_EXPIRY_GUARD.py` 过期 PENDING 不被 APPROVED、无审批审计、源码守卫存在 | PASS |

Phase 10 原审计的 `expired: NOT_SUPPORTED` 现在由 P11 守卫关闭；不修改原证据断言方向。

### 4.4 剩余边界

- 平台账号自助恢复完成端点是否纳入范围，需产品/授权方确认；本阶段未擅自扩展。
- 生产邮件、实名复核、工单系统、商业化 MFA enforce 仍未授权。

## 5. Provider Webhook 安全

- 验签前不落事件 payload。
- 无 secret：`NOT_CONFIGURED`。
- 未配置显式签名模式：`PENDING_PROVIDER_CONFIRMATION`，不猜测签名串。
- 事件租户由 SECURITY DEFINER 解析器从已绑定账户解析。
- Webhook 事件与 Outbox 同事务（postgres 模式）。
- 事件 ID 唯一去重；乱序事件不推进终态；未知事件 fail closed。
- Webhook 永远不是权威资金证据，必须 retrieve / reconciliation。

## 6. 冻结边界确认

未修改：

- `session.guard.ts` / `platform.guard.ts`
- PAY-SM、`payment.ts` / `webhook.ts` / `amount.ts`
- Checkout、Refund、FeeLine、Financial Ledger
- 0006 / 0013 / 0014 / finalize 签名与 intent 白名单
- 0030–0035 冻结语义
- 默认 `OPS_PERSISTENCE_MODE` / `ACCOUNT_LIFECYCLE_PERSISTENCE_MODE` / `MFA_ENFORCEMENT_MODE`

未连接生产数据库、真实 Provider、真实资金或真实身份资料。
