# GCOS M0-01 · 11 P0 Backlog（六条核心流程）

> 仅工程计划，不含实现代码。P0.5/P1/P2 不得擅自提升为 P0。优先级以 PRD §0.3 覆盖矩阵为准。

## 1. 优先级冻结

| 优先级 | 范围 | 本阶段处理 |
| --- | --- | --- |
| P0 | 六条核心流程（102 条需求），安全/退款/风控/财务对账不得降级 | 进入 MVP backlog |
| P0.5 | STORE-003 自订域名验证；CMS 高级工作流；USAGE 详细计量；CAT-006~007；NOT/SUP 高级 | 首笔交易后排期，保留数据扩展点 |
| P1 | 推荐计划、优惠码、留存自动化、完整客服 SLA、进阶分析、进阶 CMS/usage billing（34 条） | 有真实交易数据后验证，不阻挡 LTP |
| P2 | SSO、企业级组织层级、实物物流、跨商帐结账、复杂 BI、API 商店 | 规模化后评估，不进首笔交易 |

## 2. P0 Backlog（按纵向切片排序）

| Slice | 流程 | 需求 ID（P0） | 交付结果 | Gate | 里程碑 |
| --- | --- | --- | --- | --- | --- |
| K1 | 身份与多租户 | AUTH-001~007、TEN-001~006、SEC-002 | 注册/验证/Tenant/Membership/RBAC/MFA；租户 A/B 隔离 | IDOR 失败不得进入下一切片 | M1 |
| K2 | 商户准入与 Provider ref | ONB-001~004、GEO-003、ADM-001/002 | 商户申请、GCOS 审核、Provider onboarding 状态、补件、Live disabled | Provider 未启用不能付款 | M2 |
| K3 | Store/Product 发布 | STORE-001/002/004/008、CAT-001~005/009、FILE-001~005/007 | 两套模板、子域名、商品版本、文件扫描、公开页 | 商品版本快照通过；文件安全通过 | M2 |
| K4 | Buyer Quote/Checkout | BUY-001~009、ORD-001/002、FEE-001~006 | 单商户购物车、Quote、四币种快照、完整价格披露、条款、订单 | 无重复订单、无静默改价、费用可复算 | M3 |
| K5 | Mock Payment/Fee/Refund | PAY-001~008、PAY-010~014、FIN-001~004/006 | Mock payment、Webhook、费用快照、退款矩阵、ledger、对账模拟 | 资金相关自动化全通过；Webhook 幂等 | M4 |
| K6 | Delivery/Trust/Payout 展示 | ORD-003~006/008/009、FILE-004/005、NOT-001/002、SUP-002 | 安全下载、委托三态、订单留言、侵权投诉、Provider 状态展示 | 下载越权、侵权工单、结算展示不准确阻断 | M6 |
| K7 | Staging/Pilot readiness | OPS-001~004、SEC-001~006、ADM-006/007、GEO-004/005 | 真实商户 UAT、监控、恢复、值班、财务对账 runbook | Critical/High bug、恢复失败阻断 | M7 |
| K8 | Live corridor pilot（受控） | PAY-013/014、FIN-003、B-001~014 | 小额真实交易、LTP、结算、费用确认、对账、退款争议演练 | 所有外部 Gate 签字；live_enabled 才打开 | M8 |

## 3. 依赖决策（阻塞项，见 12）

| 决策 | 阻塞的 slice | 未决时系统行为 |
| --- | --- | --- |
| DEC-001 首发 corridor（主体/国家/买家/商品/币种） | K2、K8 | Live disabled；草稿可用 |
| DEC-002 Airwallex Platform 产品与协议 | K5/B 路径 | Mock only；capability DISABLED |
| DEC-004 定价/交易/结算币种 | K4 | 无批准组合不结账 |
| DEC-005 买家费/抽成费率 | K4/K5 | 费率 disabled 或 fail closed |
| DEC-006 交易与费用分配模型 | K5 | Unsupported |
| DEC-009 退款/拒付/负余额责任 | K5/K8 | Live disabled |
| DEC-010 FX 来源/价差/TTL | K4 | 仅参考展示 |

## 4. 每个 Backlog Item 的 Definition of Ready / Done

**DoR**：需求 ID + 范围 + 排除范围 + 依赖决策已解决（或登记 OPEN）+ 数据模型/API 影响 + 验收标准 + 自动化测试 ID + 安全审查点。

**DoD**：实际测试结果（命令+输出）、diff、变更文件清单、数据库 migration、未完成项、rollback 步骤、人工验收签字。未执行测试不得标记 Done。

## 5. 明确排除（不擅自提升）

- 自订域名、多模板市场、任意 HTML/JS、复杂 Schema 版本管理 → P0.5/P1。
- 优惠券/推荐码/复杂促销、跨商户购物车 → P1/P2。
- 完整多层里程碑、工时、协作工具、高级客户管理 → P0.5/P1。
- 高级 BI、全自动风险评分、复杂客服 SLA 平台 → P1/P2。
- GCOS 商户钱包、代收代付、虚构 Provider endpoint → 禁止。
