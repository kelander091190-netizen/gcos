# GCOS-PHASE5-FOUNDER-DECISION-PACKAGE-001

任务：`GCOS-PHASE5-COMMERCIAL-READINESS-AND-FOUNDER-DECISION-PACKAGE-001`  
基线：PRD v2.2 FULL、Phase 1–4 最终报告、`GCOS-PRD-CURRENT-TRACEABILITY-MATRIX-001`、`GCOS-REMAINING-WORK-AND-DEPENDENCY-REGISTER-001`  
性质：创始人决策包；**所有决策项均为待裁决，不是已批准事项**  
商业状态：`COMMERCIAL RELEASE: NOT READY`  
外部资料检索日期：2026-12-06；公开资料不构成法律、税务或投资意见，合同/监管事实以正式文件为准

## 0. 决策项总览

| Decision ID | 决策主题 | 当前状态 | 是否需外部确认 | 是否阻断商业上线 |
|---|---|---|---|---|
| D-1 | 首发 Corridor 七字段 | 待创始人裁决 + 外部确认 | 是 | 是 |
| D-2 | Provider 与资金架构 | 待创始人裁决 + Provider 合同/法律确认 | 是 | 是 |
| D-3 | KYB/KYC 统一合规架构 | 待创始人裁决 + Provider/法务确认 | 是 | 是 |
| D-4 | AUTH-004 MFA 策略 | 待创始人裁决 | 否（内部策略） | 是（高权限后台） |
| D-5 | AUTH-008 数据权利与账户生命周期 | 待创始人裁决 + 法务确认 | 是 | 是（隐私/数据权利） |
| D-6 | API → PostgreSQL Outbox 接线 | 待授权 | 否 | 否（但影响运营可靠性） |
| D-7 | restricted 商品政策 | 待创始人裁决 | 否（PRD未定义具体行为） | 是（合规/消费者风险） |
| D-8 | Commercial Pilot Exit 标准 | 待创始人裁决 + Provider/法律/运营确认 | 是 | 是 |

---

## D-1 首发 Corridor

### 当前事实和证据

- PRD v2.2 §0.5 明确规定七个决策字段，未填时 Live 一律 fail-closed；见 `docs/prd-audit/PRD_V22_SOURCE.md:101-111`。
- PRD §30.3 建议亚洲首发候选为新加坡、中国香港、中国台湾，但每个市场必须通过 Legal + Provider + Tax Gate 后才 live；见 `PRD_V22_SOURCE.md:3962`。
- 公开资料显示 Airwallex 官方对应能力为 Payments for Platforms / Connected Accounts / Payment Intents / FundsSplit / Payouts，不存在可据品牌名推定的单一“Platform Merchant API”能力；普通 Merchant API 不等于平台商户合同。
- 公开资料显示新加坡签约实体持 MAS Major Payment Institution 牌照且包含 Merchant Acquisition；中国香港由 Airwallex (Hong Kong) Ltd 承载 MSO 结构，储值/预付卡另涉 UniCard SVF；中国台湾无 Airwallex 本地 Full account 收单层级，仅 Ledger，商户不能作为 Full account Merchant of Record 收终端客户款。

### PRD 原始要求

- §0.5：GCOS contracting entity、Provider contracting entity / product、Merchant corridor、Buyer corridor、Product vertical、Currencies、Fee model 七字段必须逐项决策。
- §0.4：LTP 只对已批准 corridor 有效；任一字段变化须建立新 corridor review。
- GEO-001/003/004/005：新市场 default closed，未知国家不得通过全局规则开放。

### 当前实现状态

- 系统仍为 `PROVIDER_MODE=mock`；真实 Provider capability 为 UNKNOWN / DISABLED。
- PRD 追踪矩阵中 GEO-001/003/004/005 仍为 E NOT_IMPLEMENTED，首发 corridor 未形成 Market Launch Record。

### PRD 七字段逐项填写

| 字段 | 当前可填内容 | 状态 |
|---|---|---|
| GCOS contracting entity | 待创始人/法务提供完整法律名称、注册地、注册编号、签字授权 | **待外部确认**；不得签支付/商户资金协议或开 Live |
| Provider contracting entity / product | 候选：Airwallex (Singapore) Pte. Ltd. 或 Airwallex (Hong Kong) Ltd；产品候选为 Payments for Platforms + Connected Accounts + Payment Intents + FundsSplit + Payouts | **待合同确认**；不得用品牌名或 API Key 推定 |
| Merchant corridor | 首选候选：新加坡注册商户（Full account 市场）；备选：中国香港注册商户；中国台湾商户仅 Ledger，不建议首发 | **待确认** |
| Buyer corridor | 首选候选：新加坡、中国香港；中国台湾消费者支付方式可评估 JKOPay，但需 Provider 书面确认 | **待确认** |
| Product vertical | 建议首发仅数字商品，数字委托服务保留但 Live disabled | **待创始人裁决** |
| Currencies | 建议单一组合：pricing/transaction/settlement 均为 SGD；display_currency 可显示 SGD/USD 参考价但不得改变扣款币种 | **四字段待 Provider 确认** |
| Fee model | 当前 all disabled；买家费、商户抽成、SaaS/资源费均未启用；2% 目标仅为商业设想，不得描述为已启用 | **待合同/法务/Provider 确认** |

### 推荐选项

**首选候选 corridor（待确认）**：新加坡商户 corridor + 新加坡/中国香港买家 corridor + 数字商品 + SGD 单币种扣款与结算；GCOS 与 Provider 签约实体由创始人/法务确定，Provider 产品按 Airwallex Payments for Platforms 组合评估。

### 可替代选项

1. 中国香港商户 corridor + 中国香港买家 corridor，需确认 MSO/SVF 产品边界及资金保障结构。
2. 新加坡商户 corridor + 中国台湾买家 JKOPay 收单，需 Provider 书面确认支付方式与资质，不作为商户本地收单。
3. 中国台湾商户 corridor：不建议首发，因 Full account 不可得且 Ledger 下资金归平台，与“商户资金归属”目标冲突。

### 推荐理由

新加坡在公开资料中具备 Full account、MAS MPI 明示 Merchant Acquisition、客户资金隔离信托结构，且 PRD 将其列为优先评估候选；单一垂直和单一币种可最大限度降低首发 FX、税务和争议复杂度。

### 风险及代价

- 若 GCOS 签约实体不在 Airwallex SG 可接受范围，首选组合不可执行。
- SGD 单币种限制中国香港/中国台湾买家体验，可能需要参考价展示但不得误导实际扣款。
- 首发范围过窄会限制首批商户数量，但能降低合规与对账失败风险。

### 对代码、数据库、运营和商业的影响

- 代码：需新增 corridor allowlist / capability registry，未批准组合 fail-closed。
- 数据库：需 MarketLaunchRecord、CountryPolicy、ProviderCapability 版本化记录。
- 运营：需建立商户 allowlist、限额、kill switch、Provider escalation 联系人。
- 商业：决定首发商户招募地区、买家支付方式披露与合同费率谈判范围。

### 是否涉及外部合同或法律确认

是。七字段均涉及不同程度的法律、税务、Provider 合同与能力确认。

### 创始人需要决定的明确问题

是否批准以“新加坡商户优先、中国香港备选、中国台湾仅限消费者收单评估”作为首发 corridor 调查方向，并授权法务/商务向 Airwallex 获取正式合同与书面能力清单？

### 决策后可执行的任务边界

仅限形成 Market Launch Record 草案、向 Provider 索取合同/能力矩阵、准备 Legal/Tax Gate 材料；不得据此启用 Live capability、接真实 Provider 或发起真实资金。

---

## D-2 Provider 与资金架构

### 当前事实和证据

- PRD 附录 F.1：GCOS 必须保持 A（Mock）与 B（获批 Provider）双路径；PMF-001～006 明确 API Key 不等于合同、不得自建商户钱包、不得把 Provider 余额标为可提现。
- PRD F.3：M1/M2/M3 资金流均为 OPEN / DISABLED，必须由合同和产品文档决定；禁止“普通自有 Merchant Account 先收全部本金再代付”。
- 公开资料：Airwallex 官方能力为三层结构（Airwallex → 平台 → Connected Accounts），`x-on-behalf-of` 代操作，FundsSplit 分账，CA Transfer/Charge 内部账本移动，Payout 从关联账户钱包直接出款；资金归属由 Ledger/Withdrawal/Full 账户层级决定。
- 替代 Provider 公开能力：Stripe Connect 支持 Connect 子账户、split、payout、嵌入式 onboarding；Adyen for Platforms 支持 KYC/KYB、split、reserve、global payout；Checkout.com Platforms 支持平台子实体 onboarding、split 和 payout，但报价与地区覆盖需商务确认。

### PRD 原始要求

- PMF-003：不得用 GCOS 普通商户账户收取第三方商户全部本金后自行转账/代付。
- PMF-004：Provider 余额仅作外部事实展示，GCOS 内部 ledger 是审计性子账，不得形成可支配商户余额。
- F.2/F.5：商户 KYB、退款、拒付、reserve、负余额、结算责任必须可重建。

### 当前实现状态

- 代码仅有 Mock Provider 和冻结 PAY-SM；无真实 Provider adapter、无 Connected Account、无 split、无 payout、无 settlement 证明。
- Financial Ledger 为 observation-only v1；无真实资金过账、无 GCOS 钱包、无商户可提现余额。
- 2% 交易费/商户佣金均未启用。

### 推荐选项

**推荐 M2 变体：商户为 Merchant of Record 的 Full Connected Account + Provider 批准的费用分配。** 买家付款进入商户 Full Connected Account；Provider 按合同把 GCOS 平台费通过 FundsSplit/Charge 分配至 GCOS 合同主体；商户 proceeds 始终归商户账户持有人；GCOS 不托管本金、不形成内部可提现余额。

```mermaid
flowchart LR
    B[买家] -->|支付 cardinal/local method| P[Airwallex Payments]
    P -->|本金归商户账户持有人| M[商户 Full Connected Account Wallet]
    P -->|平台费/服务费, 按合同| G[GCOS 合同主体钱包/收费账户]
    M -->|Provider payout, 代发起| BANK[商户外部银行账户]
    G -->|Provider report| GL[GCOS observation-only Ledger]
    P -->|transaction/refund/dispute/settlement events| GL
```

### 可替代选项

1. **M1 商户账户直接承接 + 独立 SaaS 发票**：GCOS 不参与交易分账，仅按独立合同向商户收 SaaS 费；合规最简单，但商业化能力弱。
2. **Marketplace / 平台为 MoR**：平台作为付款所有者，Provider 分账给商户；需确认这是否构成 GCOS 控制商户资金及相应合同/牌照义务，风险最高。
3. **PSP-agnostic + Holding Account**：保留现有收单行，Airwallex 仅做持有与分账；需额外 Collateral/Holding 安排，复杂度高。
4. **Stripe Connect / Adyen for Platforms / Checkout.com Platforms**：作为备选 Provider 路线，需重新评估 corridor、钱包、payout、KYB 与报价。

### 推荐理由

该选项最符合“GCOS 不托管商户资金”的最高约束：资金法律归属从一开始就是商户账户持有人，GCOS 只收经合同批准的平台费；同时保留 Provider 原生退款/拒付/reserve/settlement 证据链。

### 风险及代价

- 若 Airwallex 在某个 corridor 不支持同币种结算或平台费分配，则该组合不可用。
- FundsSplit/Charge 必须在 Provider 允许时点与方式执行；错过结算窗口可能无法分账。
- 平台费、退款手续费、拒付费、负余额和 reserve 责任必须由合同逐一确认，否则 capability 保持 disabled。
- 不能把 Provider 钱包可用余额包装成 GCOS 可提现余额或商户内部余额。

### 对代码、数据库、运营和商业的影响

- 代码：新增 Provider Adapter B 路径、capability gate、webhook 验签、权威 retrieve、费用分配对象映射。
- 数据库：ProviderCapability、ProviderAccountRef、FundsFlowRecord、SettlementEvidence、DisputeCase。
- 运营：财务需三方对账，客服需退款/拒付 runbook，风险需 reserve/负余额监控。
- 商业：合同必须写明收费对象、费基、币种、退款冲回、reserve 与争议责任。

### 是否涉及外部合同或法律确认

是。涉及 Provider 平台商户协议、Connected Account 条款、费用分配规范、退款/拒付/reserve、payout、数据处理与牌照边界。

### 创始人需要决定的明确问题

是否批准“商户 Full Connected Account 为 MoR + Provider 批准费用分配”为 B 路径目标架构，并授权商务/法务向 Airwallex 及至少一家替代 Provider 索取正式条款与能力清单？

### 决策后可执行的任务边界

仅限字段映射清单、合同差距表、Adapter 接口设计；不得配置 Live key、不得发起真实资金、不得实现未获批资金流。

---

## D-3 KYB/KYC 统一合规架构

### 当前事实和证据

- PRD F.2：商户档案、Provider account reference、KYC/KYB、平台审核、持续监控、商户变更六步生命周期；GCOS approved 不等于 Provider enabled。
- PRD §21：MerchantProfile、KYBCase、KYBDocument、ReviewDecision、RiskCase 为核心实体；敏感文档私有存储；GCOS 审核与 Provider onboarding 分开。
- Phase 4 P0-E：当前源码已有 `identity.service.ts` 的 KYB/KYC case、关系、平台决策、申诉、访问审计，`OnboardingService` 的双闸门；真实 Provider onboarding 未接，状态为 display-only / INTERNAL_SIMULATION。
- 公开资料：Airwallex 将 onboarding verification、KYB 激活、持续 RFI 分层；企业账户需实体资料与 UBO，Embedded/Hosted onboarding 只支持企业账户，个人走 API；MAS/SVF/MSO 等牌照与产品边界需确认。

### PRD 原始要求

- ONB-001～005：资料表单、平台审核、Provider 独立状态、类别准入、复审申诉。
- GEO-003：商户准入和资格；KYB approval、Provider approval、法定经营资格分别记录。
- SEC-004：敏感资料加密/最小收集；SEC-005：审计；SEC-006：数据主体权利。

### 当前实现状态

- 已有身份对象、自然人、关系、KYC case、审核决策、申诉与访问审计的内部实现和测试。
- 尚未接 Provider-hosted onboarding/KYB/RFI，未保存 Provider 权威状态与证据引用，未处理真实身份证件。

### 推荐选项

建立统一身份合规域：以 `app_user` 为登录/MFA 根，以 `merchant_entity` 为法律主体，以 `identity_subject` / `natural_person` 表示自然人与关联角色，以关系表表达 UBO、董事、法定代表人、授权代表；KYB/KYC case 与 Provider onboarding status 分域保存。

```mermaid
flowchart LR
    U[app_user 登录根] --> M[(merchant_entity 法律主体)]
    M --> S[(identity_subject)]
    S --> N[(natural_person)]
    N -->|关系类型/有效期/证据| R[(person_relationship)]
    M --> K[(kyb_submission)]
    S --> C[(kyc_case)]
    K --> D[(review_decision)]
    C --> D
    K --> P[(provider_onboarding_status display-only)]
```

### 可替代选项

1. 仅使用 Provider-hosted KYB，GCOS 只保存 reference；实施最快，但申诉与内部审核证据不足。
2. GCOS 自建完整 KYB 判读引擎；控制力最强，但复杂度、合规责任和错误风险最高。
3. 混合模式：GCOS 管资料/申诉与内部审核，Provider 管身份核验与制裁筛查；推荐。

### 推荐理由

混合模式既满足 PRD 对 GCOS 审核、申诉、审计和资料分离的要求，又避免复制不必要证件和自建AML判读能力；Provider 状态保持 display-only，不污染 GCOS 内部准入状态。

### 风险及代价

- 多套状态需明确映射，不得把 GCOS approved 解释为 Provider enabled。
- 补件、拒绝、申诉、重新验证会引入长事务边界与人工复核成本。
- 真实 KYB 资料收集将触发隐私、保留和跨境传输义务。

### 对代码、数据库、运营和商业的影响

- 代码：Provider onboarding adapter、webhook/retrieve、状态同步与 RFI 流程。
- 数据库：统一身份实体、关系、case、decision、provider_status、access_audit。
- 运营：审核人分离、补件通知、申诉复核、周期性重新验证。
- 商业：决定商户准入速度、拒绝/申诉体验和 Provider 开户转化率。

### 是否涉及外部合同或法律确认

是。涉及 Provider onboarding 模式、数据保护、KYB/KYC 责任边界与当地隐私规则。

### 创始人需要决定的明确问题

是否批准“GCOS 内部统一合规域 + Provider-hosted KYB/KYC 混合模式”，并授权设计 Provider 状态映射与敏感资料最小收集边界？

### 决策后可执行的任务边界

仅限数据模型、状态机、权限矩阵和 Provider 字段映射草案；不得上传或处理真实证件，不接真实 KYC/KYB Provider。

---

## D-4 AUTH-004 MFA

### 当前事实和证据

- PRD AUTH-004：平台管理员、财务、政策审批人必须启用 MFA；商户 Owner 建议；高风险角色未启用不得进入敏感后台。
- Phase 4 P0-E：当前源码已有 TOTP enrollment、AES-256-GCM 加密、恢复码与 `verifyMfaFactor()`，但未接线平台强制门禁；platform_user↔app_user 映射待决策。
- 现有角色：平台 OWNER/ADMIN、FINANCE、POLICY_APPROVER 为高权限；SUPPORT/VIEWER 为低权限；商户 OWNER/ADMIN、SUPPORT/VIEWER 权限不同。

### PRD 原始要求

- 高风险平台角色必须启用 MFA。
- 绑定、重置、恢复要求重新验证；恢复码只显示一次并安全保存。
- 未启用强制 MFA 不能进入敏感后台。

### 当前实现状态

- MFA 能力 B IMPLEMENTED_NOT_FULLY_VERIFIED；无强制策略，无共享身份因子决策，无设备变更/丢失恢复完整流程。

### 推荐选项

**推荐策略**：平台高权限角色与商户 OWNER/ADMIN 强制绑定 MFA；平台与商户根身份可共享 `app_user`，但**不自动共享 MFA 因子**。高风险操作（费用政策发布、Provider live 开关、大额退款、批量导出、永久删除、权限提升）执行 step-up 复验。

### 可替代选项

1. **最小安全策略**：仅平台 OWNER/ADMIN/FINANCE/POLICY_APPROVER 强制 MFA；商户仅建议；低权限角色不强制。
2. **严格安全策略**：所有平台与商户角色强制 MFA，所有敏感写操作 step-up；恢复需双人审批。
3. **完全独立因子**：平台与商户分别维护 MFA enrollment，互不共享；安全隔离强但用户体验差。

### 推荐理由

推荐策略满足 PRD 对高风险平台角色的硬要求，同时区分“身份根”与“MFA 因子”：共享 app_user 只说明账号体系统一，不意味着平台与商户场景必须共享同一因子；step-up 覆盖真正高风险操作。

### 风险及代价

- 共享因子若被攻破，会同时影响平台与商户会话；需通过 step-up 和审计缓解。
- 强制 MFA 会增加商户 onboarding 摩擦与支持成本。
- 恢复流程若过松会抵消 MFA 价值；过严会影响运营连续性。

### 对代码、数据库、运营和商业的影响

- 代码：MFA gate、角色策略、step-up、恢复流程。
- 数据库：mfa_enrollment、recovery_code、MFA 策略版本、审计事件。
- 运营：设备丢失支持流程、恢复审批、客服脚本。
- 商业：影响商户准入体验和平台后台安全承诺。

### 是否涉及外部合同或法律确认

否（内部安全策略）；如涉及企业 SSO/合规认证则另需评估。

### 创始人需要决定的明确问题

是否批准“平台高权限 + 商户 OWNER/ADMIN 强制 MFA、按高风险操作 step-up、共享身份根但不默认共享因子”的策略？

### 决策后可执行的任务边界

仅在授权后实施 MFA gate 与恢复流程；本任务不启用任何强制 MFA，不修改登录门禁。

---

## D-5 AUTH-008 数据权利与账户生命周期

### 当前事实和证据

- PRD AUTH-008：提供数据访问、导出、关闭请求；导出范围依权限；法定、财务、争议保留项不得一键抹除；商户关闭前检查未完成订单、账单、域名、文件和订阅。
- PRD §21：财务事件、订单、合同证据和争议事实不能因用户删除请求直接抹除。
- Phase 4 P0-E：当前 `requestIdentityExport()` 返回 NOT_SUPPORTED 语义；`requestIdentityDelete()` 仅处理身份对象删除请求；无完整账户关闭与法律保留矩阵。

### PRD 原始要求

- 身份验证后生成加密或短效导出。
- 法定、财务、争议保留项不得一键抹除。
- 商户关闭前检查未完成订单、账单、域名、文件和订阅。

### 当前实现状态

- 数据导出/账户关闭 E NOT_IMPLEMENTED；身份对象级删除/下载请求有内部实现但不等同账户生命周期。
- 法定保留期限未知，不得假设。

### 推荐选项

建立账户生命周期状态机：`ACTIVE → EXPORT_REQUESTED → CLOSURE_REQUESTED → VERIFIED → GRACE → CLOSED → RETAINED → PURGED_ELIGIBLE`；删除与匿名化分离，订单、财务、争议、审计记录保留。

```mermaid
stateDiagram-v2
    [*] --> ACTIVE
    ACTIVE --> EXPORT_REQUESTED: 用户请求导出
    EXPORT_REQUESTED --> ACTIVE: 短效导出完成
    ACTIVE --> CLOSURE_REQUESTED: 用户/平台发起关闭
    CLOSURE_REQUESTED --> VERIFIED: 身份与未结项核验
    VERIFIED --> GRACE: 进入宽限期
    GRACE --> CLOSED: 无未结项/无法律保留
    GRACE --> RETAINED: 命中法定/财务/争议保留
    RETAINED --> PURGED_ELIGIBLE: 保留期届满且法务确认
    CLOSED --> RETAINED
```

### 可替代选项

1. 仅做受控数据导出，不做账户关闭；范围小但不能满足数据主体权利完整闭环。
2. 立即硬删除账户及全部数据；实现简单但违反订单/财务/争议保留要求。
3. 匿名化替代删除；保留业务事实但断开源数据，需法务确认是否足以满足请求。

### 推荐理由

状态机把“导出、关闭、保留、可清除”拆开，避免一键抹除财务与争议事实；法律保留期限由法务填入，不自造规则。

### 风险及代价

- 多租户删除边界需防止跨租户残留。
- 匿名化不彻底可能仍可重识别；硬删除可能破坏审计不可篡改。
- 宽限期内若发生新争议，需自动回到 RETAINED。

### 对代码、数据库、运营和商业的影响

- 代码：导出任务、关闭前检查、匿名化、法律保留 gate、审计。
- 数据库：AccountClosureCase、DataExportJob、RetentionPolicy、LegalHold、AnonymizationRecord。
- 运营：法务审批、客服关闭脚本、争议冻结。
- 商业：决定隐私承诺、企业客户合规能力和上线地区。

### 是否涉及外部合同或法律确认

是。各国家法定保留期、争议保留期限、隐私请求响应时限均待法务确认。

### 创始人需要决定的明确问题

是否批准上述账户生命周期状态机，并授权法务提供各 corridor 的法定保留矩阵与匿名化/删除边界？

### 决策后可执行的任务边界

仅形成设计方案与待法务填写的保留矩阵；本任务不实现导出或账户关闭，不假设任何国家保留期限。

---

## D-6 API → PostgreSQL Outbox

### 当前事实和证据

- Phase 3：0031 PG16 Up/Down/Up PASS；跨进程 Worker 已验证 claim、SKIP LOCKED、lease、fencing、dead-letter、去重、重启恢复。
- Phase 4 P0-D：隔离 PG16 21/21 PASS；`gcos_app` 仅 SELECT/INSERT，生命周期由 DEFINER 函数控制；决定不启用形式 RLS、不伪造 tenant_id。
- 当前 API 侧 enqueue 仍为 in-memory；任务书明确本阶段只允许分析，不改 API enqueue。

### PRD 原始要求

- 通知与业务事务解耦；OutboxEvent 持久化；幂等、重试、dead-letter、审计。
- NOT-002 当前 C：Worker 持久化已验证，API enqueue 未接线。

### 当前实现状态

- Worker/0031 已具备生产可用性设计；API 入队仍 in-memory，进程重启前丢失通知意图。

### 推荐选项

在同一 PG 事务中由业务服务写入 `ops_outbox_entry`（SELECT/INSERT 权限），Worker 独立进程通过 DEFINER claim/mark 处理；保留 NOOP sink；API 旧 in-memory port 通过 feature flag shadow → cutover → remove 迁移。

### 可替代选项

1. 事务后用 API 直接 INSERT（非同事务）；简单但可能丢事件。
2. 双写 in-memory + PG 并去重；迁移期安全但需处理重复。
3. 改用独立消息中间件；能力更强但引入新基础设施与运维成本。

### 推荐理由

同事务写入最符合 outbox 语义；复用 Phase 3/4 已验证的 Worker 与权限模型，不引入新基础设施，不改变 PAY-EI 0023 语义。

### 风险及代价

- API enqueue 需要把同步 port 改为 async 或提供事务内 adapter，影响调用链。
- 迁移期双写可能导致重复通知，需要 dedupe_key 验证。
- 仍需注意 `gcos_app` SELECT 可跨 scope 读取通知正文的残余风险。

### 对代码、数据库、运营和商业的影响

- 代码：API enqueue adapter、feature flag、事务边界、兼容层。
- 数据库：无需新表；可新增 dedupe_key 约定与索引检查，不改 0031 冻结语义。
- 运营：Worker 监控、dead-letter 处理、通知重试 SOP。
- 商业：提升运营可靠性，但不直接解锁真实支付。

### 是否涉及外部合同或法律确认

否；需单独工程授权。

### 创始人需要决定的明确问题

是否授权下一阶段单独实施 API → PG Outbox 同事务 enqueue，并采用 shadow → cutover → remove 的迁移方式？

### 决策后可执行的任务边界

授权后才能改 API enqueue；本任务不修改代码、不执行 Migration 或 RLS 变更。

---

## D-7 restricted 商品政策

### 当前事实和证据

- PRD ONB-004 明文列出 allowed、restricted、review_required、prohibited 四态；禁止类别不能发布/结账；高风险类别需发布前审核；未知/fail-closed。
- PRD 未定义 restricted 的具体存量交易行为。
- 当前工程保守解释：restricted 不允许新发布，但允许既有商品在 Quote/Checkout 继续交易；Phase 3/4 已保留该行为并增加公开查询二次过滤。

### PRD 原始要求

- 禁止类别不能发布/结账。
- 类别策略版本与订单快照关联。
- 未知、缺策略、策略异常 fail-closed。

### 当前实现状态

- 发布闸门与 Quote/Checkout 闸门已运行态验证；公开列表/详情对 restricted 可见，异常类别隐藏。
- restricted 存量政策未获创始人明确裁决。

### 推荐选项

**选项 B：禁止新发布，但允许符合条件的存量 restricted 商品继续交易。** 条件包括：在策略变更天前已发布、类别仍非 prohibited、商户状态有效、订单引用原策略版本、设置复审截止日与 kill switch。

### 可替代选项

1. 禁止新发布且禁止存量继续交易：消费者风险最低，但会立刻中断商户收入与已承诺交付。
2. 按商品类型或地区差异化限制：灵活但实现和策略管理复杂。
3. 设置过渡期或重新审核机制：过渡期后按新审核结论决定，兼顾商户影响与合规。

### 推荐理由

选项 B 保留 PRD 未禁止的既有交易，同时避免新增风险敞口；配合复审截止日和 kill switch，可在法律/风控发现问题时快速收紧。

### 风险及代价

- 存量商品可能包含历史风险，需盘点和复审。
- 复审期间退款与争议责任需明确。
- 若不设截止日，选项 B 会变成事实上的永久豁免。

### 对代码、数据库、运营和商业的影响

- 代码：策略版本、存量白名单、复审日期、kill switch。
- 数据库：product_category_policy 增加版本/生效条件，订单引用策略版本。
- 运营：存量盘点、商户通知、复审队列。
- 商业：影响受限品类商户收入与平台合规承诺。

### 是否涉及外部合同或法律确认

否（产品政策）；若涉及特定国家法律限制则另需法律确认。

### 创始人需要决定的明确问题

是否批准“禁止新发布 + 有条件允许存量 restricted 交易 + 复审截止日 + kill switch”作为当前政策，或选择更严格/更宽松方案？

### 决策后可执行的任务边界

裁决后才允许修改策略；本任务不改变现有行为，不把工程保守解释写成 PRD 明文要求。

---

## D-8 Commercial Pilot Exit

### 当前事实和证据

- PRD 附录 M：LTP 准备、首笔交易清单、LTP 通过标准、Pilot Exit 指标。
- Phase 3/4 已完成 Mock E2E、隔离 PG16、浏览器 E2E、退款新数据链、Platform Scope、Outbox 安全专项。
- LTP / Commercial Pilot Exit 均未执行；真实 Provider 沙箱合同测试与真实资金交易均未完成。

### PRD 原始要求

- LTP 必须由真实买家真实资金完成，且 Provider 证明商户资金归属与结算状态。
- Pilot Exit 需评估交易成功率、退款率、拒付率、settlement failure、reconciliation exception、support contact rate、merchant activation、retention、净收入。
- 任何 Legal/Provider/Finance/Security/Operations Gate 未签核不得上线。

### 当前实现状态

- 工程侧已具备 Mock 全链路和隔离运行态证据；真实 Provider、真实资金、生产部署未授权。

### 推荐选项

采用“Sandbox Contract Tests → Internal Mock Rehearsal → Provider Sandbox Pilot → Limited Live LTP → Controlled Commercial Pilot → Exit Review”的退出标准；每阶段设置硬性 Go/No-Go。

### 可替代选项

1. 直接 Small Live LTP：速度快但缺少沙箱/演练证据，风险高。
2. 只做 Mock Pilot：可作为内部验收，但不得称为商业闭环。
3. 扩大试点范围后再评估：数据多但暴露面大，不符合首发窄 corridor 原则。

### 推荐理由

分阶段退出能把外部合同、Provider 能力、资金证据和运营就绪分别验证，避免用单点成功掩盖退款/争议/对账/告警缺口。

### 风险及代价

- 周期较长，需 Provider 与法务配合。
- 真实 Provider 沙箱不等同真实资金，但能提前暴露字段/状态/Webhook 差异。
- 试点期间需值班与 kill switch，运营成本上升。

### 对代码、数据库、运营和商业的影响

- 代码：sandbox/live feature flag、限额、kill switch、对账报告。
- 数据库：PilotRecord、LTPEvidence、Incident、ReconciliationCase。
- 运营：Runbook、值班表、Provider escalation、退款/争议演练。
- 商业：决定何时允许真实交易、何时扩大 corridor。

### 是否涉及外部合同或法律确认

是。真实 Provider 沙箱、LTP、税务、消费者保护、退款/争议与资金归属均需合同或法律确认。

### 创始人需要决定的明确问题

是否批准分阶段 Commercial Pilot Exit 框架，并授权准备 Provider sandbox contract tests 与 Legal/Finance/Security/Operations Gate 材料？

### 决策后可执行的任务边界

仅准备材料与 Runbook；本任务不执行真实资金，不连真实 Provider，不部署生产。

---

## 附：W3/W2 建站路线（非 D 类决策，既定路线保留）

- 路线保持 `W0 → W1 → W3 → W2`；W3 是统一高级可视化建站引擎，W2 是基于 W3 的模板建站模式。
- W3 与 W2 必须共用 Page Schema、Block、Layout、Style、Data Binding、Renderer、Version / Release / Publish，不允许设计两套独立引擎。
- 当前历史路线记录见 `docs/recovery/post-zip-history/06_NEXT_DEVELOPMENT_ROADMAP.md:94-110`，其中 W2 依赖 GS-1 Order 底座，W3 依赖 W2；本任务只保留路线，不实施。
