import { Inject, Injectable, UnauthorizedException, BadRequestException } from '@nestjs/common';
import { Pool } from 'pg';
import { DATABASE_POOL } from '../db/database.module';
import { newUlid } from '@gcos/shared';
import { verifyPassword, generateSessionToken, hashToken, normalizeEmail } from '../auth/crypto';
import { apiError } from '../common/api-error';

const PLATFORM_SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12h — shorter than merchant sessions

export interface PlatformIdentity {
  user_id: string;
  email: string;
  role: string;
  display_name: string;
  permissions: string[];
}

export interface PlatformLoginResult {
  view: PlatformIdentity;
  token: string;
}

/**
 * Platform operations. Every cross-tenant read/write goes through a
 * SECURITY DEFINER function that re-validates the caller from token_hash —
 * this service never touches the platform base tables directly.
 */
@Injectable()
export class PlatformService {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  /** Verify password against app_user, then require an ACTIVE platform role. */
  async login(emailRaw: string, password: string): Promise<PlatformLoginResult> {
    const email = normalizeEmail(emailRaw);
    const user = await this.pool.query(
      `SELECT id, password_hash FROM app_user WHERE email = $1 AND deleted_at IS NULL`,
      [email],
    );
    // Uniform failure — do not reveal whether the email exists or is a merchant.
    const invalid = () =>
      new UnauthorizedException(
        JSON.stringify(
          apiError('PLATFORM_UNAUTHENTICATED', 'Invalid platform credentials', 'login'),
        ),
      );
    if ((user.rowCount ?? 0) === 0) throw invalid();
    const ok = await verifyPassword(password, user.rows[0].password_hash as string);
    if (!ok) throw invalid();

    const role = await this.pool.query(
      `SELECT role, display_name, permissions FROM gcos_platform_role_for_user($1)`,
      [user.rows[0].id],
    );
    if ((role.rowCount ?? 0) === 0) throw invalid(); // valid merchant, but NOT platform staff

    const token = generateSessionToken();
    const sessionId = newUlid();
    const expiresAt = new Date(Date.now() + PLATFORM_SESSION_TTL_MS);
    await this.pool.query(`SELECT gcos_platform_create_session($1, $2, $3, $4)`, [
      sessionId,
      user.rows[0].id,
      hashToken(token),
      expiresAt,
    ]);

    return {
      token,
      view: {
        user_id: user.rows[0].id as string,
        email,
        role: role.rows[0].role as string,
        display_name: role.rows[0].display_name as string,
        permissions: role.rows[0].permissions as string[],
      },
    };
  }

  async logout(tokenHash: string): Promise<void> {
    await this.pool.query(`SELECT gcos_platform_revoke_session($1)`, [tokenHash]);
  }

  /**
   * Step-up authorization for sensitive platform operations. The raw password
   * is never logged or persisted; it is verified against the same app_user
   * password hash used by platform login, then discarded.
   */
  async verifyStepUp(userId: string, passwordRaw: string): Promise<void> {
    const invalid = () =>
      new UnauthorizedException(
        JSON.stringify(
          apiError('PLATFORM_STEP_UP_FAILED', 'Step-up authorization failed', 'confirmPassword'),
        ),
      );
    if (!userId || typeof passwordRaw !== 'string' || passwordRaw.length === 0) throw invalid();
    const r = await this.pool.query(
      `SELECT password_hash FROM app_user WHERE id=$1 AND deleted_at IS NULL`,
      [userId],
    );
    if ((r.rowCount ?? 0) === 0) throw invalid();
    if (!(await verifyPassword(passwordRaw, r.rows[0].password_hash as string))) throw invalid();
  }

  private async call(tokenHash: string, fn: string, ...args: unknown[]): Promise<unknown> {
    const placeholders = args.map((_, i) => `$${i + 2}`).join(', ');
    const params = [tokenHash, ...args];
    const r = await this.pool.query(
      `SELECT ${fn}($1${placeholders ? ', ' + placeholders : ''}) AS data`,
      params,
    );
    return r.rows[0]?.data ?? null;
  }

  dashboard(tokenHash: string): Promise<unknown> {
    return this.call(tokenHash, 'gcos_platform_dashboard');
  }

  merchants(tokenHash: string, search: string): Promise<unknown> {
    return this.call(tokenHash, 'gcos_platform_merchants', search ?? '');
  }

  merchantDetail(tokenHash: string, tenantId: string): Promise<unknown> {
    return this.call(tokenHash, 'gcos_platform_merchant_detail', tenantId);
  }

  stores(tokenHash: string): Promise<unknown> {
    return this.call(tokenHash, 'gcos_platform_stores');
  }

  products(tokenHash: string): Promise<unknown> {
    return this.call(tokenHash, 'gcos_platform_products');
  }

  orders(tokenHash: string, status: string): Promise<unknown> {
    return this.call(tokenHash, 'gcos_platform_orders', status ?? '');
  }

  audit(tokenHash: string, limit: number): Promise<unknown> {
    return this.call(tokenHash, 'gcos_platform_audit_list', limit ?? 100);
  }

  async setTenantStatus(
    tokenHash: string,
    tenantId: string,
    newStatus: string,
    reason: string,
  ): Promise<unknown> {
    if (typeof reason !== 'string' || reason.trim().length < 3) {
      throw new BadRequestException(
        JSON.stringify(
          apiError(
            'PLATFORM_REASON_REQUIRED',
            'A reason of at least 3 characters is required',
            'reason',
          ),
        ),
      );
    }
    return this.call(tokenHash, 'gcos_platform_set_tenant_status', tenantId, newStatus, reason);
  }

  /** Exposed for controllers/guards that need the token hash of the request cookie. */
  static tokenHashFromCookie(cookie: string): string {
    return hashToken(cookie);
  }
}
