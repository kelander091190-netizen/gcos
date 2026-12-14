# Phase 11 工作流 D：Phase 10 剩余可靠性审计

任务：`GCOS-PHASE11-RELIABILITY-AUDIT-001`  
工作区：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`  
性质：只读审计。未修改源码、未执行迁移、未连接生产库、未运行生产写操作、未新建备份。本文是唯一产出文件。

## 结论总览

| 项 | 结论 | 是否发现真实缺陷 |
|---|---|---|
| D1 Ops 幂等性 | **PASS**（create-request 幂等实现范围内） | 否 |
| D2 Merchant Tenant 归属 | **PASS** | 否，未发现 user_id / tenant_id 混淆 |
| D3 MFA 恢复安全 | **PASS_WITH_GAPS** | 是：2 项已确认技术缺口 + 1 项边界确认项 |

总判定：`PHASE11_RELIABILITY_AUDIT: PASS_WITH_GAPS`。商业发布边界不变：`COMMERCIAL_RELEASE: NOT_READY`。

---

## D1 Ops 幂等性

### 结论

`OPS_IDEMPOTENCY_CREATE_REQUEST: PASS`。  
`OPS_IDEMPOTENCY_OVERALL_SCOPE: PASS_WITH_GAPS`（仅因既有范围限制：默认 memory、非 create 操作未纳入；不属于本次缺陷）。

### 证据与判定

1. **数据库唯一约束与权限**
   - `infrastructure/db/0035_ops_idempotency.sql:11-26` 建立 `ops_idempotency_request`，唯一键为 `(scope, principal_id, tenant_key, operation, idempotency_key)`；`request_hash` 为 64 位小写 SHA-256。
   - `infrastructure/db/0035_ops_idempotency.sql:31-36` 仅授予 `gcos_app` / `gcos_test_app` `SELECT, INSERT`，无 `UPDATE/DELETE/TRUNCATE`；表注释明确说明不启用 RLS 的理由。
   - `docs/internal-readiness/phase10/runtime/P10_A_OPS_IDEMPOTENCY.evidence.json:126-136` 记录直接重复 INSERT 触发 `ops_idempotency_request_uq` 且零持久化。

2. **幂等声明与同键重放**
   - `apps/api/src/ops/persistence/postgres-ops-store.ts:114-119` 对业务 payload 排序后生成 canonical SHA-256。
   - `apps/api/src/ops/persistence/postgres-ops-store.ts:126-164` 使用 `INSERT ... ON CONFLICT DO NOTHING RETURNING id` 作为唯一并发闸门；冲突后读取原 `result_ref` 与 `request_hash`。
   - 同键同摘要：`postgres-ops-store.ts:181-183`、`246-248` 回滚并直接返回原结果，不写业务行、审计或 Outbox。
   - 同键不同摘要：`postgres-ops-store.ts:157-162` 抛 `OPS_IDEMPOTENCY_CONFLICT`，由 `ops.http.ts` 映射为 409；证据 `P10_A_OPS_IDEMPOTENCY.evidence.json:41-51`、`P10_A2_MERCHANT_IDEMPOTENCY.evidence.json:29-36`。
   - 并发 2/10/50 与商户 10 并发均只产生一个业务结果：`P10_A_OPS_IDEMPOTENCY.evidence.json:52-90`、`P10_A2_MERCHANT_IDEMPOTENCY.evidence.json:47-55`。

3. **Outbox / 审计事务一致性**
   - `postgres-ops-store.ts:167-223`、`225-291`：claim、业务行、`ops_audit_entry`、`ops_outbox_entry` 在同一个 `PoolClient` 事务内，并在 `COMMIT` 前执行 `preCommitFaultHook`，`COMMIT` 后执行 `postCommitFaultHook`。
   - 异常路径统一 `ROLLBACK` 并释放连接：`postgres-ops-store.ts:217-221`、`285-289`。
   - `apps/api/src/ops/persistence/ops-atomic.service.ts:68-96`：replay 不增加 `committedWrites`，避免把重放误计为新写入。
   - 崩溃窗口证据：`P10_A_OPS_IDEMPOTENCY.evidence.json:91-125` 中 PRE_COMMIT 无孤儿 claim，POST_COMMIT 重试返回原结果；Outbox 4 个 ID 全 SENT 见 `docs/internal-readiness/phase10/OPS_IDEMPOTENCY_EVIDENCE.md:57-76`。

4. **入口覆盖**
   - 买家争议：`apps/api/src/ops/buyer-ops.controller.ts:44-80`，传入 `dto.idempotencyKey`。
   - 买家工单：`apps/api/src/ops/buyer-ops.controller.ts:152-188`。
   - 商户工单：`apps/api/src/ops/merchant-ops.controller.ts:88-125`，同一 `OpsAtomicService.createTicket()` 路径，`ownerScope='MERCHANT'`、`tenantId=actor.id`，证据 `P10_A2_MERCHANT_IDEMPOTENCY.evidence.json:57-80`。
   - 平台入口：`apps/api/src/ops/platform-ops.controller.ts:193-340` 只处理既有对象的 assign/start/reply/resolve/close/reopen，没有 create-request 入口，因此不需要新增 0035 幂等键；不能把“未覆盖平台 create”判为缺陷。

5. **optional `idempotencyKey` 风险评估**
   - DTO 在 `apps/api/src/ops/dto/ops.dto.ts:32-36`、`86-90` 将 key 定义为可选，且限制 `^[A-Za-z0-9._:-]{1,128}$`。
   - 未提供时 `postgres-ops-store.ts:128` 使用 `auto:<canonical request sha256>`；相同请求仍确定性复用，随机重试不会形成新业务行。
   - 因此 optional 不会削弱默认幂等性；改为 required 会破坏既有调用方兼容性且无安全收益。**不建议改 required**。
   - 跨租户结果引用：`tenant_key = tenantId ?? 'GLOBAL'`（`postgres-ops-store.ts:133`），跨买家由 `principal_id` 隔离，跨商户由 `tenant_key` 隔离；证据 `P10_A_OPS_IDEMPOTENCY.evidence.json:152-175`、`P10_A2_MERCHANT_IDEMPOTENCY.evidence.json:37-45`。

6. **0035 无 RLS 的服务层保护**
   - `apps/api/src/auth/session.guard.ts:49-115` 从会话派生 `userId/tenantId` 并复核 membership；`apps/api/src/ops/merchant-ops.controller.ts:31-37` 只从 `req.auth` 构造 actor。
   - `apps/api/src/ops/ops.types.ts:3-22` 明确 actor 永不来自 DTO；`ops.dto.ts:15-19` 明确排除客户端 `tenant_id/buyerRef/actor/role` 字段。
   - 0035 无列表/读取 API；`result_ref` 只在同一 scope/principal/tenant/operation/key 命中时返回。防护成立。

### 真实缺陷

未发现。`W-P10-001/003/004` 是已登记的范围限制，不是本次实现缺陷。

### 最小修复建议

无需修复。若未来启用在线 postgres cutover，需单独授权并重新验证 `OPS_PERSISTENCE_MODE` 切换；不要在本轮把 optional key 改成 required，也不要扩展幂等表到 append/status 操作。

---

## D2 Merchant Tenant 归属

### 结论

`MERCHANT_TENANT_OWNERSHIP: PASS`。  
`ownerScope='MERCHANT'`、`tenantId=actor.id` 是正确设计；未发现用户 ID 与 Tenant ID 混淆。

### 证据与判定

1. **actor.id 的实际语义**
   - `apps/api/src/ops/ops.types.ts:20-22`：`merchantActor(tenantId, userId)` 返回 `{ scope: 'MERCHANT', id: tenantId, role: userId }`。商户 actor 的 `id` 明确是租户 ID，实际操作人是 `role`。
   - `apps/api/src/ops/merchant-ops.controller.ts:31-37`：从 `req.auth.tenantId` 与 `req.auth.userId` 构造该 actor，二者独立取值。
   - `apps/api/src/ops/persistence/postgres-ops-store.ts:130-132`：幂等 principal 对 MERCHANT 取 `actor.role`（操作用户），`tenant_key` 取 `tenantId`，未把用户 ID 当租户 ID。

2. **数据库关系与授权路径**
   - `infrastructure/db/0001_auth_tenant.sql:32-40`：`app_session.user_id` 与 `app_session.tenant_id` 是两个独立 `CHAR(26)` 字段，前者外键到 `app_user(id)`。
   - `infrastructure/db/0001_auth_tenant.sql:54-69`：`tenant.id` 是主键，`owner_user_id` 外键到 `app_user(id)`；`membership` 主键是 `(tenant_id, user_id)`。
   - `apps/api/src/auth/auth.service.ts:180-229`：登录 tenant 由 `membership.tenant_id` 服务端解析，并写入 session；不是从请求体取。
   - `apps/api/src/auth/session.guard.ts:79-115`：每个商户请求在 tenant RLS 上下文中复核 membership 与 tenant status。
   - `infrastructure/db/0035_ops_idempotency.sql:16-25`：`tenant_id CHAR(26)` 与 `tenant_key` 分别保留真实租户 ID 与隔离键。

3. **运行态证据**
   - `docs/internal-readiness/phase10/runtime/P10_A2_MERCHANT_IDEMPOTENCY.evidence.json:6-10`：tenant1/tenant2 与 user1/user2 是四个不同 ULID。
   - 同文件 `:38-45`：不同租户使用同一 key 得到独立 ticket 与独立 claim；`:65-77`：API 返回 `ownerScope: 'MERCHANT'`。
   - `apps/api/src/ops/merchant-ops.controller.ts:101-104`：`ownerScope='MERCHANT'`、`ownerId=actor.id`、`tenantId=actor.id` 三者均指向 tenant，与 `ops.ticket.service.ts:49` 的 `ticket.ownerId !== actor.id` 归属校验一致。

### 真实缺陷

未发现。没有证据表明用户 ID 被当作 Tenant ID，或反向混淆。

### 最小修复建议

无需修复。建议保留 `merchantActor(tenantId, userId)` 的注释语义；未来若引入多租户成员切换，必须重新审计 actor 构造而不是直接替换 `tenantId=actor.id`。

---

## D3 MFA 恢复安全

### 结论

`MFA_TOKEN_SECURITY: PASS`  
`MFA_APPROVAL_SEPARATION: PASS`  
`MFA_RECOVERY_ATOMICITY: PASS`  
`MFA_SESSION_REVOCATION: PASS`  
`MFA_RECOVERY_SECURITY: PASS_WITH_GAPS`

现有 Phase 10 判定 `PASS_WITH_GAPS` 的已登记原因是：真实邮件/短信未接入、实名人工复核与工单未接入、MFA enforce 未授权、恢复码耗尽特殊人工复核未扩展（`docs/internal-readiness/phase10/MFA_RECOVERY_SECURITY_AUDIT.md:69-75`）。本次另发现两项真实技术缺口和一项边界确认项。

### 已验证存在的防护（不重复建设）

- Token 只存 SHA-256、30 分钟 TTL：`apps/api/src/auth/account-security.service.ts:23-27`、`387-429`；`infrastructure/db/0034_phase9_mfa_recovery_request.sql:12-26`；证据 `P10_B_MFA_SECURITY_AUDIT.evidence.json:5-13`。
- 申请人与审批人职责分离：平台审批端点 `apps/api/src/platform/platform-auth.controller.ts:109-126` 带 `platform:account:recovery-approve`；服务层自审拦截 `account-security.service.ts:448-456`；证据 JSON `:42-49`。
- 审批权限最小集：`infrastructure/db/0033_phase9_legal_hold_permission.sql:17-30` 仅 OWNER/ADMIN 持有 `recovery-approve`，SUPPORT/VIEWER 不持有；SUPPORT 403 证据 `P10_B...:34-41`。
- 重复审批被状态机拒绝：`account-security.service.ts:458-468` 的 `WHERE status='PENDING_MANUAL_REVIEW'`；证据 JSON `:34-41`。
- Token / 恢复码原子消费与事务：`account-security.service.ts:494-555`，其中 email token `510-519`、恢复码 `520-533` 均为单语句条件 UPDATE 加 RETURNING；常规 MFA 校验同样使用原子 UPDATE `601-618`；并发完成只有一个成功见证据 JSON `:57-66`。
- 恢复码销毁与会话撤销：`account-security.service.ts:543-550` 删除该用户全部恢复码并撤销全部未撤销会话；重放拒绝见证据 JSON `:67-76`。
- 账户状态防泄露：`account-security.service.ts:395-429` 对未知用户/无 MFA 用户返回同构响应，仅真实启用 MFA 的用户落 recovery 行；`/auth/mfa/recovery/request` 有 3/h 限流（`account-security.controller.ts:161-174`）。
- 平台与商户边界：审批 DTO 只允许 decision/reason/evidenceRef（`platform-auth.controller.ts:21-25`），审批人无法接触 email token 或恢复码；完成入口使用商户 `SessionGuard` 且 `userId` 来自会话（`account-security.controller.ts:180-198`），证据 JSON `:77-83` 跨用户完成被拒。

### 已确认技术缺口

**D3-GAP-01：过期的恢复请求仍可被审批。**  
证据：`reviewMfaRecovery()` 在 `account-security.service.ts:450-465` 只读取 `user_id` 做自审判断，并以 `WHERE id=$1 AND status='PENDING_MANUAL_REVIEW'` 更新状态，未带 `expires_at > now()`；而 `expires_at` 只在 `completeMfaRecovery()` 的 `:506-509` 检查。运行脚本 `docs/internal-readiness/phase10/runtime/P10_B_MFA_SECURITY_AUDIT.py:208-217` 验证的是 email token 过期，不是 recovery request 过期（证据 JSON `:19` 记录 `expired: NOT_SUPPORTED`）。  
影响：已过期的 PENDING 请求可被标成 `APPROVED` 并写入 `MFA_RECOVERY_APPROVED:SUCCESS` 审计，随后完成阶段才报 409；状态与审计对“可恢复性”产生误导。不构成越权绕过。  
最小修复：在 `reviewMfaRecovery()` 的状态更新 SQL 加 `AND expires_at > now()`；对已过期请求返回新的 409 `MFA_RECOVERY_REQUEST_EXPIRED`；如需状态可见，可另由后台任务把过期 PENDING 标为 `EXPIRED`，但本轮最小修复不需要新 Migration。

**D3-GAP-02：恢复审批/完成的审计写入不在同一事务。**  
证据：`reviewMfaRecovery()` 先 `pool.query(UPDATE ...)`（`:458-465`）再 `await this.audit(...)`（`:469-477`）；`completeMfaRecovery()` 在 `:555` `COMMIT` 后才在 `:566-573` 写 `MFA_RECOVERY_COMPLETED`。`requestMfaRecovery()` 的落库与审计也是两次独立 pool 查询（`:405-423`）。  
影响：若进程在状态提交后、审计写入前崩溃，会形成“状态已变更但审计缺失”的窗口；Phase 10 证据中的审计完整只说明正常路径通过（`P10_B...:67-76`）。  
最小修复：让 `audit()` 接受可选 `PoolClient`，在 review 的事务内写审计；在 completion 中把 `MFA_RECOVERY_COMPLETED` 移到 `:555` COMMIT 之前。事件类型与字段保持不变，避免扩大改动面。

### 边界确认项（不计为已确认缺陷）

平台账号自身具备 MFA enrollment 入口（`platform-auth.controller.ts:89-103`），但恢复完成入口只有 `/auth/mfa/recovery/complete`（`account-security.controller.ts:180-198`），使用 `SessionGuard`，而 `SessionGuard` 要求商户 membership（`session.guard.ts:79-115`）。平台审核端点只做审批。若产品要求平台账号也能自助完成设备丢失恢复，这是功能缺口；若平台账号恢复由线下流程处理，则属于已声明边界，需产品确认，不应在本轮擅自新增平台恢复端点。

### 最小修复建议汇总

1. 仅修改 `apps/api/src/auth/account-security.service.ts`：审批 SQL 增加过期条件；将相关审计写入纳入同一事务。
2. 新增针对“过期请求审批被拒”和“审计与状态同事务”的单元/静态测试；不改动已有 10 项运行证据的断言方向。
3. 平台自助恢复是否纳入范围需先由产品/授权方确认；不要在此审计中直接扩展端点。

---

## 冻结边界提醒

- 不得修改冻结守卫 `apps/api/src/auth/session.guard.ts` 与 `apps/api/src/platform/platform.guard.ts`；Phase 10 已确认其哈希与基线一致（`docs/internal-readiness/phase10/PHASE10_IMPLEMENTATION_REPORT.md:82`）。
- 不得触碰 PAY-SM、支付、退款、Checkout、D-7、FeeLine 语义，以及冻结 Migration SQL（尤其 0016/0017 及 S1 基线清单）；`apps/api/src/buyer/buyer-migrations.static.test.ts:49-75` 会校验冻结文件哈希。
- 本审计建议的最小修复只涉及 `account-security.service.ts` 事务与过期判断，不需要新 Migration、不需要改 RLS、不需要改默认 `OPS_PERSISTENCE_MODE` 或 `MFA_ENFORCEMENT_MODE`。
- 未授权前不得执行生产 Migration、在线 cutover、真实 Provider/资金/身份资料接入或永久删除。`docs/internal-readiness/phase10/PHASE10_GAP_REGISTER.md:35-37` 的边界继续有效。

## 最终状态

```text
D1_OPS_CREATE_REQUEST_IDEMPOTENCY: PASS
D2_MERCHANT_TENANT_OWNERSHIP: PASS
D3_MFA_TOKEN_SECURITY: PASS
D3_MFA_APPROVAL_SEPARATION: PASS
D3_MFA_RECOVERY_ATOMICITY: PASS
D3_MFA_RECOVERY_SECURITY: PASS_WITH_GAPS
PHASE11_RELIABILITY_AUDIT: PASS_WITH_GAPS
SOURCE_MODIFIED: NO
PRODUCTION_TOUCHED: NO
COMMERCIAL_RELEASE: NOT_READY
```
