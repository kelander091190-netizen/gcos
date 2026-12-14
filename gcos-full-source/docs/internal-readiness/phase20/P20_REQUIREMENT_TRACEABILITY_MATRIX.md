# Phase 20 PRD Requirement Traceability Update

- 基线：`docs/internal-readiness/phase18/P18_REQUIREMENT_TRACEABILITY_MATRIX.json`（136 条 Requirement ID，原始状态未被覆盖）。
- 本阶段矩阵：`docs/internal-readiness/phase20/P20_REQUIREMENT_TRACEABILITY_MATRIX.json`。
- 规则：只追加 `phase20` 观测块；不删除 ID，不改变 `status`，不把 Mock/隔离验证写成 DONE。

## 状态统计（与 Phase 18 一致）

| 状态 | 数量 |
|---|---:|
| DONE | 51 |
| PARTIAL | 53 |
| NOT_IMPLEMENTED | 15 |
| BLOCKED_EXTERNAL | 8 |
| BLOCKED_AUTHORIZATION | 9 |
| 合计 | 136 |

完成率：`51 / 136 = 37.5%`，状态变化 `0`。

## 本阶段追加观测的 Requirement ID

| ID | Phase 20 观测 | 状态变化 |
|---|---|---|
| BUY-001 | B-01 从 `website.store_id` 解析真实 `store.slug`，公开商品卡生成购买入口 | NONE |
| BUY-003 | B-05 服务端恢复候选 + 显式 claim，不信任客户端 buyerId，不静默合并 | NONE |
| ORD-001 | B-02 展示订单号经服务端 DEFINER 解析为 internal orderId，公开边界不暴露 | NONE |
| ORD-005 | Fulfillment PG Repository 与模式开关完成，默认 memory；0043 未执行 | NONE |
| ORD-006 | B-03 服务端权威履约视图 API + 只读渲染，替代前端推断 | NONE |
| ORD-009 | 退款表单改为展示订单号；原退款语义与 PAY-SM 冻结不变 | NONE |

## 不提升状态的硬边界

1. Migration 0043 仅创建文件，未 Up/Down，未登记权威控制表。
2. `FULFILLMENT_PERSISTENCE_MODE` 与 `MERCHANT_ENTITY_BINDING_PERSISTENCE_MODE` 默认 `memory`，`postgres` 模式是未切流的隔离能力。
3. 无真实 Provider、无真实资金、无生产 DB、无生产部署、无生产邮件。
4. Ops / Outbox / AccountLifecycle 只完成适配器验证，未执行在线 cutover。
