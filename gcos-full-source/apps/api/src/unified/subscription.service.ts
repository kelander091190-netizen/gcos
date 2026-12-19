import { Inject, Injectable } from '@nestjs/common';
import { newUlid } from '@gcos/shared';
import {
  applyPlanChange,
  applyRenewal,
  evaluateEntitlement,
  previewPlanChange,
  transitionSubscription,
  type EntitlementDecision,
  type PlanChangePreview,
  type PlanChangeResult,
  type PlanSnapshot,
  type RenewalResult,
  type Subscription,
} from './subscription';
import {
  SUBSCRIPTION_REPOSITORY,
  type SubscriptionRepositoryPort,
  type SubscriptionTransitionRecord,
} from './subscription.repository';
import { UnifiedDomainError } from './unified.errors';
import { planSnapshot, resolvePlan } from './plan-catalog';
import { validateTrustedRenewalEvent, type TrustedRenewalEvent } from './trusted-renewal';
import type {
  CreateTrialSubscriptionDto,
  InternalRenewalEventDto,
  PlanChangeDto,
  PlanPreviewDto,
  RenewalIntentDto,
  SubscriptionRenewalDto,
  SubscriptionTransitionDto,
} from './subscription.dto';

/**
 * Fixed disclosure attached to every subscription response. This slice does not
 * charge, invoice, prorate or move money: the plan is a server catalogue
 * snapshot and billing stays NOT_PRICED with no monetary effect.
 */
export const SUBSCRIPTION_SIMULATION = {
  mode: 'INTERNAL_SIMULATION',
  chargeStatus: 'NOT_PRICED',
  monetaryEffect: 'NONE',
} as const;

export interface SubscriptionView {
  readonly subscription: Subscription;
  readonly simulation: typeof SUBSCRIPTION_SIMULATION;
}

/**
 * P0-01: resolve a plan snapshot from the SERVER catalogue by (planId, version).
 * Client-supplied features / entitlements / usageLimits are never consulted.
 */
function serverPlanFrom(planId: string, version: string): PlanSnapshot {
  const resolution = resolvePlan(planId, version);
  if (resolution.code === 'PLAN_NOT_FOUND') {
    throw new UnifiedDomainError(
      'SUBSCRIPTION_INVALID',
      `Unknown planId/version: ${planId}@${version}`,
      422,
    );
  }
  if (resolution.code === 'PLAN_NOT_SELLABLE' || !resolution.definition) {
    throw new UnifiedDomainError(
      'SUBSCRIPTION_FORBIDDEN',
      `Plan is not sellable: ${planId}@${version}`,
      403,
    );
  }
  return planSnapshot(resolution.definition);
}

@Injectable()
export class SubscriptionService {
  constructor(
    @Inject(SUBSCRIPTION_REPOSITORY) private readonly repository: SubscriptionRepositoryPort,
  ) {}

  async get(tenantId: string): Promise<SubscriptionView> {
    const subscription = await this.repository.get(tenantId);
    if (!subscription) {
      throw new UnifiedDomainError(
        'SUBSCRIPTION_NOT_FOUND',
        'No subscription for this tenant',
        404,
      );
    }
    return { subscription, simulation: SUBSCRIPTION_SIMULATION };
  }

  async createTrial(
    tenantId: string,
    actorId: string,
    dto: CreateTrialSubscriptionDto,
    now: string = new Date().toISOString(),
  ): Promise<SubscriptionView> {
    const existing = await this.repository.get(tenantId);
    if (existing) {
      // A retry with the same idempotency token is a replay, not a duplicate
      // subscription. The token is audit-only and never affects plan contents.
      if (dto.idempotencyKey) {
        const events = await this.repository.listEvents(tenantId);
        const token = `idem=${dto.idempotencyKey}`;
        if (
          events.some((event) => event.event === 'CREATE' && (event.reason ?? '').includes(token))
        ) {
          return { subscription: existing, simulation: SUBSCRIPTION_SIMULATION };
        }
      }
      throw new UnifiedDomainError(
        'SUBSCRIPTION_STATE_CONFLICT',
        'Subscription already exists for this tenant',
        409,
      );
    }

    // P0-01: authoritative snapshot from the server catalogue.
    const plan = serverPlanFrom(dto.planId, dto.planVersion);
    const expiresAt = new Date(Date.parse(now) + dto.trialDays * 86_400_000).toISOString();
    const subscription: Subscription = {
      id: newUlid(),
      tenantId,
      plan,
      state: 'TRIALING',
      effectiveFrom: now,
      expiresAt,
      history: [],
    };
    const record: SubscriptionTransitionRecord = {
      id: newUlid(),
      event: 'CREATE',
      fromState: null,
      toState: 'TRIALING',
      actorRef: actorId,
      reason: `${dto.reason ?? 'TRIAL_START'}|plan=${plan.planId}@${plan.version}${
        dto.idempotencyKey ? `|idem=${dto.idempotencyKey}` : ''
      }`.slice(0, 200),
      occurredAt: now,
    };

    const created = await this.repository.create(subscription, record);
    return { subscription: created, simulation: SUBSCRIPTION_SIMULATION };
  }

  async transition(
    tenantId: string,
    actorId: string,
    dto: SubscriptionTransitionDto,
    now: string = new Date().toISOString(),
  ): Promise<SubscriptionView> {
    const current = await this.repository.get(tenantId);
    if (!current) {
      throw new UnifiedDomainError(
        'SUBSCRIPTION_NOT_FOUND',
        'No subscription for this tenant',
        404,
      );
    }

    const next = transitionSubscription(current, dto.event, now);
    if (!next) {
      throw new UnifiedDomainError(
        'SUBSCRIPTION_STATE_CONFLICT',
        `Event ${dto.event} is not allowed from ${current.state}`,
        409,
      );
    }

    const record: SubscriptionTransitionRecord = {
      id: newUlid(),
      event: dto.event,
      fromState: current.state,
      toState: next.state,
      actorRef: actorId,
      reason: dto.reason ?? null,
      occurredAt: now,
    };

    const stored = await this.repository.transition(current.state, next, record);
    return { subscription: stored, simulation: SUBSCRIPTION_SIMULATION };
  }

  /**
   * P0-02: merchant-facing renewal INTENT. A merchant may only start a renewal;
   * it can never submit the RENEW_SUCCEEDED fact. No idempotency key, period key
   * or expiry is accepted from this boundary.
   */
  async requestRenewalIntent(
    tenantId: string,
    actorId: string,
    dto: RenewalIntentDto,
    now: string = new Date().toISOString(),
  ): Promise<SubscriptionView> {
    return this.transition(
      tenantId,
      actorId,
      { event: 'RENEW_START', reason: dto.reason ?? 'MERCHANT_RENEWAL_INTENT' },
      now,
    );
  }

  /**
   * Internal trusted renewal handler. Used by the Payment Core / outbox /
   * INTERNAL_SIMULATION adapter only. The trusted envelope is validated
   * fail-closed before any state change, and all prior PG16 idempotency
   * semantics (event_key / billing_period_key / applied_renewal_keys) remain.
   */
  async renewFromTrustedEvent(
    tenantId: string,
    actorId: string,
    dto: InternalRenewalEventDto,
    now: string = new Date().toISOString(),
  ): Promise<{ result: RenewalResult; simulation: typeof SUBSCRIPTION_SIMULATION }> {
    const envelope: TrustedRenewalEvent = {
      source: dto.source,
      factMode: dto.factMode,
      eventKey: dto.eventKey,
      billingPeriodKey: dto.billingPeriodKey,
      nextExpiresAt: dto.nextExpiresAt,
      reason: dto.reason,
    };
    const validation = validateTrustedRenewalEvent(envelope);
    if (!validation.accepted) {
      throw new UnifiedDomainError(
        'SUBSCRIPTION_FORBIDDEN',
        `Trusted renewal event rejected: ${validation.code}`,
        403,
      );
    }
    return this.applyRenewalInternal(tenantId, actorId, dto, now);
  }

  /**
   * Legacy/internal renewal entry point retained so the existing PG16
   * integration test and trusted adapters keep working. It is NOT exposed on
   * any merchant HTTP route after P0-02.
   */
  async renew(
    tenantId: string,
    actorId: string,
    dto: SubscriptionRenewalDto,
    now: string = new Date().toISOString(),
  ): Promise<{ result: RenewalResult; simulation: typeof SUBSCRIPTION_SIMULATION }> {
    return this.applyRenewalInternal(tenantId, actorId, dto, now);
  }

  private async applyRenewalInternal(
    tenantId: string,
    actorId: string,
    dto: SubscriptionRenewalDto | InternalRenewalEventDto,
    now: string,
  ): Promise<{ result: RenewalResult; simulation: typeof SUBSCRIPTION_SIMULATION }> {
    const current = await this.repository.get(tenantId);
    if (!current) {
      throw new UnifiedDomainError(
        'SUBSCRIPTION_NOT_FOUND',
        'No subscription for this tenant',
        404,
      );
    }

    const outcome = applyRenewal({
      subscription: current,
      event: dto.event,
      eventKey: dto.eventKey,
      billingPeriodKey: dto.billingPeriodKey,
      at: now,
      nextExpiresAt: dto.nextExpiresAt,
    });

    if (outcome.status === 'REJECTED') {
      const invalid = outcome.code === 'INVALID_INPUT';
      throw new UnifiedDomainError(
        invalid ? 'SUBSCRIPTION_INVALID' : 'SUBSCRIPTION_STATE_CONFLICT',
        `Renewal rejected: ${outcome.code}`,
        invalid ? 422 : 409,
      );
    }
    if (outcome.status === 'DUPLICATE_IGNORED') {
      return { result: outcome, simulation: SUBSCRIPTION_SIMULATION };
    }

    const record: SubscriptionTransitionRecord = {
      id: newUlid(),
      event: dto.event,
      fromState: current.state,
      toState: outcome.subscription.state,
      actorRef: actorId,
      reason:
        `${dto.reason ? `${dto.reason} | ` : ''}${dto.eventKey} @ ${dto.billingPeriodKey}`.slice(
          0,
          200,
        ),
      occurredAt: now,
      // Persist the renewal idempotency key so PG mode can enforce the
      // UNIQUE(tenant_id,event_key) guard and restore appliedRenewalKeys.
      eventKey: dto.eventKey,
    };
    const stored = await this.repository.transition(current.state, outcome.subscription, record);
    return {
      result: { ...outcome, subscription: stored },
      simulation: SUBSCRIPTION_SIMULATION,
    };
  }

  /**
   * P0-01: backend-authoritative upgrade/downgrade. The target snapshot is
   * resolved from the server catalogue by (targetPlanId, targetVersion); the
   * client cannot grant itself a feature by editing body fields.
   */
  async changePlan(
    tenantId: string,
    actorId: string,
    dto: PlanChangeDto,
    now: string = new Date().toISOString(),
  ): Promise<{ result: PlanChangeResult; simulation: typeof SUBSCRIPTION_SIMULATION }> {
    const current = await this.repository.get(tenantId);
    if (!current) {
      throw new UnifiedDomainError(
        'SUBSCRIPTION_NOT_FOUND',
        'No subscription for this tenant',
        404,
      );
    }

    const target = serverPlanFrom(dto.targetPlanId, dto.targetVersion);
    const outcome = applyPlanChange(current, target, dto.direction, now);
    if (outcome.status === 'REJECTED') {
      throw new UnifiedDomainError(
        'SUBSCRIPTION_STATE_CONFLICT',
        `Plan change rejected: ${outcome.preview.code}`,
        409,
      );
    }

    const event = dto.direction === 'UPGRADE' ? 'UPGRADE' : 'DOWNGRADE';
    const record: SubscriptionTransitionRecord = {
      id: newUlid(),
      event,
      fromState: current.state,
      toState: outcome.subscription.state,
      actorRef: actorId,
      reason: `${dto.reason ? `${dto.reason} | ` : ''}${target.planId}@${target.version}`.slice(
        0,
        200,
      ),
      occurredAt: now,
    };
    const stored = await this.repository.transition(current.state, outcome.subscription, record);
    return {
      result: { ...outcome, subscription: stored },
      simulation: SUBSCRIPTION_SIMULATION,
    };
  }

  async entitlement(
    tenantId: string,
    feature: string,
    at: string = new Date().toISOString(),
  ): Promise<{ decision: EntitlementDecision; subscriptionId: string | null }> {
    const current = await this.repository.get(tenantId);
    if (!current) {
      throw new UnifiedDomainError(
        'SUBSCRIPTION_NOT_FOUND',
        'No subscription for this tenant',
        404,
      );
    }
    return {
      decision: evaluateEntitlement(current, feature, at),
      subscriptionId: current.id,
    };
  }

  /** Server-authoritative preview target resolution. */
  async preview(
    tenantId: string,
    dto: PlanPreviewDto,
  ): Promise<{
    preview: PlanChangePreview;
    subscriptionId: string;
  }> {
    const current = await this.repository.get(tenantId);
    if (!current) {
      throw new UnifiedDomainError(
        'SUBSCRIPTION_NOT_FOUND',
        'No subscription for this tenant',
        404,
      );
    }
    const target = serverPlanFrom(dto.targetPlanId, dto.targetVersion);
    return {
      preview: previewPlanChange(current, target, dto.direction),
      subscriptionId: current.id,
    };
  }

  async events(tenantId: string): Promise<readonly SubscriptionTransitionRecord[]> {
    const current = await this.repository.get(tenantId);
    if (!current) {
      throw new UnifiedDomainError(
        'SUBSCRIPTION_NOT_FOUND',
        'No subscription for this tenant',
        404,
      );
    }
    return this.repository.listEvents(tenantId);
  }
}
