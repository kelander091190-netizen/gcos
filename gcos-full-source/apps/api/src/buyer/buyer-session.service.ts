import { Inject, Injectable } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import { DATABASE_POOL } from '../db/database.module';
import { generateSessionToken, hashToken, normalizeEmail } from '../auth/crypto';
import { BuyerDomainError } from './buyer.errors';
import {
  BUYER_REF_PATTERN,
  BUYER_RISK_ACTIVE,
  BUYER_SESSION_TTL_MS,
  OPAQUE_TOKEN_PATTERN,
} from './buyer.constants';
import { generateBuyerRef, generateBuyerUlid } from './buyer.ulid';
import { BuyerContext, BuyerSessionIssue } from './buyer.types';

type Queryable = Pick<PoolClient, 'query'>;

interface SessionRow {
  id: string;
  buyer_ref: string;
  app_user_id: string | null;
  email: string | null;
  email_verified_at: Date | string | null;
  risk_state: string;
  expires_at: Date | string;
  revoked_at: Date | string | null;
  csrf_hash: string;
}

/** Creates and resolves server-side Buyer Sessions. No token plaintext is persisted. */
@Injectable()
export class BuyerSessionService {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  private assertOpaqueToken(token: unknown): string {
    if (typeof token !== 'string' || !OPAQUE_TOKEN_PATTERN.test(token)) {
      throw new BuyerDomainError('BUYER_SESSION_INVALID', 'Invalid buyer session credential');
    }
    return token;
  }

  private assertBuyerRef(buyerRef: unknown): string {
    if (typeof buyerRef !== 'string' || !BUYER_REF_PATTERN.test(buyerRef)) {
      throw new BuyerDomainError('BUYER_SESSION_INVALID', 'Invalid buyer principal');
    }
    return buyerRef;
  }

  private async audit(
    queryable: Queryable,
    input: {
      actorBuyerRef: string | null;
      actionType: string;
      targetType: string;
      targetId: string;
      result: string;
      reason?: string | null;
    },
  ): Promise<void> {
    await queryable.query(
      `INSERT INTO buyer_audit_log
         (id, actor_buyer_ref, action_type, target_type, target_id, result, reason, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, now())`,
      [
        generateBuyerUlid(),
        input.actorBuyerRef,
        input.actionType,
        input.targetType,
        input.targetId,
        input.result,
        input.reason ?? null,
      ],
    );
  }

  async createSession(input: { email?: string | null } = {}): Promise<BuyerSessionIssue> {
    const token = generateSessionToken();
    const csrfToken = generateSessionToken();
    const sessionId = generateBuyerUlid();
    const buyerRef = generateBuyerRef();
    const tokenHash = hashToken(token);
    const csrfHash = hashToken(csrfToken);
    const expiresAt = new Date(Date.now() + BUYER_SESSION_TTL_MS);
    const email = input.email ? normalizeEmail(input.email) : null;

    await this.pool.query(
      `INSERT INTO buyer_session
         (id, token_hash, csrf_hash, buyer_ref, app_user_id, email, email_verified_at,
          risk_state, expires_at, last_seen_at, revoked_at, created_at, updated_at)
       VALUES ($1, $2, $3, $4, NULL, $5, NULL, $6, $7, now(), NULL, now(), now())`,
      [sessionId, tokenHash, csrfHash, buyerRef, email, BUYER_RISK_ACTIVE, expiresAt],
    );
    await this.audit(this.pool, {
      actorBuyerRef: buyerRef,
      actionType: 'BUYER_SESSION_CREATED',
      targetType: 'buyer_session',
      targetId: sessionId,
      result: 'success',
    });
    return { sessionId, buyerRef, token, csrfToken, expiresAt };
  }

  /**
   * Resolve by exact token digest only. The UPDATE refreshes last_seen_at but
   * deliberately NEVER touches expires_at: D-2 forbids extending absolute expiry.
   */
  async resolveSession(rawToken: unknown): Promise<BuyerContext> {
    const tokenHash = hashToken(this.assertOpaqueToken(rawToken));
    const updated = await this.pool.query(
      `UPDATE buyer_session
          SET last_seen_at = now(), updated_at = now()
        WHERE token_hash = $1
          AND revoked_at IS NULL
          AND expires_at > now()
          AND risk_state = $2
        RETURNING id, buyer_ref, app_user_id, email, email_verified_at,
                  risk_state, expires_at, revoked_at, csrf_hash`,
      [tokenHash, BUYER_RISK_ACTIVE],
    );
    if (updated.rowCount === 1) {
      const row = updated.rows[0] as SessionRow;
      return {
        buyerSessionId: row.id,
        buyerRef: row.buyer_ref,
        appUserId: row.app_user_id,
        emailVerified: row.email_verified_at !== null,
        riskState: row.risk_state,
        csrfHash: row.csrf_hash,
      };
    }

    const lookup = await this.pool.query(
      `SELECT id, buyer_ref, app_user_id, email, email_verified_at,
              risk_state, expires_at, revoked_at, csrf_hash
         FROM buyer_session WHERE token_hash = $1`,
      [tokenHash],
    );
    if (lookup.rowCount === 0) {
      throw new BuyerDomainError('BUYER_SESSION_INVALID', 'Invalid buyer session credential');
    }
    const row = lookup.rows[0] as SessionRow;
    if (row.revoked_at !== null) {
      throw new BuyerDomainError('BUYER_SESSION_REVOKED', 'Buyer session has been revoked');
    }
    if (new Date(row.expires_at).getTime() <= Date.now()) {
      throw new BuyerDomainError('BUYER_SESSION_EXPIRED', 'Buyer session has expired');
    }
    if (row.risk_state !== BUYER_RISK_ACTIVE) {
      throw new BuyerDomainError('BUYER_RISK_BLOCKED', 'Buyer session is risk-blocked');
    }
    // Defensive: an active-looking row that failed the guarded UPDATE must not
    // be accepted. It may have been concurrently revoked after lookup.
    throw new BuyerDomainError('BUYER_SESSION_INVALID', 'Buyer session is no longer active');
  }

  /** Revoke is terminal. The row is preserved for audit; no hard delete exists. */
  async revokeSession(sessionId: string, reason = 'LOGOUT', actorBuyerRef?: string): Promise<void> {
    const result = await this.pool.query(
      `UPDATE buyer_session SET revoked_at = now(), updated_at = now()
        WHERE id = $1 AND revoked_at IS NULL`,
      [sessionId],
    );
    if (result.rowCount === 1) {
      await this.audit(this.pool, {
        actorBuyerRef: actorBuyerRef ?? null,
        actionType: 'BUYER_SESSION_REVOKED',
        targetType: 'buyer_session',
        targetId: sessionId,
        result: 'success',
        reason,
      });
    }
  }

  /**
   * IR-S1-003 / IR-S1-004: the old token is consumed by one guarded UPDATE.
   * Only the winner of that atomic condition may insert a replacement session,
   * and the replacement inherits the original absolute expires_at unchanged.
   */
  async rotateSession(rawToken: unknown): Promise<BuyerSessionIssue> {
    const tokenHash = hashToken(this.assertOpaqueToken(rawToken));
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const consumed = await client.query(
        `UPDATE buyer_session
            SET revoked_at = now(), updated_at = now()
          WHERE token_hash = $1
            AND revoked_at IS NULL
            AND expires_at > now()
            AND risk_state = $2
          RETURNING id, buyer_ref, app_user_id, email, email_verified_at,
                    risk_state, expires_at, csrf_hash`,
        [tokenHash, BUYER_RISK_ACTIVE],
      );
      if (consumed.rowCount !== 1) {
        const lookup = await client.query(
          `SELECT revoked_at, expires_at, risk_state
             FROM buyer_session WHERE token_hash = $1`,
          [tokenHash],
        );
        if (lookup.rowCount === 0) {
          throw new BuyerDomainError('BUYER_SESSION_INVALID', 'Invalid buyer session credential');
        }
        const stale = lookup.rows[0] as Pick<
          SessionRow,
          'revoked_at' | 'expires_at' | 'risk_state'
        >;
        if (stale.revoked_at !== null) {
          throw new BuyerDomainError('BUYER_SESSION_REVOKED', 'Buyer session has been revoked');
        }
        if (new Date(stale.expires_at).getTime() <= Date.now()) {
          throw new BuyerDomainError('BUYER_SESSION_EXPIRED', 'Buyer session has expired');
        }
        if (stale.risk_state !== BUYER_RISK_ACTIVE) {
          throw new BuyerDomainError('BUYER_RISK_BLOCKED', 'Buyer session is risk-blocked');
        }
        throw new BuyerDomainError('BUYER_SESSION_INVALID', 'Buyer session is no longer active');
      }

      const row = consumed.rows[0] as SessionRow;
      const expiresAt = new Date(row.expires_at);
      const token = generateSessionToken();
      const csrfToken = generateSessionToken();
      const sessionId = generateBuyerUlid();
      await client.query(
        `INSERT INTO buyer_session
           (id, token_hash, csrf_hash, buyer_ref, app_user_id, email, email_verified_at,
            risk_state, expires_at, last_seen_at, revoked_at, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now(), NULL, now(), now())`,
        [
          sessionId,
          hashToken(token),
          hashToken(csrfToken),
          row.buyer_ref,
          row.app_user_id,
          row.email,
          row.email_verified_at,
          row.risk_state,
          expiresAt,
        ],
      );
      await this.audit(client, {
        actorBuyerRef: row.buyer_ref,
        actionType: 'BUYER_SESSION_ROTATED',
        targetType: 'buyer_session',
        targetId: sessionId,
        result: 'success',
        reason: row.id,
      });
      await client.query('COMMIT');
      return { sessionId, buyerRef: row.buyer_ref, token, csrfToken, expiresAt };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Bind every active session of a Guest Principal after verified claim.
   * Callers pass a transactional client so binding + claim finalisation are atomic.
   */
  async bindIdentityOnClient(
    client: Queryable,
    buyerRef: string,
    appUserId: string,
    verifiedAt: Date,
  ): Promise<void> {
    this.assertBuyerRef(buyerRef);
    await client.query(
      `UPDATE buyer_session
          SET app_user_id = $2, email_verified_at = $3, updated_at = now()
        WHERE buyer_ref = $1 AND revoked_at IS NULL`,
      [buyerRef, appUserId, verifiedAt],
    );
    await this.audit(client, {
      actorBuyerRef: buyerRef,
      actionType: 'BUYER_IDENTITY_BOUND',
      targetType: 'app_user',
      targetId: appUserId,
      result: 'success',
    });
  }

  async listIdentityLinks(appUserId: string): Promise<
    Array<{
      buyerRef: string;
      appUserId: string;
      verifiedAt: string;
      verificationMethod: string;
    }>
  > {
    if (typeof appUserId !== 'string' || appUserId.length === 0) {
      throw new BuyerDomainError('BUYER_SESSION_INVALID', 'Invalid buyer principal');
    }
    const result = await this.pool.query(
      `SELECT buyer_ref, app_user_id, verified_at, verification_method
         FROM buyer_identity_link WHERE app_user_id = $1 ORDER BY created_at ASC`,
      [appUserId],
    );
    return result.rows.map((row) => ({
      buyerRef: row.buyer_ref as string,
      appUserId: row.app_user_id as string,
      verifiedAt: new Date(row.verified_at as Date | string).toISOString(),
      verificationMethod: row.verification_method as string,
    }));
  }
}
