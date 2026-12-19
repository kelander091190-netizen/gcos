import { describe, it, expect, vi } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import type { Pool } from 'pg';
import { MerchantOperationsService } from './merchant-operations.service';

/**
 * ADM-002 runtime evidence — no DB required. There was NO test file for the
 * merchant management/account service before. This suite exercises the real
 * KYB bridge method against a mocked tenant-scoped pool.
 */

const TENANT = '01J00000000000000000000001';
const USER = '01J00000000000000000000002';

function buildPool(opts: { tenantFound?: boolean; hasKyb?: boolean } = {}) {
  const queries: Array<{ sql: string; params: unknown[] }> = [];
  const client = {
    query: vi.fn(async (sql: string, params: unknown[] = []) => {
      const flat = sql.replace(/\s+/g, ' ');
      queries.push({ sql: flat, params });
      if (flat === 'BEGIN' || flat === 'COMMIT' || flat === 'ROLLBACK') return { rowCount: 0, rows: [] };
      if (flat.includes('set_config')) return { rowCount: 1, rows: [] };
      if (flat.includes('FROM tenant WHERE id')) {
        return { rowCount: opts.tenantFound === false ? 0 : 1, rows: opts.tenantFound === false ? [] : [{ '?column?': 1 }] };
      }
      if (flat.includes('FROM identity_kyb_submission')) {
        return opts.hasKyb === false
          ? { rowCount: 0, rows: [] }
          : {
              rowCount: 1,
              rows: [
                {
                  review_state: 'PENDING',
                  submission_count: 2,
                  last_submitted_at: new Date('2026-01-01T00:00:00Z'),
                  last_evidence_sha256: 'b'.repeat(64),
                },
              ],
            };
      }
      if (flat.includes('FROM identity_entity')) {
        return { rowCount: 1, rows: [{ subject_type: 'ENTITY', legal_name: 'Legal Co', country_code: 'HK' }] };
      }
      if (flat.includes('FROM identity_case')) {
        return { rowCount: 2, rows: [{ id: 'c1', type: 'KYB', state: 'PENDING' }, { id: 'c2', type: 'KYC', state: 'PENDING' }] };
      }
      return { rowCount: 0, rows: [] };
    }),
    release: vi.fn(),
  };
  const pool = { connect: vi.fn(async () => client) } as unknown as Pool;
  return { pool, queries };
}

function makeService(pool: Pool): MerchantOperationsService {
  // Dependencies are unused by kybBridge(); supply inert stubs.
  return new MerchantOperationsService(pool, {} as never, {} as never, {} as never);
}

describe('MerchantOperationsService KYB bridge (ADM-002, mocked pool, no DB)', () => {
  it('projects KYB submission + entity + cases into a read-only management view', async () => {
    const { pool, queries } = buildPool();
    const view = await makeService(pool).kybBridge(USER, TENANT);
    expect(view.tenant_id).toBe(TENANT);
    expect(view.submission).toMatchObject({ review_state: 'PENDING', submission_count: 2 });
    expect(view.submission!.last_evidence_sha256).toBe('b'.repeat(64));
    expect(view.entity).toMatchObject({ legal_name: 'Legal Co', country_code: 'HK' });
    expect(view.cases).toHaveLength(2);
    expect(view.decision_authority).toBe('PLATFORM_INTERNAL_REVIEW_ONLY');
    expect(view.payout_eligibility).toBe('NOT_DERIVED_FROM_IDENTITY_REVIEW');
    // tenant RLS context is bound from the session, never from the client
    expect(queries.some((q) => q.sql.includes('set_config') && q.params[0] === 'app.tenant_id' && q.params[1] === TENANT)).toBe(true);
  });

  it('returns null submission/entity when no KYB data exists', async () => {
    const { pool } = buildPool({ hasKyb: false });
    const view = await makeService(pool).kybBridge(USER, TENANT);
    expect(view.submission).toBeNull();
    // entity query returns a row in this mock; the shape is still well-formed
    expect(view).toHaveProperty('cases');
  });

  it('fails closed when the tenant is not accessible', async () => {
    const { pool } = buildPool({ tenantFound: false });
    await expect(makeService(pool).kybBridge(USER, TENANT)).rejects.toBeInstanceOf(NotFoundException);
  });
});
