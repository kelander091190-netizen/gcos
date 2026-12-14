import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  assertMockOrderBindingInput,
  mockOrderBindingDigest,
  type MockOrderBindingDigestInput,
  type MockOrderBindingInput,
} from './order-binding.domain';

const input: MockOrderBindingDigestInput = {
  factMode: 'MOCK_ONLY',
  tenantId: '01J0000000000000000000000A',
  orderId: '01J0000000000000000000000M',
  orderItemId: '01J0000000000000000000000N',
  quoteId: '01J0000000000000000000000Q',
  quoteHash: 'a'.repeat(64),
  checkoutAttemptId: '01J0000000000000000000000P',
  paymentEventId: '01J0000000000000000000000R',
  paymentEventRef: 'evt_001',
  financialEventId: '01J0000000000000000000000E',
  journalId: null,
  amountMinor: '10000',
  currency: 'USD',
  policyVersion: '1',
};

const expectedCanonical = [
  '"factMode" : "MOCK_ONLY"',
  '"tenantId" : "01J0000000000000000000000A"',
  '"orderId" : "01J0000000000000000000000M"',
  '"orderItemId" : "01J0000000000000000000000N"',
  '"quoteId" : "01J0000000000000000000000Q"',
  `"quoteHash" : "${'a'.repeat(64)}"`,
  '"checkoutAttemptId" : "01J0000000000000000000000P"',
  '"paymentEventId" : "01J0000000000000000000000R"',
  '"paymentEventRef" : "evt_001"',
  '"financialEventId" : "01J0000000000000000000000E"',
  '"journalId" : null',
  '"amountMinor" : "10000"',
  '"currency" : "USD"',
  '"policyVersion" : "1"',
].join(', ');

describe('mockOrderBindingDigest', () => {
  it('matches PostgreSQL json_build_object text byte-for-byte', () => {
    const canonical = `{${expectedCanonical}}`;
    const expected = createHash('sha256').update(canonical, 'utf8').digest('hex');
    expect(mockOrderBindingDigest(input)).toBe(expected);
  });

  it('accepts a matching binding and rejects a compact-JSON digest', () => {
    const evidenceSha256 = mockOrderBindingDigest(input);
    const binding: MockOrderBindingInput = {
      ...input,
      bindingId: '01J0000000000000000000000B',
      orderNo: 'GC-E-0001',
      paymentEventDigest: 'b'.repeat(64),
      financialEventDigest: 'c'.repeat(64),
      evidenceSha256,
    };
    expect(() => assertMockOrderBindingInput(binding)).not.toThrow();

    const compactCanonical = `{${expectedCanonical.replaceAll(' : ', ':').replaceAll(', ', ',')}}`;
    const compactDigest = createHash('sha256').update(compactCanonical, 'utf8').digest('hex');
    expect(compactDigest).not.toBe(evidenceSha256);
    expect(() =>
      assertMockOrderBindingInput({ ...binding, evidenceSha256: compactDigest }),
    ).toThrow('ORDER_BINDING_DIGEST_MISMATCH');
  });
});
