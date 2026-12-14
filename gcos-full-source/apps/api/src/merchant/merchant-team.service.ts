import { createHash } from 'node:crypto';
import { ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Pool } from 'pg';
import { isUlid, newUlid } from '@gcos/shared';
import { DATABASE_POOL, withTenant } from '../db/database.module';
import { generateSessionToken, hashToken, normalizeEmail } from '../auth/crypto';
import { apiError, ApiErrorCode } from '../common/api-error';
import { deliverOneTimeToken } from '../auth/token-delivery';
import {
  MERCHANT_ROLE_PERMISSIONS,
  MERCHANT_ROLE,
  isMerchantRole,
  MerchantRoleValue,
} from '../auth/merchant-permissions';
import {
  InviteTeamMemberDto,
  RespondInvitationDto,
  TEAM_INVITED_ROLES,
  TeamInvitationStatus,
  TeamInvitationView,
  TeamMemberRole,
  TeamMemberView,
  TeamPermissionsView,
  UpdateTeamMemberRoleDto,
} from './merchant-team.dto';

type TeamErrorCode =
  | 'TEAM_MEMBER_NOT_FOUND'
  | 'TEAM_INVITATION_NOT_FOUND'
  | 'TEAM_INVITATION_INVALID'
  | 'TEAM_INVITATION_EXPIRED'
  | 'TEAM_INVITATION_CONFLICT'
  | 'TEAM_OWNER_PROTECTED'
  | 'TEAM_EMAIL_MISMATCH'
  | 'TEAM_MEMBER_EXISTS'
  | 'TEAM_ROLE_INVALID'
  | 'TEAM_TENANT_SCOPE_REQUIRED'
  | 'TEAM_PRINCIPAL_SCOPE_REQUIRED';

const TEAM_INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const INVITE_EVENT_KIND = 'merchant_team_invitation_v1';
const INVITE_PRINCIPAL_PREFIX = 'team-invite:';

interface InvitationRecord {
  readonly invitationId: string;
  readonly tenantId: string;
  readonly email: string;
  readonly role: (typeof TEAM_INVITED_ROLES)[number];
  readonly invitedBy: string;
  tokenHash: string;
  status: TeamInvitationStatus;
  readonly createdAt: number;
  expiresAt: number;
  respondedAt: number | null;
  readonly eventAt: number;
}

type InvitationEvent = 'CREATE' | 'RESEND' | 'CANCEL' | 'ACCEPT';

interface PersistedInvitationEvent extends InvitationRecord {
  readonly kind: typeof INVITE_EVENT_KIND;
  readonly event: InvitationEvent;
}

function teamError(code: TeamErrorCode, message: string) {
  return apiError(code as unknown as ApiErrorCode, message, 'team');
}

function permissionsFor(role: TeamMemberRole): readonly string[] {
  return isMerchantRole(role) ? MERCHANT_ROLE_PERMISSIONS[role as MerchantRoleValue] : [];
}

function requestHash(payload: PersistedInvitationEvent): string {
  const rest: Record<string, unknown> = { ...payload };
  delete rest.kind;
  delete rest.requestHash;
  return createHash('sha256').update(JSON.stringify(rest)).digest('hex');
}

function parsePersistedEvent(value: unknown): PersistedInvitationEvent | null {
  if (typeof value !== 'string' || value.length === 0) return null;
  try {
    const parsed = JSON.parse(value) as Partial<PersistedInvitationEvent>;
    if (parsed.kind !== INVITE_EVENT_KIND) return null;
    if (
      typeof parsed.invitationId !== 'string' ||
      typeof parsed.tenantId !== 'string' ||
      typeof parsed.email !== 'string' ||
      typeof parsed.role !== 'string' ||
      typeof parsed.invitedBy !== 'string' ||
      typeof parsed.tokenHash !== 'string' ||
      typeof parsed.status !== 'string' ||
      typeof parsed.createdAt !== 'number' ||
      typeof parsed.expiresAt !== 'number' ||
      typeof parsed.eventAt !== 'number' ||
      typeof parsed.event !== 'string'
    ) {
      return null;
    }
    if (!TEAM_INVITED_ROLES.includes(parsed.role as (typeof TEAM_INVITED_ROLES)[number]))
      return null;
    if (!['PENDING', 'ACCEPTED', 'CANCELLED', 'EXPIRED'].includes(parsed.status)) return null;
    if (!['CREATE', 'RESEND', 'CANCEL', 'ACCEPT'].includes(parsed.event)) return null;
    const candidate = parsed as PersistedInvitationEvent;
    const expected = requestHash(candidate);
    const storedHash = (parsed as unknown as { requestHash?: string }).requestHash;
    if (typeof storedHash === 'string' && storedHash !== expected) return null;
    return candidate;
  } catch {
    return null;
  }
}

/**
 * Phase 24 Workstream B — merchant team self-service with durable invitations.
 *
 * Authoritative membership stays in the tenant-scoped `membership` table.
 * Invitations are now append-only events in the existing controlled
 * `ops_idempotency_request` store (INSERT/SELECT granted to gcos_app, tenant_key
 * scoped). Every state change writes a new event; the latest event is the
 * authority. No token plaintext is persisted and no real email is sent: the
 * one-time token remains SUPPRESSED/INTERNAL_SIMULATION unless explicitly
 * configured by an authorised transport.
 *
 * The service NEVER accepts a client-supplied tenantId/actorUserId/role on
 * create: tenant + actor come from SessionGuard, and only OWNER may manage.
 */
@Injectable()
export class MerchantTeamService {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  // ---------------------------------------------------------------------------
  // Persistent invitation event store
  // ---------------------------------------------------------------------------

  private async appendInvitationEvent(input: {
    tenantId: string;
    record: InvitationRecord;
    event: InvitationEvent;
  }): Promise<void> {
    const payload: PersistedInvitationEvent = {
      kind: INVITE_EVENT_KIND,
      event: input.event,
      invitationId: input.record.invitationId,
      tenantId: input.record.tenantId,
      email: input.record.email,
      role: input.record.role,
      invitedBy: input.record.invitedBy,
      tokenHash: input.record.tokenHash,
      status: input.record.status,
      createdAt: input.record.createdAt,
      expiresAt: input.record.expiresAt,
      respondedAt: input.record.respondedAt,
      eventAt: input.record.eventAt,
    };
    const digest = requestHash(payload);
    await withTenant(this.pool, { tenantId: input.tenantId }, async (client) => {
      await client.query(
        `INSERT INTO public.ops_idempotency_request
           (id, scope, principal_id, tenant_id, tenant_key, operation,
            idempotency_key, request_hash, result_ref, created_at)
         VALUES ($1,'MERCHANT',$2,$3,$4,$5,$6,$7,$8, to_timestamp($9 / 1000.0))`,
        [
          newUlid(),
          `${INVITE_PRINCIPAL_PREFIX}${input.record.email}`,
          input.tenantId,
          input.tenantId,
          input.event === 'CREATE' ? 'TICKET_CREATE' : 'TICKET_STATUS',
          input.event === 'CREATE'
            ? input.record.tokenHash
            : `${input.event}:${input.record.invitationId}:${newUlid()}`,
          digest,
          JSON.stringify({ ...payload, requestHash: digest }),
          input.record.eventAt,
        ],
      );
    });
  }

  /**
   * Phase31 WS-B Fix #3 — invitation event loading is ALWAYS tenant-scoped.
   *
   * The previous `loadInvitationEvents(undefined)` branch issued a bare
   * `pool.query` with only a `principal_id LIKE 'team-invite:%'` predicate and
   * no `tenant_id`, so any caller that reached it could enumerate invitation
   * payloads belonging to other tenants (the table has no RLS). We now:
   *   - require a valid ULID tenant id (fail-closed when absent/invalid);
   *   - run inside `withTenant` so app.tenant_id is bound to that tenant; and
   *   - filter on BOTH tenant_id and tenant_key in SQL, not in JS.
   */
  private async loadInvitationEvents(tenantId: string | undefined): Promise<PersistedInvitationEvent[]> {
    if (tenantId === undefined || !isUlid(tenantId)) {
      throw new ForbiddenException(
        JSON.stringify(
          teamError('TEAM_TENANT_SCOPE_REQUIRED', 'A valid tenant scope is required'),
        ),
      );
    }
    return withTenant(this.pool, { tenantId }, async (client) => {
      const result = await client.query<{ result_ref: string }>(
        `SELECT result_ref FROM public.ops_idempotency_request
          WHERE scope = 'MERCHANT' AND tenant_id = $1 AND tenant_key = $1
            AND principal_id LIKE $2
            AND operation IN ('TICKET_CREATE','TICKET_STATUS')
         ORDER BY created_at ASC`,
        [tenantId, `${INVITE_PRINCIPAL_PREFIX}%`],
      );
      const events: PersistedInvitationEvent[] = [];
      for (const row of result.rows) {
        const parsed = parsePersistedEvent(row.result_ref);
        if (!parsed) continue;
        // Defense in depth: never surface an event whose embedded tenant
        // disagrees with the bound RLS tenant context.
        if (parsed.tenantId !== tenantId) continue;
        events.push(parsed);
      }
      return events;
    });
  }

  private latestByInvitation(events: readonly PersistedInvitationEvent[]): InvitationRecord[] {
    const grouped = new Map<string, PersistedInvitationEvent>();
    for (const event of [...events].sort((a, b) => a.eventAt - b.eventAt)) {
      grouped.set(event.invitationId, event);
    }
    return [...grouped.values()].map((event) => ({
      invitationId: event.invitationId,
      tenantId: event.tenantId,
      email: event.email,
      role: event.role,
      invitedBy: event.invitedBy,
      tokenHash: event.tokenHash,
      status: event.status,
      createdAt: event.createdAt,
      expiresAt: event.expiresAt,
      respondedAt: event.respondedAt,
      eventAt: event.eventAt,
    }));
  }

  private async loadCurrentInvitations(tenantId: string): Promise<InvitationRecord[]> {
    const records = this.latestByInvitation(await this.loadInvitationEvents(tenantId));
    for (const record of records) {
      if (record.status === 'PENDING' && record.expiresAt <= Date.now()) {
        record.status = 'EXPIRED';
        record.respondedAt = record.expiresAt;
      }
    }
    return records;
  }

  private async findInvitation(
    invitationId: string,
    tenantId: string,
  ): Promise<InvitationRecord | null> {
    const events = await this.loadInvitationEvents(tenantId);
    const record = this.latestByInvitation(events).find(
      (item) => item.invitationId === invitationId,
    );
    if (!record) return null;
    if (record.status === 'PENDING' && record.expiresAt <= Date.now()) {
      record.status = 'EXPIRED';
      record.respondedAt = record.expiresAt;
    }
    return record;
  }

  /**
   * Resolve a one-time invitation token WITHOUT a cross-tenant full scan.
   * The lookup is bounded by the EXACT principal id derived from the
   * authenticated invitee's server-side email (`team-invite:<email>`), so a
   * caller can only ever observe invitations addressed to their own account.
   * The authoritative latest event is then re-read under the matched tenant's
   * RLS context via `findInvitation`.
   */
  private async findInvitationByToken(
    tokenHash: string,
    inviteeEmail: string,
  ): Promise<InvitationRecord | null> {
    const email = normalizeEmail(inviteeEmail);
    if (!email || email.length === 0) {
      throw new ForbiddenException(
        JSON.stringify(
          teamError('TEAM_PRINCIPAL_SCOPE_REQUIRED', 'An authenticated invitee email is required'),
        ),
      );
    }
    const result = await this.pool.query<{ result_ref: string }>(
      `SELECT result_ref FROM public.ops_idempotency_request
        WHERE scope = 'MERCHANT' AND principal_id = $1
          AND operation IN ('TICKET_CREATE','TICKET_STATUS')
       ORDER BY created_at ASC`,
      [`${INVITE_PRINCIPAL_PREFIX}${email}`],
    );
    const events: PersistedInvitationEvent[] = [];
    for (const row of result.rows) {
      const parsed = parsePersistedEvent(row.result_ref);
      if (!parsed) continue;
      if (parsed.email !== email) continue;
      events.push(parsed);
    }
    const matched = events.find((event) => event.tokenHash === tokenHash);
    if (!matched) return null;
    const latest = await this.findInvitation(matched.invitationId, matched.tenantId);
    // A rotated token must stop working even though its original event exists.
    return latest && latest.tokenHash === tokenHash ? latest : null;
  }

  // ---------------------------------------------------------------------------
  // Reads
  // ---------------------------------------------------------------------------

  async listMembers(userId: string, tenantId: string): Promise<TeamMemberView[]> {
    this.assertContext(userId, tenantId);
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const r = await client.query(
        `SELECT m.user_id::text AS user_id,
                u.email,
                m.role::text AS role,
                m.created_at
           FROM membership m
           JOIN app_user u ON u.id = m.user_id
          WHERE m.tenant_id = $1 AND u.deleted_at IS NULL
          ORDER BY m.created_at ASC, u.email ASC`,
        [tenantId],
      );
      return r.rows.map((row) => ({
        user_id: String(row.user_id),
        email: String(row.email),
        role: String(row.role) as TeamMemberRole,
        created_at: new Date(row.created_at).toISOString(),
        permissions: permissionsFor(String(row.role) as TeamMemberRole),
      }));
    });
  }

  async listInvitations(userId: string, tenantId: string): Promise<TeamInvitationView[]> {
    this.assertContext(userId, tenantId);
    const records = await this.loadCurrentInvitations(tenantId);
    return records
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((inv) => this.toInvitationView(inv));
  }

  async permissions(userId: string, tenantId: string): Promise<TeamPermissionsView> {
    this.assertContext(userId, tenantId);
    const roles = {} as Record<TeamMemberRole, readonly string[]>;
    for (const role of ['MERCHANT_OWNER', 'MERCHANT_STAFF', 'MERCHANT_FINANCE'] as const) {
      roles[role] = permissionsFor(role);
    }
    const viewerRole = await withTenant(this.pool, { tenantId, userId }, async (client) => {
      const r = await client.query(
        `SELECT role::text AS role FROM membership WHERE tenant_id = $1 AND user_id = $2`,
        [tenantId, userId],
      );
      const role = r.rows[0]?.role as string | undefined;
      return isMerchantRole(role) ? (role as TeamMemberRole) : MERCHANT_ROLE.STAFF;
    });
    return {
      tenant_id: tenantId,
      viewer_role: viewerRole,
      roles,
      can_manage_members: viewerRole === MERCHANT_ROLE.OWNER,
    };
  }

  // ---------------------------------------------------------------------------
  // Mutations — all OWNER-only (controller guard + service defense-in-depth)
  // ---------------------------------------------------------------------------

  async inviteMember(
    userId: string,
    tenantId: string,
    dto: InviteTeamMemberDto,
  ): Promise<TeamInvitationView> {
    this.assertContext(userId, tenantId);
    await this.assertOwner(userId, tenantId);
    const email = normalizeEmail(dto.email);
    if (!TEAM_INVITED_ROLES.includes(dto.role)) {
      throw new ForbiddenException(JSON.stringify(teamError('TEAM_ROLE_INVALID', 'Invalid role')));
    }

    const existing = await this.pool.query(
      `SELECT id::text FROM app_user WHERE email = $1 AND deleted_at IS NULL`,
      [email],
    );
    if ((existing.rowCount ?? 0) === 0) {
      throw new NotFoundException(
        JSON.stringify(teamError('TEAM_MEMBER_NOT_FOUND', 'No registered account for that email')),
      );
    }
    const targetUserId = String(existing.rows[0].id);
    const isMember = await withTenant(this.pool, { tenantId, userId }, async (client) => {
      const r = await client.query(
        `SELECT 1 FROM membership WHERE tenant_id = $1 AND user_id = $2`,
        [tenantId, targetUserId],
      );
      return (r.rowCount ?? 0) > 0;
    });
    if (isMember) {
      throw new ForbiddenException(
        JSON.stringify(teamError('TEAM_MEMBER_EXISTS', 'Account is already a team member')),
      );
    }

    const pending = (await this.loadCurrentInvitations(tenantId)).find(
      (inv) => inv.email === email && inv.status === 'PENDING',
    );
    if (pending) {
      throw new ForbiddenException(
        JSON.stringify(
          teamError(
            'TEAM_INVITATION_CONFLICT',
            'A pending invitation already exists; resend instead',
          ),
        ),
      );
    }

    const token = generateSessionToken();
    const now = Date.now();
    const record: InvitationRecord = {
      invitationId: newUlid(),
      tenantId,
      email,
      role: dto.role,
      invitedBy: userId,
      tokenHash: hashToken(token),
      status: 'PENDING',
      createdAt: now,
      expiresAt: now + TEAM_INVITATION_TTL_MS,
      respondedAt: null,
      eventAt: now,
    };
    await this.appendInvitationEvent({ tenantId, record, event: 'CREATE' });
    await this.audit(userId, tenantId, 'TEAM_INVITATION_CREATE', 'ALLOWED', record.invitationId);
    return this.toInvitationView(record, token);
  }

  async resendInvitation(
    userId: string,
    tenantId: string,
    invitationId: string,
  ): Promise<TeamInvitationView> {
    this.assertContext(userId, tenantId);
    await this.assertOwner(userId, tenantId);
    if (!isUlid(invitationId) && !/^[0-9A-HJKMNP-TV-Z]{26}$/.test(invitationId)) {
      throw new NotFoundException(
        JSON.stringify(teamError('TEAM_INVITATION_NOT_FOUND', 'Invalid invitation id')),
      );
    }
    const current = await this.findInvitation(invitationId, tenantId);
    if (!current || current.tenantId !== tenantId) {
      throw new NotFoundException(
        JSON.stringify(teamError('TEAM_INVITATION_NOT_FOUND', 'Invitation not found')),
      );
    }
    if (current.status !== 'PENDING') {
      throw new ForbiddenException(
        JSON.stringify(teamError('TEAM_INVITATION_INVALID', 'Invitation is not pending')),
      );
    }
    const token = generateSessionToken();
    const next: InvitationRecord = {
      ...current,
      tokenHash: hashToken(token),
      expiresAt: Date.now() + TEAM_INVITATION_TTL_MS,
      eventAt: Date.now(),
    };
    await this.appendInvitationEvent({ tenantId, record: next, event: 'RESEND' });
    await this.audit(userId, tenantId, 'TEAM_INVITATION_RESEND', 'ALLOWED', invitationId);
    return this.toInvitationView(next, token);
  }

  async cancelInvitation(
    userId: string,
    tenantId: string,
    invitationId: string,
  ): Promise<TeamInvitationView> {
    this.assertContext(userId, tenantId);
    await this.assertOwner(userId, tenantId);
    const current = await this.findInvitation(invitationId, tenantId);
    if (!current || current.tenantId !== tenantId) {
      throw new NotFoundException(
        JSON.stringify(teamError('TEAM_INVITATION_NOT_FOUND', 'Invitation not found')),
      );
    }
    if (current.status !== 'PENDING') {
      throw new ForbiddenException(
        JSON.stringify(teamError('TEAM_INVITATION_INVALID', 'Invitation is not pending')),
      );
    }
    const next: InvitationRecord = {
      ...current,
      status: 'CANCELLED',
      respondedAt: Date.now(),
      eventAt: Date.now(),
    };
    await this.appendInvitationEvent({ tenantId, record: next, event: 'CANCEL' });
    await this.audit(userId, tenantId, 'TEAM_INVITATION_CANCEL', 'ALLOWED', invitationId);
    return this.toInvitationView(next);
  }

  /**
   * Accept an invitation. The acting user is derived from the authenticated
   * session; token digest must match the LATEST persisted event and the session
   * email must equal the invited email. Membership is inserted under the
   * accepter's own RLS scope. No OWNER can be created through this path.
   */
  async acceptInvitation(
    userId: string,
    dto: RespondInvitationDto,
  ): Promise<{ tenant_id: string; role: TeamMemberRole }> {
    if (!isUlid(userId)) {
      throw new ForbiddenException(
        JSON.stringify(teamError('TEAM_INVITATION_INVALID', 'Authenticated user required')),
      );
    }
    const emailRow = await this.pool.query(
      `SELECT email FROM app_user WHERE id = $1 AND deleted_at IS NULL`,
      [userId],
    );
    const userEmail = String(emailRow.rows[0]?.email ?? '');
    if (!userEmail) {
      throw new ForbiddenException(
        JSON.stringify(teamError('TEAM_EMAIL_MISMATCH', 'Authenticated account not found')),
      );
    }
    const inv = await this.findInvitationByToken(hashToken(dto.token), userEmail);
    if (!inv) {
      throw new NotFoundException(
        JSON.stringify(teamError('TEAM_INVITATION_NOT_FOUND', 'Invitation not found')),
      );
    }
    if (inv.status !== 'PENDING') {
      throw new ForbiddenException(
        JSON.stringify(teamError('TEAM_INVITATION_INVALID', 'Invitation is no longer pending')),
      );
    }
    if (normalizeEmail(userEmail) !== inv.email) {
      throw new ForbiddenException(
        JSON.stringify(
          teamError('TEAM_EMAIL_MISMATCH', 'Invitation email does not match the signed-in account'),
        ),
      );
    }

    await withTenant(this.pool, { tenantId: inv.tenantId, userId }, async (client) => {
      const exists = await client.query(
        `SELECT 1 FROM membership WHERE tenant_id = $1 AND user_id = $2`,
        [inv.tenantId, userId],
      );
      if ((exists.rowCount ?? 0) > 0) {
        throw new ForbiddenException(
          JSON.stringify(teamError('TEAM_MEMBER_EXISTS', 'Already a member')),
        );
      }
      await client.query(`INSERT INTO membership (tenant_id, user_id, role) VALUES ($1, $2, $3)`, [
        inv.tenantId,
        userId,
        inv.role,
      ]);
    });

    const next: InvitationRecord = {
      ...inv,
      status: 'ACCEPTED',
      respondedAt: Date.now(),
      eventAt: Date.now(),
    };
    await this.appendInvitationEvent({ tenantId: inv.tenantId, record: next, event: 'ACCEPT' });
    await this.audit(userId, inv.tenantId, 'TEAM_INVITATION_ACCEPT', 'ALLOWED', inv.invitationId);
    return { tenant_id: inv.tenantId, role: inv.role };
  }

  async updateMemberRole(
    userId: string,
    tenantId: string,
    targetUserId: string,
    dto: UpdateTeamMemberRoleDto,
  ): Promise<TeamMemberView> {
    this.assertContext(userId, tenantId);
    await this.assertOwner(userId, tenantId);
    if (!isUlid(targetUserId)) {
      throw new NotFoundException(
        JSON.stringify(teamError('TEAM_MEMBER_NOT_FOUND', 'Invalid member id')),
      );
    }
    if (!TEAM_INVITED_ROLES.includes(dto.role)) {
      throw new ForbiddenException(JSON.stringify(teamError('TEAM_ROLE_INVALID', 'Invalid role')));
    }
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const current = await client.query(
        `SELECT role::text AS role FROM membership WHERE tenant_id = $1 AND user_id = $2`,
        [tenantId, targetUserId],
      );
      if ((current.rowCount ?? 0) === 0) {
        throw new NotFoundException(
          JSON.stringify(teamError('TEAM_MEMBER_NOT_FOUND', 'Member not found')),
        );
      }
      if (current.rows[0].role === MERCHANT_ROLE.OWNER) {
        throw new ForbiddenException(
          JSON.stringify(teamError('TEAM_OWNER_PROTECTED', 'Owner role cannot be changed')),
        );
      }
      await client.query(`UPDATE membership SET role = $3 WHERE tenant_id = $1 AND user_id = $2`, [
        tenantId,
        targetUserId,
        dto.role,
      ]);
      const updated = await client.query(
        `SELECT m.user_id::text AS user_id, u.email, m.role::text AS role, m.created_at
           FROM membership m JOIN app_user u ON u.id = m.user_id
          WHERE m.tenant_id = $1 AND m.user_id = $2`,
        [tenantId, targetUserId],
      );
      const row = updated.rows[0];
      await this.audit(userId, tenantId, 'TEAM_MEMBER_ROLE_UPDATE', 'ALLOWED', targetUserId);
      return {
        user_id: String(row.user_id),
        email: String(row.email),
        role: String(row.role) as TeamMemberRole,
        created_at: new Date(row.created_at).toISOString(),
        permissions: permissionsFor(String(row.role) as TeamMemberRole),
      };
    });
  }

  async removeMember(userId: string, tenantId: string, targetUserId: string): Promise<void> {
    this.assertContext(userId, tenantId);
    await this.assertOwner(userId, tenantId);
    if (targetUserId === userId) {
      throw new ForbiddenException(
        JSON.stringify(teamError('TEAM_OWNER_PROTECTED', 'Owner cannot remove self')),
      );
    }
    if (!isUlid(targetUserId)) {
      throw new NotFoundException(
        JSON.stringify(teamError('TEAM_MEMBER_NOT_FOUND', 'Invalid member id')),
      );
    }
    await withTenant(this.pool, { tenantId, userId }, async (client) => {
      const current = await client.query(
        `SELECT role::text AS role FROM membership WHERE tenant_id = $1 AND user_id = $2`,
        [tenantId, targetUserId],
      );
      if ((current.rowCount ?? 0) === 0) {
        throw new NotFoundException(
          JSON.stringify(teamError('TEAM_MEMBER_NOT_FOUND', 'Member not found')),
        );
      }
      if (current.rows[0].role === MERCHANT_ROLE.OWNER) {
        throw new ForbiddenException(
          JSON.stringify(teamError('TEAM_OWNER_PROTECTED', 'Owner cannot be removed')),
        );
      }
      await client.query(`DELETE FROM membership WHERE tenant_id = $1 AND user_id = $2`, [
        tenantId,
        targetUserId,
      ]);
    });
    await this.audit(userId, tenantId, 'TEAM_MEMBER_REMOVE', 'ALLOWED', targetUserId);
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  private async assertOwner(userId: string, tenantId: string): Promise<void> {
    const role = await withTenant(this.pool, { tenantId, userId }, async (client) => {
      const r = await client.query(
        `SELECT role::text AS role FROM membership WHERE tenant_id = $1 AND user_id = $2`,
        [tenantId, userId],
      );
      return (r.rows[0]?.role as string) ?? null;
    });
    if (role !== MERCHANT_ROLE.OWNER) {
      throw new ForbiddenException(
        JSON.stringify(
          teamError('TEAM_OWNER_PROTECTED', 'Only the merchant owner may manage the team'),
        ),
      );
    }
  }

  private assertContext(userId: string, tenantId: string): void {
    if (!isUlid(userId) || !isUlid(tenantId)) {
      throw new ForbiddenException(
        JSON.stringify(teamError('TEAM_MEMBER_NOT_FOUND', 'Valid session context required')),
      );
    }
  }

  private async audit(
    actorId: string,
    tenantId: string,
    action: string,
    result: 'ALLOWED' | 'DENIED',
    targetId: string,
  ): Promise<void> {
    try {
      await withTenant(this.pool, { tenantId, userId: actorId }, async (client) => {
        // Phase31 WS-B Fix #4 — audit actor_role MUST be the live membership
        // role, never a hard-coded OWNER claim. Read it in the same tenant
        // context as the audit INSERT and fail closed if membership is gone.
        const membership = await client.query(
          `SELECT role::text AS role FROM membership WHERE tenant_id = $1 AND user_id = $2`,
          [tenantId, actorId],
        );
        const liveRole = membership.rows[0]?.role as string | undefined;
        if (!isMerchantRole(liveRole)) {
          throw new Error('TEAM_AUDIT_ROLE_UNRESOLVED');
        }
        await client.query(
          `INSERT INTO public.merchant_permission_audit
             (id, tenant_id, actor_id, actor_role, action, result, request_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [newUlid(), tenantId, actorId, liveRole, action, result, targetId],
        );
      });
    } catch {
      throw new ForbiddenException(
        JSON.stringify(teamError('TEAM_MEMBER_NOT_FOUND', 'Audit write unavailable')),
      );
    }
  }

  private toInvitationView(inv: InvitationRecord, oneTimeToken?: string): TeamInvitationView {
    const deliver = oneTimeToken ? deliverOneTimeToken(oneTimeToken, 'team_invitation') : null;
    return {
      invitation_id: inv.invitationId,
      email: inv.email,
      role: inv.role,
      status: inv.status,
      delivery: deliver?.mode ?? 'SUPPRESSED',
      token: deliver?.mode === 'LOCAL_DELIVERED' ? deliver.token : null,
      note:
        deliver?.note ??
        'INTERNAL_SIMULATION: invitation token is not surfaced; no real email was sent.',
      expires_at: new Date(inv.expiresAt).toISOString(),
      created_at: new Date(inv.createdAt).toISOString(),
      responded_at: inv.respondedAt ? new Date(inv.respondedAt).toISOString() : null,
    };
  }
}
