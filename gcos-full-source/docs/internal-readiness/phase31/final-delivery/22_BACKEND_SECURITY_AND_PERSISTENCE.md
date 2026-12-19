# Phase31 后端安全修复与 Ops/ADM-006 持久化交付报告

日期：2026-12-13  
执行人：backend-impl  
范围：`apps/api` 后端安全修复、Ops 持久化核查、ADM-006 feature flag 领域服务与 HTTP 调用链、幂等键修复。  
边界遵守：未改冻结文件/签名；未自建 identity 表；未改默认 `OPS_PERSISTENCE_MODE`；未做非原子双写；未 git commit/push；未触碰 `<BACKUP_ROOT>\CURRENT`。

---

## 1. 结论汇总

| # | 任务 | 状态 | 核心结果 |
|---:|---|---|---|
| 1 | WebsiteController 写操作角色/权限门 | FIXED | 15 个写 handler 全部绑定 merchant capability + `MerchantRoleGuard` |
| 2 | account_closure Owner 保护与 step-up 对象 | FIXED | 服务与 HTTP 双层仅允许 `MERCHANT_OWNER` |
| 3 | `loadInvitationEvents(undefined)` 跨租户裸查询 | FIXED | 强制 tenant ULID、`withTenant`、`tenant_id/tenant_key` 双过滤，缺 tenant fail-closed |
| 4 | 审计 `actor_role=OWNER` 硬编码 | FIXED | 实时查 `membership.role`，缺失/非法 fail-closed |
| 5 | 入驻申诉 SoD | FIXED | reviewer 从服务端 session actor + DB rejection event 派生，禁止自审 |
| 6 | 平台通知收件人硬编码 | FIXED | PLATFORM actor 个人 inbox；非平台触发走可配置 support queue，非法配置 fail-closed |
| 7 | incident 写操作权限位 + step-up | FIXED | `create/transition` 使用 `platform:refund:resolve` + `incident_mutation` step-up |
| 8 | Ops 六 Port 接 PG | BLOCKED / PARTIAL | 六 Port 仍全部 InMemory；仅存在 atomic PG partial path，不能冒充完整 PG 适配器 |
| 9 | ADM-006 feature flag 重设计 | PARTIAL | 领域服务、五维 scope、乐观锁、maker-checker、MFA、guard、evaluation endpoint 与单测已实现；三表、SRE DB 角色、durable adapter、运行时消费点仍 BLOCKED |
| 10 | 幂等键来自客户端 `x-request-id` | FIXED | `x-request-id` 仅 trace；`req.idempotencyKey` 服务端生成或严格校验，Ops 幂等调用全部改用它 |

---

## 2. 逐项修复前后

### Fix #1 — WebsiteController 写操作角色门（FIXED）

- 修复前：写接口仅经过 `SessionGuard`；FINANCE 可发布/回滚/删除页面。
- 修复后：所有写 handler 均声明 `@RequireMerchantPermission(...)` 与 `@UseGuards(MerchantRoleGuard)`。
  - CREATE：`apps/api/src/website/website.controller.ts:71`
  - UPDATE：`apps/api/src/website/website.controller.ts:80`
  - PUBLISH（publish/unpublish/rollback）：`apps/api/src/website/website.controller.ts:150`、`168`、`177`
  - DELETE：`apps/api/src/website/website.controller.ts:223`
  - SETTINGS_MANAGE：`apps/api/src/website/website.controller.ts:281`
  - 模块注入：`apps/api/src/website/website.module.ts:8`（import）与 providers 段。
- 单测：`apps/api/src/website/website-role-gate.test.ts:1-111`
  - 用 `Reflector` 校验 15 个写 handler 的真实 decorator metadata。
  - 用 fake Pool + 真实 `MerchantRoleGuard` 验证 FINANCE 全拒绝、OWNER 全允许、STAFF 可 publish 但不可 delete/settings。
  - 结果：4 passed。

### Fix #2 — 账户注销 Owner 保护（FIXED）

- 修复前：`assertMerchantLifecycleRole()` 接受 `MERCHANT_OWNER`/phantom `MERCHANT_ADMIN`，STAFF/FINANCE 可发起注销；step-up 仅绑定自身 MFA。
- 修复后：
  - 服务层仅允许 `MERCHANT_OWNER`：`apps/api/src/identity/account-lifecycle.ts:111`、`133`
  - HTTP 层 closure-request/verify/grace/close 增加 `MEMBER_MANAGE` + `@MerchantOwnerOnly()` + `MerchantRoleGuard`；closure-request/close 保留 `@RequireHighRiskStepUp('account_closure')`：`apps/api/src/identity/account-lifecycle.controller.ts:77-79`、`100`、`120`、`140-142`
  - guard 注入：`apps/api/src/identity/identity.module.ts`
- 单测：`apps/api/src/identity/account-closure-owner.test.ts:1-45` + `apps/api/src/identity/account-lifecycle.test.ts`
  - 拒绝 STAFF/FINANCE/ADMIN/VIEWER；在 MFA 前拒绝非 OWNER；校验四 handler 的 OWNER-only metadata。
  - 结果：10 passed（两文件合计）。

### Fix #3 — 跨租户 RLS 绕过（FIXED）

- 修复前：`loadInvitationEvents(undefined)` 走裸 `pool.query`，可全表扫描 `ops_idempotency_request`。
- 修复后：
  - 强制 tenant ULID 且缺 tenant 抛 `TEAM_TENANT_SCOPE_REQUIRED`：`apps/api/src/merchant/merchant-team.service.ts:191-195`
  - 查询置于 `withTenant(this.pool, { tenantId }, ...)`，SQL 同时过滤 `tenant_id=$1` 与 `tenant_key=$1`：`apps/api/src/merchant/merchant-team.service.ts:196-210`
  - token 查询按服务端邮箱精确 principal：`apps/api/src/merchant/merchant-team.service.ts:290`
  - `findInvitation` 签名及 `resend/cancel` 调用点均传 tenant scope。
- 单测：`apps/api/src/merchant/merchant-team-tenant-scope.test.ts:1-120`
  - 验证无裸 `LIKE 'team-invite:%'` 全表扫、SQL 双过滤、缺/非法 tenant fail-closed。
  - 结果：4 passed；连同 `merchant-team.service.test.ts` 18 passed。

### Fix #4 — 审计角色伪造（FIXED）

- 修复前：`audit()` 恒写 `actor_role=OWNER`。
- 修复后：同一 tenant context 查询 `membership.role`，用实时 DB 角色写入；角色缺失/非法抛 `TEAM_AUDIT_ROLE_UNRESOLVED`：`apps/api/src/merchant/merchant-team.service.ts:711-719`
- 单测：`apps/api/src/merchant/merchant-team-tenant-scope.test.ts`
  - 断言 insert 的 `$4` 是实时 DB `MERCHANT_STAFF`，不再是 OWNER。

### Fix #5 — 入驻申诉 SoD（FIXED）

- 修复前：`AppealDto` 接受客户端 `reviewerId/originalReviewerId`。
- 修复后：
  - DTO 仅保留 `reason`：`apps/api/src/merchant/onboarding.controller.ts`（`AppealDto`）
  - 服务从 `merchant_onboarding_event` 查最新 `to_status='rejected'` 的 `actor_id` 作为 original reviewer：`apps/api/src/merchant/onboarding.service.ts:378-386`
  - 无 rejection 记录 fail-closed；`input.actorId === originalReviewerId` 拒绝自审：`apps/api/src/merchant/onboarding.service.ts:380-392`
  - event evidence 写 `reviewer:${actorId}:original:${originalReviewerId}`：`apps/api/src/merchant/onboarding.service.ts:417`
- 单测：`apps/api/src/merchant/onboarding.service.test.ts`
  - 更新 appeal 测试为 fake DB event log；新增无 rejection fail-closed。
  - 结果：11 passed。

### Fix #6 — 平台通知收件人（FIXED）

- 修复前：12+ 处硬编码 `principalId: 'PLATFORM_SUPPORT'`，所有平台用户共享队列。
- 修复后：
  - 新增解析器：`apps/api/src/ops/ops.platform-recipient.ts:27`（配置读取）、`:40`（PLATFORM actor → 真实 userId；非平台触发 → 可配置 support queue）、`:55`（平台 inbox principal）。
  - 平台 controller 个人 inbox：`apps/api/src/ops/platform-ops.controller.ts:467`、`484`、`526`
  - 平台写入个人化：`apps/api/src/ops/platform-ops.controller.ts:186`、`234`、`341`、`431`、`512`
  - 服务/PG atomic path 可配置 support queue：`apps/api/src/ops/ops.dispute.service.ts:101,151`、`ops.ticket.service.ts:81`、`buyer-ops.controller.ts:135,182,289,335,408`、`merchant-ops.controller.ts:88,199,244,316`、`persistence/postgres-ops-store.ts:254,323,636`
- 保留全局队列原因：buyer/merchant 触发的通知没有平台 actor，服务端无法从 session 解析唯一平台收件人；保留单一 support queue，但 principal 来自 `OPS_PLATFORM_NOTIFICATION_PRINCIPAL`，非法值 fail-closed，不再硬编码。
- 单测：`apps/api/src/ops/tests/platform-recipient.test.ts:1-60`，6 passed；Ops notification/outbox 相关 18 passed。

### Fix #7 — incident 写操作 gate（FIXED）

- 修复前：incident create/transition 无独立写权限位、无 step-up。
- 修复后：
  - `create/transition` 增加 `@RequirePlatform('platform:refund:resolve')` 与 `@RequireHighRiskStepUp('incident_mutation')`：`apps/api/src/unified/incident.controller.ts:68-69`、`81-82`
  - 读接口 `list/get` 不加 step-up，仅保留既有读权限。
  - `incident_mutation` policy 的 `requiredPermission` 已与 controller 对齐为 `platform:refund:resolve`：`apps/api/src/auth/high-risk-operation.registry.ts:201-218`
  - operation 数 11 → 13：`apps/api/src/auth/mfa-policy.ts:31-34`
- 单测：`apps/api/src/unified/incident-write-gate.test.ts`、`apps/api/src/auth/phase18-step-up.test.ts`
  - 验证 metadata、registry binding 指向真实源码、总数 13。
  - 结果：12 passed（两文件合计）。

### Fix #8 — Ops 六 Port PG 接线（BLOCKED / PARTIAL）

- 核查结果：`apps/api/src/ops/ops.module.ts:64-76` 仍然将六个 Port 全部绑定到 InMemory：
  - `OPS_DISPUTE_REPOSITORY` → `InMemoryDisputeRepository`
  - `OPS_TICKET_REPOSITORY` → `InMemoryTicketRepository`
  - `OPS_NOTIFICATION_REPOSITORY` → `InMemoryNotificationRepository`
  - `OPS_OUTBOX_REPOSITORY` → `InMemoryOutboxRepository`
  - `OPS_ADMIN_REPOSITORY` → `InMemoryPlatformAdminRepository`
  - `OPS_AUDIT_REPOSITORY` → `InMemoryOpsAuditRepository`
- 已有但不等价：`PostgresOpsStore` / `OpsAtomicService` / `PostgresOutboxWriter` / `PostgresOpsReadStore` 提供 dispute/ticket mutation、outbox、audit 的 atomic partial path 与 read store；并未实现六个 repository port 的 PG adapter，不能声称六 Port 已接 PG，也不能做非原子双写冒充原子。
- 最小适配器方案（未实施，避免假空实现）：
  1. 为六个 Port 各实现 `Postgres*Repository implements *RepositoryPort`，统一从 `DATABASE_POOL` 获取连接。
  2. 平台/全局写路径使用 `withTenant` 或 SECURITY DEFINER，tenant-scoped 表强制 `tenant_id` + RLS context。
  3. 对 dispute/ticket 写路径复用 `OpsAtomicService`/`PostgresOpsStore` 的 transaction helper；admin/notification/outbox/audit 各自提供真实 table-backed read/write。
  4. `resolveOpsPort(kind, mode)`：mode=`memory` 用现有 InMemory；mode=`postgres` 且所有 adapter 可构造时绑定 PG；非法 mode fail-closed；shadow 只允许读对比，不得写双权威。
  5. 以真实 PG 集成测试验证 up/down、RLS、post-commit outbox 和 audit 同事务，之后才能设置 `OPS_PERSISTENCE_MODE=postgres`。
- 状态：BLOCKED（生产六 Port 仍 memory）；报告中保留 partial path 事实，不做假接线。

### Fix #9 — ADM-006 feature flag 重设计（PARTIAL）

#### 已实现

- 领域模型与五维 scope：`apps/api/src/ops/feature-flag/feature-flag.types.ts:16-126`
  - `environment / country / tenant / provider / module`；状态、kind、event、version、approval trail、atomic change、evaluation 类型齐全。
- 可注入 durable Port：`apps/api/src/ops/feature-flag/feature-flag.port.ts:1-23`
  - `commit(change)` 是 flag head + event + audit 的唯一原子边界。
  - `isDurable()` 为 false 或未绑定时服务 fail-closed。
- 测试内存仓储（未绑定生产）：`apps/api/src/ops/feature-flag/feature-flag.memory-repository.ts:1-90`
  - 仅测试用；同一步更新 head、event、audit，支持版本历史与乐观锁冲突。
- 领域服务：`apps/api/src/ops/feature-flag/feature-flag.service.ts`
  - fail-closed：`assertRepository()` `:96`
  - OWNER/SRE 服务层 gate：`assertActor()` `:106`
  - 默认 OFF 与五维 scope 校验：`:136-199`
  - create：`:216`；mutate：`:276`；evaluation：`:354`
  - maker-checker/自审禁止：`assertDifferentReviewer()`，APPROVE/ENABLE/ROLLBACK 均要求与提交人不同；`FLAG_APPROVAL_REQUIRED` 阻止未批准直接 ENABLE。
  - 版本乐观锁：`expectedVersion` 与当前版本不符返回 `FLAG_VERSION_CONFLICT`（HTTP 409）。
  - 审计：`audit()` 生成 `FEATURE_FLAG_CHANGED` 语义的事件，与业务变更通过 `commit()` 同事务提交。
- HTTP 调用链：`apps/api/src/ops/feature-flag.controller.ts`
  - `POST /platform/ops/feature-flags` create：`@RequirePlatform('platform:role:manage')` + `@RequireHighRiskStepUp('feature_flag_change')` `:41-48`
  - `POST /platform/ops/feature-flags/mutations` unify mutate：同 gate `:72-79`
  - `GET /platform/ops/feature-flags/:key/evaluation` 五维生效验证：`:130-139`
  - `GET /platform/ops/feature-flags/:key/events`、`GET /platform/ops/feature-flags`：只读 gate。
  - 注册到 OpsModule：`apps/api/src/ops/ops.module.ts:35`、`64-76`、`95-97`、`104`
  - `OPS_FEATURE_FLAG_REPOSITORY` 故意不绑定：`apps/api/src/ops/ops.module.ts:96-97`
- High-risk registry：`apps/api/src/auth/high-risk-operation.registry.ts:220-242`
  - `feature_flag_change` 绑定 create/mutate 两个 ENFORCED handler；operation 总数 13。
- DTO 白名单：`apps/api/src/ops/dto/feature-flag.dto.ts:1-160`
  - 使用既有 0026 权限位 alias，未发明 DB permission bit。

#### BLOCKED / 待数据层与授权

- 三张候选表仍不存在：`infrastructure/db` 中没有 `platform_feature_flag`、`platform_feature_flag_scope`、`platform_feature_flag_event`；本次未创建 migration。
- 生产 durable adapter 不存在；因此生产路径所有 ADM-006 读写均 fail-closed，测试内存仓储不会被自动绑定。
- PRD 指定 OWNER/SRE，但 DB 中无 `PLATFORM_SRE` 角色/权限位；服务层允许 `PLATFORM_SRE` 字符串但当前 `PlatformGuard` 无法产生，属 fail-closed；不能用 `PLATFORM_SUPPORT` 代替 SRE。
- checkout/provider/fee 等运行时消费点尚未改为读取 evaluation 结果；当前只提供权威验证端点，不宣称运行时 kill switch 已全量生效。
- 客户端 `Idempotency-Key` 落 `ops_idempotency_request` 需要 operation CHECK 扩展 `FEATURE_FLAG_CHANGE` 或专用表，当前未建；本次只传 evidenceRef，不伪造持久化幂等成功。
- 单测：`apps/api/src/ops/tests/feature-flag-domain.test.ts:1-220`
  - 覆盖无仓储 fail-closed、默认 OFF、event/audit、自审拒绝、版本冲突、五维 evaluation、controller/registry metadata。
  - 结果：5 passed；连同 registry/incident 相关共 17 passed。

### Fix #10 — 幂等键与 `x-request-id` 分离（FIXED）

- 修复前：`apps/api/src/common/request-id.middleware.ts` 将客户端 `x-request-id` 直接作为 `req.requestId`；Ops controller 14 处 `idempotencyKey: req.requestId`，导致客户端可控幂等键。
- 修复后：
  - `RequestIdMiddleware` 同时维护两个字段：`apps/api/src/common/request-id.middleware.ts:10-16`
    - `req.requestId`：仅 trace/correlation，非法格式则服务端生成 UUID `:34`
    - `req.idempotencyKey`：缺失时服务端生成 UUID；显式 `Idempotency-Key` 必须满足 8-128 字符 `[A-Za-z0-9._:-]`，否则 400 `:39-56`
    - 响应头返回 `x-idempotency-key` 便于重试复用 `:56`
  - Ops 三个 controller 的所有幂等键与 notification dedupeKey 后缀已从 `req.requestId` 改为 `req.idempotencyKey`：
    - `apps/api/src/ops/platform-ops.controller.ts`
    - `apps/api/src/ops/buyer-ops.controller.ts`
    - `apps/api/src/ops/merchant-ops.controller.ts`
  - `PostgresOpsStore` 以 `callerKey` + canonical payload hash 防同键不同 payload 的机制保持不变；现在 callerKey 不再来自 trace header。
- 单测：`apps/api/src/common/request-id.middleware.test.ts:1-70`
  - x-request-id 不影响 idempotencyKey；显式合法 key 保留；非法 key 400；非法 trace 自动替换。
  - 结果：3 passed；连同 Ops 相关 61 passed。

---

## 3. 测试结果

- `apps/api` TypeScript 类型检查：`tsc --noEmit -p apps/api/tsconfig.json` → PASS（0 error）。
- 定向测试：
  - `feature-flag-domain.test.ts` + `phase18-step-up.test.ts` + `incident-write-gate.test.ts`：3 files / 17 tests passed。
  - `request-id.middleware.test.ts` + `src/ops/tests` + `phase10-ops-idempotency.test.ts` + `platform-recipient.test.ts`：12 files / 61 tests passed。
- 全量 API 单测：
  - `148 passed | 2 failed | 17 skipped` files；`1082 passed | 2 failed | 196 skipped` tests。
  - 两个失败均为前端静态文案断言，和本后端改动无关，且在执行前已存在：
    - `src/reporting/reporting-migrations.static.test.ts` 期望 `REPORTING_MOCK_WARNING`
    - `src/settlement/settlement.contract.static.test.ts` 期望 `Provider 资金事实`
  - 说明：full run 统计包含前端页面静态测试；后端新增/修改测试均通过。

---

## 4. 三哈希复核

改前 = 改后，三哈希均未变化：

| 文件 | 改前 | 改后 | 结果 |
|---|---|---|---|
| `apps/api/src/auth/session.guard.ts` | `ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de` | 同左 | UNCHANGED |
| `apps/api/src/platform/platform.guard.ts` | `1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81` | 同左 | UNCHANGED |
| `packages/contracts/src/payment-state-machine.ts` | `b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9` | 同左 | UNCHANGED |

---

## 5. 改动文件清单

### 新增

- `apps/api/src/ops/platform-recipient.ts`
- `apps/api/src/ops/feature-flag/feature-flag.types.ts`
- `apps/api/src/ops/feature-flag/feature-flag.port.ts`
- `apps/api/src/ops/feature-flag/feature-flag.memory-repository.ts`
- `apps/api/src/ops/feature-flag/feature-flag.service.ts`
- `apps/api/src/ops/feature-flag.controller.ts`
- `apps/api/src/ops/dto/feature-flag.dto.ts`
- `apps/api/src/ops/tests/feature-flag-domain.test.ts`
- `apps/api/src/website/website-role-gate.test.ts`
- `apps/api/src/identity/account-closure-owner.test.ts`
- `apps/api/src/merchant/merchant-team-tenant-scope.test.ts`
- `apps/api/src/ops/tests/platform-recipient.test.ts`
- `apps/api/src/common/request-id.middleware.test.ts`

### 修改

- `apps/api/src/website/website.controller.ts`
- `apps/api/src/website/website.module.ts`
- `apps/api/src/identity/account-lifecycle.ts`
- `apps/api/src/identity/account-lifecycle.controller.ts`
- `apps/api/src/identity/identity.module.ts`
- `apps/api/src/merchant/merchant-team.service.ts`
- `apps/api/src/merchant/onboarding.controller.ts`
- `apps/api/src/merchant/onboarding.service.ts`
- `apps/api/src/merchant/onboarding.service.test.ts`
- `apps/api/src/ops/platform-ops.controller.ts`
- `apps/api/src/ops/buyer-ops.controller.ts`
- `apps/api/src/ops/merchant-ops.controller.ts`
- `apps/api/src/ops/ops.dispute.service.ts`
- `apps/api/src/ops/ops.ticket.service.ts`
- `apps/api/src/ops/persistence/postgres-ops-store.ts`
- `apps/api/src/ops/ops.module.ts`
- `apps/api/src/ops/ops.tokens.ts`
- `apps/api/src/ops/ops.errors.ts`
- `apps/api/src/ops/ops.http.ts`
- `apps/api/src/ops/ops.constants.ts`
- `apps/api/src/auth/mfa-policy.ts`
- `apps/api/src/auth/high-risk-operation.registry.ts`
- `apps/api/src/auth/phase18-step-up.test.ts`
- `apps/api/src/unified/incident.controller.ts`
- `apps/api/src/unified/incident-write-gate.test.ts`
- `apps/api/src/common/api-error.ts`
- `apps/api/src/common/request-id.middleware.ts`

---

## 6. 仍 BLOCKED 项与交接

1. **Ops 六 Port PG adapter**：需 data-impl / team-lead 授权后按 §2 Fix #8 的最小方案补齐；在此之前 `OPS_PERSISTENCE_MODE=postgres` 不得视为六 Port 全量生效。
2. **ADM-006 三表 migration**：需新增 0050+ migration、RLS/DEFINER 函数、账本登记与隔离 PG16 up/down 验证；本次后端只实现 service/controller/guard 与可注入仓储边界。
3. **ADM-006 durable adapter**：需实现 `FeatureFlagRepositoryPort.commit()` 的真实事务，保证 flag head/event/audit 同事务；当前生产路径 fail-closed。
4. **SRE 角色与权限位**：需 DB migration 新增 `PLATFORM_SRE` 与相应 permission bit；当前不能用 SUPPORT 代替。
5. **运行时消费点**：checkout/provider/fee 等 gate 需改读 evaluation result；当前仅提供可验证端点，不宣称运行时全量生效。
6. **FEATURE_FLAG_CHANGE 幂等 operation**：需在 `ops_idempotency_request` CHECK 扩展或新建专用表，才能持久化同键不同 payload 冲突。
7. 全量测试中的 2 个前端静态文案失败由 frontend-impl / team-lead 知悉；本次后端未修改 apps/web 页面。
