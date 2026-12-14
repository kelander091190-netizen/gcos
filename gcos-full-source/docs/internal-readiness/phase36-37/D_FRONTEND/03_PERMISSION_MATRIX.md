# D 组 · Phase36 权限矩阵与越权边界（Task #11）

- 任务：Phase36+Phase37 / D 组 frontend-lead / TaskList #11
- 生成：2026-12-13
- 原则：**前端只做 UI 收敛，不做权限裁决。** 所有权限由 API 服务端 Guard + RLS 执行；前端不缓存、不推断、不绕过。证据等级 SOURCE_EXTRACTED + stub 传输 UI 状态验证（非真实鉴权）。

## 1. 会话与跳转边界

- `apps/web/src/middleware.ts:12-26`：仅检查会话 Cookie 是否存在（商户 `gcos_session` / 平台 `gcos_platform_session`），缺失则跳转登录；**不做任何角色判断**。DEMO_MODE 下跳过跳转。
- 浏览器证据中注入的占位 Cookie 只为进入页面外壳验证 UI 状态机，**不代表通过真实鉴权**（`evidence/browser-run/browser-evidence.json` transport 字段已声明）。

## 2. 平台端权限位（来自 `apps/api/src/ops/ops.constants.ts:13-28` 与 `@RequirePlatform`）

| 前端页面/动作 | 端点 | 服务端权限位 | 前端处理 |
|---|---|---|---|
| 平台总览 / 运营报表 | `GET /platform/dashboard` | `platform:dashboard:read` | 只读；服务端 DEFINER 裁决 |
| 对账观察 / 账本 | `GET /platform/ledger` | `platform:ledger:read` | 只读 OBSERVATION_ONLY |
| **三方差异（CR-19）** | `GET /platform/reconciliation/differences` | `platform:ledger:read` | **显式 tenantId 作用域**；服务端仍按平台 DEFINER scope 收敛，前端不发隐式跨租户查询 |
| 设置读取 / 功能开关读取 | `GET /platform/ops/settings` | `platform:dashboard:read` | 只读 |
| 设置写入 / 功能开关写入 | `PUT /platform/ops/settings/:key` | `platform:role:manage`（ADMIN_MUTATE / FEATURE_FLAG_MUTATE） | OWNER only；需理由；敏感键/env 门控由服务端拒绝 |
| 退款复核/决策 | `POST /platform/refunds/:id/*` | `platform:refund:decide` / `:resolve` | step-up；不伪造审批成功 |
| 审计查询 | `GET /platform/audit` | `platform:audit:read` | 只读 |
| 争议/工单 | `GET /platform/ops/*` | `platform:order:read` | 只读或受控状态变更 |

## 3. 商户端权限位（来自 `MerchantPermission` + `@RequireMerchantPermission` + `MerchantRoleGuard`）

| 前端页面/动作 | 端点 | 服务端权限 | 前端处理 |
|---|---|---|---|
| 用量对账单（BILLING_HISTORY） | `GET /merchant/usage/bill` | `READ`（MerchantRoleGuard） | 只读；tenantId 由会话派生，前端不传 |
| 订阅权益 | `GET /merchant/subscription/entitlement` | 服务端裁决 | 前端不缓存为已授权 |
| 订阅写操作（续费/变更/流转） | `POST /merchant/subscription/*` | 写权限 + CSRF 双提交 | INTERNAL_SIMULATION，不扣款 |
| 身份认证状态 | `GET /merchant/kyb/status` | 会话派生 tenant | 只读事实标记，无假审核按钮 |
| transactions/settlement/refunds | 各 GET | READ | 只读；写操作受各自 BLOCKED 语义约束 |

## 4. 越权与租户边界

1. **三方差异 tenantId**：team-lead 决策 2026-12-13 要求显式作用域。实现：`ReconciliationDifferencesPanel` 在未选租户时 `path=null`（不发请求）；输入租户时以 `?tenantId=` 发送，服务端 controller 的 `platform:ledger:read` + DEFINER scope 为最终边界。浏览器证据：`CR19-未选租户不发请求` 请求数=0，`CR19-选择租户后带作用域请求` 请求数=1。
2. **用量对账单 tenantId**：由服务端会话派生（`usage.controller.ts` `req.auth!.tenantId`），前端不构造租户参数，杜绝跨租户读取。
3. **未授权能力**：PLATFORM_PROVIDER / PLATFORM_SUBSCRIPTION / FEE_RULES 无端点，面板显示真实限制（NOT_LIVE / 服务端无端点），不做假接线、不伪造数据。
4. **permission denied 态**：`ResourceState` 配套 `PermissionDeniedState`（`components/ui/ResourceState.tsx`），错误码由服务端原样呈现，不伪装为空数据。

## 5. 权限相关 UI 收敛清单

- 功能开关仅布尔键可切换（`isBooleanValue`），写入需理由≥3 字符；非布尔键只读，避免把字符串键写成布尔串（D-04）。
- 平台总览所有数字来自 `GET /platform/dashboard`，前端不硬编码（D-02）。
- 状态一律文字化（`describeStatus`），颜色仅辅助；无颜色唯一语义。
