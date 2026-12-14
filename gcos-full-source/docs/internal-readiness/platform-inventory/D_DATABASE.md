# D_DATABASE — GCOS-PLATFORM-INTEGRATION-AND-CAPABILITY-CLOSURE-001 数据库与持久化板块盘点

- 角色: db-lead（A 组，本文件唯一所有权）
- 阶段: 全平台现状盘点（只读），生成时间 2026-12-15
- 权威源: `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`（唯一来源）
- 基线 HEAD: `1d5b58cda4935b05a58b68177f8ff899f2429ff7`（team-lead 已核对；**本地权威工作区未初始化 git，无法本地 `git rev-parse`，按 team-lead 提供值记录**）
- 性质: **只读**。未改任何源码/配置/Migration，未连生产 DB，未执行任何 Migration。
- 判定口径: FILE_CREATION_ONLY ≠ 隔离验证 ≠ 账本注册 ≠ 生产执行；InMemory ≠ PG 持久化；shadow/INTERNAL_SIMULATION 不计真实能力。

---

## 0. 盘点总览（结论先行）

| 维度 | 实测数量 | 结论 |
|---|---|---|
| Repository/Store/Postgres 源文件 | repository.ts 15 + *.store.ts 13 + postgres-*.ts 23（含 test） | 大量双实现已就位 |
| 持久化/mode 开关文件 | 8 个（+ 2 处硬编码 env） | **全部默认 memory**，无一默认 postgres |
| SQL 迁移文件 | 119 | 0001–0055 主线 + down/patch/control |
| 含 FORCE RLS 的迁移 | 35 个主线文件 | 租户表普遍 FORCE；存在明确例外（见 §3） |
| 平台 GUC 命名 | 双 GUC 5 文件 / 旧单值 `app.platform_context` 6 文件 | **不统一**（技术债） |
| 账本 V2 | seed 仅 0001–0022；0023–0055 未注册 | 0052/0053/0054/0055 = FILE_CREATION_ONLY + 隔离验证，未注册、未生产 |
| 默认启用 PG 的领域 | payment-intake / refund / order-binding / financial-ledger / cart / financial-observation | 无 mode 开关，直接 Postgres |
| 代码已具备但未默认启用 | fulfillment / identity(MEB,account-lifecycle,webhook-audit) / ops / unified(SUB/USAGE/INCIDENT) / fee-snapshot / provider-binding | 见 §5 可内部闭合 vs 需授权 |

---

## 1. 全库 Repository 清单（`apps/api/src` 下 `*repository.ts` / `*.store.ts` / `postgres-*.ts`）

> 列说明：默认模式指生产 module 接线后的实际默认；"双实现"=同时存在 InMemory 与 Postgres 类。PG16 测试=是否有真实隔离 PG16 用例文件。

### 1.1 有 mode 开关、默认 memory 的双实现（切 postgres 需授权）

| 领域 | 接口/Token | InMemory 实现 | Postgres 实现 | 默认模式 | env 开关 | 真实 PG16 测试 |
|---|---|---|---|---|---|---|
| Fulfillment | `fulfillment.repository.ts` | `InMemoryFulfillmentRepository`（同文件） | `postgres-fulfillment.repository.ts` | memory | `FULFILLMENT_PERSISTENCE_MODE`（`fulfillment-persistence-mode.ts:11`） | `buyer-checkout.runtime.integration.test.ts`（间接，非专属）— **无专属 PG16 单测** |
| Unified-Subscription | `subscription.repository.ts:33` `SubscriptionRepositoryPort` | `InMemorySubscriptionRepository`（`:49`） | `PostgresSubscriptionRepository`（`postgres-unified.repository.ts:128`） | memory（DI `unified.module.ts:45-53`） | `SUBSCRIPTION_PERSISTENCE_MODE`（`unified-persistence-mode.ts:15`） | `unified-postgres.integration.test.ts` |
| Unified-Usage | `usage.repository.ts` `USAGE_REPOSITORY`/`UsageStorePort` | `InMemoryUsageRepository`（`usage-metering.ts:14`） | `PostgresUsageRepository`（`postgres-unified.repository.ts:277`） | memory（DI `unified.module.ts:69-71`） | 同上 | `unified-postgres.integration.test.ts` |
| Unified-Incident | `incident.repository.ts` | `InMemoryIncidentRepository` | `PostgresIncidentRepository`（`postgres-unified.repository.ts:341`） | memory（DI `unified.module.ts:79-83`） | 同上 | `unified-postgres.integration.test.ts` |
| Identity-MerchantEntityBinding | `MERCHANT_ENTITY_BINDING` | `InMemoryMerchantEntityBinding` | `PostgresMerchantEntityBinding`（`postgres-merchant-entity-binding.ts`） | memory（DI `identity.module.ts:70-73`） | `MERCHANT_ENTITY_BINDING_PERSISTENCE_MODE`（`merchant-entity-binding-persistence-mode.ts:10`） | A_DATABASE `05_MERCHANT_ENTITY_BINDING_VERIFY.md`（隔离验证，非独立 test 文件） |
| Identity-AccountLifecycle | `account-lifecycle.facade.ts`（facade 桥接） | `AccountLifecycleService`（内存） | `PostgresAccountLifecycleStore`（`postgres-account-lifecycle.store.ts:34`） | memory（facade `account-lifecycle.facade.ts:25`） | `ACCOUNT_LIFECYCLE_PERSISTENCE_MODE`（`lifecycle-persistence-mode.ts:3`） | `P7_B_LIFECYCLE_PG16.evidence.json`、`P8_B_LIFECYCLE_RUNTIME.evidence.json` |
| Ops（dispute/ticket/notification/outbox/admin/audit 6 仓储） | `ops.tokens.ts` 各 token | `in-memory-ops.repository.ts` | `postgres-ops-repositories.ts` | memory（`ops.module.ts:88-94` useExisting InMemory） | `OPS_PERSISTENCE_MODE`（`ops-persistence-mode.ts:14`） | `postgres-ops-repositories.test.ts`、`postgres-ops-store.test.ts`、`postgres-ops-read.store.test.ts` |
| Ops-Outbox writer | `PostgresOutboxWriter` | 内存 outbox (`ops.module.ts:92`) | `ops/adapters/postgres-outbox-writer.ts` | memory | `OPS_OUTBOX_MODE`（`outbox-mode.ts:5`，默认 memory，shadow/postgres 可选） | `postgres-outbox-writer.test.ts`、`P6_A_OUTBOX_SAME_TX_PG16_evidence.json` |
| Ops-FeatureFlag | `OPS_FEATURE_FLAG_REPOSITORY` | `feature-flag.memory-repository.ts` | `postgres-feature-flag.repository.ts` | memory（`ops.module.ts:159-165`） | 复用 `OPS_PERSISTENCE_MODE` | `postgres-feature-flag.repository.test.ts` |
| Providers-WebhookAudit | `PROVIDER_WEBHOOK_AUDIT_STORE`（`provider-binding.store.ts`） | `in-memory-webhook-audit.store.ts` | `postgres-webhook-audit.store.ts` | memory（`providers.module.ts:42-45`） | `WEBHOOK_AUDIT_PERSISTENCE_MODE`（`webhook-audit-persistence-mode.ts:16`） | `postgres-webhook-audit.store.test.ts` |
| Providers-Binding | `PROVIDER_BINDING_STORE`（`provider-binding.store.ts`） | `in-memory-provider-binding.store.ts` | `postgres-provider-binding.store.ts` | memory（`providers.module.ts:50-53`） | 直接 env `PROVIDER_ACCOUNT_PERSISTENCE_MODE`（**无独立 mode 文件**） | 无专属 PG16 test（0036 事件表有隔离验证） |
| FeeSnapshot | `FEE_SNAPSHOT_REPOSITORY_PORT` | `InMemoryFeeSnapshotAdapter`（`fees.module.ts:17` useExisting） | `fees/postgres-fee-snapshot.adapter.ts` | **硬编码 memory**（`fees.module.ts:19-20`，adapter 存在但**未接线**） | 无 mode 文件 | 无专属 PG16 test |

### 1.2 无 mode 开关、直接 Postgres 唯一实现（生产路径已是 PG）

| 领域 | 接口/Token | 实现 | 默认模式 | env/账本 | 真实 PG16 测试 |
|---|---|---|---|---|---|
| PaymentIntake | `PAYMENT_INTAKE_STORE` | `payment-intake/postgres-payment-intake.store.ts` | **postgres**（`payment-intake.module.ts:31-35` 直接 new） | 无 mode；表 0023 | `postgres-payment-intake.store.test.ts` |
| Refund | `REFUND_REPOSITORY`（`refund.module.ts:49`） | `adapters/postgres-refund.repository.ts` | **postgres** | 无 mode；表 0025 | `internal-platform-completion/phase4-runtime/P0_A_REFUND_E2E_PG16_EVIDENCE.json` |
| Refund-EntitlementRevocation | `REFUND_ENTITLEMENT_REVOCATION`（`:51`） | `adapters/postgres-entitlement-revocation.adapter.ts` | **postgres** | 无 mode | 同上退款 E2E |
| OrderBinding | `PostgresOrderBindingRepository` | `order-binding/postgres-order-binding.repository.ts` | **postgres**（`order-binding.module.ts:7`） | 无 mode | buyer runtime 间接 |
| FinancialLedger | `LEDGER_STORE`（`financial-ledger.module.ts:22`） | `adapters/postgres-ledger.store.ts` | **postgres** | 无 mode；表 0024 | `P0` 系列 ledger 证据 + `financial-ledger` 单测 |
| Financial-QuoteEvidence / OrderSettlement | `financial-ledger.module.ts:32/37` | pool 直连 adapter | **postgres** | 无 mode | 同上 |
| Financial-Reconciliation | observation 模块（`:34/:39`） | `postgres-reconciliation-read.adapter.ts` / `postgres-reconciliation-write.adapter.ts` | **postgres** | 无 mode | `postgres-reconciliation.test.ts`、`P0_B_RECONCILIATION_PLATFORM_SCOPE_EVIDENCE.json` |
| Cart | `CART_CATALOG/QUOTES/REPOSITORY`（`cart.module.ts:17-19`） | `cart.postgres.ts` | **postgres** | 无 mode | `cart.postgres.integration.test.ts` |
| Identity core | `IDENTITY_REPOSITORY`（`identity.module.ts:60` useClass） | `postgres-identity.repository.ts` | **postgres** | 表 0028（未注册账本） | `postgres-identity.repository.test.ts` |
| Redis rate-limit | common/rate-limit | `redis-rate-limit.store.ts` | Redis（非 PG） | Redis env | 速率限制单测 |

---

## 2. 默认 InMemory 运行路径清单（mode/env 开关）

| 文件 | env 名 | 允许值 | 默认值 | 切换授权状态 | 备注 |
|---|---|---|---|---|---|
| `auth/mfa-enforcement-mode.ts:20` | `MFA_ENFORCEMENT_MODE` | off/shadow/enforce | 由 deployment 推导：production/preproduction=enforce，其余 shadow（`:31`） | 生产已推导 enforce；非持久化开关 | 安全域，非 DB |
| `fulfillment/fulfillment-persistence-mode.ts:11` | `FULFILLMENT_PERSISTENCE_MODE` | memory/postgres | **memory**（`:16`） | 未授权切 postgres | fail-closed（`:20`） |
| `identity/lifecycle-persistence-mode.ts:3` | `ACCOUNT_LIFECYCLE_PERSISTENCE_MODE` | memory/postgres | **memory**（`:16`） | 未授权 | facade 双实现桥接 |
| `identity/merchant-entity-binding-persistence-mode.ts:10` | `MERCHANT_ENTITY_BINDING_PERSISTENCE_MODE` | memory/postgres | **memory**（`:16`） | 未授权 | 0043 已隔离验证 |
| `ops/outbox-mode.ts:5` | `OPS_OUTBOX_MODE` | memory/shadow/postgres | **memory**（`:13`） | 未授权 | shadow=写 PG 不投递；postgres=PG sole enqueue |
| `ops/persistence/ops-persistence-mode.ts:14` | `OPS_PERSISTENCE_MODE` | memory/shadow/postgres | **memory**（`:17`） | 未授权 | shadow=事务回滚投影，非双权威 |
| `providers/webhook-audit-persistence-mode.ts:16` | `WEBHOOK_AUDIT_PERSISTENCE_MODE` | memory/postgres | **memory**（`:21`） | 未授权 | 0054 已隔离验证，未注册账本 |
| `unified/unified-persistence-mode.ts:15` | `SUBSCRIPTION_PERSISTENCE_MODE` | memory/postgres | **memory**（`:20`） | 未授权 | 一条开关控 SUB/USAGE/INCIDENT 三仓储 |
| `providers/providers.module.ts:51`（硬编码 env，无 mode 文件） | `PROVIDER_ACCOUNT_PERSISTENCE_MODE` | memory/postgres | **memory**（`=== 'postgres'` 才用 PG） | 未授权 | 缺独立 fail-closed mode 校验 |

> **结论**：8 个 mode 文件 + 1 处硬编码 env，默认路径全部 memory（MFA 除外但非 DB）。"代码已具备但未默认启用"的根因是 switch 默认值，而非缺 Repository。

---

## 3. 数据库表与 RLS 现状（`infrastructure/db/*.sql`，119 文件）

### 3.1 含 FORCE ROW LEVEL SECURITY 的迁移（35 个主线文件，节选计数）

| 迁移 | FORCE 表数 | 代表表 |
|---|---|---|
| 0001_auth_tenant.sql | 3 | tenant / membership / merchant_profile（另 app_session、app_user 无 RLS） |
| 0002_store.sql / 0003_file_object.sql / 0004_product.sql | 各 1 | store / file_object / product |
| 0006_orders_delivery.sql | 6 | 订单主链 |
| 0011_website_builder.sql | 6 | 站点/页面/区块 |
| 0013_quote_fee.sql / 0014_cart.sql | 3 / 2 | quote / cart |
| 0018–0021 | 各 1 | quote_line / checkout_attempt / guest_trust_anchor / order_fulfillment_bridge |
| 0023_payment_event_intake.sql | 10 | provider_event_inbox / payment_state / alert_outbox 等 |
| 0024_financial_ledger.sql | 11 | journal / journal_line / financial_event / fee 相关 |
| 0028_identity_persistence.sql | 10 | identity / audit（平台双 GUC 分支） |
| 0030_auth_onboarding_security.sql | 3 | merchant_onboarding / event / provider_onboarding_status |
| 0032 / 0036 / 0037 / 0038 / 0039 / 0041 / 0043 / 0044 / 0046 / 0047 / 0048 / 0049 / 0050 / 0052 / 0053 / 0054 / 0055 | 各 1–5 | 见 §3.2 例外与 §4 |

### 3.2 无 FORCE RLS / 明确的例外表（重点）

| 表 | 迁移 | RLS 状态 | 性质 |
|---|---|---|---|
| `app_user` / `app_session` | 0001（`:24`/`:32`） | 无 RLS（按 digest/id 服务端定位） | 身份根表例外 |
| `buyer_identity_link` | 0017（`:12`，GRANT `:57`） | **无 ENABLE/FORCE RLS**，仅列级授权 | D-8 买家身份桥接例外，收敛债 |
| `product_category_policy` | 0030（`:220`，REVOKE `:240`/GRANT `:250`） | 无 RLS，服务端平台读表 | D10 只读确认无 FK 依赖 |
| `ops_outbox_entry` | 0031（`:21`，dedupe UNIQUE `:23`） | **无 RLS**（team-lead 已批准 platform-intent exception）；SECURITY DEFINER claim/mark（`:57`/`:98`），gcos_app 仅 SELECT/INSERT（`:48-49`） | 受限平台内部队列例外 |
| `ops_notification` 等 6 ops 表 | 0032（`:75` 等） | 平台 scope 分支，部分非 FORCE | 平台运营域 |
| `fee_snapshot` | 0052（`:39`） | **FORCE**（`:91`）+ 双 GUC（`:93-106`），gcos_app REVOKE ALL（`:111`） | 已双 GUC，未注册账本 |

### 3.3 双 GUC 命名一致性（技术债）

| GUC 命名 | 出现文件数 | 位置/表 | 一致性 |
|---|---|---|---|
| `app.tenant_id` | 21 | 租户表主流，`gcos_tenant_id()` | 统一 |
| `app.user_id` | 5（其中迁移实际 0001:89、0055:15） | membership bootstrap / account_lifecycle | 与 tenant 配对 |
| `app.platform_ops_scope='1'` + 非空 `app.platform_actor_id` | 5（0028、0048、0050、0052、0055 等，AND 双条件 fail-closed） | 新式双 GUC | **目标口径** |
| `app.platform_context='1'`（旧单值） | 6（0032:162/166/175/179、0038:53/61、0041:53-61、0042:60 set_config；0055 已关闭） | 旧式弱单 GUC | **不统一，需收敛** |
| `app.financial_platform` | 0024 相关 | 财务平台分支 | 第三种口径 |

> 结论：租户侧 `app.tenant_id`+`app.user_id` 统一；平台侧新旧三套口径（双 GUC / platform_context / financial_platform）并存，是 RLS 收敛首要技术债。0055 已将 AccountLifecycle 从旧口径收敛到双 GUC（但 0055 未注册账本）。

---

## 4. 账本状态（0052/0053/0054/0055）

| 迁移 | 文件 | 状态 | 隔离 PG16 | 权威账本 V2 | 生产 |
|---|---|---|---|---|---|
| 0052_phase33_fee_rules.sql | 存在，FORCE RLS + 双 GUC（`:90-111`） | FILE_CREATION_ONLY | UP ok（log:73） | **未注册/未授权** | 未执行 |
| 0053_phase33_subscription_lifecycle.sql | 存在，`:4` 注明 NOT EXECUTED | FILE_CREATION_ONLY | UP ok（log:74） | **未注册/未授权** | 未执行 |
| 0054_phase36_webhook_audit.sql | 存在，append-only（`:22/:27-30` 明确无 UNIQUE/ON CONFLICT）、FORCE RLS（`:90`）、gcos_app SELECT/INSERT（`:111`） | FILE_CREATION_ONLY | UP ok（log:75） | **未注册/未授权** | 未执行 |
| 0055_phase36_account_lifecycle_dual_guc.sql | 存在，双 GUC 收敛（`:10/:15`） | FILE_CREATION_ONLY | UP ok（log:76） | **未注册/未授权** | 未执行 |

> 权威账本 V2 seed 仅 0001–0022（`postgres_migration_ledger_control_v2.sql:653`）；0023–0055 均未注册。隔离证据 `docs/internal-readiness/phase36-37/A_DATABASE/evidence/02_PG16_ISOLATED_VERIFY.log`（57 migrations applied，PASS=61 FAIL=0）。**严禁把隔离验证写成账本注册/生产落地。**

---

## 5. gcos_app 权限与幂等/事务边界

- **权限模型**：50+ 迁移含 `GRANT ... gcos_app`；租户表普遍 SELECT/INSERT/UPDATE（如 0044:139-141）；append-only 表仅 SELECT/INSERT（0054:111、usage_event 0044:141）；财务/平台敏感表 `REVOKE ALL ... FROM PUBLIC, gcos_app`（0052:110-111）后由 SECURITY DEFINER 函数受控访问。
- **SECURITY DEFINER**：26+ 迁移使用（0007:21、0023:13、0024:18、0025:25 等），承担跨租户受控写入（claim/mark/finalize/posting），是 gcos_app 无直接写权限时的受控通道。
- **幂等边界**：15 个迁移含 ON CONFLICT（0006/0014/0024/0025/0026/0035/0051/0052/0054 等）；典型 `usage_event UNIQUE(tenant_id,event_id)`（0044:71）+ `ON CONFLICT DO NOTHING`（postgres-unified.repository.ts:283-286）；`order_idempotency`（0051）、`fee_snapshot` 快照键（0052）、webhook 审计**无去重**（0054:27-30，append-only）。
- **事务边界**：`withTenant()`（SET LOCAL app.tenant_id）、平台双 GUC `withPlatformAudit()`、AccountLifecycle `tx()`（app.tenant_id+app.user_id 双 GUC，postgres-account-lifecycle.store.ts）；Ops atomic service 业务写+outbox+audit 同事务（P6_A/P7_A 证据）；shadow 模式事务回滚投影（ops-persistence-mode.ts:4-8）。
- **风险**：`PROVIDER_ACCOUNT_PERSISTENCE_MODE` 等 2 处硬编码 env 缺统一 fail-closed mode 校验；旧 `app.platform_context`/`app.financial_platform` 与双 GUC 并存。

---

## 6. 两类缺口严格区分

### 6.1 代码已具备但未在默认运行时启用（有 Repository + 有 PG adapter + 有 mode，默认 memory）
1. Fulfillment（`fulfillment-persistence-mode.ts`）
2. Subscription / Usage / Incident（`unified-persistence-mode.ts`，三仓储共用一开关）
3. MerchantEntityBinding（`merchant-entity-binding-persistence-mode.ts`，0043 已隔离验证）
4. AccountLifecycle（`lifecycle-persistence-mode.ts`，0055 双 GUC 未注册）
5. Ops 六仓储 + outbox + feature flag（`ops-persistence-mode.ts` / `outbox-mode.ts`）
6. WebhookAudit（`webhook-audit-persistence-mode.ts`，0054 未注册）
7. ProviderBinding（`PROVIDER_ACCOUNT_PERSISTENCE_MODE` 硬编码，无 mode 校验）
8. **FeeSnapshot 特例**：`postgres-fee-snapshot.adapter.ts` 代码存在，但 `fees.module.ts:17-20` 硬编码 InMemory 且**无 mode 开关/无接线**——属"代码具备但未接线"，比 1–7 更弱。

### 6.2 连 Repository 都没有（完全缺失）
- 本次只读盘点中，**主数据域（Store/Product/Order/Quote/Cart/File/User/Tenant/Membership）无独立 `*repository.ts` 文件**，其持久化由直接 Pool 查询/函数式 adapter 承担（如 cart.postgres.ts、file.service.ts、product.service.ts）。这不是"没有持久化能力"，而是**架构形态不同（无 Repository 抽象层）**；不能据此判为完全缺失。
- 真正接近缺失的：FeeSnapshot 的 PG 接线（adapter 有、module 不接）；ProviderBinding 的统一 mode 校验；旧 GUC→双 GUC 的收敛迁移（0055 仅覆盖 AccountLifecycle）。
- 严格结论：**未发现"核心业务域连数据表和 adapter 都没有"的情况**；缺口集中在"默认未启用 / 未注册账本 / GUC 不统一 / 无 Repository 抽象层便于治理"。

---

## 7. 三类清单（可内部闭合 / 需授权 cutover / 完全缺失）

### 7.1 可安全内部闭合（不改冻结边界、不碰生产、不注册账本）
| 项 | 闭合动作 | 验收 |
|---|---|---|
| FeeSnapshot PG 接线 | 新增 fail-closed mode + DI 接线 `postgres-fee-snapshot.adapter.ts`（不切默认） | 隔离 PG16 快照写入/读取 + 默认 memory 不回归 |
| ProviderBinding mode 校验 | 抽独立 `provider-persistence-mode.ts` 替代硬编码 env | 非法值 fail-closed 单测 |
| 旧 GUC 收敛规格 | 产出 0056+ 设计（仅设计，实施需授权） | 双 GUC 命名统一 + 跨租户负向在隔离库通过 |
| 无 Repository 抽象层 | 为核心域补 Repository 接口（工程重构，不改语义） | 单测不回归 |

### 7.2 需授权 cutover / 账本注册（C 类，本盘点不执行）
- 所有 §6.1 的 memory→postgres 默认切换（8 项）
- 0052/0053/0054/0055 权威账本注册与生产执行
- 真实 Provider / 真实资金 / 生产 KMS（PAY/FEE 域）
- buyer_identity_link 补 RLS 的迁移（0017 历史冻结，需新增迁移 + 授权）

### 7.3 完全缺失
- 无"核心实体无表无 adapter"的硬缺口；FeeSnapshot 的**默认 PG 启用路径**为最接近缺失项（adapter 有、接线缺、无 mode）。

---

## 8. 纪律声明
- 本盘点纯只读：未改任何源码/配置/Migration，未连生产 DB，未执行 Migration，未注册账本，未写 APPLIED。
- 基线 HEAD 按 team-lead 提供值记录；本地权威工作区无 `.git`，未本地核验 hash。
- 与 `DATABASE_EVIDENCE.md`、`SECURITY_EVIDENCE.md`、`A_DATABASE/01_EXISTING_STATE.md` 口径一致；隔离验证不冒充生产。
