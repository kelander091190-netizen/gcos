import {
  Injectable,
  Inject,
  BadRequestException,
  UnauthorizedException,
  ForbiddenException,
  ConflictException,
} from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import { DATABASE_POOL } from '../db/database.module';
import { newUlid } from '@gcos/shared';
import { apiError, ApiErrorCode } from '../common/api-error';
import { hashPassword, normalizeEmail } from './crypto';
import {
  generateOneTimeToken,
  hashToken,
  generateTotpSecret,
  verifyTotp,
  generateRecoveryCode,
} from './phase1-crypto';
import { deliverOneTimeToken, type TokenDeliveryResult } from './token-delivery';

const EMAIL_VERIFY_TTL_MS = 30 * 60 * 1000; // 30 min (DEC-001 alignment)
const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;
const TOTP_ENCRYPT_KEY_ENV = 'AUTH_MFA_ENCRYPTION_KEY'; // 32-byte hex, fail-closed
const MFA_ISSUER = 'GCOS';
const MFA_RECOVERY_REQUEST_TTL_MS = 30 * 60 * 1000;

/**
 * Phase-1 AUTH account security service (INTERNAL_SIMULATION delivery).
 *
 * no real email/SMS transport is connected: one-time tokens are returned to the
 * caller through an explicit `delivery` object marked LOCAL_DELIVERED / mock so
 * a future provider can be wired without changing semantics. Nothing here
 * performs real verification of identity; TOTP is a local authenticator app
 * factor (RFC 6238) and recovery codes are single-use digests.
 */
@Injectable()
export class AccountSecurityService {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  private err(code: ApiErrorCode, message: string, op: string, status?: number): never {
    const e = apiError(code, message, op);
    const ex =
      status === 403
        ? new ForbiddenException(e)
        : status === 409
          ? new ConflictException(e)
          : status === 401
            ? new UnauthorizedException(e)
            : new BadRequestException(e);
    throw ex;
  }

  private async audit(
    input: {
      userId?: string | null;
      eventType: string;
      actorId?: string | null;
      tenantId?: string | null;
      ipHash?: string | null;
      result: string;
      reason?: string | null;
      requestId?: string | null;
      metadata?: Record<string, unknown>;
    },
    client?: PoolClient,
  ): Promise<void> {
    await (client ?? this.pool).query(
      `INSERT INTO auth_security_event
        (id, user_id, event_type, actor_id, tenant_id, ip_hash, result, reason, request_id, metadata)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)`,
      [
        newUlid(),
        input.userId ?? null,
        input.eventType,
        input.actorId ?? null,
        input.tenantId ?? null,
        input.ipHash ?? null,
        input.result,
        input.reason ?? null,
        input.requestId ?? null,
        JSON.stringify(input.metadata ?? {}),
      ],
    );
  }

  /**
   * STEP_UP-002: real auth_security_event sink for Step-up ticket issuance and
   * consumption. Events are appended through the same audited INSERT as the
   * other security events (append-only; UPDATE/DELETE blocked by the DB
   * trigger). The `result` is recorded in the dedicated result column and the
   * operation/binding/expiresAt context in metadata. This is NOT a fake sink:
   * it writes the identical table that MFA_VERIFY / MFA_VERIFY_FAILED use.
   */
  async auditStepUpEvent(event: {
    eventType: string;
    result: 'SUCCESS' | 'DENIED';
    userId: string;
    scope: string;
    role: string;
    operation: string;
    requestId?: string;
    tenantId?: string;
    reason?: string;
    binding?: 'BOUND' | 'UNBOUND';
    expiresAt?: string;
  }): Promise<void> {
    await this.audit({
      userId: event.userId || null,
      eventType: event.eventType,
      actorId: event.userId || null,
      tenantId: event.tenantId ?? null,
      result: event.result,
      reason: event.reason ?? event.eventType,
      requestId: event.requestId ?? null,
      metadata: {
        operation: event.operation,
        scope: event.scope,
        role: event.role,
        binding: event.binding ?? 'UNBOUND',
        ...(event.expiresAt ? { expiresAt: event.expiresAt } : {}),
      },
    });
  }

  /** AUTH-002: issue an email verification token (digest only persisted). */
  async issueEmailVerification(
    emailRaw: string,
    requestId: string,
    env: NodeJS.ProcessEnv = process.env,
  ): Promise<{ delivery: TokenDeliveryResult; tokenHash: string }> {
    const email = normalizeEmail(emailRaw);
    const user = await this.pool.query(
      `SELECT id FROM app_user WHERE email = $1 AND deleted_at IS NULL`,
      [email],
    );
    // Anti-enumeration: always generate a token-shaped value; only persist for real users.
    const token = generateOneTimeToken();
    if (user.rowCount === 1) {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        // P0-01 / RISK-10: invalidate any prior outstanding token for this
        // (user, email) so only the newest token is usable.
        await client.query(
          `UPDATE email_verification_token SET used_at = now()
            WHERE user_id = $1 AND email = $2 AND used_at IS NULL`,
          [user.rows[0].id, email],
        );
        await client.query(
          `INSERT INTO email_verification_token (id, user_id, email, token_hash, expires_at)
           VALUES ($1,$2,$3,$4,$5)`,
          [
            newUlid(),
            user.rows[0].id,
            email,
            hashToken(token),
            new Date(Date.now() + EMAIL_VERIFY_TTL_MS),
          ],
        );
        await this.audit(
          {
            userId: user.rows[0].id,
            eventType: 'EMAIL_VERIFICATION_ISSUED',
            result: 'SUCCESS',
            requestId,
            metadata: { purpose: 'email_verification' },
          },
          client,
        );
        await client.query('COMMIT');
      } catch (e) {
        try {
          await client.query('ROLLBACK');
        } catch {
          /* no-op */
        }
        throw e;
      } finally {
        client.release();
      }
    }
    // P0-01: delivery is fail-closed. Never expose a usable token in a
    // production-like environment; no token in logs, audit, or error responses.
    // tokenHash is returned ONLY for internal callers (e.g. MFA recovery binding)
    // and is a SHA-256 digest, never a usable secret.
    return {
      delivery: deliverOneTimeToken(token, 'email_verification', env),
      tokenHash: hashToken(token),
    };
  }

  /** AUTH-002: consume a verification token once; mark email verified. */
  async verifyEmail(token: string, requestId: string): Promise<{ verified: true }> {
    const tokenHash = hashToken(token);
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const found = await client.query(
        `SELECT id, user_id, email, expires_at, used_at FROM email_verification_token WHERE token_hash = $1 FOR UPDATE`,
        [tokenHash],
      );
      if (found.rowCount === 0) {
        await client.query('ROLLBACK');
        this.err('AUTH_TOKEN_INVALID', 'Verification token is invalid', requestId, 400);
      }
      const row = found.rows[0];
      if (row.used_at || new Date(row.expires_at).getTime() <= Date.now()) {
        await client.query('ROLLBACK');
        this.err(
          'AUTH_TOKEN_EXPIRED',
          'Verification token is expired or already used',
          requestId,
          400,
        );
      }
      // RISK-10: purpose + account binding — the email recorded at issuance
      // must still be the account's current email. A stale token after an email
      // change cannot verify a different address.
      const current = await client.query(
        `SELECT email FROM app_user WHERE id = $1 AND deleted_at IS NULL`,
        [row.user_id],
      );
      if (
        current.rowCount !== 1 ||
        normalizeEmail(current.rows[0].email as string) !== normalizeEmail(row.email as string)
      ) {
        await client.query('ROLLBACK');
        this.err(
          'AUTH_TOKEN_EMAIL_MISMATCH',
          'Verification token no longer matches the account email',
          requestId,
          400,
        );
      }
      await client.query(`UPDATE email_verification_token SET used_at = now() WHERE id = $1`, [
        row.id,
      ]);
      await client.query(`UPDATE app_user SET email_verified_at = now() WHERE id = $1`, [
        row.user_id,
      ]);
      await client.query('COMMIT');
      await this.audit({
        userId: row.user_id,
        eventType: 'EMAIL_VERIFIED',
        result: 'SUCCESS',
        requestId,
      });
      return { verified: true };
    } catch (e) {
      if (client.query) {
        try {
          await client.query('ROLLBACK');
        } catch {
          /* no-op */
        }
      }
      throw e;
    } finally {
      client.release();
    }
  }

  /** AUTH-005: issue a password reset token (digest only persisted). */
  async issuePasswordReset(
    emailRaw: string,
    requestId: string,
    env: NodeJS.ProcessEnv = process.env,
  ): Promise<{ delivery: TokenDeliveryResult; tokenHash: string }> {
    const email = normalizeEmail(emailRaw);
    const user = await this.pool.query(
      `SELECT id FROM app_user WHERE email = $1 AND deleted_at IS NULL`,
      [email],
    );
    const token = generateOneTimeToken();
    if (user.rowCount === 1) {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        // P0-01 / RISK-10: invalidate any prior outstanding reset token.
        await client.query(
          `UPDATE password_reset_token SET used_at = now()
            WHERE user_id = $1 AND used_at IS NULL`,
          [user.rows[0].id],
        );
        await client.query(
          `INSERT INTO password_reset_token (id, user_id, token_hash, expires_at)
           VALUES ($1,$2,$3,$4)`,
          [
            newUlid(),
            user.rows[0].id,
            hashToken(token),
            new Date(Date.now() + PASSWORD_RESET_TTL_MS),
          ],
        );
        await this.audit(
          {
            userId: user.rows[0].id,
            eventType: 'PASSWORD_RESET_ISSUED',
            result: 'SUCCESS',
            requestId,
          },
          client,
        );
        await client.query('COMMIT');
      } catch (e) {
        try {
          await client.query('ROLLBACK');
        } catch {
          /* no-op */
        }
        throw e;
      } finally {
        client.release();
      }
    }
    // P0-01: never surface a usable token in a production-like environment.
    return {
      delivery: deliverOneTimeToken(token, 'password_reset', env),
      tokenHash: hashToken(token),
    };
  }

  /** AUTH-005: reset password with a single-use token; revoke all sessions. */
  async resetPassword(
    token: string,
    newPassword: string,
    requestId: string,
  ): Promise<{ reset: true }> {
    const tokenHash = hashToken(token);
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const found = await client.query(
        `SELECT id, user_id, expires_at, used_at FROM password_reset_token WHERE token_hash = $1 FOR UPDATE`,
        [tokenHash],
      );
      if (found.rowCount === 0) {
        await client.query('ROLLBACK');
        this.err('AUTH_TOKEN_INVALID', 'Reset token is invalid', requestId, 400);
      }
      const row = found.rows[0];
      if (row.used_at || new Date(row.expires_at).getTime() <= Date.now()) {
        await client.query('ROLLBACK');
        this.err('AUTH_TOKEN_EXPIRED', 'Reset token is expired or already used', requestId, 400);
      }
      const passwordHash = await hashPassword(newPassword);
      await client.query(`UPDATE app_user SET password_hash = $1 WHERE id = $2`, [
        passwordHash,
        row.user_id,
      ]);
      await client.query(`UPDATE password_reset_token SET used_at = now() WHERE id = $1`, [row.id]);
      await client.query(
        `UPDATE app_session SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`,
        [row.user_id],
      );
      await client.query('COMMIT');
      await this.audit({
        userId: row.user_id,
        eventType: 'PASSWORD_RESET_COMPLETED',
        result: 'SUCCESS',
        requestId,
      });
      return { reset: true };
    } catch (e) {
      try {
        await client.query('ROLLBACK');
      } catch {
        /* no-op */
      }
      throw e;
    } finally {
      client.release();
    }
  }

  private mfaKey(): Buffer {
    const raw = process.env[TOTP_ENCRYPT_KEY_ENV];
    if (typeof raw !== 'string' || !/^[0-9a-fA-F]{64}$/.test(raw)) {
      throw new Error('AUTH_MFA_ENCRYPTION_KEY_REQUIRED');
    }
    return Buffer.from(raw, 'hex');
  }

  /**
   * AUTH-004: begin MFA enrollment. AES-256-GCM encrypts the TOTP secret at
   * rest. Enrollment stays disabled until confirmMfa verifies a real code.
   */
  async beginMfaEnrollment(
    userId: string,
    requestId: string,
  ): Promise<{ secret: string; otpauthUri: string; enrollmentId: string }> {
    const secret = generateTotpSecret();
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.mfaKey(), iv);
    const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    const enrollmentId = newUlid();
    await this.pool.query(
      `INSERT INTO mfa_enrollment (id, user_id, secret_cipher, secret_iv, secret_tag)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (user_id) DO UPDATE SET
         secret_cipher = EXCLUDED.secret_cipher, secret_iv = EXCLUDED.secret_iv,
         secret_tag = EXCLUDED.secret_tag, enabled = false, updated_at = now()`,
      [
        enrollmentId,
        userId,
        ciphertext.toString('base64'),
        iv.toString('base64'),
        tag.toString('base64'),
      ],
    );
    await this.audit({
      userId,
      eventType: 'MFA_ENROLLMENT_STARTED',
      result: 'CHALLENGE',
      requestId,
    });
    return {
      secret,
      otpauthUri: `otpauth://totp/${MFA_ISSUER}:${encodeURIComponent(userId)}?secret=${secret}&issuer=${MFA_ISSUER}`,
      enrollmentId,
    };
  }

  private async readSecret(userId: string): Promise<string | null> {
    const r = await this.pool.query(
      `SELECT secret_cipher, secret_iv, secret_tag FROM mfa_enrollment WHERE user_id = $1`,
      [userId],
    );
    if (r.rowCount === 0) return null;
    const row = r.rows[0];
    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.mfaKey(),
      Buffer.from(row.secret_iv, 'base64'),
    );
    decipher.setAuthTag(Buffer.from(row.secret_tag, 'base64'));
    return Buffer.concat([
      decipher.update(Buffer.from(row.secret_cipher, 'base64')),
      decipher.final(),
    ]).toString('utf8');
  }

  /** AUTH-004: confirm enrollment with a live TOTP code and issue recovery codes. */
  async confirmMfa(
    userId: string,
    code: string,
    requestId: string,
  ): Promise<{ recoveryCodes: string[] }> {
    const secret = await this.readSecret(userId);
    if (!secret || !verifyTotp(secret, code)) {
      await this.audit({ userId, eventType: 'MFA_CONFIRM_FAILED', result: 'DENIED', requestId });
      this.err('MFA_CODE_INVALID', 'Invalid TOTP code', requestId, 401);
    }
    const recoveryCodes = Array.from({ length: 8 }, () => generateRecoveryCode());
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `UPDATE mfa_enrollment SET enabled = true, confirmed_at = now(), updated_at = now() WHERE user_id = $1`,
        [userId],
      );
      await client.query(
        `DELETE FROM mfa_recovery_code WHERE enrollment_id IN (SELECT id FROM mfa_enrollment WHERE user_id = $1)`,
        [userId],
      );
      for (const rc of recoveryCodes) {
        await client.query(
          `INSERT INTO mfa_recovery_code (id, enrollment_id, code_hash) VALUES ($1, (SELECT id FROM mfa_enrollment WHERE user_id = $2), $3)`,
          [newUlid(), userId, hashToken(rc)],
        );
      }
      await client.query('COMMIT');
    } catch (e) {
      try {
        await client.query('ROLLBACK');
      } catch {
        /* no-op */
      }
      throw e;
    } finally {
      client.release();
    }
    // Recovery codes are shown exactly once (never persisted in plaintext).
    await this.audit({ userId, eventType: 'MFA_ENABLED', result: 'SUCCESS', requestId });
    return { recoveryCodes };
  }

  /**
   * Phase 7 Workstream C: unbind (disable) an MFA factor. Requires a live
   * step-up factor (TOTP or unused recovery code) so a stolen session alone
   * cannot disable MFA. Recovery codes are destroyed atomically. Enrollment
   * remains as DISABLED; commercial enforce is NOT toggled here.
   */
  async disableMfa(userId: string, code: string, requestId: string): Promise<{ disabled: true }> {
    const verified = await this.verifyMfaFactor(userId, code, requestId);
    if (!verified) {
      this.err('MFA_STEP_UP_FAILED', 'Valid MFA factor required to unbind', requestId, 401);
    }
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const r = await client.query(
        `UPDATE mfa_enrollment SET enabled=false, confirmed_at=NULL, updated_at=now()
          WHERE user_id=$1 AND enabled=true`,
        [userId],
      );
      if ((r.rowCount ?? 0) === 0) {
        await client.query('ROLLBACK');
        this.err('MFA_NOT_ENABLED', 'No enabled MFA factor to unbind', requestId, 409);
      }
      await client.query(
        `DELETE FROM mfa_recovery_code WHERE enrollment_id IN (SELECT id FROM mfa_enrollment WHERE user_id=$1)`,
        [userId],
      );
      await client.query('COMMIT');
    } catch (e) {
      try {
        await client.query('ROLLBACK');
      } catch {
        /* no-op */
      }
      throw e;
    }
    await this.audit({ userId, eventType: 'MFA_DISABLED', result: 'SUCCESS', requestId });
    return { disabled: true };
  }

  /**
   * Phase 9 B2: request a device-loss recovery. The response shape is identical
   * for unknown users and users without MFA (anti-enumeration). Only a user
   * with an enabled factor creates a request; email possession alone is never
   * sufficient to disable MFA.
   */
  async requestMfaRecovery(
    emailRaw: string,
    requestId: string,
  ): Promise<{
    recoveryRequestId: string;
    status: 'PENDING_MANUAL_REVIEW';
    delivery: TokenDeliveryResult;
  }> {
    const email = normalizeEmail(emailRaw);
    // Phase 14 P1-D: tenant ownership is derived from membership via a narrow
    // DEFINER helper (app_user has no tenant_id column; membership is RLS-gated).
    const user = await this.pool.query(
      `SELECT u.id, public.gcos_user_primary_tenant_id(u.id) AS tenant_id
         FROM app_user u WHERE u.email = $1 AND u.deleted_at IS NULL`,
      [email],
    );
    const delivery = await this.issueEmailVerification(emailRaw, requestId);
    // P0-02: bind the recovery request to the issued token by its DIGEST, not
    // by reading a token from the delivery response. This stays correct even
    // when delivery is SUPPRESSED in a production-like environment.
    const boundTokenHash = delivery.tokenHash;
    // Always return a well-formed id; for non-enrolled/unknown accounts it is
    // intentionally not backed by a row (anti-enumeration).
    const recoveryRequestId = newUlid();
    if (user.rowCount === 1 && (await this.hasEnabledMfa(user.rows[0].id))) {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        await client.query("SELECT set_config('app.tenant_id', $1, true)", [
          user.rows[0].tenant_id,
        ]);
        await client.query(
          `INSERT INTO mfa_recovery_request
            (id, user_id, tenant_id, email_token_hash, status, expires_at)
           VALUES ($1,$2,$3,$4,'PENDING_MANUAL_REVIEW',$5)`,
          [
            recoveryRequestId,
            user.rows[0].id,
            user.rows[0].tenant_id,
            boundTokenHash,
            new Date(Date.now() + MFA_RECOVERY_REQUEST_TTL_MS),
          ],
        );
        await this.audit(
          {
            userId: user.rows[0].id,
            eventType: 'MFA_RECOVERY_REQUESTED',
            result: 'CHALLENGE',
            reason: 'DEVICE_LOSS',
            requestId,
            metadata: { status: 'PENDING_MANUAL_REVIEW' },
          },
          client,
        );
        await client.query('COMMIT');
      } catch (e) {
        try {
          await client.query('ROLLBACK');
        } catch {
          /* no-op */
        }
        throw e;
      } finally {
        client.release();
      }
    }
    return {
      recoveryRequestId,
      status: 'PENDING_MANUAL_REVIEW',
      delivery: delivery.delivery,
    };
  }

  /** Phase 9 B2: platform OWNER/ADMIN review with separation of duties. */
  async reviewMfaRecovery(
    requestId: string,
    decision: 'APPROVE' | 'REJECT',
    reason: string,
    evidenceRef: string | undefined,
    reviewerUserId: string,
    reviewerRole: string,
    auditRequestId: string,
  ): Promise<{ requestId: string; status: 'APPROVED' | 'REJECTED' }> {
    if (decision !== 'APPROVE' && decision !== 'REJECT') {
      this.err(
        'MFA_RECOVERY_DECISION_INVALID',
        'Recovery decision must be APPROVE or REJECT',
        auditRequestId,
        400,
      );
    }
    if (!reason || reason.trim().length < 3) {
      this.err('MFA_RECOVERY_REASON_REQUIRED', 'A review reason is required', auditRequestId, 400);
    }
    // Separation of duties + expiry + audit are now enforced in ONE transaction.
    // An expired request can never be transitioned to APPROVED/REJECTED, and a
    // crash cannot leave a status change without its security event.
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // Platform review is server-side cross-tenant; never derived from request.
      await client.query("SELECT set_config('app.platform_context', '1', true)");
      const target = await client.query(
        `SELECT user_id, status, expires_at FROM public.mfa_recovery_request
          WHERE id=$1 FOR UPDATE`,
        [requestId],
      );
      if (target.rowCount !== 1) {
        this.err(
          'MFA_RECOVERY_REQUEST_NOT_REVIEWABLE',
          'Recovery request is not pending review',
          auditRequestId,
          409,
        );
      }
      const row = target.rows[0] as { user_id: string; status: string; expires_at: string };
      if (row.user_id === reviewerUserId) {
        this.err(
          'MFA_RECOVERY_SELF_APPROVAL',
          'A recovery requester cannot review their own request',
          auditRequestId,
          403,
        );
      }
      if (row.status !== 'PENDING_MANUAL_REVIEW') {
        this.err(
          'MFA_RECOVERY_REQUEST_NOT_REVIEWABLE',
          'Recovery request is not pending review',
          auditRequestId,
          409,
        );
      }
      if (new Date(row.expires_at).getTime() <= Date.now()) {
        this.err(
          'MFA_RECOVERY_REQUEST_EXPIRED',
          'Recovery request has expired',
          auditRequestId,
          409,
        );
      }
      const status = decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
      const r = await client.query(
        `UPDATE mfa_recovery_request
            SET status=$2, reviewer_user_id=$3, reviewer_role=$4,
                review_reason=$5, evidence_ref=$6, reviewed_at=now()
          WHERE id=$1 AND status='PENDING_MANUAL_REVIEW' AND expires_at > now()
          RETURNING user_id`,
        [requestId, status, reviewerUserId, reviewerRole, reason, evidenceRef ?? null],
      );
      if (r.rowCount !== 1) {
        this.err(
          'MFA_RECOVERY_REQUEST_EXPIRED',
          'Recovery request has expired',
          auditRequestId,
          409,
        );
      }
      await this.audit(
        {
          userId: r.rows[0].user_id as string,
          eventType: decision === 'APPROVE' ? 'MFA_RECOVERY_APPROVED' : 'MFA_RECOVERY_REJECTED',
          actorId: reviewerUserId,
          result: decision === 'APPROVE' ? 'SUCCESS' : 'DENIED',
          reason,
          requestId: auditRequestId,
          metadata: { requestId, reviewerRole, evidenceRef: evidenceRef ?? null },
        },
        client,
      );
      await client.query('COMMIT');
      return { requestId, status };
    } catch (e) {
      try {
        await client.query('ROLLBACK');
      } catch {
        /* no-op */
      }
      throw e;
    } finally {
      client.release();
    }
  }

  /**
   * Phase 9 B2: complete an approved recovery with TWO independent factors —
   * the email token issued to the account and a fresh unused recovery code.
   * Reviewers never see either factor. MFA is disabled, all recovery codes are
   * destroyed and all sessions revoked in one transaction.
   */
  async completeMfaRecovery(
    userId: string,
    recoveryRequestId: string,
    emailToken: string,
    recoveryCode: string,
    requestId: string,
  ): Promise<{ recovered: true; mfaDisabled: true }> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const owner = await client.query(
        `SELECT public.gcos_user_primary_tenant_id($1) AS tenant_id`,
        [userId],
      );
      if ((owner.rowCount ?? 0) !== 1) {
        await client.query('ROLLBACK');
        this.err('MFA_RECOVERY_REQUEST_INVALID', 'Recovery request is invalid', requestId, 409);
      }
      await client.query("SELECT set_config('app.tenant_id', $1, true)", [owner.rows[0].tenant_id]);
      const req = await client.query(
        `SELECT id, user_id, status, expires_at, email_token_hash
           FROM mfa_recovery_request WHERE id = $1 FOR UPDATE`,
        [recoveryRequestId],
      );
      if (req.rowCount !== 1) {
        await client.query('ROLLBACK');
        this.err('MFA_RECOVERY_REQUEST_INVALID', 'Recovery request is invalid', requestId, 409);
      }
      const row = req.rows[0] as {
        id: string;
        user_id: string;
        status: string;
        expires_at: string;
        email_token_hash: string;
      };
      if (
        row.user_id !== userId ||
        row.status !== 'APPROVED' ||
        new Date(row.expires_at).getTime() <= Date.now()
      ) {
        await client.query('ROLLBACK');
        this.err(
          'MFA_RECOVERY_NOT_APPROVED',
          'Recovery request is not approved for this user',
          requestId,
          409,
        );
      }
      // P0-02: the submitted email token MUST be the one bound to THIS recovery
      // request. Compare the submitted digest to the request's stored
      // email_token_hash and consume only that exact token, atomically. An
      // arbitrary same-user token can no longer substitute for the bound one.
      const submittedHash = hashToken(emailToken);
      if (submittedHash !== row.email_token_hash) {
        await client.query('ROLLBACK');
        this.err(
          'MFA_RECOVERY_EMAIL_TOKEN_MISMATCH',
          'Recovery email token does not match the approved request',
          requestId,
          401,
        );
      }
      const consumedEmail = await client.query(
        `UPDATE email_verification_token SET used_at = now()
          WHERE token_hash = $1 AND user_id = $2 AND used_at IS NULL AND expires_at > now()
          RETURNING id`,
        [submittedHash, userId],
      );
      if (consumedEmail.rowCount !== 1) {
        await client.query('ROLLBACK');
        this.err(
          'AUTH_TOKEN_INVALID',
          'Recovery email token is invalid or already used',
          requestId,
          401,
        );
      }
      const consumedCode = await client.query(
        `UPDATE mfa_recovery_code SET used_at = now()
          WHERE id IN (
            SELECT id FROM mfa_recovery_code
             WHERE enrollment_id = (SELECT id FROM mfa_enrollment WHERE user_id = $1 AND enabled = true)
               AND code_hash = $2 AND used_at IS NULL LIMIT 1
          )
          RETURNING id`,
        [userId, hashToken(recoveryCode.toUpperCase())],
      );
      if (consumedCode.rowCount !== 1) {
        await client.query('ROLLBACK');
        this.err('MFA_STEP_UP_FAILED', 'Valid unused recovery code required', requestId, 401);
      }
      const disabled = await client.query(
        `UPDATE mfa_enrollment SET enabled=false, confirmed_at=NULL, updated_at=now()
          WHERE user_id=$1 AND enabled=true`,
        [userId],
      );
      if (disabled.rowCount !== 1) {
        await client.query('ROLLBACK');
        this.err('MFA_NOT_ENABLED', 'No enabled MFA factor to recover', requestId, 409);
      }
      await client.query(
        `DELETE FROM mfa_recovery_code WHERE enrollment_id IN (SELECT id FROM mfa_enrollment WHERE user_id=$1)`,
        [userId],
      );
      await client.query(
        `UPDATE app_session SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`,
        [userId],
      );
      await client.query(
        `UPDATE mfa_recovery_request SET status='COMPLETED', completed_at=now() WHERE id=$1`,
        [row.id],
      );
      await this.audit(
        {
          userId,
          eventType: 'MFA_RECOVERY_COMPLETED',
          result: 'SUCCESS',
          reason: 'DEVICE_LOSS_APPROVED',
          requestId,
          metadata: { sessionsRevoked: true, recoveryCodesDestroyed: true },
        },
        client,
      );
      await client.query('COMMIT');
    } catch (e) {
      try {
        await client.query('ROLLBACK');
      } catch {
        /* no-op */
      }
      throw e;
    } finally {
      client.release();
    }
    return { recovered: true, mfaDisabled: true };
  }

  /** Phase 6 D-4: read whether an enabled MFA factor exists. */
  async hasEnabledMfa(userId: string): Promise<boolean> {
    const r = await this.pool.query(`SELECT enabled FROM mfa_enrollment WHERE user_id = $1`, [
      userId,
    ]);
    return (r.rowCount ?? 0) > 0 && Boolean(r.rows[0]?.enabled);
  }

  /** AUTH-004: verify a TOTP or single-use recovery code. */
  async verifyMfaFactor(userId: string, code: string, requestId: string): Promise<boolean> {
    const r = await this.pool.query(
      `SELECT e.id, e.enabled FROM mfa_enrollment e WHERE e.user_id = $1`,
      [userId],
    );
    if (r.rowCount === 0 || !r.rows[0].enabled) {
      await this.audit({
        userId,
        eventType: 'MFA_VERIFY_FAILED',
        result: 'DENIED',
        reason: 'NOT_ENROLLED',
        requestId,
      });
      return false;
    }
    const secret = await this.readSecret(userId);
    if (secret && verifyTotp(secret, code)) {
      await this.audit({ userId, eventType: 'MFA_VERIFY', result: 'SUCCESS', requestId });
      return true;
    }
    const codeHash = hashToken(code.toUpperCase());
    // Phase 9 B1: atomic single-statement consumption. A SELECT-then-UPDATE
    // could let two concurrent requests both observe used_at IS NULL.
    const rc = await this.pool.query(
      `UPDATE mfa_recovery_code SET used_at = now()
        WHERE id IN (
          SELECT id FROM mfa_recovery_code
           WHERE enrollment_id = $1 AND code_hash = $2 AND used_at IS NULL
           LIMIT 1
        )
        RETURNING id`,
      [r.rows[0].id, codeHash],
    );
    if (rc.rowCount === 1) {
      await this.audit({ userId, eventType: 'MFA_RECOVERY_USED', result: 'SUCCESS', requestId });
      return true;
    }
    await this.audit({ userId, eventType: 'MFA_VERIFY_FAILED', result: 'DENIED', requestId });
    return false;
  }

  /**
   * AUTH-007: apply failed-login lockout. Returns true when the account is
   * currently locked. Counters and lock state are server-side only.
   */
  async isLocked(userId: string): Promise<boolean> {
    const r = await this.pool.query(
      `SELECT failed_login_attempts, locked_until FROM app_user WHERE id = $1`,
      [userId],
    );
    if (r.rowCount === 0) return true; // fail closed
    const row = r.rows[0];
    if (row.locked_until && new Date(row.locked_until).getTime() > Date.now()) return true;
    return false;
  }

  async recordFailedLogin(userId: string | null, requestId: string): Promise<void> {
    if (userId) {
      const r = await this.pool.query(`SELECT failed_login_attempts FROM app_user WHERE id = $1`, [
        userId,
      ]);
      if (r.rowCount === 1) {
        const next = (r.rows[0].failed_login_attempts as number) + 1;
        const lock = next >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : null;
        await this.pool.query(
          `UPDATE app_user SET failed_login_attempts = $1, locked_until = COALESCE($2, locked_until) WHERE id = $3`,
          [next, lock, userId],
        );
        if (lock) {
          await this.audit({
            userId,
            eventType: 'ACCOUNT_LOCKED',
            result: 'DENIED',
            reason: 'FAILED_LOGIN_THRESHOLD',
            requestId,
          });
        }
      }
    }
    await this.audit({
      userId,
      eventType: 'LOGIN_FAILED',
      result: 'DENIED',
      requestId,
    });
  }

  async clearFailedLogin(userId: string, requestId: string): Promise<void> {
    await this.pool.query(
      `UPDATE app_user SET failed_login_attempts = 0, locked_until = NULL WHERE id = $1`,
      [userId],
    );
    await this.audit({ userId, eventType: 'LOGIN_SUCCESS', result: 'SUCCESS', requestId });
  }

  /** AUTH-006/AUTH-007: revoke all sessions for a user (forced logout). */
  async revokeAllSessions(userId: string, actorId: string, requestId: string): Promise<number> {
    const r = await this.pool.query(
      `UPDATE app_session SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`,
      [userId],
    );
    await this.audit({
      userId,
      eventType: 'SESSIONS_REVOKED_ALL',
      actorId,
      result: 'SUCCESS',
      requestId,
    });
    return r.rowCount ?? 0;
  }

  /** Consent capture (AUTH-001) written atomically by the register flow caller. */
  static consentValues(tosVersion: string, privacyVersion: string, language: string) {
    return { tosVersion, privacyVersion, language, at: new Date() };
  }
}
