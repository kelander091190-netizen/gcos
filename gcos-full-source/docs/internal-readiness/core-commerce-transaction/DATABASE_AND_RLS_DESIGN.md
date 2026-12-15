# DATABASE AND RLS DESIGN — 数据库、事务、RLS 与迁移账本设计

工作包：`GCOS-CORE-COMMERCE-TRANSACTION-SYSTEM-COMPLETION`
基线：分支 `delivery/full-source-20261214`，HEAD `cb31952c24cb1d11064865a30fb5cb539fafd9d5`（工作区无 `.git`，改动未提交）
结论口径：全部为 **内部 MOCK_ONLY / 隔离 PG16** 证据；`COMMERCIAL_RELEASE = NOT_READY`。本文件不声称任何生产数据库状态。

---

## 1. 范围与证据来源

| 输入 | 位置 | 用途 |
|---|---|---|
| 只读现状核查 | `02_DATABASE_RLS_LEDGER_MAP.md` | 账本权威状态、11 模块持久化矩阵、§13.2 判定 |
| 授权决策请求 | `07_DECISION_REQUESTS.md`（DR-DB-01…07） | 未授权事项边界 |
| 隔离验证计划 | `08_PG16_ISOLATION_EVIDENCE_PLAN.md` | 隔离库/门控/负向设计 |
| 本轮实测日志 | `evidence/db/*.log`、`evidence/ev_api_default_suite_final.log`、`evidence/ev_browser_e2e_round2_final.log` | L1 运行证据 |

隔离环境（仅隔离，非生产）：容器 `gcos-phaseE-remediation-pg16`（PostgreSQL 16.6，`127.0.0.1:55435`）与 `gcos-phaseE-remediation-redis`（`16381`）。角色：`migadmin`（superuser/bypassrls，测试夹具与只读核查）、`gcos_app`（`rolsuper=false`、`rolbypassrls=false`，API 运行角色）。库：`gcos_test`、`gcos_phase8_e2e_pg16_rt_001`、`gcos_fee_snapshot_rls_verify_002`、`gcos_chain_verify_003`（仅本轮浏览器 E2E 用，均已存在于隔离容器）。

---

## 2. Migration Ledger 与冻结边界

| 项 | 实测 / 结论 |
|---|---|
| 权威控制源 | `infrastructure/db/postgres_migration_ledger_control_v2.sql`，SHA-256 `a1ee16cadfd03d1cfd5099338fe74d3d961128f5582d92a72a4e0a5df09c62c2`（本轮复核 MATCH） |
| 状态 | `SUCCESSOR_V2_AUTHORITATIVE`；**PHASE B NOT AUTHORIZED**（`docs/MIGRATION_LEDGER_AUTHORITY_STATUS.md`） |
| Seed 覆盖 | 仅 0001–0022；`docs/MIGRATION_EXECUTION_LEDGER_V2.md` 为派生只读视图，不是数据库状态 |
| 0001–0053 | 冻结；`infrastructure/db/*.sql` 聚合 SHA-256 `e288d18a…e754f16`（119 个 SQL，复核 MATCH）；本轮 **零修改** |
| 0052 / 0053 / 0054 / 0055 | 物理文件存在（`0052_phase33_fee_rules.sql`、`0053_*`、`0054_phase36_webhook_audit.sql`、`0055_phase36_account_lifecycle_dual_guc.sql`，均含 `.down.sql`）；**不在 Ledger V2 seed/派生视图**，属 FILE_CREATION_ONLY；0052/0053 只在隔离 PG16 验证过，**未注册权威账本、未在权威账本写 APPLIED** |
| 0043 / 0044 / 0046 | 未获授权、未执行 → `FULFILLMENT` 权威 PG 路径与 buyer 身份绑定 `BLOCKED_AUTH` |
| 新编号 | 0054 起编号「不可假设可用」；本轮**未新增任何 Migration**，相关整改只能输出 Decision Request |
| 冻结三哈希 | `session.guard.ts` `ae4ce7cd…034d7de`、`platform.guard.ts` `1f2cf6c2…1bcaa2b81`、`payment-state-machine.ts` `b2eb4b06…b09b5d9` — 本轮复核 MATCH，未改 |

本轮未执行任何 Migration Up / Down / ReUp；`gcos_test` 为已迁移的隔离测试库（137 张 public 表，本轮只读+测试读写），`gcos_chain_verify_003` 仅由浏览器 E2E 脚本与夹具写入。

---

## 3. 持久化 / 接线 / 权限矩阵（摘要）

> 表/权限为隔离 PG16 实测（`pg_class.relrowsecurity`、`has_table_privilege`），默认模式/接线为源码事实；详见 `02_DATABASE_RLS_LEDGER_MAP.md §3`。

| 模块 | 默认模式（未授权切换） | 核心表（FORCE RLS） | gcos_app 权限 | 说明 |
|---|---|---|---|---|
| Product | postgres | `product`、`file_object` | SELECT/INSERT/UPDATE | 发布闸门 `assertPublishable` 共用（P25-FIX-01 延续） |
| Cart / Quote | postgres（读 Pool；写经 SECURITY DEFINER） | `cart`、`cart_item`、`quote`、`quote_line`、`quote_access` | `quote_access` 无直连权限 | 币种白名单 `approved_currency` fail-closed（→422 `POLICY_NOT_ALLOWED`） |
| Checkout / Order | postgres（`withTenant` 单事务；`gcos_quote_order_finalize`） | `checkout_attempt`、`customer_order`、`order_item`、`order_fulfillment_bridge`、`order_access`、`quote_order_binding` | bridge 无 UPDATE；`order_access` **无 RLS** | 订单+不可变快照+桥+绑定同事务 |
| PaymentIntake | postgres（module 直连 `PostgresPaymentIntakeStore`） | `provider_event_inbox`、`payment_state`、`payment_state_transition_audit`、`payment_operation` | 无 INSERT 以外 DML 视表而定 | 权威去重（l1_key PK） |
| Fulfillment | **memory 默认**（有 `FULFILLMENT_PERSISTENCE_MODE`） | `order_fulfillment_bridge` | 无 UPDATE | 切 PG / 独立 worker 需 DR-DB-02 |
| Refund | postgres（module 硬接线） | `refund_request`、`refund_evidence_identity`、`refund_audit_log`… | **无直连权限**（仅 definer） | 写链在本轮 MOCK_ONLY 路径被冻结为 422（见 `REFUND_DISPUTE_INTEGRATION.md`） |
| Dispute / Ops | **memory 默认**（`OPS_PERSISTENCE_MODE`，PG 原子路径存在） | `ops_dispute`、`ops_dispute_evidence`、`ops_audit_entry`、`ops_outbox_entry` | dispute SELECT/INSERT/UPDATE | **无 RLS**（平台作用域 + definer 设计） |
| Ledger | postgres（`PostgresLedgerStore`，OBSERVED_ONLY） | `journal`、`journal_line`、`financial_event`、`financial_reversal_state` | **无直连权限**（仅 definer） | 无真实资金入账；`journal` 本轮实测 0 行 |
| Outbox | **memory 默认**（`OPS_OUTBOX_MODE`） | `ops_outbox_entry` | 无 UPDATE | 切 PG 需 DR-DB-03 |

双 GUC：租户侧 `app.tenant_id` + `app.user_id`（`apps/api/src/db/database.module.ts:56-82` `withTenant()` → `BEGIN` → `set_config(...,true)` 事务级 SET LOCAL → `COMMIT/ROLLBACK`）；平台侧 `fee_snapshot` 策略使用 `owner_scope='TENANT' AND tenant_id=gcos_tenant_id()` 或 `owner_scope='PLATFORM' AND app.platform_ops_scope='1'` + 非空 `app.platform_actor_id`（`0052_phase33_fee_rules.sql:93-106`）。旧单 GUC `app.platform_context='1'` 仍存在于历史迁移（0032/0038/0041/0042），命名收敛属技术债（DR-DB-06，需新编号设计，未实施）。

---

## 4. RLS 负向实测（gcos_app，2026-12-15T17:0x UTC，隔离 `gcos_chain_verify_003`）

完整原文：`evidence/db/ev_neg_rls_probes.log`；脚本：`evidence/db/neg_rls_probes.sh`（可复现）。租户 A `01M9XAAQ7R9531XM6G2DDZJZ2V`（最终 E2E 订单 `GC-20261215-C22D7498`），租户 B `01M9XA1DW6C70VQJ6RP8BH9H2C`（`GC-20261215-4359BA5B`）。

| 编号 | 探针（actor=gcos_app） | 预期 | 实测 | 判定 |
|---|---|---|---|---|
| NEG-01 | 不设 `app.tenant_id` 读 `customer_order` | 0 行 fail-closed | `visible_rows=0` | PASS |
| NEG-02 | GUC=A 读 `customer_order` | 仅 A；B 不可见 | `total_visible=1 tenant_b_visible=0` | PASS |
| NEG-03 | GUC=A 逐表统计 `tenant_b_visible`（`customer_order` `order_item` `delivery_entitlement` `order_fulfillment_bridge` `fee_snapshot` `provider_event_inbox` `payment_state` `product` `store`） | 全 0 | 全部 `tenant_b_visible=0`（可见行数：1/1/1/1/0/2/1/1/1） | PASS |
| NEG-03b | `quote_order_binding`、`financial_event` 直读 | 拒绝 | `permission denied for table` | PASS（grant 层） |
| NEG-04 | GUC=A `UPDATE customer_order … WHERE order_no=<B 订单>` | 0 行 | `rows_updated=0`；管理员复核 B 订单 `status=paid updated_at` 未变 | PASS |
| NEG-05 | GUC=A `INSERT order_fulfillment_bridge (tenant_id=B)` | RLS WITH CHECK 拒绝 | `ERROR: new row violates row-level security policy for table "order_fulfillment_bridge"`；管理员复核 0 行；对照（同 SQL 换 tenant_id=A、真实 A 订单三元组、ROLLBACK）越过 RLS 后仅触发既有唯一约束 `order_fulfillment_bridge_order_uq` | PASS |
| NEG-06 | GUC=A 读 `refund_request` | 拒绝 | `permission denied for table refund_request` | PASS（grant 层） |
| NEG-07 | GUC=A 读 **无 RLS** 表 | — | `order_access`：`total_visible=7 tenant_b_visible=1`（**跨租户可见**，gcos_app 具备 SELECT/INSERT/UPDATE/DELETE）；`ops_dispute`/`ops_dispute_evidence` `relrowsecurity=false`（当前 0 行） | **FINDING DB-ISO-01** |
| NEG-08 | GUC=不存在租户 `01ZZZ…` | 0 行 | `visible_rows=0` | PASS |
| NEG-09 | 管理员基线 | 参考 | `customer_order=7`、`order_access=7` | 参考 |

**FINDING DB-ISO-01（已记录，未擅改）**：`order_access`（列 `token_hash, order_no, order_id, tenant_id, created_at`）、`ops_dispute`、`ops_dispute_evidence` 无行级安全（`relrowsecurity=false`、`relforcerowsecurity=false`、0 条策略），而 `gcos_app` 对 `order_access` 拥有完整 DML、对 `ops_dispute` 拥有 SELECT/INSERT/UPDATE。实测在租户 A GUC 下 `gcos_app` 可读到 7 条 `order_access`（含租户 B 1 条）以及其 `token_hash`。风险边界：`token_hash` 为订单访问凭据摘要，正常 API 路径以 `token_hash` 等值查询（持有凭据者才命中），并非直接泄露明文凭据；但在 API 进程被攻破/存在未带租户过滤的查询时，RLS 不提供第二道防线。修复需**新增 Migration**（给三表启用 RLS FORCE + 策略，或收紧 `gcos_app` 对 `order_access` 的授权），本轮按边界**只能输出 Decision Request**（见 §6 DR-ISO-01），不计入 PASS。

另：`ops_dispute` / `ops_dispute_evidence` 无 RLS 在 `02` 号报告中已被归为「平台作用域 + SECURITY DEFINER」的已记录例外；本轮实测确认其在隔离库 0 行、无法用数据证明/否证跨租户读取，仅按元数据记录。

---

## 5. 事务边界（八条，摘要；详表见 `CORE_TRANSACTION_ARCHITECTURE.md §4`）

| # | 边界 | 实现形态 | 原子性判定 |
|---|---|---|---|
| 1 | Quote 消费 + Order 创建 | 单 `withTenant` 事务 + `gcos_quote_order_finalize`（CAS+消费+建单） | 单库事务（gated runtime 实测） |
| 2 | Order 创建 + PaymentIntent 本地记录 | 同一 checkout 事务 + payment-intake postgres 存储 | 单库事务（部分）+ 真实 Provider 创建 Intent 属授权缺口 |
| 3 | Payment Event + State + Audit | `commitIntake` 单事务（inbox/state/audit 同事务） | 单库事务（E2E 实测 2 inbox + 1 captured + state=succeeded + audit 2） |
| 4 | Payment 成功 + Order Paid | `order-settlement-ledger.adapter.ts` 单 `withTenant`：`casOrderToPaid`→entitlement→bridge→financial_event→binding→transition→audit | 单库事务（E2E 实测 paid+entitlement+fulfilled+financial_event） |
| 5 | Order Paid + Fulfillment Task | 同事务内推进 `order_fulfillment_bridge`（约定事实）；独立 FulfillmentRepository 仍 memory 默认 | 同事务桥推进；独立 worker 未启用 |
| 6 | Refund Case + 额度锁定 | `withOrderItemLock` 行锁 + `refund_request` 约束（隔离件 gated） | 单库事务 + 行锁；本轮 MOCK_ONLY 写链 422 冻结 |
| 7 | Refund 执行结果 + Ledger Reversal | `OBSERVED_ONLY`，`journalId=null`，幂等/补偿设计 | 无真实入账（DR-DB-04） |
| 8 | Dispute 状态 + Audit + Outbox | PG atomic 路径存在（单事务），但默认 `ops=memory` | 默认非持久化（DR-DB-03） |

未发现「一连串普通 HTTP 请求冒充原子提交」的正面证据。

---

## 6. 门控运行结果（本轮 team-lead 亲跑，日志逐字节归档）

| 套件 | 命令要点 | 目标库 | 结果 | 日志 |
|---|---|---|---|---|
| 默认 API 全套 | `vitest run`（无 gated 变量） | 无 DB（memory/桩） | 198 文件：178 passed / 20 skipped；用例 1286 passed / 215 skipped（1501） | `evidence/ev_api_default_suite_final.log` |
| `RUN_DB_TESTS=1` gated 套件（13 文件） | `RUN_DB_TESTS=1 TEST_DATABASE_URL=postgres://migadmin:***@127.0.0.1:55435/gcos_test?sslmode=disable APP_DB_PASSWORD=***` | `gcos_test` | 13 文件 PASS；108 passed / 2 skipped（110）；exit 0 | `evidence/db/ev_run_db_tests_gcos_test.log` |
| Unified PG 集成 | `UNIFIED_PG_RUNTIME=1 UNIFIED_PG_PORT=55435` | `gcos_phase8_e2e_pg16_rt_001` | 8/8 passed；exit 0 | `evidence/db/ev_unified_pg.log` |
| FeeSnapshot RLS 持久化 | `FEE_SNAPSHOT_PERSISTENCE_MODE=postgres FEE_SNAPSHOT_PG_RUNTIME=1 …_DATABASE=gcos_fee_snapshot_rls_verify_002` | `gcos_fee_snapshot_rls_verify_002` | 12/12 passed；exit 0 | `evidence/db/ev_fee_snapshot_rls_pg.log` |
| Buyer 下单运行时（gated） | `GCOS_RT_INTEGRATION=1 GCOS_BUYER_SESSION_SCHEMA=1`（2 文件） | `gcos_chain_verify_003` | 8/8 passed；exit 0 | `evidence/ev_buyer_runtime_gated_final.log` |

`RUN_DB_TESTS` 套件内被跳过 2 条：依赖 `RUN_S3_TESTS/RUN_SCAN_TESTS` 的 S3/ClamAV 分支未开启（本环境无 MinIO/ClamAV，`BLOCKED_EXTERNAL`），**不计 PASS**。`gcos_test` 中 `clients`/S3 相关测试不在本次运行范围内。

---

## 7. 未闭合项与授权请求（不伪造、不越权）

| 项 | 状态 | 说明 |
|---|---|---|
| 0052–0055 账本注册 / Phase B / 生产执行 | **BLOCKED_AUTH**（DR-DB-01） | 仅在隔离 PG16 验证；权威账本未更新 |
| 0043 / 0044 / 0046 | **BLOCKED_AUTH** | 未执行 → Fulfillment PG 权威、buyer 身份绑定未闭合 |
| Fulfillment 默认切 PG + 独立 worker | **BLOCKED_AUTH**（DR-DB-02） | 默认仍 memory |
| Ops / Outbox 默认切 PG | **BLOCKED_AUTH**（DR-DB-03） | 默认仍 memory |
| Ledger 真实 reversal posting | **BLOCKED_AUTH**（DR-DB-04） | OBSERVED_ONLY，`journalId=null` |
| RLS 补强 `order_access` / `ops_dispute` / `ops_dispute_evidence` | **DR-ISO-01（新，待授权）** | 需新增 Migration 编号，未实施；FINDING DB-ISO-01 |
| 双 GUC 收敛 | DR-DB-06 | 需新编号设计 |
| 默认仍 memory 的在线 cutover | 未授权 | 禁非原子双写冒充原子 |

> 本文件所有「PASS」仅指隔离 PG16 / 内存模式下的工程验证；不代表生产数据库、真实资金或商业就绪。
