import {
  ForbiddenException,
  Inject,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { apiError } from '../common/api-error';
import { AccountSecurityService } from './account-security.service';
import type { HighRiskOperation } from './mfa-policy';

export type StepUpScope = 'MERCHANT' | 'PLATFORM';

export interface StepUpContext {
  readonly scope: StepUpScope;
  readonly userId: string;
  readonly role: string;
  readonly sessionKey: string;
  readonly tenantId?: string;
}

export interface StepUpChallengeResult {
  readonly token: string;
  readonly operation: HighRiskOperation;
  readonly expiresAt: string;
}

interface StepUpTicket {
  readonly hash: string;
  readonly userId: string;
  readonly scope: StepUpScope;
  readonly role: string;
  readonly tenantId?: string;
  readonly sessionKey: string;
  readonly operation: HighRiskOperation;
  readonly expiresAt: number;
  usedAt?: number;
}

const DEFAULT_TTL_MS = 5 * 60 * 1000;
export const STEP_UP_TTL_ENV_KEY = 'GCOS_STEP_UP_TTL_MS';

/**
 * DI override wins; otherwise honour the explicit env value. Positive integer
 * milliseconds only — an absent/invalid value fails closed to the 5-minute
 * default rather than creating a zero/infinite-lived ticket.
 */
export function resolveStepUpTtlMs(
  env: NodeJS.ProcessEnv = process.env,
  injected?: number,
): number {
  if (typeof injected === 'number' && Number.isInteger(injected) && injected > 0) return injected;
  const raw = env[STEP_UP_TTL_ENV_KEY];
  if (typeof raw === 'string' && /^\d+$/.test(raw.trim())) {
    const parsed = Number(raw.trim());
    if (Number.isSafeInteger(parsed) && parsed > 0) return parsed;
  }
  return DEFAULT_TTL_MS;
}

/**
 * Phase 18 P18-A: operation-bound Step-up tickets.
 *
 * A ticket is issued ONLY after a real MFA factor verification. It is a
 * short-lived, single-use token bound to the authenticated user, role, scope,
 * tenant and live session key. Validation is fail-closed and independent of
 * MFA_ENFORCEMENT_MODE: this is NOT commercial MFA enforce, only the explicit
 * high-risk-operation gate authorized for Phase 18.
 *
 * The store is intentionally in-memory. A process restart invalidates every
 * ticket (fail closed); no unauthenticated token can be reconstructed from a
 * database row or a client claim.
 */
@Injectable()
export class StepUpService {
  private readonly tickets = new Map<string, StepUpTicket>();
  private readonly ttlMs: number;
  private readonly now: () => number;

  constructor(
    private readonly security: AccountSecurityService,
    @Optional() @Inject('GCOS_STEP_UP_TTL_MS') ttlMs?: number,
    @Optional() @Inject('GCOS_STEP_UP_NOW') now: () => number = () => Date.now(),
  ) {
    this.ttlMs = resolveStepUpTtlMs(process.env, ttlMs);
    this.now = now;
  }

  async challenge(
    context: StepUpContext,
    operation: HighRiskOperation,
    code: string | undefined,
    requestId?: string,
  ): Promise<StepUpChallengeResult> {
    if (!context.userId || !context.sessionKey) {
      throw new UnauthorizedException(
        JSON.stringify(
          apiError(
            'MFA_STEP_UP_UNAUTHENTICATED',
            'Step-up requires an authenticated server-resolved session',
            requestId ?? 'step-up',
          ),
        ),
      );
    }
    const ok = await this.security.verifyMfaFactor(
      context.userId,
      code ?? '',
      requestId ?? 'step-up',
    );
    if (!ok) {
      throw new ForbiddenException(
        JSON.stringify(
          apiError('MFA_STEP_UP_FAILED', 'MFA step-up verification failed', requestId ?? 'step-up'),
        ),
      );
    }
    const token = randomBytes(32).toString('base64url');
    const hash = this.digest(token);
    const current = this.now();
    for (const [oldHash, old] of this.tickets) {
      if (old.usedAt !== undefined || old.expiresAt <= current) this.tickets.delete(oldHash);
    }
    const expiresAt = current + this.ttlMs;
    this.tickets.delete(hash);
    this.tickets.set(hash, {
      hash,
      userId: context.userId,
      scope: context.scope,
      role: context.role,
      tenantId: context.tenantId,
      sessionKey: context.sessionKey,
      operation,
      expiresAt,
    });
    return { token, operation, expiresAt: new Date(expiresAt).toISOString() };
  }

  consume(
    token: string | undefined,
    context: StepUpContext,
    operation: HighRiskOperation,
    requestId?: string,
  ): { operation: HighRiskOperation; consumedAt: string } {
    if (!token) {
      throw new ForbiddenException(
        JSON.stringify(
          apiError(
            'MFA_STEP_UP_REQUIRED',
            `MFA step-up ticket required for ${operation}`,
            requestId ?? 'step-up',
          ),
        ),
      );
    }
    const ticket = this.tickets.get(this.digest(token));
    if (!ticket) {
      throw new ForbiddenException(
        JSON.stringify(
          apiError('MFA_STEP_UP_INVALID', 'MFA step-up ticket is invalid', requestId ?? 'step-up'),
        ),
      );
    }
    if (ticket.usedAt !== undefined) {
      throw new ForbiddenException(
        JSON.stringify(
          apiError(
            'MFA_STEP_UP_REPLAY',
            'MFA step-up ticket has already been used',
            requestId ?? 'step-up',
          ),
        ),
      );
    }
    if (ticket.expiresAt <= this.now()) {
      this.tickets.delete(ticket.hash);
      throw new ForbiddenException(
        JSON.stringify(
          apiError('MFA_STEP_UP_EXPIRED', 'MFA step-up ticket has expired', requestId ?? 'step-up'),
        ),
      );
    }
    if (
      ticket.operation !== operation ||
      ticket.userId !== context.userId ||
      ticket.scope !== context.scope ||
      ticket.role !== context.role ||
      ticket.sessionKey !== context.sessionKey ||
      (ticket.tenantId ?? '') !== (context.tenantId ?? '')
    ) {
      throw new ForbiddenException(
        JSON.stringify(
          apiError(
            'MFA_STEP_UP_CONTEXT_MISMATCH',
            'MFA step-up ticket does not match this operation or session',
            requestId ?? 'step-up',
          ),
        ),
      );
    }
    // Keep the consumed ticket so a replay is distinguishable from a forged
    // token. Tickets are pruned on challenge creation and session invalidation.
    ticket.usedAt = this.now();
    return { operation, consumedAt: new Date(ticket.usedAt).toISOString() };
  }

  /** Invalidate outstanding tickets when a session is revoked or replaced. */
  invalidateSession(sessionKey: string): number {
    let removed = 0;
    for (const [hash, ticket] of this.tickets) {
      if (ticket.sessionKey === sessionKey) {
        this.tickets.delete(hash);
        removed += 1;
      }
    }
    return removed;
  }

  pendingCount(): number {
    let pending = 0;
    for (const ticket of this.tickets.values()) if (ticket.usedAt === undefined) pending += 1;
    return pending;
  }

  private digest(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}
