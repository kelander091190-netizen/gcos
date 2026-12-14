# GCOS Phase 12 · 平台管理后台完成报告

## 1. 判定

`PLATFORM_ADMIN: PASS_WITH_GAPS`

## 2. 已有能力

平台总览、商户管理、店铺/商品/订单监管、审计、用户角色、身份案例、风险、Ledger 观察、对账观察、Outbox 与通知管理已有正式 API 与 PlatformGuard/RBAC 证据。0033 明确 SUPPORT/VIEWER 不获得 legal-hold 与 recovery-approve 权限。

## 3. Phase 12 新增实施

- 新增 `apps/web/src/app/platform/system/page.tsx`：只读系统状态页。
- 新增 `apps/web/src/lib/system-status-api.ts`：接入 `/health/live`、`/health/ready` 与 `/platform/dashboard`。
- 页面显示 payment_mode、探针状态与源码层默认模式边界；明确 Mock/NOOP 不代表真实资金或真实外发。
- `globals.css` 增加平台深色侧栏、冷蓝焦点、紧凑数据视图与宽屏表格样式，未改变权限逻辑。

## 4. 剩余缺口

- legal-hold、MFA 恢复复核、Provider 绑定风险操作仍缺完整页面入口。
- 平台报表与运营 KPI 未形成统一服务端聚合。
- 无 RLS 表替代隔离矩阵、Migration apply-order 治理与 DI/HTTP 动态拓扑仍为 Phase 11 登记的治理项。
- 结算与 Provider 能力状态仍应保持只读；Payout 能力未启用前不得提供执行入口。

## 5. 证据

- `apps/web/src/app/platform/system/page.tsx`
- `apps/web/src/lib/system-status-api.ts`
- `runtime/P12_SECURITY_REGRESSION.log`
- `runtime/P12_FROZEN_AND_SECRETS.evidence.json`
