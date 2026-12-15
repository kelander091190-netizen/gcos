# BASELINE_AND_REUSE_MATRIX — 售后运营与租户安全复用水位矩阵

- 工作包：`GCOS-AFTERSALES-OPERATIONS-AND-TENANT-SECURITY-CLOSURE-001`（P0，ChatGPT 独立审计）· Task #74
- 负责人：w3-lead
- 性质：**只读盘点 + 写本文件**；未改任何业务源码 / Migration / DB / 配置，未连生产
- 权威开发源：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
- 基线：远端 `delivery/full-source-20261214` HEAD `1ca62e7aebbdae7261c71a1fb2af68eb08621251`；`main` `aeeb3afde795c2aa420bf9b8df99c031f2bffa6c`（未提供合并/强推/PR，本轮不操作 Git）
- 输入基线：`AGENTS.md`、`docs/MIGRATION_LEDGER_AUTHORITY_STATUS.md`、`docs/MIGRATION_EXECUTION_LEDGER_V2.md`、`docs/internal-readiness/core-commerce-transaction/` 最终报告与 `EVIDENCE_INDEX.md`
- 证据口径：测试数字引用上一工作包 `evidence/ev_api_default_suite_final.log`（API 1286 passed/215 skipped，178 文件 passed/20 skipped）、`evidence/db/ev_run_db_tests_gcos_test.log`（108 passed/2 skipped，13 文件）等**已归档日志**；本轮未重跑，故凡未经这些日志或源码直接支撑者标 `UNKNOWN`，不猜测。

## 0. 判定口径（六类）

| 类别 | 含义 |
|---|---|
| ①已完成且测试充分 | 源码 + 真实端点 + 测试日志均支撑，非 SKIP/Mock 冒充 |
| ②已有代码但未接线 | 领域代码/服务存在，但无 HTTP 入口或未被上层调用 |
| ③有 PG Repository 但默认 Memory | 存在 Postgres 适配器，但运行时默认 memory/shadow，权威仍是进程内 |
| ④有状态机但缺业务入口 | 状态机/领域函数存在，缺创建/流转的 controller 或 UI |
| ⑤有接口缺 UI | 后端端点存在，前端无对应真实页面（或仅示例展示页） |
| ⑥有 UI 但接口不存在 | 前端有页面/入口，后端无对应真实路由（页面为 BLOCKED/示例态） |

> 关键区分："已有代码"≠"真实可运行链路"。持久化默认模式、是否 fail-closed、是否进迁移权威账本，是判定主线。

---

## 1. 迁移账本权威边界（先声明，防止越界）

- 权威控制源：`infrastructure/db/postgres_migration_ledger_control_v2.sql`（SHA `a1ee16ca…`，见 `MIGRATION_LEDGER_AUTHORITY_STATUS.md:12-14`）；派生视图 `MIGRATION_EXECUTION_LEDGER_V2.md`（`:16-17`）；执行器 `scripts/migration_ledger_executor_v2.py`/`successor.py`（`:19-21`）。状态 `SUCCESSOR_V2_AUTHORITATIVE`（`:5`），**不并存**（`:56-64`）。
- 旧 ledger/控制源为历史，**不得作权威**（`:28-52`）；旧 APPLIED 不得静默重写（`:68-73`）；阶段 A 不连库（`:73`）。
- V2 ledger 列 0001–0022 共 24 UP + 24 DOWN（`MIGRATION_EXECUTION_LEDGER_V2.md:9-56`）；`0052`–`0055` 仅文件存在、未注册未执行（`TRANSACTION_DOMAIN_GAP_MATRIX.md §5:7`）——**本工作包任何新 Migration（如 DB-ISO-01）必须走 V2 注册 + DR 授权，不得假设编号可用**。
- `COMMERCIAL_RELEASE = NOT_READY` 不变（AGENTS.md 产品不变量 4/11、阶段 A 边界）。

---

## 2. 逐文件复用矩阵（六类）

### 2.1 ① 已完成且测试充分

| 文件/符号 | 真实链路证据 | 证据来源 |
|---|---|---|
| `packages/contracts/src/payment-state-machine.ts`（`stateOf`/`fact.to` 唯一出口，`:102/:499`） | 冻结文件；T21 一致性测试 `payment-state-machine.test.ts:293-299` | 源码 + 本轮 sha256 `b2eb4b06…` MATCH 基线 |
| `apps/api/src/payment-intake/payment-intake.module.ts:34-36`（`PAYMENT_INTAKE_STORE` → `PostgresPaymentIntakeStore`） | 默认即 PG，非 Memory；`payment-intake.service.ts` 消费幂等写入 | 源码 + EVIDENCE_INDEX §2 `ev_unified_pg.log` 8/8、§3 默认套件 |
| `apps/api/src/payment-intake/payment-worker.ts:21 PaymentRecoveryWorker.tick` + `runtime/recovery-runtime.controller.ts:21 POST internal/payment-events/worker/run-once` | Worker/T-reap 恢复有 run-once 入口，`phase36-async-closure.test.ts:92-93` 验"仅 fact.to=succeeded+CANDIDATE 结算一次，迟到/重复不二次履约" | 源码 + EVIDENCE_INDEX §3 |
| `apps/api/src/refund/refund.module.ts:49-51`（`REFUND_REPOSITORY`→`PostgresRefundRepository`、`REFUND_ENTITLEMENT_REVOCATION`→PG） | R2 生产接线，退款持久化/权益撤销为 PG（Migration 0025 DEFINER）；Mock adapter 仅退款渠道 | 源码；`tests/refund-ledger-integration.test.ts`、`refund-policy-b.test.ts`；EVIDENCE_INDEX §3 |
| `apps/api/src/financial-ledger/domain/*`（journal/financial-event/idempotency/approval-and-period-lock） | append-only 账本 + approval/period-lock 领域测试 `approval-and-period-lock.test.ts` | 源码 + EVIDENCE_INDEX §2/§3 |
| `apps/api/src/order/public-order.controller.ts:17-41`（公开店铺/products/detail）+ `order.service.ts:176-241` | 买家 guest 可读、Category Policy + Product Publish 决定可见性；E2E 36 PASS | EVIDENCE_INDEX §1 浏览器 E2E 36/0 |
| `apps/web/src/lib/w3/api.ts:723-727 getPublicStoreProducts` + `apps/web/src/app/(buyer)/s/[slug]/page.tsx:28` | 公开店铺页真实 API、不回落 demo | 源码 + EVIDENCE_INDEX §1 截图 |

### 2.2 ② 已有代码但未接线

| 文件/符号 | 缺口 | 证据 |
|---|---|---|
| `apps/api/src/refund/services/refund-ledger-integration.service.ts`、`refund.evidence.ts` | 证据链闭合逻辑存在，但退款写链仍 422 冻结（`refund.service.ts:114-141 REFUND_AUTHORITATIVE_EVIDENCE_MISSING`） | 源码；`FINAL_DELIVERY_REPORT.md §4:3`、`TRANSACTION_DOMAIN_GAP_MATRIX.md §5:2` |
| `apps/api/src/fulfillment/postgres-fulfillment.repository.ts`（0043 service_* PG） | PG 履约仓储存在但默认 Memory（`fulfillment-persistence-mode.ts:14-16`），且 0043 属 `BLOCKED_AUTH`（`GAP_MATRIX §5:1`） | 源码 + 上一工作包结论 |
| `apps/api/src/payment-intake/alert-outbox.relay.ts:26 AlertOutboxRelay.relayOnce` | Relay 类存在（FIX-012 边界、需 transport 注入），但无调度器自动触发；transport 为 noop | 源码 `runtime/noop-alert.transport.ts`、`ops/adapters/noop-notification.sink.ts:11-13` |
| `apps/api/src/payment-intake/payment-worker.ts` | Worker 类存在且 run-once controller 可用，但无常驻 cron/setInterval 调度 | 源码 grep 无 `@Cron`/`setInterval`（本轮） |

### 2.3 ③ 有 PG Repository 但默认 Memory

| 文件/符号 | 默认模式证据 | 备注 |
|---|---|---|
| `apps/api/src/ops/persistence/ops-persistence-mode.ts:4,16-18` | `readOpsPersistenceMode` 默认 `memory`（`env[OPS_PERSISTENCE_MODE_ENV] ?? 'memory'`）；三态 memory/shadow/postgres | 争议的读仓储/写仓储随模式切换 |
| `apps/api/src/ops/outbox-mode.ts:12-14` | `readOpsOutboxMode` 默认 `memory`；shadow 写 PG 但不投递 | Outbox 默认内存 |
| `apps/api/src/ops/ops.module.ts:95`（`OPS_NOTIFICATION_SINK`→`NoopNotificationSink`） | 默认通知 sink 为 noop（`noop-notification.sink.ts:11-13` 返回 `LOCAL_DELIVERED`） | 真实渠道未接 |
| `apps/api/src/ops/feature-flag/feature-flag.memory-repository.ts` + `resolve-feature-flag-repository.ts`、`ops.module.ts:154-161` | feature flag 默认 memory，`postgres` 需显式 mode | 另列同类风险 |
| `apps/api/src/fulfillment/fulfillment-persistence-mode.ts:14-19` | 默认 `memory`，postgres 需 `FULFILLMENT_PERSISTENCE_MODE` 显式开启，非 cutover | 0043 BLOCKED_AUTH |
| `apps/api/src/financial-ledger/observation/in-memory-financial-observation.adapter.ts` / `in-memory-reconciliation-read.adapter.ts` | 观察/对账读为内存适配，PG 版 `postgres-reconciliation-read/write.adapter.ts` 存在 | 需查 resolver 默认（标 UNKNOWN：本轮未逐行确认 observation 默认绑定） |
| `apps/api/src/refund/adapters/in-memory-refund.repository.ts` / `in-memory-entitlement-revocation.adapter.ts` | InMemory 适配保留，但 module 已切 PG（见 2.1）；此处仅历史/测试用 | 不计默认 Memory 风险（module 默认 PG） |

### 2.4 ④ 有状态机但缺业务入口

| 文件/符号 | 状态机 | 缺入口 |
|---|---|---|
| `apps/api/src/refund/refund.state-machine.ts` | 退款状态机 | 有 controller（`refund-buyer.controller.ts`/`platform-refund.controller.ts`），但写链 422 冻结 → 属②而非④；列此交叉引用 |
| `apps/api/src/fulfillment/fulfillment.state-machine.ts` | 履约状态机 | `fulfillment.controller.ts` 存在，但 PG authority 未开；履约任务真实执行未验证（`GAP_MATRIX §5:1`） |
| `apps/api/src/ops/ops.dispute.service.ts:19 DisputeService` / `:69 transition` | 争议状态流转（create/respond/evidence/cancel 等 `:120-356`） | 有 buyer/merchant/platform controller（见 2.5），但 SLA 自动升级与任务中心缺失（见 2.6）；状态机"完整处理"未 E2E（`console-pages.ts:12-17 banner`） |
| `apps/api/src/unified/incident.ts:1-11 INCIDENT_STATES` / `incident.controller.ts:37-87` | 事故状态机且有 controller | 平台 UI 为 SimpleTablePage 展示态，未 E2E（承接 Phase E OPS-003） |

### 2.5 ⑤ 有接口缺 UI

| 后端端点 | 前端现状 | 证据 |
|---|---|---|
| `GET/PATCH /platform/refunds/*`（`platform-refund.controller.ts`） | 平台退款审批页 `platform/(console)/refunds/page.tsx:3,21` 为真实接线（ApiTable + 真实端点） | 源码；此项**已闭合**，列示避免误判 |
| `GET /merchant/refunds`（`refund-buyer.controller.ts` 商户侧） | `dashboard/refunds/page.tsx` 用 ApiTable 接真实端点（`:11 GET /merchant/refunds` 注释） | 源码；已闭合 |
| `GET /merchant/ops/disputes`、`GET .../disputes/:id`（`merchant-ops.controller.ts:40/53`） | `dashboard/disputes/page.tsx:5` → `SimpleTablePageView cfg={merchantDisputesPage}`（`console-pages.ts:10-36`），**示例 rows + banner "界面为展示态"**，未消费真实接口 | 源码（⑤成立：接口存在但 UI 为示例展示） |
| `GET /platform/ops/disputes` | `platform/(console)/disputes/page.tsx:6-22` 用真实 `ApiTable path={API_PATHS.ops.platform_ops_disputes_get}`，"只展示真实争议记录、前端不模拟裁决" → 已接真实接口（`[id]` 详情页本轮未读，标 UNKNOWN） | 源码（列表页已闭合） |
| `GET /buyer/ops/disputes`（buyer-ops.controller.ts:83-103） | 买家无争议列表 UI：`(buyer)/support/tickets/page.tsx:9,40` 明示"工单列表未接入真实数据源（NOT_IMPLEMENTED），不显示任何记录/示例"，`pay/[orderNo]/dispute` 的 DisputeForm 仅 POST → **⑥有 UI 但 buyer 列表接口无对应真实页面**（争议创建有 UI、查询列表缺） | 源码 |

### 2.6 ⑥ 有 UI 但接口不存在

| 前端页面 | 后端事实 | 证据 |
|---|---|---|
| `platform/(console)/ops/tasks/page.tsx:4-5,18` | 明确 BLOCKED：`/platform/ops/tasks` 路由不存在，页面不展示示例任务，只给真实 outbox/audit 入口 | 源码注释；`api-endpoints.ts` grep tasks 0 命中 |
| `apps/web/src/lib/console-pages.ts` 多个平台/商户 SimpleTable 配置（disputes/files 等） | 部分配置 `apiDeps` 指向真实路径但 UI 仍示例讲述态（见 2.5）；凡 `apiDeps` 指向不存在端点者标 UNKNOWN（本轮未逐条核验全部 apiDeps） | 源码 + UNKNOWN |

---

## 3. 关键缺口清单（映射到本工作包 §3–§8）

| 缺口 | 类别 | 源码/证据 | 映射到 |
|---|---|---|---|
| **DB-ISO-01**：`order_access`（含 token_hash）无 tenant RLS，`gcos_app` 可跨租户读（实测 7/1）；`ops_dispute`/`ops_dispute_evidence` 表存在于 `0032` 但该文件仅对 `account_lifecycle*` 启 RLS（`:156-172`），争议表无 RLS 语句 | P0 安全 | `0006_orders_delivery.sql:199-213`、`0032_phase7_ops_lifecycle_persistence.sql:16-46,156-172`；EVIDENCE_INDEX §2 `ev_neg_rls_probes.log` NEG-07；FINAL_DELIVERY §4:1 | §3 DB 隔离（DR-ISO-01 授权新 Migration） |
| **退款写链 422 冻结**：缺权威订单绑定/结算证据时 fail-closed，场景 B 未达运行态成功；真实 Provider 退款/账务冲正未发生 | P0 | `refund.service.ts:114-141`、`FINAL_DELIVERY §4:3`、`GAP_MATRIX §5:2` | §4 退款证据模型与售后闭环 |
| **争议三角色闭环未 E2E**：buyer/merchant/platform 端点齐（`buyer-ops`/`merchant-ops`/`platform-ops` controller），但 SLA 自动升级缺失、任务中心端点不存在、默认 memory | P0 | `ops.dispute.service.ts:69/120-356`、三 controller、`ops-persistence-mode.ts:17`、`ops/tasks page.tsx:4-5`、`console-pages.ts:12-17` | §5 争议闭环与 ops 持久化/SLA/任务中心 |
| **Outbox/Worker 无调度 + Noop 投递**：AlertOutboxRelay/PaymentRecoveryWorker 存在且 run-once 可测，但无常驻调度、默认 NoopNotificationSink | P0 | `alert-outbox.relay.ts:26`、`payment-worker.ts:21`、`recovery-runtime.controller.ts:21`、`ops.module.ts:95` | §5（任务/异步）+ §4 |
| **三端 UI 一致性**：平台后台 BLOCKED_AUTH；商户争议 UI 为示例展示；买家退款页仅查询真实案件、不伪造退款成功（合规） | P0 | `dashboard/disputes/page.tsx:5`、`(buyer)/refunds/page.tsx:5,100,229`、`FINAL_DELIVERY §4:7` | §7 三端 UI 真实接线 |
| **Fulfillment PG authority**：0043 未授权、默认 memory、履约任务真实执行未验证 | P1 | `fulfillment-persistence-mode.ts:14-19`、`GAP_MATRIX §5:1` | §4/§5 |
| **OBS-1 支付重放**：payment_operation 追加 2 条 NONE 行，权威表零增量，是否收敛待评审 | P1 | `FINAL_DELIVERY §4:2` | §6 阶段 E 遗留 |
| **MinIO/ClamAV 外部阻断**：下载字节/扫描未验证，相关 80 条测试 SKIP | 外部 | `GAP_MATRIX §5:4`、EVIDENCE_INDEX §1 BLOCKED_EXTERNAL | §6/§8（不得当真实能力） |
| **0052–0055 未注册**：仅文件存在 | 外部授权 | `GAP_MATRIX §5:7`、`MIGRATION_LEDGER_AUTHORITY_STATUS.md` | §3（迁移授权请求） |

## 4. 冻结边界清单（不得重写 / 不得修改）

> 本轮 sha256 实测：session.guard `ae4ce7cd…`、platform.guard `1f2cf6c2…`、payment-state-machine `b2eb4b06…`，三项均 MATCH 上一工作包基线，未修改。

| 冻结项 | 文件/符号 | 约束 |
|---|---|---|
| 三哈希冻结 | `apps/api/src/auth/session.guard.ts`、`apps/api/src/platform/platform.guard.ts`、`packages/contracts/src/payment-state-machine.ts` | 不得改行为/哈希；租户派生与支付状态出口权威 |
| 契约冻结 | `packages/contracts/src/payment.ts`（本轮 sha `fda2df17…`）、`webhook.ts`（`0e4a98e2…`）、`amount.ts`（`608a46c9…`） | 支付 intent/验签/金额精度不可变（AGENTS.md 工程规则 29-31） |
| 退款语义 / 证据 | `refund.state-machine.ts`、`refund.evidence.ts`、`fact.to` 唯一履约出口 | 不得为解 422 冻结而伪造权威证据或改退款语义；须走 DR |
| 迁移账本 | successor V2 控制源 + V2 ledger；0006/0013/0014/finalize 签名 | 新迁移（DB-ISO-01）走 V2 注册，不并存旧 ledger |
| 履约 | fulfillment 0043 / 默认 memory 切换 | 未获授权不改默认持久化（AGENTS.md 产品不变量 + GAP_MATRIX §5:1） |
| 默认 InMemory → PG、Provider/资金/KYC/生产 | 全系统 | 需书面授权；SKIP/Mock/InMemory 不计真实能力；`COMMERCIAL_RELEASE=NOT_READY` |
| 历史内容 | `docs/internal-readiness/phase36-37/`、`docs/internal-readiness/core-commerce-transaction/` | 本工作包不覆盖其历史 |

## 5. UNKNOWN 条目（证据不足，不猜测）

1. `apps/api/src/financial-ledger/observation/` 的默认 resolver 绑定（in-memory vs postgres）：存在两类适配，但本轮未逐行确认默认注入 → **UNKNOWN**。
2. `platform/(console)/disputes/[id]/page.tsx` 详情页裁决动作是否完整接状态机端点：本轮未读页面正文（列表页已确认真实 ApiTable）→ **UNKNOWN**。
3. 买家侧 `GET /buyer/ops/disputes` 列表接口无对应真实查询 UI（support/tickets 明示 NOT_IMPLEMENTED）；是否本工作包补页面待裁决 → 已确认现象，归属待定。
4. `console-pages.ts` 中其余 SimpleTablePage 的 `apiDeps` 是否全部指向真实路径：仅抽样核验 merchantDisputesPage → 其余 **UNKNOWN**。
5. `recovery-runtime` 的 run-once 是否已接入生产编排（部署层 cron/任务调度）：源码无常驻调度证据 → **UNKNOWN**。
6. 本轮未重跑任何测试：所有测试结论均引用上一工作包归档日志；当前工作区（可能因其他组并行改动）的实时测试数 → **UNKNOWN**。

## 6. 边界声明
- 只读盘点；本轮唯一写入本文件；未改源码/Migration/DB/配置；未连生产/Provider/资金；未合并 main、未强推、未建 PR；未用 GitHub 克隆覆盖 E 盘。
- 未把 SKIP/InMemory/Noop/Mock 当真实可运行链路；`COMMERCIAL_RELEASE = NOT_READY` 不变。
- 基线 HEAD `1ca62e7a…` 为 team-lead 提供口径；冻结三哈希本轮实测 MATCH。

---

## 7. UNKNOWN 闭合（Task #74 收尾，纯源码/static 证据，未重跑测试）

> 对 §5 的 5 项 UNKNOWN 逐项闭合。本轮只读，不新建文件；证据均为源码路径:行号或静态配置。

### 7.1 UNKNOWN① observation 默认绑定 — **已闭合**
- `apps/api/src/financial-ledger/observation/financial-observation.module.ts:30`：`{ provide: FINANCIAL_OBSERVATION_PORT, useClass: InMemoryFinancialObservationAdapter }` → 财务 observation 行默认 **InMemory**（源码注释 `:20-22`：无外部 provider/settlement feed，INTERNAL_SIMULATION，source-kind labelled）。
- 同文件 `:32-35` `FINANCIAL_RECONCILIATION_READ_PORT` → `PostgresReconciliationReadAdapter(pool)`；`:37-40` `PostgresReconciliationWriteAdapter(pool)`；`:42-45` `ReconciliationService` 注入 write adapter。→ 对账读/写默认 **PostgreSQL**（0024 reconciliation_case + SECURITY DEFINER open-case）。
- `financial-ledger.module.ts:20-41` 账本 store/posting/quote-evidence/settlement/recovery-worker 全部 PG adapter（`PostgresLedgerStore` 等）。
- 结论：observation=Memory（③类），reconciliation read/write=PG（①类）。原 UNKNOWN① 关闭。

### 7.2 UNKNOWN② platform disputes/[id] 详情页 — **已闭合（真实接线）**
- `apps/web/src/app/platform/(console)/disputes/[id]/page.tsx:14`：`useApiDetail(endpoint(API_PATHS.ops.platform_ops_disputes_id_get,{id}))` → GET 真实详情；`:36-38` 三个 `AsyncButton` 分别 `apiPost(...under_review_post)` / `...resolve_post` / `...close_post`，服务端状态机裁决（`:30` "前端不预演结果"）。
- 端点双向核对：`apps/web/src/lib/api-endpoints.ts:227/228/231/232` 定义 4 路径；后端 `apps/api/src/ops/platform-ops.controller.ts:85 GET disputes/:id`、`:144 under-review`、`:166 resolve`、`:214 close` 全部存在。
- 结论：详情页真实接线完整（非示例展示）。原 UNKNOWN② 关闭。

### 7.3 UNKNOWN③ console-pages.ts 全部 apiDeps 真伪 — **已闭合（逐个核对，含 1 处错误 apiDep + 2 处 title 无真实抓取映射）**
- 全表共 10 个 SimpleTable 配置（`console-pages.ts:10/33/63/97/109/136/156/187/208/229/250`，其中 `:97 merchantTransactionsPage` 自注 UNUSED_STATIC_EXAMPLE）。逐条核对 apiDeps：
  - `merchantDisputesPage:30 GET /merchant/ops/disputes` + `/:id` → controller `merchant-ops.controller.ts:40/53` ✓（注：该 cfg 当前未被页面消费，`dashboard/disputes/page.tsx` 已改为真实 useApiList，见 7.3.1）。
  - `merchantFilesPage:53-60`（`/files/*` 6 条）→ `files/file.controller.ts:11/16/26/36/43/50/61` 全 ✓。
  - `merchantTicketsPage:83-88`（`/merchant/ops/tickets*`）→ `merchant-ops.controller.ts:152/165/178/223` ✓。
  - `merchantIdentityPage:127-134`（kyb status/history、identity cases/binding、kyb resubmit）→ `merchant-kyb.controller.ts:20/69/88`、`merchant-identity.controller.ts:20/109` ✓。
  - `merchantProfilePage:153`（`/merchant/profile`、`PATCH`、`/merchant/overview`）→ `merchant.controller.ts:17/27/53` ✓。
  - `merchantProviderPage:176-184`（provider-account 5 条）→ `providers/merchant-provider-account.controller.ts:12/17/35/44/53/70` ✓。
  - `platformLedgerPage:205`（`/platform/ledger`、`/ledger/projection`、`/platform/financial-observation`）→ `platform-operations.controller.ts:46/64`、`financial-observation.controller.ts:21` ✓。
  - `platformReportsPage:226`：`/platform/dashboard` ✓（`platform.controller.ts:61`）、`/merchant/reports/overview` ✓（`reporting.controller.ts:18`）、**`GET /merchant/reports/ops/governance` ✗ 不存在**——真实路径为 `/platform/ops/governance`（`reporting.controller.ts:31 @Controller('platform')`+`:51 @Get('ops/governance')`）。这是一条**错误 apiDep**（见 7.3.2）。
  - `platformRolesPage:247`（`/platform/ops/roles`、`/platform/ops/audit`、`/platform/audit`）→ `ops/platform-ops.controller.ts:658/710`、`platform.controller.ts:126` ✓。
  - `platformTicketsPage:270-275`（`/platform/ops/tickets*`、`/platform/ops/notifications`）→ `ops/platform-ops.controller.ts:263/277/322/460` ✓。
- **7.3.1 消费与真实抓取**：`grep` 消费页面得 merchantFiles/merchantTickets/platformLedger/platformReports/platformRoles/platformTickets 6 个被消费；merchantDisputes/merchantIdentity/merchantProfile/merchantProvider 显示 UNUSED（`dashboard/disputes/page.tsx` 本轮已改为真实 `useApiList`，不再消费该 cfg——并行改动所致）。**关键**：`SimpleTablePageView.tsx:161-167` 真实抓取走 `REAL_ENDPOINTS[cfg.title]`，`apiDeps`（`:239-243`）仅作依赖清单文本展示，**不发起请求**。`REAL_ENDPOINTS` 映射（`:14-141`）中：title `角色权限`（platformRolesPage:230）与 `工单处理`（platformTicketsPage:251）**不在映射表** → 这两页 `spec=undefined` → 展示示例数据而非真实抓取（⑤类残留，即使 apiDeps 路径全对也不自动抓取）。
- **7.3.2 错误 apiDep 影响**：`platformReportsPage.apiDeps` 含 1 条错误路径（`/merchant/reports/ops/governance`），但因 apiDeps 不驱动抓取，属文档失真而非运行故障；建议后续修正文案（本轮不改源码）。
- 结论：apiDeps 全量核对完成，1 条错误 + 2 个 title 无 REAL_ENDPOINTS 映射；原 UNKNOWN③ 关闭。

### 7.4 UNKNOWN④ recovery run-once 生产编排 — **已闭合（未接入，仅手动 run-once）**
- `apps/api/src/main.ts` 无 `@Cron`/`setInterval`/`Schedule`/`Worker` 调度注册（grep 0 命中）；`app.module.ts:30/32/66/68` 仅 import `RecoveryRuntimeModule`/`FinancialRecoveryModule`（提供端点与编排器，非调度器）。
- `recovery-runtime.module.ts:31-32`：`PAYMENT_ALERT_TRANSPORT` → `NoopAlertTransport`（`runtime/noop-alert.transport.ts`，内部模拟）；`:34-36` relay factory 存在但无定时器调用。
- `package.json`（root 与 `apps/api`）：scripts 仅 dev/start/build/typecheck/lint/test 等，**无 worker/recovery/outbox/cron 脚本**（root keys: build:packages/typecheck/lint/format/test/verify:*/health；api keys: dev/start/build/typecheck/lint/test）。
- `infrastructure/docker/docker-compose.{dev,security,test,test.secrets}.yml` grep worker/recovery/outbox/cron/schedule/relay **0 命中**；无独立 worker service。`scripts/` 下 grep worker/run-once/recovery 命中的是迁移/验证脚本（credgen、ledger executor、e2e 脚本），无常驻调度编排。
- `apps/api/src` 全量非测试 `.ts` grep `@Cron|setInterval|node-schedule|scheduleJob` **0 命中**。
- 结论：run-once controller（`recovery-runtime.controller.ts:21 POST internal/payment-events/worker/run-once`）仅可手动/外部调用，**未进入任何生产编排**（②类，已有代码未接线到调度）。原 UNKNOWN④ 关闭。

### 7.5 UNKNOWN⑤ 当前实时测试数 — **仍 UNKNOWN（按指令不重跑）**
- 遵循 team-lead 指令：并行改动期间不重跑；测试结论继续引用上一工作包归档日志（API 1286/215、DB 108/2，见 §0/§3）。当前工作区实时测试数不可确认。

### 7.6 闭合汇总
| UNKNOWN | 状态 | 结论 | 证据 |
|---|---|---|---|
| ① observation 默认绑定 | 已闭合 | observation=InMemory；reconciliation read/write=PG | `financial-observation.module.ts:30/32-45` |
| ② platform disputes/[id] 接线 | 已闭合 | 真实 GET + 3 POST，端到端双向存在 | `disputes/[id]/page.tsx:14,36-38`；`api-endpoints.ts:227-232`；`platform-ops.controller.ts:85/144/166/214` |
| ③ console-pages apiDeps 全量 | 已闭合 | 1 条错误路径 + 2 个 title 无 REAL_ENDPOINTS 映射（示例展示残留） | `console-pages.ts:10-275`；`api-endpoints.ts`；各 controller；`SimpleTablePageView.tsx:14-141,161-167,239-243` |
| ④ run-once 生产编排 | 已闭合 | 未接入，仅手动端点 + Noop transport | `main.ts`/`app.module.ts:30-68`/`recovery-runtime.module.ts:31-36`/两份 package.json/docker-compose |
| ⑤ 实时测试数 | 仍 UNKNOWN | 按指令不重跑，引用归档口径 | — |
