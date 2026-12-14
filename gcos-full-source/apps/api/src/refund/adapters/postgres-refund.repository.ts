import { AsyncLocalStorage } from 'node:async_hooks';
import { Inject, Injectable } from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';
import { newUlid } from '@gcos/shared';
import { DATABASE_POOL, withTenant } from '../../db/database.module';
import type { ProviderFundSource } from '../../financial-ledger/domain/refund-policy';
import type { QuoteFinancialSnapshot } from '../../financial-ledger/domain/quote-snapshot';
import { RefundDomainError } from '../refund.errors';
import type { RefundRepositoryPort } from '../refund.ports';
import type {
  LedgerRefundStatus,
  ProviderRefundStatus,
  RefundActorType,
  RefundAuditEntry,
  RefundOrderContext,
  RefundRecord,
  RefundStatus,
} from '../refund.types';

/**
 * R2 PostgreSQL RefundRepositoryPort adapter.
 *
 * All writes go through Migration 0025 SECURITY DEFINER functions with a fixed
 * search_path. The app role has no direct DML on refund tables. A transaction
 * is bound with app.tenant_id via withTenant(); an AsyncLocalStorage client is
 * reused by nested port calls inside one repository operation so the advisory
 * order-item lock covers the whole request/insert critical section.
 *
 * NO SQL IS EXECUTED AT IMPORT TIME.
 */
type Row = Record<string, unknown>;

const REFUND_STATUSES = new Set<RefundStatus>([
  'REQUESTED',
  'UNDER_REVIEW',
  'APPROVED',
  'REJECTED',
  'PROCESSING',
  'SUCCEEDED',
  'FAILED',
  'UNKNOWN',
  'CANCELLED',
]);
const PROVIDER_STATUSES = new Set<ProviderRefundStatus>([
  'NONE',
  'PENDING',
  'SUCCEEDED',
  'FAILED',
  'UNKNOWN',
  'DUPLICATE',
  'CONFLICT',
]);
const LEDGER_STATUSES = new Set<LedgerRefundStatus>([
  'NOT_ATTEMPTED',
  'OBSERVED_ONLY',
  'POSTED',
  'DUPLICATE_NOOP',
  'NEEDS_REVIEW',
  'REVERSAL_LIMIT_EXCEEDED',
  'POSTING_REJECTED',
]);
const FUND_SOURCES = new Set<ProviderFundSource>([
  'MERCHANT_PROCEEDS',
  'GCOS_CASH_CLEARING',
  'GCOS_SETTLEMENT_RECEIVABLE',
  'UNKNOWN',
]);

const ACTION_BY_STATUS: Readonly<Record<RefundStatus, string>> = {
  REQUESTED: 'REQUEST',
  UNDER_REVIEW: 'REVIEW',
  APPROVED: 'APPROVE',
  REJECTED: 'REJECT',
  PROCESSING: 'SUBMIT',
  SUCCEEDED: 'CONFIRM',
  FAILED: 'FAIL',
  UNKNOWN: 'UNKNOWN',
  CANCELLED: 'CANCEL',
};

const transactionClient = new AsyncLocalStorage<PoolClient>();

function json(value: unknown): string {
  return JSON.stringify(value, (_key, item) => (typeof item === 'bigint' ? item.toString() : item));
}

function row(value: unknown, label: string): Row {
  if (value === null || value === undefined || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`REFUND_DB_ROW_INVALID:${label}`);
  }
  return value as Row;
}

function id(value: unknown, label: string): string {
  if (typeof value !== 'string') throw new Error(`REFUND_DB_ID_INVALID:${label}`);
  // pg returns CHAR(n) padded with spaces.
  const trimmed = value.trim();
  if (!trimmed) throw new Error(`REFUND_DB_ID_INVALID:${label}`);
  return trimmed;
}

function nullableId(value: unknown, label: string): string | null {
  if (value === null || value === undefined) return null;
  return id(value, label);
}

function text(value: unknown, label: string): string {
  if (typeof value !== 'string') throw new Error(`REFUND_DB_TEXT_INVALID:${label}`);
  return value;
}

function nullableText(value: unknown, label: string): string | null {
  return value === null || value === undefined ? null : text(value, label);
}

function bigint(value: unknown, label: string): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' && Number.isSafeInteger(value)) return BigInt(value);
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) return BigInt(value.trim());
  throw new Error(`REFUND_DB_BIGINT_INVALID:${label}`);
}

function integer(value: unknown, label: string): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(parsed)) throw new Error(`REFUND_DB_INT_INVALID:${label}`);
  return parsed;
}

function bool(value: unknown, label: string): boolean {
  if (typeof value === 'boolean') return value;
  throw new Error(`REFUND_DB_BOOL_INVALID:${label}`);
}

function iso(value: unknown, label: string): string {
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) throw new Error(`REFUND_DB_DATE_INVALID:${label}`);
  return date.toISOString();
}

function status(value: unknown, label: string): RefundStatus {
  const parsed = text(value, label);
  if (!REFUND_STATUSES.has(parsed as RefundStatus))
    throw new Error(`REFUND_DB_STATUS_INVALID:${label}`);
  return parsed as RefundStatus;
}

function providerStatus(value: unknown): ProviderRefundStatus {
  const parsed = text(value, 'provider_status');
  if (!PROVIDER_STATUSES.has(parsed as ProviderRefundStatus)) {
    throw new Error('REFUND_DB_PROVIDER_STATUS_INVALID');
  }
  return parsed as ProviderRefundStatus;
}

function ledgerStatus(value: unknown): LedgerRefundStatus {
  const parsed = text(value, 'ledger_status');
  if (!LEDGER_STATUSES.has(parsed as LedgerRefundStatus)) {
    throw new Error('REFUND_DB_LEDGER_STATUS_INVALID');
  }
  return parsed as LedgerRefundStatus;
}

function fundSource(value: unknown): ProviderFundSource {
  const parsed = text(value, 'provider_fund_source');
  if (!FUND_SOURCES.has(parsed as ProviderFundSource))
    throw new Error('REFUND_DB_FUND_SOURCE_INVALID');
  return parsed as ProviderFundSource;
}

const QUOTE_SNAPSHOT_REQUIRED_KEYS = [
  'quoteId',
  'quoteHash',
  'productAmountMinor',
  'buyerPlatformFeeMinor',
  'merchantCommissionMinor',
  'buyerPayableTotalMinor',
  'merchantNetAmountMinor',
  'pricingCurrency',
  'transactionCurrency',
  'feePolicyVersion',
] as const;

export function parseStoredQuoteSnapshot(value: unknown): QuoteFinancialSnapshot | null {
  const q = row(value, 'quote_snapshot_jsonb');
  // Historical isolated-fixture rows persisted only a partial snapshot.
  // Report it as unavailable instead of fabricating facts: every refund
  // authorization / policy path requires a non-null, fully validated snapshot
  // and denies when it is absent. Wrong-typed present fields still throw.
  if (QUOTE_SNAPSHOT_REQUIRED_KEYS.some((key) => !(key in q))) return null;
  return {
    quoteId: id(q.quoteId, 'quoteId'),
    quoteHash: text(q.quoteHash, 'quoteHash'),
    productAmountMinor: bigint(q.productAmountMinor, 'productAmountMinor'),
    buyerPlatformFeeMinor: bigint(q.buyerPlatformFeeMinor, 'buyerPlatformFeeMinor'),
    merchantCommissionMinor: bigint(q.merchantCommissionMinor, 'merchantCommissionMinor'),
    buyerPayableTotalMinor: bigint(q.buyerPayableTotalMinor, 'buyerPayableTotalMinor'),
    merchantNetAmountMinor: bigint(q.merchantNetAmountMinor, 'merchantNetAmountMinor'),
    pricingCurrency: text(q.pricingCurrency, 'pricingCurrency'),
    transactionCurrency: text(q.transactionCurrency, 'transactionCurrency'),
    feePolicyVersion: integer(q.feePolicyVersion, 'feePolicyVersion'),
  };
}

function orderContext(value: unknown): RefundOrderContext {
  const c = row(value, 'order_context');
  const entitlement =
    Array.isArray(c.entitlements) && c.entitlements.length > 0
      ? row(c.entitlements[0], 'entitlement')
      : null;
  const firstItem =
    Array.isArray(c.items) && c.items.length > 0 ? row(c.items[0], 'order_item') : null;
  const signal = c.fulfillmentSignal === 'CANDIDATE' ? 'CANDIDATE' : 'NONE';
  const evidenceMode =
    c.evidenceMode === 'MOCK_ONLY_ORDER_BINDING'
      ? 'MOCK_ONLY_ORDER_BINDING'
      : c.evidenceMode === 'NO_AUTHORITATIVE_BINDING'
        ? 'NO_AUTHORITATIVE_BINDING'
        : undefined;
  return {
    tenantId: id(c.tenantId, 'tenantId'),
    buyerRef: nullableText(c.buyerRef, 'buyerRef') ?? '',
    orderId: id(c.orderId, 'orderId'),
    orderItemId:
      nullableId(c.orderItemId, 'orderItemId') ??
      (firstItem ? id(firstItem.orderItemId, 'items[0].orderItemId') : ''),
    orderNo: text(c.orderNo, 'orderNo'),
    productId: id(c.productId, 'productId'),
    orderStatus: text(c.orderStatus, 'orderStatus'),
    amountMinor: bigint(c.orderAmountMinor, 'orderAmountMinor'),
    currency: text(c.currency, 'currency'),
    quoteSnapshot: c.quoteSnapshot ? parseStoredQuoteSnapshot(c.quoteSnapshot) : null,
    originalJournalId: nullableId(c.originalJournalId, 'originalJournalId') ?? '',
    arOutstandingMinor: bigint(c.arOutstandingMinor, 'arOutstandingMinor'),
    entitlementId:
      c.entitlementId === null || c.entitlementId === undefined
        ? null
        : id(c.entitlementId, 'entitlementId'),
    entitlementStatus: entitlement
      ? (text(entitlement.status, 'entitlementStatus') as 'active' | 'revoked')
      : null,
    fulfillmentSignal: signal,
    evidenceMode,
    bindingId: nullableId(c.bindingId, 'bindingId'),
    bindingEvidenceSha256: nullableText(c.bindingEvidenceSha256, 'bindingEvidenceSha256'),
    paymentEventRef: nullableText(c.paymentEventRef, 'paymentEventRef'),
    financialEventId: nullableId(c.financialEventId, 'financialEventId'),
  };
}

export function parseRefundAuditEntry(value: unknown): RefundAuditEntry | null {
  const a = row(value, 'audit');
  // 2026-12-03 isolated fixtures wrote an initial audit with to_status NULL.
  // It carries no authoritative transition, so omit it from status history;
  // never invent a status or use it for authorization.
  if (a.to_status === null || a.to_status === undefined) return null;
  const from =
    a.from_status === null || a.from_status === undefined
      ? null
      : status(a.from_status, 'from_status');
  const to = status(a.to_status, 'to_status');
  const actor = text(a.actor_type, 'actor_type');
  return {
    auditId: id(a.audit_id, 'audit_id'),
    refundId: id(a.refund_id, 'audit_refund_id'),
    tenantId: id(a.tenant_id, 'audit_tenant_id'),
    fromStatus: from,
    toStatus: to,
    actorType: actor === 'PLATFORM' ? 'PLATFORM' : 'BUYER',
    actorId: text(a.actor_id, 'actor_id'),
    reasonCode: text(a.reason_code, 'reason_code'),
    evidenceSha256: nullableText(a.evidence_sha256, 'evidence_sha256'),
    idempotencyKey: text(a.idempotency_key, 'audit_idempotency_key'),
    createdAt: iso(a.created_at, 'audit_created_at'),
  };
}

function refundRecord(value: unknown, audits: readonly RefundAuditEntry[]): RefundRecord {
  const r = row(value, 'refund_request');
  return {
    refundId: id(r.refund_id, 'refund_id'),
    tenantId: id(r.tenant_id, 'tenant_id'),
    buyerRef: text(r.buyer_ref, 'buyer_ref'),
    orderId: id(r.order_id, 'order_id'),
    orderItemId: id(r.order_item_id, 'order_item_id'),
    orderNo: text(r.order_no, 'order_no'),
    productId: id(r.product_id, 'product_id'),
    amountMinor: bigint(r.amount_minor, 'amount_minor'),
    currency: text(r.currency, 'currency'),
    reason: text(r.reason, 'reason'),
    status: status(r.status, 'status'),
    generation: integer(r.generation, 'generation'),
    providerStatus: providerStatus(r.provider_status),
    providerRefundReference: nullableText(r.provider_refund_reference, 'provider_refund_reference'),
    providerFundSource: fundSource(r.provider_fund_source),
    ledgerStatus: ledgerStatus(r.ledger_status),
    ledgerJournalId:
      r.ledger_journal_id === null || r.ledger_journal_id === undefined
        ? null
        : id(r.ledger_journal_id, 'ledger_journal_id'),
    evidenceDigest:
      r.evidence_digest === null || r.evidence_digest === undefined
        ? null
        : text(r.evidence_digest, 'evidence_digest'),
    idempotencyKey: text(r.idempotency_key, 'idempotency_key'),
    isMockRefund: true,
    isFullRefund: bool(r.is_full_refund, 'is_full_refund'),
    cumulativeRefundMinor: bigint(r.cumulative_refund_minor, 'cumulative_refund_minor'),
    refundIncrementMinor: bigint(r.refund_increment_minor, 'refund_increment_minor'),
    entitlementRevoked: bool(r.entitlement_revoked, 'entitlement_revoked'),
    quoteSnapshot: parseStoredQuoteSnapshot(r.quote_snapshot_jsonb),
    originalJournalId: nullableId(r.original_journal_id, 'original_journal_id') ?? '',
    evidenceMode: r.authoritative_binding_id ? 'MOCK_ONLY_ORDER_BINDING' : undefined,
    bindingId: nullableId(r.authoritative_binding_id, 'authoritative_binding_id'),
    bindingEvidenceSha256: nullableText(r.evidence_digest, 'binding_evidence_digest'),
    authoritativeBindingId: nullableId(r.authoritative_binding_id, 'authoritative_binding_id'),
    arOutstandingMinor: bigint(r.ar_outstanding_minor, 'ar_outstanding_minor'),
    entitlementId:
      r.entitlement_id === null || r.entitlement_id === undefined
        ? null
        : id(r.entitlement_id, 'entitlement_id'),
    createdAt: iso(r.created_at, 'created_at'),
    updatedAt: iso(r.updated_at, 'updated_at'),
    audits,
  };
}

function tenantFromKey(key: string, prefix: string): string | null {
  if (!key.startsWith(prefix)) return null;
  const tenant = key.slice(prefix.length).split(':')[0];
  return /^[0-9A-HJKMNP-TV-Z]{26}$/.test(tenant) ? tenant : null;
}

@Injectable()
export class PostgresRefundRepository implements RefundRepositoryPort {
  private readonly tenantByRefund = new Map<string, string>();

  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  private async withClient<T>(
    tenantId: string | null,
    fn: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    const active = transactionClient.getStore();
    if (active) return fn(active);
    return withTenant(this.pool, tenantId ? { tenantId } : {}, fn);
  }

  private async lockItem(client: PoolClient, tenantId: string, orderItemId: string): Promise<void> {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
      `${tenantId}:${orderItemId}`,
    ]);
  }

  async seedOrderContext(): Promise<void> {
    throw new RefundDomainError('NOT_SUPPORTED', 'seedOrderContext is test-fixture only');
  }

  async getOrderContext(tenantId: string, orderId: string): Promise<RefundOrderContext | null> {
    return this.withClient(tenantId, async (client) => {
      const result = await client.query<{ payload: unknown }>(
        `SELECT public.gcos_refund_load_order_context_v2($1, $2) AS payload`,
        [tenantId, orderId],
      );
      return result.rows[0]?.payload ? orderContext(result.rows[0].payload) : null;
    });
  }

  async findOrderContextByOrderId(orderId: string): Promise<RefundOrderContext | null> {
    const tenant = await this.withClient(null, async (client) => {
      const result = await client.query<{ tenant: string | null }>(
        `SELECT public.gcos_refund_resolve_order_tenant($1) AS tenant`,
        [orderId],
      );
      return result.rows[0]?.tenant ?? null;
    });
    return tenant ? this.getOrderContext(tenant, orderId) : null;
  }

  async withOrderItemLock<T>(
    tenantId: string,
    orderItemId: string,
    work: () => Promise<T>,
  ): Promise<T> {
    const active = transactionClient.getStore();
    if (active) {
      await this.lockItem(active, tenantId, orderItemId);
      return transactionClient.run(active, work);
    }
    return withTenant(this.pool, { tenantId }, async (client) => {
      await this.lockItem(client, tenantId, orderItemId);
      return transactionClient.run(client, work);
    });
  }

  private async hydrate(
    client: PoolClient,
    tenantId: string,
    payload: unknown,
  ): Promise<RefundRecord> {
    const audits = await client.query<{ payload: unknown }>(
      `SELECT public.gcos_refund_get_audits($1, $2) AS payload`,
      [tenantId, id(row(payload, 'payload').refund_id, 'refund_id')],
    );
    const list = audits.rows[0]?.payload;
    const entries = Array.isArray(list)
      ? list.map(parseRefundAuditEntry).filter((entry): entry is RefundAuditEntry => entry !== null)
      : [];
    const record = refundRecord(payload, entries);
    this.tenantByRefund.set(record.refundId, record.tenantId);
    return record;
  }

  async findByRequestIdempotency(key: string): Promise<RefundRecord | null> {
    const tenantId = tenantFromKey(key, 'refund-request:');
    if (!tenantId) return null;
    return this.withClient(tenantId, async (client) => {
      const result = await client.query<{ payload: unknown }>(
        `SELECT public.gcos_refund_get_by_request_idem($1) AS payload`,
        [key],
      );
      const payload = result.rows[0]?.payload;
      return payload ? this.hydrate(client, tenantId, payload) : null;
    });
  }

  async findByEvidenceIdempotency(key: string): Promise<RefundRecord | null> {
    const tenantId = tenantFromKey(key, 'refund-evidence:');
    if (!tenantId) return null;
    return this.withClient(tenantId, async (client) => {
      const identityResult = await client.query<{ payload: Row }>(
        `SELECT public.gcos_refund_find_evidence($1) AS payload`,
        [key],
      );
      const identity = identityResult.rows[0]?.payload;
      if (!identity) return null;
      const refundId = id(identity.refundId, 'identity refundId');
      const result = await client.query<{ payload: unknown }>(
        `SELECT public.gcos_refund_get($1, $2) AS payload`,
        [tenantId, refundId],
      );
      const payload = result.rows[0]?.payload;
      if (!payload) return null;
      const record = await this.hydrate(client, tenantId, payload);
      const firstDigest = nullableText(identity.firstDigest, 'firstDigest');
      return firstDigest ? { ...record, evidenceDigest: firstDigest } : record;
    });
  }

  async indexEvidenceIdempotency(_key: string, _refundId: string): Promise<void> {
    // setFirstEvidence() calls gcos_refund_record_evidence(), which creates the
    // durable digest-free key binding. No second write is permitted here.
    return;
  }

  private async resolveRefundTenant(refundId: string): Promise<string | null> {
    const remembered = this.tenantByRefund.get(refundId);
    if (remembered) return remembered;
    return this.withClient(null, async (client) => {
      const result = await client.query<{ tenant: string | null }>(
        `SELECT public.gcos_refund_resolve_refund_tenant($1) AS tenant`,
        [refundId],
      );
      return result.rows[0]?.tenant ?? null;
    });
  }

  async getFirstEvidence(
    refundId: string,
    providerRefundReference: string,
  ): Promise<string | null> {
    const tenantId = await this.resolveRefundTenant(refundId);
    if (!tenantId) return null;
    return this.withClient(tenantId, async (client) => {
      const result = await client.query<{ digest: string | null }>(
        `SELECT public.gcos_refund_get_first_evidence($1, $2) AS digest`,
        [refundId, providerRefundReference],
      );
      return result.rows[0]?.digest ?? null;
    });
  }

  async setFirstEvidence(
    refundId: string,
    providerRefundReference: string,
    digest: string,
  ): Promise<void> {
    const tenantId = await this.resolveRefundTenant(refundId);
    if (!tenantId) throw new RefundDomainError('REFUND_NOT_FOUND', 'Refund not found');
    const key = `refund-evidence:${tenantId}:${refundId}:${providerRefundReference}`;
    await this.withClient(tenantId, async (client) => {
      await client.query(`SELECT public.gcos_refund_record_evidence($1::jsonb)`, [
        json({
          tenantId,
          idempotencyKey: key,
          refundId,
          providerRefundReference,
          evidenceSha256: digest,
          actorId: 'SYSTEM',
          auditId: newUlid(),
        }),
      ]);
    });
  }

  async get(refundId: string): Promise<RefundRecord | null> {
    const tenantId = await this.resolveRefundTenant(refundId);
    if (!tenantId) return null;
    return this.withClient(tenantId, async (client) => {
      const result = await client.query<{ payload: unknown }>(
        `SELECT public.gcos_refund_get($1, $2) AS payload`,
        [tenantId, refundId],
      );
      const payload = result.rows[0]?.payload;
      return payload ? this.hydrate(client, tenantId, payload) : null;
    });
  }

  async insert(record: RefundRecord): Promise<void> {
    // Never persist an authoritative refund without a complete financial
    // snapshot. Legacy partial snapshots are read-only/unavailable records.
    const snapshot = record.quoteSnapshot;
    if (!snapshot) throw new Error('REFUND_QUOTE_SNAPSHOT_REQUIRED');
    await this.withOrderItemLock(record.tenantId, record.orderItemId, async () => {
      await this.withClient(record.tenantId, async (client) => {
        const initial = record.audits.find((a) => a.toStatus === 'REQUESTED') ?? record.audits[0];
        const isBinding = record.evidenceMode === 'MOCK_ONLY_ORDER_BINDING';
        const payload = {
          tenantId: record.tenantId,
          refundId: record.refundId,
          orderId: record.orderId,
          orderItemId: record.orderItemId,
          productId: record.productId,
          buyerRef: record.buyerRef,
          amountMinor: record.amountMinor.toString(),
          principalMinor: snapshot.productAmountMinor.toString(),
          currency: record.currency,
          reason: record.reason,
          idempotencyKey: record.idempotencyKey,
          isFullRefund: record.isFullRefund,
          quoteSnapshot: snapshot,
          originalJournalId: record.originalJournalId,
          arOutstandingMinor: record.arOutstandingMinor.toString(),
          entitlementId: record.entitlementId,
          transitionId: newUlid(),
          auditId: initial?.auditId ?? newUlid(),
          actorId: initial?.actorId ?? record.buyerRef,
          reasonCode: initial?.reasonCode ?? 'BUYER_REFUND_REQUESTED',
          requestId: initial?.auditId ?? newUlid(),
          ...(isBinding
            ? {
                bindingId: record.bindingId,
                bindingEvidenceSha256: record.bindingEvidenceSha256,
              }
            : {}),
        };
        const functionName = isBinding
          ? 'gcos_refund_insert_request_v2'
          : 'gcos_refund_insert_request';
        await client.query(`SELECT public.${functionName}($1::jsonb)`, [json(payload)]);
        this.tenantByRefund.set(record.refundId, record.tenantId);
      });
    });
  }

  async update(record: RefundRecord): Promise<void> {
    const audit = record.audits[record.audits.length - 1];
    if (!audit || audit.toStatus !== record.status) {
      throw new RefundDomainError('REFUND_STATE_CONFLICT', 'Missing transition audit');
    }
    if (record.generation < 2) {
      throw new RefundDomainError('REFUND_STATE_CONFLICT', 'Invalid transition generation');
    }
    const actorType: RefundActorType = audit.actorType;
    await this.withClient(record.tenantId, async (client) => {
      await this.lockItem(client, record.tenantId, record.orderItemId);
      await client.query(`SELECT public.gcos_refund_transition($1::jsonb)`, [
        json({
          tenantId: record.tenantId,
          refundId: record.refundId,
          toStatus: record.status,
          generation: record.generation - 1,
          actorType,
          actorId: audit.actorId,
          reasonCode: audit.reasonCode,
          evidenceSha256: audit.evidenceSha256,
          idempotencyKey: record.idempotencyKey,
          transitionId: newUlid(),
          auditId: audit.auditId,
          action: ACTION_BY_STATUS[record.status],
          requestId: audit.auditId,
        }),
      ]);
      this.tenantByRefund.set(record.refundId, record.tenantId);
    });
  }

  async updateMetadata(record: RefundRecord): Promise<void> {
    await this.withClient(record.tenantId, async (client) => {
      await client.query(`SELECT public.gcos_refund_update_metadata($1::jsonb)`, [
        json({
          tenantId: record.tenantId,
          refundId: record.refundId,
          generation: record.generation,
          providerStatus: record.providerStatus,
          providerRefundReference: record.providerRefundReference,
          providerFundSource: record.providerFundSource,
          ledgerStatus: record.ledgerStatus,
          ledgerJournalId: record.ledgerJournalId,
          evidenceDigest: record.evidenceDigest,
          cumulativeRefundMinor: record.cumulativeRefundMinor.toString(),
          refundIncrementMinor: record.refundIncrementMinor.toString(),
          entitlementRevoked: record.entitlementRevoked,
        }),
      ]);
      this.tenantByRefund.set(record.refundId, record.tenantId);
    });
  }

  async listByTenant(tenantId: string): Promise<RefundRecord[]> {
    return this.withClient(tenantId, async (client) => {
      const result = await client.query<{ payload: unknown }>(
        `SELECT public.gcos_refund_list_by_tenant($1) AS payload`,
        [tenantId],
      );
      const payload = result.rows[0]?.payload;
      if (!Array.isArray(payload)) return [];
      const records: RefundRecord[] = [];
      for (const item of payload) records.push(await this.hydrate(client, tenantId, item));
      return records;
    });
  }

  async listByBuyer(buyerRef: string): Promise<RefundRecord[]> {
    return this.withClient(null, async (client) => {
      const result = await client.query<{ payload: unknown }>(
        `SELECT public.gcos_refund_list_refunds_by_buyer($1) AS payload`,
        [buyerRef],
      );
      const payload = result.rows[0]?.payload;
      if (!Array.isArray(payload)) return [];
      const records: RefundRecord[] = [];
      for (const item of payload) {
        const tenantId = id(row(item, 'refund').tenant_id, 'tenant_id');
        records.push(await this.hydrate(client, tenantId, item));
      }
      return records;
    });
  }

  async appendAudit(entry: RefundAuditEntry): Promise<void> {
    // 0025 gcos_refund_transition() writes status transition + audit in the
    // same transaction. A second append here would duplicate the audit row.
    this.tenantByRefund.set(entry.refundId, entry.tenantId);
    return;
  }
}
