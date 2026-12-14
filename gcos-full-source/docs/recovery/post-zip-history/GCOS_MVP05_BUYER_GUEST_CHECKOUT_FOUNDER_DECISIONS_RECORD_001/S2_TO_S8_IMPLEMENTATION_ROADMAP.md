# S2～S8 后续实施路线图（S2_TO_S8_IMPLEMENTATION_ROADMAP）

| 字段 | 内容 |
|---|---|
| 任务编号 | `GCOS-MVP05-BUYER-GUEST-CHECKOUT-FOUNDER-DECISIONS-RECORD-001` |
| 文档版本 | `DRAFT-1.0` |
| 生成日期 | `2026-12-01` |
| 文件性质 | `IMPLEMENTATION ROADMAP / NOT AUTHORIZED` |
| 架构决策 | `D-1～D-13 APPROVED` |
| S1～S8 实施授权 | `NOT GRANTED` |
| 当前路线状态 | `S1 PENDING AUTHORIZATION；S2-S8 NOT STARTED` |

---

## 0. 路线图口径

本路线图只说明在架构决策已批准之后，S2～S8 应如何按顺序推进。它不构成任何阶段的实施授权。每个阶段开始前必须取得该阶段的单独书面授权。

```text
S0 COMPLETED — ARCHITECTURE DECISIONS ARCHIVED
  ↓
S1 Buyer / Guest Principal & Session  [PENDING AUTHORIZATION]
  ↓
S2 Cart / Quote 买家身份接入
  ↓
S3 多商品 Quote 快照与完整性
  ↓
S4 Checkout 幂等与 Order 创建
  ↓
S5 OrderItem / Access / 数字商品交付
  ↓
S6 数字服务最小履约
  ↓
S7 Refund / Ledger / Dispute / Settlement 接口衔接
  ↓
S8 真实运行态与端到端验收
```

---

## 1. S2　Cart / Quote 买家身份接入

| 项目 | 内容 |
|---|---|
| 覆盖差距 | C-1、C-9 |
| 依赖决策 | D-1、D-3、D-5 |
| 前置阶段 | S1 完成 |
| 架构状态 | `APPROVED` |
| 实施授权 | `NOT GRANTED` |

### 1.1 批准落地

- Buyer 入口使用服务端派生 `buyer_ref`；
- Tenant 由服务端 store 解析，不接受客户端声明；
- 新增 `/buyer/carts`、`/buyer/quotes` 入口；
- 旧 Merchant 路由保留过渡，不改 guard；
- Quote TTL 保持 30min，不改 `0013`；
- `cart_active_buyer_uq` 复用，不改 `0014`。

### 1.2 主要影响

- `apps/api/src/cart/cart.controller.ts`：新增 buyer 路由；
- `apps/api/src/cart/cart.service.ts`：buyer 入口以 `req.buyer.buyerRef` 为归属锚点；
- `apps/api/src/quote/quote.controller.ts`：新增 buyer 入口；
- 测试：Buyer Cart/Quote 端到端、旧路由回归、跨租户拒绝。

### 1.3 授权前置

- S1 源码实施完成并验收；
- S2 源码实施授权；
- 若需新增 Migration，必须单独授权；D-3 未授权重开 `0013`。

### 1.4 验收门

- Buyer 入口不依赖 Merchant Session；
- Cart/Quote 归属正确；
- 旧路由未破坏；
- 客户端 tenant/email 篡改无效；
- D-3 TTL 仍为 30min。

---

## 2. S3　多商品 Quote 快照与完整性

| 项目 | 内容 |
|---|---|
| 覆盖差距 | C-8、C-4 |
| 依赖决策 | D-6、D-10 |
| 前置阶段 | S2 完成 |
| 架构状态 | `APPROVED` |
| 实施授权 | `NOT GRANTED` |

### 2.1 批准落地

- 新增 `quote_line`，全 item 服务端快照；
- `requestHash v2` 覆盖 tenant/store/cartId/cartVersion/items/数量/费用政策/币种/条款版本；
- 冻结 `quote.request_hash` 列承载 v2；
- 历史 v1 不回填；
- DR-004 保持不裁决；实施以当前源码事实为基线。

### 2.2 主要影响

- `quote.service.ts`、`cart.domain.ts`；
- 新增 quote-line service/DTO；
- 新 Migration：`quote_line`；
- 测试：canonical JSON 稳定性、多行边界、数量/币种/版本篡改、历史 v1 兼容。

### 2.3 授权前置

- S3 源码实施授权；
- `quote_line` Migration 创建/执行授权；
- `quote.request_hash` 语义承载 v2 的明确实施授权；
- 不改 `0013` 原文件；DR-004 澄清如需要须单独授权。

### 2.4 验收门

- 所有 item 均被校验；
- 客户端金额不被信任；
- 锚商品绕过路径关闭；
- 历史 v1 Quote 不被改写；
- 跨 buyer/tenant 读取拒绝。

---

## 3. S4　Checkout 幂等与 Order 创建

| 项目 | 内容 |
|---|---|
| 覆盖差距 | C-5、C-7 |
| 依赖决策 | D-4、D-7 |
| 前置阶段 | S3 完成 |
| 架构状态 | `APPROVED` |
| 实施授权 | `NOT GRANTED` |

### 3.1 批准落地

- 新增 `checkout_attempt`；
- scope = `(buyer_ref, idempotency_key)` + fingerprint；
- 同 key 同 fingerprint 返回首结果；
- 同 key 不同 fingerprint 返回 409；
- 重放不返回明文 token；
- 遗失 token 走已验证重签；
- 新增 `POST /buyer/checkout`；
- 调用冻结 `gcos_quote_order_finalize`，不改其签名或 intent 白名单；
- D-7 同事务一致性要求：finalize 与外层订单结构补齐处于同一事务。

### 3.2 待明确项

```text
D-4 pending 超时窗口：未在创始人书面回复中冻结
处理：S4 实施前必须形成候选值、风险说明与书面冻结；不得由实现者自行决定
```

### 3.3 主要影响

- 新增 `checkout.service.ts`、`checkout.controller.ts`、attempt DTO、错误码；
- 新 Migration：`checkout_attempt`；
- 测试：同 key 同指纹、同 key 不同指纹、不同 key 同 Quote、状态机不可逆、W1～W4 故障注入、Commit 后响应丢失。

### 3.4 授权前置

- S4 源码实施授权；
- `checkout_attempt` Migration 授权；
- D-4 pending 超时窗口书面冻结；
- Checkout POST 路由与幂等语义授权；
- 支付 Intent 创建若涉及 Provider 需另行授权。

### 3.5 验收门

- 网络重试不重复订单；
- 同 key 不同指纹 409；
- 一 Quote 一 Order；
- finalize 仍为门禁；
- 重放不返回明文 token；
- 不同 key 行为按当前源码事实与 D-10 不裁决口径处理。

---

## 4. S5　OrderItem、Access、数字商品交付

| 项目 | 内容 |
|---|---|
| 覆盖差距 | C-7 |
| 依赖决策 | D-7、D-11 |
| 前置阶段 | S4 完成 |
| 架构状态 | `APPROVED` |
| 实施授权 | `NOT GRANTED` |

### 4.1 批准落地

- 新增 `order_fulfillment_bridge`；
- 外层同事务补 `order_item[]` 与 `order_access`；
- 支付成功后补 `delivery_entitlement`；
- 新增 `delivery_entitlement_item` 支持逐 `order_item` 授权；
- 不改 `0006` 原文件；
- 不改 finalize 签名/intent 白名单；
- 不把该编排解释为旁路凭证校验。

### 4.2 主要影响

- `order.service.ts`；
- 新增履约桥接服务；
- 新增 entitlement item 服务；
- 新 Migration：`order_fulfillment_bridge`、`delivery_entitlement_item`、可选 `order_item_line_no` 唯一约束；
- 测试：多行落库、重放不重复、entitlement 唯一、多文件下载、重复 webhook。

### 4.3 授权前置

- S5 源码实施授权；
- 履约桥接 Migration 与权限授权；
- 支付成功状态触发授权；
- 真实 Provider 接入若适用需单独授权。

### 4.4 验收门

- Quote 订单不再缺 `order_item` / `order_access` / entitlement；
- 下载仅授权买家可用；
- 订单号不是凭证；
- token 重签需验证；
- 无交易硬删除。

---

## 5. S6　数字服务最小履约

| 项目 | 内容 |
|---|---|
| 覆盖差距 | PRD D4 / ORD-005 |
| 依赖决策 | D-12 |
| 前置阶段 | S5 完成 |
| 架构状态 | `APPROVED` |
| 实施授权 | `NOT GRANTED` |

### 5.1 批准落地

- 新增最小 `service_fulfillment` + event；
- 覆盖 pending/accepted/ready/in_progress/review/revision/delivered_accepted；
- 自动验收默认关闭；
- 须合同/市场政策启用后才可开启；
- 不直接接入完整委托工作流。

### 5.2 主要影响

- 新增 `service-fulfillment/*` 模块、DTO、控制器、事件发布器；
- 新 Migration：`service_fulfillment`、`service_fulfillment_event`；
- 测试：状态迁移合法性、修订额度、自动验收默认关闭、事件不可变、越权修改拒绝。

### 5.3 授权前置

- S6 源码实施授权；
- 数字服务上线范围授权；
- 合同/市场政策版本确认；
- 自动验收启用需单独授权；
- 通知与外部附件访问授权。

### 5.4 验收门

- 状态与 PRD D4 / ORD-005 对齐；
- 无默认静默完成；
- 时间 UTC；
- 事件可追溯；
- 争议冻结接口存在且不自动改历史。

---

## 6. S7　Refund / Ledger / Dispute / Settlement 接口衔接

| 项目 | 内容 |
|---|---|
| 覆盖差距 | 资金域边界 |
| 依赖决策 | D-12、D-13 + 资金域决策 |
| 前置阶段 | S5 / S6 完成 |
| 架构状态 | `APPROVED ARCHITECTURE ONLY` |
| 实施授权 | `NOT GRANTED` |

### 6.1 批准落地

- Checkout / Order 不直接写账本或结算；
- 通过领域事件/outbox 衔接到 Refund / Ledger / Dispute / Settlement；
- 事件幂等、可追溯；
- 争议不等同退款；
- 已生成财务记录按政策冲正，不删除。

### 6.2 主要影响

- 新增领域事件定义、outbox/事件发布适配、只读查询接口或 stub；
- 可能新增 outbox Migration；
- 测试：事件 schema、重复/乱序事件、金额/币种校验、资金事件不可伪造。

### 6.3 授权前置

- 所有真实支付、退款、账本、结算操作授权；
- Provider 接入授权；
- 财务政策版本；
- 资金域边界书面确认。

### 6.4 验收门

- Checkout / Order 不直接写账本或结算；
- 事件幂等；
- 敏感字段不进日志；
- 争议冻结与退款审批分离；
- 无财务记录硬删除。

---

## 7. S8　真实运行态与端到端验收

| 项目 | 内容 |
|---|---|
| 覆盖差距 | 全部 |
| 依赖决策 | D-1～D-13 已归档 |
| 前置阶段 | S0～S7 完成 |
| 架构状态 | `APPROVED ARCHITECTURE ONLY` |
| 实施/运行授权 | `NOT GRANTED` |

### 7.1 批准落地

- 全链路：Guest Principal → Cart → Quote → Checkout → Order → Payment → Delivery；
- 真实 RLS 断言；
- 真实限流；
- 真实支付 webhook；
- 数字商品下载；
- 数字服务状态；
- 秘密扫描；
- 独立复审；
- 商业发布仍需单独裁决。

### 7.2 当前阻塞

| 阻塞项 | 状态 |
|---|---|
| E13 | `UNKNOWN / NOT CLOSED` |
| `gcos_app` 真实认证 | `NOT RUN / HISTORICAL AUTH_FAIL` |
| Cart PostgreSQL 集成 T1～T12 | `BLOCKED / NOT RUN` |
| 真实 Redis | `NOT RUN` |
| 真实支付 Provider | `NOT CONNECTED` |
| 生产代理拓扑 | `PENDING CONFIRMATION` |
| D-4 pending 超时窗口 | `NOT FROZEN` |
| Credgen / T-08 | `OUT OF SCOPE` |
| 商业发布 | `BLOCKED` |

### 7.3 验收门

- 所有阻塞关闭；
- 离线测试 PASS；
- 运行态 PASS；
- 独立复审 PASS；
- 不以 Mock 或静态验证冒充真实验收；
- 商业发布不等于运行态 PASS，需单独裁决。

---

## 8. 阶段依赖矩阵

| 阶段 | 决策依赖 | 技术依赖 | 授权依赖 | 输出 |
|---|---|---|---|---|
| S1 | D-1/D-2/D-5/D-8/D-9/D-13 | 无 | S1 源码 + Migration + RLS 授权 | Buyer Principal / Session / Claim |
| S2 | D-1/D-3/D-5 | S1 | S2 源码授权；不改 0013 | Buyer Cart/Quote 入口 |
| S3 | D-6/D-10 | S2 | S3 源码 + quote_line Migration 授权 | v2 快照与多行完整性 |
| S4 | D-4/D-7/D-10 | S3 | S4 源码 + attempt Migration + pending 窗口冻结 | Checkout 幂等与 Order 创建 |
| S5 | D-7/D-11 | S4 | S5 源码 + Migration + 支付触发授权 | 履约桥接与数字交付 |
| S6 | D-12 | S5 | S6 源码 + 政策授权 | 最小数字服务履约 |
| S7 | D-12/D-13 + 资金决策 | S5/S6 | 资金域与 Provider 授权 | 资金域事件边界 |
| S8 | 全部 | S0～S7 | 真实 PG/Redis/Provider + 发布授权 | 端到端运行态验收 |

---

## 9. 剩余阻塞项与所需授权

### 9.1 立即阻塞 S1 开始

1. 创始人对 S1 源码实施任务的单独书面授权；
2. S1 新 Migration 创建/执行授权；
3. `buyer_session` / `buyer_identity_link` / `claim_token` 表与权限授权；
4. `gcos_buyer_session` Cookie、BuyerSessionGuard 与新路由授权；
5. 审计写入路径确认与授权；
6. 真实 PostgreSQL / Redis 验证授权（若 S1 运行态测试需要）。

### 9.2 后续阶段阻塞

1. D-4 pending 超时窗口书面冻结；
2. `quote_line` / `checkout_attempt` / `order_fulfillment_bridge` / `delivery_entitlement_item` / `service_fulfillment` / outbox 的 Migration 授权；
3. D-7 同事务编排的具体实现授权；
4. 支付 Provider 沙箱/生产接入授权；
5. 真实退款、账本、争议、结算操作授权；
6. E13 关闭与 `gcos_app` 真实认证；
7. Cart PostgreSQL 集成 T1～T12；
8. 真实 Redis 限流；
9. 生产代理拓扑与阈值确认；
10. Credgen / T-08 若涉及凭证操作；
11. 商业发布裁决。

### 9.3 始终保持禁止

- 未授权修改源码；
- 未授权创建或执行 Migration；
- 连接真实 PostgreSQL / Redis / Provider；
- 修改 RLS、权限、SECURITY DEFINER；
- 读取或轮换真实凭证；
- 真实支付或资金操作；
- 修改冻结 PRD、冻结 Migration、历史决策；
- 删除备份；
- 把架构批准解释为实施授权；
- 用 Mock 或静态验证冒充真实验收。

---

## 10. 路线图状态结论

```text
ARCHITECTURE DECISIONS: APPROVED
S0 DECISION ARCHIVAL: COMPLETED
S1: PENDING SEPARATE WRITTEN AUTHORIZATION
S2–S8: NOT STARTED / PENDING SEPARATE WRITTEN AUTHORIZATION
E13 / REAL PG / REAL REDIS / REAL PAYMENT: NOT CLOSED / NOT RUN
COMMERCIAL RELEASE: BLOCKED
```

完成后停止，等待创始人对 S1 源码实施任务的单独授权。
