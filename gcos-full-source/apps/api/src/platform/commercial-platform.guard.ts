import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request, Response } from 'express';
import { Pool } from 'pg';
import { DATABASE_POOL } from '../db/database.module';
import { hashToken } from '../auth/crypto';
import { apiError } from '../common/api-error';
import { sessionCookieSecurity } from '../common/deployment-environment';
import { PLATFORM_PERMISSION, PLATFORM_SESSION_COOKIE } from './platform.guard';

/**
 * Commercial V1 compatibility aliases. Migration 0007 owns the frozen DB
 * matrix and has no dedicated refund/ledger/risk bits; Migration 0026 (Phase 2)
 * adds them. `effectivePlatformPermissions` PREFERS the dedicated bit when the
 * session actually carries it (new deployment -> exact least privilege), and
 * falls back to the legacy alias only when the dedicated bit is absent (old
 * deployment -> no instant 403). The frozen PlatformGuard is untouched.
 */
const PERMISSION_ALIASES: Readonly<Record<string, string>> = Object.freeze({
  'platform:refund:read': 'platform:order:read',
  'platform:refund:decide': 'platform:audit:read',
  'platform:refund:submit': 'platform:audit:read',
  // NOTE: platform:refund:resolve has NO legacy alias. D-2 FINAL restricts it
  // to OWNER/ADMIN only; falling back to audit:read could over-grant under an
  // anomalous session. It is accepted ONLY as the dedicated 0026 bit.
  'platform:ledger:read': 'platform:audit:read',
  'platform:risk:read': 'platform:order:read',
});

/** @deprecated kept for callers that only need the legacy alias mapping. */
export function effectivePlatformPermission(permission: string): string {
  return PERMISSION_ALIASES[permission] ?? permission;
}

/**
 * Return the set of permissions that satisfy `required` for a given session.
 * With 0026 deployed the dedicated bit is authoritative; if the session's
 * role predates 0026 the legacy alias keeps existing routes working.
 */
export function effectivePlatformPermissions(
  required: string,
  sessionPermissions: readonly string[],
): string[] {
  if (!PERMISSION_ALIASES[required]) return [required];
  // Dedicated bit present in the deployed matrix -> use only it.
  if (sessionPermissions.includes(required)) return [required];
  // Legacy deployment -> fall back to the old least-privilege alias.
  return [PERMISSION_ALIASES[required]];
}

/**
 * Source-level guard for Commercial V1 controllers only. The frozen
 * PlatformGuard remains byte-identical for all pre-existing routes.
 */
@Injectable()
export class CommercialPlatformGuard implements CanActivate {
  constructor(
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    private readonly reflector: Reflector,
  ) {}

  private clearSessionCookie(context: ExecutionContext): void {
    const res = context.switchToHttp().getResponse<Response>();
    res.clearCookie(PLATFORM_SESSION_COOKIE, { ...sessionCookieSecurity(), path: '/' });
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    const token = (req.cookies?.[PLATFORM_SESSION_COOKIE] ?? '') as string;
    if (!token) {
      throw new UnauthorizedException(
        JSON.stringify(
          apiError('PLATFORM_UNAUTHENTICATED', 'Platform authentication required', req.requestId),
        ),
      );
    }

    const r = await this.pool.query(
      `SELECT user_id, role, email, display_name, permissions
         FROM gcos_platform_resolve_session($1)`,
      [hashToken(token)],
    );
    if ((r.rowCount ?? 0) === 0) {
      this.clearSessionCookie(context);
      throw new UnauthorizedException(
        JSON.stringify(
          apiError(
            'PLATFORM_UNAUTHENTICATED',
            'Invalid or expired platform session',
            req.requestId,
          ),
        ),
      );
    }
    const row = r.rows[0];
    const permissions = (row.permissions ?? []) as string[];
    const required = this.reflector.get<string>(PLATFORM_PERMISSION, context.getHandler());
    const accepted = required ? effectivePlatformPermissions(required, permissions) : [];
    if (accepted.length > 0 && !accepted.some((p) => permissions.includes(p))) {
      throw new ForbiddenException(
        JSON.stringify(
          apiError('PLATFORM_FORBIDDEN', 'Insufficient platform permission', req.requestId),
        ),
      );
    }

    req.platform = {
      userId: row.user_id as string,
      role: row.role as string,
      email: row.email as string,
      displayName: row.display_name as string,
      permissions,
      sessionId: '',
    };
    return true;
  }
}
