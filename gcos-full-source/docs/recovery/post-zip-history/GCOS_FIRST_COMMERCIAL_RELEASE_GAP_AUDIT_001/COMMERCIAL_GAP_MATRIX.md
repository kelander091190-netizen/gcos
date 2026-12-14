# GCOS 首个商业版本代码级缺口矩阵

- 审计编号：`GCOS-FIRST-COMMERCIAL-RELEASE-GAP-AUDIT-001`
- 工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
- HEAD：`UNAVAILABLE — 工作区无 .git，无法提供 commit hash`
- 工作区版本标识：`package.json` → `gcos-monorepo@0.1.0-m1a1`
- 审计方式：只读源码 / SQL / 测试文件 / 既有报告文本核查；未运行测试、未连库、未启动 Docker、未操作 Provider、未读取真实凭证。

## 状态定义

| 状态 | 本报告含义 |
|---|---|
| `IMPLEMENTED` | 当前源码存在可定位的业务实现与入口；不等于运行态已验证。 |
| `TESTED` | 本轮实际运行并有通过证据。本轮 `TESTED` 集合为空。 |
| `INTEGRATED` | 当前源码中模块间真实连通且具备端到端运行证据。本轮无端到端实跑，故不使用该状态。 |
| `MOCK_ONLY` | 仅有内存 / 模拟实现或明确标注非生产适配器。 |
| `MISSING` | 当前源码中未发现业务实现。 |
| `BLOCKED` | 存在明确阻塞、状态冲突或未决外部输入，不能视为可用。 |
| `UNKNOWN` | 证据不足，需运行态或额外授权检查。 |

说明：多个域存在测试文件，但因本轮严格只读、未运行测试，统一不标 `TESTED`；测试文件名和历史报告只作为“已有测试资产”记录。

---

## 1. 商户身份、租户、权限与治理

| 项 | 状态 | 代码入口 | 测试证据 | 实际业务能力 | 未完成依赖 | 上线影响 | 下一步最小任务 |
|---|---|---|---|---|---|---|---|
| 商户注册 / 登录 / 租户 / OWNER | `IMPLEMENTED` | `apps/api/src/auth/auth.service.ts:27-211`；`auth/session.guard.ts:39-113`；`db/database.module.ts:52-75`；`infrastructure/db/0001_auth_tenant.sql` | `auth/auth.service.test.ts`（DB-gated，未运行）；`auth/crypto.test.ts`；`apps/web/src/lib/auth-api.test.ts` | 单事务建 user+tenant+membership+profile+session；httpOnly cookie；token 只存 hash；RLS `withTenant`；suspend 阻断商户 API | 邮箱验证/MFA 未实现（`docs/07_OPENAPI_P0.yaml` 有契约但 API 无实现）；成员邀请/多角色缺失；DB 集成未本轮验证 | 入驻主链可用；合规确权与团队账户不足 | 在隔离库实跑 `auth.service.test.ts`；随后实现 `/auth/verify-email` 或从契约下线该端点 |
| 平台权限 / 商户启停 / 审计 | `IMPLEMENTED` | `apps/api/src/platform/platform.guard.ts:17-101`；`platform.controller.ts:26-90`；`platform.service.ts:32-127`；`0007_platform_admin.sql`、`0009_platform_owner_lifecycle.sql` | `platform/platform.service.test.ts`、`platform-owner-bootstrap.test.ts`（DB/S3-gated，未运行） | 平台独立会话、权限位、跨租户只读视图、带理由的商户 suspend/activate、append-only 审计 | owner bootstrap 是否在目标库执行未验证；运行态权限矩阵未本轮确认 | 具备基本运营处置；运行态需确认 | 隔离环境实跑平台接口集成测试并确认函数权限/审计不可篡改 |
| 商户资料维护 | `IMPLEMENTED` | `apps/api/src/merchant/merchant.service.ts:60-117`；`merchant.dto.ts:13-35` | `merchant/merchant.service.test.ts`（未运行） | 白名单 PATCH displayName/contactEmail；`modules()` 列出已实现模块 | KYB/审核不在模块清单中 | 可维护资料，不能证明主体合规 | 审核流程落定后补 KYC 状态与材料接口 |

---

## 2. 店铺、商品、服务与前端

| 项 | 状态 | 代码入口 | 测试证据 | 实际业务能力 | 未完成依赖 | 上线影响 | 下一步最小任务 |
|---|---|---|---|---|---|---|---|
| 商户店铺 | `IMPLEMENTED` | `apps/api/src/store/store.service.ts:57-148`；`store.controller.ts:16-39`；`0002_store.sql` | `store/store.service.test.ts`（DB-gated，未运行） | 单店限制、slug 保留、RLS 更新、商户端店铺页 | Logo 仅为字符串引用；DB 集成未本轮验证 | 商家可建店；图片上传缺口影响品牌呈现 | 实跑 DB 集成；补私有对象上传 |
| 商品管理 | `IMPLEMENTED` | `apps/api/src/product/product.service.ts:78-197`；`product.controller.ts:15-59`；`product.dto.ts:23-112`；`0004_product.sql` | `product/product.service.test.ts`（DB-gated，未运行） | 数字/实物商品 CRUD、状态机 draft↔active→archived、金额整数 minor unit、前端筛选/CSV | 库存/多规格缺失；交付文件依赖文件扫描链 | 商品目录基本可用；复杂 SKU 不支持 | 先实跑现有 DB 测试，再按商业范围决定是否补多规格 |
| 服务管理 | `MISSING` | 全仓无独立 service 实体/CRUD/路由；`product.dto.ts:64-65` 仅 `digital|physical` | 无 | 无 | 需明确“服务”是否等同数字商品 | 若商业目录包含预约/委托服务，当前无法上线该类商品 | 创始人确认服务定义；若独立，新增 domain+migration+API+页面 |

---

## 3. Quote、Cart、Checkout

| 项 | 状态 | 代码入口 | 测试证据 | 实际业务能力 | 未完成依赖 | 上线影响 | 下一步最小任务 |
|---|---|---|---|---|---|---|---|
| Quote 创建 / 访问凭证 | `BLOCKED` | `apps/api/src/quote/quote.service.ts:133-523`；`quote.controller.ts:40-108`；`quote-bearer.ts:16-47`；`0013_quote_fee.sql`、`0013_quote_access_write.patch.sql` | `quote.service.test.ts:8-15` 明示 MOCK pool；`quote.controller.test.ts`、`quote-bearer.test.ts` | 应用层幂等、token 只显示一次、只存 hash、消费/撤销/历史Bearer门控、金额快照校验 | `quote.service.ts:45-55` 称 0013/patch NOT EXECUTED，历史报告称已执行，状态冲突；`approved_currency` 初始化和维护 API 缺失；无 live-PG Quote 测试 | 不可商用；凭证/幂等/RLS 仅有 fake 证明 | 在隔离库确认 0013+patch 与批准币种；补 create→consume→replay live 集成测试；按结果修正状态注释 |
| 单商户 Cart | `MOCK_ONLY` | `apps/api/src/cart/cart.module.ts:12-21` 绑定 `InMemoryCartCatalog/Quotes/Repository`；`cart.memory.ts:12-16` 明示 NON-PERSISTENT；`cart.postgres.ts:8-18` 明示 SOURCE-ONLY NOT WIRED | `cart.service.test.ts`（内存 21 例）；`cart.postgres.test.ts`（Fake Pool）；`cart.postgres.integration.test.ts` DB-gated，历史真实执行 FAIL/未重跑 | 领域规则完整：Quote 锚点、单商户、乐观版本、checkoutReady、只读 CheckoutInput | 生产未接 DB 适配器；0014a 历史 FAIL、0014 未执行；apps/web 无 `/carts` 页面/API helper | 用户购物车重启即丢失，多实例不一致；不可上线 | 修复并执行 0014a/0014；把 CartModule providers 切换为 DB 适配器；补最小 Cart 页面/E2E |
| Checkout（旧单品路径） | `IMPLEMENTED` | `apps/web/src/app/checkout/[slug]/[productId]/page.tsx:30-41`；`order-api.ts:118-128`；`public-order.controller.ts:41-75`；`order.service.ts:229-354` | `order.service.test.ts` 三开关-gated，未运行；`order.controller.test.ts` | 访客凭 slug+product+email 建单；服务端取价；一次性访问凭证；mockPay→权益→下载 URL | 真实支付缺失；无邮件通知；单品无多条目计费 | 可演示，不可作为真实收款路径 | 隔离环境实跑订单集成测试；补邮件通知和安全金额格式化 |
| Cart → Checkout 桥接 | `MISSING` | `cart.service.ts:226-240` 与 `cart.domain.ts:442-468` 仅生成只读 `CheckoutInput`；`cart.controller.ts:42` 明示 NO `/public/orders` fallback | 无消费 `CheckoutInput` 的服务/端点测试 | 无 | 需新增 Checkout 端点与订单创建编排 | S2 Cart/Quote 投资未形成购买闭环 | 新增 CheckoutService 消费 `CheckoutInput`，以 Quote 快照为权威，先接 mock 支付扩展点 |

---

## 4. 费用、金额、账本、退款与履约

| 项 | 状态 | 代码入口 | 测试证据 | 实际业务能力 | 未完成依赖 | 上线影响 | 下一步最小任务 |
|---|---|---|---|---|---|---|---|
| 买家服务费 / 商户佣金 FeeLines | `BLOCKED` | `packages/shared/src/fee-calculator.ts:28-250`；`quote-types.ts:65-67,121-132`；`0013_quote_fee.sql:191-216,707-787`；`quote.service.ts:168,237-239` 硬编码 0 费且无 `gcos_fee_line_build` 调用 | `fee-calculator.test.ts`、`quote-types.test.ts`（历史缓存 PASS，本轮未跑）；`quote.service.test.ts` 为 MOCK | 费用计算纯函数存在；五金额关系校验存在；但 Quote 实际写入恒为 0，不生成 FeeLine | EXT-005 费率决策未决；`approved_currency`/费率政策维护缺失；0013 执行状态 UNKNOWN；无买家披露 UI | 平台零收入，合同披露与对账不可行 | 裁定 EXT-005；初始化币种/费率；在 QuoteService 中生成两条 FeeLine 并纳入响应；补 live-PG 测试 |
| 多币种金额快照 | `IMPLEMENTED` | `0013_quote_fee.sql:119-151` 四币种列与同币种 CHECK；`quote-types.ts:73-119`；`amount.ts:34-78`；`money.ts:7-35` | `amount.test.ts`、`money.test.ts`、`fee-calculator.test.ts`（未本轮运行） | Quote 同币种四字段快照；Order/OrderItem 单币种快照；DTO 边界拒绝 >2^53-1 的 number | FX 换算/权威汇率未决；平台币种管理 API 缺失；int64 BigInt 传输未完全打通 | 只能同币种直通，不能承诺多币种展示/结算 | 明确是否允许不同四币种值；若允许，新增汇率快照与 fail-closed 换算测试 |
| Immutable Ledger | `MISSING` | 业务账本表/函数全仓未发现；易混淆项 `postgres_migration_ledger_control.sql:1-5` 是迁移台账，明确 FILE CREATION ONLY | 无财务账本测试 | 无 | 需先有真实 FeeLine 与费用政策；需定义 hash 链/序号/补偿冲回/RLS/单一写入口 | 无资金流水、收入确认、净额对账、退款冲回；不可商用 | 设计 append-only ledger 数据模型与写入口，先设计/迁移不动真实资金 |
| Mock Refund | `MISSING` | `apps/api/src` 全量搜索无 refund 端点/表；`packages/contracts/src/payment.ts:15-17` 冻结词表；`payment-state-machine.ts:8,502-508` 退款事件 UNSUPPORTED | `openapi.m1a2.test.ts`、`payment-state-machine.test.ts` 仅断言不实现 | 无 | DR-M1A2-002 未决；需 Ledger 与费用冲回规则；需权益撤销 | 无售后闭环，争议只能线下处理 | 冻结退款规则后实现 Mock Refund 状态机、幂等键、费用冲回与权益撤销 |
| 数字商品交付 | `IMPLEMENTED` | `0006_orders_delivery.sql:85-213`；`order.service.ts:229-354,381-430,502-559`；`public-order.controller.ts:41-75`；Web `checkout`、`pay/[orderNo]`、`order/[orderNo]` | `order.service.test.ts:20-27,144-345` 真实集成-gated，未运行；`order.controller.test.ts` | 服务端取价、文件安全门槛、mockPay、交付权益、S3 预签名下载；Web 链路存在 | 邮件通知缺失；集成套件未本轮运行；金额展示用 `/100` 浮点 | Mock 场景完整；真实商业收款路径仍缺 | 隔离环境实跑 gated 套件；补通知投递和整数/Decimal 金额格式化 |
| 数字服务最小履约 | `MISSING` | `payment-state-machine.ts:118-124,355-371,393-443` 仅 `FulfillmentSignal=CANDIDATE` 事实信号；无 service_order/履约端点 | `payment-state-machine.test.ts` 仅 reducer 信号 | 无消费者、无状态落库、无委托/验收 | 需服务履约业务定义、支付终局性、账本 | 数字服务不可进入商业目录 | 定义委托/受理/完成/验收状态机与最小表，先离线测试 |

---

## 5. 支付、Webhook、结算与运营

| 项 | 状态 | 代码入口 | 测试证据 | 实际业务能力 | 未完成依赖 | 上线影响 | 下一步最小任务 |
|---|---|---|---|---|---|---|---|
| 支付 Provider | `MOCK_ONLY` | `order.service.ts:49-55` production 禁用 mock；`:381-430` mockPay；`:318-325` 固定 `is_mock_payment=TRUE`；`public-order.controller.ts:47-55` operationId `publicOrderMockPay` | `order.service.test.ts` gated，未运行 | 凭一次性 token 模拟收款，幂等生成权益；不接触外部资金 | Provider 适配器、账户、真实支付记录表、验签/回调 | 不可真实收费 | 先定义 Provider 适配器接口与 mock 实现，不动订单金额逻辑 |
| Webhook 处理 | `MISSING` | `packages/contracts/src/webhook.ts:1-18` 明示无验签/持久化/ACK/handler；`payment-state-machine.ts:449-517` 纯 reducer；`openapi.m1a2.yaml:6-12` 仅数据契约 | `webhook.test.ts`、`payment-state-machine.test.ts`（纯逻辑，未本轮运行） | 纯函数可去重、冲突入 `needs_review`、证据不一致隔离；无 HTTP 接收端点 | 验签密钥、`provider_event` 表、唯一约束、consumer/DLQ、Worker | 无法接收 Provider 权威回调 | 先落 provider_event 持久化+验签+ACK 端点，不接 reducer |
| 退款接口 | `MISSING` | apps/api 无 refund；`packages/contracts/src/payment.ts:15-17` 声明 M1-A.2 不实现；`payment-state-machine.ts:502-508` 拒绝退款事件 | 无退款专项测试 | 无 | DR-M1A2-002、E-06/E-07、Provider 退款 API、退款台账 | 无法处理退款/拒付 | 冻结 DR-M1A2-002 后补事件枚举、状态机与 API |
| 商户结算状态与对账 | `MISSING` | `quote.service.ts:184-188` settlement_currency 仅等于 pricing_currency；`0013_quote_fee.sql:14` 明确不含 provider/payment/refund/ledger/wallet；Web `merchant-shell.tsx:74`、`dashboard/page.tsx:191-192` 明示未开放 | 无 | 无余额、无结算单、无对账 | Ledger/Wallet、Provider 结算数据源、对账差异处置 | 商户无法看到可提现余额，平台无法分账打款 | 定义 ledger/settlement 数据模型与状态枚举，先不做 UI |
| 商户审核 / KYB | `MISSING` | `merchant.service.ts:124-135` 模块清单不含审核；`platform.service.ts:115-127` 仅 suspend/activate；Web dashboard 明示不展示审核维度 | `merchant.service.test.ts`、`platform.service.test.ts`（未运行） | 只有事后启停，无入驻审核 | KYC/制裁筛查、工作流、材料与通知 | 注册即可经营，高风险主体无法前置拦截 | 设计 `merchant_kyc_review` 状态表 + 人工审核 API |
| 风控 | `MISSING` | `apps/web/src/components/merchant-ui.tsx:17-19` 仅状态色；apps/api 与 DB 无 risk/fraud/sanction 表或端点 | 无 | 无自动风控 | 规则/评分、名单源、命中证据、处置与申诉 | 前端状态色暗示不存在的能力 | 标注/清理未落地状态色；或先做最小只读规则与命中日志 |
| 争议 | `MISSING` | `payment.ts:44` disputed 仅枚举；`payment-state-machine.ts:8,507-508` 拒付事件 rejected；无 dispute/chargeback 表/API | 无 | 无 | 争议事件模型、证据提交、裁定、退款联动 | 拒付无系统处置 | 与退款一起定案后补争议状态机 |
| 平台运营 | `IMPLEMENTED` | `platform.controller.ts:26-90`；`platform.service.ts:32-127`；`0007_platform_admin.sql:69-105,340-395`；Web `apps/web/src/app/platform/*` | `platform.service.test.ts`、`platform-owner-bootstrap.test.ts`（未运行） | 跨租户只读视图、商户启停、审计查询、平台登录/权限位 | 运行态函数权限与审计不可篡改未验证；指标基于 mock 支付 | 基本运营可读可处置；不可作为真实财务依据 | 隔离环境实跑平台集成测试并验证权限矩阵 |

---

## 6. 前端与契约

| 项 | 状态 | 代码入口 | 测试证据 | 实际业务能力 | 未完成依赖 | 上线影响 | 下一步最小任务 |
|---|---|---|---|---|---|---|---|
| 买家端界面 | `IMPLEMENTED` | `apps/web/src/app/s/[slug]/page.tsx:20-33`；`s/[slug]/products/[id]/page.tsx:18-52`；`checkout/[slug]/[productId]/page.tsx:19-41`；`pay/[orderNo]/page.tsx`；`order/[orderNo]/page.tsx` | `apps/web/src/lib/*.test.ts` 仅 lib 逻辑；无页面渲染测试 | 店铺浏览、商品详情、单品 checkout、模拟支付、订单/下载页 | 无 `/quotes`、`/carts` 页面或 API helper；无页面级 E2E | 旧单品购买可见；S2 Cart/Quote 无用户入口 | 若保留 S2，补最小 Cart 页与 Quote 凭证页；否则正式下线该叙事 |
| 商户端界面 | `IMPLEMENTED` | `apps/web/src/app/dashboard/*`、`components/merchant-shell.tsx` | lib 测试存在；无页面渲染测试 | 店铺、商品、订单、文件、网站、设置、平台入口均有页面和真实 API helper | 结算提现 locked；风控/审核状态色无后端支撑 | 商户后台基本可用；不可展示资金与风控结论 | 清理未落地状态展示；结算能力待 Ledger/Provider 后再上 |
| 契约层 | `BLOCKED` | `packages/contracts/openapi.m1a2.yaml:22 paths: {}`；`src/index.ts:1-6` 仅导出 health/response/amount/payment/webhook/状态机；实际文本在 `docs/07_OPENAPI_P0.yaml:28-377` | `openapi.m1a2.test.ts`、`open3-contract-sync.test.ts` | 契约测试和支付词表存在 | 契约与实际路由漂移；多个契约端点无 API 实现；Cart/Quote DTO 未进入 contracts 公开入口 | 无法作为前端生成/验收单一来源 | 以实际路由为基线重生成契约，或明确 `docs/07_OPENAPI_P0.yaml` 为唯一基线并标注未实现 |
| 页面级 E2E | `MISSING` | 无 Playwright/Cypress 配置、依赖或测试代码；`apps/web/src/app/` 约 35 个页面/路由零渲染测试 | 无 | 无 | 需要先冻结核心购买路径 | 无法证明商业交易端到端可用 | 核心链路上线前补最小买家下单+商户查看 E2E |

---

## 7. 汇总

```text
IMPLEMENTED: 11
TESTED: 0（本轮未运行测试）
INTEGRATED: 0（本轮无端到端实跑证据）
MOCK_ONLY: 2
MISSING: 12
BLOCKED: 3
UNKNOWN: 0（独立项均归入上述状态；运行态细节在 FINAL_REPORT 中列为 UNKNOWN）
```
