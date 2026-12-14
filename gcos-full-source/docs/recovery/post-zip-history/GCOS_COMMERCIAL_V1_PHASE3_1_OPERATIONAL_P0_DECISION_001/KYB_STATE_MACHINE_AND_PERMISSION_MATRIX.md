# KYB 状态机、业务标签与权限矩阵（Phase 3.1 待批准设计）

任务编号：`GCOS-COMMERCIAL-V1-PHASE3-1-OPERATIONAL-P0-DECISION-001`

状态：`PENDING FOUNDER DECISION`。本文只定义拟议设计，不代表已实施。

## 1. 设计原则

1. 不修改 `0026_commercial_v1_operations.sql` 中已验收的枚举、表、RLS policy、函数签名和 Phase 2 权限矩阵。
2. 用户提出的六个业务状态由“持久化枚举 + 提交轮次 + 审计事件”共同表达，不直接把枚举改成六个值。
3. KYB 审核与运营状态彻底分离：
   - `tenant.status` 仍是店铺可用性与商户运营的权威状态；
   - `merchant_review.state` 只表达 KYB 结果；
   - `APPROVED` 不自动激活租户。
4. 商户只能提交自己的资料；平台决策必须绑定 platform session、权限位、step-up 和原因码。
5. 所有状态变化必须可审计，审计写入与状态写入在同一事务。

## 2. 持久化状态与业务标签映射

### 2.1 数据库持久化枚举（保持 0026 不变）

```sql
NOT_SUBMITTED
PENDING
NEEDS_INFO
APPROVED
REJECTED
```

### 2.2 对外业务标签

| 对外标签 | 持久化条件 | 含义 |
|---|---|---|
| `NOT_SUBMITTED` | `state='NOT_SUBMITTED'` | 已初始化 KYB 行，但商户尚未提交 |
| `SUBMITTED` | `state='PENDING'` 且 `submission_count<=1` | 首次提交，等待平台审核 |
| `NEEDS_INFO` | `state='NEEDS_INFO'` | 平台要求补充资料 |
| `RESUBMITTED` | `state='PENDING'` 且 `submission_count>1` | 按平台要求补充后重新提交 |
| `APPROVED` | `state='APPROVED'` | KYB 通过，终态；不改变运营状态 |
| `REJECTED` | `state='REJECTED'` | KYB 拒绝，终态；本阶段不开放申诉 |

### 2.3 为什么不用数据库枚举新增 `SUBMITTED` / `RESUBMITTED`

- PostgreSQL enum 值不能通过简单 Down 安全移除；若新增字面值，回滚通常需要重建类型或保留不可逆值。
- 0026 的 `gcos_platform_merchant_review_decide` 已验收并冻结；新增枚举值会要求替换 decide 白名单，扩大冻结边界。
- 业务上“首次提交”与“重新提交”本质上是同一待审状态的不同轮次，`submission_count` 更准确。
- 通过 API 标签和审计 action 可以同时满足展示与审计需求。

若创始人坚持数据库中必须出现字面枚举值，则采用替代方案 B，需单独批准枚举扩展、后继 decide 函数、不可逆风险与 Down 策略。

## 3. 状态转移矩阵

| 当前状态 | 动作 | 角色 | 目标状态 | 允许的额外条件 | 审计动作 |
|---|---|---|---|---|---|
| 无行 | ensure | 注册事务（系统） | `NOT_SUBMITTED` | tenant 存在、未删除、当前 tenant/user 上下文一致 | 不单独写 KYB 审计 |
| `NOT_SUBMITTED` | submit | 商户 OWNER | `PENDING` / 标签 `SUBMITTED` | `submission_count=0→1` | `MERCHANT_REVIEW_SUBMIT` |
| `NEEDS_INFO` | resubmit | 商户 OWNER | `PENDING` / 标签 `RESUBMITTED` | `submission_count+1`，必须提供补充说明 | `MERCHANT_REVIEW_RESUBMIT` |
| `PENDING` | approve | 平台 | `APPROVED` | `platform:merchant:suspend` + step-up + reasonCode | `MERCHANT_REVIEW_DECIDE` |
| `PENDING` | reject | 平台 | `REJECTED` | 同上 | `MERCHANT_REVIEW_DECIDE` |
| `PENDING` | needs_info | 平台 | `NEEDS_INFO` | 同上，reasonCode 必填 | `MERCHANT_REVIEW_DECIDE` |
| `NEEDS_INFO` | reject | 平台 | `REJECTED` | **本推荐不允许**：0026 白名单仅 `NEEDS_INFO→PENDING` | 无 |
| `APPROVED` | 任意写入 | — | — | 禁止，终态 | 无 |
| `REJECTED` | 任意写入 | — | — | 禁止，终态；申诉需另行批准 | 无 |
| 未知租户 | decide | 平台 | — | fail-closed：`COMMERCIAL_V1_REVIEW_TENANT_UNKNOWN` | 无 |

### 3.1 与 0026 白名单的一致性

推荐状态转移完全落在 0026 已验收白名单内：

- `NOT_SUBMITTED → PENDING`
- `PENDING → APPROVED | REJECTED | NEEDS_INFO`
- `NEEDS_INFO → PENDING`

后继 `submit` 函数执行前两条中的商户侧入口；平台 decide 不再新增数据库状态语义。

## 4. 拟议数据库对象

### 4.1 附加列（后继 Migration）

```sql
ALTER TABLE public.merchant_review
  ADD COLUMN IF NOT EXISTS submission_count INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_submitted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_submission_note TEXT;
```

### 4.2 注册事务 ensure 函数

```sql
public.gcos_merchant_review_ensure(p_tenant_id CHAR(26)) RETURNS void
```

要求：

- `SECURITY DEFINER`, owner `gcos_commercial_v1_definer`，固定 `search_path`。
- `p_tenant_id = public.gcos_tenant_id()`。
- `EXISTS (SELECT 1 FROM membership WHERE tenant_id=p_tenant_id AND user_id=public.gcos_user_id() AND role='MERCHANT_OWNER')`。
- `INSERT ... ON CONFLICT (tenant_id) DO NOTHING`。
- 由 `auth.service.register()` 在现有事务内、tenant 与 membership 插入之后调用。
- 不向 `gcos_app` 提供表 INSERT/UPDATE/DELETE。

### 4.3 商户提交函数

```sql
public.gcos_merchant_review_submit(
  p_tenant_id       CHAR(26),
  p_note            TEXT,
  p_policy_version  INT DEFAULT 1
) RETURNS JSONB
```

要求：

- 校验 tenant 上下文与 `MERCHANT_OWNER` 身份。
- `SELECT ... FOR UPDATE` 锁定该租户行。
- 仅允许 `NOT_SUBMITTED→PENDING` 或 `NEEDS_INFO→PENDING`。
- 写入 `submission_count = submission_count + 1`、`last_submitted_at=now()`、`last_submission_note=NULLIF(p_note,'')`。
- 清空 `reviewer_user_id`、`reviewed_at`；保留或清空 `reason_code` 需创始人确认。推荐保留上一轮 `reason_code` 到审计，不在当前字段保留，以免商户页面误认为仍待补充。
- 在 `financial_audit_log` 写 tenant-scoped KYB 审计：
  - `action = MERCHANT_REVIEW_SUBMIT | MERCHANT_REVIEW_RESUBMIT`
  - `targetTable = merchant_review`
  - `targetId = tenant_id`
  - `reasonCode = SUBMITTED | RESUBMITTED`
  - `policyVersion = p_policy_version`
  - `actorId = gcos_user_id()`
- 返回：`tenantId, state, displayState, submissionCount, reasonCode, updatedAt`。

### 4.4 平台精确查询函数

```sql
public.gcos_platform_merchant_review_get(
  p_token_hash TEXT,
  p_tenant_id  CHAR(26)
) RETURNS JSONB
```

- 权限：`platform:merchant:read`。
- 不使用 100 条 list 的 `find` 逻辑。
- 未找到时返回明确错误 `COMMERCIAL_V1_REVIEW_TENANT_UNKNOWN` 或空对象；API 层必须区分“无 KYB 行”和“无权限”。

### 4.5 平台决策后继函数

```sql
public.gcos_platform_merchant_review_decide_v2(
  p_token_hash       TEXT,
  p_tenant_id        CHAR(26),
  p_decision         TEXT,
  p_reason_code      TEXT,
  p_reviewer_user_id CHAR(26)
) RETURNS JSONB
```

- 与 0026 原函数参数一致，只改函数名与审计 payload。
- 保留 0026 的状态白名单、actor 校验、step-up controller 前置、token-hash 权限门。
- 审计 payload 必须包含：
  - `reasonCode = NULLIF(p_reason_code,'')`
  - `submissionCount`（从行读取）
  - `policyVersion`
- 旧 `gcos_platform_merchant_review_decide` 保留兼容，不再由 API 主路径调用。

## 5. API 契约（拟议）

### 5.1 商户

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| GET | `/merchant/review/status` | 商户会话 | 返回 operational_status、review_state、display_state、reason_code、submission_count |
| POST | `/merchant/review/submit` | 商户 OWNER | 从 `NOT_SUBMITTED/NEEDS_INFO` 提交或重提；幂等键建议 `tenantId + submissionCount` |

`MerchantReviewStatusView` 拟议字段：

```ts
{
  tenant_id: string;
  operational_status: string;
  review_decision: string | null;
  display_state: 'NOT_SUBMITTED' | 'SUBMITTED' | 'NEEDS_INFO' | 'RESUBMITTED' | 'APPROVED' | 'REJECTED';
  reason_code: string | null;
  submission_count: number;
  last_submitted_at: string | null;
  review_decision_source: 'MERCHANT_REVIEW' | 'NOT_SUBMITTED' | 'NOT_IMPLEMENTED';
  note: string;
}
```

### 5.2 平台

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| GET | `/platform/merchant-reviews` | `platform:merchant:read` | 保留现有列表 |
| GET | `/platform/merchant-reviews/:tenantId` | `platform:merchant:read` | 新增精确查询 |
| POST | `/platform/merchant-reviews/:tenantId/decide` | `platform:merchant:suspend` + step-up | 改调用 decide_v2 |

## 6. 权限矩阵

### 6.1 商户侧

| 角色 | 读自己 KYB 状态 | 提交/重提 | 查看原因码 | 说明 |
|---|---:|---:|---:|---|
| `MERCHANT_OWNER` | 是 | 是 | 是 | 唯一允许提交者 |
| `MERCHANT_STAFF` | 是 | 否 | 是 | 只读，避免资料提交责任不清 |
| `MERCHANT_FINANCE` | 是 | 否 | 是 | 只读 |
| 未认证 / 跨租户 | 否 | 否 | 否 | `TENANT_ACCESS_DENIED` |

### 6.2 平台侧（沿用 Phase 2 矩阵，不新增别名）

| 权限位 | OWNER | ADMIN | SUPPORT | VIEWER | 说明 |
|---|---:|---:|---:|---:|---|
| `platform:merchant:read` | 是 | 是 | 是 | 是 | KYB 列表/精确查询 |
| `platform:merchant:suspend` | 是 | 是 | 是 | 否 | KYB 决策与运营暂停；controller password step-up |
| `platform:audit:read` | 是 | 是 | 否 | 否 | 统一审计，不用于 KYB 决策 |
| `platform:refund:resolve` | 是 | 是 | 否 | 否 | 与 KYB 无关，保持不变 |

## 7. 审计与 UI 要求

- 商户页必须展示：当前业务标签、原因码、提交轮次、平台审核时间、审核人。
- `NEEDS_INFO` 页面必须明确“补充后重新提交”，不能只显示静态状态。
- `APPROVED` 不能显示“店铺已启用”；运营状态另取 `tenant.status`。
- `REJECTED` 必须说明本阶段不可申诉，避免用户反复提交。
- 平台页按 tenant 精确加载，不使用 100 条截断列表推断。
- 统一审计页把 `MERCHANT_REVIEW_*` 映射为 `KYB` 来源。

## 8. 冻结边界确认

本设计不修改：

- `0026_commercial_v1_operations.sql` 文件及其已验收函数签名。
- `0001_auth_tenant.sql` 的 tenant 注册结构；只在应用层事务中增加一个 DEFINER 调用。
- Phase 2 权限矩阵与 `platform:refund:resolve` 专用位规则。
- `merchant_review` 的 PRIMARY KEY、FORCE RLS、tenant policy 或 `APPROVED` 不改变 `tenant.status` 的语义。

实施前仍需创始人批准 DR-P31-01、DR-P31-05、DR-P31-06。

---

## 修订 R2 边界检查 — 身份核验扩展

任务编号：`GCOS-COMMERCIAL-V1-PHASE3-1-IDENTITY-VERIFICATION-EXTENSION-001`

状态：`DESIGN ONLY / PENDING FOUNDER DECISION`

本文件原有 KYB 状态机与权限矩阵保持不变。身份扩展引入的边界如下：

1. `merchant_review` 仅承载企业层 KYB 摘要，不承载自然人 KYC 状态。
2. `SUBMITTED` / `RESUBMITTED` 仍只表示企业资料提交轮次，不表示任何自然人已通过身份核验。
3. UBO、董事、法定代表人、授权代表的核验状态必须位于独立 NaturalPerson / Relationship / VerificationCase 模型。
4. 商户 OWNER 可提交企业 KYB 资料，不等于可提交或查看其他自然人完整身份文件；身份文件访问按 case/purpose 授权。
5. KYB APPROVED 仍不改变 `tenant.status`，也不自动授权支付、结算或提现。
6. Phase 2 权限矩阵不变；身份审核权限不得借用 `platform:refund:resolve` 或现有资金权限。

本检查未修改任何状态、权限表、函数或源码。
