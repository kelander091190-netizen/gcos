# 06_API_CONTRACT_AND_EVENT_CATALOG.md

- 任务：GCOS-PLATFORM-INTEGRATION-AND-CAPABILITY-CLOSURE-001
- 基线 HEAD：1d5b58cda493
- 依据：B_API.md（71e53fe2…）— 53 controller / 313 路由装饰器 / 279 唯一 method+path

---

## 1. API 总览

| 项 | 实测 |
|---|---|
| Controller 文件 | 53（含单文件多类） |
| 路由装饰器 | 313：Get 138 / Post 155 / Patch 15 / Put 1 / Delete 4 |
| 唯一 method+path | 279 |
| 前端 API_PATHS | 268 条 |
| BE_ONLY（后端有前端无） | 18（多为 internal/平台运维端点，属正常） |
| 契约错位（前端调用 404） | 7（本轮修复） |
| 无权威数据源端点 | 12 组 / 20+（详见 §4） |

全量逐端点 method+path+Guard+DTO+Service+数据源+测试表见 `B_API.md §1`（按认证、商户、商品订单、支付退款履约、Ops 平台、unified 六组分类）。

---

## 2. 统一契约约定

| 项 | 规则 |
|---|---|
| Base Path | `/api/v1`（main.ts:24） |
| 认证前缀 | SessionGuard → merchant/*；PlatformGuard → platform/*；BuyerSessionGuard → buyer/* |
| 租户上下文 | `req.auth.tenantId`（SessionGuard 服务端解析），禁从 header/query/body 读 |
| DTO | class-validator；生产 tsc 发射 design:paramtypes（dist 实证），测试态 vitest/esbuild 不发射 |
| 错误处理 | `unifiedHttpException`：UnifiedDomainError→映射 httpStatus；普通 Error→500 INTERNAL_ERROR |
| 响应信封 | `ok()` / `err()`，含 request_id |
| 幂等 | ON CONFLICT / dedupe key / idempotencyKey（0051） |

---

## 3. API 能力分类

| 分类 | 典型端点 | 判据 |
|---|---|---|
| 真正可用（PG 权威+幂等+测试） | payment-internal/query、quote、cart、buyer checkout、product、store、order、refund(platform 决策链)、Ops disputes/tickets、identity | 注入 PG Repository，有 guard/CSRF，多数有同域单测 |
| 只读 API | internal/payments/*、platform/financial-observation、reconciliation/differences、dashboard/risk/ledger | GET + 只读投影，OBSERVATION_ONLY |
| InMemory API | unified subscription/usage/incident（默认 memory）、notification-preferences（永久 process-local） | 默认 memory；NOT-003 明确 persisted:false |
| Mock/INTERNAL_SIMULATION | refund-buyer×5、merchant/fulfillment(MOCK_ONLY)、onboarding、identity payout-eligibility、subscription renewal、FEE-007 | 明确标注 MOCK_ONLY / INTERNAL_SIMULATION / monetaryEffect=NONE |
| 固定/派生数据 | health live/ready、review-policy、ops settings/roles、website theme-presets | 常量或配置派生 |
| fail-closed | TEN-007×3、ORD-007、NOT-003×3、FEE-007、USAGE quota | UNVERIFIED / NOT_IMPLEMENTED / INTERNAL_SIMULATION |

---

## 4. 无权威数据源端点清单（不得计入真实能力）

| 标记 | 端点 | 证据 |
|---|---|---|
| UNVERIFIED | TEN-007 closure-eligibility | tenant-lifecycle.controller.ts:42 |
| NOT_IMPLEMENTED | TEN-007 export/closure-request | :79, :107 |
| UNVERIFIED | ORD-007 evaluate | order-acceptance.controller.ts:43 |
| INTERNAL_SIMULATION + not persisted/wired | NOT-003 ×3 | notification-preferences.controller.ts:33-40,146,178,209 |
| INTERNAL_SIMULATION（monetaryEffect=NONE） | FEE-007 simulate | fee-simulation.controller.ts:14,59 |
| INTERNAL_SIMULATION | subscription renewals | subscription.controller.ts:29,98 |
| MOCK_ONLY + monetaryEffect=NONE | refund-buyer ×5 | refund-buyer.controller.ts:135,141,149 |
| MOCK_ONLY | fulfillment service-profiles/orders | fulfillment.controller.ts:64 |
| INTERNAL_SIMULATION | identity payout-eligibility | identity-lifecycle.controller.ts:201,206 |
| INTERNAL_SIMULATION | identity cases/history | platform-identity.controller.ts:54,69 |
| INTERNAL_SIMULATION | onboarding | onboarding.controller.ts:40 |
| OBSERVATION_ONLY | reconciliation-differences | reconciliation-differences.controller.ts:5 |

---

## 5. 9 个新端点 fail-closed 契约（上一整改轮已落地）

| 端点 | 契约 |
|---|---|
| GET /merchant/tenant-lifecycle/closure-eligibility | UNVERIFIED / NO_AUTHORITATIVE_SOURCE / 六项 checks 全 UNVERIFIED |
| POST .../export-request | NOT_IMPLEMENTED / persisted:false / NO_APPROVED_PERSISTENCE_PATH |
| POST .../closure-request | 同上，deletionPerformed:false |
| POST /merchant/orders/:orderNo/acceptance/evaluate | UNVERIFIED / NO_AUTHORITATIVE_ORDER_SOURCE / fulfilmentExit:'fact.to' |
| GET/PATCH /merchant/notification-preferences、POST /unsubscribe | IN_MEMORY_PROCESS_LOCAL / persisted:false / deliveryInterception:NOT_WIRED |
| POST /merchant/fees/simulate | INTERNAL_SIMULATION / monetaryEffect:NONE / ledgerWritten:false |
| GET /merchant/usage/quota | 真实读，但默认 InMemory 且不计价 |

真实 HTTP 测试 21/21 PASS（`unified-http-audit.test.ts`，HTTP_AUDIT_TEST_FINAL.log SHA 3d300a38…）。

---

## 6. 事件与集成契约

| 事件源 | 规范 | 消费方 |
|---|---|---|
| payment `fact.to` | 唯一履约成功出口（payment-intake.service.ts:124/308） | fulfillment / buyer 权益 |
| unified domain events | subscription/incident 审计事件（append-only） | Repository 事件表 |
| outbox dedupe | ops.notification.ts:73-258，PENDING/SENT/DEAD_LETTER + 重试（MAX_OUTBOX_ATTEMPTS=3） | notification（NOOP sink） |
| Traffic/Social（待建） | 必须复用 Core 事件规范与 file 基础设施 | 不建第二套 |

---

## 7. 契约治理结论

- 7 项契约错位本轮修复（前端路径），不增后端别名（避免扩张权限面）。
- BE_ONLY 18 端点属内部运维性质，不构成缺口。
- 12 组无权威源端点保持明确标记，不计真实能力。
- 未虚构事件契约；Traffic/Social 集成合同见 08 文档。
