# Refund and Ledger Integration Report — GCOS-MVP05-COMMERCE-FULL-LIFECYCLE-CLOSURE-001

生成时间：2026-12-03
结论：**REFUND + LEDGER INTEGRATION: RUNTIME VERIFIED（服务层/账务层）**；退款 HTTP 入口与权限撤销联动为未关闭边界。

## 退款账务链路

生产入口：`apps/api/src/financial-ledger/services/financial-ledger-posting.service.ts:137` `postRefundSucceeded()`。
策略：`financial-ledger/domain/refund-policy.ts`（累计退款上限 `Rcum <= P0`、费用部分 `rBPrev<=B0`/`rMPrev<=M0`、未确认 Provider 退款 `NO_JOURNAL`、方向 unresolved `NEEDS_REVIEW`）。
状态：`financial_reversal_state`（`rcum` / `generation` fencing）+ append-only `financial_event` / `financial_event_state_transition`。

## 场景证据

### E18 — 未确认退款：仅 observation，无 Journal（PASS）

- 调用 `postRefundSucceeded()`，`providerRefundConfirmed=false`。
- 结果：`kind=OBSERVED_ONLY`，`journals=0`，`observations=1`。
- 语义：`financial-ledger-posting.service.ts:208-218` 在 `!providerRefundConfirmed` 时写 1 条 `OBSERVATION_MERCHANT` 并直接返回，不构建 reversal draft、不写 journal。符合 v1 observation-only 与"未确认资金源不冲回"约束。

### E19 — 已确认退款：平衡冲回 + 累计上限（PASS）

- 先 `seedOriginalJournal()` 建立含 buyer fee / commission 的原始平衡 journal。
- 已确认退款 `providerFundSource=GCOS_SETTLEMENT_RECEIVABLE`，`cumulativeRefundMinor=600`。
- 结果：`kind=POSTED`，journal 4 行，`debit=credit=90`（平衡）；`financial_reversal_state rcum=600, generation=2`。
- 超上限复跑 `cumulativeRefundMinor=10001` → `capKind=REVERSAL_LIMIT_EXCEEDED`，未 POST。累计上限与 generation fencing 生效。

### E10 — 支付捕获账务语义（PASS，本轮修正断言）

- `events=1, audits=1, observations=0, journals=0`。
- 生产接线核实：`payment-intake.module.ts` 将 `SettlementPort` 注入 `FINANCIAL_ORDER_SETTLEMENT` → `OrderSettlementLedgerAdapter`；该适配器 `markPaidOnce()` 在同事务写 order CAS + entitlement + bridge + `financial_event` + transition + idempotency + audit，不写 observation。
- `FinancialLedgerPostingService`（写 observation 的服务）是独立 token `FINANCIAL_LEDGER_POSTING`，未接入支付捕获路径。因此 E10 原断言 `observations>=2` 属语义错配，已改为验证真实语义；observation 链路在 E18 用 `>=1` 断言真实覆盖。
- 冻结 Financial Ledger / PAY-EI / PAY-SM 语义未被修改，仅修正测试断言。

## Financial Ledger 记账边界（v1）

- v1 为零费用 observation-only：商户商品本金只能 `MEMO_OBSERVATION`，不进 `journal_line`；订单 paid 不等于收入确认。
- 借贷按币种独立平衡，禁跨币种净额；MEMO 账户 `posting_enabled=false`。
- `financial_event` 不可变，当前状态由 append-only transition 推导；平台级幂等 `(scope, COALESCE(tenant_id,''), idempotency_key)`。
- 本轮未引入服务费、商户佣金、收入确认或结算政策，冻结契约 DR-M1A2-002 仍 OPEN 待创始人裁定。

## 与 Payment 的集成

- 支付成功（E08）：`PaymentIntakeService.ingest()` → `OrderExpectedEvidenceProvider` 核验 expected evidence → `OrderSettlementLedgerAdapter.markPaidOnce()` → 同事务履约 + 财务事件 + 审计。
- 重复事件（E14）：`DUPLICATE_NOOP` / `settlement=NOT_ATTEMPTED`，事件摘要首次不可变，无重复财务事件/交付。
- 失败（E15）/ UNKNOWN（E16）：`settlement=NOT_ATTEMPTED`，无 journal、无 observation、无 entitlement。
- 已支付不一致（E20）：`ALREADY_PAID` 必须 order/entitlement/bridge 三者一致，否则 fail-closed 并写 `PAYMENT_SETTLEMENT_ALREADY_PAID_INCONSISTENT` 审计。

## 未关闭边界（需单独授权，不属本轮）

1. 退款 HTTP 申请/确认路由：controllers 中无 refund 端点（已核实 `apps/api/src/**/*.controller.ts`）。
2. 退款单业务状态表与持久化：需新增 Migration 0025 + 独立注册授权。
3. 退款确认 → `delivery_entitlement.status='revoked'` 联动：schema 支持但无写入代码。
4. Migration 0023/0024 在 V2 Migration Ledger 的注册：0024 已在专用库真实运行态验证，但台账注册属独立授权。
5. 真实 Provider 退款、真实资金冲回、真实结算：本轮完全未触及。

## 结论

服务层退款账务与 Financial Ledger 集成在真实 PG16 上验证通过（E18/E19 + E10）；不存在未关闭的账务正确性 P0 问题。但退款 HTTP 入口与权限撤销联动缺失，且涉及冻结契约与新增 Migration，必须单独提交 Decision Request 并获创始人批准后方可实施；商业发布状态保持 NOT READY。
