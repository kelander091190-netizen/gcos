# finalize 履约桥接与数字商品/服务交付设计（ORDER_FINALIZE_AND_DELIVERY_DESIGN）

| 字段 | 内容 |
|---|---|
| 任务编号 | `GCOS-MVP05-BUYER-GUEST-CHECKOUT-DECISION-PACK-COMPLETION-001` |
| 文档版本 | `DRAFT-1.0` |
| 生成时间 | `2026-12-01 18:43 +0800` |
| 任务性质 | `DESIGN ONLY / PENDING FOUNDER DECISION` |
| 覆盖差距 | C-7（主）、C-4、C-8；关联 C-3、C-5 |
| 冻结依据 | 16A Q-A:25-34；0013_quote_access_write.patch.sql:451-509；0006_orders_delivery.sql；PRD ORD-005/006、D4、H1 |

---

## 1. 问题定义：finalize 跨 cut 断点

当前冻结 `gcos_quote_order_finalize` 的实际行为：

```text
校验 token / revoked / TTL / tenant / status / request_hash / amount
  → INSERT customer_order（单商品字段）
  → gcos_quote_order_bind
  → gcos_quote_consume
  → UPDATE quote_access.history_readable_until
  → RETURN consumed_order_id
```

它**不写**：

- `order_item`；
- `order_access`；
- `delivery_entitlement`。

而公共店铺路径 `order.service.ts:325-349` 在同一 `withTenant` 事务写 `customer_order + order_item + order_access`，`:455-461` 在支付成功后写 `delivery_entitlement`。因此 Quote 订单返回 `consumed_order_id` 但没有 `order_no` 与访问凭证，无法走 `/public/orders/:orderNo/pay|query|download-url`。

这是商业主线的真实断点，不是文档缺口。

---

## 2. 红线与可选方案

### 2.1 红线（16A Q-A:32）

```text
不得新增旁路逻辑或改动冻结门面。
不修改 0013。
不修改 gcos_quote_access_lookup / gcos_quote_order_finalize 的签名或 intent 白名单。
不在 Cart 侧实现替代凭证校验。
```

### 2.2 方案比较

| 方案 | 描述 | 合规状态 | 风险 |
|---|---|---|---|
| A（推荐）外层同事务编排 | finalize 仍为唯一凭证门禁；在其后以同一 DB 事务写 `order_item` / `order_access`，支付成功后写 entitlement | 不改门面签名与 intent；需 D-7 明确授权 | 多行校验在外层，必须由事务原子性保证 |
| B 扩展 finalize 签名 | 传多行 items 给 finalize | 需书面豁免 16A Q-A:32 | 改动冻结 SQL、checksum 与重放语义，风险最高 |
| C 新建独立 definer 全权创建订单 | 新函数承担全部写入 | 若仍调用 finalize 门禁可考虑；否则形成旁路凭证校验 | 易被认定为绕过冻结门面，需 D-7 明确裁决 |
| D 不修复 | 保持现状 | 不推荐 | Checkout 链路不可用，Quote 订单无法支付/下载 |

本设计推荐 **A**：保留冻结门面，新增外层编排与新增表。**若创始人认为 A 仍触碰“不得新增旁路逻辑”，必须裁决 B 并给出书面豁免文本；否则不得实施。**

---

## 3. 推荐方案 A：同事务履约桥接

### 3.1 调用顺序

```text
BEGIN
  SET LOCAL app.tenant_id / app.user_id
  1. 前置校验 Cart / Quote / 全 item 快照 / cartVersion
  2. SELECT gcos_quote_order_finalize(... $9=token_hash, $10=q.request_hash ...)
       -- 冻结 Fail-Closed：凭证、撤销、TTL、租户、状态、主金额、首订单重放
  3. 读取 consumed_order_id_out
  4. INSERT order_fulfillment_bridge(order_id, quote_id, line_count, snapshot_hash)
  5. INSERT order_item[]（来自 quote_line； deterministic line_no）
  6. INSERT order_access(order_no, token_hash, order_id, tenant_id)
  7. UPDATE checkout_attempt → succeeded
COMMIT
```

### 3.2 原子性要求

- 步骤 2～7 必须在**同一事务**；任一步失败全部回滚，包括 quote consume。
- `gcos_app` 对 `order_item` / `order_access` 的 DML 在 `withTenant` 下受 RLS FORCE 约束。
- 不调用 `pg_terminate_backend`，不做无条件重试；失败按错误码分类处理。
- 首订单重放时 finalize 返回既有 `consumed_order_id`，外层必须以 `ON CONFLICT DO NOTHING` 或桥接表唯一约束避免重复行。

### 3.3 需要新增的约束

当前 `order_item` 未必具备可安全幂等的多行唯一键。建议新增 Migration（具体编号由实施阶段分配）：

```text
order_fulfillment_bridge
  order_id CHAR(26) PRIMARY KEY
  quote_id CHAR(26) NOT NULL UNIQUE
  line_count INTEGER NOT NULL
  snapshot_hash CHAR(64) NOT NULL
  created_at TIMESTAMPTZ NOT NULL

order_item 新增逻辑唯一键建议：
  UNIQUE (tenant_id, order_id, line_no)
```

- `line_no` 从 `quote_line.line_no` 复制，确定性生成；
- 重放时使用同一 line_no，插入冲突即视为已存在，不报错；
- 不修改冻结 0006 文件本身，以新增 Migration 增加约束或新增桥接表；是否允许需 D-7 授权。

### 3.4 访问凭证处理

- 首次 Checkout 成功：生成高熵 token，返回明文一次，`order_access.token_hash = sha256(token)`。
- 重放：不再返回明文 token；返回同一 `orderNo` / `orderId`。
- 遗失 token：通过 Buyer Session 或已验证认领路径发起重签，写审计；不得通过订单号直接重签。
- `order_access` 当前无过期/撤销字段；C-2 的对称生命周期另案，不反向削弱 `quote_access`。

---

## 4. 数字商品交付

### 4.1 当前能力

`order.service.ts` 已有安全下载链：

```text
resolveAccess(order_no, token_hash)
  → order + order_item + delivery_entitlement + file_object
  → 订单 paid + entitlement active + file 匹配 + available + clean + final_* 完整
  → 预签名下载 URL
```

该链本身可复用，但要求 Quote 订单具备 `order_item` 与 `order_access`。

### 4.2 多商品 entitlement 缺口

当前 `delivery_entitlement` 以 `order_id UNIQUE` 为交付幂等键，语义偏向单商品。多商品数字订单需 D-11 裁决：

| 选项 | 描述 | 影响 |
|---|---|---|
| A（推荐）新增 `delivery_entitlement_item` | 每个 order_item 一行，保留原 `delivery_entitlement(order_id)` 作为订单级授权 | 需新增表/迁移；下载按 item 校验 |
| B 扩展现有表 | 增加 `order_item_id` 并改唯一键 | 需改 0006 语义或新增迁移改约束；风险更高 |
| C 限制一单一数字文件 | 与 PRD 多商品 Cart 冲突 | 需 PRD 变更，不推荐 |

推荐 A：订单级 entitlement 保持兼容，新增 item 级明细支持多交付物。

### 4.3 释放条件

- Provider 权威状态成功；
- 金额、币种、商户关联与 Quote 快照一致；
- 订单状态 CAS 到 `paid`；
- 无争议冻结；
- 文件版本、hash、扫描状态满足 ORD-006；
- entitlement 写入幂等，重复 webhook 不重复发放。

---

## 5. 数字服务履约（S6）

### 5.1 PRD 依据

- D4:4202-4214：委托服务状态、超时与僵局处理；
- ORD-005:2031-2047：委托里程碑与事件；
- ORD-007:2067+：验收与自动完成为 P1，且受合同配置约束；
- N:4498：示例阈值和默认值在创始人确认前为 PROPOSED。

### 5.2 最小状态机 `[PROPOSED]`

```text
pending_payment
  → paid / accepted
  → ready_to_start
  → in_progress
  → waiting_buyer_review
  → revision_requested（可多轮，受额度约束）
  → delivered / ready_for_delivery
  → delivered_accepted
```

映射说明：

| PRD D4 状态 | 本设计内部状态建议 | 说明 |
|---|---|---|
| PENDING_CONFIRMATION | `accepted_pending` | 支付成功后等待商户确认范围/排期 |
| READY_TO_START | `ready_to_start` | 商户给出开始日期 |
| IN_PROGRESS | `in_progress` | 按里程碑推进 |
| WAITING_BUYER_REVIEW | `waiting_buyer_review` | 提交阶段或最终成果 |
| REVISION_REQUESTED | `revision_requested` | 校验剩余轮次与范围 |
| REVISION_EXHAUSTED | `revision_exhausted` | 继续修改必须新报价/变更单 |
| DELIVERED_ACCEPTED | `delivered_accepted` | 保留验收证据、时间、文件版本 |

### 5.3 新增数据建议

```text
service_fulfillment
  id CHAR(26) PK
  tenant_id CHAR(26)
  order_id CHAR(26) UNIQUE
  buyer_ref TEXT
  state TEXT
  accepted_at / started_at / submitted_at / accepted_by_buyer_at TIMESTAMPTZ NULL
  revision_limit INTEGER
  revision_used INTEGER
  auto_accept_policy_version TEXT NULL
  created_at / updated_at TIMESTAMPTZ

service_fulfillment_event
  id CHAR(26) PK
  fulfillment_id CHAR(26)
  actor_type / actor_id / from_state / to_state
  evidence_ref TEXT NULL
  created_at TIMESTAMPTZ
```

- 时间统一 UTC。
- 自动验收只有在市场政策/合同模板明确启用时可开启；不得默认静默完成（D4:4214）。
- 状态变化写事件，不改订单金额，不自动写账本。

### 5.4 与资金域边界

| 事件 | 允许动作 | 禁止动作 |
|---|---|---|
| `order.paid` | 创建/激活履约单 | 写退款或账本分录 |
| `fulfillment.submitted` | 通知买家、进入待验收 | 自动确认完成 |
| `fulfillment.accepted` | 状态终局、发完成事件 | 自动结算 |
| `fulfillment.disputed` | 发 dispute 事件、冻结交付 | 自动退款 |
| `refund.approved` | 退款域写记录 | 回改历史订单金额快照 |

---

## 6. 审计与不可篡改

- 订单、支付、退款、账本、争议、审计事件禁止业务硬删除（PRD H1:4333）。
- `order_fulfillment_bridge`、`service_fulfillment_event`、`audit_event` 只追加或通过状态字段封存。
- Guest 会话清理只针对 `buyer_session` 等临时凭证，不删交易历史。
- 任何状态变更必须记录 actor、时间、前后状态与证据引用。

---

## 7. 验证要求（未来实施阶段）

- finalize 失败时 Quote 未消费、无订单；
- finalize 成功但 order_item 插入失败时整事务回滚；
- 首订单重放不产生第二订单、不产生重复 order_item/order_access；
- order_no + token 可走查询/支付/下载链；
- 多商品逐行 entitlement 与文件匹配；
- 重复 webhook 不重复发放；
- 数字服务状态机不可越级、不可默认自动验收；
- 争议冻结可阻止下载但不删记录；
- 真实 PG / Provider 当前 `NOT RUN`。

---

## 8. 待裁决项

对应 `DECISION_REQUEST.md` 的 D-7、D-10、D-11、D-12、D-13。

---

## 9. 停止声明

本文件只设计履约桥接与交付边界。未修改 0013、0006、finalize 签名或 intent 白名单；未创建任何表或触发支付/交付。等待创始人裁决与实施授权。
