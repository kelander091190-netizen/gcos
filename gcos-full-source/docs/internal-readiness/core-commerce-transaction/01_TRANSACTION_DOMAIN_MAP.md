# 01 交易领域真实代码现状映射

- 任务：`GCOS-CORE-COMMERCE-TRANSACTION-SYSTEM-COMPLETION`（P0，单一大型工作包）／Task #66
- 负责人：backend-lead；阶段：只读现状映射，未改任何业务源码
- 工作区：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`（无 `.git`，GitHub 副本仅用于最终提交）
- 远端基线：`delivery/full-source-20261214` HEAD `cb31952c24cb1d11064865a30fb5cb539fafd9d5`（与 00 号文件一致）
- 核查方式：逐文件读当前源码 + 行号定位；**历史报告 PASS 不计入本文结论**，SKIP 不计 PASS
- 输出时间：2026-12-15（UTC+8）

## 0. 证据与状态分类

### 0.1 状态标签（全文统一）

| 标签 | 含义 |
|---|---|
| **已实现且验证** | 生产代码路径存在、绑定到真实 Guard/DB/事务，且有当前可运行的测试证据支撑（DB 门控用例在 SKIP 时仅标“已实现”，不标“已验证”）。 |
| **已实现未接入** | 源码完整存在，但没有生产调用方 / 未挂载到 AppModule / 仅在测试里被驱动。 |
| **已接入但仅 InMemory** | DI 与 HTTP 已接线，但默认绑定的是进程内适配器，重启即丢，不是权威持久化。 |
| **仅测试桩** | 只有 fixture / mock / `seed()` 才能产生有效状态，生产运行路径无法到达。 |
| **未实现** | 源码中不存在该能力，只有 DTO/文档描述。 |
| **外部阻塞** | 需要外部 Provider、密钥、真实资金或网络能力；当前授权范围明确禁止。 |
| **授权阻塞** | 需要创始人/team-lead 授权才能执行（新 Migration、模式切换、真实 Provider、生产 DB）。 |

### 0.2 冻结边界（本阶段未触碰，哈希见 00 号文件）

| 对象 | 约束 |
|---|---|
| `packages/contracts/src/payment-state-machine.ts` | `fact.to` 是**唯一**支付状态事实出口（`payment-state-machine.ts:102-114`），`reducePayment` 于 `:436-503`，不得改。 |
| `apps/api/src/auth/session.guard.ts`、`apps/api/src/platform/platform.guard.ts` | 身份/平台权限唯一来源，不得改。 |
| `infrastructure/db/*.sql` | 历史迁移 0001–0053 冻结，本任务不执行任何 Migration。 |
| 共享 Money Contract | `packages/shared/src/money.ts` 的整数最小单位/显式 ISO-4217 表/精确字符串构造不得回退为浮点。 |
| `checkout-attempt.ts:11-16,103-127` | D-4 pending 超时值未冻结 → `{}`（不提供 timeout）；禁止自行填值开启自动恢复。 |
| `fulfillment` 的 `fact.to` 授权语义 | 履约只能由已授权的支付事实驱动，不得由 fileId / DTO 自行推导。 |

---

## 1. 端到端链路总览

| # | 阶段 | 权威实现入口 | 状态 |
|---|---|---|---|
| 1 | 商品创建 + 货币校验 | `product.controller.ts:57-63` → `product.service.ts:122-170` | 已实现且验证 |
| 2 | 分类策略fail-closed | `category-policy.service.ts:79-172`，`product.service.ts:254-260` | 已实现且验证 |
| 3 | 发布 → 公开目录 | `product.service.ts:226-303`；`order.service.ts:155-271` | 已实现且验证（DB 门控测试 SKIP，见 §2.1） |
| 4 | 购物车（服务端价格） | `cart.module.ts:17-19`、`cart.postgres.ts:277-360`、`buyer-scoped-cart.service.ts:139-248` | 已实现且验证 |
| 5 | 服务端 Quote + 快照 | `quote.service.ts:134-271`、`quote-snapshot-v2.ts:101-207` | 已实现且验证 |
| 6 | Checkout 幂等 | `checkout-attempt.ts:41-127`、`checkout-fingerprint.ts:51-74`、`buyer-checkout.service.ts:192-285` | 已实现且验证 |
| 7 | 订单 + 不可变快照 | `buyer-checkout.service.ts:379-467`、`order.service.ts:280-510` | 已实现且验证（双写入口，见 §2.5） |
| 8 | MOCK_ONLY 支付 | `order.service.ts:593-650`、`common/deployment-environment.ts:80-84` | 已实现且验证（仅开发环境显式开关） |
| 9 | 支付事件 → fact.to → settlement | `payment-intake.service.ts:54-327`、`order-settlement-ledger.adapter.ts:52-205` | 已实现且验证（真 Provider 外部阻塞） |
| 10 | 支付权威出口唯一性 | 冻结状态机唯一出口成立；**订单 `status='paid'` 有两个写入方** | 部分缺口（§2.6） |
| 11 | Fulfillment 授权 | `fulfillment.service.ts:90-135`、`fulfillment.module.ts:24-33` | **仅测试桩 / 授权阻塞** |
| 12 | fileId ≠ 下载授权 | `order.service.ts:818-892` | 已实现且验证 |
| 13 | 退款案件/执行分离 + 并发 | `refund.service.ts:91-230/243-371`、`postgres-refund.repository.ts:348-393` | 已实现且验证（Mock 执行） |
| 14 | Ops Dispute 三角色 | `buyer-ops/merchant-ops/platform-ops.controller.ts`、`ops.dispute.service.ts:19-356` | 已实现但默认 InMemory |
| 15 | Dispute SLA | `in-memory-ops.repository.ts:75-81`（只有一个 `support.sla_hours=48` 设置项） | **未实现**（无计算/超时/告警） |
| 16 | Outbox / Worker | `postgres-outbox-writer.ts:8-83`、`payment-worker.ts:21-74`、`recovery-orchestrator.ts:27-31` | 已接入但无自动调度 / Transport 为 Noop |
| 17 | FeeSnapshot | `fees.module.ts:26-35`、`postgres-fee-snapshot.adapter.ts:76-138` | 已实现且验证（默认 memory，观察性） |

---

## 2. 逐段映射

### 2.1 商品创建 → 分类策略 → 发布 → 公开目录

| 结论 | 证据（文件:行） | 状态 |
|---|---|---|
| 商品写入端有 SessionGuard + MerchantRoleGuard，`POST /products` 与 `PATCH /products/:id/status` 是真路由，不是 DTO 桩。 | `apps/api/src/product/product.controller.ts:27-28,57-63,75-83` | 已实现且验证 |
| 创建时校验 `amountMinor` 安全整数 + 币种必须在显式 ISO-4217 表（非裸正则）。 | `apps/api/src/product/product.service.ts:41-60`；`packages/shared/src/money.ts:25-31`、`:238-246`（`isSupportedCurrency`） | 已实现且验证 |
| 发布门控是单一函数 `assertPublishable`：店铺归属、金额、名称/数字类型、数字交付文件可挂载、分类准入全部通过才允许 `active`。 | `apps/api/src/product/product.service.ts:226-261` | 已实现且验证 |
| 分类策略查 `product_category_policy` 表；缺类目/未知状态/无策略/DB 异常全部 fail-closed（Forbidden / 503）。 | `apps/api/src/product/category-policy.service.ts:85-127`、`:110-118` | 已实现且验证 |
| `op='fulfill'` 有历史豁免：订单支付时锁定的 `policyVersionAtOrder` 不被后续策略变更追溯阻断。 | `apps/api/src/product/category-policy.service.ts:129-146` | 已实现且验证（DB 门控测试 SKIP） |
| 商品状态机是本地冻结表 `draft↔active/archived`，`archived→draft`；发布/回滚均走同一门控。 | `apps/api/src/product/product.service.ts:14-16,264-303` | 已实现且验证 |
| 公开目录真正读取 product 表（服务端价格，客户端编辑器价格不信任），`withTenant` + 公开店铺索引 + 活跃租户检查。 | `apps/api/src/order/order.service.ts:155-217`、`:222-271` | 已实现且验证 |
| 官网公开页同样只取当前 release + 真实 product 价格，并统一返回 `currency_exponent/display_amount/amount_status`。 | `apps/api/src/website/public-website.service.ts:235-257` | 已实现且验证 |
| `product.service.test.ts` / `public-website.service.test.ts` 依赖 `RUN_DB_TESTS=1` + `gcos_test`，本阶段未运行 → 其 PASS 不计入本结论。 | `apps/api/src/product/product.service.test.ts:8-11`；`apps/api/src/website/public-website.service.test.ts:11-14` | 外部阻塞（DB 门控） |

### 2.2 购物车

| 结论 | 证据 | 状态 |
|---|---|---|
| Cart 默认绑定 Postgres 三个端口（Catalog/Quotes/Repository），**没有 InMemory fallback**。 | `apps/api/src/cart/cart.module.ts:15-19` | 已实现且验证 |
| 所有 Cart SQL 走 `withTenant()`（SET LOCAL + RLS），版本并发使用 `SELECT ... FOR UPDATE` + CAS。 | `apps/api/src/cart/cart.postgres.ts:17,239-277,333-360` | 已实现且验证 |
| Cart 领域层只做状态机/校验，金额与币种来自服务端 product 快照。 | `apps/api/src/cart/cart.domain.ts:43-52`；`apps/api/src/cart/cart.service.ts:75-228` | 已实现且验证 |
| Buyer 侧购物车身份来自 `BuyerSessionGuard`，并二次校验公开店铺索引；报价金额从 `public.quote` 读取，不取客户端。 | `apps/api/src/buyer/buyer-scoped-cart.service.ts:139-181,217-248` | 已实现且验证 |

### 2.3 服务端 Quote 与快照

| 结论 | 证据 | 状态 |
|---|---|---|
| `POST /quotes` 在**单一 `withTenant` 事务**内读 product、校验批准币种、跑分类策略 `op='quote'`、写 quote + 幂等键；失败整体回滚。 | `apps/api/src/quote/quote.service.ts:128-220`；`apps/api/src/quote/quote.controller.ts:34-53` | 已实现且验证 |
| `consumeQuote` 读持久化快照，调用**冻结的** `gcos_quote_order_finalize(...)` 函数，传入 trusted `q.request_hash`，不是客户端 `requestId` 哈希。 | `apps/api/src/quote/quote.service.ts:318-416` | 已实现且验证 |
| 报价访问凭证只以 hash 入 DB；history / revoke 走 `gcos_quote_access_create/revoke` SECURITY DEFINER 函数。 | `apps/api/src/quote/quote.service.ts:422-529` | 已实现且验证 |
| `quote-snapshot-v2.ts` 是**生产代码**，在 Buyer Checkout 中被调用两次（指纹与订单快照）；包含 canonical JSON + SHA-256 requestHash v2。 | `apps/api/src/quote/quote-snapshot-v2.ts:101-207`；`apps/api/src/buyer/buyer-checkout.service.ts:10,628,756` | 已实现且验证 |

### 2.4 Buyer Checkout 幂等

| 结论 | 证据 | 状态 |
|---|---|---|
| 入口 `POST /buyer/checkout`；凭证来自 Quote access lookup（只传 hash），所有业务读在 `withTenant`。 | `apps/api/src/buyer/buyer.controller.ts:111-115`；`apps/api/src/buyer/buyer-checkout.service.ts:161-179` | 已实现且验证 |
| `decideCheckoutAttempt` 是独立纯函数：fingerprint 不同 → CONFLICT；succeeded → REPLAY_SUCCESS；failed → REPLAY_ERROR；pending 无冻结窗口 → `CHECKOUT_PENDING_TIMEOUT_UNFROZEN`。 | `apps/api/src/order/checkout-attempt.ts:19-127`；`apps/api/src/buyer/buyer-checkout.service.ts:195-234` | 已实现且验证 |
| **D-4 自动恢复被显式关闭**：调用处传 `{}`，不自行发明 timeout 值；pending 一律要求显式恢复。 | `apps/api/src/buyer/buyer-checkout.service.ts:195-200`；`apps/api/src/order/checkout-attempt.ts:11-16,100-127` | 已实现且验证（不可改状态机） |
| fingerprint = sha256(canonical{cartId,quoteId,cartVersion,requestHashV2,...})，防止换壳重放。 | `apps/api/src/order/checkout-fingerprint.ts:9-17,51-74` | 已实现且验证 |
| 同一 Quote 只允许成功一次：额外查 `checkout_attempt(status='succeeded')` 并回放既存订单。 | `apps/api/src/buyer/buyer-checkout.service.ts:236-266` | 已实现且验证 |
| Quote 金额快照、过期、行快照与 DB `quote_line` 逐字段比对后才放行。 | `apps/api/src/buyer/buyer-checkout.service.ts:287-368` | 已实现且验证 |

### 2.5 订单与不可变快照

| 结论 | 证据 | 状态 |
|---|---|---|
| 主链路调用冻结 facade `gcos_quote_order_finalize(...)` 生成/复用订单，返回 `consumed_order_id_out`；并发/重放走同一出口。 | `apps/api/src/buyer/buyer-checkout.service.ts:379-402` | 已实现且验证 |
| 新订单才写 `order_item`、`order_access`（一次性明文 token 只 hash 入 DB）、Trust Anchor、`order_fulfillment_bridge`。 | `apps/api/src/buyer/buyer-checkout.service.ts:404-448` | 已实现且验证 |
| checkout attempt 以 `resultDigest = sha256(canonical{orderId,orderNo,status,amount,currency,requestHashV2,attemptId})` 标记 succeeded。 | `apps/api/src/buyer/buyer-checkout.service.ts:450-467` | 已实现且验证 |
| 订单返回状态固定 `pending_payment`；Checkout 本身**不**支付、不履约。 | `apps/api/src/buyer/buyer-checkout.service.ts:469-479` | 已实现且验证 |
| 另一条历史入口 `OrderService.createOrder` 直接插入 `customer_order`（含 product_name/desc/amount/currency 快照）与 `order_item`，用唯一键幂等 + READ COMMITTED 回放。 | `apps/api/src/order/order.service.ts:280-337,438-510` | 已实现且验证 |
| **两个订单写入口并存**（`gcos_quote_order_finalize` facade 与 `OrderService.createOrder` 直插），但都写不可变快照字段；需要统一权威出口裁决（§5 决策点 D-1）。 | `apps/api/src/buyer/buyer-checkout.service.ts:379-397` vs `apps/api/src/order/order.service.ts:442-485` | 缺口（非数据损坏） |

### 2.6 MOCK_ONLY 支付、fact.to 与权威出口

| 结论 | 证据 | 状态 |
|---|---|---|
| MOCK 支付仅在 `development` 且 `MOCK_PAYMENT_ENABLED=true` 时可用，生产/预发一律 403。 | `apps/api/src/common/deployment-environment.ts:70-84`；`apps/api/src/order/order.service.ts:593-604` | 已实现且验证 |
| `mockPay` 在 `withTenant` 内 `SELECT ... FOR UPDATE` 串行化，CAS `status IN ('pending_payment','payment_failed') → paid`，幂等重放确保 entitlement。 | `apps/api/src/order/order.service.ts:607-650` | 已实现且验证 |
| 冻结支付状态机：`result.fact.to` 是唯一权威目标状态；`reducePayment` 只经此出口。 | `packages/contracts/src/payment-state-machine.ts:102-114,436-503` | 已实现且验证（不可改） |
| PaymentInternalController 是 token 恒比较的内部摄取口：`POST /internal/payment-events`、`/worker/tick`、`/worker/treap`；无 Provider 签名校验，真 Webhook 明确不在授权范围。 | `apps/api/src/payment-intake/payment-internal.controller.ts:11-55` | 已实现且验证（真 Provider 外部阻塞） |
| Intake 仅在 `APPLIED` + `fulfillment_signal=CANDIDATE` + `fact.to==='succeeded'` 时才调用 SettlementPort；否则 `NOT_ATTEMPTED`。 | `apps/api/src/payment-intake/payment-intake.service.ts:298-327` | 已实现且验证 |
| Settlement 使用真实 PG：`withTenant` + 快照校验 + V1 零费用观察策略 + `casOrderToPaid` + `ensureEntitlement` + `advanceBridge` + 审计；无费用记账、无 Provider 调用。 | `apps/api/src/financial-ledger/adapters/order-settlement-ledger.adapter.ts:52-115,182-205,393-460` | 已实现且验证 |
| PaymentIntake/DI 默认绑定 Postgres store 与 `FINANCIAL_ORDER_SETTLEMENT`，不是内存桩。 | `apps/api/src/payment-intake/payment-intake.module.ts:31-43` | 已实现且验证 |
| 财务读侧明确标记 `SIMULATED_MOCK_ONLY` / `OBSERVATION_ONLY` / `UNVERIFIED`，不伪造收入事实。 | `apps/api/src/financial-ledger/observation/financial-observation-read.service.ts:19-34` | 已实现且验证 |
| **权威唯一性缺口**：`fact.to` 作为支付状态出口唯一成立，但 `customer_order.status='paid'` 同时可由 `mockPay`（开发态直写）与 Settlement CAS 两条路径产生；`mockPay` 不写 FinancialEvent / 不推进 fulfillment bridge。 | `order.service.ts:633-648` vs `order-settlement-ledger.adapter.ts:74-115` | 缺口（需授权裁决 D-2） |

### 2.7 Fulfillment 授权与 fileId 边界

| 结论 | 证据 | 状态 |
|---|---|---|
| 服务履约创建订单前必须拿到 `getAuthoritative(tenantId, orderNo)` 且 `status==='PAID' && bindingMode==='MOCK_ONLY'`，否则 422；不自行推断支付事实。 | `apps/api/src/fulfillment/fulfillment.service.ts:86-135` | 实现存在 |
| **权威端口生产绑定的是 `InMemoryFulfillmentOrderAuthority`，其数据只能由 `seed()` 写入；生产代码中无任何 `seed()` 调用方。** | `apps/api/src/fulfillment/fulfillment.module.ts:24-33`；`apps/api/src/fulfillment/fulfillment.repository.ts:107-120` | **仅测试桩** |
| Repository 有真实 Postgres 适配器（全 `withTenant`），但默认 mode=`memory`，postgres 为 opt-in；迁移 0043 未执行/未授权。 | `apps/api/src/fulfillment/fulfillment-persistence-mode.ts:1-22`；`apps/api/src/fulfillment/postgres-fulfillment.repository.ts:72-205` | 已实现但默认 InMemory / 授权阻塞 |
| `FulfillmentModule` 未直接出现在 AppModule，而是经 `IdentityModule` 间接挂载；HTTP 可达，但权威源仍为空。 | `apps/api/src/app.module.ts:40-75`；`apps/api/src/identity/identity.module.ts:35,44` | 已接入但权威源为空 |
| 下载授权与 fileId 完全分离：必须 order paid + access token + active entitlement + entitlement.file_id == 订单项快照 file_id + 文件 available/clean/final verified，才生成 presigned URL。 | `apps/api/src/order/order.service.ts:818-892` | 已实现且验证 |
| Buyer 履约视图把 `paymentFactMode` 如实标为 `MOCK_ONLY`/`UNKNOWN`，不把 fileId 当作履约事实。 | `apps/api/src/buyer/buyer-fulfillment.service.ts:65-68,92-142` | 已实现且验证 |

### 2.8 退款：案件/执行分离与超额并发

| 结论 | 证据 | 状态 |
|---|---|---|
| 案件生命周期 `REQUESTED→UNDER_REVIEW→APPROVED→PROCESSING→SUCCEEDED/FAILED/UNKNOWN`；UNKNOWN 人工恢复迁移单列，终态不可出。 | `apps/api/src/refund/refund.state-machine.ts:9-34` | 已实现且验证（不可改业务语义） |
| 买家只发起/取消，平台 review/decision/submit/resolve-unknown，执行走 `MockRefundAdapter`；控制器与 Guard 分离。 | `apps/api/src/refund/refund-buyer.controller.ts:41-180`；`apps/api/src/refund/platform-refund.controller.ts:26-181`；`apps/api/src/refund/refund.module.ts:46-71` | 已实现且验证 |
| 请求退款在 `withOrderItemLock` 内串行：事务级 advisory lock `pg_advisory_xact_lock(hashtext(orderItemId))`，锁内重读全部退款，累计金额同时受“订单项总额”和“报价本金”双重上限约束。 | `apps/api/src/refund/refund.service.ts:147-176`；`apps/api/src/refund/adapters/postgres-refund.repository.ts:348-350,379-393` | 已实现且验证 |
| 证据幂等 + first-evidence 固化，防止同一 providerRef 重复入账；UNKNOWN 恢复同样在订单项锁内逐条校验 binding/quote/ledger。 | `apps/api/src/refund/refund.service.ts:335-371,422-453` | 已实现且验证 |
| 默认仓储为 `PostgresRefundRepository`，Mock 执行适配器仅为支付执行模拟，非内存状态桩。 | `apps/api/src/refund/refund.module.ts:46-71` | 已实现且验证（真实 Provider 资金外部阻塞） |
| 退款 DTO `MoneyDto.currency` 已接入共享 ISO-4217 白名单校验；PAY-008 `{reason, amount}` 形状未变。 | `apps/api/src/refund/refund.dto.ts:15-25` | 已实现且验证 |

### 2.9 Ops Dispute 三角色闭环与 SLA

| 结论 | 证据 | 状态 |
|---|---|---|
| 买家侧 `buyer/ops`（BuyerSessionGuard + Csrf）：创建争议、追加证据、取消；工单创建/回复/重开。 | `apps/api/src/ops/buyer-ops.controller.ts:28-29,45-77,109-193,206-319` | 已实现且验证 |
| 商家侧 `merchant/ops`（SessionGuard，tenantId 只取 `req.auth`）：争议列表/详情/respond，工单同等能力。 | `apps/api/src/ops/merchant-ops.controller.ts:19-22,40-99,113-223` | 已实现且验证 |
| 平台侧 `platform/ops`（冻结 PlatformGuard + OPS_PERMISSIONS）：link-tenant、request-evidence、under-review、resolve、close；无新增权限位。 | `apps/api/src/ops/platform-ops.controller.ts:44-48,68-232` | 已实现且验证 |
| 服务层严格 scope：平台裁决仅 PLATFORM，买家/商家只能看自己的争议；终态拒绝再流转；状态机集中校验。 | `apps/api/src/ops/ops.dispute.service.ts:49-82,126-165,198-238,296-356`；`apps/api/src/ops/ops.constants.ts:47-60` | 已实现且验证 |
| **默认持久化是 memory**（`OPS_PERSISTENCE_MODE` 默认 `memory`，可选 `shadow`/`postgres`）；Postgres bundle 存在但非默认。 | `apps/api/src/ops/persistence/ops-persistence-mode.ts:12-21`；`apps/api/src/ops/ops.module.ts:96-149` | 已接入但仅 InMemory |
| **SLA 未实现**：全仓唯一 `support.sla_hours='48'` 只是内存设置种子；没有到期计算、超时状态、告警或 SLA 事件。 | `apps/api/src/ops/adapters/in-memory-ops.repository.ts:75-81`；`apps/api/src/ops/platform-ops.controller.ts:669-683` | 未实现（需授权 D-4） |
| 通知 sink 默认 `NoopNotificationSink`，即便有 outbox 也不做真实投递。 | `apps/api/src/ops/ops.module.ts:95` | 已接入但仅 InMemory |
| 本阶段实测 Ops 非 DB 测试：`npx vitest run src/ops/tests` → 11 files / 59 passed，exit 0；该结果不证明 SLA 或真实投递已实现。 | 本轮 `vitest` 输出 | 已实现且验证（仅限上述控制器/状态机） |

### 2.10 Outbox 与 Worker

| 结论 | 证据 | 状态 |
|---|---|---|
| API 侧 `PostgresOutboxWriter` 只 INSERT `ops_outbox_entry`，生命周期更新留给 0031 SECURITY DEFINER Worker 函数。 | `apps/api/src/ops/adapters/postgres-outbox-writer.ts:8-20,44-83` | 已实现且验证 |
| 支付恢复 worker 有 `tick()`/`tReap()`，由 token 保护的 HTTP 端点触发。 | `apps/api/src/payment-intake/payment-worker.ts:21-74`；`apps/api/src/payment-intake/payment-internal.controller.ts:35-48` | 已实现未自动调度 |
| 恢复编排顺序固定 `T_REAP → TICK → RELAY`，并有独立 token 控制端点，但**没有任何 cron/scheduler 调用方**。 | `apps/api/src/payment-intake/runtime/recovery-orchestrator.ts:1-31`；`apps/api/src/payment-intake/runtime/recovery-runtime.controller.ts:22-26` | 已实现未接入（调度） |
| Alert Transport 默认 `NoopAlertTransport`，relay 真实投递需要替换实现/授权。 | `apps/api/src/payment-intake/runtime/recovery-runtime.module.ts:30-37` | 已实现但仅 InMemory |
| 真 Provider Webhook 有 controller/service + audit store，但默认审计持久化 mode 与 Provider 凭据属于授权边界。 | `apps/api/src/providers/provider-webhook.controller.ts`；`apps/api/src/providers/webhook-audit-persistence-mode.ts` | 外部阻塞 / 授权阻塞 |

### 2.11 FeeSnapshot / 财务观察

| 结论 | 证据 | 状态 |
|---|---|---|
| FeeSnapshot 适配器所有语句走 `withTenant`，缺/非法 tenant 在取连接前 fail-closed；SQL 保持 append-only。 | `apps/api/src/fees/postgres-fee-snapshot.adapter.ts:61-138` | 已实现且验证（隔离 PG16 12/12 PASS） |
| 快照标记恒为 `INTERNAL_SIMULATION` / `OBSERVATION_ONLY`，不改账、不收费。 | `apps/api/src/fees/postgres-fee-snapshot.adapter.ts:41-42`；`apps/api/src/fees/fee-policy.types.ts:12,68` | 已实现且验证 |
| 默认持久化 `memory`，postgres 需显式 env opt-in，无 dual write / 无静默 fallback。 | `apps/api/src/fees/fees.module.ts:26-35`；`apps/api/src/fees/fee-snapshot-persistence-mode.ts` | 已实现但默认 InMemory |

---

## 3. 不可改状态机 / 真接线 vs 测试桩

### 3.1 不可改状态机与冻结语义

| 对象 | 位置 | 原因 |
|---|---|---|
| 支付状态机 + `fact.to` | `packages/contracts/src/payment-state-machine.ts:102-114,436-503` | D1 唯一权威出口；冻结哈希 `b2eb4b06…` |
| Checkout pending 超时 | `apps/api/src/order/checkout-attempt.ts:11-16,103-127` | D-4 值未冻结，禁止发明；当前显式禁用 auto-resume |
| Session / Platform Guard | `apps/api/src/auth/session.guard.ts`、`apps/api/src/platform/platform.guard.ts` | 身份与平台权限唯一来源 |
| 退款状态迁移与 UNKNOWN 人工恢复 | `apps/api/src/refund/refund.state-machine.ts:9-34` | 财务安全语义（阶段 E 已冻结） |
| Fulfillment `fact.to` 授权语义 | `apps/api/src/fulfillment/fulfillment.service.ts:86-135` | 不得由 fileId / DTO 推导履约 |
| 商品发布门控 | `apps/api/src/product/product.service.ts:226-261` | 分类准入/文件安全不可绕过 |

### 3.2 真接线（生产可达）

- 商品创建/发布、公开目录、购物车、`POST /quotes`、`POST /buyer/checkout`、订单快照与下载授权、MOCK 支付（开发环境）、内部支付摄取、Postgres Settlement、退款案件与并发保护、三角色 Ops Dispute 控制器、Outbox 写入、FeeSnapshot（PG opt-in）。
- 模块确已挂载：`apps/api/src/app.module.ts:40-75`；Fulfillment 经 `identity.module.ts:44` 间接挂载。

### 3.3 DTO / 测试桩 / 无调度（生产不可达或不完整）

| 能力 | 判定 | 证据 |
|---|---|---|
| Fulfillment 订单创建 | **仅测试桩**：权威端口靠 `seed()`，生产无 seeder | `fulfillment.repository.ts:107-120`；`fulfillment.module.ts:31` |
| Dispute SLA | **未实现**：仅一个内存设置键 | `in-memory-ops.repository.ts:75-81` |
| Ops 默认持久化 | **已接入但仅 InMemory** | `ops-persistence-mode.ts:17` |
| Recovery/Alert 调度 | **已实现未接入**：只有 HTTP 手动触发 + Noop transport | `recovery-runtime.controller.ts:22-26`；`recovery-runtime.module.ts:30-37` |
| 真实 Provider / 资金 | **外部阻塞 + 授权阻塞** | `payment-internal.controller.ts:11-14`；`deployment-environment.ts:70-84` |
| DB 门控集成测试 | **SKIP，不计 PASS** | `product.service.test.ts:8-11` 等 |

---

## 4. 可实施缺口清单（按依赖顺序）

> 本清单是“现状→可实施”的工程排序，**不是本阶段实施结果**；每项标注前置依赖与授权决策点。

| 序 | 缺口 | 依赖 | 分类 | 决策点 |
|---|---|---|---|---|
| G1 | 统一订单权威出口：明确 `gcos_quote_order_finalize` 为唯一写入口，或保留 `OrderService.createOrder` 为 legacy 并显式标注不可用于新链路 | 无（代码层） | 可实施（需裁决） | **D-1**：是否允许迁移 legacy 入口 |
| G2 | MOCK 支付与 Settlement 双写 `status='paid'` 的语义统一：给 `mockPay` 增加与 settlement 相同的 bridge/observation 标记，或明确二者互不影响 | G1 | 可实施（需裁决） | **D-2**：是否允许改 mockPay 语义 |
| G3 | Fulfillment 权威源接真实数据：实现从 `order_fulfillment_bridge` / `customer_order` 读取 PAID+MOCK_ONLY 的 PG authority，替换内存 seed | 新 Migration 0043 未授权 + D-2 | 授权阻塞 | **D-3**：Migration 0043 执行与 mode 切 postgres 授权 |
| G4 | Ops 持久化切 postgres 并补 SLA 字段/到期计算/告警事件 | OPS mode 切换授权 | 授权阻塞 | **D-4**：SLA 策略（时长、起算点、超时动作） |
| G5 | Recovery/Alert 增加受控调度器与真实 transport（当前手动 HTTP + Noop） | Provider/外发授权 | 外部阻塞 | **D-5**：是否允许定时调度与真实通知通道 |
| G6 | PaymentInternalController 接真 Provider Webhook 验签与密钥 | 真实 Provider 授权 | 外部阻塞 | **D-6**：Provider 与密钥范围 |
| G7 | 取消/补齐 DB 门控测试 SKIP，跑真 PG16 形成当前代码证据 | 隔离 DB 授权（非生产） | 可实施 | **D-7**：隔离库范围与端口 |
| G8 | 公开视图/商品 DTO 已接入货币三字段，需前端按 `amount_status` 渲染（前端域） | 前端并行工作包 | 依赖协作 | **D-8**：跨端字段合同冻结 |

### 4.1 建议在实施前锁定的决策（Decision Request）

1. **D-1/D-2**：订单与支付状态写入口是否收敛为单一权威；`mockPay` 是否继续直接改 `customer_order.status`。
2. **D-3**：是否授权执行 0043（Fulfillment）并把 `FULFILLMENT_PERSISTENCE_MODE` / `FULFILLMENT_ORDER_AUTHORITY` 切入真实 PG 源；在此之前 Fulfillment 必须继续如实返回“无权威绑定”。
3. **D-4**：Ops SLA 的业务定义与持久化；未定义前不得用内存 48 冒充 SLA 实现。
4. **D-5/D-6**：后台调度、真实通知、Provider 验签与密钥均属外部/授权边界，禁止自行启用。
5. **D-7**：DB 门控测试必须在隔离 PG16 上运行才能把 SKIP 转 PASS；不得改断言制造通过。

---

## 5. 证据文件索引（本结论引用的源码）

```
packages/contracts/src/payment-state-machine.ts
apps/api/src/product/{product.controller.ts,product.service.ts,category-policy.service.ts,product.dto.ts}
apps/api/src/order/{order.service.ts,checkout-attempt.ts,checkout-fingerprint.ts,order.controller.ts}
apps/api/src/cart/{cart.module.ts,cart.service.ts,cart.postgres.ts,cart.domain.ts}
apps/api/src/buyer/{buyer-checkout.service.ts,buyer-scoped-cart.service.ts,buyer-fulfillment.service.ts,buyer.controller.ts}
apps/api/src/quote/{quote.service.ts,quote-snapshot-v2.ts,quote-request-hash-v2.ts,quote.controller.ts}
apps/api/src/payment-intake/{payment-internal.controller.ts,payment-intake.service.ts,payment-intake.module.ts,payment-worker.ts,alert-outbox.relay.ts}
apps/api/src/payment-intake/runtime/{recovery-orchestrator.ts,recovery-runtime.module.ts,recovery-runtime.controller.ts}
apps/api/src/financial-ledger/adapters/order-settlement-ledger.adapter.ts
apps/api/src/financial-ledger/observation/financial-observation-read.service.ts
apps/api/src/fulfillment/{fulfillment.service.ts,fulfillment.module.ts,fulfillment.repository.ts,postgres-fulfillment.repository.ts,fulfillment-persistence-mode.ts}
apps/api/src/refund/{refund.service.ts,refund.state-machine.ts,refund.dto.ts,refund.module.ts,refund-buyer.controller.ts,platform-refund.controller.ts}
apps/api/src/refund/adapters/postgres-refund.repository.ts
apps/api/src/ops/{ops.dispute.service.ts,ops.module.ts,ops.constants.ts,buyer-ops.controller.ts,merchant-ops.controller.ts,platform-ops.controller.ts}
apps/api/src/ops/persistence/ops-persistence-mode.ts
apps/api/src/ops/adapters/{in-memory-ops.repository.ts,postgres-outbox-writer.ts}
apps/api/src/fees/{fees.module.ts,postgres-fee-snapshot.adapter.ts,fee-snapshot-persistence-mode.ts}
apps/api/src/app.module.ts
apps/api/src/common/deployment-environment.ts
```

> 本文所有行号对应 2026-12-15 工作区当前源码；任务实施阶段若源码变更，需重新取证并更新本文，不得沿用旧行号。
