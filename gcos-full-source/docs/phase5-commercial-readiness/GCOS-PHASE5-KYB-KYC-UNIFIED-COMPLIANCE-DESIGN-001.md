# GCOS-PHASE5-KYB-KYC-UNIFIED-COMPLIANCE-DESIGN-001

任务：`GCOS-PHASE5-COMMERCIAL-READINESS-AND-FOUNDER-DECISION-PACKAGE-001` / D-3  
性质：统一身份合规域设计；不接真实 KYC/KYB Provider，不处理真实身份证件  
基线：PRD F.2、§21、ONB-001～005、GEO-003、SEC-004/005/006；Phase 4 P0-E 报告

## 1. 设计目标

覆盖商户企业主体 KYB、自然人 KYC、UBO、董事、法定代表人、授权代表、关联人员及授权关系，建立资料安全存储、访问审计、审核/补件/拒绝/申诉/重新验证，以及 GCOS 内部状态与 Provider 状态的清晰分离。

## 2. 统一实体关系

```mermaid
flowchart LR
    U[app_user 登录根] --> M[(merchant_entity 法律主体)]
    M --> S[(identity_subject 身份主体)]
    S --> N[(natural_person 自然人)]
    N -->|关系类型/起止/证据| R[(person_relationship)]
    M --> K[(kyb_submission)]
    S --> C[(kyc_case)]
    K --> D[(review_decision)]
    C --> D
    K --> P[(provider_onboarding_status display-only)]
    D --> A[(access_audit)]
```

### 实体职责

| 实体 | 职责 | 边界 |
|---|---|---|
| `app_user` | 登录、MFA、session 根 | 不等于法律主体 |
| `merchant_entity` | 商户法律主体，注册国家、类型、编号 | KYB 主对象 |
| `identity_subject` | 被核验的业务身份主体 | 连接主体与自然人 |
| `natural_person` | 自然人最小身份资料与引用 | 不存不必要证件原件 |
| `person_relationship` | UBO/董事/法定代表人/授权代表及授权范围 | 类型、起止时间、证据引用 |
| `kyb_submission` / `kyc_case` | GCOS 内部审核 case | 状态、版本、审核人 |
| `review_decision` | GCOS 内部决定 | 与 Provider 状态分开 |
| `provider_onboarding_status` | Provider 权威状态展示 | display-only，不可直接授予能力 |
| `access_audit` | 敏感资料访问审计 | append-only |

## 3. 状态机

### GCOS 内部审核状态

```mermaid
stateDiagram-v2
    [*] --> draft
    draft --> submitted: 商户提交
    submitted --> under_review: 平台受理
    under_review --> more_info: 补件
    more_info --> submitted: 补件完成
    under_review --> approved: 审核通过
    under_review --> rejected: 审核拒绝
    rejected --> appeal: 申诉
    appeal --> under_review: 不同审核人复核
    approved --> revalidation_required: 主体/UBO/银行/国家变更
    revalidation_required --> submitted: 重新提交
```

### Provider onboarding 状态（GCOS 内部规范化）

`not_started → in_progress → action_required → pending_provider_review → enabled | restricted | rejected | unknown`

规则：GCOS approved 不等于 Provider enabled；Provider restricted / action_required 时停止新 Live payment，既有订单继续售后。

## 4. 权限矩阵

| 角色 | 可看 | 可写 | 禁止 |
|---|---|---|---|
| Merchant Owner | 本 tenant 的 case 状态、补件任务、脱敏证据摘要 | 提交/补件/申诉 | 查看其他租户、审核决定 |
| Merchant Support/Viewer | 脱敏状态摘要 | 无 | KYB 原件、UBO 证件、审核决策 |
| Platform Reviewer | 分配 case、状态、证据引用 | 审核意见/补件请求 | 导出原件、发布国家政策 |
| Platform Compliance Lead | 全部 case 与审计 | 批准/拒绝/重新验证 | 单人发布高风险能力 |
| Platform Support | 必要 case 摘要 | 工单回复 | KYB 原件和不相关 PII |
| Provider Integration Service | 内部字段与 reference | Provider 状态同步 | 真实证件原件复制 |

## 5. 数据保护要求

- 敏感 KYB/KYC 原件优先 Provider-hosted；GCOS 只保存 reference、摘要、状态与审计。
- 私有对象存储、tenant scope、加密、短效访问授权、访问审计。
- 最小化收集：不上传真实身份证件到本任务或 Mock 环境。
- 状态同步必须记录来源、时间、evidence_reference；未知状态显示 Unknown，不猜测。
- 主体/UBO/银行账户/国家/商品类别变更触发重新验证。

## 6. 补件、拒绝、申诉与重新验证

1. 补件：平台创建 `more_info` 与需求清单，商户提交后回到 `submitted`。
2. 拒绝：记录理由、证据、审核人；提供申诉入口。
3. 申诉：必须由不同审核人复核；保存送达与申辩证据。
4. 重新验证：法律实体、UBO、银行账户、注册国家、商品类别变化或 Provider RFI 触发。

## 7. Provider 依赖

- Provider-hosted onboarding / Embedded KYC / Embedded KYB / RFI 组件。
- Provider account status webhook 与 retrieve。
- 状态与 required fields 映射；具体 API 字段待正式文档确认。
- 中国台湾/中国香港/新加坡牌照和产品边界需外部确认。

## 8. 当前实现状态

Phase 4 P0-E 已确认源码具备 `identity.service.ts` 的 KYB/KYC case、关系、决策、申诉与访问审计，`OnboardingService` 的双闸门；未接真实 Provider，状态为 INTERNAL_SIMULATION/display-only。本设计不把模拟状态冒充真实审核结果。

## 9. 实施影响与风险

- 需在授权后新增统一实体、关系、case、decision、Provider status 映射与权限。
- 风险：状态混同、证件过度复制、申诉审核人未分离、Provider RFI 丢失、跨租户访问。
- 验收：每类角色负向权限测试、状态机测试、Provider status 不授权测试、访问审计不可篡改测试。
