# Phase 21 PRD 需求追踪矩阵

基线：`docs/internal-readiness/phase20/P20_REQUIREMENT_TRACEABILITY_MATRIX.json`（136 条）。  
本阶段没有修改应用或测试源码，因此**状态变化为 0**；未把源码通过、Fake Pool 测试或 Mock 测试升级为真实 PostgreSQL 运行态通过。

## 状态统计

| 状态 | 数量 |
|---|---:|
| DONE | 51 |
| PARTIAL | 53 |
| NOT_IMPLEMENTED | 15 |
| BLOCKED_EXTERNAL | 8 |
| BLOCKED_AUTHORIZATION | 9 |
| 合计 | 136 |

完成率仍为 51/136 = 37.5%。

## Phase 21 有更新的需求 ID

| ID | 状态 | Phase21 结论 |
|---|---|---|
| BUY-001 | DONE | B-01 公开店铺 API 与商品详情 API 200；真实 Edge 渲染店铺、商品详情与结算入口；W3 商品卡仍需 seed 数据。 |
| BUY-003 | DONE | B-05 同会话恢复候选与显式 claim 通过；其他买家不可见；新访客会话同邮箱不自动关联，跨设备正式身份 E2E 未验证。 |
| ORD-001 | DONE | B-02 运行态被 0043 resolver 缺失阻塞；退款接口返回 500 INTERNAL_ERROR；未执行 Migration。 |
| ORD-005 | PARTIAL | Fulfillment PG Adapter 仅源码 + Fake Pool；默认 memory；无 cutover。 |
| ORD-006 | DONE | B-03 运行态被 0043 fulfillment view 缺失阻塞；接口返回 500 INTERNAL_ERROR。 |
| ORD-009 | PARTIAL | B-02 前端源码闭合；运行态仍被 0043 阻塞；PAY-SM/DR-REF 无变化。 |

完整逐条数据见 `P21_REQUIREMENT_TRACEABILITY_MATRIX.json`。
