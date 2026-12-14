# GCOS 正式官网源码（Official Website）

本目录是 GCOS 正式官网的完整、可独立构建源码，从权威工作区
`GCOS_WORKSPACE_20261127/apps/web` 整理而来，供代码审查使用。

## 来源与范围

- **真实来源**：`apps/web/src/app/(marketing)` 路由组 + 根布局/样式 + `components/marketing` +
  `components/brand/Logo` + 官网运行必需的 `lib`（api-client / api-endpoints / errors / utils）+
  `public` 品牌静态资源。`(marketing)/page.tsx` 文件头明确标注其为"GCOS 官网首页"。
- **框架**：Next.js 15（App Router）+ React 19 + TypeScript 5.7 + Tailwind CSS 3 + lucide-react。
- **公开路由**：`/`、`/login`、`/register`、`/help`、`/help/faq`、`/contact`、`/legal/[doc]`。
- **不在本交付内**（不属于官网，属于其他业务模块，未复制）：
  - `app/dashboard/**`（商户管理后台）
  - `app/platform/**`（平台管理后台）
  - `app/(buyer)/**`（买家购买流程）
  - `app/portal/**`（门户）
  - `components/w3/**`、`lib/w3/**`（W3 建站编辑器）
  - `public/official/**`（历史演示静态副本，见下）
  - `public/w3-demo/**`（W3 演示素材）

### 关于 `public/official/`

权威工作区 `apps/web/public/official/` 下保存的是一套静态 HTML/CSS 官网复刻副本
（含 `data-gcos-official-replica="true" data-demo="true"` 标记），来源于早期 full-redesign
阶段的视觉复刻实验。当前源码中其注入组件 `OfficialSiteReplica` 与根 `app/page.tsx` 均已不存在，
该目录已无任何引用，且其中部分文案（如 Provider 清算表述）未经确认。**它不是当前正式官网源码，
未纳入本交付。**

## 本地运行

```bash
npm install          # 或 pnpm install
cp .env.example .env.local   # 按需填写，切勿提交真实值
npm run dev          # http://localhost:3000
```

- 官网为静态展示 + 表单；`/api/v1/**` 通过 `next.config.mjs` 的 rewrite 代理到 `API_UPSTREAM`
  （默认 `http://127.0.0.1:3102`）。未启动后端时，登录/注册/联系表单的 API 调用会失败，属预期行为。
- `npm run build` 生成生产构建；`npm run typecheck`、`npm run lint` 为静态检查。

## 声明

- 页面中的价格、套餐、店铺预览均为演示占位（源码内已显式标注"演示"字样），非真实商务承诺。
- 所有金额与状态以服务端返回为准，前端不参与计算。
- 本交付仅含官网前端源码，不含后端服务、数据库、密钥或任何真实用户数据。
