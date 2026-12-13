/**
 * Phase 11 provider-neutral abstractions. These are GCOS-internal names and
 * MUST NOT mirror any Provider-proprietary payload. No capability here grants
 * payment, settlement, payout or merchant balance authority by itself.
 */

export type ProviderId =
  | 'airwallex'
  | 'stripe_connect'
  | 'adyen_for_platforms'
  | 'checkout_com'
  | 'mainland_compliant_cross_border'
  | 'third_party_mor'
  | (string & {});

export type ProviderEnvironment = 'SANDBOX' | 'LIVE';

/**
 * Phase33 execution mode. A MOCK adapter is a deterministic local simulator;
 * it never represents a real Provider, real funds or authoritative state.
 */
export type ProviderMode = 'MOCK' | 'LIVE';

export const PROVIDER_CAPABILITIES = [
  'MERCHANT_ACCOUNT',
  'ONBOARDING',
  'VERIFICATION',
  'PAYMENT_CAPABILITY',
  'PAYMENT',
  'REFUND',
  'DISPUTE',
  'PAYOUT',
  'WEBHOOK',
  'RECONCILIATION',
] as const;

export type ProviderCapability = (typeof PROVIDER_CAPABILITIES)[number];

export type CapabilityStatus =
  | 'ENABLED'
  | 'DISABLED'
  | 'NOT_CONFIGURED'
  | 'UNSUPPORTED_BY_PROVIDER'
  | 'PENDING_PROVIDER_CONFIRMATION'
  | 'RESTRICTED'
  | 'UNKNOWN';

/**
 * Phase33 task-book §5.2 capability-declaration coverage. These are the
 * dimensions every Provider declaration must be able to express. None of the
 * values here grant authority by themselves: they are descriptive. The only
 * permitted values in this phase are fail-closed ones (never ENABLED).
 */
export const CAPABILITY_DIMENSIONS = [
  'SUPPORTED_COUNTRIES',
  'MERCHANT_ENTITY_TYPES',
  'PLATFORM_MODE',
  'CONNECTED_ACCOUNT',
  'PROFIT_SHARING',
  'REFUND',
  'PARTIAL_REFUND',
  'DISPUTE_NOTIFICATION',
  'RECONCILIATION_FILE',
  'AUTO_SETTLEMENT',
  'ENVIRONMENT',
  'ENABLEMENT_STATUS',
] as const;

export type CapabilityDimension = (typeof CAPABILITY_DIMENSIONS)[number];

/** Fail-closed dimension state. ENABLED is deliberately excluded by type. */
export type CapabilityDimensionStatus =
  'PENDING_PROVIDER_CONFIRMATION' | 'DISABLED' | 'UNSUPPORTED_BY_PROVIDER';

/** Narrow status used for environment/enablement dimensions in this phase. */
export type CapabilityEnvironmentStatus = 'SANDBOX_ONLY' | 'DISABLED' | 'NOT_LIVE';
export type CapabilityEnablementStatus =
  'PENDING_PROVIDER_CONFIRMATION' | 'DISABLED' | 'UNSUPPORTED_BY_PROVIDER';

export interface CapabilityDimensionSet {
  readonly supportedCountries: CapabilityDimensionStatus;
  readonly merchantEntityTypes: CapabilityDimensionStatus;
  readonly platformMode: CapabilityDimensionStatus;
  readonly connectedAccount: CapabilityDimensionStatus;
  readonly profitSharing: CapabilityDimensionStatus;
  readonly refund: CapabilityDimensionStatus;
  readonly partialRefund: CapabilityDimensionStatus;
  readonly disputeNotification: CapabilityDimensionStatus;
  readonly reconciliationFile: CapabilityDimensionStatus;
  readonly autoSettlement: CapabilityDimensionStatus;
  readonly environment: CapabilityEnvironmentStatus;
  readonly enablementStatus: CapabilityEnablementStatus;
}

export type ProviderFailureCode =
  | 'NOT_CONFIGURED'
  | 'UNSUPPORTED_BY_PROVIDER'
  | 'PENDING_PROVIDER_CONFIRMATION'
  | 'PROVIDER_RESTRICTED'
  | 'BINDING_MISMATCH'
  | 'EVIDENCE_MISMATCH'
  | 'IDEMPOTENCY_CONFLICT'
  | 'PROVIDER_TIMEOUT_UNKNOWN'
  | 'PROVIDER_ERROR'
  | 'INVALID_ARGUMENT';

export interface ProviderError {
  readonly code: ProviderFailureCode;
  readonly providerId: ProviderId;
  readonly capability: ProviderCapability;
  readonly bindingId?: string;
  readonly providerReference?: string;
  readonly retryable: boolean;
  readonly authoritative: false;
  readonly message: string;
}

export interface ProviderEvidence {
  readonly providerId: ProviderId;
  readonly bindingId: string;
  readonly source: 'RETRIEVE' | 'WEBHOOK' | 'REPORT';
  readonly externalReference: string;
  readonly payloadSha256: string;
  readonly observedAt: string;
  readonly authoritative: boolean;
}

export type ProviderResult<T> =
  | { readonly ok: true; readonly value: T; readonly evidence: ProviderEvidence }
  | { readonly ok: false; readonly error: ProviderError };

export interface CapabilityDescriptor {
  readonly status: CapabilityStatus;
  readonly contractVersion: string;
  readonly supportedCorridors: readonly string[];
  readonly supportedCurrencies: readonly string[];
  readonly supportedPaymentMethods: readonly string[];
  readonly reason?: string;
  /**
   * Phase33 §5.2 dimension coverage. Optional for backwards compatibility with
   * Phase11 descriptors; the pure query in capability-declaration.ts always
   * materialises a complete, fail-closed set on read.
   */
  readonly dimensions?: CapabilityDimensionSet;
}

/** Fully materialised, fail-closed capability view returned by the pure query. */
export interface CapabilityDeclarationView extends CapabilityDescriptor {
  readonly capability: ProviderCapability;
  readonly dimensions: CapabilityDimensionSet;
  /** True when no dimension and no status claims ENABLED. Always true in this phase. */
  readonly failClosed: true;
  /** Execution mode of the adapter that produced the declaration (never LIVE here). */
  readonly mode: ProviderMode;
}

export interface ProviderAdapterBase {
  readonly providerId: ProviderId;
  readonly environment: ProviderEnvironment;
  getCapabilities(): Readonly<Partial<Record<ProviderCapability, CapabilityDescriptor>>>;
}

export interface MerchantAccountPort {
  getMerchantAccount(input: {
    readonly tenantId: string;
    readonly bindingId: string;
  }): Promise<ProviderResult<ProviderMerchantAccountSnapshot>>;
}

export interface OnboardingPort {
  createOnboardingSession(input: {
    readonly tenantId: string;
    readonly bindingId: string;
    readonly returnUrl?: string;
  }): Promise<
    ProviderResult<{
      readonly sessionReference: string;
      readonly status: 'PENDING_PROVIDER_CONFIRMATION';
    }>
  >;
}

export interface VerificationPort {
  getVerificationStatus(input: {
    readonly tenantId: string;
    readonly bindingId: string;
  }): Promise<ProviderResult<ProviderVerificationSnapshot>>;
}

export interface PaymentCapabilityPort {
  getPaymentCapability(input: {
    readonly tenantId: string;
    readonly bindingId: string;
  }): Promise<ProviderResult<ProviderPaymentCapabilitySnapshot>>;
}

export interface WebhookPort {
  verifyWebhook(input: {
    readonly rawPayload: string;
    readonly headers: Readonly<Record<string, string | string[] | undefined>>;
  }): Promise<ProviderResult<VerifiedProviderEvent>>;
}

/**
 * Phase33 §5.2 local execution ports. These are MOCK-only in this phase: all
 * results are explicitly non-authoritative and require provider retrieve / a
 * verified webhook before any internal payment or refund state changes.
 */
export interface ProviderPaymentAttempt {
  readonly tenantId: string;
  readonly bindingId: string;
  readonly paymentIntentId: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly idempotencyKey: string;
}

export interface ProviderPaymentSnapshot {
  readonly paymentReference: string;
  readonly status: 'PENDING_PROVIDER_CONFIRMATION';
  readonly amountMinor: number;
  readonly currency: string;
  readonly mode: ProviderMode;
  readonly environment: ProviderEnvironment;
  readonly authoritative: false;
}

export interface ProviderRefundAttempt {
  readonly tenantId: string;
  readonly bindingId: string;
  readonly paymentReference: string;
  readonly refundId: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly idempotencyKey: string;
}

export interface ProviderRefundSnapshot {
  readonly refundReference: string;
  readonly status: 'PENDING_PROVIDER_CONFIRMATION';
  readonly amountMinor: number;
  readonly currency: string;
  readonly mode: ProviderMode;
  readonly environment: ProviderEnvironment;
  readonly authoritative: false;
}

export interface PaymentExecutionPort {
  createPayment(input: ProviderPaymentAttempt): Promise<ProviderResult<ProviderPaymentSnapshot>>;
  getPayment(input: {
    readonly tenantId: string;
    readonly bindingId: string;
    readonly paymentReference: string;
  }): Promise<ProviderResult<ProviderPaymentSnapshot>>;
}

export interface RefundExecutionPort {
  requestRefund(input: ProviderRefundAttempt): Promise<ProviderResult<ProviderRefundSnapshot>>;
  getRefund(input: {
    readonly tenantId: string;
    readonly bindingId: string;
    readonly refundReference: string;
  }): Promise<ProviderResult<ProviderRefundSnapshot>>;
}

/** Verified webhook envelope enriched by the service layer with audit metadata. */
export interface ProviderWebhookAuditRecord {
  readonly providerId: ProviderId;
  readonly providerEventId: string;
  readonly eventType: string;
  readonly tenantId: string | null;
  readonly signatureVerified: boolean;
  readonly duplicate: boolean;
  /** Processing status of the intake attempt. */
  readonly processingStatus:
    'SIGNATURE_REJECTED' | 'TENANT_UNRESOLVED' | 'RECORDED_PENDING_REVIEW' | 'DUPLICATE_SUPPRESSED';
  /** Internal payment/binding reference linked to this event, when resolvable. */
  readonly associatedPaymentReference: string | null;
  readonly payloadSha256: string;
  readonly authoritative: false;
  readonly observedAt: string;
}

export interface PayoutPort {
  getPayoutStatus(input: {
    readonly tenantId: string;
    readonly bindingId: string;
    readonly payoutReference: string;
  }): Promise<ProviderResult<{ readonly status: 'PENDING_PROVIDER_CONFIRMATION' }>>;
}

export interface ReconciliationPort {
  getReconciliationReport(input: {
    readonly tenantId: string;
    readonly bindingId: string;
    readonly reportDate: string;
  }): Promise<
    ProviderResult<{
      readonly reportReference: string;
      readonly status: 'PENDING_PROVIDER_CONFIRMATION';
    }>
  >;
}

export type ProviderAdapter = ProviderAdapterBase &
  Partial<
    MerchantAccountPort &
      OnboardingPort &
      VerificationPort &
      PaymentCapabilityPort &
      WebhookPort &
      PaymentExecutionPort &
      RefundExecutionPort &
      PayoutPort &
      ReconciliationPort
  >;

/** MOCK execution mode marker carried by every local-simulator artifact. */
export interface ProviderModeMarker {
  readonly mode: ProviderMode;
  readonly authoritative: false;
}

export interface ProviderMerchantAccountSnapshot {
  readonly providerAccountId: string;
  readonly status: 'UNKNOWN' | 'ENABLED' | 'RESTRICTED' | 'REJECTED';
  readonly verificationStatus: 'UNKNOWN' | 'VERIFIED' | 'RESTRICTED' | 'REJECTED';
  readonly paymentActivationStatus:
    'NOT_CONFIGURED' | 'PENDING_PROVIDER_CONFIRMATION' | 'ENABLED' | 'RESTRICTED';
}

export interface ProviderVerificationSnapshot {
  readonly status:
    'UNKNOWN' | 'PENDING_PROVIDER_CONFIRMATION' | 'VERIFIED' | 'RESTRICTED' | 'REJECTED';
  readonly lastVerifiedAt: string | null;
}

export interface ProviderPaymentCapabilitySnapshot {
  readonly status:
    'NOT_CONFIGURED' | 'PENDING_PROVIDER_CONFIRMATION' | 'ENABLED' | 'RESTRICTED' | 'DISABLED';
}

export interface VerifiedProviderEvent {
  readonly providerEventId: string;
  readonly eventType: string;
  readonly providerAccountId: string;
  readonly payloadSha256: string;
  readonly sequenceHint: string | null;
  readonly observedAt: string;
}

export interface ProviderResolution<C extends ProviderCapability> {
  readonly adapter: ProviderAdapter;
  readonly capability: C;
  readonly descriptor: CapabilityDescriptor;
  readonly bindingId: string;
  readonly providerAccountId: string;
}

export interface ProviderBindingView {
  readonly bindingId: string;
  readonly tenantId: string;
  readonly gcosMerchantId: string;
  readonly providerId: ProviderId;
  readonly providerAccountId: string;
  readonly status: 'DRAFT' | 'ACTIVE' | 'SUSPENDED' | 'RETIRED';
  readonly environment: ProviderEnvironment;
}

export interface MerchantProviderAccountView {
  readonly tenantId: string;
  readonly providerId: ProviderId;
  readonly providerAccountId: string;
  readonly gcosMerchantId: string;
  readonly legalEntityType: string;
  readonly countryCode: string;
  readonly onboardingStatus: string;
  readonly verificationStatus: string;
  readonly paymentActivationStatus: string;
  readonly payoutEligibilityStatus: string;
  readonly restrictedCapability: string | null;
  readonly providerLastVerifiedAt: string | null;
  readonly providerStatusSource: string;
  readonly statusReason: string | null;
  readonly updatedAt: string;
}
