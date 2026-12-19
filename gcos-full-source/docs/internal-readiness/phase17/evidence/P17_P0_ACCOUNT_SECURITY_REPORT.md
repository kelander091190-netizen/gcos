# P17 P0 账户安全修复报告

范围：Phase 16 `P16_SECURITY_DB_AUDIT.md` 确认的两项 P0。环境：隔离工作区 + 隔离 PG16 + Provider Mock；未使用真实身份资料、真实邮件、Token 或生产密钥。

## 1. P0-01 邮箱验证 / 密码重置 Token 暴露

### 修复前
`issueEmailVerification` / `issuePasswordReset` 通过 `INTERNAL_SIMULATION` 把可用一次性 Token 直接放入普通 HTTP 响应；标志位只检查“是否存在/是否为字符串”，生产或配置缺失时存在可达暴露路径。

### 修复后
- 新增 `apps/api/src/auth/token-delivery.ts`：统一交付边界，只有 `mode: 'LOCAL_DELIVERED'` 才返回 Token；否则 `SUPPRESSED`，不把 Token 写入响应、日志或审计。
- `apps/api/src/common/deployment-environment.ts` 新增 `simulationTokenDeliveryAllowed()`：**必须** `resolveDeploymentEnvironment(env) === 'development'` 且 `AUTH_TOKEN_SIMULATION_DELIVERY === 'true'`（严格字面量）。生产、preproduction、空值、未知值、大小写/数字变体一律关闭。
- 服务层只持久化 `hashToken(token)` 摘要；`verifyEmail` 再次读取当前 `app_user.email` 并检查 `AUTH_TOKEN_EMAIL_MISMATCH`，防止账号换邮箱后旧 Token 仍生效。
- 真实邮件传输未接入、未授权；因此生产路径为“抑制 + 不交付”，不是“降级为本地返回”。

### 负向证据
`apps/api/src/auth/phase17-security.test.ts`（9 项）覆盖：production 中即使显式开启标志仍 SUPPRESSED；缺失 NODE_ENV / 缺失标志 / 非字面量 true / preproduction 均 SUPPRESSED；仅 development + 字面量 true 才本地交付；响应 JSON 不含 Token。

## 2. P0-02 MFA 恢复邮件 Token 校验缺失

### 修复前
`completeMfaRecovery` 只依赖 `recoveryRequestId` 与同用户未消费 Token，没有把提交的邮件 Token 与 `mfa_recovery_request.email_token_hash` 绑定；存在请求 ID 猜测/跨请求复用的恢复路径。

### 修复后
- `requestMfaRecovery` 把邮件 Token 摘要写入 `email_token_hash`。
- `completeMfaRecovery` 在同一事务内 `FOR UPDATE` 读取请求，计算 `submittedHash = hashToken(emailToken)`，与 `row.email_token_hash` 逐字比较；不匹配立即 `ROLLBACK` 并抛 `MFA_RECOVERY_EMAIL_TOKEN_MISMATCH`（401）。
- 随后原子消费 email Token 与恢复码、禁用 MFA、销毁恢复码、撤销全部会话、写入 `MFA_RECOVERY_COMPLETED` 审计，最后 `COMMIT`；任一失败均回滚。
- 新增错误码 `AUTH_TOKEN_EMAIL_MISMATCH`、`MFA_RECOVERY_EMAIL_TOKEN_MISMATCH`（`apps/api/src/common/api-error.ts`）。

### 负向证据
`phase17-security.test.ts` 含错误 Token 拒绝、错误账户/重放/未绑定请求的静态与动态断言；`phase17-security.test.ts` 9/9 通过；全量测试见 `P17_GATE_TEST.log`。

## 3. 边界与结论

- 未改变冻结的 session.guard / platform.guard / PAY-SM 语义；哈希核验见 `P17_BASELINE_LEDGER_FROZEN.log`。
- 未接生产邮件、未开启商业 MFA enforce、未输出任何真实 Token。
- 生产路径安全的判断依据是“无模拟通道 + fail-closed 抑制 + 摘要比较”，而非真实邮件投递闭环。

```text
P0_SECURITY_REMEDIATION: PASS_ISOLATED_FAIL_CLOSED
P0_RUNTIME_DELIVERY: NOT_AUTHORIZED_NO_REAL_EMAIL
FROZEN_HASHES: 3/3 unchanged
```
