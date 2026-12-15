# CORE_TRANSACTION_ARCHITECTURE.md

- 任务：`GCOS-CORE-COMMERCE-TRANSACTION-SYSTEM-COMPLETION`（Task #72）
- 作者：team-lead（WorkBuddy）
- 日期：2026-12-16
- 范围声明：**内部工程证据（internal MOCK_ONLY engineering evidence）**。本文件描述的是在既有 GCOS 代码基线上闭合的「内部 MOCK_ONLY 商业交易闭环」，不是新建交易系统，也不代表具备真实全球收款/清算/履约能力。`COMMERCIAL_RELEASE: NOT_READY`。

## 1. 目标与不变量

| 项 | 内容 |
|---|---|
| 目标 | 把既有 Product / Cart / Quote / Buyer Checkout / Order / Payment Intake / Financial Ledger / Fulfillment / Refund / Ops Dispute / 三端 UI 串成一条**可验证的内部 MOCK_ONLY 闭环**：商品发布 → 公开目录 → 购物车 → 服务端 Quote → Checkout 幂等 → 订单+不可变快照 → MOCK 支付 → 支付事件持久化 → 验证 → Order Paid → Fulfillment 授权/下载授权 → 退款案件 → 争议 → Ledger 观察 → 三端一致。 |
| 基线 | 分支 `delivery/full-source-20261214`，基线 HEAD `cb31952c24cb1d11064865a30fb5cb539fafd9d5`；`main` 不改、不强推、不建 PR。 |
| 冻结边界（未触碰） | `apps/api/src/auth/session.guard.ts`（`ae4ce7cd…`）、`apps/api/src/platform/platform.guard.ts`（`1f2cf6c2…`）、`packages/contracts/src/payment-state-machine.ts`（`b2eb4b06…`）、`infrastructure/db/*.sql`（摘要 `e288d18a…54f16`）；不改既有 Migration、不执行新 Migration、不切换默认持久化模式、不接真实 Provider/资金。 |
| 资金边界 | 真实 Provider 默认 DISABLED；MOCK_ONLY 不产生真实扣款、不标为真实成功；不建商户钱包/可提现余额/托管本金/代收代付/Payout；所有 Mock 能力标 `MOCK_ONLY` / `NOT_LIVE` / `authoritative:false`。 |
| 租户边界 | 客户端 `tenantId` 永不被信任；租户来自会话/服务端解析；Postgres 侧 `withTenant` + FORCE RLS 为最后防线。 |

## 2. 端到端架构总览

```
[商户端 /dashboard]
  ProductController ── CategoryPolicyService（分类准入，fail-closed）
        │  create(draft) → PATCH status active（assertPublishable：分类/文件/金额闸门）
        ▼
  StoreController.publish ──► public_store_index（slug, is_public, tenant active）
        │
        ▼
[买家端 /s/:slug → /checkout/:slug/:productId]
  GET  /public/stores/:slug/products[/:id]   （公开投影：amount_minor + amount_status + currency 三字段）
  POST /buyer/session                         （gcos_buyer_session + gcos_buyer_csrf 双提交 cookie）
  POST /buyer/carts/prepare                   BuyerSessionGuard + BuyerCsrfGuard + RateLimitGuard
        │  BuyerCartOrchestrationService.prepare
        │    ├─ resolvePublicStore(public_store_index)
        │    ├─ assertSessionEmail（会话邮箱 == 提交邮箱，fail-closed）
        │    ├─ assertProductPublished（active + digital + 同 store）
        │    ├─ QuoteService.createQuote ── withTenant 单事务（quote + quote_access；approved_currency fail-closed；分类 quote 闸门；幂等键）
        │    └─ CartService.create + buyer_cart_access 锚点 + CartService.checkoutInput
        │  返回 {ok:true,data:{cartId,quoteId,cartVersion,accessToken(一次性),termsVersion,regionCode,checkoutInput,amounts,pricingCurrency,expiresAt},request_id}
        ▼
  POST /buyer/checkout                        BuyerSessionGuard + BuyerCsrfGuard + RateLimitGuard
        │  Authorization: Bearer <Quote accessToken>；Idempotency-Key: <独立新键>；body 仅 5 字段
        │  BuyerCheckoutService.checkout
        │    └─ withTenant 单事务：
        │         checkout_attempt(pending) → gcos_quote_order_finalize（消费 Quote + 建 order/快照）
        │         → order_item → order_access(订单 token 仅存 hash) → guest_order_trust_anchor
        │         → order_fulfillment_bridge(pending) → checkout_attempt(succeeded, order_id, result_digest)
        │  同键重放：返回同一订单、不再签发 token；不同键同 Quote：并发收敛到同一订单
        │  返回 {ok:true,data:{orderNo,orderId,paymentIntentId,status:'pending_payment',amountMinor,pricingCurrency,accessToken?,accessTokenReturned,idempotent,requestHashV2,resultDigest},request_id}
        ▼
[买家端 /pay/:orderNo]  sessionStorage 持有订单 token（键 gcos:buyer-order-access:<orderNo>）
  POST /public/orders/:orderNo/query          凭 token 查询权威金额/状态/商品名（无 token fail-closed 中性态）
  POST /public/orders/:orderNo/pay {accessToken}
        │  OrderService.mockPay（mockPaymentAllowed：NODE_ENV=development 且 MOCK_PAYMENT_ENABLED=true）
        │    ├─ 若存在 succeeded checkout_attempt → MockPaymentBridgeService（D-7 权威链，见 §4）
        │    └─ 否则 legacy CAS 直写（仅无 attempt 的历史订单路径）
        ▼
  MockPaymentBridgeService（payment-intake）
    ├─ 由 order_access.token_hash 定位订单（不信任输入 tenantId/金额/币种）
    ├─ 由 checkout_attempt 取 succeeded attempt；从 quote 读 payable total / currency / transaction_currency 并交叉校验
    ├─ 先生成确定性 provider 事件 payment_intent.processing（external_event_id = sha256("MOCK_ONLY:intent:<tenant>:<attemptId>")）
    └─ 再生成 payment_intent.succeeded（external_event_id = sha256("MOCK_ONLY:succeeded:<tenant>:<attemptId>")）
        ▼
  PaymentIntakeService.intake（内部权威入口，非 HTTP 串联）
    ├─ provider_event_inbox（L1 去重：重放 → DUPLICATE_NOOP，不重复入账）
    ├─ PAY-SM（冻结状态机）：requires_payment → processing → succeeded；fact.to === 'succeeded' 为唯一履约出口
    └─ 仅当 APPLIED + CANDIDATE + fact.to === 'succeeded' → OrderSettlementLedgerAdapter.markPaidOnce
        ▼
  OrderSettlementLedgerAdapter.markPaidOnce（真 PG 事务 + CAS）
    ├─ 校验 checkout_attempt.status='succeeded' + provider_event_inbox 行 + quote.status='consumed' + validateQuoteSnapshot VALID
    ├─ 零费骨架策略：resolveV1PostingPolicy === 'ZERO_FEE_OBSERVATION_ONLY'
    ├─ FinancialEvent PAYMENT_CAPTURED → journal/journal_line（observation 记账）
    ├─ order_fulfillment_bridge: pending → ready（同事务推进）
    └─ customer_order.status: pending_payment → paid；delivery_entitlement（active）
        ▼
  POST /public/orders/:orderNo/download-url {accessToken}
    └─ OrderService：paid + access token(hash) + entitlement active + entitlement_file_id === item_file_id
        + file_object available/clean 且 final_object_key/version_id/sha256/size 齐全 → 生成短时 presigned URL（仅返回 URL，不返回对象）
        ▼
[买家端 /order/:orderNo → /library]  download-url 成功后才清除 sessionStorage token
[退款]  POST /buyer/orders/:orderNo/refund-requests（真实控制器；当前写链因缺少权威证据返回 422 REFUND_AUTHORITATIVE_EVIDENCE_MISSING）
[争议]  buyer/merchant/platform 三角色控制器（Ops 默认 memory；SLA 未实现）
[财务观察] /platform/ledger、reconciliation 只读端点（OBSERVED_ONLY，非真实资金清算）
```

## 3. 域模块与接线状态（生产可达性）

| 域 | 关键源码 | 接线状态 | 备注 |
|---|---|---|---|
| 商品/店铺/分类 | `product.service.ts`（`assertPublishable` 共用于 create 与 changeStatus，P25-FIX-01）、`store.service.ts`、`category-policy.service.ts` | 真实 API + PG | 分类策略幂等初始化 + 平台只读 API（Phase26） |
| 公开目录 | `public-order.controller.ts`、`order.service.ts` 公开投影 | 真实 API + PG | 公开性 = Category Policy + Publish + Store 公开 + tenant active |
| 购物车 | `cart.controller.ts`（`ok()` 信封）、`cart.service.ts`、`cart.postgres.ts` | 真实 API + PG（withTenant） | `buyer_cart_access` 解决匿名买家会话无租户锚点 |
| Quote | `quote.controller.ts`、`quote.service.ts`、`quote-error.ts` | 真实 API + PG 单事务 | `approved_currency` fail-closed；不批准币种 → HTTP 422 `POLICY_NOT_ALLOWED`（本轮新增映射，原为不透明 500） |
| 买家购物车编排 | `buyer-cart.controller.ts`、`buyer-cart-orchestration.service.ts` | 真实 API + PG | 本轮修复：成功响应改为统一 `OkResponse` 信封 |
| Buyer Checkout（D-7） | `buyer.controller.ts`（`checkoutQuote`）、`buyer-checkout.service.ts`、`checkout-fingerprint.ts`、`checkout-attempt.ts` | 真实 API + PG 单事务 | 本轮修复：成功响应改为统一 `OkResponse` 信封；服务层语义未改 |
| 订单/下载授权 | `order.service.ts`、`public-order.controller.ts` | 真实 API + PG | 下载授权判定真实；对象字节读取依赖 MinIO（本环境缺失 → BLOCKED_EXTERNAL） |
| MOCK 支付桥 | `payment-intake/mock-payment-bridge.service.ts`、`order.service.ts`（`mockPay` 路由） | 真实 API + PG（D-7 订单） | 本轮新增；`PATH_CONFLICT` → HTTP 409 `ORDER_PAYMENT_PATH_CONFLICT` |
| 支付接入与 PAY-SM | `payment-intake.service.ts`、`payment-internal.controller.ts`、`@gcos/contracts` PAY-SM（冻结） | 真实服务 + PG | 内部入口仅 `x-gcos-internal-token`（sha256 timingSafeEqual）；无 Provider 验签（真实 Provider 未授权） |
| 结算/账务观察 | `order-settlement-ledger.adapter.ts`、FinancialLedger 模块 | 真实 PG 事务（OBSERVED_ONLY / ZERO_FEE） | 不是真实资金清算；`PAYMENT_CAPTURED` 仅观察记账 |
| Fulfillment | `fulfillment.service.ts`、`fulfillment.module.ts`、`fulfillment.repository.ts` | **测试桩**：模块绑定 `InMemoryFulfillmentOrderAuthority`（seed-only，无生产 seeder） | PG 权威源需 Migration 0043 + 模式切换（未授权）；`order_fulfillment_bridge` 行本身在 checkout 事务创建、结算事务推进 |
| 退款 | `refund.service.ts`、`postgres-refund.repository.ts`、`refund-buyer.controller.ts`、`platform-refund.controller.ts` | 部分真实：案件/上限/锁逻辑真实；写链被权威证据冻结（422） | `pg_advisory_xact_lock(hashtext(orderItemId))`；双上限；Reversal OBSERVED_ONLY |
| Ops/争议 | buyer/merchant/platform 三角色控制器、`ops-persistence-mode.ts` | 控制器真接线，默认 memory | SLA 未实现、`/platform/ops/tasks` 无后端端点、Outbox 只 INSERT 无调度器 |
| 审计/Outbox | `postgres-outbox-writer.ts`、`postgres-outbox-poller` 相关 worker | 仅 INSERT + 手动 HTTP tick | 无 cron；`NoopAlertTransport` |
| 前端 | `apps/web/src`（新版双后台 ConsoleShell/Tailwind） | 买家/商户/平台页面真实 API 接线 | 本轮修复 Checkout 两步契约、支付页权威金额、凭据保留至下载授权后清除、B11 数字商品库、E-7 死配置清理、`amount_status` 渲染、`api-client` 信封归一化 |
| 安全/E1–E9 | 依赖 overrides、`all-exceptions.filter.ts`、`scripts/core-commerce-xhr-verify.mjs`、14 号报告 | 部分闭合，见 `PHASE_E_REMAINING_FINDINGS_CLOSURE.md` | MinIO/ClamAV、major 升级、渗透测试均未做 |

## 4. §13.2 八条事务边界实现方式

> 硬约束：不允许跨模块通过一串普通 HTTP 请求假装具有数据库原子性；对无法用单库事务的跨领域流程，必须使用可靠事件、Outbox、幂等消费者和补偿。以下逐条给出当前实现与真实原子性。

| # | 边界 | 实现方式 | 原子性判定 | 证据/限制 |
|---|---|---|---|---|
| 1 | Quote 消费 + Order 创建 | `BuyerCheckoutService.checkout` 内 `withTenant` 单事务：`checkout_attempt` → `gcos_quote_order_finalize`（消费 Quote、建 `customer_order`/`order_item`/快照）→ 审计/幂等 | **单库事务（原子）** | `buyer-checkout.service.ts:330-482`；gated 运行态测试曾以真 PG16 复验（见 `evidence/CC-*`） |
| 2 | Order 创建 + PaymentIntent 本地记录 | D-7：`checkout_attempt`（`paymentIntentId = attemptId`）与订单同一事务写入；`payment_intent` 本地记录由 finalize/intake 侧按既有迁移约束落库 | **单库事务（D-7 路径）**；legacy `OrderService.createOrder` 不走 Quote/attempt，另行评估 | `checkout_attempt` 生成见 `buyer-checkout.service.ts`；本地 intent 表未被替代，仍为唯一事实源 |
| 3 | Payment Event + Payment State + Audit | `PaymentIntakeService.intake` 在单事务内：`provider_event_inbox` INSERT（L1 去重）→ PAY-SM 状态迁移 → `payment_state` + `payment_state_transition_audit` | **单库事务（原子）** | `payment-intake.service.ts:298-327`；冻结 PAY-SM 保证非法转换拒绝 |
| 4 | Payment 成功 + Order Paid | `OrderSettlementLedgerAdapter.markPaidOnce` 单 PG 事务 + CAS：校验 succeeded attempt / inbox / consumed quote / VALID snapshot → FinancialEvent `PAYMENT_CAPTURED` → journal/journal_line → `order_fulfillment_bridge` pending→ready → `customer_order.status='paid'` → `delivery_entitlement` | **单库事务（原子）** | `order-settlement-ledger.adapter.ts:52-115,393-460`；仅经 intake `fact.to==='succeeded'` 触发 |
| 5 | Order Paid + Fulfillment Task | bridge 行在边界 1 创建、在边界 4 同事务推进到 `ready`；真正 Fulfillment 任务的 PG 消费端（`FulfillmentService` + PG authority）**未接线** | **部分**：bridge 状态推进原子；Fulfillment 任务执行依赖授权（0043/PG authority） | `fulfillment.module.ts:31` 绑内存 seed 桩；不得宣称真实履约任务已落 PG |
| 6 | Refund Case + 额度锁定 | `refund.service.ts:147-176` + `postgres-refund.repository.ts:348-393`：`pg_advisory_xact_lock(hashtext(orderItemId))` + 案件/额度锁定同事务双上限 | **单库事务 + 行级/顾问锁（原子）**；但**写链当前在权威证据校验处冻结（422）** | 真实退款未发生；只做隔离单元/领域验证 |
| 7 | Refund 执行结果 + Ledger Reversal | `refund-ledger-integration.service.ts` 仅 OBSERVED_ONLY；`financial_reversal_state` 存在但无真实资金冲正/Provider 退款执行 | **OBSERVED_ONLY / 未闭合** | 不执行真实资金；不得把状态记录当作已到账 |
| 8 | Dispute 状态 + Audit + Outbox | `postgres-outbox-writer.ts:8-83` 与 ops 原子服务在同一事务写业务行+审计+outbox；但 Ops 默认 `memory`（`ops-persistence-mode.ts:17`），outbox worker 仅手动 HTTP tick、无 cron、`NoopAlertTransport` | **单库事务能力存在（PG 模式，测试覆盖）；默认运行态 memory，未 cutover** | 切换 OPS mode 需授权；SLA 未实现 |

**结论**：未发现「以普通 HTTP 串联冒充数据库原子」的路径；边界 1/3/4/6 为单库事务，边界 5/7/8 明确标注部分/未闭合/默认 memory，不计为已完成。

## 5. 支付权威链（D-7 订单）与对旧双写的收敛

### 5.1 旧路径的问题（已识别）
- `order.service.ts:593-650` 的 legacy `mockPay` 在 D-7 订单上会直接 `UPDATE customer_order SET status='paid'` 并 `ensureEntitlement`，**不写** FinancialEvent / `order_fulfillment_bridge`，与 Settlement 路径构成双写语义冲突（G2）。
- 冻结 PAY-SM 只接受 `requires_payment → processing → succeeded`，不接受 `requires_payment → succeeded` 直跳。

### 5.2 本轮实现（真实代码）
- 新增 `MockPaymentBridgeService`（`apps/api/src/payment-intake/mock-payment-bridge.service.ts`）：
  - `pay()` 仅接受 `{tenantId, orderNo, accessToken}`；校验 ULID 形参；按 `order_access.token_hash` 定位订单，**不信任**客户端金额/币种/租户（tenantId 仅用于与 `order_access` 行核对）。
  - 取 `checkout_attempt.status='succeeded'` 的 attempt；从 `quote` 读取 `buyer_payable_total_minor` / `pricing_currency` / `transaction_currency` 并做交叉校验。
  - 先发确定性 `payment_intent.processing`，再发确定性 `payment_intent.succeeded`（`external_event_id = sha256("MOCK_ONLY:intent:<tenantId>:<attemptId>")` 与 `sha256("MOCK_ONLY:succeeded:<tenantId>:<attemptId>")`），经 `PaymentIntakeService.intake` 权威链推进；重放时 L1 `DUPLICATE_NOOP`，不重复产生 settlement/inbox 行。
  - 无可归属 attempt 的历史订单返回 `LEGACY`，由 `mockPay` 旧 CAS 路径处理（仅此一条遗留旁路）。
- `order.service.ts` 路由：优先调用 bridge；`PATH_CONFLICT`（订单状态/attempt 与 bridge 前置条件冲突）→ HTTP 409 `ORDER_PAYMENT_PATH_CONFLICT`；`BRIDGED` 仅用 `buyerView` 返回。
- `order.module.ts` 引入 `PaymentIntakeModule`；`PaymentIntakeModule` 导出 `MockPaymentBridgeService`。
- 测试：`mock-payment-bridge.service.test.ts`（12 单测）+ `mock-payment-bridge.integration.test.ts`（1 个真实 PG16 用例：首次支付产生 2 条 inbox、`payment_state=succeeded`、`PAYMENT_CAPTURED` financial_event 1 行、bridge ready、`customer_order.status='paid'`；重放 `DUPLICATE_NOOP` 不重复入账）。

### 5.3 仍然不是真实支付
- `MOCK_ONLY` / `NOT_LIVE` / `authoritative:false`：无扣款、无 Provider 签名、无资金流；`PaymentInternalController` 的 `x-gcos-internal-token` 只是内部入口保护，不等于 Provider Webhook 验签。

## 6. 接口信封与前后端契约（本轮修复）

| 项 | 事实 |
|---|---|
| 统一成功信封 | `ok(data, requestId)` → `{ok:true,data,request_id}`（`packages/shared/src/response.ts`，handoff 契约 `OkResponse`）。所有新控制器一致；`POST /buyer/carts/prepare` 与 `POST /buyer/checkout` 本轮补齐（此前返回裸对象，导致前端 `apiPost` 读到 `prepared.ok === undefined`、`CheckoutForm` 抛 `TypeError` 且不发第二步 checkout）。 |
| 统一失败信封 | `err(code,message,requestId,retryable,details?)` → `{error:{code,message,request_id,retryable,details?}}`（**无** `ok:false`）；`AllExceptionsFilter` 统一输出。 |
| 前端传输层 | `apps/web/src/lib/api-client.ts` `apiRequest`：成功信封原样透传，历史裸对象包装为 `{ok:true,data,request_id}`；非 2xx 接受带/不带 `ok:false` 的 `{error:{code…}}` 并保留语义码（此前因服务端无 `ok:false` 退化为 `HTTP_<status>`）。 |
| 字段级校验 | 400 + ValidationPipe 数组：`AllExceptionsFilter` 白名单正则提取 `{field,message}`（最多 20 条），不回显值/DB/栈/header。 |
| 币种闸门 | `approved_currency` 未批准：`mapQuoteError` → HTTP 422 `POLICY_NOT_ALLOWED`（通用消息，不回显币种/白名单）。 |
| 客户端契约测试 | Web 新增 `phaseF-api-envelope.test.ts`（4 用例）；API 新增 2 个用例；gated 买家运行态测试 8/8 在真 PG16 通过（信封解包断言）。 |

## 7. 三端 UI 真实接线（摘要）

- 买家 16 页 / 商户 18 页 / 平台 13 页逐页映射见 `03_THREE_END_UI_API_MAP.md`；主链大部分为 REAL_API。
- 本轮闭合：结算页两步契约（`CheckoutForm`）、支付页权威金额（`PayPanel` 以 sessionStorage token 调 `/public/orders/:orderNo/query`，无 token/失败/金额非 OK 时中性态并明示 MOCK_ONLY）、订单页凭据仅在 `download-url` 成功后清除、B11 数字商品库（`/library`，真实 `GET /buyer/orders`；服务订单区块标 `NOT_IMPLEMENTED`+`BLOCKED_MIGRATION_0043`）、E-7 未消费配置的假金额清理（`console-pages.ts` `UNUSED_STATIC_EXAMPLE`、`admin-pages.ts` 财务页）、`settlement`/`reports` 页面改走 `API_PATHS`、商品金额 `amount_status` 非 OK 时隐藏数字。
- 仍未闭合：B12 买家服务订单无路由（依赖 0043）、M7 履约详情 `BLOCKED_MIGRATION_0043`、退款写链 422 冻结、`/platform/ops/tasks` 无后端端点。

## 8. 授权/外部阻断（未自行启用）

| 项 | 状态 |
|---|---|
| Fulfillment PG authority / 0043 | `BLOCKED_AUTH`（未授权 Migration + 模式切换） |
| 0052–0055 注册/PhaseB | `FILE_CREATION_ONLY`，未注册、未执行 |
| Ops/Outbox 默认 memory → postgres | 未授权 cutover |
| Refund 权威证据闭环 | 422 `REFUND_AUTHORITATIVE_EVIDENCE_MISSING`（需财务/权威证据设计授权） |
| SLA 业务定义 | 未定义（仅内存种子 48h） |
| MinIO / ClamAV | 本环境无镜像/二进制：相关 80 条测试 SKIP；下载字节传输 `BLOCKED_EXTERNAL` |
| 真实 Provider / Webhook 验签 / 资金 / MFA enforce / 生产 DB / 部署 | 未授权 |
| 依赖 major 升级 / 渗透测试 / 非 Edge 内核浏览器 | 未做/`BLOCKED_EXTERNAL` |

## 9. 本文件结论

内部 MOCK_ONLY 交易闭环的**工程链路**已真实贯通到「结算入账 + 订单已支付 + 权益激活 + 下载授权判定」，并有单元/隔离集成/门控 PG16/浏览器 E2E 证据分层支撑；但 Fulfillment 执行端、退款资金链、争议 SLA、真实支付/Webhook、对象存储字节传输仍为未闭合或授权/外部阻断项。**不得把本文件解读为商业就绪。**
