# MVP05 Commerce Lifecycle Baseline — GCOS-MVP05-COMMERCE-FULL-LIFECYCLE-CLOSURE-001

生成时间：2026-12-03
证据模式：真实编译后生产服务 + 真实 PostgreSQL 16（库 `gcos_fl_pg16_rt_001`，容器 `gcos-mvp05-s2-pg16-test`，`127.0.0.1:55432`）
构建目录：`I:/.gcos_api_nest_build_commerce_full`
E2E 结果：`COMMERCE_FULL_LIFECYCLE_RESULTS.json` — 20/20 PASS

## 状态枚举

严格使用任务书五态：`IMPLEMENTED + RUNTIME VERIFIED` / `IMPLEMENTED + SOURCE VERIFIED` / `PARTIALLY IMPLEMENTED` / `NOT IMPLEMENTED` / `BLOCKED`。

"RUNTIME VERIFIED" 指本轮 E01–E20 真实 PG16 编译服务链路直接验证；"SOURCE VERIFIED" 指源码/既有测试存在但本轮 E2E 未直接驱动；不从旧报告推断，不重复审查已关闭模块。

## 12 条业务链路基线

| # | 业务链路 | 状态 | 实际代码位置 | 本轮/既有证据 |
|---|---------|------|------------|--------------|
| 1 | 商户创建和管理商品 | IMPLEMENTED + RUNTIME VERIFIED | `apps/api/src/store/store.service.ts:69` create；`apps/api/src/product/product.service.ts:108` create / `:78` list | E01 建店+建品 PASS，E02 列表 PASS |
| 2 | 商品价格、币种和可售状态 | IMPLEMENTED + RUNTIME VERIFIED | `apps/api/src/product/product.service.ts:108`；`quote.service.ts:129` Quote 快照冻结 `product_amount_minor` / `pricing_currency` / `transaction_currency`；DB `product.status` + `archived_at` | E04 金额 12345/USD 冻结、E05 Quote 与商品快照一致 PASS |
| 3 | 买家浏览商品 | IMPLEMENTED + RUNTIME VERIFIED | `apps/api/src/order/order.service.ts:124` listPublicProducts；`website/public-website.controller.ts` | E02 slug 公开浏览返回 1 件数字商品 PASS |
| 4 | 单商户购物车 | IMPLEMENTED + RUNTIME VERIFIED | `apps/api/src/cart/cart.service.ts:107` create / `:227` checkoutInput；`cart/cart.postgres.ts` PostgresCartCatalog/Quotes/Repository | E03 由 Quote 建购物车、version=1、subtotal=12345 PASS |
| 5 | Quote 创建、冻结金额和有效期 | IMPLEMENTED + RUNTIME VERIFIED | `apps/api/src/quote/quote.service.ts:129` createQuote；DB 约束 `quote_ttl_chk`（`0013_quote_fee.sql`，expires_at = created_at + 30min） | E04/E05 PASS；本轮修复 deleted_at 字段与 created_at 显式写入（见 GAP 报告） |
| 6 | Buyer / Guest Checkout | IMPLEMENTED + RUNTIME VERIFIED | `apps/api/src/buyer/buyer-checkout.service.ts:144` checkout | E06 建单 pending_payment PASS；E07 幂等回放同 orderId PASS |
| 7 | Mock Payment 成功/失败/重复/UNKNOWN | IMPLEMENTED + RUNTIME VERIFIED | `apps/api/src/payment-intake/payment-intake.service.ts:54` ingest；冻结 `packages/contracts/src/payment-state-machine.ts`；`postgres-payment-intake.store.ts` | E08 成功 APPLIED/FULFILLED；E14 重复 DUPLICATE_NOOP/NOT_ATTEMPTED；E15 失败不履约；E16 UNKNOWN→EVIDENCE_MISMATCH_QUARANTINE 不履约，均 PASS |
| 8 | 订单创建和状态管理 | IMPLEMENTED + RUNTIME VERIFIED | `apps/api/src/order/order.service.ts:222` createOrder；`ClientSettlementTransaction.casOrderToPaid`（`order-settlement-ledger.adapter.ts:268`）同事务 CAS | E06 pending_payment→E09 paid，E20 不一致状态 fail-closed PASS |
| 9 | 数字商品交付 | IMPLEMENTED + RUNTIME VERIFIED | `order-settlement-ledger.adapter.ts:293` ensureEntitlement / `:316` advanceBridge；`order.service.ts:511` getBuyerDownload；`0006_orders_delivery.sql` delivery_entitlement | E09 entitlement=1/bridge=1；E12 900s presigned URL；E13 实际 GET 返回 46 字节且 SHA256 一致 PASS |
| 10 | 退款申请、退款确认和财务冲回 | PARTIALLY IMPLEMENTED | `financial-ledger/services/financial-ledger-posting.service.ts:137` postRefundSucceeded；`domain/refund-policy.ts`；`services/refund-reversal.service.ts`；无退款 controller/路由；无退款单状态表；无退款→entitlement revoke 联动 | E18 未确认退款 OBSERVED_ONLY + 0 Journal + 1 observation；E19 确认退款平衡冲回 journal（debit=credit=90）+ 上限 REVERSAL_LIMIT_EXCEEDED PASS。服务层与账务闭环 RUNTIME VERIFIED；HTTP 申请/确认入口与权限撤销联动 SOURCE VERIFIED 为缺失，需新增 Migration 0025 + 冻结契约 DR-M1A2-002 裁定，非本任务授权 |
| 11 | Financial Event、Journal、Observation | IMPLEMENTED + RUNTIME VERIFIED | `financial-ledger/adapters/order-settlement-ledger.adapter.ts:232` recordFinancialEvent；`0024_financial_ledger.sql`；`postgres-ledger.store.ts` recordObservation | E10 支付捕获 event=1 / audit=1 / journal=0，v1 零费用 observation-only；E18 observation=1；E19 journal 平衡 PASS（detail 见 E2E 报告） |
| 12 | 商户订单管理和买家订单查询 | IMPLEMENTED + RUNTIME VERIFIED | `apps/api/src/order/order.controller.ts:21/39/49/60` 商户列表/分页/详情（派生 server session tenant）；`order.service.ts:466` getBuyerOrder / `:608` listMerchantOrders / `:667` getMerchantOrder | E11 买家按 orderNo+accessToken 查询 status=paid、can_download=true；E17 跨租户订单查询被拒绝 PASS；商户列表源码与既有测试覆盖 |

## 基线结论

- 12 条链路中 11 条 `IMPLEMENTED + RUNTIME VERIFIED`，1 条（退款申请/确认与权限联动）`PARTIALLY IMPLEMENTED`。
- 无 `NOT IMPLEMENTED`、无 `BLOCKED` 的商业主链路。
- 已关闭模块（Buyer Checkout、PAY-SM/PAY-EI、Financial Ledger）未重复开发或重新设计；本轮仅修复 Quote 读取/写入两个真实运行态字段缺陷并修正 E2E 断言语义。
- 退款 HTTP 入口、退款单状态表、退款→entitlement revoke 联动、0023/0024 在 V2 Migration Ledger 的注册，均需单独授权与创始人裁定，列为未关闭边界而非本轮缺口。
