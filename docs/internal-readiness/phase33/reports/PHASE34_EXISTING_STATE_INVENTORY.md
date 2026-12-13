# Phase34 现有状态盘点（Unified KYC/KYB Identity Compliance）

TASK_ID: `GCOS-PHASE33-CLOSEOUT-AND-PHASE34-READINESS-001`
盘点日期: 2026-12-13
方法: 只读读取 E 盘权威源码与数据库设计；设计文档只作为需求线索，不作为功能实现证据；未连接生产 DB、未处理真实身份资料、未调用 Provider。

## 1. 总览

GCOS 已有较完整的**身份领域源码骨架**、API 端点、加密证据存储代码与 PostgreSQL 迁移草案，但该体系尚未形成统一、可生产验证的身份合规闭环：

- 源码明确标注 `INTERNAL_SIMULATION` / `PROVIDER_VERIFICATION: NOT_PERFORMED`。
- `0028_identity_persistence.sql` 明确 `FILE CREATION ONLY -- NOT EXECUTED -- NO DATABASE CONNECTION`，且未注册权威迁移账本。
- 商户主体类型已有三种枚举，但缺少基于主体/国家/业务/风险/Provider 的统一触发规则。
- 买家 KYC 未见强制流程；`KYC_STATES` 包含 `NOT_REQUIRED`，但应被 Phase34 明确固化为“默认关闭”。
- 前端身份只读页把 KYB 状态标为 `Provider authoritative`，与后端事实标注不一致，属于必须修正的误导性文案。

## 2. 13 类必需对象现状

| # | 对象 | 已有实现 | 证据路径 | 状态 | 主要缺口 |
|---:|---|---|---|---|---|
| 1 | MerchantEntity 商户主体 | `MerchantEntity` 类型；`identity_entity` 表；商户 KYB submit 写入；binding 端口 | `identity.types.ts:113-125`；`0028_identity_persistence.sql:53-69`；`identity.service.ts:129-144` | 部分实现 | 0028 未注册/未执行；主体类型与业务类型/风险联动缺失 |
| 2 | NaturalPerson 自然人 | `NaturalPerson` 类型；`identity_person` 表；`POST merchant/identity/persons` | `identity.types.ts:131-140`；`0028:71-85`；`merchant-identity.controller.ts:37` | 部分实现 | 仅 masked birth date；无真实 KYC Provider；无买家路径 |
| 3 | UBO 最终受益所有人 | `PersonRelationshipRole` 含 UBO；`identity_person_relationship.role` CHECK 含 UBO；关系创建/列表端点 | `identity.types.ts:75-82`；`0028:87-111`；`merchant-identity.controller.ts:56/75` | 部分实现 | 无持股比例/控制权阈值校验；无多主体一致性校验 |
| 4 | Directors 董事 | 同上 role=DIRECTOR | 同上 | 部分实现 | 无董事任期/决议证据链 |
| 5 | Legal Representative 法定代表人 | 同上 role=LEGAL_REPRESENTATIVE | 同上 | 部分实现 | 无与注册文件字段的权威比对 |
| 6 | Authorized Representative 授权代表 | 同上 role=AUTHORIZED_REPRESENTATIVE | 同上 | 部分实现 | 无授权书证据、有效期强制与撤销流程 |
| 7 | KYC 自然人身份核验 | `KYC_STATES`；`openKycCase` / `submitKycCase`；KYC case 端点 | `identity.types.ts:56-67`；`identity.service.ts:392/438`；`merchant-identity.controller.ts:89`；`identity-lifecycle.controller.ts:128` | 部分实现 | `INTERNAL_SIMULATION`；无真实证件 collecting/Provider；无买家 KYC 触发策略 |
| 8 | KYB 企业及商户主体核验 | `MerchantKybController` status/submissions/supplement/resubmit/history；platform decision | `merchant-kyb.controller.ts`；`platform-identity.controller.ts:83` | 部分实现 | 平台内部模拟审核；`provider_verification: NOT_PERFORMED` |
| 9 | VerificationCase 验证案件 | `VerificationCase` 类型；`identity_case` 表；case open/list/history/decision | `identity.types.ts:156-167`；`0028:116-131` | 部分实现 | 状态机为字符串约束；Phase34 需统一个体/企业案件模型与策略版本 |
| 10 | Evidence 身份证据 | `VerificationEvidence` metadata；`identity_evidence` 表；`EncryptedIdentityDocumentStore`；AES-256-GCM | `identity.types.ts:169-183`；`0028:155-173/215-252`；`identity-document-store.ts:27-46` | 部分实现 | 无保留期/TTL；导出明确 NOT_SUPPORTED；需明确 retention 与 legal hold |
| 11 | Decision 审核决定 | `VerificationDecision`；`identity_decision`；platform decision 端点 | `identity.types.ts:185-194`；`0028:175-190`；`platform-identity.controller.ts:83` | 部分实现 | 审核权限为内部模拟；缺少理由码标准化与复核双人规则 |
| 12 | ReviewHistory 审核历史 | `ReviewHistory`；append-only trigger；history 端点 | `identity.types.ts:196-207`；`0028:191-214/416-420` | 部分实现 | 0028 未执行；Phase34 需验证 append-only 与跨租户审计 |
| 13 | IdentityAccessAudit 身份资料访问审计 | `IdentityAccessAudit`；`identity_access_audit` 表；merchant access-audit 端点 | `identity.types.ts:105-107`；`0028:253-270/391-418/433-444`；`merchant-identity.controller.ts:141` | 部分实现 | 无保留策略；需接入平台审计检索与告警 |

## 3. 触发规则现状

| 触发维度 | 当前源码状态 | 证据 | Phase34 要求 |
|---|---|---|---|
| 商户主体类型 | 仅枚举 `ENTITY / SOLE_PROPRIETOR / INDIVIDUAL_CREATOR` | `identity.types.ts:73-74`；`0028:65-66` | 建立主体类型→KYB/KYC/UBO 差异化路径 |
| 国家或地区 | 仅有 `countryCode` 字段与格式校验 | `0028:59/68`；`identity.service.ts:1068` | 接入国家/地区准入政策草案；不得自行判定法律准入 |
| 业务类型 | 未见身份触发字段 | grep 未命中 | 增加业务类型维度并 fail-closed |
| 风险等级 | 未见身份触发字段 | grep 未命中 | 增加风险等级与运营风险输入 |
| Provider 要求 | Provider 抽象为 Mock；能力 PENDING_PROVIDER_CONFIRMATION | `identity-provider.mock.ts`；`identity-lifecycle.controller.ts:203-213` | 明确哪些主体/国家/风险必须 Provider 验证；未确认不得启用 |
| 交易及运营风险 | 未见与身份核验联动 | grep 未命中 | 接入交易/争议/退款/封禁等风险信号 |
| 买家 KYC | 未见强制流程；`NOT_REQUIRED` 状态存在 | `identity.types.ts:56-67`；`identity.service.ts` 无 buyer KYC 流程 | 默认关闭；仅按明确规则触发；禁止无条件要求所有买家认证 |

## 4. 身份资料隔离存储

已有能力：

- 独立对象引用前缀 `identity-db://`，不产生公开/签名下载 URL（`identity-document-store.ts:32-46`）。
- AES-256-GCM，加密密钥只能来自 `IDENTITY_DOCUMENT_ENCRYPTION_KEY`，缺失或长度错误 fail-closed（同文件 `142-160`）。
- 文档大小、content-type 白名单、SHA-256、version、policyVersion、对象状态字段齐备。
- 批量导出被拒绝；删除为 metadata 状态转换，无硬删除路径。
- 数据库侧 `identity_encrypted_object` 与 `identity_access_audit` 独立于商品文件表，具备 FORCE RLS 与 append-only trigger。

未闭合：

- 无明确 retention/TTL 与 legal hold 策略。
- `requestIdentityExport` 源实现为 `NOT_SUPPORTED_IN_SOURCE_IMPL`（`PRD_IMPLEMENTATION_MAPPING.md` AUTH-008）。
- 0028 未执行、未注册权威账本；上述数据库承诺尚未成为可运行事实。

## 5. API 与权限现状

| 面 | 已有端点（节选） | 权限 | 事实标注 |
|---|---|---|---|
| 商户 KYB | `GET merchant/kyb/status`、`POST /submissions`、`/supplement`、`/resubmit`、`GET /history` | SessionGuard，tenant/role 来自 guard | `INTERNAL_SIMULATION` / `NOT_PERFORMED` |
| 商户身份关系 | `POST merchant/identity/persons`、`POST/GET relationships`、`POST/GET cases`、`GET access-audit` | SessionGuard | 源码标注来源实现 |
| 身份生命周期 | `POST merchant/identity/lifecycle/subjects`、`objects`、`objects/delete-request`、`objects/download-request`、`cases/:id/kyc-submission`、`cases/:id/appeal`、`GET payout-eligibility` | SessionGuard / merchant role | `NOT_SUPPORTED_IN_SOURCE_IMPL` 等明确枚举 |
| 平台审核 | `GET platform/identity/cases`、`GET history`、`POST cases/:id/decision`、`GET review-policy` | PlatformGuard + RequirePlatform | `review_authority: PLATFORM_INTERNAL_SIMULATION`，`payout_eligibility: NOT_DERIVED_FROM_IDENTITY_REVIEW` |

## 6. 前端现状与发现的新问题

`apps/web/src/app/dashboard/settings/identity/page.tsx`：

- 只接 `GET /merchant/kyb/status` 与 `GET /merchant/kyb/history`，不复制 PII。
- 第 19 行写死 Badge：`Provider authoritative`。
- 后端 `identity.types.ts:40-42` 明确 `INTERNAL_SIMULATION` / `PROVIDER_VERIFICATION = NOT_PERFORMED`；`review-policy` 端点同样明确 `PLATFORM_INTERNAL_SIMULATION`。

**独立发现（FIX_IN_PHASE34）**：前端把内部模拟 KYB 状态标为 Provider 权威，违反“不把 Mock/Sandbox 当真实 Provider”的硬边界。Phase34 必须改为 `INTERNAL_SIMULATION / NOT_LIVE / NOT_PERFORMED` 文案，或等待真实 Provider 授权后才可改权威文案。

## 7. 数据库迁移状态

| 迁移 | 文件 | 状态 |
|---|---|---|
| 0028 | `infrastructure/db/0028_identity_persistence.sql` + `.down.sql` | FILE CREATION ONLY / NOT EXECUTED / 权威账本无注册 |
| 0043 | `0043_phase20_core_persistence_and_buyer_commerce.sql` | 历史迁移；隔离库曾缺 `public.identity_entity`，未授权生产执行 |
| 0026 | `0026_commercial_v1_operations.sql` | 既有 KYB 五态 review enum 来源 |

权威账本 V2 文件与派生视图 grep 均未命中 `0028` 或 `0052/0053`；Phase B NOT AUTHORIZED。

## 8. 缺失能力完整清单（Phase34 必须覆盖）

1. 统一 MerchantEntity / NaturalPerson / UBO / Directors / Legal Representative / Authorized Representative 的完整数据模型与关系约束。
2. 个人商户与企业商户差异化身份路径与状态机。
3. KYC 与 KYB 双轨案件模型、Decision、ReviewHistory、IdentityAccessAudit 的统一策略版本。
4. 触发规则引擎：主体类型、国家/地区、业务类型、风险等级、Provider 要求、交易/运营风险；买家 KYC 默认关闭。
5. Provider 能力声明与 KYC/KYB Adapter；真实 LIVE 在未授权前 DISABLED。
6. 身份证据独立存储的 retention、legal hold、删除请求、导出限制与审计告警。
7. 0028 及 Phase34 新迁移的隔离验证、Up/Down/ReUp、RLS/FORCE/双 GUC/最小权限验证。
8. 权威迁移账本 Phase B 授权后的注册与 APPLIED 状态管理。
9. 前端事实标注修正与真实端点到页面接线；禁止 Provider authoritative 误导。
10. 浏览器 E2E：合成身份资料、隔离 API/Web/PG16、审计与下载拒绝负向场景。
11. 平台审核工作台：双人复核/理由码/申诉/历史检索；仍为内部模拟。
12. 与支付/履约/结算权限的明确隔离：身份审核通过不得自动授予资金能力。

## 9. 状态枚举口径

- **已实现**：源码存在 + 测试/API 存在 + 可在隔离环境验证。
- **部分实现**：源码/迁移草案存在，但默认未接通、未执行、未注册或仅内部模拟。
- **未实现**：源码与数据库设计均未发现。
- **外部阻塞**：需真实 Provider、真实身份资料、法律/税务/合同确认。
- **未授权**：需创始人独立书面授权（生产 DB、账本注册、在线 cutover、生产部署）。

本盘点中不存在“完整实现”的身份合规能力；最接近完整的是源码模型与 API 骨架，但均带 `INTERNAL_SIMULATION` 或未执行迁移约束。
