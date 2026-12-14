import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { loadTestDbConfig } from '../db/test-db.config';
import {
  CategoryPolicyAdminService,
  DEFAULT_CATEGORY_POLICIES,
} from './category-policy.service';

const describeDb = process.env.RUN_DB_TESTS === '1' ? describe : describe.skip;

describeDb('CategoryPolicyAdminService (real PG, isolated DB)', () => {
  let pool: Pool;
  let service: CategoryPolicyAdminService;

  beforeAll(() => {
    const cfg = loadTestDbConfig();
    pool = new Pool({ connectionString: cfg.appConnectionString, max: 3 });
    service = new CategoryPolicyAdminService(pool);
  });
  afterAll(async () => {
    await pool.end();
  });

  it('initializes defaults idempotently without rewriting existing rows', async () => {
    const first = await service.ensureDefaults();
    const second = await service.ensureDefaults();
    expect(second).toBe(0);
    expect(first).toBeGreaterThanOrEqual(0);
    const list = await service.list();
    for (const d of DEFAULT_CATEGORY_POLICIES) {
      const row = list.find((r) => r.category_code === d.code);
      expect(row).toBeDefined();
      expect(['allowed', 'restricted', 'review_required', 'prohibited']).toContain(row!.status);
    }
  });

  it('fails closed when the audited writer function is not installed', async () => {
    await expect(
      service.update('digital', 'allowed', 'P26-TEST', 'test reason', 'dummy-cookie'),
    ).rejects.toMatchObject({ status: 403 });
  });
});
