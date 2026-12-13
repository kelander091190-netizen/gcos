import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Optional,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { AirwallexAdapter } from './adapters/airwallex.adapter';
import { MockSandboxAdapter } from './adapters/mock-sandbox.adapter';
import { InMemoryWebhookAuditStore } from './adapters/in-memory-webhook-audit.store';
import {
  PROVIDER_BINDING_STORE,
  PROVIDER_WEBHOOK_AUDIT_STORE,
  type ProviderBindingStore,
  type ProviderWebhookAuditStore,
} from './provider-binding.store';
import { apiError } from '../common/api-error';
import type {
  ProviderId,
  ProviderWebhookAuditRecord,
  VerifiedProviderEvent,
  WebhookPort,
} from './provider.types';

export interface ProviderWebhookIngestResult {
  readonly accepted: boolean;
  readonly duplicate: boolean;
  /** Internal event id as recorded by the store. */
  readonly eventId?: string;
  /** Raw, unique Provider event id from the verified envelope. */
  readonly providerEventId?: string;
  readonly signatureVerified: boolean;
  readonly processingStatus: ProviderWebhookAuditRecord['processingStatus'];
  /** Best-effort server-side linkage to the tenant's active Provider binding. */
  readonly associatedPaymentReference: string | null;
  readonly authoritative: false;
  readonly reason?: string;
}

/**
 * Provider webhook intake. The adapter verifies the signature first; the
 * tenant is resolved server-side from the verified provider account id; the
 * event row and internal outbox intent commit in one transaction in postgres
 * mode. The event is NEVER treated as authoritative money/payout evidence.
 *
 * Phase33: every attempt (including failures) produces an audit record with a
 * deterministic raw-event id, verification result, replay/dedup decision,
 * processing status and a best-effort associated payment/binding reference.
 */
@Injectable()
export class ProviderWebhookService {
  private readonly auditStore: ProviderWebhookAuditStore;

  constructor(
    private readonly airwallex: AirwallexAdapter,
    @Inject(PROVIDER_BINDING_STORE) private readonly store: ProviderBindingStore,
    @Optional()
    @Inject(PROVIDER_WEBHOOK_AUDIT_STORE)
    auditStore?: ProviderWebhookAuditStore,
    @Optional() @Inject(MockSandboxAdapter) private readonly mockSandbox?: MockSandboxAdapter,
  ) {
    this.auditStore = auditStore ?? new InMemoryWebhookAuditStore();
  }

  async ingest(
    providerId: ProviderId,
    rawPayload: string,
    headers: Readonly<Record<string, string | string[] | undefined>>,
  ): Promise<ProviderWebhookIngestResult> {
    const adapter = this.resolveAdapter(providerId);
    if (!adapter) {
      throw new ForbiddenException(
        apiError('PROVIDER_NOT_CONFIGURED', 'PROVIDER_NOT_REGISTERED', 'provider.webhook'),
      );
    }

    const payloadSha256 = createHash('sha256').update(rawPayload).digest('hex');
    const observedAt = new Date().toISOString();
    const verified = await adapter.verifyWebhook({ rawPayload, headers });
    if (!verified.ok) {
      // Deterministic raw-event id that does NOT trust unverified payload fields.
      const rejectedEventId = `rejected:${payloadSha256}`;
      await this.auditStore.append({
        providerId,
        providerEventId: rejectedEventId,
        eventType: 'UNVERIFIED',
        tenantId: null,
        signatureVerified: false,
        duplicate: false,
        processingStatus: 'SIGNATURE_REJECTED',
        associatedPaymentReference: null,
        payloadSha256,
        authoritative: false,
        observedAt,
      });
      // Misconfiguration (no secret) is a 403; an invalid signature/body is a 400.
      const code =
        verified.error.code === 'NOT_CONFIGURED'
          ? 'PROVIDER_NOT_CONFIGURED'
          : 'PROVIDER_WEBHOOK_INVALID';
      const status = code === 'PROVIDER_NOT_CONFIGURED' ? 403 : 400;
      const e = apiError(code, verified.error.message, 'provider.webhook');
      if (status === 403) throw new ForbiddenException(e);
      throw new BadRequestException(e);
    }

    const event: VerifiedProviderEvent = verified.value;
    const tenantId = await this.store.resolveTenantByProviderAccount(
      providerId,
      event.providerAccountId,
    );
    if (!tenantId) {
      await this.auditStore.append({
        providerId,
        providerEventId: event.providerEventId,
        eventType: event.eventType,
        tenantId: null,
        signatureVerified: true,
        duplicate: false,
        processingStatus: 'TENANT_UNRESOLVED',
        associatedPaymentReference: null,
        payloadSha256: event.payloadSha256,
        authoritative: false,
        observedAt,
      });
      throw new ForbiddenException(
        apiError(
          'PROVIDER_TENANT_UNRESOLVED',
          'Provider account is not bound to a GCOS tenant',
          'provider.webhook',
        ),
      );
    }

    const associatedPaymentReference = await this.resolveAssociatedPayment(
      tenantId,
      event.providerAccountId,
    );
    const result = await this.store.insertWebhookEvent({ providerId, tenantId, event });
    const processingStatus: ProviderWebhookAuditRecord['processingStatus'] = result.duplicate
      ? 'DUPLICATE_SUPPRESSED'
      : 'RECORDED_PENDING_REVIEW';

    await this.auditStore.append({
      providerId,
      providerEventId: event.providerEventId,
      eventType: event.eventType,
      tenantId,
      signatureVerified: true,
      duplicate: result.duplicate,
      processingStatus,
      associatedPaymentReference,
      payloadSha256: event.payloadSha256,
      authoritative: false,
      observedAt,
    });

    return {
      accepted: true,
      duplicate: result.duplicate,
      providerEventId: event.providerEventId,
      signatureVerified: true,
      processingStatus,
      associatedPaymentReference,
      authoritative: false,
      ...(result.duplicate ? { reason: 'EVENT_ALREADY_RECORDED' } : { eventId: result.eventId }),
    };
  }

  private resolveAdapter(providerId: ProviderId): WebhookPort | null {
    if (providerId === this.airwallex.providerId) return this.airwallex;
    if (this.mockSandbox && providerId === this.mockSandbox.providerId) return this.mockSandbox;
    return null;
  }

  /** Best-effort server-side linkage; never derived from untrusted payload. */
  private async resolveAssociatedPayment(
    tenantId: string,
    providerAccountId: string,
  ): Promise<string | null> {
    const binding = await this.store.getActiveBinding(tenantId);
    if (!binding || binding.providerAccountId !== providerAccountId) return null;
    return binding.bindingId;
  }

  /** Test-only deterministic payload digest helper; never exposed over HTTP. */
  static payloadDigest(rawPayload: string): string {
    return createHash('sha256').update(rawPayload).digest('hex');
  }
}
