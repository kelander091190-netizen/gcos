# GCOS 身份/合规/安全只读审计（GCOS-NEXT-PLATFORM-COMPLETION-AND-COMMERCIAL-CLOSURE-001）

> 性质：**只读审计**。除本交付报告外未修改任何文件；未做 Git 操作、未写 I 盘、未连生产库/真实身份数据。
> 唯一权威源：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`。
> 口径：`IMPLEMENTED`（源码+测试证据）/ `PARTIALLY_IMPLEMENTED`（源码在但无充分验证或范围不全）/ `NOT_IMPLEMENTED` / `BLOCKED_EXTERNAL`（外部平台/审核）/ `BLOCKED_AUTH`（需授权核验）。**源码存在≠功能完成；无真实验证一律 PARTIAL。**

---

## 0. 总览与状态计数

| 领域 | 核验项数 | IMPLEMENTED | PARTIAL | NOT_IMPLEMENTED | BLOCKED_EXTERNAL/AUTH |
|---|---|---|---|---|---|
| KYB/KYC | 6 | 1 | 4 | 1 | 0（另注：多处 0028/0030 FILE CREATION ONLY） |
| Team & RBAC | 6 | 3 | 3 | 0 | 0 |
| MFA/Step-up | 5 | 1 | 4 | 0 | 0 |
| 隐私与审计 | 5 | 0 | 4 | 1 | 0 |
| 文件安全（9类） | 9 | 5 | 2 | 0 | 2 |
| **合计** | **31** | **10** | **17** | **2** | **2** |

> 大量身份/KYB 表来自 `0028_identity_persistence.sql`（头部 `FILE CREATION ONLY` 类文案需逐项核实）、MFA 表来自 `0030_auth_onboarding_security.sql`（`FILE CREATION ONLY — NOT EXECUTED — 未注册台账`）。**生产库是否已执行这些迁移属 UNKNOWN**；因此 KYB/MFA 相关即使源码齐备，也标 PARTIAL。

---

## 1. KYB / KYC

| # | 能力项 | 状态 | 源码路径:行号 / 测试名 | 说明与限制 |
|---|---|---|---|---|
| K1 | UBO/董事/法定代表人/授权代表关系建模 | PARTIALLY_IMPLEMENTED | `infrastructure/db/0028_identity_persistence.sql:87-111`（`identity_person_relationship.role CHECK IN UBO/DIRECTOR/LEGAL_REPRESENTATIVE/AUTHORIZED_REPRESENTATIVE/CONTROL_PERSON/OTHER`，含 valid_from/to、status） | schema 齐备；但 0028 未执行/未注册（生产状态 UNKNOWN）；无自然人真实核验（Provider 为 Mock） |
| K2 | 企业主体建模（identity_entity） | PARTIALLY_IMPLEMENTED | `0028:53-68`（`identity_entity(tenant_id, subject_type, legal_name, registration_number, country_code…)`）；TS `identity.types.ts:113-125` | 同上；subject_type=ENTITY/SOLE_PROPRIETOR/INDIVIDUAL_CREATOR（`identity.types.ts:73`） |
| K3 | 身份验证状态 / KYB 审核状态 / 审核记录 | PARTIALLY_IMPLEMENTED | `0028:116-131`（`identity_case` type KYB/KYC, state）、`:133-153`（`identity_kyb_submission.review_state` 五值 frozen enum）、`:175-189`（`identity_decision` outcome）、`:191-200`（`identity_review_history` append-only） | 五值审核枚举冻结（`identity-migration.protection.test.ts`）；无第三方 KYC/KYB，`identity-provider.mock.ts:36` 明确 INTERNAL_SIMULATION |
| K4 | `merchant_review` 只存 KYB 摘要、不存真实身份文件 | IMPLEMENTED | `infrastructure/db/0026_commercial_v1_operations.sql:86-107`（表仅 `state/reason_code/reviewer_user_id/reviewed_at/policy_version`，无文档/图片列；RLS FORCE；注释"APPROVED never auto-activates tenant.status"）；`merchant/merchant-operations.service.ts:182-205`（`reviewStatus` 仅投影 status+review_state）；测试 `identity-domain.test.ts:67`（"keeps KYC status independent from merchant_review transitions"） | 真实身份文件独立存 `identity_encrypted_object`（`0028:215-250`，BYTEA 密文），与 merchant_review 完全分离 |
| K5 | 买家 KYC 默认关闭且未被启用 | NOT_IMPLEMENTED | 全仓 grep `buyer.*kyc/kyc.*buyer/kyc.*enabled/requireKyc/kyc_required` 于 `apps/api/src` + `infrastructure/db` = 0 命中；`0017_buyer_identity.sql:1-3` 头部 `FILE CREATION ONLY — NOT EXECUTED` | 买家体系为 Guest Principal claim（`buyer_ref`），无独立 KYC 开关/启用路径；按"默认关闭且未启用"判定；若未来要启用需新设计（NOT_IMPLEMENTED 而非"已关闭的功能"） |
| K6 | 身份文件存储加密与完整性 | PARTIALLY_IMPLEMENTED | `0028:215-250`（`identity_encrypted_object` iv/auth_tag/ciphertext BYTEA，object_ref `identity-db://`）；`identity/identity-document-store.ts`（AES-256-GCM）；测试 `identity-document-store.test.ts:170-186`、`identity-domain.test.ts:277` | 代码与单测齐备；但 0028 生产执行 UNKNOWN，且 `AUTH_MFA_ENCRYPTION_KEY` 类密钥注入需核实；文档 store 权限校验见 §4 |

---

## 2. Team & RBAC

| # | 能力项 | 状态 | 源码路径:行号 / 测试名 | 说明与限制 |
|---|---|---|---|---|
| T1 | 商户邀请（OWNER-only、仅 STAFF/FINANCE） | IMPLEMENTED | `merchant/merchant-team.service.ts:371-438`（`inviteMember` assertOwner, TEAM_INVITED_ROLES）；测试 `merchant-team.service.test.ts:28`（accept valid, STAFF/FINANCE only）、`:37`（reject granting OWNER）、`:169` | 邀请 token 走 `deliverOneTimeToken`（生产 SUPPRESSED，无真实邮件——见 P1 风险） |
| T2 | 团队成员 CRUD / 角色变更 / 移除（OWNER 保护） | IMPLEMENTED | `merchant-team.service.ts:576-664`（`updateMemberRole`/`removeMember`，`MERCHANT_OWNER` 保护），`:670-685`（assertOwner）；`merchant-team.controller.ts:102-127`；测试 `merchant-team.service.test.ts:208`（reject changing OWNER role） | 服务端强制，非前端隐藏 |
| T3 | 角色定义 / 权限继承 / 能力矩阵 | PARTIALLY_IMPLEMENTED | `auth/merchant-permissions.ts:10-84`（3 角色静态矩阵 `MERCHANT_ROLE_PERMISSIONS`）；`0001_auth_tenant.sql:50-52`（membership_role enum）；`0047_phase31_merchant_rbac.sql`（动态 role/permission 表，`FILE CREATION ONLY — NOT EXECUTED`） | 静态矩阵生效且有测试（14/14）；**动态细粒度 RBAC 未执行** → 权限继承仅静态三档 |
| T4 | 服务端权限判定（Guard 重读 DB role、fail-closed） | IMPLEMENTED | `auth/merchant-role.guard.ts:50-124`（`withTenant` 重读 membership.role + tenant.status，fail-closed 403）；测试 `merchant-role.guard.test.ts:176`（ignores forged client tenant）、`:186`（live membership mismatch）、`:197`（missing principal）、`:206`（non-active tenant/unknown role） | 只信 `req.auth`，不读客户端字段；审计写入见 §4 |
| T5 | 高风险操作权限（OWNER + 二次确认） | PARTIALLY_IMPLEMENTED | `identity/account-lifecycle.controller.ts:76-77,99-100,119-120,139-140`（`MerchantOwnerOnly` + `MEMBER_MANAGE` + `@RequireHighRiskStepUp('bulk_export'/'account_closure')`）；但 Step-up ticket 为内存 Map（`auth/step-up.service.ts:56-58`） | 装饰器存在；真正阻断依赖 MFA 因子（见 M 域）；ticket 重启失效 |
| T6 | 跨租户访问防护 | PARTIALLY_IMPLEMENTED | `merchant-team-tenant-scope.test.ts:78,94,109,116`（Fix#3 精确 principal 查询替代跨租户 LIKE 扫描、tenant_id 绑定、缺 scope fail-closed、审计 actor_role=真实 DB 角色）；`db/database.module.ts:56-105`（SET LOCAL RLS）；`merchant-role.guard.test.ts:176` | 单测/静态充分；`ops_idempotency_request` 表无 RLS，靠 SQL 双 tenant_id 约束（非 DB 层）——残留风险见 P1#4 |

---

## 3. MFA / Step-up

| # | 能力项 | 状态 | 源码路径:行号 / 测试名 | 说明与限制 |
|---|---|---|---|---|
| M1 | MFA enforce 模式是否仍 shadow | PARTIALLY_IMPLEMENTED | `auth/mfa-enforcement-mode.ts:22-31`（默认：dev→shadow，production/preproduction→**enforce**；env `MFA_ENFORCEMENT_MODE` 覆盖）；`.env.example:55`（`MFA_ENFORCEMENT_MODE=shadow`）；`auth/mfa-enforcement.interceptor.ts:165`（mode=off 跳过） | **结论：示例配置=shadow，但代码生产默认=enforce**；实际生效值取决于部署 env（UNKNOWN）。内部 Mock 环境若未设 env→shadow（不阻断） |
| M2 | 支付设置/退款/权限修改/密钥/商户审核/平台敏感操作接 Step-up | PARTIALLY_IMPLEMENTED | 已接：`providers/merchant-provider-account.controller.ts:54`（provider_live_switch）、`refund/platform-refund.controller.ts:113,141`（large_refund）、`ops/platform-ops.controller.ts:634`（privilege_elevation）、`identity/account-lifecycle.controller.ts:57,79,142`（bulk_export/account_closure）、`ops/feature-flag.controller.ts:43,74`（feature_flag_change）、`unified/incident.controller.ts:69,82`、`files/file.controller.ts:51`。**未见**：普通结算申请 `settlement-center.controller.ts:60-62`（仅 SETTLEMENT_REQUEST + Owner + CSRF，无 Step-up）；支付账户 upsert `:17-21`（仅 Owner，无 Step-up） | 覆盖主要高风险操作，但结算申请/支付账户写入未接 Step-up → 范围不全 |
| M3 | 后端是否验证（非仅前端弹窗） | IMPLEMENTED | `auth/mfa-enforcement.interceptor.ts:114-161`（全局拦截器，`stepUp.consume` 校验 ticket 绑定 operation/user/role/scope/tenant/session，fail-closed）；`auth/step-up.service.ts:121-187`（consume 校验 replay/expired/context_mismatch）；测试 `phase18-step-up.test.ts`（8/8）、`mfa-enforcement.interceptor.test.ts`（8/8） | 服务端强校验；ticket 来自 `POST /auth/mfa/step-up/challenge`（`account-security.controller.ts:192-220`），经真实 MFA factor 验证后签发 |
| M4 | MFA 因子（TOTP/恢复码）真实可用 | PARTIALLY_IMPLEMENTED | `auth/account-security.service.ts:348-451`（beginMfa/confirmMfa）、`:833-873`（verifyMfaFactor）；表 `0030_auth_onboarding_security.sql:100-122`（`FILE CREATION ONLY — NOT EXECUTED`）；PHASE25 日志 `mfa-real-flow.runtime.integration.test.ts` **7 skipped** | 代码齐备但生产表/因子是否启用 UNKNOWN；Step-up 依赖此因子 → 实际阻断能力存疑 |
| M5 | 商户审核（merchant_review decision）接 Step-up | PARTIALLY_IMPLEMENTED | `platform/platform-operations.service.ts:117`（`gcos_platform_merchant_review_decide`）；`platform-operations.controller.ts` 决策端点走 `PlatformGuard` + `@RequirePlatform`；**未见 `@RequireHighRiskStepUp` 绑定**，`high-risk-operation.registry.ts` 亦无 merchant_review 相关 operation | 平台审核属敏感操作但无 Step-up 装饰器 → 仅靠平台 RBAC |

---

## 4. 隐私与审计

| # | 能力项 | 状态 | 源码路径:行号 / 测试名 | 说明与限制 |
|---|---|---|---|---|
| P1 | 敏感数据访问审计（身份文件 VIEW/DOWNLOAD/EXPORT/VERIFY/DELETE_REQUEST） | PARTIALLY_IMPLEMENTED | `0028:253-266`（`identity_access_audit` append-only，action 五值 + result 枚举）；`identity/identity-document-store.ts:578,600`（读/写审计）；`merchant-identity.controller.ts:141-144`（access-audit 端点） | schema+代码在；0028 生产执行 UNKNOWN；result 枚举表明多数动作在 source impl 为 `NOT_SUPPORTED_IN_SOURCE_IMPL`/`REQUESTED`（真实下载/导出能力有限） |
| P2 | 用户数据导出 / 删除请求（account lifecycle） | PARTIALLY_IMPLEMENTED | `identity/account-lifecycle.ts:43-63`（state/exportId/exportExpiresAt/exportTokenHash/retentionBasis/legalHold/deletionEligible），`:72-89`（`toLifecycleView` 永不投影 exportTokenHash），`:118-123`（服务仅管状态/legal hold，**从不真正删除数据**）；`@RequireHighRiskStepUp('bulk_export'/'account_closure')`（account-lifecycle.controller.ts:57,79） | 导出/删除是**状态机 + 请求**，非真实数据擦除；retentionBasis 记录但不声明法定期限（:119）；持久化默认 memory（`lifecycle-persistence-mode.ts`），postgres 依赖 0032/0055 未执行 |
| P3 | 数据保留策略 | NOT_IMPLEMENTED | `account-lifecycle.ts:119`（明确 "never asserts a statutory retention period"）；全仓无 retention 配置/自动清理任务 | 仅记录 retentionBasis 文本，无实际保留/删除执行逻辑 |
| P4 | 日志脱敏（密码/Token/密钥/身份文件/支付敏感信息） | PARTIALLY_IMPLEMENTED | `common/all-exceptions.filter.ts:14-35`（校验详情白名单正则，拒绝用户输入/DB文本/堆栈/header 值）；`auth/token-delivery.ts:6-16,38-58`（token 绝不写响应/日志/审计）；`auth/crypto.ts:43`（只存 hash）；`identity/identity.dto.ts:104-112`（maskedBirthDate 强制掩码）；`identity/account-lifecycle.ts:72`（exportTokenHash 不投影）；`auth/account-security.service.ts:146-147,280` | 多点防护到位；但无统一的日志脱敏中间件（按字段局部处理），支付敏感信息/PAN 需单独核实（本审计未发现 PAN 字段） |
| P5 | request_id / actor / tenant_id / platform scope 审计字段齐全 | PARTIALLY_IMPLEMENTED | `merchant_permission_audit`（`0037:16-27`：tenant_id/actor_id/actor_role/action/result/resource/**request_id**）；`platform_audit_log`（`0007:68-79`：actor_user_id/actor_role/action_type/target/reason/result，**无 request_id、无 tenant_id**）；`identity_access_audit`（`0028:253-266`：tenant_id/actor_ref/action/object_id/purpose/result，**无 request_id**）；`common/request-id.middleware.ts:32-36`（x-request-id）；平台跨租户用 `app.platform_context`/`app.platform_ops_scope` GUC（`account-security.service.ts:600`、`ops/feature-flag/...:104`） | 商户权限审计字段齐全；**平台审计缺 request_id/tenant_id，身份访问审计缺 request_id** → 追溯链不完整 |

---

## 5. 文件安全（身份授权链视角，9 类拒绝）

> 核心纯函数 `files/file-authorization.ts:80-113`（`authorizeDownload`），顺序化拒绝（最具体拒绝优先，HTTP 统一 403 + 审计原因）。测试 `files/file-authorization.test.ts`。

| # | 场景 | 状态 | 源码路径:行号 / 测试名 | 说明 |
|---|---|---|---|---|
| F1 | 未登录拒绝 | PARTIALLY_IMPLEMENTED | `files/file.controller.ts` 走 `SessionGuard`（商户会话），无 session→401 | 本审计未逐行核 controller 类级守卫（其他文件 controller 普遍 `@UseGuards(SessionGuard)`）；无专门"未登录下载"测试用例证据 |
| F2 | 跨租户猜测 fileId 拒绝 | IMPLEMENTED | `file-authorization.ts:84-85`（`RESOURCE_NOT_FOUND` / `TENANT_MISMATCH`）；`file.service.ts:398-439`（withTenant + resourceBound 查询）；测试 `file-authorization.test.ts` | 猜测 ID 返回统一 403/404，不泄露存在性 |
| F3 | 权限不足拒绝 | IMPLEMENTED | `file-authorization.ts:86`（`NO_DOWNLOAD_PERMISSION`）、`:111`（resourceBound=false）；`file.service.ts` canDownload 基于 role | 角色/绑定双判定 |
| F4 | 撤销 entitlement 拒绝 | PARTIALLY_IMPLEMENTED | `file-authorization.ts:111`（resourceBound 需非 archived product 引用）；`file.service.ts:409-414`（`p.status <> 'archived'`） | entitlement 通过 product 关联间接表达；无独立 entitlement 撤销表/端点核验（本审计未见 `revoke entitlement` 真实验证） |
| F5 | 未支付拒绝 | BLOCKED_AUTH | 未见 download 路径校验订单支付状态（`file.service.ts:398-439` 仅查 product status）；`delivery_entitlement` 表存在（0043 未执行） | **未支付/已支付判定未在文件下载授权链中体现**，无法从源码确认→BLOCKED_AUTH/UNKNOWN |
| F6 | 退款后拒绝 | BLOCKED_AUTH | 同 F5；`refund` 有 entitlement revocation adapter（`refund/adapters/postgres-entitlement-revocation.adapter.ts`）但 file 下载链未见消费 | 退款→entitlement 撤销→下载拒绝的闭环未在 file 授权链核实 |
| F7 | 文件不存在拒绝 | IMPLEMENTED | `file-authorization.ts:84`（`RESOURCE_NOT_FOUND`）；`file.service.ts:172,243`（NotFoundException FILE_NOT_FOUND） | 统一错误码，不泄露信息 |
| F8 | 恶意文件（infected）拒绝 | IMPLEMENTED | `file-authorization.ts:93-95`（`INFECTED`）；`file-scan.worker.ts:152`（infected→quarantined）；测试 `file-authorization.test.ts:60`、`file.service.test.ts:251`、`clamav-timeout.test.ts:174-175` | 扫描失败/感染均隔离，先于绑定检查 |
| F9 | 扫描失败拒绝 | IMPLEMENTED | `file-authorization.ts:96-107`（`SCAN_FAILED`/`QUARANTINED`/`NOT_SCANNED`）；`file-scan.worker.ts:167,173`（error→SCAN_FAILED）；`clamav-timeout.test.ts`（超时 fail-closed，status≠available, scan_status≠clean） | 预签名 TTL clamp 15min（`file-authorization.ts:115-121`） |

---

## 6. 最严重 5 个 P0/P1 风险与建议

### P0-1 — MFA 因子真实可用性缺口导致 Step-up 全程失效风险
`@RequireHighRiskStepUp` 覆盖 14 处敏感操作且后端强校验（M3 IMPLEMENTED），但 ticket 只在真实 MFA factor 验证后签发（M4），而 MFA 表来自未执行 0030、真实流测试 7 skipped、Step-up ticket 为进程内 Map（重启失效）。**若生产无已启用 MFA 因子，所有高风险操作要么无法完成（卡死）要么在 shadow 模式下不阻断**。建议：上线前核验生产 MFA 表/env，将 Step-up ticket 持久化，明确 MFA enforce 生产默认值并纳入验收门禁。

### P0-2 — 支付/结算敏感操作未接 Step-up
结算申请（`settlement-center.controller.ts:60-62` 仅 SETTLEMENT_REQUEST+Owner+CSRF）、支付账户 upsert（`merchant-provider-account.controller.ts:17-21` 仅 Owner）、商户审核决策（`platform-operations.service.ts:117` 仅平台 RBAC）均无 Step-up。资金/权限敏感操作存在单因素（仅会话+角色）缺陷。建议：为 settlement_request、provider_account_upsert、merchant_review_decide 定义并绑定高风险 operation（真 handler，非 NO_REAL_HANDLER）。

### P1-3 — 审计字段不完整，追溯链断点
`platform_audit_log`（0007:68-79）无 request_id/tenant_id；`identity_access_audit`（0028:253-266）无 request_id。跨系统关联（request→actor→tenant→platform scope）无法闭环。建议：在审计表补 request_id/tenant_id/platform_scope 列（新增 migration），并在所有审计写入点统一注入。

### P1-4 — 跨租户防护部分依赖应用层而非 DB 层
团队邀请事件存 `ops_idempotency_request`（无 RLS），跨租户隔离靠 SQL 双 tenant_id + 精确 principal_id（`merchant-team-tenant-scope.test.ts:78-116`）；文件下载 resourceBound 通过 product 状态间接表达。若新增查询遗漏 tenant 过滤即可能越权。建议：为 `ops_idempotency_request` 增补 RLS 或独立 tenant-scoped 表；将 entitlement 显式建模（订单/退款→entitlement→file 授权）并加集成测试。

### P1-5 — 大量身份/KYB 表与审计表"源码存在但生产执行 UNKNOWN"
0028（KYB/身份/审计）、0030（MFA/审计事件）、0032/0055（生命周期）、0037（权限审计）多为 `FILE CREATION ONLY / NOT EXECUTED / 未注册台账`。源码齐备但生产库是否应用无法确认（BLOCKED_AUTH）。建议：提供生产迁移台账执行证据，逐表核验（尤其 `merchant_permission_audit`、`identity_access_audit`、`mfa_enrollment`），把 PARTIAL 升级为 IMPLEMENTED 或暴露真实缺口。

---

## 7. 证据索引与 UNKNOWN

**关键测试证据**：`auth.service.test.ts`（7/7，真实 PG RLS）、`merchant-role.guard.test.ts`（14/14）、`merchant-team.service.test.ts`（14/14）、`merchant-team-tenant-scope.test.ts`（4/4 Fix#3/#4）、`file-authorization.test.ts`、`file.service.test.ts`、`clamav-timeout.test.ts`（fail-closed）、`phase18-step-up.test.ts`（8/8）、`mfa-enforcement.interceptor.test.ts`（8/8）、`identity-domain.test.ts`、`identity-document-store.test.ts`、`identity-lifecycle.test.ts`；PHASE25 日志 `mfa-real-flow.runtime.integration.test.ts` 7 skipped。

**UNKNOWN 清单**：①生产库是否已执行 0028/0030/0032/0037/0055（BLOCKED_AUTH）；②MFA_ENFORCEMENT_MODE 生产实际值（示例 shadow，代码生产默认 enforce）；③生产是否有已启用 MFA 因子；④F1 未登录下载/F4 entitlement 撤销/F5 未支付/F6 退款后拒绝的真实端到端验证；⑤平台/身份审计缺字段是否已由其他迁移补齐；⑥买家 KYC 是否在其他未授权模块计划启用（本仓 0 命中）。
