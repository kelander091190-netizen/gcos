# Unified Audit and Permission Decision — Phase 3.1 Unified Package

任务编号：`GCOS-COMMERCIAL-V1-PHASE3-1-UNIFIED-FOUNDER-DECISION-PACKAGE-001`

关联决策：`DR-P31-03`、`DR-P31-06`、`DR-P31-08`；身份扩展关联 `DR-P31-09` 至 `DR-P31-12`

状态：`DESIGN ONLY / PENDING FOUNDER DECISION`

## 1. 审计覆盖范围

统一平台审计必须覆盖以下来源：

| 来源 | 当前/未来状态 | 数据来源 |
|---|---|---|
| `PLATFORM` | 当前已有 | `platform_audit_log` |
| `FINANCIAL` | 当前已有底表 | `financial_audit_log` |
| `REFUND` | 当前已有底表 | `refund_audit_log` |
| `KYB` | 当前为逻辑来源 | `financial_audit_log` 中 `MERCHANT_REVIEW*` 或目标表 `merchant_review` |
| `KYC / IDENTITY` | 未来逻辑来源 | 身份案件、决策、复核与身份资料访问审计；仅元数据与摘要 |

`IDENTITY` 来源在身份架构和后续实施授权通过前不得启用。启用后不得投影证件号明文、出生日期明文、文件内容、原始对象 URL、token 或密钥。

## 2. 推荐统一只读函数

建议新增 DEFINER STABLE 只读函数：

```sql
public.gcos_platform_audit_unified_list(
  p_token_hash   TEXT,
  p_source       TEXT         DEFAULT NULL,
  p_tenant_id    CHAR(26)     DEFAULT NULL,
  p_actor        TEXT         DEFAULT NULL,
  p_action       TEXT         DEFAULT NULL,
  p_from         TIMESTAMPTZ  DEFAULT NULL,
  p_to           TIMESTAMPTZ  DEFAULT NULL,
  p_limit        INT          DEFAULT 100,
  p_after        TEXT         DEFAULT NULL
) RETURNS JSONB
```

要求：

- `SECURITY DEFINER`，owner 为受控 definer 角色。
- 固定 `search_path`。
- `STABLE`，只读，不 INSERT/UPDATE/DELETE。
- 权限门：`gcos_platform_require(p_token_hash, 'platform:audit:read')`。
- `p_limit` 收敛到 `1..500`，超限 fail-closed。
- `p_source` 白名单，未知来源 fail-closed。
- 不使用动态 SQL 拼接用户输入。
- 不向 `gcos_app` 或平台前端授予任何审计底表 SELECT。

## 3. 统一返回模型

每条记录统一字段：

```text
source
auditId
tenantId
actorId
actorRole
actorType
action
targetTable
targetId
reasonCode
beforeDigest
afterDigest
evidenceSha256
requestId
createdAt
cursor
```

字段不存在时必须返回 `null`，不得编造。历史 KYB 决策缺 `reasonCode` 时，前端必须显示“原因码未记录”。

## 4. 来源映射

| 统一字段 | PLATFORM | FINANCIAL / KYB | REFUND | IDENTITY（未来） |
|---|---|---|---|---|
| source | PLATFORM | FINANCIAL 或 KYB | REFUND | IDENTITY |
| auditId | id | audit_id | audit_id | audit id |
| tenantId | 无则 null | tenant_id | tenant_id | tenant_id |
| actorId | actor_user_id | actor_id | actor_id | actor id |
| actorRole | actor_role | 无则 null | actor_type | actor role/type |
| action | action_type | action | action | identity action |
| targetTable | target_type | target_table | refund_request | subject/case/evidence |
| targetId | target_id | target_id | refund_id | subject/case/evidence id |
| reasonCode | reason | reason_code | reason_code | reason code |
| beforeDigest | null | before_digest | null | 无则 null |
| afterDigest | 无则 null | after_digest | 无则 null | 无则 null |
| evidenceSha256 | null | null | evidence_sha256 | evidence digest，仅摘要 |
| requestId | operation_ref | request_id | request_id | request_id |
| createdAt | created_at | recorded_at | created_at | created_at |

## 5. 筛选与分页

### 5.1 筛选

- `source`：精确白名单。
- `tenantId`：精确匹配，仅对有 tenant 的来源有效。
- `actor`：精确匹配 actor id 或 role，由 API 层明确区分。
- `action`：推荐精确匹配；如支持前缀，必须明确文档化。
- `from` / `to`：按统一 `createdAt` 过滤。
- 所有筛选条件必须在 UI 可见，空结果必须显示“无匹配记录”。

### 5.2 Cursor

使用 keyset cursor：

```text
(created_at, audit_id, source)
```

排序：

```sql
ORDER BY created_at DESC, audit_id DESC, source ASC
```

禁止 OFFSET 作为正式分页。非法 cursor 返回 `PLATFORM_AUDIT_CURSOR_INVALID`。

## 6. 权限矩阵

沿用 Commercial V1 Phase 2 已批准权限矩阵，不新增别名，不改变角色能力：

| 权限位 | OWNER | ADMIN | SUPPORT | VIEWER | 用途 |
|---|---:|---:|---:|---:|---|
| `platform:audit:read` | 是 | 是 | 否 | 否 | 统一审计查询 |
| `platform:merchant:read` | 是 | 是 | 是 | 是 | KYB 列表/精确查询 |
| `platform:merchant:suspend` | 是 | 是 | 是 | 否 | KYB 决策与运营暂停，controller step-up |
| `platform:refund:resolve` | 是 | 是 | 否 | 否 | UNKNOWN 恢复，专用位无 alias |

不得因为 KYC/KYB 通过新增平台权限或资金权限。

## 7. 底表与 Ledger 读取边界

严格禁止：

```text
NO_DIRECT_SELECT_PLATFORM_AUDIT_FOR_APP: REQUIRED
NO_DIRECT_SELECT_FINANCIAL_AUDIT_FOR_APP: REQUIRED
NO_DIRECT_SELECT_REFUND_AUDIT_FOR_APP: REQUIRED
NO_DIRECT_SELECT_IDENTITY_FILE_TABLES_FOR_APP: REQUIRED
NO_DIRECT_SELECT_LEDGER_BASE_TABLES_FOR_APP: REQUIRED
NO_PUBLIC_EXECUTE_ON_UNIFIED_FUNCTION: REQUIRED
```

`gcos_commercial_v1_definer` 可以仅为统一函数目的获得必要审计底表 SELECT；应用角色只通过 DEFINER 函数读取投影。

## 8. 数据最小化

统一审计仅输出可追责元数据与摘要，不输出：

- 证件号明文。
- 出生日期明文。
- 地址明文。
- 身份文件内容。
- 原始对象 URL。
- token、密码、密钥。
- 支付凭证原文。
- 可绕过权限的敏感 payload。

身份访问审计动作至少包括：

```text
VIEW / DOWNLOAD / EXPORT / VERIFY / DELETE_REQUEST
```

## 9. 冻结边界

不修改：

- `0007_platform_admin.sql` 中 `gcos_platform_audit_list` 签名。
- `0024_financial_ledger.sql`。
- `0025_refund_lifecycle.sql`。
- `0026_commercial_v1_operations.sql`。
- Phase 2 权限矩阵。
- 审计底表 RLS、trigger、immutability guard。
- PAY-SM / PAY-EI / DR-REF。

## 10. 创始人签署栏

```text
DR-P31-03（统一审计只读投影）：____________________
DR-P31-06（reasonCode 新审计完整、历史不回填）：____________________
DR-P31-08（统一筛选与 keyset cursor）：____________________

签署人：____________________
签署日期：____________________
```

空白表示 `PENDING FOUNDER DECISION`。
