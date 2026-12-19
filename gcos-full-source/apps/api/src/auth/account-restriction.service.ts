import { BadRequestException, ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import { newUlid } from '@gcos/shared';
import { DATABASE_POOL } from '../db/database.module';
import { apiError, type ApiErrorCode } from '../common/api-error';

export const ACCOUNT_RESTRICTION_EVENTS = {
  RESTRICTED: 'ACCOUNT_RESTRICTED',
  APPEAL_SUBMITTED: 'ACCOUNT_RESTRICTION_APPEAL_SUBMITTED',
  APPEAL_APPROVED: 'ACCOUNT_RESTRICTION_APPEAL_APPROVED',
  APPEAL_REJECTED: 'ACCOUNT_RESTRICTION_APPEAL_REJECTED',
  LIFTED: 'ACCOUNT_RESTRICTION_LIFTED',
} as const;

export type RestrictionLevel = 'LOGIN_BLOCK' | 'FEATURE_LIMIT';
export type AppealDecision = 'LIFT' | 'UPHOLD';

export interface AccountRestrictionView {
  user_id: string;
  restricted: boolean;
  level: RestrictionLevel | null;
  reason: string | null;
  imposed_by: string | null;
  imposed_at: string | null;
  appeal: {
    status: 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED';
    reason: string | null;
    submitted_at: string | null;
    reviewed_by: string | null;
  };
}

/**
 * AUTH-007: account-level restriction + appeal closure.
 *
 * Existing capabilities that this composes (without modification):
 *  - login lockout via app_user.locked_until (AUTH-001/007)
 *  - platform user restriction via platform roles
 *  - identity/case appeal via the identity domain
 *
 * What was missing: a durable ACCOUNT-level restrict -> appeal -> review
 * loop with separation of duties. This service implements it using the
 * existing append-only `auth_security_event` table as the authoritative event
 * log (no migration, no new table). Current state is derived from the latest
 * events; history stays append-only and auditable.
 *
 * Separation of duties: the reviewer of an appeal must be a different actor
 * from the one who imposed the restriction (self-review is forbidden).
 */
@Injectable()
export class AccountRestrictionService {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  private fail(code: ApiErrorCode, message: string, op: string, status = 400): never {
    const e = apiError(code, message, op);
    if (status === 403) throw new ForbiddenException(e);
    throw new BadRequestException(e);
  }

  private async append(
    client: Pool | PoolClient,
    input: {
      userId: string;
      eventType: string;
      actorId: string;
      result: string;
      reason: string;
      requestId: string;
      metadata?: Record<string, unknown>;
    },
  ): Promise<void> {
    await client.query(
      `INSERT INTO auth_security_event
        (id, user_id, event_type, actor_id, tenant_id, ip_hash, result, reason, request_id, metadata)
       VALUES ($1,$2,$3,$4,NULL,NULL,$5,$6,$7,$8::jsonb)`,
      [
        newUlid(),
        input.userId,
        input.eventType,
        input.actorId,
        input.result,
        input.reason,
        input.requestId,
        JSON.stringify(input.metadata ?? {}),
      ],
    );
  }

  /** Platform imposes a restriction on an account. Requires a real actor. */
  async restrictAccount(
    userId: string,
    level: RestrictionLevel,
    reason: string,
    actorId: string,
    requestId: string,
  ): Promise<{ restricted: true; level: RestrictionLevel }> {
    if (!['LOGIN_BLOCK', 'FEATURE_LIMIT'].includes(level)) {
      this.fail('VALIDATION_ERROR', 'Invalid restriction level', 'restrictAccount');
    }
    if (!reason?.trim() || !actorId) {
      this.fail('PLATFORM_REASON_REQUIRED', 'Reason and actor are required', 'restrictAccount');
    }
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await this.append(client, {
        userId,
        eventType: ACCOUNT_RESTRICTION_EVENTS.RESTRICTED,
        actorId,
        result: 'DENIED',
        reason,
        requestId,
        metadata: { level },
      });
      if (level === 'LOGIN_BLOCK') {
        // 100-year sentinel: a durable account-level lock distinct from the
        // 15-minute failed-login lockout. Appeal approval clears it.
        await client.query(
          `UPDATE app_user SET locked_until = now() + interval '100 years' WHERE id = $1`,
          [userId],
        );
        await client.query(
          `UPDATE app_session SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`,
          [userId],
        );
      }
      await client.query('COMMIT');
      return { restricted: true, level };
    } catch (e) {
      try {
        await client.query('ROLLBACK');
      } catch {
        /* defensive */
      }
      throw e;
    } finally {
      client.release();
    }
  }

  /** Merchant submits an appeal against a restriction. */
  async submitAppeal(
    userId: string,
    reason: string,
    requestId: string,
  ): Promise<{ appeal: 'PENDING' }> {
    if (!reason?.trim()) {
      this.fail('VALIDATION_ERROR', 'Appeal reason is required', 'submitAppeal');
    }
    const current = await this.getCurrent(userId, requestId);
    if (!current.restricted) {
      this.fail('OPS_STATE_CONFLICT', 'No active restriction to appeal', 'submitAppeal', 409);
    }
    if (current.appeal.status === 'PENDING') {
      this.fail('OPS_STATE_CONFLICT', 'An appeal is already pending', 'submitAppeal', 409);
    }
    await this.append(this.pool, {
      userId,
      eventType: ACCOUNT_RESTRICTION_EVENTS.APPEAL_SUBMITTED,
      actorId: userId,
      result: 'REQUESTED',
      reason,
      requestId,
    });
    return { appeal: 'PENDING' };
  }

  /** Platform reviews an appeal; reviewer must differ from the imposer. */
  async reviewAppeal(
    userId: string,
    decision: AppealDecision,
    reason: string,
    reviewerId: string,
    requestId: string,
  ): Promise<{ decision: AppealDecision }> {
    if (!['LIFT', 'UPHOLD'].includes(decision)) {
      this.fail('VALIDATION_ERROR', 'Invalid appeal decision', 'reviewAppeal');
    }
    if (!reason?.trim() || !reviewerId) {
      this.fail('PLATFORM_REASON_REQUIRED', 'Reason and reviewer are required', 'reviewAppeal');
    }
    const current = await this.getCurrent(userId, requestId);
    if (current.appeal.status !== 'PENDING') {
      this.fail('OPS_STATE_CONFLICT', 'No pending appeal to review', 'reviewAppeal', 409);
    }
    if (current.imposed_by && current.imposed_by === reviewerId) {
      this.fail('OPS_FORBIDDEN', 'Reviewer must differ from the imposing actor', 'reviewAppeal', 403);
    }
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await this.append(client, {
        userId,
        eventType: decision === 'LIFT' ? ACCOUNT_RESTRICTION_EVENTS.APPEAL_APPROVED : ACCOUNT_RESTRICTION_EVENTS.APPEAL_REJECTED,
        actorId: reviewerId,
        result: decision === 'LIFT' ? 'SUCCESS' : 'DENIED',
        reason,
        requestId,
      });
      if (decision === 'LIFT') {
        await this.append(client, {
          userId,
          eventType: ACCOUNT_RESTRICTION_EVENTS.LIFTED,
          actorId: reviewerId,
          result: 'SUCCESS',
          reason,
          requestId,
        });
        await client.query(
          `UPDATE app_user SET locked_until = NULL, failed_login_attempts = 0 WHERE id = $1`,
          [userId],
        );
      }
      await client.query('COMMIT');
      return { decision };
    } catch (e) {
      try {
        await client.query('ROLLBACK');
      } catch {
        /* defensive */
      }
      throw e;
    } finally {
      client.release();
    }
  }

  /** Derive current restriction + appeal state from the append-only event log. */
  async getCurrent(userId: string, _requestId: string): Promise<AccountRestrictionView> {
    const r = await this.pool.query(
      `SELECT event_type, actor_id, reason, result, metadata, created_at
         FROM auth_security_event WHERE user_id = $1
        ORDER BY created_at ASC, id ASC`,
      [userId],
    );
    const events = r.rows;
    const empty: AccountRestrictionView = {
      user_id: userId,
      restricted: false,
      level: null,
      reason: null,
      imposed_by: null,
      imposed_at: null,
      appeal: { status: 'NONE', reason: null, submitted_at: null, reviewed_by: null },
    };
    let view = empty;
    for (const e of events) {
      const meta = (e.metadata ?? {}) as Record<string, unknown>;
      switch (e.event_type as string) {
        case ACCOUNT_RESTRICTION_EVENTS.RESTRICTED:
          view = {
            ...view,
            restricted: true,
            level: (meta.level as RestrictionLevel) ?? 'FEATURE_LIMIT',
            reason: (e.reason as string) ?? null,
            imposed_by: (e.actor_id as string) ?? null,
            imposed_at: new Date(e.created_at).toISOString(),
            appeal: { status: 'NONE', reason: null, submitted_at: null, reviewed_by: null },
          };
          break;
        case ACCOUNT_RESTRICTION_EVENTS.APPEAL_SUBMITTED:
          view = {
            ...view,
            appeal: {
              status: 'PENDING',
              reason: (e.reason as string) ?? null,
              submitted_at: new Date(e.created_at).toISOString(),
              reviewed_by: null,
            },
          };
          break;
        case ACCOUNT_RESTRICTION_EVENTS.APPEAL_APPROVED:
          view = {
            ...view,
            appeal: { ...view.appeal, status: 'APPROVED', reviewed_by: (e.actor_id as string) ?? null },
          };
          break;
        case ACCOUNT_RESTRICTION_EVENTS.APPEAL_REJECTED:
          view = {
            ...view,
            appeal: { ...view.appeal, status: 'REJECTED', reviewed_by: (e.actor_id as string) ?? null },
          };
          break;
        case ACCOUNT_RESTRICTION_EVENTS.LIFTED:
          view = { ...view, restricted: false, level: null, reason: null, imposed_by: null, imposed_at: null };
          break;
      }
    }
    return view;
  }
}
