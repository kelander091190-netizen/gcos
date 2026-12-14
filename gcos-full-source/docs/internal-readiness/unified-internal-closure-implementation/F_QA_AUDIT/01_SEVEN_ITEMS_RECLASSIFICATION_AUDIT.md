# F_QA_AUDIT — 136 项矩阵七项状态提升独立复核

- 任务：`GCOS-UNIFIED-INTERNAL-CAPABILITY-CLOSURE-IMPLEMENTATION-001` 独立审计整改
- 复核人：qa-lead（独立 QA）
- 复核日期：2026-12-15
- 唯一权威原始矩阵：`docs/internal-readiness/phase36-37/PHASE37_PRODUCT_ACCEPTANCE_MATRIX.md`
  - SHA-256：`8aa3cb6e01fcd6ac1fd28b412d4e5201ad4a9fc7346d6788e8049eacd8354ea0`
  - 原始六状态：52 / 8 / 56 / 1 / 10 / 9，总 136（矩阵 `:16-23`）
- 被复核的七项：OPS-003、SUB-001、SUB-002、SUB-003、SUB-004、USAGE-001、USAGE-003
- 冻结边界：只读分析；未改 `apps/api` / `apps/web` 业务源码；未改 `00~04`；未连生产 DB；未执行 Migration；未切默认存储；未提交 GitHub。
- 判定纪律：Repository PG16 PASS ≠ 生产运行时启用 ≠ HTTP 端到端 ≠ 浏览器端到端；SKIP 不计 PASS；InMemory/INTERNAL_SIMULATION 不等于产品级验证；不得为维持完成率保留不成立的 VERIFIED。

---

## 1. 证据分层口径

| 层 | 定义 | 本轮可见证据 |
|---|---|---|
| T1 领域单元测试 | 纯函数/状态机/领域规则 | `unified-domain.test.ts`、`subscription-lifecycle.test.ts` |
| T2 InMemory/服务层测试 | 默认内存 Repository + Service | `unified-persistence.test.ts` |
| T3 Repository PG16 集成 | `UNIFIED_PG_RUNTIME=1` 下真实 PG16 Repository/Service 读写 | `unified-postgres.integration.test.ts`，8/8 PASS，日志 `PG16_INTEGRATION_RUN_VERBOSE.log` |
| T4 HTTP 端到端 | 真 NestJS HTTP 请求（鉴权/CSRF/路由/DTO/DB） | 七项无；已有 `unified-http-audit.test.ts` 仅覆盖 TEN/ORD/FEE/NOT 且 14/21 FAIL |
| T5 浏览器端到端 | 真实页面点击/提交/回读 | 七项无；前端回归是静态/单元测试，不是浏览器 E2E |

关键运行时事实：

- `apps/api/src/unified/unified-persistence-mode.ts:20`：默认 `memory`。
- `apps/api/src/unified/unified.module.ts:65/71/83`：只有 `SUBSCRIPTION_PERSISTENCE_MODE=postgres` 才选 Postgres；否则 subscription/usage/incident 均走内存路径。
- `apps/api/src/unified/unified-postgres.integration.test.ts:26`：`describePg = process.env.UNIFIED_PG_RUNTIME === '1' ? describe : describe.skip`，默认不运行。
- `evidence/BACKEND_UNIFIED_REGRESSION.log:7,11-12`：集成测试 8 skipped，明确说明默认未纳入常规回归。

结论：T1/T2/T3 可以证明“源码与内部实现存在且在隔离 PG 模式下跑通”，但不能单独证明七项满足矩阵要求的“实际运行流程/产品级端到端”。

---

## 2. 七项逐项复核

### 2.1 OPS-003 事故管理

- 矩阵 PRD 验收条件：`PHASE37_PRODUCT_ACCEPTANCE_MATRIX.md:85`
  - 需求：事故管理。
  - 实际运行流程：health/ops 读面 → 备份恢复演练（D14 35/35）→ 事故/容量领域模块（**无产品级端到端**）。
  - 原始执行结果：源码或领域测试存在，但产品级端到端/浏览器未实测；skip 不计通过。
  - 原始状态：`IMPLEMENTED_NOT_VERIFIED`。
- 源码实证：
  - `apps/api/src/unified/incident.ts:43 createIncident`、`:73 transitionIncident`。
  - `apps/api/src/unified/sla.ts:31 computeSlaStatus`、`:71 planSlaEscalation`。
  - `apps/api/src/unified/incident.service.ts:30 IncidentService`、`:33 create`、`:87 transition`。
  - `apps/api/src/unified/incident.controller.ts:37 @Controller('platform/ops/incidents')`；`:43 @Get()`、`:53 @Get(':id')`、`:63 @Post()`、`:80 @Post(':id/transitions')`。
  - `apps/api/src/unified/postgres-unified.repository.ts:341 PostgresIncidentRepository`、`:344 create`、`:394 transition`。
  - 前端：`apps/web/src/app/platform/(console)/incidents/page.tsx:3,22,32,42` 与 `incidents/[id]/page.tsx:3,16,42`，真实调用 `GET/POST /platform/ops/incidents` 与 `POST /:id/transitions`。
- 测试名称：
  - T1：`unified-domain.test.ts:179` `incident and SLA domain > keeps incident lifecycle append-only and ordered`；`:197` `computes SLA breach and escalation`。
  - T2：`unified-persistence.test.ts:225` `incident and SLA persistence slice > creates a DETECTED incident with a single detection event`；`:242` `assigns an owner on acknowledgement and keeps the event log append-only`；`:261` `escalates an unacknowledged SEV1 past its response target`；`:273` `refuses an incident state jump and a missing incident`。
  - T3：`unified-postgres.integration.test.ts:308` `persists incident state and SLA history across a fresh connection pool`；`:337` `refuses an illegal incident transition on persisted state`。
  - 静态写门：`incident-write-gate.test.ts:46-49` create/transition 权限与 step-up 元数据。
- 真实证据分层：T1 PASS、T2 PASS、T3 PASS、T4 无、T5 无。
- 结论：**DOWNGRADE_TO_IMPLEMENTED_NOT_VERIFIED**。
- 理由：矩阵原始验收条件明确要求产品级流程，而现有最强证据是 Repository PG16 集成；默认运行时仍 memory，无 HTTP 端到端/浏览器 E2E。源码与测试齐备，高于 PARTIAL，但不足以 KEEP_VERIFIED。

### 2.2 SUB-001 套餐与 entitlement

- 矩阵 PRD 验收条件：`PHASE37_PRODUCT_ACCEPTANCE_MATRIX.md:89`
  - 实际运行流程：订阅生命周期/续费/升降级领域模块 → 隔离 PG 8/8；前端仍 `INTERNAL_SIMULATION`。
  - 原始状态：`PARTIAL`。
- 源码实证：
  - `apps/api/src/unified/subscription.ts:329 evaluateEntitlement`。
  - `apps/api/src/unified/subscription.service.ts:75 SubscriptionService`、`:92 createTrial`。
  - `apps/api/src/unified/subscription.controller.ts:32 @Controller('merchant/subscription')`、`:37 @Get()`、`:130 @Get('entitlement')`。
  - `apps/api/src/unified/postgres-unified.repository.ts:128 PostgresSubscriptionRepository`、`:143 create`。
  - 前端：`apps/web/src/app/dashboard/settings/subscription/page.tsx:88` 明示 `INTERNAL_SIMULATION`；`:97` 调用 `GET /merchant/subscription`；`:226` `GET /merchant/subscription/entitlement`。
- 测试名称：
  - T1：`unified-domain.test.ts:73` `checks entitlement by state, effective time, expiry and feature set`。
  - T2：`unified-persistence.test.ts:108` `evaluates entitlement against plan snapshot and expiry window`。
  - T3：`unified-postgres.integration.test.ts:135` `persists a subscription aggregate and its CREATE audit row`；`:228` `enforces tenant isolation through FORCE RLS on read`。
  - 生命周期：`subscription-lifecycle.test.ts:64/88/107/122/149/173/193/281`。
- 真实证据分层：T1 PASS、T2 PASS、T3 PASS、T4 无、T5 无。
- 结论：**DOWNGRADE_TO_IMPLEMENTED_NOT_VERIFIED**。
- 理由：内部实现与 Repository 能力齐备，但默认 runtime 为 memory，前端仍标注 INTERNAL_SIMULATION，未跑通 entitlement 的产品级 HTTP→DB→UI 闭环。

### 2.3 SUB-002 订阅生命周期与账单

- 矩阵 PRD 验收条件：`PHASE37_PRODUCT_ACCEPTANCE_MATRIX.md:90`；原始状态 `PARTIAL`。
- 源码实证：
  - `apps/api/src/unified/subscription.ts:178 transitionSubscription`、`:258 applyRenewal`。
  - `apps/api/src/unified/subscription.service.ts:131 transition`、`:174 renew`。
  - `apps/api/src/unified/subscription.controller.ts:72 @Post('transitions')`、`:91 @Post('renewals')`。
  - `apps/api/src/unified/postgres-unified.repository.ts:182 transition`。
- 测试名称：
  - T1：`unified-domain.test.ts:62` `transitions active subscription to paused and rejects terminal transitions`。
  - T1 扩展：`subscription-lifecycle.test.ts:88` `1. applies a normal renewal once and grants the next period`；`:107` `2. ignores a redelivered RENEW_SUCCEEDED event without re-granting`；`:122` `3. ignores a different event key for the same billing period`；`:149` `4. moves RENEWING to PAST_DUE on renewal failure and denies access`；`:173` `5. enters grace period with temporary backend-authoritative access`；`:193` `6. resumes from grace and suspends access via SUSPEND`。
  - T2：`unified-persistence.test.ts:77` `applies ACTIVATE and records the transition in history and the audit log`。
  - T3：`unified-postgres.integration.test.ts:167` `persists a state transition atomically with its audit row`。
- 真实证据分层：T1 PASS、T2 PASS、T3 PASS、T4 无、T5 无。
- 结论：**DOWNGRADE_TO_IMPLEMENTED_NOT_VERIFIED**。
- 理由：状态转换/续费的原子性与幂等已在领域及 PG 层验证，但“账单”仍为模拟语义，矩阵前端亦标注 INTERNAL_SIMULATION；无 HTTP/浏览器闭环。

### 2.4 SUB-003 套餐升级／降级／取消

- 矩阵 PRD 验收条件：`PHASE37_PRODUCT_ACCEPTANCE_MATRIX.md:91`；原始状态 `PARTIAL`。
- 源码实证：
  - `apps/api/src/unified/subscription.ts:376 previewPlanChange`、`:432 applyPlanChange`。
  - `apps/api/src/unified/subscription.service.ts:235 changePlan`。
  - `apps/api/src/unified/subscription.controller.ts:111 @Post('plan-change')`、`:148 @Post('plan-preview')`。
- 测试名称：
  - T1：`unified-domain.test.ts:94` `previews plan changes without inventing price or mutating history`。
  - T1 扩展：`subscription-lifecycle.test.ts:231` `computes upgrade/downgrade entitlement diff and over-limit hints`；`:256` `revokes lost entitlements on downgrade (backend final judgment)`。
  - T2：`unified-persistence.test.ts:126` `previews a downgrade that the plan forbids without mutating state`。
  - T3：`unified-postgres.integration.test.ts:193` `rejects a stale transition against the stored state`。
- 真实证据分层：T1 PASS、T2 PASS、T3 PASS、T4 无、T5 无。
- 结论：**DOWNGRADE_TO_IMPLEMENTED_NOT_VERIFIED**。
- 理由：升降级/取消领域与 PG 并发拒绝已验证，但没有产品级 API 请求、权限/CSRF 与前端回读闭环；不能 KEEP_VERIFIED。

### 2.5 SUB-004 套餐权限执行

- 矩阵 PRD 验收条件：`PHASE37_PRODUCT_ACCEPTANCE_MATRIX.md:92`；原始状态 `PARTIAL`。
- 源码实证：
  - `apps/api/src/unified/subscription.ts:329 evaluateEntitlement`。
  - `apps/api/src/unified/subscription.controller.ts:130 @Get('entitlement')`。
  - `apps/api/src/unified/postgres-unified.repository.ts:128 PostgresSubscriptionRepository`。
  - Migration：`infrastructure/db/0044_subscription_usage_and_incident.sql:107-112` ENABLE/FORCE RLS；`:115-128` 租户隔离与 WITH CHECK。
  - 前端：`apps/web/src/lib/capability.ts:189` 权益只由 `GET /merchant/subscription/entitlement` 裁决；`subscription/page.tsx:226`。
- 测试名称：
  - T1：`unified-domain.test.ts:73` `checks entitlement by state, effective time, expiry and feature set`。
  - T2：`unified-persistence.test.ts:108` `evaluates entitlement against plan snapshot and expiry window`；`:317` `guards every merchant route with session, role and CSRF as appropriate`；`:336` `ships a 0044 migration with FORCE RLS and least-privilege grants`。
  - T3：`unified-postgres.integration.test.ts:228` `enforces tenant isolation through FORCE RLS on read`；`:236` `rejects a cross-tenant write through the RLS WITH CHECK predicate`。
- 真实证据分层：T1 PASS、T2 PASS、T3 PASS、T4 无、T5 无。
- 关键证据链断裂：RLS 只在 `UNIFIED_PG_RUNTIME=1` 且 `SUBSCRIPTION_PERSISTENCE_MODE=postgres` 时生效；默认运行路径 `unified-persistence-mode.ts:20` 为 memory，`unified.module.ts:65` 不会选 Postgres。因此“PG 下 RLS PASS”不能等同于“运行时权限执行已验证”。
- 结论：**DOWNGRADE_TO_IMPLEMENTED_NOT_VERIFIED**。
- 理由：源码/测试齐备但缺产品级权限执行 E2E 与默认运行时启用，不能 KEEP_VERIFIED。

### 2.6 USAGE-001 资源事件计量

- 矩阵 PRD 验收条件：`PHASE37_PRODUCT_ACCEPTANCE_MATRIX.md:94`
  - 实际运行流程：usage event → PG 幂等写入 → unpriced statement；无真实计费。
  - 原始执行结果：源码或领域测试存在，但产品级端到端/浏览器未实测。
  - 原始状态：`IMPLEMENTED_NOT_VERIFIED`。
- 源码实证：
  - `apps/api/src/unified/usage-metering.ts:69 createUsageMeteringService`、`:71 record`、`:14 InMemoryUsageRepository`。
  - `apps/api/src/unified/usage.service.ts:31 UsageService`、`:38 record`。
  - `apps/api/src/unified/usage.controller.ts:18 @Controller('merchant/usage')`、`:23 @Post('events')`。
  - `apps/api/src/unified/postgres-unified.repository.ts:277 PostgresUsageRepository`。
  - Migration：`infrastructure/db/0044_subscription_usage_and_incident.sql:63 usage_event`、`:71 UNIQUE(tenant_id,event_id)`、`:111-112 FORCE RLS`、`:126 策略`、`:141 GRANT SELECT,INSERT`。
- 测试名称：
  - T1：`unified-domain.test.ts:106` `usage metering domain > records idempotently and reports quota states`。
  - T2：`unified-persistence.test.ts:152` `usage metering persistence slice > records once and ignores an idempotent replay`。
  - T3：`unified-postgres.integration.test.ts:262` `keeps usage metering idempotent at the database level`。
- 真实证据分层：T1 PASS、T2 PASS、T3 PASS、T4 无、T5 无。
- 结论：**DOWNGRADE_TO_IMPLEMENTED_NOT_VERIFIED**。
- 理由：数据库级幂等证明了 Repository 能力，但没有 HTTP `POST /merchant/usage/events` → DB → 回读的产品级 E2E，也未切默认 postgres。

### 2.7 USAGE-003 资源费用账单

- 矩阵 PRD 验收条件：`PHASE37_PRODUCT_ACCEPTANCE_MATRIX.md:96`
  - 实际运行流程：usage event → PG 幂等写入 → unpriced statement；无真实计费。
  - 原始状态：`IMPLEMENTED_NOT_VERIFIED`。
- 源码实证：
  - `apps/api/src/unified/usage-metering.ts:59-67 UsageBill`，`:122 buildBill`，明确 `chargeStatus:'NOT_PRICED'`、`monetaryEffect:'NONE'`、`mode:'INTERNAL_SIMULATION'`。
  - `apps/api/src/unified/usage.service.ts:66 bill`。
  - `apps/api/src/unified/usage.controller.ts:58 @Get('bill')`。
  - 前端：`apps/web/src/components/domain/UsageStatementPanel.tsx:7,71`，`apps/web/src/lib/api-endpoints.ts:176`。
- 测试名称：
  - T1：`unified-domain.test.ts:121` `usage metering domain > rejects invalid events and builds unpriced bills`。
  - T2：`unified-persistence.test.ts:184` `usage metering persistence slice > never prices a usage statement`。
  - T3：`unified-postgres.integration.test.ts:262` 同用例内覆盖 bill 为 `NOT_PRICED / monetaryEffect NONE`（见 `01_PG16_SAFETY_CHECK_AND_TEST_RESULT.md:257`）。
- 真实证据分层：T1 PASS、T2 PASS、T3 PASS、T4 无、T5 无。
- 结论：**DOWNGRADE_TO_IMPLEMENTED_NOT_VERIFIED**。
- 理由：未计价账单语义在领域与 Repository 层已验证，但无 HTTP/浏览器产品级回读；真实计价仍属资金授权，不得包装为商业账单。

---

## 3. 七项结论表（三选一）

| ID | 结论 | 最强已有证据 | 缺失证据 | 是否可 KEEP_VERIFIED |
|---|---|---|---|---|
| OPS-003 | DOWNGRADE_TO_IMPLEMENTED_NOT_VERIFIED | 领域/SLA、InMemory、PG16 跨池持久化与非法跳转拒绝 | HTTP E2E、浏览器 E2E、默认 PG 运行时 | 否 |
| SUB-001 | DOWNGRADE_TO_IMPLEMENTED_NOT_VERIFIED | entitlement 领域/InMemory、PG16 聚合与 RLS | 产品级 entitlement 裁决闭环、浏览器 | 否 |
| SUB-002 | DOWNGRADE_TO_IMPLEMENTED_NOT_VERIFIED | 状态机/续费领域、PG16 原子转换 | HTTP 续费/转换 E2E、真实账单闭环 | 否 |
| SUB-003 | DOWNGRADE_TO_IMPLEMENTED_NOT_VERIFIED | 升降级领域、PG16 陈旧转换拒绝 | HTTP plan-change/plan-preview E2E | 否 |
| SUB-004 | DOWNGRADE_TO_IMPLEMENTED_NOT_VERIFIED | PG16 RLS 读/写隔离、静态路由守卫 | 默认 runtime 启用、HTTP 权限执行 E2E | 否 |
| USAGE-001 | DOWNGRADE_TO_IMPLEMENTED_NOT_VERIFIED | 领域幂等、PG16 UNIQUE 幂等 | HTTP 事件写入→DB 回读 E2E | 否 |
| USAGE-003 | DOWNGRADE_TO_IMPLEMENTED_NOT_VERIFIED | unpriced bill 领域/InMemory/PG 断言 | HTTP bill→前端展示 E2E；真实计价授权 | 否 |

`KEEP_VERIFIED`：0 / 7。

---

## 4. 证据链断裂与历史失败记录（不粉饰）

1. **Repository PASS 被误当作产品级 VERIFIED**
   - `04_FINAL_DELIVERY_REPORT.md:105-111` 以“PG16 8/8 PASS + API + 前端 + 契约测试”提升七项；`:125` 得出 IAV 59。
   - 但 `02_RECLASSIFICATION_AFTER_PG16.md:16-20` 自己已声明 L2 运行时未接入、默认 memory、L3 仅“部分具备”。
   - `unified-persistence-mode.ts:20` 与 `unified.module.ts:65/71/83` 证明默认不启用 PG。
2. **PG16 默认跳过**
   - `unified-postgres.integration.test.ts:26` 设置 `UNIFIED_PG_RUNTIME=1` gate。
   - `BACKEND_UNIFIED_REGRESSION.log:7,11-12`：8 tests skipped；常规回归不是产品验证。
3. **HTTP E2E 缺口**
   - 七项无任何 `fetch` 级 HTTP 测试。`unified-http-audit.test.ts:83` 的真实 HTTP describe 只覆盖 TEN-007/ORD-007/FEE-007/NOT-003。
   - `unified-impl.controller.test.ts:20-22` 明确“call the controller methods directly”，不是 HTTP 端到端。
4. **浏览器 E2E 缺口**
   - `FRONTEND_FULL_REGRESSION.log:18-19` 只有 135/135 前端单元/静态回归，不是浏览器 E2E。
5. **历史失败保留**
   - 先前独立 QA：`docs/internal-readiness/unified-internal-closure/QA_EVIDENCE.md:54` 与 `evidence/QA_EVIDENCE_PG_INTEGRATION.log` 记录 `gcos_app` 认证失败 `28P01`、8/8 FAIL。
   - 后续 `PG16_INTEGRATION_RUN_VERBOSE.log` 在修正凭据后 8/8 PASS。两份记录并存，不互相覆盖。
   - `HTTP_AUDIT_TEST_RUN1.log:9-10`：`beforeEach is not defined`，0 tests。
   - `HTTP_AUDIT_TEST_RUN2.log:289-290`：1 failed file，14 failed / 7 passed；证明 HTTP 层仍有真实失败，不可按存在测试文件即判 PASS。
6. **前端真实接线不等于前端验证**
   - subscription/usage/incidents 页面确有真实 operationId 调用，但页面自身仍大量标注 `INTERNAL_SIMULATION` / `NOT_PRICED`（`subscription/page.tsx:88`、`capability.ts:209`）。代码存在和文案接线不等于产品级 E2E。

---

## 5. 建议最终 136 项六状态分布

基于 `PHASE37_136_STATUS_SNAPSHOT.json` 原始 136 项，并将七项统一从提升后的 `IMPLEMENTED_AND_VERIFIED` 降为 `IMPLEMENTED_NOT_VERIFIED`，其他项保持 team-lead 当前值不变：

| 状态 | 数量 |
|---|---:|
| IMPLEMENTED_AND_VERIFIED | 52 |
| IMPLEMENTED_NOT_VERIFIED | 12 |
| PARTIAL | 52 |
| NOT_IMPLEMENTED | 1 |
| BLOCKED_EXTERNAL | 10 |
| BLOCKED_AUTH | 9 |
| **TOTAL** | **136** |

对照：team-lead 当前提升后为 59 / 5 / 52 / 1 / 10 / 9。QA 建议撤回七项提升，回到 52 / 12 / 52 / 1 / 10 / 9。SUB-001~004 从原始 PARTIAL 调整为 INV，是因为其内部源码与测试已齐；不再保留 PARTIAL 的“源码缺口”含义，但仍不达 VERIFIED。

---

## 6. 原始证据索引

| 证据 | SHA-256 | 用途 |
|---|---|---|
| `docs/internal-readiness/phase36-37/PHASE37_PRODUCT_ACCEPTANCE_MATRIX.md` | `8aa3cb6e01fcd6ac1fd28b412d4e5201ad4a9fc7346d6788e8049eacd8354ea0` | 唯一原始矩阵与 PRD 验收条件 |
| `.../evidence/PG16_INTEGRATION_RUN_VERBOSE.log` | `f9088e3af0c745fc14ba61c7e5dc3318dc234ed16a09444186a0786ea0a0ea1c` | Repository PG16 8/8 PASS |
| `.../evidence/BACKEND_UNIFIED_REGRESSION.log` | `09b125f26d0c52d5c1f6a4885bf349be803d202072eab62d13f9edadff06bf72` | 常规回归 PG 8 skipped |
| `.../evidence/BACKEND_NEW_CONTROLLER_TESTS.log` | `c9b128da3b44eb8ba1396472c05cf530e9b4cb7bbc50aa25d28e9fb406eff9a1` | 控制器契约 8/8，但直接调用方法 |
| `.../evidence/HTTP_AUDIT_TEST_RUN1.log` | `9c2d5075955941dd8edecdae19855e1d4f5098e6017864848303cfdc2bf0badc` | HTTP 测试套件失败历史：0 tests |
| `.../evidence/HTTP_AUDIT_TEST_RUN2.log` | `7bf634f0278c480ce0730da783aaa9028548b3f835974e9f17136f9c7ac9111e` | HTTP 测试 14 failed / 7 passed |
| `docs/internal-readiness/unified-internal-closure/QA_EVIDENCE.md` | `3546031151f40863b66a5afb5cf5c11e281e23e25bb5931e56457f5c45a6e65c` | 上一轮 8 项 QA 实测判定与 28P01 历史 |

---

## 7. 边界声明

- 本复核未修改业务源码、Migration、DB、配置、测试断言或 00~04 文件。
- 未连接生产 DB、真实 Provider、真实资金、真实邮件/短信。
- 本复核不声称七项功能不存在；只认定现有证据不足以支持 `IMPLEMENTED_AND_VERIFIED`。
- `COMMERCIAL_RELEASE = NOT_READY` 不变。
