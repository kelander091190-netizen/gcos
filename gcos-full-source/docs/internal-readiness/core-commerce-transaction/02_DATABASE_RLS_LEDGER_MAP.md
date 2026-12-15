# 02 数据库持久化 / 事务 / RLS / Migration Ledger 现状核查
## GCOS-CORE-COMMERCE-TRANSACTION-SYSTEM-COMPLETION — Task #67（db-lead，只读）

- 阶段：调查阶段，**只读**。未改任何源码/Migration/配置/账本；未连生产 DB；未执行任何 Migration Up/Down/ReUp。
- 权威源：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`（GitHub 副本禁反向覆盖）。
- 任务书基线 HEAD：`cb31952c24cb1d11064865a30fb5cb539fafd9d5`（`delivery/full-source-20261214`）；本地工作区无 `.git`，HEAD 按 team-lead / 00 基线记录，未本地核验。
- 证据等级定义（全文统一）：
  - **L1 隔离库实测**：在隔离 PG16 scratch DB 上真实执行/查询所得原始输出（本轮实查 `gcos-phaseE-remediation-pg16:55435 / gcos_test`，57/57 UP，PASS 证据）。
  - **L2 源码行号实证**：真实源码/migration 文件行号可读、可推理，但无隔离库端到端断言。
  - **L3 仅文件/历史报告存在**：只有 migration 文件或历史报告声明，当前无隔离运行态证据。**不判为完成**。
- `COMMERCIAL_RELEASE=NOT_READY` 保持；SKIP/INTERNAL_SIMULATION/MOCK_ONLY/OBSERVATION_ONLY 一律不计真实商业能力。

---

## 1. Migration Ledger 权威状态与冻结边界

| 项 | 实测值 | 证据等级 | 结论 |
|---|---|---|---|
| 权威控制源 | `infrastructure/db/postgres_migration_ledger_control_v2.sql` | L2 | `docs/MIGRATION_LEDGER_AUTHORITY_STATUS.md:12-14` 声明 SHA `a1ee16ca…09c62c2` |
| 控制源 SHA-256 实测 | `a1ee16cadfd03d1cfd5099338fe74d3d961128f5582d92a72a4e0a5df09c62c2` | L1 | 本轮 `sha256sum` 实测，与声明 **MATCH** |
| 派生视图 | `docs/MIGRATION_EXECUTION_LEDGER_V2.md` | L2 | `:1-5` 明确"derived read-only view…not database state" |
| 状态 | `SUCCESSOR_V2_AUTHORITATIVE`；PHASE B **NOT AUTHORIZED** | L2 | `MIGRATION_LEDGER_AUTHORITY_STATUS.md:5,81` |
| 历史源 | `postgres_migration_ledger_control.sql` = HISTORICAL NOT AUTHORITATIVE | L2 | 同文件 `:28-36` |
| 基座扩展 | `postgres_migration_ledger_control_v2_baseline_extension.sql` | L2 | `EXTENSION ONLY…NOT EXECUTED BY THIS FILE`（`:2-5`）；`--restore-baseline` 模式专用，SHA `caf9dd9e…848b5` |
| Ledger seed 覆盖 | 仅 **0001–0022**（24 行：22 UP + 24 DOWN，含 0013 patch / 0014a） | L2 | `MIGRATION_EXECUTION_LEDGER_V2.md` 表全部行；控制源 `:28` "Single authoritative registry for 0001-0022" |

### 1.1 冻结边界核验（与 00 基线一致，MATCH）

| 对象 | 00 基线期望 SHA | 本轮实测 | 判定 |
|---|---|---|---|
| `apps/api/src/auth/session.guard.ts` | `ae4ce7cd…034d7de` | `ae4ce7cd…034d7de` | MATCH |
| `apps/api/src/platform/platform.guard.ts` | `1f2cf6c2…1bcaa2b81` | `1f2cf6c2…1bcaa2b81` | MATCH |
| `packages/contracts/src/payment-state-machine.ts` | `b2eb4b06…b09b5d9` | `b2eb4b06…b09b5d9` | MATCH |
| `infrastructure/db/*.sql` 聚合（`cd db && sha256sum *.sql \| sha256sum`） | `e288d18a…e754f16` | `e288d18a…e754f16` | MATCH |

### 1.2 0001–0053 冻结 & 0054+ 编号可用性

- 0001–0053 文件连续存在（`.sql` + `.down.sql`；0013 有 base+patch；0014a 归位 0013 之后 rank2）。冻结聚合哈希 MATCH，**本核查不修改**。
- 0054/0055 物理文件已存在：`0054_phase36_webhook_audit.sql`、`0055_phase36_account_lifecycle_dual_guc.sql`（各含 `.down.sql`）；**二者均不在 Ledger V2 seed/派生视图内**（grep `0054|0055` 于 ledger 文档与控制源均 0 命中）→ 属 FILE_CREATION_ONLY / 未注册账本 / PHASE B 未授权。
- **结论：0054/0055 不能视为"编号已授权可用"**；任何新 Migration 只能输出 **Decision Request**，不得注册权威账本、不得写 APPLIED、不得生产执行。

---

## 2. 事务辅助设施：`withTenant`

- `apps/api/src/db/database.module.ts:56-82`：`withTenant()` 获取 client → `BEGIN`(:69) → `set_config('app.tenant_id',…,true)`(:71) + 可选 `app.user_id`(:74) → `COMMIT`(:77) / `ROLLBACK`(:80) → `release`。SET LOCAL 事务级，提交/回滚自动复原，无连接池上下文泄漏。
- 这是绝大多数单模块事务边界的统一底座（证据等级 L2；隔离库跨租户负向见 §4）。

---

## 3. 11 模块持久化 / 接线 / RLS / 双 GUC / gcos_app 权限矩阵

> 表与权限为**本轮隔离 PG16 实测**（`gcos_test` 57/57 UP，`\d`/`pg_class`/`has_table_privilege` 查询，L1）；默认模式与接线为源码行号（L2）。

| 模块 | 默认模式 | Repository/Adapter 真接线 | 核心表（FORCE RLS） | gcos_app 权限（sel/ins/upd） | 双 GUC / 例外 | 证据等级 |
|---|---|---|---|---|---|---|
| Product | postgres（无 mode，Pool 直连） | `product.service.ts` Pool 查询；无独立 repository.ts | `product` (t/t)、`file_object` (t/t) | t/t/t | 租户 `app.tenant_id` | L1+L2 |
| Cart | **postgres**（module 硬接线） | `cart.module.ts:17-19` `PostgresCartCatalog/Quotes/Repository` useClass | `cart`(t/t)、`cart_item`(t/t) | t/t/t | 租户 `app.tenant_id` | L1+L2 |
| Quote | 读多走 Pool；写经 SECURITY DEFINER facade | `gcos_quote_order_finalize` 等（`0013_quote_fee.sql:274+`）；`quote_access` 无直连 | `quote`(t/t)、`quote_line`(t/t)、`quote_access`(**f/f，无 gcos_app 权限**) | quote t/t/f；quote_access **f/f/f**（仅 definer） | quote_access 走 SECURITY DEFINER owner (`gcos_s1_owner`) | L1+L2 |
| Checkout | 写经 withTenant 单事务；`checkout_attempt` 真 PG | `buyer-checkout.service.ts:179` withTenant；`:384` `gcos_quote_order_finalize` | `checkout_attempt`(t/t)、`customer_order`(t/t)、`order_fulfillment_bridge`(t/t) | t/t/t；bridge t/t/f | 租户 `app.tenant_id`+`app.user_id` | L1+L2 |
| Order | postgres（Pool + definer） | `buyer-checkout.service.ts` / order 模块 | `customer_order`(t/t)、`order_fulfillment_bridge`(t/t) | customer_order t/t/t | 租户双 GUC | L1+L2 |
| PaymentIntake | **postgres**（module 直接 `new PostgresPaymentIntakeStore`） | `payment-intake.module.ts:33-35` | `provider_event_inbox`(t/t)、`payment_state`(t/t)、`payment_state_transition_audit`(t/t)、`payment_operation`(t/t) | inbox/state/audit/operation = t/t/f | 租户 `app.tenant_id`；UNKNOWN COMMIT 语义（`:9-14`） | L1+L2 |
| Fulfillment | **memory 默认**（有 mode，未切） | `fulfillment.module.ts:24-29` `readFulfillmentPersistenceMode()==='postgres'?postgres:memory`；`FULFILLMENT_ORDER_AUTHORITY` 仍 InMemory(`:31`) | `order_fulfillment_bridge`(t/t) | t/t/f | 租户双 GUC；切换需授权 | L1+L2 |
| Refund | **postgres**（module 硬接线） | `refund.module.ts:49-51` `PostgresRefundRepository` / `PostgresEntitlementRevocationAdapter`；REFUND_LEDGER 注入(`:63-65`) | `refund_request`(t/t)、`refund_evidence_identity`(t/t) | **f/f/f**（仅 definer，`0025`） | 租户锁 `withOrderItemLock`（AsyncLocalStorage） | L1+L2 |
| Dispute | memory 默认（PG 路径存在） | `ops.module.ts:88` useExisting InMemoryDisputeRepository；PG bundle(`:123-124`)；atomic `PostgresOpsStore` | `ops_dispute`(**f/f**)、`ops_audit_entry`(f/f)、`ops_outbox_entry`(f/f) | dispute/audit t/t/…；outbox t/t/f | **非 FORCE RLS**（平台作用域 + SECURITY DEFINER）；切换需授权 | L1+L2 |
| Ledger | **postgres**（module 直接 Pool） | `financial-ledger.module.ts:20-41` `PostgresLedgerStore` / posting / settlement / recovery | `journal`(t/t)、`journal_line`(t/t)、`financial_event`(t/t)、`financial_reversal_state`(t/t) | **f/f/f**（仅 definer，`0024`） | 租户 `app.tenant_id`；OBSERVATION_ONLY，无真实资金 | L1+L2 |
| Outbox | memory 默认（有 mode） | `ops.module.ts:92` InMemoryOutboxRepository；`PostgresOutboxWriter` 存在；`OPS_OUTBOX_MODE` | `ops_outbox_entry`(**f/f**，无 RLS) | t/t/f | **documented platform-intent exception**；SECURITY DEFINER claim/mark（`0031:57/98`） | L1+L2 |

> 关键例外（隔离库实测 L1）：`quote_access`、`financial_event`、`journal`、`journal_line`、`financial_reversal_state`、`refund_request`、`refund_evidence_identity` 对 gcos_app **无直接权限**，全部经 `SECURITY DEFINER` 函数受控访问——这是有意的 least-privilege 设计，不是"缺授权"缺陷。`ops_*` 与 `ops_outbox_entry` **非 FORCE RLS**，属平台作用域/已批准例外。

### 3.1 双 GUC 命名一致性

- 租户侧：`app.tenant_id` + `app.user_id`（`database.module.ts:71/74`；表策略 `gcos_tenant_id()`）统一。
- 平台侧 `fee_snapshot`（L1 实测策略 `fee_snapshot_scope_isolation`）：`(owner_scope='TENANT' AND tenant_id=gcos_tenant_id()) OR (owner_scope='PLATFORM' AND app.platform_ops_scope='1' AND 非空 app.platform_actor_id)`（`0052_phase33_fee_rules.sql:93-106`）——**新式双 GUC，fail-closed**。
- 旧式单 GUC `app.platform_context='1'` 仍存于 `0032:162/175`、`0038:53/61`、`0041:53-61`、`0042:60`；`app.financial_platform` 于 0024。命名不统一，属收敛技术债（需 Decision Request 才能改历史冻结迁移；只能新增 0056+ 设计）。

---

## 4. 任务书 §13.2 八条事务边界逐项判定

> 判定口径：**单库事务**=单一 `withTenant`/`BEGIN…COMMIT` 内完成且隔离库有实测；**可靠事件/Outbox**=跨领域靠 outbox/幂等/补偿而非单库原子；**仅 HTTP 串联**=普通 HTTP 请求串接，无原子性（任务书明令禁止冒充）；**缺失**=无实现。

| # | 边界 | 判定 | 源码/迁移路径:行号 | 隔离库实测 | 是否需 Decision Request |
|---|---|---|---|---|---|
| 1 | Quote 消费 + Order 创建 | **单库事务**（隔离实测 PASS） | `buyer-checkout.service.ts:179` withTenant；`:384` `gcos_quote_order_finalize($1..$10)`（原子 CAS+消费+建单）；函数 `0013_quote_fee.sql:274+` / patch `0013_quote_access_write.patch.sql` | `buyer-checkout.runtime.integration.test.ts` + A_DATABASE PG16 PASS=61（D7 依赖链已补 catalog） | 否（已实现）；真实资金/Provider 仍授权阻断 |
| 2 | Order 创建 + PaymentIntent 本地记录 | **单库事务（部分）+ 授权缺口** | `buyer-checkout.service.ts:270` checkout_attempt 插入与订单同 withTenant；`payment-intake.module.ts:33-35` PaymentIntakeStore=postgres；`order-binding` useClass | payment-intake 隔离套件 gated（需 TARGET_DB）；`order_expected` 测试存在 | 否（内部）；真实 Provider 创建 Intent = C 授权 |
| 3 | Payment Event + Payment State + Audit | **单库事务**（隔离实测 PASS） | `postgres-payment-intake.store.ts:312-339` `commitIntake` BEGIN/set_config/`commitIntakeInTransaction`/COMMIT；事务内 `:757` provider_event_inbox、`:820` payment_state、audit 见 `:367-390`；UNKNOWN COMMIT 语义 `:9-14,324-345` | `P6/P8` outbox evidence + payment-intake PG16 gated 套件 | 否；本边界已按 UNKNOWN 语义实现 |
| 4 | Payment 成功 + Order Paid | **单库事务**（隔离实测 PASS） | `order-settlement-ledger.adapter.ts:60-205` 单 withTenant 内：`casOrderToPaid`(:75)→`ensureEntitlement`→`advanceBridge`→`recordFinancialEvent`→`recordOrderBinding`→`transitionEvent`→audit；`ClientSettlementTransaction` | `financial-ledger/tests/order-settlement-transaction.test.ts:179` "commits order CAS, entitlement, bridge, event, transition, idempotency and audit in one transaction"；`:272/:317` 回滚断言 | 否；仅 ZERO_FEE OBSERVATION_ONLY，真实收费授权 |
| 5 | Order Paid + Fulfillment Task | **同一单库事务内推进 bridge**（bridge 是履约事实载体；独立 FulfillmentRepository 仍 memory 默认） | `order-settlement-ledger.adapter.ts:447` `UPDATE order_fulfillment_bridge`；`fulfillment.module.ts:24-31` FULFILLMENT_REPOSITORY memory 默认、ORDER_AUTHORITY InMemory | `order-settlement-transaction.test.ts` bridge 回滚断言；bridge FORCE RLS L1 实测 | **是**（若要切 fulfillment 默认 postgres / 建独立 task worker） |
| 6 | Refund Case + 额度锁定 | **单库事务 + 行锁**（隔离套件 gated） | `refund.service.ts:91` `requestRefund` → `:152` `withOrderItemLock`；`postgres-refund.repository.ts:379-393` withTenant+`lockItem`；`0025_refund_lifecycle.sql:245-262` refund_request 唯一/检查约束 | `internal-platform-completion/phase4-runtime/P0_A_REFUND_E2E_PG16_EVIDENCE.json` | 否（内部已实现）；真实资金授权 |
| 7 | Refund 执行结果 + Ledger Reversal | **可靠事件/补偿设计 + OBSERVATION_ONLY**（reversal 未真实入账） | `refund.service.ts:754-825` `finalizeSuccess` → `ledger.postRefundSucceeded` → `entitlement.revokeAllForFullRefund`；`refund-ledger-integration.service.ts:111-146` OBSERVED_ONLY，journalId=null，缺原始 journal 时拒绝(`:133-139`) | `refund-ledger-integration.test.ts`；隔离退款 E2E | **是**（真实 reversal posting / journal 需授权；当前 OBSERVATION_ONLY） |
| 8 | Dispute 状态 + Audit + Outbox | **单库事务（PG atomic 路径），但默认 ops=memory** | `postgres-ops-store.ts:99-103` 注释及 `:209-266` `createDispute`（业务+audit `:236`+outbox `:260` 同事务 COMMIT `:262`）；`ops.module.ts:88/92` 默认 InMemory；`P6_A` 证据 | `P6_A_OUTBOX_SAME_TX_PG16_evidence.json` verdict=PASS；`P7_A_OPS_ATOMIC_PG16.evidence.json` result=PASS step_count=34 | **是**（切 OPS_PERSISTENCE_MODE/OUTBOX_MODE 默认 postgres 需授权） |

### 4.1 任务书硬约束核对

> 原文："不允许跨模块通过一连串普通 HTTP 请求假装具有数据库原子性。对无法使用单数据库事务的跨领域流程，必须使用可靠事件、Outbox、幂等消费者和补偿流程。"

- 边界 1/3/4/6/8（PG 路径）均为**真单库事务**，非 HTTP 串联（L1/L2）。
- 边界 5 以 bridge 更新承载履约事实（同事务），独立 fulfillment worker 未启用——不是 HTTP 假装原子。
- 边界 7 采用 OBSERVED_ONLY + journalId=null + 幂等/补偿设计，符合"无法单库时用可靠事件/补偿"，但**尚未真实入账**。
- 未发现"一连串普通 HTTP 请求冒充原子提交"的正面证据；但 Dispute/Outbox 默认 memory 路径下 audit+outbox 是内存态，属未启用 PG 原子路径（非原子性冒充，而是能力未启用）。

---

## 5. 缺口与 Decision Request 清单

### 5.1 可内部闭合（不改冻结边界、不切默认、不注册账本）
- `fulfillment` / `ops` / `webhook-audit` / `unified(SUB/USAGE)` 的 mode 默认值保持 memory；补 fail-closed 一致性测试与文档，**不切默认**（切默认属授权）。
- 补 `quote_access` 等 definer-only 表的负向测试覆盖（当前无隔离跨租户断言）。
- `PROVIDER_ACCOUNT_PERSISTENCE_MODE` 硬编码 env（`providers.module.ts:51`）抽独立 fail-closed mode 文件。

### 5.2 需 Decision Request（授权）
1. 0052/0053/0054/0055 权威账本注册 / Phase B 启用 / 生产执行。
2. 边界 5：fulfillment 默认切 postgres + 独立履约 task worker。
3. 边界 8：OPS_PERSISTENCE_MODE / OPS_OUTBOX_MODE 默认切 postgres（durable atomic ops）。
4. 边界 7：真实 Ledger reversal posting / journal（当前 OBSERVATION_ONLY）。
5. 真实 Provider / 真实资金 / MFA enforce / 生产部署。
6. 旧 GUC（`app.platform_context`、`app.financial_platform`）→双 GUC 收敛：需新增 0056+ 迁移设计（本阶段只出 Decision Request，不执行、不改冻结迁移）。

### 5.3 完全缺失（连实现都没有）
- 本核查**未发现核心交易域"连表/Repository 都没有"的硬缺口**；缺口集中于"默认未启用 PG/原子路径"与"未授权注册账本/真实资金"。
- 真实资金结算/退款入账（reversal journal）是有意 OBSERVATION_ONLY，不计为已实现商业能力 → 归入 §5.2 授权项，不冒称 PASS。

---

## 6. 纪律与证据边界
- 本文件为只读核查；所有 L1 数据来自隔离 scratch DB（`gcos-phaseE-remediation-pg16:55435 / gcos_test`，57/57 UP），**不等于**权威账本注册或生产执行。
- 冻结三文件 + SQL 聚合哈希 MATCH 00 基线；未修改。
- 历史报告 PASS（P6/P7/P8 等）仅作辅助，当前默认模式以源码（L2）+ 隔离库（L1）为准；SKIP/gated 不计 PASS。
- 与 `01_TRANSACTION_DOMAIN_MAP.md`（backend-lead）、`00_BASELINE_AND_BOUNDARIES.md` 口径一致；跨域判定以各组独占文件为准。
