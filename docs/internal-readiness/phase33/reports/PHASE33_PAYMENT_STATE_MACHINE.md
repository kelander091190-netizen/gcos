# PHASE33 支付状态机报告（复用冻结 PAY-SM）

TASK_ID: `GCOS-PHASE33-PAYMENTS-FUNDS-SUBSCRIPTIONS-001`
冻结文件: `packages/contracts/src/payment-state-machine.ts`
SHA256: `b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9`（执行前后未变）

## 1. 复用而非重建

Phase33 复用 Phase32 冻结的支付状态机纯 reducer，零改动。本阶段所有支付成功/失败/超时/迟到事件都经此状态机，禁止新建第二套支付状态机、禁止 Controller 直接改支付状态、禁止前端提交 success 就标记支付成功。

## 2. 状态与事件（实读源码）

- 事件类型 `PAYMENT_EVENT_TYPES`: INTENT_CREATED / PROVIDER_SUCCEEDED / PROVIDER_FAILED / TIMEOUT / RETRIEVE_RESULT / CANCELLED / REQUIRES_ACTION / BUYER_ACTION_COMPLETED（仅枚举，reducer 拒绝实现）。
- Retrieve 权威结果 `RetrieveAuthorityState`: processing / succeeded / failed / needs_review（不新增 PaymentState 枚举）。
- 状态事实出口: `result.fact.to` 唯一权威目标状态（D1）；`stateOf()` 等于 `fact.to`，`stateChanged()` 等于 `fact.from !== fact.to`。
- 履约信号 `FulfillmentSignal`: NONE / CANDIDATE —— 是事实信号，**不是发货授权**（ADR-004 / M1A2 §7.6）。唯一履约出口仍是 `fact.to` 经 payment-intake 的 settlement port。

## 3. 五种转换结果（reducer 输出）

| kind | 含义 | fact.to |
|---|---|---|
| `APPLIED` | 合法转换已应用 | 目标态 |
| `REJECTED_ILLEGAL` | 非法转换拒绝 | 保持 |
| `EVIDENCE_MISMATCH_QUARANTINE` | 证据不一致隔离（requires_alert） | 保持/needs_review |
| `DUPLICATE_NOOP` | 重复事件空操作 | 保持 |
| `EVENT_ID_CONFLICT` | 同 event id 内容冲突（requires_alert，DEC-003-1 方案 A） | needs_review |

## 4. 证据校验（权威成功事件必须携带）

`PaymentEvidence`: amount_minor、currency、transaction_currency、order_reference、provider_reference、tenant_id、is_authoritative=true、可选 account_reference（未来 Provider 扩展，当前不比较）。
不一致字段 `EvidenceMismatchField`: AMOUNT_MINOR / CURRENCY / TRANSACTION_CURRENCY / ORDER_REFERENCE / PROVIDER_REFERENCE / TENANT。金额、币种、订单、商户、Provider 关联全部核对，任一不一致进入隔离且告警。

## 5. 幂等与重放

- `PaymentReducerState.seenEventIds` / `seenEventDigests`：单射编码（类型标记 + 长度前缀，明确区分 undefined/null/字符串/整数/布尔，不依赖属性遍历顺序）。
- 重复事件 → `DUPLICATE_NOOP`（不重复记账）；同 id 不同内容 → `EVENT_ID_CONFLICT`（needs_review + 告警）；迟到事件不得覆盖终态。

## 6. 与业务状态分离

Payment Status 只描述支付过程，不覆盖 Order/Fulfillment/Refund/Subscription 状态。四套状态通过领域事件协调：Provider 事件 → PAY-SM → fact.to → settlement port → 订单状态投影 → `fact.to` 唯一履约入口；资金观察与审计订阅同一结果事件。

## 7. Phase33 补充验证

A 组在 `apps/api/src/payment-intake/` 新增覆盖任务书 14.1 的真实测试（创建/重复/成功/失败/验签失败/重复 Webhook/迟到 Webhook/金额不一致/币种不一致/Provider 超时/非法转换/支付与订单状态一致性）。实施结果见 `A_PAYMENT_CORE.md` 与 `PHASE33_TEST_REPORT.md`。冻结边界复核见 `investigation/00_BASELINE_VERIFICATION.md`。
