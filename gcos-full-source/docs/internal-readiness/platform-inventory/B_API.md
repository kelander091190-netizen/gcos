# GCOS 全平台盘点 — B 板块：后端 API 与数据源（只读实证）

TASK_ID: `GCOS-PLATFORM-INTEGRATION-AND-CAPABILITY-CLOSURE-001` / B_API
性质: **只读盘点**。未改任何源码/配置/Migration，未连生产 DB、未连真实 Provider、未跑测试。
唯一权威源: `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
team-lead 提供基线 HEAD: `1d5b58cda4935b05a58b68177f8ff899f2429ff7`（工作区无 `.git` 元数据，`git rev-parse` 不可用，HEAD 未能本地复核；本盘点全部结论基于当前磁盘源码实读）。

## 0. 口径与方法

- Controller 前缀与路由来自 `apps/api/src/**/*.controller.ts` 实读（53 文件，含单文件多 `@Controller` 类）。
- 路由装饰：`@Get` 138 / `@Post` 155 / `@Patch` 15 / `@Put` 1 / `@Delete` 4 = **313 条装饰器**；去重后 **279 个唯一 method+path**（`@Controller()` 无前缀的 finance-governance、refund-buyer 以方法级完整路径计入）。
- 前端路径来自 `apps/web/src/lib/api-endpoints.ts` 的 `API_PATHS`（`as const`，268 条唯一路径字面量），并含 `OPENAPI`-风格 `{method,path,operationId}` 清单。
- Guard/权限/DTO/Service 均为逐 Controller grep + 抽样实读；因体量巨大（313 路由），端点级下表以 Controller 为单位聚合 Guard 与权限，逐路由给出 method+path+行号；未逐条展开 DTO 类名（抽样覆盖高风险域）。
- 数据源分类以服务构造器注入的 Repository/Store 端口与 fail-closed 标记为准，**不把 Mock/InMemory/INTERNAL_SIMULATION 计为真实能力**。

---

## 1. 全量 Controller → method+path 表（53 文件 / 279 唯一端点）

记法：`METHOD /path (file:line)`；前缀见括号前 Controller 段。Guard 缩写：S=SessionGuard, M=MerchantRoleGuard, P=PlatformGuard, CSRF=CsrfGuard, BS=BuyerSessionGuard, CP=CommercialPlatformGuard。

### 1.1 认证与身份（auth / identity / platform-auth）
| Controller 前缀 | 端点 | Guard/权限 |
|---|---|---|
| `auth` (`auth/auth.controller.ts:15`) | POST /auth/register (:27), POST /auth/login (:47), POST /auth/logout (:67), GET /auth/me (:76) | 无类级 Guard（AuthService 内部) |
| `auth` (`auth/account-security.controller.ts:64`) | POST /auth/email-verification/request(:71)/confirm(:89), password-reset/request(:107)/confirm(:125), mfa/enroll(:143)/confirm(:151)/unbind(:169), mfa/step-up/challenge(:192), mfa/recovery/request(:227)/complete(:249), sessions/revoke-all(:274) | 无类级 Guard；StepUp/AccountSecurityService |
| `platform/auth` (`platform/platform-auth.controller.ts:35`) | POST /platform/auth/login(:51)/logout(:74), GET /platform/auth/me(:84), POST mfa/step-up/challenge(:101)/enroll(:123)/confirm(:131), POST mfa/recovery/:requestId/review(:146) | PlatformService + StepUp；`:146` 需 platform:account:recovery-approve |
| `merchant/identity` (`identity/merchant-identity.controller.ts:15`) | GET binding(:20), POST persons(:37), POST relationships(:56), GET relationships(:75), POST cases(:89), GET cases(:109), GET cases/:caseId/history(:123), GET access-audit(:141) | S + IdentityService |
| `merchant/kyb` (`identity/merchant-kyb.controller.ts:15`) | GET status(:20), POST submissions(:31)/supplement(:50)/resubmit(:69), GET history(:88) | S + IdentityService |
| `platform/identity` (`identity/platform-identity.controller.ts:30`) | GET cases(:50), GET cases/:caseId/history(:65), POST cases/:caseId/decision(:83) | P；platform:merchant:read/suspend；INTERNAL_SIMULATION(:54,:69) |
| `merchant/identity/lifecycle` (`identity/identity-lifecycle.controller.ts:27`) | POST subjects(:32), GET subjects(:51), POST objects(:67)/objects/delete-request(:86)/objects/download-request(:107), POST cases/:caseId/kyc-submission(:128)/appeal(:152), GET payout-eligibility(:176), GET review-policy(:197) | S；platform:merchant:read；payout-eligibility=INTERNAL_SIMULATION(:201-206) |
| `platform/identity/lifecycle` (`identity/identity-lifecycle.controller.ts:194`) | GET payout-eligibility(:176 复用类方法), GET review-policy(:197) | P |
| `merchant/account-lifecycle` (`identity/account-lifecycle.controller.ts:34`) | GET current(:39), POST export-request(:56)/closure-request(:75)/verify(:98)/grace(:118)/close(:138) | S+M(部分 OWNER)；StepUp account_closure/bulk_export |
| `platform/account-lifecycle` (`identity/account-lifecycle.controller.ts:161`) | POST :tenantId/:userId/legal-hold(:166)/legal-hold/release(:190) | P；platform:account:legal-hold；MFA step-up legal_hold_release |

### 1.2 商户 / 团队 / 入驻 / 报告 / 结算
| Controller 前缀 | 端点 | Guard/权限 |
|---|---|---|
| `merchant` (`merchant/merchant.controller.ts:12`) | GET overview(:17)/profile(:27)/customers(:40), PATCH profile(:53) | S+M；READ/SETTINGS_MANAGE |
| `merchant/team` (`merchant/merchant-team.controller.ts:23`) | GET members(:28)/invitations(:36)/permissions(:44), POST invitations(:52)/invitations/accept(:63)/invitations/:id/resend(:74), PATCH invitations/:id/cancel(:88)/members/:userId/role(:102)/members/:userId/remove(:120) | S+M；MEMBER_MANAGE/READ |
| `merchant` (`merchant/merchant-operations.controller.ts:23`) | GET refunds(:28), POST refunds(:39), GET refunds/:refundId(:56), GET transactions(:67), GET review-status(:81) | S；READ/REFUND |
| `merchant/onboarding` (`merchant/onboarding.controller.ts:45`) | GET csrf-token(:50), PATCH draft(:59), POST submit(:73), GET provider-status(:87)/capability(:99), POST appeal(:111) | S；INTERNAL_SIMULATION(:40) |
| `platform/onboarding` (`merchant/onboarding.controller.ts:131`) | POST review/:tenantId(:135), POST provider-status/:tenantId(:161) | P；platform:merchant:suspend |
| `merchant/reports` (`reporting/reporting.controller.ts:13`) | GET overview(:18), GET reports/overview(:40), GET ops/governance(:51) | MerchantReporting S；PlatformReporting(second class `platform`) CP + platform:dashboard:read |
| `platform` (`reporting/reporting.controller.ts:31`) | GET reports/overview(:40), GET ops/governance(:51) | CP |
| `merchant/settlement` (`settlement/settlement-center.controller.ts:22`) | GET center(:27)/applications(:44), POST applications(:59) | S；SETTLEMENT_READ/SETTLEMENT_REQUEST |

### 1.3 商品 / 店铺 / 购物车 / 报价 / 订单
| Controller 前缀 | 端点 | Guard/权限 |
|---|---|---|
| `products` (`product/product.controller.ts:27`) | GET (:32)/:id(:48), POST (:57), PATCH :id(:66)/:id/status(:75), DELETE :id(:88) | S；CREATE/READ/UPDATE/DELETE/PUBLISH |
| `store` (`store/store.controller.ts:12`) | GET (:18), POST (:27), PATCH :id(:36), POST :id/publish(:46)/:id/pause(:55)/:id/resume(:64) | S；READ/SETTINGS_MANAGE |
| `carts` (`cart/cart.controller.ts:42`) | POST (:47), GET :cartId(:57), POST :cartId/items(:63), PATCH :cartId/items/:productId(:73), DELETE :cartId/items/:productId(:90), POST :cartId/cancel(:108), GET :cartId/checkout-input(:118) | S + CartService(CART_REPOSITORY) |
| `buyer/carts` (`buyer/buyer-cart.controller.ts:25`) | POST prepare(:29) | BuyerCartOrchestrationService |
| `buyer/carts` (`buyer/buyer-scoped-cart.controller.ts:60`) | GET recover(:67)/:cartId(:93), POST recover/:cartId/claim(:79)/:cartId/items(:106)/:cartId/cancel(:164), PATCH :cartId/items/:productId(:124), DELETE :cartId/items/:productId(:142) | BuyerScopedCartService + BuyerCartRecoveryService |
| `quotes` (`quote/quote.controller.ts:34`) | POST (:40)/:quoteId/consume(:55), GET :quoteId/history(:73), POST :quoteId/access/revoke(:97) | QuoteService |
| `orders` (`order/order.controller.ts:16`) | GET (:21)/page(:45)/:orderNo(:74) | S；READ |
| `public` (`order/public-order.controller.ts:17`) | GET stores/:slug(:21)/stores/:slug/products(:27)/stores/:slug/products/:id(:41), POST orders(:47)/orders/:orderNo/pay(:66)/cancel(:80)/query(:101)/download-url(:122) | 公开 + OrderService |
| `buyer` (`buyer/buyer.controller.ts:42`) | POST session(:52)/orders(:74)/checkout(:111)/session/logout(:158)/session/rotate(:174)/claim/request(:197)/claim/:orderNo/confirm(:218), GET session(:146)/identity-links(:255) | BuyerSession/Claim/Checkout/OrderService |
| `buyer` (`buyer/buyer-fulfillment.controller.ts:11`) | GET orders/:orderNo/fulfillment(:16) | BS |
| `buyer` (`buyer/buyer-order-center.controller.ts:9`) | GET orders(:13) | BuyerOrderCenterService |

### 1.4 支付 / 退款 / 履约 / 财务观察 / Provider
| Controller 前缀 | 端点 | Guard/权限 |
|---|---|---|
| `internal/payment-events` (`payment-internal.controller.ts:15`) | POST (:22)/worker/tick(:35)/worker/treap(:43) | internal token gate；PaymentIntakeService + PaymentRecoveryWorker（fact.to 唯一履约出口） |
| `internal/payments` (`payment-query.controller.ts:25`) | GET :id(:29)/:id/status(:40)/:id/timeline(:51) | internal token + TenantGate；PaymentQueryService（只读投影） |
| `internal/payment-events` (`recovery-runtime.controller.ts:14`) | POST worker/run-once(:21) | token gate；RecoveryOrchestrator（T_REAP→TICK→RELAY） |
| `platform/refunds` (`refund/platform-refund.controller.ts:26`) | GET (:40)/:refundId/result(:76), POST :refundId/review(:90)/decision(:112)/submit(:140)/resolve-unknown(:175) | P+CP；refund:read/decide/resolve/submit；StepUp large_refund；MOCK_ONLY/monetary=NONE 语义见 :135-149 |
| `@Controller()` (`refund/refund-buyer.controller.ts:34`) | POST orders/:orderId/refund-requests(:41), POST buyer/orders/:orderNo/refund-requests(:84), GET buyer/refunds(:137)/buyer/refunds/:refundId(:160), POST buyer/refunds/:refundId/cancel(:176) | BS；factMode=MOCK_ONLY, monetaryEffect=NONE |
| `merchant/fulfillment` (`fulfillment/fulfillment.controller.ts:19`) | POST service-profiles(:24)/orders(:61)/orders/:orderNo/events(:127), GET service-profiles(:45)/orders(:82)/orders/:orderNo(:98)/orders/:orderNo/events(:111) | S；MOCK_ONLY binding(:64) |
| `platform` (`financial-observation.controller.ts:16`) | GET financial-observation(:21)/reconciliation(:42) | P；platform:ledger:read；只读投影 |
| `platform` (`reconciliation-differences.controller.ts:22`) | GET reconciliation/differences(:27) | P；platform:ledger:read；OBSERVATION_ONLY |
| `@Controller()` (`finance-governance.controller.ts:26`) | POST merchant/finance/approval-requests(:30), POST platform/finance/approvals/:id/decide(:49), GET platform/finance/approvals/:id(:73), POST platform/finance/periods/:period/lock(:81), GET platform/finance/periods/:period(:104) | SETTLEMENT_REQUEST / platform:ledger:read / platform:account:recovery-approve |
| `merchant/provider-account` (`merchant-provider-account.controller.ts:12`) | POST (:17), GET (:35)/binding(:44)/capabilities(:70), POST binding/activate(:53) | S；StepUp provider_live_switch；PROVIDER_BINDING_STORE |
| `provider-webhooks` (`provider-webhook.controller.ts:8`) | POST :providerId(:12) | 验签 + 服务端解析 tenant；PROVIDER_WEBHOOK_AUDIT_STORE（默认 InMemory） |

### 1.5 Ops / 平台运营 / 功能开关 / 文件 / 网站
| Controller 前缀 | 端点 | Guard/权限 |
|---|---|---|
| `buyer/ops` (`ops/buyer-ops.controller.ts:28`) | POST disputes(:45)/:id/evidence(:109)/:id/cancel(:159)/tickets(:206)/:id/reply(:267)/:id/reopen(:313)/notifications/:id/read(:387), GET disputes(:83)/:id(:96)/tickets(:244)/:id(:257)/notifications(:359)/notifications/unread(:373) | BS；Dispute/Ticket/NotificationCenterService |
| `merchant/ops` (`ops/merchant-ops.controller.ts:22`) | GET disputes(:40)/:id(:53)/tickets(:152)/:id(:165)/notifications(:268)/notifications/unread(:282), POST disputes/:id/respond(:66)/tickets(:113)/:id/reply(:178)/:id/reopen(:223)/notifications/:id/read(:296) | S；同 Ops 服务三件套 |
| `platform/ops` (`ops/platform-ops.controller.ts:47`) | disputes 系列(:68,:82,:96,:119,:141,:163,:211), tickets 系列(:260-:409), notifications(:457,:475,:492), outbox(:537,:551,:573), users(:592,:606,:630), roles(:655), settings(:669,:683 PUT), audit(:707) | P；StepUp privilege_elevation；OPS_* REPOSITORY |
| `platform/ops` (`ops/feature-flag.controller.ts:22`) | POST feature-flags(:41)/feature-flags/mutations(:72), GET feature-flags(:101)/:key/events(:115)/:key/evaluation(:130) | P；StepUp feature_flag_change；OPS_FEATURE_FLAG_REPOSITORY |
| `files` (`files/file.controller.ts:11`) | POST upload-intent(:16)/:id/confirm(:26)/:id/rescan(:61), GET (:36)/:id(:43)/:id/download-url(:50) | S；StepUp identity_document_access(:43) |
| `health` (`health/health.controller.ts:7`) | GET live(:11)/ready(:17) | HealthService |
| `platform` (`platform/platform.controller.ts:19`) | GET category-policies(:32)/:code(:39)/dashboard(:61)/merchants(:71)/:id(:78)/stores(:102)/products(:109)/orders(:116)/audit(:126), POST category-policies/:code(:46)/merchants/:id/status(:88) | P；多项 platform:* 权限 |
| `platform` (`platform/platform-operations.controller.ts:24`) | GET orders/:orderNo/detail(:36)/ledger(:46)/risk(:56)/ledger/projection(:64)/merchant-reviews(:87), POST merchant-reviews/:tenantId/decide(:103) | CP；platform:ledger/order/risk/merchant 权限 |
| `website` (`website/website.controller.ts:47`) | 31 端点：GET (:63)/:websiteId/pages(:97)/pages/:pageId(:122)/:websiteId/publish(:142)/releases/:releaseId/preview(:191)/:websiteId/releases(:200)/theme-presets(:264)/:websiteId/settings(:270)/:websiteId/template/export(:298)/templates(:348)/templates/gallery(:355)/templates/:templateId(:365); POST (:70)/:websiteId/pages(:104)/:websiteId/publish(:149)/unpublish(:167)/rollback(:176)/:websiteId/pages/reorder(:234)/pages/:pageId/home(:255)/:websiteId/template/import(:312)/templates(:332)/templates/:templateId/import(:375); PATCH :websiteId(:79)/pages/:pageId/draft(:129)/pages/:pageId(:209)/:websiteId/settings(:280); DELETE pages/:pageId(:222) | S；CREATE/UPDATE/DELETE/PUBLISH/SETTINGS_MANAGE |
| `public/websites` (`website/public-website.controller.ts:17`) | GET :slug(:21)/:slug/images/:fileId(:45) | PublicWebsiteService |

### 1.6 unified 新增 7 Controller（本轮 fail-closed 整改后，详见 §4）
| Controller 前缀 | 端点 | Guard/权限 |
|---|---|---|
| `merchant/subscription` (`unified/subscription.controller.ts:32`) | GET (:37)/entitlement(:130)/events(:163), POST (:53)/transitions(:72)/renewals(:91)/plan-change(:111)/plan-preview(:148) | S；READ/SETTINGS_MANAGE；SubscriptionService + SUBSCRIPTION_REPOSITORY |
| `merchant/usage` (`unified/usage.controller.ts:18`) | POST events(:23), GET quota(:38)/bill(:58) | S；CREATE/READ；UsageService + USAGE_REPOSITORY |
| `platform/ops/incidents` (`unified/incident.controller.ts:37`) | GET (:43)/:id(:53), POST (:63)/:id/transitions(:80) | P；platform:audit:read/refund:resolve；StepUp incident_mutation；INCIDENT_REPOSITORY |
| `merchant/fees` (`unified/fee-simulation.controller.ts:51`) | POST simulate(:54) | S+M(READ)；simulateFee 纯函数，NO_DI |
| `merchant/orders` (`unified/order-acceptance.controller.ts:27`) | POST :orderNo/acceptance/evaluate(:30) | S+M(READ)；纯领域，NO_DI，UNVERIFIED |
| `merchant/notification-preferences` (`unified/notification-preferences.controller.ts:113`) | GET (:121), PATCH (:156), POST unsubscribe(:186) | S+M(READ/UPDATE)；InMemoryNotificationPreferenceStore |
| `merchant/tenant-lifecycle` (`unified/tenant-lifecycle.controller.ts:26`) | GET closure-eligibility(:29), POST export-request(:68)/closure-request(:96) | S+M(READ/CREATE)；纯领域，NO_DI，UNVERIFIED/NOT_IMPLEMENTED |

---

## 2. 数据源 / 持久化实证

- **真 PG + 冻结边界内 Repository**：支付摄取/查询、退款、履约、购物车、订单、商品、店铺、报价、财务观察、Ops（dispute/ticket/feature-flag/admin/audit）、身份（IDENTITY_REPOSITORY）、Provider binding/audit(0054)。服务构造器注入 `*_REPOSITORY` 端口（§1 统计 17 类端口）。
- **PG 但 dual-GUC / fail-closed**：`financial-observation`、`reconciliation-differences`（platform:ledger:read，只读投影，不 resolve/mutate）。
- **InMemory 默认 + 可切 postgres（无自动 cutover）**：`unified` slice — `SUBSCRIPTION_REPOSITORY`/`USAGE_REPOSITORY`/`INCIDENT_REPOSITORY` 由 `unified-persistence-mode.ts` 的 `SUBSCRIPTION_PERSISTENCE_MODE` 单开关选择（memory 默认，未知值 fail-closed）。`notification-preferences` 仅 InMemory，`@Injectable()` + 显式 `@Inject(InMemoryNotificationPreferenceStore)`。
- **纯领域纯函数（无持久层）**：`fee-simulation.simulateFee`、`order-acceptance.evaluateAutoAcceptance`、`tenant-lifecycle.evaluateTenantClosure/buildExportScope`。三者都返回 fail-closed 标记，无数据库写入。
- **Mock/Simulation 标注**：refund-buyer(`factMode=MOCK_ONLY`, `monetaryEffect=NONE`, :135-149)、fulfillment(MOCK_ONLY binding, :64)、platform identity payout-eligibility(INTERNAL_SIMULATION, :201-206)、onboarding(INTERNAL_SIMULATION, :40)、subscription(INTERNAL_SIMULATION, :29/:98)。

---

## 3. 能力分类结论

| 分类 | 典型端点 | 判据 |
|---|---|---|
| **真正可用（PG 权威 + 幂等 + 测试）** | payment-internal/query, quote, cart, buyer checkout, product, store, order, refund(platform 决策链), Ops disputes/tickets, identity/kyt | 注入 PG Repository，有 token/guard/CSRF，多数有同域单测 |
| **只读 API** | internal/payments/*, platform/financial-observation, platform/reconciliation, platform/reconciliation/differences, platform dashboard/risk/ledger/projection | GET + 只读投影，OBSERVATION_ONLY，不 mutate |
| **InMemory API** | unified subscription/usage/incident（默认 memory）、notification-preferences（永久 process-local） | 默认 InMemory；后者 `persisted=false, volatile=true, restartLoss=true, deliveryInterception=NOT_WIRED` |
| **Mock / INTERNAL_SIMULATION API** | refund-buyer、merchant/fulfillment(MOCK_ONLY)、onboarding、platform identity payout-eligibility、subscription renewal、merchant/fees/simulate | 明确标注 MOCK_ONLY / INTERNAL_SIMULATION / monetaryEffect=NONE |
| **只返回固定/派生数据** | health live/ready、platform/identity review-policy、platform/ops settings/roles、website theme-presets/templates/gallery | 常量或配置派生，无业务事实创建 |
| **fail-closed / 无权威数据源（本轮 9 端点，§4）** | TEN-007 3、ORD-007、NOT-003 3（部分）、FEE-007（模拟）、USAGE quota | 返回 UNVERIFIED / NOT_IMPLEMENTED / INTERNAL_SIMULATION |
| **无前端调用的后端端点（BE_ONLY，18）** | internal/payments/*, internal/payment-events/*, platform/account-lifecycle legal-hold, platform/category-policies, platform/ops/feature-flags, platform/ops/governance, platform/reports/overview | 内部运维/internal token 端点，前端无需调用属正常；详见附录 A |

---

## 4. 9 个新端点 fail-closed 契约核对（当前磁盘源码实证）

| # | PRD | method+path | 当前响应标记 | 数据源 | 测试 |
|---|---|---|---|---|---|
| 1 | TEN-007 | GET /merchant/tenant-lifecycle/closure-eligibility (`tenant-lifecycle.controller.ts:29-66`) | `code=UNVERIFIED, eligible=false, authoritative=false, deletionPerformed=false, reason=NO_AUTHORITATIVE_SOURCE, checks{6×UNVERIFIED}, errors[]`；**不再信任任何客户端字段**，改 GET 无参 | 无（NO_DI） | `unified-http-audit.test.ts` TEN-007 系列 |
| 2 | TEN-007 | POST /merchant/tenant-lifecycle/export-request (:68-93) | `status=NOT_IMPLEMENTED, persisted=false, authoritative=false, reason=NO_APPROVED_PERSISTENCE_PATH`，无 requestReference | 无 | 同上 |
| 3 | TEN-007 | POST /merchant/tenant-lifecycle/closure-request (:96-120) | `status=NOT_IMPLEMENTED, persisted=false, deletionPerformed=false, reason=NO_APPROVED_PERSISTENCE_PATH` | 无 | 同上 |
| 4 | FEE-007 | POST /merchant/fees/simulate (`fee-simulation.controller.ts:54`) | `mode=INTERNAL_SIMULATION, monetaryEffect=NONE, audit.ledgerWritten=false`；非法输入 → 400 (`VALIDATION_ERROR`) | simulateFee 纯函数 | `unified-http-audit.test.ts` FEE-007 系列 |
| 5 | ORD-007 | POST /merchant/orders/:orderNo/acceptance/evaluate (`order-acceptance.controller.ts:30`) | `code=UNVERIFIED, accepted=false, stateChanged=false, authoritative=false, fulfilmentExit=fact.to, reason=NO_AUTHORITATIVE_ORDER_SOURCE`；无 `@Body` 可伪造字段 | 无（NO_DI） | 同上 ORD-007 系列 |
| 6 | NOT-003 | GET /merchant/notification-preferences (`notification-preferences.controller.ts:121`) | `rows[], persistence=IN_MEMORY_PROCESS_LOCAL, persisted=false, volatile=true, restartLoss=true, deliveryInterception=NOT_WIRED, authoritative=false` | InMemory store | 同上 NOT-003 系列 |
| 7 | NOT-003 | PATCH /merchant/notification-preferences (:156) | 同上 disclosure + `decision`；SECURITY 禁改 | InMemory store | 同上 |
| 8 | NOT-003 | POST /merchant/notification-preferences/unsubscribe (:186) | 同上 disclosure；已实现幂等（重复退订保留原 unsubscribedAt） | InMemory store | 同上 |
| 9 | USAGE | GET /merchant/usage/quota (`usage.controller.ts:38`) | 真实读 USAGE_REPOSITORY；默认 InMemory，quota 为消费投影，不计价（no pricing） | USAGE_REPOSITORY | `unified-persistence.test.ts`, `unified-domain.test.ts` |

结论：**9 端点的 fail-closed 契约已全部落地并经 21 项真实 HTTP 测试验证**（`unified-http-audit.test.ts`，21/21 PASS，EXIT=0）。其中 TEN-007×3、ORD-007 明确无权威数据源；NOT-003 明确无持久化且未接入 `NotificationCenterService.enqueue`；FEE-007/USAGE 是受控模拟/计量，非真实计费。

---

## 5. 前后端契约不一致清单（前端调用但后端 method+path 不匹配）

对照 `API_PATHS`（268）与后端唯一路径（279），**7 条前端路径无精确后端对应**，全部为前缀错位（前端用 `merchant`，后端注册在 `platform` 或 `platform/reports`）：

| # | 前端 API_PATH | 前端定义行 | 实际后端 | 后端行号 | 性质 |
|---|---|---|---|---|---|
| 1 | POST `/merchant/account-lifecycle/:tenantId/:userId/legal-hold` | :97, :803 | POST `/platform/account-lifecycle/:tenantId/:userId/legal-hold` | `identity/account-lifecycle.controller.ts:166` | 前缀错位 merchant→platform |
| 2 | POST `/merchant/account-lifecycle/:tenantId/:userId/legal-hold/release` | :99, :810 | POST `/platform/account-lifecycle/:tenantId/:userId/legal-hold/release` | :190 | 同上 |
| 3 | GET `/merchant/identity/lifecycle/review-policy` | :122, :936 | GET `/platform/identity/lifecycle/review-policy` | `identity/identity-lifecycle.controller.ts:197` | 前缀错位 |
| 4 | POST `/merchant/onboarding/provider-status/:tenantId` | :145, :1076 | POST `/platform/onboarding/provider-status/:tenantId` | `merchant/onboarding.controller.ts:161` | 前缀错位 |
| 5 | POST `/merchant/onboarding/review/:tenantId` | :146, :1083 | POST `/platform/onboarding/review/:tenantId` | :135 | 前缀错位 |
| 6 | GET `/merchant/reports/ops/governance` | :326, :2010 | GET `/platform/ops/governance` | `reporting/reporting.controller.ts:51` | 前缀错位（merchant/reports→platform/ops） |
| 7 | GET `/merchant/reports/reports/overview` | :328, :2024 | GET `/platform/reports/overview` | `reporting/reporting.controller.ts:40` | 双 reports + 前缀错位 |

说明：这些多为「平台级管理操作」被前端误挂在 merchant 前缀下，前端调用会 404。属真实契约不一致，需 team-lead 决策改前端路径或后端增补别名（后者会扩张平台权限面，须谨慎）。注：`/merchant/reports/overview`（:327）对应 `merchant/reports` 类，属**正确**匹配，不在不一致清单。

---

## 6. 无权威数据源端点汇总（返回 INTERNAL_SIMULATION / UNVERIFIED / NOT_IMPLEMENTED / MOCK_ONLY / OBSERVATION_ONLY）

| 标记 | 端点 | 文件:行 |
|---|---|---|
| UNVERIFIED | TEN-007 closure-eligibility | `unified/tenant-lifecycle.controller.ts:42` |
| NOT_IMPLEMENTED | TEN-007 export/closure-request | :79, :107 |
| UNVERIFIED | ORD-007 evaluate | `unified/order-acceptance.controller.ts:43` |
| INTERNAL_SIMULATION + not persisted/not wired | NOT-003 ×3 | `unified/notification-preferences.controller.ts:33-40,146,178,209` |
| INTERNAL_SIMULATION (monetaryEffect=NONE) | FEE-007 simulate | `unified/fee-simulation.controller.ts:14,59` |
| INTERNAL_SIMULATION | subscription renewals | `unified/subscription.controller.ts:29,98` |
| MOCK_ONLY + monetaryEffect=NONE | refund-buyer ×5 | `refund/refund-buyer.controller.ts:135,141,149` |
| MOCK_ONLY | fulfillment service-profiles/orders | `fulfillment/fulfillment.controller.ts:64` |
| INTERNAL_SIMULATION | platform identity payout-eligibility | `identity/identity-lifecycle.controller.ts:201,206` |
| INTERNAL_SIMULATION | platform identity cases/history | `identity/platform-identity.controller.ts:54,69` |
| INTERNAL_SIMULATION | onboarding | `merchant/onboarding.controller.ts:40` |
| OBSERVATION_ONLY | reconciliation-differences | `financial-ledger/observation/reconciliation-differences.controller.ts:5` |

合计 **12 组、约 20+ 端点**标记为非权威/模拟/fail-closed，不得计入「真实可用能力」。

---

## 7. 可内部补齐项（基于本盘点，仅建议，未实施）

1. **契约错位 7 项（§5）**：若产品意图是商户自助，可在 `merchant/*` 增薄代理端点复用 platform service（须新增 platform:merchant:* → merchant role 权限映射，触碰权限面，**需创始人授权**，否则归 C）；若仅前端路径写错，frontend-lead 改 `API_PATHS` 即可（B，零后端风险）。
2. **NOT-003 真实拦截**：将 `canNotify` 接入 `NotificationCenterService.enqueue`（`ops/ops.notification.ts:74`）可让退订真正生效 —— 但涉及 ops 发送路径（另一授权范围），归 C（授权约束）。
3. **TEN-007 / ORD-007 权威数据源**：需真实 tenant 业务计数 / order 读取 Repository，当前全库无 `findByOrderNo`/tenant closure evidence source —— 归 C（无数据源 + 真实关闭需法律/平台判定）。
4. **FEE-007 / USAGE 真实计费**：需真实 Provider/funds —— 归 C（硬边界禁止）。
5. **前端无调用的 18 个后端端点**：internal/运维端点属正常，无需补齐；非缺口。

---

## 附录 A：BE_ONLY 端点（后端有、前端 API_PATHS 无精确对应，18）
`/buyer/refunds`(GET), `/internal/payments/:id`|`/:id/status`|`/:id/timeline`, `/merchant/usage/events`(POST), `/platform/account-lifecycle/:tenantId/:userId/legal-hold`|`/release`, `/platform/category-policies`|`/:code`, `/platform/identity/lifecycle/review-policy`, `/platform/onboarding/provider-status/:tenantId`|`/review/:tenantId`, `/platform/ops/feature-flags`(POST)|`/mutations`|`/:key/evaluation`|`/:key/events`, `/platform/ops/governance`, `/platform/reports/overview`。绝大多数为 internal token 端点或平台管理端点，前端不直接调用属预期。

## 附录 B：证据与复核命令
- 路由提取：`grep -rn "@\(Get\|Post\|Patch\|Put\|Delete\)(" --include="*.controller.ts" apps/api/src`（313 命中 → 279 唯一）
- Controller 前缀：`grep -rn "@Controller(" --include="*.controller.ts" apps/api/src`
- 前端路径：`apps/web/src/lib/api-endpoints.ts` 的 `API_PATHS`（18-394 行 `as const`）与其后 `{method,path,operationId}` 清单
- 路径 diff：Python 归一化比对（去尾斜杠、`/api` 前缀剥离），FE_ONLY=7, BE_ONLY=18
- 能力标记：`grep -rnE "INTERNAL_SIMULATION|UNVERIFIED|NOT_IMPLEMENTED|MOCK_ONLY|OBSERVATION_ONLY" --include="*.controller.ts" apps/api/src`
- 只读声明：本盘点未运行写操作；测试结论（21/21、80/8）引用 team-lead 已落盘证据，本轮未重跑测试。
