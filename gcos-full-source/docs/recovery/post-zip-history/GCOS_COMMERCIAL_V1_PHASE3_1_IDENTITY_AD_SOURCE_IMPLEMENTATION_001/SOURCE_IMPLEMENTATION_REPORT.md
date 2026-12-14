# Phase 3.1 A-D Identity & KYB 源码实施报告

任务编号：`GCOS-COMMERCIAL-V1-PHASE3-1-IDENTITY-AD-SOURCE-IMPLEMENTATION-001`

## 1. 实施结论

```text
SOURCE IMPLEMENTATION: COMPLETE
SOURCE TEST ACCEPTANCE: PASS
DATABASE RUNTIME ACCEPTANCE: NOT_APPLICABLE_NO_DB_AUTHORIZATION
IDENTITY SECURITY ACCEPTANCE: PENDING_SECURITY_REVIEW
LEGAL COMPLIANCE ACCEPTANCE: PENDING_LEGAL_OPINION
COMMERCIAL V1 RELEASE READINESS: NOT READY
COMMERCIAL RELEASE STATUS: NOT READY
```

本次仅完成源码层 A-D 实施。所有新增仓储与存储均为进程内 Mock 适配器；不得描述为真实持久化、生产身份资料存储、Provider 接入或合规闭环。

## 2. A — KYB 商户自助提交、补充及重提

新增模块 `apps/api/src/identity/`，接入 `AppModule`。

### 2.1 API

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/merchant/kyb/status` | 当前 KYB 提交状态、业务标签、提交次数、最近提交时间 |
| POST | `/merchant/kyb/submissions` | 首次提交、补充、重新提交 |
| GET | `/merchant/kyb/history` | append-only 审核/提交历史 |

所有路由使用 `SessionGuard`。tenant_id、actor 与 role 仅来自服务端会话；请求体不接受 tenant_id、role、decision 或身份文件内容。

### 2.2 状态表达

数据库枚举保持 0026 五值不变：

```text
NOT_SUBMITTED / PENDING / APPROVED / REJECTED / NEEDS_INFO
```

API 业务标签由 `reviewState + submissionCount` 派生：

```text
NOT_SUBMITTED / SUBMITTED / NEEDS_INFO / RESUBMITTED / APPROVED / REJECTED
```

- 首次提交：`NOT_SUBMITTED → PENDING`，显示 `SUBMITTED`。
- `NEEDS_INFO` 后重提：`NEEDS_INFO → PENDING`，显示 `RESUBMITTED`。
- `PENDING` 中补充：保持 `PENDING`，提交次数递增，显示 `RESUBMITTED`。
- `APPROVED` / `REJECTED`：终态，商户不可重开。
- KYB 状态不改变 `tenant.status`，不自动授权支付、结算或提现。

### 2.3 前端

`apps/web/src/app/dashboard/settings/page.tsx` 增加 KYB 企业主体资料表单，并显示状态、提交次数、最近提交时间和终态提示。文案明确标注“非持久化源码实现”。

## 3. B — 企业主体、自然人主体与 PersonRelationship

新增领域类型与 Mock 仓储：

- `MerchantEntity`
- `NaturalPerson`
- `PersonRelationship`

约束：

- 一个自然人可关联多个企业。
- 一个企业可拥有多个 UBO、董事、法定代表人、授权代表。
- 同一自然人在同一企业多角色时，每个角色为独立关系记录。
- 关系包含 role、scope、validFrom、validTo、status 与审计时间。
- 自然人模型不接受完整出生日期或身份证件号，只允许 `YYYY-**` 或 `****-**` 掩码值。

商户 API：

```text
POST /merchant/identity/persons
POST /merchant/identity/relationships
GET  /merchant/identity/relationships
```

## 4. C — VerificationCase / Evidence / Decision / ReviewHistory

新增领域模型与 Mock 仓储：

- `VerificationCase`
- `VerificationEvidence`（仅元数据）
- `VerificationDecision`
- `ReviewHistory`

实现要点：

- KYB 与 KYC 案件独立；KYC 状态不进入 `merchant_review`。
- KYC 状态机：
  ```text
  NOT_REQUIRED / NOT_SUBMITTED / PENDING / NEEDS_INFO / VERIFIED / REJECTED / EXPIRED / SUSPENDED / WITHDRAWN
  ```
- 平台 KYB 决策白名单与 0026 完全一致；`APPROVED` / `REJECTED` 不可回退。
- KYC `VERIFIED` 不改变 `tenant.status`，不自动授予支付、结算或提现能力。
- `ReviewHistory` 只有 append 路径，无 update/delete 路径。
- 每次 KYB 提交生成确定性 SHA-256 元数据摘要，但明确不是 Provider 证明。

商户 API：

```text
POST /merchant/identity/cases
GET  /merchant/identity/cases
GET  /merchant/identity/cases/:caseId/history
```

平台决策仅通过领域服务 `recordVerificationDecision` 暴露，要求 `PLATFORM_OWNER` 或 `PLATFORM_ADMIN`，本轮不新增平台 HTTP 路由。

## 5. D — 身份资料独立安全域

新增：

- `IdentityStoragePort`
- `MockIdentityStorage`
- `IdentityObjectMetadata`
- `IdentityAccessAudit`
- `InMemoryIdentityRepository`

安全边界：

- 不复用 `file_object.purpose='product_cover'|'digital_delivery'`。
- 不进入商品 presigned download 链路。
- 身份对象只记录 metadata、SHA-256、version、size、content type、objectRef 与 policyVersion。
- `objectRef` 仅为 `mock://identity/<id>`，不生成真实 URL 或签名 URL。
- 下载请求记录审计但返回 `NOT_SUPPORTED_IN_SOURCE_IMPL`。
- 批量导出默认拒绝，结果 `BATCH_EXPORT_DISABLED`。
- 删除请求只标记 `DELETE_REQUESTED`，不执行真实删除。
- 访问审计事件：`VIEW`、`DOWNLOAD`、`EXPORT`、`VERIFY`、`DELETE_REQUEST`。
- 跨租户、跨 case、跨 purpose 访问一律 fail-closed。

商户 API：

```text
GET /merchant/identity/access-audit
```

## 6. 新增 / 修改文件

### 新增源码

```text
apps/api/src/identity/identity.types.ts
apps/api/src/identity/identity.errors.ts
apps/api/src/identity/identity.repository.ts
apps/api/src/identity/identity.dto.ts
apps/api/src/identity/identity.service.ts
apps/api/src/identity/merchant-kyb.controller.ts
apps/api/src/identity/merchant-identity.controller.ts
apps/api/src/identity/identity.module.ts
apps/api/src/identity/identity-domain.test.ts
```

### 修改源码

```text
apps/api/src/app.module.ts
apps/api/src/common/api-error.ts
apps/web/src/lib/auth-api.ts
apps/web/src/app/dashboard/settings/page.tsx
```

## 7. 明确未做的事

- 未创建、注册或执行 Migration 0027 / 0028。
- 未连接 PostgreSQL、Redis、MinIO 或任何数据库。
- 未执行 SQL，未修改 RLS、角色、权限、DEFINER。
- 未修改 Phase 2 权限矩阵。
- 未修改 PAY-SM、PAY-EI、Financial Ledger、Refund R2 冻结语义。
- 未接入 IDV Provider、支付 Provider、真实资金或生产环境。
- 未处理真实身份资料或真实证件文件。
- 未生成正式身份资料合规结论。

## 8. 测试结果摘要

```text
定向身份域测试：18 PASS / 0 FAIL
API 全量测试：518 PASS / 159 SKIPPED / 0 FAIL
Web 全量测试：113 PASS / 0 SKIPPED / 0 FAIL
全仓 typecheck：PASS
全仓 build：PASS
源码边界检查：baseline_files=100, ad_intentional_changes=4,
               frozen_checked=132, frozen_pass=132, failures=0
```

SKIPPED 项未被计入 PASS。数据库运行态、身份安全验收与法律合规验收没有因为源码测试通过而声明完成。
