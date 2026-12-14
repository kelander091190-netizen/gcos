import { Injectable } from '@nestjs/common';
import type { ProviderWebhookAuditStore } from '../provider-binding.store';
import type { ProviderId, ProviderWebhookAuditRecord } from '../provider.types';

/** Isolated, non-authoritative audit log. Never money or payment authority. */
@Injectable()
export class InMemoryWebhookAuditStore implements ProviderWebhookAuditStore {
  private readonly records: ProviderWebhookAuditRecord[] = [];

  async append(record: ProviderWebhookAuditRecord): Promise<void> {
    this.records.push(record);
  }

  async listByProviderEvent(
    providerId: ProviderId,
    providerEventId: string,
  ): Promise<readonly ProviderWebhookAuditRecord[]> {
    return this.records.filter(
      (r) => r.providerId === providerId && r.providerEventId === providerEventId,
    );
  }
}
