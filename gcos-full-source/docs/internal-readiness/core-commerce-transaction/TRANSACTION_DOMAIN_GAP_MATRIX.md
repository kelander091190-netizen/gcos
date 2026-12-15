# TRANSACTION_DOMAIN_GAP_MATRIX.md

- 任务：`GCOS-CORE-COMMERCE-TRANSACTION-SYSTEM-COMPLETION`（Task #72）
- 作者：team-lead（WorkBuddy）
- 日期：2026-12-16
- 范围声明：internal MOCK_ONLY engineering evidence；`COMMERCIAL_RELEASE: NOT_READY`。
- 输入基线：`01_TRANSACTION_DOMAIN_MAP.md`（调查时现状）+ 本轮真实代码落地（见 §2 文件清单）+ 本轮证据（`evidence/`）。

## 1. 判定口径

| 标签 | 含义 |
|---|---|
| `CLOSED` | 本轮有真实源码改动 + 测试/证据闭合，且不越过冻结/授权边界 |
| `CLOSED_ENGINEERING` | 工程代码闭合，但运行证据仅限隔离 Mock/测试桩，不能宣称商业/真实资金能力 |
| `PARTIAL` | 主链部分真实，存在明确未闭合子项（逐条列出） |
| `BLOCKED_AUTH` | 需创始人/任务书授权（Migration、模式切换、生产/资金/Provider 等），本轮未执行 |
| `BLOCKED_EXTERNAL` | 环境/外部依赖缺失或未授权外发（MinIO/ClamAV、非 Edge 浏览器、渗透测试等） |
| `NOT_IMPLEMENTED` | 设计或业务定义尚未形成 |

## 2. 本轮真实代码变更清单（实施轮）

| 序 | 文件 | 变更 | 性质 |
|---|---|---|---|
| B1 | `apps/api/src/payment-intake/mock-payment-bridge.service.ts`（新增 222 行） | D-7 订单 MOCK 支付权威事件链桥（processing→succeeded 确定性事件、重放幂等、金额/币种/租户全部服务端取数） | CLOSED（G2） |
| B2 | `apps/api/src/payment-intake/payment-intake.module.ts` | 注册并导出 `MockPaymentBridgeService` | 接线 |
| B3 | `apps/api/src/order/order.module.ts` | `imports: [PaymentIntakeModule]` | 接线 |
| B4 | `apps/api/src/order/order.service.ts` | `mockPay` 路由到 bridge；`PATH_CONFLICT`→409 `ORDER_PAYMENT_PATH_CONFLICT`；仅无 attempt 走 legacy CAS | CLOSED（G2） |
| B5 | `apps/api/src/common/api-error.ts` | 新增 `ORDER_PAYMENT_PATH_CONFLICT`；后补 `POLICY_NOT_ALLOWED`（已在共享码表） | 契约 |
| B6 | `apps/api/src/payment-intake/mock-payment-bridge.service.test.ts`（新增 12 用例） | 单测 | 证据 |
| B7 | `apps/api/src/payment-intake/mock-payment-bridge.integration.test.ts`（新增 1 用例） | 真 PG16 集成（2 inbox 行、succeeded、PAYMENT_CAPTURED、bridge ready、paid、重放 DUPLICATE_NOOP） | 证据 |
| F1 | `apps/web/src/components/buyer/CheckoutForm.tsx` | prepare 传 CSRF、保存 Quote 凭据于内存、checkout 用**新** Idempotency-Key + `Authorization: Bearer` + 仅 5 字段 body、缺字段/缺单号显式失败不伪造、订单 token 写 sessionStorage | CLOSED（B6 结算） |
| F2 | `apps/web/src/lib/buyer-order-credential.ts`（新增） | sessionStorage 凭据读写清（键含 orderNo） | 前端 |
| F3 | `apps/web/src/components/buyer/PayPanel.tsx` | 从 sessionStorage 取 token 调 `/public/orders/:orderNo/query`；展示服务端权威金额与商品名；无 token/失败中性态；MOCK_ONLY 明示；支付成功后保留凭据 | CLOSED（支付页权威金额） |
| F4 | `apps/web/src/app/(buyer)/order/[orderNo]/page.tsx` | 仅 `download-url` 成功后清 token；不再读 URL/localStorage；清除旧 localStorage 残留 | CLOSED（下载凭据） |
| F5 | `apps/web/src/app/(buyer)/library/page.tsx`（新增）+ `(buyer)/layout.tsx` | B11 数字商品库（真实 `/buyer/orders`）；服务订单区块 `NOT_IMPLEMENTED`+`BLOCKED_MIGRATION_0043`；导航入口 | CLOSED（B11）/PARTIAL（B12） |
| F6 | `apps/web/src/lib/console-pages.ts`、`lib/admin-pages.ts` | E-7 死配置假金额清空（`merchantTransactionsPage` `UNUSED_STATIC_EXAMPLE`；`financePage` 清空并删矛盾 banner） | CLOSED（E-7 部分） |
| F7 | `apps/web/src/app/dashboard/settlement/page.tsx`、`reports/page.tsx` | 改走 `API_PATHS.settlement.*` / `API_PATHS.reporting.merchant_reports_overview_get` | 前端 |
| F8 | `apps/web/src/app/(buyer)/s/[slug]/page.tsx`、`products/[id]/page.tsx`、`checkout/[slug]/[productId]/page.tsx` | `amount_status` 非 OK 隐藏金额并标注不可用 | CLOSED（G8） |
| F9 | `apps/web/src/lib/api-client.ts` | 传输层成功/失败信封归一化（历史裸 2xx 包装；`{error}` 无 `ok:false` 仍保留语义码） | CLOSED（契约修复） |
| F10 | `apps/web/src/__tests__/phaseF-checkout-and-delivery.test.ts`、`phaseF-api-envelope.test.ts`、`phase33-frontend.test.ts` | 前端测试（含 sessionStorage 运行时用例） | 证据 |
| T1 | `apps/api/src/buyer/buyer-cart.controller.ts`、`apps/api/src/buyer/buyer.controller.ts` | prepare / checkout 成功响应改用统一 `ok(result, requestId)` 信封（修 QA 首轮阻断缺陷：CheckoutForm 曾 `TypeError` 不发 checkout） | CLOSED（阻断缺陷） |
| T2 | `apps/api/src/quote/quote-error.ts` | `isCurrencyNotApproved` + `mapQuoteError` → 422 `POLICY_NOT_ALLOWED`（修 QA 发现：approved_currency 为空时不透明 500） | CLOSED |
| T3 | `apps/api/src/buyer/buyer-cart-orchestration.test.ts`、`quote-error.test.ts`、`buyer-checkout.runtime.integration.test.ts`、`DIAGNOSTIC_ONLY_def003_body.test.ts` | 信封测试/解包断言更新；gated 8/8 真 PG16 通过 | 证据 |
| S1 | `docs/internal-readiness/post-delivery-audit-remediation/14_FINAL_DELIVERY_REPORT.md` | E1 口径 `52/12/52/1/10/9`→`52/8/56/1/10/9`（矩阵未改） | CLOSED（E1） |
| S2 | `package.json`（`pnpm.overrides`）、`pnpm-lock.yaml` | `cross-spawn@7.0.6→7.1.2`、`minimatch@11.0.9→11.0.13`；audit 60→57 | CLOSED（E3 部分） |
| S3 | `apps/api/src/common/all-exceptions.filter.ts` + `.test.ts`（新增 3 用例） | E4 字段级 `details` 白名单提取 | CLOSED（E4） |
| S4 | `scripts/core-commerce-xhr-verify.mjs`（新增） | E5 客户端 XHR rewrite 真实验证脚本（8 PASS / XHR-4 SKIP 因缺第二 Web origin 配置） | PARTIAL（E5） |

## 3. 逐域差距矩阵（相对任务书目标）

| 域 / 能力 | 任务书目标 | 本轮后现状 | 判定 | 证据 | 剩余缺口 |
|---|---|---|---|---|---|
| 商品创建→分类 fail-closed→发布门禁 | 真实源码 | 已真实接线；P25-FIX-01 `assertPublishable` 共用于 create/changeStatus | CLOSED | `product.service.ts:226-261`；浏览器 E2E M03/M04 | 无（本轮未改） |
| 公开目录/店铺投影 | 真实 API | 真实 API + PG；`amount_status` 渲染 | CLOSED | 浏览器 E2E B01/B02 | W3 `/w/{slug}` 与 Store `/s/{slug}` 身份边界见 `06_W3_STORE_IDENTITY_BOUNDARY.md`（未混用） |
| 购物车 | 真实 API + PG | 真实（`ok()` 信封） | CLOSED | `cart.controller.ts` | 无 |
| 服务端 Quote（快照/幂等/币种 fail-closed） | 真实 + 明确错误码 | 真实；不批准币种现返回 422 `POLICY_NOT_ALLOWED`（原不透明 500） | CLOSED | T2；`quote-error.test.ts` 15 passed | 无（业务费率为零费骨架，属既定 S1/EXT-005 范围） |
| Buyer Checkout 幂等 + 订单/快照原子创建 | 真实 + 浏览器可走通 | 真实；prepare/checkout 补齐统一信封；浏览器两步请求真实发出（round-2） | CLOSED | T1/F9；浏览器 E2E round-2（终验数见 `END_TO_END_TEST_REPORT.md`） | 无 |
| 订单不可变快照/信任锚/支付访问凭据 | 真实 | 真实（`guest_order_trust_anchor`、`order_access`、`order_fulfillment_bridge`） | CLOSED | `buyer-checkout.service.ts:404-467`；gated 8/8 | 无 |
| MOCK_ONLY 支付 → 支付事件持久化 → PAY-SM → Order Paid | 单一权威出口、无双写 | D-7 订单走 `MockPaymentBridgeService`→Intake→PAY-SM→Settlement；重放幂等；冲突 409 `ORDER_PAYMENT_PATH_CONFLICT`；legacy CAS 仅无 attempt 历史路径 | CLOSED_ENGINEERING（G2 闭合；G1 部分：legacy 入口仍存在但仅旁路） | B1–B7；`ev_buyer_runtime_gated_round2.log` | 真实 Provider 验签/资金→BLOCKED_AUTH（G6）；legacy `OrderService.createOrder` 未移除（D-1 未裁决） |
| 支付事件不可跳过权威校验 | 真实 | `PaymentIntakeService` 仅 APPLIED+CANDIDATE+`fact.to==='succeeded'` 调 Settlement；冻结 PAY-SM 不可绕 | CLOSED_ENGINEERING | `payment-intake.service.ts:298-327`；`payment-state-machine.ts:102-114,436-503` | 内部入口 `x-gcos-internal-token` 非 Provider 签名（明确披露） |
| Financial Ledger 观察入账 | 真实 PG 事务 | `PAYMENT_CAPTURED` financial_event + journal（OBSERVED_ONLY/ZERO_FEE） | CLOSED_ENGINEERING | `order-settlement-ledger.adapter.ts` | 真实清算/资金流→不在范围（BLOCKED_AUTH/外部） |
| Fulfillment 执行与 PG 权威源 | 真实履约任务 | 仅 `InMemoryFulfillmentOrderAuthority` seed 桩；bridge 行在 checkout/结算事务内创建并 `ready`；无 PG seeder | BLOCKED_AUTH（G3/D-3） | `fulfillment.module.ts:31`、`fulfillment.repository.ts:107-120` | Migration 0043 未授权/未执行 + 模式切换授权 |
| 数字商品下载授权 | fileId≠授权、真实判定 | 服务端授权判定真实（paid+token+entitlement+file 安全全字段）→ presigned URL；前端下载成功后清 token；无 token/失败中性态 | 判定 CLOSED；字节传输 BLOCKED_EXTERNAL | 浏览器 E2E round-2 F01/F02 + 下载授权检查；`order.service.ts:818-929` | 本环境无 MinIO（无镜像/二进制，:9000 无监听）→ 真实 GET 字节校验不计 PASS |
| 退款案件/额度/并发锁 | 真实领域 + 权威证据 | 案件/锁/双上限真实；写链返回 422 `REFUND_AUTHORITATIVE_EVIDENCE_MISSING`（权威证据未捕获）；Reversal OBSERVED_ONLY | PARTIAL（写链冻结） | `refund.service.ts:147-176`、`postgres-refund.repository.ts:348-393` | 权威 quote/journal 证据闭环设计需授权；真实退款/冲正→BLOCKED_AUTH |
| Ops Dispute 三角色闭环 | 真实控制器 + 持久化 + SLA | 控制器真接线；Ops 默认 memory；SLA 未实现（仅内存种子 `support.sla_hours=48`）；`/platform/ops/tasks` 无后端端点 | PARTIAL（持久化/SLA 未闭合） | `ops-persistence-mode.ts:17`、`in-memory-ops.repository.ts:75-81` | G4（D-4 SLA 业务定义）、OPS mode 切换授权 |
| Outbox/Worker | 可靠事件+调度 | `postgres-outbox-writer.ts` 仅 INSERT；worker 仅 token HTTP 触发；无 cron；`NoopAlertTransport` | PARTIAL / BLOCKED_EXTERNAL（G5/D-5） | `recovery-runtime.controller.ts:22-26` | 调度器与真实 transport 需外发授权 |
| 三端 UI 真实接线 | 买家/商户/平台一致 | 买家结算/支付/订单/商品库真实；商户/平台既有 REAL_API 页保持；E-7 假金额清理；B12/M7/退款冻结 422/`/platform/ops/tasks` 明示缺口 | PARTIAL（关键购买闭环 CLOSED） | F1–F10；`03_THREE_END_UI_API_MAP.md` | B12 服务订单无路由（0043）、M7 `BLOCKED_MIGRATION_0043` |
| 客户端 XHR/rewrite | 真实浏览器验证 | 浏览器同源 `/api/v1/*` 经 Web rewrite→3103：8 PASS / 0 FAIL；XHR-4（运行时改 upstream）因未配第二 Web origin `SKIP`（不计 PASS） | PARTIAL（E5） | `evidence/ev_core_xhr_verify.json` | XHR-4 需第二 Web origin 环境 |
| 租户隔离 | RLS 负向 + 浏览器 | RLS 模型在；gated 套件与 NEG 负向见 `evidence/CC_*`、`DATABASE_AND_RLS_DESIGN.md`；浏览器跨租户商户 B 读取商户 A 订单被拒（round-2） | CLOSED_ENGINEERING（以 db-lead 证据表为准） | `evidence/CC_PG16_GATED_RESULTS.md` | 无生产环境验证 |
| 依赖安全（E3） | 分类与低风险修复 | audit 60→57（crit 4→3、high 20→18、mod 30、low 7→6）；剩余为 dev/test 工具链或需 major 升级 | PARTIAL（E3） | `DEPENDENCY_SECURITY_REVIEW.md`、`ev_core_audit_after.json` | vitest/vite/@nestjs/cli major、渗透测试→未做 |
| E4 字段级 details | 400 可读 details | 白名单 details 已实现并测试 3/3 | CLOSED（E4） | `ev_core_filter_test.log` | 无 |
| E6 MinIO/ClamAV | 不伪造成 PASS | 明确 `BLOCKED_EXTERNAL`；C2 80 条测试保持 SKIP | BLOCKED_EXTERNAL | `PHASE_E_REMAINING_FINDINGS_CLOSURE.md` | 需镜像/二进制与扫描服务 |
| E7 旧后台示例数据 | 下线 | 两个未消费配置假金额清空；其余 disclosed 示例行见 closure 文档 | PARTIAL（E7） | F6 | 其余 `console-pages.ts` 示例行/`mock-data.ts`/`lib/w3/demo.ts` 机器标识保留并披露 |
| E1 PRD 136 项口径 | 数字一致 | 报告已改 `52/8/56/1/10/9` 并注明根因；矩阵哈希未变 | CLOSED（E1） | 14 号报告 :66 | 无 |
| E9 SKIP 统计复核 | 真实分类 | 见 `PHASE_E_REMAINING_FINDINGS_CLOSURE.md` + `END_TO_END_TEST_REPORT.md` 最终数字 | CLOSED（统计口径） | QA 最终回归日志 | 无 |

## 4. 原 G1–G8 / D-1..D-8 处置对照（承接 `01` 号文档）

| 原缺口 | 本轮处置 | 状态 |
|---|---|---|
| G1 统一订单权威出口（D-1） | D-7 订单唯一经 `gcos_quote_order_finalize`；`mockPay` 对 D-7 订单强制走 bridge，legacy 入口仅保留给无 attempt 历史订单并在文档/代码标明旁路；是否彻底移除 legacy 入口仍待 D-1 裁决 | PARTIAL |
| G2 MOCK 支付与 Settlement 双写（D-2） | `MockPaymentBridgeService` 让 D-7 `mockPay` 走 Intake→PAY-SM→Settlement；不再直写 `paid`；双写冲突路径返回 409 `ORDER_PAYMENT_PATH_CONFLICT` | CLOSED_ENGINEERING |
| G3 Fulfillment PG authority（D-3） | 未动（0043 未授权 + 模式切换未授权） | BLOCKED_AUTH |
| G4 Ops 持久化 + SLA（D-4） | 未动（OPS 默认 memory；SLA 业务定义未给） | BLOCKED_AUTH |
| G5 调度器 + 真实 transport（D-5） | 未动 | BLOCKED_EXTERNAL |
| G6 真实 Provider Webhook 验签（D-6） | 未动（内部 token 入口明确为 MOCK_ONLY ingress） | BLOCKED_AUTH/EXTERNAL |
| G7 DB 门控测试跑真 PG16（D-7） | 隔离 PG16 上执行 gated 套件 + NEG-01..08，原始输出归档 `evidence/CC_*`（详见 `evidence/CC_PG16_GATED_RESULTS.md`） | CLOSED_ENGINEERING（隔离合成数据） |
| G8 前端 `amount_status` 渲染（D-8） | 公开店铺/商品详情/结算页按 `amount_status` 渲染，非 OK 不显示数字 | CLOSED |

## 5. 未闭合项汇总（不得计为 PASS 或真实能力）

1. Fulfillment PG authority 与 0043（`BLOCKED_AUTH`）；履约任务真实执行未验证。
2. 退款写链 422 冻结；真实退款、账务冲正（Reversal）与资金到账未发生（OBSERVED_ONLY / `BLOCKED_AUTH`）。
3. Ops/Dispute 默认 memory、SLA 未实现、outbox 无调度/mock transport（`PARTIAL`/`BLOCKED_AUTH`/`BLOCKED_EXTERNAL`）。
4. MinIO/ClamAV 缺失：下载字节传输与文件扫描未验证（`BLOCKED_EXTERNAL`），相关 80 条测试 SKIP。
5. 真实 Provider 验签、真实资金、MFA enforce、生产数据库与云部署均未授权（`NOT_READY`）。
6. 依赖 major 升级、渗透测试、非 Edge 浏览器内核、平台管理员账号（`BLOCKED_AUTH`）、XHR-4 第二 Web origin 未完成。
7. `0052`–`0055` 仅文件存在（`FILE_CREATION_ONLY`），未注册未执行；未假设编号可用。
