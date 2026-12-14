# 实施拆解（IMPLEMENTATION_BREAKDOWN）

| 字段 | 内容 |
|---|---|
| 任务编号 | `GCOS-MVP05-BUYER-GUEST-CHECKOUT-ARCHITECTURE-DECISION-001` |
| 性质 | 实施任务拆解（**规划，非实施授权**） |
| 前置 | DECISION_REQUEST D-1～D-9 逐项裁决 + 每项任务单独书面授权 |
| 当前状态 | 全部 `NOT STARTED / PENDING AUTHORIZATION` |

---

## 0. 全局前置阻塞（必须先关闭）

| 阻塞项 | 当前状态 | 说明 |
|---|---|---|
| E13（D-21 runtime four-tuple） | UNKNOWN | 需五项配置逐字一致 + 真实 gcos_app 认证 + 运行态断言 + 直连 + 失败零重试 |
| gcos_app 真实认证 | AUTH_FAIL（历史） | 认证握手层，根因 UNKNOWN |
| Cart PostgreSQL 集成 | BLOCKED / NOT RUN | T1～T12 与重启持久化未测试 |
| 真实 Redis | NOT RUN | 限流运行态未验证 |
| 真实支付 Provider | NOT CONNECTED | 生产下单 fail-closed |
| 架构决策 D-1～D-9 | PENDING | 本包请求裁决 |

> 在这些阻塞关闭前，不得开始任何 Checkout/Order 实施，不得声称商业发布就绪。

---

## 1. 实施阶段与任务包

> 每一阶段都是独立任务，需单独授权。以下为拆解建议，非执行计划。

### Phase A — Buyer 身份域（依赖 D-1 / D-2 / D-5）

| 任务 | 内容 | 验证 |
|---|---|---|
| A-1 | 新增 `buyer_session` Migration（ULID id、token_hash、buyer_ref、email、verified、risk、expires_at、revoked_at、created_at/updated_at），无 RLS + 精确键索引 | Migration 只读核验；结构断言 |
| A-2 | 新增 `BuyerSessionGuard` + `buyer_session` 解析（fail-closed、无效/吊销/过期清 Cookie） | 离线单测 + 越权 404 |
| A-3 | 新增 `/buyer/*` 路由骨架，保留 Merchant 路由 | 路由挂载测试；typecheck |
| A-4 | Guest claim 流程（一次性链接 + 邮箱验证 + 风控 + 原子条件更新 + audit） | 并发认领仅一成功；限流测试 |

### Phase B — Cart/Quote Buyer 入口（依赖 A 阶段 + D-3 / D-6）

| 任务 | 内容 | 验证 |
|---|---|---|
| B-1 | Buyer 入口 Cart 创建/读写：buyer_ref 服务端派生，tenant 从 store 解析，cart_active_buyer_uq 幂等，Q-03 409 | 跨商户/跨买家测试 |
| B-2 | Buyer 入口 Quote 创建：服务端快照、金额、费用、TTL（按 D-3 裁决） | 快照一致性；TTL 断言 |
| B-3 | checkout-input 多 item + 全 item 快照校验（修正 C-8 锚商品问题） | 金额篡改/数量篡改测试 |
| B-4 | Quote TTL 若裁决变更：独立 Migration 重开 0013（需书面豁免 16A Q-A:32） | 冻结 SQL 只读对账 |

### Phase C — Checkout 与订单链路（依赖 D-4 / D-6 / D-7）

| 任务 | 内容 | 验证 |
|---|---|---|
| C-1 | 新增 `checkout_idempotency_key`（含指纹），与 Quote 幂等键分离 | 同 key 同内容重放、同 key 不同内容 409 |
| C-2 | Checkout POST 消费者：调用 finalize Fail-Closed 门禁，一 Quote 一 Order | 并重放仅一订单 |
| C-3 | 履约缺口修复（C-7）：外层编排/独立 definer 写 order_item + order_access + entitlement | 公共订单查询/支付/下载链可用 |
| C-4 | 全 item 落库：order_item 多行 + 服务端金额，客户端零可信金额 | 多行金额一致性 |

### Phase D — 验证与上线门禁（依赖全局前置阻塞）

| 任务 | 内容 | 验证 |
|---|---|---|
| D-1 | 真实 PG + gcos_app 认证 + RLS 断言（关闭 E13） | 五项配置逐字一致 + 直连 + 零重试 |
| D-2 | 真实 Redis 限流（独立 bucket + HMAC） | 运行态限流测试 |
| D-3 | 真实支付 Provider 接入（当前 fail-closed） | Provider 授权 + 沙箱 |
| D-4 | 全量回归 + 安全复审 + 独立验收 | typecheck / 定向 / 全量 / 秘密扫描 |

---

## 2. 受影响的冻结项与红线

| 冻结项 | 是否触碰 | 条件 |
|---|---|---|
| 0013_quote_fee.sql（quote_ttl_chk / 门面签名 / intent 白名单） | 仅 D-3 裁决改 TTL 时 | 需书面豁免 16A Q-A:32 + 独立 Migration |
| 0014_cart.sql（cart_active_buyer_uq / RLS） | 不触碰 | Buyer 入口复用 |
| 16A Q-A:27-34（Cart 不校验凭证、finalize 承担门禁） | 不触碰 | 设计已对齐 |
| MED-3 方案 D（gcos_app 直购链路至 S2） | 不触碰 | 不提前撤销 |
| 冻结 PRD v2.2 / 已批准 ADR | 不触碰 | 本包草案不改 |
| 01_FOUNDER_DECISIONS DR-004（不裁决） | 不触碰 | 保持原状 |

---

## 3. 验收清单（Phase 完成后）

- [ ] 所有任务单独授权文件齐备。
- [ ] 全局前置阻塞（E13 / PG 集成 / Redis / 支付 / D-1～D-9）全部关闭。
- [ ] typecheck + 定向测试 + 全量离线 API 测试 PASS。
- [ ] 跨买家/跨商户/越权/重放/并发认领/金额篡改安全测试 PASS。
- [ ] 独立复审 PASS，商业发布门禁解除另行裁决。

---

## 4. 停止声明

本文件为实施拆解，未实施任何任务。完成后停止，等待创始人裁决与逐任务授权。
