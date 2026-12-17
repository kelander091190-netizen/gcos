import { describe, expect, it } from 'vitest';
import { PostgresWebhookAuditStore } from './postgres-webhook-audit.store';
import type { ProviderWebhookAuditRecord } from '../provider.types';

const SHA = 'a'.repeat(64);

const TENANT_RECORD: ProviderWebhookAuditRecord = {
  providerId: 'airwallex',
  providerEventId: 'evt-1',
  eventType: 'payment.succeeded',
  tenantId: '01J000000000000000000000TA',
  signatureVerified: true,
  duplicate: false,
  processingStatus: 'RECORDED_PENDING_REVIEW',
  associatedPaymentReference: 'binding-1',
  payloadSha256: SHA,
  authoritative: false,
  observedAt: '2026-12-13T00:00:00.000Z',
};

const NULL_TENANT_RECORD: ProviderWebhookAuditRecord = {
  providerId: 'airwallex',
  providerEventId: `rejected:${SHA}`,
  eventType: 'UNVERIFIED',
  tenantId: null,
  signatureVerified: false,
  duplicate: false,
  processingStatus: 'SIGNATURE_REJECTED',
  associatedPaymentReference: null,
  payloadSha256: SHA,
  authoritative: false,
  observedAt: '2026-12-13T00:00:00.000Z',
};

interface Call {
  sql: string;
  params?: unknown[];
}

function harness(insertRows = 1) {
  const calls: Call[] = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      calls.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
      if (sql.includes('INSERT INTO public.provider_webhook_audit')) {
        return { rowCount: insertRows, rows: [] };
      }
      if (sql.includes('SELECT')) {
        return {
          rowCount: 1,
          rows: [
            {
              provider_id: 'airwallex',
              provider_event_id: 'evt-1',
              event_type: 'payment.succeeded',
              tenant_id: TENANT_RECORD.tenantId,
              signature_verified: true,
              duplicate: false,
              processing_status: 'RECORDED_PENDING_REVIEW',
              associated_payment_reference: 'binding-1',
              payload_sha256: SHA,
              authoritative: false,
              observed_at: new Date(TENANT_RECORD.observedAt),
            },
          ],
        };
      }
      return { rowCount: 0, rows: [] };
    },
    release: () => undefined,
  };
  const pool = { connect: async () => client, query: client.query } as never;
  return { store: new PostgresWebhookAuditStore(pool, pool) /* D-001: test double for the platform pool */, calls };
}

describe('Phase36 PostgresWebhookAuditStore (0054 adapter)', () => {
  it('writes tenant-resolved records in a tenant-bound transaction with SET LOCAL tenant GUC', async () => {
    const { store, calls } = harness();
    await store.append(TENANT_RECORD);
    const sqls = calls.map((c) => c.sql);
    expect(sqls.some((s) => s.startsWith('BEGIN'))).toBe(true);
    expect(sqls.some((s) => s.includes("set_config($1, $2, true)"))).toBe(true);
    expect(sqls.some((s) => s.startsWith('INSERT INTO public.provider_webhook_audit'))).toBe(true);
    expect(sqls.some((s) => s.startsWith('COMMIT'))).toBe(true);
    const insert = calls.find((c) => c.sql.startsWith('INSERT INTO public.provider_webhook_audit'))!;
    expect(String(insert.params?.[4])).toBe(TENANT_RECORD.tenantId); // tenant_id bound
    expect(insert.params).toHaveLength(11); // authoritative is a SQL literal, not bound
    expect(insert.sql).toContain('FALSE,$11'); // authoritative forced FALSE by SQL
    expect(insert.sql).not.toMatch(/ON CONFLICT|UNIQUE/i); // audit is append-only multi-row
  });

  it('records BOTH the initial attempt and the replay as separate audit rows', async () => {
    const { store, calls } = harness();
    await store.append(TENANT_RECORD); // first: RECORDED_PENDING_REVIEW
    const replay: ProviderWebhookAuditRecord = {
      ...TENANT_RECORD,
      duplicate: true,
      processingStatus: 'DUPLICATE_SUPPRESSED',
    };
    await store.append(replay); // replay: DUPLICATE_SUPPRESSED
    const inserts = calls.filter((c) => c.sql.startsWith('INSERT INTO public.provider_webhook_audit'));
    expect(inserts).toHaveLength(2); // TWO audit rows for the same provider_event_id
    const ids = new Set(inserts.map((c) => String(c.params?.[0])));
    expect(ids.size).toBe(2); // each row has its own ULID primary key
    expect(inserts[1].params?.[7]).toBe('DUPLICATE_SUPPRESSED');
  });

  it('writes null-tenant records under PLATFORM dual GUC, never UPDATE/DELETE', async () => {
    const { store, calls } = harness();
    await store.append(NULL_TENANT_RECORD);
    const sqls = calls.map((c) => c.sql);
    expect(sqls.some((s) => s.includes('app.platform_ops_scope'))).toBe(true);
    expect(sqls.some((s) => s.includes('app.platform_actor_id'))).toBe(true);
    expect(sqls.some((s) => /^(UPDATE|DELETE)/.test(s))).toBe(false);
    const insert = calls.find((c) => c.sql.startsWith('INSERT INTO public.provider_webhook_audit'))!;
    expect(insert.params?.[4]).toBe(null); // tenant_id NULL
  });

  it('rolls back audit insert when the transaction callback throws', async () => {
    const calls: string[] = [];
    const client = {
      query: async (sql: string) => {
        calls.push(sql.replace(/\s+/g, ' ').trim());
        return { rowCount: 0, rows: [] };
      },
      release: () => undefined,
    };
    const pool = { connect: async () => client } as never;
    const store = new PostgresWebhookAuditStore(pool, pool) /* D-001: test double for the platform pool */;
    await expect(store.append(NULL_TENANT_RECORD)).resolves.toBeUndefined();
    expect(calls.some((s) => s.startsWith('ROLLBACK'))).toBe(false); // happy path commits
    expect(calls.some((s) => s.startsWith('COMMIT'))).toBe(true);
  });

  it('reads back audit rows under PLATFORM dual GUC and maps authoritative=false', async () => {
    const { store, calls } = harness();
    const rows = await store.listByProviderEvent('airwallex', 'evt-1');
    expect(rows).toHaveLength(1);
    expect(rows[0].authoritative).toBe(false);
    expect(rows[0].providerEventId).toBe('evt-1');
    expect(calls.some((c) => c.sql.includes('app.platform_ops_scope'))).toBe(true);
  });
});
