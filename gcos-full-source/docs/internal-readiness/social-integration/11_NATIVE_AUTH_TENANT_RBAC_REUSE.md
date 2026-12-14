# 11 — GCOS Social 原生板块：统一登录 / 租户 / RBAC 复用补充盘点

> 任务：GCOS-CORE-SOCIAL-INTEGRATION-BASELINE-001（产品约束修正后补充）
> 性质：严格 READ_ONLY。唯一权威源 `E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`（源码），未连生产库。
> 产品约束（创始人已明确）：**GCOS Social 是 GCOS 原生业务板块，不是独立应用/独立 SaaS/独立登录门户；商户从 GCOS 统一后台进入 Social，无独立注册、无独立登录、无第二套商户身份。独立工作区/仓库仅用于开发隔离。**
> 标注：`EXISTS_VERIFIED`（源码+证据）/ `NOT_IMPLEMENTED` / `UNKNOWN` / `PROPOSED`（设计建议，当前源码不存在，不得当作已实现）。

---

## 0) 结论摘要

1. **统一登录**：Core 已有唯一商户会话 `gcos_session`（httpOnly Cookie，不透明令牌仅存 SHA-256 hash，TTL 7 天）；登录入口 `POST /auth/login`，校验 `SessionGuard.canActivate` → `req.auth={userId,tenantId,role,sessionId}`。Social 作为原生板块在同一 Next 同源 `/api/v1` 下**直接复用同一会话与同一 Guard**，无需第二套身份（`EXISTS_VERIFIED` 同域）。
2. **商户主体 / 租户**：权威实体是 `tenant`（`tenant_id CHAR(26)` ULID）+ `membership(tenant_id,user_id,role)`；`merchant_profile` 以 tenant_id 为键；KYB 法人实体是 `identity_entity`（按 tenant_id）。**`merchant_id` 仍为 UNKNOWN**——源码无独立权威 merchant_id，仅未执行 0036 有调用方传入的 `gcos_merchant_id`，不得假设 == tenant_id。
3. **RBAC**：静态角色矩阵（`membership.role` 三值 + 代码内权限矩阵 + `MerchantRoleGuard`）生效且有单测；动态 RBAC 表 0047 为 `FILE CREATION ONLY — NOT EXECUTED`，**不支持动态 `social:*` 权限命名空间**（`NOT_IMPLEMENTED`）。Social 菜单/操作应挂载到现有静态能力位，细粒度在 Social 域内自检（`PROPOSED`）。
4. **Step-up / MFA**：已有 operation-bound Step-up（`RequireHighRiskStepUp` + 内存 ticket）；唯一 ENFORCED 的高风险绑定 `identity_document_access` 实际服务 `file_object` 下载，非身份文件。Social 敏感操作复用需走同一守卫（`PROPOSED`），但 MFA 因子依赖未执行 0030，生产可用性 UNKNOWN。
5. **禁止事项**：全仓 grep `social.*(login|register|auth|session|identity|tenant|merchant|user|signup)` 命中 **0**；"social" 仅出现在官网 `social_links` 社交链接组件。无第二套商户身份/独立登录实现痕迹（`NOT_IMPLEMENTED`）。

---

## 1) 统一登录复用（可复用，无需第二套身份）

| 项 | 状态 | 源码路径:行号 | 类名/方法 | 证据 |
|---|---|---|---|---|
| 会话 Cookie | EXISTS_VERIFIED | `apps/api/src/auth/session.guard.ts:15`（`SESSION_COOKIE='gcos_session'`）；`auth.controller.ts:19-25,43` | `AuthController.setSessionCookie` | `sessionCookieSecurity()` httpOnly/sameSite=lax（`common/deployment-environment.ts:109-117`） |
| 有效期 | EXISTS_VERIFIED | `auth.service.ts:16`（`SESSION_TTL_MS=7d`）；`auth.controller.ts:12`（`COOKIE_MAX_AGE=7d`） | `AuthService` | auth.service.test.ts 真实 PG 7/7（PHASE25_API_FINAL_TESTS.log） |
| 令牌存储 | EXISTS_VERIFIED | `auth/crypto.ts:38-46`（`generateSessionToken` = 32B base64url；`hashToken`=SHA-256）；`0001_auth_tenant.sql:32-41`（`app_session.token_hash`） | `generateSessionToken`,`hashToken` | 测试「stores only token hash, never raw token」通过 |
| 登录入口 | EXISTS_VERIFIED | `auth.controller.ts:47-65`；`auth.service.ts:106-242`；DTO `auth.dto.ts:15` | `AuthController.login`,`AuthService.login` | `POST /auth/login`；Web `AuthForm.tsx:17`→`API_PATHS.auth.auth_login_post`（`api-endpoints.ts:22`） |
| 会话校验 Guard | EXISTS_VERIFIED | `auth/session.guard.ts:39-121`（cookie→hash→DB→membership/RLS 复核→`req.auth`） | `SessionGuard.canActivate` | `req.auth` 结构 `:17-22`；`GET /auth/me`（`auth.controller.ts:76-82`） |
| 前端同源传递 | EXISTS_VERIFIED | `apps/web/src/middleware.ts`（仅判断 cookie 存在，不判权限）；`apps/web/src/lib/api-client.ts`（`credentials:'include'`） | `middleware`,`apiRequest` | 同源 `/api/v1/**`，httpOnly cookie 自动携带 |
| 商户登出 | EXISTS_VERIFIED | `auth.service.ts:244-247`；`auth.controller.ts:67-74` | `AuthService.logout` | `POST /auth/logout`，置 `revoked_at` |

**Social 作为原生板块如何复用（EXISTS_VERIFIED 同域）**：Social 页面在统一后台登录后已持有 `gcos_session`；Social API 若在 API 进程内实现，直接用 `@UseGuards(SessionGuard)` 读同一 cookie 与 `app_session`，取 `req.auth.userId/tenantId/role`，即为同一商户身份；前端经 `api-client.ts` 同源请求自动携带 cookie，无需 Social 自签令牌或自建注册表。**跨进程/独立微服务的会话验证当前无现成 API**（无 M2M/无 Token 验证端点，全仓 grep `jsonwebtoken|jose|client_credentials|x-service` 0 命中）——若 Social 部署为独立服务，这是 `PROPOSED POST /internal/auth/verify`（受控内网 + 服务身份），当前 `NOT_IMPLEMENTED`。

---

## 2) MerchantEntity 与 Tenant 关联链路

| 项 | 状态 | 源码路径:行号 | 表/字段 / 方法 | 说明 |
|---|---|---|---|---|
| 租户根实体 | EXISTS_VERIFIED | `infrastructure/db/0001_auth_tenant.sql:54-61`；`merchant.service.ts:35-47` | `tenant(id CHAR(26), owner_user_id, name, status)` | tenant_id 是隔离边界与商户权威标识 |
| 商户展示档案 | EXISTS_VERIFIED | `0001_auth_tenant.sql:71-77`；`merchant.service.ts:71-123` | `merchant_profile(tenant_id PK, display_name, contact_email)` | 以 tenant_id 为键，无独立 merchant_id |
| 用户↔商户↔租户链路 | EXISTS_VERIFIED | `0001_auth_tenant.sql:24-30,63-69`；`auth.service.ts:43-67`；`session.guard.ts:81-109` | `app_user.id` → `membership(tenant_id,user_id,role)` → `tenant.id` | 注册一事务建齐 5 表；会话以 membership 复核 |
| 用户主租户解析 | EXISTS_VERIFIED | `auth.service.ts:177-188`；`0041_phase14_mfa_recovery_tenant_isolation.sql:67-84` | `AuthService.login` / DEFINER `gcos_user_primary_tenant_id` | 一 user 可多 membership；取 `ORDER BY created_at, tenant_id LIMIT 1` |
| KYB 法人实体 | EXISTS_VERIFIED（源码）/ 生产执行 UNKNOWN | `infrastructure/db/0028_identity_persistence.sql:53-68`；`identity/identity.types.ts:113-125` | `identity_entity(id, tenant_id, subject_type, legal_name…)`；TS `MerchantEntity` | 实体按 tenant_id 归属；`subject_type` ENTITY/SOLE_PROPRIETOR/INDIVIDUAL_CREATOR（`identity.types.ts:73`） |
| 实体绑定 tenant | PARTIAL（默认内存模拟） | `identity/merchant-entity-binding.ts:13-92`；`identity.module.ts:63-74`；`0043_...sql:89-102` | `MerchantEntityBinding(tenant_id,entity_id)`；`InMemoryMerchantEntityBinding` | 默认 `memory`（`NON_PERSISTENT_MOCK`）；postgres 模式依赖未执行 0043；`source` 强制 `INTERNAL_SIMULATION` |
| `merchant_id` 权威 | **UNKNOWN（未变化）** | `0036_phase11_provider_foundation.sql:22-27,82-85`（头部 `FILE CREATION ONLY — NOT EXECUTED`）；`providers/adapters/postgres-provider-binding.store.ts:32,57` | `gcos_merchant_id`（调用方传入，与 tenantId 并列） | 源码无独立权威 merchant_id；**不得假设 == tenant_id，不得依赖其存在** |
| 身份文件 vs 媒体 | EXISTS_VERIFIED | `0028_identity_persistence.sql:215-250`（`identity_encrypted_object` BYTEA 密文）；`files/file.service.ts`（`file_object`+MinIO） | - | 分表分通道（交叉引用 social-data-researcher `D_DATABASE_FILES.md` §2.2） |

**链路结论**：`app_user`（自然人登录主体）→ `membership`（角色绑定）→ `tenant`（商户主体/隔离边界）；KYB 法人 `identity_entity` 与 `merchant_profile` 均挂在 `tenant_id` 上。core 无独立 merchant_id 权威，Social 识别商户一律用 `tenant_id`。

---

## 3) RBAC 复用（不自建权限体系）

| 项 | 状态 | 源码路径:行号 | 类/装饰器 | 说明 |
|---|---|---|---|---|
| 角色枚举 | EXISTS_VERIFIED | `0001_auth_tenant.sql:50-52`；`auth/merchant-permissions.ts:26-32` | `MERCHANT_ROLE`（OWNER/STAFF/FINANCE） | 权威在 `membership.role` DB enum |
| 权限模型（静态能力位） | EXISTS_VERIFIED | `auth/merchant-permissions.ts:10-84`（`MERCHANT_ROLE_PERMISSIONS`/`hasMerchantPermission`） | `MerchantPermission`（READ/CREATE/UPDATE/DELETE/PUBLISH/REVIEW/REFUND/SETTLEMENT_*/MEMBER_MANAGE/SETTINGS_MANAGE） | 代码内静态矩阵；测试 14/14（`merchant-role.guard.test.ts`） |
| 权限 Guard + 审计 | EXISTS_VERIFIED | `auth/merchant-role.guard.ts:23-172`（重读 DB role、fail-closed、写 `merchant_permission_audit`） | `MerchantRoleGuard`,`@RequireMerchantPermission`,`@MerchantOwnerOnly` | 使用例 `merchant-team.controller.ts:28-127` |
| 平台 RBAC | EXISTS_VERIFIED | `0007_platform_admin.sql:29-30,88-108`；`platform/platform.guard.ts:21-24,91-98` | `platform_role_name`（OWNER>ADMIN>SUPPORT>VIEWER）；`@RequirePlatform('platform:*')` | 平台权限与商户能力严格隔离，禁止互映射 |
| 动态 RBAC 表 | NOT_IMPLEMENTED | `0047_phase31_merchant_rbac.sql:1-136`（`FILE CREATION ONLY — NOT EXECUTED — NO PRODUCTION CONNECTION`） | `merchant_role/merchant_permission/merchant_role_permission` | `permission_key` 正则可容 `social:*`，但未执行，当前不支持 |

**Social 如何挂接（PROPOSED，需 team-lead/后端确认，不得改现有代码）**：
- 菜单可见性：读 `GET /merchant/team/permissions`（`merchant-team.controller.ts:44-50`）返回的 `viewer_role` + 角色能力矩阵，用现有 `READ/SETTINGS_MANAGE/MEMBER_MANAGE` 等能力位控制 Social 入口显隐；服务端路由一律加 `@UseGuards(SessionGuard)` + `@RequireMerchantPermission(<现有能力位>)`。
- Social 细粒度操作：因当前无动态命名空间，采用「Social 域内能力映射表」——Social 权限→Core 静态能力（如 `social:post:publish`→`PUBLISH`、`social:member:invite`→`MEMBER_MANAGE`），Core Guard 只认已有能力位，Social 细粒度在 Social 服务内二次判定；未来若启用 0047 再按 `merchant_permission.permission_key='social:*'` 扩展，始终不写 `membership.role`。
- 平台侧 Social 治理：挂 `PlatformGuard` + `@RequirePlatform('platform:*')`（现无 `platform:social:*`，需新增权限项，PROPOSED）。

---

## 4) Step-up / MFA 复用

| 项 | 状态 | 源码路径:行号 | 类/装饰器 | 说明 |
|---|---|---|---|---|
| 高风险操作清单 | EXISTS_VERIFIED | `auth/mfa-policy.ts:19-35`（`HIGH_RISK_OPERATIONS`） | - | 含 `bulk_export/permanent_delete/identity_document_access/feature_flag_change` 等 |
| Step-up ticket | EXISTS_VERIFIED（单测）/ 生产可用性 UNKNOWN | `auth/step-up.service.ts:56-199`；`mfa-enforcement.interceptor.ts:114-161` | `StepUpService`,`@RequireHighRiskStepUp` | ticket 内存 Map、5min TTL、绑定 user/role/scope/tenant/session；重启失效 |
| 绑定矩阵 | EXISTS_VERIFIED | `auth/high-risk-operation.registry.ts:25-...`（多项 `NO_REAL_HANDLER`；`identity_document_access` 唯一 ENFORCED `:137-148`） | `HIGH_RISK_OPERATION_POLICIES` | `identity_document_access` 实绑 `files/file.controller.ts:50-59` 的 `downloadUrl`（file_object 媒体），**非身份文件**（交叉引用 D 组） |
| MFA 因子 | EXISTS_VERIFIED（源码）/ 生产 UNKNOWN | `auth/account-security.service.ts:348-451,833-873`；`0030_auth_onboarding_security.sql:1-3`（`FILE CREATION ONLY — NOT EXECUTED`） | `beginMfaEnrollment`,`verifyMfaFactor` | PHASE25 日志 `mfa-real-flow.runtime.integration.test.ts` 7 skipped；需 `AUTH_MFA_ENCRYPTION_KEY` |

**Social 敏感操作复用（PROPOSED）**：若 Social 有批量导出/永久删除/敏感配置变更，服务端路由加 `@RequireHighRiskStepUp('<已声明操作>')`，前端先 `POST /auth/mfa/step-up/challenge`（`account-security.controller.ts:192-220`）取 ticket，再随请求带 `x-step-up-token`；范围为现有 `HIGH_RISK_OPERATIONS`，不新增无 handler 的虚构操作。强依赖 MFA 因子可用性，而因子表来自未执行 0030 →上线前须核实生产库与 env。

---

## 5) 禁止事项核实：无第二套商户身份

| 检索 | 结果 | 证据 |
|---|---|---|
| `social.*(login|register|auth|session|identity|tenant|merchant|user|signup)` in `apps/api/src` + `apps/web/src`（TS/TSX，大小写不敏感） | **0 命中** | grep 本次执行，见"证据覆盖" |
| `CREATE TABLE ... social` / `social_session` / `social_user` / `social_app` in `infrastructure/db/*.sql` | **0 命中** | grep 本次执行 |
| `social` 关键词 in `apps/api/src` + `apps/web/src` + `packages` | 42 命中，**全部为官网 `social_links`（社交平台链接）组件/SEO 元数据**，无身份语义 | `website/block-registry.ts:335,598`、`site-settings.ts:18-31`、`website.dto.ts:184` 等 |
| 会话 Cookie 常量总数 | 商户 `gcos_session`、平台 `gcos_platform_session`、买家 `gcos_buyer_session` 三类；**无 social session** | `session.guard.ts:15`、`platform.guard.ts:19`、`buyer.constants.ts:3` |

**结论：NOT_IMPLEMENTED**——源码中不存在任何 Social 独立注册/独立登录/第二套商户身份的实现或痕迹。唯一登录入口是统一 `POST /auth/login`（`AuthForm.tsx:17` 单点调用），平台/买家为既有分离凭证路径（非 Social 专属）。这符合"原生板块"约束：不应新增第二套身份。

---

## 6) 证据覆盖与局限

**证据来源**：
- 源码：`auth/{session.guard.ts,auth.service.ts,auth.controller.ts,auth.dto.ts,crypto.ts,merchant-permissions.ts,merchant-role.guard.ts,account-security.service.ts,account-security.controller.ts,mfa-policy.ts,mfa-enforcement.interceptor.ts,step-up.service.ts,high-risk-operation.registry.ts}`、`platform/{platform.guard.ts,platform.service.ts}`、`merchant/{merchant.service.ts,merchant-team.service.ts,merchant-team.controller.ts}`、`identity/{identity.module.ts,identity.types.ts,identity.service.ts,merchant-entity-binding.ts,merchant-identity.controller.ts,postgres-account-lifecycle.store.ts}`、`db/database.module.ts`、`files/file.controller.ts`、`web/{middleware.ts,lib/api-client.ts,lib/api-endpoints.ts,components/marketing/AuthForm.tsx}`。
- SQL：`0001_auth_tenant.sql`、`0007_platform_admin.sql`、`0028_identity_persistence.sql`、`0030_auth_onboarding_security.sql`、`0036_phase11_provider_foundation.sql`、`0037`、`0041`、`0043`、`0047`、`0055`。
- 执行日志：`docs/internal-readiness/phase25/runtime/PHASE25_API_FINAL_TESTS.log`（auth.service.test.ts 7/7 真实 PG；merchant-role.guard 14/14；mfa-real-flow 7 skipped）；`docs/internal-platform-completion/*.log`（platform-owner-bootstrap 11/11）。

**局限**：严格只读，未连生产库；大量迁移头部自述 `FILE CREATION ONLY — NOT EXECUTED`，其表/列在生产是否存在属 UNKNOWN；测试日志来自既有 phase25/internal-platform-completion，本次未重跑；"无第二套身份"基于对当前工作区源码的全量 grep，不能排除工作区外（如独立开发工作区）未来新增实现。

---

## 7) UNKNOWN 清单

1. **`merchant_id` 权威来源**：UNKNOWN（无独立权威；`gcos_merchant_id` 仅在未执行 0036 且调用方传入；不得 == tenant_id）。
2. **0030/0036/0043/0047/0055 等 FILE CREATION ONLY 迁移是否已在生产执行**：UNKNOWN；0055 明确未注册台账/生产未执行（BLOCKED_AUTH）。
3. **生产是否有已启用 MFA 因子、real email transport**：UNKNOWN；一次性令牌生产 SUPPRESSED，MFA 真实流 7 skipped。
4. **动态 `social:*` 权限命名空间**：NOT_IMPLEMENTED（0047 未执行）。
5. **跨进程 Social 会话验证 / M2M 服务身份**：NOT_IMPLEMENTED（无现成 API；PROPOSED 端点未建）。
6. **`merchant_permission_audit` 表在生产是否真实存在**：UNKNOWN（来自 0037，未逐表核验执行状态）。
7. **身份文件读取在生产走 memory 还是 postgres 绑定**：UNKNOWN（默认 memory=`NON_PERSISTENT_MOCK`；postgres 依赖未执行 0043）。
8. **平台侧 Social 治理权限项 `platform:social:*`**：NOT_IMPLEMENTED（现无，PROPOSED 新增）。
