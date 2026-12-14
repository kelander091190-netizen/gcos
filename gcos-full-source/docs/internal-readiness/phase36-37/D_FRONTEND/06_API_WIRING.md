# D 组 · Phase36 API 接线报告（Task #11）

- 任务：Phase36+Phase37 / D 组 frontend-lead / TaskList #11
- 生成：2026-12-13
- 原则：所有路径来自 `lib/api-endpoints.ts` 白名单；operationId 与后端 controller 对齐；不发明端点、不硬编码数据。

## 1. 本轮新增端点登记（`lib/api-endpoints.ts`）

| API_PATHS 键 | 路径 | operationId | 后端来源 | 权限 |
|---|---|---|---|---|
| `observation.platform_reconciliation_differences_get` | `GET /platform/reconciliation/differences` | `platformReconciliationDifferences` | `apps/api/src/financial-ledger/observation/reconciliation-differences.controller.ts:27` | `platform:ledger:read` + PlatformGuard |
| `usage.merchant_usage_bill_get` | `GET /merchant/usage/bill` | `merchantUsageBill` | `apps/api/src/unified/usage.controller.ts:58` | `MerchantPermission.READ` + MerchantRoleGuard |

两条 `API_OPERATIONS` 记录已加入白名单，method=GET，tag 分别为 `reconciliation-differences` / `merchant-usage`。单测 `phase36-frontend-wiring.test.ts` 对照断言 operationId + method + path，防止回退。

## 2. CR-19 三方差异接线（重点）

- 后端响应：`ReconciliationDifferenceListResponse = { mode, factMode:'OBSERVATION_ONLY', differences: ReconciliationDifferenceView[] }`（`reconciliation-difference.types.ts`）。
- 视图字段：`caseId, tenantId, sourceEventId, currency, expectedMinor, actualMinor, differenceMinor, code, differences, reasonCode, factMode, correctionApplied:false`。
- 前端接线：`ReconciliationDifferencesPanel` 用 `useApiList(path, { listKeys:['differences'] })` 解析列表（正确命中 differences 键，不误当 data/items）。
- **显式租户作用域（team-lead 决策）**：
  - `appliedTenantId = tenantId.trim()`；未选租户 → `path = null` → `useApiList` 不发请求，渲染「请先选择租户」空态。
  - 选租户 → `path = ...differences?tenantId=${encodeURIComponent(appliedTenantId)}&limit=100`，服务端仍按平台 DEFINER scope 收敛。
  - 禁止隐式默认查询：无 `tenantId` 时不存在任何带空/通配作用域的请求。
- OBSERVATION_ONLY：无任何 `apiPost`/`apiPatch`、无修正/放行/工单动作；`correctionApplied` 只读展示。
- 浏览器网络证据：`apiRequestsObserved` 中 differences 请求在未选租户阶段=0，选租户后=1（带 `?…`）。

## 3. BILLING_HISTORY → 未计价用量对账单（重点）

- 后端响应：`UsageBill = { tenantId, from, to, unitsByMetric: Record<string,number>, chargeStatus:'NOT_PRICED', monetaryEffect:'NONE', mode:'INTERNAL_SIMULATION' }`（`usage-metering.ts:59-67`），`assertRange(from,to)` 要求 from<to（`usage.service.ts:22`）。
- 前端接线：`UsageStatementPanel` 用 `useApiDetail` 请求 `${path}?from=...&to=...[&metrics=...]`；挂载后按当前月设置查询窗口（避免水合不一致）；`from>=to` 时 `path=null` 不发请求。
- 口径纪律：不展示任何金额、不推断扣费；显示 `NOT_PRICED / monetaryEffect NONE / 不收费、不开票、不是账单或支付历史`；Tab 名「用量对账单」。`CAPABILITY.BILLING_HISTORY.state` 保持 BLOCKED（真实计费端点仍未接入）。

## 4. 其它改动页接线核验

| 页面 | 端点 | 核验 |
|---|---|---|
| `/platform` | `GET /platform/dashboard`（API_PATHS.platform.platform_dashboard_get） | 渲染 merchant_total/active/product_published/order_total/payment_notice/recent_merchants/orders；无 mock-data import；无硬编码 GMV |
| `/dashboard` 欢迎语 | `GET /auth/me`（API_PATHS.auth.auth_me_get） | merchant_name→tenant_name→email 回退 |
| 身份页 | `GET /merchant/kyb/status` + `/history` | 只读事实字段；无权威文案 |
| 订阅页 | 现有 subscription 端点（未改接线） | 计划目录/权益/生命周期照旧，仅账单 Tab 替换 |

## 5. 端点纪律审计

- 全仓 `href` 扫描确认无 `/platform/trust` 死链（组件已改指 `/platform/disputes`）。
- 未新增任何写端点；未修改后端 controller、migration、契约 JSON。
- typecheck 0 error；vitest 135/135（含本轮新增 12 条 Phase36 断言）；lint 0 error（24 条既有 W3 未使用变量告警，非本轮引入）。
