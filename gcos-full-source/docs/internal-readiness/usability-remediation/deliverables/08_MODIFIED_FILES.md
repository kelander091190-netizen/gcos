# 修改文件清单

## 新增（源码）

- `apps/web/src/lib/api-result.ts` — 统一 API 结果/错误分类层
- `apps/web/src/lib/api-result.test.ts` — 5 项单测
- `apps/web/src/lib/merchant-permissions.ts` — 商户角色 UX 权限镜像
- `apps/web/src/lib/merchant-permissions.test.ts` — 4 项单测
- `apps/worker/src/worker-outbox-mode.test.ts` — 3 项单测
- `docs/internal-readiness/full-redesign/runtime/FR_RESPONSIVE_3BP.mjs` — 三断点响应式脚本

## 修改（源码）

- `apps/web/src/lib/auth-api.ts`、`platform-api.ts`、`order-api.ts`、`website-api.ts`、`settlement-api.ts` — `call()` 接入 `requestApi`
- `apps/web/src/lib/reconciliation-api.ts` — `read()` 接入 `requestApi`
- `apps/web/src/components/async-state.tsx` — AsyncError 支持 code/children，新增 PermissionDenied、AsyncBoundary
- `apps/web/src/components/merchant-shell.tsx` — 八域导航、权限过滤、搜索/通知/账户菜单、真实健康探针
- `apps/web/src/components/platform-shell.tsx` — 十域导航、system 接入、去重、搜索/通知/账户菜单、健康探针
- `apps/web/src/app/dashboard/page.tsx` — 错误态、UTC 口径、样本标注、状态列修复
- `apps/web/src/app/platform/page.tsx` — 错误态/重试、样本标注、Mock 徽标、UTC
- `apps/web/src/app/platform/layout.tsx` — 身份校验失败分支
- `apps/web/src/app/platform/tickets/[id]/page.tsx` — 错误成功提示修复
- `apps/web/src/app/dashboard/settlement/page.tsx`、`transactions/page.tsx`、`notifications/page.tsx`、`customers/page.tsx` — 错误态
- `apps/web/src/app/platform/reconciliation/page.tsx`、`reports/page.tsx`、`merchants/page.tsx`、`orders/page.tsx` — 错误态/重试
- `apps/web/src/app/globals.css` — 用户菜单与健康状态样式
- `apps/worker/src/worker.ts` — `readWorkerOutboxPersistence()` fail-closed
- `.env.example` — 默认值与代码一致，补注

## 前置清理（本次任务开始前，用户明确要求）

从正式工作区删除演示账号与 preview 模拟数据：`apps/web/src/lib/demo-accounts.ts`、`public-demo-blocks.ts(.test.ts)`、登录页快捷入口、`block-renderer.tsx` 的 DemoEmpty 填充、演示数据配置脚本（5 项）。桌面预览副本保留全部演示能力。该清理的备份为 `GCOS_BACKUP_20261208_151059`。

## 未改（冻结）

`payment-state-machine.ts`、`session.guard.ts`、`platform.guard.ts`、`payment.ts`、`webhook.ts`、`amount.ts`、0006/0013/0014/finalize 签名、intent 白名单、退款语义、所有 Migration 与 V2 control table、baseline 冻结文件。
