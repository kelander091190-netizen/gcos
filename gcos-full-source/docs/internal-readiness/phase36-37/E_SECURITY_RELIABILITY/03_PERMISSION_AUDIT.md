# Phase36 E 组 — 权限审计报告（03_PERMISSION_AUDIT）

TASK_ID: `GCOS-P36P37-E-SEC-01`
角色: security-lead
日期: 2026-12-13
方法: 静态审计 + 现有安全测试语义核对（只读；未改源码、冻结文件、RLS）。证据 SHA256 `98284577…44903d`（evidence/05_PERMISSION_AUDIT_RAW.txt）。

---

## 0. 结论

服务端授权体系为**最小权力 + 失败闭合**，四类边界（商户能力、平台权限、高风险 step-up、租户隔离）均有测试背书。审计未发现越权放行；发现 1 项需最终交付时同步的在途差异（见 06 报告 §4），以及若干已登记的残留/口径事项。RLS 双 GUC 收敛属 db-lead #8，本报告只审计不重复改动。

---

## 1. 角色权限矩阵核对

商户能力 11 项（READ/CREATE/UPDATE/DELETE/PUBLISH/REVIEW/REFUND/SETTLEMENT_READ/SETTLEMENT_REQUEST/MEMBER_MANAGE/SETTINGS_MANAGE），DB 枚举 `membership_role` = OWNER/STAFF/FINANCE（`merchant-permissions.ts:10-62`）：

| 角色 | 授权能力 | 约束 |
|---|---|---|
| MERCHANT_OWNER | 全部 11 项 | 唯一可 DELETE/REFUND/MEMBER_MANAGE/SETTINGS_MANAGE；owner-only 守卫 |
| MERCHANT_STAFF | READ/CREATE/UPDATE/PUBLISH/REVIEW | 不含任何资金/成员/设置能力 |
| MERCHANT_FINANCE | READ/SETTLEMENT_READ/SETTLEMENT_REQUEST | **不可执行资金移动**，request ≠ execute |

平台强制 MFA 角色（`mfa-policy.ts:16-17`）= `{PLATFORM_OWNER, PLATFORM_ADMIN}` / `{MERCHANT_OWNER}`；SUPPORT/VIEWER/STAFF 按 D-4 最小权力不入集（有测试 `phase10-mfa-review-separation.test.ts` 背书）。测试 `merchant-role.guard.test.ts` 明确验证「staff/finance never receive owner-only or money capabilities」「merchant capabilities are not platform permissions」。

---

## 2. 授权不可绕过核对

- **身份来源**：`MerchantRoleGuard`（`merchant-role.guard.ts:69-124`）只取 `req.auth`（SessionGuard 服务端派生），测试「ignores a forged client tenant field and uses the session tenant only」证明客户端伪造 tenant 无效。
- **实时角色**：通过 `withTenant` 在事务内重读 `membership.role` + `tenant.status`，陈旧会话角色不被信任；未知/非 active/不可读 membership 均 fail-closed 403。
- **平台边界**：`PlatformGuard` 用独立 cookie + SECURITY DEFINER `gcos_platform_resolve_session($1)` 解析权限集，不信任任何 claim；`@RequirePlatform` 权限位逐路由声明（17 处）。
- **拒绝也审计**：`MerchantRoleGuard.deny()` 在任何拒绝路径写 `merchant_permission_audit`；审计不可用不转 allow（`:126-142`）。

---

## 3. 高风险 Step-up 与会话/撤销

- 13 项高风险操作注册表（`high-risk-operation.registry.ts`）逐条绑定：`ENFORCED` 真实 handler 携带原守卫 + `@RequireHighRiskStepUp`；4 项 `NO_REAL_HANDLER`（fee_policy_publish/corridor_open/permanent_delete/key_rotation）为显式审计事实，测试「does not fabricate decorators for operations without real handlers」证明未伪造覆盖。
- Step-up 票据（`step-up.service.ts`）：真实 MFA 因子通过后签发，TTL 5min、单次消费、绑定 user/role/scope/tenant/sessionKey/operation；重放/错配/过期 fail-closed；`invalidateSession()` 在会话变更时清除票据。测试「fails closed for missing, wrong-operation, expired, session and tenant contexts」「invalidates outstanding tickets on session change」通过。
- 全局拦截器（`mfa-enforcement.interceptor.ts:114-161`）：高风险票据门独立于 `MFA_ENFORCEMENT_MODE`（off/shadow/enforce），测试「global interceptor enforces tickets even when MFA mode is off」证明 off 模式下高风险仍拦截。
- 会话失效/撤销：`resetPassword`/`disableMfa`/MFA recovery complete 均在事务内 `UPDATE app_session SET revoked_at=now()` 全量吊销；`revokeAllSessions()` 审计记录。SessionGuard 对 revoked/expired 会话清 cookie（IR-006）。

---

## 4. CSRF / XSS / 注入 / 限流（授权相关）

- CSRF：双提交 + Origin/Referer 同源，失败清 cookie 并 403（`csrf.guard.ts`）；14 处源码引用（含 buyer 专用守卫）。**残留**：冻结写路径未自动包裹（源码注释明确），属前端接线任务；已由 #11 处理中。
- XSS/头：`nosniff`/`X-Frame-Options:DENY`/`Referrer-Policy:no-referrer`。
- 参数校验：全局 `ValidationPipe({whitelist,transform,forbidNonWhitelisted})`。
- 限流：Redis Lua 原子计数 + fail-closed；登录/OTP/买家关键路径均有 `@RateLimit`。
- SQLi：全部 SQL 参数化（`$1..$n`），静态抽查未见拼接；DB 上下文经 `withTenant` 校验 ULID。
- SSRF：Provider 出网 DISABLED（无真实 endpoint）；文件预签名需公网 endpoint 显式配置，非开发 fail-closed。

---

## 5. 审计表与日志泄露

24 张 append-only 审计/事件表（platform_audit_log、auth_security_event、merchant_permission_audit、identity_access_audit、financial_audit_log、refund_audit_log、ops_audit_entry、account_lifecycle_audit 等）。日志侧：`all-exceptions.filter.ts` 未处理异常仅记 `requestId` + 异常字符串；令牌/口令/密钥不进日志、审计或响应（account-security.service 多处注释与实现）。残留审查项：`String(exception)` 可能含栈/SQL 文本，建议最终交付前做一次日志脱敏脚本扫描（非本次阻断项）。

---

## 6. 职责边界声明

- RLS 双 GUC 平台维口径（`app.platform_ops_scope`/`app.platform_actor_id` vs 单值 `app.platform_context`）属 **db-lead #8**，本报告仅登记，未改任何 SQL/RLS。
- `apps/web/src/lib/w3/api.ts` 在途改动属 **frontend-lead #11**，本报告仅记录哈希差异，未改其源码。
