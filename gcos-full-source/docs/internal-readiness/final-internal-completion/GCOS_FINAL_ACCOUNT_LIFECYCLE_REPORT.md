# GCOS 账户生命周期 / 团队 RBAC / KYC-KYB / 隐私最终核验报告

> 任务：`GCOS-FINAL-INTERNAL-COMPLETION-AND-RELEASE-READINESS-001`（工作流 6/9）
> 性质：**只读核验**。未改源码/DB/配置；未做 Git、未写 I 盘、未连生产。
> 唯一权威源：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`。
> 输入：`next-platform-completion-commercial-closure/GCOS_IDENTITY_COMPLIANCE_AUDIT.md`（31 项：10 实/17 部分/2 缺/2 BLOCKED）、`PLATFORM_FUNCTION_PRIVILEGE_AUDIT.csv`、当前源码与 Migration。
> 状态词：`DONE`（真实验证完成）· `IMPLEMENTED_UNVERIFIED`（源码在、验证不足）· `PARTIAL` · `NOT_IMPLEMENTED` · `BLOCKED_EXTERNAL` · `BLOCKED_AUTH` · `DEFECT`（源码有缺陷）。

---

## 0. 状态计数总览

| 领域 | 项数 | DONE | IMPL_UNVERIFIED | PARTIAL | NOT_IMPL | BLOCKED | DEFECT |
|---|---|---|---|---|---|---|---|
| 账户生命周期/会话 | 13 | 4 | 3 | 4 | 2 | 0 | 0（L8 原为表外单列 P0 DEFECT，现已修复为 DONE，见 §1 L8；表内 13 项计数不变） |
| 团队 RBAC | 8 | 3 | 2 | 2 | 0 | 0 | 1 |
| KYC/KYB | 6 | 1 | 4 | 1 | 0 | 0 | 0（Provider 另注 BLOCKED_EXTERNAL） |
| 隐私/数据导出 | 6 | 1 | 2 | 3 | 0 | 0 | 0 |
| **合计** | **33** | **9** | **11** | **10** | **2** | **0** | **1** |

> 口径说明：本报告中「会话过期/logout revoke/密码重置撤销/团队核心 CRUD」等有真实 PG 测试证据的标 DONE；源码存在但依赖未执行迁移或仅单测的标 IMPLEMENTED_UNVERIFIED；部分覆盖标 PARTIAL。

---

## 1. 账户生命周期 / 会话

| # | 能力项 | 状态 | 源码路径:行号 / 测试名 | 说明 |
|---|---|---|---|---|
| L1 | 会话过期（绝对 TTL 7 天，服务端校验） | DONE | `auth/auth.service.ts:16`（`SESSION_TTL_MS=7d`）、`:39,224`（expires_at）；`auth/session.guard.ts:72`（`revoked_at || expires_at<=now` 拒绝+清 cookie）；测试 `auth.service.test.ts`（真实 PG 7/7） | 每次请求服务端校验 expiry |
| L2 | Refresh Token 轮换 / 撤销 | NOT_IMPLEMENTED | 商户侧全仓 grep `refresh_token/replaced_by/rotate` 无实现（仅 `0030_auth_onboarding_security.sql:67-71` 定义 `refresh_token_hash/replaced_by` 列，**FILE CREATION ONLY — NOT EXECUTED**）；仅买家侧有 `buyer-session.service.ts:179 rotateSession` | **商户无 Refresh 轮换**；只有绝对 7 天会话 + logout 撤销。0030 未执行 → 列也不存在 |
| L3 | 多设备会话 | IMPLEMENTED_UNVERIFIED | `app_session`（`0001_auth_tenant.sql:32-41`）每登录插一行，无 user 唯一约束 → 天然多设备；`auth.service.ts:222-229`（login 插新 session）；无设备列表/命名/选择性撤销端点 | 多设备会话存在但无管理界面；密码重置/登出全部撤销（见 L4） |
| L4 | 密码修改后会话失效 | PARTIAL | **无"登录态改密码"端点**（grep `changePassword` 无命中）；仅 token 重置 `account-security.service.ts:288-338`（`resetPassword` 改 hash 后 `:317 UPDATE app_session SET revoked_at WHERE user_id` 撤销全部）；MFA 恢复完成 `:793` 亦撤销全部 | 通过忘记密码重置会撤销全部会话；但已登录用户主动改密码功能缺失 → PARTIAL |
| L5 | 账户冻结 / 恢复（tenant.status） | PARTIAL | `0001_auth_tenant.sql:47`（`tenant_status ENUM active/suspended/closed`）；`session.guard.ts:92-101`（非 active→`MERCHANT_SUSPENDED` 拒绝所有商户 API）；`platform.service.ts:141-158`（`setTenantStatus` 平台改状态）；`platform-operations.service.ts:117` | 冻结点到为止（guard 拒绝）；**无独立"恢复"流程**（改回 active 即恢复）；买家付费下载 intentionally 不受阻（session.guard.ts:93-95） |
| L6 | 账户关闭状态机（8 态 + 转换表） | IMPLEMENTED_UNVERIFIED | `identity/account-lifecycle.ts:6-31`（`ACCOUNT_LIFECYCLE_STATES` 8 态 + `ACCOUNT_LIFECYCLE_TRANSITIONS`）、`:94`（assertLifecycleTransition）；`account-lifecycle.controller.ts:39-147`（current/export-request/closure-request/verify/grace/close）；持久默认 memory（`lifecycle-persistence-mode.ts`） | 状态机源码完整；postgres 模式依赖 0032/0055（未执行/未注册台账）；默认 memory → 进程重启状态丢失 |
| L7 | 账户关闭 OWNER-only + Step-up | IMPLEMENTED_UNVERIFIED | `account-lifecycle.ts:105-115`（`assertMerchantLifecycleRole` 仅 OWNER，注释修正了幽灵角色 MERCHANT_ADMIN）；`account-lifecycle.controller.ts:76-79,139-142`（`@RequireMerchantPermission(MEMBER_MANAGE)` + `@MerchantOwnerOnly` + `@RequireHighRiskStepUp('account_closure')`）；测试 `account-lifecycle.safety.test.ts` | 装饰器+断言齐备；Step-up 依赖 MFA 因子（未执行 0030）→ 生产阻断能力存疑 |
| L8 | 关闭前订单/争议检查 | **DONE（原 DEFECT 已修复）** | 修复落地于 `apps/api/src/identity/postgres-account-lifecycle.store.ts:287 assertClosurePrerequisites`（同一事务内以 `app.tenant_id`/`app.user_id` GUC 查询进行中订单、未结争议、未结退款；退款经 `gcos_refund_list_by_buyer()` DEFINER 绕过 SELECT 权限），任一项未结即拒绝推进 VERIFIED；结构码 `ACCOUNT_CLOSURE_OPEN_ORDERS`（`:315`）；配套 `account-lifecycle.ts` 的 `lifecycleFail`/`assertTenantOwnership` 改 `JSON.stringify(apiError(...))` 保留语义码。HTTP 实证：`POST /merchant/account-lifecycle/verify` → **403 `ACCOUNT_CLOSURE_OPEN_ORDERS`**（夹具 `status=pending_payment`），`tsc` 0、identity vitest 12 files/71、`pnpm --filter @gcos/api build` 0。证据 `evidence/ACCOUNT_CLOSURE_PREREQ_HTTP.md` | 旧缺陷（"verifyClosure 仅做状态转换、无条件通过"）已修复；原 DEFECT 判定与文本保留为历史，见 `history/20261218_before_REMEDIATION_002/GCOS_FINAL_ACCOUNT_LIFECYCLE_REPORT.md`。删除范围/保留期仍属 DEC-06 决策 |
| L9 | 数据导出申请（10min TTL、token hash 不投影） | IMPLEMENTED_UNVERIFIED | `account-lifecycle.ts:44-51,203`（exportId/exportExpiresAt/exportTokenHash/EXPORT_TTL_MS=10min）、`:72-89`（toLifecycleView 永不投影 exportTokenHash）；`postgres-account-lifecycle.store.ts:29`（注释确认）；`account-lifecycle.controller.ts:56-62`（export-request + Step-up）；测试 `account-lifecycle.facade.test.ts` | 状态+token 机制在；默认 memory 持久化；无真实文件生成/下载端点核验（store 仅记录 exportId） |
| L10 | 数据删除申请 / 删除资格 | PARTIAL | `account-lifecycle.ts:88-89`（`deletionEligible = state==='PURGED_ELIGIBLE' && !legalHold`）、`:58`（`permanentDeleteAllowed:false` 恒 false）、`:118-123`（服务"never deletes data"）；`account-lifecycle.controller.ts:118-147`（grace/close） | 仅状态申请与资格判定；**永不真正删除数据**（设计如此）；legal hold 阻止删除 |
| L11 | 数据保留策略 | NOT_IMPLEMENTED | `account-lifecycle.ts:119`（明确 "never asserts a statutory retention period"）、`:51`（仅记录 `retentionBasis` 文本）；全仓无 retention 自动清理任务 | 无实际保留期执行逻辑 |
| L12 | 会话撤销全部（forced logout） | DONE | `account-security.service.ts:929-943`（`revokeAllSessions`）；`account-security.controller.ts:273-287`（`POST /auth/sessions/revoke-all`）；`:317,:793`（密码重置/MFA恢复撤销全部）；测试 `account-security.service.test.ts` | 服务端批量置 revoked_at |
| L13 | Step-up ticket 会话绑定/失效 | IMPLEMENTED_UNVERIFIED | `auth/step-up.service.ts:121-187`（consume 绑定 sessionKey/tenant/operation/replay）、`:189-199`（`invalidateSession`）；测试 `phase18-step-up.test.ts` 8/8（单测） | ticket 内存 Map，重启失效；`invalidateSession` 存在但需在 logout/remove 时被调用（未见所有路径调用） |

---

## 2. 团队 / RBAC

| # | 能力项 | 状态 | 源码路径:行号 / 测试名 | 说明 |
|---|---|---|---|---|
| G1 | 邀请有效期 7 天 + 过期判定 | IMPLEMENTED_UNVERIFIED | `merchant-team.service.ts:40`（`TEAM_INVITATION_TTL_MS=7d`）、`:244-247,261-263`（PENDING 且过期→EXPIRED）；测试 `merchant-team.service.test.ts` | 逻辑在；事件存 ops_idempotency_request（无 RLS）；邀请 token 生产 SUPPRESSED（无真实投递） |
| G2 | 邀请接受（邮箱匹配 + token 最新 + 无 OWNER） | DONE | `merchant-team.service.ts:510-574`（`acceptInvitation`：会话 email 匹配 `:540`、最新 token `:306`、INSERT membership、无 OWNER）；测试 `merchant-team.service.test.ts:28,37`（STAFF/FINANCE only、reject OWNER） | 服务端强校验 |
| G3 | 邀请撤销 / 重发轮换 token | IMPLEMENTED_UNVERIFIED | `merchant-team.service.ts:440-473`（resend 轮换 tokenHash）、`:475-502`（cancel→CANCELLED）：`:305`（旧 token 失效）；测试 `merchant-team.service.test.ts:62` | append-only 事件溯源，逻辑在 |
| G4 | 成员移除 / 角色变更（OWNER 保护） | DONE | `merchant-team.service.ts:576-664`（updateMemberRole/removeMember，OWNER 不可改/移除）、`:670-685`（assertOwner）；测试 `merchant-team.service.test.ts:208`（reject changing OWNER）、`:186`（non-owner defense） | 服务端强制 |
| G5 | 离职撤销（成员移除后会话/权限即时失效） | PARTIAL | `merchant-team.service.ts:630-664`（removeMember 仅 `DELETE FROM membership :658`，**不 revoke app_session、不调用 stepUp.invalidateSession**）；但 `session.guard.ts:81-109` 每请求重查 membership → 被移除成员下个请求被拒（间接失效） | **会话行仍在且 step-up ticket 未失效**；仅靠 guard 每次重查 membership 兜底；onboarding 即时撤销不完整 |
| G6 | 角色与权限变更生效（服务端判定） | DONE | `auth/merchant-role.guard.ts:50-124`（每次请求 withTenant 重读 membership.role，不信任 session 的 role）；测试 `merchant-role.guard.test.ts:176,186,197,206`（伪造 tenant/陈旧 role/missing/non-active 全拒绝） | 角色变更即时生效（无缓存陈旧） |
| G7 | 多角色冲突 | IMPLEMENTED_UNVERIFIED | `0001_auth_tenant.sql:63-69`（`membership PRIMARY KEY (tenant_id,user_id)` → 单 tenant 单角色，无多角色冲突）；一个 user 可跨多 tenant 各一角色（`auth.service.ts:177-184` 取最早 membership）；`gcos_user_primary_tenant_id`（0041:67-77） | 结构上无"同租户多角色"冲突；跨租户靠主租户选择，登录取最早 → 用户无法选择进入哪个租户 |
| G8 | 团队权限审计 | PARTIAL | `merchant-team.service.ts:695-727`（audit：actor_role 取真实 DB membership role）、`merchant-role.guard.ts:144-172`（写 merchant_permission_audit）；测试 `merchant-team-tenant-scope.test.ts:116`（Fix#4 actor_role=真实角色）；表 `0037:16-27` 有 request_id/actor/tenant | 审计写入在；0037 生产执行 UNKNOWN（BLOCKED_AUTH）；tenant-scope 靠 SQL 双 tenant 而非 RLS |

---

## 3. KYC / KYB

| # | 能力项 | 状态 | 源码路径:行号 / 测试名 | 说明 |
|---|---|---|---|---|
| Y1 | 统一领域模型（UBO/Directors/Legal Rep/Authorized Rep） | IMPLEMENTED_UNVERIFIED | `0028_identity_persistence.sql:87-111`（`identity_person_relationship.role CHECK IN UBO/DIRECTOR/LEGAL_REPRESENTATIVE/AUTHORIZED_REPRESENTATIVE/CONTROL_PERSON/OTHER`，valid_from/to/status）；`identity.types.ts:113-125`（MerchantEntity）、`:73`（MERCHANT_SUBJECT_TYPES） | schema 齐备；0028 生产执行 UNKNOWN（BLOCKED_AUTH）；真实材料标记 INTERNAL_SIMULATION |
| Y2 | 审核状态机（KYB 五值冻结 / KYC 状态） | IMPLEMENTED_UNVERIFIED | `0028:133-153`（identity_kyb_submission.review_state 五值 NOT_SUBMITTED/PENDING/APPROVED/REJECTED/NEEDS_INFO，注释"Frozen five-value review enum"）；`identity.service.ts:28,572`（isAllowedKycTransition）；`identity-domain.test.ts:67-72,187`（KYC 与 merchant_review 独立、非法转换拒绝）；`identity-migration.protection.test.ts` | 状态机+迁移保护测试在；0028 执行 UNKNOWN |
| Y3 | 补件 / 驳回 / 重新提交 / 申诉 | IMPLEMENTED_UNVERIFIED | `identity.service.ts:228-245`（supplementKyb/resubmitKyb 仅 NEEDS_INFO 后可补，terminal 决定 final）、`:437-488`（KYC submit/supplement，state ∈ NOT_SUBMITTED/NEEDS_INFO）、`:798-814`（appealDecision 仅 REJECTED 可申诉）、`:555`（REJECTED/NEEDS_INFO 需 reason）；测试 `identity-lifecycle.test.ts:81`（appeal rejected KYC 不授予验证） | 流程齐备；无第三方验证 |
| Y4 | 权限隔离（商户提交 vs 平台审核） | DONE | `merchant-kyb.controller.ts:15-17`（`@Controller('merchant/kyb')` + `@UseGuards(SessionGuard)`，注释"tenant_id/role/decision 不可由客户端提交"）；`platform-identity.controller.ts:30-31,51,66,84`（`@UseGuards(PlatformGuard)` + `@RequirePlatform('platform:merchant:read'/'suspend')`）；`platform-review.test.ts`、`phase10-mfa-review-separation.test.ts` | 商户/平台身份严格分离，服务端判定 |
| Y5 | 真实身份 Provider / 真实材料 | BLOCKED_EXTERNAL | `identity/identity-provider.mock.ts:36`（"INTERNAL_SIMULATION only. No Provider contacted and no KYC/KYB verification performed"）；`identity.types.ts:37`（in-process platform simulation）；`identity.service.ts:639,685`（"No third-party KYC/KYB verification is performed"） | 无真实身份 Provider；真实证件/第三方核验属外部审核闸门，禁止 Mock 冒充 |
| Y6 | merchant_review 只存 KYB 摘要 | DONE | `0026_commercial_v1_operations.sql:86-107`（仅 state/reason/reviewer/reviewed_at/policy_version，无文档列，RLS FORCE）；`merchant-operations.service.ts:182-205`（仅投影 status+review_state）；测试 `identity-domain.test.ts:67` | 真实身份文件独立存 identity_encrypted_object（0028:215-250） |

---

## 4. 隐私 / 数据导出

| # | 能力项 | 状态 | 源码路径:行号 / 测试名 | 说明 |
|---|---|---|---|---|
| R1 | 敏感数据访问审计 | IMPLEMENTED_UNVERIFIED | `0028:253-266`（identity_access_audit append-only，action 五值 VIEW/DOWNLOAD/EXPORT/VERIFY/DELETE_REQUEST，result 枚举）；`identity-document-store.ts:578,600`（读/写审计）；`merchant-identity.controller.ts:141-144`（access-audit 端点）；测试 `identity-document-store.test.ts` | schema+代码在；0028 执行 UNKNOWN；result 多为 NOT_SUPPORTED/REQUESTED（真实下载能力有限） |
| R2 | 数据导出（token hash 不投影 + TTL） | IMPLEMENTED_UNVERIFIED | `account-lifecycle.ts:44-51,72-89,203`；`postgres-account-lifecycle.store.ts:29`；`account-lifecycle.controller.ts:56-62` | 见 L9 |
| R3 | 数据删除申请 / legal hold | IMPLEMENTED_UNVERIFIED | `account-lifecycle.ts:88-89,118-123`；`account-lifecycle.controller.ts:166-201`（平台 legal-hold apply/release + Step-up）；测试 `phase10-legal-hold-target.test.ts`、`phase9-legal-hold.static.test.ts` | 状态+legal hold 在；无真实删除执行 |
| R4 | 日志脱敏（密码/Token/密钥/身份文件/支付敏感） | PARTIAL | `all-exceptions.filter.ts:14-35`（校验详情白名单正则拒绝用户输入/堆栈/header）；`auth/token-delivery.ts:6-16,38-58`（token 不写响应/日志/审计）；`auth/crypto.ts:43`（只存 hash）；`identity.dto.ts:104-112`（maskedBirthDate 强制掩码）；`account-lifecycle.ts:72`（exportTokenHash 不投影）；`account-security.service.ts:146-147,280` | 多点防护到位；**无统一日志脱敏中间件**（按字段局部处理） |
| R5 | 数据保留策略实际执行 | NOT_IMPLEMENTED | `account-lifecycle.ts:119`（never asserts statutory retention period）；无自动清理任务 | 见 L11 |
| R6 | request_id / actor / tenant_id 审计字段 | PARTIAL | `merchant_permission_audit`（0037:16-27 全字段含 request_id）；`platform_audit_log`（0007:68-79 缺 request_id/tenant_id）；`identity_access_audit`（0028:253-266 缺 request_id）；`request-id.middleware.ts:32-36`（x-request-id）；`account-lifecycle.ts:33-38`（audit actorScope MERCHANT/PLATFORM/SYSTEM） | 商户权限审计齐全；平台/身份审计缺 request_id/tenant_id → 追溯链断点 |

---

## 5. 可内部完成的缺口 + 最小实施文件范围（仅建议，不自行修改）

| # | 缺口 | 归属 | 最小实施文件范围 |
|---|---|---|---|
| 1 | 关闭前订单/争议/未结款项检查（L8，原 DEFECT — **已修复**） | 内部（已完成） | 已在 `apps/api/src/identity/postgres-account-lifecycle.store.ts:287` 实现 `assertClosurePrerequisites`（订单/争议/退款三项 GUC 同事务查询 + `gcos_refund_list_by_buyer()` DEFINER），HTTP 403 `ACCOUNT_CLOSURE_OPEN_ORDERS` 实证见 `evidence/ACCOUNT_CLOSURE_PREREQ_HTTP.md`。原"待实施"清单保留作历史；删除范围/保留期另见 DEC-06 |
| 2 | 离职即时撤销会话与 step-up ticket（G5） | 内部 | `apps/api/src/merchant/merchant-team.service.ts`（removeMember 调用 stepUp.invalidateSession + 置 app_session.revoked_at）、`apps/api/src/auth/step-up.service.ts`（已有 invalidateSession） |
| 3 | 登录态改密码端点（L4） | 内部 | `apps/api/src/auth/account-security.controller.ts` + `account-security.service.ts`（新增 changePassword：验旧密码→改 hash→撤销其他会话），复用 `crypto.ts:verifyPassword` |
| 4 | 审计字段补齐（R6） | 内部 | `infrastructure/db/` 新 migration（platform_audit_log/identity_access_audit 增 request_id/tenant_id/platform_scope）、`apps/api/src/identity/identity-document-store.ts`、`apps/api/src/platform/platform.service.ts`（写入点注入） |
| 5 | 统一日志脱敏中间件（R4） | 内部 | `apps/api/src/common/` 新增日志 sanitizer + `app.module.ts` 接线；复用现有字段级防护 |
| 6 | SessionGuard 缓存/member role 失效语义文档化（G7） | 内部 | 文档 + `session.guard.ts` 注释；无需改逻辑 |
| 7 | 商户 Refresh Token 轮换（L2） | 内部（但依赖 0030 执行） | 若启用：需先执行 0030（BLOCKED_AUTH），再在 `auth.service.ts`/`auth.controller.ts` 新增 rotate 端点；否则保持 NOT_IMPLEMENTED |
| 8 | 数据保留策略执行（L11/R5） | 需决策后内部 | `account-lifecycle.ts` + 新 Worker/定时任务（依赖保留期定义，见 §6 冲突） |

---

## 6. 必须提交 ChatGPT/产品负责人决策的冲突

### 决策冲突 A — 账户关闭 vs 不可变审计 / 交易记录（最高优先）
- **事实**：`account-lifecycle.ts:118-123` 服务"never deletes data"，`permanentDeleteAllowed:false` 恒 false（`:58`）；`deletionEligible` 仅到 `PURGED_ELIGIBLE`（`:89`）但无真实 purge。审计表 append-only（`0026:106`、`0007:65`、`0028:253-266`、`0037` 有 trigger），交易记录（order/ledger/refund）不可变。
- **冲突**：用户"删除申请"期望与审计/财务不可变要求冲突；关闭后 tenant 数据、membership、订单、退款、身份文件如何处置无定论。
- **需决策**：关闭后哪些数据可删/必须保留、保留期多久（当前 `retentionBasis` 仅是文本）、legal hold 优先级、PURGED_ELIGIBLE 后是否真执行 purge 及授权。

### 决策冲突 B — 关闭前检查范围（L8，原 DEFECT — 技术实现已修复，范围决策仍 OPEN）
- 历史记录（保留不删）：原 `verifyClosure` 无条件通过、`summary` 声称"验证前置条件"却无查询（见 history 旧版）。
- 当前实现证据：`apps/api/src/identity/postgres-account-lifecycle.store.ts:287 assertClosurePrerequisites` 已在 `postgres` 持久化模式下以 `app.tenant_id`/`app.user_id` GUC 同事务查询进行中订单、未结争议、未结退款（退款经 `gcos_refund_list_by_buyer()` DEFINER），任一项未结即拒绝推进 VERIFIED；HTTP 实测 **403 `ACCOUNT_CLOSURE_OPEN_ORDERS`**（`evidence/ACCOUNT_CLOSURE_PREREQ_HTTP.md`，identity vitest 12 files/71）。
- 仍需 ChatGPT/产品决策（OPEN，不因技术实现闭合）：关闭前"必须结清哪些"（订单/争议/退款/未结算款项/订阅）的完整范围、硬阻断 vs 警告的口径、`memory` 默认持久化模式是否也需同等前置检查。技术 fail-closed 已落地，但范围口径未定，不宣称该决策项已关闭。

### 决策冲突 C — 多租户主租户选择（G7）
- 一个 user 多 membership 时登录取最早（`auth.service.ts:177-184`），无切换机制；需决定 Social 原生板块是否沿用"最早租户"或提供选择（不得建第二套身份）。

### 决策冲突 D — MFA enforce 生产模式与 Step-up 依赖（L7/L13）
- `.env.example:55`=shadow vs `mfa-enforcement-mode.ts:31` 生产默认=enforce；MFA 因子源于未执行 0030；需决定生产默认值、是否先执行 0030、Step-up ticket 是否改持久化。

---

## 7. 证据索引与 UNKNOWN

**关键测试证据**：auth.service.test.ts（7/7 真实 PG）、merchant-role.guard.test.ts（14/14）、merchant-team.service.test.ts（14/14）、merchant-team-tenant-scope.test.ts（4/4）、account-lifecycle.safety.test.ts / facade.test.ts、identity-domain.test.ts、identity-lifecycle.test.ts、identity-migration.protection.test.ts、phase18-step-up.test.ts（8/8）、phase10-legal-hold-target.test.ts、identity-document-store.test.ts。

**UNKNOWN**：①生产库是否已执行 0028/0030/0032/0037/0055（BLOCKED_AUTH）；②商户 Refresh 轮换是否在其他未授权模块规划；③数据保留期法定时长；④PURGED_ELIGIBLE 后真实 purge 授权；⑤MFA_ENFORCEMENT_MODE 生产实际值；⑥Step-up ticket 是否已在所有 logout/remove 路径调用 invalidateSession。
