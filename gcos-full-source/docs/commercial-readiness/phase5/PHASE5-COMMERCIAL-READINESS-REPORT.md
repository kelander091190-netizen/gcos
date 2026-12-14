# PHASE5-COMMERCIAL-READINESS-REPORT

任务：`GCOS-PHASE5-COMMERCIAL-READINESS-AND-FOUNDER-DECISION-PACKAGE-001`  
性质：只读商业化准备度审查、架构分析与创始人决策包；不是代码开发任务。  
基线：PRD v2.2 FULL、Phase 1–4 最终报告、当前 PRD 追踪矩阵与剩余工作清单。  
正式交付目录：`docs/commercial-readiness/phase5/`。旧目录 `docs/phase5-commercial-readiness/` 保留为历史材料。

## 0. 最终状态

- `PHASE5_ANALYSIS: PASS_WITH_GAPS`
- `FOUNDER_DECISIONS: PENDING`
- `COMMERCIAL_READINESS: NOT_READY`
- `COMMERCIAL_RELEASE: NOT_READY`

`PASS_WITH_GAPS` 仅表示本任务要求的只读审查与决策材料已完成；外部合同、真实 Provider、真实资金、法律税务、运营 Gate 和创始人裁决均未完成，不得解释为商业发布就绪。

## 1. 实际完成的审查内容

1. D-1：首发商业 Corridor 十类字段、PRD §0.5 七字段、候选 corridor、Provider 支持范围。
2. D-2：Airwallex Platform Merchant API 候选方案、替代 Provider、账户结构、资金归属、费用、退款、争议、结算、对账与异常恢复。
3. D-3：企业 KYB、自然人 KYC、UBO、董事、法定代表人、授权代表、审核状态机、权限、审计、多租户与敏感资料。
4. D-4：平台与商户角色、身份根与 MFA 因子、强制 MFA、step-up、恢复码、会话失效与异常登录。
5. D-5：数据导出、账户关闭、删除、匿名化、法律保留，以及订单/财务/争议/合规记录保护。
6. D-6：API in-memory enqueue、Worker PostgreSQL OutboxSource、0031 DEFINER 边界、事务一致性、并发、fencing、重试、监控与迁移。
7. D-7：allowed/restricted/prohibited/review_required/未知/缺失/不可用策略，以及发布、展示、结账、履约、退款、策略变化场景。
8. D-8：从内部 Mock 到有限真实商业试点的阶段门、商户准入、买家链路、资金证明、运营 Runbook 与退出标准。
9. W2/W3：统一建站引擎依赖、模块边界、数据结构建议与开发顺序。
10. 统一剩余工作登记：以 Work ID 串联需求 ID、证据、依赖、授权、优先级与验收标准。

## 2. 关键发现

### 2.1 内部工程能力不等于商业能力

Phase 3/4 已证明 Mock E2E、隔离 PG16、浏览器 E2E、退款新数据链、Platform Reconciliation Scope、公开商品类别纵深防御与 Outbox 安全能力。但这些证据不是 Provider 沙箱契约测试、LTP、真实资金结算或 Commercial Pilot 证据。

### 2.2 商业硬 Gate 仍未解除

| Gate | 当前结论 |
|---|---|
| 首发 Corridor | 七字段未正式签核；新加坡商户 corridor 仅为推荐调查方向 |
| Provider/资金架构 | 无合同、无生产授权；Airwallex 仅候选，不得称“Platform Merchant API 已接入” |
| KYB/KYC | 内部模拟和 display-only 状态存在；真实 Provider onboarding 未接 |
| AUTH-004 | TOTP 能力存在，强制 MFA gate 未接线 |
| AUTH-008 | 数据导出/账户关闭/法律保留未实现，期限待法务 |
| API → PG Outbox | Worker PG 侧已验证，API enqueue 仍未接线 |
| restricted 政策 | 工程解释为“禁新发布、许存量结账”，PRD 未明文裁决 |
| Pilot Exit | 阶段标准已设计，当前 `NOT_STARTED` |

### 2.3 冻结原则全部保持

未修改 FeeLine 零费用语义、PAY-SM、PAY-EI、Ledger v1、Refund R2、Buyer Checkout、D-7 冻结语义；未建立 GCOS 钱包、商户余额或二清结构；未把 2% 商业目标写成已启用收费。

## 3. 创始人必须决定的事项

创始人需要集中裁决 D-1～D-8：

1. D-1：是否以新加坡商户 corridor + 新加坡/中国香港买家 corridor 为首选调查方向，并授权填写七字段草案。
2. D-2：是否采用“商户 Full Connected Account 为 MoR + Provider 批准费用分配进入 GCOS”的资金架构。
3. D-3：是否采用“GCOS 统一合规域 + Provider-hosted KYC/KYB”混合模式。
4. D-4：是否采用推荐 MFA 策略：平台高权限 + 商户 OWNER/ADMIN 强制 MFA，高风险操作 step-up，不默认共享因子。
5. D-5：是否批准账户生命周期状态机、导出/关闭/匿名化/legal hold 原则，并授权法务填写保留矩阵。
6. D-6：是否授权 API → PG Outbox 以 shadow → cutover → remove 迁移。
7. D-7：是否批准 restricted 推荐政策或替代政策；裁决前不改现有行为。
8. D-8：是否批准 S0–S5 Pilot Exit 阶段门和暂停/回滚条件。

## 4. 推荐决策及理由

| 决策 | 推荐 | 理由 |
|---|---|---|
| D-1 | 新加坡优先，香港备选，台湾不首发商户 corridor | SGD 单币种最简，公开准入方向较清晰；台湾 Full account 限制明显 |
| D-2 | 商户 Full CA + Provider 批准分账 | 符合“不托管、不钱包、不二清”硬边界 |
| D-3 | 混合合规域 | 避免 GCOS 复制敏感证件，同时保留内部审核与 Provider 状态分离 |
| D-4 | 推荐 MFA 策略 | 覆盖高权限账号风险，兼顾 onboarding 摩擦 |
| D-5 | 生命周期状态机 + 法务保留矩阵 | 防止账户关闭误删财务/争议/审计记录 |
| D-6 | shadow → cutover → remove | 保证业务事务与 outbox 写入一致，降低切换风险 |
| D-7 | 禁新发布 + 有条件存量 + 复审期限 + kill switch | 兼顾存量商户稳定与合规收口 |
| D-8 | S0–S5 阶段门 | 把 Mock、Sandbox、LTP、Pilot、正式发布清楚分层 |

## 5. 剩余 P0/P1 工作

- P0 外部阻断：首发 corridor、Provider 合同/能力、Webhook 验签/权威 retrieve、真实退款/资金冲回、真实拒付、真实 KYB/KYC、法律税务、真实邮件/短信。
- P0 内部缺口：AUTH-004 强制 MFA gate、AUTH-008 数据权利、API → PG Outbox enqueue、restricted 政策裁决后实施、OPS 真实依赖探针、生产财务平台角色配置。
- P0 待澄清：SUB/USAGE 与 PRD §0.3 降级口径、F35/F36、M0 Manifest 治理。
- P1：数据导出偏好、通知偏好退订、财务导出期间锁定、容量成本、灾备、事故管理、报表口径、i18n 交易链路、sitemap/robots。
- 建站：W2/W3 统一引擎路线保留，但本任务不开发。

## 6. 下一阶段建议执行顺序

1. 创始人一次性裁决 D-1～D-8。
2. 外部材料并行：Provider 合同/能力矩阵、Legal/Tax Gate、LTP Runbook、数据保留矩阵。
3. 内部授权后实施：API → PG Outbox、MFA gate、AUTH-008、restricted 政策变更。
4. Provider sandbox contract tests 与内部演练通过后，才进入单 corridor 有限 LTP。
5. LTP 与 Pilot Exit 全部 Gate 签核后，才评估正式商业发布。

## 7. 交付文件清单

1. `PHASE5-COMMERCIAL-READINESS-REPORT.md`
2. `FOUNDER-DECISION-PACKAGE.md`
3. `CORRIDOR-AND-PROVIDER-ANALYSIS.md`
4. `FUNDS-FLOW-AND-ACCOUNT-ARCHITECTURE.md`
5. `KYB-KYC-ARCHITECTURE.md`
6. `AUTH-AND-DATA-LIFECYCLE-DECISIONS.md`
7. `OUTBOX-PERSISTENCE-ARCHITECTURE.md`
8. `RESTRICTED-POLICY-DECISION.md`
9. `COMMERCIAL-PILOT-EXIT-CRITERIA.md`
10. `W2-W3-BUILDER-ARCHITECTURE.md`
11. `REMAINING-WORK-REGISTER.md`
12. `phase5-evidence-index.json`

### Work ID 映射

| Work ID | 对应决策/主题 | 主要交付文件 |
|---|---|---|
| W-P5-001 | D-1 首发 Corridor | `FOUNDER-DECISION-PACKAGE.md`、`CORRIDOR-AND-PROVIDER-ANALYSIS.md` |
| W-P5-002 | D-2 Provider 与资金架构 | `FOUNDER-DECISION-PACKAGE.md`、`CORRIDOR-AND-PROVIDER-ANALYSIS.md`、`FUNDS-FLOW-AND-ACCOUNT-ARCHITECTURE.md` |
| W-P5-003 | D-3 KYB/KYC | `KYB-KYC-ARCHITECTURE.md` |
| W-P5-004 | D-4 MFA | `AUTH-AND-DATA-LIFECYCLE-DECISIONS.md` |
| W-P5-005 | D-5 数据生命周期 | `AUTH-AND-DATA-LIFECYCLE-DECISIONS.md` |
| W-P5-006 | D-6 API → PG Outbox | `OUTBOX-PERSISTENCE-ARCHITECTURE.md` |
| W-P5-007 | D-7 restricted 政策 | `RESTRICTED-POLICY-DECISION.md` |
| W-P5-008 | D-8 Pilot Exit | `COMMERCIAL-PILOT-EXIT-CRITERIA.md` |
| W-P5-009 | W2/W3 统一建站引擎 | `W2-W3-BUILDER-ARCHITECTURE.md` |
| W-P5-010 | F35/F36 与 M0 治理 | `REMAINING-WORK-REGISTER.md` |
| W-P5-011 | SUB/USAGE 口径 | `REMAINING-WORK-REGISTER.md` |
| W-P5-012 | Platform Reconciliation 生产角色与真实三方对账 | `REMAINING-WORK-REGISTER.md` |
| W-P5-013 | Webhook 验签、权威 retrieve、能力状态模型 | `REMAINING-WORK-REGISTER.md` |

## 8. 自检结果

- 所有交付文件存在且内容非空：PASS。
- Decision ID D-1～D-8 与 Work ID W-P5-001～W-P5-011 跨文件一致：PASS。
- JSON 证据索引格式校验：见 `phase5-evidence-index.json` 的 `self_check`。
- Mock/真实能力未混淆：PASS。
- 2% 费率仅作为商业目标：PASS。
- GCOS 未被描述为资金托管方或钱包：PASS。
- 业务源码、测试代码、Migration、数据库、生产、真实 Provider 未操作：PASS。

## 9. 未完成事项及原因

- 真实 Provider 合同与能力：需商业/法务/Provider 书面确认。
- 真实 KYB/KYC：需合同、数据保护评估与 Provider onboarding 能力。
- LTP/Commercial Pilot：需外部 Gate、真实买家、真实资金与运营准备。
- MFA/AUTH-008/Outbox/restricted 实施：需创始人决策或单独授权。
- W2/W3 开发：本任务明确不实施，路线仅登记。

本任务完成后停止，不自行启动下一阶段代码实施。
