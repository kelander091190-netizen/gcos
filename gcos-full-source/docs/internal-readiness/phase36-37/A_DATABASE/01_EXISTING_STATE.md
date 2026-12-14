# Phase36/37 A 组（Database）— 数据库现状调查（01_EXISTING_STATE）

TASK_ID: `GCOS-P36P37-A-DB-01`
角色: A 组负责人 db-lead（Database Architect）
日期: 2026-12-13
权威工作区: `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`（唯一来源；禁止用 GitHub 副本覆盖 E 盘）
方法: 只读静态审计 + 隔离环境可用性核对；未连接生产 DB、未执行任何生产迁移、未写权威账本、未调用真实 Provider、未处理真实身份资料。所有路径与哈希均来自 E 盘权威源码实测。

---

## 0. 结论（Executive Summary）

1. **迁移序列**：`infrastructure/db/` 中 SQL 迁移 `0001`–`0053` 连续；最新为 `0052_phase33_fee_rules`（FORCE RLS + 双 GUC PLATFORM 分支）与 `0053_phase33_subscription_lifecycle`。**新增迁移从 `0054` 起**，历史 0001–0053 冻结不可改。
2. **权威账本 V2 仅 seed 0001–0022**（`postgres_migration_ledger_control_v2.sql:653`，48 行）；0023–0053 全部 `FILE CREATION ONLY / NOT EXECUTED / 未注册账本`。新增 0054+ 同样**不注册未授权账本**（BLOCKED_AUTH）。
3. **默认运行路径大面积为 InMemory**：fulfillment、account-lifecycle、merchant-entity-binding、ops（六端口）、subscription/unified、provider-binding、webhook-audit、fee-snapshot 均以 `memory` 为默认；仅 financial-ledger、payment-intake、reconciliation 在模块层直接绑定 Postgres 适配器（无 memory 开关）。
4. **可由内部工程闭合、且属本组边界的 4 个重点收敛项**（Task #8 待实施）：
   - Webhook 审计 PG 持久化：port 已定义，**无 PG 实现、无迁移**（B_PROVIDER §4.1 注册需求）。
   - Outbox 持久化：0031 表已存在（dedupe UNIQUE + SECURITY DEFINER claim/mark），但**表未 ENABLE/FORCE RLS**；PostgresOutboxWriter 已存在，默认路径由 `OPS_PERSISTENCE_MODE=memory` 覆盖。
   - AccountLifecycle 持久化：0032 表 + PG store 已实现，但 facade 默认 memory；PG `tx()` 仅设 `app.tenant_id` 单 GUC，与 0032 RLS 的 `app.platform_context` 老式单 GUC 一致，**不满足双 GUC 收敛口径**。
   - MerchantEntityBinding 持久化：0043 表 + PG adapter 已实现，默认 memory。
5. **双 GUC 口径不统一**：租户维度为 `app.tenant_id` + `app.user_id`（0001 的 `gcos_tenant_id()`/`gcos_user_id()`）；平台维度在 0050/0052 为 `app.platform_ops_scope='1'` + `app.platform_actor_id`，而 0032/0024 仍用单值 `app.platform_context='1'` / `app.financial_platform`。这是 RLS 收敛的主要技术债。
6. **冻结三文件哈希与基线一致**，本调查未触碰。

---

## 1. 基线核对（冻结文件 / 隔离环境）

### 1.1 冻结三文件 SHA256（实测 = 基线）

| 文件 | 实测 SHA256 | 基线 | 结果 |
|---|---|---|---|
| `apps/api/src/auth/session.guard.ts` | `ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de` | 同 | ✓ 一致 |
| `apps/api/src/platform/platform.guard.ts` | `1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81` | 同 | ✓ 一致 |
| `packages/contracts/src/payment-state-machine.ts` | `b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9` | 同 | ✓ 一致 |

原始输出见 `evidence/01_FROZEN_HASHES.txt`。基线来源 `docs/internal-readiness/phase33/design/00_SHARED_BASELINE.md:18-20`。

### 1.2 隔离 PG16 验证环境（可用性核对，未执行变更）

- `docker info` = AVAILABLE。
- 现存容器：`gcos-phase33-migverify-pg16`、`gcos-migverify-pg16`、`gcos-mvp05-s2-pg16-test`。
- 复用模板：`scripts/phase33_isolated_verify.sh`（Up/Down/ReUp 全链、FORCE RLS、双 GUC fail-closed、跨租户负向查询、gcos_app NOBYPASSRLS、dedupe 唯一键；scratch DB `gcos_full_mig_verify_009`，verify-clean）。
- 证据惯例目录：`docs/internal-readiness/phase33/evidence/`（含 `F_PG16_ISOLATED_FULL_VERIFY_0052_0053_*.log` 等）。本组证据目录：`docs/internal-readiness/phase36-37/A_DATABASE/evidence/`。

---

## 2. 迁移序列与账本控制现状

- 迁移文件：`0001_auth_tenant` … `0053_phase33_subscription_lifecycle`，各含 `.sql` 与 `.down.sql`。`0013` 有 base + `.patch`；`0014a` 为 cart guard fix。
- 关键表与迁移对应：
  - `0001`：tenant / membership / merchant_profile、`gcos_tenant_id()`/`gcos_user_id()`、RLS FORCE（`:82-119`）。
  - `0023`：payment_event_intake；`0024`：financial_ledger / reconciliation_case；`0025`：refund_lifecycle；`0026`：commercial_v1_operations；`0027`：mock_order_binding。
  - `0028`：identity_persistence（FILE CREATION ONLY，未注册账本）。
  - `0031`：ops_outbox_entry；`0032`：ops_* + account_lifecycle(_audit)。
  - `0036`：provider_* 四表（含 `provider_webhook_event`）；`0043`：service_* + merchant_entity_binding；`0044`：subscription/usage/incident。
  - `0050`：feature_flag 三表；`0051`：order_idempotency；`0052`：fee_snapshot；`0053`：subscription lifecycle 扩展。
- 账本：`postgres_migration_ledger_control_v2.sql` 为权威 successor，seed 仅 `0001-0022`；legacy `postgres_migration_ledger_control.sql` 为 HISTORICAL。**禁止伪造 APPLIED、禁止注册未授权迁移**（BLOCKED_AUTH）。

---

## 3. 领域 × 持久化矩阵（职责范围内 14 类对象）

| 对象 | 现有表 / 迁移 | 运行时默认 | PG 适配器 | RLS / FORCE | 幂等 / 唯一 | 备注 |
|---|---|---|---|---|---|---|
| Merchant（主体资料） | `merchant_profile` 0001；`identity_entity` 0028 | PG（0001 直接） | 内联 SQL | FORCE (0001) | membership UQ | 0028 未执行（BLOCKED_AUTH） |
| AccountLifecycle | `account_lifecycle`+`audit` 0032 | **memory**（`ACCOUNT_LIFECYCLE_PERSISTENCE_MODE`） | `PostgresAccountLifecycleStore` 已实现 | FORCE (0032)，单 GUC `app.platform_context` | PK(tenant,user)；状态机 | 双 GUC 未收敛；见 §5.3 |
| Website/Page/Block | `0011_website_builder`、`0012_website_public_index_acl` | PG（内联） | 内联 SQL | 见 0011/0012 | — | 非本次收敛重点 |
| Product | `0004_product`、`service_profile` 0043 | PG | 内联 / 0043 repo | FORCE (0043 for service_*) | — | — |
| Order | `0006_orders`、`service_order` 0043、`0051_order_idempotency` | PG | 内联 / 0043 | FORCE (0043) | 0051 幂等键 | 冻结 0006 |
| Payment | `0023_payment_event_intake`、`0007` provider foundation | PG（`payment-intake.module.ts` 直接绑 PG） | `PostgresPaymentIntakeStore` | 见 0023 | event 幂等 | 无 memory 开关 |
| Refund | `0025_refund_lifecycle` | PG（refund module） | `PostgresRefundRepository` + InMemory（测试用） | 见 0025 | — | — |
| Fulfillment | `0006`/`0021`/`0043` | **memory**（`FULFILLMENT_PERSISTENCE_MODE`） | `PostgresFulfillmentRepository` 已实现 | FORCE (0043) | — | 默认 memory，需显式切 postgres |
| Subscription | `0044` + `0053` | **memory**（`SUBSCRIPTION_PERSISTENCE_MODE`） | `postgres-unified.repository` 已实现 | FORCE | (tenant,event_key) UQ (0053) | 0053 已隔离验证 |
| Fee | `0052_fee_snapshot` | **memory**（FeesModule 硬编码 `InMemoryFeeSnapshotAdapter`） | `PostgresFeeSnapshotAdapter` 存在但**未接线** | FORCE (0052) + 双 GUC | append-only，无 UPDATE/DELETE | `fee-policy.ts` 为 INTERNAL_SIMULATION |
| Reconciliation | `0024_reconciliation_case` | PG（observation module 直接绑 PG read/write） | `PostgresReconciliationRead/WriteAdapter` | 见 0024 | — | OBSERVATION_ONLY |
| Outbox | `0031_ops_outbox_entry` | **memory**（`OPS_PERSISTENCE_MODE`）+ shadow | `PostgresOutboxWriter` 已实现 | **表未 ENABLE/FORCE RLS** | `dedupe_key` UNIQUE | claim/mark 走 DEFINER；见 §5.2 |
| Webhook（审计） | `0036_provider_webhook_event`（事件表，**非审计表**） | **memory**（`InMemoryWebhookAuditStore`） | **无 PG 审计实现** | FORCE (0036 事件表) | UNIQUE(provider_id,provider_event_id) | 审计 port 无迁移；见 §5.1 |
| Audit | `ops_audit_entry` 0032、`platform_feature_flag_event` 0050 | PG（模块直连） | 内联 / PG repo | FORCE (0050) | append-only trigger | — |

---

## 4. Persistence-Mode 开关清单（默认全 memory）

| Env Key | 文件 | 默认 | postgres 目标迁移 |
|---|---|---|---|
| `FULFILLMENT_PERSISTENCE_MODE` | `fulfillment/fulfillment-persistence-mode.ts:11` | `memory` | 0043 |
| `ACCOUNT_LIFECYCLE_PERSISTENCE_MODE` | `identity/lifecycle-persistence-mode.ts:3` | `memory` | 0032 |
| `MERCHANT_ENTITY_BINDING_PERSISTENCE_MODE` | `identity/merchant-entity-binding-persistence-mode.ts:10` | `memory` | 0043 |
| `OPS_PERSISTENCE_MODE` | `ops/persistence/ops-persistence-mode.ts:14` | `memory`（含 `shadow`） | 0031/0032/0048 |
| `SUBSCRIPTION_PERSISTENCE_MODE` | `unified/unified-persistence-mode.ts:15` | `memory` | 0044/0053 |
| `PROVIDER_ACCOUNT_PERSISTENCE_MODE` | `providers/providers.module.ts:44` | `memory`（非 `'postgres'` 即 InMemory） | 0036 |
| Webhook 审计 | `providers/providers.module.ts:34-39` | 硬编码 InMemory | 无（需新增） |
| Fee snapshot | `fees/fees.module.ts:17-21` | 硬编码 InMemory | 0052（adapter 未接线） |

模式读取一律 fail-closed（未知值抛错），但所有模式默认 `memory`，因此**默认运行路径不落 PG**。切 postgres 需显式授权，不得由本组擅自 cutover。

---

## 5. 四个重点收敛项的技术现状（Task #8 输入）

### 5.1 Webhook 审计 PG 持久化 — 缺口最大
- Port：`providers/provider-binding.store.ts:17-25`（`PROVIDER_WEBHOOK_AUDIT_STORE`、`ProviderWebhookAuditStore.append/listByProviderEvent`）。
- 记录类型：`providers/provider.types.ts:267`（`ProviderWebhookAuditRecord`：providerId/providerEventId/eventType/tenantId/signatureVerified/duplicate/processingStatus/associatedPaymentReference/payloadSha256/authoritative/observedAt）。
- 写入点：`provider-webhook.service.ts:84/114/145`，所有尝试（验签失败、租户未解析、去重、成功）均写审计。
- 现状：`providers.module.ts:34-39` 硬编码 `new InMemoryWebhookAuditStore()`；`provider-webhook.service.ts:63` 兜底也是 InMemory。
- 缺：0054+ 审计表迁移（字段见 B_PROVIDER §4.1，唯一键 provider_id+provider_event_id）+ `PostgresWebhookAuditStore` + module 按 mode 注入。**注意区分**：0036 的 `provider_webhook_event` 是"已验证事件"表，审计记录含失败/拒绝路径，需独立 append-only 审计表，勿混用。真实 Provider 仍 NOT_LIVE（BLOCKED_AUTH/BLOCKED_EXTERNAL）。

### 5.2 Outbox 持久化 — 表存在但无 RLS
- `0031_ops_outbox_entry`：`dedupe_key TEXT UNIQUE`（:23）、lease/generation fencing（:35-36）、status CHECK、created_at；`gcos_ops_outbox_claim/mark` 为 SECURITY DEFINER（:53/:93），gcos_app 仅 SELECT/INSERT（:49）。
- **未发现 `ENABLE ROW LEVEL SECURITY` / `FORCE ROW LEVEL SECURITY`**（对比 0032/0043/0050）。意图体 append-only 由"无 UPDATE grant"保证；跨租户隔离依赖 `scope+principal_id` 与 DEFINER 函数，非 DB 层 RLS。
- `PostgresOutboxWriter`（`ops/adapters/postgres-outbox-writer.ts`）INSERT ... ON CONFLICT(dedupe_key) DO NOTHING，事务内可复用。
- 收敛方向：0054+ 为 outbox 表补 ENABLE+FORCE RLS + 双 GUC 租户分支（或显式界定为平台内部 intent 并文档化例外），并验证跨租户负向。

### 5.3 AccountLifecycle 持久化 — 单 GUC，需收敛到双 GUC
- 表/RLS：0032 `account_lifecycle(_audit)` ENABLE+FORCE，策略为 `tenant_id = current_setting('app.tenant_id',true) OR current_setting('app.platform_context',true)='1'`（:156-179）。
- PG store：`postgres-account-lifecycle.store.ts:40-57` 的 `tx()` 仅 `set_config('app.tenant_id')`，**无 app.user_id**；每状态迁移为"UPDATE + append-only audit INSERT"单事务（:163-205）；`permanentDeleteAllowed=false`、`dryRunCleanup` 永不 DELETE（:490-512）。
- Facade：`account-lifecycle.facade.ts:25` 按 mode 路由，默认 memory。
- 收敛方向：0054+ 将生命周期策略统一到双 GUC（`gcos_tenant_id()` + app.user_id / 平台双 GUC），消除 `app.platform_context` 单值分支；PG `tx()` 补 user GUC；不改冻结文件。

### 5.4 MerchantEntityBinding 持久化 — 实现齐备，默认 memory
- 表/RLS：0043 `merchant_entity_binding` ENABLE+FORCE（:107-110）。
- PG adapter：`postgres-merchant-entity-binding.ts`（get/upsert/delete，均 withTenant，ON CONFLICT(tenant_id)）；source 固定 `INTERNAL_SIMULATION`（:21/:47）。
- 接线：`identity.module.ts:69-73` 按 `readMerchantEntityBindingPersistenceMode()` 选 memory/postgres，默认 memory。

---

## 6. 双 GUC / RLS / 事务一致性基线

- **租户 GUC**：`app.tenant_id` + `app.user_id`；`withTenant()`（`db/database.module.ts:56-85`）用 `BEGIN` → `SELECT set_config($1,$2,true)`（SET LOCAL，事务作用域）→ `COMMIT`/`ROLLBACK`，池复用不泄漏。`withAuthenticatedTenant()`（:93-104）要求服务端解析 principal，校验 ULID，fail-closed。
- **平台 GUC**：0050/0052 用 `app.platform_ops_scope='1'` AND 非空 `app.platform_actor_id`（AND 双条件 fail-closed）；0032/0024 仍单值 `app.platform_context`/`app.financial_platform` → 收敛债。
- **RLS**：租户业务表普遍 ENABLE+FORCE（0001/0032/0043/0036/0050/0052/0053）；0031 outbox 例外（见 §5.2）。
- **事务一致性**：状态迁移与审计、webhook event 与 outbox intent 均在同一 `withTenant` 事务内提交（失败 ROLLBACK）。
- **精确数值/币种/幂等**：金额 NUMERIC(20,0) minor units（0052）；dedupe_key/唯一索引分散于 0024/0031/0036/0044/0051/0052/0053。
- **最小权限**：gcos_app NOSUPERUSER NOBYPASSRLS（0001），新增表普遍无 DELETE grant + append-only trigger。

---

## 7. 未完成项 / BLOCKED 标注

**BLOCKED_AUTH（需书面授权，本组不得自行闭合）**
- 权威账本 V2 Phase B：0054+ 不注册、不写 APPLIED、不改 seed（0001–0022）。
- 生产 DB / 生产 Migration / 生产 cutover：禁止；仅隔离 PG16 scratch DB 验证。
- 模式默认切 postgres（cutover）：属授权变更，本组保持默认 memory，除非 team-lead 明确授权。

**BLOCKED_EXTERNAL（外部依赖，非本组可控）**
- 真实 Provider（Airwallex 等）无凭据、无获批 corridor/主体/合同：能力全部 PENDING/NOT_LIVE；Webhook 审计的"已验证事件"来自 Mock/Sandbox 仅逻辑验证，authoritative:false。
- 真实身份资料与真实资金：不接触。

**可由内部工程闭合（Task #8 目标，待阻塞解除后实施）**
1. 0054 Webhook 审计表（append-only + FORCE RLS + 双 GUC + UNIQUE(provider_id,provider_event_id)）+ PG adapter + mode 注入。
2. 0054/0055 Outbox 表 FORCE RLS + 双 GUC 分支（或经 team-lead 批准后的平台 intent 例外）+ 跨租户负向验证。
3. 0054/0055 AccountLifecycle RLS 收敛到双 GUC + PG `tx()` 补 app.user_id。
4. MerchantEntityBinding 在隔离验证下补 Up/Down/ReUp 与跨租户负向证据（表/adapter 已存在，不改冻结 0043）。
5. 所有新增迁移在隔离 PG16 做 Up/Down/ReUp + 跨租户负向 + 重启后读取 + 事务回滚 + 唯一约束/幂等验证，原始日志落 evidence。

---

## 8. SHA256 清单（本次调查实测，未改动源文件）

| 文件 | SHA256 |
|---|---|
| `apps/api/src/db/database.module.ts` | `77fe6cff29a4e974d966f59c13fa6bf7902fb17a6103fb40e580776d5ff589b8` |
| `apps/api/src/fulfillment/fulfillment-persistence-mode.ts` | `c604381d58cb8496131890cb83abfe3182829bc781bc9aa705634d1c108f45ef` |
| `apps/api/src/identity/lifecycle-persistence-mode.ts` | `b0eb6d38e37dc6576f172fb7272de422c14c9e821b54bccd11853f65b893c4c1` |
| `apps/api/src/identity/merchant-entity-binding-persistence-mode.ts` | `d570638e0cdfddf22d288970fede4bebb01defbf8f3405deb7da9f55b169e79a` |
| `apps/api/src/ops/persistence/ops-persistence-mode.ts` | `51ade411c45fb8147f1d7da1538ea14faf88cefa96ebec3244301e0beac0a7df` |
| `apps/api/src/unified/unified-persistence-mode.ts` | `a41a1214cc452b117afdc931320e8c75885b724543bae60d9d0e364150142c8c` |
| `apps/api/src/providers/adapters/in-memory-webhook-audit.store.ts` | `6d2727c0a6139d0f7a2b5ee19deb3c01e403903ba15c22e955392331018acd79` |
| `apps/api/src/providers/providers.module.ts` | `ed29a7d2bddb8f156d4fe22f80494a0d9bda97eaf23ea95156223f60c4feadcb` |
| `apps/api/src/financial-ledger/adapters/in-memory-ledger.store.ts` | `01c4fbf35da6d736da127b21736fbc1e1ff8860b4f331de440c47cf6632848a5` |
| `apps/api/src/financial-ledger/observation/in-memory-reconciliation-read.adapter.ts` | `419fc52aa667ca159ca19489130f65fc2a2b7768d6cd68a1ea58f3045af3ee67` |
| `infrastructure/db/0052_phase33_fee_rules.sql` | `a7b904b200fedddcb3af6cfae3c4f14eb5629e319e30516795eb371f7eabd8e1` |
| `infrastructure/db/0053_phase33_subscription_lifecycle.sql` | `29e3ae1feb22a49de425dfe3122733ec28186c48e7f99f9535307d961419176f` |

原始输出见 `evidence/01_KEY_SHA256.txt`。冻结三文件哈希见 §1.1。

---

## 9. Task #8 前置状态

Task #8「Phase36数据库持久化与RLS收敛」被 Task #1（team-lead 基线总账）与 Task #2（本调查）阻塞。本文件完成 Task #2。**在 Task #1 完成前，#8 仍为 BLOCKED**，本组不越界实施；已向 team-lead 汇报并等待解除阻塞指令。实施时严格限定文件所有权：仅 `A_DATABASE/` 文档、`infrastructure/db/0054+` 新增迁移、`apps/api/src` 中 adapter/repository/persistence-mode 源码、`scripts/phase36-db-*.sh`；不改冻结历史迁移、不改冻结三文件、不跨组改文件。

---

（END OF EXISTING STATE）
