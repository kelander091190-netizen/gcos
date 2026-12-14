# ADR 草案：独立于 Merchant Session 的 Buyer / Guest Checkout 主线

| 字段 | 内容 |
|---|---|
| ADR 编号 | `[待分配 — 本包不占用正式 ADR 编号，不修改已批准 ADR]` |
| 文档版本 | `DRAFT-1.0` |
| 生成时间 | `2026-12-01 18:43 +0800` |
| 状态 | `DRAFT — PENDING FOUNDER DECISION` |
| 决策日期 | 待创始人裁决 |
| 决策者 | GCOS 创始人 |
| 关联任务 | `GCOS-MVP05-BUYER-GUEST-CHECKOUT-DECISION-PACK-COMPLETION-001` |
| 关联决策 | DEC-001/002/004 `[PROPOSED]`、16A Q-A、MED-3、OPEN-4、DR-004（不裁决） |
| 实施授权 | **未授予** |

---

## 1. Context（背景）

1. 现有 Cart/Quote 入口由 Merchant SessionGuard 驱动，`buyer_ref` 是自报 email，没有服务器端 Guest Principal，与 PRD B1:4100 `[MUST]` 不符。
2. 访客订单与 Quote 依赖 `order_access` / `quote_access` 两类无 RLS 精确键凭证索引；`order_access` 缺过期/撤销/认领生命周期。
3. `buildCheckoutInput()` 是只读 hand-off，无 POST Checkout 消费者；`requestHash` 不含数量与多商品；`isCheckoutReady()` 只校验锚商品。
4. `gcos_quote_order_finalize` 只写 `customer_order`，不写 `order_item`、`order_access`、`delivery_entitlement`，Quote 订单无法走公共查询/支付/下载链。
5. 冻结 0013 `quote_ttl_chk` 固定 30min，与 PRD DEC-002 `[PROPOSED]` 15min/72h 冲突；DR-004 重放语义三种表述并存且明确不裁决。
6. E13、`gcos_app` 真实认证、Cart PG 集成、真实 Redis、真实支付均未关闭；商业发布 BLOCKED。

---

## 2. Decision（拟议决策，待批准）

在冻结约束下采用「**独立 Buyer 身份域 + 新增路由 + 多行 Quote 快照 + 同事务履约桥接 + 冻结门面承担最终消费门禁**」：

1. 新增 `buyer_session`、`buyer_identity_link` 与 `gcos_buyer_session` Cookie/Guard；`buyer_ref` 服务端派生，email 仅作联系与认领信息。
2. 新增 `/buyer/*` 路由；保留 Merchant 路由作过渡，不改动其 guard。
3. 新增 `quote_line` 与 `requestHash v2`，全 item 服务端快照校验；客户端零可信金额。
4. 新增 `checkout_attempt` 与 `Idempotency-Key` 业务幂等；同 buyer+key+指纹返回首结果；一 Quote 一 Order 由 DB 约束保证。
5. 保留 `gcos_quote_order_finalize` 的 Fail-Closed 门禁；不改签名、intent 白名单、0013 或 16A Q-A。通过同事务外层编排补 `order_item`、`order_access`，支付成功后补 entitlement。
6. 数字商品支持多交付物；数字服务建立最小履约状态机与事件，不默认自动验收。
7. Refund、Ledger、Dispute、Settlement 只接收领域事件，不在 Checkout/Order 内直接改写资金状态。
8. 所有冻结项变更必须先取得明确书面裁决与单独授权。

---

## 3. Consequences（后果）

### 3.1 正面

- 打通 Guest Principal → Cart → Quote → Checkout → Order → Payment → Delivery 的架构基础。
- Buyer 身份与 Tenant 正交，降低跨商户/跨买家越权风险。
- 保留冻结门面与 RLS 边界，不扩大 MED-3 过渡风险。
- 多商品、幂等、履约缺口形成可测试、可回滚的工程边界。

### 3.2 负面 / 成本

- 新增多张表、Cookie、Guard、路由与状态机，回归面扩大。
- 外层履约编排与冻结门面形成职责边界，必须通过测试与文档明确“门禁不替代、快照校验不绕过”。
- `quote.request_hash` 语义若升级为 v2，需要历史兼容策略与 D-6 裁决。
- 数字服务状态机涉及合同/市场政策，自动验收不能默认开启。
- 真实 PG/Redis/Payment 阻塞未关闭前，实施无法进入运行态验收。

### 3.3 未消除风险

- DR-004 保持不裁决；重放行为按当前源码事实处理。
- `order_access` 生命周期仍待 D-2/D-13 裁决。
- 生产代理拓扑与真实限流阈值待确认。
- 真实支付 Provider 未接入，生产下单保持 fail closed。

---

## 4. Alternatives Considered（备选方案）

| 方案 | 描述 | 未采纳原因 |
|---|---|---|
| 就地改造 Merchant 路由 | 给 `/carts`、`/quotes` 换 Guard | 破坏已交付链路与 MED-3 过渡 |
| 仅补 `order_access` 生命周期 | 不建 Buyer Principal | 不满足 PRD B1:4100 `[MUST]` |
| `buyer_ref` 继续用 email | 只加会话层 | 自报身份，认领与越权风险 |
| 限制单商品 Cart | 规避 C-8 | 与 PRD BUY-003/004 冲突 |
| 扩展 finalize 签名 | 传多行 items | 违反 16A Q-A:32，除非书面豁免 |
| 新建全权 definer | 绕过 finalize | 易被认定为旁路凭证校验 |
| 不修复履约缺口 | 保持现状 | Quote 订单不可用 |

---

## 5. Compliance（合规检查）

| 原则 | 状态 |
|---|---|
| 不要求买家先注册 | 满足（Guest Principal） |
| Buyer/Guest 独立于 Merchant Session | 满足（`req.buyer` 独立） |
| 买家只访问自己的数据 | 满足（Session 绑定 + RLS + 精确键） |
| 商户只访问授权 Tenant | 满足（SessionGuard + withTenant 不变） |
| 客户端不提交可信金额/Tenant | 满足（服务端快照） |
| Quote 不可变 + 有效期 | 满足（30min 冻结，D-3 未改前） |
| Checkout 业务幂等 | 满足（checkout_attempt） |
| 不破坏冻结决策与 RLS | 满足（新增为主；变更需豁免） |
| 兼容数字商品和数字服务 | 满足（S5/S6 分流） |
| Refund/Ledger/Dispute/Settlement 边界 | 满足（事件边界，不直接改写） |

---

## 6. Open Decisions（待裁决）

D-1～D-13 全部待裁决，详见 `DECISION_REQUEST.md`。其中：

- D-3 决定是否重开 0013；
- D-7 决定履约桥接是否被认定为旁路；
- D-10 决定是否澄清 DR-004；
- D-13 决定硬删除边界的具体执行策略。

---

## 7. Status

```text
ACCEPTED: NO
REJECTED: NO
SUPERSEDED: NO
PENDING FOUNDER DECISION: YES
IMPLEMENTATION AUTHORIZATION: NO
```

---

## 8. 停止声明

本 ADR 为草案，不占用正式编号，不修改任何已批准 ADR 或冻结文档。创始人裁决后方可定稿；定稿不等于实施授权。完成后停止。
