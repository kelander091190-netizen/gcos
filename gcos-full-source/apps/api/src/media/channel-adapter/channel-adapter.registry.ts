import { Inject, Injectable } from '@nestjs/common';
import type { ChannelAdapter } from './channel-adapter.port';
import { MockChannelAdapter } from './mock-channel.adapter';

/**
 * Resolves a provider code (from public.media_channel_provider) to its adapter.
 * Only the deterministic Mock adapter is registered in this phase: every seeded
 * provider code starts with `mock_`. Unknown / real provider codes return null
 * and the worker records PROVIDER_UNSUPPORTED (fail-closed, no fake success).
 */
@Injectable()
export class ChannelAdapterRegistry {
  constructor(@Inject(MockChannelAdapter) private readonly mock: MockChannelAdapter) {}

  get(providerCode: string): ChannelAdapter | null {
    if (typeof providerCode === 'string' && providerCode.startsWith('mock_')) {
      return this.mock;
    }
    return null;
  }

  registerFor(providerCode: string): ChannelAdapter | null {
    return this.get(providerCode);
  }

  describe(): { adapters: Array<{ code: string; providers: string[] }> } {
    return { adapters: [{ code: this.mock.code, providers: ['mock_*'] }] };
  }
}

export { MockChannelAdapter };
export * from './channel-adapter.port';
