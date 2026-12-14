# 创始人决策请求：Buyer / Guest Checkout 完整决策包（DECISION_REQUEST）

| 字段 | 内容 |
|---|---|
| 任务编号 | `GCOS-MVP05-BUYER-GUEST-CHECKOUT-DECISION-PACK-COMPLETION-001` |
| 文档版本 | `DRAFT-1.0` |
| 生成时间 | `2026-12-01 18:43 +0800` |
| 文件性质 | `DECISION REQUEST / PENDING FOUNDER DECISION` |
| 全局状态 | 架构方案与实施均 `PENDING FOUNDER DECISION` |
| 重要声明 | 本文件**不请求实施授权**；任何裁决都不自动授权源码、Migration、权限、凭证、支付或运行态操作 |

---

## 0. 回复方式

请对 D-1～D-13 逐项选择：

- `批准 A` / `批准 B` / `批准 C`；
- 或 `修改后批准：<具体文本>`；
- 或 `否决：<原因>`。

任何一项未裁决，对应实施步骤不得开始。涉及冻结边界的 D-3、D-7、D-10、D-13 需要明确书面文本，不能用默认推断。

---

## D-1　Buyer / Guest 身份模型（C-6、C-9）

- 背景：当前无独立 Buyer Principal；`buyer_ref` 是自报 email；PRD B1:4100 `[MUST]` 要求服务器端 Guest Principal。
- 选项：
  - **A（推荐）**：新增 `buyer_session` + `gcos_buyer_session` Cookie + BuyerSessionGuard；`buyer_ref` 服务端派生匿名标识；email 仅联系与认领信息。
  - B：保留 `buyer_ref=email`，仅加会话层；与 C-9 差距共存，不推荐。
  - C：不建 Buyer 身份，只补 `order_access` 生命周期；不满足 PRD B1 `[MUST]`。
- 影响：决定 S1/S2 全部身份与路由设计。
- 裁决：**[待填写]**

---

## D-2　Guest 会话与认领参数（C-2）

- 背景：PRD DEC-001:4479 为 `[PROPOSED]` claim 30min / 临时凭证 30 天；G2/验证码阈值同为建议值。
- 选项：
  - **A（推荐）**：冻结 claim 30min、临时凭证 30 天、验证码 10min、单码 5 次、同订单每小时 5 次、单 IP 每小时 20 次；支持滑动续期或固定 TTL 由实现细则确定但不得延长绝对过期。
  - B：自定义值：**[请注明]**。
  - C：保持 PROPOSED，不冻结；S1 不得开始。
- 裁决：**[待填写]**

---

## D-3　Quote TTL（C-1）

- 背景：冻结 DB `quote_ttl_chk = 30min`；PRD D3:4190/DEC-002:4480 `[PROPOSED]` 为 15min / 72h。
- 选项：
  - **A（推荐）**：保持 30min，不改冻结 SQL。
  - B：业务值改为 15min，并授权重开 0013 + 独立 Migration + 明确豁免 16A Q-A:32。
  - C：分类型 15min / 72h，需新字段与 Migration，改动最大。
- 必须分别裁决：
  - 业务值：**[待填写]**
  - 是否授权重开 0013 / 豁免：**[待填写]**
- 未获书面豁免时不得改 `quote_ttl_chk`。

---

## D-4　Checkout 幂等与重放响应（C-5）

- 背景：Order 侧无幂等键；`x-request-id` 非幂等键；PRD BUY-007 `[MUST]` 要求同 buyer+key+请求返回同结果。
- 选项：
  - **A（推荐）**：新增 `checkout_attempt`，作用域 `(buyer_ref, idempotency_key)` + fingerprint；同 key 同 fingerprint 返回首结果；同 key 不同 fingerprint 409；重放不返回明文 token，遗失 token 走已验证重签。
  - B：同 key 重放也返回同一可访问 token，需额外定义安全存储/重签协议。
  - C：仅依赖 `x-request-id`；不满足 BUY-007，不推荐。
- 附带子决策：pending 超时窗口 = **[待填写]**。
- 裁决：**[待填写]**

---

## D-5　路由分离（C-6）

- 背景：现有 Cart/Quote 路由挂 Merchant SessionGuard；MED-3 已批准保留直购链路至 S2。
- 选项：
  - **A（推荐）**：新增 `/buyer/*` 路由 + BuyerSessionGuard；旧 Merchant 路由保留过渡，不改 guard。
  - B：就地改造 `/carts`、`/quotes`；破坏已交付链路，不推荐。
  - C：只开放 public 端点；不满足 Cart/Quote 目标。
- 裁决：**[待填写]**

---

## D-6　多商品 Quote 快照与 requestHash（C-8）

- 背景：当前 hash 仅 `{productId, regionCode}`；`isCheckoutReady` 只校验锚商品；Cart 可多商品。
- 选项：
  - **A（推荐）**：新增 `quote_line`，全 item 服务端快照；`requestHash v2` 覆盖 tenant/store/cartId/cartVersion/items/数量/费用政策/币种/条款版本；冻结 `quote.request_hash` 列承载 v2 值，历史 v1 不回填。
  - B：保持 v1 hash，另增 `quote_snapshot_hash` 字段/表；语义更清晰但增加对象。
  - C：MVP 限制单商品 Cart；与 PRD BUY-003/004 冲突，需 PRD 变更。
- 裁决：**[待填写]**

---

## D-7　finalize 履约缺口修复（C-7，上线前置阻塞）

- 背景：finalize 只写 `customer_order`，不写 `order_item` / `order_access` / `delivery_entitlement`；16A Q-A:32 禁止改门面签名/intent 白名单。
- 选项：
  - **A（推荐）**：保留冻结门面；应用同事务编排补 `order_item`、`order_access`，支付成功后补 entitlement；新增 `order_fulfillment_bridge` 与必要唯一约束。需明确批准该编排不属于“旁路凭证校验”。
  - B：书面豁免 16A Q-A:32，扩展 finalize 签名或新建全权 definer；必须给出豁免文本。
  - C：不修复；Checkout 链路不可用，不推荐。
- 裁决：**[待填写]**
- 若 B，豁免文本：**[待填写]**

---

## D-8　Guest 订单认领与账户绑定（C-9）

- 背景：PRD B1/BUY-002 `[MUST]` 不得仅凭订单号认领；需邮箱验证 + 风控。
- 选项：
  - **A（推荐）**：一次性 claim token + 邮箱验证 + 风控 + 条件更新 + audit；`buyer_identity_link` 映射 buyer_ref 到 app_user_id；历史 buyer_ref 不重写。
  - B：本轮不实现认领，仅 Guest token 访问；不满足 BUY-002。
  - C：自定义：**[待填写]**
- 附带子决策：一个 user 是否可合并多个历史 guest buyer_ref 展示：**[待填写]**
- 裁决：**[待填写]**

---

## D-9　实施授权范围

- 说明：本决策请求仅请求架构裁决。即使全部批准，也不自动授权源码、Migration、RLS/权限、凭证轮换、真实 PG/Redis 连接或支付 Provider 接入。
- 选项：
  - **A（推荐）**：仅批准架构裁决；每个 S1～S8 任务另行书面授权。
  - B：批准架构 + 授权进入实施规划；具体实施仍需逐任务授权。
  - C：授权 S0～S8 全部实施：**[不推荐，需明确列出全部冻结豁免]**
- 裁决：**[待填写]**

---

## D-10　DR-004 重放语义（C-4，不裁决项）

- 背景：历史摘要“同 key 返回首订单 200”与当前源码“consumed + 不同 request_hash → 409”并存；`01_FOUNDER_DECISIONS.md:86` 明确不裁决。
- 选项：
  - **A（推荐）**：保持不裁决；实施以当前源码为事实基线，不改历史决策文件。
  - B：授权单独澄清 DR-004，并修改历史决策记录；需明确目标语义与豁免文本。
  - C：在同 key 不同 fingerprint 场景统一改为返回首订单；需评估安全与幂等冲突。
- 裁决：**[待填写]**

---

## D-11　数字商品多交付物 entitlement（C-7 延伸）

- 背景：当前 `delivery_entitlement` 以 `order_id UNIQUE`，偏单商品；PRD ORD-006 允许一个或多个交付包。
- 选项：
  - **A（推荐）**：保留订单级 entitlement，新增 `delivery_entitlement_item` 支持逐 order_item 授权。
  - B：扩展现有表并改唯一键；需新增迁移改约束，风险较高。
  - C：限制一单一文件；需 PRD 变更，不推荐。
- 裁决：**[待填写]**

---

## D-12　数字服务最小履约（PRD D4 / ORD-005）

- 背景：当前仅 CANDIDATE FulfillmentSignal；无 service_order / 履约状态落库。
- 选项：
  - **A（推荐）**：S6 新增最小 `service_fulfillment` + event，覆盖 pending/accepted/ready/in_progress/review/revision/delivered_accepted；自动验收默认关闭，须合同/市场政策启用。
  - B：本轮不实现数字服务，仅保留架构边界；数字服务不可进入商业目录。
  - C：直接接入完整委托工作流；范围过大，不推荐。
- 裁决：**[待填写]**

---

## D-13　硬删除与临时凭证清理（C-3）

- 背景：PRD H1:4333 禁止订单/支付/账本/争议/审计硬删除；`order_access` 有 `GRANT DELETE`；MEMORY 中已确认权限面 ≠ 执行面。
- 选项：
  - **A（推荐）**：保持权限面；实施与运维流程明令禁止交易硬删除；只撤销/封存 Buyer Session、claim token、attempt 等临时数据；写审计。
  - B：撤销 `order_access` DELETE 权限；需独立权限收敛授权，可能影响 MED-3 过渡链路。
  - C：允许硬删除临时交易记录；违反 PRD H1，不推荐。
- 裁决：**[待填写]**

---

## 附：当前不裁决/不可翻案事项

| 事项 | 状态 |
|---|---|
| D-21 / D-23 / D-24 | 创始人已批准，不得要求重复批准或伪造签署 |
| MED-3 方案 D | 已批准保留 `gcos_app` 直购链路至 S2 |
| OPEN-4 | 不改 0013 冻结 SQL 与 checksum，DESIGN ONLY |
| 16A Q-A | 冻结边界，未获书面豁免不得改 |
| E13 | UNKNOWN，未关闭 |
| Cart PG 集成 | BLOCKED / NOT RUN |
| 真实 Redis / Payment | NOT RUN / NOT CONNECTED |

---

## 停止声明

请逐项书面裁决。在此之前，不得开始任何源码、Migration、权限、凭证、支付或运行态变更。
