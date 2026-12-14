import { describe, expect, it } from 'vitest';
import type { Pool, PoolClient } from 'pg';
import { OrderExpectedEvidenceProvider } from './order-expected-evidence.provider';

const TENANT = '01J0000000000000000000000A';
const INTENT = '01J0000000000000000000000P';

class FakeClient {
  readonly calls: Array<{ sql: string; params?: readonly unknown[] }> = [];
  constructor(private readonly rows: unknown[]) {}
  async query(sql: string, params?: unknown[]): Promise<{ rows: unknown[]; rowCount: number }> {
    this.calls.push({ sql, params });
    return { rows: this.rows, rowCount: this.rows.length };
  }
  release(): void {}
}

class FakePool {
  readonly client: FakeClient;
  constructor(rows: unknown[]) {
    this.client = new FakeClient(rows);
  }
  async connect(): Promise<PoolClient> {
    return this.client as unknown as PoolClient;
  }
}

describe('OrderExpectedEvidenceProvider', () => {
  it('derives trusted evidence from checkout attempt + order + quote snapshots', async () => {
    const pool = new FakePool([
      {
        tenant_id: TENANT,
        order_no: 'GC-20261202-ABC12345',
        amount_minor: '1290',
        pricing_currency: 'USD',
        transaction_currency: 'USD',
      },
    ]);
    const evidence = await new OrderExpectedEvidenceProvider(pool as unknown as Pool).getEvidence(
      TENANT,
      INTENT,
    );

    expect(evidence).toEqual({
      amount_minor: 1290,
      currency: 'USD',
      transaction_currency: 'USD',
      order_reference: 'GC-20261202-ABC12345',
      provider_reference: INTENT,
      tenant_id: TENANT,
      is_authoritative: true,
    });
    const select = pool.client.calls.find((c) => c.sql.includes('FROM public.checkout_attempt'));
    expect(select?.params).toEqual([INTENT, TENANT]);
  });

  it('fails closed when no succeeded local binding exists', async () => {
    const pool = new FakePool([]);
    const evidence = await new OrderExpectedEvidenceProvider(pool as unknown as Pool).getEvidence(
      TENANT,
      INTENT,
    );
    expect(evidence).toBeNull();
  });

  it('fails closed before any SQL for malformed identifiers', async () => {
    const pool = new FakePool([]);
    const evidence = await new OrderExpectedEvidenceProvider(pool as unknown as Pool).getEvidence(
      'bad-tenant',
      INTENT,
    );
    expect(evidence).toBeNull();
    expect(pool.client.calls).toHaveLength(0);
  });
});
