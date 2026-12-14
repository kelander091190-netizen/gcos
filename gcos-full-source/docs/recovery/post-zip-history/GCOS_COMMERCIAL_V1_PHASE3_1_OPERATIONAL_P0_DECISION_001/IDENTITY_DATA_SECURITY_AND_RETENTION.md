# 身份资料安全、隐私与保留策略（Design Only）

任务编号：`GCOS-COMMERCIAL-V1-PHASE3-1-IDENTITY-VERIFICATION-EXTENSION-001`

文档版本：`REV-R2-20261204`

状态：`DESIGN ONLY / PENDING FOUNDER DECISION / LEGAL OPINION REQUIRED`

关联决策：DR-P31-11

## 1. 适用范围

本文覆盖未来 KYB/KYC 体系中的：

- 企业证明资料；
- 自然人身份证明资料；
- 地址证明、授权书、公司章程、股权结构证明；
- Provider 返回的核验结果与摘要；
- 身份核验案件、决策、复核与访问审计元数据。

本文不覆盖普通数字商品文件。身份文件不得复用商品文件存储与下载交付体系。

## 2. 现有商品文件体系为何不适用

源码事实：

- `infrastructure/db/0003_file_object.sql:19`：`purpose` 仅允许 `product_cover`、`digital_delivery`。
- `apps/api/src/files/file.service.ts`：围绕商品文件上传、扫描、版本化、授权下载与附件校验。
- 商品文件可进入数字交付、 presigned download 和买家下载链路。

因此：

```text
IDENTITY_DOCUMENTS_USE_PRODUCT_FILE_STORAGE: FORBIDDEN
IDENTITY_DOCUMENTS_USE_PUBLIC_DOWNLOAD_PATH: FORBIDDEN
```

身份资料必须使用独立存储桶/独立前缀/独立密钥/独立元数据表和独立访问控制。

## 3. 数据分类

| 类别 | 示例 | 敏感级别 | 默认可见性 |
|---|---|---|---|
| 企业基础资料 | 企业名、注册号、注册地 | 中 | 商户本人、授权平台人员 |
| 自然人基础身份 | 姓名、出生日期、国籍 | 高 | 案件相关人员 |
| 证件标识 | 证件号、护照号 | 极高 | 默认脱敏，仅受控流程可见 |
| 身份文件 | 证件影像、授权书、章程 | 极高 | 默认仅审核必要人员 |
| 核验结果 | VERIFIED / REJECTED、reason code | 高 | 平台运营与审计 |
| 证据摘要 | SHA-256、object version、policy version | 中 | 可进入审计 |
| 访问审计 | 谁在何时为何访问 | 高 | 平台审计角色 |

## 4. 存储隔离设计

### 4.1 对象存储

拟议：

- 独立 bucket 或独立前缀：`identity-evidence/<env>/<tenant>/<case>/`
- 不与 `digital_delivery`、`product_cover` 共享 bucket policy；
- 不生成公开或长期 presigned URL；
- 启用版本控制、对象锁或等价不可变机制；
- 存储端加密与服务端加密均需评估；
- 按环境隔离 dev/test/staging/prod；
- 不使用真实身份资料做测试数据。

### 4.2 数据库元数据

拟议独立表族：

- `identity_subject`
- `identity_relationship`
- `verification_case`
- `verification_evidence`
- `verification_decision`
- `identity_review_history`
- `identity_access_audit`

不得直接写入：

- `file_object`；
- `product` 关联字段；
- `delivery_entitlement`；
- `merchant_review` 的单一字段。

## 5. 加密设计

### 5.1 传输中

- 全链路 TLS；
- 管理端与服务端调用强制认证；
- 禁止明文 HTTP；
- 禁止把证件号或文件内容放入 URL、query string、日志或错误消息。

### 5.2 静态

- 对象存储服务端加密；
- 应用层信封加密；
- 主密钥由 KMS 或等价受控密钥服务管理；
- 按环境分离密钥；
- 按租户或案件的数据密钥隔离为可选增强；
- 密钥轮换不得破坏证据可验证性，需保留历史 key id 与摘要。

### 5.3 摘要与完整性

每个证据文件记录：

- `sha256`
- `object_version_id`
- `size_bytes`
- `content_type`
- `encrypted_flag`
- `key_id` 或 `key_ref`
- `uploaded_by`
- `case_id`
- `created_at`
- `policy_version`

摘要用于完整性校验，不替代电子签名或法律证据效力。

## 6. 访问控制

### 6.1 最小权限原则

| 角色/系统 | 可访问 |
|---|---|
| 商户 OWNER | 提交自己租户资料；查看脱敏状态与原因码 |
| 商户 STAFF/FINANCE | 默认只读脱敏状态；不能下载身份证明 |
| 平台审核 OWNER/ADMIN | 按案件需要访问必要文件；访问必须审计 |
| 平台 SUPPORT | 仅脱敏元数据；如需查看文件需 step-up 与明确授权 |
| 平台 VIEWER | 不访问身份文件 |
| 应用服务 | 只通过受控接口访问，不持有通用对象读权限 |
| Provider（未来） | 仅在合法合同、明确范围和最小化原则下 |
| PUBLIC | 无权限 |

### 6.2 强制控制

- 默认拒绝；
- 按 case/subject/relationship 授权，不按“商户全部文件”授权；
- 预览与下载分别授权；
- 下载链接短时、单次或受限；
- 每次访问写 `identity_access_audit`；
- 非审核目的访问必须拒绝；
- 批量导出默认禁用。

### 6.3 与应用角色/DEFINER 的关系

当前不修改任何 DB 角色或 DEFINER。未来若新增受控读取函数，必须：

- token-hash 或平台会话校验；
- 固定 `search_path`；
- 最小 SELECT 权限；
- 不向 app 角色授予身份文件对象直接读权限；
- 不向 PUBLIC 授权；
- 访问审计与状态写入一致。

## 7. 脱敏展示

| 字段 | 默认展示 | 受控完整查看 |
|---|---|---|
| 姓名 | 姓 + 名首字或按策略 | 审核必要人员 |
| 证件号 | 仅后 4 位或哈希前缀 | 严格审批与审计 |
| 出生日期 | 年份或 `****` | 严格审批与审计 |
| 地址 | 城市/地区 | 严格审批与审计 |
| 文件内容 | 不展示 | 审核界面按需预览 |
| 核验结果 | 状态与原因码 | 授权人员 |

日志、错误响应、前端埋点不得包含完整证件号、文件内容或原始文件 URL。

## 8. 访问审计设计

所有身份资料访问必须记录：

- actor id / actor role / actor type；
- tenant id；
- subject id；
- case id；
- evidence id；
- action：`VIEW` / `DOWNLOAD` / `EXPORT` / `VERIFY` / `DELETE_REQUEST`；
- purpose；
- request id；
- result；
- evidence digest；
- created_at。

审计事件未来应进入统一审计的 `IDENTITY` 来源。不得把完整身份文件内容写入审计。

## 9. 生命周期与过期

| 阶段 | 行为 |
|---|---|
| 提交 | 生成 evidence 元数据、摘要、版本 |
| 审核中 | 只读必要资料，记录访问 |
| 通过 | 记录 decision 与 policy version |
| 资料变更 | 新建 case，不覆盖历史证据 |
| 过期 | case 状态 `EXPIRED`，关系或权限要求重新核验 |
| 撤销授权 | `WITHDRAWN` / `REVOKED`，停止使用 |
| 风险暂停 | `SUSPENDED`，不删除证据 |
| 删除请求 | 进入受控流程，不直接硬删 |

## 10. 保留与删除策略

具体期限 `LEGAL_OPINION_REQUIRED`。设计原则：

1. 按资料类型、法域、业务关系和 Provider 合同分别定义保留期；
2. 到期前进入复核；
3. 保留期内不得因为用户点击删除而直接硬删；
4. 删除请求必须记录身份、范围、理由和执行结果；
5. 法律保全或争议冻结优先于普通删除；
6. 删除文件时保留最小审计元数据，不保留文件内容；
7. 加密删除可采用 crypto-shredding，但必须保留可审计证据；
8. 备份中的身份文件删除策略需与备份制度兼容，不得单独承诺即时全网删除。

## 11. 导出与跨境传输

- 默认禁止批量导出；
- 单案导出需审批、purpose、审计和加密；
- 跨境传输必须取得法律依据；
- 不得把身份文件同步到普通业务备份、分析库、日志系统或测试环境；
- 未来 Provider 传输必须最小化字段，且由合同和技术评估授权；
- 状态：`CROSS_BORDER_TRANSFER_LEGAL_BASIS: PENDING LEGAL OPINION`。

## 12. 异常与泄露响应

触发事件：

- 非授权访问；
- 异常批量预览/下载；
- 摘要不一致；
- 密钥异常使用；
- Provider 数据泄露通知；
- 客户删除/更正请求异常。

响应：

1. 立即撤销相关访问；
2. 保全审计与证据元数据；
3. 不修改或删除历史审计；
4. 通知法务/合规负责人；
5. 评估是否暂停相关 KYB/KYC 决策；
6. 不得在未授权情况下对外披露。

## 13. 冻结边界确认

本文不修改现有 MinIO 商品文件体系、支付、结算、资金、退款、RLS、角色或 DEFINER。身份资料处理在本文阶段完全不启动。

最终状态：`DESIGN ONLY / PENDING FOUNDER DECISION / LEGAL OPINION REQUIRED`。
