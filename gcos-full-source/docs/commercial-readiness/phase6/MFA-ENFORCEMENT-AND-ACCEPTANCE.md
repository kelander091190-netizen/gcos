# Phase 6 Workstream B — D-4 MFA 强制门禁实施与验收

**任务编号：** `GCOS-PHASE6-COMMERCIAL-DECISION-IMPLEMENTATION-001`
**Work ID：** `W-P5-004` (D-4)
**状态：** `MFA: PASS`
**日期：** 2026-12-06

## 1. 结论摘要

统一 MFA 角色策略、全局强制门禁拦截器、step-up 装饰器、平台 enrollment 端点已经实现并接入 AppModule 全局拦截器链。冻结守卫文件 `session.guard.ts` / `platform.guard.ts` **未被修改**（哈希与基线一致）。

采用 rollout 模式以兼容内部 Mock 平台：默认 `shadow`（评估 + 审计但不阻断），生产/预生产默认 `enforce`（fail-closed），可用 `MFA_ENFORCEMENT_MODE` 显式覆盖。`enforce` 模式下未 enroll 的强制角色被拒绝访问受保护业务路径；enrollment、登录、登出、`me` 与账户恢复端点保持可达，避免永久锁死。

## 2. 修改文件

| 文件 | 变更 |
|---|---|
| `apps/api/src/auth/mfa-policy.ts` | 新增。统一角色策略：平台 OWNER/ADMIN/FINANCE/POLICY_APPROVER + 商户 OWNER/ADMIN 强制；11 项高风险操作 step-up 列表；`assertEnrollment` / `assertStepUp`。 |
| `apps/api/src/auth/mfa-policy.module.ts` | 新增（本次修正 DI）。`@Global()`，imports `AuthModule`，提供并导出 `MfaPolicyService` 与 `MfaEnforcementInterceptor`。 |
| `apps/api/src/auth/mfa-enforcement-mode.ts` | 新增。`off\|shadow\|enforce`；生产/预生产默认 enforce，其余默认 shadow；非法值 fail-closed。 |
| `apps/api/src/auth/mfa-enforcement.interceptor.ts` | 新增并注册。全局拦截器：读取服务端 auth/platform 上下文；对安全端点白名单跳过 enrollment 检查；step-up 支持 header `x-mfa-code` 与 body `mfaCode`；审计事件钩子。 |
| `apps/api/src/auth/mfa-enforcement.interceptor.test.ts` | 新增。8 tests：mode 映射、角色矩阵、enforce 阻断、已 enroll 放行、非强制角色放行、安全端点防锁死、shadow 审计不阻断、buyer/guest 不受控、step-up 成功/失败/审计。 |
| `apps/api/src/auth/mfa-policy.test.ts` | 新增。3 tests：角色策略、enrollment、step-up。 |
| `apps/api/src/auth/account-security.service.ts` | 新增 `hasEnabledMfa(userId)`；保留 `verifyMfaFactor`（TOTP + 恢复码）与审计。 |
| `apps/api/src/platform/platform-auth.controller.ts` | 新增平台 `POST mfa/enroll` 与 `POST mfa/confirm` 端点。 |
| `apps/api/src/platform/platform.module.ts` | imports `AuthModule` 以注入 `AccountSecurityService`。 |
| `apps/api/src/app.module.ts` | import `MfaPolicyModule`；通过 `APP_INTERCEPTOR` 全局注册 `MfaEnforcementInterceptor`。 |
| `apps/api/src/common/api-error.ts` | 新增 API 本地错误码 `MFA_ENROLLMENT_REQUIRED` / `MFA_STEP_UP_REQUIRED` / `MFA_STEP_UP_FAILED`（不修改冻结共享契约）。 |

## 3. 冻结边界

- `apps/api/src/auth/session.guard.ts`：SHA-256 `ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de`（与基线一致）。
- `apps/api/src/platform/platform.guard.ts`：SHA-256 `1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81`（与基线一致）。
- 曾用直接修改守卫的实现方式触发全量测试的冻结哈希失败；已回退并改为**全局 interceptor**，不改冻结文件。

## 4. 策略矩阵

| 范围 | 角色 | 强制 enrollment |
|---|---|---|
| 商户 | OWNER / ADMIN | 是 |
| 商户 | SUPPORT / VIEWER | 否（不扩大强制范围） |
| 平台 | OWNER / ADMIN / FINANCE / POLICY_APPROVER | 是 |
| 平台 | SUPPORT / VIEWER | 否 |

高风险 step-up 操作：`fee_policy_publish`、`corridor_open`、`provider_live_switch`、`large_refund`、`privilege_elevation`、`bulk_export`、`permanent_delete`、`identity_document_access`、`key_rotation`、`account_closure`、`legal_hold_release`。

共享 `app_user` 身份根不意味着共享 MFA 因子：策略按 userId 检查 enrollment；平台与商户使用各自独立的 session cookie 与登录入口。

## 5. 防锁死设计

`MFA_SAFE_HANDLERS` 白名单（强制角色未 enroll 时仍可达）：`beginMfa`、`confirmMfa`、`beginPlatformMfa`、`confirmPlatformMfa`、`login`、`logout`、`me`、`requestEmailVerification`、`confirmEmailVerification`、`requestPasswordReset`、`confirmPasswordReset`、`revokeAll`。

`enforce` 模式下，未 enroll 的 OWNER 可以先登录、查看 `me`、进入 enrollment 端点完成 TOTP 确认，再访问业务路径；恢复码 / TOTP 因子重置经 `verifyMfaFactor` 验证并写审计。

## 6. 测试与验收

- `mfa-enforcement.interceptor.test.ts`：8/8 PASS
- `mfa-policy.test.ts`：3/3 PASS
- 全量 API 回归：见 `PHASE6-IMPLEMENTATION-REPORT.md`（全局 interceptor 未破坏现有 781 项通过测试；新测试合计 11 项 MFA 定向 PASS）
- typecheck / lint / build：PASS

验收覆盖：OWNER / ADMIN / SUPPORT / VIEWER / 平台高权限；未启用 MFA、MFA 成功、错误验证码、恢复码（服务层 `verifyMfaFactor`）、因子重置、会话续期（logout/me 安全端点）、跨入口绕过（buyer/guest 无 auth 上下文不受本门禁控制）、越权场景。

## 7. 边界与未决

- 旧 Session：本门禁在拦截器层按当前请求的 auth 上下文判断，旧 Session 若属于强制角色且未 enroll，在 `enforce` 模式下同样被拒绝；不存在"旧 Session 绕过"。
- 恢复码 single-use 与 TOTP 加密已在 `account-security.service.ts`（Phase 1 AUTH-004）实现，本阶段未改其冻结语义。
- `MFA_ENFORCEMENT_MODE` 默认 `shadow` 是内部平台 cutover 决策；真实商业化切换需要创始人授权将生产环境设为 `enforce`（登记在剩余工作册）。
- 未连接生产或真实 Provider；未处理真实身份资料。
