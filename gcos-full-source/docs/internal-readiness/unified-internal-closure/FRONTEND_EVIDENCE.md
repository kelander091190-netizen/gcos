# FRONTEND_EVIDENCE — GCOS-UNIFIED-INTERNAL-CAPABILITY-CLOSURE-001（前端行号级实证）

- 生成：2026-12-15；负责人：frontend-lead；任务 #42（ owner 已认领）
- 性质：**只读源码实证**。未改任何源码/配置/Migration/DB，未连生产/真实 Provider/资金，未跑全量测试。
- 权威源：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`；以 `apps/web/src`（ConsoleShell/Tailwind 新版后台）为准。
- 输入：`PARTIAL_56_CLASSIFICATION.md`、`IMPLEMENTED_NOT_VERIFIED_8_ACCEPTANCE.md`、`PHASE37_PRODUCT_ACCEPTANCE_MATRIX.md`。
- 口径：前端只判断「页面存在」vs「已接真实 API」。**静态 cfg.rows / cfg.stats 一律不算真实接线**；`REAL_ENDPOINTS` 命中且 `!DEMO_MODE` 才算表格数据走真实 API。SKIP 不算 PASS，INTERNAL_SIMULATION 不算 LIVE。`COMMERCIAL_RELEASE = NOT_READY` 不变。
- 分类：A=源码完整仅缺产品级 E2E/浏览器/负向证据；B=冻结边界内可用内部代码补齐的纯内部缺口（假按钮/静态冒充/未接线的真实 API/死链）；C=受真实 Provider/资金/法律/授权阻断。

---

## 0. 全局前端接线机制（判定依据，先读）

| 机制 | 文件:行号 | 说明 |
|---|---|---|
| `SimpleTablePageView` 真实/静态分流 | `apps/web/src/components/domain/SimpleTablePageView.tsx:160-183` | `realMode = !DEMO_MODE && Boolean(spec)`（:162），`spec = REAL_ENDPOINTS[cfg.title]`（:161）；表格行真实来自 `useApiList`（:163-178）。但 **`cfg.stats` 永远静态渲染（:195-199）**，无论 realMode。 |
| 静态兜底文案 | `SimpleTablePageView.tsx:179-183` | 无 spec 时明示「此页面尚无经核实的真实后端列表接口，未展示演示数据，也未伪装为已完成」——诚实标注，不算真实接线。 |
| `REAL_ENDPOINTS` 白名单 | `SimpleTablePageView.tsx:14-140` | 仅登记的 title 走真实 API（如 商户管理:134、运营报表:123、用户管理:98、风险中心:88、通知中心:59、通知管理:108、角色权限:124、工单处理:129、财务账本:93、对账观察:139）。 |
| API 白名单 | `apps/web/src/lib/api-endpoints.ts` | 所有端点集中登记；本报告引用的 `API_PATHS.*` 均在此文件可解析。 |
| 请求封装 | `apps/web/src/lib/api-client.ts:69-146`、`apps/web/src/lib/use-api-list.ts:127` | `apiGetWithRetry` / `useApiDetail(path, enabled)` / `useApiList`；同源 `/api/v1` + rewrites（`apps/web/next.config.mjs:7-9`，上游 `API_UPSTREAM` 默认 `127.0.0.1:3102`）。 |
| 鉴权跳转 | `apps/web/src/middleware.ts:1-33` | 仅检查 httpOnly cookie 存在与否，**不影响官网/公开站**（matcher 仅 `/dashboard/:path*`、`/platform/:path*`），权限由服务端守卫裁决。 |
| 金额纪律 | `apps/web/src/lib/utils.ts:12-24` | `formatMoney(amount, currency='USD', locale='en-US')` 用 `Intl.NumberFormat`；前端只做 minor/100 + 显式币种展示，不跨币种计算。 |

---

## 1. 重点项：STORE-006 / STORE-007 行号级实证（ChatGPT 明确要求）

### STORE-006 SEO 与搜索 — 分类 B（内部缺口，sitemap 缺失）
- ① PRD：STORE-006；② 页面路径：`/w/[slug]`（W3 已发布站）、`/s/[slug]`（静态店铺）、`(marketing)` 官网。
- ③ 真实调用：
  - `app/(buyer)/w/[slug]/page.tsx:19` `api.getPublicWebsite(slug)` → `GET /public/websites/:slug`（真实内部 API，RSC 直调）。
  - SEO 字段读取：`apps/web/src/lib/w3/api.ts:389-409` `SiteSettings{seoTitle,seoDescription,ogImage,favicon,themePreset}` + `getSettings()` → `GET /website/:websiteId/settings`（`API_PATHS.website.website_websiteId_settings_get`）。
  - W3 质量检查含 SEO 基础项：`apps/web/src/lib/w3/quality.ts:33`（图片 alt 无障碍/SEO 提示，明确「不冒充后端校验，也不冒充 SEO 评分」:6）。
- ④ 后端 Controller：website settings / public website 投影（w3-lead 负责模板引擎 API，本报告只查店铺前台页面）。
- ⑤ 测试证据：`docs/internal-readiness/phase16/P16_HISTORY_VERIFICATION.md:53-56`（STORE-006 引用核实：robots 2 文件命中、sitemap 0 命中）；`F_QA_AUDIT/01_TEST_COVERAGE_MATRIX.md:137` STORE-006=BASELINE_ONLY_PENDING_IMPLEMENTATION / NOT_RUN；`F_QA_AUDIT/08_INDEPENDENT_FINAL_AUDIT.md:89,101` 归为历史 PRD 范围与实现差距，非本轮回归。产品级 E2E：**无**（无 sitemap/robots 路由；`find app -iname 'sitemap*' -o -iname 'robots*'` = 0）。
- ⑥ 缺口：**sitemap.ts / robots.ts 在 `apps/web/src/app` 及全库均不存在**（本轮实测 `find` 0 命中，与历史报告一致）；官网根 `app/layout.tsx:4-9` 仅有 title/description，无 openGraph/robots/sitemap；无站内搜索 API 接线。
- ⑦ 分类依据 B：sitemap/robots 是可用 Next.js App Router 约定（`app/sitemap.ts`/`app/robots.ts`）内部补齐的纯缺口，不触碰冻结边界，不需真实 Provider/资金。
- ⑧ 闭合方案 + 验收：在 `apps/web/src/app/` 增 `sitemap.ts`（基于已发布站点/公开路由生成）与 `robots.ts`（指向 sitemap）；官网 layout 补 openGraph/metadataBase。验收：构建后 `GET /sitemap.xml`、`GET /robots.txt` 均 200 且内容诚实（不含虚构 URL）；补 qa 浏览器 E2E。涉及文件：`apps/web/src/app/sitemap.ts`（新）、`apps/web/src/app/robots.ts`（新）、`app/layout.tsx:4`。

### STORE-007 品牌主题 — 分类 B（主题预设已接，深度定制有限）
- ① PRD：STORE-007；② 页面路径：`/w/[slug]`、`/w/[slug]/[pageSlug]`（W3 Editor 由 `/dashboard/website/editor/*` 进入，模板引擎归 w3-lead，此处只查渲染消费端）。
- ③ 真实调用与主题消费：
  - `app/(buyer)/w/[slug]/page.tsx:22-25` 将 `res.data.themeTokens` 作为 `theme` 传给 `<PublicSiteResponsive>`（source='live'）；演示站回退 :38 `demoData()`。
  - W3 主题编辑：`components/w3/LeftPanels.tsx:1209-1283`（themeTokens 面板：颜色/圆角/字体，随草稿提交）。
  - 主题渲染：`components/w3/Canvas.tsx:7,354` `themeStyle(state.theme)`；定义于 `apps/web/src/lib/w3/render.ts`（`themeStyle` 导出）。
  - 主题预设字段：`lib/w3/api.ts:396` `themePreset`、`:389-409` `SiteSettings`。
- ④ 后端 Controller：website settings（w3-lead 负责引擎 API）。
- ⑤ 测试证据：`F_QA_AUDIT/01_TEST_COVERAGE_MATRIX.md:138` STORE-007=BASELINE_ONLY_PENDING_IMPLEMENTATION / NOT_RUN；`P16_REQUIREMENT_TRACEABILITY_MATRIX.md:48` 主题预设与站点设置实现、深度品牌定制有限。产品级 E2E：**无**（无浏览器实测截图）。
- ⑥ 缺口：主题 token 的读取/编辑/渲染链路源码完整且真实，但**缺「品牌主题预设切换→已发布站生效」的产品级浏览器证据**；深度定制（自定义字体上传等）未见实现。
- ⑦ 分类依据 B：属于内部功能/证据缺口，冻结边界外，可内部补预设与证据；不涉及真实资金/Provider。
- ⑧ 闭合方案 + 验收：补 themePreset 预设列表接口消费与切换 UI（若后端已提供则仅前端接线），补 qa 浏览器 E2E（改主题→发布→`/w/[slug]` 呈现新主题截图）。涉及：`components/w3/LeftPanels.tsx:1209`、`lib/w3/api.ts:396`、`lib/w3/render.ts themeStyle`。与 w3-lead 协调避免重复（w3 查引擎 API，本报告查前台消费）。

> 与 w3-lead 边界：`/w/[slug]/[pageSlug]/page.tsx`、`components/w3/{Canvas,EditorApp,registry}` 的模板引擎 API 归 w3-lead；本节只实证前台页面对 themeTokens/seoTitle 的**消费端**，不重复引擎内部。

---

## 2. 56 项 PARTIAL 逐项前端实证

> 统一说明：多项平台页为 `SimpleTablePageView` + `lib/{admin,console,merchant}-pages.ts` 配置。判定规则见 §0：**表格行**有 `REAL_ENDPOINTS` 命中且非 DEMO 才算真实接线；**cfg.stats / cfg.rows** 恒为静态示例值（不算真实接线，且多为历史「静态 Stat 冒充」缺口）。

### ADM-002 商户与账户管理 — B（表格已真实接线，静态 Stats 残留）
- 页面：`/platform/merchants`、`/platform/merchants/[id]`、`/platform/users`。
- 组件:行号：`merchants/page.tsx:19` useApiList；`merchants/[id]/page.tsx:13` useApiDetail + `:61` apiPost 状态变更（reason+confirmPassword）；`users/page.tsx` → SimpleTablePageView(cfg usersPage)。
- 真实 API：`GET /platform/merchants`（REAL_ENDPOINTS 商户管理:134-138）、`GET /platform/merchants/:id`、`POST /platform/merchants/:id/status`、`GET /platform/ops/users`（用户管理:98-102）。
- 静态冒充：`lib/admin-pages.ts:139-155` usersPage stats(注册用户12,840…)与 rows 为静态；realMode 下表格行被真实数据替换但 **stats 仍静态显示**（§0）。
- 缺口：静态 stats 未接服务端；KYB 资料桥接不完整。测试：QA 08 §5 无产品级 E2E。
- 分类 B：内部缺口。闭合：把 stats 改接 dashboard/merchants 汇总字段或标注「示例」；补商户状态变更浏览器 E2E（含 reason/step-up 负向）。不触冻结边界。

### ADM-003 国家与费率政策台 — B（无独立页面/端点）
- 页面：无独立 `/platform/countries` 或费率政策页；能力入口在 `/platform/settings` 的 `PlatformFeeRulesPanel`（`settings/page.tsx:104-106`）。
- 组件:行号：`components/domain/PlatformCapabilityPanels.tsx`（FeeRulesPanel）；静态 `lib/admin-pages.ts:158-173` plansPage（套餐/费率 v7）无对应路由挂载。
- 真实 API：分类文件标「无独立 HTTP 端点/仅源码或领域实现引用」；前端**未接**真实费率政策端点。
- 缺口：国家政策台与 capability registry 页面缺失；费率仅能力横幅/静态展示。测试：无。
- 分类 B（但需后端配合确认端点）：纯内部 UI/接线缺口；若有内部费率 API 则前端补页接线。闭合：确认后端端点→补页面+真实接线+浏览器 E2E；若无端点则标 NO_ENDPOINT（不得伪造）。

### ADM-005 运营看板与风险队列 — B（看板真实，风险队列静态）
- 页面：`/platform`（总览）、`/platform/risk`。
- 组件:行号：`platform/(console)/page.tsx:52` useApiDetail(platform_dashboard_get)；`risk/page.tsx` → SimpleTablePageView(cfg riskPage)。
- 真实 API：`GET /platform/dashboard`（page.tsx:52，字段 merchant_total/order_total/payment_mode/recent_*，D-01/D-02 已去静态假数据）；`GET /platform/risk`（REAL_ENDPOINTS 风险中心:88-92）。
- 静态冒充：`lib/admin-pages.ts:104-120` riskPage stats（高风险商户3/SLA预警2）与 rows 静态，banner 明示「无可用评分（不代表无风险）…BLOCKED」；realMode 表格行真实，stats 静态。
- 缺口：独立风险规则/评分未接公开 API；静态 stats。测试：无产品级 E2E。
- 分类 B：内部缺口。闭合：stats 接服务端或标注示例；风险评分 API 接入后解除 BLOCKED；补看板/风险浏览器 E2E。

### ADM-006 功能开关与紧急关闭 — B（已真实接线，非布尔键只读）
- 页面：`/platform/settings/feature-flags`（另 `/platform/settings`）。
- 组件:行号：`feature-flags/page.tsx:22` isBooleanValue、`:29` reasonOk（≥3字符）、`:27` useApiList(platform_ops_settings_get)、`:62` apiPut(platform_ops_settings_key_put)、`:70` 非布尔键只读徽标。
- 真实 API：`GET /platform/ops/settings`、`PUT /platform/ops/settings/:key`（真实内部 API，带 reason 审计）。
- 静态冒充：无（键/值来自服务端，:35 明示）。缺口：统一开关中心/紧急关闭的全局编排未见；缺浏览器 E2E。
- 分类 B：内部缺口。闭合：若需全局 kill-switch 需产品定义；补 true/false 写入 + 非布尔键只读 + 负向（reason<3 禁用）E2E。不触冻结边界。

### AN-001 业务事件分析 — B（治理报表 ApiTable 真实，示例口径）
- 页面：`/dashboard/reports`、`/platform/reports`。
- 组件:行号：`dashboard/reports/page.tsx:23` useApiDetail(overviewPath)、`:57` ApiTable path=/merchant/reports/ops/governance；`platform/reports/page.tsx` SimpleTablePageView(cfg platformReportsPage) + `:5-7` REPORTING_MOCK_WARNING；`console-pages.ts:211-228` platformReportsPage。
- 真实 API：`GET /merchant/reports/overview`（本轮已修 2×400，from/to UTC）、`GET /merchant/reports/ops/governance`、`GET /platform/dashboard`（REAL_ENDPOINTS 运营报表:123）。
- 静态冒充：platformReports stats（活跃商户142/GMV $96,850）静态；报表页明确「示例口径不代表营收」。缺口：业务事件分析维度/图表未产品化。测试：无。
- 分类 B。闭合：接服务端聚合字段替换 stats；补报表浏览器 E2E（含空数据/错误态）。

### AN-002 商户经营报表 — B
- 页面/组件/API：同 AN-002 的 `/dashboard/reports`（overviewPath + governance ApiTable，`dashboard/reports/page.tsx:23,57`）。
- 缺口：经营分析（获客/激活/留存）图表未产品化；REPORTING_MOCK_WARNING 明示示例。分类 B，闭合同 AN-001。

### AN-003 平台运营报表 — B
- 页面/组件：`/platform/reports` → platformReportsPage（`console-pages.ts:211`），REAL_ENDPOINTS 运营报表→`/platform/dashboard`（`SimpleTablePageView.tsx:123`）。
- 缺口：stats 静态、指标少；分类 B，闭合接服务端聚合字段 + E2E。

### AUTH-001 邮箱注册与唯一身份 — B（已真实接线）
- 页面：`/register`（`(marketing)/register/page.tsx:10` → AuthForm mode=register）、`/login`。
- 组件:行号：`components/marketing/AuthForm.tsx:17,23` endpoints(auth_login_post/auth_register_post)、`:42` payload(email/password/merchantName)、`:44` apiPost、`:48-50` 成功后跳 /dashboard。
- 真实 API：`POST /auth/register`（`api-endpoints.ts:33`）、`POST /auth/login`。后端 `auth.controller.ts:27-65` 真实存在。
- 缺口：邮箱验证/滥用防护（见 AUTH-002）未落地，非完整账户闭环；DEMO_MODE 分支需核。测试：无产品级 E2E。分类 B。闭合：补注册→验证→唯一身份浏览器 E2E 与负向（重复邮箱/弱密码）。

### AUTH-002 邮箱验证与滥用防护 — B?（前端无专门 UI）
- 页面：`/dashboard/settings/account`（account-security 能力横幅）；无独立验证页。
- 组件:行号：`dashboard/settings/account/page.tsx:14` auth_me_get、`:38-41` MFA/会话按钮（邮箱验证/滥用防护无对应按钮）。
- 真实 API：后端 `account-security.controller.ts:71-125`（verification/reset request+confirm）存在，前端未接。缺口：前端验证/滥用 UI 缺失。分类 B?（前端侧为 B，真实邮件送达属 C 外部阻断，详见 SECURITY_EVIDENCE）。闭合：补验证请求/确认 UI 接线 + 隔离 E2E；真实邮件送达标 BLOCKED_EXTERNAL。

### AUTH-004 多因素认证 — A→B（MFA 按钮已接，缺产品级证据）
- 组件:行号：`dashboard/settings/account/page.tsx:38` auth_mfa_enroll_post、`:39` auth_mfa_confirm_post、`:40` auth_mfa_unbind_post、`:41` auth_sessions_revoke_all_post，均 AsyncButton + onSuccess reload。
- 真实 API：4 个 auth MFA 端点（白名单可解析）。缺口：MFA enforce 受授权约束（冻结边界，不擅自开）；缺 enroll/confirm/unbind 浏览器 E2E。分类：前端接线源码完整= A 候选（需 qa 实测），但 enforce 开关属授权边界。闭合：补 E2E，不翻 MFA_ENFORCEMENT_MODE。

### AUTH-005 密码重置与账户恢复 — B?（前端无 UI）
- 页面：无 `/forgot-password` / `/reset` 路由（find 确认）。后端 `account-security.controller.ts:107-125` 有 request/confirm。
- 缺口：前端页面缺失。分类 B（前端缺口）+ C（真实邮件送达）。闭合：补重置请求/确认页接线 + 隔离 E2E。

### AUTH-006 账户资料与联系方式变更 — B（profile 已真实接线）
- 组件:行号：`dashboard/settings/profile/page.tsx:15` useApiDetail(merchant_profile_get)、`:40` apiPatch(merchant_profile_patch)。真实 API：`GET/PATCH /merchant/profile`。缺口：缺浏览器 E2E。分类 B（偏 A：源码完整）；闭合补 E2E。

### AUTH-007 账号限制与申诉 — B（平台侧状态变更已接）
- 组件:行号：`platform/(console)/merchants/[id]/page.tsx:61` apiPost status（suspend/activate，reason+confirmPassword）。缺口：商户侧申诉入口未见；分类 B；闭合补申诉页/E2E。

### AUTH-008 数据导出与账户关闭 — B?（前端无 UI；租户级属 TEN-007）
- 页面：无导出/关闭前端入口（find 未见）。后端 account-lifecycle 有个人账户编排（backend-lead 实证）。分类 B?（前端缺页）+ 租户级 C 待确认。闭合：确认 API 后补页，禁止用个人账户生命周期冒充租户导出。

### BUY-010 本地化显示 — B（币种来自服务端，语言/时区本地化缺失）
- 页面：`/s/[slug]`、`/cart/[cartId]`、`/checkout/[slug]/[productId]`、`/pay/[orderNo]`、`/buyer/orders`。
- 组件:行号：`(buyer)/cart/[cartId]/page.tsx:187,292-297` currency+formatMoney；(buyer)/order/[orderNo]/page.tsx:276,320,330 同；`lib/utils.ts:12-24` formatMoney(locale='en-US' 默认)。
- 真实 API：币种 `pricing_currency` 均来自服务端返回（非前端伪造）。缺口：**无 i18n 配置**（find i18n/locale/messages = 0）、无 `/zh` 路由（分类文件列的 /zh 实际不存在）、无用户时区切换（`Intl` locale 硬编码 en-US）；金额按币种分列已合规。分类 B。闭合：补语言/时区偏好 UI + locale 传递，金额纪律保持；补本地化显示 E2E。

### CAT-004 数字商品文件关联 — B（文件 ApiTable 真实）
- 组件:行号：`dashboard/products/[id]/page.tsx:50` ApiTable path=/files；`dashboard/files/page.tsx` SimpleTablePageView(filesPage, endpoint /files `SimpleTablePageView.tsx:32`)。真实 API：`GET /files`。缺口：关联编辑/扫描状态写操作；分类 B；闭合补关联 UI + E2E。

### CAT-005 委托服务需求表单 — A（表单真实接线，缺 E2E）
- 页面：`/dashboard/products/new`、`/dashboard/products/[id]/edit`。
- 组件:行号：`dashboard/products/new/page.tsx:9-11` ProductForm(mode=new)；`components/domain/ProductForm.tsx:14` type=digital|service、`:131-140` 类型选择（委托服务=按里程碑交付）、`:65` apiPost(products_post)、`:66-67` apiPatch(products_id_patch)。
- 真实 API：`POST /products`、`PATCH /products/:id`。缺口：委托服务「需求表单」专属字段（里程碑/修改额度）是否在 payload（:57 type 字段存在，细粒度需求字段待产品确认）；缺 E2E。分类 A/B 边界（源码基本完整）；闭合补 E2E + 需求字段核对。

### FEE-006 退款、取消与费用冲回 — C（原判维持，资金语义）
- 页面：`/dashboard/refunds`、`/platform/refunds`、`/pay/[orderNo]`。
- 组件:行号：`dashboard/refunds/page.tsx:32` ApiTable /merchant/refunds；`platform/(console)/refunds/page.tsx:24,40-42` 真实 review/decision/resolve_unknown（含 confirmPassword+evidenceSha256）；`platform/(console)/settings/page.tsx` FEE 横幅。
- 真实 API：`GET /merchant/refunds`、`POST /platform/refunds/:id/{review,decision,resolve-unknown}`。缺口：**费用冲回/资金划拨属真实资金语义**，冻结（payment-state-machine 冻结哈希），不可内部闭合。分类 C。闭合：仅可做观察/审批 UI 的产品级 E2E，资金冲回需授权。

### FILE-006 容量与滥用保护 — B
- 页面：`/dashboard/files`、`/files`。组件:行号 `SimpleTablePageView.tsx:32` /files。真实 API `GET /files`；后端 ClamAV 为外部阻断（见 SEC/DATABASE EVIDENCE）。缺口：容量配额 UI/滥用保护前端未见；分类 B（前端 UI）+ C（真实扫描外依赖）。闭合：补配额展示（接服务端），真实 ClamAV 标 BLOCKED_EXTERNAL。

### FIN-003 三方对账 — B（本轮 Phase36 已接线，缺 E2E）
- 页面：`/platform/reconciliation`。
- 组件:行号：`reconciliation/page.tsx:2,45` 引入 ReconciliationDifferencesPanel、`:26` apiDeps 含 differences；`components/domain/ReconciliationDifferencesPanel.tsx:54` `GET /platform/reconciliation/differences?tenantId=…&limit=100`、`:57` useApiList(listKeys differences)、`:13` OBSERVATION_ONLY、`:70` 必须显式租户作用域。
- 真实 API：`GET /platform/reconciliation/differences`（显式 tenantId，未选不发请求）+ `GET /platform/ledger`。缺口：产品级 E2E（未选租户不发请求、选租户后差异渲染）；分类 B（源码完整偏 A）；闭合补浏览器 E2E（含跨租户负向）。

### FIN-004 财务审批与职责分离 — B
- 页面：`/platform/ledger`、`/dashboard/settlement`、`/platform/refunds`。组件:行号 `platform/(console)/refunds/page.tsx:40-42`（maker-checker + confirmPassword）、`SimpleTablePageView.tsx:93` 财务账本 /platform/ledger。真实 API：ledger + refunds 审批。缺口：职责分离的完整审批链 E2E；分类 B；闭合补审批链 E2E。

### FIN-005 财务导出与期间锁定 — B?（前端无导出页）
- 页面：无导出/期间锁前端（分类文件标「无财务导出与期间锁定 API」）。缺口：前端导出页缺失 + 后端 API 待 backend-lead 确认。分类 B?；闭合确认端点后补页接线。

### FIN-006 差异工单与升级 — B?（观察页有，工单动作无）
- 页面：`/platform/reconciliation`（只读观察）。缺口：差异→工单升级动作前端无（OBSERVATION_ONLY 明示不可开单）；分类 B?（需产品定义是否允许内部工单）。闭合：若授权则补工单接线，保持只读口径不伪造资金动作。

### GEO-006 语言、币种与时间本地化 — B（同 BUY-010）
- 前端证据：见 BUY-010（无 i18n、locale 硬编码 en-US、币种服务端）。时间：各页 UTC 存储/用户时区显示的产品声明（如 `dashboard/fulfillment/page.tsx:23`），未见实际时区切换实现。分类 B；闭合补 locale/timeZone 偏好 UI + E2E。

### NOT-002 通知队列与送达日志 — B（表格真实，stats 静态）
- 页面：`/dashboard/notifications`、`/platform/notifications`、`(buyer)/notifications`。
- 组件:行号：`dashboard/notifications/page.tsx:1-6` SimpleTablePageView(notificationsPage)；`platform/(console)/notifications/page.tsx:1-6`；`(buyer)/notifications/page.tsx:27-28` useApiList(buyer_ops_notifications_get)；`SimpleTablePageView.tsx:59` /merchant/ops/notifications、`:109` /platform/ops/notifications。
- 真实 API：`GET /merchant/ops/notifications`、`GET /platform/ops/notifications`、`GET /buyer/ops/notifications`。
- 静态冒充：`lib/merchant-pages.ts:39-50`、`lib/admin-pages.ts:175-190` stats（未读7/今日投递3,420）静态。缺口：送达日志/DLQ 详情前端未细化；分类 B；闭合接服务端统计 + E2E。真实邮件/短信送达属 C（NOT-003）。

### ONB-001 商户资料表单 — B（profile 真实，KYB 模拟）
- 组件:行号：`dashboard/settings/profile/page.tsx:15` merchant_profile_get、`:40` merchant_profile_patch；`dashboard/settings/identity/page.tsx:22` merchant_kyb_status_get、`:61` ApiTable /merchant/kyb/history。
- 真实 API：`GET/PATCH /merchant/profile`、`GET /merchant/kyb/status`、`GET /merchant/kyb/history`。身份页已标 INTERNAL_SIMULATION/NOT_PERFORMED/NOT_LIVE（Phase37 CR-18 已修）。缺口：KYB 真实核验属外部；分类 B（表单内部）；闭合补资料表单 E2E，KYB 保持模拟标注。

### ONB-002 平台审核工作流 — B（商户详情状态变更真实）
- 组件:行号：`platform/(console)/merchants/[id]/page.tsx:13,61`；`platform/(console)/identity/cases/page.tsx` SimpleTablePageView(→/platform/identity/cases，`SimpleTablePageView.tsx:64`)。真实 API：merchant status POST + identity cases。缺口：审核工作流完整状态机 E2E；分类 B；闭合补审核 E2E（含 rejected/补件负向）。

### ONB-004 商品类别准入 — A（分类文件标 A；源码完整缺 E2E）
- 前端：`dashboard/products/new/page.tsx` ProductForm type 选择；capability 准入横幅。缺口：产品级 E2E；分类 A；闭合补准入类别浏览器 E2E。

### ONB-005 复审与申诉 — B?（无专门 UI）
- 缺口：复审/申诉前端入口未见；分类 B?；闭合确认后端端点后补页。

### OPS-001 应用与基础设施监控 — B（system NOOP 静态）
- 组件:行号：`platform/(console)/system/page.tsx:18,22-30` 四项 Stat 均标 NOOP/INTERNAL_SIMULATION、明示「未接真实探针」。缺口：真实监控探针接线；分类 B（前端标注已诚实，接真实 API 属内部）；闭合接 health/metrics API 后替换 NOOP，补 E2E。

### OPS-002 关键业务告警 — B（同上 NOOP）
- 同 OPS-001 system 页 NOOP 标注。缺口：告警订阅/规则 UI + 真实 API；分类 B；闭合补告警接线 + E2E。

### OPS-006 容量与成本管理 — B（system/ops tasks）
- 组件:行号：`platform/(console)/ops/tasks/page.tsx:27` ApiTable /platform/ops/outbox；system 页 NOOP。缺口：容量成本工具缺失（分类文件标「无容量成本管理工具」）；分类 B；闭合接服务端容量数据 + E2E。

### ORD-005 委托履约阶段 — B（履约列表真实，写操作 BLOCKED）
- 组件:行号：`dashboard/fulfillment/page.tsx:59` ApiTable /merchant/fulfillment/orders、`:27-30` CapabilityBanner(BLOCKED_MIGRATION_0043)、`lib/mock-data` serviceStates 仅状态机示意。真实 API：`GET /merchant/fulfillment/orders`。缺口：交付/验收写操作 BLOCKED；分类 B（读面已接）+ C（写操作冻结语义 fact.to）。闭合补只读履约 E2E；写操作需授权不绕 fact.to。

### ORD-007 验收与自动完成 — A/B（8 项未验证之一；受 fact.to 冻结约束）
- 前端：`dashboard/fulfillment/page.tsx:59` 只读列表；无自动完成写按钮（冻结）。真实 API：履约只读。缺口：验收→自动完成的 E2E（须经唯一履约出口 fact.to）；分类：前端只读= A 候选，写操作= C 冻结边界。闭合补只读 E2E，不新增第二出口。

### ORD-009 退款申请与售后入口 — B（退款列表真实）
- 组件:行号：`dashboard/refunds/page.tsx:32` /merchant/refunds；`(buyer)/refunds/page.tsx:61-62` apiGet(buyer_refunds_refundId_get)；`(buyer)/pay/[orderNo]/dispute/page.tsx` 争议入口。真实 API：refunds 读 + buyer 查询。缺口：申请提交完整链路 E2E；分类 B；闭合补 E2E。

### ORD-010 订单沟通与争议 — B（争议详情真实）
- 组件:行号：`platform/(console)/disputes/[id]/page.tsx:41-43` apiPost(under_review/resolve/close)、`:14` useApiDetail；`disputes/page.tsx:16` /platform/ops/disputes。真实 API：争议状态机。缺口：订单沟通 UI；分类 B；闭合补沟通/争议 E2E。

### PAY-003 商户支付资格闸门 — B（provider 状态真实）
- 组件:行号：`dashboard/settings/provider/page.tsx:28-29` provider_account_get + binding_get、`:61` binding_activate_post。真实 API：provider account 读 + 激活。缺口：资格闸门规则的产品化；分类 B；闭合补闸门 E2E（不接真实 Provider）。

### PAY-008 部分退款与全额退款 — C（资金语义，原判维持）
- 组件:行号：`platform/(console)/refunds/page.tsx:40-42`（review/decision/resolve_unknown 含证据/确认）；分类文件标 C。缺口：真实资金退款冲回属资金语义冻结。分类 C；闭合仅可做审批 UI E2E，资金动作需授权。

### PAY-014 支付密钥和环境隔离 — B（前端配置展示）
- 组件:行号：`platform/(console)/settings/page.tsx:23,77` platform_ops_settings（真实配置读写）；deployment-environment 后端。缺口：环境隔离前端标识；分类 B（前端横幅/标识）；闭合补环境标识 E2E，密钥管理归 SECURITY。

### SEC-001 安全开发生命周期 — B?（前端只读视图，主判归 SECURITY）
- 页面：`/platform/roles`（角色权限）、`/platform/audit`（权限审计）。组件:行号：`roles/page.tsx` SimpleTablePageView(platformRolesPage，`console-pages.ts:232+`)、`audit/page.tsx` SimpleTablePageView(auditPage，`admin-pages.ts:192-207`)；REAL_ENDPOINTS 角色权限→/platform/ops/users(:124)、审计查询→/platform/audit(:104)。真实 API：users/audit 列表。缺口：SDL 流程非前端可闭合；分类 B?（前端无实质缺口）。闭合：security-lead 主判，前端补只读 E2E。

### SEC-002 认证和授权防护 — B?（前端只读视图/账户安全按钮）
- 页面/组件:行号：`platform/(console)/roles/page.tsx`（platformRolesPage，REAL_ENDPOINTS→/platform/ops/users `SimpleTablePageView.tsx:124`）、`dashboard/settings/account/page.tsx:14,38-41`（MFA/会话写按钮）。真实 API：users 列表 + auth MFA 端点。缺口：权限负向（D1-D13）与冻结 guard 属安全域；分类 B?。闭合：security-lead 主判权限负向，前端补角色只读 E2E。

### SEC-003 输入、输出与网络安全 — B?（前端无专门页面）
- 页面：`/platform/roles`（只读）；输入校验主要在表单组件（`components/marketing/AuthForm.tsx:100-115`、ProductForm）。真实 API：无专门安全端点前端调用。缺口：输出编码/XSS 防护属安全域与 W3 registry（`components/w3/registry.ts:1104` 有 script/javascript 正则，归 w3-lead）；分类 B?（前端无实质缺口）。闭合：SECURITY_EVIDENCE 主判。

### SEC-004 密钥、加密与敏感资料 — B?（前端不展示密钥）
- 页面：`platform/(console)/settings/page.tsx:23,77` platform_ops_settings（真实配置读写，deployment-environment 后端门控）。真实 API：`GET/PUT /platform/ops/settings`。缺口：密钥管理前端无展示（应避免展示）；分类 B?（前端无缺口，密钥属安全域）。闭合：SECURITY_EVIDENCE 主判，前端保持不展示敏感值。

### SEC-005 审计、防篡改与安全监控 — B?（审计表真实接线）
- 页面/组件:行号：`platform/(console)/audit/page.tsx` SimpleTablePageView(auditPage，`admin-pages.ts:192-207`)，REAL_ENDPOINTS 审计→/platform/audit（`SimpleTablePageView.tsx:104`）。真实 API：`GET /platform/audit`。缺口：审计防篡改/监控深度属安全域；分类 B?（只读视图已接，偏 A 待 E2E）。闭合：补审计查询浏览器 E2E，SECURITY 主判防篡改。

### SEC-006 隐私与数据主体权利 — B?（前端无专门页面）
- 页面：无数据主体权利（导出/删除）前端入口（同 AUTH-008/TEN-007）。真实 API：未见前端调用。缺口：DSR 前端页缺失 + 后端编排待确认；分类 B?/C。闭合：确认端点后补页（禁止个人账户冒充租户），SECURITY 主判。

### SEC-007 风险管理与滥用防护 — B?（风险中心 NO 评分）
- 页面：`platform/(console)/risk/page.tsx`（riskPage，`admin-pages.ts:104-120`，REAL_ENDPOINTS→/platform/risk `SimpleTablePageView.tsx:88`）；stats「可用评分 0」静态，banner 明示 BLOCKED。真实 API：`GET /platform/risk`。缺口：真实风险评分/滥用防护未接；分类 B?（前端只读已接）+ C（真实评分外依赖）。闭合：评分 API 接入后解除 BLOCKED + E2E，SECURITY 主判滥用防护。

### SUP-001 支持工单 — B（工单状态机真实）
- 组件:行号：`platform/(console)/tickets/[id]/page.tsx:40-45` apiPost(reply/assign/start/resolve/close/reopen)、`:14` useApiDetail；`dashboard/tickets/page.tsx` SimpleTablePageView(售后工单→/merchant/ops/tickets，`SimpleTablePageView.tsx:37`)；`(buyer)/support/new/page.tsx:31` apiPost(buyer_ops_tickets_post)；`(buyer)/support/tickets/page.tsx`。真实 API：ops tickets 全状态机。缺口：产品级 E2E；分类 B（偏 A）；闭合补工单全链路 E2E。

### SUP-002 客服角色和受控访问 — B（角色只读视图）
- 组件:行号：`platform/(console)/roles/page.tsx`（platformRolesPage）；客服角色定义归后端 RBAC。缺口：客服受控访问前端细化；分类 B；闭合补角色 E2E（与 SEC 协调）。

### SUP-003 工单 SLA 与升级 — B（工单状态机有，SLA 展示弱）
- 同 SUP-001 tickets 状态机。缺口：SLA 计时/升级前端展示未见；分类 B；闭合补 SLA 展示 + E2E。

### TEN-003 团队邀请 — B（邀请 CRUD 真实）
- 组件:行号：`dashboard/settings/team/page.tsx:20` useApiList(invitations_get)、`:84` resend_post、`:85` cancel_patch、`:107` invitations_post(email,role)。真实 API：`/merchant/team/invitations` 全套。缺口：产品级 E2E（含过期/重发负向）；分类 B（偏 A）；闭合补邀请 E2E。

### TEN-004 角色分配和撤销 — B（角色变更真实）
- 组件:行号：`dashboard/settings/team/page.tsx:19` members_get、`:54` members_userId_role_patch、`:59` members_userId_remove_patch。真实 API：team members role/remove。缺口：撤销后权限生效 E2E；分类 B（偏 A）；闭合补角色分配/撤销 E2E。

### SUB-001 套餐与功能 entitlement — B（订阅页真实接 entitlement）
- 组件:行号：`dashboard/settings/subscription/page.tsx:45-46` merchant_subscription_get、`:59-63` checkEntitlement → entitlement_get?feature。真实 API：`GET /merchant/subscription`、`GET /merchant/subscription/entitlement`。缺口：entitlement 执行的产品级 E2E；分类 B（偏 A）；闭合补权益判定 E2E。

### SUB-002 订阅生命周期与账单 — B（生命周期真实，账单 NOT_PRICED）
- 组件:行号：`subscription/page.tsx:48-49` events_get、`:118-119` POST subscription、`:147-148` transitions_post、`:190-200` billing Tab→UsageStatementPanel。真实 API：订阅 9 路由（后端 subscription.controller.ts 已实证）。账单：仅 `UsageStatementPanel.tsx:9-10,59,77-78` unpriced（NOT_PRICED/monetaryEffect NONE/INTERNAL_SIMULATION）。缺口：真实计费属 C（资金授权）；分类 B（生命周期内部）+ C（计费）；闭合补生命周期 E2E，账单保持 unpriced 诚实口径。

### SUB-003 套餐升级／降级／取消 — B（transitions 真实）
- 组件:行号：`subscription/page.tsx:55-57` transition 枚举(ACTIVATE/PAUSE/RESUME/CANCEL/EXPIRE)、`:147-148` transitions_post。真实 API：`POST /merchant/subscription/transitions`。缺口：plan-change 前端预览/执行 UI 未见（后端 previewPlanChange/applyPlanChange 存在）；分类 B；闭合补 plan-change UI 接线 + E2E。

### SUB-004 套餐权限执行 — B（entitlement 服务端裁决）
- 组件:行号：`subscription/page.tsx:87` CapabilityBanner 明示「权益一律由 GET /merchant/subscription/entitlement 服务端裁决，前端不绕过」。真实 API：entitlement_get。缺口：权限执行的产品级 E2E（负向：无权益拒绝）；分类 B（偏 A）；闭合补权益执行/拒绝 E2E。

### STORE-006 / STORE-007 — 见 §1（重点行号级实证）。

---

## 3. 8 项 IMPLEMENTED_NOT_VERIFIED 补前端证据

| ID | 前端页面/组件:行号 | 真实前端 API | 前端状态 | 分类 | 闭合 |
|---|---|---|---|---|---|
| FEE-007 费率模拟与审计 | 无专门前端模拟页；`platform/(console)/settings/page.tsx:104-106` FeeRulesPanel | 未见费率模拟端点前端调用 | 仅能力面板/静态 | B（前端缺页）/C（真实费率审计待后端） | 补费率模拟页接内部 API + E2E |
| NOT-003 通知偏好与退订 | `dashboard/settings/account` 无偏好 Tab；通知页仅列表 | 未见 preference/unsubscribe 前端调用 | 缺 UI | B（内部偏好 UI）/C（真实送达） | 补偏好/退订 UI + 隔离 E2E |
| OPS-003 事故管理 | `platform/(console)/incidents/page.tsx:32,42`、`incidents/[id]/page.tsx:16,42` | `POST /platform/ops/incidents` + `GET` + transitions_post（真实） | 真实接线，缺 E2E | A/B（源码完整偏 A） | 补事故创建→升级→关闭浏览器 E2E |
| ORD-007 验收与自动完成 | `dashboard/fulfillment/page.tsx:59`（只读） | `GET /merchant/fulfillment/orders` | 只读，写操作冻结 | A 候选 / C（fact.to 冻结） | 补只读 E2E，写操作需授权 |
| TEN-007 租户导出与关闭 | 无前端入口 | 未见租户导出/关闭 API 调用 | 缺 UI | B?/C（租户 API 待确认） | 确认 API 后补页，禁止个人账户冒充 |
| USAGE-001 资源事件计量 | `subscription/page.tsx` billing Tab→`UsageStatementPanel.tsx:59` | `GET /merchant/usage/bill` | unpriced 真实接线 | A（源码完整缺 E2E） | 补计量→statement 产品级 E2E |
| USAGE-002 额度、警告与超额 | 同上（前端无独立额度 UI） | 同上 unpriced statement | 额度/超额提示未前端展示 | A/B（缺额度 UI + E2E） | 补额度/超额展示 + E2E；真实计费属 C |
| USAGE-003 资源费用账单 | `UsageStatementPanel.tsx:9-10,77-78,144-145` | `GET /merchant/usage/bill`（NOT_PRICED/monetaryEffect NONE） | unpriced 真实接线 | A（内部）/C（真实计价） | 补 unpriced statement E2E，真实计价需授权 |

> USAGE-001~003 统一结论：前端仅接 **未计价用量对账单**（`UsageStatementPanel`，明确「不收费、不开票、非账单/支付历史」）；真实计价/账单属 C 资金授权。前端源码完整，缺口为产品级 E2E。

---

## 4. Phase33 遗留接线闭合核验（本轮前端视角）

| 项 | 文件:行号 | 状态 |
|---|---|---|
| 三方对账差异页 | `ReconciliationDifferencesPanel.tsx:54,57,13` + `reconciliation/page.tsx:2,45` | 已接线（显式 tenantId/OBSERVATION_ONLY），缺 E2E |
| PLAN_CATALOG | `subscription/page.tsx:54,108-119`（planId/POST subscription）；`admin-pages.ts:158-173` plansPage 静态无路由 | 部分：订阅 POST 真实；平台套餐目录静态未挂路由（B 缺口） |
| BILLING_HISTORY | `subscription/page.tsx:190-200` billing Tab→UsageStatementPanel（unpriced） | 已按 unpriced statement 接线，未冒充账单 |
| FEE_RULES | `platform/(console)/settings/page.tsx:104-106` PlatformFeeRulesPanel | 能力面板；规则详情/端点待确认（B?） |
| PLATFORM_PROVIDER | `platform/(console)/settings/page.tsx:104` PlatformProviderPanel | 能力面板；无真实 Provider（C 授权） |
| PLATFORM_SUBSCRIPTION | `platform/(console)/settings/page.tsx:106` PlatformSubscriptionPanel | 能力面板；订阅事实读来自 unified API（见 SUB） |
| GFG-151 平台静态 Stat/死链 | `platform/(console)/page.tsx:52,148` 去 148/美元硬编码、/platform/trust 死链改 /platform/disputes | 已闭合（静态数据去伪装、死链修复） |
| GFG-152 配置开关 true/false | `feature-flags/page.tsx:22,29,62,70` | 已闭合（非布尔键只读、reason≥3） |
| GFG-153 固定文案 | `system/page.tsx:18,22-30` NOOP 逐项标注；`subscription/page.tsx:80-87` INTERNAL_SIMULATION/NOT_LIVE | 已闭合（诚实标注） |

---

## 5. 前端可内部闭合汇总（供 Sprint 实施）

- **A（仅缺产品级 E2E/浏览器证据）**：ONB-004、AUTH-004(前端部分)、AUTH-006、CAT-005、FIN-003、ORD-007(只读部分)、SUB-001/003/004、USAGE-001/002/003(内部部分)、OPS-003。闭合动作均为补 qa 浏览器 E2E（含负向），不改源码或仅微调文案。
- **B（内部缺口，前端可补）**：STORE-006(sitemap/robots)、STORE-007(主题预设+证据)、ADM-002/003/005/006、AN-001/002/003、AUTH-001/002/005/006/007/008、BUY-010、CAT-004、FILE-006、FIN-004/005/006、GEO-006、NOT-002、ONB-001/002/005、OPS-001/002/006、ORD-005/009/010、PAY-003/014、SEC-001~007(只读 E2E)、SUP-001/002/003、TEN-003/004、SUB-002/003(plan-change)。其中多项为「表格已真实、仅 cfg.stats 静态冒充」——闭合最小动作是把 stats 接服务端或标注「示例」，并补 E2E。
- **C（外部/资金/授权阻断，前端不可内部闭合）**：FEE-006、PAY-008（资金语义）；USAGE-003/FEE-007 真实计费；NOT-002/NOT-003 真实邮件/短信送达；ORD-005/007 写操作（fact.to 冻结）；AUTH-004 MFA enforce；PAY-014/PLATFORM_PROVIDER 真实 Provider；FILE-006 真实 ClamAV；KYB 真实核验。前端对这些保持诚实标注（INTERNAL_SIMULATION/NOT_LIVE/BLOCKED），不得冒充 LIVE。
- **B?（待后端/安全确认端点后前端才能补页）**：ADM-003、AUTH-002/005/008、FIN-005/006、ONB-005、TEN-007、SEC-001~007 定性。

---

## 6. 边界声明
- 只读实证：未改任何源码/配置/Migration/DB；未连生产/真实 Provider/资金；未跑全量测试（本文件为前端视角证据，E2E 实测由 qa-lead 独立执行，未回报前一律不标 PASS）。
- 未把静态 `cfg.rows`/`cfg.stats` 冒充真实 API；未把 INTERNAL_SIMULATION 冒充 LIVE；未把 SKIP 计 PASS。
- STORE-006/007 已给行号级实证（§1），与 w3-lead 分工：本报告查店铺前台消费端，模板引擎 API 归 w3-lead。
- `COMMERCIAL_RELEASE = NOT_READY` 不变。提交 ChatGPT 独立审查，审查前不进入代码实施。
