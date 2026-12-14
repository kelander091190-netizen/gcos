# 01 — GCOS 正式官网源码盘点清单

- 任务：`GCOS-OFFICIAL-WEBSITE-SOURCE-EXPORT-AND-REVIEW-001`
- 权威源：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`
- 盘点方式：只读源码核验（team-lead 亲自执行，2026-12-14）
- 正式官网判定：`apps/web/src/app/(marketing)` 路由组（详见 `05_SOURCE_VERSION_AND_ORIGIN.md`）

## 1. 项目与框架

| 项 | 值 |
|---|---|
| 应用目录 | `apps/web`（权威工作区内） |
| 框架 | Next.js 15.5.29（App Router） |
| 运行时 | Node.js >= 22（实测 v22.23.4） |
| UI | React 19.3.1 + TypeScript 5.7 + Tailwind CSS 3.4 |
| 图标 | lucide-react 0.468 |
| 工具库 | clsx 2.1 / tailwind-merge 2.6 |
| 包管理 | pnpm（原 monorepo）；本交付为独立 npm/pnpm 项目 |

## 2. 官网入口与公开路由

| 路由 | 源文件 | 说明 |
|---|---|---|
| `/` | `src/app/(marketing)/page.tsx` | 首页（Hero / 定位 / 功能 / 流程 / 建站 / 套餐 / 合规 / CTA） |
| `/login` | `src/app/(marketing)/login/page.tsx` | 登录（AuthForm） |
| `/register` | `src/app/(marketing)/register/page.tsx` | 注册（AuthForm） |
| `/help` | `src/app/(marketing)/help/page.tsx` | 帮助中心（HelpCenter） |
| `/help/faq` | `src/app/(marketing)/help/faq/page.tsx` | FAQ（FaqList） |
| `/contact` | `src/app/(marketing)/contact/page.tsx` | 联系我们（ContactForm） |
| `/legal/[doc]` | `src/app/(marketing)/legal/[doc]/page.tsx` | 法律文档（动态段，不存在则 notFound） |
| 全局 404 | `src/app/not-found.tsx` | 未匹配路由 |

- 路由组布局：`src/app/(marketing)/layout.tsx`（SiteHeader + children + SiteFooter）。
- 根布局：`src/app/layout.tsx`（`lang="zh-CN"`，全局 metadata，引入 `globals.css`）。
- 首页注释声明路由契约仅上述 7 条；产品定位/功能/流程/套餐以锚点区块承载，不新造路由。

## 3. 组件

| 组件 | 文件 | 用途 |
|---|---|---|
| SiteHeader | `components/marketing/SiteHeader.tsx` | 顶部导航（含移动端菜单） |
| SiteFooter | `components/marketing/SiteFooter.tsx` | 页脚（含 Logo） |
| AuthForm | `components/marketing/AuthForm.tsx` | 登录/注册表单 |
| ContactForm | `components/marketing/ContactForm.tsx` | 联系表单 |
| FaqList | `components/marketing/FaqList.tsx` | FAQ 折叠列表 |
| HelpCenter | `components/marketing/HelpCenter.tsx` | 帮助中心搜索/分类 |
| Logo | `components/brand/Logo.tsx` | 品牌标识（next/image） |

## 4. 样式、设计 Token、字体与静态资源

- 全局样式：`src/app/globals.css`（Tailwind 三层 + 基础排版 + 滚动条）。
- 设计 Token：`tailwind.config.ts` —— GCOS Design System v2 品牌色板（品牌主色 `#8b6cff`、ink 中性骨架、语义色遵循中国习惯涨红跌绿）、字体族、阴影、圆角、动画。
- 字体：系统字体栈（Inter / Noto Sans SC / PingFang SC / Microsoft YaHei），无外链字体文件。
- 站点图标：`src/app/icon.svg`。
- 静态资源：`public/brand/gcos-logo.svg`、`public/gcos-logo.svg`、`public/favicon.ico`。

## 5. 表单与 API 调用

- `AuthForm` 使用 `lib/api-client.ts` 的 `apiPost` / `DEMO_MODE` / `API_PATHS`，提交至
  `API_PATHS.auth.auth_login_post` 与 `auth_register_post`（同源 `/api/v1/**`）。
- `ContactForm` 为纯展示/邮件占位（`mailto:support@gcos.example`，`.example` 为保留占位域名，非真实地址）。
- `lib/api-client.ts` → `lib/api-endpoints.ts`（由 OpenAPI 契约生成的路径常量表）。
- `next.config.mjs` 将 `/api/:path*` rewrite 到 `API_UPSTREAM`（默认 `http://127.0.0.1:3102`）。
- 前端只读 Cookie 是否存在做跳转（`middleware.ts` 仅作用于 `/dashboard/**` 与 `/platform/**`，官网路由不受影响）；权限一律由 API 服务端守卫裁决。

## 6. 环境变量与运行配置

仅公开变量名，见交付包 `.env.example`：`WEB_PORT`、`API_UPSTREAM`、`NEXT_PUBLIC_API_BASE`、`NEXT_PUBLIC_DEMO_MODE`、`NEXT_DIST_DIR`。无真实值、无密钥。

## 7. 构建 / 启动 / 测试脚本

`npm run dev` / `npm run start` / `npm run build` / `npm run typecheck` / `npm run lint` / `npm run test`。

## 8. 官网 vs 其他模块（明确区分）

| 模块 | 位置 | 是否交付 |
|---|---|---|
| 官方营销网站 | `app/(marketing)/**` | ✅ 本次交付 |
| 商户管理后台 | `app/dashboard/**` | ❌ 不交付 |
| 平台管理后台 | `app/platform/**` | ❌ 不交付 |
| 买家购买流程 | `app/(buyer)/**` | ❌ 不交付 |
| 门户 | `app/portal/**` | ❌ 不交付 |
| W1/W2/W3 建站产品 | `components/w3/**`、`lib/w3/**` | ❌ 不交付 |
| 历史演示静态官网副本 | `public/official/**` | ❌ 不交付（非当前官网） |
