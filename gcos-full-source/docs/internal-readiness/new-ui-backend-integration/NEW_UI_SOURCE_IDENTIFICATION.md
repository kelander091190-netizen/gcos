# NEW UI SOURCE IDENTIFICATION（新版 UI 源码身份确认）

任务：`GCOS-WEB-UI-BACKEND-REAL-INTEGRATION-001` 阶段一
结论：`PARTIAL`（源码身份已确认；正式整合尚待备份完成后执行）

## 1. 新版 UI 来源（用户最近一次确认）

| 项 | 值 |
| --- | --- |
| 文件 | `C:/Users/Administrator/Downloads/GCOS_DUAL_ADMIN_FRONTEND_SOURCE_COMPLETE_1796904737294657525.zip` |
| SHA-256 | `e1c78d8421bf203dacaf1ad94cc569c62224901e1a0d30acf49ca20ff4a4bca9` |
| 大小 | 45,868,609 bytes |
| 条目 | 279（src 143 / docs 截图 83 / docs 其他 22 / public 10 / tests 7 / 根配置等） |
| 包名 | `gcos-frontend`（独立前端项目） |
| 技术 | Next.js 15.1.6 / React 19 / TypeScript 5.7 / Tailwind CSS 3.4 / lucide-react |
| 默认端口 | 3100 |
| API 代理 | 同源 `/api/v1/**` → `API_UPSTREAM` |
| 声明 | README 明确写"独立前端项目，不覆盖、不修改本地 GCOS 主工作区" |

## 2. 当前正式前端（旧版）

| 项 | 值 |
| --- | --- |
| 路径 | `GCOS_WORKSPACE_20261127/apps/web` |
| 包名 | `@gcos/web` |
| 技术 | Next.js 15.1.3 / React 19 / 自定义 CSS（无 Tailwind） |
| 默认端口 | 3000 |
| 商户 Shell | `src/components/merchant-shell.tsx` |
| 平台 Shell | `src/components/platform-shell.tsx` |
| 布局 | `src/app/dashboard/**`、`src/app/platform/**`（无 route groups） |
| 页面数 | 79 `page.tsx` |

## 3. 关键差异

| 对照项 | 新版 UI | 当前正式项目 |
| --- | --- | --- |
| 商户路由根 | `src/app/dashboard/**`（26 契约路由 + W3 扩展） | `apps/web/src/app/dashboard/**` |
| 平台路由根 | `src/app/platform/(console)/**` | `apps/web/src/app/platform/**` |
| 商户/平台 Shell | `src/components/layout/ConsoleShell.tsx`，`workspace="merchant|platform|site"` | 两个独立 shell 组件 |
| 导航 | `src/config/navigation.ts`（merchantNav/platformNav/siteNav） | shell 内硬编码分组 |
| 视觉 token | `tailwind.config.ts` + `src/app/globals.css` | `globals.css` 自定义类 |
| 图标 | lucide-react | 本地 `Icon*` 组件 |
| 路由组 | `(marketing)`、`(buyer)`、`platform/(console)` | 无 |
| 数据 | 大量 `lib/mock-data.ts` / `admin-pages.ts` / `console-pages.ts` 示例数据；仅 12 个文件实际调用 API | 真实 API 客户端，269 测试 |

## 4. 身份确认证据

- ZIP 内 `src/app/dashboard/layout.tsx`：`ConsoleShell workspace="merchant"`。
- ZIP 内 `src/app/platform/(console)/layout.tsx`：`ConsoleShell workspace="platform"`。
- ZIP 截图 `docs/screenshots/merchant-dashboard-desktop.png`：深色侧栏 `GCOS / 商户后台 / Studio Koto`，与 Phase25 截图的紫色侧栏旧后台明显不同。
- 工作区当前不存在 `ConsoleShell.tsx`、`(buyer)` 路由组、Tailwind 配置 → **新版 UI 尚未整合**。

## 5. 误判更正

Phase25 浏览器截图使用的是正式工作区构建，因此显示的是旧后台。此前把"更换后台"误判为 `docs/ui-ux-redesign/phase1` 设计原型；用户随后明确指定本 ZIP 为新版 UI 基准。以本节结论为准。
