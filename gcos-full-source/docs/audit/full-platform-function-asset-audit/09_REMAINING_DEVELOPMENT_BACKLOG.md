# 09 剩余开发待办（去重、分级、排序）

本清单由 `03_FUNCTION_STATUS_MATRIX.csv`、八条链路断点、Phase 19/19A 明确遗留与外部/授权阻塞去重归并。它只用于下一步决策，不是本审计的实施指令。

## 1. P0 — 商业闭合前必须处理

| # | 工作项 | 类型 | 依赖/前置 | 证据 |
|---:|---|---|---|---|
| P0-01 | Provider 合同、Sandbox 与能力矩阵十项确认 | 外部+授权 | 创始人授权、合同、Sandbox 凭证 | ADM-004 / Phase 11 |
| P0-02 | 真实 Webhook 验签、重放保护、Provider retrieve 权威回查 | 外部+工程 | P0-01 | PAY-006 / SEC-002 |
| P0-03 | 生产 MFA enforce 决策与 4 项 NO_REAL_HANDLER 处置 | 授权+工程 | 创始人授权 | SEC-001～005 / P18 |
| P0-04 | Ops Ticket/Dispute、Notification/Outbox、AccountLifecycle 逐模块 cutover | 授权+工程 | 审计后新授权、逐模块重启验证 | Phase 19 §6 |
| P0-05 | B-01 公开站商品购买入口 API（公开 DTO 暴露 store.slug 或安全 orderNo 解析） | 新 API | 后端依赖 | Phase 19 §6 / 链路 2 |
| P0-06 | B-02 买家退款申请入口使用 internal orderId 映射 | 新 API | 后端依赖 | Phase 19 §6 / ORD-009 |
| P0-07 | B-03 buyer 权威履约视图 API | 新 API | 后端依赖 | Phase 19 §6 / ORD-005/006 |
| P0-08 | health ready 真实 DB/Redis 依赖探针 | 工程 | 隔离验证，不得假阳性 | OPS-001/002 |
| P0-09 | 真实 Provider 退款/拒付/三方对账与资金冲回 | 外部+授权 | P0-01/P0-02 | PAY-008/009、FIN-003/006 |
| P0-10 | 生产 DB、云部署、生产邮件、真实通知渠道授权边界确认 | 授权 | 创始人逐项授权 | §08 |

## 2. P1 — 产品完整度与运营闭环

| # | 工作项 | 类型 | 依赖/前置 | 证据 |
|---:|---|---|---|---|
| P1-01 | 团队邀请、成员管理、改密/MFA/Step-up 自助（M-12） | 工程 | 权限模型复核 | TEN-003/004、AUTH-006/007 |
| P1-02 | 稳定 Customer/Buyer 主数据 ID（M-14） | Migration+工程 | 新 Migration 授权 | BUY-002、AN-001 |
| P1-03 | Fulfillment / MerchantEntityBinding PostgreSQL 持久化 | Migration+工程 | 新 Migration 与切流授权 | ORD-005、链路 4 |
| P1-04 | W3 模板中心 API 接线、任意嵌套 DnD、吸附参考线、完整键盘 tab-order | 工程 | 不改现有内核语义 | Phase 19/19A 遗留 |
| P1-05 | 平台审计服务端条件查询与 Ops 审计统一 UI | 工程 | 现有 audit schema | ADM-007、SEC-005 |
| P1-06 | 风险规则/评分与 SLA 自动升级 | 工程 | 运营口径确认 | ADM-005、SUP-003、SEC-007 |
| P1-07 | 财务审批职责分离完整流程与期间锁定 | 工程+授权 | 财务 SOP | FIN-004/005 |
| P1-08 | FILE-003 外部 ClamAV Worker 运行态验证 | 外部验证 | 隔离环境，不传真实文件 | FILE-003 |
| P1-09 | B-05 跨设备购物车会话恢复 | 工程 | 买家身份边界复核 | BUY-003 |
| P1-10 | V2 Migration 控制表 19 项差异治理 | 治理 | 授权写控制表 | Phase 15/18 |

## 3. P2 — 明确降级但可在授权后恢复

| # | 工作项 | 类型 | 依赖/前置 | 证据 |
|---:|---|---|---|---|
| P2-01 | 自定义域名 STORE-003 | 授权后工程 | PRD 0.3 授权 | STORE-003 |
| P2-02 | 委托套餐/库存 CAT-006/007 | 授权后工程 | PRD 0.3 授权 | CAT-006/007 |
| P2-03 | CMS 高级工作流 CMS-001～003 | 授权后工程 | PRD 0.3 授权 | CMS-001～003 |
| P2-04 | 订阅与 entitlement SUB-001～004 | 范围决策+工程 | PRD 0.3 澄清 | SUB-001～004 |
| P2-05 | 资源计量/额度/账单 USAGE-001～003 | 范围决策+工程 | 与 SUB 联动 | USAGE-001～003 |
| P2-06 | 费率模拟与审计 FEE-007 | 工程 | 财务口径 | FEE-007 |
| P2-07 | 折扣/优惠码 CAT-008 | 决策变更 | DEC-006 当前不做 | CAT-008 |
| P2-08 | GEO 国家/走廊/费用披露/税务 GEO-001/003/004/005 | 外部决策 | Corridor + 法律税务 | GEO 系列 |

## 4. P3 — 规划或非工程

| # | 工作项 | 类型 | 依赖/前置 | 证据 |
|---:|---|---|---|---|
| P3-01 | 亚洲优先扩张 GEO-002 | 商业规划 | 创始人商业决策 | GEO-002 |
| P3-02 | 事故管理 OPS-003 | 流程+工具 | 运营 SOP | OPS-003 |
| P3-03 | 灾备与服务连续性 OPS-005 | 基础设施 | 云部署授权 | OPS-005 |
| P3-04 | 容量与成本管理 OPS-006 | 基础设施 | 云部署授权 | OPS-006 |
| P3-05 | 通知偏好与退订 NOT-003 | 工程 | 真实通知渠道先上线 | NOT-003 |

## 5. 建议执行顺序

1. **先授权，不先改代码**：P0-01、P0-03、P0-10 决定后续能否进入真实商业能力。
2. **补可验证的真实入口**：P0-05 → P0-06 → P0-07 解除公开交易/退款/履约页面死链或无权威视图。
3. **闭合资金事实链**：P0-02 → P0-09 → P1-07，顺序不可颠倒，否则会把 Mock 事实写成真实资金。
4. **再切持久化**：P0-04 → P1-03 → P1-10，逐模块验证，不做非原子双写。
5. **最后补产品完整度**：P1-01/02/04/05/06/08/09 → P2 → P3。

## 6. TOP 20 剩余工作（用于终端汇报）

| 排名 | 工作项 | 优先级 | 主要原因 |
|---:|---|---|---|
| 1 | Provider 合同/Sandbox/能力确认 | P0 | 真实支付、退款、对账全部前置 |
| 2 | 真实 Webhook 验签与 retrieve 权威回查 | P0 | 当前不能冒充 Provider 权威状态 |
| 3 | 生产 MFA enforce 与 4 项无真 handler 处置 | P0 | 账户安全商业门禁未授权/未闭合 |
| 4 | 逐模块 PG cutover | P0 | repository 就绪但默认 memory |
| 5 | B-01 公开商品购买入口 API | P0 | 当前存在真实死链风险，已回退 |
| 6 | B-02 买家退款申请 internal orderId 映射 | P0 | 当前表单缺权威订单 ID |
| 7 | B-03 buyer 履约权威视图 | P0 | 当前仅前端派生文案 |
| 8 | 真实 Provider 退款/拒付/对账 | P0 | 退款链路真实资金未闭合 |
| 9 | health ready 真实依赖探针 | P0 | 当前 DB/Redis skip，可能假阳性 |
| 10 | 生产 DB/部署/邮件/通知授权边界 | P0 | 未授权不得执行 |
| 11 | 团队邀请与账户自助 | P1 | 商户后台 M-12 缺口 |
| 12 | Customer/Buyer 稳定主数据 ID | P1 | 客户主数据口径不稳 |
| 13 | Fulfillment/MerchantEntityBinding 持久化 | P1 | 仍 memory-first |
| 14 | W3 模板中心/DnD/吸附/tab-order | P1 | 产品完整度遗留 |
| 15 | 平台审计服务端查询与统一 UI | P1 | 当前前端过滤上限 200 条 |
| 16 | 风险评分与 SLA 升级 | P1 | 运营治理不完整 |
| 17 | 财务审批与期间锁定 | P1 | FIN-004/005 未闭合 |
| 18 | ClamAV Worker 运行态验证 | P1 | 文件扫描最终判定未证 |
| 19 | V2 Migration 控制表 19 项差异 | P1 | 控制表治理未闭合 |
| 20 | 订阅/计量范围决策 | P2 | SUB/USAGE 未实现且需澄清 |

## 7. Phase 20 后状态更新（2026-12-09，仍非商业发布）

Phase 20 已在源码与离线门禁层闭合以下待办，但**没有**执行 Migration 0043、没有在线 cutover、没有真实 Provider/资金/生产 DB：

| 原待办 | Phase 20 结果 | 剩余边界 |
|---|---|---|
| P0-05 B-01 公开商品购买入口 | 已接入：公开 DTO 返回真实 `store_slug`，W3 商品卡生成 `/checkout/{storeSlug}/{productId}` | 隔离/静态验证；未做生产站点验证 |
| P0-06 B-02 退款安全映射 | 已接入：`buyer/orders/:orderNo/refund-requests`，服务端经 active trust anchor 解析 internal orderId | 原退款语义与 PAY-SM 未改；真实 Provider 退款仍阻断 |
| P0-07 B-03 权威履约视图 | 已接入：`buyer/orders/:orderNo/fulfillment` + 订单页只读展示 | 0043 未执行；真实资金事实仍不可声明 |
| P1-03 Fulfillment/MerchantEntityBinding 持久化 | 0043 文件 + PG Adapter + 显式 `memory|postgres` 模式完成 | 默认 memory；未执行 Migration、未 cutover |
| P1-09 B-05 跨设备购物车恢复 | 服务端候选 + 显式 claim，客户端不传 buyerId，不静默合并 | 仅覆盖仍有有效服务端会话锚点的购物车；未做生产验证 |

因此 Phase 20 后 TOP20 的**技术入口缺口**减少，但 Provider、真实资金、生产 MFA enforce、逐模块在线 cutover、health ready 真依赖探针、V2 控制表治理仍是商业发布硬阻断。PRD 136 条矩阵状态变化为 0，完成率仍为 `51/136 = 37.5%`。

