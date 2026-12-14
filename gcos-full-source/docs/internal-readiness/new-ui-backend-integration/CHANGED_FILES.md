# 本轮修改文件清单

## 源码（正式工作区）

- `apps/web/src/**`：整体替换为新版 UI 源码（用户确认 ZIP），共 143 个源文件；旧源码完整归档到 `docs/internal-readiness/new-ui-backend-integration/retired-old-ui-src/`（未删除）。
- `apps/web/public/gcos-logo.svg`、`public/w3-demo/*`：新版 UI 公共资产（与既有 `public/brand`、`public/official` 共存）。
- `apps/web/package.json`：新增 `lucide-react`、`clsx`、`tailwind-merge`、`tailwindcss`、`postcss`、`autoprefixer`。
- `pnpm-lock.yaml`：依赖解析更新。
- `apps/web/next.config.mjs`：保留同源 `/api/:path*` rewrite、`NEXT_DIST_DIR` 与 `poweredByHeader:false`。
- `apps/web/tsconfig.json`：新增 `@/*` 路径别名；移除过期 `.next_verify` / `.next_pkg_verify` 类型目录引用。
- `apps/web/.eslintrc.cjs`：将上游 UI 的未使用变量降为 warning；显式定义上游代码中出现的两条 ESLint 规则；删除 7 条指向未安装插件的 eslint-disable 注释。
- `apps/web/tailwind.config.ts`、`postcss.config.mjs`、`next-env.d.ts`：新版 UI 构建配置。
- 新增适配层：`apps/web/src/lib/use-real-list.ts`；改写 `components/domain/SimpleTablePageView.tsx`（24 个页面端点映射与真实/示例模式切换）。
- 页面真实数据补丁：`app/dashboard/page.tsx`、`app/dashboard/products/page.tsx`、`app/dashboard/orders/page.tsx`、`app/platform/(console)/merchants/page.tsx`。
- 新增测试：`apps/web/src/__tests__/new-ui-integration.test.ts`（3 项）。

## 交付物

`docs/internal-readiness/new-ui-backend-integration/`：13 份报告 + 日志 + 截图 + 旧源码归档 + 浏览器脚本。

## 未修改

后端源码、migration、冻结安全文件、支付/退款状态机、隔离数据库 schema（仅写入虚构业务数据与平台角色夹具）。
