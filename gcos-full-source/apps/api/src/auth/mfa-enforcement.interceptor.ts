import {
  CallHandler,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  NestInterceptor,
  Optional,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable } from 'rxjs';
import { Request } from 'express';
import { MfaPolicyService, type HighRiskOperation, type MfaScope } from './mfa-policy';
import { readMfaEnforcementMode, type MfaEnforcementMode } from './mfa-enforcement-mode';
import { hashToken } from './crypto';
import { PLATFORM_SESSION_COOKIE } from '../platform/platform.guard';
import { StepUpService, type StepUpContext, type StepUpTarget } from './step-up.service';
import { apiError } from '../common/api-error';

export const MFA_STEP_UP = 'phase6_mfa_step_up';
export const RequireMfaStepUp = (operation: HighRiskOperation) =>
  SetMetadata(MFA_STEP_UP, operation);

/** Phase 18 P18-A: fail-closed, operation-bound step-up ticket gate. */
export const HIGH_RISK_STEP_UP = 'phase18_high_risk_step_up';
export const RequireHighRiskStepUp = (operation: HighRiskOperation) =>
  SetMetadata(HIGH_RISK_STEP_UP, operation);

/**
 * AUDIT-5.1: build the server-authoritative operation target for a live HTTP
 * request. Called by the consuming interceptor from the real ExecutionContext
 * so the target cannot be forged by the client. Route is the Express route
 * template (stable across requests); handler is ClassName.methodName so two
 * handlers sharing one operation never share a ticket.
 */
export function serverStepUpTarget(
  operation: HighRiskOperation,
  req: {
    method?: string;
    route?: { path?: string };
    baseUrl?: string;
    originalUrl?: string;
    path?: string;
    params?: Record<string, string>;
    query?: Record<string, unknown>;
  },
  handlerIdentity: string,
): StepUpTarget {
  const routePath =
    req.route?.path ??
    (typeof req.originalUrl === 'string' ? req.originalUrl.split('?')[0] : req.path ?? '');
  const fullRoute = `${req.baseUrl ?? ''}${routePath === '/' && req.baseUrl ? '' : routePath}`;
  const query: Record<string, string | string[]> = {};
  for (const [k, v] of Object.entries(req.query ?? {})) {
    if (typeof v === 'string') query[k] = v;
    else if (Array.isArray(v)) query[k] = v.filter((x): x is string => typeof x === 'string');
    else if (v !== undefined && v !== null) query[k] = String(v);
  }
  const params = req.params ?? {};
  const resourceId =
    params.id ?? params.orderNo ?? params.refundId ?? params.requestId ?? params.cartId ?? undefined;
  return {
    operation,
    handler: handlerIdentity,
    method: (req.method ?? 'GET').toUpperCase(),
    route: fullRoute,
    path: params as Record<string, string>,
    query,
    ...(resourceId ? { resourceId: String(resourceId) } : {}),
  };
}

/**
 * Handlers that MUST stay reachable for a forced role that has not enrolled
 * yet. Without this allowlist a non-enrolled OWNER could never reach the
 * enrollment endpoints (permanent lockout), nor log out or inspect identity.
 * Recovery/verification endpoints are included so recovery never depends on a
 * factor the account does not yet have.
 */
const MFA_SAFE_HANDLERS = new Set([
  // enrollment + confirmation (merchant and platform)
  'beginMfa',
  'confirmMfa',
  'beginPlatformMfa',
  'confirmPlatformMfa',
  // session lifecycle / identity introspection
  'login',
  'logout',
  'me',
  // account recovery paths (no factor required by design)
  'requestEmailVerification',
  'confirmEmailVerification',
  'requestPasswordReset',
  'confirmPasswordReset',
  'revokeAll',
  // Phase 7: unbinding is self-guarded by a live step-up factor inside the
  // service; it must stay reachable so a device-loss recovery can proceed.
  'unbindMfa',
]);

export interface MfaEnforcementAuditEvent {
  readonly scope: MfaScope;
  readonly userId: string;
  readonly role: string;
  readonly decision: 'DENIED' | 'SHADOW_DENIED' | 'STEP_UP_DENIED' | 'STEP_UP_SHADOW_DENIED';
  readonly operation?: HighRiskOperation;
  readonly requestId?: string;
}

export interface MfaEnforcementInterceptorOptions {
  readonly mode?: MfaEnforcementMode;
  readonly onAuditEvent?: (event: MfaEnforcementAuditEvent) => void;
}

/**
 * Global Phase 6 D-4 enforcement. Interceptors run after SessionGuard /
 * PlatformGuard, so the server-resolved auth context is already present. No
 * frozen guard file is modified. Buyer/guest routes never set req.auth or
 * req.platform and are therefore outside this gate (their own guards apply).
 */
@Injectable()
export class MfaEnforcementInterceptor implements NestInterceptor {
  private readonly mode: MfaEnforcementMode;
  private readonly onAuditEvent?: (event: MfaEnforcementAuditEvent) => void;

  constructor(
    // Explicit tokens: identical to the implicit type tokens tsc emits, but also
    // resolvable when constructor metadata is absent (esbuild/SWC test runs).
    // Without them the interceptor reads this.reflector of undefined and every
    // request under it dies with a 500.
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(MfaPolicyService) private readonly policy: MfaPolicyService,
    @Optional() options?: MfaEnforcementInterceptorOptions,
    @Optional() @Inject(StepUpService) private readonly stepUp?: StepUpService,
  ) {
    this.mode = options?.mode ?? readMfaEnforcementMode();
    this.onAuditEvent = options?.onAuditEvent;
  }

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    const req = context.switchToHttp().getRequest<Request>();
    const handler = context.getHandler().name;

    let scope: MfaScope | null = null;
    let userId: string | undefined;
    let role: string | undefined;
    if (req.auth) {
      scope = 'MERCHANT';
      userId = req.auth.userId;
      role = req.auth.role;
    } else if (req.platform) {
      scope = 'PLATFORM';
      userId = req.platform.userId;
      role = req.platform.role;
    }

    // Phase 18 P18-A: high-risk step-up tickets. This gate is intentionally
    // independent of MFA_ENFORCEMENT_MODE (off/shadow/enforce): fail closed for
    // every decorated handler. It is NOT commercial MFA enforce.
    const highRisk = this.reflector.get<HighRiskOperation>(HIGH_RISK_STEP_UP, context.getHandler());
    if (highRisk) {
      if (!userId || !role || !scope) {
        throw new ForbiddenException(
          JSON.stringify(
            apiError(
              'MFA_STEP_UP_UNAUTHENTICATED',
              'High-risk operation requires a server-resolved authenticated session',
              req.requestId,
            ),
          ),
        );
      }
      if (!this.stepUp) {
        throw new ForbiddenException(
          JSON.stringify(
            apiError(
              'MFA_STEP_UP_UNAVAILABLE',
              'Step-up verification service is unavailable',
              req.requestId,
            ),
          ),
        );
      }
      const sessionKey =
        scope === 'MERCHANT'
          ? req.auth!.sessionId
          : hashToken((req.cookies?.[PLATFORM_SESSION_COOKIE] ?? '') as string);
      const stepUpContext: StepUpContext = {
        scope,
        userId,
        role,
        sessionKey,
        ...(req.auth ? { tenantId: req.auth.tenantId } : {}),
      };
      const headerTicket = req.headers['x-step-up-token'];
      const bodyTicket = (req.body as { stepUpToken?: unknown } | undefined)?.stepUpToken;
      const ticket =
        typeof headerTicket === 'string'
          ? headerTicket
          : typeof bodyTicket === 'string'
            ? bodyTicket
            : undefined;
      // AUDIT-5.1: build the authoritative target from the live request and
      // handler identity (server-side only). This binds method/route/handler/
      // path/query/resource so a ticket cannot be replayed against a different
      // operation target. STEP_UP-003 body binding still applies. `consume` is
      // awaited so a failed SUCCESS audit denies the HTTP request itself.
      const handlerIdentity = `${context.getClass().name}.${context.getHandler().name}`;
      const target = serverStepUpTarget(highRisk, req as never, handlerIdentity);
      await this.stepUp.consume(ticket, stepUpContext, highRisk, req.requestId, req.body, target);
    }

    // Legacy Phase 6/17 gates remain mode-dependent. The Phase 18 high-risk
    // ticket gate above is deliberately evaluated first and remains active.
    if (this.mode === 'off') return next.handle();

    // Step-up: only applies when an authenticated principal reaches a handler
    // explicitly decorated with @RequireMfaStepUp.
    const stepUp = this.reflector.get<HighRiskOperation>(MFA_STEP_UP, context.getHandler());
    if (stepUp && userId && role && scope) {
      const headerCode = req.headers['x-mfa-code'];
      const bodyCode = (req.body as { mfaCode?: unknown } | undefined)?.mfaCode;
      const code =
        typeof headerCode === 'string'
          ? headerCode
          : typeof bodyCode === 'string'
            ? bodyCode
            : undefined;
      try {
        await this.policy.assertStepUp(userId, code, stepUp, req.requestId);
      } catch (error) {
        if (this.mode === 'enforce') throw error;
        this.emit({
          scope,
          userId,
          role,
          decision: 'STEP_UP_SHADOW_DENIED',
          operation: stepUp,
          requestId: req.requestId,
        });
      }
    }

    // Enrollment: forced roles must have an enabled factor. Safe handlers are
    // always reachable to avoid permanent lockout.
    if (scope && userId && role && !MFA_SAFE_HANDLERS.has(handler)) {
      try {
        await this.policy.assertEnrollment(scope, role, userId, req.requestId);
      } catch (error) {
        if (this.mode === 'enforce') throw error;
        this.emit({
          scope,
          userId,
          role,
          decision: 'SHADOW_DENIED',
          requestId: req.requestId,
        });
      }
    }

    return next.handle();
  }

  private emit(event: MfaEnforcementAuditEvent): void {
    this.onAuditEvent?.(event);
  }
}
