# 04_CURRENCY_CONTRACT_REPORT.md

- 任务：`GCOS-PHASE-E-INTEGRATION-REGRESSION-AND-DELIVERY-001`
- 基线 HEAD：`b3de84451e2d5c69f6b665894684191bfc887bcf`
- 范围：`packages/shared/src/money.ts`（唯一共享合同）、`apps/api` 公开视图金额字段、`apps/web` 全部金额展示/提交点

---

## 1. 合同位置与"唯一实现"原则

| 层 | 实现 | 说明 |
|---|---|---|
| 共享合同（唯一规则源） | `packages/shared/src/money.ts`（SHA-256 前 16：`af09cd61321775e1`） | 被 `@gcos/shared` 导出；API 与 Web 均直接 import 同一实现，不再各自维护货币规则 |
| 共享测试 | `packages/shared/src/money.test.ts`（`780da6e3b892be69`） | 26 个用例（原 20 + ISO 扩展 6） |
| API 视图派生 | `apps/api/src/common/money-view.ts`（`d7a48b17b42d32c8`） | `moneyViewFields()` → `currency_exponent` / `display_amount` / `amount_status` |
| Web 展示 | `apps/web/src/lib/utils.ts`、`apps/web/src/lib/w3/render.tsx`（`formatMoney` 委托 `presentMoney`） | 不再有第二套货币格式/小数位实现 |

原有导出 `Money`、`isSafeMinor`、`assertMoney`、`addMinor` 保持不变；新增导出签名在前后端一致。

## 2. ISO-4217 显式小数位表

- `ISO_4217_EXPONENTS`：**164 条**现行活跃 ISO-4217 货币代码（显式冻结表，不依赖 ICU 推断小数位）。
  - 0 位（17）：BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX UYI VND VUV XAF XOF XPF
  - 3 位（7）：BHD IQD JOD KWD LYD OMR TND
  - 4 位（2）：CLF UYW
  - 2 位（138）：USD EUR GBP CNY SGD HKD AUD CAD CHF TWD THB MYR NZD INR IDR PHP AED SAR QAR ILS TRY RUB UAH PLN CZK HUF RON BGN SEK NOK DKK ZAR NGN KES EGP MAD BRL MXN ARS COP PEN 等全部现行 2 位活跃代码
  - 明确不列入：已撤销代码（HRK CUC SLL ZWL VEF MRO STD BYR LTL LVL EEK SKK CYP MTL SIT 等）、无最小单位的基金/贵金属/测试码（XAU XAG XPT XPD XBA-XBD XDR XSU XUA XTS XXX）、被取代的 ANG（由 XCG 取代，XCG 已列入）。
- 契约：任何不在表内的大写 3 字母代码（如 `ABC`、`XYZ`）一律 `CURRENCY_UNSUPPORTED`，不猜测、不回落默认币种。

## 3. 导出能力与语义

### 3.1 `currencyExponent(currency): number | null`
仅接受 `^[A-Z]{3}$` 且在显式表内的代码，否则 `null`。

### 3.2 `presentMoney(amountMinor, currency): MoneyPresentation`

```ts
interface MoneyPresentation {
  amountMinor: number | null;
  currency: string | null;
  currencyExponent: number | null;
  displayAmount: string | null;
  valid: boolean;
  issue: MoneyIssue | null;
}
type MoneyIssue =
  | 'AMOUNT_MISSING' | 'AMOUNT_NOT_INTEGER' | 'AMOUNT_NEGATIVE' | 'AMOUNT_UNSAFE'
  | 'CURRENCY_MISSING' | 'CURRENCY_INVALID' | 'CURRENCY_UNSUPPORTED';
```

- 校验顺序固定：`CURRENCY_MISSING → CURRENCY_INVALID → CURRENCY_UNSUPPORTED → AMOUNT_MISSING → AMOUNT_NOT_INTEGER → AMOUNT_NEGATIVE → AMOUNT_UNSAFE`。
- 展示金额构造：纯 `BigInt`/字符串切片（**无浮点除法、无 `amountMinor / 10 ** exp`**）；整数部分用 `Intl.NumberFormat('en-US').format(BigInt(intPart))` 分组；小数部分按 exponent 精确截取；符号由 `Intl.NumberFormat('en-US', {style:'currency', currency}).formatToParts(0)` 取 `currency` 部分：
  - 符号为纯字母代码（如 KWD、THB、SGD）→ `symbol + '\u00a0' + number`；否则 `symbol + number`。
- 实测样例（backend-lead node 实测 + shared 测试断言）：

| 输入 | displayAmount | exponent | valid |
|---|---|---|---|
| 29900 USD | `$299.00` | 2 | true |
| 29900 EUR | `€299.00` | 2 | true |
| 299 JPY | `¥299` | 0 | true |
| 1234 KWD | `KWD\u00a01.234` | 3 | true |
| 29900 TWD | `NT$299.00` | 2 | true |
| 29900 THB | `THB\u00a0299.00` | 2 | true |
| 29900 NZD | `NZ$299.00` | 2 | true |
| 100 ABC / XYZ | null | null | false（`CURRENCY_UNSUPPORTED`） |
| null USD / -1 USD / 1.5 USD / 9007199254740993 USD | null | 2 | false（`AMOUNT_MISSING` / `AMOUNT_NEGATIVE` / `AMOUNT_NOT_INTEGER` / `AMOUNT_UNSAFE`） |

- 非法输入不抛错、不转成 0、不回落默认币种（异常兜底 `CURRENCY_UNSUPPORTED`, displayAmount=null）。

### 3.3 `minorToDecimalString(amountMinor, currency): string | null`
返回无分组无符号十进制字符串（`'299.00'` / `'299'` / `'1.234'`），用于商品编辑表单初始值；非法返回 null。

### 3.4 `decimalStringToMinor(decimal, currency)`
纯字符串/BigInt 解析：`EMPTY` / `INVALID_FORMAT`（不接受负号、千分位、科学计数法） / `INVALID_CURRENCY` / `TOO_MANY_DECIMALS`（小数位 > 币种 exponent） / `OVERFLOW`（> `Number.MAX_SAFE_INTEGER`）。成功返回 `{ok:true, amountMinor, currency, currencyExponent}`。用于商品表单提交前换算，按币种精度（JPY 0 位、USD/EUR 2 位、KWD 3 位）精确生成整数最小单位。

## 4. 后端权威金额字段（三处视图）

| 文件 | 视图/方法 | 新增字段 |
|---|---|---|
| `apps/api/src/order/order.dto.ts` + `order.service.ts` | `PublicProductView`（`GET /public/stores/:slug/products`、`GET /public/stores/:slug/products/:id`），映射抽为 `toPublicProductView` 共用 | `currency_exponent`、`display_amount`、`amount_status` |
| `apps/api/src/website/public-website.dto.ts` + `public-website.service.ts` | 公开网站 `products[]` | 同上 |
| `apps/api/src/product/product.dto.ts` + `product.service.ts`（`toView`） | 商户 `ProductView`（列表/详情/创建/更新/状态变更） | 同上 |

- 字段始终出现：金额不可用时 `display_amount=null`、`amount_status` 为对应 `MoneyIssue`；绝不为 0、不默认 USD。
- 现有字段 `amount_minor` / `pricing_currency` 保持兼容（遵循项目既有 snake_case 规范；`pricing_currency` 即合同中的 currency）。
- `apps/api/src/common/money-view.test.ts` 3/3 PASS（USD/JPY/KWD + 非法值 + 键集合）。

## 5. 前端消费点（全部改用共享合同或服务端权威字段）

- `lib/w3/render.tsx` 的 `formatMoney` 委托 `presentMoney`，保持既有断言（`$299.00`、`¥299`、`null`/`usd` → `undefined`），不再保留旧 ICU 推断实现。
- `lib/utils.ts` 的 `formatMoney` 改为 minor 入参 + `presentMoney`；非法输入显示"金额未提供"。
- `(buyer)/s/[slug]/page.tsx`、`(buyer)/s/[slug]/products/[id]/page.tsx`：优先用服务端 `display_amount`（`amount_status==='OK'`），否则用同一 `presentMoney` 计算（前后端一致）；无效显示"价格未提供"。
- 商品编辑页初始价：`minorToDecimalString(p.amount_minor, p.pricing_currency)`；表单提交：`decimalStringToMinor(price, currency)` → `amountMinor`。
- 清除固定 `/100`：`(buyer)/cart/[cartId]`、`(buyer)/order/[orderNo]`、`(buyer)/orders`、`(buyer)/refunds`、`dashboard/orders`、`dashboard`、`dashboard/products`、`dashboard/products/[id]/edit`、`(buyer)/s/[slug]` 等 17 个文件全部改为 minor 直传 `presentMoney`。全仓 grep 后仅剩 Canvas 布局比例数学与旧测试标题字符串中的 `/ 100`（非货币用途）。

## 6. 前后端一致性证明

1. 同一模块：Web 与 API 均 `import { presentMoney, ... } from '@gcos/shared'`（Web 依赖 `"@gcos/shared": "workspace:*"`，解析至同一 `packages/shared/dist`）。
2. `apps/web/src/__tests__/phaseE-currency-and-trust.test.ts` 对 USD/EUR/JPY/KWD/非法/missing/负值/超安全整数断言与 API `money-view.test.ts`、`packages/shared/src/money.test.ts` 完全一致。
3. API 集成链路（见 `08_API_REGRESSION_REPORT.md` 与 `evidence/ev_chains_result.json`）实际返回 USD `$299.00`、JPY `¥299`、KWD `KWD\u00a01.234`，Web 页面直接展示该 `display_amount`。

## 7. 未采纳/边界

- 商品写入侧 `assertMoney` 继续沿用既有 `^[A-Z]{3}$` 校验（未放宽、未收紧），展示/提交侧对非 ISO 代码一律 fail-closed（`CURRENCY_UNSUPPORTED` / `INVALID_CURRENCY`）。已通过扩充为完整现行 ISO-4217 活跃表消除了真实币种（如 TWD/THB/NZD）被误判为不支持的问题。
- 未对任何既有冻结语义（支付状态机、费用规则、金额结算）做改动；本报告仅涉及展示/解析合同与最小单位往返换算。
