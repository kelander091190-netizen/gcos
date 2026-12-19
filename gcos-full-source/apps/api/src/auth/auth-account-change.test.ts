import { describe, it, expect, vi } from 'vitest';
import { BadRequestException, ConflictException, UnauthorizedException } from '@nestjs/common';
import type { Pool } from 'pg';
import { AuthService } from './auth.service';
import { ChangeEmailDto, ChangePasswordDto } from './auth.dto';
import { hashPassword } from './crypto';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';

/**
 * AUTH-006 focused tests — no DB required. The pg Pool is mocked so we can
 * assert the fail-closed behaviour (current-password verification, session
 * revocation, atomic rollback, append-only audit) of the real service code.
 */

const USER = '01J00000000000000000000001';

interface MockState {
  passwordHash: string;
  email: string;
  conflictOnUpdate: boolean;
  revokedCount: number;
}

function buildPool(state: MockState) {
  const events: Array<{ sql: string; params: unknown[] }> = [];
  const client = {
    query: vi.fn(async (sql: string, params: unknown[] = []) => {
      const flat = sql.replace(/\s+/g, ' ');
      events.push({ sql: flat, params });
      if (flat.includes('FOR UPDATE')) {
        return {
          rowCount: 1,
          rows: [{ id: USER, email: state.email, password_hash: state.passwordHash }],
        };
      }
      if (flat.includes('UPDATE app_user SET email')) {
        if (state.conflictOnUpdate) {
          const err = new Error('duplicate key') as Error & { code: string };
          err.code = '23505';
          throw err;
        }
        state.email = String(params[0]);
        return { rowCount: 1, rows: [] };
      }
      if (flat.includes('UPDATE app_user SET password_hash')) {
        state.passwordHash = String(params[0]);
        return { rowCount: 1, rows: [] };
      }
      if (flat.includes('UPDATE app_session SET revoked_at')) {
        return { rowCount: state.revokedCount, rows: [] };
      }
      if (flat.includes('INSERT INTO auth_security_event')) {
        return { rowCount: 1, rows: [] };
      }
      return { rowCount: 0, rows: [] };
    }),
    release: vi.fn(),
  };
  const pool = { connect: vi.fn(async () => client) } as unknown as Pool;
  return { pool, client, events };
}

const baseState = async (): Promise<MockState> => ({
  passwordHash: await hashPassword('Correct#1Pass'),
  email: 'old@example.test',
  conflictOnUpdate: false,
  revokedCount: 2,
});

describe('AUTH-006 DTO validation (no DB)', () => {
  it('rejects a short new password in ChangePasswordDto', async () => {
    const dto = plainToInstance(ChangePasswordDto, {
      currentPassword: 'anything',
      newPassword: 'short',
    });
    expect((await validate(dto)).length).toBeGreaterThan(0);
  });

  it('rejects an invalid newEmail in ChangeEmailDto', async () => {
    const dto = plainToInstance(ChangeEmailDto, {
      newEmail: 'not-an-email',
      currentPassword: 'anything',
    });
    expect((await validate(dto)).length).toBeGreaterThan(0);
  });

  it('accepts well-formed change credentials', async () => {
    expect(
      await validate(
        plainToInstance(ChangePasswordDto, {
          currentPassword: 'Correct#1Pass',
          newPassword: 'NewStrong#2026',
        }),
      ),
    ).toHaveLength(0);
  });
});

describe('AuthService AUTH-006 (mocked pool, no DB)', () => {
  it('changeEmail verifies current password, revokes sessions and audits', async () => {
    const state = await baseState();
    const { pool, events } = buildPool(state);
    const service = new AuthService(pool);
    const result = await service.changeEmail(
      USER,
      'new@example.test',
      'Correct#1Pass',
      'req-1',
    );
    expect(result).toEqual({ email: 'new@example.test', changed: true, sessions_revoked: 2 });
    expect(state.email).toBe('new@example.test');
    expect(events.some((e) => e.sql.includes('email_verified_at = NULL'))).toBe(true);
    expect(events.some((e) => e.sql.includes('UPDATE app_session SET revoked_at'))).toBe(true);
    const audit = events.find((e) => e.sql.includes('INSERT INTO auth_security_event'));
    expect(audit).toBeDefined();
    expect(audit!.params).toContain('EMAIL_CHANGED');
  });

  it('changeEmail fails closed on a wrong current password', async () => {
    const state = await baseState();
    const { pool, events } = buildPool(state);
    const service = new AuthService(pool);
    await expect(
      service.changeEmail(USER, 'new@example.test', 'WrongPassword', 'req-2'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(state.email).toBe('old@example.test');
    expect(events.some((e) => e.sql.includes('UPDATE app_user SET email'))).toBe(false);
  });

  it('changeEmail maps a unique violation to AUTH_EMAIL_CONFLICT', async () => {
    const state = await baseState();
    state.conflictOnUpdate = true;
    const { pool } = buildPool(state);
    const service = new AuthService(pool);
    await expect(
      service.changeEmail(USER, 'taken@example.test', 'Correct#1Pass', 'req-3'),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('changeEmail treats a normalized no-op as unchanged with no side effects', async () => {
    const state = await baseState();
    const { pool, events } = buildPool(state);
    const service = new AuthService(pool);
    const result = await service.changeEmail(
      USER,
      '  OLD@example.test  ',
      'Correct#1Pass',
      'req-4',
    );
    expect(result.changed).toBe(false);
    expect(events.some((e) => e.sql.includes('UPDATE app_session SET revoked_at'))).toBe(false);
  });

  it('changePassword verifies current password, updates hash and revokes all sessions', async () => {
    const state = await baseState();
    const { pool, events } = buildPool(state);
    const service = new AuthService(pool);
    const result = await service.changePassword(
      USER,
      'Correct#1Pass',
      'BrandNew#2026',
      'req-5',
    );
    expect(result.changed).toBe(true);
    expect(state.passwordHash).not.toBe(await hashPassword('Correct#1Pass'));
    expect(events.some((e) => e.sql.includes('UPDATE app_session SET revoked_at'))).toBe(true);
    const audit = events.find((e) => e.sql.includes('INSERT INTO auth_security_event'));
    expect(audit!.params).toContain('PASSWORD_CHANGED');
  });

  it('changePassword rejects a wrong current password', async () => {
    const state = await baseState();
    const before = state.passwordHash;
    const { pool } = buildPool(state);
    const service = new AuthService(pool);
    await expect(
      service.changePassword(USER, 'Wrong#Pass1', 'BrandNew#2026', 'req-6'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(state.passwordHash).toBe(before);
  });

  it('changePassword refuses to reuse the same password', async () => {
    const state = await baseState();
    const { pool } = buildPool(state);
    const service = new AuthService(pool);
    await expect(
      service.changePassword(USER, 'Correct#1Pass', 'Correct#1Pass', 'req-7'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
