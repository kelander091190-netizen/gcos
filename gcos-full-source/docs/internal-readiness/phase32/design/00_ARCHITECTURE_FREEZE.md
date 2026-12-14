# Phase32 架构与接口冻结基线（v1.0 / FROZEN）

TASK_ID: `GCOS-PHASE32-TRANSACTION-ORDER-FULFILLMENT-PERSISTENCE-001`
冻结角色: Agent 0 / engineering commander
状态: FROZEN — 三份调查报告（01 订单域 / 02 支付履约退款 / 03 数据前端遗留）已落盘并并入
调查证据: `docs/internal-readiness/phase32/investigation/00~03_*.md`（695 行）

## 0. 核心判断（总控独立核实，非采信报告）

Phase32 的任务书目标中，**大量能力已在既有源码真实存在**。本阶段的正确定位是「缺口闭合 + 持久化深化 + 一致性验证」，不是重写订单系统。禁止因任务书写了"应当具备"就重复建表或覆盖既有实现。

已核实的既有真实能力（附证据）：
- 订单创建单事务：order + order_item + order_access 三条 INSERT 在 `withTenant` 同一 client（`order.service.ts:391-434`）；金额只取 DB 商品快照（`:376-383`），不信任客户端。
- 商品归属/店铺归属/租户校验：slug→tenant 解析（`:294-303`）、`gcos_tenant_is_active`（`:304-314`）、`withTenant` RLS FORCE（`:318`）、product 归属 store（`:329-345`）。
- 文件扫描门禁：`scan_status='clean' AND final_object_key/final_version_id/final_sha256/final_size_bytes IS NOT NULL`（`:355-374`）。
- 数字交付授权：`delivery_entitlement`（UNIQUE order_id, `:541-566`）+ `order_access.token_hash`（明文只返回一次 `:446`）+ 下载时订单状态/授权/文件快照/扫描四重校验（`:710-771`）+ `presignDownload` 15 分钟短时私有 URL（`:31, :771`）。
- 支付状态出口：`result.fact.to` 是 PAY-SM 唯一权威出口（冻结文件 `:102/499`，payment-intake.service.ts `:124/308` 引用）。订单 `derivePaymentStatus()` 仅展示层派生（`:55-61`），明确"data model has a SINGLE order state column"。
- 退款额度：`refundable amount` / `financial principal` / cumulative 累计逻辑（refund.service.ts `:170/173/263`，refund-ledger-integration.service.ts `:58`）。
- 退款独立状态机：`REFUND_TRANSITIONS` + `MANUAL_ONLY_TRANSITIONS`，明确不导入冻结 PAY-SM（refund.state-machine.ts）。
- 履约独立状态机：`NOT_STARTED→IN_PROGRESS→DELIVERED→COMPLETED`，终态拒绝迁移（fulfillment.state-machine.ts）。
- Web 无静态假商品 MAP：checkout 页商品来自 `getPublicProduct` 真实 API。

## 1. 已确认缺口（Phase32 必须闭合，禁止记为 PASS）

调查后修正：原 GAP-01（订单状态单列）是**既有设计决策**（`derivePaymentStatus` 注释明确单列 + 展示派生，为未来真实支付状态预留 choke point），不属缺陷，强行拆分会触碰冻结边界。**不改造**，改为在报告如实记录为架构约束。以下为真实缺口：

| 编号 | 缺口 | 证据（源码行号） | 归属工作包 | 闭环标准 |
|---|---|---|---|---|
| GAP-FE-01 | buyer `/orders` 静态 `ORDERS[3]` 硬编码、筛选 tab 假控件、无四态 | 03 报告:115 | WG32-05 | 接真实 API + 四态 |
| GAP-FE-02 | buyer `/order/[orderNo]` 静态商品/金额/文件/时间、下载按钮 disabled | 03 报告:116 | WG32-05 | 接真实订单详情 API |
| GAP-FE-03 | buyer `/refunds` 静态 2 条（已有 BLOCKED 文案） | 03 报告:119 | WG32-05 | 接真实退款列表 API |
| GAP-FE-04 | buyer `/cart/[cartId]` 静态 `ITEMS[2]`、qty 本地 state、契约未接线 | 03 报告:120 | WG32-05 | 接 GET/PATCH/DELETE cart API |
| GAP-FE-05 | `/dashboard/fulfillment/[orderNo]` 静态状态机示意（currentIdx 写死） | 03 报告:131 | WG32-05 | 接真实 service_order 或保留 BLOCKED 明确态 |
| GAP-FE-06 | `/platform/reconciliation` cfg.title「财务与对账」未命中 REAL_ENDPOINTS 回退静态 financePage.rows | 03 报告:142 | WG32-05 | 修正 title 映射或补真实端点 |

以上 GAP-FE 是**最实在、可直接闭合**的缺口，优先实施。

| 编号 | 缺口 | 证据 | 归属工作包 | 闭环标准 |
|---|---|---|---|---|
| GAP-LEGACY-01 | legacy `POST /public/orders` 无业务幂等键，重试可生成重复订单（buyer `/buyer/checkout` 则完整幂等） | 01 报告:167 | WG32-01 | 加服务端幂等键 + 唯一约束，或明确标记该端点 deprecated 并引导 buyer/checkout |
| GAP-OPS-01 | Ops 六 Port（Dispute/Ticket/Notification/Outbox/PlatformAdmin/Audit）全仓唯一实现 InMemory，无 PG repository adapter；`useExisting: InMemory*` 硬绑定 | 03 报告:163 / 02 报告 | WG32-06 | 逐 Port 实现 PG Durable Adapter + 模式切换 + 隔离测试；生产 fail-closed |
| GAP-ADM-006 | feature flag 三表 + durable adapter + SRE DB 角色 + 运行时 gate 消费点未接 | Phase31 §1.2/§3.2；03 报告:181 | WG32-06 | 0050+ 迁移 + Durable repo + 五维匹配 + maker-checker + step-up + 运行时消费 |
| GAP-LEDGER-01 | 权威 V2 账本仅 seed 0001–0022；0043/0044/0046-0049 PRESENT_UNREGISTERED | 03 报告:97/181 | WG32-06 | **BLOCKED_AUTH**：仅提交技术准备/隔离验证/登记方案，不伪造 APPLIED |
| GAP-PAY-01 | 无显式 order_payment_link 表，Order↔支付靠 checkout_attempt.id 约定桥接；payment_status 单列投影 | 01 报告:175 / 02 报告:199 | WG32-02 | 评估显式关联表收益 vs 冻结边界；不改则如实记录架构约束 |
| GAP-E2E-01 | 全平台浏览器 E2E 五场景未跑 | Phase31 §3.4 | WG32-07 | 五场景真实浏览器 E2E 证据 |
| GAP-FUL-01 | 服务履约默认 memory，Postgres repo 依赖未授权 0043；buyer fulfillment view 标 BLOCKED_MIGRATION_0043 | 02 报告:207/230 | WG32-03 | 隔离验证 PG repo；未授权 cutover 保持 fail-closed |
| GAP-REF-01 | 真实资金退款 NOT_FOUND（Mock + FailClosed）；部分退款/额度预留已有逻辑但需并发验证 | 02 报告:214 | WG32-04 | 补并发/超额退款隔离测试；真实资金保持 BLOCKED |

## 2. 不可违反的冻结边界（Phase32 期间禁止修改）

- 三哈希文件：`session.guard.ts` / `platform.guard.ts` / `payment-state-machine.ts`（见 00_BASELINE §2）
- PAY-SM 语义、`fact.to` 唯一履约出口
- `payment.ts` / `webhook.ts` / `amount.ts`
- 0006 / 0013 / 0014 / finalize 签名、intent 白名单、退款语义
- W3 单一引擎（lib/w3、components/w3、三商业入口、八个商品 Block）
- 资金边界：不做 MoR / 不托管本金 / 不建钱包 / 不二清 / 不接真实 Provider / 不显示资金已结算

## 3. 复用优先矩阵（禁止另建）

| 任务书逻辑实体 | 既有真实表/模块 | 决策 |
|---|---|---|
| Order / OrderItem | `customer_order` / `order_item` | 复用，补投影列与事件表（若缺） |
| Quote / QuoteItem | `quote` / `quote_line` / `quote_access` / `quote_order_binding` | 复用，验一次性消费 |
| Cart / CartItem | `cart` / `cart_item` / `buyer_cart_access` | 复用 |
| Payment Association | `order_settlement_evidence_binding` / `payment_operation` / `payment_state` | 复用，验金额币种匹配 |
| Payment Event | `payment_state_transition_audit` / 0023 payment_event_intake | 复用，验幂等去重 |
| Fulfillment | `service_order` / `service_order_event` / `order_fulfillment_bridge` | 复用，验状态机 |
| Delivery / Entitlement | `delivery_entitlement` / `entitlement_revoke_task` | 复用，验撤销/过期 |
| Refund Case | `refund_request` / `refund_audit_log` / `refund_status_transition` / `refund_evidence_identity` | 复用，验部分退款 |
| Outbox | 0023 / 0031 ops_outbox | 复用，不建第二套任务权威 |
| Idempotency | `checkout_attempt` / `checkout_fingerprint` / 0035 ops_idempotency | 复用 |

## 4. 四套状态机（冻结）

- 订单：`pending_payment → paid → (service fulfillment) → completed`；`pending_payment → cancelled / payment_failed`；终态拒绝迁移。单列 + 展示派生投影，不覆盖冻结语义。
- 支付：冻结 PAY-SM，唯一出口 `fact.to`，本阶段不改。
- 履约：既有 `fulfillment.state-machine.ts`（NOT_STARTED/IN_PROGRESS/DELIVERED/COMPLETED/BLOCKED/EXCEPTION/CANCELLED）。
- 退款：既有 `refund.state-machine.ts`（REQUESTED/UNDER_REVIEW/REJECTED/APPROVED/PROCESSING/SUCCEEDED/FAILED/UNKNOWN/CANCELLED），UNKNOWN 恢复仅平台。

## 5. 权限与租户（冻结）

- 商户读：`SessionGuard` 派生 tenant，`withTenant` + RLS FORCE。
- 买家读：`(order_no, access_token)` → token_hash 查非 RLS `order_access` 取 tenant/order_id，后续全部 withTenant。
- 平台读：双 GUC 作用域 + 平台权限；PLATFORM 行默认不可见，须 `scope='1'` + actor 非空。
- 新增租户表一律 ENABLE + FORCE RLS + tenant policy；gcos_app 不得 BYPASSRLS。
- 幂等键：服务端生成/校验；`x-request-id` 仅作 trace，不作幂等键。

## 6. 实施顺序（依赖约束）

阶段 A 调查（进行中）→ 本设计定稿 → 阶段 D 并行实施（WG32-01/02/03/04/05/06）→ 阶段 E 集成 → 阶段 F/G 测试与修复 → 阶段 H 独立审计 → 阶段 I 交付。

所有子表依赖订单主表契约；迁移编号从权威账本确认，不猜测下一个编号。新增迁移必须隔离 PG16 Up/Down/Re-Up + RLS + 跨租户 + 幂等验证。
