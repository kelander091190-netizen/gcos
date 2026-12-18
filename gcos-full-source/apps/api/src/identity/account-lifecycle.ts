import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { MfaPolicyService } from '../auth/mfa-policy';
import { apiError } from '../common/api-error';

export const ACCOUNT_LIFECYCLE_STATES = [
  'ACTIVE',
  'EXPORT_REQUESTED',
  'CLOSURE_REQUESTED',
  'VERIFIED',
  'GRACE',
  'CLOSED',
  'RETAINED',
  'PURGED_ELIGIBLE',
] as const;

export type AccountLifecycleState = (typeof ACCOUNT_LIFECYCLE_STATES)[number];

export const ACCOUNT_LIFECYCLE_TRANSITIONS: Record<
  AccountLifecycleState,
  readonly AccountLifecycleState[]
> = {
  ACTIVE: ['EXPORT_REQUESTED', 'CLOSURE_REQUESTED', 'RETAINED'],
  EXPORT_REQUESTED: ['ACTIVE', 'CLOSURE_REQUESTED', 'RETAINED'],
  CLOSURE_REQUESTED: ['VERIFIED', 'RETAINED'],
  VERIFIED: ['GRACE', 'RETAINED'],
  GRACE: ['CLOSED', 'RETAINED'],
  CLOSED: ['RETAINED'],
  RETAINED: ['PURGED_ELIGIBLE'],
  PURGED_ELIGIBLE: [],
};

export interface AccountLifecycleAuditEntry {
  readonly at: string;
  readonly actorId: string;
  readonly actorScope: 'MERCHANT' | 'PLATFORM' | 'SYSTEM';
  readonly action: string;
  readonly fromState: AccountLifecycleState;
  readonly toState: AccountLifecycleState;
  readonly reason: string | null;
}

export interface AccountLifecycleRecord {
  readonly tenantId: string;
  readonly userId: string;
  readonly state: AccountLifecycleState;
  readonly exportId: string | null;
  readonly exportExpiresAt: string | null;
  readonly exportTokenHash: string | null;
  readonly legalHold: boolean;
  readonly retentionBasis: string | null;
  readonly closureRequestedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly audit: readonly AccountLifecycleAuditEntry[];
}

export type AccountLifecycleView = Omit<AccountLifecycleRecord, 'exportTokenHash'> & {
  readonly deletionEligible: boolean;
  readonly permanentDeleteAllowed: false;
};

const EXPORT_TTL_MS = 10 * 60 * 1000;

export function lifecycleFail(code: string, message: string, requestId: string): never {
  throw new ForbiddenException(JSON.stringify(apiError(code as never, message, requestId)));
}

/** Local alias retained for the in-memory service call sites. */
const fail = lifecycleFail;

/** Shared view projection: exportTokenHash is NEVER copied into a view. */
export function toLifecycleView(record: AccountLifecycleRecord): AccountLifecycleView {
  const rest: Omit<AccountLifecycleRecord, 'exportTokenHash'> = {
    tenantId: record.tenantId,
    userId: record.userId,
    state: record.state,
    exportId: record.exportId,
    exportExpiresAt: record.exportExpiresAt,
    legalHold: record.legalHold,
    retentionBasis: record.retentionBasis,
    closureRequestedAt: record.closureRequestedAt,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    audit: record.audit,
  };
  return {
    ...rest,
    deletionEligible: record.state === 'PURGED_ELIGIBLE' && !record.legalHold,
    permanentDeleteAllowed: false,
  };
}

export function assertLifecycleTransition(
  from: AccountLifecycleState,
  to: AccountLifecycleState,
  requestId: string,
): void {
  if (!ACCOUNT_LIFECYCLE_TRANSITIONS[from].includes(to)) {
    lifecycleFail('LIFECYCLE_STATE_CONFLICT', `${from} cannot transition to ${to}`, requestId);
  }
}

/**
 * Phase31 WS-B Fix #2 — account closure / lifecycle mutation is OWNER-only.
 * `MERCHANT_ADMIN` was never a real membership_role (0001 enum is
 * OWNER/STAFF/FINANCE); keeping it in the allowlist created a phantom role
 * that could be claimed by a non-owner. STAFF and FINANCE must never be able
 * to self-initiate account closure.
 */
export function assertMerchantLifecycleRole(role: string, requestId: string): void {
  if (role !== 'MERCHANT_OWNER') {
    lifecycleFail('LIFECYCLE_OWNER_REQUIRED', 'Merchant owner role required', requestId);
  }
}

/**
 * Phase 6 D-5 safety foundation. This service manages request state, legal
 * hold and deletion eligibility only. It never deletes data and never asserts
 * a statutory retention period.
 */
@Injectable()
export class AccountLifecycleService {
  private readonly records = new Map<string, AccountLifecycleRecord>();

  constructor(private readonly mfaPolicy: MfaPolicyService) {}

  private key(tenantId: string, userId: string): string {
    return `${tenantId}:${userId}`;
  }

  private assertMerchantPrivilege(role: string, requestId: string): void {
    assertMerchantLifecycleRole(role, requestId);
  }

  private getOrCreate(tenantId: string, userId: string): AccountLifecycleRecord {
    const key = this.key(tenantId, userId);
    const existing = this.records.get(key);
    if (existing) return existing;
    const now = new Date().toISOString();
    const created: AccountLifecycleRecord = {
      tenantId,
      userId,
      state: 'ACTIVE',
      exportId: null,
      exportExpiresAt: null,
      exportTokenHash: null,
      legalHold: false,
      retentionBasis: null,
      closureRequestedAt: null,
      createdAt: now,
      updatedAt: now,
      audit: [],
    };
    this.records.set(key, created);
    return created;
  }

  private transition(
    record: AccountLifecycleRecord,
    next: AccountLifecycleState,
    actorId: string,
    actorScope: AccountLifecycleAuditEntry['actorScope'],
    action: string,
    reason: string | null,
  ): AccountLifecycleRecord {
    assertLifecycleTransition(record.state, next, action);
    const updated: AccountLifecycleRecord = {
      ...record,
      state: next,
      updatedAt: new Date().toISOString(),
      audit: [
        ...record.audit,
        {
          at: new Date().toISOString(),
          actorId,
          actorScope,
          action,
          fromState: record.state,
          toState: next,
          reason,
        },
      ],
    };
    this.records.set(this.key(record.tenantId, record.userId), updated);
    return updated;
  }

  private view(record: AccountLifecycleRecord): AccountLifecycleView {
    return toLifecycleView(record);
  }

  requestExport(
    tenantId: string,
    userId: string,
    role: string,
    reason: string,
    requestId: string,
  ): AccountLifecycleView {
    this.assertMerchantPrivilege(role, requestId);
    const record = this.getOrCreate(tenantId, userId);
    const token = randomBytes(24).toString('base64url');
    const exportId = `accexp_${randomBytes(12).toString('hex')}`;
    const next = this.transition(
      {
        ...record,
        exportId,
        exportExpiresAt: new Date(Date.now() + EXPORT_TTL_MS).toISOString(),
        exportTokenHash: createHash('sha256').update(token).digest('hex'),
      },
      'EXPORT_REQUESTED',
      userId,
      'MERCHANT',
      'EXPORT_REQUESTED',
      reason,
    );
    return this.view(next);
  }

  async requestClosure(
    tenantId: string,
    userId: string,
    role: string,
    mfaCode: string | undefined,
    reason: string,
    requestId: string,
  ): Promise<AccountLifecycleView> {
    this.assertMerchantPrivilege(role, requestId);
    await this.mfaPolicy.assertStepUp(userId, mfaCode, 'account_closure', requestId);
    const record = this.getOrCreate(tenantId, userId);
    const next = this.transition(
      { ...record, closureRequestedAt: new Date().toISOString() },
      'CLOSURE_REQUESTED',
      userId,
      'MERCHANT',
      'CLOSURE_REQUESTED',
      reason,
    );
    return this.view(next);
  }

  verifyClosure(
    tenantId: string,
    userId: string,
    role: string,
    requestId: string,
  ): AccountLifecycleView {
    this.assertMerchantPrivilege(role, requestId);
    const record = this.getOrCreate(tenantId, userId);
    return this.view(
      this.transition(record, 'VERIFIED', userId, 'MERCHANT', 'CLOSURE_VERIFIED', null),
    );
  }

  enterGrace(
    tenantId: string,
    userId: string,
    role: string,
    requestId: string,
  ): AccountLifecycleView {
    this.assertMerchantPrivilege(role, requestId);
    const record = this.getOrCreate(tenantId, userId);
    return this.view(this.transition(record, 'GRACE', userId, 'MERCHANT', 'GRACE_STARTED', null));
  }

  closeUnretained(
    tenantId: string,
    userId: string,
    role: string,
    requestId: string,
  ): AccountLifecycleView {
    this.assertMerchantPrivilege(role, requestId);
    const record = this.getOrCreate(tenantId, userId);
    if (record.legalHold || record.retentionBasis) {
      fail('LIFECYCLE_LEGAL_HOLD', 'Legal retention applies; closure is retained', requestId);
    }
    return this.view(this.transition(record, 'CLOSED', userId, 'MERCHANT', 'ACCOUNT_CLOSED', null));
  }

  applyLegalHold(
    tenantId: string,
    userId: string,
    actorId: string,
    retentionBasis: string,
    requestId: string,
  ): AccountLifecycleView {
    if (!retentionBasis.trim()) {
      fail('LIFECYCLE_RETENTION_BASIS_REQUIRED', 'Retention basis is required', requestId);
    }
    const record = this.getOrCreate(tenantId, userId);
    const held: AccountLifecycleRecord = { ...record, legalHold: true, retentionBasis };
    if (held.state === 'RETAINED') {
      const next: AccountLifecycleRecord = {
        ...held,
        updatedAt: new Date().toISOString(),
        audit: [
          ...held.audit,
          {
            at: new Date().toISOString(),
            actorId,
            actorScope: 'PLATFORM',
            action: 'LEGAL_HOLD_APPLIED',
            fromState: held.state,
            toState: held.state,
            reason: retentionBasis,
          },
        ],
      };
      this.records.set(this.key(tenantId, userId), next);
      return this.view(next);
    }
    return this.view(
      this.transition(held, 'RETAINED', actorId, 'PLATFORM', 'LEGAL_HOLD_APPLIED', retentionBasis),
    );
  }

  releaseLegalHold(
    tenantId: string,
    userId: string,
    actorId: string,
    code: string | undefined,
    requestId: string,
  ): Promise<AccountLifecycleView> {
    return this.mfaPolicy.assertStepUp(actorId, code, 'legal_hold_release', requestId).then(() => {
      const record = this.getOrCreate(tenantId, userId);
      const released: AccountLifecycleRecord = {
        ...record,
        legalHold: false,
        retentionBasis: null,
      };
      return this.view(
        this.transition(
          released,
          'PURGED_ELIGIBLE',
          actorId,
          'PLATFORM',
          'LEGAL_HOLD_RELEASED',
          null,
        ),
      );
    });
  }

  getCurrent(
    tenantId: string,
    userId: string,
    role: string,
    requestId: string,
  ): AccountLifecycleView {
    this.assertMerchantPrivilege(role, requestId);
    return this.view(this.getOrCreate(tenantId, userId));
  }

  assertTenantOwnership(tenantId: string, userId: string, requestId: string): void {
    const record = this.records.get(this.key(tenantId, userId));
    if (!record)
      throw new UnauthorizedException(
        JSON.stringify(apiError('TENANT_ACCESS_DENIED', 'Lifecycle record not found', requestId)),
      );
  }
}
