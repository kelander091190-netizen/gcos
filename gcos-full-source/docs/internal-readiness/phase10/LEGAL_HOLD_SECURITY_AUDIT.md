# Phase 10 Legal Hold 安全复核

## 1. 结论

`LEGAL_HOLD_TARGET_VALIDATION: PASS`  
`LEGAL_HOLD_PLATFORM_ISOLATION: PASS`  
`LEGAL_HOLD_LEAST_PRIVILEGE: PASS`

Phase 10 对 Phase 9 的 legal-hold 目标校验进行了独立复核。修订后的 `assertLegalHoldTarget()` 不再要求当前仍存在 active membership：只要 tenant/user 均未删除，且存在 membership、app_session 或 account_lifecycle 三类持久关系证据之一，真实平台 API 即可施加法定保留；任意 tenant/user 猜测、已删除租户/用户及跨租户错配仍被拒绝。

本轮没有放宽平台角色权限：`PLATFORM_OWNER` / `PLATFORM_ADMIN` 仍唯一持有 `platform:account:legal-hold`，`PLATFORM_SUPPORT` / `PLATFORM_VIEWER` 与商户身份均不能调用。`gcos_app` 仍为 `rolsuper=false, rolbypassrls=false`。

## 2. 源码复核

关键实现位于 `apps/api/src/identity/postgres-account-lifecycle.store.ts`：

- `assertLegalHoldTarget()` 在 `applyLegalHold()` 与 `releaseLegalHold()` 两个入口之前强制调用。
- SQL 条件：
  - `tenant.id = $1 AND tenant.deleted_at IS NULL`
  - `app_user.id = $2 AND app_user.deleted_at IS NULL`
  - 三类关系证据之一：
    - `membership(tenant_id, user_id)`
    - `app_session(tenant_id, user_id)`
    - `account_lifecycle(tenant_id, user_id)`
- 校验失败抛 `LIFECYCLE_TARGET_NOT_FOUND`，由真实 API 返回 403。

静态测试 `apps/api/src/identity/phase10-legal-hold-target.test.ts` 已覆盖两处调用、非删除约束、三类证据与负向拒绝。

## 3. 真实 API 运行证据

脚本：`docs/internal-readiness/phase10/runtime/P10_C_LEGAL_HOLD_SECURITY_AUDIT.py`  
证据：`docs/internal-readiness/phase10/runtime/P10_C_LEGAL_HOLD_SECURITY_AUDIT.evidence.json`  
数据库：隔离库 `gcos_phase8_e2e_pg16_rt_001`  
API：`http://127.0.0.1:3102/api/v1`

所有 legal-hold 决策与状态变更均通过真实 API 完成；SQL 仅用于创建隔离身份/会话/关系 fixture 和只读验证，不替代业务调用。

| 场景 | 预期 | 实测 |
|---|---:|---:|
| 仅 app_session 证据的历史账户，PLATFORM_SUPPORT 申请 | 403 | 403 |
| 仅 app_session 证据的历史账户，错配 tenantId | 403 | 403 |
| 无任何关系的 tenant/user | 403 | 403 |
| 已删除 user，但有 session | 403 | 403 |
| 已删除 tenant，但有 session | 403 | 403 |
| 拒绝目标未产生 lifecycle/audit 行 | 通过 | 通过 |
| 仅 app_session 证据的历史账户，PLATFORM_ADMIN 申请 | 201 | 201，RETAINED |
| 仅 account_lifecycle 证据的历史账户，PLATFORM_ADMIN 申请 | 201 | 201，RETAINED |
| 仍有 active membership 的账户 | 201 | 201，RETAINED |
| 平台角色矩阵与 gcos_app RLS 姿态 | 不变 | 不变 |

共 9 项检查、10 个真实 HTTP 步骤，全部 PASS。

## 4. 关键验证细节

- 历史 session fixture：`membership=0, app_session=1, account_lifecycle=0, audit=0`。API 施加保留后：`0:1:1:1`，DB 行 `RETAINED:true:P10C_SESSION_EVIDENCE_HOLD`，审计含 `LEGAL_HOLD_APPLIED:RETAINED`。
- 历史 lifecycle fixture：`membership=0, app_session=0, account_lifecycle=1, audit=0`。API 施加保留后：`0:0:1:1`，DB 行 `RETAINED:true:P10C_LIFECYCLE_EVIDENCE_HOLD`。
- 任意目标、已删除用户、已删除租户三次拒绝后，关系计数分别保持 `0:0:0:0`、`0:1:0:0`、`0:1:0:0`，无业务/审计副作用。
- 权限矩阵 SQL 实测：
  - `PLATFORM_ADMIN:t`
  - `PLATFORM_OWNER:t`
  - `PLATFORM_SUPPORT:f`
  - `PLATFORM_VIEWER:f`
- `gcos_app`：`false:false`。

## 5. 边界与剩余说明

- 未验证真实生产数据库、真实身份资料或真实法定保全工单；本证据仅适用于隔离 PG16 与 Mock/内部 fixture。
- `releaseLegalHold()` 仍要求 MFA step-up；本轮未启用商业化 MFA enforce，也未绕过该门禁。
- 历史账户保留依赖三类持久关系证据；若三类证据均不存在，仍 fail-closed 拒绝。这是刻意设计，不能通过任意 SQL 构造关系来规避平台权限。
- `COMMERCIAL_RELEASE: NOT_READY` 不因本轮内部安全复核改变。
