# GCOS-PHASE4-REFUND-ORDER-ENTITLEMENT-LEDGER-ACCEPTANCE-001

任务：`GCOS-PHASE4-INTERNAL-P0-READINESS-CLOSURE-IMPLEMENTATION-001` / P0-A  
状态：**PASS（隔离 PG16 运行态，MOCK_ONLY）**  
证据：`docs/internal-platform-completion/phase4-runtime/P0_A_REFUND_E2E_PG16_EVIDENCE.json`  
目标库：`gcos_phase4_p0_a_refund_pg16_rt_001`  
模板库：`gcos_phase3_1_e_mock_binding_pg16_rt_001`  
新数据 nonce：`1796558976191-aca69235a22fa5be`

## 1. 验证目标

使用全新测试数据补齐 Refund → Order → Entitlement → Ledger 运行态证据，覆盖：

1. Mock payment event → 冻结 PAY-SM → paid order。
2. `MOCK_ONLY_ORDER_BINDING` → 0027 binding 写入。
3. 退款申请、幂等、平台审批状态推进。
4. 全额成功后权益撤销。
5. Ledger observation-only 事件与 observation，不产生 reversal journal。
6. 重复事件、重复请求、绑定摘要与冻结语义保持。

## 2. PAY-SM 冻结语义

证据文件记录真实调用 `packages/contracts/dist/payment-state-machine.js` 的 reducer 结果：

| 事件 | kind | 状态变化 | fulfillment_signal |
|---|---|---|---|
| INTENT_CREATED | APPLIED | `requires_payment → processing` | NONE |
| PROVIDER_SUCCEEDED | APPLIED | `processing → succeeded` | CANDIDATE |
| duplicate provider event | DUPLICATE_NOOP | 保持 `succeeded` | NONE |

未修改 `payment-state-machine.ts`、`payment.ts`、`webhook.ts`、`amount.ts`。

## 3. 端到端运行态断言

| 断言 | 结果 |
|---|---|
| payment_state | `succeeded` |
| order_status | `paid` |
| refund_status | `SUCCEEDED` |
| entitlement_status | `revoked` |
| revoke_task_state | `DONE` |
| refund_request_count | 1（重复请求幂等） |
| financial refund event count | 1 |
| financial observation count | 1 |
| journal count | 1（仅原始 payment captured journal） |
| original journal id for refund path | NULL（无 reversal journal） |
| binding_id | `AK1W718A6DWD2E4DXCAVV9F1P1` |
| binding evidence SHA-256 | `0bf6f7a35a68ad275af5e035078d25aa2ed94c94eaefe559e79606e4c4250fe3` |

证据共 30 steps，全部 `returncode=0`（其中预期失败场景按断言记录），最终状态 `PASS`。

## 4. 关键链路

- `gcos_order_binding_insert_v1` 建立 `MOCK_ONLY` binding，重复插入返回同一 binding。
- `gcos_refund_insert_request_v2` 创建退款；第二次请求返回同一 refund id。
- `gcos_refund_transition` 推进 `UNDER_REVIEW → APPROVED → PROCESSING → SUCCEEDED`。
- `gcos_refund_ensure_revoke_task` / `claim` / `finish` 完成权益撤销任务，generation fencing 生效。
- `gcos_financial_record_event` 与 `gcos_financial_record_observation` 记录 `REFUND_SUCCEEDED_OBSERVED`，`ledger_status=OBSERVED_ONLY`。
- 未新增费用、佣金或收入冲回规则。

## 5. 边界与限制

- 本验收仅证明隔离 PG16 中内部链路一致，**不代表真实退款可处理真实资金**。
- 无真实 Provider retrieve/capture/refund 调用；无真实资金流、结算或 payout。
- 浏览器 E2E 未覆盖该新数据退款链；本项证据层级为数据库运行态，不冒充浏览器 E2E。
- PAY-SM、PAY-EI、Refund R2、Ledger v1 冻结语义未改变。
- 真实退款、真实 Provider 事件权威回查和响应丢失恢复仍为商业化阻断项。

结论：**P0-A 内部缺口关闭；COMMERCIAL RELEASE: NOT READY**。
