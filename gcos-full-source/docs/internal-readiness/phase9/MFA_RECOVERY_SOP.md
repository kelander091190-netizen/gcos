# GCOS Phase 9 — MFA 设备丢失恢复与人工复核 SOP

> 适用范围：隔离环境内部运营能力验证。商业化 MFA enforce 未启用（`MFA_COMMERCIAL_ENFORCEMENT: NOT_AUTHORIZED`）。本 SOP 不授权生产使用、真实身份资料或真实资金操作。

## 1. 目标与原则

1. 用户在丢失 TOTP 设备后，可在**人工身份复核通过**的前提下恢复账户访问。
2. 任何单一因素都不能完成恢复：
   - 仅邮箱无法恢复；
   - 仅恢复码无法绕过未审批请求；
   - 平台审批人无法接触用户邮箱令牌或恢复码；
   - 商户租户身份无法执行平台审批。
3. 恢复成功后必须：禁用 MFA、销毁全部恢复码、撤销全部会话、留下审计记录。
4. 全程 fail-closed：请求过期、越权、跨租户、状态不符均拒绝。

## 2. 角色与职责分离

| 角色 | 允许操作 | 禁止操作 |
| --- | --- | --- |
| 账户持有人 | 发起恢复请求；提供邮箱令牌与未使用恢复码 | 自行审批；自行修改平台角色 |
| PLATFORM_OWNER / PLATFORM_ADMIN | 审批或拒绝恢复请求（`platform:account:recovery-approve`） | 查看/输入用户恢复码或邮箱令牌 |
| PLATFORM_SUPPORT / PLATFORM_VIEWER | 无审批权限 | 任何恢复审批 |
| 商户租户角色 | 仅本租户业务操作 | 平台审批路由 |

权限由 `infrastructure/db/0033_phase9_legal_hold_permission.sql` 重定义的 `gcos_platform_role_permissions()` 给出，SUPPORT/VIEWER 不含 `platform:account:recovery-approve`。

## 3. 恢复流程

### 3.1 发起请求（用户侧）

- 端点：`POST /api/v1/auth/mfa/recovery/request`
- 请求体：`{"email": "<账户邮箱>"}`
- 限流：`auth-mfa-recovery-request`，3 次 / 1 小时，按 ip + endpoint fail-closed。
- 响应：`recoveryRequestId`、`status=PENDING_MANUAL_REVIEW`、本地投递令牌 `delivery.token`（隔离环境模拟值）。
- 反枚举：无论邮箱是否存在、账户是否启用 MFA，响应结构一致；只有**存在且已启用 MFA**的账户才落库生成待审请求。
- 请求 TTL：30 分钟（`MFA_RECOVERY_REQUEST_TTL_MS`）。

### 3.2 人工复核（平台侧）

- 端点：`POST /api/v1/platform/auth/mfa/recovery/:requestId/review`
- 守卫：`PlatformGuard` + `RequirePlatform('platform:account:recovery-approve')`
- 请求体：
  ```json
  { "decision": "APPROVE" | "REJECT", "reason": ">=3 字符的复核理由", "evidenceRef": "工单/证据编号（可选）" }
  ```
- 复核要求：
  1. 核验申请人身份材料与外部工单记录；
  2. 记录 `reason` 与 `evidenceRef`，审计事件写入 `auth_security_event`，含 `actorId` 与 `reviewerRole`；
  3. 仅 `PENDING_MANUAL_REVIEW` 状态可审，重复审批返回 409；
  4. 审批通过只改变请求状态，**不提供任何认证因子给用户**。

### 3.3 完成恢复（用户侧）

- 端点：`POST /api/v1/auth/mfa/recovery/complete`
- 请求体：
  ```json
  { "recoveryRequestId": "<26 位 ULID>", "emailToken": "<邮箱令牌>", "recoveryCode": "<未使用恢复码>" }
  ```
- 服务端在单事务内完成：
  1. `SELECT ... FOR UPDATE` 锁定请求；
  2. 校验请求属于当前用户、状态为 `APPROVED`、未过期；
  3. 原子消费邮箱令牌（`email_verification_token.used_at`）；
  4. 原子消费一枚未使用的恢复码（`mfa_recovery_code.used_at`）；
  5. `mfa_enrollment.enabled=false`；
  6. 删除该用户全部恢复码；
  7. 撤销该用户全部会话；
  8. 请求置 `COMPLETED`；
  9. 提交后写 `MFA_RECOVERY_COMPLETED:SUCCESS` 审计。

任一步失败即回滚，不产生部分恢复状态。

### 3.4 日常解绑（仍持有设备时）

- `POST /api/v1/auth/mfa/unbind`，DTO 接受 6 位 TOTP 或恢复码（`MfaStepUpDto`）。
- 必须先通过活体因子 step-up；仅有会话不足以解绑。
- 成功状态码 201。

## 4. 安全边界

- 邮箱令牌与恢复码哈希存储：请求表只存 `email_token_hash`（SHA-256），恢复码只存 `code_hash`；`mfa_recovery_request` 无 DELETE 授权。
- 恢复码一次性并发安全：`UPDATE ... WHERE used_at IS NULL RETURNING id` 单语句消费，并发下只有一个请求成功。
- 重新 enrollment 会销毁旧恢复码，旧码立即失效。
- 跨租户账户不能完成他人在册请求（409）。
- 旧会话在恢复完成后立即失效（401）。
- 数据库层：`gcos_app` 为 `NOSUPERUSER` / `NOBYPASSRLS`；平台身份与商户 RLS 上下文隔离。

## 5. 运行态证据

- 脚本：`docs/internal-readiness/phase9/runtime/P9_B_MFA_RECOVERY.py`
- 证据：`docs/internal-readiness/phase9/runtime/P9_B_MFA_RECOVERY.evidence.json`
- 最终执行：22 步真实 HTTP 调用，PASS。
- 覆盖：正常恢复码解绑、错误码拒绝、重新生成旧码失效、同码并发消费仅一次成功、email-only 拒绝、SUPPORT 审批 403、ADMIN 审批 201、跨租户 409、审计通过完成恢复、旧会话撤销、新会话重放 409、DB 只读证据（请求状态 COMPLETED、MFA disabled、恢复码未使用数 0、会话撤销数 >0、审计含 `MFA_RECOVERY_COMPLETED:SUCCESS`、令牌哈希格式 100% 合规）。

## 6. 商业化启用前检查（未完成）

- 本 SOP 仅证明内部隔离环境能力；生产邮件投递、真实身份材料核验流程、工单系统对接、平台审批人实名与轮岗、灾备与法务留存均未实施。
- `MFA_ENFORCEMENT_MODE=enforce` 的生产切换仍需创始人单独授权（W-P7-004 / W-P8-002）。
- 结论：`MFA_MANUAL_REVIEW_SOP: PASS`（内部 SOP 与运行证据闭合），`MFA_RECOVERY_READINESS: PASS_WITH_GAPS`（商业化前置条件未完成）。

---

记录时间：Phase 9 Workstream B。所有状态码与行为均来自隔离 API 真实响应，未使用直接 SQL 替代业务验收。
