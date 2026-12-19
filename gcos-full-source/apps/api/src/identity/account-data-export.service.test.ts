import { describe, it, expect, vi } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import type { Pool } from 'pg';
import {
  AccountDataExportService,
  DATA_EXPORT_SIGNING_KEY_ENV,
} from './account-data-export.service';

/**
 * AUTH-008 / SEC-006 / TEN-007 focused tests — no DB required.
 * The pg Pool is mocked to assert payload aggregation, digest/signature,
 * verifiability, OWNER-only and fail-closed signing-key behaviour.
 */

const TENANT = '01J00000000000000000000001';
const USER = '01J00000000000000000000002';

const ENV = { [DATA_EXPORT_SIGNING_KEY_ENV]: 'test-signing-key-that-is-long-enough-32bytes' };

function buildPool() {
  const inserts: Array<{ sql: string; params: unknown[] }> = [];
  const client = {
    query: vi.fn(async (sql: string, params: unknown[] = []) => {
      const flat = sql.replace(/\s+/g, ' ');
      if (flat.startsWith('BEGIN') || flat === 'COMMIT' || flat === 'ROLLBACK') {
        return { rowCount: 0, rows: [] };
      }
      if (flat.includes('set_config')) return { rowCount: 1, rows: [] };
      if (flat.includes('INSERT INTO identity_access_audit')) {
        inserts.push({ sql: flat, params });
        return { rowCount: 1, rows: [] };
      }
      if (flat.includes('FROM app_user')) {
        return { rowCount: 1, rows: [{ id: USER, email: 'owner@example.test' }] };
      }
      if (flat.includes('FROM tenant')) {
        return { rowCount: 1, rows: [{ id: TENANT, name: '商户', status: 'active' }] };
      }
      if (flat.includes('FROM membership')) {
        return { rowCount: 1, rows: [{ role: 'MERCHANT_OWNER' }] };
      }
      if (flat.includes('FROM merchant_profile')) {
        return { rowCount: 1, rows: [{ display_name: 'D', contact_email: 'c@x.test' }] };
      }
      if (flat.includes('FROM merchant_onboarding')) {
        return { rowCount: 1, rows: [{ status: 'approved', legal_name: 'Legal' }] };
      }
      if (flat.includes('FROM identity_person')) {
        return { rowCount: 1, rows: [{ id: 'p1', masked_birth_date: '1990-**' }] };
      }
      if (flat.includes('FROM identity_evidence')) {
        return { rowCount: 1, rows: [{ case_id: 'c1', sha256: 'a'.repeat(64) }] };
      }
      if (flat.includes('FROM account_lifecycle')) {
        return { rowCount: 1, rows: [{ state: 'ACTIVE', legal_hold: false }] };
      }
      if (flat.includes('FROM identity_access_audit')) {
        return { rowCount: 0, rows: [] };
      }
      // entities / relationships / cases / kyb / decisions / history
      return { rowCount: 0, rows: [] };
    }),
    release: vi.fn(),
  };
  const pool = { connect: vi.fn(async () => client) } as unknown as Pool;
  return { pool, client, inserts };
}

describe('AccountDataExportService (mocked pool, no DB)', () => {
  it('aggregates all data domains and returns a signed, digest-addressed export', async () => {
    const { pool, inserts } = buildPool();
    const service = new AccountDataExportService(pool);
    const result = await service.exportAccountData(TENANT, USER, 'MERCHANT_OWNER', 'req-1', ENV);

    expect(result.export_id).toMatch(/^dsrexp_/);
    expect(result.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(result.signature).toMatch(/^[a-f0-9]{64}$/);
    expect(result.signature_algorithm).toBe('HMAC-SHA256');
    expect(result.payload).toHaveProperty('account.user');
    expect(result.payload).toHaveProperty('account.membership');
    expect(result.payload).toHaveProperty('onboarding');
    expect(result.payload).toHaveProperty('identity.entities');
    expect((result.payload as { identity: { persons: unknown[] } }).identity.persons).toHaveLength(1);
    expect((result.payload as { lifecycle: { state: string } }).lifecycle.state).toBe('ACTIVE');
    // export itself is appended to the audit trail
    expect(inserts.some((i) => i.sql.includes('INSERT INTO identity_access_audit'))).toBe(true);
  });

  it('signature verifies offline with the correct key and fails with a wrong key', async () => {
    const { pool } = buildPool();
    const service = new AccountDataExportService(pool);
    const result = await service.exportAccountData(TENANT, USER, 'MERCHANT_OWNER', 'req-2', ENV);

    expect(
      service.verifyExportSignature(result.export_id, result.sha256, result.signature, ENV),
    ).toBe(true);
    expect(
      service.verifyExportSignature(result.export_id, result.sha256, result.signature, {
        [DATA_EXPORT_SIGNING_KEY_ENV]: 'a-different-signing-key-long-enough-32',
      }),
    ).toBe(false);
    expect(service.verifyExportSignature(result.export_id, 'bad-digest', result.signature, ENV)).toBe(
      false,
    );
  });

  it('fails closed for a non-OWNER role', async () => {
    const { pool } = buildPool();
    const service = new AccountDataExportService(pool);
    await expect(
      service.exportAccountData(TENANT, USER, 'MERCHANT_STAFF', 'req-3', ENV),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('fails closed when the signing key is not configured', async () => {
    const { pool } = buildPool();
    const service = new AccountDataExportService(pool);
    await expect(
      service.exportAccountData(TENANT, USER, 'MERCHANT_OWNER', 'req-4', {}),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('produces a deterministic digest for identical payloads', async () => {
    const a = buildPool();
    const b = buildPool();
    const s1 = new AccountDataExportService(a.pool);
    const s2 = new AccountDataExportService(b.pool);
    const r1 = await s1.exportAccountData(TENANT, USER, 'MERCHANT_OWNER', 'req-5', ENV);
    const r2 = await s2.exportAccountData(TENANT, USER, 'MERCHANT_OWNER', 'req-6', ENV);
    expect(r1.sha256).toBe(r2.sha256);
  });
});
