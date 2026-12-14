# REMAINING-WORK-REGISTER

任务：`GCOS-PHASE5-COMMERCIAL-READINESS-AND-FOUNDER-DECISION-PACKAGE-001`  
性质：统一剩余工作登记册；只登记未完成工作，不重复登记 Phase 1–4 已完成并通过验收的事项。  
口径：Work ID 为本 Phase 5 统一编号；Requirement ID 沿用 PRD 原始 ID。

## 0. 优先级说明

- P0：商业硬 Gate 或核心资金/安全/合规阻断。
- P1：重要运营、隐私、报表、本地化或扩展能力。
- P2：可延后但需登记的改进。

## 1. 统一登记

| Work ID | 需求 ID | 工作名称 | 当前状态 | 现有证据 | 缺失证据 | 优先级 | 业务影响 | 安全风险 | 资金风险 | 技术依赖 | 外部依赖 | 前置条件 | 推荐阶段 | 验收标准 | 创始人决策 | 额外授权 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| W-P5-001 | GEO-001/003/004/005, PMF corridor | 首发 Corridor 七字段与 Market Launch Record | 待决策/外部确认 | PRD §0.5、Phase 4 报告、公开 Provider 资料 | 正式主体、合同、国家/币种/支付方式清单、Legal/Tax 意见 | P0 | 决定可上线市场与可签商户 | 错误准入与消费者规则 | 错误资金路径 | corridor policy、capability gate | Provider/法务/税务 | D-1 裁决 | 外部 Gate 后 | 七字段签核且无批准组合不结账 | 是 | 是 |
| W-P5-002 | PMF-001～006, PAY-003/013 | Provider 与资金架构落地 | 待决策/未授权 | 资金流设计、Airwallex 候选分析、Phase 4 Mock 证据 | Provider 合同、账户类型、split/refund/dispute/payout/settlement 能力证明 | P0 | 决定真实收费与结算可行性 | 错误账户模型、能力冒充 | 二清/资金归属错误/负余额责任 | Provider adapter、capability registry、webhook 验签、权威 retrieve | Provider 合同/法律 | D-2 裁决 + 合同 | Sandbox → LTP | 资金归属证明、三方对账、无内部余额 | 是 | 是 |
| W-P5-003 | ONB-001～005, GEO-003, SEC-004/005/006 | KYB/KYC 统一合规域 | 设计完成/未实施 | Phase 4 P0-E、KYB-KYC 架构文档 | Provider onboarding 字段、RFI/webhook、敏感资料合规评估 | P0 | 决定真实商户准入 | 证件过度复制、状态混同、越权访问 | KYB 失败导致资金冻结 | 实体/关系/case/decision/status 模型 | Provider/法务/隐私 | D-3 裁决 | 授权后实施 | 角色负向测试、状态机测试、Provider status 不授权测试 | 是 | 是 |
| W-P5-004 | AUTH-004 | 强制 MFA gate 与 step-up | 待决策/未实施 | TOTP/恢复码能力、Phase 1 报告、Phase 4 P0-E | 策略签核、角色映射、恢复审批流程 | P0 | 高权限后台合规 | 恢复流程过松、权限提升 | 无直接资金风险 | MFA gate、session、审计 | 无 | D-4 裁决 | 授权后实施 | 平台高权限与商户 OWNER/ADMIN 强制；高风险 step-up | 是 | 是 |
| W-P5-005 | AUTH-008, SEC-006, TEN-007 | 数据导出/账户关闭/匿名化/legal hold | 待决策/未实现 | Phase 4 P0-E、数据生命周期设计 | 法务保留矩阵、导出审批、关闭前检查、legal hold 流程 | P1 | 隐私承诺与商户信任 | 硬删除破坏证据、跨租户导出 | 财务/争议记录丢失 | tenant scope、短效导出、匿名化映射 | 法务/corridor 规则 | D-5 裁决 + 法务矩阵 | 授权后实施 | 订单/财务/争议/审计不误删；导出限定 tenant | 是 | 是 |
| W-P5-006 | NOT-002, OPS reliability | API → PG Outbox enqueue | 待授权/部分实现 | Phase 3 跨进程 PG16、Phase 4 P0-D 21/21 | API 同事务 INSERT、shadow 差异、cutover/rollback 证据 | P0 | 运营可靠性 | 双写重复、全队列 SELECT 残余风险 | 无直接资金风险 | OutboxEnqueuePort、feature flag、Worker DEFINER | 无 | D-6 授权 | shadow → cutover → remove | 事务回滚、fencing、dead-letter、重启恢复均 PASS | 是 | 是 |
| W-P5-007 | ONB-004, CAT public policy | restricted 商品正式政策 | 待决策/现行解释保持 | Phase 2/3/4 ONB-004 与 P0-C 证据 | 复审期限、订单级风险规则、kill switch 范围 | P0 | 存量商品收入与合规收口 | 策略变化误拦已支付订单 | 退款/争议处理复杂化 | policy version、订单快照、运营入口 | corridor 法务规则 | D-7 裁决 | 授权后实施 | 禁新发布、存量有条件、fail-closed、已支付订单不受害 | 是 | 是 |
| W-P5-008 | 附录 M, LTP/Pilot | Commercial Pilot Exit | 未开始 | S0 内部证据、阶段门设计 | Provider sandbox、LTP、Gate 签核、Runbook 演练、指标阈值 | P0 | 决定可否真实试点 | 事故响应不足 | 资金/争议不可控 | pilot flags、监控、kill switch | Provider/法务/财务/运营 | D-8 裁决 + 外部 Gate | S0–S5 | LTP 通过、三方对账无差异、全部 Gate 签字 | 是 | 是 |
| W-P5-009 | W2/W3 builder | W2/W3 统一建站引擎 | 路线确定/未开发 | 历史路线、W2-W3 架构文档 | Page Schema/Block/Renderer/Publish 实现与联调证据 | P1 | 可视化建站和模板市场 | 双引擎分叉、数据绑定越权 | 无直接资金风险 | 共享 schema、renderer、release pipeline | 无 | 路线已定；实施另授权 | W3 后 W2 | W2 页面可进 W3，W3 模板可供 W2 使用 | 否 | 是 |
| W-P5-010 | F-35/F-36, M0 | F35/F36 与 M0 Manifest 治理 | 待澄清/未授权 | 历史审计登记、治理缺口记录 | 权威 Manifest、F35/F36 关闭证据、Registry 口径 | P0 | 影响权威基线可信度 | 错误基线导致误验收 | 间接影响资金证据 | 文档控制、migration registry | 创始人/治理负责人 | 口径澄清 | 治理任务 | 权威源唯一且历史冲突登记完整 | 是 | 是 |
| W-P5-011 | SUB-001～004, USAGE-001～003 | SUB/USAGE 与 PRD §0.3 口径 | 待澄清/未实现 | 剩余工作清单现状 E | 降级口径、订阅/计量边界、是否纳入首发 | P0/P1 | 影响 SaaS 商业模式 | 权限与账单错误 | 收费口径错误 | 新建订阅/计量域 | 创始人/法务 | 口径澄清 | 新建域任务 | PRD §0.3 明确后再排期 | 是 | 是 |
| W-P5-012 | FIN-003/006 | Platform Reconciliation 生产角色与真实三方对账 | 隔离 PASS/生产未授权 | Phase 4 P0-B 14 steps PASS | 生产财务平台角色、Provider settlement report、三方对账结果 | P0 | 商业结算可信度 | 权限过宽 | 差异未解释导致错误结算 | reconciliation adapter、平台 reader role | Provider/财务 | 生产授权 + 合同 | LTP/Pilot 阶段 | 平台/租户边界 fail-closed，三方对账无未解释差异 | 是 | 是 |
| W-P5-013 | PAY-006/009/013, SEC-002/004 | Webhook 验签、权威 retrieve、能力状态模型 | 外部阻断 | Provider 合同未闭合、源码明确无真实验签 | Provider 签名文档、密钥轮换、dispute 事件、能力清单 | P0 | 真实支付与争议处理 | 伪造事件、错误能力授权 | 错误履约/退款/拒付 | webhook verifier、retrieve、capability registry | Provider 合同 | D-2 + 合同 | Sandbox 后 | 验签、重放、乱序、权威 retrieve 全 PASS | 是 | 是 |

## 2. 已关闭但仍需外部证据的事项

以下事项内部缺口已关闭，不重复登记为新工作；外部真实能力仍未验证：

- Refund 新数据 E2E：MOCK_ONLY PASS；真实退款资金冲回待 Provider。
- Platform Reconciliation Scope：隔离 PG16 PASS；生产角色与真实三方对账待授权。
- 公开商品类别纵深防御：单测/PG16/HTTP/浏览器 PASS；restricted 正式政策待 D-7。
- Outbox 安全专项：21/21 PASS；API enqueue 接线另列 W-P5-006。
- AUTH/ONB 调查：设计完成；MFA/AUTH-008 实施另列 W-P5-004/005。

## 3. 不重复登记原则

Phase 1–4 已完成并通过验收的工作不再登记为剩余任务，包括：ONB-004 双闸门与 P0-C 纵深防御、Phase 4 P0-A/B/D 内部验证、Phase 3 跨进程 Outbox Worker、Phase 4 typecheck/lint/build 与全量测试。外部依赖未闭合时，只登记外部 Gate，不重复内部实现。
