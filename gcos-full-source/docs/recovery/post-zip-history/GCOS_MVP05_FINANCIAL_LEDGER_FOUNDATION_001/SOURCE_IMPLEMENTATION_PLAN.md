# GCOS MVP-05 财务 Ledger 源码实施准备

任务编号：`GCOS-MVP05-FINANCIAL-LEDGER-FOUNDATION-001`  
文档状态：IMPLEMENTATION READY DESIGN / SOURCE NOT IMPLEMENTED / MIGRATION NOT EXECUTED  
说明：本文件与 `MIGRATION_DRAFT_0024_FINANCIAL_LEDGER.sql`、`MIGRATION_DRAFT_0024_FINANCIAL_LEDGER.down.sql` 仅为后续授权实施的设计草案。当前任务不创建源码文件、不执行 SQL、不连接数据库、不修改冻结 Migration 或 V2 Ledger 控制文件。

---

## 1. 模块目录与职责

```text
apps/api/src/financial-ledger/
├── domain/
│   ├── money.ts                    # minor units、币种校验、舍入策略类型
│   ├── account.ts                  # Chart of Accounts 模型
│   ├── financial-event.ts          # 不可变事实事件模型
│   ├── journal.ts                  # journal / journal_line 模型与平衡校验
│   ├── idempotency.ts              # 幂等键语法与冲突判定
│   └── policy.ts                   # 账户映射策略模型
├── ports/
│   ├── ledger-store.port.ts
│   ├── ledger-posting.port.ts
│   ├── reconciliation.port.ts
│   └── quote-evidence.port.ts
├── services/
│   ├── financial-event.service.ts
│   ├── journal-posting.service.ts
│   ├── reversal.service.ts
│   ├── reconciliation.service.ts
│   └── ledger-recovery.service.ts
├── adapters/
│   ├── postgres-ledger.store.ts
│   ├── quote-evidence.provider.ts
│   └── account-mapping.provider.ts
├── workers/
│   └── ledger-recovery.worker.ts
├── financial-ledger.module.ts
├── financial-ledger.tokens.ts
├── index.ts
└── **/*.test.ts
```

职责边界：

- `domain`：纯函数和类型；不访问数据库、Provider、网络、时钟。
- `ports`：Ledger 与 PAY-EI / Order / Provider report 的边界契约。
- `services`：编排事务、幂等、冲突、冲回、对账；不直接拼接敏感 SQL。
- `adapters`：唯一允许访问数据库的实现；所有租户读写走 `withTenant`。
- `workers`：UNKNOWN 恢复、posting retry、reconciliation case 提醒；lease + generation fencing。
- 不修改 PAY-SM reducer、payment.ts、webhook.ts、amount.ts、order.service.ts 冻结语义。

---

## 2. TypeScript 类型与接口契约（草案）

### 2.1 基础枚举与金额

```ts
export type CurrencyCode = string; // ISO 4217, 3 uppercase letters
export type MinorAmount = bigint;  // 0..9007199254740991n

export const MAX_AMOUNT_MINOR = 9007199254740991n;

export const ACCOUNT_TYPES = [
  'ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'CONTRA_REVENUE',
  'EXPENSE', 'CLEARING', 'MEMO_OBSERVATION',
] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

export const JOURNAL_DIRECTIONS = ['DEBIT', 'CREDIT'] as const;
export type JournalDirection = (typeof JOURNAL_DIRECTIONS)[number];

export const FINANCIAL_EVENT_STATES = [
  'OBSERVED', 'POSTED', 'REVERSED', 'SUPERSEDED', 'CANCELLED', 'NEEDS_REVIEW',
] as const;
export type FinancialEventState = (typeof FINANCIAL_EVENT_STATES)[number];
```

### 2.2 核心接口

```ts
export interface FinancialEvent {
  readonly eventId: string;                 // ULID
  readonly ownerScope: 'TENANT' | 'PLATFORM';
  readonly tenantId: string | null;
  readonly eventType: string;
  readonly sourceDomain: 'ORDER' | 'PAYMENT' | 'REFUND' | 'PROVIDER' | 'SETTLEMENT' | 'FEE' | 'RECONCILIATION';
  readonly externalReference: string | null;
  readonly idempotencyScope: string;
  readonly idempotencyKey: string;
  readonly requestHash: string;             // SHA-256 of canonical payload
  readonly firstDigest: string;
  readonly amountMinor: MinorAmount;
  readonly currency: CurrencyCode;
  readonly effectiveAt: string;
  readonly recordedAt: string;
  readonly policyVersion: number;
  readonly payloadSha256: string;
  /** Immutable initial state; current state is derived from append-only transitions. */
  readonly recordedState: 'OBSERVED' | 'NEEDS_REVIEW';
}

export interface FinancialEventStateTransition {
  readonly eventId: string;
  readonly state: FinancialEventState;
  readonly reasonCode: string | null;
  readonly evidenceRef: string | null;
  readonly recordedAt: string;
}

export interface JournalDraft {
  readonly journalType: string;
  readonly currency: CurrencyCode;
  readonly businessDate: string;
  readonly sourceEventId: string;
  readonly reversalOfJournalId: string | null;
  readonly idempotencyKey: string;
  readonly lines: readonly JournalLineDraft[];
}

export interface JournalLineDraft {
  readonly lineNo: number;
  readonly accountCode: string;
  readonly direction: JournalDirection;
  readonly amountMinor: MinorAmount;
  readonly feeType: string | null;
  readonly taxCode: string | null;
  readonly memo: string | null;
  readonly sourceReference: string | null;
}

export type PostingResult =
  | { readonly kind: 'POSTED'; readonly journalId: string }
  | { readonly kind: 'DUPLICATE_NOOP'; readonly journalId: string }
  | { readonly kind: 'FINANCIAL_IDEMPOTENCY_CONFLICT'; readonly journalId: null }
  | { readonly kind: 'POSTING_REJECTED'; readonly reason: string; readonly journalId: null }
  | { readonly kind: 'UNKNOWN'; readonly operationId: string; readonly journalId: null };
```

### 2.3 Ports

```ts
export interface LedgerPostingPort {
  postPaymentCaptured(input: {
    readonly tenantId: string;
    readonly paymentIntentId: string;
    readonly externalEventId: string;
    readonly quoteSnapshot: QuoteFinancialSnapshot;
    readonly providerEvidenceDigest: string;
  }): Promise<PostingResult>;

  postRefundSucceeded(input: {
    readonly tenantId: string;
    readonly refundId: string;
    readonly providerRefundReference: string;
    readonly originalJournalId: string;
    readonly refundAmountMinor: MinorAmount;
    readonly allocation: RefundAllocation;
    readonly currency: CurrencyCode;
  }): Promise<PostingResult>;
}

export interface LedgerStorePort {
  recordEvent(input: RecordFinancialEventInput): Promise<EventRecordResult>;
  findByIdempotencyKey(scope: string, tenantId: string | null, key: string): Promise<FinancialEvent | null>;
  postJournal(draft: JournalDraft): Promise<PostingResult>;
  listUnknownOperations(): Promise<FinancialOperation[]>;
  getAuthoritativeEvent(operation: FinancialOperation): Promise<FinancialEvent | null>;
  markOperation(operation: FinancialOperation): Promise<void>;
}

export interface QuoteFinancialSnapshot {
  readonly quoteId: string;
  readonly productAmountMinor: string;
  readonly buyerPlatformFeeMinor: string;
  readonly merchantCommissionMinor: string;
  readonly buyerPayableTotalMinor: string;
  readonly merchantNetAmountMinor: string;
  readonly pricingCurrency: string;
  readonly transactionCurrency: string;
  readonly feePolicyVersion: number;
  readonly quoteHash: string;
}
```

`QuoteFinancialSnapshot` 必须由可信 DB 读取，不接受客户端输入，也不接受事件载荷自证。

---

## 3. 数据库设计草案

> 以下 DDL 为设计草案，不执行。实际实施必须使用新的独立 Migration 0024，并通过 V2 Migration Ledger 正式登记。不得修改 0001–0023。

### 3.1 核心表

```sql
-- 平台配置：账户科目
CREATE TABLE financial_account (
  account_id        CHAR(26) PRIMARY KEY,
  code              TEXT NOT NULL,
  name              TEXT NOT NULL,
  account_type      TEXT NOT NULL CHECK (account_type IN (
    'ASSET','LIABILITY','EQUITY','REVENUE','CONTRA_REVENUE',
    'EXPENSE','CLEARING','MEMO_OBSERVATION')),
  normal_balance    TEXT NOT NULL CHECK (normal_balance IN ('DEBIT','CREDIT','NONE')),
  posting_enabled   BOOLEAN NOT NULL,
  requires_reason   BOOLEAN NOT NULL DEFAULT false,
  status            TEXT NOT NULL CHECK (status IN ('DRAFT','ENABLED','DISABLED','HISTORY')),
  policy_version    INT NOT NULL CHECK (policy_version > 0),
  effective_from    TIMESTAMPTZ NOT NULL,
  effective_to      TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT financial_account_memo_no_posting_chk CHECK (
    account_type <> 'MEMO_OBSERVATION' OR posting_enabled = false),
  CONSTRAINT financial_account_normal_balance_chk CHECK (
    (account_type = 'MEMO_OBSERVATION' AND normal_balance = 'NONE') OR
    (account_type <> 'MEMO_OBSERVATION' AND normal_balance IN ('DEBIT','CREDIT'))
  ),
  CONSTRAINT financial_account_code_version_uq
    UNIQUE (code, policy_version, effective_from)
);

-- Platform configuration: versioned account mapping policy.
CREATE TABLE account_mapping_policy (
  policy_id              CHAR(26) PRIMARY KEY,
  policy_version         INT NOT NULL CHECK (policy_version > 0),
  event_type             TEXT NOT NULL,
  source_domain          TEXT NOT NULL,
  fee_responsibility     TEXT,
  debit_account_code     TEXT NOT NULL,
  credit_account_code    TEXT NOT NULL,
  currency_scope         TEXT NOT NULL DEFAULT 'TRANSACTION',
  status                 TEXT NOT NULL CHECK (status IN ('DRAFT','ENABLED','DISABLED','HISTORY')),
  effective_from         TIMESTAMPTZ NOT NULL,
  effective_to           TIMESTAMPTZ,
  requires_reason        BOOLEAN NOT NULL DEFAULT false,
  created_by             CHAR(26),
  approved_by            CHAR(26),
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT account_mapping_policy_period_chk
    CHECK (effective_to IS NULL OR effective_to > effective_from)
);
CREATE UNIQUE INDEX account_mapping_policy_version_uq
  ON account_mapping_policy (
    policy_version, event_type, source_domain,
    COALESCE(fee_responsibility, ''::text),
    debit_account_code, credit_account_code
  );

CREATE TABLE financial_idempotency (
  id                CHAR(26) PRIMARY KEY,
  scope             TEXT NOT NULL,
  tenant_id         CHAR(26),
  idempotency_key   TEXT NOT NULL,
  request_hash      CHAR(64) NOT NULL,
  first_event_id    CHAR(26) NOT NULL,
  first_journal_id  CHAR(26),
  outcome           TEXT NOT NULL CHECK (outcome IN (
    'INSERTED','DUPLICATE_NOOP','FINANCIAL_IDEMPOTENCY_CONFLICT','NEEDS_REVIEW')),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX financial_idempotency_scope_tenant_key_uq
  ON financial_idempotency (scope, COALESCE(tenant_id, ''::text), idempotency_key);

CREATE TABLE financial_event (
  event_id           CHAR(26) PRIMARY KEY,
  owner_scope        TEXT NOT NULL CHECK (owner_scope IN ('TENANT','PLATFORM')),
  tenant_id          CHAR(26),
  event_type         TEXT NOT NULL,
  source_domain      TEXT NOT NULL,
  external_reference TEXT,
  idempotency_scope  TEXT NOT NULL,
  idempotency_key    TEXT NOT NULL,
  request_hash       CHAR(64) NOT NULL,
  first_digest       CHAR(64) NOT NULL,
  amount_minor       BIGINT NOT NULL CHECK (amount_minor >= 0 AND amount_minor <= 9007199254740991),
  currency           CHAR(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  source_currency    CHAR(3),
  settlement_currency CHAR(3),
  fx_rate            TEXT,
  fx_provider        TEXT,
  fx_timestamp       TIMESTAMPTZ,
  rounding_delta     BIGINT,
  effective_at       TIMESTAMPTZ NOT NULL,
  recorded_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  policy_version     INT NOT NULL,
  payload_sha256     CHAR(64) NOT NULL,
  recorded_state     TEXT NOT NULL CHECK (recorded_state IN ('OBSERVED','NEEDS_REVIEW')),
  CONSTRAINT financial_event_scope_chk CHECK (
    (owner_scope = 'TENANT' AND tenant_id IS NOT NULL) OR
    (owner_scope = 'PLATFORM' AND tenant_id IS NULL)
  )
);
CREATE UNIQUE INDEX financial_event_scope_tenant_idem_uq
  ON financial_event (idempotency_scope, COALESCE(tenant_id, ''::text), idempotency_key);

CREATE TABLE financial_event_state_transition (
  transition_id   CHAR(26) PRIMARY KEY,
  event_id        CHAR(26) NOT NULL REFERENCES financial_event(event_id),
  owner_scope     TEXT NOT NULL CHECK (owner_scope IN ('TENANT','PLATFORM')),
  tenant_id       CHAR(26),
  state           TEXT NOT NULL CHECK (state IN (
    'OBSERVED','POSTED','REVERSED','SUPERSEDED','CANCELLED','NEEDS_REVIEW')),
  reason_code     TEXT,
  evidence_ref    TEXT,
  recorded_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT financial_event_transition_scope_chk CHECK (
    (owner_scope = 'TENANT' AND tenant_id IS NOT NULL) OR
    (owner_scope = 'PLATFORM' AND tenant_id IS NULL)
  ),
  CONSTRAINT financial_event_transition_once_uq UNIQUE (event_id, state)
);

CREATE TABLE journal (
  journal_id           CHAR(26) PRIMARY KEY,
  owner_scope          TEXT NOT NULL CHECK (owner_scope IN ('TENANT','PLATFORM')),
  tenant_id            CHAR(26),
  journal_type         TEXT NOT NULL,
  currency             CHAR(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  business_date        DATE NOT NULL,
  posted_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  source_event_id      CHAR(26) NOT NULL REFERENCES financial_event(event_id),
  reversal_of_journal_id CHAR(26) REFERENCES journal(journal_id),
  idempotency_scope    TEXT NOT NULL,
  idempotency_key      TEXT NOT NULL,
  journal_digest       CHAR(64) NOT NULL,
  CONSTRAINT journal_scope_chk CHECK (
    (owner_scope = 'TENANT' AND tenant_id IS NOT NULL) OR
    (owner_scope = 'PLATFORM' AND tenant_id IS NULL)
  )
);
CREATE UNIQUE INDEX journal_scope_tenant_idem_uq
  ON journal (idempotency_scope, COALESCE(tenant_id, ''::text), idempotency_key);

CREATE TABLE journal_line (
  line_id          CHAR(26) PRIMARY KEY,
  journal_id       CHAR(26) NOT NULL REFERENCES journal(journal_id),
  owner_scope      TEXT NOT NULL CHECK (owner_scope IN ('TENANT','PLATFORM')),
  tenant_id        CHAR(26),
  line_no          INT NOT NULL CHECK (line_no > 0),
  account_id       CHAR(26) NOT NULL REFERENCES financial_account(account_id),
  direction        TEXT NOT NULL CHECK (direction IN ('DEBIT','CREDIT')),
  amount_minor     BIGINT NOT NULL CHECK (amount_minor > 0 AND amount_minor <= 9007199254740991),
  currency         CHAR(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  fee_type         TEXT,
  tax_code         TEXT,
  memo             TEXT,
  source_reference TEXT,
  CONSTRAINT journal_line_scope_chk CHECK (
    (owner_scope = 'TENANT' AND tenant_id IS NOT NULL) OR
    (owner_scope = 'PLATFORM' AND tenant_id IS NULL)
  ),
  CONSTRAINT journal_line_no_uq UNIQUE (journal_id, line_no)
);
```

### 3.2 观察、操作、对账与审计表

```sql
CREATE TABLE financial_observation (
  observation_id    CHAR(26) PRIMARY KEY,
  owner_scope       TEXT NOT NULL CHECK (owner_scope IN ('TENANT','PLATFORM')),
  tenant_id         CHAR(26),
  account_code      TEXT NOT NULL,
  source_event_id   CHAR(26) NOT NULL REFERENCES financial_event(event_id),
  amount_minor      BIGINT CHECK (amount_minor >= 0),
  currency          CHAR(3),
  provider_reference TEXT,
  payload_sha256    CHAR(64) NOT NULL,
  observed_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT financial_observation_memo_chk CHECK (account_code LIKE '9%')
);

CREATE TABLE financial_operation (
  operation_id      CHAR(26) PRIMARY KEY,
  owner_scope       TEXT NOT NULL CHECK (owner_scope IN ('TENANT','PLATFORM')),
  tenant_id         CHAR(26),
  idempotency_key   TEXT NOT NULL,
  status            TEXT NOT NULL CHECK (status IN (
    'IN_PROGRESS','CONFIRMED_COMMITTED','CONFIRMED_ROLLED_BACK','UNKNOWN')),
  expected_generation INT NOT NULL,
  active_attempt_id TEXT,
  result_digest     CHAR(64),
  last_error        TEXT,
  completed_at      TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX financial_operation_scope_tenant_idem_uq
  ON financial_operation (owner_scope, COALESCE(tenant_id, ''::text), idempotency_key);

CREATE TABLE ledger_recovery_task (
  task_id           CHAR(26) PRIMARY KEY,
  operation_id      CHAR(26) NOT NULL REFERENCES financial_operation(operation_id),
  owner_scope       TEXT NOT NULL CHECK (owner_scope IN ('TENANT','PLATFORM')),
  tenant_id         CHAR(26),
  task_type         TEXT NOT NULL CHECK (task_type IN ('UNKNOWN_RECOVERY','POSTING_RETRY','RECONCILIATION')),
  state             TEXT NOT NULL CHECK (state IN ('PENDING','IN_PROGRESS','DONE','DEAD_LETTER')),
  generation        INT NOT NULL DEFAULT 1,
  attempts          INT NOT NULL DEFAULT 0,
  lease_owner       TEXT,
  lease_until       TIMESTAMPTZ,
  last_error        TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE settlement_report_batch (
  batch_id          CHAR(26) PRIMARY KEY,
  provider          TEXT NOT NULL,
  file_sha256       CHAR(64) NOT NULL,
  period_start      TIMESTAMPTZ NOT NULL,
  period_end        TIMESTAMPTZ NOT NULL,
  status            TEXT NOT NULL CHECK (status IN ('IMPORTED','PROCESSING','FAILED','CLOSED')),
  imported_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT settlement_batch_hash_uq UNIQUE (provider, file_sha256)
);

CREATE TABLE reconciliation_case (
  case_id           CHAR(26) PRIMARY KEY,
  owner_scope       TEXT NOT NULL CHECK (owner_scope IN ('TENANT','PLATFORM')),
  tenant_id         CHAR(26),
  source_event_id   CHAR(26) REFERENCES financial_event(event_id),
  settlement_batch_id CHAR(26) REFERENCES settlement_report_batch(batch_id),
  expected_minor    BIGINT NOT NULL,
  actual_minor      BIGINT NOT NULL,
  currency          CHAR(3) NOT NULL,
  difference_minor  BIGINT NOT NULL,
  reason_code       TEXT,
  status            TEXT NOT NULL CHECK (status IN ('OPEN','IN_REVIEW','RESOLVED','REJECTED')),
  owner             CHAR(26),
  evidence_refs     JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at       TIMESTAMPTZ,
  CONSTRAINT reconciliation_case_scope_chk CHECK (
    (owner_scope = 'TENANT' AND tenant_id IS NOT NULL) OR
    (owner_scope = 'PLATFORM' AND tenant_id IS NULL)
  )
);

CREATE TABLE financial_audit_log (
  audit_id          CHAR(26) PRIMARY KEY,
  owner_scope       TEXT NOT NULL CHECK (owner_scope IN ('TENANT','PLATFORM')),
  tenant_id         CHAR(26),
  actor_id          CHAR(26),
  action            TEXT NOT NULL,
  target_table      TEXT NOT NULL,
  target_id         TEXT NOT NULL,
  before_digest     CHAR(64),
  after_digest      CHAR(64),
  reason_code       TEXT,
  policy_version    INT,
  request_id        TEXT,
  recorded_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT financial_audit_scope_chk CHECK (
    (owner_scope = 'TENANT' AND tenant_id IS NOT NULL) OR
    (owner_scope = 'PLATFORM' AND tenant_id IS NULL)
  )
);
```

### 3.3 RLS

含租户数据的表使用 `ENABLE + FORCE`：`financial_event`、`financial_event_state_transition`、`journal`、`journal_line`、`financial_observation`、`financial_operation`、`ledger_recovery_task`、`reconciliation_case`、`financial_audit_log`。

```sql
ALTER TABLE financial_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE financial_event FORCE  ROW LEVEL SECURITY;
CREATE POLICY financial_event_tenant_isolation ON financial_event
  USING (owner_scope = 'TENANT' AND tenant_id = gcos_tenant_id())
  WITH CHECK (owner_scope = 'TENANT' AND tenant_id = gcos_tenant_id());
```

`journal_line` 也带 `owner_scope` 和 `tenant_id`，不得依赖父表连接来绕过 RLS；DEFINER 函数必须校验分录行的 scope/tenant 与父 `journal` 完全一致。`financial_operation`、`ledger_recovery_task`、`reconciliation_case`、`financial_audit_log` 必须使用同一策略；不得让 NULL tenant 行对租户可见。

平台配置表 `financial_account` 与 `account_mapping_policy` 只能通过 DEFINER + 平台权限门禁查询；租户会话恒不可见。禁止 `gcos_app` 直接 SELECT/ DML 平台配置或 settlement batch 的敏感数据。

### 3.4 DEFINER 使用边界

所有函数必须：

- `LANGUAGE plpgsql SECURITY DEFINER`
- `SET search_path = pg_catalog, public, pg_temp`
- 所有对象引用 `public.` 限定
- `REVOKE ALL ... FROM PUBLIC`
- 只向受控服务角色 GRANT EXECUTE
- 不接收客户端传入的 tenant_id 作为唯一身份依据；传入值必须与 `gcos_tenant_id()` 一致
- 不做网络调用、不调用 Provider、不修改冻结 0001–0023 表

函数清单：

| 函数 | 职责 |
|---|---|
| `gcos_financial_assert_tenant(p_tenant_id)` | 校验传入 tenant 与会话 tenant 一致。 |
| `gcos_financial_record_event(...)` | 写入不可变 financial_event 与 idempotency 记录；识别重复/冲突。 |
| `gcos_financial_transition_event(...)` | 追加状态转换行；校验当前状态、合法转换和 evidence；禁止更新 financial_event。 |
| `gcos_financial_post_journal(...)` | 校验账户可入账、借贷平衡、币种一致，插入 journal + lines，并调用状态转换函数写入 POSTED。 |
| `gcos_financial_create_reversal(...)` | 创建反向 journal，校验累计冲回上限。 |
| `gcos_financial_open_reconciliation(...)` | 创建对账 case。 |
| `gcos_financial_resolve_reconciliation(...)` | 审批后创建 adjustment journal 并关闭 case。 |
| `gcos_financial_platform_visible()` | 平台财务权限门禁；租户会话恒 false。 |
| `gcos_financial_immutable_guard()` | BEFORE UPDATE/DELETE trigger，拒绝修改 journal/event/line/audit。 |

---

## 4. Migration Up / Down 方案

### 4.1 Up（`MIGRATION_DRAFT_0024_FINANCIAL_LEDGER.sql`）

顺序：

1. 前置断言：确认当前数据库身份、V2 Ledger 中 0023 为 UP CURRENT；不在本设计执行。
2. 创建账户表与版本化 `account_mapping_policy`。
3. 创建事件、幂等、事件状态转换、凭证、分录表。
4. 创建 observation、operation、recovery task、settlement batch、reconciliation、audit 表。
5. 创建唯一约束、CHECK 约束、索引。
6. 启用 RLS FORCE 并创建策略。
7. 创建 immutable guard 与 DEFINER 函数。
8. 配置最小权限：账户/配置表不给 `gcos_app` DML；业务写入只通过 DEFINER。
9. 注册 V2 Ledger（实施阶段按控制文件，不在 Migration 草案内硬改历史）。
10. 验证：结构、约束、RLS、函数 owner/search_path、权限、零数据基线。

### 4.2 Down（`MIGRATION_DRAFT_0024_FINANCIAL_LEDGER.down.sql`）

采用 fail-closed：

- 若 `financial_event`、`journal`、`journal_line`、`financial_audit_log`、`reconciliation_case` 任表存在行，抛错 `FINANCIAL_LEDGER_DOWN_REFUSED_NONEMPTY`。
- 不删除审计历史；非空时必须人工财务/平台批准后走独立数据保留流程。
- 空库时按反向依赖 DROP：函数、trigger、policy、表。
- 不修改 0001–0023，不改 V2 Ledger 历史基线；Down 结果按 V2 Ledger 记录。

---

## 5. 与现有模块的事务集成

### 5.1 推荐接线

```text
PaymentIntakeService.ingest
  → reducePayment（冻结 PAY-SM）
  → commitIntake（PAY-EI 幂等与审计）
  → SettlementPort.markPaidOnce
      → withTenant transaction
          → guarded order CAS
          → entitlement
          → bridge
          → LedgerPostingPort.postPaymentCaptured
      → COMMIT / ROLLBACK
```

实现要求：

- `postPaymentCaptured` 必须与订单 CAS 同事务；不得在订单提交后异步补记收入。
- `quoteSnapshot` 从 DB 可信读取；`expected evidence` 不自带费用字段时，Ledger adapter 必须读取同一 Quote/Order binding。
- 若 ledger posting 失败，settlement adapter 返回 REJECTED，不返回 FULFILLED；PAY-EI operation 记录 side effect REJECTED/DEFERRED。
- recovery worker 用同一 idempotency key 重试；重复投递返回 DUPLICATE_NOOP。

### 5.2 明确不接线

- 不把 Ledger 接在 Webhook ACK 之前；Webhook 先入库、验签、ACK，再异步处理。
- 不接浏览器 return URL。
- 不接订单展示状态作为入账触发。
- 不在 PAY-SM reducer 中写 Ledger。
- 不在 Mock payment 旧路径产生真实收入分录；Mock 环境可产生 `is_test=true` 的测试子账，但必须与生产财务报表的环境隔离。

---

## 6. 源码测试矩阵

| 测试 ID | 层级 | 场景 | 预期 |
|---|---|---|---|
| FL-S-001 | unit | money | 0/2/3 小数币种与 `2^53-1` 边界通过，超限 fail closed。 |
| FL-S-002 | unit | idempotency | 同键同摘要 DUPLICATE_NOOP。 |
| FL-S-003 | unit | idempotency | 同键不同摘要 CONFLICT，首次摘要不变。 |
| FL-S-004 | unit | journal | 借贷平衡通过。 |
| FL-S-005 | unit | journal | 不平衡 journal 失败，无部分写入。 |
| FL-S-006 | unit | account | MEMO_OBSERVATION 不能进入 journal_line。 |
| FL-S-007 | unit | reversal | 全额冲回逐行反向。 |
| FL-S-008 | unit | reversal | 部分冲回按分摊基数和舍入策略。 |
| FL-S-009 | unit | reversal | 累计冲回超限拒绝。 |
| FL-S-010 | unit | refund | 退款失败/pending 不生成 journal。 |
| FL-S-011 | unit | policy | 账户映射不唯一时 fail closed。 |
| FL-S-012 | unit | tenant | 非法 tenant 直接拒绝。 |
| FL-S-013 | fake pool | post | 支付成功同事务写入 order + journal 成功。 |
| FL-S-014 | fake pool | post | journal 失败导致 order CAS 回滚。 |
| FL-S-015 | fake pool | retry | recovery 重试同 idempotency key 不重复入账。 |
| FL-S-016 | static | migration | 冻结 0001–0023 SHA 未变。 |
| FL-S-017 | static | definer | 所有 DEFINER 固定 search_path 且 PUBLIC REVOKE。 |
| FL-S-018 | static | source | 无真实 Provider、无钱包、无可提现余额字段。 |
| FL-S-019 | unit | state transition | 只追加转换行，financial_event 对象不发生就地更新。 |
| FL-S-020 | unit | policy | 同一 code 的不同 policy_version 可共存；旧版本不可覆盖。 |
| FL-S-021 | fake pool | idempotency | 平台级事件 tenant 为 NULL 时，相同 scope/key 仍唯一。 |

---

## 7. PostgreSQL 16 运行态测试矩阵（后续授权执行，本任务不执行）

| 测试 ID | 场景 | 预期 |
|---|---|---|
| FL-PG-001 | 数据库身份、V2 Ledger 0024 UP | 目标库/用户/版本可证明；0024 current。 |
| FL-PG-002 | 表、索引、CHECK、唯一约束 | 与草案一致。 |
| FL-PG-003 | RLS ENABLE + FORCE | 跨租户 SELECT/INSERT/DML 全部拒绝。 |
| FL-PG-004 | DEFINER owner / search_path / ACL | 函数 owner 正确，PUBLIC 无 EXECUTE，search_path 固定。 |
| FL-PG-005 | duplicate event | 同键同摘要 DUPLICATE_NOOP，无第二 journal。 |
| FL-PG-006 | conflict event | 同键不同摘要 NEEDS_REVIEW，first digest 不变，告警写入。 |
| FL-PG-007 | balanced posting | journal + lines 成功，借贷按币种平衡。 |
| FL-PG-008 | imbalance posting | 事务回滚，无 journal/lines。 |
| FL-PG-009 | currency isolation | USD/JPY 分录分别平衡，不跨币种净额。 |
| FL-PG-010 | zero/three-decimal currency | 金额边界与舍入通过。 |
| FL-PG-011 | immutability | UPDATE/DELETE journal/event/line/audit 被拒绝。 |
| FL-PG-012 | reversal cap | 冲回累计不超过原 journal。 |
| FL-PG-013 | refund success | 全额/部分退款生成正确冲回，失败退款不生成。 |
| FL-PG-014 | provider fee | GCOS 承担时入 expense/payable；非承担时仅 observation。 |
| FL-PG-015 | settlement batch | file hash/batch id 重复导入幂等。 |
| FL-PG-016 | reconciliation | 差异打开 case；未审批不入账；审批后 adjustment journal。 |
| FL-PG-017 | worker lease | lease/generation fencing，旧 generation 不能提交。 |
| FL-PG-018 | UNKNOWN recovery | 新连接权威核验；不盲目冲正。 |
| FL-PG-019 | cross-tenant same key | 租户 A/B 相同 idempotency key 互不影响。 |
| FL-PG-020 | Down fail-closed | 非空表拒绝 Down；空库可逆序 Drop。 |
| FL-PG-021 | audit trail | 所有 posting/reversal/resolution 有 audit log。 |
| FL-PG-022 | no wallet | 无商户可提现余额表/字段/API。 |
| FL-PG-023 | platform idempotency | 两条 tenant=NULL 的平台事件相同 scope/key 不能同时写入。 |
| FL-PG-024 | state transition | financial_event 不可 UPDATE；POSTED 只新增状态转换行。 |
| FL-PG-025 | policy version | 同一 account code 的不同 policy_version 共存，旧版本 UPDATE/DELETE 被拒绝。 |

---

## 8. 实施前门禁

后续源码实施开始前必须满足：

1. 创始人明确授权源码实现与 Migration 0024。
2. Finance 确认账户映射策略与收入确认时点。
3. 决策 OPEN-2 金额映射。
4. 确认是否新建财务 owner 角色与授权范围。
5. 确认 V2 Ledger 0024 注册与执行目标库。
6. 冻结 SHA 复核：0001–0023、V2 控制文件、PAY-SM、PAY-EI 关键文件未变。
7. 本设计中标记为 NOT VERIFIED 的项目不得写成 PASS。
