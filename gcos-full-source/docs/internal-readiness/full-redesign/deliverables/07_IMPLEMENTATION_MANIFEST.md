# GCOS 全站前端重构正式实现清单

- 交付物：7 / 13
- 权威工作区：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`
- 代码变更前备份：`GCOS_BACKUP_20261208_035534`（CRC PASS / 恢复样本 12/12 / NON_DESTRUCTIVE）
- 实现原则：**保留正式业务内核，只重建前端产品体验与可见数据**

---

## 1. 正式源码变更（权威工作区）

| 文件 | 类型 | 目的 |
|---|---|---|
| `apps/web/src/app/page.tsx` | 修改 | 官网入口由 `redirect('/zh')` 改为渲染 `OfficialSiteReplica`；`/zh` 多语言站保留 |
| `apps/web/src/components/official-site-replica.tsx` | 新增 | Shadow DOM 隔离原版 CSS/HTML，62 链接重写到正式路由，0 console error |
| `apps/web/public/official/*` | 新增 | 原版 `index.html` 与 5 个样式/脚本资源、logo，原样保留 |
| `apps/web/src/components/icons.tsx` | 修改 | 官方 logo 统一入口、搜索/通知图标 |
| `apps/web/src/components/marketing-site.tsx` | 修改 | 多语言营销页完整段落化 |
| `apps/web/src/components/merchant-shell.tsx` | 修改 | 商户 Shell 搜索/隔离状态/通知/身份 |
| `apps/web/src/components/platform-shell.tsx` | 修改 | 平台 Shell 白色导航/官方 logo |
| `apps/web/src/app/platform/page.tsx` | 修改 | 平台运营仪表板统计卡/趋势/待办/双表 |
| `apps/web/src/app/login/page.tsx` | 修改 | 分屏登录表单（演示账号快捷入口仅桌面预览副本保留） |
| `apps/web/src/app/platform/login/page.tsx` | 修改 | 平台分屏登录表单（同上） |
| `apps/web/src/lib/demo-accounts.ts` | 已从正式工作区移除 | 虚构演示账号仅保留在桌面预览副本 |
| `apps/web/src/lib/public-demo-blocks.ts` | 已从正式工作区移除 | preview 演示区块仅保留在桌面预览副本 |
| `apps/web/src/lib/public-demo-blocks.test.ts` | 已从正式工作区移除 | 同上 |
| `apps/web/src/app/w/[slug]/public-website-view.tsx` | 修改 | 正式工作区只渲染已发布真实区块，不注入演示数据 |
| `apps/web/src/components/website-editor/block-renderer.tsx` | 修改 | 正式工作区只显示真实空状态，不填充演示数据 |
| `apps/web/src/app/globals.css` | 修改 | 全站宽度修复、认证分屏、W3 演示网格 |
| `.prettierignore` | 修改 | 原版静态资源原样保留，不参与格式化 |

**未修改的冻结区域**：`payment-state-machine.ts`、`payment.ts`、`webhook.ts`、`amount.ts`、`0006/0013/0014/finalize` 签名、intent 白名单、退款语义、`session.guard.ts`、`platform.guard.ts`、所有 Migration 与 V2 control table。

---

## 2. 桌面预览同步（用户明确要求）

差异盘点发现桌面副本落后 **9 个源码文件 + 官方静态资源**，其中 7 个是 API 源码：

```
apps/api/src/auth/account-security.service.test.ts
apps/api/src/auth/mfa-policy.test.ts
apps/api/src/buyer/buyer-cart-orchestration.service.ts
apps/api/src/buyer/buyer-csrf.guard.test.ts
apps/api/src/buyer/buyer-csrf.guard.ts            <-- loopback proxy CSRF 修复
apps/api/src/buyer/buyer-scoped-cart.service.ts
apps/api/src/buyer/buyer-scoped-cart.test.ts
apps/web/src/app/page.tsx
apps/web/src/components/official-site-replica.tsx
apps/web/public/official/*
```

已同步、重建 `apps/api/dist`、以原有环境变量重启 API；健康检查 live/ready 均 200。

`START_PREVIEW.bat` 原有 `NEXT_PUBLIC_PREVIEW_MODE=true` 与两个虚构演示账号保持不变；本轮仅将 `MOCK_PAYMENT_ENABLED=true` 用于桌面隔离闭环，并保留页面黄色 Mock 警示。

---

## 3. 隔离演示数据配置（非伪造 UI、非手工订单）

| 文件 | 动作 | 边界 |
|---|---|---|
| `audit/CONFIGURE_DEMO_PRODUCT.py` | 仅虚构演示商品 `category=NULL → phase3-allowed` | 政策表未改；保留 before/after |
| `audit/CONFIGURE_DEMO_DELIVERY.py` | 创建虚构 text/plain 交付文件对象，附真实 SHA-256/版本/大小 | 明确 `demo/` 前缀；未伪造扫描 |
| `runtime/FR_DEMO_BUYER_E2E.mjs` | 通过真实 buyer API 产生 3 笔 Mock 订单与履约权益 | 未直接 INSERT 订单；资金状态由服务端产生 |

---

## 4. 明确未迁移内容

来自第一份 ZIP 后台的以下内容**没有**进入正式代码：

- localStorage / Zustand 数据层
- 旧资金模型、旧分账与提现规则
- 旧权限实现
- 旧费用公式
- 任何可提现余额 / 钱包概念

官网只迁移视觉与导航，Shadow DOM 隔离旧 CSS；原版资源不参与 TypeScript 编译、不参与格式化。

`IMPLEMENTATION_MANIFEST: PASS`
`FROZEN_SEMANTICS_UNCHANGED: PASS`
`DESKTOP_PREVIEW_SYNC: PASS`
