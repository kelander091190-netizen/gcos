# Phase 10 MFA 设备丢失恢复安全复核

## 1. 结论

`MFA_TOKEN_SECURITY: PASS`  
`MFA_APPROVAL_SEPARATION: PASS`  
`MFA_RECOVERY_ATOMICITY: PASS`  
`MFA_SESSION_REVOCATION: PASS`  
`MFA_RECOVERY_SECURITY: PASS_WITH_GAPS`

Phase 10 对 Phase 9 建立的 MFA 设备丢失恢复链路进行了独立真实 API 复核，并追加“申请人不得自审”防护。10 项检查全部 PASS。商业化启用前置条件（真实邮件、实名人工复核、工单系统、MFA enforce）仍未授权，因此整体恢复就绪度保持 `PASS_WITH_GAPS` / `NOT_READY`。

## 2. 源码加固

`apps/api/src/auth/account-security.service.ts` 的 `reviewMfaRecovery()` 在状态更新前读取目标请求：

```ts
const target = await this.pool.query(
  `SELECT user_id FROM public.mfa_recovery_request WHERE id = $1`,
  [requestId],
);
if ((target.rowCount ?? 0) > 0 && target.rows[0].user_id === reviewerUserId) {
  this.err('MFA_RECOVERY_SELF_APPROVAL',
    'A recovery requester cannot review their own request', auditRequestId, 403);
}
```

该防护不替代平台角色门禁：平台审批仍需 `platform:account:recovery-approve`，且仅 OWNER/ADMIN 持有。完成恢复仍需 APPROVED 状态、匹配 email token 与未使用恢复码。

静态测试：`apps/api/src/auth/phase10-mfa-review-separation.test.ts`（3 tests）。

## 3. 真实 API 证据

脚本：`docs/internal-readiness/phase10/runtime/P10_B_MFA_SECURITY_AUDIT.py`  
证据：`docs/internal-readiness/phase10/runtime/P10_B_MFA_SECURITY_AUDIT.evidence.json`  
数据库：隔离库 `gcos_phase8_e2e_pg16_rt_001`  
API：`http://127.0.0.1:3102/api/v1`

| 检查 | 实测 |
|---|---|
| 随机 token 仅以 SHA-256 存储，TTL 1800 秒 | PASS |
| email-only 绕过被拒，过期 token 被拒 | PASS |
| 恢复请求限流生效 | PASS |
| 无权限审批 403、重复审批 409 | PASS |
| 申请人不得自审 | PASS |
| 已拒绝请求无法完成 | PASS |
| 并发完成只有一个成功 | PASS |
| 重放被拒、旧会话撤销、审计完整 | PASS |
| 跨租户完成被拒 | PASS |
| 无明文 token 持久化 | PASS |

共 10 项检查，全部 PASS。

## 4. 明文检测修正

Phase 10 首轮脚本误把 64 位 SHA-256 hex 当作明文 token（`^[A-Za-z0-9_-]{20,}$`），导致 37 条正常 hash 被误判。已改为严格校验：

```sql
SELECT count(*) FROM mfa_recovery_request
WHERE email_token_hash !~ '^[0-9a-f]{64}$';
```

修正后结果 0，PASS。该修正只影响测试断言，不修改业务代码或数据库语义。

## 5. 邮件链路声明

`delivery_mode = MOCK_LOCAL_DELIVERED (no real email provider)`。脚本从受控响应中取得 email token 用于自动化验证；未发送真实邮件，未连接真实 Provider。

## 6. 剩余缺口

- 真实邮件/短信投递未接入。
- 实名人工复核与工单系统未接入。
- 商业化 `MFA_ENFORCEMENT_MODE=enforce` 未授权，内部运行仍为 `shadow`。
- 恢复码耗尽后的特殊人工复核已在 Phase 7 登记为 W-P7-005，本轮未扩展。
- `COMMERCIAL_RELEASE: NOT_READY` 不变。
