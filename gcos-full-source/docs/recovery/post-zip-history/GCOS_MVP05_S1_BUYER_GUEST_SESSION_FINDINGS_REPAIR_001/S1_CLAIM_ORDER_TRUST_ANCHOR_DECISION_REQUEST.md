# Decision Request — S1 Guest Order Claim Trust Anchor

**编号：** `GCOS-MVP05-S1-CLAIM-ORDER-TRUST-ANCHOR-DR-001`  
**关联修复任务：** `GCOS-MVP05-S1-BUYER-GUEST-SESSION-FINDINGS-REPAIR-001`  
**状态：** `PENDING FOUNDER DECISION` — 本文件不构成实施授权。  
**阻断发现：** `IR-S1-001`（P0，订单认领校验缺失）

## 1. 问题

当前 `customer_order` 冻结模型只有 `buyer_email`、`order_no`、`tenant_id` 等字段，没有 `buyer_ref`、认领状态、验证时间或任何可将订单与特定 Guest Principal 可信关联的字段。

证据：

```text
infrastructure/db/0006_orders_delivery.sql:85-109
  customer_order(id, tenant_id, order_no, store_id, product_id, status,
                 buyer_email, amount_minor, pricing_currency, ...)
  无 buyer_ref / claimed_by / claim_verified_at

infrastructure/db/0013_quote_fee.sql:620,682-685
  gcos_quote_order_finalize(p_order_id, p_order_no, p_buyer_email, ...)
  写入 customer_order.buyer_email = p_buyer_email；该值来自调用方参数。

apps/api/src/buyer/buyer-claim.service.ts（修复前）
  requestClaim 仅接受客户端 orderNo + email；未查询订单是否存在/归属/未认领。
```

`order_access` 是基于 `(order_no, token_hash)` 的 bearer 凭证索引，不是 Buyer 身份凭证，也不能证明订单属于某个 `buyer_ref`。

依据任务书：如当前订单模型无法支持可靠验证，必须报告阻塞，不得用弱校验绕过。因此本轮未实现“把客户端 orderNo + email 与订单表 buyer_email 做一次相等比较即允许认领”的弱校验。

## 2. 为什么不能在当前授权边界内闭合

- 禁止修改冻结 Migration `0006` / `0013` / `0014`。
- S1 授权只覆盖 Buyer / Guest Session 身份基础，不覆盖 S2–S8 的 Checkout / finalize / Quote 链路重设计。
- 在订单创建时不写入可信 `buyer_ref`，事后无法从数据库证明“该订单原本属于该 Guest Principal”。
- 仅比较 `order_no` 与 `buyer_email` 会继续满足“不得仅凭客户端提供的 orderNo 和邮箱完成认领”的禁令。

## 3. 候选方案（不推荐即不实施）

### 方案 A — 订单侧可信 Guest Principal 锚点

在订单创建链路中写入服务端派生的 `buyer_ref` 与验证状态，认领时查询该锚点。

- 优点：语义最强，订单与 Guest Principal 有原始绑定。
- 代价：需要新增 Migration，并改动 Checkout / finalize 传参链；涉及 S2/S5 边界，需单独授权。

### 方案 B — 服务端签发 claim anchor

Checkout 完成后签发一次性、服务端签名的 claim ticket，绑定 `order_no + buyer_ref + email_digest`，存入独立新表；认领时验证 ticket 与订单存在性。

- 优点：不动冻结订单表结构，可保持订单模型不变。
- 代价：仍需改 Checkout / finalize 编排和新增表，属于 S2/S5 范围，需单独授权。

### 方案 C — 明确接受 email-code + 订单 buyer_email 匹配作为信任锚点

由创始人书面接受风险后，才把 `customer_order.buyer_email` 视为原始联系方式，并以发往该邮箱的验证码证明控制权。

- 优点：最快。
- 风险：与本次任务书“不得仅凭客户端提供的 orderNo 和邮箱完成认领”存在冲突，必须由创始人明确裁决是否构成可信验证关系。

## 4. 需要创始人裁决的问题

1. 选择 A / B / C 中哪一种作为 IR-S1-001 的正式修复方向？
2. 若选择 A 或 B，授权哪个后续阶段实施（S2 / S5 或独立任务）？
3. 若选择 C，请明确书面接受：订单 `buyer_email` 由下单时输入产生，代码验证仅证明当前邮箱控制权，不证明订单创建时的身份归属。
4. 是否要求在修复前继续禁止任何真实认领、真实通知器接入与 Buyer 权益绑定？

## 5. 当前状态

```text
IR-S1-001: BLOCKED PENDING FOUNDER DECISION
本轮是否实现弱校验: NO
是否修改 0006/0013/0014: NO
是否执行 SQL/Migration: NO
是否连接 PostgreSQL/Redis: NO
S2/S5: NOT AUTHORIZED
```
