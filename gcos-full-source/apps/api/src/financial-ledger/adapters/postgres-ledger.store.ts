import { Inject, Injectable } from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';
import { DATABASE_POOL, withTenant } from '../../db/database.module';
import type {
  EventStateTransition,
  FinancialEventInput,
  FinancialEventRecord,
} from '../domain/financial-event';
import type { IdempotencyKey, IdempotencyRecord } from '../domain/idempotency';
import type { JournalDraft } from '../domain/journal';
import type {
  AuditInput,
  LedgerStore,
  ReversalState,
  StoredJournal,
} from '../ports/ledger-store.port';

function toJson(value: unknown): string {
  return JSON.stringify(value, (_key, item) => (typeof item === 'bigint' ? item.toString() : item));
}

function bigintFrom(value: unknown, label: string): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'string' && /^-?\d+$/.test(value)) return BigInt(value);
  if (typeof value === 'number' && Number.isSafeInteger(value)) return BigInt(value);
  throw new Error(`LEDGER_BIGINT_INVALID:${label}`);
}

function nullable(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

/**
 * Production persistence adapter. All mutating paths call SECURITY DEFINER
 * functions in Migration 0024 with a fixed search_path. No direct DML is
 * issued against immutable financial tables.
 */
@Injectable()
export class PostgresLedgerStore implements LedgerStore {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  private async inTenant<T>(
    tenantId: string | null,
    fn: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    return withTenant(this.pool, tenantId ? { tenantId } : {}, fn);
  }

  async getEvent(
    tenantId: string | null,
    scope: string,
    key: string,
  ): Promise<FinancialEventRecord | null> {
    return this.inTenant(tenantId, async (client) => {
      const result = await client.query<{ payload: unknown }>(
        `SELECT public.gcos_financial_get_event($1, $2, $3) AS payload`,
        [tenantId, scope, key],
      );
      return this.parseEvent(result.rows[0]?.payload);
    });
  }

  async insertEvent(input: FinancialEventInput, eventId: string): Promise<FinancialEventRecord> {
    return this.inTenant(input.tenantId, async (client) => {
      const result = await client.query<{ payload: unknown }>(
        `SELECT public.gcos_financial_record_event($1::jsonb) AS payload`,
        [toJson({ ...input, eventId })],
      );
      const event = this.parseEvent(result.rows[0]?.payload);
      if (!event) throw new Error('FINANCIAL_EVENT_INSERT_FAILED');
      return event;
    });
  }

  async transitionEvent(transition: EventStateTransition): Promise<void> {
    await this.inTenant(transition.tenantId, async (client) => {
      await client.query(`SELECT public.gcos_financial_transition_event($1::jsonb)`, [
        toJson(transition),
      ]);
    });
  }

  async getIdempotency(key: IdempotencyKey): Promise<IdempotencyRecord | null> {
    return this.inTenant(key.tenantId, async (client) => {
      const result = await client.query<{ payload: unknown }>(
        `SELECT public.gcos_financial_idempotency_get($1, $2, $3) AS payload`,
        [key.scope, key.tenantId, key.key],
      );
      return this.parseIdempotency(result.rows[0]?.payload);
    });
  }

  async insertIdempotency(record: IdempotencyRecord): Promise<void> {
    await this.inTenant(record.idempotencyKey.tenantId, async (client) => {
      await client.query(`SELECT public.gcos_financial_idempotency_insert($1::jsonb)`, [
        toJson(record),
      ]);
    });
  }

  async finalizeIdempotency(
    key: IdempotencyKey,
    journalId: string | null,
    outcome: IdempotencyRecord['outcome'],
  ): Promise<void> {
    await this.inTenant(key.tenantId, async (client) => {
      await client.query(`SELECT public.gcos_financial_idempotency_finalize($1, $2, $3, $4, $5)`, [
        key.scope,
        key.tenantId,
        key.key,
        journalId,
        outcome,
      ]);
    });
  }

  async getJournal(
    tenantId: string | null,
    scope: string,
    key: string,
  ): Promise<StoredJournal | null> {
    return this.inTenant(tenantId, async (client) => {
      const result = await client.query<{ payload: unknown }>(
        `SELECT public.gcos_financial_get_journal($1, $2, $3) AS payload`,
        [tenantId, scope, key],
      );
      return this.parseJournal(result.rows[0]?.payload);
    });
  }

  async insertJournal(
    draft: JournalDraft,
    digest: string,
    journalId: string,
  ): Promise<StoredJournal> {
    return this.inTenant(draft.tenantId, async (client) => {
      const result = await client.query<{ payload: unknown }>(
        `SELECT public.gcos_financial_post_journal($1::jsonb) AS payload`,
        [toJson({ ...draft, digest, journalId })],
      );
      const journal = this.parseJournal(result.rows[0]?.payload);
      if (!journal) throw new Error('FINANCIAL_JOURNAL_INSERT_FAILED');
      return journal;
    });
  }

  async recordObservation(input: {
    tenantId: string;
    accountCode: string;
    sourceEventId: string;
    amountMinor: bigint;
    currency: string;
    providerReference: string;
    payloadSha256: string;
  }): Promise<void> {
    await this.inTenant(input.tenantId, async (client) => {
      await client.query(`SELECT public.gcos_financial_record_observation($1::jsonb)`, [
        toJson(input),
      ]);
    });
  }

  async getReversalState(
    tenantId: string,
    originalJournalId: string,
    currency: string,
  ): Promise<ReversalState | null> {
    return this.parseReversalState(
      await this.readReversalState(tenantId, originalJournalId, currency, false, 'BUYER_FEE'),
    );
  }

  async lockReversalState(
    tenantId: string,
    originalJournalId: string,
    currency: string,
    feeType: string,
  ): Promise<ReversalState | null> {
    return this.parseReversalState(
      await this.readReversalState(tenantId, originalJournalId, currency, true, feeType),
    );
  }

  private async readReversalState(
    tenantId: string,
    originalJournalId: string,
    currency: string,
    forUpdate: boolean,
    feeType: string,
  ): Promise<unknown> {
    return this.inTenant(tenantId, async (client) => {
      const result = await client.query<{ payload: unknown }>(
        `SELECT public.gcos_financial_get_reversal_state($1, $2, $3, $4) AS payload`,
        [originalJournalId, currency, feeType, forUpdate],
      );
      return result.rows[0]?.payload;
    });
  }

  async upsertReversalState(
    tenantId: string,
    state: ReversalState,
    feeType: string,
  ): Promise<void> {
    await this.inTenant(tenantId, async (client) => {
      await client.query(`SELECT public.gcos_financial_upsert_reversal_state($1::jsonb)`, [
        toJson({ ...state, feeType }),
      ]);
    });
  }

  async writeAudit(input: AuditInput): Promise<void> {
    await this.inTenant(input.tenantId, async (client) => {
      await client.query(`SELECT public.gcos_financial_write_audit($1::jsonb)`, [toJson(input)]);
    });
  }

  async resolveReversalAccounts(input: {
    tenantId: string;
    originalJournalId: string;
    originalArCode: string;
    contraRevenueCode: string;
    delta: bigint;
    arOutstandingMinor: bigint;
    providerRefundConfirmed: boolean;
    providerFundSource:
      'MERCHANT_PROCEEDS' | 'GCOS_CASH_CLEARING' | 'GCOS_SETTLEMENT_RECEIVABLE' | 'UNKNOWN';
  }): Promise<{ debitAccountCode: string; creditAccountCode: string }> {
    return this.inTenant(input.tenantId, async (client) => {
      const result = await client.query<{ debit: string; credit: string }>(
        `SELECT debit, credit FROM public.gcos_financial_resolve_reversal_accounts($1::jsonb)`,
        [toJson(input)],
      );
      const row = result.rows[0];
      if (!row) throw new Error('REVERSAL_ACCOUNT_MAPPING_MISSING');
      return { debitAccountCode: row.debit, creditAccountCode: row.credit };
    });
  }

  private parseEvent(payload: unknown): FinancialEventRecord | null {
    if (!payload || typeof payload !== 'object') return null;
    const row = payload as Record<string, unknown>;
    return {
      eventId: String(row.eventId),
      tenantId: nullable(row.tenantId),
      ownerScope: row.ownerScope as FinancialEventRecord['ownerScope'],
      eventType: String(row.eventType),
      sourceDomain: row.sourceDomain as FinancialEventRecord['sourceDomain'],
      externalReference: nullable(row.externalReference),
      idempotencyScope: String(row.idempotencyScope),
      idempotencyKey: String(row.idempotencyKey),
      digest: String(row.digest),
      firstDigest: String(row.firstDigest ?? row.digest),
      amountMinor: bigintFrom(row.amountMinor, 'event.amountMinor'),
      currency: String(row.currency),
      effectiveAt: String(row.effectiveAt),
      policyVersion: Number(row.policyVersion),
      payloadSha256: String(row.payloadSha256),
      recordedState: (row.recordedState ?? 'OBSERVED') as FinancialEventRecord['recordedState'],
    };
  }

  private parseIdempotency(payload: unknown): IdempotencyRecord | null {
    if (!payload || typeof payload !== 'object') return null;
    const row = payload as Record<string, unknown>;
    const key = row.idempotencyKey as Record<string, unknown>;
    return {
      idempotencyKey: {
        scope: String(key.scope),
        tenantId: nullable(key.tenantId),
        key: String(key.key),
      },
      requestHash: String(row.requestHash),
      firstEventId: String(row.firstEventId),
      firstJournalId: nullable(row.firstJournalId),
      outcome: row.outcome as IdempotencyRecord['outcome'],
    };
  }

  private parseJournal(payload: unknown): StoredJournal | null {
    if (!payload || typeof payload !== 'object') return null;
    const row = payload as Record<string, unknown>;
    const draft = row.draft as unknown as JournalDraft;
    return {
      journalId: String(row.journalId),
      digest: String(row.digest),
      draft: {
        ...draft,
        tenantId: nullable(draft.tenantId),
        lines: draft.lines.map((line) => ({
          ...line,
          amountMinor: bigintFrom(line.amountMinor, 'journalLine'),
        })),
      },
    };
  }

  private parseReversalState(payload: unknown): ReversalState | null {
    if (!payload || typeof payload !== 'object') return null;
    const row = payload as Record<string, unknown>;
    return {
      originalJournalId: String(row.originalJournalId),
      currency: String(row.currency),
      Rcum: bigintFrom(row.Rcum, 'Rcum'),
      rBPrev: bigintFrom(row.rBPrev, 'rBPrev'),
      rMPrev: bigintFrom(row.rMPrev, 'rMPrev'),
      providerEvidenceDigest: String(row.providerEvidenceDigest),
      generation: Number(row.generation),
      roundingDeltaScaledB: bigintFrom(row.roundingDeltaScaledB, 'roundingDeltaScaledB'),
      roundingDeltaScaledM: bigintFrom(row.roundingDeltaScaledM, 'roundingDeltaScaledM'),
    };
  }
}
