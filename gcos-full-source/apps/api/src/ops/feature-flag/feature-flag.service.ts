import { Inject, Injectable, Optional } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { isUlid, newUlid } from '@gcos/shared';
import { internalOpsMutationsEnabled } from '../ops.constants';
import { flagConflict, flagInvalid, flagNotFound, OpsDomainError } from '../ops.errors';
import { OPS_FEATURE_FLAG_REPOSITORY } from '../ops.tokens';
import type { OpsActor, OpsAuditEntry } from '../ops.types';
import type { FeatureFlagRepositoryPort } from './feature-flag.port';
import {
  FLAG_KINDS,
  FLAG_MODULES,
  type FeatureFlag,
  type FeatureFlagEvent,
  type FeatureFlagScope,
  type FlagEvaluation,
  type FlagEventType,
  type FlagScopeDims,
  type FlagState,
} from './feature-flag.types';

export const FLAG_MUTATIONS = [
  'SUBMIT',
  'APPROVE',
  'REJECT',
  'ENABLE',
  'DISABLE',
  'ROLLBACK',
  'ARCHIVE',
] as const;
export type FlagMutation = (typeof FLAG_MUTATIONS)[number];

/** OWNER/SRE only. PLATFORM_SRE is fail-closed until its DB role is created. */
const ALLOWED_FLAG_ROLES = new Set(['PLATFORM_OWNER', 'PLATFORM_SRE']);
const ALLOWED_ENVIRONMENTS = new Set(['development', 'preproduction', 'production']);

export interface FeatureFlagActor extends OpsActor {
  readonly permissions?: readonly string[];
}

export type FeatureFlagScopeInput = FlagScopeDims & {
  readonly enabled: boolean;
  readonly rolloutPercent?: number | null;
};

export interface CreateFeatureFlagInput {
  readonly key: string;
  readonly description: string;
  readonly module: FeatureFlag['module'];
  readonly kind: FeatureFlag['kind'];
  /** Accepted only to be rejected when true; ADM-006 default is always OFF. */
  readonly defaultEnabled: boolean;
  readonly scopes: readonly FeatureFlagScopeInput[];
  readonly effectiveFrom?: string | null;
  readonly expiresAt?: string | null;
  readonly reason: string;
  readonly traceId?: string;
  readonly idempotencyKey?: string;
}

export interface MutateFeatureFlagInput {
  readonly key: string;
  readonly action: FlagMutation;
  readonly expectedVersion: number;
  readonly scopes?: readonly FeatureFlagScopeInput[];
  readonly effectiveFrom?: string | null;
  readonly expiresAt?: string | null;
  readonly reason: string;
  readonly traceId?: string;
  readonly idempotencyKey?: string;
}

interface EventInput {
  readonly flag: FeatureFlag;
  readonly event: FlagEventType;
  readonly fromState: FlagState;
  readonly toState: FlagState;
  readonly actor: FeatureFlagActor;
  readonly reason: string;
  readonly approver?: FeatureFlagActor;
  readonly evidenceRef?: string | null;
}

/**
 * ADM-006 domain service. No in-memory fallback: a missing or non-durable
 * repository fails closed for every read and write. `commit()` is the single
 * atomic boundary for flag head + event + audit in a durable adapter.
 */
@Injectable()
export class FeatureFlagService {
  constructor(
    @Optional()
    @Inject(OPS_FEATURE_FLAG_REPOSITORY)
    private readonly repo?: FeatureFlagRepositoryPort,
  ) {}

  private assertRepository(): FeatureFlagRepositoryPort {
    if (!this.repo?.isDurable()) {
      throw new OpsDomainError(
        'FLAG_PERSISTENCE_UNAVAILABLE',
        'ADM-006 durable feature-flag repository is not bound (fail-closed)',
      );
    }
    return this.repo;
  }

  private assertActor(actor: FeatureFlagActor | undefined): void {
    if (
      !actor ||
      actor.scope !== 'PLATFORM' ||
      !actor.role ||
      !ALLOWED_FLAG_ROLES.has(actor.role)
    ) {
      throw new OpsDomainError('FLAG_ROLE_FORBIDDEN', 'Feature flag changes require PLATFORM OWNER/SRE');
    }
    if (actor.permissions && !actor.permissions.includes('platform:role:manage')) {
      throw new OpsDomainError('FLAG_ROLE_FORBIDDEN', 'Missing platform:role:manage permission');
    }
  }

  private assertMutationsEnabled(env: NodeJS.ProcessEnv): void {
    if (!internalOpsMutationsEnabled(env)) {
      throw new OpsDomainError(
        'FLAG_PERSISTENCE_UNAVAILABLE',
        'INTERNAL_OPS_MUTATIONS_ENABLED is not true; feature flag writes are disabled',
      );
    }
  }

  /**
   * ADM-006 runtime gate consumption point: before any dangerous flag mutation,
   * evaluate the `ops.feature_flag_admin_kill` KILL_SWITCH through the SAME
   * five-dimension matcher used by public consumers. Fail-closed on evaluation
   * errors, but a missing kill-switch flag means "no kill switch configured"
   * (the existing env/OWNER/MFA gates remain authoritative).
   */
  private async assertKillSwitchNotActive(): Promise<void> {
    try {
      const env = process.env.NODE_ENV;
      const dims: FlagScopeDims = {
        module: 'OPS',
        ...(env === 'development' || env === 'preproduction' || env === 'production'
          ? { environment: env }
          : {}),
      };
      const result = await this.evaluate('ops.feature_flag_admin_kill', dims);
      if (result.enabled && result.kind === 'KILL_SWITCH') {
        throw new OpsDomainError(
          'FLAG_CAPABILITY_DISABLED',
          'ops.feature_flag_admin_kill is active; feature flag mutations are disabled',
        );
      }
    } catch (error) {
      if (error instanceof OpsDomainError && error.code === 'FLAG_NOT_FOUND') return;
      if (error instanceof OpsDomainError && error.code === 'FLAG_CAPABILITY_DISABLED') throw error;
      // Fail closed: any evaluation failure denies the dangerous mutation.
      throw new OpsDomainError('FLAG_PERSISTENCE_UNAVAILABLE', 'Kill-switch evaluation failed (fail-closed)');
    }
  }

  private validateKey(key: string): void {
    if (typeof key !== 'string' || !/^[a-z0-9_.:-]{1,128}$/.test(key)) {
      throw flagInvalid('Invalid feature flag key');
    }
  }

  private validateReason(reason: string): void {
    if (typeof reason !== 'string' || reason.length < 3 || reason.length > 500) {
      throw flagInvalid('reason must be 3-500 characters');
    }
  }

  private validateDates(effectiveFrom: string | null, expiresAt: string | null): void {
    const from = effectiveFrom === null ? null : Date.parse(effectiveFrom);
    const to = expiresAt === null ? null : Date.parse(expiresAt);
    if ((effectiveFrom !== null && Number.isNaN(from)) || (expiresAt !== null && Number.isNaN(to))) {
      throw flagInvalid('Effective dates must be ISO-8601 timestamps');
    }
    if (from !== null && to !== null && to <= from) {
      throw flagInvalid('expiresAt must be later than effectiveFrom');
    }
  }

  private validateScopes(
    scopes: readonly FeatureFlagScopeInput[] | undefined,
    module: FeatureFlag['module'],
    kind: FeatureFlag['kind'],
  ): readonly FeatureFlagScope[] {
    if (scopes === undefined) return [];
    if (!Array.isArray(scopes)) throw flagInvalid('scopes must be an array');
    return scopes.map((scope) => {
      if (!scope || typeof scope !== 'object') throw flagInvalid('Invalid scope');
      if (scope.environment !== undefined && !ALLOWED_ENVIRONMENTS.has(scope.environment)) {
        throw flagInvalid('Invalid scope environment');
      }
      if (
        scope.countryCode !== undefined &&
        !/^[A-Z]{2}$/.test(scope.countryCode)
      ) {
        throw flagInvalid('Invalid scope countryCode');
      }
      if (scope.tenantId !== undefined && !isUlid(scope.tenantId)) {
        throw flagInvalid('Invalid scope tenantId');
      }
      if (
        scope.providerCode !== undefined &&
        (typeof scope.providerCode !== 'string' ||
          scope.providerCode.length < 1 ||
          scope.providerCode.length > 64)
      ) {
        throw flagInvalid('Invalid scope providerCode');
      }
      if (scope.module !== undefined && !FLAG_MODULES.includes(scope.module)) {
        throw flagInvalid('Invalid scope module');
      }
      if (scope.module !== undefined && scope.module !== module) {
        throw flagInvalid('Scope module must match the feature flag module');
      }
      if (typeof scope.enabled !== 'boolean') throw flagInvalid('scope.enabled is required');
      if (scope.rolloutPercent !== null && scope.rolloutPercent !== undefined) {
        if (!Number.isInteger(scope.rolloutPercent) || scope.rolloutPercent < 0 || scope.rolloutPercent > 100) {
          throw flagInvalid('rolloutPercent must be an integer between 0 and 100');
        }
        if (kind === 'KILL_SWITCH') {
          throw flagInvalid('KILL_SWITCH scopes cannot use rolloutPercent');
        }
      }
      return {
        enabled: scope.enabled,
        rolloutPercent: scope.rolloutPercent ?? null,
        ...(scope.environment !== undefined ? { environment: scope.environment } : {}),
        ...(scope.countryCode !== undefined ? { countryCode: scope.countryCode } : {}),
        ...(scope.tenantId !== undefined ? { tenantId: scope.tenantId } : {}),
        ...(scope.providerCode !== undefined ? { providerCode: scope.providerCode } : {}),
        ...(scope.module !== undefined ? { module: scope.module } : {}),
      };
    });
  }

  async list(): Promise<readonly FeatureFlag[]> {
    return this.assertRepository().list();
  }

  async events(key?: string): Promise<readonly FeatureFlagEvent[]> {
    return this.assertRepository().listEvents(key);
  }

  async create(
    input: CreateFeatureFlagInput,
    actor: FeatureFlagActor | undefined,
    env: NodeJS.ProcessEnv = process.env,
  ): Promise<FeatureFlag> {
    this.assertRepository();
    this.assertActor(actor);
    this.assertMutationsEnabled(env);
    await this.assertKillSwitchNotActive();
    this.validateKey(input.key);
    this.validateReason(input.reason);
    if (!FLAG_MODULES.includes(input.module)) throw flagInvalid('Invalid flag module');
    if (!FLAG_KINDS.includes(input.kind)) throw flagInvalid('Invalid flag kind');
    if (input.defaultEnabled) {
      throw flagInvalid('ADM-006 default_enabled must always be false');
    }
    const effectiveFrom = input.effectiveFrom ?? null;
    const expiresAt = input.expiresAt ?? null;
    this.validateDates(effectiveFrom, expiresAt);
    const scopes = this.validateScopes(input.scopes, input.module, input.kind);

    const now = new Date().toISOString();
    const flag: FeatureFlag = {
      id: newUlid(),
      key: input.key,
      description: input.description,
      module: input.module,
      kind: input.kind,
      defaultEnabled: false,
      state: 'DRAFT',
      version: 1,
      effectiveFrom,
      expiresAt,
      createdAt: now,
      updatedAt: now,
      createdBy: actor!.id,
      updatedBy: actor!.id,
      submittedBy: null,
      approvedBy: null,
      approvedRole: null,
      approvedAt: null,
      scopes,
    };
    const result = await this.assertRepository().commit({
      flag,
      expectedVersion: 0,
      created: true,
      event: this.event({
        flag,
        event: 'CREATE',
        fromState: 'DRAFT',
        toState: 'DRAFT',
        actor: actor!,
        reason: input.reason,
        evidenceRef: input.idempotencyKey ?? null,
      }),
      audit: this.audit('CREATE', flag.key, input.reason, 'CREATE', actor!, input.traceId),
    });
    return this.commitResult(result, 'Feature flag already exists');
  }

  async mutate(
    input: MutateFeatureFlagInput,
    actor: FeatureFlagActor | undefined,
    env: NodeJS.ProcessEnv = process.env,
  ): Promise<FeatureFlag> {
    const repo = this.assertRepository();
    this.assertActor(actor);
    this.assertMutationsEnabled(env);
    await this.assertKillSwitchNotActive();
    this.validateKey(input.key);
    this.validateReason(input.reason);
    if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) {
      throw flagInvalid('expectedVersion must be a positive integer');
    }

    const current = await repo.findByKey(input.key);
    if (!current) throw flagNotFound();
    if (current.version !== input.expectedVersion) {
      throw flagConflict('Feature flag version conflict', 'FLAG_VERSION_CONFLICT');
    }

    const effectiveFrom =
      input.effectiveFrom === undefined ? current.effectiveFrom : input.effectiveFrom;
    const expiresAt = input.expiresAt === undefined ? current.expiresAt : input.expiresAt;
    this.validateDates(effectiveFrom, expiresAt);
    const scopes =
      input.scopes === undefined
        ? current.scopes
        : this.validateScopes(input.scopes, current.module, current.kind);

    const now = new Date().toISOString();
    const decision = await this.transition(
      repo,
      current,
      input.action,
      actor!,
      now,
    );

    const flag: FeatureFlag = {
      ...current,
      state: decision.state,
      version: current.version + 1,
      effectiveFrom: decision.effectiveFrom ?? effectiveFrom,
      expiresAt: decision.expiresAt ?? expiresAt,
      scopes: decision.scopes ?? scopes,
      submittedBy: decision.submittedBy,
      approvedBy: decision.approvedBy,
      approvedRole: decision.approvedRole,
      approvedAt: decision.approvedAt,
      updatedAt: now,
      updatedBy: actor!.id,
    };
    const result = await repo.commit({
      flag,
      expectedVersion: current.version,
      created: false,
      event: this.event({
        flag,
        event: input.action,
        fromState: current.state,
        toState: decision.state,
        actor: actor!,
        approver: decision.approver,
        reason: input.reason,
        evidenceRef: input.idempotencyKey ?? null,
      }),
      audit: this.audit(
        input.action,
        flag.key,
        input.reason,
        input.action,
        actor!,
        input.traceId,
      ),
    });
    return this.commitResult(result, 'Feature flag version conflict');
  }

  async evaluate(key: string, dims: FlagScopeDims): Promise<FlagEvaluation> {
    const flag = await this.assertRepository().findByKey(key);
    if (!flag) throw flagNotFound();
    this.validateDims(dims);
    const nowMs = Date.now();
    const active =
      flag.state === 'ENABLED' &&
      (flag.effectiveFrom === null || Date.parse(flag.effectiveFrom) <= nowMs) &&
      (flag.expiresAt === null || Date.parse(flag.expiresAt) >= nowMs);
    const matched = active ? this.pickScope(flag, dims) : null;
    let enabled = active && (matched?.enabled ?? flag.defaultEnabled);
    const rolloutPercent = matched?.rolloutPercent ?? null;
    if (enabled && flag.kind === 'ROLLOUT_PERCENT' && rolloutPercent !== null) {
      enabled = this.rolloutBucket(flag.key, dims) < rolloutPercent;
    }
    return {
      key,
      enabled,
      version: flag.version,
      matchedScope: matched,
      kind: flag.kind,
      rolloutPercent,
      state: flag.state,
    };
  }

  private async transition(
    repo: FeatureFlagRepositoryPort,
    current: FeatureFlag,
    action: FlagMutation,
    actor: FeatureFlagActor,
    now: string,
  ): Promise<{
    state: FlagState;
    submittedBy: string | null;
    approvedBy: string | null;
    approvedRole: string | null;
    approvedAt: string | null;
    approver?: FeatureFlagActor;
    scopes?: readonly FeatureFlagScope[];
    effectiveFrom?: string | null;
    expiresAt?: string | null;
  }> {
    const unchanged = {
      submittedBy: current.submittedBy,
      approvedBy: current.approvedBy,
      approvedRole: current.approvedRole,
      approvedAt: current.approvedAt,
    };
    switch (action) {
      case 'SUBMIT':
        if (!['DRAFT', 'DISABLED', 'ENABLED'].includes(current.state)) {
          throw flagConflict(`Cannot SUBMIT from ${current.state}`);
        }
        return {
          state: 'PENDING_APPROVAL',
          submittedBy: actor.id,
          approvedBy: null,
          approvedRole: null,
          approvedAt: null,
        };
      case 'APPROVE':
        this.assertDifferentReviewer(current.submittedBy, actor.id);
        if (current.state !== 'PENDING_APPROVAL') {
          throw flagConflict(`Cannot APPROVE from ${current.state}`);
        }
        return {
          state: 'DISABLED',
          submittedBy: current.submittedBy,
          approvedBy: actor.id,
          approvedRole: actor.role ?? null,
          approvedAt: now,
          approver: actor,
        };
      case 'REJECT':
        this.assertDifferentReviewer(current.submittedBy, actor.id);
        if (current.state !== 'PENDING_APPROVAL') {
          throw flagConflict(`Cannot REJECT from ${current.state}`);
        }
        return {
          state: 'DISABLED',
          submittedBy: current.submittedBy,
          approvedBy: null,
          approvedRole: null,
          approvedAt: null,
        };
      case 'ENABLE':
        if (current.state !== 'DISABLED') throw flagConflict(`Cannot ENABLE from ${current.state}`);
        if (!current.approvedBy) {
          throw new OpsDomainError('FLAG_APPROVAL_REQUIRED', 'ENABLE requires APPROVE by a different reviewer');
        }
        this.assertDifferentReviewer(current.submittedBy, actor.id);
        return { state: 'ENABLED', ...unchanged, approver: actor };
      case 'DISABLE':
        if (current.state !== 'ENABLED') throw flagConflict(`Cannot DISABLE from ${current.state}`);
        return {
          state: 'DISABLED',
          submittedBy: current.submittedBy,
          approvedBy: null,
          approvedRole: null,
          approvedAt: null,
        };
      case 'ROLLBACK': {
        if (current.version <= 1 || current.state === 'ARCHIVED') {
          throw flagConflict('No earlier reversible version exists');
        }
        const previous = await repo.findVersion(current.key, current.version - 1);
        if (!previous) throw flagConflict('Earlier feature flag version is unavailable');
        this.assertDifferentReviewer(current.submittedBy, actor.id);
        return {
          state: 'DISABLED',
          submittedBy: current.submittedBy,
          approvedBy: null,
          approvedRole: null,
          approvedAt: null,
          scopes: previous.scopes,
          effectiveFrom: previous.effectiveFrom,
          expiresAt: previous.expiresAt,
        };
      }
      case 'ARCHIVE':
        if (current.state === 'PENDING_APPROVAL') {
          throw flagConflict('Cannot ARCHIVE while approval is pending');
        }
        return {
          state: 'ARCHIVED',
          submittedBy: null,
          approvedBy: null,
          approvedRole: null,
          approvedAt: null,
        };
    }
  }

  private assertDifferentReviewer(submittedBy: string | null, actorId: string): void {
    if (submittedBy && submittedBy === actorId) {
      throw new OpsDomainError(
        'FLAG_SELF_APPROVAL_FORBIDDEN',
        'Maker-checker requires a different OWNER/SRE reviewer',
      );
    }
  }

  private validateDims(dims: FlagScopeDims): void {
    if (dims.environment !== undefined && !ALLOWED_ENVIRONMENTS.has(dims.environment)) {
      throw flagInvalid('Invalid evaluation environment');
    }
    if (dims.countryCode !== undefined && !/^[A-Z]{2}$/.test(dims.countryCode)) {
      throw flagInvalid('Invalid evaluation countryCode');
    }
    if (dims.tenantId !== undefined && !isUlid(dims.tenantId)) {
      throw flagInvalid('Invalid evaluation tenantId');
    }
    if (
      dims.providerCode !== undefined &&
      (typeof dims.providerCode !== 'string' || dims.providerCode.length < 1)
    ) {
      throw flagInvalid('Invalid evaluation providerCode');
    }
    if (dims.module !== undefined && !FLAG_MODULES.includes(dims.module)) {
      throw flagInvalid('Invalid evaluation module');
    }
  }

  private pickScope(flag: FeatureFlag, dims: FlagScopeDims): FeatureFlagScope | null {
    const requestModule = dims.module ?? flag.module;
    const candidates = flag.scopes.filter(
      (scope) =>
        (scope.environment === undefined || scope.environment === dims.environment) &&
        (scope.countryCode === undefined || scope.countryCode === dims.countryCode) &&
        (scope.tenantId === undefined || scope.tenantId === dims.tenantId) &&
        (scope.providerCode === undefined || scope.providerCode === dims.providerCode) &&
        (scope.module === undefined || scope.module === requestModule),
    );
    candidates.sort((a, b) => {
      const diff = this.scopeScore(b) - this.scopeScore(a);
      if (diff !== 0) return diff;
      return Number(a.enabled) - Number(b.enabled);
    });
    return candidates[0] ?? null;
  }

  private scopeScore(scope: FeatureFlagScope): number {
    return (
      (scope.environment !== undefined ? 16 : 0) +
      (scope.tenantId !== undefined ? 8 : 0) +
      (scope.countryCode !== undefined ? 4 : 0) +
      (scope.providerCode !== undefined ? 2 : 0) +
      (scope.module !== undefined ? 1 : 0)
    );
  }

  private rolloutBucket(key: string, dims: FlagScopeDims): number {
    const subject = dims.tenantId ?? dims.countryCode ?? dims.environment ?? 'global';
    const digest = createHash('sha256').update(`${key}:${subject}`).digest('hex');
    return Number.parseInt(digest.slice(0, 8), 16) % 100;
  }

  private event(input: EventInput): FeatureFlagEvent {
    return {
      id: newUlid(),
      flagId: input.flag.id,
      flagVersion: input.flag.version,
      event: input.event,
      fromState: input.fromState,
      toState: input.toState,
      actorId: input.actor.id,
      actorRole: input.actor.role ?? 'UNKNOWN',
      approverId: input.approver?.id ?? null,
      approverRole: input.approver?.role ?? null,
      reason: input.reason,
      evidenceRef: input.evidenceRef ?? null,
      // Server-generated; x-request-id is only a trace correlation field.
      requestId: newUlid(),
      occurredAt: new Date().toISOString(),
    };
  }

  private audit(
    action: string,
    target: string,
    reason: string,
    result: string,
    actor: FeatureFlagActor,
    traceId?: string,
  ): OpsAuditEntry {
    return {
      id: newUlid(),
      actorScope: actor.scope,
      actorId: actor.id,
      actorRole: actor.role ?? null,
      action,
      target: `feature-flag:${target}`,
      reason,
      result,
      requestId: traceId ?? null,
      createdAt: new Date().toISOString(),
    };
  }

  private commitResult(
    result: { committed: boolean; conflict: boolean; flag: FeatureFlag | null },
    conflictMessage: string,
  ): FeatureFlag {
    if (!result.committed || !result.flag) throw flagConflict(conflictMessage);
    return result.flag;
  }
}
