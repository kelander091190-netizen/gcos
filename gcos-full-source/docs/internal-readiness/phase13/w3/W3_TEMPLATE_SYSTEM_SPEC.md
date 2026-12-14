# W3 Template System Spec

## 1. 模板定义
模板是完整站点结构，不是静态截图：包含 theme、settings、pages（slug/title/isHome/blocks）、schemaVersion、name、version 与不可变哈希。导入后进入 W3 草稿，可继续深度编辑。

## 2. 注册表
0039 新增 `website_template`：真实 tenant_id、RLS ENABLE+FORCE、tenant 隔离策略、SELECT/INSERT-only、无 UPDATE/DELETE。每次保存生成新版本行，不覆盖历史。

## 3. API
- `GET /website/templates`：列出当前租户模板。
- `POST /website/templates`：保存当前网站结构为模板（需 websiteId/name/slug）。
- `POST /website/templates/:templateId/import`：模板导入到指定 websiteId 的草稿；templateId 仅来自 URL 参数，服务端校验租户与哈希，不自动发布。

## 4. 初始方向
数字商品商店、数字服务工作室、插画师作品集、设计师作品集、Live2D/虚拟创作者主页、数字艺术展示、个人品牌网站、SaaS 落地页、专业工作室官网、创作者综合商业网站。

## 5. 边界
模板市场、评分、跨租户共享、模板版本回滚 UI 未启用；模板不等于视觉品质，最终公开页面仍需逐项视觉验收。
