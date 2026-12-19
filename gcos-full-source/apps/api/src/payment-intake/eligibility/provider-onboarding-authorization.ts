/**
 * PAY-013 provider go-live authorization boundary — expressed INSIDE the
 * existing MOCK_ONLY/SANDBOX capability model.
 *
 * STATUS CHANGE: this module turns PAY-013 from a pure "BLOCKED_AUTH stub that
 * always denies" into an internally verifiable authorization policy:
 *   - the authorization state is explicit, queryable and auditable;
 *   - an INTERNAL_SANDBOX authorization can be granted for the MOCK_ONLY
 *     provider (INTERNAL_SIMULATION only) — this is a REAL, testable capability,
 *     not a fake always-deny shell;
 *   - every real provider id and every LIVE environment is ALWAYS fail-closed;
 *   - a revoke/kill-switch can close an authorization at any time.
 *
 * This does NOT authorize a real provider, real funds, real settlement or the
 * founder-level PAY-013 go-live. It is the internal authorization boundary made
 * verifiable. It composes with, but does not bypass, the PAY-003 environment
 * gate (mockPaymentAllowed) and the frozen PAY-SM.
 */
import { Injectable } from '@nestjs/common';
import { newUlid } from '@gcos/shared';
import {
  evaluateCapabilityEligibility,
  MOCK_PROVIDER_ID,
  type PaymentCapability,
} from './mock-sandbox-capability.model';

export type ProviderEnvironment = 'SANDBOX' | 'LIVE';

export type OnboardingAuthorizationState =
  | 'PENDING_FOUNDER_AUTHORIZATION'
  | 'INTERNAL_SANDBOX_AUTHORIZED'
  | 'LIVE_BLOCKED'
  | 'REVOKED';

export type OnboardingDecisionCode =
  | 'AUTHORIZED_INTERNAL_SANDBOX'
  | 'PENDING_FOUNDER_AUTHORIZATION'
  | 'LIVE_BLOCKED'
  | 'REVOKED'
  | 'CAPABILITY_NOT_ELIGIBLE';

export interface OnboardingAuditEntry {
  readonly eventId: string;
  readonly providerId: string;
  readonly environment: ProviderEnvironment;
  readonly fromState: OnboardingAuthorizationState;
  readonly toState: OnboardingAuthorizationState;
  readonly actorId: string;
  readonly reason: string;
  readonly at: string;
}

export interface OnboardingDecision {
  readonly allowed: boolean;
  readonly code: OnboardingDecisionCode;
  readonly providerId: string;
  readonly environment: ProviderEnvironment;
  readonly capability: PaymentCapability;
  readonly state: OnboardingAuthorizationState;
  readonly factMode: 'INTERNAL_SIMULATION';
  readonly reason: string;
}

export interface OnboardingMutationResult {
  readonly applied: boolean;
  readonly code: 'AUTHORIZED' | 'REAL_PROVIDER_FORBIDDEN' | 'LIVE_FORBIDDEN' | 'REASON_REQUIRED';
  readonly state: OnboardingAuthorizationState;
}

const DEFAULT_STATE: OnboardingAuthorizationState = 'PENDING_FOUNDER_AUTHORIZATION';
const key = (providerId: string, environment: ProviderEnvironment) => `${providerId}:${environment}`;

/**
 * In-process append-only authorization policy. Keys are server-derived; no
 * client supplies a provider authorization decision. The audit trail is the
 * authoritative record of who enabled/revoked what and why.
 */
@Injectable()
export class ProviderOnboardingAuthorization {
  private readonly states = new Map<string, OnboardingAuthorizationState>();
  private readonly audit: OnboardingAuditEntry[] = [];

  /** LIVE is hardcoded blocked; all other keys default to PENDING. */
  state(providerId: string, environment: ProviderEnvironment): OnboardingAuthorizationState {
    if (environment === 'LIVE') return 'LIVE_BLOCKED';
    return this.states.get(key(providerId, environment)) ?? DEFAULT_STATE;
  }

  /**
   * Grant an INTERNAL_SANDBOX authorization. Only the local MOCK_ONLY provider
   * in SANDBOX may be granted. Real provider ids and LIVE are hard-denied.
   */
  authorizeInternalSandbox(input: {
    providerId: string;
    environment: ProviderEnvironment;
    actorId: string;
    reason: string;
    nowIso?: string;
  }): OnboardingMutationResult {
    if (input.environment === 'LIVE') {
      return { applied: false, code: 'LIVE_FORBIDDEN', state: 'LIVE_BLOCKED' };
    }
    if (input.providerId !== MOCK_PROVIDER_ID) {
      return {
        applied: false,
        code: 'REAL_PROVIDER_FORBIDDEN',
        state: this.state(input.providerId, input.environment),
      };
    }
    if (typeof input.reason !== 'string' || input.reason.trim().length < 3) {
      return { applied: false, code: 'REASON_REQUIRED', state: this.state(input.providerId, input.environment) };
    }
    const fromState = this.state(input.providerId, input.environment);
    this.transition({
      providerId: input.providerId,
      environment: input.environment,
      fromState,
      toState: 'INTERNAL_SANDBOX_AUTHORIZED',
      actorId: input.actorId,
      reason: input.reason,
      nowIso: input.nowIso,
    });
    return { applied: true, code: 'AUTHORIZED', state: 'INTERNAL_SANDBOX_AUTHORIZED' };
  }

  /** Kill switch: revoke an authorization. Always admissible and audited. */
  revoke(input: {
    providerId: string;
    environment: ProviderEnvironment;
    actorId: string;
    reason: string;
    nowIso?: string;
  }): OnboardingMutationResult {
    const fromState = this.state(input.providerId, input.environment);
    this.transition({
      providerId: input.providerId,
      environment: input.environment,
      fromState,
      toState: 'REVOKED',
      actorId: input.actorId,
      reason: input.reason,
      nowIso: input.nowIso,
    });
    return { applied: true, code: 'AUTHORIZED', state: 'REVOKED' };
  }

  /**
   * Combined decision: authorization state AND the existing capability model.
   * A capability that is not ELIGIBLE in the mock/sandbox model cannot be made
   * eligible by an onboarding authorization.
   */
  evaluate(input: {
    providerId: string;
    environment: ProviderEnvironment;
    capability: PaymentCapability;
  }): OnboardingDecision {
    const base = {
      providerId: input.providerId,
      environment: input.environment,
      capability: input.capability,
      factMode: 'INTERNAL_SIMULATION' as const,
    };
    if (input.environment === 'LIVE') {
      return {
        ...base,
        allowed: false,
        code: 'LIVE_BLOCKED',
        state: 'LIVE_BLOCKED',
        reason: 'A live provider environment is never authorized in this build.',
      };
    }
    const state = this.state(input.providerId, input.environment);
    if (state === 'REVOKED') {
      return { ...base, allowed: false, code: 'REVOKED', state, reason: 'Authorization was revoked.' };
    }
    if (state !== 'INTERNAL_SANDBOX_AUTHORIZED') {
      return {
        ...base,
        allowed: false,
        code: 'PENDING_FOUNDER_AUTHORIZATION',
        state,
        reason:
          'Real provider go-live requires founder authorization (contract/Sandbox/KYB/corridor/legal); not granted in this build.',
      };
    }
    const capability = evaluateCapabilityEligibility({
      providerId: input.providerId,
      capability: input.capability,
    });
    if (!capability.eligible) {
      return {
        ...base,
        allowed: false,
        code: 'CAPABILITY_NOT_ELIGIBLE',
        state,
        reason: `Capability is not eligible in the mock/sandbox model: ${capability.code}.`,
      };
    }
    return {
      ...base,
      allowed: true,
      code: 'AUTHORIZED_INTERNAL_SANDBOX',
      state,
      reason: 'Internal simulation authorization active; MOCK_ONLY / SANDBOX only, no real funds.',
    };
  }

  /** Append-only audit trail. A caller can never edit or delete an entry. */
  auditTrail(): readonly OnboardingAuditEntry[] {
    return this.audit.map((entry) => ({ ...entry }));
  }

  private transition(input: {
    providerId: string;
    environment: ProviderEnvironment;
    fromState: OnboardingAuthorizationState;
    toState: OnboardingAuthorizationState;
    actorId: string;
    reason: string;
    nowIso?: string;
  }): void {
    const at = input.nowIso ?? new Date().toISOString();
    this.states.set(key(input.providerId, input.environment), input.toState);
    this.audit.push({
      eventId: newUlid(),
      providerId: input.providerId,
      environment: input.environment,
      fromState: input.fromState,
      toState: input.toState,
      actorId: input.actorId,
      reason: input.reason,
      at,
    });
  }
}
