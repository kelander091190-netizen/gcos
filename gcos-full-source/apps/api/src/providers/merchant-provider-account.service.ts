import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PROVIDER_BINDING_STORE, type ProviderBindingStore } from './provider-binding.store';
import { ProviderCapabilityUnavailable, ProviderRegistry } from './provider-registry';
import { apiError } from '../common/api-error';
import type {
  CapabilityDescriptor,
  MerchantProviderAccountView,
  ProviderBindingView,
  ProviderCapability,
  ProviderId,
} from './provider.types';

const LEGAL_ENTITY_TYPES = [
  'MAINLAND_CHINA_NATURAL_PERSON',
  'MAINLAND_CHINA_INDIVIDUAL_BUSINESS',
  'MAINLAND_CHINA_COMPANY',
  'HONG_KONG_OR_OTHER_COMPANY',
  'OTHER_PROVIDER_APPROVED_LOCAL_ENTITY',
] as const;

function fail(
  code: Parameters<typeof apiError>[0],
  message: string,
  op: string,
  status: 400 | 403 | 404 | 409 = 400,
): never {
  const e = apiError(code, message, op);
  if (status === 403) throw new ForbiddenException(e);
  if (status === 404) throw new NotFoundException(e);
  if (status === 409) throw new ConflictException(e);
  throw new BadRequestException(e);
}

@Injectable()
export class MerchantProviderAccountService {
  constructor(
    @Inject(PROVIDER_BINDING_STORE) private readonly store: ProviderBindingStore,
    private readonly registry: ProviderRegistry,
  ) {}

  async upsertAccount(input: {
    tenantId: string;
    actorId: string;
    providerId: ProviderId;
    providerAccountId: string;
    gcosMerchantId: string;
    legalEntityType: string;
    countryCode: string;
    onboardingStatus?: string;
    verificationStatus?: string;
    paymentActivationStatus?: string;
    payoutEligibilityStatus?: string;
    restrictedCapability?: string | null;
    providerLastVerifiedAt?: string | null;
    providerStatusSource?: string;
    statusReason?: string | null;
  }): Promise<MerchantProviderAccountView> {
    if (input.providerId !== 'airwallex') {
      fail(
        'PROVIDER_NOT_CONFIGURED',
        'Only airwallex is registered in Phase 11',
        'provider.account.upsert',
      );
    }
    if (!(LEGAL_ENTITY_TYPES as readonly string[]).includes(input.legalEntityType)) {
      fail('OPS_INVALID_INPUT', 'Unknown legal entity type', 'provider.account.upsert');
    }
    if (
      !input.providerAccountId.trim() ||
      !input.gcosMerchantId.trim() ||
      !input.countryCode.trim()
    ) {
      fail(
        'OPS_INVALID_INPUT',
        'providerAccountId, gcosMerchantId and countryCode are required',
        'provider.account.upsert',
      );
    }
    if (input.providerId === 'airwallex' && input.legalEntityType !== 'MAINLAND_CHINA_COMPANY') {
      input.statusReason =
        input.statusReason ??
        'PENDING_PROVIDER_CONFIRMATION: entity eligibility not confirmed by Airwallex';
    }
    // Phase 17 P1 / RISK-05: Provider-authoritative state is NEVER accepted from
    // a merchant client request. All such fields are overwritten server-side
    // with fail-closed defaults; only a trusted Provider event (not connected)
    // may advance them. This prevents a STAFF/FINANCE member from self-declaring
    // VERIFIED/ACTIVE to influence settlement eligibility.
    return this.store.upsertMerchantAccount({
      ...input,
      onboardingStatus: 'PENDING_PROVIDER_CONFIRMATION',
      verificationStatus: 'UNKNOWN',
      paymentActivationStatus: 'NOT_CONFIGURED',
      payoutEligibilityStatus: 'NOT_CONFIGURED',
      providerStatusSource: 'PROVIDER_SUBMISSION_UNVERIFIED',
      providerLastVerifiedAt: null,
      actorId: input.actorId,
    });
  }

  async getAccount(tenantId: string): Promise<MerchantProviderAccountView> {
    const account = await this.store.getMerchantAccount(tenantId);
    if (!account)
      fail('NOT_FOUND', 'Provider merchant account not found', 'provider.account.get', 404);
    return account;
  }

  async activateBinding(input: {
    tenantId: string;
    actorId: string;
    providerId: ProviderId;
    providerAccountId: string;
    environment: 'SANDBOX' | 'LIVE';
    evidenceSha256: string;
  }): Promise<ProviderBindingView> {
    if (input.environment === 'LIVE') {
      fail(
        'PROVIDER_NOT_CONFIGURED',
        'LIVE Provider environment is not authorized',
        'provider.binding.activate',
        403,
      );
    }
    if (!/^[0-9a-f]{64}$/.test(input.evidenceSha256)) {
      fail(
        'OPS_INVALID_INPUT',
        'evidenceSha256 must be a canonical SHA-256 digest',
        'provider.binding.activate',
      );
    }
    const account = await this.store.getMerchantAccount(input.tenantId);
    if (
      !account ||
      account.providerId !== input.providerId ||
      account.providerAccountId !== input.providerAccountId
    ) {
      fail(
        'PROVIDER_BINDING_REQUIRED',
        'Provider account does not belong to this tenant',
        'provider.binding.activate',
        409,
      );
    }
    return this.store.activateBinding({
      ...input,
      gcosMerchantId: account.gcosMerchantId,
    });
  }

  async getActiveBinding(tenantId: string): Promise<ProviderBindingView> {
    const binding = await this.store.getActiveBinding(tenantId);
    if (!binding)
      fail('PROVIDER_BINDING_REQUIRED', 'No active Provider binding', 'provider.binding.get', 409);
    return binding;
  }

  async getCapabilities(providerId: ProviderId): Promise<{
    providerId: ProviderId;
    capabilities: Readonly<Partial<Record<ProviderCapability, CapabilityDescriptor>>>;
  }> {
    const adapter = this.registry.getAdapter(providerId);
    return { providerId, capabilities: adapter.getCapabilities() };
  }

  async assertCapability(
    tenantId: string,
    providerId: ProviderId,
    capability: ProviderCapability,
  ): Promise<{ allowed: false; code: string } | { allowed: true; bindingId: string }> {
    try {
      const resolved = await this.registry.resolveForCapability(tenantId, providerId, capability);
      return { allowed: true, bindingId: resolved.bindingId };
    } catch (error) {
      if (error instanceof ProviderCapabilityUnavailable) {
        return { allowed: false, code: error.code };
      }
      throw error;
    }
  }
}
