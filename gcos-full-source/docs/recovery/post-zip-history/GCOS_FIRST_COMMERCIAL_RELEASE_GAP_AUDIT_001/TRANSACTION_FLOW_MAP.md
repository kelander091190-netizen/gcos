# GCOS 商业交易主链连通图

本图只描述当前源码证据，不把历史报告 PASS 当作本轮端到端实跑结果。

## 1. 主链总览

```text
商户身份/租户
  └─ IMPLEMENTED：auth.service.ts + session.guard.ts + 0001_auth_tenant.sql
       ↓
商户建店
  └─ IMPLEMENTED：store.service.ts + 0002_store.sql
       ↓
商品/数字商品
  ├─ 商品：IMPLEMENTED（product.service.ts + 0004_product.sql）
  └─ 服务：MISSING（无独立 service 实体）
       ↓
买家访问商品
  └─ IMPLEMENTED：apps/web/src/app/s/[slug]/page.tsx（真实 API 调用）
       ↓
Quote
  └─ BLOCKED：应用层完整，但 0013/patch 执行状态冲突、批准币种缺失、零费率骨架、无 live-PG 测试
       ↓
Cart
  └─ MOCK_ONLY：CartModule 使用 InMemory*；DbCart* 仅在测试 harness；生产无 DB 适配器
       ↓
Checkout
  ├─ 旧单品路径：IMPLEMENTED（Web → public-order → order.service）但仅 mockPay
  └─ Cart→Checkout：MISSING（CheckoutInput 无消费者）
       ↓
费用计算
  └─ BLOCKED：fee-calculator 存在，但 QuoteService 硬编码 0 费、无 gcos_fee_line_build 调用、无 FeeLine
       ↓
支付
  └─ MOCK_ONLY：mockPay；production 禁用；无 Provider/真实支付记录表
       ↓
Ledger
  └─ MISSING：业务账本表/函数不存在
       ↓
履约
  ├─ 数字商品：IMPLEMENTED（交付权益 + S3 预签名下载）
  └─ 数字服务：MISSING（仅 CANDIDATE 事实信号，无消费者）
       ↓
退款 / 争议
  └─ MISSING（退款事件被 UNSUPPORTED_EVENT 拒绝；争议表/API 不存在）
       ↓
结算 / 对账
  └─ MISSING（无 settlement/payout/reconciliation 表或 API）
```

## 2. 当前真实连通的链路

### 2.1 唯一可演示闭环：旧单品 + Mock 支付

```text
Web /checkout/[slug]/[productId]
  → apps/web/src/lib/order-api.ts createOrder()
  → Nest POST /public/orders
  → order.service.ts createOrder()（服务端读价、文件 clean 检查、订单+条目+凭据同事务）
  → mockPay()（模拟支付）
  → ensureEntitlement()（交付权益）
  → GET /public/orders/:orderNo/download-url
  → S3 预签名下载
```

状态：

- 源码链路：存在且模块已装配；
- 测试：有 `order.service.test.ts` 真实集成-gated，但本轮未运行；
- 商业可用：否，`is_mock_payment=TRUE`、production 禁用 mockPay；
- 端到端实跑证据：本轮无。

### 2.2 商户后台基本链路

```text
Web dashboard
  → auth-api.ts / order-api.ts / platform-api.ts
  → Nest Auth/Store/Product/Order/Platform controllers
  → DB RLS / SECURITY DEFINER 函数
```

状态：源码存在，运行态未验证；不应据此声称 INTEGRATED。

## 3. 明确断点

| 断点 | 断开位置 | 证据 | 影响 |
|---|---|---|---|
| 商品 → 服务 | 商品模型只有 `digital|physical` | `product.dto.ts:64-65` | 服务类 SKU 无法创建 |
| Quote → 真实 DB | 应用层注释与历史执行报告冲突 | `quote.service.ts:45-55` vs 历史 `B_FULL_UP_MIGRATION_EXECUTION_REPORT.md` | 凭证/幂等/撤销无运行态证明 |
| Quote → FeeLine | 硬编码 0 费，无 `gcos_fee_line_build` 调用 | `quote.service.ts:168,237-239` | 无买家服务费/商户佣金/净额 |
| Cart → Checkout | `CheckoutInput` 无消费者 | `cart.service.ts:226-240`、`cart.domain.ts:442-468` | S2 购物车无法结算 |
| Cart 生产持久化 | InMemory adapters | `cart.module.ts:12-21`、`cart.memory.ts:12-16` | 多实例/重启不可靠 |
| Checkout → 真实支付 | 仅 mockPay，production 禁用 | `order.service.ts:49-55,381-430` | 无法收款 |
| 支付 → Ledger | 无业务账本 | `0006_orders_delivery.sql:9-10` 明确 NOT AUTHORIZED | 无法确认收入/分账/退款冲回 |
| 履约 → 服务交付 | 仅 CANDIDATE 信号 | `payment-state-machine.ts:118-124,393-443` | 数字服务无法完成 |
| 退款/争议 | 明确不实现 | `payment.ts:15-17`、`payment-state-machine.ts:502-508` | 售后无系统路径 |
| 结算/对账 | UI locked，DB 无表 | `merchant-shell.tsx:74`、`dashboard/page.tsx:191-192` | 商户资金能力不存在 |

## 4. 商业上线判定

```text
当前状态：不可作为首个正式商业化版本上线
原因：
1. 主链在 Quote/FeeLine、Cart→Checkout、Payment、Ledger、Refund、Settlement 多处断开；
2. 唯一闭环是 Mock 支付；
3. 本轮未运行任何测试，且多项真实 DB 集成测试历史 FAIL/NOT EXECUTED；
4. 页面级 E2E 完全缺失。
```

可以保留并继续复用的部分：

- 商户/店铺/商品源码与前端页面；
- Quote 应用层安全编排（token hash、幂等、金额快照校验）；
- Cart 领域规则与 CheckoutInput 只读构造；
- 数字商品交付权益与下载授权；
- 平台只读运营与商户启停；
- 支付状态机纯 reducer（仅作为未来 Provider 接入的确定性内核）。

不应继续投入的非必要工作（在核心链路接通前）：

- 复杂风控引擎与第三方制裁筛查 UI；
- 多币种 FX 与跨币种结算；
- 结算提现页面；
- 多规格/库存体系；
- 页面视觉精修和运营仪表盘扩展。
