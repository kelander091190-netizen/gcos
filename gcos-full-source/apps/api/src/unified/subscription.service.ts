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
import type {
  CreateTrialSubscriptionDto,
  PlanChangeDto,
  PlanPreviewDto,
  SubscriptionRenewalDto,
  SubscriptionTransitionDto,
} from './subscription.dto';

/**
 * Fixed disclosure attached to every subscription response. This slice does not
 * charge, invoice, prorate or move money: the plan is an internal catalogue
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

function assertUsageLimits(limits: Record<string, number> | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  if (!limits) return out;
  for (const [metric, value] of Object.entries(limits)) {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
      throw new UnifiedDomainError(
        'SUBSCRIPTION_INVALID',
        `usageLimits.${metric} must be a non-negative integer`,
        422,
      );
    }
    out[metric] = value;
  }
  return out;
}

function planFrom(dto: CreateTrialSubscriptionDto | PlanPreviewDto): PlanSnapshot {
  return {
    planId: 'targetPlanId' in dto ? dto.targetPlanId : dto.planId,
    version: 'targetVersion' in dto ? dto.targetVersion : dto.planVersion,
    features: [...dto.features],
    entitlements: [...dto.entitlements],
    usageLimits: assertUsageLimits(dto.usageLimits),
    allowPause: dto.allowPause ?? true,
    allowDowngrade: dto.allowDowngrade ?? false,
  };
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
    if (await this.repository.get(tenantId)) {
      throw new UnifiedDomainError(
        'SUBSCRIPTION_STATE_CONFLICT',
        'Subscription already exists for this tenant',
        409,
      );
    }

    const plan = planFrom(dto);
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
      reason: dto.reason ?? 'TRIAL_START',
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
   * Renewal intent handler. Idempotency is decided by the pure domain function
   * before any write: a repeated event returns DUPLICATE_* with the aggregate
   * untouched, so entitlements are never granted twice. No charge is made here.
   */
  async renew(
    tenantId: string,
    actorId: string,
    dto: SubscriptionRenewalDto,
    now: string = new Date().toISOString(),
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
   * Backend-authoritative upgrade/downgrade. The preview is recomputed here and
   * the target snapshot replaces the old one, which revokes lost entitlements
   * immediately. A client cannot grant itself a feature by hiding a UI control.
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

    const outcome = applyPlanChange(current, planFrom(dto), dto.direction, now);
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
      reason:
        `${dto.reason ? `${dto.reason} | ` : ''}${dto.targetPlanId}@${dto.targetVersion}`.slice(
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
    return {
      preview: previewPlanChange(current, planFrom(dto), dto.direction),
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
