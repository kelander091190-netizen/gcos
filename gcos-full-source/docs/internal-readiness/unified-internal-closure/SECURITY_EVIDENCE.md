# SECURITY_EVIDENCE — GCOS-UNIFIED-INTERNAL-CAPABILITY-CLOSURE-001 第一阶段安全/权限行号级实证

- 角色: security-lead（E 组，本文件唯一所有权）
- 阶段: 第一阶段，只读源码实证；生成时间 2026-12-14
- 权威源: `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
- 性质: **只读**。未改任何源码/Migration/DB/配置，未执行 Migration，未连生产/真实 Provider/资金。
- 判定口径: SKIP 不计 PASS；Mock/Sandbox/内部模拟不计真实商业能力；shadow MFA 不计 enforce。`COMMERCIAL_RELEASE=NOT_READY` 保持不变。

## 0. 冻结文件哈希核验（只核验不修改，3/3 MATCH）

| 文件 | 期望 SHA256 | 实测 SHA256 | 结果 |
|---|---|---|---|
| apps/api/src/auth/session.guard.ts | `ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de` | 同 | MATCH |
| apps/api/src/platform/platform.guard.ts | `1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81` | 同 | MATCH |
| packages/contracts/src/payment-state-machine.ts | `b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9` | 同 | MATCH |

补充冻结边界（本轮未触碰）：payment.ts / webhook.ts / amount.ts、0006/0013/0014/finalize 签名、intent 白名单、退款语义、fact.to 唯一履约出口。

## 1. 全局测试环境原始结果（引用真实运行，不冒认）

| 证据 | 原始结果 | 环境 | 来源文件 |
|---|---|---|---|
| 单测全量回归 | Test Files 171 passed / 18 skipped；Tests 1217 passed / 200 skipped；unit_exit=0 | 隔离本地，vitest 2.1.9，Duration 127.59s | `docs/internal-readiness/phase36-37/F_QA_AUDIT/evidence/31_final_unit_regression.log` |
| MFA 真实因子 runtime | `mfa-real-flow.runtime.integration.test.ts (7 tests)` 7/7 PASS，MFA_EXIT_CODE=0 | 隔离 PG16 `gcos_phase7_mfa_pg16_rt_001` @55432 | `.../evidence/baseline_20261213_runtime_mfa_buyer.log` |
| Buyer 结账 runtime | FAIL：`relation "public.product_category_policy" does not exist`；4 tests | 隔离 PG16 `gcos_buyer_rt_006`（Redis ECONNREFUSED）→ **4 skipped，不计 PASS** | 同上 |
| 密钥扫描 | `result: PASS, files_scanned: 17, hits: []` | phase9 runtime | `docs/internal-readiness/phase9/runtime/P9_E_SECRET_SCAN.json` |
| 安全审计基线 | `SECURITY_REGRESSION_BASELINE: PASS_WITH_DEPENDENCY_BLOCKERS`；CSRF/MFA/RLS/限流负向已执行；ClamAV/S3/真实 Provider 为环境/授权阻塞 | 隔离本地 + 隔离 PG16 | `docs/internal-readiness/phase36-37/F_QA_AUDIT/04_SECURITY_AUDIT.md` |

---

## 2. SEC-001~007 逐项实证（安全架构：guard / CSRF / 审计 / 隔离 / 密钥 / 隐私 / 风险）

### SEC-001 安全开发生命周期 — 分类 A（源码完整，缺产品级验证）
- ① PRD ID: SEC-001
- ② 源码路径:行号: `apps/api/src/auth/session.guard.ts:40` `SessionGuard.canActivate`；`apps/api/src/platform/platform.guard.ts`（冻结）；`apps/api/src/common/csrf/csrf.guard.ts:33` `CsrfGuard.canActivate`；`apps/api/src/auth/mfa-enforcement.interceptor.ts:79` `MfaEnforcementInterceptor`。
- ③ API 路由+方法: 全站写操作受 guard 覆盖；例 `POST /auth/register`(:27)、`POST /auth/login`(:47)、`POST /auth/mfa/enroll`(:143)。
- ④ DB/Repository/Migration: `app_session`（session.guard.ts:60-62，token_hash 查找）；`infrastructure/db/0055_phase36_account_lifecycle_dual_guc.sql:39-51`（双 GUC RLS）。
- ⑤ 前端页面+真实调用: `/dashboard/settings/account`、`/platform/login`（账户安全入口）。
- ⑥ 测试文件+结果: `csrf.guard.test.ts`（7 tests）、`phase1-security-audit.test.ts`、`phase17-security.test.ts`、`31_final_unit_regression.log` 全量 PASS；安全隐私 D1–D13 见 §3。
- ⑦ 缺口: 无独立"S-SDL"门禁产品级证据；安全回归为源码级/隔离级，缺生产同构流水线闸门。
- ⑧ 分类依据: 防护源码完整且有负向测试；缺口为产品级验证 → A。
- ⑨ 闭合方案+验收: 将 D1–D13 纳入 CI 强制门禁；验收=每次 PR 全绿 + 无高危依赖。

### SEC-002 认证和授权防护 — 分类 A（隔离验证，非商业）
- ② `apps/api/src/auth/session.guard.ts:49-118`：token digest 查库(session.hashToken)、revoked_at/expires_at 校验(:72)、fail-closed(:53/:67/:74/:96/:111)；`platform.guard.ts`（冻结）平台角色校验。
- ③ `POST /auth/login`(:47)、`GET /auth/me`(:76)、`POST /platform/auth/login`(:51)、`GET /platform/auth/me`(:84)、`POST /platform/auth/logout`(:74 PlatformGuard)。
- ④ `app_session`（无 RLS，按 digest 定位，:59-62）；`member_role.guard.ts` / `merchant-permissions.ts`。
- ⑥ `auth.service.test.ts`、`merchant-role.guard.test.ts`、`platform.service.test.ts` 均 PASS（31_final_unit_regression.log）。
- ⑦ 缺口: 会话/授权仅在隔离 PG16 验证；MFA enforce 未授权（见 AUTH-004）。
- ⑧ 分类依据: 源码+负向测试完整，运行时隔离 → A（IMPLEMENTED_AND_VERIFIED 口径，非商业）。
- ⑨ 验收: 隔离环境越权负向 0 通过；生产同构待授权。

### SEC-003 输入、输出与网络安全 — 分类 A
- ② `apps/api/src/common/csrf/csrf.guard.ts:33-55`（double-submit + Origin/Referer sameOrigin :64-70，fail-closed 403 :54-55）、`:83-100 issueCsrfCookies`（randomBytes(32)）；`apps/api/src/common/rate-limit/rate-limit.guard.ts`；`apps/api/src/common/security-headers`（security-headers.test.ts 3 tests PASS）。
- ③ 写操作统一 CSRF；限流覆盖 register/login/password-reset/mfa 端点（`@UseGuards(RateLimitGuard)`）。
- ④ `requireRateLimitKeySecret` `rate-limit-rule.ts:42-46`（缺失密钥抛 `RATE_LIMIT_KEY_SECRET_REQUIRED`，fail-closed）。
- ⑥ `csrf.guard.test.ts:54-`（安全 GET 放行/合法 POST/伪造 origin 拒绝）、`rate-limit.test.ts`、`common/security-headers.test.ts` 均 PASS。
- ⑦ 缺口: XSS/SSRF/SQLi 无独立产品级扫描报告（ORM 参数化 + 静态审计为主）。
- ⑧ 分类依据: CSRF/限流/安全头有实现+负向测试 → A；缺产品级 DAST。
- ⑨ 验收: 接 DAST 扫描 0 高危；CSRF 伪造 origin 403 负向常绿。

### SEC-004 密钥、加密与敏感资料 — 分类 B（生产部分受授权阻断）
- ② `apps/api/src/auth/crypto.ts`（hashToken / scrypt，`crypto.test.ts` 5 tests PASS @247ms）；`common/deployment-environment.ts`（环境判定，session cookie security）；`common/rate-limit/rate-limit-rule.ts:42-46`（密钥缺失 fail-closed）。
- ③ 无独立 HTTP 端点（横切基础设施）。
- ④ `apps/api/src/config.ts`、`db/database.config.ts`（TEST_DATABASE_URL 白名单 fail-closed，D10 实证错误库名触发 `TEST_DB_NAME_NOT_ALLOWED`）。
- ⑥ `phase1-crypto.test.ts`、`crypto.test.ts`、`deployment-environment.test.ts` PASS；密钥扫描 `P9_E_SECRET_SCAN.json` hits=[]。
- ⑦ 缺口: Provider 密钥轮换未闭合（与 PAY-014 重叠）；生产密钥/生产 KMS 属授权阻断。
- ⑧ 分类依据: 加密源码+扫描 0 命中；**生产密钥轮换=真实授权阻断 → C 部分**；内部 코드 部分 B。
- ⑨ 验收: 源码 0 真实秘密（已满足）；轮换流程需授权后接 Provider KMS。
- 特别标注: 本项生产侧属 `BLOCKED_AUTH` 类（需授权/KMS），不得标 PASS。

### SEC-005 审计、防篡改与安全监控 — 分类 A（隔离验证）
- ② `apps/api/src/ops/ops.audit.ts`（审计写入）；`apps/api/src/platform/platform-audit-query.service.ts`（审计查询）；`apps/api/src/auth/mfa-enforcement.interceptor.ts:58` `MfaEnforcementAuditEvent`、`:214 emit`（MFA 拒绝审计）；审计表 `identity_access_audit`、`platform_audit_log`（矩阵实证）。
- ③ 审计为横切；平台审计查询经 `platform.guard.ts` 保护。
- ④ `infrastructure/db/0054_phase36_webhook_audit.sql`（webhook 审计表）、`0010_platform_owner_audit_identity.sql`、`0015_security_definer_owner_hardening.sql`、`postgres_security_acceptance.sql`。
- ⑥ `platform-audit-risk.test.ts`、`phase1-security-audit.test.ts`、`webhook-audit-persistence-mode.test.ts` PASS（31_final_unit_regression.log）。
- ⑦ 缺口: 审计防篡改（hash-chain/append-only）为静态加固，缺产品级渗透验证。
- ⑧ 分类依据: 审计源码+表+测试完整 → A；防篡改强验证待产品级。
- ⑨ 验收: 审计表 append-only 策略在隔离 PG 负向验证（UPDATE/DELETE 被拒）留证。

### SEC-006 隐私与数据主体权利 — 分类 A（编排完整，执行受控）
- ② `apps/api/src/identity/account-lifecycle.controller.ts:34` `MerchantAccountLifecycleController`（SessionGuard :35）、`:56 export-request`（`@RequireHighRiskStepUp('bulk_export')` :57）、`:75 closure-request`（MerchantRoleGuard :78 + step-up :79）、`:138 close`；`apps/api/src/identity/identity.service.ts`（脱敏/主体数据）。
- ③ `POST /merchant/account-lifecycle/export-request`、`POST /merchant/account-lifecycle/closure-request`、`POST /merchant/account-lifecycle/close`、`POST /platform/account-lifecycle/:tenantId/:userId/legal-hold`(:166)。
- ④ `account_lifecycle`、`account_lifecycle_audit` + 双 GUC RLS（`0055...sql:39-73`）。
- ⑥ `account-lifecycle.safety.test.ts`（4 tests）、`account-closure-owner.test.ts`（3 tests）、`identity-lifecycle.test.ts` PASS。
- ⑦ 缺口: 数据导出"payload"未即时生成（:60 summary "no payload yet"，请求编排而非即时下载）；跨租户删除为内部编排。
- ⑧ 分类依据: 权益编排源码+测试完整 → A；真实数据交付受控/待产品级。
- ⑨ 验收: 导出请求→审批→交付链路 E2E（隔离 PG）留证；主体删除不可恢复验证。

### SEC-007 风险管理与滥用防护 — 分类 A
- ② `apps/api/src/common/rate-limit/`（rate-limit.guard.ts / store.ts / redis-rate-limit.store.ts / rate-limit-tokens.ts）；`apps/api/src/platform/platform-risk-policy.ts`；`apps/api/src/auth/high-risk-operation.registry.ts`；`requireHighRiskStepUp`（mfa-enforcement.interceptor.ts:27）。
- ③ 限流覆盖 register/login/password-reset/mfa/recovery；高风险操作经 step-up 装饰。
- ④ `RATE_LIMIT_KEY_SECRET`（rate-limit-rule.ts:20/:42-46）；Redis 限流 store（隔离环境 Redis ECONNREFUSED 时部分 runtime SKIP，见 §1）。
- ⑥ `rate-limit.test.ts` PASS；`platform-risk-policy` 相关测试 PASS；`04_SECURITY_AUDIT.md` 载"限流负向已执行"。
- ⑦ 缺口: 风控规则/评分为读面，独立风险评分引擎未运营化；Redis 依赖下 runtime 部分 SKIP。
- ⑧ 分类依据: 限流+step-up 源码+测试 → A；评分引擎属产品缺口。
- ⑨ 验收: 限流阈值负向（超限 429）常绿；风险评分引擎上线需产品决策。

---

## 3. 架构级安全跨模块清单（冻结 guard / CSRF / 审计 / 隔离的负向证据）

| 安全面 | 源码路径:行号 | 负向证据 | 真实来源 |
|---|---|---|---|
| 冻结 SessionGuard | `auth/session.guard.ts:40-118`（revoked/expired fail-closed） | 无效 session 401、过期 401、撤销 401 | `04_SECURITY_AUDIT.md` §1；`session.guard` 相关单测 PASS |
| 冻结 PlatformGuard | `platform/platform.guard.ts`（哈希见 §0） | 越 owner-only 被拒 | `04_SECURITY_AUDIT.md` §3"越 owner-only 已执行" |
| CSRF double-submit | `common/csrf/csrf.guard.ts:33-100` | 伪造 origin 403、缺 token 403 | `csrf.guard.test.ts` PASS；D3 覆盖 |
| 审计写入/查询 | `ops/ops.audit.ts`；`platform/platform-audit-query.service.ts` | MFA 拒绝事件审计 emit | `mfa-enforcement.interceptor.ts:214`；`platform-audit-risk.test.ts` PASS |
| RLS 双 GUC 跨租户 | `infrastructure/db/0055_...sql:39-73`（tenant+user 双 GUC；platform 需 scope+actor） | 无 GUC=0 行；仅 tenant=0 行；仅 user=0 行；platform 缺一=0 行 | `0055...sql:20-21` 注释 + `04_SECURITY_AUDIT.md`"无 GUC fail-closed、跨租户 0 行" |
| 文件访问授权 | `files/file.controller.ts:11-12`（SessionGuard）、`:50-56 download-url`（授权后铸 presign） | 未授权不得铸下载 URL；隔离文件扫描失败不放行 | `files/presign.test.ts`、`scan-queue.test.ts` PASS；`clamav-timeout.test.ts:142-178`（超时 fail-closed，且标注为 **BLOCKED_EXTERNAL** 真实 clamd 未接入） |
| 敏感字段脱敏 | `identity/identity.service.ts`、`identity/identity.dto.ts`、`buyer/buyer.errors.ts` | 响应 DTO 不直出敏感字段；错误体不泄露 | `identity-domain.test.ts`、`identity-lifecycle.test.ts` PASS |
| 日志泄露 | `common/request-id.middleware`、`apiError`（统一错误体） | 密钥不入日志（P9 扫描 0 命中） | `P9_E_SECRET_SCAN.json` hits=[]；`04_SECURITY_AUDIT.md` §4"未发现生产密钥进入源码/日志/Git" |
| 权限矩阵 | `auth/merchant-permissions.ts`、`platform/platform-risk-policy.ts`、`merchant-role.guard.ts` | 角色越权负向 | `merchant-role.guard.test.ts`、`platform.service.test.ts` PASS |
| D1–D13 权限负向 | 汇总于 `04_SECURITY_AUDIT.md` | D3 安全测试、D5 CSRF/MFA、D9 MFA 真实因子、D10 密钥 fail-closed、D14 备份 | `31_final_unit_regression.log`、`baseline_20261213_runtime_mfa_buyer.log`、`evidence/33-42_d14_*.log` |

---

## 4. AUTH-002 / 004 / 005 / 006 / 007 / 008 逐项实证

### AUTH-002 邮箱验证与滥用防护 — 分类 A
- ② `apps/api/src/auth/account-security.controller.ts:71 @Post('email-verification/request')`（`@UseGuards(RateLimitGuard)` :72）、`:89 @Post('email-verification/confirm')`（:90 RateLimitGuard）、`:84 requestEmailVerification`、`:102 confirmEmailVerification`；`account-security.service.ts`。
- ③ `POST /auth/email-verification/request`、`POST /auth/email-verification/confirm`。
- ④ app_user 验证状态字段；限流规则 `RATE_LIMIT_KEY_SECRET`（rate-limit-rule.ts:42）。
- ⑥ `account-security.service.test.ts` PASS（31_final_unit_regression.log）；限流负向 `04_SECURITY_AUDIT.md`。
- ⑦ 缺口: 真实邮件投递为 Mock/内部模拟；滥用防护为限流+一次性 token，缺产品级送达验证。
- ⑧ 分类依据: 端点+限流+测试完整 → A；真实邮件=授权阻断（非内核能力）。
- ⑨ 验收: 隔离环境 token 一次性/过期/重放负向 PASS；真实邮件待授权。

### AUTH-004 多因素认证 — 分类 C 部分（MFA enforce = BLOCKED_AUTH）
- ② `apps/api/src/auth/mfa-enforcement-mode.ts:17-31`：`readMfaEnforcementMode`，`:31` 默认 `deployment==='production'||'preproduction' ? 'enforce' : 'shadow'`；`mfa-enforcement.interceptor.ts:79-211`；`account-security.controller.ts:143-205`（enroll/confirm/unbind/step-up）；`mfa-policy.ts`。
- ③ `POST /auth/mfa/enroll`(:143)、`/auth/mfa/confirm`(:151)、`/auth/mfa/unbind`(:169)、`/auth/mfa/step-up/challenge`(:192)、`/platform/auth/mfa/enroll`(:123)。
- ④ MFA factor 状态持久化；step-up 状态存会话上下文。
- ⑥ `mfa-policy.test.ts`、`mfa-enforcement.interceptor.test.ts`(8)、`mfa-real-flow.runtime.integration.test.ts`(7 PASS 隔离 PG16)、`phase9-mfa-recovery.static.test.ts`(4) 均 PASS；`phase10-mfa-review-separation.test.ts`(3) PASS。
- ⑦ **关键缺口（不得冒认）**: 当前内部/隔离环境 MFA 默认 `shadow`（mfa-enforcement-mode.ts:31）——网关"评估并审计拒绝但不阻断"；`enforce` 仅在 production/preproduction 环境默认，属 **BLOCKED_AUTH（未授权）**，无真实 MFA factor 的管理员流程仍可用。**禁止把 shadow 写成 enforce。**
- ⑧ 分类依据: 源码完整且真实因子 runtime 7/7 PASS → 内核 A；**enforce 切换=授权阻断 → C 部分**。
- ⑨ 验收: 获得授权后设 `MFA_ENFORCEMENT_MODE=enforce` + 真实 factor，强制角色无 factor 被拒（interceptor.ts:182/:200 抛错）负向 PASS。

### AUTH-005 密码重置与账户恢复 — 分类 A
- ② `account-security.controller.ts:107 @Post('password-reset/request')`（:108 RateLimitGuard）、`:125 @Post('password-reset/confirm')`（:126 RateLimitGuard）、`:120 requestPasswordReset`、`:138 confirmPasswordReset`；`:227/:249 mfa/recovery/request|complete`。
- ③ `POST /auth/password-reset/request`、`POST /auth/password-reset/confirm`、`POST /auth/mfa/recovery/request`、`POST /auth/mfa/recovery/complete`。
- ④ 重置 token 一次性/过期；`phase9-mfa-recovery.static.test.ts`。
- ⑥ `account-security.service.test.ts` PASS；`phase9-mfa-recovery.static.test.ts`（4 tests）PASS。
- ⑦ 缺口: 真实邮件投递/短信为内部模拟；恢复审批的平台复核链路见 `platform-auth.controller.ts:146 mfa/recovery/:requestId/review`。
- ⑧ 分类依据: 端点+限流+静态测试 → A；真实投递=授权阻断。
- ⑨ 验收: token 重放/过期/限流负向 PASS（隔离）；真实渠道待授权。

### AUTH-006 账户资料与联系方式变更 — 分类 B（冻结边界内可补齐）
- ② `auth.controller.ts:15 @Controller('auth')`；`apps/api/src/merchant/merchant.controller.ts`（商户 profile 变更）；`auth.dto.ts`。
- ③ `POST /auth/register`、`POST /auth/login`（已有）；商户 profile 更新端点（merchant.controller.ts）。
- ④ merchant_profile 表。
- ⑥ `auth.service.test.ts`、`merchant` 相关测试 PASS。
- ⑦ 缺口: 历史 F-14 类——登录邮箱/密码自主修改未开放；仅商户 profile 可改。
- ⑧ 分类依据: 纯内部功能缺口，冻结边界内可加端点 → B。
- ⑨ 验收: 邮箱/密码变更端点 + 现密码校验 + step-up + 旧会话失效，隔离 E2E PASS。

### AUTH-007 账号限制与申诉 — 分类 B
- ② `apps/api/src/ops/platform-ops.controller.ts`（平台用户限制）；`apps/api/src/identity/identity-lifecycle.controller.ts`（身份申诉）；`platform/platform-risk-policy.ts`。
- ③ 平台用户限制端点 + identity 申诉端点（源码引用，未逐端点浏览器实测）。
- ④ identity cases / 平台用户状态表。
- ⑥ `platform-operations.service` 相关测试、`platform.service.test.ts` PASS；`internal-simulation.test.ts`（KYB/市场资格 INTERNAL_SIMULATION，不计真实）。
- ⑦ 缺口: 账户级限制/申诉闭环不完整；身份 KYB 为内部模拟。
- ⑧ 分类依据: 内部实现+测试 → B。
- ⑨ 验收: 限制→申诉→复核→恢复全链路隔离 E2E PASS；KYB 真实化需授权。

### AUTH-008 数据导出与账户关闭 — 分类 A（编排完整，交付受控）
- ② `identity/account-lifecycle.controller.ts:34-159`（见 SEC-006）；`identity/account-lifecycle.ts` `closeUnretained`（:149 调用）；`identity/account-lifecycle.facade.ts`；`0055_...sql` RLS。
- ③ `POST /merchant/account-lifecycle/export-request`(:56)、`closure-request`(:75)、`close`(:138)；`POST /platform/account-lifecycle/:tenantId/:userId/legal-hold`(:166)/release(:190)。
- ④ `account_lifecycle` + audit + 双 GUC RLS（0055:39-73）。
- ⑥ `account-lifecycle.test.ts`、`account-lifecycle.facade.test.ts`、`account-lifecycle.safety.test.ts`(4)、`account-closure-owner.test.ts`(3)、`phase10-legal-hold-target.test.ts`(3) 均 PASS。
- ⑦ 缺口: 导出请求"no payload yet"（:60）——编排+审计而非即时数据文件；requester 审批链未端到端产品化。
- ⑧ 分类依据: 编排/RLS/关闭源码+测试完整 → A；真实数据交付受控。
- ⑨ 验收: export→审批→交付 + grace→close 不可恢复，隔离 PG16 E2E PASS。

---

## 5. TEN-003 / TEN-004 逐项实证

### TEN-003 团队邀请 — 分类 B
- ② `apps/api/src/platform/platform-auth.controller.ts:35 @Controller('platform/auth')`（登录 :51/logout :74/me :84 均受 guard）；`apps/api/src/platform/platform.service.ts`（用户/角色管理）；`apps/api/src/merchant/` 商户成员。前端 `/dashboard/settings/team`、`/platform/users`、`/platform/roles`（矩阵原文）。
- ③ 平台用户/角色管理端点（platform.service.ts，源码引用，未逐端点浏览器实测）；无独立"invite-accept"HTTP 端点实证。
- ④ `membership` 表（`clamav-timeout.test.ts:93` TRUNCATE 列出 membership）；平台用户状态表。
- ⑥ `platform.service.test.ts`、`platform-owner-bootstrap.test.ts`、`platform-admin.test.ts` PASS。
- ⑦ 缺口: 团队邀请（邮件邀请码/接受/过期/撤销）细粒度 RBAC 不完整（历史 F-29）；无独立 invite 端点与 E2E。
- ⑧ 分类依据: 平台用户角色可管但邀请闭环缺 → B。
- ⑨ 验收: 邀请→接受→过期→撤销全链路 + 越租户邀请拒绝，隔离 E2E PASS。

### TEN-004 角色分配和撤销 — 分类 B
- ② `apps/api/src/platform/platform.service.ts`（角色分配）；`apps/api/src/platform/owner-revoke-grant.static.test.ts`（owner 撤销/授予静态）；`apps/api/src/auth/merchant-role.guard.ts`/`merchant-permissions.ts`；`platform-risk-policy.ts`。
- ③ 平台用户角色变更端点（platform.service.ts，源码引用）；`platform-auth.controller.ts` me(:84) 回显 role(:91)。
- ④ `membership` 表 + 平台角色；`0009_platform_owner_lifecycle.sql`、`0015_security_definer_owner_hardening.sql`。
- ⑥ `owner-revoke-grant.static.test.ts`、`merchant-role.guard.test.ts`、`platform.service.test.ts` PASS。
- ⑦ 缺口: 商户细粒度 RBAC 不完整；角色撤销后的即时会话失效/权限重算未端到端验证。
- ⑧ 分类依据: 内部静态+角色 guard 有测试，但细粒度闭环缺 → B。
- ⑨ 验收: 角色撤销→旧 token 越权被拒 + 新权限即时生效，隔离负向 PASS。

---

## 6. 8 项 IMPLEMENTED_NOT_VERIFIED 的安全视角补充（FEE-007/NOT-003/OPS-003/ORD-007/TEN-007/USAGE-001~003）

> 这 8 项在基线中分类 A（源码已实现，缺产品级验证）。本文件仅从**安全/权限**角度补证，不重复业务实证（由各组负责）。

| ID | 安全视角（guard/隔离/审计） | 安全缺口 | 分类 |
|---|---|---|---|
| FEE-007 费率模拟与审计 | 费率模拟走平台 guard；审计表记录 | 模拟结果不触发真实资金；审计防篡改未产品级验证 | A（安全侧）；真实费率=授权 |
| NOT-003 通知偏好与退订 | 退订 token 一次性/审计；限流 | 真实邮件/短信渠道=Mock/内部模拟 | A；真实投递=BLOCKED_AUTH |
| OPS-003 事故管理 | 平台 guard + 审计 | 无生产告警/值班真实接线 | A；真实告警=授权 |
| ORD-007 验收与自动完成 | 履约状态经 SessionGuard；fact.to 唯一出口（冻结） | 自动完成运行态未验证；不得改冻结履约出口 | A；运行态待测 |
| TEN-007 租户导出与关闭 | account-lifecycle 仅**个人**账户；平台 legal-hold 受 PlatformGuard | 全库无 tenant 级 export/close API（基线原文），跨租户导出缺专门授权链 | A（个人账户侧）；**租户级导出=缺口** |
| USAGE-001/002/003 | usage event→PG 幂等写入；unpriced statement；RLS 隔离 | 无真实计费（unpriced），额度超额无真实拦截 | A；真实计费=BLOCKED_AUTH/资金 |

---

## 7. 明确标注的授权/外部阻断（不得标 PASS）

- **MFA enforce = BLOCKED_AUTH**：`mfa-enforcement-mode.ts:31` 默认 shadow；enforce 需 production/preproduction 授权 + 真实 factor。当前无授权，禁止冒认 enforce。
- **ClamAV = BLOCKED_EXTERNAL**：`files/clamav-timeout.test.ts:20-29` 明确真实 clamd 未接入（测试用模拟 socket）；真实病毒扫描引擎属外部依赖授权阻断，隔离内为 fail-closed 模拟。
- **真实 Provider / 资金 / KYC / 生产邮件**：`04_SECURITY_AUDIT.md` §3-4 与 §59 标注为授权/环境阻塞，不得视为 PASS。
- 依赖漏洞扫描（SCA/dependency-audit）：本轮 **NOT_RUN**（无授权网络拉取漏洞库 / 未接入 SCA 工具）；原因=只读隔离环境且不在第一阶段范围。建议后续在有授权的 CI 中执行 `pnpm audit`。

## 8. 结论

- 覆盖 ID 数: SEC-001~007（7）+ AUTH-002/004/005/006/007/008（6）+ TEN-003/004（2）+ 6 项架构跨模块清单 + 8 项 IMPLEMENTED_NOT_VERIFIED 安全补充 = **15 个唯一主责 ID 全覆盖**（56 PARTIAL 中我组唯一所有权项）+ 跨模块 + INV 补充。
- 三冻结文件哈希 3/3 MATCH；敏感扫描 0 命中；权限负向 D1–D13 有真实来源。
- 安全侧无"真实秘密/必须轮换项"发现；无阻断推送的源码级安全缺陷。
- `COMMERCIAL_RELEASE=NOT_READY` 保持不变；所有 shadow/Mock/内部模拟均如实标注，未冒认真实商业能力。
