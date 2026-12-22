# 02 — 官网源码目录结构与依赖关系

- 任务：`GCOS-OFFICIAL-WEBSITE-SOURCE-EXPORT-AND-REVIEW-001`
- 交付目录：`official-website/`（独立可构建 Next.js 项目）
- 源码文件：37 个，总计 186,564 字节（不含 node_modules / 构建产物）

## 1. 目录结构

```
official-website/
├── .env.example                 # 环境变量示例（仅变量名，无真实值）
├── .eslintrc.cjs                # ESLint 配置
├── README.md                    # 运行说明与范围声明
├── next-env.d.ts                # Next.js 类型引用
├── next.config.mjs              # /api rewrite 到 API_UPSTREAM
├── package.json                 # 独立项目依赖（已去除 @gcos/* workspace 依赖）
├── postcss.config.mjs           # Tailwind + autoprefixer
├── tailwind.config.ts           # GCOS Design System v2 设计 Token
├── tsconfig.json                # TS 配置（@/* → ./src/*）
├── vitest.config.ts             # Vitest 别名（如运行单测）
├── public/
│   ├── brand/gcos-logo.svg
│   ├── favicon.ico
│   └── gcos-logo.svg
└── src/
    ├── middleware.ts            # 仅对 /dashboard/** 与 /platform/** 做会话跳转（官网不受影响）
    ├── app/
    │   ├── layout.tsx           # 根布局（zh-CN, metadata, globals.css）
    │   ├── globals.css          # Tailwind 三层 + 全局样式
    │   ├── icon.svg             # 站点图标
    │   ├── not-found.tsx        # 404 页
    │   └── (marketing)/
    │       ├── layout.tsx       # 官网布局：SiteHeader + main + SiteFooter
    │       ├── page.tsx         # 首页 /
    │       ├── contact/page.tsx
    │       ├── help/page.tsx
    │       ├── help/faq/page.tsx
    │       ├── legal/[doc]/page.tsx
    │       ├── login/page.tsx
    │       └── register/page.tsx
    ├── components/
    │   ├── brand/Logo.tsx
    │   └── marketing/
    │       ├── SiteHeader.tsx  SiteFooter.tsx  AuthForm.tsx
    │       ├── ContactForm.tsx  FaqList.tsx  HelpCenter.tsx
    └── lib/
        ├── api-client.ts        # 传输层（ApiResult、重试、DEMO_MODE）
        ├── api-endpoints.ts     # OpenAPI 生成的 API_PATHS 常量
        ├── errors.ts            # describeError
        └── utils.ts             # cn() = clsx + tailwind-merge
```

## 2. 依赖关系图

```
(marketing)/layout.tsx
  ├─ components/marketing/SiteHeader ──> components/brand/Logo ──> lib/utils (clsx, tailwind-merge)
  └─ components/marketing/SiteFooter ──> components/brand/Logo
(marketing)/page.tsx ──> next/link, lucide-react
(marketing)/contact ──> components/marketing/ContactForm (纯展示 + mailto 占位)
(marketing)/help ──> components/marketing/HelpCenter (lucide-react)
(marketing)/help/faq ──> components/marketing/FaqList
(marketing)/login|register ──> components/marketing/AuthForm
    AuthForm ──> lib/api-client ──> lib/api-endpoints (API_PATHS)
             └─> lib/errors (describeError)
root layout ──> globals.css (tailwind)
tailwind.config.ts ──> content: ./src/**/*.{ts,tsx}
```

- **关键结论**：官网依赖链完全自包含，**不引用** `@gcos/contracts` / `@gcos/shared` 等 monorepo workspace 包，
  因此可脱离 monorepo 独立安装/构建。这是本次能整理为独立项目的依据。

## 3. 共享文件的取舍（官网必需 vs 其他模块）

| 共享文件 | 判定 | 依据 |
|---|---|---|
| `components/brand/Logo.tsx` | ✅ 必需 | SiteHeader/SiteFooter 直接 import |
| `lib/utils.ts` | ✅ 必需 | Logo 的 `cn()` 依赖 |
| `lib/api-client.ts` | ✅ 必需 | AuthForm 的 `apiPost`/`DEMO_MODE`/`API_PATHS` |
| `lib/api-endpoints.ts` | ✅ 必需 | api-client 的 `API_PATHS` |
| `lib/errors.ts` | ✅ 必需 | AuthForm 的 `describeError` |
| `src/middleware.ts` | ✅ 保留 | 官网构建兼容；仅作用于后台路由，不影响官网 |
| `components/ui/*` | ❌ 未复制 | 官网组件未 import（grep 确认 0 引用） |
| `components/domain/*`、`components/buyer/*`、`components/w3/*` | ❌ 未复制 | 属其他模块，官网未引用 |
| `lib/w3/*`、`lib/mock-data.ts`、`lib/merchant-pages.ts` 等 | ❌ 未复制 | 属其他模块，官网未引用 |
| `config/navigation.ts` | ❌ 未复制 | 官网导航写在 SiteHeader 内，不依赖后台菜单配置 |

## 4. 排除清单

- `node_modules/`（交付时不含，README 说明 `npm install`）
- 所有 `.next*` 构建产物与 `.next-*` 历史目录
- `build.log` / `build2.log` / `server.log` / `tsconfig.tsbuildinfo`（验证临时产物）
- `app/dashboard/**`、`app/platform/**`、`app/(buyer)/**`、`app/portal/**`（其他业务模块）
- `public/official/**`（历史演示静态副本）、`public/w3-demo/**`（W3 演示素材）
- 任何 `.env`（真实值）、密钥、Token、凭据、真实用户数据

## 5. 独立构建适配（对源码配置的调整，均不改变功能）

1. `package.json`：从 monorepo 版（`@gcos/web`）改为独立包 `gcos-official-website@1.0.0`；
   移除 `workspace:*` 依赖 `@gcos/contracts`、`@gcos/shared`（官网代码不引用），保留全部真实第三方依赖与版本。
2. `tsconfig.json`：精简 `include`（移除历史 `.next-*` types 路径），保留 `.next/types`、`next-env.d.ts`。
3. `next-env.d.ts`：移除历史 `.next-qa-audit/types/routes.d.ts` 引用。
4. 其余源码文件（页面/组件/lib/样式/配置）**逐字节复制**，未修改任何业务内容。
5. 新增 `.env.example` 与 `README.md`（交付说明，非源码）。

上述调整仅解决"脱离 monorepo 可构建"问题；未删除功能、未替换接口、未引入虚假数据。
