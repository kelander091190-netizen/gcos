import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { newUlid } from '@gcos/shared';
import { AirwallexAdapter } from './adapters/airwallex.adapter';
import { InMemoryProviderBindingStore } from './adapters/in-memory-provider-binding.store';
import { MerchantProviderAccountService } from './merchant-provider-account.service';
import { ProviderRegistry } from './provider-registry';
import { ProviderWebhookService } from './provider-webhook.service';
import { PROVIDER_CAPABILITIES } from './provider.types';

const TENANT = newUlid();
const USER = newUlid();
const MERCHANT = newUlid();

describe('Phase 11 Airwallex-first provider foundation', () => {
  const saved = {
    secret: process.env.AIRWALLEX_WEBHOOK_SECRET,
    mode: process.env.AIRWALLEX_WEBHOOK_SIGNING_MODE,
    env: process.env.AIRWALLEX_ENVIRONMENT,
  };

  beforeEach(() => {
    delete process.env.AIRWALLEX_WEBHOOK_SECRET;
    delete process.env.AIRWALLEX_WEBHOOK_SIGNING_MODE;
    process.env.AIRWALLEX_ENVIRONMENT = 'SANDBOX';
  });

  afterEach(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('all Phase 11 capabilities are fail-closed (no ENABLED)', () => {
    const adapter = new AirwallexAdapter();
    const caps = adapter.getCapabilities();
    expect(Object.keys(caps).sort()).toEqual([...PROVIDER_CAPABILITIES].sort());
    for (const capability of PROVIDER_CAPABILITIES) {
      expect(caps[capability]?.status).toBe('PENDING_PROVIDER_CONFIRMATION');
    }
  });

  it('merchant account / onboarding / verification ports never fake success', async () => {
    const adapter = new AirwallexAdapter();
    const account = await adapter.getMerchantAccount();
    const onboarding = await adapter.createOnboardingSession();
    const verification = await adapter.getVerificationStatus();
    expect(account.ok).toBe(false);
    expect(onboarding.ok).toBe(false);
    expect(verification.ok).toBe(false);
    if (!account.ok) expect(account.error.code).toBe('PENDING_PROVIDER_CONFIRMATION');
    if (!onboarding.ok) expect(onboarding.error.code).toBe('PENDING_PROVIDER_CONFIRMATION');
    if (!verification.ok) expect(verification.error.authoritative).toBe(false);
  });

  it('webhook verification fails closed without secret and without explicit signing mode', async () => {
    const adapter = new AirwallexAdapter();
    const first = await adapter.verifyWebhook({ rawPayload: '{}', headers: {} });
    expect(first.ok).toBe(false);
    if (!first.ok) expect(first.error.code).toBe('NOT_CONFIGURED');

    process.env.AIRWALLEX_WEBHOOK_SECRET = 'local-test-secret';
    const second = await adapter.verifyWebhook({ rawPayload: '{}', headers: {} });
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.error.code).toBe('PENDING_PROVIDER_CONFIRMATION');
  });

  it('explicit local signing mode verifies signature and deduplicates webhook events', async () => {
    process.env.AIRWALLEX_WEBHOOK_SECRET = 'local-test-secret';
    process.env.AIRWALLEX_WEBHOOK_SIGNING_MODE = 'TIMESTAMP_PLUS_RAW_LOCAL_TEST';
    const adapter = new AirwallexAdapter();
    const store = new InMemoryProviderBindingStore();
    const service = new ProviderWebhookService(adapter, store);

    await store.upsertMerchantAccount({
      tenantId: TENANT,
      providerId: 'airwallex',
      providerAccountId: 'ca_local_test_001',
      gcosMerchantId: MERCHANT,
      legalEntityType: 'MAINLAND_CHINA_COMPANY',
      countryCode: 'CN',
      actorId: USER,
    });

    const raw = JSON.stringify({
      id: 'evt_local_001',
      type: 'account.active',
      account_id: 'ca_local_test_001',
    });
    const timestamp = '1765100000';
    const signature = createHmac('sha256', 'local-test-secret')
      .update(timestamp)
      .update(raw)
      .digest('hex');
    const headers = { 'x-timestamp': timestamp, 'x-signature': signature };
    const first = await service.ingest('airwallex', raw, headers);
    expect(first).toMatchObject({ accepted: true, duplicate: false });
    const replay = await service.ingest('airwallex', raw, headers);
    expect(replay).toMatchObject({ accepted: true, duplicate: true });
  });

  it('rejects LIVE binding activation and unknown legal entity types', async () => {
    const store = new InMemoryProviderBindingStore();
    const registry = new ProviderRegistry(new AirwallexAdapter(), store);
    const service = new MerchantProviderAccountService(store, registry);

    await expect(
      service.upsertAccount({
        tenantId: TENANT,
        actorId: USER,
        providerId: 'airwallex',
        providerAccountId: 'ca_local_test_002',
        gcosMerchantId: MERCHANT,
        legalEntityType: 'UNKNOWN_ENTITY',
        countryCode: 'CN',
      }),
    ).rejects.toThrow();

    await store.upsertMerchantAccount({
      tenantId: TENANT,
      providerId: 'airwallex',
      providerAccountId: 'ca_local_test_002',
      gcosMerchantId: MERCHANT,
      legalEntityType: 'MAINLAND_CHINA_COMPANY',
      countryCode: 'CN',
      actorId: USER,
    });
    await expect(
      service.activateBinding({
        tenantId: TENANT,
        actorId: USER,
        providerId: 'airwallex',
        providerAccountId: 'ca_local_test_002',
        environment: 'LIVE',
        evidenceSha256: 'a'.repeat(64),
      }),
    ).rejects.toThrow();
  });

  it('registry never enables a capability or auto-switches Provider', async () => {
    const store = new InMemoryProviderBindingStore();
    const registry = new ProviderRegistry(new AirwallexAdapter(), store);
    await expect(
      registry.resolveForCapability(TENANT, 'airwallex', 'PAYMENT'),
    ).rejects.toMatchObject({ code: 'PENDING_PROVIDER_CONFIRMATION' });
    await expect(
      registry.resolveForCapability(TENANT, 'stripe_connect', 'PAYMENT'),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_BY_PROVIDER' });
  });
});

describe('Phase 11 MFA recovery reliability closure', () => {
  const source = readFileSync(
    path.resolve(__dirname, '../auth/account-security.service.ts'),
    'utf8',
  );

  it('review SQL rejects expired requests', () => {
    expect(source).toContain('AND expires_at > now()');
    expect(source).toContain('MFA_RECOVERY_REQUEST_EXPIRED');
  });

  it('review and completion audit events are written inside the state transaction', () => {
    const review = source.slice(
      source.indexOf('async reviewMfaRecovery('),
      source.indexOf('async completeMfaRecovery('),
    );
    const completion = source.slice(source.indexOf('async completeMfaRecovery('));
    // Audit is passed the same transaction client as the final argument.
    expect(review).toMatch(/\},\s*client,?\s*\)/);
    expect(completion).toMatch(/\},\s*client,?\s*\)/);
    expect(completion.indexOf('MFA_RECOVERY_COMPLETED')).toBeLessThan(
      completion.indexOf("await client.query('COMMIT')"),
    );
  });
});
