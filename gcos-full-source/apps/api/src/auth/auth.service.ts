import { Inject, Injectable, ConflictException, UnauthorizedException } from '@nestjs/common';
import { Pool } from 'pg';
import { PoolClient } from 'pg';
import { DATABASE_POOL, withAuthenticatedTenant, withTenant } from '../db/database.module';
import { newUlid } from '@gcos/shared';
import {
  hashPassword,
  verifyPassword,
  generateSessionToken,
  hashToken,
  normalizeEmail,
} from './crypto';
import { apiError } from '../common/api-error';
import { AuthResultView, CurrentUserView } from './auth.dto';

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days absolute lifetime

@Injectable()
export class AuthService {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  /**
   * Register a new merchant: create app_user + tenant + membership (OWNER) +
   * merchant_profile + session in ONE transaction (PRD TEN-001). tenant_id is
   * generated server-side and bound via SET LOCAL before any RLS-scoped INSERT.
   */
  async register(
    emailRaw: string,
    password: string,
    merchantName: string,
  ): Promise<{ view: AuthResultView; token: string }> {
    const email = normalizeEmail(emailRaw);
    const passwordHash = await hashPassword(password);
    const userId = newUlid();
    const tenantId = newUlid();
    const sessionId = newUlid();
    const token = generateSessionToken();
    const tokenHash = hashToken(token);
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

    let view: AuthResultView;
    try {
      view = await withTenant(this.pool, { tenantId, userId }, async (client: PoolClient) => {
        await client.query(`INSERT INTO app_user (id, email, password_hash) VALUES ($1, $2, $3)`, [
          userId,
          email,
          passwordHash,
        ]);
        await client.query(`INSERT INTO tenant (id, owner_user_id, name) VALUES ($1, $2, $3)`, [
          tenantId,
          userId,
          merchantName,
        ]);
        await client.query(
          `INSERT INTO membership (tenant_id, user_id, role) VALUES ($1, $2, 'MERCHANT_OWNER')`,
          [tenantId, userId],
        );
        await client.query(
          `INSERT INTO merchant_profile (tenant_id, display_name, contact_email)
             VALUES ($1, $2, $3)`,
          [tenantId, merchantName, email],
        );
        await client.query(
          `INSERT INTO app_session (id, user_id, tenant_id, token_hash, expires_at)
             VALUES ($1, $2, $3, $4, $5)`,
          [sessionId, userId, tenantId, tokenHash, expiresAt],
        );
        return {
          user_id: userId,
          email,
          tenant_id: tenantId,
          tenant_name: merchantName,
          role: 'MERCHANT_OWNER',
          merchant_name: merchantName,
        };
      });
    } catch (error) {
      // Unique violation on app_user.email => generic conflict. Do not reveal
      // which field collided beyond a stable business message.
      const pgCode = (error as { code?: string }).code;
      if (pgCode === '23505') {
        throw new ConflictException(
          JSON.stringify(
            apiError('AUTH_EMAIL_CONFLICT', 'Registration could not be completed', 'register'),
          ),
        );
      }
      throw error;
    }
    // AUTH-001: consent capture is additive (0030). Written after the atomic
    // registration transaction; best-effort so a database without 0030 keeps
    // registration working. Consent is not a payment/identity capability.
    try {
      await this.pool.query(
        `UPDATE app_user SET consent_tos_version = $1, consent_privacy_version = $2,
                consent_language = $3, consent_at = now() WHERE id = $4`,
        ['tos-v1', 'privacy-v1', 'zh-CN', userId],
      );
    } catch {
      /* 0030 not applied — consent columns unavailable */
    }
    return { view, token };
  }

  /** Verify credentials and issue a new server-side session. */
  async login(
    emailRaw: string,
    password: string,
  ): Promise<{ view: AuthResultView; token: string }> {
    const email = normalizeEmail(emailRaw);
    const result = await this.pool.query(
      `SELECT id, password_hash FROM app_user WHERE email = $1 AND deleted_at IS NULL`,
      [email],
    );
    // Uniform response: never reveal whether the email exists.
    if (result.rowCount === 0) {
      throw new UnauthorizedException(
        JSON.stringify(apiError('AUTH_INVALID_CREDENTIALS', 'Invalid email or password', 'login')),
      );
    }
    const user = result.rows[0];
    // AUTH-007 lockout state is optional (0030 is FILE CREATION ONLY). Read it
    // defensively so databases without 0030 keep the original login behaviour.
    let lockState: { failed_login_attempts: number; locked_until: Date | null } | null = null;
    try {
      const ls = await this.pool.query(
        `SELECT failed_login_attempts, locked_until FROM app_user WHERE id = $1`,
        [user.id],
      );
      lockState = ls.rows[0] ?? null;
    } catch {
      /* 0030 not applied — lockout feature inactive */
    }
    if (lockState?.locked_until && new Date(lockState.locked_until).getTime() > Date.now()) {
      throw new UnauthorizedException(
        JSON.stringify(apiError('AUTH_ACCOUNT_LOCKED', 'Account is temporarily locked', 'login')),
      );
    }
    const valid = await verifyPassword(password, user.password_hash);
    if (!valid) {
      // AUTH-007: best-effort failed-attempt accounting (no-op without 0030).
      if (lockState) {
        const next = lockState.failed_login_attempts + 1;
        const lockUntil = next >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : null;
        await this.pool.query(
          `UPDATE app_user SET failed_login_attempts = $1, locked_until = COALESCE($2, locked_until)
            WHERE id = $3`,
          [next, lockUntil, user.id],
        );
      }
      // Best-effort audit: 0030 is FILE CREATION ONLY; on databases where it is
      // not applied the security-event write must not break the auth main path.
      try {
        await this.pool.query(
          `INSERT INTO auth_security_event
            (id, user_id, event_type, ip_hash, result, reason, request_id)
           VALUES ($1,$2,'LOGIN_FAILED',NULL,'DENIED','INVALID_PASSWORD',$3)`,
          [newUlid(), user.id, 'login'],
        );
      } catch {
        /* audit sink unavailable — main auth path remains intact */
      }
      throw new UnauthorizedException(
        JSON.stringify(apiError('AUTH_INVALID_CREDENTIALS', 'Invalid email or password', 'login')),
      );
    }
    // Successful login resets the failed-attempt counter and lock (best-effort).
    if (lockState) {
      await this.pool.query(
        `UPDATE app_user SET failed_login_attempts = 0, locked_until = NULL WHERE id = $1`,
        [user.id],
      );
    }

    // Bootstrap (no tenant context yet): membership is visible via app.user_id
    // thanks to the membership RLS policy. Step 1 — resolve the tenant id only.
    const membership = await withTenant(
      this.pool,
      { userId: user.id },
      async (client: PoolClient) => {
        const r = await client.query(
          `SELECT tenant_id, role FROM membership
            WHERE user_id = $1 ORDER BY created_at ASC LIMIT 1`,
          [user.id],
        );
        return r.rows[0];
      },
    );
    if (!membership) {
      throw new UnauthorizedException(
        JSON.stringify(apiError('TENANT_ACCESS_DENIED', 'No active merchant membership', 'login')),
      );
    }

    // Step 2 — with the server-resolved tenant id bound, read tenant + profile
    // (both under RLS) and confirm the tenant is still active.
    const resolved = await withTenant(
      this.pool,
      { tenantId: membership.tenant_id, userId: user.id },
      async (client: PoolClient) => {
        const t = await client.query(
          `SELECT name FROM tenant WHERE id = $1 AND status = 'active' AND deleted_at IS NULL`,
          [membership.tenant_id],
        );
        if (t.rowCount === 0) return null;
        const p = await client.query(
          `SELECT display_name FROM merchant_profile WHERE tenant_id = $1`,
          [membership.tenant_id],
        );
        return {
          tenant_name: t.rows[0].name as string,
          merchant_name: (p.rows[0]?.display_name as string | undefined) ?? t.rows[0].name,
        };
      },
    );
    if (!resolved) {
      throw new UnauthorizedException(
        JSON.stringify(apiError('TENANT_ACCESS_DENIED', 'No active merchant membership', 'login')),
      );
    }

    const token = generateSessionToken();
    const sessionId = newUlid();
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
    await this.pool.query(
      `INSERT INTO app_session (id, user_id, tenant_id, token_hash, expires_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [sessionId, user.id, membership.tenant_id, hashToken(token), expiresAt],
    );

    return {
      token,
      view: {
        user_id: user.id,
        email,
        tenant_id: membership.tenant_id,
        tenant_name: resolved.tenant_name,
        role: membership.role,
        merchant_name: resolved.merchant_name,
      },
    };
  }

  /** Revoke the current session (logout). */
  async logout(sessionId: string): Promise<void> {
    await this.pool.query(`UPDATE app_session SET revoked_at = now() WHERE id = $1`, [sessionId]);
  }

  /** Read current identity + merchant info, scoped by the authenticated context. */
  async me(userId: string, tenantId: string): Promise<CurrentUserView> {
    return withAuthenticatedTenant(this.pool, { tenantId, userId }, async (client: PoolClient) => {
      const r = await client.query(
        `SELECT u.id AS user_id, u.email, t.id AS tenant_id, t.name AS tenant_name,
                m.role, p.display_name AS merchant_name
           FROM app_user u
           JOIN tenant t ON t.id = $2
           JOIN membership m ON m.tenant_id = t.id AND m.user_id = u.id
           LEFT JOIN merchant_profile p ON p.tenant_id = t.id
          WHERE u.id = $1`,
        [userId, tenantId],
      );
      if (r.rowCount === 0) {
        throw new UnauthorizedException(
          JSON.stringify(apiError('TENANT_ACCESS_DENIED', 'No active membership', 'me')),
        );
      }
      return r.rows[0] as CurrentUserView;
    });
  }
}
