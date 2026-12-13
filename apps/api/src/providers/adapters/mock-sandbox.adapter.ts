import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { queryCapabilityDeclarations } from '../capability-declaration';
import { classifyProviderFailure } from '../provider-error-mapping';
import type {
  CapabilityDeclarationView,
  CapabilityDescriptor,
  ProviderAdapter,
  ProviderCapability,
  ProviderEnvironment,
  ProviderEvidence,
  ProviderMode,
  ProviderPaymentAttempt,
  ProviderPaymentSnapshot,
  ProviderRefundAttempt,
  ProviderRefundSnapshot,
  ProviderResult,
  ProviderId,
  VerifiedProviderEvent,
} from '../provider.types';
import { PROVIDER_CAPABILITIES } from '../provider.types';

const PROVIDER_ID = 'mock_sandbox' as const satisfies ProviderId;
const MOCK_SECRET_ENV = 'MOCK_SANDBOX_WEBHOOK_SECRET';
const MOCK_SIGNING_HEADER = 'x-mock-sandbox-signature';
const MOCK_CONTRACT_VERSION = 'PHASE33-MOCK-LOCAL-2026-12-13';

export const MOCK_SANDBOX_ADAPTER_ENV = Symbol('MOCK_SANDBOX_ADAPTER_ENV');

function fail<T>(input: {
  category: Parameters<typeof classifyProviderFailure>[0]['category'];
  capability: ProviderCapability;
  bindingId?: string;
}): ProviderResult<T> {
  return {
    ok: false,
    error: classifyProviderFailure({
      category: input.category,
      providerId: PROVIDER_ID,
      capability: input.capability,
      ...(input.bindingId ? { bindingId: input.bindingId } : {}),
    }),
  };
}

function evidence(
  externalReference: string,
  payloadSha256: string,
  observedAt: string,
): ProviderEvidence {
  return {
    providerId: PROVIDER_ID,
    bindingId: `mock-sandbox:${externalReference}`,
    source: 'RETRIEVE',
    externalReference,
    payloadSha256,
    observedAt,
    authoritative: false,
  };
}

function header(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function positiveMinor(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

/**
 * Explicit MOCK / SANDBOX-only simulator. It performs NO network call, holds NO
 * real money state and NEVER emits authoritative success. Payment/refund reads
 * are in-process only and are keyed by binding + reference. Every artifact is
 * stamped mode: 'MOCK' and authoritative: false.
 */
@Injectable()
export class MockSandboxAdapter implements ProviderAdapter {
  readonly providerId: ProviderId = PROVIDER_ID;
  readonly environment: ProviderEnvironment = 'SANDBOX';
  readonly mode: ProviderMode = 'MOCK';

  private readonly payments = new Map<string, ProviderPaymentSnapshot>();
  private readonly refunds = new Map<string, ProviderRefundSnapshot>();

  constructor(
    @Optional() @Inject(MOCK_SANDBOX_ADAPTER_ENV) private readonly env?: NodeJS.ProcessEnv,
  ) {}

  private currentEnv(): NodeJS.ProcessEnv {
    return this.env ?? process.env;
  }

  getCapabilities(): Readonly<Partial<Record<ProviderCapability, CapabilityDescriptor>>> {
    return queryCapabilityDeclarations({
      providerId: PROVIDER_ID,
      mode: this.mode,
      capabilities: MOCK_CAPABILITIES,
    }) as Readonly<Partial<Record<ProviderCapability, CapabilityDescriptor>>>;
  }

  getCapabilityDeclarations(): Readonly<
    Partial<Record<ProviderCapability, CapabilityDeclarationView>>
  > {
    return queryCapabilityDeclarations({
      providerId: PROVIDER_ID,
      mode: this.mode,
      capabilities: MOCK_CAPABILITIES,
    });
  }

  async createPayment(
    input: ProviderPaymentAttempt,
  ): Promise<ProviderResult<ProviderPaymentSnapshot>> {
    const capability = 'PAYMENT';
    if (
      !input.bindingId?.trim() ||
      !input.paymentIntentId?.trim() ||
      !input.idempotencyKey?.trim()
    ) {
      return fail({ category: 'INVALID_ARGUMENT', capability, bindingId: input.bindingId });
    }
    if (!positiveMinor(input.amountMinor) || !/^[A-Z]{3}$/.test(input.currency ?? '')) {
      return fail({ category: 'INVALID_ARGUMENT', capability, bindingId: input.bindingId });
    }
    const key = `${input.bindingId}:${input.idempotencyKey}`;
    const existing = this.payments.get(key);
    if (existing)
      return { ok: true, value: existing, evidence: this.syntheticEvidence(key, 'PAYMENT') };
    const snapshot: ProviderPaymentSnapshot = {
      paymentReference: `mockpay_${createHash('sha256').update(key).digest('hex').slice(0, 24)}`,
      status: 'PENDING_PROVIDER_CONFIRMATION',
      amountMinor: input.amountMinor,
      currency: input.currency,
      mode: this.mode,
      environment: this.environment,
      authoritative: false,
    };
    this.payments.set(key, snapshot);
    return { ok: true, value: snapshot, evidence: this.syntheticEvidence(key, 'PAYMENT') };
  }

  async getPayment(input: {
    readonly tenantId: string;
    readonly bindingId: string;
    readonly paymentReference: string;
  }): Promise<ProviderResult<ProviderPaymentSnapshot>> {
    for (const snapshot of this.payments.values()) {
      if (
        snapshot.paymentReference === input.paymentReference &&
        input.bindingId &&
        input.tenantId
      ) {
        return {
          ok: true,
          value: snapshot,
          evidence: this.syntheticEvidence(input.paymentReference, 'PAYMENT'),
        };
      }
    }
    return fail({ category: 'UNKNOWN_STATE', capability: 'PAYMENT', bindingId: input.bindingId });
  }

  async requestRefund(
    input: ProviderRefundAttempt,
  ): Promise<ProviderResult<ProviderRefundSnapshot>> {
    const capability = 'REFUND';
    if (!input.bindingId?.trim() || !input.refundId?.trim() || !input.idempotencyKey?.trim()) {
      return fail({ category: 'INVALID_ARGUMENT', capability, bindingId: input.bindingId });
    }
    if (!positiveMinor(input.amountMinor) || !/^[A-Z]{3}$/.test(input.currency ?? '')) {
      return fail({ category: 'INVALID_ARGUMENT', capability, bindingId: input.bindingId });
    }
    const key = `${input.bindingId}:${input.idempotencyKey}`;
    const existing = this.refunds.get(key);
    if (existing)
      return { ok: true, value: existing, evidence: this.syntheticEvidence(key, 'REFUND') };
    const snapshot: ProviderRefundSnapshot = {
      refundReference: `mockref_${createHash('sha256').update(key).digest('hex').slice(0, 24)}`,
      status: 'PENDING_PROVIDER_CONFIRMATION',
      amountMinor: input.amountMinor,
      currency: input.currency,
      mode: this.mode,
      environment: this.environment,
      authoritative: false,
    };
    this.refunds.set(key, snapshot);
    return { ok: true, value: snapshot, evidence: this.syntheticEvidence(key, 'REFUND') };
  }

  async getRefund(input: {
    readonly tenantId: string;
    readonly bindingId: string;
    readonly refundReference: string;
  }): Promise<ProviderResult<ProviderRefundSnapshot>> {
    for (const snapshot of this.refunds.values()) {
      if (snapshot.refundReference === input.refundReference && input.bindingId && input.tenantId) {
        return {
          ok: true,
          value: snapshot,
          evidence: this.syntheticEvidence(input.refundReference, 'REFUND'),
        };
      }
    }
    return fail({ category: 'UNKNOWN_STATE', capability: 'REFUND', bindingId: input.bindingId });
  }

  /**
   * Simulated verification: HMAC-SHA256 over `${timestamp}.${rawPayload}` using
   * a LOCAL-ONLY mock secret from env. This is NOT a real Provider signing
   * scheme; it exists so webhook replay/dedup logic can be exercised offline.
   */
  async verifyWebhook(input: {
    rawPayload: string;
    headers: Readonly<Record<string, string | string[] | undefined>>;
  }): Promise<ProviderResult<VerifiedProviderEvent>> {
    const capability = 'WEBHOOK';
    const secret = this.currentEnv()[MOCK_SECRET_ENV];
    if (!secret) return fail({ category: 'ACCOUNT_NOT_CONFIGURED', capability });
    const timestamp = header(input.headers['x-mock-timestamp']);
    const signature = header(input.headers[MOCK_SIGNING_HEADER]);
    if (!timestamp || !/^\d+$/.test(timestamp) || !signature) {
      return fail({ category: 'INVALID_ARGUMENT', capability });
    }
    const expected = createHmac('sha256', secret)
      .update(`${timestamp}.${input.rawPayload}`)
      .digest('hex');
    const left = Buffer.from(expected, 'utf8');
    const right = Buffer.from(signature, 'utf8');
    if (left.length !== right.length || !timingSafeEqual(left, right)) {
      return fail({ category: 'AUTHENTICATION_FAILED', capability });
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(input.rawPayload);
    } catch {
      return fail({ category: 'INVALID_ARGUMENT', capability });
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return fail({ category: 'INVALID_ARGUMENT', capability });
    }
    const value = parsed as Record<string, unknown>;
    const providerEventId = String(value.id ?? '').trim();
    const eventType = String(value.type ?? '').trim();
    const providerAccountId = String(value.account_id ?? '').trim();
    if (!providerEventId || !eventType || !providerAccountId) {
      return fail({ category: 'INVALID_ARGUMENT', capability });
    }
    const observedAt = new Date().toISOString();
    const payloadSha256 = createHash('sha256').update(input.rawPayload).digest('hex');
    const id: VerifiedProviderEvent = {
      providerEventId,
      eventType,
      providerAccountId,
      payloadSha256,
      sequenceHint: value.sequence === undefined ? null : String(value.sequence),
      observedAt,
    };
    return {
      ok: true,
      value: id,
      evidence: {
        ...evidence(providerAccountId, payloadSha256, observedAt),
        source: 'WEBHOOK',
      },
    };
  }

  private syntheticEvidence(reference: string, _source: 'PAYMENT' | 'REFUND'): ProviderEvidence {
    return evidence(
      reference,
      createHash('sha256').update(reference).digest('hex'),
      new Date().toISOString(),
    );
  }
}

/**
 * MOCK capabilities mirror the fail-closed Phase11 matrix: every dimension is
 * pending/disabled and no capability is ENABLED. Being a simulator does not
 * grant real Refund/Payout/Dispute authority.
 */
const MOCK_CAPABILITIES: Readonly<Partial<Record<ProviderCapability, CapabilityDescriptor>>> =
  Object.freeze(
    Object.fromEntries(
      PROVIDER_CAPABILITIES.map((capability) => [
        capability,
        {
          status: 'PENDING_PROVIDER_CONFIRMATION',
          contractVersion: MOCK_CONTRACT_VERSION,
          supportedCorridors: [],
          supportedCurrencies: [],
          supportedPaymentMethods: [],
          reason: 'MOCK local simulator only; no real Provider authority is granted.',
        } satisfies CapabilityDescriptor,
      ]),
    ),
  );
