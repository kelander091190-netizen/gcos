# Phase 16 安全、权限、租户隔离与数据库独立审计报告

审计角色：独立只读审计（未修改任何源码、配置、数据库、迁移控制表）
审计日期：2026-12-07
审计范围：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
权威 PRD：`baseline/m0/01_PRD/GCOS_Core_Product_Production_PRD_v2.2.docx`，实测 SHA-256 `771f4cd711d13868645b787e0607fc5b5ad3578b93d7c0a130556557c2c132fd`，与任务书一致。

**总体结论：`COMMERCIAL_RELEASE: NOT_READY`。**
本审计不支持把 Phase 15 的 `SECURITY: PASS` 解释为商业发布安全就绪。源码层面已完成大量 fail-closed、RLS、幂等、运行时隔离设计，但存在 2 项 P0（其中 1 项为真实凭据交付路径错误）、5 项 P1 与多项 P2/P3 缺口。生产数据库、真实 Provider、真实邮件、MFA `enforce`、线上 `memory→postgres` cutover 均未执行/未授权。

---

## 0. 证据口径

| 口径 | 含义 |
| --- | --- |
| 源码完成 | 文件存在并通过静态审阅；不代表已运行或与生产一致 |
| 隔离运行验证 | 仅在 PG16 隔离库/虚构账号/本地进程中验证过，证据来自既有阶段报告与日志 |
| 生产验证 | 连接生产库、真实 Provider、真实身份/资金链路验证；**本次未做，阶段报告亦未做** |
| 商业运营完成 | 外部合同、KYC/KYB、税务法律、真实通知/对账闭环；**未完成** |

本次方法与实测命令：

- `sha256sum apps/api/src/auth/session.guard.ts` → `ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de`
- `sha256sum apps/api/src/platform/platform.guard.ts` → `1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81`
- `sha256sum packages/contracts/src/payment-state-machine.ts` → `b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9`
- 任务书称“payment-state-machine.ts 冻结哈希 ae4ce7cd…”为**表述误差**：`ae4ce7cd…` 实为 `session.guard.ts`；PAY-SM 实际冻结值为 `b2eb4b06…`，与 `docs/internal-readiness/phase15/PHASE15_SECURITY_REGRESSION_REPORT.md:9-11` 一致。三份冻结文件实测均未变。
- 迁移台账 48/48 行 SHA-256 与实际文件一致；控制表 48 行与台账文档 48 行全部匹配（见 §3）。
- 未连接任何数据库；未执行任何测试写入；未修改任何文件（本报告除外）。

---

## 1. 认证 / 会话 / MFA 真实状态

### 1.1 已实现的源码事实

| 能力 | 实现位置 | 实测结论 |
| --- | --- | --- |
| 注册 / 登录 / Cookie 会话 | `apps/api/src/auth/auth.controller.ts:27-82`、`auth.service.ts:27-103,105-242` | 服务端会话、7 天绝对有效期（`auth.service.ts:16`）、SHA-256 token digest（`crypto.ts:43-46`）、scrypt 密码（`crypto.ts:17-35`）。Cookie 在开发外强制 `Secure`（`common/deployment-environment.ts:84-91`）。 |
| 会话守卫 | `apps/api/src/auth/session.guard.ts:49-121` | tenantId 从服务端会话 + membership 派生，并在 `withTenant` 下复查 RLS 与租户 active 状态；冻结哈希未变。 |
| 邮箱验证 / 密码重置 | `apps/api/src/auth/account-security.controller.ts:58-128`、`account-security.service.ts:86-270` | 一次性 token 30 分钟、仅持久化 digest、消费端 `FOR UPDATE` 单次使用、重置后撤销全会话（`service.ts:243-252`）。但交付方式存在 P0 风险，见 RISK-01。 |
| MFA enrollment / confirm / unbind | `account-security.controller.ts:130-172`、`account-security.service.ts:284-423` | TOTP secret AES-256-GCM 加密（`service.ts:272-338`），8 个 recovery code 只显示一次且仅存 digest（`service.ts:351-382`）；unbind 需 live TOTP 或 recovery code（`service.ts:391-423`）。 |
| 设备丢失恢复 | `account-security.controller.ts:179-223`、`account-security.service.ts:431-729` | 申请不枚举用户；平台 OWNER/ADMIN 审批且禁止自审（`service.ts:541-548`）；完成需邮件 token + 未用 recovery code，并撤销全会话（`service.ts:658-717`）。但 token 绑定校验缺失，见 RISK-02。 |
| 平台登录 / 平台 MFA / 恢复审批 | `platform/platform-auth.controller.ts:43-137` | 独立 cookie `gcos_platform_session`，登录/登出/me/enroll/confirm/review 路由齐全；review 需 `platform:account:recovery-approve`（:117），权限位见 `infrastructure/db/0033_phase9_legal_hold_permission.sql:17-30`。 |
| 全局 MFA 拦截器 | `auth/mfa-enforcement.interceptor.ts:81-145`、`app.module.ts:69-74` | 强制角色检查 + 高风险 step-up 逻辑存在；shadow 模式只审计不阻断（:112-141）。 |
| 运行时集成证据 | `auth/mfa-real-flow.runtime.integration.test.ts:17-142` | 由 `GCOS_MFA_RUNTIME=1` + `TEST_DATABASE_URL` 门控；含真实 TOTP、recovery code 单次消费、unbind、锁定测试。**默认 skip，非生产执行。** |

### 1.2 商业化 enforce 的真实状态（关键区分）

- `mfa-enforcement-mode.ts:22-31`：显式 `MFA_ENFORCEMENT_MODE` 优先；未设置时 `NODE_ENV` 为 production/preproduction → `enforce`，其余（含 development、test、unknown）→ `shadow`。
- `.env.example:49` 实测为 `MFA_ENFORCEMENT_MODE=shadow`，`.env.example:7` 为 `NODE_ENV=development`。
- `docs/internal-readiness/phase15/PHASE15_SECURITY_REGRESSION_REPORT.md:20`：`MFA 保持 shadow；商业 enforce 未授权、未执行`。
- `docs/internal-readiness/phase15/PHASE15_GAP_REGISTER.md:15`：GAP-15-09 OPEN。
- **结论：源码完成 = YES；隔离运行验证 = 有（Phase 7 门控测试）；生产验证 = NO；商业运营完成 = NO。**

---

## 2. RBAC / 租户隔离 / 越权

### 2.1 已参数化过滤或服务端派生的模块

| 模块 | 证据 | 结论 |
| --- | --- | --- |
| 商户 RBAC guard | `apps/api/src/auth/merchant-role.guard.ts:50-124` | 能力从 `req.auth` 派生；实时重读 membership 角色与租户状态；缺声明/未知角色/审计失败均 deny。最小权限矩阵见 `merchant-permissions.ts:34-80`。 |
| 商户订单 / 商品 / 店铺 / 结算 | `order/order.controller.ts:22-23,46-47,75-76`、`product/product.controller.ts:33-91`、`store/store.controller.ts:19-66`、`settlement/settlement-center.controller.ts:28-62` | `@RequireMerchantPermission` + `MerchantRoleGuard` + `MerchantOwnerOnly` 覆盖。 |
| Ops 商户端 | `ops/merchant-ops.controller.ts:17-37,39-329` | tenantId 只从 SessionGuard 派生；`merchantActor(tenantId, userId)` 进入全部写路径。 |
| Ops 只读视图 | `ops/persistence/postgres-ops-read.store.ts:184-310` | `listDisputes` 强制 tenantId/buyerRef；`listTickets/findTicket` 强制 ownerScope/ownerId/tenantId；`listNotifications` 强制 scope+principalId；`snapshot()` 仅平台治理路径使用。 |
| Ops 列表/详情修复 | `ops/ops.ticket.service.ts:137-165` | postgres 模式按 `ownerScope` + `ownerId` + MERCHANT 的 `tenantId` 过滤，修复 Phase 15 P1-B 的“写 PG 读内存”问题。 |
| 平台控制器 | `platform/platform.guard.ts:63-108`、`platform/platform.controller.ts:27-92`、`platform/platform-operations.controller.ts:25-110` | 权限来自 DB DEFINER `gcos_platform_resolve_session` 返回的实时权限集，不信任客户端角色。 |
| MFA 恢复租户隔离（Phase 14） | `infrastructure/db/0041_phase14_mfa_recovery_tenant_isolation.sql:6-58`、`account-security.service.ts:440-457,522-530,622-633` | tenant_id 从 membership DEFINER helper 派生；平台复核用服务端 `app.platform_context='1'`；RLS FORCE + 策略。Phase 14 报告给出 XT-01/02/03/05 隔离负向证据。 |
| 报告 / 网站 / 身份 / 履约 | `reporting/reporting-sql.ts:14-144`、`website/website.controller.ts:37-207`、`identity/identity.service.ts:1096-1100`、`fulfillment/fulfillment.service.ts:260-266` | SQL 全参数化并绑定 tenant_id；身份/履约服务有硬编码 `assertMerchantOwner`。 |

### 2.2 仍存疑 / 不一致的模块

1. **MFA 强制角色集合与 DB 角色枚举不一致**（RISK-03）。
2. **`RequireMfaStepUp` 未挂在任何生产 handler**（RISK-04）。
3. **Provider 账户与绑定写入只检查会话，不检查商户角色**（RISK-05）。
4. **平台 onboarding 两个权限位无 DB 定义**（RISK-06）。
5. **RBAC 双轨**：`MerchantRoleGuard` 未提供细粒度能力的地方由服务层硬编码 owner 断言兜底（如 `fulfillment.service.ts:260-266`、`identity.service.ts:1096-1100`），与 `merchant-permissions.ts:56-62` 的能力矩阵存在漂移风险；属实现一致性缺口，不等于已发生越权。
6. `refund/platform-refund.controller.ts:42-58`：`@Query('tenantId')` 直接采用客户端值，未验证其是否属于 `platform.merchants()` 枚举结果；平台角色本身跨租户，但“可见商户集合”约束被绕过（RISK-08）。

---

## 3. RLS / DB 角色 / 敏感数据

### 3.1 迁移与台账一致性（实测）

- `docs/MIGRATION_EXECUTION_LEDGER_V2.md:7-56` 共 48 行（24 UP + 24 DOWN），仅覆盖 `0001_auth_tenant` 至 `0022_bridge_quote_optional`。
- 用脚本逐行解析 48 行并 `sha256sum` 对应文件：**hash mismatches = 0**。
- `infrastructure/db/postgres_migration_ledger_control_v2.sql:665-712` 有同样 48 行种子；比对结果：`control rows: 48`、`control-not-in-ledger: 0`。
- `postgres_migration_ledger_control_v2_baseline_extension.sql:1-40` 声明“24 registered migration IDs”，未扩展 0023+。
- **缺口：0023_payment_event_intake 至 0041_phase14_mfa_recovery_tenant_isolation 未登记进 V2 控制表/台账。** 与 `docs/internal-readiness/phase15/PHASE15_GAP_REGISTER.md:7`（4 项 current/baseline 缺失 + 15 项 FILE_ONLY_CONTROL_ABSENT）、`PHASE15_FINAL_REPORT.md:59,102` 一致。台账文档 `:58` 也自述“not a database query and does not prove Phase B runtime state”。

### 3.2 FORCE RLS / DEFINER / append-only

- `gcos_app` 在 `0001_auth_tenant.sql:14` 创建为 `NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE`。BYPASSRLS 角色仅 `gcos_platform_definer_rls`(0015:49)、`gcos_commercial_v1_definer`(0026:38-39) 等 NOLOGIN DEFINER。
- FORCE RLS 统计：0001(3)、0002/0003/0004/0005(各1)、0006(3)、0011(6)、0013(3)、0014(2)、0018/0019/0020/0021(各1)、0023(10)、0024(11)、0025(2)、0026/0027(各1)、0028(10)、0030(3)、0032(2)、0036(4)、0037(2)、0038/0039(各1)、0041(1)。
- 0030-0041 关键定义：
  - `0030_auth_onboarding_security.sql:76-122` 一次性 token 表仅 digest；`:102-122` MFA secret/recovery code digest；`:127-146` `auth_security_event` + append-only trigger；`:183-193` onboarding 表 FORCE RLS。
  - `0034_phase9_mfa_recovery_request.sql:12-26` 原表无 tenant_id，`:15` 有 `email_token_hash CHAR(64)`。
  - `0041_phase14_mfa_recovery_tenant_isolation.sql:6-47` 回填 tenant_id、NOT NULL、FK、索引、ENABLE+FORCE RLS；`:49-58` 策略含 `app.platform_context='1'`；`:67-82` DEFINER helper `gcos_user_primary_tenant_id`，PUBLIC REVOKE / gcos_app GRANT。
  - `0035_ops_idempotency.sql:11-36`、`0040_phase14_ops_mutation_idempotency.sql:10-18` 幂等表与扩展操作集合；无 DELETE/UPDATE grant。
  - `0036_phase11_provider_foundation.sql:148-166,173-234` webhook append-only + UNIQUE(provider_id, provider_event_id) + 4 张表 FORCE RLS；`:183-204` DEFINER tenant resolver。
  - `0037_phase13_merchant_rbac_settlement.sql:16-99` `merchant_permission_audit` 与 `settlement_application` append-only + FORCE RLS + SELECT/INSERT only；`:57-59` CHECK 禁止 `PAID/COMPLETED` 资金终态。
  - `0038_phase13_reporting_governance.sql:14-63` 平台行需 `app.platform_context='1'`，商户行 tenant_key=`gcos_tenant_id()`。
  - `0039_phase13_w3_template_registry.sql:19-71` 模板 append-only + FORCE RLS。
- `0024_financial_ledger.sql:504-598` 11 张财务表 FORCE RLS；`:1346-1394` 表 owner 转 `gcos_financial_owner`，`REVOKE ALL FROM PUBLIC,gcos_app,gcos_test_app`，函数 by DEFINER。`0025_refund_lifecycle.sql:373-403,1287-1335` 退款表同样处理。
- 敏感数据：未发现源码中硬编码真实密钥；TOTP 密钥来自 `AUTH_MFA_ENCRYPTION_KEY`（`account-security.service.ts:25,272-277`），Webhook secret 来自环境变量（`airwallex.adapter.ts:22-24,129-139`）。Phase 15 报告 `PHASE15_SECURITY_REGRESSION_REPORT.md:39-44` 记录 769 源文件 0 hit；本次未重新执行全量扫描。

---

## 4. 支付 / 退款 / Ledger / 结算一致性

### 4.1 冻结状态机

- PAY-SM `packages/contracts/src/payment-state-machine.ts:436-495`：event id 冲突先于转换、忽略不可信 `event.from`、终态不回退、未知事件全拒绝；`:342-372` 迟到成功隔离到 `needs_review` 且不履约；`:374-433` retrieve 只允许从 `unknown_review` 推进。哈希实测 `b2eb4b06…` 未变。
- 资金状态分离：`OrderSettlementLedgerAdapter.markPaidOnce()`（`financial-ledger/adapters/order-settlement-ledger.adapter.ts:52-209`）在同一事务内完成订单 CAS、entitlement、bridge、financial_event、observation、binding、audit，v1 不写 revenue journal（`financial-ledger-posting.service.ts:133-134`）；`settlement_application` CHECK 禁止资金终态（`0037:57-59`）。
- 退款：`refund/refund.service.ts:91-174` 校验买家归属、订单状态、证据绑定、累计上限与幂等；`financial-ledger-posting.service.ts:148-170` 用 `lockReversalState` 锁定累计状态，不信任调用方 previous 值；`:229-238` 无 Provider 确认时只观察。
- 结算：`settlement/settlement-center.service.ts:299-303` 能力闸门 + `settlement-eligibility.policy.ts:17-38` 七域策略；无 Provider 调用、无资金动作（`:62-67,420-425`）。但客户端可控的 Provider 状态字段可污染闸门（RISK-05）。

### 4.2 隔离验证证据（非生产）

- `docs/internal-readiness/phase15/PHASE15_FINAL_REPORT.md:63-68`：15 个场景 PASS，PRE_COMMIT 硬杀后业务行数一致，默认模式未变。
- `docs/internal-readiness/phase14/PHASE14_SECURITY_COMPLETION_REPORT.md:19-29`：0040/0041 Up→Down→Up、53/53 回填、RLS 负向均 PASS。
- **生产验证：无。真实 Provider 资金事实：无。**

---

## 5. Webhook / Outbox / 幂等

- Provider webhook：HMAC-SHA256 常量时间比较（`providers/adapters/airwallex.adapter.ts:145-153`），但默认 `AIRWALLEX_WEBHOOK_SIGNING_MODE` 未设为 `TIMESTAMP_PLUS_RAW_LOCAL_TEST` 时直接失败（`:133-139`），secret 缺失直接失败（`:129-132`）。真实 Provider 未接。
- 同事务：`providers/adapters/postgres-provider-binding.store.ts:168-210` 在 `withTenant` 单事务内写 `provider_webhook_event` + `ops_outbox_entry`，事件按 `(provider_id, provider_event_id)` 去重（`:183`）。
- Ops 幂等：`ops/persistence/postgres-ops-store.ts:167-205` 用 `INSERT ... ON CONFLICT DO NOTHING` 原子占位 + request_hash 冲突检测；`:208-343` 业务 HEAD + audit + outbox 同一 `PoolClient`/`BEGIN..COMMIT`；`ops/adapters/postgres-outbox-writer.ts:66-85` 只 INSERT，生命周期更新留给 0031 DEFINER worker。
- Payload 不变性：`postgres-ops-store.ts:121-153` 故障注入仅在显式环境变量下写标记文件，不改 SQL/事务。Phase 15 报告 `:67` 记录 PRE_COMMIT 硬杀前后一致。
- 不足：Airwallex 签名校验未检查 timestamp 新鲜度（`airwallex.adapter.ts:140-153`），重放防护目前仅依赖事件 ID UNIQUE（`0036:164-166`）。

---

## 6. 风险清单（按严重度）

### P0

**RISK-01 一次性认证 token 通过 HTTP 响应直接返回给任意请求者**
- 描述：`POST /auth/email-verification/request`、`POST /auth/password-reset/request` 无会话守卫；服务返回 `delivery: { mode: 'LOCAL_DELIVERED', token }`，controller 原样 `ok(result)` 返回 HTTP。攻击者知道任意邮箱即可拿到该邮箱的密码重置 token 并调用 `/auth/password-reset/confirm` 改密，进而取得会话。
- 证据：`account-security.controller.ts:58-74,94-110`（无 SessionGuard）、`account-security.service.ts:97-126,191-216`（返回 token）、`account-security.service.ts:229-252`（重置并撤销会话）、`account-security.service.test.ts:38-55`（测试显式断言 token 值）。
- 影响：一旦该 API 对真实用户可达，即完整账号接管；MFA shadow 模式下不会被强制因子拦截。
- 修复建议：把 token 生成与 HTTP 响应彻底解耦；内部模拟只允许受控测试通道读取，生产必须走真实邮件 Provider 且响应恒定；新 token  issuance 作废旧 token；confirm 时校验 token purpose/email 绑定。
- 授权要求：需创始人授权修改认证交付边界 + 明确“真实邮件 Provider 未接入前禁止暴露公网”的部署约束；本次只读未改。

**RISK-02 MFA 恢复完成未校验请求绑定的 email token**
- 描述：`mfa_recovery_request.email_token_hash` 在申请时写入，但完成恢复时只按 `token_hash + user_id + used_at IS NULL` 消费任意 `email_verification_token`，未与请求行中的 hash 比对。
- 证据：`infrastructure/db/0034_phase9_mfa_recovery_request.sql:15`；`account-security.service.ts:459-467`（写 hash）、`:631-633`（SELECT 未包含 email_token_hash）、`:658-663`（消费任意 token）；全库 grep 仅 4 处 `email_token_hash`（写入、迁移、静态测试），无读取校验。
- 影响：破坏“审批请求 token 与恢复完成 token 同源”的双因素绑定；配合 RISK-01，持有 recovery code 的攻击者可用任意新签发的 email token 完成恢复。
- 修复建议：完成路径 SELECT `email_token_hash` 并 `hashToken(emailToken)` 比对；将该 hash 列为消费条件；补跨请求 token 负向测试。
- 授权要求：需授权修改 Phase 9 冻结恢复语义并回归 OWASP/负向测试；本次未改。

### P1

**RISK-03 MFA 强制角色集合与数据库角色枚举不匹配**
- 证据：`auth/mfa-policy.ts:7-13` 强制 `MERCHANT_ADMIN`、`PLATFORM_FINANCE`、`PLATFORM_POLICY_APPROVER`；但 `infrastructure/db/0001_auth_tenant.sql:51` 仅 `MERCHANT_OWNER/STAFF/FINANCE`，`0007_platform_admin.sql:29-30` 仅 `PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER`，`auth/merchant-permissions.ts:26-30` 同样。
- 影响：即使切到 `enforce`，MERCHANT_STAFF/FINANCE、PLATFORM_SUPPORT/VIEWER 仍不在强制集合；商业授权后仍有角色空档。
- 修复：按真实枚举重定义强制角色，或先新增并迁移角色枚举；同步 `mfa-enforcement.interceptor.test.ts:42-61,111-145`。
- 授权：需授权变更安全策略语义与回归，不得静默扩权。

**RISK-04 高风险操作 step-up 装饰器未挂到任何生产 handler**
- 证据：`auth/mfa-enforcement.interceptor.ts:15-17,100-125` 定义并支持 `@RequireMfaStepUp`；`mfa-policy.ts:15-27` 定义 11 项高风险操作；`grep -rn "RequireMfaStepUp" apps/api/src --include=*.ts` 仅命中定义处与注释，无 controller 使用。
- 影响：`fee_policy_publish`、`large_refund`、`bulk_export`、`legal_hold_release` 等并未要求 MFA step-up，策略列表只是声明。
- 修复：逐项把装饰器挂到对应 handler，并在 shadow/enforce 双模式补测试。
- 授权：需授权高风险操作清单与路由映射，涉及退款/权限/审计语义。

**RISK-05 Provider 账户状态可由商户端请求数据控制，且缺少角色门禁**
- 证据：`providers/merchant-provider-account.controller.ts:11,15-27,47-58` 仅 `SessionGuard`；`providers/provider.dto.ts:44-72` 允许客户端提交 `verificationStatus`、`paymentActivationStatus`、`payoutEligibilityStatus`、`providerStatusSource`、`providerLastVerifiedAt`；`merchant-provider-account.service.ts:91-99` 原样透传；`settlement-center.service.ts:299-303` 用这些字段判定 `capabilityEnabled`；`settlement-eligibility.policy.ts:17-23` 又用 `statusSource==='VERIFIED' && verifiedAt` 判定 Provider 资金已验证。
- 影响：任意商户成员（含 STAFF/FINANCE）可自我声明 Provider 已验证并推动结算申请进入 ELIGIBLE；虽无资金执行，但污染“已验证事实”与审计口径。LIVE 绑定被阻止（`service.ts:117-124`），资金风险暂缓。
- 修复：这些字段改为服务端从 Provider retrieve/平台审批结果派生；controller 加 `MerchantRoleGuard`（建议 OWNER only 或 SETTINGS_MANAGE）；对 `providerStatusSource` 使用枚举校验。
- 授权：需授权 RBAC 扩权与 Provider 事实来源边界。

**RISK-06 平台 onboarding 权限位未登记，相关运营动作无人可执行**
- 证据：`merchant/onboarding.controller.ts:134,154` 要求 `platform:merchant:review`、`platform:provider:status`；`infrastructure/db/0026_commercial_v1_operations.sql:353-380` 与 `0033_phase9_legal_hold_permission.sql:13-42` 的 `gcos_platform_role_permissions()` 均无这两位；`docs/internal-readiness/phase14/PHASE14_GAP_CONSOLIDATION_REPORT.md:101` 已登记为 SEC-01 P1。
- 影响：fail-closed 但功能不可达；商户 onboarding 无法approve、Provider 状态无法由平台设为 enabled，直接阻断真实商业运营。
- 修复：独立 Decision Request 明确授权矩阵变更后，一次性补齐 DB 权限位、controller guard 与负向测试。
- 授权：必须创始人明确授权；不得以“修复可用性”为由静默扩权。

**RISK-07 商业 MFA enforce 与生产持久化 cutover 均未授权**
- 证据：`.env.example:49` shadow；`PHASE15_SECURITY_REGRESSION_REPORT.md:20`；`PHASE15_GAP_REGISTER.md:14-15`；`ops/persistence/ops-persistence-mode.ts:16-22` 默认 memory。
- 影响：当前生产级保护未打开；任何“PASS”结论不能推导为商业发布就绪。
- 修复：按授权流程先完成 RISK-03/04，再在 preproduction/production 切 enforce，并完成 PG cutover 验证。
- 授权：需新授权，且不得非原子双写。

### P2

**RISK-08 平台退款列表 tenantId 未与可见商户集合校验** — 证据 `refund/platform-refund.controller.ts:42-58`：客户端 `tenantId` 直接进入 `refunds.listForTenant(id)`，绕过 `platform.merchants()` 枚举。影响：拥有 `platform:refund:read` 的 VIEWER/SUPPORT 可读取任意租户退款列表（权限门仍生效）。修复：显式校验 `tenantIds.includes(tenantId)` 否则 403，并补跨租户负向测试。授权：需确认平台跨租户可见性政策。

**RISK-09 V2 迁移控制表仅覆盖 0001-0022** — 证据 `docs/MIGRATION_EXECUTION_LEDGER_V2.md:7-58` 48 行、`postgres_migration_ledger_control_v2.sql:665-712` 48 行、`PHASE15_GAP_REGISTER.md:7`。影响：0023-0041 无权威 hash/执行状态登记，无法从控制表证明生产已应用。修复：按 DR-MLR 受控流程补齐并复核 19 项差异。授权：需创始人授权写控制表。

**RISK-10 一次性 token 生命周期未完全收敛** — 证据 `account-security.service.ts:99-109,193-202`（同一用户可有多张有效 token）、`:130-159`（verifyEmail 不校验 token.email 与当前用户 email 一致）。影响：旧 token 在重新申请后仍有效，邮箱变更场景下验证归属可能错配。修复：issuance 时作废旧 token，confirm 时校验 email 绑定。授权：认证语义变更需评审。

**RISK-11 Webhook 签名无时间戳新鲜度** — 证据 `airwallex.adapter.ts:140-153`（只校验格式与 HMAC，不校验 `x-timestamp` 与当前时间差）、`0036:164-166`（仅事件 ID 去重）。影响：已签名 payload 可长期重放，虽被事件 ID 去重吸收，但缺少纵深防御。修复：加入时间窗与 nonce 校验。授权：真实 Provider 接入前完成。

**RISK-12 RBAC 实现双轨易漂移** — 证据 `merchant-role.guard.ts:50-124` 与 `fulfillment.service.ts:260-266`、`identity.service.ts:1096-1100`。影响：新增能力若漏挂 guard 且服务未硬编码，会形成越权面。修复：统一走 `MerchantRoleGuard` 或集中策略模块，静态测试强制检查 controller guard 覆盖。授权：内部工程治理，可低风险推进。

### P3

**RISK-13 会话 refresh rotation 列存在但未实现** — 证据 `0030_auth_onboarding_security.sql:64-71` 新增 `refresh_token_hash/replaced_by`，`auth.service.ts:16,222-229` 只签发 7 天绝对 session，无 rotate 路径。影响：无 sliding session，泄露 token 最长可用 7 天。修复：实现 rotation 或将列标注为未启用。授权：认证设计决策。

**RISK-14 任务书冻结哈希表述误差** — 证据见 §0 命令输出。影响：审计引用若照抄任务书会误判冻结文件。修复：所有报告统一 `ae4ce7cd…=session.guard`、`b2eb4b06…=PAY-SM`。授权：文档勘误即可。

---

## 7. 验证状态矩阵

| 项目 | 源码完成 | 隔离运行验证 | 生产验证 | 商业运营完成 |
| --- | --- | --- | --- | --- |
| 认证/会话/scrypt/CSRF/限流 | 是 | Phase 15 虚构账号 5/5 PASS（`PHASE15_FINAL_REPORT.md:34-38`） | 否 | 否 |
| 邮箱验证/密码重置 | 是（`account-security.service.ts`） | mock pool 单测 7 项（`account-security.service.test.ts`） | 否；且交付路径有 P0 | 否；真实邮件未接 |
| MFA enrollment/recovery | 是 | Phase 7 门控 PG16 + Phase 14 XT 负向 | 否 | 否；enforce shadow |
| RBAC/租户隔离 | 大部分是（见 §2.2 例外） | Phase 15 跨租户负向 `ticket_leaked:false`（`PHASE15_SECURITY_REGRESSION_REPORT.md:18`） | 否 | 否 |
| RLS/DEFINER/append-only | 是（SQL 定义完整） | Phase 14 0040/0041 Up→Down→Up PASS | 否；控制表缺 0023-0041 | 否 |
| 支付/退款/Ledger/结算 | 是；v1 observation-only | Phase 15 15 场景 PASS，冻结哈希 3/3 | 否 | 否；真实 Provider 未接 |
| Webhook/Outbox/幂等 | 是 | Phase 15 PRE_COMMIT/POST_COMMIT 故障注入证据 | 否 | 否；NOOP sink |
| 发布结论 | — | — | — | **`NOT_READY`** |

---

## 8. 审计覆盖与限制

- 本次逐行读取并核对 **68 个文件**：`apps/api/src/auth/` 全部 28 个文件、`apps/api/src/` 其他关键 controller/service/guard/config 约 25 个、`infrastructure/db/` 迁移与控制 SQL 9 个、`docs/internal-readiness/phase14/phase15` 报告 4 个、PRD/合约与台账 2 个。
- 另用 `grep`/`sha256sum`/脚本交叉核查 40+ 文件（全部 SQL 的 FORCE RLS/DEFINER 分布、全部 controller 的 guard 使用、台账 48 行 hash、控制表 48 行种子、冻结哈希）。
- **限制**：未连接生产或隔离数据库；未重跑全量 1,308 测试；未执行真实邮件/Provider/KYC；未验证部署环境变量实际值（仅核验 `.env.example` 与既有报告）。所有“隔离运行验证”结论均引用既有阶段证据，非本次独立复现。
- 本报告本身写入 `docs/internal-readiness/phase16/P16_SECURITY_DB_AUDIT.md`；除此之外未改动任何文件。
