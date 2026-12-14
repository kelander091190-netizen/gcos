import { describe, expect, it, vi } from 'vitest';
import type { Pool, PoolClient } from 'pg';
import { newUlid } from '@gcos/shared';
import { hashPassword } from '../auth/crypto';
import { MerchantOperationsService } from '../merchant/merchant-operations.service';
import { StoreService } from '../store/store.service';
import {
  effectivePlatformPermission,
  effectivePlatformPermissions,
} from './commercial-platform.guard';
import { PlatformOperationsService } from './platform-operations.service';
import { PlatformService } from './platform.service';

function fakePool(
  handler: (sql: string, params?: unknown[]) => { rows: unknown[]; rowCount?: number },
): Pool {
  const client = {
    query: vi.fn(async (sql: string, params?: unknown[]) => handler(sql, params)),
    release: vi.fn(),
  } as unknown as PoolClient;
  return {
    connect: vi.fn(async () => client),
    query: vi.fn(async (sql: string, params?: unknown[]) => handler(sql, params)),
  } as unknown as Pool;
}

const ok = (rows: unknown[] = [], rowCount?: number) => ({
  rows,
  rowCount: rowCount ?? rows.length,
});

describe('Commercial V1 permission aliases', () => {
  it('maps operational capabilities to existing frozen DB permission bits', () => {
    expect(effectivePlatformPermission('platform:refund:read')).toBe('platform:order:read');
    expect(effectivePlatformPermission('platform:refund:decide')).toBe('platform:audit:read');
    expect(effectivePlatformPermission('platform:ledger:read')).toBe('platform:audit:read');
    expect(effectivePlatformPermission('platform:order:read')).toBe('platform:order:read');
  });
});

describe('Commercial V1 Phase 2 dedicated permission bits (D-2 FINAL)', () => {
  it('prefers the dedicated bit when the session carries it (0026 deployed)', () => {
    const sess = ['platform:ledger:read', 'platform:refund:read'];
    expect(effectivePlatformPermissions('platform:ledger:read', sess)).toEqual([
      'platform:ledger:read',
    ]);
  });

  it('falls back to the legacy alias on a pre-0026 session', () => {
    const sess = ['platform:audit:read', 'platform:order:read'];
    expect(effectivePlatformPermissions('platform:ledger:read', sess)).toEqual([
      'platform:audit:read',
    ]);
  });

  it('refund:resolve has no legacy alias — only the dedicated OWNER/ADMIN bit qualifies', () => {
    // D-2 FINAL: resolve is OWNER/ADMIN only. There is deliberately no alias,
    // so a SUPPORT session (audit:read, refund:read, no resolve) cannot satisfy
    // it even if it carries the legacy audit:read bit.
    const support = ['platform:refund:read', 'platform:audit:read'];
    expect(effectivePlatformPermissions('platform:refund:resolve', support)).toEqual([
      'platform:refund:resolve',
    ]);
    expect(support.includes('platform:refund:resolve')).toBe(false);
    const owner = ['platform:refund:resolve', 'platform:audit:read'];
    expect(effectivePlatformPermissions('platform:refund:resolve', owner)).toEqual([
      'platform:refund:resolve',
    ]);
  });

  it('leaves non-aliased permissions untouched', () => {
    expect(effectivePlatformPermissions('platform:order:read', ['platform:order:read'])).toEqual([
      'platform:order:read',
    ]);
  });
});

describe('Commercial V1 step-up authorization', () => {
  it('accepts the platform password and rejects a wrong one', async () => {
    const hash = await hashPassword('CorrectHorse!9');
    const pool = fakePool((sql) =>
      sql.includes('FROM app_user') ? ok([{ password_hash: hash }], 1) : ok(),
    );
    const service = new PlatformService(pool);
    const userId = newUlid();
    await expect(service.verifyStepUp(userId, 'CorrectHorse!9')).resolves.toBeUndefined();
    await expect(service.verifyStepUp(userId, 'wrong')).rejects.toMatchObject({ status: 401 });
  });
});

describe('Commercial V1 merchant tenant isolation', () => {
  it('refuses a refund belonging to another tenant', async () => {
    const pool = fakePool((sql) => (sql.includes('FROM membership') ? ok([{ 1: 1 }], 1) : ok()));
    const refunds = {
      get: vi.fn(async () => ({ tenantId: newUlid(), refundId: 'R2' })),
    };
    const service = new MerchantOperationsService(
      pool,
      { listMerchantOrders: vi.fn(async () => []) } as never,
      refunds as never,
      { getOrderContext: vi.fn(async () => null) } as never,
    );
    await expect(service.getRefund(newUlid(), newUlid(), 'R2')).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe('Commercial V1 merchant refund list tenant scoping', () => {
  it('scopes refund lists to the authenticated tenant', async () => {
    const tenantId = newUlid();
    const userId = newUlid();
    const pool = fakePool((sql) => (sql.includes('FROM membership') ? ok([{ 1: 1 }], 1) : ok()));
    const listForTenant = vi.fn(async () => []);
    const service = new MerchantOperationsService(
      pool,
      { listMerchantOrders: vi.fn(async () => []) } as never,
      { listForTenant } as never,
      { getOrderContext: vi.fn(async () => null) } as never,
    );
    await expect(service.listRefunds(userId, tenantId)).resolves.toEqual([]);
    expect(listForTenant).toHaveBeenCalledTimes(1);
    expect(listForTenant).toHaveBeenCalledWith(tenantId);
  });
});

describe('Commercial V1 platform operational derivation', () => {
  it('derives risk items from authoritative merchant, refund and order state', async () => {
    const tenantId = newUlid();
    const pool = fakePool(() => ok());
    const platform = {
      merchants: vi.fn(async () => [{ id: tenantId, status: 'suspended', name: 'Paused' }]),
      orders: vi.fn(async () => [
        { tenant_id: tenantId, order_no: 'ORD-1', status: 'paid', entitlement_active: 0 },
      ]),
    };
    const refunds = {
      listForTenant: vi.fn(async () => [
        {
          refundId: 'RF-1',
          orderNo: 'ORD-1',
          status: 'UNKNOWN',
          providerStatus: 'UNKNOWN',
          ledgerStatus: 'POSTED',
        },
      ]),
    };
    const service = new PlatformOperationsService(pool, platform as never, refunds as never);
    const risks = await service.risk('token-hash');
    expect(risks.map((item) => item.kind)).toEqual(
      expect.arrayContaining(['MERCHANT_SUSPENDED', 'REFUND_UNKNOWN', 'ORDER_ENTITLEMENT_MISSING']),
    );
    expect(refunds.listForTenant).toHaveBeenCalledWith(tenantId);
  });
});

describe('Commercial V1 store publish validation', () => {
  it('refuses publish when no active scanned-clean digital product exists', async () => {
    const tenantId = newUlid();
    const userId = newUlid();
    const storeId = newUlid();
    const pool = fakePool((sql) => {
      if (sql.includes('FROM store')) {
        return ok(
          [{ id: storeId, tenant_id: tenantId, name: 'S', slug: 's', is_public: false }],
          1,
        );
      }
      if (sql.includes('FROM merchant_profile')) return ok([{ display_name: 'Merchant' }], 1);
      if (sql.includes('FROM product')) return ok([], 0);
      return ok();
    });
    const service = new StoreService(pool);
    await expect(service.publish(userId, tenantId, storeId)).rejects.toMatchObject({ status: 400 });
  });

  it('writes a tenant-scoped lifecycle audit when publishing succeeds', async () => {
    const tenantId = newUlid();
    const userId = newUlid();
    const storeId = newUlid();
    const now = new Date().toISOString();
    const storeRow = {
      id: storeId,
      tenant_id: tenantId,
      name: 'Store',
      slug: 'store',
      is_public: true,
      created_at: now,
      updated_at: now,
    };
    const auditQueries: string[] = [];
    const pool = fakePool((sql) => {
      if (sql.includes('gcos_financial_write_audit')) {
        auditQueries.push(sql);
        return ok();
      }
      if (sql.includes('FROM store')) return ok([{ ...storeRow, is_public: false }], 1);
      if (sql.includes('FROM merchant_profile')) return ok([{ display_name: 'Merchant' }], 1);
      if (sql.includes('FROM product')) {
        return ok(
          [
            {
              id: newUlid(),
              digital_file_id: newUlid(),
              status: 'available',
              scan_status: 'clean',
            },
          ],
          1,
        );
      }
      if (sql.includes('UPDATE store')) return ok([storeRow], 1);
      return ok();
    });
    const service = new StoreService(pool);
    await expect(service.publish(userId, tenantId, storeId)).resolves.toMatchObject({
      id: storeId,
      is_public: true,
    });
    expect(auditQueries).toHaveLength(1);
    expect(auditQueries[0]).toContain('gcos_financial_write_audit');
  });
});
