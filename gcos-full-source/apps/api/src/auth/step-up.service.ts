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
import { requiresStepUpBodyBinding } from './high-risk-operation.registry';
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

export type StepUpAuditEventType = 'MFA_STEP_UP_TICKET_ISSUED' | 'MFA_STEP_UP_TICKET_CONSUMED';

/** Real auditable event emitted at both ticket issuance and consumption. */
export interface StepUpAuditEvent {
  readonly eventType: StepUpAuditEventType;
  readonly result: 'SUCCESS' | 'DENIED';
  readonly userId: string;
  readonly scope: StepUpScope;
  readonly role: string;
  readonly operation: HighRiskOperation;
  readonly requestId?: string;
  readonly tenantId?: string;
  readonly reason?: string;
  readonly binding?: 'BOUND' | 'UNBOUND';
  readonly expiresAt?: string;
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
  /** sha256 of the canonical critical request-body params authorized by MFA. */
  readonly boundBodyHash?: string;
  usedAt?: number;
}

/**
 * Control fields that are NOT business parameters: they either carry the
 * ticket itself, a verification factor, or DTO metadata. Excluding them makes
 * the binding stable between the challenge and the operation request.
 */
const STEP_UP_BINDING_IGNORED_KEYS: ReadonlySet<string> = new Set([
  'stepUpToken',
  'mfaCode',
  'code',
  'confirmPassword',
  'requestBody',
  'requestBinding',
]);

/** Deterministic, key-order-independent serialization for body fingerprinting. */
function stableSerialize(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableSerialize).join(',')}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableSerialize(obj[k])}`)
    .join(',')}}`;
}

/**
 * Canonical sha256 fingerprint of the critical request-body parameters.
 * Business fields (decision, amount, tenant, ids, ...) are included; ticket /
 * factor / DTO control fields are excluded so the same logical body hashes
 * identically at challenge time and at consumption time.
 */
export function canonicalStepUpBinding(body: unknown): string {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return createHash('sha256').update('null').digest('hex');
  }
  const sanitized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(body as Record<string, unknown>)) {
    if (!STEP_UP_BINDING_IGNORED_KEYS.has(key)) sanitized[key] = value;
  }
  return createHash('sha256').update(stableSerialize(sanitized)).digest('hex');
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
 * Phase 18 P18-A / STEP_UP-002: operation-bound, body-bound, single-use
 * Step-up tickets.
 *
 * A ticket is issued ONLY after a real MFA factor verification. It is a
 * short-lived, single-use token bound to the authenticated user, role, scope,
 * tenant, live session key, operation and (when supplied) a canonical hash of
 * the critical request-body parameters. Validation is fail-closed and
 * independent of MFA_ENFORCEMENT_MODE: this is NOT commercial MFA enforce.
 * Operations with a real handler (ENFORCED in high-risk-operation.registry)
 * MUST supply a request body at challenge time; an UNBOUND ticket is
 * rejected at consume time too (legacy UNBOUND tickets are no longer accepted
 * for those operations). Only the explicit NO_REAL_HANDLER allowlist may be
 * issued/consumed without a request body.
 *
 * The store is intentionally in-memory. A process restart or a second
 * instance invalidates every ticket (fail closed); no unauthenticated token
 * can be reconstructed from a database row or a client claim. Consumption is
 * claimed by an atomic `Map.delete` and a separate consumed-ledger records
 * single-use for replay detection. Issuance and consumption both emit a real
 * auth_security_event audit row through AccountSecurityService.auditStepUpEvent;
 * a failed SUCCESS audit denies the operation (fail closed). DENIED audits are
 * best-effort and never turn an already-denied operation into an approval.
 */
@Injectable()
export class StepUpService {
  private readonly tickets = new Map<string, StepUpTicket>();
  /** hash -> usedAt. Atomic single-use ledger; never accepts a second claim. */
  private readonly consumed = new Map<string, number>();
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
    requestBody?: unknown,
  ): Promise<StepUpChallengeResult> {
    if (!context.userId || !context.sessionKey) {
      await this.emitAudit({
        eventType: 'MFA_STEP_UP_TICKET_ISSUED',
        result: 'DENIED',
        reason: 'MFA_STEP_UP_UNAUTHENTICATED',
        userId: context.userId ?? '',
        scope: context.scope,
        role: context.role,
        operation,
        requestId,
        tenantId: context.tenantId,
        binding: 'UNBOUND',
      });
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
    // STEP_UP_003: fail before MFA verification for ENFORCED operations that
    // omit the body they intend to authorize. A client cannot obtain a ticket
    // that would later be consumed without a provable body commitment.
    if (requiresStepUpBodyBinding(operation) && requestBody === undefined) {
      await this.emitAudit({
        eventType: 'MFA_STEP_UP_TICKET_ISSUED',
        result: 'DENIED',
        reason: 'MFA_STEP_UP_BINDING_REQUIRED',
        userId: context.userId,
        scope: context.scope,
        role: context.role,
        operation,
        requestId,
        tenantId: context.tenantId,
        binding: 'UNBOUND',
      });
      throw new ForbiddenException(
        JSON.stringify(
          apiError(
            'MFA_STEP_UP_BINDING_REQUIRED',
            `MFA step-up requires the request body for ${operation}`,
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
      // verifyMfaFactor already records MFA_VERIFY / MFA_VERIFY_FAILED. We add
      // an explicit issuance-DENIED event so the ticket lifecycle is auditable.
      await this.emitAudit({
        eventType: 'MFA_STEP_UP_TICKET_ISSUED',
        result: 'DENIED',
        reason: 'MFA_STEP_UP_FAILED',
        userId: context.userId,
        scope: context.scope,
        role: context.role,
        operation,
        requestId,
        tenantId: context.tenantId,
        binding: requestBody === undefined ? 'UNBOUND' : 'BOUND',
      });
      throw new ForbiddenException(
        JSON.stringify(
          apiError('MFA_STEP_UP_FAILED', 'MFA step-up verification failed', requestId ?? 'step-up'),
        ),
      );
    }
    const token = randomBytes(32).toString('base64url');
    const hash = this.digest(token);
    const current = this.now();
    this.prune(current);
    const expiresAt = current + this.ttlMs;
    const boundBodyHash =
      requestBody === undefined ? undefined : canonicalStepUpBinding(requestBody);
    const ticket: StepUpTicket = {
      hash,
      userId: context.userId,
      scope: context.scope,
      role: context.role,
      tenantId: context.tenantId,
      sessionKey: context.sessionKey,
      operation,
      expiresAt,
      boundBodyHash,
    };
    // Audit BEFORE publishing the ticket into the in-memory map: a failed
    // SUCCESS audit must not leave an issuable ticket behind.
    if (
      !(await this.emitAudit({
        eventType: 'MFA_STEP_UP_TICKET_ISSUED',
        result: 'SUCCESS',
        userId: context.userId,
        scope: context.scope,
        role: context.role,
        operation,
        requestId,
        tenantId: context.tenantId,
        binding: boundBodyHash === undefined ? 'UNBOUND' : 'BOUND',
        expiresAt: new Date(expiresAt).toISOString(),
      }))
    ) {
      await this.emitAudit({
        eventType: 'MFA_STEP_UP_TICKET_ISSUED',
        result: 'DENIED',
        reason: 'MFA_STEP_UP_AUDIT_FAILED',
        userId: context.userId,
        scope: context.scope,
        role: context.role,
        operation,
        requestId,
        tenantId: context.tenantId,
        binding: boundBodyHash === undefined ? 'UNBOUND' : 'BOUND',
      });
      throw new ForbiddenException(
        JSON.stringify(
          apiError(
            'MFA_STEP_UP_AUDIT_FAILED',
            'MFA step-up ticket issuance audit write failed',
            requestId ?? 'step-up',
          ),
        ),
      );
    }
    this.tickets.delete(hash);
    this.tickets.set(hash, ticket);
    return { token, operation, expiresAt: new Date(expiresAt).toISOString() };
  }

  async consume(
    token: string | undefined,
    context: StepUpContext,
    operation: HighRiskOperation,
    requestId?: string,
    actualBody?: unknown,
  ): Promise<{ operation: HighRiskOperation; consumedAt: string }> {
    let denialReason: string | undefined;
    try {
      if (!token) {
        denialReason = 'MFA_STEP_UP_REQUIRED';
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
      const hash = this.digest(token);

      // Atomic single-use: the consumed ledger is the replay authority.
      if (this.consumed.has(hash)) {
        denialReason = 'MFA_STEP_UP_REPLAY';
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
      const ticket = this.tickets.get(hash);
      if (!ticket) {
        denialReason = 'MFA_STEP_UP_INVALID';
        throw new ForbiddenException(
          JSON.stringify(
            apiError(
              'MFA_STEP_UP_INVALID',
              'MFA step-up ticket is invalid',
              requestId ?? 'step-up',
            ),
          ),
        );
      }
      if (ticket.expiresAt <= this.now()) {
        this.tickets.delete(hash);
        denialReason = 'MFA_STEP_UP_EXPIRED';
        throw new ForbiddenException(
          JSON.stringify(
            apiError(
              'MFA_STEP_UP_EXPIRED',
              'MFA step-up ticket has expired',
              requestId ?? 'step-up',
            ),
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
        denialReason = 'MFA_STEP_UP_CONTEXT_MISMATCH';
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

      // STEP_UP_003: a ticket that must be bound (ENFORCED real handler) is
      // never allowed to consume without its body commitment. This also
      // rejects pre-fix legacy UNBOUND tickets instead of grandfathering them.
      if (
        requiresStepUpBodyBinding(operation) &&
        (ticket.boundBodyHash === undefined || actualBody === undefined)
      ) {
        denialReason = 'MFA_STEP_UP_BINDING_REQUIRED';
        throw new ForbiddenException(
          JSON.stringify(
            apiError(
              'MFA_STEP_UP_BINDING_REQUIRED',
              `MFA step-up requires the authorized request body for ${operation}`,
              requestId ?? 'step-up',
            ),
          ),
        );
      }
      // Body binding: a ticket issued with a requestBody commitment can only
      // be consumed against the same critical parameters. Changing any body
      // field after MFA approval fails closed here.
      if (
        ticket.boundBodyHash !== undefined &&
        ticket.boundBodyHash !== canonicalStepUpBinding(actualBody)
      ) {
        denialReason = 'MFA_STEP_UP_BINDING_MISMATCH';
        throw new ForbiddenException(
          JSON.stringify({
            error: {
              code: 'MFA_STEP_UP_BINDING_MISMATCH',
              message: 'MFA step-up ticket does not match the authorized request body',
              request_id: requestId ?? 'step-up',
              retryable: false,
            },
          }),
        );
      }

      // ATOMIC CLAIM: Map.delete is the single compare-and-swap point. Only
      // one concurrent consumer can observe `true`; every loser is rejected.
      const claimed = this.tickets.delete(hash);
      if (!claimed) {
        denialReason = 'MFA_STEP_UP_REPLAY';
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
      const usedAt = this.now();
      // Claim first so concurrent callers cannot both emit a SUCCESS audit;
      // the losers fail the atomic delete above. The claimed hash stays in the
      // consumed ledger even if the audit write fails, so a retry cannot turn
      // an audit failure into an unaudited success.
      this.consumed.set(hash, usedAt);
      ticket.usedAt = usedAt;
      if (
        !(await this.emitAudit({
          eventType: 'MFA_STEP_UP_TICKET_CONSUMED',
          result: 'SUCCESS',
          userId: context.userId,
          scope: context.scope,
          role: context.role,
          operation,
          requestId,
          tenantId: context.tenantId,
          binding: ticket.boundBodyHash === undefined ? 'UNBOUND' : 'BOUND',
        }))
      ) {
        denialReason = 'MFA_STEP_UP_AUDIT_FAILED';
        throw new ForbiddenException(
          JSON.stringify(
            apiError(
              'MFA_STEP_UP_AUDIT_FAILED',
              'MFA step-up ticket consumption audit write failed',
              requestId ?? 'step-up',
            ),
          ),
        );
      }
      return { operation, consumedAt: new Date(usedAt).toISOString() };
    } catch (error) {
      if (denialReason) {
        // DENIED audit is best-effort: a broken sink must never turn an
        // already-denied operation into an approval.
        await this.emitAudit({
          eventType: 'MFA_STEP_UP_TICKET_CONSUMED',
          result: 'DENIED',
          reason: denialReason,
          userId: context?.userId ?? '',
          scope: context?.scope ?? 'MERCHANT',
          role: context?.role ?? '',
          operation,
          requestId,
          tenantId: context?.tenantId,
        });
      }
      throw error;
    }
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

  private prune(current: number): void {
    for (const [hash, ticket] of this.tickets) {
      if (ticket.expiresAt <= current) this.tickets.delete(hash);
    }
    // A consumed hash cannot be replayed after the ticket's lifetime; bound
    // the ledger so a long-running process does not grow without limit.
    for (const [hash, usedAt] of this.consumed) {
      if (usedAt + this.ttlMs <= current) this.consumed.delete(hash);
    }
  }

  /**
   * Emit a real auth_security_event row via AccountSecurityService.
   *
   * Returns an explicit boolean: `false` means the audit sink is missing,
   * threw synchronously, or its promise rejected. SUCCESS callers must
   * fail closed; DENIED callers deliberately ignore the boolean so a broken
   * sink can never downgrade an existing denial into an approval.
   */
  private async emitAudit(event: StepUpAuditEvent): Promise<boolean> {
    const sink = (
      this.security as unknown as { auditStepUpEvent?: (e: StepUpAuditEvent) => Promise<void> }
    ).auditStepUpEvent;
    if (typeof sink !== 'function') return false;
    try {
      await sink.call(this.security, event);
      return true;
    } catch {
      return false;
    }
  }

  private digest(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}
