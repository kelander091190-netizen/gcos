# 统一平台审计数据模型与 API 设计（Phase 3.1 待批准）

任务编号：`GCOS-COMMERCIAL-V1-PHASE3-1-OPERATIONAL-P0-DECISION-001`

状态：`PENDING FOUNDER DECISION`。本文只定义拟议设计，不代表已实施。

## 1. 现状

| 来源 | 表 | 当前读取方式 | 问题 |
|---|---|---|---|
| 平台运营 | `platform_audit_log` | `gcos_platform_audit_list(p_token_hash, p_limit)` | 无 source/tenant/actor/action/time 过滤，无 cursor |
| 财务 | `financial_audit_log` | 无平台统一 API | app 角色不可直读 |
| 退款 | `refund_audit_log` | 无平台统一 API | app 角色不可直读 |
| KYB | 写入 `financial_audit_log` | 混在财务审计中 | 前端无来源识别；0026 decide 缺 `reasonCode` |

证据：

- `infrastructure/db/0007_platform_admin.sql:69-79,384-398`
- `infrastructure/db/0024_financial_ledger.sql:481-498,594-601`
- `infrastructure/db/0025_refund_lifecycle.sql:338-356`
- `infrastructure/db/0026_commercial_v1_operations.sql:242-250`
- `apps/api/src/platform/platform.service.ts:132-133`

## 2. 设计原则

1. 不向 `gcos_app` 或平台前端授予任何审计底表 SELECT。
2. 不改 `gcos_platform_audit_list(TEXT, INT)` 签名；新增统一函数。
3. 不修改审计底表、RLS、immutability trigger 或历史记录。
4. 只做只读投影；统一函数不得 INSERT/UPDATE/DELETE。
5. 权限沿用 Phase 2 已批准的 `platform:audit:read`（OWNER/ADMIN）。
6. 使用 keyset cursor，避免大表 OFFSET 漂移。
7. KYB 是逻辑来源，不是新底表；由 `financial_audit_log` 中的 KYB 动作投影。

## 3. 拟议 DEFINER 函数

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

- Language：`plpgsql`
- Volatility：`STABLE`
- Security：`SECURITY DEFINER`
- Owner：`gcos_commercial_v1_definer`
- `search_path = pg_catalog, public, pg_temp`
- 权限门：

```sql
v_actor := public.gcos_platform_require(p_token_hash, 'platform:audit:read');
```

- `p_limit` 收敛到 `1..500`；超限 fail-closed，不静默放大。
- `p_source` 白名单：`PLATFORM | FINANCIAL | REFUND | KYB`。
- 所有文本过滤使用精确/前缀匹配策略，禁止用户输入进入动态 SQL。
- `p_after` 为 opaque cursor；解析失败返回 `PLATFORM_AUDIT_CURSOR_INVALID`。

## 4. 统一返回模型

单条记录：

```json
{
  "source": "KYB",
  "auditId": "01J...",
  "tenantId": "01J...",
  "actorId": "01J...",
  "actorRole": "OWNER",
  "actorType": "PLATFORM",
  "action": "MERCHANT_REVIEW_DECIDE",
  "targetTable": "merchant_review",
  "targetId": "01J...",
  "reasonCode": "DOCUMENT_INVALID",
  "beforeDigest": null,
  "afterDigest": "sha256...",
  "evidenceSha256": null,
  "requestId": "req-...",
  "createdAt": "2026-12-05T...Z",
  "cursor": "opaque"
}
```

所有字段在所有来源中都必须存在；无对应值时为 `null`，不得编造。

## 5. 来源映射

| 统一字段 | `PLATFORM` | `FINANCIAL` / `KYB` | `REFUND` |
|---|---|---|---|
| `source` | `PLATFORM` | `FINANCIAL`；KYB 动作映射为 `KYB` | `REFUND` |
| `auditId` | `id` | `audit_id` | `audit_id` |
| `tenantId` | `null` | `tenant_id` | `tenant_id` |
| `actorId` | `actor_user_id` | `actor_id` | `actor_id` |
| `actorRole` | `actor_role::text` | `null`（financial 无 role 字段） | `actor_type` |
| `actorType` | `PLATFORM_SESSION`（由 actor_source 判断） | `PLATFORM` 或 `TENANT` 未知时 `null` | `BUYER` / `PLATFORM` |
| `action` | `action_type` | `action` | `action` |
| `targetTable` | `target_type` | `target_table` | `refund_request` |
| `targetId` | `target_id` | `target_id` | `refund_id` |
| `reasonCode` | `reason` | `reason_code` | `reason_code` |
| `beforeDigest` | `null` | `before_digest` | `null` |
| `afterDigest` | `null`（`result` 另置 result 字段或 reason） | `after_digest` | `null` |
| `evidenceSha256` | `null` | `null` | `evidence_sha256` |
| `requestId` | `operation_ref` | `request_id` | `request_id` |
| `createdAt` | `created_at` | `recorded_at` | `created_at` |

### 5.1 KYB 来源判定

满足任一条件映射为 `KYB`：

- `action LIKE 'MERCHANT_REVIEW%'`
- `target_table = 'merchant_review'`

其余 `financial_audit_log` 行为 `FINANCIAL`。

### 5.2 历史原因码缺口

0026 已写入的 KYB 决策审计缺少 `reasonCode`。统一函数不得编造；返回 `null`。前端显示“原因码未记录”。后继 `decide_v2` 写入的新行才包含完整原因码。

## 6. 过滤与分页

### 6.1 过滤

- `source`：精确白名单。
- `tenant_id`：精确匹配；仅对有 tenant 的来源是有效过滤。
- `actor`：精确匹配 actorId 或 actorRole，由 API 层区分参数，函数中分别处理。
- `action`：精确匹配或大小写不敏感前缀；推荐精确。
- `from` / `to`：`created_at >= p_from AND created_at <= p_to`；参数为空则不过滤。

### 6.2 Cursor

Cursor 编码三元组：

```text
(created_at, audit_id, source)
```

排序：

```sql
ORDER BY created_at DESC, audit_id DESC, source ASC
```

`p_after` 解析出上一页最后一条的三元组，使用 keyset 条件继续；不得使用 `OFFSET`。

### 6.3 稳定性

- 审计表为 append-only；历史行不可更新或删除。
- 同一 `created_at` 用 `audit_id` 打破平局。
- 同一审计 ID 理论上不会跨来源重复；仍把 `source` 纳入 cursor 保证稳定。

## 7. API 设计

### 7.1 新增端点

```text
GET /platform/audit/unified
```

Query：

```text
source=PLATFORM|FINANCIAL|REFUND|KYB
tenantId=<ULID>
actor=<ULID or role>
action=<string>
from=<ISO-8601>
to=<ISO-8601>
limit=1..500
after=<opaque cursor>
```

Response：

```ts
{
  ok: true,
  data: {
    items: UnifiedAuditItem[];
    nextCursor: string | null;
    limit: number;
  },
  requestId: string
}
```

### 7.2 权限

- Controller：`@RequirePlatform('platform:audit:read')`
- 服务端函数再次以 token hash 校验，防止绕过 controller。
- 不改 OWNER/ADMIN/SUPPORT/VIEWER 现有权限矩阵。

### 7.3 前端

- 替换 `apps/web/src/app/platform/audit/page.tsx` 的数据源为统一 API。
- 来源、租户、行动者、动作、时间为可见筛选条件。
- 空结果必须显示“无匹配记录”，不得写“审计通过”。
- “加载更多”使用 `nextCursor`。
- 不展示 token、密码、消息原文或任何秘密。

## 8. 权限与 ACL

新增函数只授予：

```text
GRANT EXECUTE ON FUNCTION public.gcos_platform_audit_unified_list(...) TO gcos_app;
REVOKE ALL ... FROM PUBLIC, gcos_test_app, gcos_financial_platform_app, gcos_refund_platform_app;
```

`gcos_commercial_v1_definer` 需要：

- `financial_audit_log` SELECT（0026 已授予）
- `platform_audit_log` SELECT（新增，仅 Definer）
- `refund_audit_log` SELECT（新增，仅 Definer）

不得授予 `gcos_app` 对上述三张表的直接 SELECT。

## 9. 风险与控制

| 风险 | 控制 |
|---|---|
| Definer 过度权限 | 只 SELECT 三张审计表；函数 STABLE；固定 search_path |
| 跨租户泄漏 | 平台权限门 + tenant filter；无 tenant 的 PLATFORM 行不返回给 merchant 角色 |
| 审计被篡改 | 不写底表；不改 trigger；历史行只读 |
| 大查询拖慢运营页 | limit cap、keyset cursor、必要时按 `(created_at)` 索引；禁止 OFFSET |
| 字段语义混淆 | 未映射字段填 null；UI 明示时间字段来源 |
| 原因码缺失被误判 | 历史缺口显式显示，不推断 |

## 10. 冻结边界确认

- 不改 `0007_platform_admin.sql`、`0024_financial_ledger.sql`、`0025_refund_lifecycle.sql`、`0026_commercial_v1_operations.sql`。
- 不改 `gcos_platform_audit_list` 签名。
- 不新增审计底表。
- 权限位沿用 `platform:audit:read`。
- 需创始人批准 DR-P31-03、DR-P31-06、DR-P31-08 后实施。

---

## 修订 R2 边界检查 — 身份资料访问审计

任务编号：`GCOS-COMMERCIAL-V1-PHASE3-1-IDENTITY-VERIFICATION-EXTENSION-001`

状态：`DESIGN ONLY / PENDING FOUNDER DECISION`

本文件原有统一审计设计保持不变。身份扩展引入的边界如下：

1. 未来统一审计新增逻辑来源 `IDENTITY`，覆盖身份案件、决策与身份资料访问。
2. `IDENTITY` 来源只投影元数据与摘要：actor、tenant、subject、case、evidence、action、purpose、result、requestId、digest、createdAt。
3. 不得投影证件号明文、出生日期明文、文件内容、原始对象 URL、token 或密钥。
4. 身份资料访问审计必须记录 `VIEW` / `DOWNLOAD` / `EXPORT` / `VERIFY` / `DELETE_REQUEST`。
5. 不向 `gcos_app` 授予身份资料表或身份审计底表直接 SELECT；未来只通过受控 DEFINER 只读函数访问。
6. 现有四个来源 `PLATFORM` / `FINANCIAL` / `KYB` / `REFUND` 的映射不变。
7. 本检查未修改任何审计函数、权限、底表或源码。
