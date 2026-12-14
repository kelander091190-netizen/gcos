# FOUNDER-DECISION-PACKAGE

任务：`GCOS-PHASE5-COMMERCIAL-READINESS-AND-FOUNDER-DECISION-PACKAGE-001`  
性质：创始人决策包；所有推荐均为待裁决建议，不是已批准商业决策。  
状态：`FOUNDER_DECISIONS: PENDING`

## 0. 集中决策清单

| Decision ID | 决策标题 | Work ID | 推荐结论 | 外部依赖 | 是否需额外授权 |
|---|---|---|---|---|---|
| D-1 | 首发商业 Corridor | W-P5-001 | 新加坡商户 corridor 首选调查方向；香港备选；台湾不作首发商户 corridor | Legal/Tax/Provider 合同 | 是 |
| D-2 | Provider 与资金架构 | W-P5-002 | 商户 Full Connected Account 为 MoR；GCOS 仅收 Provider 批准费用 | Provider 合同/KYB/费用/法律 | 是 |
| D-3 | KYB/KYC 统一合规架构 | W-P5-003 | GCOS 统一合规域 + Provider-hosted KYC/KYB 混合模式 | Provider onboarding/数据保护 | 是 |
| D-4 | AUTH-004 MFA | W-P5-004 | 平台高权限和商户 OWNER/ADMIN 强制 MFA；高风险 step-up；不默认共享因子 | 无 | 是 |
| D-5 | AUTH-008 数据生命周期 | W-P5-005 | 生命周期状态机 + 法务保留矩阵；订单/财务/争议/审计不得误删 | 法务/corridor 保留规则 | 是 |
| D-6 | API → PostgreSQL Outbox | W-P5-006 | 同事务 INSERT + DEFINER Worker；shadow → cutover → remove | 无 | 是 |
| D-7 | restricted 商品政策 | W-P5-007 | 禁新发布 + 有条件存量 + 复审截止日 + kill switch | 无 | 是 |
| D-8 | Commercial Pilot Exit | W-P5-008 | S0–S5 阶段门，Gate 未签核不得上线 | Provider/法律/财务/运营 | 是 |

## D-1 首发商业 Corridor

- **Decision ID**：D-1
- **决策标题**：首发商业 Corridor 七字段与候选方向
- **当前事实**：PRD §0.5 要求七字段先决；§30.3 将新加坡、中国香港、中国台湾列为优先评估候选。工作区无可批准的完整七字段。
- **现有实现**：Quote/Checkout 已具备 corridor/capability fail-closed 语义；无真实 Live corridor 授权。
- **PRD 原始要求**：GCOS contracting entity、Provider contracting entity/product、Merchant corridor、Buyer corridor、Product vertical、Currencies、Fee model 必须明确；无批准组合不得结账。
- **推荐方案**：新加坡商户 corridor + 新加坡/中国香港买家 corridor + 数字商品 + SGD 单币种，作为首选调查方向。
- **替代方案**：中国香港商户 corridor；或先只做中国台湾买家支付方式评估而商户侧不首发。
- **推荐理由**：SGD 单币种和新加坡 Full account 公开方向最简；台湾商户侧 Full account 限制明显。
- **安全与商业风险**：错误 corridor 会导致支付失败、税务/合规错误、错误资金归属；IP 不能单独判定法律居住地。
- **代码影响**：启用 corridor policy、capability gate、币种/支付方式校验；不修改冻结 Checkout 语义。
- **数据库影响**：新增版本化 Market Launch Record、corridor policy 与 evidence reference；不改历史订单。
- **运营影响**：需商户准入清单、客服退款话术、价格披露模板。
- **商业影响**：决定可签商户、买家覆盖、费用可行性和上线速度。
- **法律或外部合同依赖**：Provider 合同、Legal/Tax Gate、消费者保护与发票规则。
- **创始人需要决定的问题**：是否批准新加坡为首选调查方向，香港为备选；是否授权法务/商务索取七字段证据。
- **决策后允许实施的范围**：仅形成 Market Launch Record 草案、材料索取清单和能力差距表；不得直接启用 Live corridor。

## D-2 Provider 与资金架构

- **Decision ID**：D-2
- **决策标题**：Provider 候选与资金账户架构
- **当前事实**：Airwallex 仅候选；公开能力为 Payments for Platforms / Connected Accounts / Payment Intents / FundsSplit / Transfers / Payouts 组合，不是单一“Platform Merchant API”。无合同与生产授权。
- **现有实现**：GCOS Ledger 为 observation-only；无真实分账、payout、sub-account 或资金划转；FeeLine 零费用冻结。
- **PRD 原始要求**：GCOS 不做钱包、不托管商户资金、不持有商户可提现余额、不做二清；PMF-003 禁止普通 Merchant Account 先收全款后内部代付。
- **推荐方案**：商户作为 MoR，使用 Full Connected Account 承接买家付款；GCOS 平台费通过 Provider 批准的费用分配机制进入 GCOS 合同主体。
- **替代方案**：Stripe Connect、Adyen for Platforms、Checkout.com Platforms；或暂缓平台收费，仅做费用 disabled 的有限试点。
- **推荐理由**：商户本金始终归商户账户持有人，最符合冻结原则与跨境平台模式。
- **安全与商业风险**：错误账户模型会造成资金归属错误、二清、退款/负余额责任不清、伪装能力。
- **代码影响**：新增 Provider adapter、capability registry、账户引用、webhook 验签、权威 retrieve、费用分配映射、对账证据读取。
- **数据库影响**：版本化账户类型、资金流 evidence、费率/分账规则、Provider fee/refund/dispute/settlement 证据；默认 disabled。
- **运营影响**：需资金异常、退款、争议、reserve、negative balance 和 payout SOP。
- **商业影响**：决定平台费可否收取、资金证明可信度、商户信任与试点范围。
- **法律或外部合同依赖**：平台协议、Connected Account 类型、FundsSplit/Charge、refund/chargeback/reserve、payout/settlement report、DPA。
- **创始人需要决定的问题**：是否批准推荐账户结构；是否授权商务/法务索取 Provider 合同和能力清单。
- **决策后允许实施的范围**：字段映射、合同差距表和沙箱测试计划；未签合同前不得启用真实分账、payout 或收费。

## D-3 KYB/KYC 统一合规架构

- **Decision ID**：D-3
- **决策标题**：统一身份合规域与 Provider 状态分离
- **当前事实**：Phase 4 P0-E 已确认内部 KYB/KYC case、关系、审核、申诉和访问审计能力；未接真实 Provider，不处理真实证件。
- **现有实现**：`identity.service.ts`、`OnboardingService`、双闸门与 display-only provider 状态；内部模拟不等于真实审核。
- **PRD 原始要求**：覆盖企业 KYB、自然人 KYC、UBO、董事、法定代表人、授权代表、身份资料、审核状态、补件、拒绝、申诉、风险升级、冻结恢复、审计与多租户隔离。
- **推荐方案**：GCOS 统一合规域 + Provider-hosted KYC/KYB 混合模式；GCOS 保存 reference、摘要、状态和审计，不复制敏感原件。
- **替代方案**：完全 Provider-hosted；或完全 GCOS 自建审核。前者内部可控弱，后者敏感数据与合规成本高。
- **推荐理由**：兼顾 GCOS 内部审核、Provider 权威状态和数据最小化。
- **安全与商业风险**：状态混同、证件过度复制、申诉审核人未分离、Provider RFI 丢失、跨租户访问。
- **代码影响**：统一实体、关系、case、decision、provider status 映射、权限与审计。
- **数据库影响**：新增/完善 `merchant_entity`、`identity_subject`、`natural_person`、`person_relationship`、`kyb_submission`、`kyc_case`、`review_decision`、`provider_onboarding_status`、`access_audit`。
- **运营影响**：需审核人分离、补件 SLA、拒绝申诉、重新验证和冻结恢复流程。
- **商业影响**：决定真实商户准入速度与 Provider onboarding 通过率。
- **法律或外部合同依赖**：Provider onboarding 文档、数据跨境与隐私协议、corridor 特定要求。
- **创始人需要决定的问题**：是否批准混合模式和敏感资料最小化原则。
- **决策后允许实施的范围**：模型、状态机、权限矩阵与字段映射设计；未经授权不接真实 KYC/KYB。

## D-4 AUTH-004 MFA

- **Decision ID**：D-4
- **决策标题**：AUTH-004 强制 MFA 角色与 step-up 策略
- **当前事实**：TOTP、AES-256-GCM 种子加密、恢复码和 MFA 验证能力存在；平台强制 gate 未接线。
- **现有实现**：`account-security.service.ts` 提供 MFA 能力；平台/商户共享 `app_user` 身份根，但因子不必共享。
- **PRD 原始要求**：平台高权限必须 MFA；高风险操作需保护；账户恢复和因子重置需安全。
- **推荐方案**：平台 OWNER/ADMIN、FINANCE、POLICY_APPROVER 强制；商户 OWNER/ADMIN 强制；SUPPORT/VIEWER 不强制但高风险操作 step-up；不默认共享因子。
- **替代方案**：最小策略仅平台高权限强制；严格策略所有角色强制且恢复双人审批。
- **推荐理由**：覆盖高权限账号风险，控制支持成本与 onboarding 摩擦。
- **安全与商业风险**：恢复流程过松会抵消 MFA；过度强制会增加商户流失。
- **代码影响**：MFA gate、step-up、因子绑定/重置、异常登录、会话撤销、审计。
- **数据库影响**：MFA enrollment、恢复码摘要、step-up challenge、审计事件；禁止明文因子。
- **运营影响**：需设备丢失找回、人工审批、客服脚本。
- **商业影响**：影响商户后台体验和平台内控可信度。
- **法律或外部合同依赖**：无直接外部合同依赖。
- **创始人需要决定的问题**：是否批准推荐 MFA 矩阵和 step-up 操作清单。
- **决策后允许实施的范围**：授权后实现 gate 与恢复流程；本任务未启用强制 MFA。

## D-5 AUTH-008 数据生命周期

- **Decision ID**：D-5
- **决策标题**：账户数据导出、关闭、删除、匿名化与法律保留
- **当前事实**：`requestIdentityExport()` 为 NOT_SUPPORTED 语义；无完整账户关闭；主状态 E NOT_IMPLEMENTED。
- **现有实现**：身份对象级删除存在，但订单、财务、争议、审计记录不可因账户关闭被错误删除。
- **PRD 原始要求**：数据访问/导出、账户关闭、法定保留项不得一键抹除；商户关闭前检查未结项。
- **推荐方案**：生命周期 `ACTIVE → EXPORT_REQUESTED → CLOSURE_REQUESTED → VERIFIED → GRACE → CLOSED/RETAINED → PURGED_ELIGIBLE`；保留期限由法务按 corridor 填写。
- **替代方案**：仅导出不关闭；或允许关闭但所有业务记录硬保留。前者不完整，后者隐私响应不足。
- **推荐理由**：同时保护数据主体权利和财务/争议/审计证据。
- **安全与商业风险**：匿名化残留可重识别；硬删除破坏审计与争议证据；错误期限违法。
- **代码影响**：导出任务、关闭前检查、匿名化、legal hold、短效下载、审计。
- **数据库影响**：生命周期状态、导出请求、保留标记、匿名化映射、legal hold；tenant_id 边界强制。
- **运营影响**：需法务审核队列、导出审批、关闭后售后策略。
- **商业影响**：影响隐私承诺、商户信任和合规审计。
- **法律或外部合同依赖**：各 corridor 法定保留规则、Provider 数据保留、隐私政策。
- **创始人需要决定的问题**：是否批准生命周期状态机和授权法务填写保留矩阵。
- **决策后允许实施的范围**：授权后实现导出/关闭/匿名化/legal hold；不得假设法定保留期限。

## D-6 API → PostgreSQL Outbox

- **Decision ID**：D-6
- **决策标题**：API enqueue 从 in-memory 迁移至 PostgreSQL 持久化 Outbox
- **当前事实**：API enqueue 仍 in-memory；Worker PG OutboxSource 已验证；0031 具备表、索引、约束和 DEFINER 函数。
- **现有实现**：Phase 3 跨进程 claim/fencing/dead-letter/去重/重启恢复 PASS；Phase 4 P0-D 安全专项 21/21 PASS。
- **PRD 原始要求**：业务数据库事务与 Outbox 事件写入必须一致；进程崩溃后事件不可丢失。
- **推荐方案**：API 同事务 INSERT `ops_outbox_entry`；Worker 通过 `gcos_ops_outbox_claim` / `gcos_ops_outbox_mark` 处理；shadow → cutover → remove。
- **替代方案**：保持 in-memory 并仅 Worker PG 化；或引入独立消息系统。前者不可靠，后者超出当前边界。
- **推荐理由**：不新增基础设施即可保证事务一致性与重启恢复。
- **安全与商业风险**：同步 port 改 async 影响调用链；双写重复投递；`gcos_app` SELECT 可见全队列表。
- **代码影响**：`OutboxEnqueuePort` 事务内 adapter、feature flag、shadow 对比、错误归一化。
- **数据库影响**：不改 0031 冻结语义；如需 scope 读函数或索引，另行授权与隔离 PG16 验证。
- **运营影响**：dead-letter SOP、告警、值班与回滚流程。
- **商业影响**：提升运营可靠性，不解锁真实支付。
- **法律或外部合同依赖**：无。
- **创始人需要决定的问题**：是否授权 shadow → cutover → remove 接线。
- **决策后允许实施的范围**：仅获授权后修改 API enqueue；本任务不改代码、不执行 Migration。

## D-7 restricted 商品政策

- **Decision ID**：D-7
- **决策标题**：restricted 商品存量与新发布政策
- **当前事实**：PRD 明文列出 allowed/restricted/review_required/prohibited 与禁类禁发布/结账，但未定义 restricted 存量交易具体行为。
- **现有实现**：禁新发布；存量 restricted 展示与结账；异常类别 fail-closed；P0-C 公开查询 JOIN 策略表。
- **PRD 原始要求**：不得把工程解释写成 PRD 明文；不得自行改变 Phase 2–4 已冻结语义。
- **推荐方案**：禁止新发布 + 有条件允许存量 + 复审截止日 + kill switch；必要时订单级风险拦截。
- **替代方案**：立即全量禁止存量；或保持现状无期限。前者业务冲击大，后者合规风险持续。
- **推荐理由**：兼顾存量商户交易稳定与合规收口。
- **安全与商业风险**：错误拦截破坏已支付订单履约；过宽存量带来消费者与合规风险。
- **代码影响**：政策版本、复审期限、订单级拦截、kill switch；裁决前不改现有行为。
- **数据库影响**：政策版本、存量豁免、复审状态、拦截证据；不改历史订单。
- **运营影响**：商户通知、整改期、客服与申诉流程。
- **商业影响**：影响存量商品收入与平台风险暴露。
- **法律或外部合同依赖**：corridor 特定消费者保护和禁售规则需法务确认。
- **创始人需要决定的问题**：是否批准推荐政策、整改期限和 kill switch 条件。
- **决策后允许实施的范围**：裁决后另立实施任务；本任务只记录建议。

## D-8 Commercial Pilot Exit

- **Decision ID**：D-8
- **决策标题**：有限商业试点准入与退出标准
- **当前事实**：S0 内部 Mock/PG16/E2E 证据存在；Provider Sandbox、LTP、Pilot、Exit Review 均未开始。
- **现有实现**：退款、对账、商品闸门、Outbox 有内部证据；不能等同真实商业试点。
- **PRD 原始要求**：附录 M 要求真实交易、资金证明、对账、退款、争议、运营与退出 Gate。
- **推荐方案**：S0 内部 Mock → S1 Provider Sandbox Contract Tests → S2 内部演练 → S3 Limited Live LTP → S4 Controlled Commercial Pilot → S5 Exit Review。
- **替代方案**：直接进入 LTP 或跳过 Pilot；均不满足质量、资金和运营 Gate。
- **推荐理由**：把 Mock、Sandbox、真实试点和正式发布分层，任何 Gate 未签核不得上线。
- **安全与商业风险**：资金归属不明、争议无法处理、告警假阳性、对账差异未解释。
- **代码影响**：Pilot feature flags、capability gate、kill switch、监控指标；本任务不实施。
- **数据库影响**：Pilot  cohort、Gate 证据、事故与回滚记录；不改历史账本。
- **运营影响**：值班表、Runbook、客服、财务、风控、法务签核。
- **商业影响**：决定何时可小规模真实交易和是否扩大 corridor。
- **法律或外部合同依赖**：Provider 合同、资金归属证明、消费者保护、税务、数据跨境。
- **创始人需要决定的问题**：是否批准 S0–S5 阶段门和暂停/回滚条件。
- **决策后允许实施的范围**：仅准备 Runbook 和 Gate 材料；不得执行真实资金或生产部署。
