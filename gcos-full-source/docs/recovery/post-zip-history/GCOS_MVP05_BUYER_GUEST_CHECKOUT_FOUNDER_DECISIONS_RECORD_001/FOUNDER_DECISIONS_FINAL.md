# 创始人最终决策记录：Buyer / Guest Checkout 架构裁决归档（FOUNDER_DECISIONS_FINAL）

| 字段 | 内容 |
|---|---|
| 任务编号 | `GCOS-MVP05-BUYER-GUEST-CHECKOUT-FOUNDER-DECISIONS-RECORD-001` |
| 文档版本 | `FINAL-1.0` |
| 归档日期 | `2026-12-01` |
| 文件性质 | `FOUNDER DECISION RECORD / ARCHITECTURE APPROVAL ONLY` |
| 架构决策状态 | `ARCHITECTURE DECISIONS APPROVED` |
| S1 实施授权 | `PENDING — SEPARATE WRITTEN AUTHORIZATION REQUIRED` |
| 冻结边界豁免 | `NONE GRANTED` |
| 运行态验收 | `NOT RUN / OUT OF SCOPE` |

---

## 0. 官方状态

```text
ARCHITECTURE DECISIONS APPROVED
S1 IMPLEMENTATION AUTHORIZATION: PENDING
FROZEN EXEMPTIONS: NONE GRANTED
COMMERCIAL RELEASE: BLOCKED
```

本记录只归档创始人已批准的 D-1～D-13 架构裁决。**裁决不等于实施授权**。任何源码、Migration、数据库权限、RLS、SECURITY DEFINER、凭证、Credgen/T-08、支付 Provider 或运行态操作均需另行书面授权。

---

## 1. 批准依据

依据创始人于 `2026-12-01` 的明确书面回复，原文摘录如下：

> 全部按推荐方案批准，D-2、D-4采用上述明确参数，D-8允许一个账户关联多个经过独立验证的Guest Principal；D-7增加同事务一致性要求。D-9仅批准架构，不授权实施。

- 批准来源：任务书 `GCOS-MVP05-BUYER-GUEST-CHECKOUT-FOUNDER-DECISIONS-RECORD-001` 所载创始人书面回复。
- 签署处理：本任务书未提供新的签署栏、签名人或签名图像；本记录据书面回复归档，**不伪造签名、不补写签署人、不补造签署日期之外的信息**。
- 原始请求保留：`DECISION_REQUEST.md` 不被覆盖、不删除、不改写；其 SHA-256 为 `70f0a5e126562e79f472460b35722ce14b9dc55cf80a1c111b79189b1c8d7809`。
- 裁决范围：D-1～D-13 全部按已批准推荐组合执行；其中 D-2、D-4、D-7、D-8、D-9 按书面回复中的附加限定解释。

---

## 2. D-1～D-13 最终裁决表

| 编号 | 决策项 | 最终裁决 | 已批准的边界/参数 | 实施授权 |
|---|---|---|---|---|
| D-1 | Buyer / Guest 身份模型 | `APPROVED — A` | 新增服务端 Guest Principal / Buyer Session / `gcos_buyer_session` Cookie / BuyerSessionGuard；`buyer_ref` 服务端派生；email 仅联系方式与认领信息 | `PENDING` |
| D-2 | Guest 会话与认领参数 | `APPROVED — A（采用明确参数）` | claim token `30min`；临时凭证绝对有效期 `30天`；验证码 `10min`；单码最多 `5` 次；同订单每小时 `5` 次；单 IP 每小时 `20` 次；滑动续期或固定 TTL 由实现细则确定，但不得延长绝对过期 | `PENDING` |
| D-3 | Quote TTL | `APPROVED — A` | 业务值保持 `30min`；不改 `0013` 冻结 SQL；`quote_ttl_chk` 不变；不授权重开 `0013`，不授予 16A Q-A 豁免 | `PENDING` |
| D-4 | Checkout 幂等与重放响应 | `APPROVED — A（采用列明参数）` | 新增 `checkout_attempt`；scope = `(buyer_ref, idempotency_key)` + fingerprint；同 key 同 fingerprint 返回首结果；同 key 不同 fingerprint 返回 `409`；重放不返回明文 token；遗失 token 走已验证重签。`pending` 超时窗口未在书面回复中给出具体数值，本记录不自行冻结，须在 S4 实施任务书中明确后再实现 | `PENDING` |
| D-5 | 路由分离 | `APPROVED — A` | 新增 `/buyer/*` + BuyerSessionGuard；旧 Merchant 路由保留过渡；不改现有路由 guard | `PENDING` |
| D-6 | 多商品 Quote 快照与 requestHash | `APPROVED — A` | 新增 `quote_line`；服务端全 item 快照；`requestHash v2` 覆盖 tenant/store/cartId/cartVersion/items/数量/费用政策/币种/条款版本；冻结 `quote.request_hash` 列承载 v2；历史 v1 不回填 | `PENDING` |
| D-7 | finalize 履约缺口修复 | `APPROVED — A + 同事务一致性要求` | 保留冻结门面；外层同事务补 `order_item` / `order_access`，支付成功后补 entitlement；新增 `order_fulfillment_bridge` 与必要唯一约束；该编排明确不属于“旁路凭证校验”；不授予 16A Q-A 豁免，不改 finalize 签名或 intent 白名单 | `PENDING` |
| D-8 | Guest 订单认领与账户绑定 | `APPROVED — A（扩展）` | 一次性 claim token + 邮箱验证 + 风控 + 条件更新 + 审计；`buyer_identity_link` 映射 `buyer_ref` 到 `app_user_id`；历史 `buyer_ref` 不重写；明确允许一个账户关联多个经过独立验证的 Guest Principal | `PENDING` |
| D-9 | 实施授权范围 | `APPROVED — A` | **仅批准架构裁决**；S1～S8 每个任务另行书面授权；本记录不得解释为源码、Migration、权限或运行态授权 | `NOT GRANTED` |
| D-10 | DR-004 重放语义 | `APPROVED — A` | 保持不裁决；实施以当前源码事实为基线；不改历史决策文件；如需澄清 DR-004 必须另行书面授权 | `PENDING / NO ADJUDICATION` |
| D-11 | 数字商品多交付物 entitlement | `APPROVED — A` | 保留订单级 `delivery_entitlement`，新增 `delivery_entitlement_item` 支持逐 `order_item` 授权 | `PENDING` |
| D-12 | 数字服务最小履约 | `APPROVED — A` | S6 新增最小 `service_fulfillment` + event；覆盖 pending/accepted/ready/in_progress/review/revision/delivered_accepted；自动验收默认关闭，须合同/市场政策启用 | `PENDING` |
| D-13 | 硬删除与临时凭证清理 | `APPROVED — A` | 保持现有权限面；实施与运维流程禁止交易硬删除；只撤销/封存 Buyer Session、claim token、attempt 等临时数据并写审计 | `PENDING` |

---

## 3. 附加限定逐项解释

### 3.1 D-2 参数解释

D-2 采用推荐 A，并冻结以下可执行参数：

| 参数 | 批准值 |
|---|---|
| claim token 有效期 | `30min` |
| 临时凭证绝对有效期 | `30天` |
| 验证码有效期 | `10min` |
| 单码尝试上限 | `5` 次 |
| 同订单限流 | 每小时 `5` 次 |
| 单 IP 限流 | 每小时 `20` 次 |
| 续期语义 | 滑动续期或固定 TTL 可由实现细则确定；绝对过期不得延长 |

这些值只构成业务参数批准，不构成对限流 Redis、数据库、Cookie 或代码的实施授权。

### 3.2 D-4 参数解释

D-4 采用推荐 A 及其列明参数。原文中的“pending 超时窗口”在 `DECISION_REQUEST.md` 中仍为待填写项，创始人书面回复没有给出新的具体数值。因此：

- 已批准：`checkout_attempt`、fingerprint、同 key 同请求返回首结果、不同 fingerprint 409、重放不返回明文 token、已验证重签；
- 未冻结：`pending` 超时窗口具体数值；
- 处理：S4 实施任务书必须先列出候选值与风险，再取得单独书面冻结；不得由实现者自行选择后声称已获批准。

### 3.3 D-7 同事务一致性

创始人明确增加同事务一致性要求。实施必须满足：

1. `gcos_quote_order_finalize` 继续作为唯一冻结消费门禁；
2. 外层 Checkout 编排与 finalize 处于同一应用数据库事务；
3. 同一事务内补齐 `order_item[]` 与 `order_access`；
4. 支付成功后才补 `delivery_entitlement` / `delivery_entitlement_item`；
5. 任一写入失败必须整体回滚，Quote 不得处于已消费但订单不可用的状态；
6. 不修改 finalize 签名、intent 白名单、owner、ACL 或 16A Q-A 冻结边界；
7. 该编排不得在 Cart 阶段验证或替代 Quote Access token。

### 3.4 D-8 多 Guest Principal 关联

一个 `app_user_id` 可关联多个经过独立验证的 Guest Principal / `buyer_ref`。约束保持：

- 每个 `buyer_ref` 只能绑定一个 `app_user_id`；
- 绑定必须经邮箱验证、风控、一次性 token 与原子认领；
- 历史 `buyer_ref` 不重写；
- 关联不等于合并身份历史；展示合并规则须在 S1 实施任务书中保持只读视图语义，不改写交易快照。

### 3.5 D-9 授权分离

D-9 批准的是架构方案，不是实施授权。当前有效状态：

```text
ARCHITECTURE DECISIONS APPROVED
S1 IMPLEMENTATION AUTHORIZATION: PENDING
S2–S8 IMPLEMENTATION AUTHORIZATION: PENDING
```

---

## 4. 冻结边界与不可翻案事项

以下事项不因本记录而改变：

| 事项 | 当前状态 |
|---|---|
| D-21 / D-23 / D-24 | 创始人已批准，不得要求重复批准或伪造签署 |
| MED-3 方案 D | 已批准保留 `gcos_app` 直购链路至 S2 |
| OPEN-4 | 不改 `0013` 冻结 SQL 与 checksum；DESIGN ONLY |
| 16A Q-A | 冻结边界；未获书面豁免不得改 |
| `0013_quote_fee.sql` | `quote_ttl_chk = 30min` 不变 |
| `0013_quote_access_write.patch.sql` | finalize 签名与 intent 白名单不变 |
| `0014_cart.sql` | `cart_active_buyer_uq` 与 RLS 不变 |
| `0006_orders_delivery.sql` | 不改原文件；多交付物通过新增 Migration 实现 |
| PRD v2.2 | 冻结；DEC-001/002/004 仍为 `[PROPOSED]`，除非本记录所列 D-2/D-3/D-12 业务默认值被实施任务引用 |
| `01_FOUNDER_DECISIONS.md` | DR-004 保持不裁决；不改历史文件 |
| E13 | `UNKNOWN / NOT CLOSED` |
| `gcos_app` 真实认证 | 历史 `AUTH_FAIL` 状态未被本记录改变 |
| Cart PostgreSQL 集成 | `BLOCKED / NOT RUN` |
| 真实 Redis / 支付 Provider | `NOT RUN / NOT CONNECTED` |
| Credgen / T-08 | 不在本任务授权范围 |
| 商业发布 | `BLOCKED` |

---

## 5. 原始决策请求保留证明

原始 `DECISION_REQUEST.md` 保持原位：

```text
docs/recovery/post-zip-history/GCOS_MVP05_BUYER_GUEST_CHECKOUT_DECISION_PACK_COMPLETION_001/DECISION_REQUEST.md
```

保留要求：

- 不覆盖、不删除、不改写其中 `[待填写]` 裁决栏；
- 本记录作为独立文件归档，不替代原始请求；
- 状态索引引用原始请求哈希：`70f0a5e126562e79f472460b35722ce14b9dc55cf80a1c111b79189b1c8d7809`。

---

## 6. 交付边界声明

本记录及同目录配套文件只完成：

1. D-1～D-13 最终裁决归档；
2. 决策包状态索引；
3. S1 实施任务书草案；
4. S1 文件级影响与验收设计；
5. S2～S8 后续路线图；
6. 证据清单与文件完整性校验。

本记录及配套文件**没有**完成：

- 应用源码修改；
- Migration 创建或执行；
- SQL 执行；
- PostgreSQL / Redis 连接；
- RLS、权限、SECURITY DEFINER 修改；
- 真实凭证读取、轮换或发布；
- Credgen / T-08；
- 支付 Provider 接入或真实支付；
- 冻结 PRD、冻结 Migration、历史决策文件修改；
- 备份删除；
- 真实运行态验收。

---

## 7. 停止声明

```text
ARCHITECTURE DECISIONS APPROVED
IMPLEMENTATION AUTHORIZATION: NOT GRANTED
NEXT ACTION REQUIRED: FOUNDER WRITTEN AUTHORIZATION FOR S1
```

完成后停止，等待创始人对 S1 源码实施任务的单独授权。
