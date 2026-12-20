# R1.3.3.3 — 商业业务回归

## 1. 范围（任务书第十节 Commerce / Existing Business）

本轮不重新开发配额、订单、支付、退款、财务实现，只验证身份边界改动（fail-closed）
未破坏真实商业调用。

## 2. Quota（reserve/confirm/release/expire）

- R1.3.3.1 的 `merchant-quota.integration.test.ts`（15 项）、`quota-expiry-worker`
  （5 项）、`quota-expiry-worker-regression`（10 项）覆盖确认/释放幂等、过期、并发。
- R1.3.1 保护性回归 84/84（`protection_regression_84.log`）含失败补偿路径
  （`RESERVATION_NOT_FOUND`）。
- 本轮 fail-closed 修复在 `ops/persistence/`，不触及配额路径。

## 3. 文件上传 / 媒体发布前置拦截

- `phase38-r1-3-media-worker-e2e.integration.test.ts`（16 项）覆盖 FAILED 释放、
  manual FAILED 释放、成功确认等。
- 文件计量与配额拦截见 R1.3.1/R1.3.2 已通过测试（本轮 API 全量回归覆盖）。

## 4. 真实业务模块

Order / Payment / Refund / Dispute / Finance 的既有实现保持不变；
`api_full_test_r1_3_3_3.log` 中相关测试（`order/qa-evidence-*`、
`payment-intake/*`、`financial-ledger/*`、`ops/qa-evidence-*`）在容器就绪后通过。

## 5. Mock 与真实 PG16 分开统计

- 真实 PG16 集成测试：Buyer 14/14、Tenant 24/24、SEC 25/25、NestJS 8/8+5/5。
- Mock/内存测试：见各 `.test.ts`（非 integration），不与 PG16 混算。
- SKIP 单独统计，不计入 PASS。

## 6. Gate

**COMMERCE_REGRESSION_GATE = PASS**（身份改动未破坏商业业务；完整 API 回归见 10）
