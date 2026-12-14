import { afterEach, describe, expect, it, vi } from 'vitest';
import { AccountLifecycleFacade } from './account-lifecycle.facade';
import { AccountLifecycleService } from './account-lifecycle';
import type { PostgresAccountLifecycleStore } from './postgres-account-lifecycle.store';

class FakeMfa {
  async assertStepUp(_u: string, code: string | undefined) {
    if (code !== '123456') throw new Error('MFA_STEP_UP_REQUIRED');
  }
}

const VIEW = {
  tenantId: 't1',
  userId: 'u1',
  state: 'ACTIVE',
  exportId: null,
  exportExpiresAt: null,
  legalHold: false,
  retentionBasis: null,
  closureRequestedAt: null,
  createdAt: '2026-12-06T00:00:00.000Z',
  updatedAt: '2026-12-06T00:00:00.000Z',
  audit: [],
  deletionEligible: false,
  permanentDeleteAllowed: false as const,
};

function memory() {
  return new AccountLifecycleService(new FakeMfa() as never);
}

function pgStore() {
  return {
    getCurrent: vi.fn(async () => VIEW),
    requestExport: vi.fn(async () => ({ ...VIEW, state: 'EXPORT_REQUESTED' as const })),
    requestClosure: vi.fn(async () => VIEW),
    verifyClosure: vi.fn(async () => VIEW),
    enterGrace: vi.fn(async () => VIEW),
    closeUnretained: vi.fn(async () => VIEW),
    applyLegalHold: vi.fn(async () => VIEW),
    releaseLegalHold: vi.fn(async () => VIEW),
    assertTenantOwnership: vi.fn(async () => undefined),
    dryRunCleanup: vi.fn(async () => ({ candidates: [], permanentDeleteAllowed: false as const })),
  } as unknown as PostgresAccountLifecycleStore;
}

afterEach(() => vi.unstubAllEnvs());

describe('Phase 7 account lifecycle persistence facade', () => {
  it('memory mode delegates to the in-memory service', async () => {
    vi.stubEnv('ACCOUNT_LIFECYCLE_PERSISTENCE_MODE', 'memory');
    const mem = memory();
    const pg = pgStore();
    const facade = new AccountLifecycleFacade(mem, pg);
    expect(facade.getMode()).toBe('memory');
    expect(facade.isPostgres()).toBe(false);
    const view = await facade.getCurrent('t1', 'u1', 'MERCHANT_OWNER', 'r1');
    expect(view.state).toBe('ACTIVE');
    expect(pg.getCurrent).not.toHaveBeenCalled();
    expect((await facade.dryRunCleanup('r2')).candidates).toEqual([]);
  });

  it('postgres mode delegates all operations to the PG store', async () => {
    vi.stubEnv('ACCOUNT_LIFECYCLE_PERSISTENCE_MODE', 'postgres');
    const mem = memory();
    const pg = pgStore();
    const facade = new AccountLifecycleFacade(mem, pg);
    expect(facade.isPostgres()).toBe(true);
    await facade.getCurrent('t1', 'u1', 'MERCHANT_OWNER', 'r1');
    await facade.requestExport('t1', 'u1', 'MERCHANT_OWNER', 'export', 'r2');
    await facade.applyLegalHold('t1', 'u1', 'platform', 'BASIS', 'r3');
    await facade.assertTenantOwnership('t1', 'u1', 'r4');
    await facade.dryRunCleanup('r5');
    expect(pg.getCurrent).toHaveBeenCalledOnce();
    expect(pg.requestExport).toHaveBeenCalledOnce();
    expect(pg.applyLegalHold).toHaveBeenCalledOnce();
    expect(pg.assertTenantOwnership).toHaveBeenCalledOnce();
    expect(pg.dryRunCleanup).toHaveBeenCalledOnce();
  });

  it('fails closed on an invalid mode', () => {
    vi.stubEnv('ACCOUNT_LIFECYCLE_PERSISTENCE_MODE', 'bogus');
    expect(() => new AccountLifecycleFacade(memory(), pgStore())).toThrow(
      'LIFECYCLE_PERSISTENCE_MODE_INVALID',
    );
  });

  it('both modes keep permanentDeleteAllowed=false', async () => {
    for (const mode of ['memory', 'postgres']) {
      vi.stubEnv('ACCOUNT_LIFECYCLE_PERSISTENCE_MODE', mode);
      const facade = new AccountLifecycleFacade(memory(), pgStore());
      const view = await facade.getCurrent('t1', 'u1', 'MERCHANT_OWNER', 'r');
      expect(view.permanentDeleteAllowed).toBe(false);
    }
  });
});
