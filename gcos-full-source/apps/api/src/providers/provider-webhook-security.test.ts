import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AirwallexAdapter } from './adapters/airwallex.adapter';
import { MockSandboxAdapter } from './adapters/mock-sandbox.adapter';
import { InMemoryProviderBindingStore } from './adapters/in-memory-provider-binding.store';
import { InMemoryWebhookAuditStore } from './adapters/in-memory-webhook-audit.store';
import { ProviderWebhookService } from './provider-webhook.service';

const TENANT = 'tenant-webhook-1';
const USER = 'user-webhook-1';
const MERCHANT = 'merchant-webhook-1';
const ACCOUNT = 'ca-mock-webhook-1';
const SECRET = 'mock-webhook-secret';
const SIG_HEADER = 'x-mock-sandbox-signature';

function signedEnvelope(input: {
  id: string;
  type: string;
  account_id: string;
  sequence?: number;
}) {
  const raw = JSON.stringify(input);
  const ts = '1765101234';
  const signature = createHmac('sha256', SECRET).update(`${ts}.${raw}`).digest('hex');
  return { raw, headers: { 'x-mock-timestamp': ts, [SIG_HEADER]: signature } };
}

describe('Phase33 webhook security (audit / replay / late arrival / reference check)', () => {
  const saved = process.env.MOCK_SANDBOX_WEBHOOK_SECRET;
  beforeEach(() => {
    process.env.MOCK_SANDBOX_WEBHOOK_SECRET = SECRET;
    delete process.env.AIRWALLEX_WEBHOOK_SECRET;
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.MOCK_SANDBOX_WEBHOOK_SECRET;
    else process.env.MOCK_SANDBOX_WEBHOOK_SECRET = saved;
  });

  function setup(bindAccount = true) {
    const store = new InMemoryProviderBindingStore();
    const audit = new InMemoryWebhookAuditStore();
    const airwallex = new AirwallexAdapter();
    const mock = new MockSandboxAdapter();
    const service = new ProviderWebhookService(airwallex, store, audit, mock);
    if (bindAccount) {
      return {
        store,
        audit,
        service,
        setup: store.upsertMerchantAccount({
          tenantId: TENANT,
          providerId: 'mock_sandbox',
          providerAccountId: ACCOUNT,
          gcosMerchantId: MERCHANT,
          legalEntityType: 'MAINLAND_CHINA_COMPANY',
          countryCode: 'CN',
          actorId: USER,
        }),
      };
    }
    return { store, audit, service, setup: Promise.resolve() };
  }

  it('1) signature failure is rejected with an audit record (signatureVerified=false)', async () => {
    const { service, audit } = setup();
    await audit; // noop binding not required for signature failure
    const raw = JSON.stringify({ id: 'evt-bad', type: 'payment.pending', account_id: ACCOUNT });
    await expect(
      service.ingest('mock_sandbox', raw, {
        'x-mock-timestamp': '1765101234',
        [SIG_HEADER]: 'bad-signature',
      }),
    ).rejects.toMatchObject({ status: 400 });
    const records = await audit.listByProviderEvent(
      'mock_sandbox',
      `rejected:${ProviderWebhookService.payloadDigest(raw)}`,
    );
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      signatureVerified: false,
      processingStatus: 'SIGNATURE_REJECTED',
      authoritative: false,
    });
  });

  it('2) replay of the same providerEventId is deduplicated and audited', async () => {
    const ctx = setup();
    await ctx.setup;
    const { raw, headers } = signedEnvelope({
      id: 'evt-replay-1',
      type: 'payment.pending',
      account_id: ACCOUNT,
    });
    const first = await ctx.service.ingest('mock_sandbox', raw, headers);
    expect(first).toMatchObject({
      accepted: true,
      duplicate: false,
      signatureVerified: true,
      authoritative: false,
    });
    const replay = await ctx.service.ingest('mock_sandbox', raw, headers);
    expect(replay).toMatchObject({
      accepted: true,
      duplicate: true,
      processingStatus: 'DUPLICATE_SUPPRESSED',
    });
    const records = await ctx.audit.listByProviderEvent('mock_sandbox', 'evt-replay-1');
    expect(records).toHaveLength(2);
    expect(records.map((r) => r.processingStatus)).toEqual([
      'RECORDED_PENDING_REVIEW',
      'DUPLICATE_SUPPRESSED',
    ]);
  });

  it('3) late arrival (distinct id, older sequence) is recorded, not suppressed', async () => {
    const ctx = setup();
    await ctx.setup;
    const first = signedEnvelope({
      id: 'evt-seq-9',
      type: 'payment.pending',
      account_id: ACCOUNT,
      sequence: 9,
    });
    const late = signedEnvelope({
      id: 'evt-seq-2',
      type: 'payment.pending',
      account_id: ACCOUNT,
      sequence: 2,
    });
    expect(await ctx.service.ingest('mock_sandbox', first.raw, first.headers)).toMatchObject({
      duplicate: false,
    });
    const lateResult = await ctx.service.ingest('mock_sandbox', late.raw, late.headers);
    expect(lateResult).toMatchObject({
      accepted: true,
      duplicate: false,
      providerEventId: 'evt-seq-2',
      processingStatus: 'RECORDED_PENDING_REVIEW',
    });
  });

  it('4) business reference: unbound account is rejected; bound account yields associated binding', async () => {
    const unbound = setup(false);
    await unbound.setup;
    const envelope = signedEnvelope({
      id: 'evt-unbound',
      type: 'payment.pending',
      account_id: ACCOUNT,
    });
    await expect(
      unbound.service.ingest('mock_sandbox', envelope.raw, envelope.headers),
    ).rejects.toMatchObject({ status: 403 });
    const unresolved = await unbound.audit.listByProviderEvent('mock_sandbox', 'evt-unbound');
    expect(unresolved[0]).toMatchObject({
      processingStatus: 'TENANT_UNRESOLVED',
      signatureVerified: true,
    });

    const bound = setup();
    await bound.setup;
    const binding = await bound.store.activateBinding({
      tenantId: TENANT,
      gcosMerchantId: MERCHANT,
      providerId: 'mock_sandbox',
      providerAccountId: ACCOUNT,
      environment: 'SANDBOX',
      evidenceSha256: 'a'.repeat(64),
      actorId: USER,
    });
    const boundEnvelope = signedEnvelope({
      id: 'evt-bound',
      type: 'payment.pending',
      account_id: ACCOUNT,
    });
    const result = await bound.service.ingest(
      'mock_sandbox',
      boundEnvelope.raw,
      boundEnvelope.headers,
    );
    expect(result.associatedPaymentReference).toBe(binding.bindingId);
    const records = await bound.audit.listByProviderEvent('mock_sandbox', 'evt-bound');
    expect(records[0]).toMatchObject({
      associatedPaymentReference: binding.bindingId,
      authoritative: false,
    });
  });
});
