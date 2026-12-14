# KYB-KYC-ARCHITECTURE

任务：`GCOS-PHASE5-COMMERCIAL-READINESS-AND-FOUNDER-DECISION-PACKAGE-001`  
决策：D-3  
Work ID：W-P5-003  
性质：统一身份合规域设计；本任务不接真实 KYC/KYB Provider，不处理真实身份证件。  
基线：PRD F.2、§21、ONB-001～005、GEO-003、SEC-004/005/006、Phase 4 P0-E 报告。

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

| 实体 | 职责 | 边界 |
|---|---|---|
| `app_user` | 登录、MFA、session 根 | 不等于法律主体 |
| `merchant_entity` | 商户法律主体、注册国家、类型、编号 | KYB 主对象 |
| `identity_subject` | 被核验业务身份主体 | 连接主体与自然人 |
| `natural_person` | 自然人最小身份资料与引用 | 不存不必要证件原件 |
| `person_relationship` | UBO/董事/法定代表人/授权代表及授权范围 | 类型、起止时间、证据引用 |
| `kyb_submission` / `kyc_case` | GCOS 内部审核 case | 状态、版本、审核人 |
| `review_decision` | GCOS 内部决定 | 与 Provider 状态分开 |
| `provider_onboarding_status` | Provider 权威状态展示 | display-only，不可直接授予能力 |
| `access_audit` | 敏感资料访问审计 | append-only |

## 3. 当前能力分类

| 能力 | 当前状态 | 依据/边界 |
|---|---|---|
| 企业 KYB 资料桥接 | 部分实现 | `identity.service.ts` 与 onboarding 审核 case 存在；真实 KYB 未接 |
| 自然人 KYC | 内部模拟 | case/状态存在；不处理真实证件 |
| UBO/董事/法定代表人/授权代表 | 部分实现 | 关系模型与审核事件存在；外部权威核验未接 |
| 身份资料和企业资料 | 内部模拟 | 最小资料与引用；原件优先 Provider-hosted |
| 审核状态机 | 部分实现 | draft/submitted/review/more_info/approved/rejected/appeal 等内部状态 |
| 补件、拒绝、重新提交 | 部分实现 | 内部流程存在；Provider RFI 状态未接 |
| 风险升级 | 部分实现 | 内部审核与风险事件；无真实风险引擎 |
| 冻结与恢复 | 部分实现 | 账户状态变更存在；Provider restricted 联动未接 |
| Provider onboarding 状态 | display-only | 不得直接授权 Live payment |
| 多租户隔离 | 已实现基础 | tenant_id 边界与 RLS 基础存在 |
| 敏感资料保留 | 待外部确认 | 不假设法定保留期限 |

## 4. GCOS 内部审核状态机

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

## 5. Provider onboarding 状态

`not_started → in_progress → action_required → pending_provider_review → enabled | restricted | rejected | unknown`

规则：

- GCOS approved 不等于 Provider enabled。
- Provider restricted/action_required 时停止新 Live payment，既有订单继续售后。
- Unknown 一律 fail-closed，不猜测状态。
- Provider 状态同步必须记录来源、时间、evidence_reference。

## 6. 补件、拒绝、申诉与重新验证

1. 补件：平台创建 `more_info` 与需求清单，商户提交后回到 `submitted`。
2. 拒绝：记录理由、证据、审核人；提供申诉入口。
3. 申诉：必须由不同审核人复核；保存送达与申辩证据。
4. 重新验证：法律实体、UBO、银行账户、注册国家、商品类别变化或 Provider RFI 触发。
5. 冻结恢复：Provider restricted 后需重新验证和 Provider 状态恢复，不由 GCOS 单方解封。

## 7. 权限矩阵

| 角色 | 可看 | 可写 | 禁止 |
|---|---|---|---|
| Merchant Owner | 本 tenant 的 case 状态、补件任务、脱敏证据摘要 | 提交/补件/申诉 | 查看其他租户、审核决定 |
| Merchant Support/Viewer | 脱敏状态摘要 | 无 | KYB 原件、UBO 证件、审核决策 |
| Platform Reviewer | 分配 case、状态、证据引用 | 审核意见/补件请求 | 导出原件、发布国家政策 |
| Platform Compliance Lead | 全部 case 与审计 | 批准/拒绝/重新验证 | 单人发布高风险能力 |
| Platform Support | 必要 case 摘要 | 工单回复 | KYB 原件和不相关 PII |
| Provider Integration Service | 内部字段与 reference | Provider 状态同步 | 真实证件原件复制 |

## 8. 敏感资料保护与保留

- 敏感 KYB/KYC 原件优先 Provider-hosted；GCOS 只保存 reference、摘要、状态与审计。
- 私有对象存储、tenant scope、加密、短效访问授权、访问审计。
- 最小化收集；本任务与 Mock 环境不上传真实身份证件。
- 保留期限由法务按 corridor 填写；不得假设某国法定要求适用于所有地区。
- 主体/UBO/银行账户/国家/商品类别变化触发重新验证。

## 9. Provider 依赖

- Provider-hosted onboarding / Embedded KYC / Embedded KYB / RFI 组件。
- Provider account status webhook 与 retrieve。
- 状态与 required fields 映射；具体 API 字段待正式文档确认。
- 中国香港、新加坡、中国台湾牌照和产品边界需外部确认。

## 10. 实施影响与验收

授权后需新增统一实体、关系、case、decision、Provider status 映射、权限与审计。风险包括状态混同、证件过度复制、申诉审核人未分离、RFI 丢失、跨租户访问。

验收标准：每类角色负向权限测试、状态机测试、Provider status 不授权测试、访问审计不可篡改测试、tenant 隔离测试、未知状态 fail-closed 测试。
