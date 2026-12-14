# 买家与访客结账架构决策请求（DECISION_REQUEST）

| 字段 | 内容 |
|---|---|
| 任务编号 | `GCOS-MVP05-BUYER-GUEST-CHECKOUT-ARCHITECTURE-DECISION-001` |
| 性质 | Decision Request（**请求裁决，非请求实施授权**） |
| 生成日期 | 2026-12-01 |
| 全局状态 | 架构方案与实施均 `PENDING FOUNDER DECISION` |

---

## 0. 如何回复

请对每项 D-1～D-9 给出明确选择（批准 / 否决 / 修改后批准 + 具体文本）。**任何一项未裁决，对应实施步骤不得开始。** 本请求不构成任何源码、Migration、权限、凭证或支付的实施授权；实施需另行书面授权。

---

## D-1　Buyer / Guest 身份模型

- 背景：当前无独立 Buyer 身份，`buyer_ref = dto.buyerEmail`（自报，不验证所有权，不与 app_user 关联）；PRD B1:4100 `[MUST]` 要求服务器端 Guest Principal。
- 选项：
  - A（推荐）：新增 `buyer_session` 表 + `gcos_buyer_session` Cookie/Guard，buyer_ref 由服务端派生匿名标识（如 `guest_<ULID>`），自报 email 仅作认领联系。
  - B：沿用 buyer_ref=email，仅加会话层，不派生匿名标识（与 C-9 差距共存）。
  - C：暂不引入 Buyer 身份，仅补齐 order_access 凭证生命周期（不满足 PRD B1 `[MUST]`）。
- 影响：决定后续所有 Cart/Quote 入口的鉴权基础。
- 裁决：**[待填写]**

## D-2　Guest 会话参数（DEC-001 冻结）

- 背景：PRD DEC-001:4479 `[PROPOSED]` claim 链接 30min / 临时凭证 30天；N:4498 明确 PROPOSED 未签署。
- 选项：
  - A（推荐）：冻结 claim 30min / 凭证 30天 / 验证码 10min（对齐 G2:4296 限流）。
  - B：自定义值（请注明）。
  - C：保持 PROPOSED，本轮不冻结。
- 裁决：**[待填写]**

## D-3　Quote TTL 冲突（DEC-002）

- 背景：PRD D3:4190/DEC-002:4480 `[PROPOSED]` 标准数字商品 15min / 委托 72h；冻结 DB `quote_ttl_chk` 固定 30min（0013:142），`QUOTE_TTL_MS=30min`。
- 关键：**裁决层级** —— 先裁决业务值，再单独授权是否重开冻结 0013。二者是两次独立决策。
- 选项：
  - A：保持 30min（不改冻结 SQL，最低风险）。
  - B：改为 15min（需授权重开 0013 + 独立 Migration，且 16A Q-A:32 红线需单独豁免）。
  - C：分类型 TTL（标准 15min / 委托 72h，需新字段 + Migration，改动最大）。
- 裁决（业务值）：**[待填写]**；裁决（是否重开 0013）：**[待填写]**

## D-4　Checkout 幂等边界

- 背景：PRD BUY-007:1893 `[MUST]` Idempotency-Key + 一 Quote 一 Order；当前只有 Quote 创建幂等键，Order 侧无幂等键，`x-request-id` 非幂等键。
- 选项：
  - A（推荐）：新增 `checkout_idempotency_key`，作用域 `(buyer_ref, key)`，与 Quote 幂等键分离；复用 `quote_consumed_order_uq` 保证一 Quote 一 Order。
  - B：复用 Quote idempotency_key 作为 Order 幂等键（语义混淆，不推荐）。
  - C：仅依赖 `x-request-id`（不满足 BUY-007）。
- 裁决：**[待填写]**

## D-5　路由分离策略

- 背景：当前 Cart/Quote 路由挂 Merchant SessionGuard；Buyer/Guest 需独立入口。MED-3 已批准保留 gcos_app 直购链路至 S2。
- 选项：
  - A（推荐）：新增 `/buyer/*` 路由 + BuyerSessionGuard，旧 Merchant 路由保留作过渡，不改动其 guard。
  - B：就地改造现有 `/carts`、`/quotes` 路由（破坏已交付功能，不建议）。
  - C：仅开放 public 端点，不建 buyer 路由（不满足 Cart/Quote 目标）。
- 裁决：**[待填写]**

## D-6　多商品/数量校验（C-8）

- 背景：Cart 支持一店多商品；`requestHash` 只含 `{productId, regionCode}`（不含数量、不含多 item）；`isCheckoutReady` 只校验锚商品实时价；finalize 只接单商品金额。
- 选项：
  - A（推荐）：Checkout 落库 order_item 多行，全 item 服务端快照校验；不改 finalize 签名，在其外层/新增 definer 补多行。
  - B：MVP 限制单商品 Cart（与 PRD BUY-004 一店多商品冲突，需 PRD 变更）。
  - C：保持现状（金额校验缺口，不推荐）。
- 裁决：**[待填写]**

## D-7　finalize 履约缺口修复（C-7，上线前置阻塞）

- 背景：`gcos_quote_order_finalize` 只写 customer_order，不写 order_item / order_access / delivery_entitlement，导致 Quote 生成的订单无法走查询/支付/下载链。16A Q-A:32 禁止改门面签名/intent 白名单。
- 选项：
  - A（推荐）：保留门面签名，新增外层编排/独立 definer 补齐 order_item/order_access/entitlement，需独立 Migration + 授权。
  - B：申请豁免 16A Q-A:32，直接扩展 finalize（需明确书面豁免）。
  - C：不修复（Checkout 链路不可用，不推荐）。
- 裁决：**[待填写]**；若 B，豁免文本：**[待填写]**

## D-8　订单认领与归属

- 背景：PRD B1/BUY-002 `[MUST]` 邮箱验证 + 风控 + 原子认领，不得仅凭订单号。
- 选项：
  - A（推荐）：实现完整 claim 流程（一次性链接 + 原子条件更新 + audit + 并发保护）。
  - B：本轮不做认领，仅保留 Guest token 访问（不满足 BUY-002）。
  - C：自定义（请注明）。
- 裁决：**[待填写]**

## D-9　实施授权范围（重要）

- 说明：本决策请求**仅请求架构裁决**。即使全部批准，也不自动授权源码实施、Migration、RLS/权限变更、凭证轮换、真实 PG/Redis 连接或支付 Provider 接入。
- 选项：
  - A：仅批准架构裁决，实施另行逐任务授权（推荐）。
  - B：批准架构 + 授权进入实施规划（仍需每项实施前授权）。
- 裁决：**[待填写]**

---

## 附：冲突/编号不裁决项（本包保持原状）

- **DR-004 / DR-018 重放语义**：源码行为（consumed + 不同 request_hash → 409）与历史摘要「同 key 返回首订单 200」并存，`01_FOUNDER_DECISIONS.md:86` 明确「三种表述并存，与源码冲突，不裁决」。本包不裁决，保持原状。
- **MED-3 权限收敛**：方案 D 已批准保留至 S2，本包不提前撤销。
- **ADR-016 真实性**：`[E5 · U]` 待独立验证，本包不引用其为已证。
- **硬删除 PRD H1:4333 vs GRANT DELETE**：权限面 ≠ 执行面，本包不新增硬删除路径。

---

## 停止声明

本请求提交后停止，等待创始人逐项书面裁决。未获裁决与实施授权前，不得开始任何源码/Migration/权限/凭证/支付变更。
