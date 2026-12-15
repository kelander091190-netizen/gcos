# 09_WEB_REGRESSION_REPORT.md

- 任务：`GCOS-PHASE-E-INTEGRATION-REGRESSION-AND-DELIVERY-001`
- 范围：`apps/web`（Next.js 15.5.29 App Router）静态检查、单测、生产构建、真实渲染链路（C/D）、残留审计
- 证据：`evidence/ev_web_typecheck.log`、`ev_web_lint.log`、`ev_web_test.log`、`ev_web_build.log`、`ev_chain_C.log`、`ev_chain_D.log`、`ev_regression_previous_delivery.log`

---

## 1. 静态检查与单测

| 项目 | 命令 | 时间（UTC） | 退出 | 结果 | 证据 |
|---|---|---|---:|---|---|
| typecheck | `pnpm --filter @gcos/web typecheck`（`tsc --noEmit -p tsconfig.json`） | 11:11:50–11:11:53 | 0 | 0 error（输出为空） | `ev_web_typecheck.log` |
| lint | `pnpm --filter @gcos/web lint`（`eslint "src/**/*.{ts,tsx}"`） | 11:11:53–11:11:58 | 0 | 0 error / 0 warning（输出为空） | `ev_web_lint.log` |
| 单测 | `pnpm --filter @gcos/web test`（`vitest run`） | 11:11:58–11:12:01 | 0 | **14 files / 181 tests passed / 0 failed / 0 skipped** | `ev_web_test.log` |

与上一轮交付对比（platform-inventory/10：Web 142 passed / 13 files）：**+39 tests / +1 file** = 本轮新增 `src/__tests__/phaseE-currency-and-trust.test.ts`（39 tests）。其余 13 个文件（含 `phase33-frontend` 18、`phase36-frontend-wiring` 12、`phase31-real-wiring` 20、`new-ui-integration` 3、`w3` 系列 82、`static-seo` 7）全部通过，无回归。

### 1.1 新增测试覆盖（`phaseE-currency-and-trust.test.ts`，39 tests）

- 共享货币合同在 Web 端的往返：USD/EUR 2 位、JPY 0 位、KWD 3 位；非法金额/缺失/负值/超安全整数/未知币种 fail-closed（不返回 0、不默认 USD）。
- `ProductForm`：提交体含 `amountMinor`/`pricingCurrency` 且不含 `priceAmount`；`description` 而非 `summary`；`storeId` 来自真实 store 接口；`service` 类型被禁用；`status` 仅新建时提交。
- 编辑页：使用 `minorToDecimalString`，源码不含 `amount_minor / 100` 与 `toFixed(`。
- 公开接口解析：`PublicProductDetail` 解析 `display_amount`/`currency_exponent`/`amount_status`；金额展示优先 `display_amount`。
- 买家页面：店铺页/商品详情页源码无 `ITEMS` mock 表、`Studio Koto`、`持牌`、`24 小时`、`即时交付`、`售后支持`、`安全支付`、`gcos.shop`；支付面板无硬编码金额。
- `formatMoney`（`lib/utils.ts`、`lib/w3/render.tsx`）委托 `@gcos/shared` 的 `presentMoney`。

## 2. 生产构建（本轮发现并修复真实缺陷）

### 2.1 首次构建失败（`next build` 真实报错）

`pnpm --filter @gcos/web build` 首次执行失败，退出码 1，webpack 错误原文要点：

```
../../node_modules/.../next-metadata-route-loader.js?filePath=...%5Capp%5Crobots.ts&isDynamicRouteExtension=1!?__next_metadata_route__
Module parse failed: Duplicate export 'GET' (17:22)
...
?filePath=...%5Capp%5Csitemap.ts&isDynamicRouteExtension=1!?__next_metadata_route__
Module parse failed: Duplicate export 'GET' (18:22)
> Build failed because of webpack errors
```

### 2.2 根因

上一轮新增的 `apps/web/src/app/robots.ts`、`apps/web/src/app/sitemap.ts` 是 Next.js **metadata 约定文件**（`export default` 返回 `MetadataRoute.Robots` / `MetadataRoute.Sitemap`）。Next 15 的 `next-metadata-route-loader` 在编译期会为这类文件**自动追加**一个 `export async function GET()` 包装默认导出；文件里同时手写的命名 `export function GET(): Response` 与之重名 → `Duplicate export 'GET'`。

为什么上一轮未发现：`static-seo.test.ts` 用 vitest 直接 `import('@/app/robots')` 调 `GET()`，esbuild 不经过 Next metadata loader；而上一轮交付的"生产构建"日志只有 39 字节、并未真正编译 Web（见 `11_PRODUCTION_BUILD_REPORT.md` 对审计项 5 的复核）。

### 2.3 修复（保留诚实语义，不倒退能力）

| 变更 | 内容 |
|---|---|
| 删除 | `apps/web/src/app/robots.ts`、`apps/web/src/app/sitemap.ts` |
| 新增 `apps/web/src/app/robots.txt/route.ts` | `export const dynamic = 'force-static'`；`GET()` 返回 `new Response(buildRobotsTxt(resolveSiteOrigin()), {status:200, Content-Type:'text/plain; charset=utf-8', Cache-Control:'public, max-age=0, s-maxage=3600'})` |
| 新增 `apps/web/src/app/sitemap.xml/route.ts` | 同上，`buildSitemapXml(...)`，`Content-Type:'application/xml; charset=utf-8'` |
| 调整 `apps/web/src/lib/seo/static-seo.ts` | 输出注释文本从 `app/robots.ts`/`app/sitemap.ts` 更正为 `app/robots.txt/route.ts`/`app/sitemap.xml/route.ts`（第 78/99 行）；其余逻辑（占位域名 + NOT_CONFIGURED 警告 + DYNAMIC_SITEMAP_NOTE）未变 |
| 调整 `apps/web/src/lib/seo/__tests__/static-seo.test.ts` | 第 69–70 行动态导入路径改为 `@/app/robots.txt/route`、`@/app/sitemap.xml/route`；断言未削弱 |

修复后保持的语义：/robots.txt 仍带 `# WARNING: base URL NOT_CONFIGURED` 显式警告并指向 `sitemap.xml`；/sitemap.xml 仍只列 4 个可确证的静态公开路由，不虚构 `/s/<slug>`、`/w/<slug>`（DYNAMIC_SITEMAP_NOTE + REQUIRED_BACKEND_WORK 保留）。

### 2.4 修复后重跑

- `ev_web_typecheck.log` / `ev_web_lint.log` / `ev_web_test.log` 均在修复后重跑：0 error、14 files / 181 passed。
- `ev_web_build.log`（11:12:01Z–11:15:29Z，**EVIDENCE_EXIT=0**）：Next.js 15.5.29 生产构建成功，路由表中 `/robots.txt` 与 `/sitemap.xml` 均标记 `○ (Static)` 预渲染；`apps/web/.next/BUILD_ID = uRei24Kjx_G7z8dIaXSVH`。完整路由表与构建输出见该日志。

## 3. 链路 C：真实 Web 渲染（API 在线）

进程：`next start -p 3104`（`NODE_ENV=production`，`API_UPSTREAM=http://127.0.0.1:3103`），日志 `/e/tmp/phaseE_web.log`（不在仓库）。服务端组件 `(buyer)/s/[slug]/page.tsx`、`(buyer)/s/[slug]/products/[id]/page.tsx` 均为 `force-dynamic`，经 `resolveApiBase()` 用 `API_UPSTREAM` 直连真实 API。结果 **10/10 PASS**（`evidence/ev_chain_C.log`，11:18:35Z–11:18:36Z，CHAIN_EXIT=0）：

| 步骤 | 请求 | 断言（实测） |
|---|---|---|
| C01 | `GET /s/phasee-store-mxoly50m8879` | HTTP 200，24,797 bytes；可见文本含真实商品名与 `KWD\u00a01.234`（先做实体解码/去 React 注释节点） |
| C02 | 同上 | 剥离去掉"不展示…示例…"否定式声明后，可见文本与原始 HTML 中无 `Studio Koto`/`koto.gcos.shop`/`持牌`/`24 小时`/`即时交付`/`售后支持`/`安全支付`/`品牌视觉设计套件`/`示例` |
| C03 | 同上 | 含中性说明"本页不作任何时效或资质承诺" |
| C04 | 同上 | 含"本页只展示服务端返回的商品与金额" |
| C05 | `GET /s/{slug}/products/01M9WPRX5DB9SF5VKCF1ENGAAP` | HTTP 200，22,276 bytes；含真实商品名与 `KWD\u00a01.234` |
| C06 | 同上 | 剥离否定式声明后无 `Studio Koto`/`ITEMS`/`品牌视觉设计套件`/`演示商品`/`持牌`/`24 小时`/`即时交付`/`示例` |
| C07 | 同上 | 含"本页不作任何时效、资质或退款承诺" |
| C08 | 同上 | 含"当前未接入封面资源"（如实说明不显示示例图） |
| C09 | `GET /s/no-such-store-<run>` | HTTP 200 错误态：可见文本含"店铺暂不可浏览"、"不会展示任何示例商品"，无 `Studio Koto` |
| C10 | `GET /s/{slug}/products/<随机 ULID>` | 错误态"商品暂不可查看"，无 mock 表/示例商户 |

说明（如实）：
- 未知资源时 Web 页面按设计渲染**错误态 UI**（HTTP 200 的 App Router 页面），不是 HTTP 404；C09/C10 断言的是页面呈现的真实错误态而非状态码。
- 断言工具 `visibleText()` 先移除 `<script>/<style>/注释节点` 再解码 `&nbsp;` 等实体；`KWD\u00a01.234` 中的 `\u00a0` 为共享合同对纯字母币种符号使用的不可断空格（见 `04_CURRENCY_CONTRACT_REPORT.md` §3.2），页面按原样渲染，未二次格式化。

## 4. 链路 D：API 停服后的 Web 错误态

在 `netstat` 确认 3103 无监听（`API_3103_DOWN`）后、Web 进程仍运行的情况下执行。结果 **4/4 PASS**（`evidence/ev_chain_D.log`，11:18:42Z，CHAIN_EXIT=0）：

| 步骤 | 请求 | 断言（实测） |
|---|---|---|
| D01 | `GET /s/{slug}` | 显示"店铺暂不可浏览"错误态且含 `request_id` 提示；**不显示**真实商品名，**不显示** `KWD\u00a01.234` 或 `$299.00`，**不出现** `Studio Koto` |
| D02 | 同上 | 含"不会展示任何示例商品替代真实数据" |
| D03 | `GET /s/{slug}/products/{id}` | 显示"商品暂不可查看"错误态且含 `request_id`；不显示真实商品名/金额，不出现示例商户 |
| D04 | 同上 | 含"不会展示任何示例商品" |

结论：后端不可达时不会回退到本地示例商品、示例商户或伪造金额（与整改前 `ITEMS` mock 表 + 硬编码 `amount="299.00"` 的行为形成对照）。

## 5. 残留审计（实测输出见 `ev_regression_previous_delivery.log` 的 R6 段）

| 扫描 | 命令 | 结果 | 判定 |
|---|---|---|---|
| 固定 `/100` | `grep -rnE "/ 100\|/100" apps/web/src --include=*.ts --include=*.tsx \| grep -v __tests__` | 3 处：`components/buyer/DisputeForm.tsx:114`（`{detail.length} / 1000` 字数计数）、`components/w3/Canvas.tsx:165`（缩放比例 `Math.round(raw*100)/100`）、`Canvas.tsx:754`（`(pose.x - position.x) / 100 * DEVICE_WIDTH` 布局） | 非货币换算，保留 |
| `toFixed(` | `grep -rn "toFixed(" apps/web/src \| grep -v __tests__` | 4 处：`app/dashboard/page.tsx:251`（`(h * 12.8).toFixed(0)` 非货币指标）、`lib/w3/session.ts:750`（zoom `toFixed(2)` 缩放比例）、`components/buyer/CartItems.tsx:39/89`（遗留演示组件） | 前 3 处非货币；`CartItems.tsx` 见下 |
| 信任关键词（买家可见） | 主关键词 11 个 | **0 匹配** | 通过（详见 `07_BUSINESS_TRUST_CONTENT_AUDIT.md`） |
| `CartItems` 引用 | `grep -rn "CartItems" apps/web/src` | 除定义文件自身外 **0 引用**（购物车页已用真实接口） | 不可达遗留死代码，未删除，已披露 |
| 主关键词（非买家可见：后台/编辑器） | — | 仍有示例商户身份等字符串 | 不在本轮范围，未擅改，已披露（`07` §5.3） |

## 6. 未完成 / 边界

1. 无图形浏览器 E2E（未安装/未授权 Playwright/Chromium 运行态）；链路 C/D 为真实生产构建服务的服务端渲染 HTML 抓取，不是浏览器交互测试。
2. `support/tickets` 页仍为页面底部自标"示例工单"的静态列表（PRD 对应能力未验证），本轮未接真实工单接口，未伪装为已修复（见 `07` §5.1）。
3. 非买家可见区域的后台示例商户身份（`Studio Koto` 等）未清理，需服务端权威租户资料接入后再替换。
4. `.next/`、`tsconfig.tsbuildinfo` 为构建产物，不进入提交（由 `.gitignore` 处理，提交时另有文件清单核对）。
