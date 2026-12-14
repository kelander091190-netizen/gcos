# PAY-EI 状态转换与履约边界说明

## 1. 唯一状态出口

PAY-EI 不定义任何新支付状态。所有目标状态来自冻结 PAY-SM 的 `result.fact.to`：

- `INTENT_CREATED`：`requires_payment → processing`，`NONE`
- `PROVIDER_SUCCEEDED`：`processing → succeeded`，`CANDIDATE`
- `PROVIDER_FAILED`：`processing → failed`，`NONE`
- `TIMEOUT`：`processing → unknown_review`，`NONE`
- `CANCELLED`：`processing → cancelled`，`NONE`
- `RETRIEVE_RESULT`：按 `retrieve_result` 映射为 `processing / succeeded / failed / needs_review / unknown_review`
- `EVENT_ID_CONFLICT`：`needs_review`，`NONE`
- `EVIDENCE_MISMATCH_QUARANTINE`：`unknown_review`，`NONE`
- `REJECTED_ILLEGAL` / `UNSUPPORTED_EVENT`：保持当前状态，`NONE`

`fact.to` 是唯一权威状态出口；`event.from` 仅作审计参考，永不作为状态来源。

## 2. CANDIDATE 不是履约授权

只有 `CANDIDATE` 事实信号不足以履约。PAY-EI 调用 settlement 的严格条件：

```ts
kind === 'APPLIED'
&& result.fulfillment_signal === 'CANDIDATE'
&& result.fact.to === 'succeeded'
```

三者缺一即 `settlement = NOT_ATTEMPTED`。`EVENT_ID_CONFLICT`、证据不一致、非法转换、UNKNOWN、ROLLED_BACK、DUPLICATE 均不触发 settlement。

## 3. DEC-003-1 冲突处理

同一 `external_event_id` 出现不同 normalized content 时：

1. 冻结 reducer 返回 `EVENT_ID_CONFLICT`；
2. 状态进入 `needs_review`；
3. 首次事件 digest / summary 保留，不被覆盖；
4. `fulfillment_signal = NONE`；
5. 生成 `EVENT_ID_CONFLICT` 告警意图；
6. 不自动恢复、不重新处理、不履约。

## 4. 证据信任边界

- expected evidence 必须来自 `ExpectedEvidenceProvider`，即订单/Quote 等可信本地来源；
- 事件自身携带的 `evidence` 只用于与 expected evidence 比对；
- 不允许事件携带的证据自我认证；
- 缺失 expected evidence 时返回 `EXPECTED_EVIDENCE_MISSING`，不落库、不履约。

## 5. 提交结果语义

| 结果 | 支付事实 | 通知 | 履约 |
|---|---|---|---|
| `COMMITTED` | 以 audit / state 为准 | 可触发已提交告警意图 | 仅满足严格条件时可尝试 |
| `ROLLED_BACK` | 无事实 | 不派发依赖结果的通知 | 不允许 |
| `UNKNOWN` | 未裁决 | 不派发依赖结果的通知 | 不允许；进入恢复任务 |
| 权威恢复为 COMMITTED | 以原 audit 为准 | 允许 outbox 继续 | 仅满足严格条件时可尝试 |
| 仍 UNKNOWN | 保持未裁决 | 只允许恢复类告警 | 不允许 |

## 6. 已验证路径

- 正常成功只 settlement 一次；
- 同 ID 重复投递不重复 settlement；
- 乱序 TIMEOUT 后 retrieve 成功可恢复并 settlement 一次；
- 同 ID 异内容冲突不 settlement；
- cancelled 后迟到成功进入 `needs_review`，不 settlement；
- 非法状态转换不改状态、不 settlement；
- UNKNOWN 不 settlement，权威恢复后 settlement 一次。
