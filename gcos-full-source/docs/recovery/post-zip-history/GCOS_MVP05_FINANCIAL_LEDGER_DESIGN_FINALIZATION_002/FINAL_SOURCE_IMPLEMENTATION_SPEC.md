# GCOS MVP-05 财务 Ledger 最终源码实施规格

任务编号：`GCOS-MVP05-FINANCIAL-LEDGER-DESIGN-FINALIZATION-002`  
唯一基础：`GCOS-MVP05-FINANCIAL-LEDGER-FOUNDATION-001`  
文档状态：IMPLEMENTATION SPEC FINAL / SOURCE NOT IMPLEMENTED / MIGRATION NOT EXECUTED  
边界：本文件规定后续获授权时如何实施；本任务不创建源码、不执行 SQL、不改数据库。

---

## 1. 实施目标

在既有 BASE-001 设计上实现可测试、可恢复、可审计的财务 Ledger，使其能：

1. 以 Quote 冻结快照为唯一金额基数。
2. 与 PAY-EI / PAY-SM / Order / Entitlement 形成同事务提交闭环。
3. 支持零费用与 observation-only 初始政策。
4. 支持累计退款目标算法和严格冲回上限。
5. 保持平台级幂等、租户隔离、不可变审计与最小 DEFINER 权限。
6. 不形成钱包、商户可提现余额或真实资金托管。

---

## 2. 模块结构

沿用 BASE-001 目录，不另起独立架构：

```text
apps/api/src/financial-ledger/
├── domain/
│   ├── money.ts
│   ├── quote-snapshot.ts
│   ├── account.ts
│   ├── financial-event.ts
│   ├── journal.ts
│   ├── idempotency.ts
│   ├── refund-policy.ts
│   └── policy.ts
├── ports/
│   ├── ledger-store.port.ts
│   ├── ledger-posting.port.ts
│   ├── settlement-transaction.port.ts
│   ├── reconciliation.port.ts
│   └── quote-evidence.port.ts
├── services/
│   ├── financial-event.service.ts
│   ├── consistency-check.service.ts
│   ├── journal-posting.service.ts
│   ├── refund-reversal.service.ts
│   ├── reconciliation.service.ts
│   └── ledger-recovery.service.ts
├── adapters/
│   ├── postgres-ledger.store.ts
│   ├── quote-evidence.provider.ts
│   ├── account-mapping.provider.ts
│   └── order-settlement-ledger.adapter.ts
├── workers/
│   └── ledger-recovery.worker.ts
├── financial-ledger.module.ts
├── financial-ledger.tokens.ts
├── index.ts
└── **/*.test.ts
```

职责边界：

- `domain`：纯函数和类型，不访问 DB、Provider、网络、时钟。
- `services`：只编排，不直接拼接敏感 SQL。
- `adapters`：唯一允许访问 DB 的实现；租户读写必须走 `withTenant`。
- `workers`：lease + generation fencing，使用相同 idempotency key 重试。
- 不修改 PAY-SM reducer、payment.ts、webhook.ts、amount.ts、order.service.ts 的冻结语义。

---

## 3. 核心类型契约

### 3.1 Quote 财务快照

```ts
export interface QuoteFinancialSnapshot {
  readonly quoteId: string;
  readonly quoteHash: string;
  readonly productAmountMinor: bigint;      // P0
  readonly buyerPlatformFeeMinor: bigint;   // B0
  readonly merchantCommissionMinor: bigint; // M0
  readonly buyerPayableTotalMinor: bigint;  // T0
  readonly merchantNetAmountMinor: bigint;  // N0
  readonly pricingCurrency: string;
  readonly transactionCurrency: string;
  readonly feePolicyVersion: number;
}
```

冻结关系必须在 domain 层校验：

```text
P0 + B0 = T0
P0 - M0 = N0
pricingCurrency = transactionCurrency
```

### 3.2 Provider 财务事实

```ts
export interface ProviderFinancialFact {
  readonly provider: string;
  readonly externalReference: string;
  readonly externalEventId: string;
  readonly amountMinor: bigint;
  readonly currency: string;
  readonly settlementCurrency: string | null;
  readonly eventDigest: string;
  readonly capturedAt: string;
  readonly rawEvidenceDigest: string;
}
```

Provider 事实不得自带 expected evidence，也不得作为唯一入账基数。

### 3.3 一致性校验结果

```ts
export type ConsistencyResult =
  | { readonly kind: 'CONSISTENT'; readonly snapshot: QuoteFinancialSnapshot }
  | { readonly kind: 'EVIDENCE_MISMATCH'; readonly reason: string }
  | { readonly kind: 'EVENT_ID_CONFLICT'; readonly firstDigest: string }
  | { readonly kind: 'NEEDS_REVIEW'; readonly reason: string };
```

### 3.4 Posting 结果

```ts
export type PostingResult =
  | { readonly kind: 'POSTED'; readonly journalId: string }
  | { readonly kind: 'DUPLICATE_NOOP'; readonly journalId: string }
  | { readonly kind: 'FINANCIAL_IDEMPOTENCY_CONFLICT'; readonly journalId: null }
  | { readonly kind: 'REVERSAL_LIMIT_EXCEEDED'; readonly journalId: null }
  | { readonly kind: 'POSTING_REJECTED'; readonly reason: string; readonly journalId: null }
  | { readonly kind: 'UNKNOWN'; readonly operationId: string; readonly journalId: null };
```

### 3.5 Ledger Posting Port

```ts
export interface LedgerPostingPort {
  postPaymentCaptured(input: PostPaymentCapturedInput): Promise<PostingResult>;
  postRefundSucceeded(input: PostRefundSucceededInput): Promise<PostingResult>;
}

export interface PostPaymentCapturedInput {
  readonly tenantId: string;
  readonly paymentIntentId: string;
  readonly externalEventId: string;
  readonly quoteSnapshot: QuoteFinancialSnapshot;
  readonly providerFact: ProviderFinancialFact;
  readonly providerEvidenceDigest: string;
}

export interface PostRefundSucceededInput {
  readonly tenantId: string;
  readonly refundId: string;
  readonly providerRefundReference: string;
  readonly originalJournalId: string;
  readonly cumulativeRefundMinor: bigint;
  readonly refundCurrency: string;
  readonly providerEvidenceDigest: string;
}
```

---

## 4. 同事务提交契约

### 4.1 必须同事务的对象

支付成功时，以下写入必须在同一 `withTenant` 数据库事务中完成：

```text
financial_event
order guarded CAS
delivery_entitlement
order_fulfillment_bridge
journal
journal_line
financial_event_state_transition
financial_idempotency outcome
financial_audit_log
```

事务接口：

```ts
export interface SettlementTransaction {
  recordFinancialEvent(input: RecordFinancialEventInput): Promise<string>;
  casOrderToPaid(input: OrderCasInput): Promise<OrderCasResult>;
  ensureEntitlement(input: EntitlementInput): Promise<void>;
  advanceBridge(input: BridgeInput): Promise<void>;
  postJournal(draft: JournalDraft): Promise<string>;
  transitionEvent(eventId: string, state: FinancialEventState): Promise<void>;
  finalizeIdempotency(key: IdempotencyKey, journalId: string): Promise<void>;
  writeAudit(input: AuditInput): Promise<void>;
}
```

### 4.2 事务顺序

```text
PAY-EI freeze facts already persisted
  → PAY-SM reducePayment (frozen)
  → trusted expected evidence + Quote snapshot
  → consistency check
  → begin DB transaction
      → record financial_event
      → guarded order CAS
      → entitlement
      → bridge
      → journal + lines
      → event transition POSTED
      → idempotency finalize
      → audit
  → COMMIT
```

事务内禁止：

- Provider API 或任何网络调用。
- 邮件/通知发送。
- 客户端金额输入。
- PAY-SM reducer 修改。
- 异步补记收入。

### 4.3 结果与恢复

| 结果 | 行为 |
|---|---|
| COMMIT 成功 | PAY-EI side effect = `FULFILLED` / `ALREADY_FULFILLED`。 |
| 明确失败 | 整笔 rollback；side effect = `REJECTED` / `DEFERRED`；同键重试。 |
| UNKNOWN | 新连接/新事务按幂等键核验全部对象。 |
| 全部存在 | `CONFIRMED_COMMITTED`。 |
| 全部不存在 | 允许同键重试。 |
| 部分存在 | Fail-Closed 安全事件；不自动补写或冲正。 |

---

## 5. 退款累计算法实现

### 5.1 数学函数

```ts
export function roundHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) throw new Error('INVALID_DENOMINATOR');
  return (2n * numerator + denominator) / (2n * denominator);
}

function bigintMin(a: bigint, b: bigint): bigint {
  return a <= b ? a : b;
}

export function computeRefundTargets(args: {
  P0: bigint;
  B0: bigint;
  M0: bigint;
  Rcum: bigint;
  rBPrev: bigint;
  rMPrev: bigint;
}): RefundTargets {
  if (args.Rcum > args.P0 || args.rBPrev > args.B0 || args.rMPrev > args.M0) {
    throw new Error('REVERSAL_LIMIT_EXCEEDED');
  }
  if (args.P0 <= 0n && (args.B0 > 0n || args.M0 > 0n)) {
    throw new Error('NEEDS_REVIEW_INVALID_REFUND_BASIS');
  }

  const rBTarget = args.B0 === 0n || args.P0 === 0n
    ? 0n
    : bigintMin(args.B0, roundHalfUp(args.B0 * args.Rcum, args.P0));
  const rMTarget = args.M0 === 0n || args.P0 === 0n
    ? 0n
    : bigintMin(args.M0, roundHalfUp(args.M0 * args.Rcum, args.P0));
  const deltaB = rBTarget - args.rBPrev;
  const deltaM = rMTarget - args.rMPrev;

  if (deltaB < 0n || deltaM < 0n) {
    throw new Error('REFUND_CUMULATIVE_STATE_REGRESSION');
  }

  return {
    rBTarget,
    rMTarget,
    deltaB,
    deltaM,
    roundingDeltaScaledB: rBTarget * args.P0 - args.B0 * args.Rcum,
    roundingDeltaScaledM: rMTarget * args.P0 - args.M0 * args.Rcum,
  };
}
```

### 5.2 并发控制

- 幂等键：`refund:{tenant}:{refundId}:{providerRefundReference}:{status}:{digest}`。
- 锁序：

```text
financial_idempotency → financial_reversal_state → financial_event → journal
```

- `financial_reversal_state` 必须按 `original_journal_id + currency + fee_type` 行锁。
- 同一 `Rcum` 和摘要重复投递返回 DUPLICATE_NOOP，不等待后重复冲回。
- 同键不同摘要进入 CONFLICT。
- 乱序退款导致 `delta < 0` 进入 NEEDS_REVIEW。

### 5.3 账户方向判定

`refund-reversal.service.ts` 必须接收：

```ts
interface ReversalAccountDecisionInput {
  originalJournalId: string;
  arOutstandingMinor: bigint;
  providerRefundConfirmed: boolean;
  providerFundSource:
    | 'MERCHANT_PROCEEDS'
    | 'GCOS_CASH_CLEARING'
    | 'GCOS_SETTLEMENT_RECEIVABLE'
    | 'UNKNOWN';
  gcosFeePortionMinor: bigint;
}
```

规则：

- `providerRefundConfirmed = false`：不生成 journal。
- `arOutstanding >= delta` 且资金源非 GCOS 已清偿事实：Cr 原 AR。
- 原 AR 已清偿或资金源为 GCOS 自有资金：Cr `1300` 或对应 Provider settlement receivable。
- `providerFundSource = MERCHANT_PROCEEDS`：GCOS 费用为 0 时只 observation。
- `providerFundSource = UNKNOWN`：Fail-Closed。
- 禁止无条件贷记原 AR。

---

## 6. 初始政策实现

`account-mapping.provider.ts` 必须实现 `v1`：

```text
policy_version = 1
B0 = 0 && M0 = 0 → allow zero-fee path
B0 > 0 || M0 > 0 → policy miss → NEEDS_REVIEW
provider_fee → OBSERVATION_ONLY
merchant_proceeds → OBSERVATION_ONLY
tax → DISABLED
```

真实政策必须带：

- 合同引用。
- Finance 批准记录。
- 生效时间。
- 费用承担方。
- 收入确认时点。
- 税务边界。
- maker-checker 审批。

---

## 7. 数据库访问与权限实现

- 所有写入通过 DEFINER 函数。
- `gcos_app` 不直接 DML `financial_event`、`journal`、`journal_line`、`financial_audit_log`。
- 所有租户表 RLS ENABLE + FORCE。
- DEFINER 固定 `search_path = pg_catalog, public, pg_temp`。
- 对象全部 `public.` 限定。
- `PUBLIC REVOKE`，只 GRANT EXECUTE 给受控服务角色。
- 不用 `BYPASSRLS`。
- 平台配置表只通过平台门禁读取。
- 平台事件 tenant 为 NULL 时，幂等键必须使用 `COALESCE(tenant_id, '')`。

---

## 8. 迁移注册实现边界

后续授权时：

1. 新增 `0024_financial_ledger` Up/Down 文件。
2. 通过 V2 Ledger 正式函数追加注册。
3. 不修改 0001–0023。
4. 不修改 V2 控制文件、baseline extension 或历史账本。
5. Down 非空 fail-closed，保留财务审计历史。
6. 目标库必须是专用 PG16 E2E 库，不是历史 DOWN 测试库。

本任务不创建或执行 Migration。

---

## 9. 源码测试要求

后续源码实现必须至少覆盖：

| ID | 场景 | 预期 |
|---|---|---|
| FL2-S-001 | Quote 快照关系不成立或 P0=0 且费用>0 | fail closed / NEEDS_REVIEW |
| FL2-S-002 | Provider 金额与 T0 不一致 | EVIDENCE_MISMATCH |
| FL2-S-003 | 平台级幂等 NULL tenant | 唯一约束生效 |
| FL2-S-004 | 同键同摘要 | DUPLICATE_NOOP |
| FL2-S-005 | 同键不同摘要 | CONFLICT，首摘要不变 |
| FL2-S-006 | v1 零费用 | 无收入 journal |
| FL2-S-007 | v1 非零费用 | NEEDS_REVIEW |
| FL2-S-008 | roundHalfUp 边界 | 数学正确 |
| FL2-S-009 | 累计退款无漂移 | sum(delta)=target |
| FL2-S-010 | AR 已清偿退款 | 不贷记 AR |
| FL2-S-011 | 退款未确认 | 无 journal |
| FL2-S-012 | Rcum > P0 | REVERSAL_LIMIT_EXCEEDED |
| FL2-S-013 | 并发退款 | 只冲回一次 |
| FL2-S-014 | 同事务 journal 失败 | order CAS 回滚 |
| FL2-S-015 | UNKNOWN 全部存在 | CONFIRMED_COMMITTED |
| FL2-S-016 | UNKNOWN 部分存在 | Fail-Closed 事件 |
| FL2-S-017 | 收入政策未命中 | 不确认收入 |
| FL2-S-018 | observation-only | 不进 journal_line |
| FL2-S-019 | MEMO account 入 journal | 拒绝 |
| FL2-S-020 | 冻结 SHA | 未变 |

---

## 10. 实施前置条件

1. 创始人授权源码实施。
2. 创始人确认专用 PG16 E2E 数据库。
3. 授权 0024 正式化与 V2 注册。
4. 授权创建 `gcos_financial_owner` 与最小 ACL。
5. 授权修改 `OrderSettlementAdapter` 接线以调用 LedgerPostingPort。
6. Finance 批准 v1 零费用与 observation-only 政策；真实政策另行批准。
7. 冻结 SHA 复核通过。

---

## 11. 未授权事项

本任务及本规格不授权：

- 业务源码修改。
- Migration 创建或执行。
- SQL 执行或数据库连接。
- PostgreSQL 角色/权限/RLS 修改。
- V2 Ledger 控制文件修改。
- 真实 Provider / 真实资金 / 退款 / 结算。
- 生产部署。
- 商业发布声明。

---

## 12. 状态

```text
IMPLEMENTATION SPEC: FINAL
SOURCE: NOT IMPLEMENTED
MIGRATION: DRAFT ONLY / NOT EXECUTED
DATABASE: NOT VERIFIED
NEXT ACTION: WAIT FOR SOURCE IMPLEMENTATION AUTHORIZATION
```
