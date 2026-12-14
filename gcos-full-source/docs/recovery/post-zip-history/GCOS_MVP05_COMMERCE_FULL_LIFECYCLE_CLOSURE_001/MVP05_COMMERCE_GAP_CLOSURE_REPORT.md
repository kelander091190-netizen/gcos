# MVP05 Commerce Gap Closure Report — GCOS-MVP05-COMMERCE-FULL-LIFECYCLE-CLOSURE-001

生成时间：2026-12-03
原则：仅修复真实运行态暴露的缺口，最多两轮集中修复；不重新设计 PAY-SM / PAY-EI / Buyer Checkout / Financial Ledger；不改冻结 SQL、不新增 Migration、不引入未批准费用/佣金/结算政策。

## 本轮集中修复（第 1 轮，生产源码）

### GAP-01 — QuoteService 读取不存在的 product.deleted_at（P0，已关闭）

- 现象：全链路 20/20 失败，Quote 阶段返回 `INTERNAL_ERROR`；`QUOTE_DIAGNOSTIC.js` 拦截原始错误为 `column "deleted_at" does not exist`。
- 根因：`quote.service.ts` 商品查询使用 `WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`，但 `product` 表实际字段为 `status` / `archived_at`，无 `deleted_at`。
- 修复：`apps/api/src/quote/quote.service.ts` 查询改为
  `WHERE id = $1 AND tenant_id = $2 AND status = 'active' AND archived_at IS NULL`。
- 证据：重新编译后 `QUOTE_DIAGNOSTIC.js` → `QUOTE_SERVICE_OK`；E01–E05 Quote 建单/快照场景转 PASS。

### GAP-02 — Quote INSERT 未显式写 created_at，违反 quote_ttl_chk（P0，已关闭）

- 现象：修复 GAP-01 后仍全部失败，原始错误 `new row for relation "quote" violates check constraint "quote_ttl_chk"`。
- 根因：`0013_quote_fee.sql` 约束为 `expires_at = created_at + interval '30 minutes'`；原 INSERT 未写 `created_at`，DB 默认 `now()` 与应用传入的 `expires_at=now+30min` 存在毫秒差，精确等式不成立。
- 修复：`quote.service.ts` INSERT 显式写入 `created_at, updated_at`，参数 `$16 = iso(now)`，`expires_at = iso(expiresAt)`（`expiresAt = now + QUOTE_TTL_MS`），确保同基准时间。
- 证据：重编译后 QUOTE_SERVICE_OK；E04 冻结有效期 PASS，E05 Quote 与商品快照一致 PASS。
- 冻结边界：未修改 `0013_quote_fee.sql`，未修改约束本身，仅修正调用方参数。

### GAP-03 — E2E harness CartService 构造参数错位（测试工具，已关闭）

- 现象：`this.quotes.findQuote is not a function`，20/20 失败。
- 根因：harness 构造 `new CartService(app, catalog, quotes, repository)` 多传 `app`；真实签名 `CartService(catalog, quotes, repository)`（`cart.service.ts:66`）。
- 修复：移除多余 `app` 参数。修复后 19/20 PASS。

### GAP-04 — E10 断言语义错配（测试断言，已关闭）

- 现象：`LEDGER_COUNTS_INVALID: events=1, observations=0, audits=1`，19/20。
- 根因：E10 断言 `observations >= 2`，把退款 posting 路径的 observation 语义套到支付捕获路径。生产接线 `payment-intake.module.ts` 的 settlement 注入 `FINANCIAL_ORDER_SETTLEMENT` → `OrderSettlementLedgerAdapter`，其 `markPaidOnce()` 同事务写 event+transition+idempotency+audit，不写 observation；`FinancialLedgerPostingService`（写 observation）为独立 token `FINANCIAL_LEDGER_POSTING`，未接入 PAY-EI settlement。
- 修复：E10 断言按真实生产语义改为 `events===1 && audits>=1 && observations===0`，并验证 `journals===0`；同时在 E18 增加 `observations >= 1` 断言，使 observation 链路在退款路径被真实验证而非推断。
- 证据：完整 E2E 20/20 PASS。
- 说明：此为 harness 断言修正，非生产源码行为变更；冻结 Financial Ledger 语义未改。

## 第 2 轮：无需生产源码修复

第 1 轮 4 项修复后，完整回归一次即 20/20 PASS，未触发第 2 轮生产修复。

## 明确不修复 / 需单独授权的边界（不属本轮缺口）

| 边界 | 状态 | 原因 |
|------|------|------|
| 退款 HTTP 申请/确认路由 | 未实现 | controllers 中无 refund 端点；E2E 直接驱动服务层，账务已验证但 HTTP 入口无代码 |
| 退款单业务状态表与累计状态持久化 | 未实现 | 需新增 Migration 0025 + 独立注册授权 |
| 退款确认 → entitlement revoke 联动 | 未实现 | `delivery_entitlement.status` 支持 `revoked`（0006），但无退款触发的撤销写入 |
| 0023 / 0024 在 V2 Migration Ledger 注册 | 未注册 | 0024 已在专用库真实运行态验证，但 V2 台账注册属独立授权；禁止擅自注册 |
| 冻结契约 DR-M1A2-002 | OPEN | 需创始人裁定，不得以本任务通过代替裁定 |
| 服务费/佣金/收入确认/结算政策 | 未引入 | 任务书禁止；v1 保持 zero-fee observation-only |

## 无引入项

- 未新增 Migration；未修改 0001–0024；未改生产库/历史 DOWN 库/模板库。
- 未改 PaymentIntake 冻结文件（`payment.ts` / `webhook.ts` / `amount.ts`）与 PAY-SM reducer。
- 未接入真实 Provider、真实资金、真实退款或 Payout。

## 缺口关闭结论

生产源码 P0 缺口 2 项已关闭（GAP-01/02），测试工具与断言缺口 2 项已关闭（GAP-03/04）；完整 20 场景回归 20/20 PASS。商业主链路无未关闭 P0 运行态缺口。上述"需单独授权边界"为范围外事项，不构成 MVP-05 商业闭环服务层验证失败，但阻止商业发布状态变更。
