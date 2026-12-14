import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { Pool } from 'pg';
import { isUlid, newUlid } from '@gcos/shared';
import { DATABASE_POOL, withTenant } from '../db/database.module';
import { apiError, ApiErrorCode } from '../common/api-error';
import {
  hasMerchantPermission,
  isMerchantOwnerRole,
  isMerchantPermission,
  isMerchantRole,
  MerchantPermissionValue,
} from './merchant-permissions';

/** Route metadata consumed by MerchantRoleGuard. */
export const MERCHANT_PERMISSION = 'merchant_permission';
export const MERCHANT_OWNER_ONLY = 'merchant_owner_only';

export const RequireMerchantPermission = (permission: MerchantPermissionValue) =>
  SetMetadata(MERCHANT_PERMISSION, permission);
export const MerchantOwnerOnly = () => SetMetadata(MERCHANT_OWNER_ONLY, true);

const MERCHANT_FORBIDDEN = 'MERCHANT_FORBIDDEN' as unknown as ApiErrorCode;

type AuditResult = 'ALLOWED' | 'DENIED';

/**
 * Phase 13 P0-A: server-side merchant capability gate.
 *
 * Identity and tenant come ONLY from SessionGuard-derived `req.auth`, never
 * from headers/query/body. The live role is re-read from `membership` under
 * the tenant's RLS context via withTenant(); a stale session role claim is
 * never trusted. Missing/unknown/inactive roles fail closed with HTTP 403.
 */
@Injectable()
export class MerchantRoleGuard implements CanActivate {
  constructor(
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    const targets = [context.getHandler(), context.getClass()];

    const required = this.reflector.getAllAndOverride<MerchantPermissionValue>(
      MERCHANT_PERMISSION,
      targets,
    );
    const ownerOnly =
      this.reflector.getAllAndOverride<boolean>(MERCHANT_OWNER_ONLY, targets) === true;
    const action = `${isMerchantPermission(required) ? required : 'INVALID'}${ownerOnly ? ':OWNER' : ''}`;

    // A guard without an explicit capability declaration is a misconfiguration:
    // deny rather than silently widening access.
    if (!isMerchantPermission(required)) {
      await this.deny(req, action, 'UNKNOWN', 'MERCHANT_CAPABILITY_INVALID');
      return false;
    }

    const auth = req.auth;
    if (!auth || !isUlid(auth.tenantId) || !isUlid(auth.userId)) {
      await this.deny(req, action, 'UNKNOWN', 'MERCHANT_TENANT_REQUIRED');
      return false;
    }

    let role: unknown;
    let tenantStatus: unknown;
    try {
      const resolved = await withTenant(
        this.pool,
        { tenantId: auth.tenantId, userId: auth.userId },
        async (client) => {
          const r = await client.query(
            `SELECT m.role, t.status AS tenant_status
               FROM membership m JOIN tenant t ON t.id = m.tenant_id
              WHERE m.tenant_id = $1 AND m.user_id = $2`,
            [auth.tenantId, auth.userId],
          );
          if ((r.rowCount ?? 0) === 0) return null;
          return { role: r.rows[0].role, tenantStatus: r.rows[0].tenant_status };
        },
      );
      role = resolved?.role;
      tenantStatus = resolved?.tenantStatus;
    } catch {
      await this.deny(req, action, 'UNKNOWN', 'MERCHANT_MEMBERSHIP_UNREADABLE');
      return false;
    }

    if (!isMerchantRole(role) || tenantStatus !== 'active') {
      await this.deny(
        req,
        action,
        isMerchantRole(role) ? role : 'UNKNOWN',
        'MERCHANT_ROLE_INVALID',
      );
      return false;
    }
    if (ownerOnly && !isMerchantOwnerRole(role)) {
      await this.deny(req, action, role, 'MERCHANT_OWNER_REQUIRED');
      return false;
    }
    if (!hasMerchantPermission(role, required)) {
      await this.deny(req, action, role, 'MERCHANT_PERMISSION_DENIED');
      return false;
    }

    try {
      await this.writeAudit(req, action, role, 'ALLOWED');
    } catch {
      await this.deny(req, action, role, 'MERCHANT_AUDIT_UNAVAILABLE');
      return false;
    }
    return true;
  }

  /** Append-only audit outside the authorization transaction so denials persist. */
  private async deny(req: Request, action: string, role: string, reason: string): Promise<never> {
    try {
      await this.writeAudit(req, action, role, 'DENIED');
    } catch {
      // Audit unavailability must never turn a denial into an allow.
    }
    throw new ForbiddenException(
      JSON.stringify(
        apiError(
          MERCHANT_FORBIDDEN,
          `Merchant access denied: ${reason}`,
          String(req.requestId ?? 'unknown'),
        ),
      ),
    );
  }

  private async writeAudit(
    req: Request,
    action: string,
    role: string,
    result: AuditResult,
  ): Promise<void> {
    const auth = req.auth;
    if (!auth || !isUlid(auth.tenantId) || !isUlid(auth.userId)) return;
    await withTenant(
      this.pool,
      { tenantId: auth.tenantId, userId: auth.userId },
      async (client) => {
        await client.query(
          `INSERT INTO public.merchant_permission_audit
             (id, tenant_id, actor_id, actor_role, action, result, request_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [
            newUlid(),
            auth.tenantId,
            auth.userId,
            role,
            action,
            result,
            String(req.requestId ?? 'unknown'),
          ],
        );
      },
    );
  }
}
