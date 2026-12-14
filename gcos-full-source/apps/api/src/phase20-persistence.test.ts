import { describe, expect, it, vi } from 'vitest';
import { readFulfillmentPersistenceMode } from './fulfillment/fulfillment-persistence-mode';
import { PostgresFulfillmentRepository } from './fulfillment/postgres-fulfillment.repository';
import { readMerchantEntityBindingPersistenceMode } from './identity/merchant-entity-binding-persistence-mode';
import { PostgresMerchantEntityBinding } from './identity/postgres-merchant-entity-binding';

const TENANT_ID = '01H00000000000000000000000';
const ULID_A = '01J00000000000000000000031';
const ULID_B = '01J00000000000000000000032';

function fakePool(handler: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>) {
  const client = {
    query: vi.fn(async (sql: string, params?: unknown[]) => {
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [] };
      if (sql.startsWith('SELECT set_config')) return { rows: [] };
      return handler(sql, params);
    }),
    release: vi.fn(),
  };
  return {
    connect: vi.fn(async () => client),
    client,
  };
}

describe('Phase 20 persistence mode readers', () => {
  it('defaults to memory and fails closed on invalid values', () => {
    expect(readFulfillmentPersistenceMode({})).toBe('memory');
    expect(readFulfillmentPersistenceMode({ FULFILLMENT_PERSISTENCE_MODE: ' POSTGRES ' })).toBe(
      'postgres',
    );
    expect(() =>
      readFulfillmentPersistenceMode({ FULFILLMENT_PERSISTENCE_MODE: 'shadow' }),
    ).toThrow('FULFILLMENT_PERSISTENCE_MODE_INVALID');

    expect(readMerchantEntityBindingPersistenceMode({})).toBe('memory');
    expect(
      readMerchantEntityBindingPersistenceMode({
        MERCHANT_ENTITY_BINDING_PERSISTENCE_MODE: 'postgres',
      }),
    ).toBe('postgres');
    expect(() =>
      readMerchantEntityBindingPersistenceMode({
        MERCHANT_ENTITY_BINDING_PERSISTENCE_MODE: 'dual-write',
      }),
    ).toThrow('MERCHANT_ENTITY_BINDING_PERSISTENCE_MODE_INVALID');
  });
});

describe('Phase 20 PostgreSQL fulfillment repository adapter', () => {
  it('binds tenant RLS before writing a service order', async () => {
    const row = {
      id: ULID_A,
      tenant_id: TENANT_ID,
      order_no: 'GC-20261208-AB12CD34',
      service_profile_id: ULID_B,
      title: '数字交付',
      state: 'NOT_STARTED',
      created_at: '2026-12-08T00:00:00.000Z',
      updated_at: '2026-12-08T00:00:00.000Z',
    };
    const pool = fakePool(async (sql) =>
      sql.includes('INSERT INTO public.service_order') ? { rows: [row] } : { rows: [] },
    );
    const repository = new PostgresFulfillmentRepository(pool as never);

    const result = await repository.upsertOrder({
      id: row.id,
      tenantId: row.tenant_id,
      orderNo: row.order_no,
      serviceProfileId: row.service_profile_id,
      title: row.title,
      state: row.state as 'NOT_STARTED',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });

    expect(result.orderNo).toBe(row.order_no);
    const statements = pool.client.query.mock.calls.map((call) => String(call[0]));
    expect(statements).toContain('BEGIN');
    expect(statements).toContain('SELECT set_config($1, $2, true)');
    expect(statements.some((sql) => sql.includes('INSERT INTO public.service_order'))).toBe(true);
    expect(statements).toContain('COMMIT');
    expect(pool.client.release).toHaveBeenCalled();
  });
});

describe('Phase 20 PostgreSQL merchant entity binding adapter', () => {
  it('uses a tenant-scoped upsert for the internal simulation binding', async () => {
    const row = {
      id: ULID_A,
      tenant_id: TENANT_ID,
      entity_id: ULID_B,
      status: 'ACTIVE',
      created_at: '2026-12-08T00:00:00.000Z',
      updated_at: '2026-12-08T00:00:00.000Z',
    };
    const pool = fakePool(async (sql) =>
      sql.includes('INSERT INTO public.merchant_entity_binding') ? { rows: [row] } : { rows: [] },
    );
    const adapter = new PostgresMerchantEntityBinding(pool as never);

    const result = await adapter.upsertBinding({
      id: row.id,
      tenantId: row.tenant_id,
      entityId: row.entity_id,
      status: 'ACTIVE',
      source: 'INTERNAL_SIMULATION',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });

    expect(result.status).toBe('ACTIVE');
    const statements = pool.client.query.mock.calls.map((call) => String(call[0]));
    expect(
      statements.some((sql) => sql.includes('INSERT INTO public.merchant_entity_binding')),
    ).toBe(true);
    expect(statements).toContain('SELECT set_config($1, $2, true)');
  });
});
