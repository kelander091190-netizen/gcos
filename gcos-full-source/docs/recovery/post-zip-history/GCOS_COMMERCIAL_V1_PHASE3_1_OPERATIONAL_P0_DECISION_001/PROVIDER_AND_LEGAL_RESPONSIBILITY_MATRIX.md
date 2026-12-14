# Provider 与法律责任边界矩阵（Design Only）

任务编号：`GCOS-COMMERCIAL-V1-PHASE3-1-IDENTITY-VERIFICATION-EXTENSION-001`

文档版本：`REV-R2-20261204`

状态：`DESIGN ONLY / PENDING FOUNDER DECISION / LEGAL OPINION REQUIRED`

关联决策：DR-P31-12

## 1. 声明

本文是架构责任边界设计，不是法律意见。所有涉及法域、监管身份、阈值、UBO 定义、保留期限、跨境传输、数据主体权利及买家 KYC 义务的结论均标记为 `LEGAL_OPINION_REQUIRED`。

本阶段未接触任何真实 Provider，未读取或假设任何 Provider 合同、字段、endpoint、能力或审批结果。

## 2. 参与方

| 参与方 | 定义 |
|---|---|
| Merchant（商户/申请主体） | 在 GCOS 注册并经营的企业或商户主体 |
| Natural Person（自然人） | 负责人、董事、法定代表人、UBO、授权代表或买家 |
| GCOS Platform | 平台运营方，负责平台内资料管理、审核与风险处置 |
| Identity Verification Provider（身份核验服务商） | 未来可能提供身份证明验证、PEP/制裁筛查等服务的第三方 |
| Payment Provider / Acquirer（支付 Provider） | 未来可能提供收款、支付处理或结算服务的第三方 |
| Legal / Compliance Advisor | 外部或内部法律合规意见来源，当前尚未取得 |
| Regulator / Authority | 相关法域监管机关，当前不假定具体对象 |

## 3. 责任边界总表

图例：

- `主责`：该方主要负责。
- `协助`：该方需配合或提供输入。
- `Provider 要求`：仅在具体 Provider 合同明确时适用。
- `LEGAL`：需法律意见确认。
- `N/A`：当前不适用。

| 责任事项 | Merchant | Natural Person | GCOS | IDV Provider | Payment Provider | 法律状态 |
|---|---|---|---|---|---|---|
| 提交真实、完整、最新的企业资料 | 主责 | 协助 | 协助收集与提示 | N/A | Provider 要求 | LEGAL |
| 提交真实身份证明资料 | 协助 | 主责 | 协助收集与提示 | Provider 要求 | Provider 要求 | LEGAL |
| 确认 UBO/董事/授权关系真实有效 | 主责 | 协助 | 审核与记录 | Provider 要求 | Provider 要求 | LEGAL |
| 判断适用 KYB/KYC 范围 | 协助 | 协助 | 主责（平台策略） | Provider 要求 | Provider 要求 | LEGAL |
| 文件真伪/有效性核验 | 协助 | 协助 | 可平台初核 | 主责（未来） | Provider 要求 | LEGAL |
| PEP / 制裁 / 负面名单筛查 | 协助 | 协助 | 平台策略与处置 | 主责（未来） | Provider 要求 | LEGAL |
| KYB 决策 | 协助 | N/A | 主责 | 协助提供结果 | Provider 要求 | LEGAL |
| KYC 决策 | 协助 | 协助 | 主责 | 协助提供结果 | Provider 要求 | LEGAL |
| 商户运营状态控制 | 协助 | N/A | 主责 | N/A | N/A | 平台规则 |
| 支付受理资格 | 协助 | 协助 | 平台预审 | N/A | 主责 | Provider 合同 |
| 结算/资金处理权限 | 协助 | 协助 | 不得自动授予 | N/A | 主责 | Provider 合同 + LEGAL |
| 提现/Payout 权限 | 未来协助 | 未来协助 | 当前无此能力；不得自动授予 | N/A | 未来 Provider 主责 | LEGAL + Provider 合同 |
| 交易监控 | 协助 | 协助 | 平台侧风险监控 | N/A | Provider 侧主责 | LEGAL + Provider 合同 |
| 风险处置与限制 | 协助 | 协助 | 平台主责（暂停、复核、拒绝） | Provider 要求 | Provider 主责（其网络内） | LEGAL |
| 资料保留 | 协助 | 可依法主张权利 | 主责执行平台保留策略 | Provider 要求 | Provider 要求 | LEGAL |
| 删除/更正/撤回同意 | 协助 | 主责（数据主体） | 主责响应与执行 | Provider 要求 | Provider 要求 | LEGAL |
| 跨境传输 | 协助 | 协助/告知 | 主责控制 | Provider 要求 | Provider 要求 | LEGAL |
| 数据泄露响应 | 协助 | N/A | 主责平台部分 | 主责其系统部分 | 主责其系统部分 | LEGAL |
| 审计记录保存 | 协助 | N/A | 主责 | Provider 要求 | Provider 要求 | LEGAL |

## 4. GCOS 自身责任边界

GCOS 当前可承担的内部责任：

1. 收集和展示商户提交的企业/自然人资料；
2. 维护主体、关系、案件、证据元数据与决策记录；
3. 执行平台审核流程、reason code 和 step-up；
4. 执行风险处置，如暂停、补充要求、拒绝；
5. 控制身份资料访问并保存访问审计；
6. 在统一审计中提供可追责查询。

GCOS 当前不得自行断言：

- 是否构成受监管身份核验义务主体；
- 哪些国家/地区必须执行何种 KYC；
- UBO 的具体穿透阈值；
- 买家 KYC 的法定义务；
- 身份资料保留期限；
- 跨境传输合法性；
- Provider 的具体义务与能力。

以上全部 `LEGAL_OPINION_REQUIRED`。

## 5. 商户责任

商户必须：

- 保证提交的企业资料真实、准确、完整、最新；
- 确保授权代表在其授权范围内行事；
- 及时更新 UBO、董事、法定代表人及授权代表变化；
- 配合补充资料、复核与风险处置；
- 不得要求 GCOS 在无法律依据或合同依据的情况下处理身份资料。

商户提交资料不等于真实性已经由 GCOS 验证。平台审核只形成平台内部决策，不替代 Provider 或监管结论。

## 6. 自然人责任

自然人必须：

- 对本人身份资料真实性负责；
- 在授权代表场景下提供有效授权依据；
- 按适用隐私告知与同意流程提交资料；
- 依法行使更正、删除、撤回同意等权利时配合平台验证身份。

不得把自然人身份资料当作企业展示资料的一部分公开。

## 7. 身份核验服务商责任（未来）

只有在完成 Provider 选择、合同签署、法律评估和技术安全评估后，身份核验服务商才可承担：

- 身份证明文件验证；
- 活体/人脸比对（如适用且合法）；
- PEP/制裁/负面名单筛查；
- 结果回调与证据摘要；
- 其自身系统的数据安全与审计。

当前状态：

```text
IDV_PROVIDER_SELECTED: NO
IDV_CONTRACT_EXECUTED: NO
IDV_API_CAPABILITY_CONFIRMED: NO
REAL_IDENTITY_DOCUMENT_PROCESSING_AUTHORIZED: NO
```

## 8. 支付 Provider 责任（未来）

支付 Provider 可能基于自身合同和监管义务要求：

- 商户 KYB 材料；
- 特定自然人 KYC；
- 结算账户验证；
- 交易监控；
- 风险冻结、拒付处理或资金限制。

GCOS 不得：

- 假定当前或未来 Provider 的字段、endpoint、能力；
- 把 Provider 审核通过视为 GCOS 资金权限自动授予；
- 绕过 Provider 独立的准入或合同门槛。

当前状态：

```text
PAYMENT_PROVIDER_KYB_CONTRACT_CONFIRMED: NO
PAYMENT_PROVIDER_KYC_CONTRACT_CONFIRMED: NO
PAYMENT_PROVIDER_SETTLEMENT_AUTHORIZED: NO
REAL_FUNDS_OR_SETTLEMENT_CONNECTED: NO
```

## 9. 权限分离结论

| 结果 | 可产生的内部事实 | 不得产生 |
|---|---|---|
| KYB APPROVED | 企业主体核验通过摘要 | 自动激活店铺、自动收款 |
| KYC VERIFIED | 自然人核验通过 | 自动支付/结算/提现授权 |
| UBO VERIFIED | UBO 关系证据有效 | 企业整体 KYB 通过 |
| Provider APPROVED | Provider 准入事实（未来） | GCOS 资金权限自动开启 |
| 法务确认 | 法律义务范围明确 | 自动执行真实资金流 |

## 10. 未决事项

- 适用法域和监管身份：`LEGAL_OPINION_REQUIRED`
- KYC/KYB 强制范围与阈值：`LEGAL_OPINION_REQUIRED`
- UBO 定义与穿透规则：`LEGAL_OPINION_REQUIRED`
- 买家 KYC 义务与触发：`LEGAL_OPINION_REQUIRED`
- 身份资料保留期限与删除例外：`LEGAL_OPINION_REQUIRED`
- 跨境传输机制：`LEGAL_OPINION_REQUIRED`
- Provider 合同要求：`PROVIDER_CONTRACT_REQUIRED`

## 11. 冻结边界确认

本文不修改 Provider 集成、支付、结算、提现或资金能力；不上传真实身份资料；不连接真实 Provider；不把任何 PENDING 决策视为已批准。

最终状态：`DESIGN ONLY / PENDING FOUNDER DECISION / LEGAL OPINION REQUIRED`。
