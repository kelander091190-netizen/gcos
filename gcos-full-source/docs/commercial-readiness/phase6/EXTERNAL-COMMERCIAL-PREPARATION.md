# Phase 6 外部商业准备工作（D-1 / D-2 / D-3 / D-8 与 W-P5-010～013）

**任务编号：** `GCOS-PHASE6-COMMERCIAL-DECISION-IMPLEMENTATION-001`
**日期：** 2026-12-06
**性质：** 基于 Phase 5 已批准决策包的依赖梳理、材料整理与优先级安排；不连接真实 Provider、不处理真实身份资料、不执行真实资金试点。

## 1. D-1 首发 Corridor（W-P5-001）

- 调查方向保持为"新加坡商户优先、香港备选"，**不是已正式确定的首发 Corridor**。
- 需要逐项记录的七类字段：商户地区、买家地区、币种、支付方式、准入、税务、法律、Provider 支持条件。
- 外部依赖：Provider 官方 corridor 支持清单、当地税务/法律意见、银行与结算路径确认。
- 本次状态：以 Phase 5 `CORRIDOR-AND-PROVIDER-ANALYSIS.md` 为依据整理依赖关系；未新增外部事实采集，未把调查方向升级为已决 Corridor。

## 2. D-2 Provider 与资金架构（W-P5-002）

- 候选能力：Airwallex Platform 相关能力（以官方合同/文档为准，不虚构能力）。
- 账户模型：商户 Full Connected Account 作为候选结构；GCOS 仅收 Provider 批准费用；禁止 GCOS 钱包、二清、内部商户余额。
- **Full Connected Account 不自动决定法律 MoR 身份**：法律销售主体、Provider 账户结构、费用分配权限需分别记录，等待合同与法律确认。
- 需要补齐：费用分配与结算条件、商户资金归属、退款与争议处理、备选 Provider 能力矩阵。
- 本次状态：依赖与决策点已登记；未连接 Provider、未签合同、未修改资金相关冻结语义。

## 3. D-3 KYB/KYC（W-P5-003）

- 架构方向：GCOS 内部合规域 + Provider-hosted KYC/KYB 混合模式。
- 需要补齐：责任矩阵、数据流、权限边界、外部依赖清单。
- 严格边界：不连接真实 Provider、不处理真实身份资料。
- 本次状态：沿用 Phase 5 `KYB-KYC-ARCHITECTURE.md`；内部合规域源码以 Phase 2/3 已有 KYB 模拟审核与持久化证据为准，本阶段无新增外部接入。

## 4. D-8 Commercial Pilot Exit（W-P5-008）

- 阶段门：S0–S5；Gate 未签核不得上线。
- 需要完善：Runbook、准入要求、暂停条件、回滚流程、退出标准。
- 严格边界：不执行真实资金试点。
- 本次状态：以 Phase 5 `COMMERCIAL-PILOT-EXIT-CRITERIA.md` 为依据登记为外部准备；未启动任何试点。

## 5. W-P5-010～013 依赖梳理与优先级

按任务要求，这四项只做依赖梳理、设计补齐和优先级安排，不改变未决商业语义：

| Work ID | 事项 | 依赖 | 本阶段处理 | 优先级 |
|---|---|---|---|---|
| W-P5-010 | F-35/F-36 与 M0 Manifest 治理 | 权威 Manifest 与历史冲突登记口径 | 依赖梳理：需要治理负责人给出唯一权威 Manifest 与 F35/F36 关闭证据；本阶段不改文档基线 | P0（治理） |
| W-P5-011 | SUB/USAGE 计费口径 | PRD §0.3 明确降级口径、订阅/计量边界 | 依赖梳理：先澄清是否纳入首发；未启用真实收费，未改 FeeLine 零费用冻结语义 | P0/P1 |
| W-P5-012 | Platform Reconciliation 生产角色与真实三方对账 | Provider settlement report、生产财务平台角色授权 | 依赖梳理：Phase 4 P0-B 隔离 PASS 不等于生产；需 Provider 对账文件 + 生产角色授权 + LTP | P0 |
| W-P5-013 | Webhook 验签、权威 retrieve、能力状态模型 | Provider 签名文档、密钥轮换、dispute 事件、能力清单 | 依赖梳理：源码明确无真实验签；待 D-2 + 合同 + Sandbox；本阶段无 Provider 接入 | P0 |

## 6. 禁止事项复核

- 未连接真实 Provider；未执行真实付款、退款或结算；未连接生产数据库；未部署生产环境；未修改生产配置。
- 未启用真实收费；未改变 FeeLine 零费用冻结语义；未虚构 Airwallex 能力。
- 所有外部项保持"调查方向/依赖/待确认"措辞，未写成已确定的商业事实。
