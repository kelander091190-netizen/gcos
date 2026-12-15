# API CONTRACT AND STATE MACHINE — 接口契约、错误信封与状态机

工作包：`GCOS-CORE-COMMERCE-TRANSACTION-SYSTEM-COMPLETION` ｜ 口径：MOCK_ONLY / 内部验证 ｜ `COMMERCIAL_RELEASE = NOT_READY`
证据：`evidence/ev_browser_e2e_round2_final.log`、`evidence/ev_round2_xhr_log.json`、`evidence/ev_api_default_suite_final.log`。

---

## 1. 统一信封（`@gcos/shared`）

- 成功：`ok(data, requestId)` → `{ "ok": true, "data": …, "request_id": "…" }`
- 失败：`err(code, message, requestId, retryable, details?)` / `apiError(...)` → `{ "error": { "code", "message", "request_id", "retryable", "details"? } }`，**没有 `ok:false` 字段**。

### 1.1 本轮修复的契约缺陷（D-7 阻断）

| 缺陷 | 根因 | 修复 | 证据 |
|---|---|---|---|
| `POST /buyer/carts/prepare` 返回裸对象 | controller 未包 `ok()`，前端 `CheckoutForm` 断言 `prepared.ok` 抛 `TypeError`，checkout 从未发出 | `apps/api/src/buyer/buyer-cart.controller.ts` `prepare()` 改为 `ok(result, requestId)`；单测 `buyer-cart-orchestration.test.ts` 新增信封用例 | 浏览器 E2E `B03`（`PREPARE_KEYS keys=ok,data,request_id`） |
| `POST /buyer/checkout` 返回裸对象 | 同上 | `apps/api/src/buyer/buyer.controller.ts` `checkoutQuote()` 改为 `ok(result, requestId)`；`buyer-checkout.runtime.integration.test.ts` 拆信封并断言 `envelopeOk===true` | 浏览器 E2E `B04`、`B05` |
| 前端只识别 `ok:false` 失败信封 | 服务端 `err()` 无 `ok:false`，客户端 code 退化为 `HTTP_<status>` | `apps/web/src/lib/api-client.ts`：2xx 时 `raw.ok===true` 原样透传、否则包成 `{ok:true,data,request_id}`；非 2xx 时 `envelope.ok !== true && envelope.error?.code` 取 code | `apps/web/src/__tests__/phaseF-api-envelope.test.ts` 4/4 |
| 未批准币种建报价 → 500 | `assertCurrencyApproved` 抛通用 Error，`mapQuoteError` 未识别 | `apps/api/src/quote/quote-error.ts` 新增 `isCurrencyNotApproved()` → `422 POLICY_NOT_ALLOWED`，通用消息不回显币种/白名单；`POLICY_NOT_ALLOWED` 复用 `@gcos/shared` 冻结错误码；单测 `quote-error.test.ts` 新增用例 | 默认套件 1286 passed |
| 前端模拟支付发送 `{}` | `PayPanel.pay()` 空 body，而 `MockPayDto` 要求 `accessToken` 必填（`order/order.dto.ts:53-58`）→ 400 `VALIDATION_ERROR`，永不进入已提交态 | `apps/web/src/components/buyer/PayPanel.tsx` `pay()` 从 `sessionStorage` 读取订单凭据发送 `{ accessToken }`；缺凭据时不发请求并显示 `ORDER_INVALID_ACCESS` 说明 | 浏览器 E2E `P03`（`已提交模拟支付请求`）；单测 `phaseF-checkout-and-delivery.test.ts` 18/18 |

> 其余端（`/buyer/session`、`/public/orders/:orderNo/query`、`/auth/register` 等）仍保持既有响应；前端 `apiRequest` 对裸对象做归一化，对既有调用零破坏。`docs/frontend-handoff/03_API_CONTRACT.yaml` 对 `/buyer/carts/prepare`、`/buyer/checkout` 声明 `OkResponse`，现已一致。

---

## 2. 交易链路端点（浏览器实测，均经 Web 同源 `/api/v1/*` rewrite → API `:3103`）

| # | 方法与路径 | 守门 | 请求 | 成功响应 | 实测 |
|---|---|---|---|---|---|
| 1 | `POST /buyer/session` | — | `{ email }` | 200 `{buyerRef,sessionId,expiresAt,csrfToken}` + `Set-Cookie gcos_buyer_session/gcos_buyer_csrf` | E01/E02 PASS |
| 2 | `POST /auth/register` | — | `{email,password,merchantName}` | 201 `{tenant_id,user_id}` | M01 PASS |
| 3 | `POST /store` | Session + CSRF | `{name,slug,description}` | 201 `{id,slug}` | M02 PASS |
| 4 | `POST /products` | Session + CSRF | `{name,description,storeId,category,digitalFileId,amountMinor,pricingCurrency,type,status:'draft'}` | 201 `{id,display_amount:'$299.00',currency_exponent:2}` | M03 PASS |
| 5 | `PATCH /products/:id/status` | Session + CSRF | `{status:'active'}` | 200 `{status:'active'}`（发布闸门 `assertPublishable` 与 create 共用） | M04 PASS |
| 6 | `POST /store/:id/publish` | Session + CSRF | `{}` | 201 `{is_public:true}` | M05 PASS |
| 7 | `POST /buyer/carts/prepare` | BuyerSession + BuyerCsrf + RateLimit | `{slug,productId,email,regionCode?,…}`（结算页表单） | 200 `{ok:true,data:{cartId,quoteId,cartVersion,accessToken,credentialDelivered,termsVersion,regionCode,checkoutInput,amounts,pricingCurrency,expiresAt,requestId}}` | B03 PASS |
| 8 | `POST /buyer/checkout` | `Authorization: Bearer <quote accessToken>` + `Idempotency-Key` + CSRF | `{cartId,quoteId,cartVersion,termsVersion,regionCode}` | 200 `{ok:true,data:{orderNo,orderId,paymentIntentId,status:'pending_payment',amountMinor,pricingCurrency,accessToken?,accessTokenReturned,idempotent,requestHashV2,resultDigest}}` | B04/B05 PASS（`GC-YYYYMMDD-XXXXXXXX`） |
| 9 | `POST /public/orders/:orderNo/query` | RateLimit | `{accessToken}` | 200 `{ok:true,data:{订单事实…}}`；凭据缺失/错误 → 4xx | P01/O01 PASS；无 token 页面 fail-closed（F01/F02） |
| 10 | `POST /public/orders/:orderNo/pay` | RateLimit（10/5min，`failClosed:true`） | `{accessToken}` | 201 `{ok:true,data:{…,status:'paid'…}}`；重放同 201 且不新增权威行；已付订单走第二路径 → 409 `ORDER_PAYMENT_PATH_CONFLICT` | P03/P04 PASS |
| 11 | `POST /public/orders/:orderNo/download-url` | RateLimit（`public-order-download-url` 10/5min，维度 ip/business/endpoint，`failClosed:true`） | `{accessToken}` | 201（`@Post` 默认）`{ok:true,data:{download_url,filename,size_bytes,sha256,…}}`；`download_url` 为对象存储预签名 URL（含 `X-Amz-Algorithm/X-Amz-Signature/X-Amz-Expires/versionId`） | O03a–c PASS；超限 → 429 `AUTH_RATE_LIMITED`（见 `evidence/ev_round2_ratelimit429_download-url.log`） |
| 12 | `GET /orders/:orderNo`（商户） | Session + tenant RLS | — | 200 `{ok:true,data:订单}`；跨租户 → 404 `ORDER_NOT_FOUND` | F03 PASS |
| 13 | 不存在端点 | — | — | 404 `{error:{code:'NOT_SUPPORTED',request_id,…}}`（上游合同信封，非 Next 默认 404 页） | X01/X02 PASS |

补充（默认套件/源码契约，未逐一在浏览器点击）：`GET /buyer/orders`、`GET /buyer/orders/:orderNo`、`GET /buyer/refunds`（只读列表，Phase33）、`POST /buyer/refunds`（本轮 MOCK_ONLY 冻结 → 422，见 `REFUND_DISPUTE_INTEGRATION.md`）、`GET /public/stores/:slug/products`（公开目录，X01 实测 200 JSON）。

### 2.1 订单访问凭据（order access credential）

- 凭据由 checkout 成功响应签发（`accessToken` / `accessTokenReturned`），前端存 `sessionStorage['gcos:buyer-order-access:'+encodeURIComponent(orderNo)]`（`apps/web/src/lib/buyer-order-credential.ts`）。
- `/public/orders/:orderNo/query|pay|download-url` 均需 `{accessToken}`；`/pay` 与 `/download-url` 的 DTO 为 `MockPayDto` / `BuyerOrderQueryDto`（`apps/api/src/order/order.dto.ts`）。
- 实测：空 token → `400 VALIDATION_ERROR`（O04a）；错误 token → `403 ORDER_INVALID_ACCESS`（O04b）；下载授权成功后前端清除 `sessionStorage` 凭据（O03d，`token_after=cleared`）；无凭据的独立浏览器上下文打开 `/pay/:orderNo`、`/order/:orderNo` 不显示商品名/金额（F01/F02）。

---

## 3. 错误码（本轮实测出现 + 领域相关）

| HTTP | code | 触发 | 证据来源 |
|---|---|---|---|
| 400 | `VALIDATION_ERROR` | DTO/ValidationPipe 失败（如空 token、缺 `accessToken`、非 ISO 币种、浮点金额） | O04a 实测；`all-exceptions.filter.ts` 受控 details |
| 400 | `ORDER_NO_DELIVERABLE_FILE` | 商品无交付文件 | `buyer-checkout.service.ts:707-708`、`order.service.ts:378` |
| 400 | `ORDER_FILE_UNSAFE` | `file_object` 缺 `purpose='digital_delivery'`/`status='available'`/`scan_status='clean'`/`final_object_key|final_version_id|final_sha256|final_size_bytes` 任一为空（`buyer-checkout.service.ts:710-720` fail-closed） | QA round-2 首跑实测 400（夹具未填 `final_*`）；下载路径 `order.service.ts:912` |
| 401 | `AUTH_UNAUTHENTICATED` | 无会话访问受保护端点 | 默认套件 |
| 403 | `ORDER_INVALID_ACCESS` | 订单凭据错误 | O04b 实测 |
| 403 | `OPS_FORBIDDEN` / `REFUND_FORBIDDEN` | 非平台角色调用平台动作 | 领域单测 |
| 404 | `ORDER_NOT_FOUND` | 跨租户读取订单 | F03 实测 |
| 404 | `NOT_SUPPORTED` | 未匹配路由 | X02 实测 |
| 409 | `ORDER_PAYMENT_PATH_CONFLICT` | 已支付/异路径再次支付（`order.service.ts:629`） | `mock-payment-bridge.service.test.ts` |
| 409 | `CART_VERSION_CONFLICT` | 购物车版本并发冲突 | 前端信封单测（`phaseF-api-envelope.test.ts`） |
| 409 | `QUOTE_IDEMPOTENCY_CONFLICT` | 同幂等键不同报价内容 | `quote/quote.service.test.ts`、`quote-error.test.ts` |
| 422 | `QUOTE_AMOUNT_MISMATCH` | 提交金额与报价快照不一致 | `quote-error.test.ts` |
| 422 | `POLICY_NOT_ALLOWED` | 币种未在 `approved_currency` 白名单（fail-closed，通用消息） | 本轮新增映射；单测 + 默认套件 |
| 429 | `AUTH_RATE_LIMITED` | 端点限流（`failClosed:true`） | 实测：`download-url` 第 11 次/5min → 429；`order-query` 高频 → 429（`evidence/ev_round2_ratelimit429_*.log`） |
| 5xx | `INTERNAL_ERROR` | 未预期异常（不泄漏堆栈；`AllExceptionsFilter`） | `all-exceptions.filter.test.ts` |

---

## 4. 状态机

### 4.1 支付状态机（**冻结**，`packages/contracts/src/payment-state-machine.ts`，SHA-256 `b2eb4b06…b09b5d9`，本轮未改）

- 状态：`requires_payment` → `processing` → `succeeded` / `failed` / `cancelled` / `needs_review` / `unknown_review`（`unknown_review` 为无法确认的隔离态，仅权威补拉可离开）。
- 纯函数 reducer 返回 `PaymentTransitionResult`：`applied`（唯一履约信号出口 `fact.to`，`FulfillmentSignal = 'NONE' | 'CANDIDATE'` 是事实非授权）、`rejected_illegal`、`evidence_mismatch_quarantine`、`duplicate_noop`、`event_id_conflict`。
- `needs_review` 为 `EVENT_ID_CONTENT_CONFLICT` 等冲突的唯一出口；`succeeded` 后重复同事件 → `duplicate_noop`；证据字段（金额/币种/租户/事件键）不一致 → 隔离，不进履约。
- 单据层：`customer_order.status`：`pending_payment` → `paid`（本轮实测）；另有取消/支付失败分支由 `order-cancel.unit.test.ts` 等覆盖。

### 4.2 履约状态机（`order_fulfillment_bridge` 实测）

- 桥记录：`pending` → `ready` → `fulfilled`（隔离库实测最终 `fulfilled`，`order-settlement-ledger.adapter.ts` 与支付成功同事务推进）。
- 服务履约状态机（`fulfillment.state-machine.ts`）：`NOT_STARTED → IN_PROGRESS → DELIVERED → COMPLETED`，唯一成功出口 `fact.to`，非法跳跃拒绝；本轮 `FULFILLMENT_PERSISTENCE_MODE` 默认 memory，PG 权威依赖 0043（`BLOCKED_AUTH`）。
- 数字商品交付：`delivery_entitlement` 行（status `active`）与支付成功同事务创建（E2E 实测 1 行，file_id 指向夹具），下载授权校验订单凭据 + 权益；`fileId` 本身不等于下载授权。

### 4.3 退款状态机（`refund/tests/refund-state-machine.test.ts`、`refund-flow.test.ts`）

- 案件：`REQUESTED → …（审核/决策）→ SUCCEEDED | REJECTED`；执行与案件分离；`UNKNOWN` 态仅平台 `resolve-unknown` 可推进（`MANUAL_ONLY_TRANSITIONS`），非平台角色 → `REFUND_FORBIDDEN`。
- 非法跨步 → `REFUND_STATE_CONFLICT`；超额/无权威证据 → `REFUND_AMOUNT_INVALID` / `REFUND_AUTHORITATIVE_EVIDENCE_MISSING`；终态再操作 → `REFUND_STATE_CONFLICT`；跨租户 → `REFUND_NOT_FOUND`。
- **本轮运行态**：MOCK_ONLY 下退款写链被冻结返回 422（权威证据缺失），系统只记录 `OBSERVED_ONLY`；详见 `REFUND_DISPUTE_INTEGRATION.md`。状态机领域代码与单测不在本轮改动范围。

### 4.4 争议（Ops Dispute）状态机（`ops/tests/dispute-state-machine.test.ts`）

- `OPEN → (EVIDENCE_REQUESTED ↔ RESPONDED) → UNDER_REVIEW → RESOLVED_* → CLOSED`；错误码 `OPS_NOT_FOUND` / `OPS_FORBIDDEN`（平台角色）/ `OPS_STATE_CONFLICT` / `OPS_TERMINAL_STATE`。
- 默认 `OPS_PERSISTENCE_MODE=memory`；PG 原子路径（业务+audit+outbox 同事务）存在于 `postgres-ops-store.ts`，未切默认（DR-DB-03）。SLA 未实现、`/platform/ops/tasks` 端点在当前源码中不存在 → 场景 C 只能记为 **PARTIAL**。

---

## 5. 幂等与并发（实测）

| 机制 | 行为 | 证据 |
|---|---|---|
| Checkout `Idempotency-Key` | 同键重放返回同一订单（`idempotent:true`），DB 仅 1 行 | B04、`order-idempotency.unit.test.ts`、`ev_round2_db_state_final.txt`（tenant 下 `customer_order` 仅 1 行） |
| 支付事件权威去重（`provider_event_inbox.l1_key` PK） | 首次 MOCK 支付写 2 行（`INTENT_CREATED`、`PROVIDER_SUCCEEDED`，provider `MOCK_ONLY`，同 `payment_intent_id`）；浏览器重放支付 → inbox 0 增量、`financial_event PAYMENT_CAPTURED` 0 增量（`0→1→1`）、`payment_state.state='succeeded'` 且 `seen_event_ids` 2 项不变、`payment_state_transition_audit` 2 行 | P04 实测 `provider_inbox=0->2->2 payment_captured=0->1->1`；`evidence/db/ev_round2_db_state_final.txt` |
| 重放的投影观察 | `payment_operation` 对每次 intake 追加操作行：首次 `op-000021/000022`（后者 `side_effect_status=FULFILLED`），重放追加 `op-000023/000024`（`side_effect_status=NONE`）——**权威去重表零新增、无第二次副作用**；属 append-only 操作日志观察项 OBS-1（已在最终报告披露） | 同上 |
| 第二支付路径冲突 | 已支付订单再次走另一路径 → 409 `ORDER_PAYMENT_PATH_CONFLICT` | `mock-payment-bridge.service.test.ts`（12 用例） |
| 报价幂等 / 并发 | 同键异内容 409；购物车版本冲突 409 | 默认套件 |

---

## 6. 结论

- 浏览器可观察的交易链路端点契约（信封、凭据、限流、幂等、错误码）已一致并通过 36/36 项独立验证；支付状态机与三份冻结守卫文件哈希未变。
- 未闭合：退款写链 422 冻结、争议 SLA/任务端点缺失、真实 Provider/MFA enforce/生产端点均为未授权 → 接口层 `ENGINEERING_GATE: PASS`，`COMMERCIAL_RELEASE: NOT_READY`。
