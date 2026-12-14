import type { QuoteFinancialSnapshot } from '../../financial-ledger/domain/quote-snapshot';
import { FinancialLedgerPostingService } from '../../financial-ledger/services/financial-ledger-posting.service';
import { InMemoryLedgerStore } from '../../financial-ledger/adapters/in-memory-ledger.store';
import {
  MOCK_ONLY_FACT_MODE,
  mockOrderBindingDigest,
  ORDER_BINDING_POLICY_VERSION,
} from '../../order-binding/order-binding.domain';
import type { PostingResult } from '../../financial-ledger/ports/ledger-posting.port';
import { FailClosedUnknownRecoveryEvidenceAdapter } from '../adapters/fail-closed-unknown-recovery-evidence.adapter';
import { InMemoryEntitlementRevocationAdapter } from '../adapters/in-memory-entitlement-revocation.adapter';
import { InMemoryRefundRepository } from '../adapters/in-memory-refund.repository';
import { MockRefundAdapter } from '../adapters/mock-refund.adapter';
import type {
  MockRefundPort,
  MockRefundResult,
  RefundLedgerPort,
  UnknownRecoveryBindingPort,
  UnknownRecoveryEvidencePort,
} from '../refund.ports';
import type {
  AuthoritativeUnknownRecoveryEvidence,
  UnknownRecoveryBindingSnapshot,
  UnknownRecoveryEvidenceResult,
} from '../refund-unknown-evidence';
import { RefundService, type RequestRefundInput } from '../refund.service';
import { RefundLedgerIntegrationService } from '../services/refund-ledger-integration.service';
import type { RefundOrderContext, RefundRecord } from '../refund.types';

export const TENANT = '01J0000000000000000000000A';
export const BUYER = 'buyer-001';
export const ORDER_ID = '01J0000000000000000000000M';
export const ORDER_ITEM_ID = '01J0000000000000000000000N';
export const PLATFORM_ACTOR = 'platform-refund-operator';
export const DIGEST_A = 'a'.repeat(64);
export const DIGEST_B = 'b'.repeat(64);
export const DIGEST_C = 'c'.repeat(64);
export const BINDING_ID = '01J0000000000000000000000B';
export const CHECKOUT_ATTEMPT_ID = '01J0000000000000000000000C';
export const PAYMENT_EVENT_ID = '01J0000000000000000000000E';
export const FINANCIAL_EVENT_ID = '01J0000000000000000000000F';
export const PAYMENT_EVENT_REF = 'MOCK-PE-REF-R1-001';
export const PROVIDER_REFUND_REFERENCE = 'MOCK-RF-R1-001';

function bindingDigestInput(binding: UnknownRecoveryBindingSnapshot) {
  return {
    factMode: binding.factMode,
    tenantId: binding.tenantId,
    orderId: binding.orderId,
    orderItemId: binding.orderItemId,
    quoteId: binding.quoteId,
    quoteHash: binding.quoteHash,
    checkoutAttemptId: binding.checkoutAttemptId,
    paymentEventId: binding.paymentEventId,
    paymentEventRef: binding.paymentEventRef,
    financialEventId: binding.financialEventId,
    journalId: null,
    amountMinor: binding.amountMinor,
    currency: binding.currency,
    policyVersion: String(binding.policyVersion),
  } as const;
}

/** Internally consistent Binding test fixture; never a database assertion. */
export function authoritativeBinding(
  overrides: Partial<UnknownRecoveryBindingSnapshot> = {},
): UnknownRecoveryBindingSnapshot {
  const merged: UnknownRecoveryBindingSnapshot = {
    bindingId: BINDING_ID,
    tenantId: TENANT,
    orderId: ORDER_ID,
    orderItemId: ORDER_ITEM_ID,
    orderNo: 'GC-R1-0001',
    quoteId: '01J0000000000000000000000Q',
    quoteHash: DIGEST_A,
    checkoutAttemptId: CHECKOUT_ATTEMPT_ID,
    paymentEventId: PAYMENT_EVENT_ID,
    paymentEventRef: PAYMENT_EVENT_REF,
    paymentEventDigest: DIGEST_A,
    financialEventId: FINANCIAL_EVENT_ID,
    financialEventDigest: DIGEST_A,
    journalId: null,
    factMode: MOCK_ONLY_FACT_MODE,
    evidenceSha256: DIGEST_A,
    policyVersion: ORDER_BINDING_POLICY_VERSION,
    amountMinor: '10000',
    currency: 'USD',
    status: 'ACTIVE',
    ...overrides,
  };
  return {
    ...merged,
    evidenceSha256: mockOrderBindingDigest(bindingDigestInput(merged)),
  };
}

export const BINDING_DIGEST = authoritativeBinding().evidenceSha256;

/** P0-A context view for an E-stage MOCK_ONLY binding order. */
export function bindingContextOverrides(
  binding: UnknownRecoveryBindingSnapshot = authoritativeBinding(),
): Partial<RefundOrderContext> {
  return {
    evidenceMode: 'MOCK_ONLY_ORDER_BINDING',
    bindingId: binding.bindingId,
    bindingEvidenceSha256: binding.evidenceSha256,
    paymentEventRef: binding.paymentEventRef,
    financialEventId: binding.financialEventId,
  };
}

export function authoritativeEvidence(
  overrides: Partial<AuthoritativeUnknownRecoveryEvidence> = {},
): UnknownRecoveryEvidenceResult {
  return {
    kind: 'AUTHORITATIVE',
    evidence: {
      evidenceSha256: DIGEST_C,
      status: 'SUCCESS',
      tenantId: TENANT,
      orderId: ORDER_ID,
      orderItemId: ORDER_ITEM_ID,
      bindingId: BINDING_ID,
      paymentEventRef: PAYMENT_EVENT_REF,
      refundReference: PROVIDER_REFUND_REFERENCE,
      amountMinor: 10000n,
      currency: 'USD',
      ...overrides,
    },
  };
}

export class StubUnknownRecoveryBinding implements UnknownRecoveryBindingPort {
  constructor(readonly binding: UnknownRecoveryBindingSnapshot | null = authoritativeBinding()) {}

  async getAuthoritative(): Promise<UnknownRecoveryBindingSnapshot | null> {
    return this.binding;
  }
}

export class StubUnknownRecoveryEvidence implements UnknownRecoveryEvidencePort {
  readonly calls: Array<{
    readonly tenantId: string;
    readonly orderId: string;
    readonly orderItemId: string;
    readonly refundId: string;
    readonly bindingId: string;
    readonly providerRefundReference: string | null;
    readonly evidenceSha256: string;
  }> = [];
  result: UnknownRecoveryEvidenceResult = {
    kind: 'UNAVAILABLE',
    reasonCode: 'PROVIDER_AUTHORITATIVE_EVIDENCE_MISSING',
  };

  async retrieve(input: {
    readonly tenantId: string;
    readonly orderId: string;
    readonly orderItemId: string;
    readonly refundId: string;
    readonly bindingId: string;
    readonly providerRefundReference: string | null;
    readonly evidenceSha256: string;
  }): Promise<UnknownRecoveryEvidenceResult> {
    this.calls.push(input);
    return this.result;
  }
}

export function zeroFeeQuote(
  overrides: Partial<QuoteFinancialSnapshot> = {},
): QuoteFinancialSnapshot {
  return {
    quoteId: '01J0000000000000000000000Q',
    quoteHash: DIGEST_A,
    productAmountMinor: 10000n,
    buyerPlatformFeeMinor: 0n,
    merchantCommissionMinor: 0n,
    buyerPayableTotalMinor: 10000n,
    merchantNetAmountMinor: 10000n,
    pricingCurrency: 'USD',
    transactionCurrency: 'USD',
    feePolicyVersion: 1,
    ...overrides,
  };
}

export function feeQuote(): QuoteFinancialSnapshot {
  return zeroFeeQuote({
    productAmountMinor: 1000n,
    buyerPlatformFeeMinor: 100n,
    merchantCommissionMinor: 50n,
    buyerPayableTotalMinor: 1100n,
    merchantNetAmountMinor: 950n,
  });
}

export function refundOrderContext(
  overrides: Partial<RefundOrderContext> = {},
): RefundOrderContext {
  return {
    tenantId: TENANT,
    buyerRef: BUYER,
    orderId: ORDER_ID,
    orderItemId: ORDER_ITEM_ID,
    orderNo: 'GC-R1-0001',
    productId: '01J0000000000000000000000D',
    orderStatus: 'paid',
    amountMinor: 10000n,
    currency: 'USD',
    quoteSnapshot: zeroFeeQuote(),
    originalJournalId: '01J0000000000000000000000J',
    arOutstandingMinor: 0n,
    entitlementId: 'ENT-R1-0001',
    entitlementStatus: 'active',
    fulfillmentSignal: 'NONE',
    ...overrides,
  };
}

export function refundRecord(overrides: Partial<RefundRecord> = {}): RefundRecord {
  const context = refundOrderContext();
  return {
    refundId: '01J0000000000000000000000R',
    tenantId: context.tenantId,
    buyerRef: context.buyerRef,
    orderId: context.orderId,
    orderItemId: context.orderItemId,
    orderNo: context.orderNo,
    productId: context.productId,
    amountMinor: 10000n,
    currency: context.currency,
    reason: 'digital goods were not delivered',
    status: 'PROCESSING',
    generation: 3,
    providerStatus: 'SUCCEEDED',
    providerRefundReference: PROVIDER_REFUND_REFERENCE,
    providerFundSource: 'GCOS_CASH_CLEARING',
    ledgerStatus: 'NOT_ATTEMPTED',
    ledgerJournalId: null,
    evidenceDigest: DIGEST_A,
    idempotencyKey: 'refund-request:integration',
    isMockRefund: true,
    isFullRefund: false,
    cumulativeRefundMinor: 0n,
    refundIncrementMinor: 10000n,
    entitlementRevoked: false,
    quoteSnapshot: context.quoteSnapshot ?? zeroFeeQuote(),
    originalJournalId: context.originalJournalId,
    arOutstandingMinor: context.arOutstandingMinor,
    entitlementId: context.entitlementId,
    createdAt: '2026-12-03T00:00:00.000Z',
    updatedAt: '2026-12-03T00:00:00.000Z',
    audits: [],
    ...overrides,
  };
}

export class StubLedger implements RefundLedgerPort {
  readonly calls: Array<{ tenantId: string; refundId: string }> = [];
  result: PostingResult = { kind: 'OBSERVED_ONLY', journalId: null };

  async postRefundSucceeded(input: { tenantId: string; refundId: string }): Promise<PostingResult> {
    this.calls.push({ ...input });
    return this.result;
  }
}

export class StubMock implements MockRefundPort {
  readonly calls: string[] = [];
  defaultResult: MockRefundResult = mockResult();

  async execute(input: {
    readonly refundId: string;
    readonly tenantId: string;
    readonly amountMinor: bigint;
    readonly currency: string;
    readonly scenario: 'SUCCESS' | 'FAIL' | 'UNKNOWN' | 'DUPLICATE' | 'CONFLICT';
  }): Promise<MockRefundResult> {
    this.calls.push(input.scenario);
    return this.defaultResult;
  }
}

export function mockResult(overrides: Partial<MockRefundResult> = {}): MockRefundResult {
  return {
    providerStatus: 'SUCCEEDED',
    providerRefundReference: PROVIDER_REFUND_REFERENCE,
    evidenceDigest: DIGEST_A,
    providerFundSource: 'GCOS_CASH_CLEARING',
    providerRefundConfirmed: true,
    reasonCode: 'MOCK_REFUND_SUCCESS',
    ...overrides,
  };
}

export interface RefundHarness {
  readonly repository: InMemoryRefundRepository;
  readonly mock: MockRefundPort;
  readonly entitlement: InMemoryEntitlementRevocationAdapter;
  readonly ledger: RefundLedgerPort;
  readonly bindingLookup: UnknownRecoveryBindingPort;
  readonly evidenceLookup: UnknownRecoveryEvidencePort;
  readonly service: RefundService;
  readonly stubLedger: StubLedger | null;
  readonly stubEvidence: StubUnknownRecoveryEvidence | null;
  readonly ledgerStore: InMemoryLedgerStore | null;
}

export function createHarness(
  options: {
    readonly quote?: QuoteFinancialSnapshot;
    readonly context?: Partial<RefundOrderContext>;
    readonly ledger?: RefundLedgerPort;
    readonly mock?: MockRefundPort;
    readonly binding?: UnknownRecoveryBindingSnapshot | null;
    readonly evidence?: UnknownRecoveryEvidencePort | null;
    readonly realLedger?: boolean;
  } = {},
): RefundHarness {
  const quote = options.quote ?? zeroFeeQuote();
  const repository = new InMemoryRefundRepository();
  const entitlement = new InMemoryEntitlementRevocationAdapter();
  let ledgerStore: InMemoryLedgerStore | null = null;
  let ledger: RefundLedgerPort;

  if (options.ledger) {
    ledger = options.ledger;
  } else if (options.realLedger) {
    ledgerStore = new InMemoryLedgerStore();
    ledger = new RefundLedgerIntegrationService(
      repository,
      new FinancialLedgerPostingService(ledgerStore),
    );
  } else {
    ledger = new StubLedger();
  }

  const mock = options.mock ?? new MockRefundAdapter();
  const bindingLookup = new StubUnknownRecoveryBinding(
    options.binding === undefined ? authoritativeBinding() : options.binding,
  );
  const evidenceLookup =
    options.evidence ??
    (options.evidence === null
      ? new FailClosedUnknownRecoveryEvidenceAdapter()
      : new StubUnknownRecoveryEvidence());
  const context = refundOrderContext({ quoteSnapshot: quote, ...options.context });
  void repository.seedOrderContext(context);
  entitlement.seed(context.tenantId, context.orderId, 'active');

  return {
    repository,
    mock,
    entitlement,
    ledger,
    bindingLookup,
    evidenceLookup,
    service: new RefundService(
      repository,
      mock,
      ledger,
      entitlement,
      bindingLookup,
      evidenceLookup,
    ),
    stubLedger: ledger instanceof StubLedger ? ledger : null,
    stubEvidence: evidenceLookup instanceof StubUnknownRecoveryEvidence ? evidenceLookup : null,
    ledgerStore,
  };
}

export function seedContext(
  harness: RefundHarness,
  overrides: Partial<RefundOrderContext> = {},
): void {
  const base = refundOrderContext(overrides);
  void harness.repository.seedOrderContext({
    ...base,
    ...(overrides.quoteSnapshot ? { quoteSnapshot: overrides.quoteSnapshot } : {}),
  });
}

export async function requestRefund(
  service: RefundService,
  overrides: Partial<RequestRefundInput> = {},
) {
  return service.requestRefund({
    tenantId: TENANT,
    buyerRef: BUYER,
    orderId: ORDER_ID,
    amountMinor: 10000n,
    currency: 'USD',
    reason: 'digital goods were not delivered',
    idempotencyKey: 'idem-r1-001',
    requestId: 'req-r1-001',
    ...overrides,
  });
}

export async function approveRefund(
  service: RefundService,
  refundId: string,
  options: { readonly expectedGeneration?: number } = {},
) {
  const reviewing = await service.startReview({
    refundId,
    actorId: PLATFORM_ACTOR,
    reasonCode: 'PLATFORM_REVIEW_STARTED',
    expectedGeneration: options.expectedGeneration,
  });
  return service.decide({
    refundId,
    decision: 'APPROVED',
    actorId: PLATFORM_ACTOR,
    reasonCode: 'PLATFORM_REFUND_APPROVED',
    expectedGeneration: reviewing.generation,
  });
}
