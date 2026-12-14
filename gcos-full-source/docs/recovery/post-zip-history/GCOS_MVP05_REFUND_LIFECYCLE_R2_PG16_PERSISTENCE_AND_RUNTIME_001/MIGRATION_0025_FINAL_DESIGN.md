# Migration 0025 Final Design — GCOS-MVP05-REFUND-LIFECYCLE-R2-PG16-PERSISTENCE-AND-RUNTIME-001

生成时间：2026-12-03  
性质：**最终设计（DESIGN ONLY）**。本文件不是 Migration 文件，不生成 `.sql`，不执行 SQL，不连接数据库。  
拟新增文件仅在创始人书面授权 R2 实施后创建：

```text
infrastructure/db/0025_refund_lifecycle.sql
infrastructure/db/0025_refund_lifecycle.down.sql
```

隔离注册 extension 草案放置于本 R2 交付目录，不进入 `infrastructure/db/` 冻结序列：

```text
0025_REGISTRY_EXTENSION_V2.sql（实施阶段生成，step_order 27）
```

---

## 0. 设计原则

1. 不修改 0001–0024，不修改 `postgres_migration_ledger_control_v2.sql` 与 baseline extension。
2. 不改 PAY-SM / PAY-EI 冻结语义；不向 PAY-SM 增加退款转换。
3. R1 业务规则固化：9 状态、`APPROVED` 前置、占用状态集合、仅全额成功后 revoke。
4. 账务权威仍为 0024 `financial_reversal_state`；退款业务累计额来自持久化退款记录，两者相互对账。
5. 所有新表 RLS ENABLE + FORCE；平台不获得 BYPASSRLS，通过受控 DEFINER 函数与显式平台上下文访问。
6. Up 幂等可重放；Down 对非空数据 fail-closed，禁止删除退款与审计历史。
7. 真实 Provider、真实资金、结算、Payout、生产环境全部不在本设计授权内。

---

## 1. 对象总览

### 1.1 业务表（4 张）

| 表 | 用途 | 写入方式 |
|---|---|---|
| `public.refund_request` | R1 `RefundRecord` 权威持久化；金额、状态、generation、账务/Provider 事实 | 仅受控 DEFINER 函数 |
| `public.refund_status_transition` | append-only 状态转换 | 状态转换函数同事务写入 |
| `public.entitlement_revoke_task` | 全额退款后的撤销任务 | SUCCEEDED 同事务创建/幂等领取 |
| `public.refund_audit_log` | append-only 退款审计 | 所有关键动作同事务写入 |

### 1.2 支撑表（2 张）

| 表 | 用途 |
|---|---|
| `public.refund_evidence_identity` | 持久化 evidence 幂等身份；保存首摘要，允许冲突隔离 |
| `public.refund_allowed_transition` | 状态机白名单元数据；DB 函数与 R1 TypeScript 状态机双向校验 |

> `refund_allowed_transition` 是新增设计，用于避免 SQL 函数硬编码状态规则与 R1 源码漂移。R2 实施不得修改 R1 状态机语义；若表中白名单与 R1 不一致，运行态必须 fail-closed。

### 1.3 受控函数（设计签名）

| 函数 | 作用 |
|---|---|
| `public.gcos_refund_platform_visible()` | session_user 成员 + `app.refund_platform='1'` 双门槛 |
| `public.gcos_refund_assert_tenant(TEXT)` | 校验 `public.gcos_tenant_id()` 与参数一致 |
| `public.gcos_refund_immutable_guard()` | append-only 触发器守卫 |
| `public.gcos_refund_load_order_context(TEXT, TEXT)` | 服务端派生订单/商品/entitlement/quote 上下文 |
| `public.gcos_refund_insert_request(JSONB)` | 幂等创建 REQUESTED 退款单 + 初始审计 |
| `public.gcos_refund_transition(JSONB)` | generation CAS + 白名单 + 额度检查 + transition + audit |
| `public.gcos_refund_update_metadata(JSONB)` | 只改 Provider/Ledger 元数据，不推进 generation |
| `public.gcos_refund_record_evidence(JSONB)` | 首摘要不可变；冲突隔离 |
| `public.gcos_refund_append_audit(JSONB)` | 追加审计；仅受控调用 |
| `public.gcos_refund_occupancy(TEXT, TEXT)` | 从持久化记录计算某 order item 的占用额 |
| `public.gcos_refund_get(TEXT, TEXT)` | 租户内读取；平台函数另行授权 |
| `public.gcos_refund_list_by_tenant(TEXT)` | 租户内列表 |
| `public.gcos_refund_list_by_buyer(TEXT, TEXT)` | 买家列表；先校验 tenant context |
| `public.gcos_refund_platform_get(TEXT)` | 平台跨租户只读 |
| `public.gcos_refund_platform_list(TEXT)` | 平台跨租户列表 |
| `public.gcos_refund_claim_revoke_task(TEXT, TEXT)` | worker 幂等领取 revoke task |
| `public.gcos_refund_finish_revoke_task(JSONB)` | DONE / DEAD_LETTER 收敛 |

所有 DEFINER 函数：

```sql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
REVOKE ALL ... FROM PUBLIC, gcos_app, gcos_test_app
GRANT EXECUTE ONLY TO 明确授权角色
```

---

## 2. 表结构详细设计

### 2.1 `public.refund_request`

| 字段 | 类型 | 约束/说明 |
|---|---|---|
| `refund_id` | `CHAR(26)` | PRIMARY KEY；ULID；与账务 `refundId` 同源 |
| `tenant_id` | `CHAR(26)` | NOT NULL REFERENCES tenant(id)；RLS 维度 |
| `order_id` | `CHAR(26)` | NOT NULL；FK `(order_id, tenant_id)` |
| `order_item_id` | `CHAR(26)` | NOT NULL；FK `(order_item_id, tenant_id)` |
| `order_no` | `TEXT` | NOT NULL；来自订单快照 |
| `product_id` | `CHAR(26)` | NOT NULL；商品快照 |
| `buyer_ref` | `CHAR(26)` | NOT NULL；服务端从 order access 派生 |
| `amount_minor` | `BIGINT` | NOT NULL，`> 0`，`<= 9007199254740991` |
| `principal_minor` | `BIGINT` | NOT NULL，`>= amount_minor`；来自可信 quote snapshot 的 P0，供 DB 上限检查 |
| `currency` | `CHAR(3)` | NOT NULL，`^[A-Z]{3}$`，等于订单币种 |
| `reason` | `TEXT` | NOT NULL |
| `status` | `TEXT` | NOT NULL；9 状态 CHECK |
| `generation` | `INT` | NOT NULL DEFAULT 1，`>= 1`；仅业务状态转换推进 |
| `reserved_minor` | `BIGINT` | NOT NULL DEFAULT 0，`>= 0`；仅 in-flight 占用缓存，见 §3 |
| `provider_status` | `TEXT` | NOT NULL；`NONE/PENDING/SUCCEEDED/FAILED/UNKNOWN/DUPLICATE/CONFLICT` |
| `provider_refund_reference` | `TEXT` | 可空；租户内唯一 |
| `provider_fund_source` | `TEXT` | NOT NULL；沿用 R1 `ProviderFundSource` |
| `ledger_status` | `TEXT` | NOT NULL；沿用 R1 `LedgerRefundStatus` |
| `ledger_journal_id` | `CHAR(26)` | 可空；首次 posting journalId |
| `evidence_digest` | `CHAR(64)` | 可空，小写十六进制 |
| `idempotency_key` | `TEXT` | NOT NULL；申请幂等键 |
| `is_mock_refund` | `BOOLEAN` | NOT NULL DEFAULT TRUE；v1 恒为 TRUE |
| `is_full_refund` | `BOOLEAN` | NOT NULL DEFAULT FALSE |
| `cumulative_refund_minor` | `BIGINT` | NOT NULL DEFAULT 0；本次确认时的累计快照，供审计 |
| `refund_increment_minor` | `BIGINT` | NOT NULL；本次退款增量 |
| `entitlement_revoked` | `BOOLEAN` | NOT NULL DEFAULT FALSE |
| `quote_snapshot_jsonb` | `JSONB` | NOT NULL；R1 quoteSnapshot 原样持久化 |
| `original_journal_id` | `CHAR(26)` | NOT NULL；引用支付原始 journal |
| `ar_outstanding_minor` | `BIGINT` | NOT NULL DEFAULT 0 |
| `entitlement_id` | `CHAR(26)` | 可空 |
| `created_at` / `updated_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |

约束：

```text
PRIMARY KEY (refund_id)
UNIQUE (refund_id, tenant_id)
UNIQUE (tenant_id, order_item_id, idempotency_key)
UNIQUE (tenant_id, provider_refund_reference) WHERE provider_refund_reference IS NOT NULL
FK (order_id, tenant_id)      -> customer_order(id, tenant_id)
FK (order_item_id, tenant_id) -> order_item(id, tenant_id)
CHECK status IN (9 states)
CHECK amount_minor > 0 AND amount_minor <= 9007199254740991
CHECK principal_minor >= amount_minor AND principal_minor <= 9007199254740991
CHECK reserved_minor >= 0 AND reserved_minor <= amount_minor
CHECK evidence_digest ~ '^[a-f0-9]{64}$' OR evidence_digest IS NULL
CHECK is_mock_refund = TRUE   -- v1 禁止伪装真实资金
```

索引：

```text
(refund_id, tenant_id)
(tenant_id, order_id)
(tenant_id, order_item_id, status)
(tenant_id, status)
(tenant_id, created_at DESC)
(buyer_ref, created_at DESC)
(tenant_id, provider_refund_reference) WHERE provider_refund_reference IS NOT NULL
```

### 2.2 `public.refund_status_transition`

| 字段 | 类型 | 说明 |
|---|---|---|
| `transition_id` | `CHAR(26)` PK | ULID |
| `refund_id` / `tenant_id` | `CHAR(26)` | FK → refund_request(refund_id, tenant_id) |
| `from_status` | `TEXT` | 首次可空 |
| `to_status` | `TEXT` | 9 状态 |
| `actor_type` | `TEXT` | **仅 `BUYER` / `PLATFORM`**；商户无审批，worker 不写业务状态 |
| `actor_id` | `TEXT` | 操作者标识/tokenHash 派生 |
| `reason_code` | `TEXT` | 理由 |
| `evidence_sha256` | `CHAR(64)` | 可空 |
| `idempotency_key` | `TEXT` | 与申请键同源 |
| `from_generation` / `to_generation` | `INT` | CAS 证据 |
| `created_at` | `TIMESTAMPTZ` | 不可变 |

约束：

```text
UNIQUE (refund_id, idempotency_key, to_status, to_generation)
BEFORE UPDATE/DELETE -> REFUND_AUDIT_IMMUTABLE
```

### 2.3 `public.refund_evidence_identity`

| 字段 | 类型 | 说明 |
|---|---|---|
| `tenant_id` | `CHAR(26)` | RLS 维度 |
| `idempotency_key` | `TEXT` | R1 `refundEvidenceIdempotencyKey()` 字面值，不含 digest |
| `refund_id` | `CHAR(26)` | 首次绑定的退款单 |
| `provider_refund_reference` | `TEXT` | Provider/Mock 退款号 |
| `first_evidence_sha256` | `CHAR(64)` | 首次摘要，不可变 |
| `created_at` | `TIMESTAMPTZ` | 首次写入时间 |

约束：

```text
PRIMARY KEY (tenant_id, idempotency_key)
UNIQUE (refund_id, provider_refund_reference)
```

语义：

- 同键同摘要：返回首次 `refund_id` 与摘要 → DUPLICATE_NOOP。
- 同键不同摘要：不改首摘要，抛 `EVENT_ID_CONFLICT`；业务层转 `UNKNOWN` / `needs_review`。
- 不得把 digest 拼入 `idempotency_key`，否则冲突会被绕过。

### 2.4 `public.entitlement_revoke_task`

| 字段 | 类型 | 说明 |
|---|---|---|
| `task_id` | `CHAR(26)` PK | ULID |
| `refund_id` | `CHAR(26)` | NOT NULL UNIQUE；一退款一任务 |
| `tenant_id` / `order_id` / `entitlement_id` | `CHAR(26)` | 租户、订单、entitlement |
| `state` | `TEXT` | `PENDING/IN_PROGRESS/DONE/DEAD_LETTER` |
| `generation` | `INT` | task 自身 CAS |
| `attempts` | `INT` | 重试次数 |
| `lease_owner` / `lease_until` | `TEXT` / `TIMESTAMPTZ` | worker 租约 |
| `evidence_sha256` | `CHAR(64)` | 触发撤销的退款证据 |
| `last_error_code` | `TEXT` | 失败原因 |
| `created_at` / `updated_at` | `TIMESTAMPTZ` | 时间戳 |

约束：

```text
UNIQUE (refund_id)
FK (refund_id, tenant_id) -> refund_request(refund_id, tenant_id)
索引 (state, lease_until), (tenant_id, refund_id)
```

### 2.5 `public.refund_audit_log`

字段：`audit_id CHAR(26) PK`、`refund_id`、`tenant_id`、`action`、`from_status`、`to_status`、`actor_type`、`actor_id`、`reason_code`、`evidence_sha256`、`idempotency_key`、`request_id`、`created_at`。

`action` 允许值：

```text
REQUEST / REVIEW / APPROVE / REJECT / SUBMIT / CONFIRM / FAIL / UNKNOWN /
CANCEL / RESOLVE / REVOKE / RESTORE / EVIDENCE_CONFLICT
```

约束：BEFORE UPDATE/DELETE → `REFUND_AUDIT_IMMUTABLE`；无硬删除路径。

### 2.6 `public.refund_allowed_transition`

| 字段 | 说明 |
|---|---|
| `from_status` / `to_status` | 状态对；`from_status` 可空表示首次 |
| `manual_only` | UNKNOWN 恢复仅平台 |
| `occupies_credit` | 目标状态是否占用额度 |

seed 必须与 R1 `REFUND_TRANSITIONS` 一致：

```text
REQUESTED -> UNDER_REVIEW / REJECTED / CANCELLED
UNDER_REVIEW -> APPROVED / REJECTED
APPROVED -> PROCESSING / CANCELLED
PROCESSING -> SUCCEEDED / FAILED / UNKNOWN
UNKNOWN -> PROCESSING / SUCCEEDED / FAILED (manual_only)
其他状态 -> 无出边
```

---

## 3. 额度、累计与 `reserved_minor` 语义

为避免双重计数，R2 明确采用单一权威公式：

```text
occupied_minor(refund_id) =
  amount_minor, IF status IN ('APPROVED','PROCESSING','UNKNOWN','SUCCEEDED')
  0,            OTHERWISE

refundable_minor(order_item) =
  order_item.amount_minor
  - SUM(occupied_minor for all refunds of this order_item)
```

`reserved_minor` 只是 in-flight 诊断字段：

```text
APPROVED / PROCESSING / UNKNOWN -> reserved_minor = amount_minor
SUCCEEDED / FAILED / REJECTED / CANCELLED -> reserved_minor = 0
```

不得把 `reserved_minor` 再累加到 `occupied_minor`，否则会导致重复扣减。

上限检查（申请与批准均执行）：

```text
occupied_minor + candidate.amount_minor <= order_item.amount_minor
occupied_minor + candidate.amount_minor <= candidate.principal_minor
```

`principal_minor` 来自可信 quote snapshot / 原始 journal，不接受调用方任意传入。

---

## 4. Up 设计（实施阶段）

顺序：

1. 前置断言：
   - `gcos_app`、`gcos_test_app` 存在。
   - `public.gcos_tenant_id()` 存在。
   - 0024 依赖对象存在（`journal`、`financial_reversal_state`）。
   - 不得允许 `gcos_app` / `gcos_test_app` 成为任何新增平台 reader 的成员。
2. 创建专用 owner 与平台角色：
   - `gcos_refund_owner`：NOLOGIN / NOSUPERUSER / NOBYPASSRLS / NOINHERIT。
   - `gcos_refund_platform_reader`：NOLOGIN / NOBYPASSRLS / NOINHERIT。
   - `gcos_refund_platform_app`：NOLOGIN / NOBYPASSRLS / NOINHERIT；仅该角色可成为 reader 成员。
3. 创建上下文与守卫函数。
4. 创建 6 张表、约束、索引、状态白名单 seed。
5. ENABLE + FORCE RLS，创建策略。
6. 创建 append-only 触发器。
7. 创建业务 DEFINER 函数。
8. REVOKE PUBLIC，按最小权限 GRANT。
9. 全部对象幂等：`IF NOT EXISTS` / `CREATE OR REPLACE` / `DROP POLICY IF EXISTS`。

不得：

- ALTER 任何 0001–0024 表结构。
- 修改 `financial_reversal_state`、`delivery_entitlement` 数据。
- 创建 0025 权威 registry seed 行。
- 连接生产或真实资金环境。

---

## 5. Down 设计（实施阶段）

Down 必须 fail-closed：

```text
REFUND_DOWN_REFUSED_NONEMPTY
```

非空判定包含全部 6 张表。任一行存在即抛异常并回滚，不改数据。

仅空库允许 Down，严格逆序：

```text
业务 DEFINER 函数
-> append-only 触发器
-> RLS 策略
-> entitlement_revoke_task
-> refund_audit_log
-> refund_status_transition
-> refund_evidence_identity
-> refund_request
-> refund_allowed_transition
-> 守卫/上下文辅助函数
```

专用角色保留，不 DROP；避免影响其他库的潜在授权状态。Down 不得删除 0001–0024 对象，不得删除账务/entitlement 历史。

---

## 6. 幂等与注册

| 场景 | 约束 | 期望 |
|---|---|---|
| 重复申请 | `UNIQUE(tenant_id, order_item_id, idempotency_key)` | 返回首次 refundId |
| 重复确认 | `refund_evidence_identity` + 0024 财务幂等 | DUPLICATE_NOOP，首次 journalId |
| 同键不同 digest | 首摘要不可变 | EVENT_ID_CONFLICT / UNKNOWN / needs_review |
| 重复 Provider 号 | `UNIQUE(tenant_id, provider_refund_reference)` | 拒绝，不建第二笔 |
| 重复 revoke | `UNIQUE(refund_id)` + `UPDATE ... WHERE status='active'` | 幂等 DONE |
| 重复 Up | IF NOT EXISTS | 无副作用 |
| 非空 Down | fail-closed | REFUND_DOWN_REFUSED_NONEMPTY |

0025 隔离注册：

- step_order 27，延续 0023=25 / 0024=26。
- 以独立 `0025_REGISTRY_EXTENSION_V2.sql` 在隔离库经 V2 正式 ledger 函数追加 UP/DOWN 两行。
- 不改冻结权威控制 SQL。
- 报告中必须标注“隔离运行态 extension 注册”，不得写“权威 V2 注册”。

---

## 7. 安全与审计

- 所有新表 `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY`。
- 策略：

```sql
USING (
  tenant_id = public.gcos_tenant_id()
  OR public.gcos_refund_platform_visible()
)
WITH CHECK (same expression)
```

- 平台可见性双重门槛：
  - `session_user` 为 `gcos_refund_platform_reader` 成员。
  - `current_setting('app.refund_platform', true) = '1'`。
- `gcos_app` / `gcos_test_app` 不得成为平台 reader 成员；迁移前置断言检查并拒绝。
- 所有 DEFINER 固定 `search_path = pg_catalog, public, pg_temp`，对象全部 `public.*` 限定。
- 审计 append-only；状态转换与审计同事务；账务 posting 同事务；revoke task 同事务；事务后仅投递告警/通知 outbox。

---

## 8. 兼容性矩阵

| 既有对象 | R2 使用方式 |
|---|---|
| `tenant` | FK 引用，不修改 |
| `customer_order` | 只读上下文；检查 `status='paid'` |
| `order_item` | 只读上下文；行锁目标；金额上限 |
| `delivery_entitlement` | 仅全额成功后 `active -> revoked` |
| `journal` / `financial_reversal_state` | 只读引用或通过 0024 DEFINER 函数访问 |
| `gcos_tenant_id()` | 租户上下文唯一权威 |
| `gcos_app` / `gcos_test_app` | 仅获得受控函数 EXECUTE，无表直写权限 |
| PAY-SM / PAY-EI | 不改 |
| 0001–0024 / V2 控制 SQL | 不改 |

---

## 9. 设计结论

```text
MIGRATION 0025 DESIGN: COMPLETE / NOT CREATED / NOT EXECUTED
UP IDEMPOTENCY: DESIGNED
DOWN NONEMPTY FAIL-CLOSED: DESIGNED
ISOLATED REGISTRY EXTENSION: step_order 27 DESIGNED
FROZEN CONTROL SQL MODIFICATION: NONE
PRODUCTION / REAL FUNDS: NOT AUTHORIZED
```

本设计不得在没有创始人 R2 书面实施授权的情况下转化为 `.sql` 文件或运行态操作。
