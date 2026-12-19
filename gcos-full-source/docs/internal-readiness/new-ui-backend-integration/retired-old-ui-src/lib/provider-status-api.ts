/**
 * Phase 12 — read-only merchant Provider status API client.
 *
 * Transport only. Tenant/actor are derived from the httpOnly merchant session
 * cookie by the server (SessionGuard); this module computes no identity, no
 * permission and no money value. Missing/unknown endpoints surface as
 * "no data / needs permission" instead of being filled with invented values.
 */
import { opsCall, OpsApiError } from './ops-api';

/** GET /merchant/onboarding/provider-status (display-only, INTERNAL_SIMULATION). */
export interface ProviderOnboardingStatusView {
  status: string;
  statusSource: string;
  updatedAt: string | null;
}

/** GET /merchant/provider-account. No balance fields exist in this contract. */
export interface MerchantProviderAccountView {
  tenantId: string;
  providerId: string;
  providerAccountId: string;
  gcosMerchantId: string;
  legalEntityType: string;
  countryCode: string;
  onboardingStatus: string;
  verificationStatus: string;
  paymentActivationStatus: string;
  payoutEligibilityStatus: string;
  restrictedCapability: string | null;
  providerLastVerifiedAt: string | null;
  providerStatusSource: string;
  statusReason: string | null;
  updatedAt: string;
}

/** GET /merchant/provider-account/binding. */
export interface ProviderBindingView {
  bindingId: string;
  tenantId: string;
  gcosMerchantId: string;
  providerId: string;
  providerAccountId: string;
  status: 'DRAFT' | 'ACTIVE' | 'SUSPENDED' | 'RETIRED' | string;
  environment: 'SANDBOX' | 'LIVE' | string;
}

/** GET /merchant/provider-account/capabilities (fail-closed descriptors). */
export interface CapabilityDescriptor {
  status: string;
  contractVersion: string;
  supportedCorridors: readonly string[];
  supportedCurrencies: readonly string[];
  supportedPaymentMethods: readonly string[];
  reason?: string;
}
export interface ProviderCapabilitiesView {
  providerId: string;
  capabilities: Readonly<Record<string, CapabilityDescriptor | undefined>>;
}

export const PROVIDER_READ_ONLY_NOTICE =
  'Provider 状态为 GCOS 内部只读观察值（INTERNAL_SIMULATION），不代表真实第三方核验、支付、结算或可提现余额。';

/** These codes mean "no record / not enabled", not an operational failure. */
const NO_DATA_CODES: ReadonlySet<string> = new Set(['NOT_FOUND', 'PROVIDER_BINDING_REQUIRED']);

export function isProviderNoDataError(error: OpsApiError): boolean {
  return NO_DATA_CODES.has(error.code);
}

export type ProviderReadResult<T> =
  { ok: true; data: T } | { ok: false; error: OpsApiError; noData: boolean };

async function asResult<T>(call: () => Promise<T>): Promise<ProviderReadResult<T>> {
  try {
    return { ok: true, data: await call() };
  } catch (error) {
    const e =
      error instanceof OpsApiError
        ? error
        : new OpsApiError(String(error), { status: 0, code: 'INTERNAL_ERROR', retryable: false });
    return { ok: false, error: e, noData: isProviderNoDataError(e) };
  }
}

export const providerStatusApi = {
  onboardingStatus: (): Promise<ProviderOnboardingStatusView> =>
    opsCall<ProviderOnboardingStatusView>('/merchant/onboarding/provider-status'),
  account: (): Promise<MerchantProviderAccountView> =>
    opsCall<MerchantProviderAccountView>('/merchant/provider-account'),
  binding: (): Promise<ProviderBindingView> =>
    opsCall<ProviderBindingView>('/merchant/provider-account/binding'),
  capabilities: (): Promise<ProviderCapabilitiesView> =>
    opsCall<ProviderCapabilitiesView>('/merchant/provider-account/capabilities'),
};

/** Result-returning aliases for page-level loading/empty/error/retry handling. */
export const providerStatusResult = {
  onboardingStatus: () => asResult(() => providerStatusApi.onboardingStatus()),
  account: () => asResult(() => providerStatusApi.account()),
  binding: () => asResult(() => providerStatusApi.binding()),
  capabilities: () => asResult(() => providerStatusApi.capabilities()),
};
