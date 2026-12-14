# Buyer / Guest Checkout 架构评估补充（ARCHITECTURE_ASSESSMENT_SUPPLEMENT）

| 字段 | 内容 |
|---|---|
| 任务编号 | `GCOS-MVP05-BUYER-GUEST-CHECKOUT-DECISION-PACK-COMPLETION-001` |
| 文档版本 | `DRAFT-1.0` |
| 生成时间 | `2026-12-01 18:43 +0800` |
| 任务性质 | `DESIGN ONLY / PENDING FOUNDER DECISION / NOT IMPLEMENTATION AUTHORIZATION` |
| 前置包 | `GCOS-MVP05-BUYER-GUEST-CHECKOUT-ARCHITECTURE-DECISION-001`（八份文件已完成） |
| 证据基线 | 工作区当前源码 + 冻结 PRD v2.2 原件 + 冻结 Migration 0013/0014 + 16A Q-A + `01_FOUNDER_DECISIONS.md` |
| 结论 | **技术上可形成可实施方案；当前仍不得实施。全部方案处于 PENDING FOUNDER DECISION。** |

---

## 1. 本补充的任务定位

本文件不重复上一轮现状调查，而是把已确认的 C-1～C-9 差距转化为：

1. 可进入后续源码任务的完整技术方案；
2. 明确的创始人决策选项；
3. 精确的源码、数据库、安全影响清单；
4. 可直接拆分为 S0～S8 的分阶段实施计划。

本轮严格遵守：

- 未修改任何应用源码、配置、冻结 PRD、冻结 Migration、历史决策文件；
- 未创建、执行或回滚任何 Migration；
- 未连接 PostgreSQL、Redis 或支付 Provider；
- 未读取、轮换或发布任何凭证；
- 未修改 RLS 策略、权限或 SECURITY DEFINER 门面；
- 未把离线静态核验描述为真实运行态验收。

---

## 2. 已核验的证据基线

### 2.1 冻结 PRD 原文

- `GCOS_Core_Product_Production_PRD_v2.2.md`
  - BUY-001～BUY-009：公开店铺、Guest 归属、单商户 Cart、服务端 Quote、费用披露、结账确认、Idempotency-Key、异常与订单中心。
  - D1/D2/D3：商品版本快照、单商户 Cart、`cart_version` 乐观锁、Quote TTL 与一 Quote 一 Order。
  - D4:4202-4214：委托服务状态、超时与僵局处理。
  - ORD-005:2031-2047：委托履约里程碑与事件。
  - ORD-006:2049-2065：数字交付、私有文件版本、付款状态校验、授权买家下载。
  - H1:4326-4335：ULID 仅作标识、UTC、软删除、订单/支付/账本/争议/审计禁止硬删除。
  - N:4488-4498：冲突登记、PROPOSED 默认值不得当作已签署政策。
  - DEC-001～DEC-008:4475-4486：均为建议默认值。

### 2.2 冻结决策与裁决

- `01_FOUNDER_DECISIONS.md`
  - OPEN-4：不改 0013 冻结 SQL 与 checksum，DESIGN ONLY。
  - MED-3：方案 D，保留 `gcos_app` 直购链路至 S2。
  - DR-004 / DR-018：三种表述并存，与源码冲突，不裁决。
- `16A_MVP05_S2_QUOTE_BOUNDARY_Q_A_DECISION.md`
  - Q-A：Cart 创建不验证 Quote Access token；Quote ID 不是访问凭证；Cart 不是消费授权。
  - Q-03：active Cart 命中同 Quote 幂等返回；不同 Quote 返回 `409 CART_QUOTE_CONFLICT`。
  - 红线：最终消费必须由既有 `gcos_quote_order_finalize` Fail-Closed 承担；不改 0013，不改门面签名或 intent 白名单，不在 Cart 侧实现替代凭证校验。

### 2.3 当前源码与 Migration 事实

- 当前无独立 Buyer / Guest Principal。
- Cart 与 Quote 的既有入口由 Merchant `SessionGuard` 驱动；`buyer_ref = dto.buyerEmail.trim().toLowerCase()` 是自报字符串。
- `buildCheckoutInput()` 只读 hand-off，无 POST Checkout 消费者；`CheckoutInput` 明确无 orderId、无客户端金额、无支付状态。
- `requestHash = sha256(JSON.stringify({productId, regionCode}))`，不含数量、多 item、Cart 版本或费用政策版本。
- `isCheckoutReady()` 只校验锚商品。
- `QUOTE_TTL_MS = 30min`；`quote_ttl_chk CHECK (expires_at = created_at + interval '30 minutes')`。
- `gcos_quote_order_finalize` 只 `INSERT customer_order`，随后 bind/consume/更新 `quote_access.history_readable_until`；不写 `order_item`、`order_access`、`delivery_entitlement`。
- 公共店铺路径在同一 `withTenant` 事务写 `customer_order + order_item + order_access`，支付成功后写 `delivery_entitlement`。
- `order_access` 为无 RLS 精确键信任域，有 `GRANT SELECT, INSERT, UPDATE, DELETE`，但无过期、撤销、认领字段。
- `gcos_app` 为 `NOSUPERUSER NOBYPASSRLS`；业务表 ENABLE + FORCE RLS。

---

## 3. C-1～C-9 处理总表

| 差距 | 本补充的处理结论 | 目标阶段 | 依赖决策 | 冻结边界 |
|---|---|---|---|---|
| C-1 Quote TTL | 保持冻结 30min 为默认；PRD DEC-002 15min/72h 仅作待裁决业务值。业务值裁决与是否重开 0013 是两次独立决策。 | S0 / S2 | D-3 | 未获书面豁免前不改 0013、不改 `quote_ttl_chk` |
| C-2 Guest 凭证生命周期 | 新增 `buyer_session` 与独立 Cookie/Guard；token 仅哈希落库；过期、撤销、轮换、认领失败零重试；不反向削弱 `quote_access`。 | S1 | D-1 / D-2 / D-8 | 不改 Merchant/Platform Session；不改 quote_access 冻结语义 |
| C-3 硬删除边界 | 交易、支付、账本、争议、审计记录禁止硬删除；只撤销/封存临时会话与凭证，不删历史订单。 | 全阶段 | D-13 | 不以 `GRANT DELETE` 为执行硬删除的授权 |
| C-4 DR-004 重放语义 | 完整列出三种冲突表述与行为差异；本包不裁决。实施默认以当前源码为准：consumed + 同可信 request_hash 返回首订单，不同则 409。 | S0 / S4 | D-10 | 不改 `01_FOUNDER_DECISIONS.md` 的「不裁决」状态 |
| C-5 Checkout 幂等 | 新增独立 `checkout_idempotency_key` 与 attempt 状态机；同 buyer+key+指纹返回同结果；同 key 不同指纹 409；一 Quote 一 Order 由 DB 约束保证。 | S4 | D-4 | `x-request-id` 不得冒充幂等键；不绕过 finalize |
| C-6 Guest Principal | 新增服务器端 Guest Principal，与 Tenant 正交；`req.buyer` 独立于 `req.auth`；Tenant 仅由服务端 store/Quote/Cart 快照派生。 | S1 | D-1 / D-5 | 不改 Merchant/Platform Guard 语义 |
| C-7 finalize 履约断点 | 保留冻结门面签名与 intent 白名单；在同一 DB 事务中由新增编排层补齐 `order_item`、`order_access`，支付成功后补齐 `delivery_entitlement`；多商品/多文件通过新增表与适配器解决。 | S5 / S6 | D-7 / D-11 / D-12 | 不改 0013；不在 Cart 侧做替代凭证校验 |
| C-8 多商品完整性 | 新增 `quote_line`、全 item 快照校验、canonical `requestHash`；金额全部由服务端 Quote 快照生成，客户端零可信金额。 | S3 | D-6 | finalize 仍承担 Token/TTL/撤销/租户/金额主额门禁；外层校验不替代凭证门禁 |
| C-9 buyer_ref 身份 | `buyer_ref` 改为服务端派生匿名稳定标识；自报 email 只作联系与认领；认领通过 `buyer_identity_link` 映射到 `app_user_id`，历史订单不重写 buyer_ref。 | S1 / S2 | D-1 / D-8 | 不把 ULID、订单号、email 当授权凭证 |

---

## 4. 目标架构分层

```text
Guest Principal / Buyer Session
  │  gcos_buyer_session cookie → buyer_session(token_hash) → req.buyer
  │  与 Tenant 正交；不注入 Merchant req.auth
  ▼
Cart（单商户、服务端快照、cart_version）
  │  tenant 由 store 服务端解析；buyer_ref 服务端派生
  ▼
Quote（不可变快照、quote_line 多行、requestHash v2）
  │  30min 冻结 TTL；金额/费用/币种/版本全部服务端生成
  ▼
Checkout（独立幂等键、attempt 状态机、同一 DB 事务）
  │  Idempotency-Key + canonical fingerprint + 一 Quote 一 Order
  ▼
Order（customer_order + order_item + order_access）
  │  冻结 finalize 继续做 Fail-Closed 最终消费门禁
  ▼
Payment（ Provider Intent / Webhook / 状态 CAS / 幂等）
  │  支付成功且金额/币种/商户匹配后才释放履约
  ▼
Delivery
  ├─ 数字商品：delivery_entitlement + 私有文件版本 + 安全下载
  └─ 数字服务：service_fulfillment 最小状态机 + 通知/事件
```

### 4.1 后续资金域边界（本包不实施）

| 域 | 架构边界 | 本包要求 |
|---|---|---|
| Refund | 由支付终局状态与退款政策版本驱动，生成独立退款记录 | Checkout/Order 只发事件，不直接写退款账 |
| Ledger | 由支付、退款、费用政策事件派生分录 | 不把订单金额字段当账本 |
| Dispute | 独立状态机，不等同退款 | Chargeback 不自动冲回账本 |
| Settlement | 按 Provider 结算文件与商户关联对账 | 不因订单创建或下载改变结算状态 |

---

## 5. 实施可行性与关键约束

### 5.1 可行性结论

- 在**不修改 0013 冻结门面签名与 intent 白名单**的前提下，可以通过「新增表 + 新增编排层 + 新增路由 + 新增 Guard」形成完整 Buyer/Guest 主线。
- 但多商品、多数字交付物、数字服务状态机需要新增数据库对象；这些均属于后续独立授权范围。
- 若裁决要求改 Quote TTL 或扩展 finalize 签名，属于对冻结边界的变更，必须先取得明确书面裁决与单独授权。

### 5.2 上线前置阻塞（当前未关闭）

| 阻塞项 | 当前状态 |
|---|---|
| E13 / D-21 runtime four-tuple | `UNKNOWN` |
| `gcos_app` 真实认证 | 历史 `AUTH_FAIL`，根因 UNKNOWN |
| Cart PostgreSQL 集成 T1～T12 | `BLOCKED / NOT RUN` |
| 真实 Redis 限流 | `NOT RUN` |
| 真实支付 Provider | `NOT CONNECTED`，生产 fail closed |
| D-1～D-13 创始人裁决 | `PENDING` |

这些阻塞未关闭前，不得声称运行态验收或商业发布就绪。

---

## 6. 本包与上一轮八份文件的关系

| 上一轮文件 | 本补充对应交付 |
|---|---|
| `ARCHITECTURE_ASSESSMENT.md` | `ARCHITECTURE_ASSESSMENT_SUPPLEMENT.md` |
| `BUYER_GUEST_SESSION_DESIGN.md` | `BUYER_GUEST_SESSION_DESIGN.md`（增强为可实施设计） |
| `CART_QUOTE_CHECKOUT_SEQUENCE.md` | `CART_QUOTE_CHECKOUT_SEQUENCE.md`（增强时序与失败矩阵） |
| `SECURITY_AND_RLS_IMPACT.md` | `SECURITY_AND_RLS_IMPACT.md`（增强新表/新路由/RBAC 影响） |
| `DECISION_REQUEST.md` | `DECISION_REQUEST.md`（扩展至 D-1～D-13） |
| `ADR_DRAFT.md` | `ADR_DRAFT.md`（补充 Consequences 与 Alternatives） |
| `IMPLEMENTATION_BREAKDOWN.md` | `IMPLEMENTATION_BREAKDOWN.md`（改为 S0～S8 可直接拆解） |
| `SOURCE_AND_SCHEMA_IMPACT.csv` | `SOURCE_AND_SCHEMA_IMPACT.csv`（新增精确文件与表影响） |

本包未覆盖原文件；两者并存。若后续裁决与上一轮草案冲突，以创始人书面裁决为准。

---

## 7. 停止声明

本文件仅为架构方案补全。未实施任何源码、Migration、权限、凭证、支付或运行态变更。全部方案等待创始人逐项裁决与后续实施授权。
