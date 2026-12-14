import { describe, it, expect, beforeEach } from 'vitest';
import { CategoryPolicyService } from './category-policy.service';

class FakePool {
  rows: unknown[] = [];
  throwOnQuery = false;
  async query(_sql: string, _params?: unknown[]) {
    if (this.throwOnQuery) throw new Error('DB_UNAVAILABLE');
    return { rows: this.rows, rowCount: this.rows.length };
  }
}

describe('ONB-004 CategoryPolicyService (Phase-2 server-side gate)', () => {
  let pool: FakePool;
  let svc: CategoryPolicyService;

  beforeEach(() => {
    pool = new FakePool();
    svc = new CategoryPolicyService(pool as never);
  });

  it('allows an allowed category for publish and checkout', async () => {
    pool.rows = [{ status: 'allowed', policy_version: 'v1' }];
    const p = await svc.check('digital-art', 'publish', 'r1');
    const c = await svc.check('digital-art', 'checkout', 'r2');
    expect(p.status).toBe('allowed');
    expect(p.policyVersion).toBe('v1');
    expect(c.status).toBe('allowed');
  });

  it('DENIES a prohibited category for both publish and checkout', async () => {
    pool.rows = [{ status: 'prohibited', policy_version: 'v1' }];
    await expect(svc.check('weapons', 'publish', 'r3')).rejects.toThrow();
    await expect(svc.check('weapons', 'checkout', 'r4')).rejects.toThrow();
  });

  it('DENIES review_required for both operations', async () => {
    pool.rows = [{ status: 'review_required', policy_version: 'v1' }];
    await expect(svc.check('crypto', 'publish', 'r5')).rejects.toThrow();
    await expect(svc.check('crypto', 'checkout', 'r6')).rejects.toThrow();
  });

  it('restricted category: DENY publish, ALLOW checkout (no new listings)', async () => {
    pool.rows = [{ status: 'restricted', policy_version: 'v2' }];
    await expect(svc.check('supplements', 'publish', 'r7')).rejects.toThrow();
    const c = await svc.check('supplements', 'checkout', 'r8');
    expect(c.status).toBe('restricted');
  });

  it('FAILS CLOSED when category is missing/null/blank (UI bypass attempt)', async () => {
    for (const cat of [null, undefined, '', '   ']) {
      await expect(svc.check(cat, 'publish', 'r9')).rejects.toThrow();
    }
    expect(pool.rows.length).toBe(0); // no policy query needed
  });

  it('FAILS CLOSED when category is not in the policy table (unknown category)', async () => {
    pool.rows = [];
    await expect(svc.check('unknown-category', 'checkout', 'r10')).rejects.toThrow();
  });

  it('FAILS CLOSED when policy service/DB throws (unavailable)', async () => {
    pool.throwOnQuery = true;
    await expect(svc.check('digital-art', 'checkout', 'r11')).rejects.toThrow();
  });

  it('FAILS CLOSED on malformed policy status', async () => {
    pool.rows = [{ status: 'bogus', policy_version: 'v1' }];
    await expect(svc.check('digital-art', 'checkout', 'r12')).rejects.toThrow();
  });

  it('normalizes category (trim + lowercase) before lookup', async () => {
    pool.rows = [{ status: 'allowed', policy_version: 'v1' }];
    const r = await svc.check('  DIGITAL-ART  ', 'checkout', 'r13');
    expect(r.category).toBe('digital-art');
  });
});
