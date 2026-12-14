# C_W3 03 · 模板中心与导出接线（G2）

> Phase36 · 缺陷 G2 修复：模板中心此前缺「导出」UI，后端端点已存在但前端未接线。

## 修改（C 组所有权内）
1. `apps/web/src/lib/w3/api.ts` 新增 `exportTemplate(websiteId)`：
   - 走真实 `GET /website/:websiteId/template/export`（`API_PATHS.website.website_websiteId_template_export_get` + `fillPath`）；
   - websiteId 由 URL 决定，tenant/user 由后端 SessionGuard 推导，前端不传；
   - `operationId=exporttemplate_website_websiteid_template_export`（api-endpoints.ts 已定义）；
   - 权限：后端 `@UseGuards(SessionGuard)` + `withTenant` RLS（导出只返回本租户站点，越权 404）；
   - 错误处理：非对象响应返回 `TEMPLATE_EXPORT_INVALID` 并保留 `request_id`；失败码/请求 ID 透传到 UI。
2. `apps/web/src/app/dashboard/website/templates/page.tsx` 新增 `exportSiteTemplate()` 与「导出模板 JSON」按钮（`data-template-action="export"`）：只下载真实接口返回内容，不本地伪造模板；busy/disabled 防重复；失败显示 `code · request_id`。
3. `apps/web/src/lib/w3/__tests__/phase30-template-center.test.ts` 新增 2 项测试：导出路径正确、以服务端数据原样返回、坏响应 fail-closed。

## 验证
- `npx tsc --noEmit`：EXIT 0。
- W3 单测：82/82 通过（template-center 文件 6/6）。
- 真实浏览器 E2E step 13：以已登录商户会话调用 `GET /website/:id/template/export` → HTTP 200，`version=1, pages=1, name=GCOS 网站模板`（真实导出对象）。
- 源码 SHA256：`api.ts` aabd90cd…db9316；`templates/page.tsx` 1d45f5b0…cf81d；测试 edf655bb…c6b42b。

## 模板中心其余能力（复核，均有真实 API）
list（gallery/own）、detail（`GET /templates/:id`）、预览/导入前校验（preflightTemplate）、分类/搜索（前端对真实数据过滤）、apply/import（`POST /templates/:id/import`，body 仅 websiteId）、copy（save 为自有）、version（详情展示）、rollback —— 详见 `01_PRODUCT_ARCHITECTURE.md` 第 7 节。
