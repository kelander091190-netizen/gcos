# DATABASE_EVIDENCE — GCOS-UNIFIED-INTERNAL-CAPABILITY-CLOSURE-001 第一阶段数据库行号级实证

- 角色: db-lead（A 组，本文件唯一所有权）
- 阶段: 第一阶段，只读源码实证；生成时间 2026-12-15
- 权威源: `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`（唯一来源，未用 GitHub 副本覆盖）
- 性质: **只读**。未改任何源码/Migration/DB/配置；未执行任何 Migration Up/Down；未连生产/真实 Provider/真实资金/真实身份资料。
- 判定口径:
  - **FILE_CREATION_ONLY ≠ PASS**；源码有 migration 文件 ≠ 隔离库已执行验证 ≠ 权威账本已注册 ≠ 生产已执行。四者严格区分。
  - **InMemory ≠ PG 持久化**。默认运行路径凡 `memory` 模式，一律标注"InMemory 默认"，不得写成 PG 落地。
  - SKIP 不计 PASS；Mock/Sandbox/INTERNAL_SIMULATION 不计真实商业能力。
  - `COMMERCIAL_RELEASE=NOT_READY` 保持不变。
- 输入: `PARTIAL_56_CLASSIFICATION.md`（56 项）、`UNIFIED_136_BASELINE.md`（8 项 IMPLEMENTED_NOT_VERIFIED）、`PHASE37_PRODUCT_ACCEPTANCE_MATRIX.md`。
- 覆盖: **56 PARTIAL + 8 IMPLEMENTED_NOT_VERIFIED = 64 唯一 PRD ID**，逐项行号级实证；无重复、无遗漏。
- 行号来源: 本次实读源码（`unified-persistence-mode.ts`、`postgres-unified.repository.ts`、`usage-metering.ts`、`unified.module.ts`、`ops-persistence-mode.ts`、`outbox-mode.ts`、`ops.module.ts`、`merchant-team.service.ts`、`file.service.ts`、`product.service.ts`、`subscription.ts` 及 migration `0001/0003/0004/0023/0024/0028/0030/0031/0032/0044/0046/0047/0050/0052/0053`）；证据日志 `docs/internal-readiness/phase36-37/A_DATABASE/evidence/02_PG16_ISOLATED_VERIFY.log`。

---

## 1. 迁移注册/执行状态表（严格区分四种状态）

> 状态定义：
> - **FILE_CREATION_ONLY**：仓库有 `.sql` 文件，未注册权威账本，未在生产执行。
> - **隔离 PG16 scratch DB**：`02_PG16_ISOLATED_VERIFY.log` 中 `UP ok`，仅在隔离验证库应用，不等于生产。
> - **权威账本 V2**：Phase B 未授权，本次不注册、不伪造 APPLIED；seed 仅覆盖 0001–0022。
> - **生产执行/切默认**: 未授权，本次不执行、不 cutover。

| Migration | 对象 | 文件存在 | 隔离 PG16 scratch DB | 权威账本 V2 | 生产执行 | 证据 |
|---|---|---|---|---|---|---|
| 0043_phase20_core_persistence_and_buyer_commerce.sql | merchant_entity_binding 等 | 是 | `UP ok`（log:64） | 未注册 | 未执行/未授权 | log:64, :77, :163 |
| 0044_subscription_usage_and_incident.sql | merchant_subscription / event / usage_event / ops_incident | 是 | `UP ok`（log:65） | 未注册 | 未执行/未授权 | log:65, :77 |
| 0046_phase31_merchant_invitation.sql | merchant_invitation / event | 是 | `UP ok`（log:66） | 未注册 | 未执行/未授权 | log:66, :77 |
| 0052_phase33_fee_rules.sql | fee_snapshot（平台双 GUC） | 是（FILE_CREATION_ONLY，`0052...sql:14` 注明双 GUC） | `UP ok`（log:73） | **未注册/未授权** | 未执行/未授权 | log:73 |
| 0053_phase33_subscription_lifecycle.sql | 订阅 8 状态/14 事件 + 续费幂等列 | 是（`:4` `FILE CREATION ONLY — NOT EXECUTED — NO PRODUCTION CONNECTION`） | `UP ok`（log:74） | **未注册/未授权** | 未执行/未授权 | `0053...sql:4,30`, log:74 |
| 0054_phase36_webhook_audit.sql | provider_webhook_audit（append-only） | 是 | `UP ok`（log:75） | **未注册/未授权** | 未执行/未授权 | log:75 |
| 0055_phase36_account_lifecycle_dual_guc.sql | account_lifecycle 双 GUC 收敛 | 是 | `UP ok`（log:76） | **未注册/未授权** | 未执行/未授权 | log:76 |

> 隔离链整体结果：`APPLY ALL migrations 0001..0055`（log:18）、`migration count = 57`（log:19）、`all 57 migrations applied, 0 failures`（log:77）、`SUMMARY: PASS=61 FAIL=0 MIGRATIONS_APPLIED=57 MIG_FAIL=0`（log:163）。**该 PASS 只代表隔离 scratch DB，不代表账本注册或生产。**

---

## 2. RLS / 双 GUC / 跨租户负向实证（§6.2）

| 对象 | ENABLE/FORCE RLS | 策略/GUC | 跨租户负向 | 来源 |
|---|---|---|---|---|
| merchant_subscription / event / usage_event | ENABLE + FORCE（`0044:107-112`） | `tenant_id = NULLIF(current_setting('app.tenant_id',true),'')::CHARACTER(26)`（`0044:115/121/126`） | 隔离验证通过（租户分支） | `0044_subscription_usage_and_incident.sql` |
| merchant_invitation / event | ENABLE（`0046:110/117`） | `merchant_invitation_tenant_isolation`（`0046:113`）/ event（`:120`）使用 `public.gcos_tenant_id()` | 租户隔离策略存在；本轮未重跑负向 | `0046_phase31_merchant_invitation.sql` |
| membership / tenant / merchant_profile | ENABLE（`0001:95-99`） | `membership_isolation`（`0001:111`）/ `tenant_isolation`（`:104`） | 团队角色写路径走 tenant-scoped membership | `0001_auth_tenant.sql` |
| file_object | ENABLE + FORCE（`0003:34-35`） | `file_object_isolation`（`0003:40-42`） | WITH CHECK 绑定 app.tenant_id | `0003_file_object.sql` |
| product | ENABLE + FORCE（`0004:57-58`） | `product_isolation`（`0004:63`） | 复合 FK `(cover_file_id|digital_file_id, tenant_id)`（`:51/:53`） | `0004_product.sql` |
| account_lifecycle / audit | ENABLE + FORCE（`0032:156-157/169-170`） | `account_lifecycle_tenant_isolation`（`0032:159`）；0055 收敛为双 GUC | 0055 单缺 GUC fail-closed、双 GUC 可见/可写、legacy context 0 行（隔离验证） | `0032...sql`, `0055...sql` |
| fee_snapshot | ENABLE + FORCE（`0052:90-91`） | 平台双 GUC `app.platform_ops_scope='1'` + 非空 `app.platform_actor_id`（`0052:93-106`） | 平台 intent 例外，非租户行；未注册账本 | `0052_phase33_fee_rules.sql` |
| product_category_policy | 无 ENABLE/FORCE（仅 REVOKE/GRANT，`0030:240/250`） | 平台读策略表，非租户 RLS | D10 确认无 FK 依赖（只读支持） | `0030_auth_onboarding_security.sql:220` |
| ops_outbox_entry | **无 RLS**（platform-intent exception，已批准） | dedupe_key UNIQUE（`:23`）、SECURITY DEFINER claim/mark（`:57/:98`）、gcos_app 仅 SELECT/INSERT（`:48-49`） | 明确"非租户 RLS 隔离，受限平台内部队列例外" | `0031_ops_outbox_persistence.sql` |
| provider_webhook_audit | ENABLE + FORCE | 租户分支 + 平台双 GUC fail-closed；append-only，无 UNIQUE | 重放 2 审计行 / 业务 1 行（隔离验证） | `0054...sql`, log §4 |

> 非 FORCE RLS 例外：product_category_policy（平台读）、ops_outbox_entry（平台队列例外）、app_session（按 digest 定位，无 RLS）。buyer_identity_link 类非 FORCE 例外在架构组证据覆盖，本文件不重复主张。

---

## 3. 56 PARTIAL 逐项行号级实证

> 每项格式：① PRD ID ② Entity/表/字段+源码:行号 ③ Repository 方法+路径:行号 ④ Migration 编号与执行状态 ⑤ RLS/双GUC ⑥ 测试证据/原始结果 ⑦ 缺口 ⑧ A/B/C 依据 ⑨ 闭合方案+验收条件

### ADM-002 商户与账户管理 — B
- ① ADM-002 ② `merchant_profile`/`app_user`（`0001_auth_tenant.sql:24/54`）；平台读面 `apps/api/src/platform/platform.controller.ts:21` `@Get('merchants')`(:71)、`merchantDetail`(:78)、`merchants/:id/status`(:88)。
- ③ `PlatformService.merchants/merchantDetail`（platform.controller.ts:74/84 注入 `platform`）。④ `0001`（账本 seed 0001–0022 注册）；隔离 scratch 全链 UP ok。⑤ tenant/merchant_profile ENABLE RLS（`0001:95/99`）。⑥ PHASE20_TRACEABILITY + 单测回归（SECURITY_EVIDENCE §1 引用）。⑦ KYB 资料桥接不完整；平台读面未逐端点浏览器实测。⑧ B：内部缺口，冻结边界内可补。⑨ 补全 KYB 桥接 Repository + 隔离 PG 负向；验收=平台商户列表/状态变更端到端 PASS。

### ADM-003 国家与费率政策台 — B
- ① ADM-003 ② `product_category_policy`（`0030_auth_onboarding_security.sql:220`，无 FK 依赖，D10 只读确认）；`platform.controller.ts:32 @Get('category-policies')`、`:39 :code`、`:46 @Post`。
- ③ `PlatformAuditQueryService`（platform.controller.ts:6 注入）+ category policy service。④ `0030`（FILE_CREATION_ONLY，隔离全链 UP ok，账本未注册、未生产）。⑤ `product_category_policy` 无 FORCE RLS，平台读表（`:240 REVOKE/:250 GRANT`）。⑥ PHASE20_TRACEABILITY；SOURCE_PATH_CHECK=BASENAME_MATCH。⑦ capability registry 缺失；国家政策台未产品级实测。⑧ B：内部缺口。⑨ 补 capability registry 表 + 隔离验证；验收=政策台 CRUD 端到端 PASS。

### ADM-005 运营看板和风险队列 — B
- ① ADM-005 ② 平台 dashboard（platform.controller.ts:61 `@Get('dashboard')`）；ops 读面 `ops_dispute`/`ops_ticket`（`0032:16/49`）。
- ③ `OpsReadStore`/`PostgresOpsReadStore`（`apps/api/src/ops/ops.module.ts:100-103`）。④ `0032`（FILE_CREATION_ONLY，隔离 UP ok，账本未注册）。⑤ ops 表按平台 scope，非租户 RLS。⑥ PHASE20_TRACEABILITY。⑦ 独立风险规则/评分缺失。⑧ B：内部缺口。⑨ 补风险评分领域 + Repository；验收=看板/队列读 PASS。

### ADM-006 功能开关与紧急关闭 — B
- ① ADM-006 ② `platform_feature_flag`/`_scope`/`_event`（`0050_phase32_feature_flag.sql:76/115/143`），UNIQUE(key,version)(`:97`)、UNIQUE(id,version)(`:98`)、scope dedupe(`:131`)。
- ③ `FeatureFlagService`/`FeatureFlagGate`（`ops.module.ts:161-162`）；`OPS_FEATURE_FLAG_REPOSITORY` 默认 InMemory，`postgres` 模式绑定 `PostgresFeatureFlagRepository`（`:165-174`）。④ `0050`（FILE_CREATION_ONLY，隔离 UP ok，账本未注册）。⑤ ENABLE RLS + scope 策略（`0050:177/180/190/193/209/212`）。⑦ 无统一开关中心 UI；默认 InMemory。⑧ B。⑨ 统一开关中心接线 + 授权 cutover；验收=隔离 PG 模式开关生效 + 默认 memory 不回归。

### AN-001 业务事件分析 — B
- ① AN-001 ② 分析读面 `/dashboard/reports`、`/platform/reports`；事件源 `financial_event`/`audit_log`（`0024:271`、`0028:253`）。
- ③ `PlatformAuditQueryService`（platform.controller.ts:6）。④ `0024`/`0028`（FILE_CREATION_ONLY，隔离 UP ok）。⑤ 审计表平台/租户策略分离（`0024:506-597`）。⑦ 事件分析聚合未产品级实测。⑧ B。⑨ 补聚合查询 Repository + 隔离验证；验收=报表聚合 PASS。

### AN-002 商户经营报表 — B
- ① AN-002 ② `settlement_report_batch`（`0024:446`）、`financial_observation`（`:368`）。③ 财务报表 service（financial-ledger）。④ `0024`（FILE_CREATION_ONLY）。⑤ RLS 见 `0024:506-597`。⑦ 经营报表维度不完整。⑧ B。⑨ 补报表维度查询；验收=报表端到端 PASS。

### AN-003 平台运营报表 — B
- ① AN-003 ② `ops_audit_entry`（`0032:89`）、`platform_audit_log`（`0028`，`identity_access_audit:253`）。③ `PlatformAuditQueryService`。④ `0032`/`0028`（FILE_CREATION_ONLY）。⑤ 平台审计表非租户 RLS。⑦ 运营报表未产品级验证。⑧ B。⑨ 补运营报表聚合；验收=PASS。

### AUTH-001 邮箱注册与唯一身份 — B
- ① AUTH-001 ② `app_user`（`0001_auth_tenant.sql:24`）；`POST /auth/register`。
- ③ `AuthService`（auth.service.ts，注册/查重）。④ `0001`（账本 seed 注册）；`0030` email_verification_token（`0030:76`，FILE_CREATION_ONLY）。⑤ app_user tenant-scoped；email token 引用 app_user（FK `:78`）。⑥ SOURCE_PATH_CHECK=PATH_EXISTS 1/1。⑦ 邮箱验证/滥用防护未落地，非完整账户闭环。⑧ B。⑨ 补验证令牌消费 + 滥用防护 Repository；验收=注册闭环端到端 PASS。

### AUTH-002 邮箱验证与滥用防护 — B?（待六组实证收敛）
- ① AUTH-002 ② `email_verification_token`（`0030:76`）。③ account-security.service.ts（源码引用，未逐行复核本轮）。④ `0030`（FILE_CREATION_ONLY，账本未注册）。⑤ token 表 FK app_user；无 FORCE RLS。⑥ SOURCE_PATH_CHECK=PATH_EXISTS 1/1；D1–D13 安全回归见 SECURITY_EVIDENCE。⑦ 证据不足，未确认滥用防护闭合。⑧ B?：待 API/SEC 组实证后收敛。⑨ 补齐 token 过期/重发/限流实证；验收=滥用负向 PASS。

### AUTH-004 多因素认证 — B?（待 SEC 组收敛）
- ① AUTH-004 ② `mfa_enrollment`（`0030:102`, UNIQUE user_id）、`mfa_recovery_code`（`:114`, FK enrollment CASCADE）。③ mfa-policy.ts / mfa-enforcement.interceptor.ts（源码引用）。④ `0030`（FILE_CREATION_ONLY）。⑤ 用户级 FK 隔离；无 FORCE RLS。⑥ `mfa-real-flow.runtime.integration.test.ts` 7/7 PASS @隔离 PG16 `gcos_phase7_mfa_pg16_rt_001`（SECURITY_EVIDENCE §1）；但 enforce 未授权 → shadow。⑦ MFA enforce 未授权，生产不开。⑧ B?：源码+隔离通过，缺授权 → C 部分。⑨ 授权后开 enforce；验收=生产同构负向 PASS。

### AUTH-005 密码重置与账户恢复 — B?
- ① AUTH-005 ② `password_reset_token`（`0030:88`, FK app_user）。③ account-security.service.ts。④ `0030`（FILE_CREATION_ONLY）。⑤ FK 隔离。⑥ SOURCE_PATH_CHECK=PATH_EXISTS 1/1。⑦ 恢复闭环未产品级实证。⑧ B?。⑨ 补 token 消费 + 单测；验收=端到端 PASS。

### AUTH-006 账户资料与联系方式变更 — B
- ① AUTH-006 ② `merchant_profile`（`0001:54`）、`app_user`。③ merchant.controller.ts（BASENAME_MATCH）。④ `0001`（账本 seed 注册）。⑤ ENABLE RLS（`0001:99`）。⑦ 登录邮箱/密码修改未开放（历史 F-14）。⑧ B。⑨ 补受控变更端点；验收=变更审计 PASS。

### AUTH-007 账号限制与申诉 — B
- ① AUTH-007 ② `ops_dispute`（`0032:16`）。③ platform-ops.controller.ts（BASENAME_MATCH）。④ `0032`（FILE_CREATION_ONLY）。⑤ 平台 scope 非租户 RLS。⑦ 账户级限制/申诉闭环不完整。⑧ B。⑨ 补限制状态机 + Repository；验收=PASS。

### AUTH-008 数据导出与账户关闭 — B?
- ① AUTH-008 ② `account_lifecycle`/`account_lifecycle_audit`（`0032:104/121`）。③ account-lifecycle 编排（源码引用）。④ `0032`（FILE_CREATION_ONLY）；`0055` 双 GUC（未注册）。⑤ ENABLE+FORCE RLS（`0032:156-157/169-170`）。⑦ requester 授权/闭环未实证。⑧ B?。⑨ 补导出/删除编排实证；验收=隔离 PG 双 GUC PASS。

### BUY-010 本地化显示 — B
- ① BUY-010 ② 官网本地化 + 买家交易链；`pricing_currency`（`apps/api/src/product/product.dto.ts:124`）。
- ③ product.service.ts 定价映射。④ `0004_product.sql`（FILE_CREATION_ONLY，隔离 UP ok）。⑤ product FORCE RLS（`0004:57-58`）。⑦ 买家交易链本地化不完整；FX 未实现（见 GEO-006）。⑧ B。⑨ 补买家链 locale 显示；验收=本地化 E2E PASS。

### CAT-004 数字商品文件关联 — B?→DB 侧闭合
- ① CAT-004 ② `product.cover_file_id/digital_file_id`（`0004_product.sql:34-35`），复合 FK `(cover_file_id,tenant_id)->file_object(id,tenant_id)`(`:51`),`(digital_file_id,tenant_id)`(`:53`)；`file_object.status/scan_status/purpose`（`0003_file_object.sql:19/26/28`）。
- ③ `FileService.assertAttachable`（`apps/api/src/files/file.service.ts:400-403`，查 status/scan_status/purpose）；`ProductService.create`(:120/:122)、`update`(:174/:176)、purchase 前检查(:241/:248) 调用 assertAttachable；写入 `cover_file_id/digital_file_id`(:138/:144/:195)。
- ④ `0003`/`0004`（FILE_CREATION_ONLY，隔离全链 UP ok，账本未注册、未生产）。⑤ product/file_object ENABLE+FORCE RLS（`0004:57-58`、`0003:34-35`），策略 `product_isolation:63`/`file_object_isolation:40-42`。⑥ 单测 file.service/product.service（31_final_unit_regression.log）。⑦ DB 侧授权校验 FK + RLS 已就位；缺口为深层业务语义/产品级实测。⑧ B?→DB 侧可闭合为 B：复合 FK + FORCE RLS + assertAttachable 已构成 DB 侧完整链。⑨ 补 purchase 端到端负向（越权 attach 被拒）；验收=非法 file_id 关联被 FK/RLS 拒绝。

### CAT-005 委托服务需求表单 — B
- ① CAT-005 ② `product`（`0004_product.sql`），表单元数据在 product 字段。③ `ProductService`（product.service.ts）。④ `0004`（FILE_CREATION_ONLY）。⑤ FORCE RLS（`0004:57-58`）。⑦ 完整委托表单体验有限。⑧ B。⑨ 补元数据 DTO + Repository；验收=表单端到端 PASS。

### FEE-006 退款、取消与费用冲回 — C（DB 侧状态投影已就位，真实资金受阻断）
- ① FEE-006 ② `financial_reversal_state`/`journal`/`journal_line`（`0024:406/324/345`）、`fee_snapshot`（`0052:39`，未注册）。③ 财务 ledger service。④ `0024`（FILE_CREATION_ONLY）；`0052`（未授权/未注册）。⑤ journal 等 RLS（`0024:506-597`）；fee_snapshot 平台双 GUC（`0052:93-106`）。⑦ 真实资金冲回受 Provider 阻断。⑧ C：内部仅能做状态投影，真实资金需授权。⑨ 状态投影可内部闭合（B 部分）；真实退款=授权后接 Provider。验收=隔离冲回投影 PASS，生产 NOT_READY。

### FILE-006 容量与滥用保护 — B（DB 约束已就位）
- ① FILE-006 ② `file_object.size_bytes`（`0003_file_object.sql:22-23` CHECK `>0 AND <=52428800`）、`status`(`:26` pending/available/failed)、`scan_status`(`:28` pending/clean/skipped)、purpose(`:19`)。
- ③ `FileService`（`file.service.ts:107 INSERT`、`177-178 actualSize 校验`、`:213/:302 UPDATE`、`:400 assertAttachable`）。④ `0003`（FILE_CREATION_ONLY，隔离全链 UP ok，账本未注册）。⑤ ENABLE+FORCE RLS（`0003:34-35`），`file_object_isolation:40-42`。⑥ file.service.test.ts（单测回归 PASS）。⑦ 容量/滥用保护 DB CHECK 已就位；缺口为产品级滥用策略（配额/速率）。⑧ B：DB 侧容量约束闭合，滥用策略可内部补。⑨ 补租户级配额 Repository + 负向；验收=超 50MB/非法 scan_status 被拒 + 隔离 RLS PASS。

### FIN-003 三方对账 — B?
- ① FIN-003 ② `reconciliation_case`（`0024:458`）、`financial_observation`（`:368`）；`reconciliation.service.ts`/`financial-observation.controller.ts`（源码引用，BASENAME_MATCH）。
- ③ reconciliation.service.ts。④ `0024`（FILE_CREATION_ONLY，隔离 UP ok）。⑤ RLS（`0024:506-597`）。⑥ 23_db_verify_independent.log（qa 组证据）。⑦ 对账自动匹配未产品级实测。⑧ B?。⑨ 补三方匹配 Repository；验收=隔离对账 PASS。

### FIN-004 财务审批与职责分离 — B
- ① FIN-004 ② `financial_operation`（`0024:385`）、`financial_audit_log`（`:481`）。③ 财务 ledger service（平台权限）。④ `0024`（FILE_CREATION_ONLY）。⑤ RLS + 审计表。⑦ 完整审批流未验证。⑧ B。⑨ 补审批状态机 + 职责分离断言；验收=越权审批被拒 PASS。

### FIN-006 差异工单与升级 — B?
- ① FIN-006 ② `reconciliation_case`（`0024:458`）、`ledger_recovery_task`（`:427`）。③ 财务 ledger service。④ `0024`（FILE_CREATION_ONLY）。⑤ RLS。⑦ 独立升级流程未运营化。⑧ B?。⑨ 补升级流转；验收=PASS。

### FIN-005 财务导出与期间锁定 — B
- ① FIN-005 ② `financial_account`（`0024:155`）、`journal`（`:324`）、`settlement_report_batch`（`:446`）；无独立导出 API。
- ③ 财务 ledger（无导出 Repository）。④ `0024`（FILE_CREATION_ONLY）。⑤ RLS。⑥ 历史无测试证据，按未执行/未验证处理。⑦ 财务导出与期间锁定未实现（矩阵基线 NOT_IMPLEMENTED→FIX PARTIAL）。⑧ B。⑨ 补导出 + period_lock 字段/Repository + 隔离验证；验收=锁定期间不可改写 PASS。

### GEO-006 语言、币种与时间本地化 — B（DB 币种字段就位，FX 未实现）
- ① GEO-006 ② `pricing_currency`（`product.dto.ts:124`）、`fee_snapshot.currency`（`0052:74` 索引、`:84` 字段注释）。
- ③ product.service 定价映射。④ `0004`/`0052`（FILE_CREATION_ONLY；0052 未注册账本）。⑤ fee_snapshot 平台双 GUC（`0052:90-106`）。⑦ FX 换算未实现（矩阵明确"FX 未实现"）；语言/币种部分实现。⑧ B（DB 币种字段就位）；FX 若需真实汇率属外部依赖 → C 部分。⑨ 补 locale/currency 显示 + 明确 FX=NOT_IMPLEMENTED；验收=多币种显示 PASS，FX 不冒充。

### NOT-002 通知队列与送达日志 — B?（PG outbox 已就位，默认 memory）
- ① NOT-002 ② `ops_outbox_entry`（`0031:21`, dedupe_key UNIQUE `:23`）、`ops_notification`（`0032:75`）。
- ③ `NotificationCenterService`（`ops.notification.ts:44`，`enqueue:74`、`enqueueAsync:109`）、`PostgresOutboxWriter`（`:4`）；`OPS_OUTBOX_REPOSITORY` 默认 InMemory（`ops.module.ts:91`）。
- ④ `0031`/`0032`（FILE_CREATION_ONLY，隔离全链 UP ok，账本未注册）。⑤ ops_outbox_entry **无 RLS**（platform-intent exception，`:48-49` REVOKE/GRANT + SECURITY DEFINER `:57/:98`）；ops_notification 平台 scope。⑥ 31_final_unit_regression.log。⑦ 内存 outbox 重启丢失（历史 F-06）；PG 模式需 `OPS_OUTBOX_MODE=shadow|postgres`（`outbox-mode.ts:12-18`），默认 memory。⑧ B?→B：durable 表 + writer 已在，缺口为默认切换（需授权）与产品级实证。⑨ 授权后 shadow→postgres；验收=重启后 outbox 可读 + 无重复投递 PASS。

### NOT-003 通知任务与偏好持久化（IMPLEMENTED_NOT_VERIFIED，见 §4）

### ONB-001 商户资料表单 — B?
- ① ONB-001 ② `merchant_onboarding`/`_event`（`0030:151/166`），ENABLE RLS（`:183/185`）、策略（`:188/191`）。
- ③ merchant-operations.service.ts（源码引用，BASENAME_MATCH）。④ `0030`（FILE_CREATION_ONLY）。⑤ 租户策略（`:188`）。⑦ KYB/市场资格 INTERNAL_SIMULATION。⑧ B?。⑨ 补 onboarding 表单持久化实证；验收=端到端 PASS。

### ONB-002 平台审核工作流 — B?
- ① ONB-002 ② `merchant_onboarding`（`0030:151`）、审核状态。③ platform-operations.service.ts。④ `0030`（FILE_CREATION_ONLY）。⑤ RLS（`:188`）。⑦ KYB 内部模拟。⑧ B?。⑨ 补审核流转 Repository；验收=PASS。

### ONB-004 商品类别准入 — A（源码完整，缺产品级验证）
- ① ONB-004 ② `product_category_policy`（`0030:220`，D10 只读确认无 FK 依赖、执行顺序最小）。③ platform.controller.ts category-policies（`:32/:39/:46`）。④ `0030`（FILE_CREATION_ONLY）。⑤ 平台读表，无 FORCE RLS（`:240/:250`）。⑦ 缺产品级 E2E；D10 夹具依赖曾缺失（qa 组修 `gcos_buyer_rt_006`）。⑧ A：源码完整，仅缺验证证据。⑨ 补产品级 E2E + 最小 schema preflight（D10 SQL 片段见 08 报告）；验收=buyer checkout 无 42P01 PASS。

### ONB-005 复审与申诉 — B?
- ① ONB-005 ② `merchant_onboarding_event`（`0030:166`）。③ identity-lifecycle.controller.ts。④ `0030`（FILE_CREATION_ONLY）。⑤ RLS（`:191`）。⑦ 申诉闭环未实证。⑧ B?。⑨ 补申诉流转；验收=PASS。

### OPS-001 应用与基础设施监控 — B?
- ① OPS-001 ② `health.controller.ts:7 @Controller('health')`、`:11 live`、`:17 ready`。③ HealthService（health.service.ts，BASENAME_MATCH）。④ 无专用 migration（内存/探针）。⑤ 无租户表。⑥ PHASE20_TRACEABILITY。⑦ ready 探针假阳性（矩阵明确）。⑧ B?（探针属 API/QA，DB 无缺口）。⑨ 修 ready 探针真实性；验收=依赖失败时 ready=false。

### OPS-002 关键业务告警 — B?
- ① OPS-002 ② `alert_outbox`（`0023:216`，ENABLE+FORCE `0023:354-357`）、`ops_incident`（`0044:78`）。
- ③ 健康/告警 service。④ `0023`/`0044`（FILE_CREATION_ONLY；0044 未注册）。⑤ alert_outbox RLS（`0023:354-357`）；ops_incident 平台表。⑦ 告警触发链未产品级验证。⑧ B?。⑨ 补告警→outbox 持久化；验收=隔离告警 PASS。

### OPS-006 容量与成本管理 — B
- ① OPS-006 ② `ops_platform_setting`（`0050:244`，ENABLE RLS `:264`）、`platform_feature_flag`（`:76`）；无容量成本专用表。
- ③ ops 配置 service。④ `0050`（FILE_CREATION_ONLY，隔离 UP ok）。⑤ scope 策略（`:267`）。⑥ 历史无测试证据（矩阵基线 NOT_IMPLEMENTED→FIX PARTIAL）。⑦ 容量成本未实现。⑧ B。⑨ 补容量/成本表 + Repository + 隔离验证；验收=容量配置读写 PASS。

### ORD-005 委托履约阶段 — B?
- ① ORD-005 ② `order_fulfillment_bridge`（`0021_...sql`，复合 FK order_triple/quote/anchor/attempt）；fulfillment.controller.ts（BASENAME_MATCH）。
- ③ fulfillment service。④ `0021`/`0022`（FILE_CREATION_ONLY，隔离全链 UP ok）。⑤ 桥表按订单租户。⑥ 23_db_verify_independent.log。⑦ 完整里程碑 P0.5 降级，运行态未验证。⑧ B?。⑨ 补履约阶段持久化实证；验收=隔离里程碑 PASS。

### ORD-009 退款申请与售后入口 — B?（真实退款受 Provider 阻断）
- ① ORD-009 ② refund 状态投影表（`payment_state` `0023:104`、`financial_reversal_state` `0024:406`）；refund-buyer.controller.ts。
- ③ refund service。④ `0023`/`0024`（FILE_CREATION_ONLY）。⑤ RLS（`0023:308-371`）。⑦ 真实退款受 Provider 阻断。⑧ B?（入口可内部）/ C（真实资金）。⑨ 内部入口闭合；验收=状态投影 PASS，真实退款 NOT_READY。

### ORD-010 订单沟通与争议 — B?
- ① ORD-010 ② `ops_dispute`/`ops_ticket_reply`（`0032:16/64`）。③ ops service。④ `0032`（FILE_CREATION_ONLY）。⑤ 平台 scope。⑦ 运行态与订单级消息关联未完全验证。⑧ B?。⑨ 补订单-争议绑定；验收=PASS。

### PAY-003 商户支付资格闸门 — B
- ① PAY-003 ② `deployment-environment.ts`（环境判定，源码引用 BASENAME_MATCH）；`provider_onboarding_status`（`0030:198`, ENABLE RLS `:209`）。
- ③ order.service.ts（环境闸）。④ `0030`（FILE_CREATION_ONLY）。⑤ provider_onboarding_status 租户策略。⑦ Provider 能力级资格未建模。⑧ B。⑨ 补能力级资格表 + Repository；验收=无资格商户支付被拒 PASS。

### PAY-008 部分退款与全额退款 — C（真实 Provider 阻断）
- ① PAY-008 ② `payment_operation`/`operation_attempt`/`payment_state_transition_audit`（`0023:125/166/188`）。③ payment service（冻结 payment-state-machine.ts 不碰）。④ `0023`（FILE_CREATION_ONLY，隔离 UP ok）。⑤ RLS（`0023:308-371`）。⑥ 隔离 PG16 通过（qa 证据）。⑦ 真实 Provider 退款受阻断。⑧ C：源码+隔离通过，真实资金需授权。⑨ 内部投影闭合；真实退款授权后接 Provider。

### PAY-014 支付密钥和环境隔离 — B（生产部分受授权阻断）
- ① PAY-014 ② `deployment-environment.ts`（BASENAME_MATCH）；密钥扫描 `P9_E_SECRET_SCAN.json` hits=[]。
- ③ 环境判定 + config（db/database.config.ts TEST_DATABASE_URL 白名单 fail-closed，SECURITY_EVIDENCE §2）。④ 无专用 migration。⑤ 无租户表。⑦ Provider 密钥轮换未闭合；生产 KMS 授权阻断。⑧ B（内部）/ C（生产 KMS）。⑨ 授权后接 KMS 轮换。

### SEC-001~007 安全审计/身份（DB 视角，详见 SECURITY_EVIDENCE.md）
> DB 侧证据在此汇总，API/前端判定以 SECURITY_EVIDENCE.md 为准；本文件不与其冲突。

### SEC-001 安全开发生命周期 — B?
- ① SEC-001 ② `identity_access_audit`（`0028:253`）；冻结 guard（session/platform/csrf）。③ audit service。④ `0028`（FILE_CREATION_ONLY）。⑤ 审计表平台/租户策略。⑦ 无独立 S-SDL 产品级门禁证据。⑧ B?（SEC 组判 A，DB 无缺口）。⑨ 见 SECURITY_EVIDENCE §2 SEC-001。

### SEC-002 认证和授权防护 — B?
- ① SEC-002 ② `app_session`（`0001` 或 session 迁移，按 digest 定位，无 RLS）；`membership`（`0001:63`）。③ session/role guard。④ `0001`（账本 seed）。⑤ membership_isolation（`0001:111`）。⑦ 授权隔离仅隔离验证。⑧ B?。⑨ 见 SECURITY_EVIDENCE §2 SEC-002。

### SEC-003 输入、输出与网络安全 — B?
- ① SEC-003 ② 无专用租户表（横切 guard）。③ rate-limit/csrf guard。④ 无 migration。⑤ 无。⑦ 无独立 DAST 报告。⑧ B?（DB 无缺口）。⑨ 见 SECURITY_EVIDENCE §2 SEC-003。

### SEC-004 密钥、加密与敏感资料 — B?
- ① SEC-004 ② config / deployment-environment（无租户表）。③ crypto.ts。④ 无专用 migration。⑤ 无。⑦ 生产密钥/KMS 授权阻断。⑧ B?/C 部分。⑨ 见 SECURITY_EVIDENCE §2 SEC-004。

### SEC-005 审计、防篡改与安全监控 — B?
- ① SEC-005 ② `identity_access_audit`（`0028:253`）、`platform_audit_log`、`ops_audit_entry`（`0032:89`）、`financial_audit_log`（`0024:481`）。③ audit service。④ `0028`/`0032`/`0024`（FILE_CREATION_ONLY）。⑤ 审计表策略/append-only。⑦ 防篡改产品级证据不足。⑧ B?。⑨ 见 SECURITY_EVIDENCE §2 SEC-005。

### SEC-006 隐私与数据主体权利 — B?
- ① SEC-006 ② `account_lifecycle`/`_audit`（`0032:104/121`）。③ account-lifecycle。④ `0032`/`0055`（未注册）。⑤ ENABLE+FORCE RLS（`0032:156-157`）。⑦ 导出/删除闭环未实证。⑧ B?。⑨ 见 SECURITY_EVIDENCE §2 SEC-006。

### SEC-007 风险管理与滥用防护 — B?
- ① SEC-007 ② `event_conflict_record`（`0023:84`）、`operation_control`（`:151`）、`file_object` CHECK（`0003:22`）。③ risk service。④ `0023`/`0003`。⑤ RLS。⑦ 滥用防护运行态未产品级验证。⑧ B?。⑨ 见 SECURITY_EVIDENCE §2 SEC-007。

### SUP-001 支持工单 — B
- ① SUP-001 ② `ops_ticket`/`ops_ticket_reply`（`0032:49/64`）。③ TicketService（ops.module.ts）。④ `0032`（FILE_CREATION_ONLY）。⑤ 平台 scope。⑦ SLA 自动升级不完整。⑧ B。⑨ 补工单持久化实证；验收=PASS。

### SUP-002 客服角色和受控访问 — B
- ① SUP-002 ② `merchant_role`/`merchant_permission`/`merchant_role_permission`（`0047:37/63/83`）。③ RBAC service。④ `0047`（FILE_CREATION_ONLY，隔离全链 UP ok）。⑤ ENABLE RLS + tenant 策略（`0047:101/104/108/111/115/118`）。⑦ 客服受控访问未产品级实测。⑧ B。⑨ 补 RBAC 负向；验收=越权被拒 PASS。

### SUP-003 工单 SLA 与升级 — B
- ① SUP-003 ② `ops_ticket`（`0032:49`）、SLA 字段。③ TicketService。④ `0032`（FILE_CREATION_ONLY）。⑤ 平台 scope。⑦ SLA 自动升级不完整。⑧ B。⑨ 补 SLA 升级状态机；验收=PASS。

### SUB-001 套餐与功能 entitlement — B（领域源码完整，PG 就位，默认 InMemory）
- ① SUB-001 ② `merchant_subscription`（`0044_subscription_usage_and_incident.sql:23`，UNIQUE(tenant_id,id) `:38`、UNIQUE(tenant_id) `:39`）；字段 features/entitlements/usage_limits/allow_pause/allow_downgrade（`postgres-unified.repository.ts:150-151`）。领域状态机 `SUBSCRIPTION_STATES` 8 态含 RENEWING/PAST_DUE/GRACE_PERIOD（`apps/api/src/unified/subscription.ts:21-28`），`evaluateEntitlement`（`:329`，GRACE_PERIOD 放行 `:367-370`）、`applyRenewal`（`:258`）。
- ③ `PostgresSubscriptionRepository.get/create/transition`（`postgres-unified.repository.ts:131/143/182`），CAS 更新 `state=$expected`（`:192-198`）；`InMemorySubscriptionRepository`（`subscription.repository.ts:49`）；DI 默认 memory（`unified.module.ts:45-53`）。
- ④ `0044`（FILE_CREATION_ONLY，隔离 `UP ok` log:65，账本未注册、生产未执行）；`0053` 放宽 CHECK 至 8 态（`0053...sql:75` 等，**未授权/未注册**，隔离 `UP ok` log:74）。
- ⑤ ENABLE+FORCE RLS（`0044:107-108`），`merchant_subscription_isolation`（`:115`）绑定 app.tenant_id；grant SELECT/INSERT/UPDATE（`:139`）。
- ⑥ `subscription-lifecycle.test.ts`；`unified.module.ts:52` 仅 `SUBSCRIPTION_PERSISTENCE_MODE=postgres` 用 PG。⑦ 默认 InMemory；旧 CHECK（0044）需 0053 放宽方可写新态（0053 未授权）；entitlement 强制点未产品级验证。⑧ B（领域源码完整、DB 就位）；切默认/注册 0053 属 C（授权）。⑨ 授权后注册 0053 + 切 postgres；验收=8 态写入 PG + entitlement 强制 PASS，生产 NOT_READY。

### SUB-002 订阅生命周期与账单 — B（领域源码完整，PG 就位，默认 InMemory）
- ① SUB-002 ② `merchant_subscription`/`merchant_subscription_event`（`0044:23/43`）；续费幂等列 `billing_period_key`/`applied_renewal_keys`/`event_key`（`0053:122/124/146`，未授权）。
- ③ `PostgresSubscriptionRepository.transition`（`postgres-unified.repository.ts:182`）、`insertEvent`（`:244`）、`loadEvents`（`:232`）；领域 `transitionSubscription`（`subscription.ts:178`）、`applyRenewal`（`:258`）。
- ④ `0044`（FILE_CREATION_ONLY）；`0053`（FILE_CREATION_ONLY，`:4` 注明 NOT EXECUTED，未注册账本）。⑤ FORCE RLS（`0044:107-110`），event 策略（`:121`）；grant event SELECT/INSERT（`:140`）。⑥ `subscription-lifecycle.test.ts` PASS（31_final_unit_regression.log）。⑦ 默认 InMemory；真实账单/资金未接线。⑧ B / 真实账单属 C。⑨ 授权后切 PG + 接真实账单；验收=生命周期事件落库 + 续费双层幂等 PASS。

### SUB-003 套餐升级／降级／取消 — B（领域源码完整，PG 就位，默认 InMemory）
- ① SUB-003 ② `merchant_subscription.plan_id/plan_version/features/entitlements`（`postgres-unified.repository.ts:150-151/193-196`）；领域 `previewPlanChange`（`subscription.ts:376`）、`applyPlanChange`（`:432`）。
- ③ `PostgresSubscriptionRepository.transition` CAS 更新整份 plan 快照（`postgres-unified.repository.ts:191-214`），UPGRADE/DOWNGRADE 同步撤销 entitlement（注释 `:188-190`）。④ `0044`（FILE_CREATION_ONLY）；`0053` event CHECK 含 UPGRADE/DOWNGRADE（`0053:88`，未注册）。⑤ FORCE RLS（`0044:107-108`）。⑥ `subscription-lifecycle.test.ts`。⑦ 默认 InMemory；产品级验证未实测。⑧ B。⑨ 授权后切 PG；验收=升级/降级后 entitlement 快照落库 + 跨租户负向 PASS。

### SUB-004 套餐权限执行 — B（领域源码完整，强制点未覆盖）
- ① SUB-004 ② `merchant_subscription.entitlements/features`（`postgres-unified.repository.ts:150-151`）；领域 `evaluateEntitlement`（`subscription.ts:329`）。
- ③ `SubscriptionService`（unified.module.ts:72 注入）；DB 侧由 `PostgresSubscriptionRepository.get`（`:131`）读取 plan 快照。④ `0044`（FILE_CREATION_ONLY）；`0053`（未注册）。⑤ FORCE RLS（`0044:107-108`）。⑥ `subscription-lifecycle.test.ts`。⑦ 默认 InMemory；强制点覆盖未产品级验证。⑧ B。⑨ 补各路由 entitlement 强制断言 + 切 PG；验收=无权限访问被拒 PASS。

### STORE-006 SEO 与搜索 — B（DB 无专用表，待 frontend/w3 实证）
- ① STORE-006 ② 无专用 migration 表（搜索读 product，`0004_product.sql`）。③ 无 DB Repository 变更。④ `0004`（FILE_CREATION_ONLY）。⑤ product FORCE RLS（`0004:57-58`）。⑦ 初版漏收，待 frontend/w3 行号实证。⑧ B（DB 无缺口）/ 待 frontend/w3 收敛。⑨ 见 FRONTEND/ARCHITECTURE_EVIDENCE。

### STORE-007 品牌主题 — B（DB 无专用表，待 frontend/w3 实证）
- ① STORE-007 ② 主题配置无专用租户表。③ 无 DB Repository 变更。④ 无专用 migration。⑤ 无。⑦ 初版漏收，待 frontend/w3 行号实证。⑧ B（DB 无缺口）。⑨ 见 FRONTEND/ARCHITECTURE_EVIDENCE。

### TEN-003 团队邀请 — B（durable 表就位，默认 memory 角色 authority）
- ① TEN-003 ② `merchant_invitation`（`0046:40`，UNIQUE(tenant_id,id) `:56`、token_hash UNIQUE `:57`）、`merchant_invitation_event`（`:76`）。
- ③ `MerchantTeamService.inviteMember`（`merchant-team.service.ts:371`，查 membership `:395`）、`acceptInvitation`（`:510`，INSERT membership `:558`）。④ `0046`（FILE_CREATION_ONLY，隔离全链 UP ok，账本未注册）；membership `0001`（账本 seed）。⑤ ENABLE RLS + tenant 策略（`0046:110/113/117/120`）；membership_isolation（`0001:111`）。⑦ 商户细粒度 RBAC 不完整（历史 F-29）；invitation durable 但默认角色写走 memory 路径。⑧ B：invitation 表 + RLS 就位，缺口为默认持久化与细粒度 RBAC。⑨ 授权后切 PG + 补角色写持久化；验收=邀请→接受→membership 落库重启可读 PASS。

### TEN-004 角色分配和撤销 — B
- ① TEN-004 ② `membership`（`0001:63`，tenant-scoped authority，`merchant-team.service.ts:117` 注释）；`merchant_role_permission`（`0047:83`）。
- ③ `MerchantTeamService.updateMemberRole`（`:576`，UPDATE membership `:607`）、`removeMember`（`:630`，DELETE `:658`）、`listMembers`（`:313`，JOIN membership/app_user `:321`）；审计 actor_role 读 live membership（`:704-711`）。④ `0001`（账本 seed）/`0047`（FILE_CREATION_ONLY）。⑤ membership_isolation（`0001:111`）；merchant_role_permission RLS（`0047:115/118`）。⑦ 细粒度 RBAC 不完整。⑧ B。⑨ 补角色审计 + 隔离负向；验收=越权改角色被拒 PASS。

### TEN-007 团队账号生命周期（IMPLEMENTED_NOT_VERIFIED，见 §4）

### USAGE-001~003 资源事件计量/额度/账单（IMPLEMENTED_NOT_VERIFIED，见 §4）

---

## 4. 8 项 IMPLEMENTED_NOT_VERIFIED 逐项行号级实证

### FEE-007 费用快照/费率 — 分类 B（PG 表+双 GUC 就位，未注册账本/未切默认）
- ① FEE-007 ② `fee_snapshot`（`0052_phase33_fee_rules.sql:39`），字段 original_amount_minor/platform_fee_minor/currency（注释 `:80/:82/:84`），CHECK scope_tenant(`:63`)，索引 tenant_time/order/currency_time(`:69-74`)。
- ③ 费用快照 service（financial-ledger / fee rules，源码引用）。④ `0052`（**FILE_CREATION_ONLY；权威账本未注册/未授权；隔离 scratch `UP ok` log:73；生产未执行**）。⑤ ENABLE+FORCE RLS（`0052:90-91`），平台双 GUC `app.platform_ops_scope='1'` + 非空 `app.platform_actor_id`（`:93-106`），`gcos_app` REVOKE ALL（`:111`）。⑥ 隔离 PG16 全链 UP ok + 双 GUC fail-closed（A_DATABASE 02/06 报告）。⑦ 未注册账本、未切默认；缺产品级验证。⑧ B：源码+隔离完整，缺口为授权注册/切默认（注册属 C）。⑨ 隔离验证已备；授权后注册账本 + 切默认；验收=平台双 GUC 写入/跨租户负向 PASS，生产 NOT_READY。

### NOT-003 通知任务与偏好持久化 — 分类 B（durable 就位，默认 memory）
- ① NOT-003 ② `ops_outbox_entry`（`0031:21`）、`ops_notification`（`0032:75`）、通知偏好（平台 setting `0050:244`）。
- ③ `NotificationCenterService`（`ops.notification.ts:44`）、`PostgresOutboxWriter`（`:4`）；`OPS_OUTBOX_REPOSITORY`/`OPS_NOTIFICATION_REPOSITORY` 默认 InMemory（`ops.module.ts:91/:91`）。
- ④ `0031`/`0032`/`0050`（FILE_CREATION_ONLY，隔离全链 UP ok，账本未注册）。⑤ ops_outbox_entry 无 RLS（platform-intent exception，`0031:48-49/57/98`）；ops_notification 平台 scope。⑥ 单测回归 PASS（31_final_unit_regression.log）。⑦ 默认 memory，重启丢失；偏好持久化未产品级实测。⑧ B：durable 表+writer 就位，缺口为切默认（授权）与产品级验证。⑨ 授权后 shadow→postgres；验收=重启后通知/偏好可读 PASS。

### OPS-003 运营任务/事件持久化 — 分类 B（durable 就位，默认 memory）
- ① OPS-003 ② `ops_ticket`/`ops_dispute`/`ops_audit_entry`（`0032:49/16/89`）、`ops_task`（`0048`，FILE_CREATION_ONLY）。
- ③ `OpsAtomicService`/`PostgresOpsStore`/`PostgresOpsReadStore`（`ops.module.ts:104-106`）；`OPS_PERSISTENCE_MODE` 默认 memory（`ops-persistence-mode.ts:14-19`）。
- ④ `0032`/`0048`（FILE_CREATION_ONLY，隔离全链 UP ok，账本未注册）。⑤ ops 表平台 scope 非租户 RLS。⑥ ops 单测 + 23_db_verify_independent.log。⑦ 默认 memory；shadow=事务回滚投影（非双权威，`ops-persistence-mode.ts:4-8`）。⑧ B：durable 就位，缺口为授权切默认。⑨ 授权后切 postgres；验收=业务写+outbox+audit 同事务 PASS。

### ORD-007 订单履约原子性 — 分类 B（桥表就位，运行态未验证）
- ① ORD-007 ② `order_fulfillment_bridge`（`0021_...sql`）、`checkout_attempt`、`guest_order_trust_anchor`；`gcos_quote_order_finalize`（`0013_quote_fee.sql`，SECURITY DEFINER）。
- ③ buyer-checkout.service.ts（`:379-397 finalize`、`:434-447 bridge INSERT`、`:461-467 attempt succeeded`）。
- ④ `0013`/`0021`/`0022`（FILE_CREATION_ONLY，隔离全链 UP ok，账本未注册）。⑤ 桥表按订单租户。⑥ buyer-checkout.runtime.integration.test.ts（`:341/:354` 查 anchor/bridge）。⑦ D7 夹具曾缺 `product_category_policy`（qa 修 `gcos_buyer_rt_006`）；运行态未完整验证。⑧ B：schema 链已就位，缺口为运行时 E2E。⑨ D7 最小 schema preflight + 端到端；验收=首次建单无 42P01、桥表落库 PASS。

### TEN-007 团队账号生命周期 — 分类 B（邀请+membership 就位，默认 memory）
- ① TEN-007 ② `merchant_invitation`（`0046:40`）、`membership`（`0001:63`）。
- ③ `MerchantTeamService`（invite `:371`/accept `:510`/role `:576`/remove `:630`）。
- ④ `0046`/`0001`（0046 FILE_CREATION_ONLY；0001 账本 seed；隔离全链 UP ok）。⑤ ENABLE RLS + tenant 策略（`0046:113/120`、`0001:111`）。⑦ 默认角色 authority 写路径需切 PG；细粒度 RBAC 不完整。⑧ B。⑨ 授权后切 PG + 补 RBAC 负向；验收=账号生命周期重启可读 PASS。

### USAGE-001 资源事件计量 — 分类 A/B（领域完整；PG 幂等表就位，默认 InMemory）
- ① USAGE-001 ② `usage_event`（`0044_subscription_usage_and_incident.sql:63`），UNIQUE(tenant_id,event_id)(`:71`)，字段 event_id/metric/quantity/occurred_at。
- ③ `UsageRepository`（`usage-metering.ts:9-12`）；`PostgresUsageRepository.insertOnce`（`postgres-unified.repository.ts:280-291`，`INSERT ... ON CONFLICT (tenant_id,event_id) DO NOTHING :283-286`）；`InMemoryUsageRepository`（`usage-metering.ts:14`）。
- ④ `0044`（FILE_CREATION_ONLY，隔离 `UP ok` log:65，账本未注册、生产未执行）。⑤ ENABLE+FORCE RLS（`0044:111-112`），`usage_event_isolation`（`:126`）绑定 app.tenant_id；grant SELECT/INSERT（`:141`，append-only 无 UPDATE/DELETE）。⑥ `createUsageMeteringService.record`（`usage-metering.ts:69-100`，返回 mode=`INTERNAL_SIMULATION`）；`USAGE_REPOSITORY` 默认 `new InMemoryUsageRepository()`（`unified.module.ts:55-58`），仅 `SUBSCRIPTION_PERSISTENCE_MODE=postgres` 才用 PG（`unified-persistence-mode.ts:15-24`）。⑦ **默认 InMemory，非真 PG 持久化**；领域返回 INTERNAL_SIMULATION。⑧ A（领域源码完整+隔离验证）/ 默认切 PG 属 C（授权）。⑨ 授权后切 postgres；验收=重放只记 1 次（PG UNIQUE 幂等）+ 跨租户负向 PASS。

### USAGE-002 额度警告与超额 — 分类 A/B（领域完整，默认 InMemory）
- ① USAGE-002 ② 复用 `usage_event`（`0044:63`）。③ `createUsageMeteringService.quota`（`usage-metering.ts:102-120`，state OK/WARNING/EXCEEDED，阈值 0.8）。
- ④ `0044`（FILE_CREATION_ONLY）。⑤ FORCE RLS（`0044:111-112/126`）。⑥ 领域结果 `QuotaDecision`（`:52-57`）；默认 InMemory（`unified.module.ts:55-58`）。⑦ 默认 InMemory；无真实额度强制。⑧ A / 切 PG 属 C。⑨ 授权后切 PG + 额度强制点；验收=WARNING/EXCEEDED 边界 PASS。

### USAGE-003 资源费用账单 — 分类 A（明确未计价，非商业）
- ① USAGE-003 ② 无账单表（unpriced statement 为领域对象）；`usage_event` 计量源（`0044:63`）。
- ③ `createUsageMeteringService.buildBill`（`usage-metering.ts:122-143`）：`chargeStatus:'NOT_PRICED'`、`monetaryEffect:'NONE'`、`mode:'INTERNAL_SIMULATION'`（`:59-67`）。
- ④ `0044`（仅计量源，FILE_CREATION_ONLY）。⑤ 计量表 FORCE RLS。⑥ 领域单测返回 unpriced bill。⑦ **无真实计费/ monetaryEffect=NONE**（矩阵明确"unpriced statement，无真实计费"）。⑧ A（源码按未计价设计完整）；真实计费=外部依赖 → C。⑨ 明确 NOT_PRICED 标注，不冒充收费；验收=账单输出含 NOT_PRICED/NONE PASS。

---

## 5. 汇总

- **覆盖 ID 数**: 64（56 PARTIAL + 8 IMPLEMENTED_NOT_VERIFIED），与输入逐条对账闭合，无重复、无遗漏。
- **COMMERCIAL_RELEASE=NOT_READY**（未改变）。

### 持久化仍为 InMemory（默认路径，不得写成 PG 落地）的项
> 判定依据：对应 mode 默认 `memory` 且 DI 工厂默认 InMemory。

| 项 | 默认 InMemory 证据 | PG 可用但需显式授权 |
|---|---|---|
| USAGE-001 | `unified.module.ts:55-58` `USAGE_REPOSITORY` 默认 `new InMemoryUsageRepository()` | `SUBSCRIPTION_PERSISTENCE_MODE=postgres`（`unified-persistence-mode.ts:15-24`） |
| USAGE-002 | 同上（quota 复用同一 repository） | 同上 |
| USAGE-003 | 同上（buildBill 复用同一 repository；且 NOT_PRICED） | 同上 |
| SUB-001~004 | `unified.module.ts:45-53` 默认 `memory: InMemorySubscriptionRepository` | 同上 |
| NOT-002 / NOT-003 | `ops.module.ts:91` `OPS_NOTIFICATION_REPOSITORY`/`OPS_OUTBOX_REPOSITORY` useExisting InMemory | `OPS_OUTBOX_MODE=shadow\|postgres`（`outbox-mode.ts:12-18`） |
| OPS-003 | `ops-persistence-mode.ts:14-19` `OPS_PERSISTENCE_MODE` 默认 memory | `OPS_PERSISTENCE_MODE=postgres` |
| ADM-006 (FeatureFlag) | `ops.module.ts:165-174` 默认 InMemoryFeatureFlagRepository | `OPS_PERSISTENCE_MODE=postgres` |
| TEN-003 / TEN-004 / TEN-007 | 邀请 durable 表在（0046），但角色写 authority 默认走内存路径（`merchant-team.service.ts` 无 mode 注入） | 需授权切 PG + 补注入 |

### 迁移状态结论
- 0043/0044/0046/0052/0053/0054/0055：仓库有文件；隔离 PG16 scratch DB 全部 `UP ok`（log:64-66/73-76）；**权威账本 V2 均未注册/未授权**；**生产均未执行**。严禁写成"已落地/已 APPLIED"。
- 0001–0022：权威账本 V2 seed 覆盖；其余为 FILE_CREATION_ONLY + 隔离验证。
- 本次未注册任何账本、未写 APPLIED、未执行任何 Migration、未连生产。

### 分类口径说明
- **A**：源码功能完整且有隔离级验证，仅缺产品级 E2E/浏览器/负向证据（如 ONB-004、USAGE-003 按未计价设计完整）。
- **B**：冻结边界内可用内部代码/API/DB/前端补齐（Repository 注入、mode 切默认、字段/约束补全、负向测试）。
- **C**：需未授权 cutover（memory→postgres）、需未授权账本注册（0052/0053/0054/0055）、需真实 Provider/资金/生产操作或法律授权（FEE-006、PAY-008、真实退款/计费/KMS）。
- 标注 **B?** 的项证据不足，待六组 EVIDENCE 行号级实证与 ChatGPT 独立审查后收敛为 A/B/C，本轮不提前宣称完成。

---

## 6. 只读纪律声明
- 本文件为纯只读实证：未修改任何源码、Migration、DB、配置、权威账本；未执行任何 Migration Up/Down；未连生产/真实 Provider/真实资金/真实身份资料。
- 行号均来自本次实读权威 E 盘工作区文件；引用测试均标注环境与原始结果，SKIP/INTERNAL_SIMULATION 未计 PASS。
- 与 SECURITY_EVIDENCE.md / FRONTEND_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md 不冲突；跨组判定以各组独占文件为准，本文件只承担 DB/Repository/Migration/RLS 视角。
