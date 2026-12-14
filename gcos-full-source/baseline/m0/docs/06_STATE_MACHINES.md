# GCOS M0-01 · 06 状态机设计

> 原则：order_status / payment_status / fulfillment_status / refund_status / dispute_status 五状态分离，由不同事件驱动，确定性 reducer 汇总；冲突进入 `needs_review`，非法转移返回 409 并留审计；终态不得回到普通处理中；商户 UI 不能手动写 paid。

## 1. 订单状态机（ORD-003 / T-024）

```
draft ──提交──> pending_payment ──支付处理──> payment_processing
                      │                            │
                      │(超时/取消)                  ├─成功且金额币种匹配─> paid
                      ▼                            ├─失败─> pending_payment(可重试)
                    expired                        └─迟到成功─> late_payment_review

paid ──接单──> in_fulfillment ──交付──> delivered ──验收/自动验收──> completed
  │                                                                  │
  ├─全额退款─> refunded ◄──部分退款── partially_refunded              │(售后期内)
  ├─争议─> disputed                                                   │
  └─取消(未交付)─> cancelled                                          ▼
                                                               (终态，不回退)

late_payment_review ──授权运营/系统解除──> paid 或 refunded
```

| 状态 | 进入条件 | 允许动作 | 终态? |
| --- | --- | --- | --- |
| draft | 创建订单草稿 | 提交、放弃 | 否 |
| pending_payment | Quote 转订单成功 | 支付、取消、超时 | 否 |
| payment_processing | PaymentIntent 创建 | 等待 Provider 结果 | 否 |
| paid | 权威成功 + 金额/币种/账户匹配 | 履约、退款、争议 | 否 |
| in_fulfillment | 商户接单 | 交付、留言、取消(规则内) | 否 |
| delivered | 交付物上传并授权 | 验收、争议 | 否 |
| completed | 买家验收/合规自动验收 | 售后(退款/争议) | 是(业务) |
| partially_refunded / refunded | 退款确认 | 争议(残余) | 退款为终态 |
| disputed | 拒付/争议事件 | 举证、裁决 | 否 |
| cancelled / expired | 取消或超时 | 无 | 是 |
| late_payment_review | 支付迟到、金额不符 | 仅系统/授权运营解除 | 否(隔离态) |

## 2. 支付状态机（PAY-004 / T-019~T-024）

```
requires_payment ──创建Intent──> processing ──Provider成功──> succeeded
       │                            │                          │
       │(失败)                      ├─requires_action──(买家操作)─┤
       ▼                            ├─失败─> failed              │
    failed                          └─超时─> unknown_review       │(退款)─> refund_pending
                                                                  
succeeded ──退款──> refund_pending ──Provider确认──> refunded
         ──拒付──> disputed
unknown_review ──retrieve权威状态──> succeeded / failed / refunded / needs_review
```

| 状态 | 语义 | 关键规则 |
| --- | --- | --- |
| requires_payment / requires_action | 待买家操作 | 返回页不伪造成功 |
| processing | 已提交 Provider | 超时先 retrieve，不盲目重试 |
| succeeded | Provider 权威成功 | 必须核对金额、币种、账户引用；否则 unknown_review |
| failed | Provider 权威失败 | 可重试需新幂等键语义 |
| unknown_review | 超时/乱序/金额不符 | 不自动履约；建告警与工单 |
| refund_pending / refunded | 退款中/完成 | API 200 不等于到账；以 Provider 确认标记 |
| disputed | 拒付 | 进 dispute 状态机 |

## 3. 退款与拒付状态机（PAY-008/009 / E2 / T-025~T-028）

```
退款申请(refund_requested)
   ├─商户/平台审批通过─> refund_approved ──提交Provider─> refund_processing
   │                                                      ├─确认─> refunded
   │                                                      └─失败─> refund_failed(可人工)
   └─拒绝─> refund_rejected (无账务分录，留原因与申诉入口)

拒付(dispute_opened) ──证据提交(deadline内)──> dispute_under_review
   ├─胜诉─> dispute_won (资金恢复按 Provider 事实)
   ├─败诉─> dispute_lost (loss 按合同责任)
   └─超时未举证─> dispute_lost_default
   └─触发负余额─> negative_balance_case
```

退款费用冲回（PRD E2，MUST 按政策版本覆盖）：
| 场景 | 商品金额 | 买家平台费 | 商户抽成 |
| --- | --- | --- | --- |
| 全额（商户未开始/取消/平台错误） | 100% | 退 100% | 冲回 100% |
| 全额（买家开始前，依披露政策） | 依政策 | 退 100%（可配置覆盖） | 冲回 100% |
| 部分退款 | 按批准金额 | 按占比，≤实收 | 按占比冲回 |
| 交付后争议获准 | 按裁决 | 按比例/全额 | 按比例 |
| 被拒绝 / Chargeback | 0 / 不等同退款 | 0 / 不自动退 | 0 / 不自动冲回 |

公式（可复算、half-up、原币种）：
- `buyer_fee_refund = min(original_buyer_fee, round_half_up(original_buyer_fee × refundable_item_basis / original_item_basis))`
- `merchant_commission_reversal = min(original_commission, round_half_up(original_commission × refundable_commission_basis / original_commission_basis))`
- MUST：原币种、原通道、原 reference；Provider 不支持原币退款 → 人工财务流程，禁止静默换汇。

## 4. 数字交付状态机（ORD-006 / FILE-004 / T-035~T-036）

```
文件扫描: PENDING_SCAN ──CLEAN──> 可发布/可下载
              ├─INFECTED──> QUARANTINED
              ├─SCAN_FAILED──> QUARANTINED
              └─TIMEOUT(>10min)──> 重试/QUARANTINED

交付: delivered(交付物关联通过扫描的版本) ──下载授权(短效/限次/绑定order+tenant)──> downloaded
      重新上传产生新 DeliveryVersion ──> 重新授权；旧版本按保留策略
```

## 5. 委托服务履约状态机（PRD D4）

```
PENDING_CONFIRMATION ──商户确认──> READY_TO_START ──开始──> IN_PROGRESS
        │(3工作日提醒/5工作日可自动取消)      │(未开始超2工作日提醒→5工作日运营待办)
        ▼                                      ▼
    cancelled                          WAITING_BUYER_REVIEW ──修改──> REVISION_REQUESTED
                                              │                         │(额度0)─> REVISION_EXHAUSTED
                                              ├─验收─> DELIVERED_ACCEPTED
                                              └─7天提醒/14天后合规自动验收─> DELIVERED_ACCEPTED
```

- 自动状态变更必须提前披露、发送通知、提供申诉入口；是否启用自动验收由市场政策/合同模板控制。
- 修改额度为 0 后继续修改必须由商户提供额外报价并由买家确认，不得自动收费。

## 6. Trust & Safety 案件状态机（附录 J）

```
submitted ──完整性检查──> needs_information ──补充──> triage
triage ──临时限制──> temporarily_restricted ──通知商户──> merchant_notified
                                                          │
merchant_notified ──申辩──> counter_notice_received ──> under_review
under_review ──成立──> upheld ──> closed
             ──不成立──> reinstated ──> closed
             ──证据不足──> (维持/解除限制,复核日期) ──> closed
任一决定 ──申诉──> appealed ──不同审核人/法律顾问复核──> closed
```

- 原决定审核人与申辩复核人分离；高风险双人/Legal review。
- 不得删除证据、hash、版本、下载事件、交易关联；恢复必须记录时间与范围。
- SLA（建议值，非法定期限）：Critical 4h 分流、High 1 工作日、Normal 2 工作日、Low 3 工作日。

## 7. 通用转移规则

- 每次转移记录：from/to/event/actor/tenant_id/timestamp/reason/前置状态/业务校验/副作用/审计。
- 终态不得回退；冲突进 needs_review；客户端不得直接写状态。
- Webhook 乱序：按 Provider 权威状态与版本推进，不按接收时间覆盖；重复事件无副作用。
- 状态汇总 reducer 必须确定性，供订单列表与报表一致使用。
