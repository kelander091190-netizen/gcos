# GCOS MVP-05 Financial Ledger 正式源码实施最终验收报告

任务编号：`GCOS-MVP05-FINANCIAL-LEDGER-SOURCE-IMPLEMENTATION-001`  
授权状态：FOUNDER APPROVED — SOURCE IMPLEMENTATION ONLY  
设计依据：`GCOS-MVP05-FINANCIAL-LEDGER-DESIGN-FINALIZATION-002` 六份最终交付  
报告状态：FINAL / FINAL SOURCE GATE PASS / MIGRATION NOT EXECUTED / RUNTIME NOT VERIFIED

---

## 0. FINAL SOURCE GATE 更新

本轮完成：`FINAL SOURCE GATE`。详见 `SECURITY_VERIFICATION_FINAL_GATE.md`、`BUILD_RESULT_FINAL_GATE.md`、`REGISTRY_0024_BOUNDARY.md`。

```text
TENANT CONTEXT SOURCE GATE: PASS WITH DOCUMENTED DB BOUNDARY
PLATFORM READER SOURCE GATE: PASS / DEDICATED ROLE PATH ADDED
ALREADY_PAID CONSISTENCY: PASS / FAIL-CLOSED ON INCONSISTENCY
NESTJS BUILD: PASS / ISOLATED OUTPUT / SAFE-DELETE GUARD UNTOUCHED
0024 REGISTRY: NOT REGISTERED / SEPARATE PG16 AUTHORIZATION REQUIRED
FROZEN SHA: 59/59 MATCH
API TESTS: 442 passed / 159 skipped
TYPECHECK: 6/6 PASS
```

关键修复：

1. `withTenant()` 在连接前验证 tenant/user ULID；GUC 仅以 `SET LOCAL` 写入；新增 `withAuthenticatedTenant()` 用于显式服务端 principal 路径。
2. 0024 新增独立 `gcos_financial_platform_app` reader 路径；若 `gcos_app/gcos_test_app` 已是 reader 成员，源文件前置条件 fail-closed；GUC 单独无法获得平台权限。
3. `ALREADY_PAID` 必须同时验证 order/entitlement/bridge 一致，否则写 inconsistency audit 并返回 `REJECTED`。
4. 真实 NestJS `nest build --tsc` 使用隔离 tsconfig/outDir 成功，未修改 `nest-cli.json`，未删除现有 `dist`。

---

## 1. 最终结论

```text
FINANCIAL LEDGER SOURCE IMPLEMENTATION: COMPLETE
MIGRATION 0024 SOURCE: COMPLETE / NOT EXECUTED / NOT REGISTERED
POSTGRES 16 RUNTIME: NOT VERIFIED
REAL PROVIDER / REAL FUNDS: NOT CONNECTED
COMMERCIAL RELEASE STATUS: NOT READY
```

本轮已把 `FINALIZATION-002` 的冻结设计转化为 GCOS MVP-05 API 业务源码与正式 Migration 0024 Up/Down 源文件。实现不是 Demo、不是 Fake Ledger，也不是仅增加接口：领域规则、持久化边界、同事务结算适配器、退款累计算法、账户方向判定、恢复分类、RLS/DEFINER 门禁与 0024 静态结构均已落盘并通过离线验收。

本轮**未**连接任何 PostgreSQL、未执行 SQL、未执行 Migration、未创建或修改数据库角色/权限/RLS、未创建 PG16 数据库、未接入真实 Provider、未使用真实资金、未部署或发布。

---

## 2. 已交付源码

### 2.1 领域层 `apps/api/src/financial-ledger/domain/`

- `money.ts`：BigInt 精确金额、安全上限、`roundHalfUp`、稳定序列化。
- `quote-snapshot.ts`：Quote 冻结快照与 `P0+B0=T0`、`P0-M0=N0`、币种一致性校验。
- `account.ts`：Chart of Accounts、可入账账户边界、MEMO 账户禁止入 journal。
- `financial-event.ts`：不可变财务事件输入、digest 判定、稳定幂等身份键。
- `idempotency.ts`：平台级 `NULL tenant → ''` 身份、首次摘要冲突判定。
- `journal.ts`：借贷平衡、币种隔离、行号唯一、账户可入账、journal digest。
- `refund-policy.ts`：累计退款目标、scaled residual、上限、账户方向、冲回 journal 构造。
- `policy.ts`：v1 零费用 + observation-only；非零费用或版本不符 Fail-Closed。

### 2.2 端口与服务层

- `ports/`：LedgerStore、LedgerPosting、SettlementTransaction、Reconciliation、QuoteEvidence。
- `services/`：一致性检查、Financial Event、Journal Posting、退款/冲回编排、对账、UNKNOWN 恢复分类、总 posting 编排。
- `workers/`：recovery worker 边界；部分存在状态 Fail-Closed，不自动补写。

### 2.3 适配与接线

- `adapters/postgres-ledger.store.ts`：所有财务变更通过 0024 DEFINER 函数；租户路径显式 `withTenant`。
- `adapters/order-settlement-ledger.adapter.ts`：Order CAS、Entitlement、Bridge、Financial Event、Transition、Idempotency、Audit 使用同一 `PoolClient`。
- `adapters/quote-evidence.provider.ts`：可信 checkout/order/quote 绑定，禁止事件金额自证。
- `adapters/account-mapping.provider.ts`：v1 映射，非零费用拒绝。
- `adapters/in-memory-ledger.store.ts`：仅用于离线源码测试，不代表 PG 运行态。
- `financial-ledger.module.ts`、`tokens.ts`、`index.ts` 完成 NestJS 装配。
- `app.module.ts` 挂载 `FinancialLedgerModule`。
- `payment-intake.module.ts` 将 SettlementPort 切换到 `FINANCIAL_ORDER_SETTLEMENT`。

---

## 3. Migration 0024

正式新增：

- `infrastructure/db/0024_financial_ledger.sql`
- `infrastructure/db/0024_financial_ledger.down.sql`

Up 文件包含：

- Chart of Accounts 与 v1 account mapping 种子。
- `financial_idempotency`、`financial_event`、`financial_event_state_transition`、`journal`、`journal_line`、`financial_observation`、`financial_operation`、`financial_reversal_state`、`ledger_recovery_task`、`settlement_report_batch`、`reconciliation_case`、`financial_audit_log`。
- 幂等/事件/journal 的 `COALESCE(tenant_id,'')` 唯一索引。
- 租户表 `ENABLE + FORCE ROW LEVEL SECURITY`。
- append-only 触发器。
- `gcos_financial_owner` 与 `gcos_financial_platform_reader` 的源定义。
- 16 个受控函数，全部固定 `search_path = pg_catalog, public, pg_temp`，对象 `public.` 限定，`PUBLIC REVOKE`，最小 `EXECUTE`。
- 可信 tenant context：`app.tenant_id` 由 `withTenant()` 事务内建立，函数以 `public.gcos_tenant_id()` 断言；平台行还要求 `session_user` 属于 `gcos_financial_platform_reader` 且 `app.financial_platform='1'`。

Down 文件对任何财务事件、分录、观察、幂等、冲回状态、审计记录存在时 fail-closed，拒绝破坏财务历史。

0024 未加入 V2 Ledger registry；本轮不改 0001–0023、不改 V2 控制文件、不改历史 baseline。

---

## 4. 实施中关闭的关键语义问题

1. `V1_POLICY_VERSION` 重复导出导致 typecheck 失败：统一由 `domain/policy.ts` 导出。
2. 退款/支付幂等键原先包含 digest，导致内容冲突不会命中同一键：改为稳定外部身份键，digest 进入 `request_hash`，从而保留首次摘要并正确产生 `FINANCIAL_IDEMPOTENCY_CONFLICT`。
3. Postgres adapter 原通过平台路径反查 journal tenant：改为由调用方显式传入 tenant，避免跨租户隐式读取。
4. DEFINER `record_event` / `post_journal` 返回 JSONB：同事务 adapter 已按 `eventId` / `journalId` 解析。
5. 已支付订单原路径仍继续写 Financial Event：改为 Order CAS 返回 `ALREADY_PAID` 后立即返回 `ALREADY_FULFILLED`。
6. 退款 generation 原硬编码为 2：改为从锁定状态读取并 `+1`，DB upsert 使用 generation fencing。
7. v1 零费用重复投递需明确终态：新增 `OBSERVED_ONLY` 与 nullable `DUPLICATE_NOOP.journalId`。

---

## 5. 验证结果

| 验证项 | 结果 |
|---|---|
| Financial Ledger 与安全定向测试 | 44/44 PASS |
| API 全量测试 | 442 passed / 159 skipped |
| 全仓 typecheck | 6/6 project PASS |
| NestJS `nest build --tsc`（隔离 outDir） | PASS |
| 冻结源码 SHA | 9/9 MATCH |
| Migration registry 本地文件 SHA | 50/50 MATCH |
| 合计冻结 SHA | 59/59 MATCH |
| 0024 静态结构测试 | 7/7 PASS |
| 数据库连接 / SQL 执行 / Migration 执行 | 0 次 |
| 真实 Provider / 真实资金 | 0 次 |
| P0 非破坏性备份 | `GCOS_BACKUP_20261203_001359` PASS / PRUNE_SKIPPED |

默认 `nest build` 因 `nest-cli.json` 的 `deleteOutDir:true` 触发 safe-delete 批量删除守卫而中止。FINAL SOURCE GATE 未绕过守卫，改用 `-p tsconfig.final-gate-2.json` 将真实 NestJS 构建器输出到全新隔离目录，构建 PASS；详见 `BUILD_RESULT_FINAL_GATE.md`。旧 `BUILD_RESULT.md` 保留为上一轮历史证据。

---

## 6. 边界与状态分层

- 源码完成 ≠ 运行态验证完成。
- 离线 Fake Pool 测试 ≠ PostgreSQL 16 测试。
- v1 observation-only ≠ 收入确认。
- 订单 paid ≠ 财务入账完成。
- Provider 事件接收成功 ≠ 真实资金到账。
- 0024 源文件存在 ≠ 0024 已注册或已执行。
- PAY-EI/PAY-SM 冻结语义未修改；`fact.to` 仍为唯一权威出口。

---

## 7. 最终状态

```text
SOURCE IMPLEMENTATION: COMPLETE
FINAL SOURCE GATE: PASS
OFFLINE ACCEPTANCE: PASS
MIGRATION 0024: SOURCE ONLY / NOT EXECUTED / NOT REGISTERED
PG16 RUNTIME VALIDATION: PENDING
REVENUE / TAX / PROVIDER FEE POLICY: PENDING FINANCE APPROVAL
REAL PROVIDER / REAL FUNDS / REFUNDS / SETTLEMENT: NOT AUTHORIZED
COMMERCIAL RELEASE STATUS: NOT READY
```
