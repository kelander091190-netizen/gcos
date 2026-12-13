import { Inject, Injectable, Optional } from '@nestjs/common';
import { AirwallexAdapter } from './adapters/airwallex.adapter';
import { MockSandboxAdapter } from './adapters/mock-sandbox.adapter';
import { PROVIDER_BINDING_STORE, type ProviderBindingStore } from './provider-binding.store';
import type {
  ProviderAdapter,
  ProviderCapability,
  ProviderId,
  ProviderResolution,
} from './provider.types';

export class ProviderCapabilityUnavailable extends Error {
  constructor(
    readonly code:
      | 'NOT_CONFIGURED'
      | 'PENDING_PROVIDER_CONFIRMATION'
      | 'UNSUPPORTED_BY_PROVIDER'
      | 'PROVIDER_RESTRICTED'
      | 'BINDING_MISMATCH',
    message: string,
  ) {
    super(message);
  }
}

/** Thin registry: no automatic Provider routing, no fallback on failure. */
@Injectable()
export class ProviderRegistry {
  private readonly adapters: ReadonlyMap<ProviderId, ProviderAdapter>;

  constructor(
    // Explicit token: identical to the implicit type token Nest emits under tsc,
    // but also resolvable when constructor metadata is absent (esbuild/SWC test runs).
    @Inject(AirwallexAdapter) airwallex: AirwallexAdapter,
    @Inject(PROVIDER_BINDING_STORE) private readonly store: ProviderBindingStore,
    @Optional() @Inject(MockSandboxAdapter) mockSandbox?: MockSandboxAdapter,
  ) {
    const entries: [ProviderId, ProviderAdapter][] = [[airwallex.providerId, airwallex]];
    if (mockSandbox && mockSandbox.environment !== 'LIVE') {
      entries.push([mockSandbox.providerId, mockSandbox]);
    }
    this.adapters = new Map<ProviderId, ProviderAdapter>(entries);
  }

  getAdapter(providerId: ProviderId): ProviderAdapter {
    const adapter = this.adapters.get(providerId);
    if (!adapter) {
      throw new ProviderCapabilityUnavailable('UNSUPPORTED_BY_PROVIDER', 'PROVIDER_NOT_REGISTERED');
    }
    if (adapter.environment === 'LIVE') {
      throw new ProviderCapabilityUnavailable('NOT_CONFIGURED', 'PROVIDER_LIVE_DISABLED');
    }
    return adapter;
  }

  async resolveForCapability(
    tenantId: string,
    providerId: ProviderId,
    capability: ProviderCapability,
  ): Promise<ProviderResolution<ProviderCapability>> {
    const adapter = this.getAdapter(providerId);
    const descriptor = adapter.getCapabilities()[capability];
    if (!descriptor) {
      throw new ProviderCapabilityUnavailable(
        'UNSUPPORTED_BY_PROVIDER',
        'PROVIDER_CAPABILITY_NOT_IMPLEMENTED',
      );
    }
    if (descriptor.status !== 'ENABLED') {
      throw new ProviderCapabilityUnavailable(
        descriptor.status === 'RESTRICTED'
          ? 'PROVIDER_RESTRICTED'
          : 'PENDING_PROVIDER_CONFIRMATION',
        `PROVIDER_CAPABILITY_${descriptor.status}`,
      );
    }
    const binding = await this.store.getActiveBinding(tenantId);
    if (!binding || binding.providerId !== providerId) {
      throw new ProviderCapabilityUnavailable('BINDING_MISMATCH', 'PROVIDER_BINDING_REQUIRED');
    }
    if (binding.environment !== adapter.environment) {
      throw new ProviderCapabilityUnavailable('BINDING_MISMATCH', 'PROVIDER_ENVIRONMENT_MISMATCH');
    }
    return {
      adapter,
      capability,
      descriptor,
      bindingId: binding.bindingId,
      providerAccountId: binding.providerAccountId,
    };
  }
}
