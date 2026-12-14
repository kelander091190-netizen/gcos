# A/B/C 身份·租户·RBAC 只读盘点（GCOS-CORE-SOCIAL-INTEGRATION-BASELINE-001）

> 性质：READ_ONLY。唯一权威源 `E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`（源码）。
> 未连接任何生产库/Provider；凡无源码可证者标 `UNKNOWN`。本文件不是 10 份正式交付物之一。

## 1) 范围与方法

领域 A（身份认证）、B（租户与商户）、C（RBAC）。实际读取/核验的主要路径：

- 认证：`apps/api/src/auth/{session.guard.ts,auth.service.ts,auth.controller.ts,crypto.ts,token-delivery.ts,merchant-permissions.ts,merchant-role.guard.ts,account-security.service.ts,account-security.controller.ts,mfa-policy.ts,mfa-enforcement.interceptor.ts,mfa-enforcement-mode.ts,step-up.service.ts,high-risk-operation.registry.ts,auth.module.ts}`；测试 `auth.service.test.ts,merchant-role.guard.test.ts,crypto.test.ts,phase18-step-up.test.ts` 等。
- 平台管理员：`apps/api/src/platform/{platform.guard.ts,platform-auth.controller.ts,platform.service.ts}`。
- 商户/团队：`apps/api/src/merchant/{merchant.service.ts,merchant-team.service.ts,merchant-team.controller.ts}`。
- 身份：`apps/api/src/identity/{identity.module.ts,merchant-entity-binding.ts,postgres-account-lifecycle.store.ts,identity-document-store.ts,postgres-identity.repository.ts}`。
- DB 上下文：`apps/api/src/db/{database.module.ts,test-db.config.ts}`；其他适配器 grep `withTenant/set_config`。
- 前端：`apps/web/src/middleware.ts`、`apps/web/src/lib/api-client.ts`；买家凭证 `apps/api/src/buyer/{buyer.constants.ts,buyer-session.guard.ts}`。
- SQL：`infrastructure/db/{0001_auth_tenant.sql,0007_platform_admin.sql,0030_auth_onboarding_security.sql,0037_phase13_merchant_rbac_settlement.sql,0041_phase14_mfa_recovery_tenant_isolation.sql,0043_phase20_core_persistence_and_buyer_commerce.sql,0047_phase31_merchant_rbac.sql,0055_phase36_account_lifecycle_dual_guc.sql}`。
- 证据日志：`docs/internal-readiness/phase25/runtime/PHASE25_API_FINAL_TESTS.log`、`docs/internal-platform-completion/*.log`。

状态分类口径：`IMPLEMENTED_AND_VERIFIED`=源码+可见测试执行证据；`IMPLEMENTED_NOT_VERIFIED`=源码在但无本次可见执行证据；`PARTIAL`/`NOT_IMPLEMENTED`/`BLOCKED_AUTH`/`UNKNOWN` 按证据严格判定。注意：大量关键 SQL 头部自述 `FILE CREATION ONLY — NOT EXECUTED`，其表/列在生产库是否存在属 `UNKNOWN`，源码存在不等于生产生效。

---

## 2) 能力表（能力项 | 状态 | 源码路径:行号 | 类/方法 | API | 证据 | 限制）

### 领域 A — 身份认证

| 能力项 | 状态分类 | 源码路径:行号 | 类名/方法名 | API 路径 | 证据 | 当前限制 |
|---|---|---|---|---|---|---|
| 商户登录（邮箱+密码） | IMPLEMENTED_AND_VERIFIED | `apps/api/src/auth/auth.service.ts:106-242`；`auth.controller.ts:47-65` | `AuthService.login` / `AuthController.login` | `POST /auth/login` | auth.service.test.ts 真实 PG 7/7 通过（`PHASE25_API_FINAL_TESTS.log`） | 仅邮箱密码；登录成功不要求 MFA |
| 注册（建 app_user+tenant+membership OWNER+merchant_profile+session 一事务） | IMPLEMENTED_AND_VERIFIED | `auth.service.ts:27-103` | `AuthService.register` | `POST /auth/register` | auth.service.test.ts「registers…atomically」通过 | tenant_id 服务端生成，客户端不可指定 |
| 服务端不透明会话令牌（非 JWT） | IMPLEMENTED_AND_VERIFIED | `auth/crypto.ts:38-46`（`generateSessionToken`/`hashToken`）；`auth.service.ts:16`（TTL=7天） | `generateSessionToken`,`hashToken` | - | crypto.test.ts 5/5 通过；auth.service.test.ts「stores only token hash」通过 | 无 JWT/ACCESS+REFRESH 双令牌；全局无 jsonwebtoken/jose 依赖 |
| 会话校验 Guard（cookie→token_hash→DB→membership/RLS 复核） | IMPLEMENTED_NOT_VERIFIED | `auth/session.guard.ts:39-121`（`AuthContext` 17-22） | `SessionGuard.canActivate` | 全局商户路由 `@UseGuards(SessionGuard)` | platform.service.test.ts 等通过 SessionGuard 真实 PG 路径；无专门 session.guard.test.ts | `req.auth` 由 Guard 注入；无对外「Token 验证 API」 |
| 用户 ID / 身份上下文来源 | IMPLEMENTED_AND_VERIFIED | `session.guard.ts:102-115`；`auth.service.ts:250-269`（`me`） | `SessionGuard`,`AuthService.me` | `GET /auth/me` | auth.service.test.ts 覆盖 RLS 场景 | userId/tenantId 仅来自 session+membership，绝不读客户端 header |
| 登出/撤销当前会话 | IMPLEMENTED_AND_VERIFIED | `auth.service.ts:244-247`；`auth.controller.ts:67-74` | `AuthService.logout` | `POST /auth/logout` | auth.service.test.ts「logout revokes the session」通过 | 仅撤销当前 sessionId |
| 撤销全部会话 | IMPLEMENTED_NOT_VERIFIED | `auth/account-security.service.ts:929-943`；`account-security.controller.ts:273-287` | `revokeAllSessions` | `POST /auth/sessions/revoke-all` | account-security.service.test.ts 存在 | 依赖 0030（未执行）列则主路径仍可用 |
| 平台管理员登录（独立 cookie，SECURITY DEFINER 解析） | IMPLEMENTED_AND_VERIFIED | `platform/platform.service.ts:33-76`；`platform/platform.guard.ts:50-109`；`0007_platform_admin.sql:112-139` | `PlatformService.login`,`PlatformGuard.canActivate`,`gcos_platform_resolve_session` | `POST /platform/auth/login`,`GET /platform/auth/me` | platform-owner-bootstrap.test.ts 真实 PG 11/11 通过；platform.service.test.ts 真实 PG 测试 | 平台会话 TTL=12h；cookie `gcos_platform_session` 与商户隔离 |
| 服务间认证（M2M / client_credentials / 内部 JWT） | NOT_IMPLEMENTED | 全仓 grep `jsonwebtoken/jose/m2m/client_credentials/x-service` 无命中 | - | - | 无源码证据 | 内部调用靠服务内 `withTenant` 直接访问 DB，无独立 M2M 身份 |
| 正式 Token 验证 API | NOT_IMPLEMENTED | `session.guard.ts`（Guard 内联校验，无 controller 暴露） | - | - | 无源码 | 仅 Guard，供 Social 复用的「验证端点」不存在 |
| 认证失败处理（统一错误、限流、锁定） | PARTIAL | `auth.controller.ts:27-65`（RateLimit）；`auth.service.ts:115-166`（失败计数 best-effort）；`common/deployment-environment.ts` | `RateLimitGuard`,`AuthService.login` | - | auth 限流测试存在 | 锁定/审计依赖 0030（FILE CREATION ONLY）；生产锁定能力为 best-effort，未验证 |
| MFA/TOTP 注册·确认·恢复码 | IMPLEMENTED_NOT_VERIFIED | `account-security.service.ts:348-451,833-873`；`account-security.controller.ts:143-271` | `beginMfaEnrollment`,`confirmMfa`,`verifyMfaFactor` | `POST /auth/mfa/*` | `mfa-real-flow.runtime.integration.test.ts` 在 PHASE25 日志中为 **7 skipped** | 表 `mfa_enrollment` 来自 0030（未执行）；需 `AUTH_MFA_ENCRYPTION_KEY`；真实生产因子是否存在 UNKNOWN |
| MFA 强制策略 + 高风险 Step-up | IMPLEMENTED_NOT_VERIFIED | `mfa-policy.ts:16-90`；`mfa-enforcement.interceptor.ts:97-212`；`mfa-enforcement-mode.ts:22-31`；`step-up.service.ts:56-199` | `MfaPolicyService`,`MfaEnforcementInterceptor`,`StepUpService` | `POST /auth/mfa/step-up/challenge`,`POST /platform/auth/mfa/step-up/challenge` | phase18-step-up.test.ts 8/8、mfa-enforcement.interceptor.test.ts 8/8 通过（单测） | 默认模式内部=shadow、生产=enforce（env 决定）；Step-up ticket 为**进程内 Map**，重启失效，非持久化 |
| 一次性令牌投递（邮箱验证/重置/邀请） | BLOCKED_AUTH | `token-delivery.ts:41-59`；`deployment-environment.ts:97-102` | `deliverOneTimeToken` | `POST /auth/email-verification/*`,`POST /auth/password-reset/*` | phase17 安全单测通过 | 生产/预发/unknown 一律 `SUPPRESSED`；仅 development+`AUTH_TOKEN_SIMULATION_DELIVERY=true` 才 `LOCAL_DELIVERED`；无真实邮件transport |

### 领域 B — 租户与商户

| 能力项 | 状态分类 | 源码路径:行号 | 类名/方法名 | API | 证据 | 当前限制 |
|---|---|---|---|---|---|---|
| 商户主体 = tenant（tenant_id 为隔离边界） | IMPLEMENTED_AND_VERIFIED | `0001_auth_tenant.sql:54-77`（tenant/merchant_profile 以 tenant_id 为键）；`merchant.service.ts:35-47` | `MerchantService.overview` | `GET /merchant/...` | auth.service.test.ts、StoreService 集成测试（RLS）通过 | Core 无独立 merchant_id 主键；商户展示名在 `merchant_profile.display_name` |
| merchant_id 权威来源 | UNKNOWN | `0036_phase11_provider_foundation.sql:22-27,82-85`（`gcos_merchant_id`，头部 `FILE CREATION ONLY — NOT EXECUTED`）；`providers/adapters/postgres-provider-binding.store.ts:32,57` | `PostgresProviderBindingStore.upsertMerchantAccount` | - | 无执行证据 | **不得假设 merchant_id==tenant_id**：`gcos_merchant_id` 仅存在于未执行的 0036，且由调用方传入，与 tenantId 分离 |
| tenant_id 权威来源 | IMPLEMENTED_AND_VERIFIED | `auth.service.ts:34-36,43,177-188`（服务端生成 + membership 解析）；`session.guard.ts:79-109` | `AuthService.register/login`,`SessionGuard` | - | auth.service.test.ts 通过 | 登录按 `created_at ASC LIMIT 1` 取「首个 membership」作为主租户 |
| 用户可属于多个商户（多 membership） | IMPLEMENTED_NOT_VERIFIED | `0001_auth_tenant.sql:63-69`（PK(tenant_id,user_id) 允许多行）；`0041_...sql:67-77`（DEFINER `gcos_user_primary_tenant_id` 取最早）；`auth.service.ts:181-184` | `gcos_user_primary_tenant_id` | - | 0041 源码在；无专门多租户登录执行证据 | 一个 user 可有多个 membership；登录/恢复选定一个「主租户」，无切换机制 |
| 跨租户切换（switch tenant） | NOT_IMPLEMENTED | 全仓 grep `switchTenant/active tenant/select tenant` 无业务端点（仅平台 `setTenantStatus`） | - | - | 无源码 | 需重新登录/新会话才有不同 tenant_id；无客户端可切租户 API |
| 团队成员邀请/角色变更/移除（OWNER-only） | IMPLEMENTED_NOT_VERIFIED | `merchant/merchant-team.service.ts:371-664`；`merchant-team.controller.ts:23-127` | `MerchantTeamService.*`,`MerchantTeamController.*` | `GET/POST /merchant/team/*` | merchant-team.service.test.ts 14/14、merchant-team-tenant-scope.test.ts 通过（单测/DB mock） | 邀请 token 通过 `deliverOneTimeToken` 投递，生产 SUPPRESSED；membership 为权威 |
| 商户↔自然人（KYB 实体绑定） | PARTIAL | `identity/merchant-entity-binding.ts:13-92`（默认 `InMemoryMerchantEntityBinding`，`storage_mode:'NON_PERSISTENT_MOCK'`）；`identity.module.ts:53-60`（按 env 切 memory/postgres）；`0043_...sql:89-102`（postgres 表，未执行） | `InMemoryMerchantEntityBinding`,`PostgresMerchantEntityBinding` | - | identity 模块单测存在 | 默认 memory 模拟；postgres 模式依赖未执行的 0043；`source` 强制 `INTERNAL_SIMULATION` |
| 租户上下文 helper `withTenant` / `withAuthenticatedTenant` | IMPLEMENTED_AND_VERIFIED | `db/database.module.ts:56-85,93-105`（SET LOCAL `app.tenant_id`/`app.user_id`，事务级） | `withTenant`,`withAuthenticatedTenant` | - | database.tenant-context.test.ts 4/4 通过 | 值须为 ULID；认证路径应用 `withAuthenticatedTenant` |
| GUC 函数 `gcos_tenant_id()`/`gcos_user_id()` | IMPLEMENTED_AND_VERIFIED | `0001_auth_tenant.sql:82-90`（读 `current_setting('app.tenant_id'/'app.user_id',true)`） | `gcos_tenant_id`,`gcos_user_id` | - | auth.service.test.ts「no tenant context → gcos_tenant_id() NULL → 0 rows」通过 | 双 GUC 命名是 `app.tenant_id` + `app.user_id` |
| RLS ENABLE+FORCE（tenant/membership/merchant_profile） | IMPLEMENTED_AND_VERIFIED | `0001_auth_tenant.sql:93-119`；`gcos_app` NOSUPERUSER NOBYPASSRLS `:11-17` | RLS policies `tenant_isolation` 等 | - | auth.service.test.ts、StoreService/ProductService 真实 PG RLS 测试通过 | 部分后续表 RLS 来自未执行迁移，逐表状态见 db-lead 报告 |
| 双 GUC 收敛（account_lifecycle，Phase36） | IMPLEMENTED_NOT_VERIFIED | `0055_phase36_account_lifecycle_dual_guc.sql:1-77`（头部 `FILE CREATION ONLY — ISOLATED PG16 VERIFIED — NOT registered in ledger`）；`postgres-account-lifecycle.store.ts:55-56`（tx 绑 tenant+user GUC） | `PostgresAccountLifecycleStore.tx` | - | 0055 自述 isolated PG16 verified | **未注册权威迁移台账、生产未执行**（BLOCKED_AUTH）；account_lifecycle 默认 persistence=memory |
| 后台 Worker 建立租户上下文 | PARTIAL | `financial-ledger/workers/ledger-recovery.worker.ts:19-34`（纯分类，无 DB/RLS）；各 store 以 `withTenant`/`set_config` 建立上下文 | `LedgerRecoveryWorker` | - | 无 Worker 真实运行时证据 | Worker 自身不建租户上下文；由其调用的 store 在事务内 SET LOCAL；无全局「后台任务租户上下文构造器」 |

### 领域 C — RBAC 权限

| 能力项 | 状态分类 | 源码路径:行号 | 类名/方法名 | API | 证据 | 当前限制 |
|---|---|---|---|---|---|---|
| 商户角色枚举 | IMPLEMENTED_AND_VERIFIED | `0001_auth_tenant.sql:50-52`（`MERCHANT_OWNER/STAFF/FINANCE`）；`auth/merchant-permissions.ts:26-32` | `MERCHANT_ROLE` | - | merchant-role.guard.test.ts 14/14 通过 | 角色来自 `membership.role`，权威枚举在 DB |
| 商户权限矩阵（能力位） | IMPLEMENTED_NOT_VERIFIED | `auth/merchant-permissions.ts:10-84`（硬编码 `MERCHANT_ROLE_PERMISSIONS`/`hasMerchantPermission`） | `hasMerchantPermission` | - | merchant-role.guard.test.ts「owner/staff/finance 权限」通过（单测） | 静态代码矩阵，非 DB 动态；与 0047 动态 RBAC 表未打通 |
| 商户权限 Guard + 审计 | IMPLEMENTED_NOT_VERIFIED | `auth/merchant-role.guard.ts:43-172`（重新读 DB role、fail-closed、写 `merchant_permission_audit`） | `MerchantRoleGuard.canActivate`,`writeAudit` | 商户受保护路由 | merchant-role.guard.test.ts 14/14 通过（单测） | 审计表来自 0037（未执行？见 db-lead）；`MERCHANT_FORBIDDEN` 为 casting |
| 装饰器 `@RequireMerchantPermission` / `@MerchantOwnerOnly` | IMPLEMENTED_NOT_VERIFIED | `merchant-role.guard.ts:23-29`；使用例 `merchant-team.controller.ts:28-127` | `RequireMerchantPermission`,`MerchantOwnerOnly` | - | merchant-role.guard.test.ts「decorators write same metadata」通过 | 必须在路由显式声明，否则 Guard deny（fail-closed） |
| 平台 RBAC（角色 OWNER>ADMIN>SUPPORT>VIEWER + 权限） | IMPLEMENTED_NOT_VERIFIED | `0007_platform_admin.sql:29-30,88-108`；`platform.guard.ts:21-24,91-98` | `gcos_platform_role_permissions`,`RequirePlatform` | `platform/*` | platform.service.test.ts 真实 PG 权限测试存在（本次未逐项复跑） | 权限字符串 `platform:*` 与商户能力严格隔离，禁止映射 |
| 动态 RBAC 表（role/permission/role_permission） | NOT_IMPLEMENTED | `0047_phase31_merchant_rbac.sql:1-136`（头部 `FILE CREATION ONLY — NOT EXECUTED — NO PRODUCTION CONNECTION`） | - | - | 无执行证据 | 未注册、未执行；`membership.role` 仍为冻结权威 |
| 敏感操作二次验证（Step-up） | IMPLEMENTED_NOT_VERIFIED | `high-risk-operation.registry.ts`（多项 `NO_REAL_HANDLER`）；`mfa-enforcement.interceptor.ts:114-161`；`mfa-policy.ts:19-35`；`files/file.controller.ts:50-59` | `HIGH_RISK_OPERATION_POLICIES`,`RequireHighRiskStepUp` | - | phase18-step-up.test.ts 8/8 通过（单测） | 多个高风险操作无真实 handler；ticket 内存存储；强依赖已启用 MFA（0030 未执行）。**术语陷阱**：唯一 ENFORCED 的 `identity_document_access` 绑定在 `files/file.controller.ts:downloadUrl`，实际保护的是 `file_object` 媒体预签名下载（强绑 product 关联），并非身份文件读取；身份文件走 `identity_encrypted_object`（见 D 组 `D_DATABASE_FILES.md` §2.2）。Social 若引入身份文档，**不会**被此装饰器自动覆盖 |
| 权限审计 | PARTIAL | `merchant-role.guard.ts:144-172`；`0037_...sql:16-37,76-98`（`merchant_permission_audit` append-only）；`ops.audit.ts` | `writeAudit` | - | 单测写审计路径存在 | 表来自 0037；是否已在生产执行 UNKNOWN（见 db-lead） |

---

## 3) 关键问题逐条回答

### A — 身份认证

1. **Social 能否直接复用 Core 登录态？** 部分可复用（需新增桥接）。Core 商户登录态是 httpOnly Cookie `gcos_session`（`session.guard.ts:15`）→ 服务端 `app_session` 行 → `req.auth:{userId,tenantId,role,sessionId}`（`session.guard.ts:17-22,102-115`）。OAuth/Social 若要「同域同源同 Cookie」，可在 Next 同源 `/api/v1` 下由 Social API 读取同一 Cookie 并调用同一 `app_session` 校验逻辑；但**没有可远程调用的身份 API**，跨进程/跨域复用无现成机制。
2. **如何验证当前用户？** `SessionGuard.canActivate`（`session.guard.ts:49-121`）：hashToken(cookie) → `SELECT app_session WHERE token_hash` → 检查 `revoked_at/expires_at` → `withTenant` 下复核 membership + tenant.status==='active' → 注入 `req.auth`。`GET /auth/me`（`auth.controller.ts:76-82`）返回当前身份。
3. **是否有服务间认证机制？** 无。M2M/client_credentials/内部 JWT 全仓无命中；内部调用直接 `withTenant` 访问 DB。
4. **是否有正式 Token 验证 API？** 无。校验逻辑内联在 Guard，未暴露 HTTP 端点。
5. **身份上下文如何传递？** HTTP 侧靠 httpOnly Cookie；服务内靠 `req.auth`/`req.platform`；DB 侧靠事务内 `set_config('app.tenant_id'/'app.user_id', …, true)`（`database.module.ts:56-85`）。前端 `api-client.ts` `credentials:'include'`，middleware 仅判断 Cookie 存在（`apps/web/src/middleware.ts`）。买家是独立凭证路径，显式 `req.auth=undefined`（`buyer-session.guard.ts`）。
6. **已完成 vs Mock/未完成**：已完成并验证：注册/登录/登出/会话哈希/RLS 隔离/平台登录（见能力表）。Mock/未验证：MFA 因子（0030 未执行 + 真实流 7 skipped）、一次性令牌投递（生产 SUPPRESSED）、Step-up ticket（内存）、锁定与审计（依赖未执行迁移）、动态 RBAC（0047 未执行）、M2M/Token 验证 API（不存在）。

### B — 租户与商户

1. **Social 用什么字段识别商户？** 应用与 DB 的实际权威是 `tenant_id`（CHAR(26) ULID）。商户名在 `merchant_profile.display_name`；无独立 merchant_id 主键被业务代码使用。
2. **tenant_id 权威来源？** 服务端生成（register `auth.service.ts:34-36`）或登录时从 `membership`（按 created_at 最早）解析（`auth.service.ts:177-188`）；Guard 再以 session.tenant_id 为准（`session.guard.ts:102-107`）；客户端 header/body 从不采信。
3. **merchant_id 权威来源？** `UNKNOWN`——仅 `gcos_merchant_id` 出现在未执行的 0036 provider 迁移并由调用方传入，与 tenantId 分离。**不得假设 merchant_id==tenant_id**。
4. **用户能否属于多个商户？** 能（membership PK(tenant_id,user_id)，0041 DEFINER helper 明确「one owner may hold multiple memberships」）。
5. **能否跨租户切换？** 无切换 API；登录/恢复取「最早 membership」为主租户；换租户需新会话/重新登录。
6. **Social 如何处理团队成员？** 复用 `membership(tenant_id,user_id,role)` 为权威；邀请/变更/移除走 `MerchantTeamService`（OWNER-only），邀请 token 走 `deliverOneTimeToken`（生产 SUPPRESSED，需真实 transport 才能发给自然人）。
7. **后台 Worker 如何建立租户上下文？** 无中央构造器；由被调用 store 在事务内 `set_config('app.tenant_id'/'app.user_id',true)`（`database.module.ts:56-85`、`postgres-account-lifecycle.store.ts:55-56`）；平台跨租户用 `app.platform_context` 或 `app.platform_ops_scope`+`app.platform_actor_id` GUC（后者为 fail-closed 新标准，0055）。
8. **哪些 RLS 已实际运行验证，哪些仅源码存在？** 已验证（真实 PG 测试）：tenant/membership/merchant_profile/store/product/order 等 0001 体系 RLS + `gcos_tenant_id()` 空上下文返回 0 行（auth.service.test.ts 等）。仅源码存在/未执行：0030、0043、0047、0055（均 `FILE CREATION ONLY`，0055 自述 isolated PG16 verified 但**未注册权威台账、生产未执行**）。

### C — RBAC

1. **Social 需如何接入现有 RBAC？** 复用 `SessionGuard → req.auth` + `MerchantRoleGuard` 静态能力矩阵（`@RequireMerchantPermission(…)`）；商户角色仍取 `membership.role`；平台管理操作走 `PlatformGuard + RequirePlatform('platform:*')`。不得把 Social 新权限映射到平台角色词表（`merchant-permissions.ts:1-9` 明确禁止）。
2. **系统是否支持动态 Social 权限命名空间？** **不支持（当前生效路径）**。运行时是代码内静态矩阵；0047 动态 `merchant_permission.permission_key`（正则 `^[a-z][a-z0-9_.:-]{1,63}$`，可含 `social:*`）仅为未执行迁移。**兼容建议（不改现有代码）**：Social 侧在自身服务内维护一份 Social 权限→Core 静态能力（READ/CREATE/UPDATE/DELETE/MEMBER_MANAGE…）的映射表，Core 路由只声明已有能力位；Social 细粒度权限在 Social 域内校验；如未来启用 0047，再按 `merchant_permission` 命名空间扩展，不触碰 `membership.role`。

---

## 4) 给 Social 的明确结论

| 结论项 | 判定 | 说明 |
|---|---|---|
| 商户身份字段 | **复用（以 tenant_id 为准）** | merchant_id 权威 UNKNOWN，不得等同 tenant_id |
| Core 登录态（商户 Cookie 会话） | **需新增桥接方可复用** | 同源可共享 Cookie+app_session；无跨进程验证 API |
| 当前用户验证 | **复用 SessionGuard / GET /auth/me（同域内）** | 跨服务则须新增受控验证端点（本次不改代码） |
| 服务间认证 | **需新增** | 现无 M2M 机制 |
| 正式 Token 验证 API | **需新增** | 现无 |
| 多商户/切换 | **UNKNOWN（多租户存在，切换不支持）** | 登录取最早 membership |
| 团队/成员 | **复用 membership + 现有团队服务** | 邀请投递生产受限（BLOCKED_AUTH） |
| RLS 租户隔离 | **复用 withTenant（已验证核心表）** | 后续表 RLS 多为未执行迁移，逐表 UNKNOWN |
| RBAC 接入 | **复用静态 MerchantRoleGuard；Social 细粒度需兼容映射** | 不支持动态 Social 命名空间（生效路径） |
| MFA/高风险二次验证 | **不可直接复用为生产能力** | 因子依赖未执行 0030；真实流 skipped；Step-up 内存 ticket |

---

## 5) 证据索引与 UNKNOWN 清单

**关键执行证据（可见日志）**
- `docs/internal-readiness/phase25/runtime/PHASE25_API_FINAL_TESTS.log`：auth.service.test.ts 7/7 通过（真实 PG、RLS enforced，含 token hash、logout revoke、跨租户隔离、空上下文 0 行）；merchant-role.guard.test.ts 14/14；merchant-team.service.test.ts 14/14；phase18-step-up.test.ts 8/8；database.tenant-context.test.ts 4/4；**mfa-real-flow.runtime.integration.test.ts 7 skipped**。
- `docs/internal-platform-completion/*.log`：platform-owner-bootstrap.test.ts 真实 PG 11/11（并发单 OWNER、revoke）。

**UNKNOWN / BLOCKED 清单**
1. `merchant_id` 权威来源与是否等于 tenant_id —— `UNKNOWN`（0036 未执行，`gcos_merchant_id` 调用方传入）。
2. 生产库是否已应用 0030/0043/0047/0055 等 `FILE CREATION ONLY` 迁移 —— `UNKNOWN`；0055 明确 `NOT registered in ledger / NO production execution`（`BLOCKED_AUTH`）。
3. 生产是否有已启用的真实 MFA 因子、邮箱/短信 transport —— `UNKNOWN`；投递生产 `SUPPRESSED`（`BLOCKED_AUTH`）。
4. 动态 Social 权限命名空间支持 —— `NOT_IMPLEMENTED`（0047 未执行）。
5. 跨租户切换、服务间认证、正式 Token 验证 API —— `NOT_IMPLEMENTED`。
6. 后台 Worker 是否有中央租户上下文构造器 —— `PARTIAL/UNKNOWN`（依赖各 store 事务内 SET LOCAL，无专门 Worker 运行时证据）。
7. `merchant_permission_audit` 表在生产是否真实存在 —— `UNKNOWN`（来自 0037，未逐表核验执行状态）。
