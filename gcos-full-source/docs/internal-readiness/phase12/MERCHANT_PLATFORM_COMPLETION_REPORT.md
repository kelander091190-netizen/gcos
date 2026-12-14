# GCOS Phase 12 · 商户后台完成报告

## 1. 判定

`MERCHANT_PLATFORM: PASS_WITH_GAPS`

## 2. 已有能力

商户工作台、店铺、商品、订单、履约、退款、争议、通知、客户、身份/KYB、交易只读观察页面已存在并连接正式 API；服务端 SessionGuard 从 cookie 派生 tenant_id，`withTenant`/RLS 限定数据范围。履约写操作仍仅 OWNER，退款裁决权限位保持 OWNER/ADMIN。

## 3. Phase 12 新增实施

- 新增 `apps/web/src/app/dashboard/settings/provider/page.tsx`：Provider onboarding 状态、商户账户、绑定、能力矩阵的只读观察页。
- 新增 `apps/web/src/lib/provider-status-api.ts`：只读端点 transport，`noData` 时显示“未启用 / 无数据 / 需权限”，不做前端兜底。
- 明确边界：不显示余额、不提供 LIVE 切换、不显示完整银行账号、不把 `payoutEligibilityStatus` 当作可提现金额。
- `globals.css` 统一浅色紫色工作台 token、商户 Shell accent 与卡片圆角，保留旧类名与断点别名。

## 4. 剩余缺口

- `/merchant/*` 多数写端点仍主要依赖 SessionGuard，尚未全面落到细粒度角色矩阵；不能靠前端隐藏按钮代替服务端 RBAC。
- 商户入驻 draft/submit 未接入 profile 向导；MFA 管理、团队/会话、legal-hold 尚无完整前端闭环。
- 套餐与使用量无服务端聚合与持久化。
- 统计仍以订单列表前端推算为主，缺少统一服务端报表口径。
- 结算中心七状态未按 Phase 11 F5 分栏完整实施。

## 5. 证据

- `apps/web/src/app/dashboard/settings/provider/page.tsx`
- `apps/web/src/lib/provider-status-api.ts`
- `runtime/P12_TYPECHECK.log`
- `runtime/P12_TEST.log`
- `runtime/P12_SECURITY_REGRESSION.log`
