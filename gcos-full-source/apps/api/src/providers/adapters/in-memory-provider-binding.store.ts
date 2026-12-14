import { Injectable } from '@nestjs/common';
import { newUlid } from '@gcos/shared';
import type {
  ActivateBindingInput,
  InsertTransactionBindingInput,
  InsertWebhookEventInput,
  ProviderBindingStore,
  UpsertMerchantAccountInput,
} from '../provider-binding.store';
import type { MerchantProviderAccountView, ProviderBindingView } from '../provider.types';

/** Default isolated memory store. No real Provider or money state is held. */
@Injectable()
export class InMemoryProviderBindingStore implements ProviderBindingStore {
  private readonly accounts = new Map<string, MerchantProviderAccountView>();
  private readonly bindings = new Map<string, ProviderBindingView>();
  private readonly transactionBindings = new Set<string>();
  private readonly webhookEvents = new Set<string>();

  async upsertMerchantAccount(
    input: UpsertMerchantAccountInput,
  ): Promise<MerchantProviderAccountView> {
    const previous = this.accounts.get(input.tenantId);
    const view: MerchantProviderAccountView = {
      tenantId: input.tenantId,
      providerId: input.providerId,
      providerAccountId: input.providerAccountId,
      gcosMerchantId: input.gcosMerchantId,
      legalEntityType: input.legalEntityType,
      countryCode: input.countryCode,
      onboardingStatus: input.onboardingStatus ?? previous?.onboardingStatus ?? 'NOT_STARTED',
      verificationStatus: input.verificationStatus ?? previous?.verificationStatus ?? 'UNKNOWN',
      paymentActivationStatus:
        input.paymentActivationStatus ?? previous?.paymentActivationStatus ?? 'NOT_CONFIGURED',
      payoutEligibilityStatus:
        input.payoutEligibilityStatus ?? previous?.payoutEligibilityStatus ?? 'NOT_CONFIGURED',
      restrictedCapability: input.restrictedCapability ?? previous?.restrictedCapability ?? null,
      providerLastVerifiedAt:
        input.providerLastVerifiedAt ?? previous?.providerLastVerifiedAt ?? null,
      providerStatusSource: input.providerStatusSource ?? 'UNVERIFIED',
      statusReason: input.statusReason ?? previous?.statusReason ?? null,
      updatedAt: new Date().toISOString(),
    };
    this.accounts.set(input.tenantId, view);
    return view;
  }

  async getMerchantAccount(tenantId: string): Promise<MerchantProviderAccountView | null> {
    return this.accounts.get(tenantId) ?? null;
  }

  async activateBinding(input: ActivateBindingInput): Promise<ProviderBindingView> {
    for (const [id, binding] of this.bindings.entries()) {
      if (binding.tenantId === input.tenantId && binding.status === 'ACTIVE') {
        this.bindings.set(id, { ...binding, status: 'RETIRED' });
      }
    }
    const view: ProviderBindingView = {
      bindingId: newUlid(),
      tenantId: input.tenantId,
      gcosMerchantId: input.gcosMerchantId,
      providerId: input.providerId,
      providerAccountId: input.providerAccountId,
      status: 'ACTIVE',
      environment: input.environment,
    };
    this.bindings.set(view.bindingId, view);
    return view;
  }

  async getActiveBinding(tenantId: string): Promise<ProviderBindingView | null> {
    for (const binding of this.bindings.values()) {
      if (binding.tenantId === tenantId && binding.status === 'ACTIVE') return binding;
    }
    return null;
  }

  async resolveTenantByProviderAccount(
    providerId: string,
    providerAccountId: string,
  ): Promise<string | null> {
    for (const account of this.accounts.values()) {
      if (account.providerId === providerId && account.providerAccountId === providerAccountId) {
        return account.tenantId;
      }
    }
    return null;
  }

  async insertTransactionBinding(
    input: InsertTransactionBindingInput,
  ): Promise<{ bindingId: string }> {
    const key = `${input.tenantId}:${input.orderId ?? ''}:${input.paymentIntentId ?? ''}`;
    if (this.transactionBindings.has(key)) {
      throw new Error('PROVIDER_TRANSACTION_BINDING_DUPLICATE');
    }
    this.transactionBindings.add(key);
    return { bindingId: input.bindingId };
  }

  async insertWebhookEvent(
    input: InsertWebhookEventInput,
  ): Promise<{ duplicate: boolean; eventId: string }> {
    const key = `${input.providerId}:${input.event.providerEventId}`;
    if (this.webhookEvents.has(key))
      return { duplicate: true, eventId: input.event.providerEventId };
    this.webhookEvents.add(key);
    return { duplicate: false, eventId: input.event.providerEventId };
  }
}
