# 创始人统一裁决登记 — D-1 / D-2 / D-3

任务编号：`GCOS-COMMERCIAL-V1-PHASE3-1-E-FOUNDER-DECISION-001`

关联任务：`GCOS-COMMERCIAL-V1-PHASE3-1-EFG-FOUNDER-DECISION-CLOSURE-PACKAGE-001`、`GCOS-COMMERCIAL-V1-PHASE3-1-E-FINANCIAL-POLICY-FINALIZATION-AND-IMPLEMENTATION-READINESS-001`

来源：当前对话中的创始人统一裁决消息，时间 `2026-12-04 15:12 GMT+8`。

登记状态：

```text
FOUNDER DECISION: APPROVED PER FOUNDER DECISION MESSAGE
FORMAL SIGNATURE: PENDING — 以创始人实际签署为准
IMPLEMENTATION AUTHORIZATION: NOT GRANTED BY THIS DECISION
SOURCE CHANGE: NOT AUTHORIZED
MIGRATION / SQL / DB WRITE / PG16: NOT AUTHORIZED
F/G/H: NOT AUTHORIZED
COMMERCIAL RELEASE: NOT READY
```

本文件登记创始人在当前对话中作出的统一裁决原文语义。它不替代签署页，不补造签署人、签署日期或签名；签署栏仍为空。所有实施事项仍须独立授权和 POLICY-004 前置正式完整备份。

---

## 1. D-1 — FIN-P31-ZERO-JOURNAL-01

裁决：批准拒绝在 Financial Ledger v1 中创建 `MOCK_ONLY` Journal。

裁决原文语义：

```text
批准拒绝在 Financial Ledger v1 中创建 MOCK_ONLY Journal。
Financial Ledger v1 继续保持现有财务语义与 observation-only 策略，不得创建虚假的 AR、Revenue、Cash Clearing、商户余额或 payout 分录。
如未来需要 Mock-only Journal 或其他独立事实模式，必须另行提交 Ledger v2 设计与审批。
```

登记结论：

```text
FIN_P31_ZERO_JOURNAL_01: APPROVED — REJECT JOURNAL IN LEDGER V1
LEDGER_V1_MOCK_ONLY_JOURNAL_FEASIBILITY: BLOCKED（技术事实不变）
MOCK_ONLY_JOURNAL_IN_LEDGER_V1: PROHIBITED
LEDGER_V2_FACT_MODE: SEPARATE DESIGN AND APPROVAL REQUIRED
```

D-1 不关闭 `DR-M1A2-002`，不授权费用、佣金、收入确认、钱包、余额、payout、真实 Provider、真实资金或生产财务操作。

---

## 2. D-2 — MOCK_ONLY_ORDER_BINDING

裁决：批准采用以下替代证据模型：

```text
MOCK_ONLY_ORDER_BINDING + FinancialEvent + FinancialObservation
```

裁决原文语义：

```text
该模型仅用于关联和验证 Mock 订单的支付事件及退款权威证据，不代表真实资金到账、真实结算、商户余额、平台收入或 payout。
必须保持订单、Quote、Checkout、Payment Event、FinancialEvent 的租户一致性、金额币种一致性、不可变性、幂等性和证据摘要校验。
旧订单不回填，不伪造历史事实。
```

登记结论：

```text
MOCK_ONLY_ORDER_BINDING: APPROVED AS DESIGN DIRECTION
AUTHORITATIVE_REFUND_EVIDENCE_MODEL: MOCK_ONLY_ORDER_BINDING + FinancialEvent + FinancialObservation
JOURNAL_REQUIRED_FOR_REFUND: NO
LEGACY_ORDER_BACKFILL: PROHIBITED
REAL_FUNDS_SEMANTICS: PROHIBITED
```

Binding 仍必须满足：唯一 `(tenant_id, order_id)`、显式 `fact_mode='MOCK_ONLY'`、canonical `evidence_sha256`、append-only、旧订单不回填、与退款/审计/幂等同事务写入；任一校验失败必须 fail-closed。

---

## 3. D-3 — DR-P31-02

裁决：批准基于 `MOCK_ONLY_ORDER_BINDING` 实施新订单退款权威证据链。

裁决原文语义：

```text
新订单必须通过完整的 Cart → Quote → Checkout → PaymentIntake 链路产生权威证据。
退款上下文只能读取订单自身的权威 Binding，不得使用 tenant_latest_journal 或其他模糊匹配方式。
缺失证据、跨租户、金额或币种不一致、摘要不匹配等情况必须 fail-closed。
```

登记结论：

```text
DR-P31-02: APPROVED — MODIFIED TO NO-JOURNAL BINDING MODEL
NEW_ORDER_EVIDENCE_CHAIN: Cart → Quote → Checkout → PaymentIntake
REFUND_CONTEXT_SOURCE: ORDER_OWN_MOCK_ONLY_ORDER_BINDING_ONLY
TENANT_LATEST_JOURNAL_FALLBACK: PROHIBITED
MISSING_CROSS_TENANT_AMOUNT_CURRENCY_DIGEST_MISMATCH: FAIL_CLOSED
```

D-3 仅批准业务与技术设计方向。源码、Migration、SQL、数据库写入和 PG16 运行态验收均须另行授权。

---

## 4. 保留事项（全部照录并生效）

```text
1. DR-M1A2-002 继续 OPEN。
2. PAY-SM、PAY-EI、Financial Ledger v1、Refund R2 已冻结语义不变。
3. 不授权真实 Provider、真实资金、钱包、余额、payout 或生产部署。
4. 本裁决仅批准业务与技术设计方向，不自动授权源码实施、Migration、SQL、数据库写入或 PG16 运行态验收。
5. E 阶段正式实施仍须完成独立授权和 POLICY-004 前置正式完整备份。
6. F、G、H 不因本裁决自动获得实施授权。
```

---

## 5. 对其他文档的影响

自本登记生效起：

- `FIN_P31_ZERO_JOURNAL_01_INDEPENDENT_DECISION.md` 的 FIN 政策状态从 `PENDING FOUNDER DECISION` 更新为 `APPROVED — REJECT JOURNAL IN LEDGER V1`，但签署栏仍为空。
- `FOUNDER_DECISION_CLOSURE_PACKAGE.md` 中 `DR-P31-02` 与 `FIN-P31-ZERO-JOURNAL-01` 从待裁决更新为已裁决；`DR-P31-03/04/05/06/08` 仍待裁决。
- `FOUNDER_SIGNATURE_SHEET.md` 记录 D-1/D-2/D-3 的批准语义；所有实施授权栏保持未勾选。
- `GCOS-COMMERCIAL-V1-PHASE3-1-E-FINANCIAL-POLICY-AND-IMPLEMENTATION-AUTHORIZATION-PACKAGE-001.md` 中推荐方案更新为创始人已批准的设计方向，但实施授权状态不变。
- 所有涉及 `MOCK_ONLY_EVIDENCE_BINDING` 的旧称统一解释为 `MOCK_ONLY_ORDER_BINDING`。

---

## 6. 最终登记状态

```text
FOUNDER_DECISION_REGISTRATION: COMPLETE
FORMAL_SIGNATURE: PENDING
D1_FIN_JOURNAL_REJECT: APPROVED
D2_MOCK_ONLY_ORDER_BINDING: APPROVED
D3_DR_P31_02_BINDING_REFUND_CHAIN: APPROVED
DR_P31_03: PENDING FOUNDER DECISION
DR_P31_04: PENDING FOUNDER DECISION
DR_P31_05: PENDING FOUNDER DECISION
DR_P31_06: PENDING FOUNDER DECISION
DR_P31_08: PENDING FOUNDER DECISION
DR_M1A2_002: REMAINS OPEN
E_SOURCE_IMPLEMENTATION: NOT AUTHORIZED
E_MIGRATION_PG16: NOT AUTHORIZED
F/G/H: NOT AUTHORIZED
COMMERCIAL RELEASE: NOT READY
```
