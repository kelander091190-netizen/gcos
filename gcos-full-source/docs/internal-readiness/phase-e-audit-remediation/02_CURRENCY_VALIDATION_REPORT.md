# 02 P1 整改：统一后端 ISO-4217 币种合法性校验

- 任务：`GCOS-PHASE-E-AUDIT-REMEDIATION-AND-CLOSURE` §二
- 实施：backend-lead；审阅：team-lead；独立验证：qa-lead（见 `05` 与 `evidence/`）
- 整改前快照：`E:\GCOS_PRE_REMEDIATION_SNAPSHOT_20261215`（882 文件 SHA-256 清单）

## 1. 问题与结论

整改前：共享货币合同的 `assertMoney()`、商品创建/更新 DTO 的 `pricingCurrency`、退款 `MoneyDto.currency`、费用模拟 DTO 的 `currency` 都只做 `/^[A-Z]{3}$/` 判断；而展示/换算合同 `presentMoney()` 用显式 `ISO_4217_EXPONENTS` 表做 fail-closed。因此 `ABC`、`XXX`、`BTC` 这类「三位大写字母但不受支持」的代码能通过 API 参数校验与写入前检查（此前 DB 门控测试用 `TWD` 时曾暴露 `amount_status=CURRENCY_UNSUPPORTED`，已在上轮以 164 条现行表消除；本轮补齐写侧同表校验）。

整改后：**唯一事实来源**为 `@gcos/shared` 的 `isSupportedCurrency()`（`^[A-Z]{3}$` 且为冻结表 `ISO_4217_EXPONENTS` 的自有属性）。商品创建/更新 DTO、商品服务写前检查、退款 DTO、费用模拟 DTO 全部改用同一判断；只写三位大写字母不再被视为合法币种。

## 2. 共享合同改动（`packages/shared/src/money.ts`，435 → 444 行）

```diff
 export function assertMoney(m: Money): void {
   if (!isSafeMinor(m.amount_minor)) {
     throw new Error('amount_minor must be a safe integer (minor units, no float)');
   }
-  if (!CURRENCY_RE.test(m.currency)) {
-    throw new Error('currency must be a 3-letter uppercase ISO code');
+  if (!isSupportedCurrency(m.currency)) {
+    throw new Error('currency must be a supported ISO-4217 currency code');
   }
 }

+/**
+ * True only for a `^[A-Z]{3}$` string that is EXPLICITLY listed in the
+ * ISO-4217 table. Own-property lookup only — the prototype chain is never
+ * consulted (e.g. 'toString', '__proto__' or 'constructor' are not currencies).
+ */
+export function isSupportedCurrency(currency: unknown): currency is string {
+  return (
+    typeof currency === 'string' &&
+    CURRENCY_RE.test(currency) &&
+    Object.prototype.hasOwnProperty.call(ISO_4217_EXPONENTS, currency)
+  );
+}

 export function currencyExponent(currency: unknown): number | null {
-  if (typeof currency !== 'string') return null;
-  if (!CURRENCY_RE.test(currency)) return null;
-  const exponent = Object.prototype.hasOwnProperty.call(ISO_4217_EXPONENTS, currency)
-    ? ISO_4217_EXPONENTS[currency]
-    : undefined;
-  return typeof exponent === 'number' ? exponent : null;
+  if (!isSupportedCurrency(currency)) return null;
+  return ISO_4217_EXPONENTS[currency] ?? null;
 }
```

- `ISO_4217_EXPONENTS` 未改：**164 条**现行活跃代码（0 位 17 / 2 位 138 / 3 位 7 / 4 位 2；`Object.freeze`）；`TWD/NZD/THB/INR/AED/SEK/BRL/ZAR` 等在表内，`BTC/ETH/XXX/XTS/XAU/XDR` 与已废止代码不在表内。
- `presentMoney` / `minorToDecimalString` / `decimalStringToMinor` 的校验顺序、BigInt/字符串切片实现、金额字符串格式与 `amountMinor` 合同**未改**。
- `currencyExponent` 对合法/非法输入的行为不变（表内返回位数，表外/格式非法返回 null），只是内部复用同一判断。

## 3. 新增可复用 DTO 校验器

`apps/api/src/common/validators/is-supported-currency.validator.ts`（新，33 行）：

- `IsSupportedCurrency(validationOptions?)`：基于 `class-validator` 的 `registerDecorator`，`validate(value)` 直接调用 `@gcos/shared` 的 `isSupportedCurrency(value)`（非字符串一律 false），默认消息 `${property} must be a supported ISO-4217 currency code`，支持 `options.message` 覆盖。
- 写侧（DTO）与读侧（展示合同）由此共用同一函数，不可能漂移。

## 4. 客户端可写币种入口：整改前后对照

清点方法：`grep -rn "currency" apps/api/src --include="*.dto.ts" --include="*.controller.ts"` + `grep -rn "A-Z\]\{3}" apps/api/src --include="*.ts"` + `grep -rn "INSERT INTO product" apps/api/src`，并逐一判断是否「客户端输入可决定写入的币种」。

| 入口 | 位置 | 整改前 | 整改后 | 结论 |
|---|---|---|---|---|
| 共享合同 `assertMoney` | `packages/shared/src/money.ts:25` | 仅 `^[A-Z]{3}$` | `isSupportedCurrency` | 已修 |
| 商品创建 DTO `pricingCurrency` | `apps/api/src/product/product.dto.ts:61-63` | `@IsString()+@Matches(/^[A-Z]{3}$/)` | `@IsString()+@IsSupportedCurrency()` | 已修 |
| 商品更新 DTO `pricingCurrency` | `apps/api/src/product/product.dto.ts:97-102` | `@IsOptional()+@IsString()+@Matches(...)`（显式 `null` 会被当"保持旧值"） | `@ValidateIf(v!==undefined)+@IsString()+@IsSupportedCurrency()`（`null` 被拒，缺省仍合法） | 已修并收紧 |
| 商品服务写前检查 `assertMoney` | `apps/api/src/product/product.service.ts:41-61`；调用点 `create` :123、`update` :196、`assertPublishable` :233 | `CURRENCY_RE.test`，消息 `pricingCurrency must be 3 uppercase letters` | `isSupportedCurrency`，消息 `pricingCurrency must be a supported ISO-4217 currency code`（code 仍 `PRODUCT_INVALID_MONEY`） | 已修（服务层兜底，绕过 DTO 直调 service 也拒绝） |
| 退款申请 `MoneyDto.currency`（`POST` 退款，PAY-008 形状 `{reason, amount:{amount_minor,currency}}` 不变） | `apps/api/src/refund/refund.dto.ts:21-23` | `@Matches(/^[A-Z]{3}$/)` | `@IsString()+@IsSupportedCurrency({message:'currency must be a supported ISO-4217 currency code'})` | 已修（仅收紧非法输入拒绝，合法路径与形状不变） |
| 费用模拟 `SimulateFeeDto.currency`（`POST /merchant/fees/simulate`，内部试算不落账） | `apps/api/src/unified/fee-simulation.controller.ts:24-25` | `@IsString()+@Matches(/^[A-Z]{3}$/)` | `@IsString()+@IsSupportedCurrency()` | 已修（与领域层 `simulateFee` 的拒绝方向一致：小写仍拒） |
| 报表查询过滤 `reporting.dto.currency` | `apps/api/src/reporting/reporting.dto.ts:63` | `@IsIn(['USD','CNY','EUR'])` | 未动 | 已是显式白名单（比表更严），且为查询过滤非写入币种 |

### 4.1 商品「创建 / 编辑 / 复制 / 导入」路径核对

- 路由清单（`apps/api/src/product/product.controller.ts`）：`GET /products`、`GET /products/:id`、`POST /products`、`PATCH /products/:id`、`PATCH /products/:id/status`、`DELETE /products/:id`。**不存在商品复制（duplicate/copy）或导入（import）端点**；全仓 `INSERT INTO product` 的生产代码仅 `product.service.ts:145` 一处（`create`），`UPDATE product ... pricing_currency` 仅 `product.service.ts:196` 一处（`update`）。`cart.postgres.integration.harness.ts:328` 的 `INSERT INTO product` 为测试夹具。
- 因此商品域写币种的路径 = `create`（DTO + service）与 `update`（DTO + service）；`status` 变更不写币种但 `assertPublishable` 会以同一 `assertMoney` 复核行内金额/币种。两条写入路径均被 DTO 层与服务层双重校验，并有对应测试（§5）。
- 状态机：`create` 直接 `active` 受 `assertPublishable` 发布闸门约束（P25-FIX-01 既有），本轮未改。

### 4.2 仍保留 `/^[A-Z]{3}$/` 的位置及不改理由（已逐一核对）

以下位置校验的是**服务端派生/DB 行内值**，不是客户端可写字段；本轮未改，以免触碰已冻结的资金/退款/结算语义：

| 位置 | 用途 | 不改理由 |
|---|---|---|
| `cart/cart.domain.ts:43` | 购物车快照/商品行金额校验 | 值来自 DB 商品行/Quote 快照（服务端派生） |
| `order/order.service.ts:35`、`buyer/buyer-order.service.ts:13,112` | 下单时商品行币种/金额校验 | 服务端从商品行读取后校验，不接收客户端新币种 |
| `order-binding/order-binding.domain.ts:91` | 订单绑定领域校验 | 服务端绑定输入 |
| `quote/quote-request-hash-v2.ts:24` | 报价请求哈希规范化 | 哈希输入来自服务端商品行 |
| `financial-ledger/domain/money.ts:19` | 账本领域值对象 | 账本内部值；且本轮不改账本语义 |
| `fees/fee-policy.ts:23`、`unified/fee-simulation.ts:53` | 费率策略/试算领域校验 | 策略版本化输入；DTO 入口已收紧 |
| `providers/adapters/mock-sandbox.adapter.ts:122,170` | Mock Provider 入参校验 | Provider 适配层边界，输入由上游服务端构造 |
| `refund/refund.service.ts:652` | 退款绑定币种复核 | 退款服务要求与原订单币种一致（冻结语义），非法币种在 DTO 已拒 |
| `unified/reconciliation.ts:131` | 对账双侧币种格式检查 | 只读对账比较，不写币种 |

说明：上表中若未来有新的客户端输入路径复用这些函数，应改用 `isSupportedCurrency`；本轮在 `05` 的静态回归中已重新 grep 确认 `*.dto.ts` 中客户端可写 currency 已无 `/^[A-Z]{3}$/` 残留（`reporting.dto` 为 `@IsIn` 白名单）。

## 5. 测试覆盖

### 5.1 `packages/shared/src/money.test.ts`（26 → 31 用例；文件 299 → 375 行）

新增：
- `isSupportedCurrency` 正例：`USD EUR JPY KWD CNY TWD THB NZD INR AED SEK BRL ZAR` 等 → true；
- `isSupportedCurrency` 反例：`ABC`、`XXX`、`XTS`、`BTC`、`usd`、`US`、`''`、`null`、`undefined`、`123`、`USDD` → false；
- `assertMoney({amount_minor:100,currency:'ABC'})` 与 `BTC` 抛错；`addMinor` 使用 `ABC` 抛错；
- 扩展币种往返：`minorToDecimalString` / `decimalStringToMinor` 对 TWD/NZD/THB 等 2 位币种往返一致；`BTC` 为 `CURRENCY_UNSUPPORTED`。

### 5.2 `apps/api/src/product/product-currency.dto.test.ts`（新，209 行，11 用例，非 DB、默认运行）

class-validator `validate` + `plainToInstance` 走与 HTTP `ValidationPipe` 相同的装饰器约束：

| 用例 | Create 路径 | Update 路径 |
|---|---|---|
| `USD`/`EUR` 合法（2 位） | ✔ 通过 | ✔ 通过 |
| `JPY` 合法（精度 0） | ✔ 通过 | ✔ 通过 |
| `KWD` 合法（精度 3） | ✔ 通过 | ✔ 通过 |
| `ABC` 拒绝，消息含 `supported ISO-4217` | ✔ 拒绝 | ✔ 拒绝 |
| `XXX` 拒绝（三位字母但不在共享表） | ✔ 拒绝 | ✔ 拒绝 |
| `BTC` 拒绝 | ✔ 拒绝 | ✔ 拒绝 |
| 小写 `usd`、空串 `''`、`null`、数字 `123` 拒绝 | ✔ | ✔（`null` 经 `@ValidateIf` 被拒） |
| 缺失 `pricingCurrency` | ✔ 拒绝 | 仅 `{amountMinor:100}` 时合法（保持旧值） |
| 绕过 DTO 直调 `ProductService.create(... 'ABC')` | ✔ 抛 `BadRequestException`，消息含 `PRODUCT_INVALID_MONEY`（`assertMoney` 在取 DB 连接前执行） | — |
| `ProductService.update(... 'ABC')`（fake pool） | — | ✔ 400 `PRODUCT_INVALID_MONEY` 且未执行 `UPDATE`、已 `ROLLBACK` + `release` |
| 退款 `MoneyDto.currency`：`ABC` 拒绝 / `USD` 通过 | — | ✔（同文件内） |

### 5.3 `apps/api/src/product/product.service.test.ts`（DB 门控 `RUN_DB_TESTS=1`，真 PG16/gcos_app/RLS；204 → 277 行，7 用例，其中新增 1 个 P1 综合用例）

新增 `P1: rejects non-ISO currencies on create/update and keeps the stored money intact`（:132-204）：
- create `pricingCurrency:'ABC'` 与 `'XXX'` 各自拒绝，`status 400`，消息含 `PRODUCT_INVALID_MONEY`；
- create `USD 1999` → `currency_exponent 2`、`display_amount '$19.99'`、`amount_status 'OK'`；
- update 该商品为 `pricingCurrency:'ABC'` → 400 `PRODUCT_INVALID_MONEY`；随后 `get` 读回仍为 `pricing_currency 'USD'`、`amount_minor 1999`、`display_amount '$19.99'`（无部分写入）；
- create `JPY 500` → `currency_exponent 0`、`display_amount '¥500'`、`amount_status 'OK'`；
- create `KWD 1234` → `currency_exponent 3`、`display_amount 'KWD\u00a01.234'`、`amount_status 'OK'`；
- update 该 USD 商品为 `pricingCurrency:'JPY', amountMinor:500` → 成功：`pricing_currency 'JPY'`、`amount_minor 500`、`currency_exponent 0`、`display_amount '¥500'`。

（新增 DTO 单测标题实测：Create 3 例、Update 3 例、ProductService.assertMoney 2 例（create 取连接前拒绝 400；update 经租户读取后拒绝且未 UPDATE、已 ROLLBACK+release）、Refund MoneyDto 3 例（合法通过、非 ISO 拒绝、嵌套 `amount.currency:'ABC'` 的 PAY-008 请求被拒）＝11 例。）

（DB 门控实跑结果见 `05_TEST_AND_BUILD_EVIDENCE.md` 与 `evidence/ev_api_gated_db.log`。）

## 6. 整改前后一览（行为）

| 输入 | 整改前（DTO） | 整改前（直调 service） | 整改后 |
|---|---|---|---|
| `pricingCurrency: 'USD'` / `EUR` / `JPY` / `KWD` | 通过 | 通过 | 通过（精度仍按表：2 / 2 / 0 / 3） |
| `pricingCurrency: 'TWD'`、`'THB'`、`'NZD'` | 通过（表内） | 通过 | 通过（表内 2 位） |
| `pricingCurrency: 'ABC'` | **通过**（漏洞） | **通过**（漏洞） | DTO 400（`isSupportedCurrency`）、service 400 `PRODUCT_INVALID_MONEY` |
| `pricingCurrency: 'XXX'` / `'BTC'` | **通过**（漏洞） | **通过**（漏洞） | 拒绝 |
| `pricingCurrency: 'usd'` / `''` / `123` | 拒绝 | 拒绝 | 拒绝（消息更新为 supported ISO-4217） |
| `UpdateProductDto` 显式 `pricingCurrency: null` | **通过**（被 `??` 当保持旧值） | — | 拒绝（`@ValidateIf(v!==undefined)`） |
| 退款 `currency: 'ABC'` | **通过 DTO**（后续服务比对原单币种才拒） | — | DTO 400 拒绝 |
| 费用模拟 `currency: 'ABC'` | 通过 DTO（领域层拒绝） | — | DTO 400 拒绝 |

## 7. 自测结果（实施方 backend-lead 报告，QA 独立复跑见 `05`）

| 命令 | 退出码 | 结果 |
|---|---|---|
| `pnpm --filter @gcos/shared build` | 0 | dist 已重建（含 `isSupportedCurrency` 导出） |
| `pnpm --filter @gcos/shared test` | 0 | 5 files / **81 passed** / 0 failed / 0 skipped（原 76 + 新增 5；`money.test.ts` 31） |
| `pnpm --filter @gcos/api exec tsc -p tsconfig.json --noEmit` | 0 | — |
| 改动文件 eslint | 0 | — |
| 定向模块 vitest（product-currency.dto / product.service / unified-domain / unified-impl.controller / refund tests） | 0 | 5 passed files + 1 skipped files；**43 passed / 7 skipped**（`product.service.test.ts` 无门控时整组 skip） |
| apps/api 全量 vitest（默认门控） | 0 | 176 passed files / 19 skipped files；**1269 passed / 214 skipped (1483)** / 0 failed（整改前 1258/213，增量 = 新增 11 例 + 1 条新增 DB 门控 skip；`money-view` 等既有用例不变） |

## 8. 合同不回退声明（与 §一、§二要求逐条对应）

- 金额字符串格式未改：`presentMoney` 输出（`$299.00` / `¥299` / `KWD 1.234` / `NT$299.00`）与 26+5 条 shared 用例全部通过，`iso4217 164 条（17/138/7/2）` 不变。
- BigInt/字符串切片换算未改：`splitMinor`/`groupInteger`/`decimalStringToMinor` 未触碰。
- `amountMinor` 整数最小单位合同未改：DTO `@IsInt() @Min(0) @Max(MAX_SAFE_INTEGER)` 原样；service `assertMoney` 整数检查原样在前。
- 未重新引入前端固定 `/100`：本轮 `apps/web/src` 无任何金额换算新增（见 `05` 静态回归）。
- 币种精度仍按显式表：JPY 0 位、KWD 3 位、CLF/UYW 4 位、其余 2 位；`TWD` 等 2 位币种不再被误判 `CURRENCY_UNSUPPORTED`。
