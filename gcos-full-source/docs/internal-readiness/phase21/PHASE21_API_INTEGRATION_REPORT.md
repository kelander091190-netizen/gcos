# Phase 21 API 集成报告

## 执行命令

```bash
cd apps/api && ./node_modules/.bin/vitest run \
  src/buyer/buyer-http-wiring.test.ts \
  src/buyer/buyer-scoped-cart.test.ts \
  src/buyer/phase20-buyer-services.test.ts \
  src/buyer/buyer-cart-orchestration.test.ts \
  src/website/public-website.controller.test.ts \
  src/website/public-website.service.test.ts \
  src/order/public-catalog-category-filter.test.ts \
  src/order/order.service.test.ts \
  src/refund/tests/refund-controller.test.ts \
  src/phase20-http-contracts.test.ts \
  src/phase20-persistence.test.ts \
  src/common/security-wiring.test.ts
```

结果：10 files passed、2 files skipped；60 tests passed、47 skipped、0 failed。日志：`runtime/P21_API_INTEGRATION.log`。

## 真实 HTTP 探测

- `GET /api/v1/public/stores/gcos-demo-store` → 200。
- `GET /api/v1/public/stores/gcos-demo-store/products` → 200，返回已发布商品。
- `GET /api/v1/public/websites/p15-digital-store` → 200，含 `store_slug`。
- `POST /api/v1/buyer/session` → 200。
- `POST /api/v1/buyer/carts/prepare` → 200，cartId 签发。
- `GET /api/v1/buyer/carts/recover` → 同会话 1 候选；其他买家 0 候选。
- `POST /api/v1/buyer/carts/recover/:cartId/claim` → 200；重复 claim 200。
- `POST /api/v1/buyer/orders/{orderNo}/refund-requests` → 500 INTERNAL_ERROR（0043 缺失，BLOCKED）。
- `GET /api/v1/buyer/orders/{orderNo}/fulfillment` → 500 INTERNAL_ERROR（0043 缺失，BLOCKED）。

## 证据口径

- `buyer-http-wiring.test.ts` 是真实 Nest HTTP + 真实 Guard 链，但无 DB/Redis，属于 HTTP 安全接线证据，不是真实 PG 运行态证据。
- `phase20-persistence.test.ts` 和 Adapter 测试使用 Fake Pool，证明 SQL 与 `set_config` 调用顺序，不证明真实 PostgreSQL 持久化。
- B-02/B-03 的真实 PG16 验证因 0043 未执行而 BLOCKED。
