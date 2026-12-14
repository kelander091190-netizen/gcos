import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { AIRWALLEX_PHASE11_CAPABILITIES } from './airwallex.capability-matrix';
import type {
  CapabilityDescriptor,
  MerchantAccountPort,
  OnboardingPort,
  PaymentCapabilityPort,
  ProviderAdapter,
  ProviderCapability,
  ProviderEnvironment,
  ProviderError,
  ProviderEvidence,
  ProviderFailureCode,
  ProviderResult,
  ProviderVerificationSnapshot,
  VerifiedProviderEvent,
  VerificationPort,
  WebhookPort,
} from '../provider.types';

const PROVIDER_ID = 'airwallex' as const;
const SIGNING_MODE_ENV = 'AIRWALLEX_WEBHOOK_SIGNING_MODE';
const SECRET_ENV = 'AIRWALLEX_WEBHOOK_SECRET';
const EXPLICIT_LOCAL_MODE = 'TIMESTAMP_PLUS_RAW_LOCAL_TEST';

function fail<T>(
  capability: ProviderCapability,
  code: ProviderFailureCode,
  message: string,
  bindingId?: string,
): ProviderResult<T> {
  const error: ProviderError = {
    code,
    providerId: PROVIDER_ID,
    capability,
    bindingId,
    retryable: false,
    authoritative: false,
    message,
  };
  return { ok: false, error };
}

function evidence(
  providerAccountId: string,
  payloadSha256: string,
  observedAt: string,
  source: ProviderEvidence['source'] = 'WEBHOOK',
): ProviderEvidence {
  return {
    providerId: PROVIDER_ID,
    bindingId: `airwallex-account:${providerAccountId}`,
    source,
    externalReference: providerAccountId,
    payloadSha256,
    observedAt,
    authoritative: false,
  };
}

function header(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Airwallex-first adapter foundation. It intentionally implements no live API
 * call and no authoritative success state. Every port either returns an
 * explicit NOT_CONFIGURED / PENDING_PROVIDER_CONFIRMATION failure or a
 * signature-verified event envelope that still requires provider retrieve /
 * reconciliation before any business state change.
 */
export const AIRWALLEX_ADAPTER_ENV = Symbol('AIRWALLEX_ADAPTER_ENV');

@Injectable()
export class AirwallexAdapter
  implements
    ProviderAdapter,
    MerchantAccountPort,
    OnboardingPort,
    VerificationPort,
    PaymentCapabilityPort,
    WebhookPort
{
  readonly providerId = PROVIDER_ID;
  readonly environment: ProviderEnvironment;

  // DEF-ADAPTER-DI (2026-12-10): without @Injectable() and an explicit @Inject token,
  // Nest resolved `design:paramtypes = [Object]` to `undefined`, so ProviderRegistry
  // built `new Map([[undefined.providerId ...]])` and threw
  // `TypeError: Cannot read properties of undefined (reading 'providerId')` on boot.
  // The positional optional env argument is preserved for direct construction
  // (`new AirwallexAdapter(customEnv)` in provider tests).
  constructor(@Optional() @Inject(AIRWALLEX_ADAPTER_ENV) env?: NodeJS.ProcessEnv) {
    this.environment = (env ?? process.env).AIRWALLEX_ENVIRONMENT === 'LIVE' ? 'LIVE' : 'SANDBOX';
  }

  getCapabilities(): Readonly<Partial<Record<ProviderCapability, CapabilityDescriptor>>> {
    return AIRWALLEX_PHASE11_CAPABILITIES;
  }

  async getMerchantAccount(): Promise<ProviderResult<never>> {
    return fail(
      'MERCHANT_ACCOUNT',
      'PENDING_PROVIDER_CONFIRMATION',
      'AIRWALLEX_ACCOUNT_RETRIEVE_NOT_CONFIRMED',
    );
  }

  async createOnboardingSession(): Promise<ProviderResult<never>> {
    return fail(
      'ONBOARDING',
      'PENDING_PROVIDER_CONFIRMATION',
      'AIRWALLEX_ONBOARDING_NOT_CONFIRMED',
    );
  }

  async getVerificationStatus(): Promise<ProviderResult<ProviderVerificationSnapshot>> {
    return fail(
      'VERIFICATION',
      'PENDING_PROVIDER_CONFIRMATION',
      'AIRWALLEX_VERIFICATION_NOT_CONFIRMED',
    );
  }

  async getPaymentCapability(): Promise<ProviderResult<never>> {
    return fail(
      'PAYMENT_CAPABILITY',
      'PENDING_PROVIDER_CONFIRMATION',
      'AIRWALLEX_PAYMENT_CAPABILITY_NOT_CONFIRMED',
    );
  }

  async verifyWebhook(input: {
    rawPayload: string;
    headers: Readonly<Record<string, string | string[] | undefined>>;
  }): Promise<ProviderResult<VerifiedProviderEvent>> {
    const capability = 'WEBHOOK';
    const secret = process.env[SECRET_ENV];
    if (!secret) {
      return fail(capability, 'NOT_CONFIGURED', 'AIRWALLEX_WEBHOOK_SECRET_NOT_CONFIGURED');
    }
    if (process.env[SIGNING_MODE_ENV] !== EXPLICIT_LOCAL_MODE) {
      return fail(
        capability,
        'PENDING_PROVIDER_CONFIRMATION',
        'AIRWALLEX_WEBHOOK_SIGNING_STRING_NOT_CONFIRMED',
      );
    }
    const timestamp = header(input.headers['x-timestamp']);
    const signature = header(input.headers['x-signature']);
    if (!timestamp || !signature || !/^\d+$/.test(timestamp)) {
      return fail(capability, 'INVALID_ARGUMENT', 'AIRWALLEX_WEBHOOK_HEADERS_INVALID');
    }
    const expected = createHmac('sha256', secret)
      .update(timestamp)
      .update(input.rawPayload)
      .digest('hex');
    const left = Buffer.from(expected, 'utf8');
    const right = Buffer.from(signature, 'utf8');
    if (left.length !== right.length || !timingSafeEqual(left, right)) {
      return fail(capability, 'INVALID_ARGUMENT', 'AIRWALLEX_WEBHOOK_SIGNATURE_INVALID');
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(input.rawPayload);
    } catch {
      return fail(capability, 'INVALID_ARGUMENT', 'AIRWALLEX_WEBHOOK_PAYLOAD_INVALID');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return fail(capability, 'INVALID_ARGUMENT', 'AIRWALLEX_WEBHOOK_PAYLOAD_INVALID');
    }
    const value = parsed as Record<string, unknown>;
    const providerEventId = String(value.id ?? value.event_id ?? '').trim();
    const eventType = String(value.type ?? value.event_type ?? '').trim();
    const providerAccountId = String(value.account_id ?? value.connected_account_id ?? '').trim();
    if (!providerEventId || !eventType || !providerAccountId) {
      return fail(capability, 'INVALID_ARGUMENT', 'AIRWALLEX_WEBHOOK_REQUIRED_FIELDS_MISSING');
    }
    const observedAt = new Date().toISOString();
    const payloadSha256 = createHash('sha256').update(input.rawPayload).digest('hex');
    return {
      ok: true,
      value: {
        providerEventId,
        eventType,
        providerAccountId,
        payloadSha256,
        sequenceHint: value.sequence === undefined ? null : String(value.sequence),
        observedAt,
      },
      evidence: evidence(providerAccountId, payloadSha256, observedAt),
    };
  }
}
