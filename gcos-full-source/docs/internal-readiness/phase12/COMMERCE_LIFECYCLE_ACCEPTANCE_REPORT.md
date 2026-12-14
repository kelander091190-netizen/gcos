# GCOS Phase 12 · 核心商业闭环验收报告

## 1. 判定

`COMMERCE_LIFECYCLE: PASS_WITH_GAPS`

## 2. 已验证链路

```text
商户入驻 API → 店铺 → 商品/分类策略 → 公开店铺与商品详情
→ 购物车/报价 → Checkout → 订单 → Mock 支付状态
→ 数字商品交付预签名 → 退款申请/退款状态 → Ledger 观察 → 平台审计
```

- 商户入驻、店铺、商品由既有 `/merchant/onboarding/*`、`/store`、`/products` 支撑，能力闸默认 DENY。
- 公开商品目录在 tenant/store RLS 与 category fail-closed JOIN 之上新增 `q`/`category` 参数化过滤。
- Checkout 与订单沿用冻结语义；Mock 支付仅在 development + `MOCK_PAYMENT_ENABLED=true` 可用，页面明示 Mock。
- 数字商品下载由私有对象存储限时预签名，需订单访问凭证。
- 退款申请入口已接 PAY-008 既有端点，带 BuyerSession CSRF 与幂等键；退款业务状态机、Ledger 与权限位未改。
- 平台侧 Ledger、对账、审计、Outbox 仍为只读观察。

## 3. 不可宣称事项

- Mock 支付成功不等于真实 Provider 资金确认。
- 退款 `REQUESTED/APPROVED` 不等于真实资金退回。
- GCOS 不持有商户本金、不建钱包、不自行二次清算。
- Provider 能力十项仍为 `PENDING_PROVIDER_CONFIRMATION`，Payout/分账/结算执行均未启用。

## 4. 缺口

- 数字服务履约时间线尚无独立买家视图。
- 完整浏览器 E2E 自动化未覆盖所有售后分支。
- 平台经营报表与结算中心七状态未形成统一视图。

## 5. 证据

- `runtime/P12_API_FILTER_TEST.log`
- `runtime/P12_WEB_ORDER_API_TEST.log`
- `runtime/P12_TEST.log`
- `runtime/P12_SECURITY_REGRESSION.evidence.json`
- Phase 4/10/11 既有 PG16 与退款证据索引
