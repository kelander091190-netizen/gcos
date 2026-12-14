import type {
  MerchantProviderAccountView,
  ProviderBindingView,
  ProviderEnvironment,
  ProviderId,
  ProviderWebhookAuditRecord,
  VerifiedProviderEvent,
} from './provider.types';

export const PROVIDER_BINDING_STORE = 'PROVIDER_BINDING_STORE';

/**
 * Phase33 webhook audit port. Persistence structure is intentionally defined
 * here in binding-store style WITHOUT a migration in this work item. The
 * migration requirement is registered in reports/B_PROVIDER.md for the lead.
 */
export const PROVIDER_WEBHOOK_AUDIT_STORE = 'PROVIDER_WEBHOOK_AUDIT_STORE';

export interface ProviderWebhookAuditStore {
  append(record: ProviderWebhookAuditRecord): Promise<void>;
  listByProviderEvent(
    providerId: ProviderId,
    providerEventId: string,
  ): Promise<readonly ProviderWebhookAuditRecord[]>;
}

export interface UpsertMerchantAccountInput {
  readonly tenantId: string;
  readonly providerId: ProviderId;
  readonly providerAccountId: string;
  readonly gcosMerchantId: string;
  readonly legalEntityType: string;
  readonly countryCode: string;
  readonly onboardingStatus?: string;
  readonly verificationStatus?: string;
  readonly paymentActivationStatus?: string;
  readonly payoutEligibilityStatus?: string;
  readonly restrictedCapability?: string | null;
  readonly providerLastVerifiedAt?: string | null;
  readonly providerStatusSource?: string;
  readonly statusReason?: string | null;
  readonly actorId: string;
}

export interface ActivateBindingInput {
  readonly tenantId: string;
  readonly gcosMerchantId: string;
  readonly providerId: ProviderId;
  readonly providerAccountId: string;
  readonly environment: ProviderEnvironment;
  readonly evidenceSha256: string;
  readonly actorId: string;
}

export interface InsertTransactionBindingInput {
  readonly tenantId: string;
  readonly orderId?: string;
  readonly paymentIntentId?: string;
  readonly bindingId: string;
  readonly providerId: ProviderId;
  readonly providerAccountId: string;
  readonly providerPaymentReference?: string;
}

export interface InsertWebhookEventInput {
  readonly event: VerifiedProviderEvent;
  readonly tenantId: string;
  readonly providerId: ProviderId;
}

export interface ProviderBindingStore {
  upsertMerchantAccount(input: UpsertMerchantAccountInput): Promise<MerchantProviderAccountView>;
  getMerchantAccount(tenantId: string): Promise<MerchantProviderAccountView | null>;
  activateBinding(input: ActivateBindingInput): Promise<ProviderBindingView>;
  getActiveBinding(tenantId: string): Promise<ProviderBindingView | null>;
  resolveTenantByProviderAccount(
    providerId: ProviderId,
    providerAccountId: string,
  ): Promise<string | null>;
  insertTransactionBinding(input: InsertTransactionBindingInput): Promise<{ bindingId: string }>;
  insertWebhookEvent(
    input: InsertWebhookEventInput,
  ): Promise<{ duplicate: boolean; eventId: string }>;
}
