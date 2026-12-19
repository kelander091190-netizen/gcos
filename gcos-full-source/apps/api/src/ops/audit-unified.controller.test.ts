import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import { PLATFORM_PERMISSION } from '../platform/platform.guard';
import {
  MERCHANT_AUDIT_SOURCES,
  MerchantAuditSearchController,
  PlatformAuditSearchController,
  toQuery,
} from './audit-unified.controller';
import { OPS_PERMISSIONS } from './ops.constants';

const TENANT = '01J00000000000000000000001';

function fakePool() {
  const calls: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      calls.push({ sql, params });
      return { rows: [] };
    },
    release: () => undefined,
  };
  return {
    calls,
    query: async (sql: string, params?: unknown[]) => {
      calls.push({ sql, params });
      return { rows: [] };
    },
    connect: async () => client,
  };
}

describe('SEC-005 unified audit API wiring', () => {
  it('platform search uses the frozen audit-read bit only', () => {
    const reflector = new Reflector();
    expect(reflector.get(PLATFORM_PERMISSION, PlatformAuditSearchController.prototype.search)).toBe(
      OPS_PERMISSIONS.AUDIT_READ,
    );
  });

  it('merchant source allowlist is fixed and tenant is server-derived', async () => {
    expect(MERCHANT_AUDIT_SOURCES).toEqual([
      'identity_access_audit',
      'provider_webhook_audit',
    ]);
    const pool = fakePool();
    const controller = new MerchantAuditSearchController(pool as never);
    await controller.search(
      { sources: ['platform_audit_log'], tenant_id: 'attacker', actor_id: 'x' } as never,
      { auth: { tenantId: TENANT, userId: TENANT }, requestId: 'req-audit' } as never,
    );
    const search = pool.calls.find((c) => c.sql.includes('UNION ALL'))!;
    expect(search.sql).toContain('identity_access_audit');
    expect(search.sql).toContain('provider_webhook_audit');
    expect(search.sql).not.toContain('platform_audit_log');
    expect(search.params?.[0]).toBe(TENANT); // tenant from SessionGuard, not body
    expect(search.params?.[2]).toBeNull(); // client actor_id ignored
  });

  it('rejects unknown source ids before touching the pool', () => {
    try {
      toQuery({ sources: ['not_a_source'] });
      throw new Error('expected OpsDomainError');
    } catch (error) {
      expect((error as { code: string }).code).toBe('OPS_INVALID_INPUT');
    }
  });
});
