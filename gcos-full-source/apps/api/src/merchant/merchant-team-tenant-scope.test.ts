import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { MerchantTeamService } from './merchant-team.service';
import { hashToken } from '../auth/crypto';

/**
 * Phase31 WS-B Fixes #3/#4:
 *  #3 invitation loading is ALWAYS tenant-scoped inside withTenant (no bare
 *     cross-tenant pool.query full scan), with fail-closed missing scope.
 *  #4 audit actor_role is read from live DB membership, never hardcoded OWNER.
 */
const TENANT = '01J00000000000000000000001';
const USER = '01J00000000000000000000002';
const INVITE_ID = '01J00000000000000000000003';
const TOKEN = '0123456789012345678901234567890123456789';

interface Call {
  viaClient: boolean;
  sql: string;
  params: unknown[];
}

function makeEvent(tokenHash: string, role = 'MERCHANT_STAFF') {
  return JSON.stringify({
    kind: 'merchant_team_invitation_v1',
    event: 'CREATE',
    invitationId: INVITE_ID,
    tenantId: TENANT,
    email: 'staff@example.test',
    role,
    invitedBy: '01J00000000000000000000009',
    tokenHash,
    status: 'PENDING',
    createdAt: Date.now(),
    expiresAt: Date.now() + 86_400_000,
    respondedAt: null,
    eventAt: Date.now(),
  });
}

function makePool(opts: {
  principalRows?: Array<{ result_ref: string }>;
  actorRole?: string;
}): { pool: Pool; calls: Call[] } {
  const calls: Call[] = [];
  const record = (viaClient: boolean) => async (sql: string, params: unknown[] = []) => {
    const flat = sql.replace(/\s+/g, ' ');
    calls.push({ viaClient, sql: flat, params });
    if (/^(BEGIN|COMMIT|ROLLBACK)/.test(sql.trim()) || sql.includes('set_config')) {
      return { rowCount: 0, rows: [] };
    }
    if (flat.includes('ops_idempotency_request')) {
      return { rowCount: opts.principalRows?.length ?? 0, rows: opts.principalRows ?? [] };
    }
    if (flat.includes('SELECT email FROM app_user WHERE id')) {
      return { rowCount: 1, rows: [{ email: 'staff@example.test' }] };
    }
    if (flat.includes('SELECT role::text AS role FROM membership')) {
      return { rowCount: 1, rows: [{ role: opts.actorRole ?? 'MERCHANT_STAFF' }] };
    }
    if (flat.includes('SELECT 1 FROM membership WHERE tenant_id')) {
      return { rowCount: 0, rows: [] };
    }
    if (flat.includes('INSERT INTO membership')) return { rowCount: 1, rows: [] };
    if (flat.includes('merchant_permission_audit')) return { rowCount: 1, rows: [] };
    return { rowCount: 0, rows: [] };
  };
  const client = { query: record(true), release: () => undefined };
  const pool = {
    query: record(false),
    connect: async () => client,
  } as unknown as Pool;
  return { pool, calls };
}

describe('Phase31 merchant-team tenant scope + audit role integrity', () => {
  it('Fix #3: token lookup uses exact server-derived principal, never a cross-tenant LIKE scan', async () => {
    const { pool, calls } = makePool({ principalRows: [] });
    const svc = new MerchantTeamService(pool);
    await expect(svc.acceptInvitation(USER, { token: TOKEN })).rejects.toBeDefined();
    const bareScan = calls.find(
      (c) => !c.viaClient && c.sql.includes("principal_id LIKE 'team-invite:%'"),
    );
    expect(bareScan).toBeUndefined();
    const tokenLookup = calls.find(
      (c) => !c.viaClient && c.sql.includes('ops_idempotency_request'),
    );
    expect(tokenLookup).toBeDefined();
    expect(tokenLookup!.sql).toContain('principal_id = $1');
    expect(tokenLookup!.params[0]).toBe('team-invite:staff@example.test');
  });

  it('Fix #3: tenant-scoped event load binds tenant_id and tenant_key inside withTenant', async () => {
    const { pool, calls } = makePool({ principalRows: [], actorRole: 'MERCHANT_OWNER' });
    const svc = new MerchantTeamService(pool);
    await expect(
      svc.resendInvitation(USER, TENANT, INVITE_ID),
    ).rejects.toBeDefined();
    const scoped = calls.find(
      (c) => c.viaClient && c.sql.includes('ops_idempotency_request'),
    );
    expect(scoped).toBeDefined();
    expect(scoped!.sql).toContain('tenant_id = $1');
    expect(scoped!.sql).toContain('tenant_key = $1');
    expect(scoped!.params[0]).toBe(TENANT);
  });

  it('Fix #3: missing tenant scope fails closed', async () => {
    const { pool } = makePool({});
    const svc = new MerchantTeamService(pool);
    // listInvitations with a forged/non-ULID tenant is rejected by assertContext
    await expect(svc.listInvitations(USER, 'not-a-ulid')).rejects.toBeDefined();
  });

  it('Fix #4: audit actor_role equals real DB membership role, not OWNER', async () => {
    const event = makeEvent(hashToken(TOKEN), 'MERCHANT_STAFF');
    const { pool, calls } = makePool({
      principalRows: [{ result_ref: event }],
      actorRole: 'MERCHANT_STAFF',
    });
    const svc = new MerchantTeamService(pool);
    const result = await svc.acceptInvitation(USER, { token: TOKEN });
    expect(result.role).toBe('MERCHANT_STAFF');
    const auditInsert = calls.find((c) => c.sql.includes('INSERT INTO public.merchant_permission_audit'));
    expect(auditInsert).toBeDefined();
    // VALUES ($1,$2,$3,$4,...): $4 is actor_role at index 3.
    expect(auditInsert!.params[3]).toBe('MERCHANT_STAFF');
    expect(auditInsert!.params[3]).not.toBe('MERCHANT_OWNER');
  });
});
