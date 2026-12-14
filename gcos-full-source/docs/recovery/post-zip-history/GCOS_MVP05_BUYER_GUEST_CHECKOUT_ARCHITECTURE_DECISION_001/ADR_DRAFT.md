# ADR 草案：独立于 Merchant Session 的 Buyer / Guest Checkout 身份架构

| 字段 | 内容 |
|---|---|
| ADR 编号 | `[待分配 — 本包不占用正式 ADR 编号，不修改已批准 ADR]` |
| 状态 | **DRAFT — PENDING FOUNDER DECISION**（Accepted / Rejected / Superseded 均未定） |
| 决策日期 | 待创始人裁决 |
| 决策者 | GCOS 创始人 |
| 关联任务 | `GCOS-MVP05-BUYER-GUEST-CHECKOUT-ARCHITECTURE-DECISION-001` |
| 关联决策 | DEC-001/002/004 `[PROPOSED]`、16A Q-A、MED-3 方案 D、01_FOUNDER_DECISIONS §4 |

---

## Context（背景）

1. 当前 Cart/Quote 链路由 Merchant SessionGuard 驱动，buyer_ref 是自报 email，无服务器端 Guest Principal，与 PRD v2.2 B1:4100 `[MUST]` 冲突。
2. 访客订单/Quote 依赖两类无 RLS 凭证索引表（order_access / quote_access）精确键可达；该模式已验证可工作，但 order_access 缺过期/撤销/认领生命周期。
3. 冻结 0013 quote_ttl_chk = 30min 与 PRD DEC-002 `[PROPOSED]` 15min/72h 冲突；DR-004 重放语义存在三种并存表述且明确不裁决。
4. `gcos_quote_order_finalize` 只写 customer_order，不写 order_item/order_access/delivery_entitlement，Quote 生成的订单无法走公共订单查询/支付/下载链。
5. 16A Q-A 裁决 Cart 阶段不做凭证门禁，最终消费由 finalize Fail-Closed 承担；不得改门面签名/intent 白名单。
6. E13 / Cart PG 集成 / 真实 Redis / 真实支付均 NOT RUN，真实运行态验证缺失。

---

## Decision（拟议决策，待批准）

在冻结约束下，采用「**独立 Buyer 身份域 + 新增路由 + 冻结门面承担最终消费**」架构：

1. 新增 `buyer_session` 表与 `gcos_buyer_session` Cookie/Guard，buyer_ref 由服务端派生匿名标识，与 Merchant/Platform 身份域正交。
2. 新增 `/buyer/*` 路由承接 Cart/Quote/Checkout；保留现有 Merchant 路由作过渡，不改动其 guard。
3. Checkout 引入独立 `checkout_idempotency_key`，一 Quote 一 Order 由 `quote_consumed_order_uq` 保证；全 item 服务端快照校验。
4. 订单认领实现邮箱验证 + 风控 + 原子条件更新 + audit，订单号非凭证。
5. 最终消费门禁仍由 `gcos_quote_order_finalize` Fail-Closed 承担；不改冻结签名/intent 白名单。履约缺口（order_item/order_access/entitlement）通过外层编排或独立 definer 补齐，需独立授权。
6. 所有改动以**新增**为主，不修改冻结 SQL、已批准 ADR、冻结 PRD；如必须改冻结项（如 TTL），需单独裁决 + 书面豁免。

---

## Consequences（后果）

### 正面

- 打通 Cart → Quote → Checkout 独立于商户登录态的架构基础。
- 买家身份与 Tenant 正交，降低跨商户购物车/跨买家访问风险。
- 保留冻结决策与 RLS 边界，MED-3 过渡风险不被扩大。

### 负面 / 成本

- 新增表、Cookie、Guard、路由与相关测试，工作量与回归面扩大。
- 与现有公共订单路径形成双写边界，需明确 order_access 凭证的一致性策略。
- 履约缺口修复可能触及 16A Q-A:32 红线，需创始人明确豁免边界。
- DEC-002 / DEC-001 若裁决变更冻结值，需要独立 Migration 与更长的验证链。

### 风险（未消除）

- 真实 PG/Redis/支付运行态未验证（E13 UNKNOWN），上线前必须先关闭这些阻塞。
- DR-004 重放语义不裁决，重放行为以当前源码（同 request_hash 返回首订单、不同则 409）为准，历史摘要冲突保留。

---

## Alternatives Considered（备选方案）

| 方案 | 描述 | 未采纳原因 |
|---|---|---|
| 就地改造现有 Merchant 路由 | 直接给 /carts、/quotes 换 Guard | 破坏已交付 MVP 功能与 MED-3 过渡链路 |
| 仅补齐 order_access 生命周期 | 不建 Buyer 身份 | 不满足 PRD B1:4100 `[MUST]` Guest Principal |
| MVP 限制单商品 Cart | 规避 C-8 多商品校验 | 与 PRD BUY-004 一店多商品冲突，需 PRD 变更 |
| 改 finalize 签名支持多商品 | 直接扩展门面 | 违反 16A Q-A:32 红线，除非明确豁免 |

---

## Compliance（合规检查）

- ✅ 不要求买家先注册（Buyer Session 支持匿名）。
- ✅ Buyer/Guest 身份独立于 Merchant Session。
- ✅ 买家只能访问自己的 Cart/Quote/订单（buyer_ref 绑定 + 凭证精确键）。
- ✅ 商户只能访问授权 Tenant（SessionGuard + withTenant + RLS 不变）。
- ✅ 客户端不提交可信价格/费用/Tenant（服务端快照）。
- ✅ Quote 服务端快照 + 有效期（TTL 值待裁决）。
- ✅ Checkout 业务幂等（checkout_idempotency_key + 一 Quote 一 Order）。
- ✅ 不破坏冻结决策与 RLS（新增为主，冻结项改动需单独授权）。
- ✅ 兼容数字商品与服务。

---

## 状态与停止声明

本 ADR 为草案，状态 `PENDING FOUNDER DECISION`。本包未分配正式 ADR 编号、未修改任何已批准 ADR 或冻结文档。创始人裁决 D-1～D-9 后方可定稿；实施仍需另行授权。完成后停止。
