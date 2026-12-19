import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
  ForbiddenException,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request, Response } from 'express';
import { Pool } from 'pg';
import { DATABASE_POOL } from '../db/database.module';
import { hashToken } from '../auth/crypto';
import { apiError } from '../common/api-error';
import { sessionCookieSecurity } from '../common/deployment-environment';

/** Separate cookie domain — a merchant gcos_session can never authenticate here. */
export const PLATFORM_SESSION_COOKIE = 'gcos_platform_session';

/** Route metadata: required permission bit, e.g. 'platform:merchant:suspend'. */
export const PLATFORM_PERMISSION = 'platform_permission';
export const RequirePlatform = (permission: string) =>
  SetMetadata(PLATFORM_PERMISSION, permission);

export interface PlatformAuth {
  userId: string;
  role: string;
  email: string;
  displayName: string;
  permissions: string[];
  sessionId: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      platform?: PlatformAuth;
    }
  }
}

/**
 * Server-side platform authorization. Identity is resolved ONLY from the
 * dedicated httpOnly platform cookie; no client-supplied role/tenant_id is
 * trusted. The SECURITY DEFINER function re-validates the live session and
 * returns the permission set bound to the DB role — never from a claim.
 */
@Injectable()
export class PlatformGuard implements CanActivate {
  constructor(
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    private readonly reflector: Reflector,
  ) {}

  /** IR-006: a dead platform session must not linger in the browser. */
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

    // Resolve via SECURITY DEFINER (no direct table access from gcos_app).
    const r = await this.pool.query(
      `SELECT user_id, role, email, display_name, permissions
         FROM gcos_platform_resolve_session($1)`,
      [hashToken(token)],
    );
    if ((r.rowCount ?? 0) === 0) {
      this.clearSessionCookie(context);
      throw new UnauthorizedException(
        JSON.stringify(
          apiError('PLATFORM_UNAUTHENTICATED', 'Invalid or expired platform session', req.requestId),
        ),
      );
    }
    const row = r.rows[0];
    const permissions = (row.permissions ?? []) as string[];

    // Class-level @RequirePlatform is a real authorization boundary: several
    // controllers declare the base read permission once on the class and only
    // narrow/override it on individual handlers. Reading handler metadata alone
    // silently skipped that boundary for unannotated routes.
    const required = this.reflector.getAllAndOverride<string>(PLATFORM_PERMISSION, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (required && !permissions.includes(required)) {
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
      sessionId: '', // not needed for token-hash-based lifecycle; never exposed
    };
    return true;
  }
}
