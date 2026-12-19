import { describe, it, expect, vi } from 'vitest';
import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import type { Pool } from 'pg';
import { PlatformService } from './platform.service';
import { hashPassword } from '../auth/crypto';

/**
 * TEN-005 (组织状态) runtime evidence — no DB required.
 *
 * The existing platform.service.test.ts is entirely gated behind
 * RUN_DB_TESTS=1 and therefore produces no evidence in a DB-less run. This
 * mock-pool suite exercises the REAL PlatformService status-transition code:
 * reason validation, the authoritative SECURITY DEFINER call, and step-up
 * verification. It complements (does not replace) the DB-gated integration
 * suite, which remains the authoritative persistence proof.
 */

const TENANT = '01J00000000000000000000001';
const USER = '01J00000000000000000000002';
const TOKEN_HASH = 'a'.repeat(64);

function buildPool(opts: { passwordHash?: string; userFound?: boolean } = {}) {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const query = vi.fn(async (sql: string, params: unknown[] = []) => {
    const flat = sql.replace(/\s+/g, ' ');
    calls.push({ sql: flat, params });
    if (flat.includes('gcos_platform_set_tenant_status')) {
      return { rowCount: 1, rows: [{ data: { status: params[2] } }] };
    }
    if (flat.includes('SELECT password_hash FROM app_user')) {
      return opts.userFound === false
        ? { rowCount: 0, rows: [] }
        : { rowCount: 1, rows: [{ password_hash: opts.passwordHash }] };
    }
    return { rowCount: 0, rows: [] };
  });
  const pool = { query } as unknown as Pool;
  return { pool, calls };
}

describe('PlatformService org-status transitions (mock pool, no DB)', () => {
  it('TEN-005: suspend/restore flows through the audited DEFINER function with the tenant from the server', async () => {
    const { pool, calls } = buildPool();
    const service = new PlatformService(pool);
    const result = await service.setTenantStatus(TOKEN_HASH, TENANT, 'suspended', 'policy violation');
    expect(result).toEqual({ status: 'suspended' });
    const call = calls.find((c) => c.sql.includes('gcos_platform_set_tenant_status'));
    expect(call).toBeDefined();
    expect(call!.params[0]).toBe(TOKEN_HASH);
    expect(call!.params[1]).toBe(TENANT);
    expect(call!.params[2]).toBe('suspended');
    expect(call!.params[3]).toBe('policy violation');
  });

  it('TEN-005: rejects a too-short reason before any DB call (fail closed)', async () => {
    const { pool, calls } = buildPool();
    const service = new PlatformService(pool);
    await expect(
      service.setTenantStatus(TOKEN_HASH, TENANT, 'suspended', 'x'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(calls.some((c) => c.sql.includes('gcos_platform_set_tenant_status'))).toBe(false);
  });

  it('TEN-005: rejects a blank reason', async () => {
    const { pool } = buildPool();
    const service = new PlatformService(pool);
    await expect(
      service.setTenantStatus(TOKEN_HASH, TENANT, 'active', '   '),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('TEN-005: restore to active is an allowed audited transition', async () => {
    const { pool, calls } = buildPool();
    const service = new PlatformService(pool);
    await service.setTenantStatus(TOKEN_HASH, TENANT, 'active', 'appeal approved restore');
    const call = calls.find((c) => c.sql.includes('gcos_platform_set_tenant_status'));
    expect(call!.params[2]).toBe('active');
  });
});

describe('PlatformService step-up verification (mock pool, no DB)', () => {
  it('accepts a correct password against the app_user hash', async () => {
    const hash = await hashPassword('Correct#1Pass');
    const { pool } = buildPool({ passwordHash: hash });
    const service = new PlatformService(pool);
    await expect(service.verifyStepUp(USER, 'Correct#1Pass')).resolves.toBeUndefined();
  });

  it('fails closed on a wrong password', async () => {
    const hash = await hashPassword('Correct#1Pass');
    const { pool } = buildPool({ passwordHash: hash });
    const service = new PlatformService(pool);
    await expect(service.verifyStepUp(USER, 'Wrong#Pass')).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('fails closed when the user does not exist', async () => {
    const { pool } = buildPool({ userFound: false });
    const service = new PlatformService(pool);
    await expect(service.verifyStepUp(USER, 'anything')).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('fails closed on an empty password', async () => {
    const { pool } = buildPool();
    const service = new PlatformService(pool);
    await expect(service.verifyStepUp(USER, '')).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
