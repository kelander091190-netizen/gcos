# Checkout 业务幂等与崩溃恢复设计（CHECKOUT_IDEMPOTENCY_AND_RECOVERY）

| 字段 | 内容 |
|---|---|
| 任务编号 | `GCOS-MVP05-BUYER-GUEST-CHECKOUT-DECISION-PACK-COMPLETION-001` |
| 文档版本 | `DRAFT-1.0` |
| 生成时间 | `2026-12-01 18:43 +0800` |
| 任务性质 | `DESIGN ONLY / PENDING FOUNDER DECISION` |
| 覆盖差距 | C-5（主）、C-4、C-7、C-8；关联 C-2 |
| 冻结依据 | BUY-007:1887-1903；D3:4188-4200；16A Q-A:25-34 |

---

## 1. 当前缺口

- PRD BUY-007 要求 Create Order 支持 `Idempotency-Key`：同一买家、同一 key、同一请求返回同一结果。
- 当前 `Quote.idempotency_key` 是 Quote 创建幂等键，不是 Order 创建幂等键。
- `x-request-id` 是 trace id，不是业务幂等键。
- Order 侧无 `idempotency_key` 列。
- `quote_consumed_order_uq` 只能保证一 Quote 一 Order，不能保证“同 key 同请求返回同结果”。
- 当前 Checkout POST 消费者不存在。

---

## 2. 设计目标

1. 网络重试、客户端超时重试、服务端 Commit 后响应丢失均不产生第二笔订单。
2. 同 key 不同内容必须冲突，不能静默返回首结果。
3. 一 Quote 只能成功转成一个 Order。
4. 崩溃窗口可判定、可恢复、可审计；不得靠无条件重试掩盖错误。
5. Payment Intent 与订单一一对应；Webhook 重复/乱序不重复收费或发货。

---

## 3. 幂等键定义

```text
scope = (buyer_ref, idempotency_key)
fingerprint = sha256(canonical_json({
  cartId, quoteId, cartVersion, requestHashV2,
  termsVersion, regionCode, endpointVersion
}))
```

- `Idempotency-Key` 由客户端生成，建议 UUIDv4 或 ULID；
- 长度与字符集校验，拒绝空值；
- 必须绑定 Buyer Session 的 `buyer_ref`，不得跨买家复用；
- 不包含 token、金额、支付状态；
- `x-request-id` 继续仅作 trace。

---

## 4. `checkout_attempt` 状态机（新增）

```text
[none]
  → pending
      → succeeded（订单创建事务 Commit 成功）
      → failed（可分类失败，未创建订单）
      → conflict（同 key 不同 fingerprint）
      → abandoned（超时回收，需安全恢复）
```

| 字段建议 | 说明 |
|---|---|
| `buyer_ref` + `idempotency_key` | 唯一键 |
| `fingerprint` | 请求规范摘要 |
| `quote_id` / `cart_id` / `cart_version` | 请求绑定 |
| `status` | pending / succeeded / failed / conflict / abandoned |
| `order_id` / `order_no` | 成功结果摘要 |
| `result_digest` | 可返回给客户端的稳定结果摘要 |
| `error_code` | 失败分类 |
| `expires_at` | pending 回收窗口 |
| `created_at` / `updated_at` | UTC |

约束：

- `UNIQUE (buyer_ref, idempotency_key)`；
- `UNIQUE (quote_id)` 成功订单指向可选，与 `quote_consumed_order_uq` 共同保证一 Quote 一 Order；
- 状态只能按状态机前进，不回退；
- `succeeded` 后不允许改写结果；
- 不硬删除交易相关记录。

---

## 5. 标准处理流程

```text
1. 解析 Buyer Session / CSRF / Idempotency-Key
2. 计算 fingerprint
3. 查 checkout_attempt：
   - succeeded + 同 fingerprint → 返回首结果摘要
   - succeeded + 不同 fingerprint → 409 CHECKOUT_IDEMPOTENCY_CONFLICT
   - pending + 同 fingerprint → 等待或按恢复协议续做
   - pending + 不同 fingerprint → 409
   - failed/conflict → 返回对应错误，不创建新订单
4. 创建 attempt(pending)
5. 同事务执行：
   - 全 item 快照校验
   - 冻结 finalize Fail-Closed
   - order_item[] / order_access 写入
   - attempt → succeeded
6. Commit 后返回响应
```

---

## 6. 崩溃窗口分析

| 窗口 | 崩溃点 | 状态 | 恢复策略 |
|---|---|---|---|
| W1 | attempt 写入前 | 无记录 | 重试等同新请求；若订单已存在另由 Quote 约束保护 |
| W2 | attempt=pending，finalize 前 | pending | 同 fingerprint 请求可续做；不同指纹 409 |
| W3 | finalize 成功，order_item 写入中 | DB 事务未 Commit | 整体回滚；Quote 不消费；重试重新走完整流程 |
| W4 | DB Commit 成功，HTTP 响应前 | attempt=succeeded | 重试返回首结果摘要；不创建新订单 |
| W5 | 支付 Intent 已创建，Checkout 返回失败 | 订单可能已存在 | 查询 attempt/order 再决定，不创建新 Intent |
| W6 | Provider 成功，Webhook 丢失 | 订单 paid 状态未知 | 对账查询 Provider 权威状态，幂等补状态与 entitlement |
| W7 | entitlement 写入失败 | 订单 paid 但无交付 | 进入补偿队列；不重复扣款；不把失败当成功 |

### 6.1 pending 恢复规则

- 同 fingerprint：
  - 若 attempt 未超过窗口且订单未创建：可续做；
  - 若订单已创建：转 W4 返回首结果；
  - 若超时：标记 `abandoned`，要求显式恢复，不做无条件重试。
- 不同 fingerprint：立即 409，不覆盖 pending。
- 恢复必须写审计：attempt id、fingerprint、恢复动作、结果，不写 token。

---

## 7. 响应策略

### 7.1 首次成功

返回 `orderNo`、`orderId`、`status`、`amountMinor`、`pricingCurrency`、明文 `accessToken` 一次、`idempotent=false`。

### 7.2 重放成功

返回同一订单标识与状态摘要，`accessTokenReturned=false`。

- 原因：明文凭证不能落库，重放不得重新凭空产生同一 token；
- 客户端丢失 token：通过 Buyer Session 或已验证认领路径重签，写审计；
- 订单号不是凭证，重签不得只凭订单号。

这是 D-4 的明确子决策项；若创始人要求重放也返回可访问凭证，需要单独定义安全重签协议。

---

## 8. 与 Quote / finalize 的交互

- `quote_consumed_order_uq` 仍是“一 Quote 一 Order”的最后防线；
- `gcos_quote_order_finalize` 仍负责凭证、撤销、TTL、租户、状态、首订单重放；
- 外层 attempt 不替代凭证门禁；
- 不同 key 指向已消费 Quote：
  - 当前源码事实：facade 按可信 `request_hash` 返回首订单，hash 不同则 409；
  - DR-004 不裁决，本包不改变历史记录，等待 D-10。

---

## 9. 支付幂等

| 项目 | 规则 |
|---|---|
| Intent key | 由 `order_id` 或 checkout attempt key 确定性派生，一单一 Intent |
| 创建时机 | 订单事务 Commit 后，不得在 attempt=pending 时提前创建 |
| Webhook | 按 Provider event id 幂等；重复事件返回成功但不重复改状态 |
| 金额校验 | Provider 成功金额/币种/商户必须与订单快照一致 |
| 状态更新 | `WHERE status IN (...)` CAS；并发成功按幂等处理 |
| entitlement | `ON CONFLICT DO NOTHING` 或 item 级唯一键保证一次发放 |
| 失败/拒付 | 进入 dispute/refund 域，不在 Checkout 内改历史金额 |

---

## 10. 审计与禁止项

必须记录：attempt 生命周期、fingerprint、错误码、恢复动作、订单关联、支付事件 digest。

禁止：

- 记录明文 token、Idempotency-Key 本体作为日志主键、Provider 完整响应中的敏感字段；
- 无条件重试；
- 用 `x-request-id` 冒充幂等键；
- 用同 key 不同请求静默返回首结果；
- 在失败时硬删除订单、Quote、支付或审计记录。

---

## 11. 验证矩阵（未来实施阶段）

- 同 key 同 body 重试 2/10/100 次：一订单；
- 同 key 不同 body：409；
- 不同 key 同 Quote：按 DR-004 当前源码行为，不自行裁决；
- W1～W7 故障注入；
- Commit 后响应丢失；
- finalize 失败后 Quote 未消费；
- order_item/order_access 写入失败整体回滚；
- 重复 Webhook、乱序 Webhook、金额不匹配；
- 支付成功但 entitlement 失败补偿；
- 并发同 key、并发不同 key、跨买家同 key 隔离。

---

## 12. 待裁决项

对应 `DECISION_REQUEST.md` 的 D-4、D-7、D-10。D-4 必须明确重放响应是否返回可访问凭证，以及 pending 超时窗口。

---

## 13. 停止声明

本文件仅设计幂等与恢复协议。未新增 attempt 表、未实现 Checkout POST、未连接 Provider。等待创始人裁决与实施授权。
