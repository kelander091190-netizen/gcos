# GCOS Phase-1 数据目录（Privacy Data Inventory）

任务：`GCOS-INTERNAL-PLATFORM-COMPLETION-PHASE-1-IMPLEMENTATION-001`　性质：内部骨架，非法律意见
对应 PRD：SEC-006（隐私与数据主体权利）、附录 D（数据保留矩阵）

> 边界：legal_basis 一项按 PRD 附录 D 要求"未完成当地法律核查前不填写声称全球适用的统一保留年限/依据"，统一标注 `PENDING_LEGAL_REVIEW`；本目录仅为工程可追溯骨架，不构成合规结论。跨境传输、第三方处理商与市场审查保持 BLOCKED。

## 1. 身份与账户

| 数据类 | 存储位置 | purpose | legal_basis | retention | recipient | 说明 |
|---|---|---|---|---|---|---|
| 账户邮箱/密码哈希 | `app_user`（0001） | 认证 | PENDING_LEGAL_REVIEW | 账户有效期+最小必要 | 无 | scrypt 哈希，不明文 |
| 同意记录 | `app_user.consent_*`（0030） | 同意证明 | PENDING_LEGAL_REVIEW | 与账户同 | 无 | 版本/语言/时间 |
| 邮箱验证令牌摘要 | `email_verification_token`（0030） | 邮箱验证 | PENDING_LEGAL_REVIEW | 30 分钟+已用标记 | 无（LOCAL_DELIVERED） | 仅 SHA-256 |
| 密码重置令牌摘要 | `password_reset_token`（0030） | 账户恢复 | PENDING_LEGAL_REVIEW | 30 分钟+已用标记 | 无（LOCAL_DELIVERED） | 仅 SHA-256 |
| MFA 加密种子/恢复码摘要 | `mfa_enrollment`/`mfa_recovery_code`（0030） | 多因素认证 | PENDING_LEGAL_REVIEW | 启用到关闭 | 无 | AES-256-GCM；恢复码仅摘要 |
| 会话令牌摘要 | `app_session`（0001/0030） | 会话 | PENDING_LEGAL_REVIEW | 7 天绝对寿命 | 无 | 仅 SHA-256 |

## 2. 身份合规（KYC/KYB/UBO）

| 数据类 | 存储位置 | purpose | legal_basis | retention | recipient | 说明 |
|---|---|---|---|---|---|---|
| 主体/自然人/关系 | `identity_entity/person/relationship`（0028） | 身份审核 | PENDING_LEGAL_REVIEW | 依 Provider/AML/当地规则 | 平台审核（受控） | INTERNAL_SIMULATION |
| KYC/KYB case/证据 | `identity_case/evidence/decision`（0028） | 人工复核 | PENDING_LEGAL_REVIEW | 同上 | 平台审核 | 非真实核验 |
| 加密文档对象 | `identity_encrypted_object`（0028） | 证件材料 | PENDING_LEGAL_REVIEW | 同上 | 受控对象存储 | AES-256-GCM，raw 证件号不入库 |
| 访问审计 | `identity_access_audit`（0028） | 访问追溯 | PENDING_LEGAL_REVIEW | 审计期 | 安全/审计 | append-only |

## 3. 商户准入（ONB，0030）

| 数据类 | 存储位置 | purpose | legal_basis | retention | recipient | 说明 |
|---|---|---|---|---|---|---|
| 公开资料 | `merchant_onboarding.public_profile` | 店铺披露 | PENDING_LEGAL_REVIEW | 商户存续期 | 公开店铺 | 与敏感分离 |
| 敏感资料引用 | `merchant_onboarding.sensitive_ref` | 主体资料 | PENDING_LEGAL_REVIEW | 依法律核查 | 平台审核 | 仅引用，不存 raw PII |
| 审核事件 | `merchant_onboarding_event`（0030） | 审核追溯 | PENDING_LEGAL_REVIEW | 审计期 | 平台/审计 | append-only |

## 4. 安全审计（SEC，0030）

| 数据类 | 存储位置 | purpose | legal_basis | retention | recipient | 说明 |
|---|---|---|---|---|---|---|
| 安全事件 | `auth_security_event`（0030） | 身份/授权/配置审计 | PENDING_LEGAL_REVIEW | 审计期 | 安全/审计 | actor/action/result/reason/request-id；无密码/token/签名URL/PAN；IP 仅摘要 |

## 5. 数据主体请求状态（工程骨架）

| 请求类型 | 当前状态 | 说明 |
|---|---|---|
| 访问/更正 | 可按目录定位 | 本目录提供工程定位能力 |
| 导出 | `NOT_SUPPORTED_IN_SOURCE_IMPL`（identity 域） | 需法务保留规则+受控对象存储授权后实现，保持 E |
| 删除 | 删除请求 API 存在（identity），法定保留项不被抹除 | 需逐市场法律确认 |
| 同意撤回 | consent 字段可记录，撤回流程未自动化 | 需产品/法务决策 |

## 6. 明确不写入的内容（SEC-004/005）

- 不输出任何密钥、Token、密码、身份文件原文、完整卡号/CVV。
- IP 仅存 SHA-256 摘要；审计日志字段白名单见 `auth_security_event` 表定义。
- 所有导出/日志/备份抽查遵守上述禁记字段。
