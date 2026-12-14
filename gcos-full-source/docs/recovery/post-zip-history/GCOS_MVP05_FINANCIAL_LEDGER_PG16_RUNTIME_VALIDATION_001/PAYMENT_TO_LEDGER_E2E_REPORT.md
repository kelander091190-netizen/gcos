# 支付到财务入账 PostgreSQL 16 E2E 报告

证据文件：`PAYMENT_TO_LEDGER_E2E_RESULTS.json`  
执行脚本：`E2E_PAYMENT_TO_LEDGER.js`  
构建目录：`I:/.gcos_api_nest_build_pg16_e2e_fix`  
目标库：`gcos_fl_pg16_rt_001`  
最终结果：`PASS — 12/12`

## 1. 真实调用链

Harness 直接加载并执行真实编译后的生产服务，不使用 Mock 成功响应替代业务路径：

```text
PaymentIntakeService
  → PostgresPaymentIntakeStore
  → OrderExpectedEvidenceProvider
  → PaymentTenantGate / SystemClock
  → OrderSettlementLedgerAdapter
  → ClientSettlementTransaction
  → gcos_financial_record_event
  → gcos_financial_idempotency_insert / finalize
  → gcos_financial_transition_event
  → gcos_financial_write_audit
```

Buyer Checkout fixture 在隔离库中真实创建 tenant、store、product、quote、customer_order、checkout_attempt、trust anchor、order_fulfillment_bridge 等关联行。

## 2. 测试结果

| 用例 | 结果 | 关键证据 |
|---|---|---|
| D01_valid_payment_success | PASS | `APPLIED` → `CANDIDATE` → `FULFILLED`；order `paid=true`；entitlement=1、bridge=1、events=1、audits=1 |
| D02_duplicate_payment_event | PASS | 第二次投递 `DUPLICATE_NOOP` / `NOT_ATTEMPTED`；events=1 |
| D03_external_event_id_conflict | PASS | `EVENT_ID_CONFLICT`；`needs_review`；`NONE`；告警 1；首次摘要保留 |
| D04_out_of_order_event_no_fulfillment | PASS | `REJECTED_ILLEGAL`；order 仍 `pending_payment` |
| D05_amount_mismatch_quarantine | PASS | `EVIDENCE_MISMATCH_QUARANTINE`；`unknown_review`；`NOT_ATTEMPTED` |
| D06_unknown_no_fulfillment_then_recovery | PASS | UNKNOWN 阶段 order 未支付；权威 inbox+audit 证据齐备后 recovered=1；operation=`CONFIRMED_COMMITTED`；order 恰好支付一次 |
| D07_already_paid_consistency | PASS | 第二次 `ALREADY_FULFILLED`；entitlement/bridge 保持 1 |
| D08_already_paid_inconsistency_fails_closed | PASS | Bridge 被改为 pending 后第二次 `REJECTED`；写 `PAYMENT_SETTLEMENT_ALREADY_PAID_INCONSISTENT` 审计 |
| D09_unconfirmed_event_no_fulfillment | PASS | `is_authoritative=false` 时被隔离，order 未支付 |
| D10_refund_unconfirmed_observation_only | PASS | `OBSERVED_ONLY`；journal=0 |
| D11_refund_confirmed_reversal_journal | PASS | `POSTED`；4 条平衡分录；DEBIT=CREDIT=90；`reversal_of_journal_id` 指向真实原始 Journal |
| D12_zero_fee_observation_only_no_revenue | PASS | `OBSERVED_ONLY`；observations=2；journal=0 |

## 3. 关键金额语义

D11 使用报价快照：

```text
P0=10000, B0=1000, M0=500, Rcum=600
rBTarget=60, rMTarget=30
```

因此 reversal 只冲销真实费用部分 `60 + 30 = 90`；商品本金仍以 `MEMO_OBSERVATION` 记录，不进入 `journal_line`，不构成收入确认。

初始 harness 曾使用 `MERCHANT_PROCEEDS` 作为资金源；已批准政策要求在存在 GCOS 费用部分时拒绝该资金源（需 `NEEDS_REVIEW`）。E2E 改为 `GCOS_SETTLEMENT_RECEIVABLE`，与生产 fail-closed 政策一致。

## 4. 阶段 D 暴露的三个 P0 缺陷

### P0-D-01 eventId 缺失

首次 D01 失败：

```json
{ "message": "FINANCIAL_EVENT_ID_INVALID", "code": "22023" }
```

`OrderSettlementLedgerAdapter.recordFinancialEvent()` 调用 `gcos_financial_record_event($1::jsonb)` 时未传 26 字符 `eventId`。已由 adapter 生成 `newUlid()` 并传入 payload；SQL 函数继续负责唯一写入与首次摘要不可变。

### P0-D-02 idempotency reservation 缺失

修复 eventId 后失败：

```json
{ "message": "FINANCIAL_IDEMPOTENCY_MISSING", "code": "22023" }
```

`gcos_financial_idempotency_finalize()` 只 UPDATE 已存在 reservation。adapter 已在同事务内调用 `gcos_financial_idempotency_insert()`，冲突仍 fail-closed。

### P0-D-03 0024 SQL 运算符优先级

审计写入失败：

```json
{ "message": "operator does not exist: text ->> unknown", "code": "42883" }
```

根因是 `p_payload->>'key'` 与 `||` 未加括号。受影响函数为 `gcos_financial_write_audit(jsonb)` 与 `gcos_financial_record_observation(jsonb)`。已对相关表达式加括号，0024 Up SHA 更新为：

```text
f7ab0570caf2e3c41ed2d86454ccfe01e9c1c2a1fc103790455ed67135fca80d
```

目标库已 reset 并通过 `DATABASE_SETUP.js` 重建；最终 E2E 在全量修复后执行。

## 5. 迭代测试夹具清理

两次失败的 D06 迭代在隔离库中留下：

1. 一条无 inbox/audit 证据的 `UNKNOWN` 操作：按设计永远不会被恢复，最终 E2E 中正确跳过。
2. 一条已真实履约但因缺少 `operation_control` 未能关闭的 `UNKNOWN` 操作：最终 E2E 前由管理员在 `gcos_fl_pg16_rt_001` 中标记为 `CONFIRMED_COMMITTED / FULFILLED`。

以上仅限专用测试库的夹具清理，不涉及生产数据、历史库或资金。

## 6. 边界声明

- 未连接真实 Provider Live API。
- 未使用真实支付密钥、真实资金、真实退款或真实 Payout。
- 未创建钱包、托管账户或商户可提现余额账。
- 未修改 PAY-SM reducer、PAY-EI 冻结语义或 `payment.ts` / `webhook.ts` / `amount.ts`。
- `checkout_attempt_id` 仅作为本地关联身份，未冒充 Provider payment intent 或 charge。

## 7. 结论

```text
PAYMENT-TO-LEDGER E2E: PASS (12/12)
FINANCIAL LEDGER PG16 RUNTIME ACCEPTANCE: PASS
COMMERCIAL RELEASE STATUS: NOT READY
```
