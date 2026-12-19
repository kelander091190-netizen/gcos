# 07 — 已知问题与未解决事项

- 任务：`GCOS-OFFICIAL-WEBSITE-SOURCE-EXPORT-AND-REVIEW-001`

## 1. 交付阻塞（最高优先级）

| ID | 问题 | 状态 | 影响 |
|---|---|---|---|
| WEB-DELIV-001 | GitHub 集成令牌无写权限：`POST .../git/refs` 返回 `403 Resource not accessible by integration`，无法创建交付分支 | BLOCKED_AUTH | 独立分支推送与 Open PR **未完成**；需有效写权限 PAT / gh 会话 |
| WEB-DELIV-002 | 此前会话使用过的 PAT 已失效（401 Bad credentials），当前无可用的写凭据 | BLOCKED_AUTH | 同上 |
| WEB-DELIV-003 | 无法向外部 ChatGPT 直接发送审阅通知（通道未知） | BLOCKED_EXTERNAL | ChatGPT 独立审阅待 GitHub 交付完成后由创始人触发 |

按任务书："GitHub 认证失败时停止推送，不创建新仓库，不改仓库公开状态，不伪造 commit。" 已严格遵守。

## 2. 官网源码层面的已知问题（供 ChatGPT 审阅关注）

| ID | 问题 | 位置 | 说明 |
|---|---|---|---|
| WEB-001 | 联系表单使用占位邮箱 `support@gcos.example` | `components/marketing/ContactForm.tsx` | `.example` 为保留占位域名，非正式联系渠道；需创始人提供真实支持地址后替换 |
| WEB-002 | 套餐为演示占位（"演示价"） | `(marketing)/page.tsx` pricing 区块 | 无服务端套餐目录（`PLAN_CATALOG` 在 Core 中 0 命中）；正式商务条款未接入，符合 `COMMERCIAL_RELEASE: NOT_READY` |
| WEB-003 | "体验可视化编辑器" CTA 指向商户后台 `/dashboard/website/editor` | `(marketing)/page.tsx` 建站区块 | 属跨应用链接；独立官网包内该路径需登录跳转，非官网自身路由，非死链但需明确跳转预期 |
| WEB-004 | 登录/注册/联系表单依赖后端 API `/api/v1/**` | `AuthForm.tsx` + `next.config.mjs` | 本交付仅前端源码，未含后端；未配置 `API_UPSTREAM` 时表单提交失败（报错，非伪造成功） |
| WEB-005 | `support@gcos.example` 出现在以 `@gcos` 开头的字符串，易被密钥扫描误报 | `ContactForm.tsx:43,128` | 实为占位邮箱，非密钥/ secret；已核验 |
| WEB-006 | `next.config.mjs` 默认 `API_UPSTREAM=http://127.0.0.1:3102` | `next.config.mjs` | 本地开发默认值，非生产地址；生产须显式配置，勿将内网地址写死交付 |

## 3. 验证缺口（NOT_RUN，如实记录）

| ID | 项 | 原因 |
|---|---|---|
| WEB-VAL-001 | 桌面/移动响应式浏览器截图验证 | 隔离环境未做多分辨率视觉采集 |
| WEB-VAL-002 | 浏览器 console error 采集 | 未做真实浏览器加载的 console 采集 |
| WEB-VAL-003 | 独立 ESLint（`npm run lint`）与单元测试（`npm run test`） | 非交付门槛；Next.js 构建内置 lint/type 检查已通过 |

## 4. 范围边界（非缺陷，属设计取舍）

- 交付仅含官网前端源码；商户后台、平台后台、买家流程、W3 建站内核、后端 API、数据库均不在范围，未擅自扩大。
- `public/official/` 历史静态副本未纳入（非当前官网，见 05）。
- 权威工作区业务源码未作任何修改；所有整理在 `_website_export_staging` 隔离目录完成。
