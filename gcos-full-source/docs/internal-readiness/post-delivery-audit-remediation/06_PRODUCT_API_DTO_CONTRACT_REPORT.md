# 06_PRODUCT_API_DTO_CONTRACT_REPORT.md

- 任务：`GCOS-PHASE-E-INTEGRATION-REGRESSION-AND-DELIVERY-001`
- 范围：商品创建/编辑/保存/详情/公开列表/公开详情的前后端真实合同（字段名、类型、必填、可选、枚举、金额、状态、分类、交付方式、租户/商户归属）

---

## 1. 后端真实合同（整改后未放宽任何校验）

来源：`apps/api/src/product/product.dto.ts`、`product.controller.ts`、`product.service.ts`；`apps/api/src/order/public-order.controller.ts`、`order.service.ts`、`order.dto.ts`；`apps/api/src/website/public-website.dto.ts`、`public-website.service.ts`。全局 `ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true })` 未改。

### 1.1 `POST /api/v1/products`（`CreateProductDto`）

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `name` | string | 必填，1–200 | 商品名 |
| `description` | string | 可选，≤4000 | 描述/简介 |
| `storeId` | string | 必填，长度 26 | 目标店铺；服务端 `assertStoreOwned` 校验属于当前租户（不信任客户端归属） |
| `coverFileId` | string | 可选，≤26 | 封面文件（需 attachable） |
| `digitalFileId` | string | 可选，≤26 | 数字交付文件（需 attachable） |
| `category` | string | 可选，≤80 | 类目；发布时走类目准入策略 |
| `amountMinor` | int | 必填，0–9007199254740991 | 整数最小货币单位 |
| `pricingCurrency` | string | 必填，`^[A-Z]{3}$` | ISO 币种 |
| `type` | enum | 必填，`digital` \| `physical` | 后端无 `service` 枚举值 |
| `status` | enum | 可选，`draft` \| `active` | 默认 `draft`；`active` 也强制走同一发布闸门 |

### 1.2 `PATCH /api/v1/products/:id`（`UpdateProductDto`）

全部可选：`name`、`description`、`category`、`amountMinor`、`pricingCurrency`、`coverFileId`、`digitalFileId`。
**不包含** `type`、`status`、`storeId`、`tenant_id` 等字段——类型不可改（历史订单绑定版本语义）、上下架走 `PATCH /products/:id/status`、归属不可由客户端改。

### 1.3 其它接口

- `GET /api/v1/products`（`storeId?`、`includeArchived?`）：当前会话租户商品列表，走 `withTenant` + RLS。
- `GET /api/v1/products/:id`：当前租户单商品；不存在/非本租户/已归档 → `PRODUCT_NOT_FOUND`。
- `PATCH /api/v1/products/:id/status`：`body.status` 走 `TRANSITIONS` 状态机；`active` 必须通过发布闸门（本租户 store、`name` 非空且 `type='digital'`、`digitalFileId` 指向 `file_object` 中 `status='available' AND scan_status='clean' AND purpose='digital_delivery'` 且属本租户、类目在 `product_category_policy` 中 `allowed`）。
- `DELETE /api/v1/products/:id`：Owner-only 归档（软删除）。
- 公开：`GET /api/v1/public/stores/:slug/products`、`GET /api/v1/public/stores/:slug/products/:id`，仅返回 `status='active' AND type='digital'` 且类目策略为 allowed/restricted 的商品。

### 1.4 视图字段（商品返回）

`ProductView`（商户）与 `PublicProductView`（公开）均在原有字段外新增权威金额字段：`currency_exponent`、`display_amount`、`amount_status`（见 `04_CURRENCY_CONTRACT_REPORT.md` §4）。公开商品视图字段集合：`id`、`name`、`description`、`category`、`amount_minor`、`pricing_currency`、`has_digital_file`、`currency_exponent`、`display_amount`、`amount_status`；不暴露内部 id/密钥/文件路径。

## 2. 整改前的前后端合同不一致（审计项 3.4）

| 位置 | 整改前后端期望 | 整改前前端发送 | 结果 |
|---|---|---|---|
| `ProductForm` 价格 | `amountMinor`（整数 minor） | `priceAmount`（十进制字符串） | `forbidNonWhitelisted` → 400，且语义错误 |
| `ProductForm` 币种 | `pricingCurrency` | `currency` | 400 |
| `ProductForm` 简介 | `description` | `summary` | 400 |
| `ProductForm` 类型 | `digital` \| `physical` | `digital` \| `service` | `service` 非法 |
| `ProductForm` 状态 | 创建 `status: draft\|active`，编辑无 | 携带 `status` | 编辑时 400 |
| 新建页 | 创建必填 `storeId` | 未发送 | 400 |
| 商品详情页 | `GET /public/stores/:slug/products/:id` | 整页硬编码 `ITEMS` mock 表 | 与后端完全脱节 |
| 编辑页初始价格 | `currency_exponent` + `amount_minor` | `(amount_minor / 100).toFixed(2)` | JPY/KWD 等精度错误 |

## 3. 修复方式（不是放宽 DTO，而是修正前端真实合同）

`apps/web/src/components/domain/ProductForm.tsx`（`1bcb42506a71b42a` 前 16 位）：

- 价格校验：`decimalStringToMinor(v.price, v.currency)`；按 `reason` 给出中文提示（EMPTY/INVALID_FORMAT/TOO_MANY_DECIMALS/OVERFLOW/INVALID_CURRENCY），提示当前币种允许的小数位。
- 币种选项：USD / EUR / JPY / KWD / SGD / HKD（KWD 3 位、JPY 0 位由共享合同决定）。
- `edit` 提交（`PATCH /products/:id`）：`{ name, description, amountMinor, pricingCurrency }`。
- `new` 提交（`POST /products`）：`{ name, description, storeId, amountMinor, pricingCurrency, type: 'digital', status: 'draft' }`。
- `storeId`：`apps/web/src/app/dashboard/products/new/page.tsx` 通过 `useApiDetail(API_PATHS.store.store_get)` 读取 `GET /store/` 取得真实当前租户 store.id；store 为空/加载失败/错误态时禁止提交并显示真实原因，不伪造 storeId。
- `service`（委托服务）类型：后端 `CreateProductDto.type` 仅接受 `digital|physical`，因此 UI 禁用该选项并明确提示"服务端当前未开放委托服务类型"，`valid=false`，不发送非法枚举（属服务端能力缺口，已如实标注，未用前端放宽掩盖）。
- 保存成功：`onSaved` 回调（`detail.reload` 重新拉取权威详情 + 以 `updated_at` 作为表单 key 重挂载），不以本地 state 冒充成功；失败展示服务端 `code` + `request_id`。
- 编辑页初始价格：`minorToDecimalString(p.amount_minor, p.pricing_currency)`（`apps/web/src/app/dashboard/products/[id]/edit/page.tsx`）；不可换算时 price 留空并显示明确提示，不伪造 0。404 / 权限不足 / 服务异常分别呈现不同状态。
- 回调/字段命名与后端一致：后端 DTO 未做任何放宽、未忽略未知字段、未新增任意字段绕过；`tenant_id`/`store_id` 归属仍由服务端校验。

## 4. 验证

- 前端单测：`apps/web/src/__tests__/phaseE-currency-and-trust.test.ts`（39 tests）断言 `ProductForm` 含 `amountMinor`/`pricingCurrency` 且不含 `priceAmount`；编辑页不含 `amount_minor / 100` 与 `toFixed`；金额换算按币种精度往返（JPY/KWD/USD/EUR）。
- 类型检查：`apps/web typecheck`、`apps/api typecheck` 均 EXIT 0（`evidence/ev_web_typecheck.log`、`evidence/ev_api_typecheck.log`）。
- 真实 API 链路 A/B（真实 HTTP + 真实 PG16 scratch 库 + `gcos_app`）：注册商户 → 创建/发布店铺 → 创建商品（USD 29900）→ 读取 → 编辑为 JPY 299 / KWD 1234 → 重读确认 → 上架 → 公开列表/详情；含 404、400（旧字段 `priceAmount` 被 `forbidNonWhitelisted` 拒绝）、401、跨租户访问等负向。结果见 `08_API_REGRESSION_REPORT.md` 与 `evidence/ev_chains_result.json`、`evidence/ev_chain_A.log`、`evidence/ev_chain_B.log`。
