import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { Pool } from 'pg';
import { DATABASE_POOL, withTenant } from '../db/database.module';
import { hashToken } from './crypto';
import { apiError } from '../common/api-error';
import { sessionCookieSecurity } from '../common/deployment-environment';

export const SESSION_COOKIE = 'gcos_session';

export interface AuthContext {
  userId: string;
  tenantId: string;
  role: string;
  sessionId: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

/**
 * Server-side authentication guard. The tenant_id is DERIVED from the session's
 * membership, never read from client header/query/body (PRD TEN-002). RLS is
 * bound with SET LOCAL inside withTenant so the membership re-check runs under
 * the correct tenant context.
 */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  /** IR-006: a dead server-side session must not linger in the browser. */
  private clearSessionCookie(context: ExecutionContext): void {
    const res = context.switchToHttp().getResponse<Response>();
    res.clearCookie(SESSION_COOKIE, { ...sessionCookieSecurity(), path: '/' });
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    const token = (req.cookies?.[SESSION_COOKIE] ?? '') as string;
    if (!token) {
      throw new UnauthorizedException(
        JSON.stringify(apiError('AUTH_UNAUTHENTICATED', 'Authentication required', req.requestId)),
      );
    }

    const tokenHash = hashToken(token);
    // app_session has no RLS; locate it by digest only.
    const sessionLookup = await this.pool.query(
      `SELECT id, user_id, tenant_id, expires_at, revoked_at
         FROM app_session WHERE token_hash = $1`,
      [tokenHash],
    );
    if (sessionLookup.rowCount === 0) {
      this.clearSessionCookie(context);
      throw new UnauthorizedException(
        JSON.stringify(apiError('AUTH_INVALID_CREDENTIALS', 'Invalid session', req.requestId)),
      );
    }
    const row = sessionLookup.rows[0];
    if (row.revoked_at || new Date(row.expires_at).getTime() <= Date.now()) {
      this.clearSessionCookie(context);
      throw new UnauthorizedException(
        JSON.stringify(apiError('AUTH_SESSION_EXPIRED', 'Session expired', req.requestId)),
      );
    }

    // Re-check membership under the tenant's RLS context (defense in depth).
    try {
      const auth = await withTenant(
        this.pool,
        { tenantId: row.tenant_id, userId: row.user_id },
        async (client) => {
          const membership = await client.query(
            `SELECT m.role, t.status AS tenant_status
               FROM membership m JOIN tenant t ON t.id = m.tenant_id
              WHERE m.tenant_id = $1 AND m.user_id = $2`,
            [row.tenant_id, row.user_id],
          );
          if (membership.rowCount === 0) return null;
          // MVP-04.1: a suspended/closed tenant cannot use ANY merchant API
          // (login, goods management, order management). Paid-buyer downloads
          // use a separate credential path and are intentionally NOT blocked.
          if (membership.rows[0].tenant_status !== 'active') {
            throw new UnauthorizedException(
              JSON.stringify(
                apiError('MERCHANT_SUSPENDED', 'Merchant account is not active', req.requestId),
              ),
            );
          }
          return {
            userId: row.user_id as string,
            tenantId: row.tenant_id as string,
            role: membership.rows[0].role as string,
            sessionId: row.id as string,
          };
        },
      );
      if (!auth) {
        throw new UnauthorizedException(
          JSON.stringify(apiError('TENANT_ACCESS_DENIED', 'No active membership', req.requestId)),
        );
      }
      req.auth = auth;
      return true;
    } catch (error) {
      if (error instanceof UnauthorizedException) throw error;
      throw error;
    }
  }
}
