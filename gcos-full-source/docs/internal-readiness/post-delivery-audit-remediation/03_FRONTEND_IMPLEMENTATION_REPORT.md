# 03_FRONTEND_IMPLEMENTATION_REPORT.md

- 任务：`GCOS-PHASE-E-INTEGRATION-REGRESSION-AND-DELIVERY-001`
- 基线 HEAD：`b3de84451e2d5c69f6b665894684191bfc887bcf`
- 范围：`apps/web/src`（商户中心商品链路、买家可见页面、W3 渲染、文案）
- 约束遵守：未改路由结构、未改鉴权/会话、未引入 mock 回落、未删除真实错误分支、未把服务端缺失的能力用前端放宽掩盖。

---

## 1. 改动文件清单（共 21 个）

| # | 文件（相对 `apps/web/src/`） | SHA-256 前 16 | 行数 | 改动类型 |
|---|---|---|---|---|
| 1 | `components/domain/ProductForm.tsx` | `1bcb42506a71b42a` | 314 | 合同对齐：`amountMinor`/`pricingCurrency`/`description`/`storeId`/`type:'digital'`/`status:'draft'`；`decimalStringToMinor` 校验；`onSaved` 回调；`service` 选项禁用并说明 |
| 2 | `app/dashboard/products/[id]/edit/page.tsx` | `cd344bd33f131d1e` | 129 | 初始价改 `minorToDecimalString`，去 `/100` 与 `toFixed(2)`；404/权限/错误三态 |
| 3 | `app/dashboard/products/new/page.tsx` | `3321dad675e2f523` | 41 | `useApiDetail(API_PATHS.store.store_get)` 取真实 `storeId` 传入表单 |
| 4 | `app/dashboard/products/page.tsx` | `b5085aac16695516` | 129 | 金额 minor 直传 `formatMoney`，去 `/100` |
| 5 | `app/dashboard/orders/page.tsx` | `cb0d0e4398e267a9` | 214 | 同上 |
| 6 | `app/dashboard/page.tsx` | `1e95720e2ca87b32` | 260 | 同上 |
| 7 | `lib/w3/api.ts` | `24613c66eadbf3c4` | 840 | `PublicProductDetail` 增 `displayAmount`/`currencyExponent`/`amountStatus`，解析 `display_amount`/`currency_exponent`/`amount_status` |
| 8 | `lib/w3/render.tsx` | `2ead4ce4b89ba5ad` | 1684 | `formatMoney` 委托 `presentMoney`，行为对齐旧断言（`null`/非法 → `undefined`） |
| 9 | `lib/utils.ts` | `e73a26f879d46b53` | 33 | `formatMoney(amountMinor, currency)` 改 minor 入参 + `presentMoney`；非法返回"金额未提供" |
| 10 | `app/(buyer)/s/[slug]/page.tsx` | `d770298b9edbef7e` | 166 | 去 `{slug}.gcos.shop`、持牌、24 小时、售后、即时交付等未验证表述；金额优先 `display_amount` 否则 `presentMoney`；中性信任说明 |
| 11 | `app/(buyer)/s/[slug]/products/[id]/page.tsx` | `0cdddbcc23620c2e` | 125 | 整页重写为 `force-dynamic` + `getPublicProduct`；删除 `ITEMS` mock 表/假商户/承诺；`priceLabel()` 仅在 `amountStatus==='OK'` 时展示服务端 `displayAmount` |
| 12 | `app/(buyer)/pay/[orderNo]/page.tsx` | `776203f37f8b0fa7` | 12 | 不再向 `PayPanel` 传硬编码金额/商品名 |
| 13 | `components/buyer/PayPanel.tsx` | `e9178ebfe4cc7569` | 171 | `amount`/`productName` 改可选 `null`；缺失时显示"金额未展示"/"商品名称需凭订单访问凭据查询"，不展示占位假数据 |
| 14 | `app/(buyer)/cart/[cartId]/page.tsx` | `872d27772cc89ce0` | 314 | 去 `/100`，minor 直传 |
| 15 | `app/(buyer)/order/[orderNo]/page.tsx` | `63ac833d593943c0` | 373 | 同上 |
| 16 | `app/(buyer)/orders/page.tsx` | `010e7542006910c8` | 221 | 同上 |
| 17 | `app/(buyer)/refunds/page.tsx` | `7af3dc9a6818f526` | 236 | 同上 |
| 18 | `app/(buyer)/layout.tsx` | `533f292b0a5729d5` | 73 | 清除未验证信任文案 |
| 19 | `components/buyer/CheckoutForm.tsx` | `e983cfb2d2c0dc42` | 320 | 清除未验证承诺文案，金额 minor 直传 |
| 20 | `components/marketing/ContactForm.tsx` | `acb02b739e6e7df4` | 168 | 清除未经验证的响应时效/保证类表述 |
| 21 | `__tests__/phaseE-currency-and-trust.test.ts` | `aac46402ed0b8d89` | 269 | 新增 39 个静态/行为断言 |

## 2. 审计项 3：商品创建/编辑链路前后端不一致（P1）

整改前 `ProductForm` 发送 `priceAmount`/`currency`/`summary`/`status`，后端 `ValidationPipe` 启用 `forbidNonWhitelisted`，任何一项都会 400；新建页不发送必填的 `storeId`；`service` 类型不在后端枚举内。修复方式为**修正前端真实合同**（详见 `06_PRODUCT_API_DTO_CONTRACT_REPORT.md`）：

- 新建：`POST /api/v1/products` 体 `{ name, description, storeId, amountMinor, pricingCurrency, type: 'digital', status: 'draft' }`；`storeId` 来自 `GET /store/` 真实当前租户店铺，缺失/失败时禁止提交并显示真实原因。
- 编辑：`PATCH /api/v1/products/:id` 体 `{ name, description, amountMinor, pricingCurrency }`（不含 `status`/`type`/`storeId`）。
- 价格换算：提交 `decimalStringToMinor(price, currency)`；回填 `minorToDecimalString(amount_minor, pricing_currency)`；按币种精度（JPY 0 位、USD/EUR 2 位、KWD 3 位）往返，无浮点除法、无 `toFixed(2)`。
- 保存成功不靠本地 state 冒充：`onSaved` 触发 `detail.reload()` 重新拉取权威详情并以 `updated_at` 重挂载表单；失败展示服务端 `code` + `request_id`。
- `service`（委托服务）：后端无此枚举 → UI 禁用并提示"服务端当前未开放委托服务类型"，不发送非法值；`valid=false`。
- 后端 DTO、`ValidationPipe` 配置零改动，归属校验仍由服务端完成。

## 2.5 生产构建阶段新增的修复（SEO 路由，共 4 个文件变更）

§1 的 21 个文件之外，本轮在**首次真实执行 Web 生产构建**时发现上一轮 W3 SEO 交付存在编译缺陷（`app/robots.ts`、`app/sitemap.ts` 同时 `export default` 与命名 `export function GET()`，Next 15 metadata route loader 自动注入 `GET` 导致 `Duplicate export 'GET'`，`next build` 失败），随即修复（详见 `09_WEB_REGRESSION_REPORT.md` §2、`11_PRODUCTION_BUILD_REPORT.md` §3）：

| 文件 | 动作 | 说明 |
|---|---|---|
| `apps/web/src/app/robots.txt/route.ts` | 新增 | `force-static` Route Handler，`GET()` 返回 `buildRobotsTxt(resolveSiteOrigin())`，`text/plain; charset=utf-8` |
| `apps/web/src/app/sitemap.xml/route.ts` | 新增 | `force-static` Route Handler，`GET()` 返回 `buildSitemapXml(resolveSiteOrigin())`，`application/xml; charset=utf-8` |
| `apps/web/src/app/robots.ts`、`apps/web/src/app/sitemap.ts` | 删除 | 与 Next 15 metadata loader 自动注入的 `GET` 冲突 |
| `apps/web/src/lib/seo/static-seo.ts` | 修改 | 仅更正输出注释里的生成文件路径（第 78/99 行）；逻辑未变 |
| `apps/web/src/lib/seo/__tests__/static-seo.test.ts` | 修改 | 第 69–70 行导入路径改为新 Route Handler；断言未削弱 |

修复后 Web typecheck/lint 0 错误、181/181 tests、`next build` 成功（路由表 `/robots.txt`、`/sitemap.xml` 均为静态预渲染，`BUILD_ID=uRei24Kjx_G7z8dIaXSVH`）。因此前端最终改动为：**新增/修改 25 个文件**（§1 的 21 个 + 本节 4 个：2 个新 Route Handler、`static-seo.ts`、`static-seo.test.ts`），**删除 2 个文件**（`app/robots.ts`、`app/sitemap.ts`）。

## 3. 审计项 3/4：清除固定 `/100` 与精度错误（P1）

- 全部金额展示点改为两条合法路径之一：① 直接用服务端 `display_amount`（`amount_status === 'OK'`）；② 用 `@gcos/shared` 的 `presentMoney(minor, currency)` 计算。不存在第三条本地规则。
- 逐点清除：`(buyer)` 下购物车、订单详情、订单列表、退款、店铺页、商品详情、支付面板；`dashboard` 下首页、订单、商品列表、商品编辑、商品新建。`lib/w3/render.tsx`、`lib/utils.ts` 两处 `formatMoney` 均改为委托共享合同。
- 复核命令（本轮实测，见 `09_WEB_REGRESSION_REPORT.md`）：`grep -rn "/ 100\|/100" apps/web/src` 与 `grep -rn "toFixed(" apps/web/src`（排除 `__tests__`）后剩余命中逐条判定：
  - `components/buyer/DisputeForm.tsx:114`（`{detail.length} / 1000` 字符计数）、`components/w3/Canvas.tsx:165/754`（缩放与布局比例数学）、`lib/w3/session.ts:750`（缩放比例）、`app/dashboard/page.tsx:251`（`(h * 12.8).toFixed(0)` 非货币指标）——均非货币换算。
  - `components/buyer/CartItems.tsx:39/89`（`toFixed(2)` + 硬编码 `$`/`USD`/`/s/koto`）为**未被任何页面 import 的遗留演示组件**（全仓 `grep -rn "CartItems" apps/web/src` 除自身定义外零引用，购物车页 `(buyer)/cart/[cartId]/page.tsx` 已改为真实接口 + `formatMoney`）。该文件不可达、不影响真实链路，本轮未删除，如实列为遗留清理项（见 §5 第 6 条）。
- 非法金额（缺失、非整数、负数、超安全整数、未知币种）展示为"金额未提供"/"价格未提供"/`undefined`，不显示 0、不回落 USD。

## 4. 审计项 4：商品详情/店铺页假数据与未验证信任表述（P1）

- `(buyer)/s/[slug]/products/[id]/page.tsx`：彻底删除 `ITEMS` 硬编码商品表、假商户名（"Studio Koto"）、假发货/售后承诺；改为服务端组件 `export const dynamic = "force-dynamic"` + `getPublicProduct(slug, id)`，真实调用公开接口；不存在/下架返回 `notFound()`；金额仅当服务端 `amount_status === 'OK'` 时展示 `display_amount`，否则"价格未提供"。
- `(buyer)/s/[slug]/page.tsx`：删除 `{slug}.gcos.shop` 域名暗示、持牌/备案、24 小时响应、售后保障、即时交付等无法由服务端证明的表述；保留中性说明（第 156 行）："本页只展示服务端返回的商品与金额。交付方式、支付通道、售后与退款规则以订单页与商户公示的服务端条款为准……"。
- `PayPanel` / 支付页：移除硬编码 `299.00` 与假商品名，缺失时如实说明需要订单访问凭据查询。
- 文案残留核查（买家可见目录）：`grep -rn "持牌\|24 小时\|gcos.shop\|Studio Koto\|演示商品\|安全支付\|售后支持\|即时交付\|保证\|审核通过\|已认证" "apps/web/src/app/(buyer)" apps/web/src/components/buyer apps/web/src/components/marketing/ContactForm.tsx` → 无匹配（见 `07_BUSINESS_TRUST_CONTENT_AUDIT.md`）。

## 5. 已知边界（如实保留，未擅改）

1. 商户后台/官网设置/控制台外壳等**非买家可见**区域仍存在示例商户身份文案（如 Studio Koto / koto.gcos.shop / T-1042 等）；不在本轮"买家可见信任信息"范围，且未取得替换所需的服务端权威数据源，未做无依据替换，列为后续项。
2. `DEMO_MODE` 示例数据行仍直接渲染其原字符串（非金额合同换算路径）；不影响真实链路，列为后续项。
3. `lib/w3/render.tsx` 的 `formatMoney` 在币种不在 ISO 表内时返回 `undefined`（fail-closed），页面需容忍缺失，不回退默认币种。
4. 未执行图形浏览器 E2E；链路 C/D 通过真实 `next start` 渲染 HTML 抓取验证（`09_WEB_REGRESSION_REPORT.md`）。
5. `ProductForm` 不支持编辑 `type`/`status`，与后端 DTO 一致，属真实合同边界。
6. 遗留演示组件 `components/buyer/CartItems.tsx`（未 import、不可达）仍含旧格式与 `/s/koto` 示例链接；本轮未删除，列为后续清理项，不计入"已清除"。

## 6. 前端测试与构建结果（本轮，命令日志见 `evidence/`）

| 项目 | 命令 | 结果 | 证据 |
|---|---|---|---|
| web typecheck | `pnpm --filter @gcos/web typecheck` | 0 error | `ev_web_typecheck.log` |
| web lint | `pnpm --filter @gcos/web lint` | 0 error | `ev_web_lint.log` |
| web test | `pnpm --filter @gcos/web test` | 14 files / 181 tests passed / 0 failed / 0 skipped | `ev_web_test.log` |
| web build | `pnpm --filter @gcos/web build` | 产出 `.next/BUILD_ID`，见日志 | `ev_web_build.log` |

其中新增 `phaseE-currency-and-trust.test.ts` 39 tests 覆盖：金额合同往返（USD/EUR/JPY/KWD）、非法/缺失/超范围输入 fail-closed、ProductForm 字段名与 `amountMinor`/`pricingCurrency` 存在且无 `priceAmount`、编辑页无 `amount_minor / 100` 与 `toFixed`、买家店铺/商品详情页无 mock 数据与未验证信任词、PublicProductDetail 解析 `display_amount`/`currency_exponent`/`amount_status`、`formatMoney` 委托共享合同等。
