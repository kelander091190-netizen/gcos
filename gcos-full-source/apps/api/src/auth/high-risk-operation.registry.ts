import { HIGH_RISK_OPERATIONS, type HighRiskOperation } from './mfa-policy';

export type HighRiskScope = 'MERCHANT' | 'PLATFORM';
export type HighRiskTenantScope = 'TENANT' | 'CROSS_TENANT' | 'NONE';
export type HighRiskBindingStatus = 'ENFORCED' | 'NO_REAL_HANDLER';

export interface HighRiskBinding {
  readonly file: string;
  readonly method: string;
  readonly status: HighRiskBindingStatus;
  readonly note: string;
}

export interface HighRiskOperationPolicy {
  readonly operation: HighRiskOperation;
  readonly scope: HighRiskScope;
  readonly requiredPermission: string;
  readonly tenantScope: HighRiskTenantScope;
  readonly bindings: readonly HighRiskBinding[];
}

/**
 * Phase 18 P18-A: re-verified binding matrix for every Phase 17 high-risk
 * operation. `NO_REAL_HANDLER` is an explicit audited fact, not a hidden gap:
 * no HTTP/service handler exists in this codebase for that declared operation,
 * so no decorator is fabricated to inflate coverage.
 *
 * All `ENFORCED` handlers carry BOTH their pre-existing authentication/
 * permission guard and the new fail-closed @RequireHighRiskStepUp decorator.
 */
export const HIGH_RISK_OPERATION_POLICIES: readonly HighRiskOperationPolicy[] = [
  {
    operation: 'fee_policy_publish',
    scope: 'PLATFORM',
    requiredPermission: 'platform:role:manage',
    tenantScope: 'NONE',
    bindings: [
      {
        file: 'ops/platform-ops.controller.ts',
        method: 'putSetting',
        status: 'NO_REAL_HANDLER',
        note: 'Generic system-setting writes are not a fee-policy publish handler; no fee policy publication endpoint exists.',
      },
    ],
  },
  {
    operation: 'corridor_open',
    scope: 'PLATFORM',
    requiredPermission: 'platform:refund:decide',
    tenantScope: 'NONE',
    bindings: [
      {
        file: 'providers/adapters/airwallex.capability-matrix.ts',
        method: 'PENDING_PROVIDER_CONFIRMATION',
        status: 'NO_REAL_HANDLER',
        note: 'Capability matrix records supportedCorridors as empty; no corridor-open handler is authorized.',
      },
    ],
  },
  {
    operation: 'provider_live_switch',
    scope: 'MERCHANT',
    requiredPermission: 'MERCHANT_OWNER',
    tenantScope: 'TENANT',
    bindings: [
      {
        file: 'providers/merchant-provider-account.controller.ts',
        method: 'activate',
        status: 'ENFORCED',
        note: 'Local provider binding activation boundary. Real Provider live switch remains external and PENDING_PROVIDER_CONFIRMATION.',
      },
    ],
  },
  {
    operation: 'large_refund',
    scope: 'PLATFORM',
    requiredPermission: 'platform:refund:decide',
    tenantScope: 'CROSS_TENANT',
    bindings: [
      {
        file: 'refund/platform-refund.controller.ts',
        method: 'decision',
        status: 'ENFORCED',
        note: 'Platform refund approval/rejection; existing confirm-password step-up is retained and ticket gate is added.',
      },
      {
        file: 'refund/platform-refund.controller.ts',
        method: 'submit',
        status: 'ENFORCED',
        note: 'Mock refund submission; no real funds are involved.',
      },
    ],
  },
  {
    operation: 'privilege_elevation',
    scope: 'PLATFORM',
    requiredPermission: 'platform:role:manage',
    tenantScope: 'NONE',
    bindings: [
      {
        file: 'ops/platform-ops.controller.ts',
        method: 'userRole',
        status: 'ENFORCED',
        note: 'OWNER-only platform role change; last-owner guard remains in the service.',
      },
    ],
  },
  {
    operation: 'bulk_export',
    scope: 'MERCHANT',
    requiredPermission: 'MERCHANT_OWNER',
    tenantScope: 'TENANT',
    bindings: [
      {
        file: 'identity/account-lifecycle.controller.ts',
        method: 'requestExport',
        status: 'ENFORCED',
        note: 'Audited export request. No export token is returned to the caller.',
      },
    ],
  },
  {
    operation: 'permanent_delete',
    scope: 'PLATFORM',
    requiredPermission: 'platform:role:manage',
    tenantScope: 'CROSS_TENANT',
    bindings: [
      {
        file: 'identity/postgres-account-lifecycle.store.ts',
        method: 'dryRunCleanup',
        status: 'NO_REAL_HANDLER',
        note: 'Permanent deletion is deliberately disabled; there is no handler to decorate and no data deletion path.',
      },
    ],
  },
  {
    operation: 'identity_document_access',
    scope: 'MERCHANT',
    requiredPermission: 'MERCHANT_OWNER',
    tenantScope: 'TENANT',
    bindings: [
      {
        file: 'files/file.controller.ts',
        method: 'downloadUrl',
        status: 'ENFORCED',
        note: 'Presigned download URL after session, tenant, file status and product association checks.',
      },
    ],
  },
  {
    operation: 'key_rotation',
    scope: 'PLATFORM',
    requiredPermission: 'platform:role:manage',
    tenantScope: 'NONE',
    bindings: [
      {
        file: 'auth/crypto.ts',
        method: 'hashToken',
        status: 'NO_REAL_HANDLER',
        note: 'No key-rotation endpoint or background job exists; hashToken is only a crypto helper, not a rotation handler.',
      },
    ],
  },
  {
    operation: 'account_closure',
    scope: 'MERCHANT',
    requiredPermission: 'MERCHANT_OWNER',
    tenantScope: 'TENANT',
    bindings: [
      {
        file: 'identity/account-lifecycle.controller.ts',
        method: 'requestClosure',
        status: 'ENFORCED',
        note: 'Existing service-level MFA assertStepUp is retained; ticket gate adds context binding and replay rejection.',
      },
      {
        file: 'identity/account-lifecycle.controller.ts',
        method: 'close',
        status: 'ENFORCED',
        note: 'Final close only when no legal retention applies.',
      },
    ],
  },
  {
    operation: 'legal_hold_release',
    scope: 'PLATFORM',
    requiredPermission: 'platform:account:legal-hold',
    tenantScope: 'CROSS_TENANT',
    bindings: [
      {
        file: 'identity/account-lifecycle.controller.ts',
        method: 'releaseLegalHold',
        status: 'ENFORCED',
        note: 'Phase 17 legacy decorator retained; ticket gate adds fail-closed validation.',
      },
    ],
  },
  {
    // Phase31 WS-B Fix #7 — incident state changes are platform-wide, durable
    // and affect SLA/records; they need their own permission bit + step-up.
    operation: 'incident_mutation',
    scope: 'PLATFORM',
    requiredPermission: 'platform:refund:resolve',
    tenantScope: 'NONE',
    bindings: [
      {
        file: 'unified/incident.controller.ts',
        method: 'create',
        status: 'ENFORCED',
        note: 'Incident detection requires PLATFORM_OWNER/ADMIN role, write permission bit and MFA step-up ticket.',
      },
      {
        file: 'unified/incident.controller.ts',
        method: 'transition',
        status: 'ENFORCED',
        note: 'Incident state transition requires PLATFORM_OWNER/ADMIN role, write permission bit and MFA step-up ticket.',
      },
    ],
  },
  {
    // Phase31 WS-B ADM-006 — feature flag / kill-switch changes are high-risk,
    // maker-checker with two distinct OWNER/SRE approvers, MFA step-up.
    operation: 'feature_flag_change',
    scope: 'PLATFORM',
    requiredPermission: 'platform:role:manage',
    tenantScope: 'NONE',
    bindings: [
      {
        file: 'ops/feature-flag.controller.ts',
        method: 'create',
        status: 'ENFORCED',
        note: 'Feature-flag definition creation requires platform write permission and MFA step-up.',
      },
      {
        file: 'ops/feature-flag.controller.ts',
        method: 'mutate',
        status: 'ENFORCED',
        note: 'Unified feature-flag write (submit/approve/reject/enable/disable/rollback/archive) with maker-checker and step-up.',
      },
    ],
  },

  {
    // Commercial closure: settlement application requests money movement.
    operation: 'settlement_request',
    scope: 'MERCHANT',
    requiredPermission: 'MERCHANT_OWNER',
    tenantScope: 'TENANT',
    bindings: [
      {
        file: 'settlement/settlement-center.controller.ts',
        method: 'createApplication',
        status: 'ENFORCED',
        note: 'Merchant OWNER settlement application requires an operation-bound step-up ticket.',
      },
    ],
  },
  {
    // Commercial closure: provider account upsert can alter payout/binding state.
    operation: 'provider_account_upsert',
    scope: 'MERCHANT',
    requiredPermission: 'MERCHANT_OWNER',
    tenantScope: 'TENANT',
    bindings: [
      {
        file: 'providers/merchant-provider-account.controller.ts',
        method: 'upsert',
        status: 'ENFORCED',
        note: 'Provider-neutral account upsert requires an operation-bound step-up ticket.',
      },
    ],
  },

  {
    // Platform KYB decision: permission is platform:merchant:suspend.
    // Kept separate from privilege_elevation (platform:role:manage) so the
    // registry never overstates the permission required by the route.
    operation: 'merchant_review_decision',
    scope: 'PLATFORM',
    requiredPermission: 'platform:merchant:suspend',
    tenantScope: 'CROSS_TENANT',
    bindings: [
      {
        file: 'platform/platform-operations.controller.ts',
        method: 'decideMerchantReview',
        status: 'ENFORCED',
        note: 'KYB decision: route requires platform:merchant:suspend; password re-verification in handler plus operation-bound step-up ticket.',
      },
    ],
  },
];

export function highRiskPolicyFor(operation: HighRiskOperation): HighRiskOperationPolicy {
  const policy = HIGH_RISK_OPERATION_POLICIES.find((p) => p.operation === operation);
  if (!policy) throw new Error(`HIGH_RISK_POLICY_MISSING:${operation}`);
  return policy;
}

/**
 * STEP_UP_003: named operation sets for request-body binding.
 *
 * An operation with at least one REAL handler (`status: 'ENFORCED'`) must have
 * its critical request body committed at challenge time and re-verified at
 * consume time. Operations whose bindings are ALL `NO_REAL_HANDLER` have no
 * reachable HTTP/service boundary to bind against, so they are the ONLY
 * operations allowed to issue/consume an UNBOUND ticket. This set is derived
 * from the binding matrix above rather than hand-maintained at call sites.
 */
export const STEP_UP_BODY_BINDING_REQUIRED_OPERATIONS: ReadonlySet<HighRiskOperation> = new Set(
  HIGH_RISK_OPERATION_POLICIES.filter((p) => p.bindings.some((b) => b.status === 'ENFORCED')).map(
    (p) => p.operation,
  ),
);

/** All `NO_REAL_HANDLER` operations: the explicit no-request-body allowlist. */
export const STEP_UP_NO_BODY_ALLOWED_OPERATIONS: ReadonlySet<HighRiskOperation> = new Set(
  HIGH_RISK_OPERATION_POLICIES.filter(
    (p) => p.bindings.length > 0 && p.bindings.every((b) => b.status === 'NO_REAL_HANDLER'),
  ).map((p) => p.operation),
);

export function requiresStepUpBodyBinding(operation: HighRiskOperation): boolean {
  return STEP_UP_BODY_BINDING_REQUIRED_OPERATIONS.has(operation);
}

export function assertedHighRiskOperationCount(): number {
  const declared = new Set(HIGH_RISK_OPERATIONS);
  const mapped = new Set(HIGH_RISK_OPERATION_POLICIES.map((p) => p.operation));
  if (declared.size !== mapped.size || [...declared].some((op) => !mapped.has(op))) {
    throw new Error('HIGH_RISK_POLICY_OPERATION_MISMATCH');
  }
  // The two binding sets must partition the declared operations exactly: a
  // missing entry would silently turn a high-risk operation into UNBOUND.
  const partition = new Set([
    ...STEP_UP_BODY_BINDING_REQUIRED_OPERATIONS,
    ...STEP_UP_NO_BODY_ALLOWED_OPERATIONS,
  ]);
  if (
    partition.size !== declared.size ||
    [...declared].some((op) => !partition.has(op)) ||
    [...STEP_UP_BODY_BINDING_REQUIRED_OPERATIONS].some((op) =>
      STEP_UP_NO_BODY_ALLOWED_OPERATIONS.has(op),
    )
  ) {
    throw new Error('HIGH_RISK_BINDING_SET_MISMATCH');
  }
  return declared.size;
}
