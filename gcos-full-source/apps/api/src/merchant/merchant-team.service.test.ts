import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ValidationPipe, ForbiddenException, NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Pool } from 'pg';
import { MerchantTeamService } from './merchant-team.service';
import {
  InviteTeamMemberDto,
  RespondInvitationDto,
  UpdateTeamMemberRoleDto,
} from './merchant-team.dto';
import {
  MERCHANT_ROLE_PERMISSIONS,
  MERCHANT_ROLE,
  hasMerchantPermission,
  MerchantPermission,
} from '../auth/merchant-permissions';

/* ---------------------------------------------------------------------------
 * Part 1 — DTO validation (pure, no DB). Mirrors global ValidationPipe.
 * ------------------------------------------------------------------------- */
const pipe = new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true });
async function transform<T>(body: Record<string, unknown>, metatype: new () => T): Promise<T> {
  return pipe.transform(body, { type: 'body', metatype }) as Promise<T>;
}

describe('Merchant team DTO validation (no DB)', () => {
  it('accepts a valid invitation (STAFF / FINANCE only)', async () => {
    const dto = await transform(
      { email: 'staff@example.test', role: 'MERCHANT_STAFF' },
      InviteTeamMemberDto,
    );
    expect(dto.email).toBe('staff@example.test');
    expect(dto.role).toBe('MERCHANT_STAFF');
  });

  it('rejects granting OWNER through invitation', async () => {
    await expect(
      transform({ email: 'x@example.test', role: 'MERCHANT_OWNER' }, InviteTeamMemberDto),
    ).rejects.toBeDefined();
  });

  it('rejects forged tenantId / role / invitedBy fields', async () => {
    await expect(
      transform(
        {
          email: 'x@example.test',
          role: 'MERCHANT_FINANCE',
          tenantId: '01FORGED0000000000000000000',
        },
        InviteTeamMemberDto,
      ),
    ).rejects.toBeDefined();
    await expect(
      transform(
        { email: 'x@example.test', role: 'MERCHANT_STAFF', invitedBy: 'forge' },
        InviteTeamMemberDto,
      ),
    ).rejects.toBeDefined();
  });

  it('rejects short invitation token and invalid role update', async () => {
    await expect(transform({ token: 'short' }, RespondInvitationDto)).rejects.toBeDefined();
    await expect(
      transform({ role: 'MERCHANT_OWNER' }, UpdateTeamMemberRoleDto),
    ).rejects.toBeDefined();
  });

  it('validate() surfaces the exact offending property', async () => {
    const errors = await validate(
      plainToInstance(InviteTeamMemberDto, { email: 'bad', role: 'MERCHANT_OWNER' }),
    );
    expect(errors.map((e) => e.property)).toEqual(expect.arrayContaining(['email', 'role']));
  });
});

/* ---------------------------------------------------------------------------
 * Part 2 — authoritative RBAC matrix (pure).
 * ------------------------------------------------------------------------- */
describe('Merchant team RBAC matrix (authoritative, no DB)', () => {
  it('OWNER is the only role with MEMBER_MANAGE', () => {
    expect(hasMerchantPermission(MERCHANT_ROLE.OWNER, MerchantPermission.MEMBER_MANAGE)).toBe(true);
    expect(hasMerchantPermission(MERCHANT_ROLE.STAFF, MerchantPermission.MEMBER_MANAGE)).toBe(
      false,
    );
    expect(hasMerchantPermission(MERCHANT_ROLE.FINANCE, MerchantPermission.MEMBER_MANAGE)).toBe(
      false,
    );
  });

  it('FINANCE cannot execute money movement but can request settlement', () => {
    expect(hasMerchantPermission(MERCHANT_ROLE.FINANCE, MerchantPermission.SETTLEMENT_READ)).toBe(
      true,
    );
    expect(
      hasMerchantPermission(MERCHANT_ROLE.FINANCE, MerchantPermission.SETTLEMENT_REQUEST),
    ).toBe(true);
    expect(hasMerchantPermission(MERCHANT_ROLE.FINANCE, MerchantPermission.REFUND)).toBe(false);
  });

  it('unknown role fails closed', () => {
    expect(hasMerchantPermission('PLATFORM_OWNER', MerchantPermission.READ)).toBe(false);
    expect(MERCHANT_ROLE_PERMISSIONS[MERCHANT_ROLE.STAFF]).toBeDefined();
  });
});

/* ---------------------------------------------------------------------------
 * Part 3 — service behavior with mocked pool (no DB).
 * ------------------------------------------------------------------------- */
const TENANT = '01J00000000000000000000001';
const OWNER = '01J00000000000000000000002';
const STAFF = '01J00000000000000000000003';

function mockQuery(opts: { ownerRole?: string; userExists?: boolean; isMember?: boolean }) {
  return async (sql: string) => {
    const flat = sql.replace(/\s+/g, ' ');
    if (flat.includes('FROM membership m JOIN app_user u')) {
      return {
        rowCount: 1,
        rows: [
          {
            user_id: STAFF,
            email: 'staff@example.test',
            role: 'MERCHANT_STAFF',
            created_at: new Date(),
          },
        ],
      };
    }
    if (flat.includes('SELECT role::text AS role FROM membership')) {
      return { rowCount: 1, rows: [{ role: opts.ownerRole ?? 'MERCHANT_OWNER' }] };
    }
    if (flat.includes('FROM app_user WHERE email')) {
      return opts.userExists === false
        ? { rowCount: 0, rows: [] }
        : { rowCount: 1, rows: [{ id: STAFF }] };
    }
    if (flat.includes('SELECT email FROM app_user WHERE id')) {
      return { rowCount: 1, rows: [{ email: 'staff@example.test' }] };
    }
    if (flat.includes('SELECT 1 FROM membership WHERE tenant_id')) {
      return { rowCount: opts.isMember ? 1 : 0, rows: opts.isMember ? [{ '?column?': 1 }] : [] };
    }
    if (flat.includes('INSERT INTO public.merchant_permission_audit')) {
      return { rowCount: 1, rows: [] };
    }
    return { rowCount: 0, rows: [] };
  };
}

function mockPool(opts: { ownerRole?: string; userExists?: boolean; isMember?: boolean } = {}) {
  const query = mockQuery(opts);
  const client = { query: vi.fn(query), release: vi.fn() };
  const pool = {
    query: vi.fn(query),
    connect: vi.fn(async () => client),
  } as unknown as Pool;
  return { pool, client };
}

describe('MerchantTeamService (mocked pool, no DB)', () => {
  let service: MerchantTeamService;

  beforeEach(() => {
    const { pool } = mockPool();
    service = new MerchantTeamService(pool);
  });

  it('inviteMember refuses a role that is not STAFF/FINANCE', async () => {
    await expect(
      service.inviteMember(OWNER, TENANT, {
        email: 'x@example.test',
        role: 'MERCHANT_OWNER' as never,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('inviteMember refuses when no registered app_user exists', async () => {
    const { pool } = mockPool({ userExists: false });
    const s = new MerchantTeamService(pool);
    await expect(
      s.inviteMember(OWNER, TENANT, { email: 'ghost@example.test', role: 'MERCHANT_STAFF' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('inviteMember refuses a non-owner actor (defense-in-depth)', async () => {
    const { pool } = mockPool({ ownerRole: 'MERCHANT_STAFF' });
    const s = new MerchantTeamService(pool);
    await expect(
      s.inviteMember(STAFF, TENANT, { email: 'x@example.test', role: 'MERCHANT_STAFF' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('acceptInvitation with an unknown token fails closed', async () => {
    await expect(
      service.acceptInvitation(STAFF, { token: '0123456789012345678901234567890123456789' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('listMembers projects authoritative rows with derived permissions', async () => {
    const rows = await service.listMembers(OWNER, TENANT);
    expect(rows).toHaveLength(1);
    expect(rows[0].role).toBe('MERCHANT_STAFF');
    expect(rows[0].permissions).toContain(MerchantPermission.READ);
    expect(rows[0].permissions).not.toContain(MerchantPermission.MEMBER_MANAGE);
  });

  it('updateMemberRole rejects changing the OWNER role', async () => {
    // Target lookup returns OWNER for the membership role query, which must
    // be protected even though the actor is an owner.
    const { pool } = mockPool({ ownerRole: 'MERCHANT_OWNER' });
    const s = new MerchantTeamService(pool);
    await expect(
      s.updateMemberRole(OWNER, TENANT, STAFF, { role: 'MERCHANT_STAFF' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
