import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PostgresOpsStore, type AtomicDisputeInput } from './postgres-ops-store';

const repoRoot = [
  path.resolve(process.cwd(), '../..'),
  path.resolve(process.cwd(), '../../..'),
  path.resolve(__dirname, '../../../../..'),
].find((c) => {
  try {
    return (
      readFileSync(path.join(c, 'infrastructure/db/0035_ops_idempotency.sql'), 'utf8').length > 0
    );
  } catch {
    return false;
  }
})!;

const migration = readFileSync(
  path.join(repoRoot, 'infrastructure/db/0035_ops_idempotency.sql'),
  'utf8',
);
const storeSource = readFileSync(
  path.join(repoRoot, 'apps/api/src/ops/persistence/postgres-ops-store.ts'),
  'utf8',
);
const dtoSource = readFileSync(path.join(repoRoot, 'apps/api/src/ops/dto/ops.dto.ts'), 'utf8');
const merchantControllerSource = readFileSync(
  path.join(repoRoot, 'apps/api/src/ops/merchant-ops.controller.ts'),
  'utf8',
);

const DISPUTE: AtomicDisputeInput = {
  actor: { scope: 'BUYER', id: 'guest_01J00000000000000000000001' },
  buyerRef: 'guest_01J00000000000000000000001',
  orderNo: 'GC-20260101-ABC12345',
  reason: '订单商品未交付',
  requestId: 'req-phase10-idempotency',
};

function fakeClient(claim: { replay: boolean; hash?: string; resultRef?: string }) {
  const calls: Array<{ sql: string }> = [];
  const client = {
    calls,
    query: vi.fn(async (sql: string) => {
      calls.push({ sql });
      if (sql.includes('INSERT INTO public.ops_idempotency_request')) {
        return claim.replay ? { rowCount: 0, rows: [] } : { rowCount: 1, rows: [{ id: 'idem' }] };
      }
      if (sql.includes('SELECT result_ref, request_hash FROM public.ops_idempotency_request')) {
        return {
          rowCount: 1,
          rows: [
            {
              result_ref: claim.resultRef ?? 'opsdisp-existing',
              request_hash: claim.hash ?? 'x'.repeat(64),
            },
          ],
        };
      }
      if (sql.includes('INSERT INTO public.ops_outbox_entry')) {
        return {
          rowCount: 1,
          rows: [
            {
              id: '01JTEST0000000000000000000',
              dedupe_key: 'd',
              scope: 'PLATFORM',
              principal_id: 'PLATFORM_SUPPORT',
              type: 'DISPUTE_CREATED',
              title: 't',
              body: 'b',
              source_id: null,
              status: 'PENDING',
              attempts: 0,
              last_error: null,
              created_at: new Date(),
              updated_at: new Date(),
            },
          ],
        };
      }
      return { rowCount: 1, rows: [] };
    }),
    release: vi.fn(),
  };
  return client;
}

describe('Phase 10 Ops idempotency design', () => {
  it('uses a database unique constraint with no DELETE grant', () => {
    expect(migration).toContain(
      'UNIQUE (scope, principal_id, tenant_key, operation, idempotency_key)',
    );
    expect(migration).not.toContain('GRANT DELETE');
    expect(migration).not.toContain('GRANT UPDATE');
    expect(migration).toContain('result_ref       TEXT         NOT NULL');
  });

  it('claims atomically with INSERT ... ON CONFLICT DO NOTHING', () => {
    expect(storeSource).toContain(
      'ON CONFLICT (scope, principal_id, tenant_key, operation, idempotency_key)',
    );
    expect(storeSource).toContain('DO NOTHING');
    expect(storeSource).toContain('RETURNING id');
    expect(storeSource.indexOf('claimIdempotency')).toBeLessThan(
      storeSource.indexOf('INSERT INTO public.ops_dispute'),
    );
  });

  it('exposes an optional validated caller key on create DTOs', () => {
    expect(dtoSource.match(/idempotencyKey\?: string/g)?.length).toBe(2);
    expect(dtoSource).toContain('@Matches(/^[A-Za-z0-9._:-]{1,128}$/)');
  });

  it('routes merchant ticket creation through the same atomic idempotent path', () => {
    expect(merchantControllerSource).toContain('await this.atomic.createTicket({');
    expect(merchantControllerSource).toContain('idempotencyKey: dto.idempotencyKey');
    expect(merchantControllerSource).toContain("ownerScope: 'MERCHANT'");
  });

  it('returns the original result on a matching replay without business outbox writes', async () => {
    const { createHash } = await import('node:crypto');
    const hash = createHash('sha256')
      .update(JSON.stringify({ orderNo: DISPUTE.orderNo, reason: DISPUTE.reason }))
      .digest('hex');
    const client = fakeClient({ replay: true, hash, resultRef: 'opsdisp-original' });
    const result = await new PostgresOpsStore({
      connect: async () => client,
    } as never).createDispute(DISPUTE);
    expect(result.replayed).toBe(true);
    expect(result.value).toBe('opsdisp-original');
    expect(result.outbox).toBeNull();
    expect(client.calls.some((c) => c.sql.includes('INSERT INTO public.ops_dispute'))).toBe(false);
    expect(client.calls.some((c) => c.sql.includes('INSERT INTO public.ops_outbox_entry'))).toBe(
      false,
    );
    expect(client.calls.some((c) => c.sql.startsWith('ROLLBACK'))).toBe(true);
  });

  it('rejects a reused key with a different body and rolls back', async () => {
    const client = fakeClient({
      replay: true,
      hash: 'f'.repeat(64),
      resultRef: 'opsdisp-original',
    });
    await expect(
      new PostgresOpsStore({ connect: async () => client } as never).createDispute(DISPUTE),
    ).rejects.toThrow('Idempotency key was already used with a different request body');
    expect(client.calls.some((c) => c.sql.startsWith('ROLLBACK'))).toBe(true);
    expect(client.calls.some((c) => c.sql.includes('INSERT INTO public.ops_dispute'))).toBe(false);
  });
});
