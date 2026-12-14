# Phase 8 — MFA 恢复 SOP（内部隔离环境）

适用范围：内部隔离 PG16 / Mock 身份资料 / 非生产 API。**不包含**商业化 MFA enforce 切换、真实身份资料或生产账号恢复。

## 1. 已验证能力

- `POST /auth/mfa/enroll`：为当前 SessionGuard 用户创建 TOTP enrollment，返回一次性 secret。
- `POST /auth/mfa/confirm`：用真实 RFC 6238 TOTP 确认，返回 8 个一次性恢复码。
- `POST /auth/mfa/unbind`：需活体 TOTP step-up，成功后原子销毁恢复码。
- `POST /platform/auth/mfa/enroll` / `/mfa/confirm`：平台账号使用独立平台会话完成相同流程。
- 高风险生命周期操作 `account_closure`、`legal_hold_release` 会调用 `MfaPolicyService.assertStepUp()`；`POST /merchant/account-lifecycle/closure-request` 已用真实 TOTP 通过 API 验证。

证据：
- `runtime/P8_B_LIFECYCLE_RUNTIME.evidence.json`：真实 API TOTP enrollment/confirm + closure step-up。
- `../phase7/runtime/P7_C_MFA_FLOW.vitest.json`：真实服务 + 真实 PG16 + 真实 TOTP，7/7 PASS。
- `../phase7/runtime/P7_C_MFA_ANTILOCKOUT_MATRIX.md`：unbind 防锁死矩阵。

## 2. 标准恢复流程（有活体 TOTP）

1. 确认用户仍能登录并持有当前 TOTP 设备。
2. 通过 `POST /auth/login` 或 `POST /platform/auth/login` 获取正确会话 cookie。
3. 调用 `POST /auth/mfa/unbind` 或平台等价入口，提交 6 位当前 TOTP。
4. 成功后旧 TOTP secret 失效、恢复码被清空；必须重新 enroll + confirm。
5. 审计中保留 `MFA_DISABLED` 与 `MFA_ENROLLMENT_STARTED` 事件。

## 3. 设备丢失恢复流程（恢复码）

设计意图：使用 confirm 阶段一次性展示的恢复码完成 step-up，再重新绑定新设备。

当前 API 状态：**未完全就绪**。
- `AuthService.verifyMfaFactor()` 已支持恢复码，并会把 `used_at` 一次性写回。
- 但 `AccountSecurityController` 的 `MfaCodeDto` 只接受 `^\\d{6}$`，因此 `POST /auth/mfa/unbind` 不能直接提交字母数字恢复码。
- 生命周期 DTO 的 `mfaCode` 模式为 `^[0-9A-Za-z-]{6,128}$`，而恢复码由 base64url 生成，可能含 `_`，因此部分恢复码会被拒绝。
- Phase 8 实际调用中，恢复码用于 closure step-up 返回 400 VALIDATION_ERROR；改用当前 TOTP 后通过。

临时内部处置：若用户失去 TOTP 设备，不得在生产放宽校验；应通过受控运营流程人工核验身份后，由具备数据库运维权限的人员按既有审计流程重置 enrollment，并保留工单证据。此流程尚未产品化。

## 4. 恢复码耗尽

- 恢复码一次性消费由 `mfa_recovery_code.used_at` 保证。
- 耗尽后的自动人工复核入口尚未实现（Phase 7 W-P7-005 仍开放）。
- 不得通过删除 `mfa_enrollment` 行或清空审计来“恢复”。

## 5. 商业化启用前必须关闭的项

1. 恢复码 API 校验模式与生成字符集对齐。
2. 恢复码可用于设备丢失 unbind，且保持 step-up 审计。
3. 恢复码耗尽人工复核流程落地。
4. `MFA_ENFORCEMENT_MODE=enforce` 切换获得创始人授权。
5. 平台与普通商户登录入口、角色策略、冻结守卫哈希在切换前再次复核。

当前结论：`MFA_RECOVERY_READINESS: NOT_READY`。
