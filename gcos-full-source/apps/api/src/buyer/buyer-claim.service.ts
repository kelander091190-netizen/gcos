import { Inject, Injectable } from '@nestjs/common';
import { createHash, createHmac, randomInt } from 'node:crypto';
import { Pool, PoolClient } from 'pg';
import { DATABASE_POOL } from '../db/database.module';
import { normalizeEmail } from '../auth/crypto';
import { requireRateLimitKeySecret } from '../common/rate-limit/rate-limit-rule';
import { BuyerDomainError } from './buyer.errors';
import {
  BUYER_CLAIM_CODE_TTL_MS,
  BUYER_CLAIM_IP_LIMIT,
  BUYER_CLAIM_MAX_ATTEMPTS,
  BUYER_CLAIM_ORDER_LIMIT,
  BUYER_CLAIM_TOKEN_TTL_MS,
  BUYER_REF_PATTERN,
} from './buyer.constants';
import { generateBuyerUlid } from './buyer.ulid';
import { BuyerSessionService } from './buyer-session.service';
import { GuestOrderTrustAnchorService } from './guest-order-trust-anchor.service';

export const BUYER_CLAIM_NOTIFIER = Symbol('BUYER_CLAIM_NOTIFIER');

export interface BuyerClaimNotification {
  readonly email: string;
  readonly code: string;
  readonly expiresAt: Date;
}

export interface BuyerClaimNotifier {
  send(input: BuyerClaimNotification): Promise<void>;
}

/** Fail closed: no claim code may be sent until a real notifier is authorised. */
@Injectable()
export class NoopBuyerClaimNotifier implements BuyerClaimNotifier {
  async send(): Promise<void> {
    throw new BuyerDomainError(
      'BUYER_CLAIM_DELIVERY_UNAVAILABLE',
      'Claim code delivery is not configured',
    );
  }
}

type Queryable = Pick<PoolClient, 'query'>;

export interface ClaimRequestResult {
  readonly requestId: string;
  readonly expiresAt: Date;
}

export interface ClaimConfirmResult {
  readonly buyerRef: string;
  readonly appUserId: string;
  readonly verifiedAt: Date;
}

interface ClaimRow {
  id: string;
  token_hash: string;
  code_hash: string;
  attempt_count: number | string;
  expires_at: Date | string;
  code_expires_at: Date | string;
  used_at: Date | string | null;
  revoked_at: Date | string | null;
}

interface LinkRow {
  app_user_id: string;
  verified_at: Date | string;
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && (error as { code?: unknown }).code === '23505'
  );
}

/**
 * One-time Guest Principal claim with the D-2 limits. No plaintext code is
 * stored. IR-S1-002/005 repairs use transaction-scoped advisory coordination
 * and request-bound token digests; no frozen Migration or ACL is modified.
 */
@Injectable()
export class BuyerClaimService {
  constructor(
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    private readonly sessions: BuyerSessionService,
    @Inject(BUYER_CLAIM_NOTIFIER) private readonly notifier: BuyerClaimNotifier,
    private readonly anchors: GuestOrderTrustAnchorService,
  ) {}

  private digest(value: string): string {
    return createHmac('sha256', requireRateLimitKeySecret()).update(value).digest('hex');
  }

  /** Request-bound digest: repeated requests never collide on a deterministic key. */
  private tokenHash(requestId: string): string {
    return this.digest(`claim-token:${requestId}`);
  }

  private codeHash(tokenHash: string, code: string): string {
    return this.digest(`claim-code:${tokenHash}:${code}`);
  }

  /**
   * Transaction-scoped advisory locks. Namespaced hashes avoid colliding with
   * unrelated advisory-lock users; buyer and order locks are always acquired in
   * the same order to prevent deadlock.
   */
  private async acquireClaimLocks(
    client: Queryable,
    buyerRef: string,
    orderNo: string,
  ): Promise<void> {
    const buyerKey = createHash('sha256').update(`buyer-claim:buyer:${buyerRef}`).digest();
    const orderKey = createHash('sha256').update(`buyer-claim:order:${orderNo}`).digest();
    await client.query(`SELECT pg_advisory_xact_lock($1::int4, $2::int4)`, [
      buyerKey.readInt32BE(0),
      buyerKey.readInt32BE(4),
    ]);
    await client.query(`SELECT pg_advisory_xact_lock($1::int4, $2::int4)`, [
      orderKey.readInt32BE(0),
      orderKey.readInt32BE(4),
    ]);
  }

  private assertBuyerRef(value: unknown): string {
    if (typeof value !== 'string' || !BUYER_REF_PATTERN.test(value)) {
      throw new BuyerDomainError('BUYER_SESSION_INVALID', 'Invalid buyer principal');
    }
    return value;
  }

  private assertOrderNo(value: unknown): string {
    if (typeof value !== 'string' || value.trim().length < 1 || value.trim().length > 128) {
      throw new BuyerDomainError('BUYER_CLAIM_INVALID', 'Invalid order reference');
    }
    return value.trim();
  }

  private assertCode(value: unknown): string {
    if (typeof value !== 'string' || !/^[0-9]{6}$/.test(value)) {
      throw new BuyerDomainError('BUYER_CLAIM_INVALID', 'Invalid verification code');
    }
    return value;
  }

  private async audit(
    queryable: Queryable,
    input: {
      actorBuyerRef: string;
      actionType: string;
      targetId: string;
      result: string;
      reason?: string | null;
    },
  ): Promise<void> {
    await queryable.query(
      `INSERT INTO buyer_audit_log
         (id, actor_buyer_ref, action_type, target_type, target_id, result, reason, created_at)
       VALUES ($1, $2, $3, 'order', $4, $5, $6, now())`,
      [
        generateBuyerUlid(),
        input.actorBuyerRef,
        input.actionType,
        input.targetId,
        input.result,
        input.reason ?? null,
      ],
    );
  }

  /** D-2: five per order and twenty per IP in a UTC hour. Only digests are stored. */
  private async consumeRate(
    queryable: Queryable,
    scope: 'order' | 'ip',
    rawKey: string,
    limit: number,
  ): Promise<void> {
    const scopeKey = this.digest(`${scope}:${rawKey}`);
    const result = await queryable.query(
      `INSERT INTO buyer_claim_rate (scope, scope_key, bucket_start, count)
       VALUES ($1, $2, date_trunc('hour', now()), 1)
       ON CONFLICT (scope, scope_key, bucket_start)
       DO UPDATE SET count = buyer_claim_rate.count + 1
       WHERE buyer_claim_rate.count < $3
       RETURNING count`,
      [scope, scopeKey, limit],
    );
    if (result.rowCount !== 1) {
      throw new BuyerDomainError('BUYER_CLAIM_RATE_LIMITED', 'Claim attempt limit reached');
    }
  }

  private async revokeAfterDeliveryFailure(requestId: string, buyerRef: string): Promise<void> {
    await this.pool.query(
      `UPDATE claim_token SET revoked_at = now(), updated_at = now() WHERE id = $1`,
      [requestId],
    );
    await this.audit(this.pool, {
      actorBuyerRef: buyerRef,
      actionType: 'BUYER_CLAIM_DELIVERY_FAILED',
      targetId: requestId,
      result: 'failed',
      reason: 'NOTIFIER_UNAVAILABLE',
    });
  }

  /**
   * Idempotent request path. The token digest is bound to a fresh requestId, so
   * a retry returns the still-valid original request instead of colliding on a
   * deterministic UNIQUE key. No plaintext code is ever returned or replayed.
   */
  async requestClaim(input: {
    buyerRef: string;
    orderNo: string;
    email: string;
    ip: string;
  }): Promise<ClaimRequestResult> {
    const buyerRef = this.assertBuyerRef(input.buyerRef);
    const orderNo = this.assertOrderNo(input.orderNo);
    const email = normalizeEmail(input.email);
    if (typeof input.ip !== 'string' || input.ip.length === 0) {
      throw new BuyerDomainError('BUYER_CLAIM_RATE_LIMITED', 'Client identity unavailable');
    }

    const client = await this.pool.connect();
    let issued: {
      requestId: string;
      expiresAt: Date;
      notify: { email: string; code: string; expiresAt: Date };
    } | null = null;
    try {
      await client.query('BEGIN');
      await this.acquireClaimLocks(client, buyerRef, orderNo);
      // IR-S1-001: the order-to-principal relationship must come from the
      // server-written trust anchor, never from client orderNo + email.
      await this.anchors.assertClaimable(client, { buyerRef, orderNo, email });
      await this.consumeRate(client, 'order', orderNo, BUYER_CLAIM_ORDER_LIMIT);
      await this.consumeRate(client, 'ip', input.ip, BUYER_CLAIM_IP_LIMIT);

      const existing = await client.query(
        `SELECT id, expires_at, code_expires_at, used_at, revoked_at, attempt_count
           FROM claim_token
          WHERE buyer_ref = $1 AND order_no = $2
            AND used_at IS NULL AND revoked_at IS NULL
            AND expires_at > now() AND code_expires_at > now()
          ORDER BY created_at DESC LIMIT 1
          FOR UPDATE`,
        [buyerRef, orderNo],
      );
      if (existing.rowCount === 1) {
        const row = existing.rows[0] as {
          id: string;
          expires_at: Date | string;
          attempt_count: number | string;
        };
        if (Number(row.attempt_count) >= BUYER_CLAIM_MAX_ATTEMPTS) {
          throw new BuyerDomainError('BUYER_CLAIM_RATE_LIMITED', 'Claim attempt limit reached');
        }
        await this.audit(client, {
          actorBuyerRef: buyerRef,
          actionType: 'BUYER_CLAIM_REQUEST_REPLAY',
          targetId: row.id,
          result: 'success',
          reason: 'NO_NEW_CREDENTIAL',
        });
        await client.query('COMMIT');
        return { requestId: row.id, expiresAt: new Date(row.expires_at) };
      }

      const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
      const requestId = generateBuyerUlid();
      const expiresAt = new Date(Date.now() + BUYER_CLAIM_TOKEN_TTL_MS);
      const codeExpiresAt = new Date(Date.now() + BUYER_CLAIM_CODE_TTL_MS);
      const nextTokenHash = this.tokenHash(requestId);
      await client.query(
        `INSERT INTO claim_token
           (id, token_hash, code_hash, buyer_ref, order_no, attempt_count, expires_at,
            code_expires_at, used_at, revoked_at, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, 0, $6, $7, NULL, NULL, now(), now())`,
        [
          requestId,
          nextTokenHash,
          this.codeHash(nextTokenHash, code),
          buyerRef,
          orderNo,
          expiresAt,
          codeExpiresAt,
        ],
      );
      await this.audit(client, {
        actorBuyerRef: buyerRef,
        actionType: 'BUYER_CLAIM_REQUESTED',
        targetId: requestId,
        result: 'success',
      });
      await client.query('COMMIT');
      issued = { requestId, expiresAt, notify: { email, code, expiresAt: codeExpiresAt } };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }

    try {
      await this.notifier.send(issued.notify);
    } catch (error) {
      if (error instanceof BuyerDomainError) throw error;
      await this.revokeAfterDeliveryFailure(issued.requestId, buyerRef);
      throw new BuyerDomainError(
        'BUYER_CLAIM_DELIVERY_UNAVAILABLE',
        'Claim code delivery is not configured',
      );
    }
    return { requestId: issued.requestId, expiresAt: issued.expiresAt };
  }

  async confirmClaim(input: {
    buyerRef: string;
    orderNo: string;
    code: string;
    appUserId: string;
    ip: string;
  }): Promise<ClaimConfirmResult> {
    const buyerRef = this.assertBuyerRef(input.buyerRef);
    const orderNo = this.assertOrderNo(input.orderNo);
    const code = this.assertCode(input.code);
    if (typeof input.appUserId !== 'string' || input.appUserId.length === 0) {
      throw new BuyerDomainError('BUYER_SESSION_INVALID', 'Account identity unavailable');
    }
    if (typeof input.ip !== 'string' || input.ip.length === 0) {
      throw new BuyerDomainError('BUYER_CLAIM_RATE_LIMITED', 'Client identity unavailable');
    }

    const client = await this.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      await this.acquireClaimLocks(client, buyerRef, orderNo);
      // IR-S1-001: confirmation also re-checks the ACTIVE anchor in the same
      // transaction. The email digest was validated at request time; here the
      // claim token is already bound to the same buyer_ref + order_no.
      await this.anchors.assertClaimable(client, { buyerRef, orderNo });
      await this.consumeRate(client, 'order', orderNo, BUYER_CLAIM_ORDER_LIMIT);
      await this.consumeRate(client, 'ip', input.ip, BUYER_CLAIM_IP_LIMIT);

      const link = await client.query(
        `SELECT app_user_id, verified_at FROM buyer_identity_link WHERE buyer_ref = $1`,
        [buyerRef],
      );
      const linkRow = link.rowCount === 1 ? (link.rows[0] as LinkRow) : null;
      if (linkRow && linkRow.app_user_id !== input.appUserId) {
        await this.audit(client, {
          actorBuyerRef: buyerRef,
          actionType: 'BUYER_CLAIM_CONFLICT',
          targetId: orderNo,
          result: 'conflict',
          reason: 'PRINCIPAL_ALREADY_BOUND',
        });
        throw new BuyerDomainError('BUYER_SESSION_INVALID', 'Claim cannot be completed');
      }

      const found = await client.query(
        `SELECT id, token_hash, code_hash, attempt_count, expires_at, code_expires_at,
                used_at, revoked_at
           FROM claim_token
          WHERE buyer_ref = $1 AND order_no = $2
          ORDER BY created_at DESC LIMIT 1
          FOR UPDATE`,
        [buyerRef, orderNo],
      );
      if (found.rowCount === 0) {
        throw new BuyerDomainError('BUYER_CLAIM_INVALID', 'Claim cannot be completed');
      }
      const row = found.rows[0] as ClaimRow;
      const submittedCodeHash = this.codeHash(row.token_hash, code);
      const codeMatches = row.code_hash === submittedCodeHash;

      if (row.used_at !== null || row.revoked_at !== null) {
        if (codeMatches && linkRow && linkRow.app_user_id === input.appUserId) {
          await client.query('COMMIT');
          committed = true;
          return {
            buyerRef,
            appUserId: input.appUserId,
            verifiedAt: new Date(linkRow.verified_at),
          };
        }
        throw new BuyerDomainError('BUYER_CLAIM_INVALID', 'Claim cannot be completed');
      }
      if (Number(row.attempt_count) >= BUYER_CLAIM_MAX_ATTEMPTS) {
        throw new BuyerDomainError('BUYER_CLAIM_INVALID', 'Claim cannot be completed');
      }
      if (new Date(row.expires_at).getTime() <= Date.now()) {
        throw new BuyerDomainError('BUYER_CLAIM_EXPIRED', 'Claim cannot be completed');
      }
      if (new Date(row.code_expires_at).getTime() <= Date.now()) {
        throw new BuyerDomainError('BUYER_CLAIM_EXPIRED', 'Claim cannot be completed');
      }

      await client.query(
        `UPDATE claim_token SET attempt_count = attempt_count + 1, updated_at = now()
          WHERE id = $1`,
        [row.id],
      );
      if (!codeMatches) {
        await this.audit(client, {
          actorBuyerRef: buyerRef,
          actionType: 'BUYER_CLAIM_CODE_FAILED',
          targetId: orderNo,
          result: 'failed',
          reason: 'INVALID_CODE',
        });
        throw new BuyerDomainError('BUYER_CLAIM_INVALID', 'Claim cannot be completed');
      }

      const verifiedAt = new Date();
      if (!linkRow) {
        try {
          const inserted = await client.query(
            `INSERT INTO buyer_identity_link
               (id, app_user_id, buyer_ref, verified_at, verification_method, created_at)
             VALUES ($1, $2, $3, $4, 'EMAIL_CODE', now())
             RETURNING id`,
            [generateBuyerUlid(), input.appUserId, buyerRef, verifiedAt],
          );
          if (inserted.rowCount !== 1) {
            throw new BuyerDomainError('BUYER_SESSION_INVALID', 'Claim cannot be completed');
          }
        } catch (error) {
          if (isUniqueViolation(error)) {
            throw new BuyerDomainError('BUYER_SESSION_INVALID', 'Claim cannot be completed');
          }
          throw error;
        }
      }
      await this.sessions.bindIdentityOnClient(client, buyerRef, input.appUserId, verifiedAt);
      await client.query(
        `UPDATE claim_token SET used_at = now(), updated_at = now() WHERE id = $1`,
        [row.id],
      );
      await this.audit(client, {
        actorBuyerRef: buyerRef,
        actionType: 'BUYER_CLAIM_CONFIRMED',
        targetId: orderNo,
        result: 'success',
      });
      await client.query('COMMIT');
      committed = true;
      return { buyerRef, appUserId: input.appUserId, verifiedAt };
    } catch (error) {
      if (!committed) await client.query('ROLLBACK');
      if (isUniqueViolation(error)) {
        throw new BuyerDomainError('BUYER_SESSION_INVALID', 'Claim cannot be completed');
      }
      throw error;
    } finally {
      client.release();
    }
  }
}
