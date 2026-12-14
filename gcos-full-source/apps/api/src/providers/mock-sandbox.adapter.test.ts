import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MockSandboxAdapter } from './adapters/mock-sandbox.adapter';

const TENANT = 'tenant-mock-1';
const BINDING = 'binding-mock-1';
const SECRET = 'mock-local-secret';
const SIG_HEADER = 'x-mock-sandbox-signature';

function sign(timestamp: string, payload: string): string {
  return createHmac('sha256', SECRET).update(`${timestamp}.${payload}`).digest('hex');
}

describe('Phase33 Mock/Sandbox adapter', () => {
  const saved = process.env.MOCK_SANDBOX_WEBHOOK_SECRET;
  beforeEach(() => {
    process.env.MOCK_SANDBOX_WEBHOOK_SECRET = SECRET;
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.MOCK_SANDBOX_WEBHOOK_SECRET;
    else process.env.MOCK_SANDBOX_WEBHOOK_SECRET = saved;
  });

  it('1) is explicitly SANDBOX / MOCK and capability query is fail-closed', () => {
    const adapter = new MockSandboxAdapter();
    expect(adapter.environment).toBe('SANDBOX');
    expect(adapter.mode).toBe('MOCK');
    const declarations = adapter.getCapabilityDeclarations();
    expect(Object.values(declarations).every((d) => d?.failClosed)).toBe(true);
    expect(Object.values(declarations).every((d) => d?.mode === 'MOCK')).toBe(true);
  });

  it('2) createPayment returns non-authoritative PENDING snapshot with MOCK mode', async () => {
    const adapter = new MockSandboxAdapter();
    const result = await adapter.createPayment({
      tenantId: TENANT,
      bindingId: BINDING,
      paymentIntentId: 'pi-1',
      amountMinor: 1999,
      currency: 'USD',
      idempotencyKey: 'idem-1',
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.status).toBe('PENDING_PROVIDER_CONFIRMATION');
      expect(result.value.mode).toBe('MOCK');
      expect(result.value.environment).toBe('SANDBOX');
      expect(result.value.authoritative).toBe(false);
      expect(result.value.amountMinor).toBe(1999);
      expect(result.evidence.authoritative).toBe(false);
    }
  });

  it('3) createPayment is idempotent by idempotencyKey', async () => {
    const adapter = new MockSandboxAdapter();
    const input = {
      tenantId: TENANT,
      bindingId: BINDING,
      paymentIntentId: 'pi-1',
      amountMinor: 500,
      currency: 'USD',
      idempotencyKey: 'idem-same',
    };
    const first = await adapter.createPayment(input);
    const second = await adapter.createPayment(input);
    expect(first.ok && second.ok).toBe(true);
    if (first.ok && second.ok)
      expect(second.value.paymentReference).toBe(first.value.paymentReference);
  });

  it('4) requestRefund and getRefund are non-authoritative PENDING MOCK artifacts', async () => {
    const adapter = new MockSandboxAdapter();
    const refund = await adapter.requestRefund({
      tenantId: TENANT,
      bindingId: BINDING,
      paymentReference: 'mockpay_x',
      refundId: 'refund-1',
      amountMinor: 700,
      currency: 'USD',
      idempotencyKey: 'ref-idem-1',
    });
    expect(refund.ok).toBe(true);
    if (!refund.ok) return;
    expect(refund.value.mode).toBe('MOCK');
    expect(refund.value.authoritative).toBe(false);
    const fetched = await adapter.getRefund({
      tenantId: TENANT,
      bindingId: BINDING,
      refundReference: refund.value.refundReference,
    });
    expect(fetched.ok).toBe(true);
    if (fetched.ok) expect(fetched.value.refundReference).toBe(refund.value.refundReference);
  });

  it('5) webhook signature verification passes with valid mock HMAC', async () => {
    const adapter = new MockSandboxAdapter();
    const raw = JSON.stringify({ id: 'evt-1', type: 'payment.pending', account_id: 'ca-1' });
    const ts = '1765100000';
    const result = await adapter.verifyWebhook({
      rawPayload: raw,
      headers: { 'x-mock-timestamp': ts, [SIG_HEADER]: sign(ts, raw) },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.providerEventId).toBe('evt-1');
      expect(result.evidence.authoritative).toBe(false);
    }
  });

  it('6) webhook signature verification fails on bad signature and bad headers', async () => {
    const adapter = new MockSandboxAdapter();
    const raw = JSON.stringify({ id: 'evt-2', type: 'payment.pending', account_id: 'ca-1' });
    const bad = await adapter.verifyWebhook({
      rawPayload: raw,
      headers: { 'x-mock-timestamp': '1765100000', [SIG_HEADER]: 'deadbeef' },
    });
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.error.code).toBe('PROVIDER_ERROR');
      expect(bad.error.message).toBe('PROVIDER_AUTHENTICATION_FAILED');
    }
    const missing = await adapter.verifyWebhook({ rawPayload: raw, headers: {} });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.code).toBe('INVALID_ARGUMENT');
  });

  it('7) error mapping: invalid amount and unknown reference map fail-closed', async () => {
    const adapter = new MockSandboxAdapter();
    const invalid = await adapter.createPayment({
      tenantId: TENANT,
      bindingId: BINDING,
      paymentIntentId: 'pi-x',
      amountMinor: -1,
      currency: 'usd',
      idempotencyKey: 'idem-x',
    });
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(invalid.error.code).toBe('INVALID_ARGUMENT');
      expect(invalid.error.authoritative).toBe(false);
    }
    const unknown = await adapter.getPayment({
      tenantId: TENANT,
      bindingId: BINDING,
      paymentReference: 'does-not-exist',
    });
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.error.code).toBe('PROVIDER_TIMEOUT_UNKNOWN');
  });
});
