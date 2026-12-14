import { isUlid, newUlid } from '@gcos/shared';
import {
  MOCK_ONLY_FACT_MODE,
  mockOrderBindingDigest,
  ORDER_BINDING_POLICY_VERSION,
} from '../order-binding/order-binding.domain';
import { RefundDomainError } from './refund.errors';
import {
  assertEvidenceDigest,
  createRefundAudit,
  refundEvidenceIdempotencyKey,
  refundRequestIdempotencyKey,
} from './refund.evidence';
import { assertRefundTransition, OCCUPYING_REFUND_STATES } from './refund.state-machine';
import type {
  EntitlementRevocationPort,
  MockRefundPort,
  MockRefundResult,
  RefundLedgerPort,
  RefundRepositoryPort,
  UnknownRecoveryBindingPort,
  UnknownRecoveryEvidencePort,
} from './refund.ports';
import type {
  RefundActorType,
  RefundOrderContext,
  RefundRecord,
  RefundStatus,
} from './refund.types';
import type {
  UnknownRecoveryBindingSnapshot,
  UnknownRecoveryEvidenceResult,
} from './refund-unknown-evidence';

export interface RequestRefundInput {
  readonly tenantId?: string;
  readonly buyerRef: string;
  readonly orderId: string;
  readonly amountMinor: bigint;
  readonly currency: string;
  readonly reason: string;
  readonly idempotencyKey: string;
  readonly requestId: string;
}

export interface DecisionInput {
  readonly refundId: string;
  readonly decision: 'APPROVED' | 'REJECTED';
  readonly actorId: string;
  readonly reasonCode: string;
  readonly expectedGeneration?: number;
}

export interface UnknownResolutionInput {
  readonly refundId: string;
  readonly resolution: 'PROCESSING' | 'SUCCEEDED' | 'FAILED';
  readonly evidenceSha256: string;
  readonly reasonCode: string;
  readonly actorId: string;
  readonly expectedGeneration?: number;
}

export interface RefundExecutionResult {
  readonly record: RefundRecord;
  readonly mockResult: MockRefundResult;
  readonly duplicate: boolean;
  readonly conflict: boolean;
}

const NEEDS_REVIEW_REASONS: ReadonlySet<string> = new Set([
  'REFUND_CUMULATIVE_REGRESSION',
  'V1_REAL_REVENUE_POLICY_MISSING',
  'FEE_POLICY_VERSION_MISMATCH',
  'REFUND_ACCOUNT_DIRECTION_UNRESOLVED',
  'REFUND_DIGEST_INVALID',
  'NEEDS_REVIEW_INVALID_REFUND_BASIS',
  'REFUND_CUMULATIVE_STATE_REGRESSION',
  'REFUND_EVIDENCE_MISSING',
]);

export class RefundService {
  constructor(
    private readonly repository: RefundRepositoryPort,
    private readonly mock: MockRefundPort,
    private readonly ledger: RefundLedgerPort,
    private readonly entitlement: EntitlementRevocationPort,
    private readonly bindingLookup: UnknownRecoveryBindingPort,
    private readonly evidenceLookup: UnknownRecoveryEvidencePort,
  ) {}

  async requestRefund(input: RequestRefundInput): Promise<RefundRecord> {
    if (input.amountMinor <= 0n) {
      throw new RefundDomainError('REFUND_AMOUNT_INVALID', 'Refund amount must be positive');
    }
    const context = input.tenantId
      ? await this.repository.getOrderContext(input.tenantId, input.orderId)
      : await this.repository.findOrderContextByOrderId(input.orderId);
    if (!context) throw new RefundDomainError('REFUND_NOT_FOUND', 'Order not found');
    const tenantId = context.tenantId;
    if (input.buyerRef !== context.buyerRef) {
      throw new RefundDomainError('REFUND_FORBIDDEN', 'Refund is not bound to this buyer');
    }
    if (context.orderStatus !== 'paid' || context.fulfillmentSignal === 'CANDIDATE') {
      throw new RefundDomainError('REFUND_NOT_ALLOWED', 'Order is not refundable in v1');
    }
    if (input.currency !== context.currency) {
      throw new RefundDomainError(
        'REFUND_NOT_ALLOWED',
        'Refund currency must match order currency',
      );
    }

    // Commercial V1 Phase 2 / policy B: a Mock order may only enter the refund
    // flow when it carries authoritative payment/settlement evidence. Fail
    // stable (422) and BEFORE any write, instead of letting the DB raise raw
    // REFUND_ULID_INVALID / FINANCIAL_REVERSAL_JOURNAL_MISSING (500). Do not
    // manufacture a journal or set ledgerStatus=NOT_APPLICABLE.
    const quoteOk = !!context.quoteSnapshot && isUlid(context.quoteSnapshot.quoteId);
    const bindingEvidence =
      context.evidenceMode === 'MOCK_ONLY_ORDER_BINDING' &&
      quoteOk &&
      isUlid(context.bindingId ?? '') &&
      /^[0-9a-f]{64}$/.test(context.bindingEvidenceSha256 ?? '');
    const legacyEvidence =
      context.evidenceMode !== 'MOCK_ONLY_ORDER_BINDING' &&
      context.evidenceMode !== 'NO_AUTHORITATIVE_BINDING' &&
      quoteOk &&
      isUlid(context.originalJournalId);
    if (!bindingEvidence && !legacyEvidence) {
      throw new RefundDomainError(
        'REFUND_AUTHORITATIVE_EVIDENCE_MISSING',
        'Order is not refundable: missing authoritative order binding or settlement evidence',
        422,
      );
    }

    if (!context.quoteSnapshot) {
      throw new RefundDomainError(
        'REFUND_AUTHORITATIVE_EVIDENCE_MISSING',
        'Order is not refundable: missing authoritative quote snapshot',
        422,
      );
    }

    const quoteSnapshot = context.quoteSnapshot;

    const key = refundRequestIdempotencyKey({
      tenantId,
      orderItemId: context.orderItemId,
      idempotencyKey: input.idempotencyKey,
    });
    return this.repository.withOrderItemLock(tenantId, context.orderItemId, async () => {
      const existing = await this.repository.findByRequestIdempotency(key);
      if (existing) {
        if (
          existing.amountMinor !== input.amountMinor ||
          existing.currency !== input.currency ||
          existing.reason !== input.reason
        ) {
          throw new RefundDomainError(
            'REFUND_STATE_CONFLICT',
            'Same idempotency key, different request',
          );
        }
        return existing;
      }
      const all = await this.repository.listByTenant(tenantId);
      const cumulative = this.cumulativeFor(context, all);
      if (cumulative + input.amountMinor > context.amountMinor) {
        throw new RefundDomainError('REFUND_NOT_ALLOWED', 'Refund exceeds order item total');
      }
      if (cumulative + input.amountMinor > quoteSnapshot.productAmountMinor) {
        throw new RefundDomainError('REFUND_NOT_ALLOWED', 'Refund exceeds financial principal');
      }
      const now = new Date().toISOString();
      const refundId = newUlid();
      const record: RefundRecord = {
        refundId,
        tenantId,
        buyerRef: input.buyerRef,
        orderId: context.orderId,
        orderItemId: context.orderItemId,
        orderNo: context.orderNo,
        productId: context.productId,
        amountMinor: input.amountMinor,
        currency: input.currency,
        reason: input.reason,
        status: 'REQUESTED',
        generation: 1,
        providerStatus: 'NONE',
        providerRefundReference: null,
        providerFundSource: 'UNKNOWN',
        ledgerStatus: 'NOT_ATTEMPTED',
        ledgerJournalId: null,
        evidenceDigest: null,
        idempotencyKey: key,
        isMockRefund: true,
        isFullRefund: false,
        cumulativeRefundMinor: cumulative,
        refundIncrementMinor: input.amountMinor,
        entitlementRevoked: false,
        quoteSnapshot,
        originalJournalId: context.originalJournalId,
        evidenceMode: context.evidenceMode,
        bindingId: context.bindingId,
        bindingEvidenceSha256: context.bindingEvidenceSha256,
        paymentEventRef: context.paymentEventRef,
        financialEventId: context.financialEventId,
        arOutstandingMinor: context.arOutstandingMinor,
        entitlementId: context.entitlementId,
        createdAt: now,
        updatedAt: now,
        audits: [
          createRefundAudit({
            refundId,
            tenantId,
            fromStatus: null,
            toStatus: 'REQUESTED',
            actorType: 'BUYER',
            actorId: input.buyerRef,
            reasonCode: 'BUYER_REFUND_REQUESTED',
            idempotencyKey: key,
            createdAt: now,
          }),
        ],
      };
      await this.repository.insert(record);
      return record;
    });
  }

  async startReview(input: {
    readonly refundId: string;
    readonly actorId: string;
    readonly reasonCode: string;
    readonly expectedGeneration?: number;
  }): Promise<RefundRecord> {
    const record = await this.mustGet(input.refundId);
    this.assertGeneration(record, input.expectedGeneration);
    return this.transition(record, 'UNDER_REVIEW', 'PLATFORM', input.actorId, input.reasonCode);
  }

  async decide(input: DecisionInput): Promise<RefundRecord> {
    const record = await this.mustGet(input.refundId);
    const from = record.status;
    if (from !== 'REQUESTED' && from !== 'UNDER_REVIEW') {
      throw new RefundDomainError('REFUND_STATE_CONFLICT', 'Refund is not undecided');
    }
    if (input.decision === 'APPROVED' && from !== 'UNDER_REVIEW') {
      throw new RefundDomainError(
        'REFUND_STATE_CONFLICT',
        'APPROVED requires UNDER_REVIEW; no direct REQUESTED->APPROVED fast path in v1',
      );
    }
    this.assertGeneration(record, input.expectedGeneration);
    assertRefundTransition(from, input.decision, 'PLATFORM');

    if (input.decision === 'APPROVED') {
      const context = await this.mustContext(record);
      const all = await this.repository.listByTenant(record.tenantId);
      const cumulative = this.cumulativeFor(context, all);
      if (cumulative + record.amountMinor > context.amountMinor) {
        throw new RefundDomainError('REFUND_NOT_ALLOWED', 'Refund exceeds refundable amount');
      }
    }
    return this.transition(record, input.decision, 'PLATFORM', input.actorId, input.reasonCode);
  }

  async reject(input: DecisionInput): Promise<RefundRecord> {
    return this.decide({ ...input, decision: 'REJECTED' });
  }

  async submitRefund(input: {
    readonly refundId: string;
    readonly scenario: 'SUCCESS' | 'FAIL' | 'UNKNOWN' | 'DUPLICATE' | 'CONFLICT';
    readonly actorId: string;
    readonly expectedGeneration?: number;
  }): Promise<RefundExecutionResult> {
    const record = await this.mustGet(input.refundId);
    this.assertGeneration(record, input.expectedGeneration);
    assertRefundTransition(record.status, 'PROCESSING', 'PLATFORM');
    const mockResult = await this.mock.execute({
      refundId: record.refundId,
      tenantId: record.tenantId,
      amountMinor: record.amountMinor,
      currency: record.currency,
      scenario: input.scenario,
    });

    if (mockResult.providerStatus === 'DUPLICATE') {
      return { record, mockResult, duplicate: true, conflict: false };
    }

    const processing = await this.transition(
      record,
      'PROCESSING',
      'PLATFORM',
      input.actorId,
      mockResult.reasonCode,
      mockResult.evidenceDigest,
    );
    const withProvider: RefundRecord = {
      ...processing,
      providerStatus: mockResult.providerStatus === 'CONFLICT' ? 'CONFLICT' : 'PENDING',
      providerRefundReference: mockResult.providerRefundReference,
      evidenceDigest: mockResult.evidenceDigest,
      providerFundSource: mockResult.providerFundSource,
    };
    await this.repository.updateMetadata(withProvider);
    return {
      record: withProvider,
      mockResult,
      duplicate: false,
      conflict: mockResult.providerStatus === 'CONFLICT',
    };
  }

  async executeMockRefund(input: {
    readonly refundId: string;
    readonly scenario: 'SUCCESS' | 'FAIL' | 'UNKNOWN' | 'DUPLICATE' | 'CONFLICT';
    readonly actorId: string;
    readonly expectedGeneration?: number;
  }): Promise<RefundExecutionResult> {
    const submitted = await this.submitRefund(input);
    if (submitted.duplicate) return submitted;
    const confirmed = await this.confirmRefund({
      refundId: input.refundId,
      mockResult: submitted.mockResult,
      actorId: input.actorId,
      expectedGeneration: submitted.record.generation,
    });
    return { ...submitted, record: confirmed, conflict: submitted.conflict };
  }

  async confirmRefund(input: {
    readonly refundId: string;
    readonly mockResult: MockRefundResult;
    readonly actorId: string;
    readonly expectedGeneration?: number;
  }): Promise<RefundRecord> {
    const record = await this.mustGet(input.refundId);
    const digest = assertEvidenceDigestSafe(input.mockResult.evidenceDigest);
    const providerRef = input.mockResult.providerRefundReference;
    const evidenceKey = refundEvidenceIdempotencyKey({
      tenantId: record.tenantId,
      refundId: record.refundId,
      providerRefundReference: providerRef,
    });
    const replay = await this.repository.findByEvidenceIdempotency(evidenceKey);
    if (replay && replay.evidenceDigest === digest) return replay;
    if (record.status !== 'PROCESSING') {
      throw new RefundDomainError('REFUND_STATE_CONFLICT', 'Refund is not PROCESSING');
    }
    this.assertGeneration(record, input.expectedGeneration);
    const firstDigest = await this.repository.getFirstEvidence(record.refundId, providerRef);
    if (firstDigest && firstDigest !== digest) {
      return this.transition(
        {
          ...record,
          providerStatus: 'CONFLICT',
          ledgerStatus: 'NEEDS_REVIEW',
          evidenceDigest: digest,
        },
        'UNKNOWN',
        'PLATFORM',
        input.actorId,
        'EVENT_ID_CONFLICT',
        digest,
      );
    }
    await this.repository.setFirstEvidence(record.refundId, providerRef, digest);
    await this.repository.indexEvidenceIdempotency(evidenceKey, record.refundId);

    const withEvidence: RefundRecord = {
      ...record,
      providerStatus: input.mockResult.providerStatus,
      providerRefundReference: providerRef,
      providerFundSource: input.mockResult.providerFundSource,
      evidenceDigest: digest,
    };

    if (input.mockResult.providerStatus === 'FAILED') {
      return this.transition(
        withEvidence,
        'FAILED',
        'PLATFORM',
        input.actorId,
        input.mockResult.reasonCode,
        digest,
      );
    }
    if (
      input.mockResult.providerStatus === 'UNKNOWN' ||
      input.mockResult.providerStatus === 'CONFLICT'
    ) {
      return this.transition(
        withEvidence,
        'UNKNOWN',
        'PLATFORM',
        input.actorId,
        input.mockResult.reasonCode,
        digest,
      );
    }
    if (input.mockResult.providerStatus !== 'SUCCEEDED') {
      return this.transition(
        withEvidence,
        'UNKNOWN',
        'PLATFORM',
        input.actorId,
        'REFUND_PROVIDER_RESULT_INVALID',
        digest,
      );
    }
    return this.finalizeSuccess(withEvidence, input.actorId, 'MOCK_REFUND_SUCCESS', digest);
  }

  /**
   * P0-A safety containment.
   *
   * A 64-hex digest, platform RBAC or step-up is never sufficient authority.
   * Every recovery is serialised by the order-item lock and re-read inside the
   * lock. Any missing or inconsistent binding/context/evidence condition leaves
   * the refund UNKNOWN and returns before ledger posting or revocation.
   */
  async resolveUnknown(input: UnknownResolutionInput): Promise<RefundRecord> {
    const initial = await this.mustGet(input.refundId);
    return this.repository.withOrderItemLock(initial.tenantId, initial.orderItemId, async () => {
      const record = await this.mustGet(input.refundId);
      if (record.status !== 'UNKNOWN') {
        throw new RefundDomainError('REFUND_STATE_CONFLICT', 'Refund is not UNKNOWN');
      }
      this.assertGeneration(record, input.expectedGeneration);
      assertRefundTransition(record.status, input.resolution, 'PLATFORM');

      const digest = assertEvidenceDigestSafe(input.evidenceSha256);
      const context = await this.mustContext(record);
      const binding = await this.bindingLookup.getAuthoritative(record.tenantId, record.orderId);
      if (!binding) return this.denyUnknownRecovery('NO_AUTHORITATIVE_BINDING');

      this.assertBindingAuthority(record, context, binding);

      const evidenceResult = await this.evidenceLookup.retrieve({
        tenantId: record.tenantId,
        orderId: record.orderId,
        orderItemId: record.orderItemId,
        refundId: record.refundId,
        bindingId: binding.bindingId,
        providerRefundReference: record.providerRefundReference,
        evidenceSha256: digest,
      });
      if (evidenceResult.kind !== 'AUTHORITATIVE') {
        return this.denyUnknownRecovery(evidenceResult.reasonCode);
      }
      this.assertAuthoritativeEvidence(record, binding, digest, evidenceResult, input.resolution);

      // Deliberately do NOT set providerFundSource here. Mock binding evidence
      // and a platform decision are not a fund-source fact.
      const withEvidence: RefundRecord = {
        ...record,
        evidenceDigest: digest,
        providerStatus:
          input.resolution === 'SUCCEEDED'
            ? 'SUCCEEDED'
            : input.resolution === 'FAILED'
              ? 'FAILED'
              : 'PENDING',
      };
      if (input.resolution === 'SUCCEEDED') {
        return this.finalizeSuccess(withEvidence, input.actorId, input.reasonCode, digest);
      }
      return this.transition(
        withEvidence,
        input.resolution,
        'PLATFORM',
        input.actorId,
        input.reasonCode,
        digest,
      );
    });
  }

  async cancelRefund(input: {
    readonly refundId: string;
    readonly buyerRef: string;
    readonly reasonCode: string;
  }): Promise<RefundRecord> {
    const record = await this.mustGet(input.refundId);
    if (record.buyerRef !== input.buyerRef) {
      throw new RefundDomainError('REFUND_FORBIDDEN', 'Refund is not bound to this buyer');
    }
    if (record.status !== 'REQUESTED' && record.status !== 'APPROVED') {
      throw new RefundDomainError('REFUND_STATE_CONFLICT', 'Refund cannot be cancelled');
    }
    return this.transition(record, 'CANCELLED', 'BUYER', input.buyerRef, input.reasonCode);
  }

  async get(refundId: string): Promise<RefundRecord | null> {
    return this.repository.get(refundId);
  }

  async listForTenant(tenantId: string): Promise<RefundRecord[]> {
    return this.repository.listByTenant(tenantId);
  }

  async listForBuyer(buyerRef: string): Promise<RefundRecord[]> {
    return this.repository.listByBuyer(buyerRef);
  }

  private cumulativeFor(context: RefundOrderContext, records: readonly RefundRecord[]): bigint {
    return records
      .filter(
        (record) =>
          record.orderItemId === context.orderItemId &&
          OCCUPYING_REFUND_STATES.includes(record.status),
      )
      .reduce((sum, record) => sum + record.amountMinor, 0n);
  }

  private async mustGet(refundId: string): Promise<RefundRecord> {
    const record = await this.repository.get(refundId);
    if (!record) throw new RefundDomainError('REFUND_NOT_FOUND', 'Refund not found');
    return record;
  }

  private async mustContext(record: RefundRecord): Promise<RefundOrderContext> {
    const context = await this.repository.getOrderContext(record.tenantId, record.orderId);
    if (!context) throw new RefundDomainError('REFUND_NOT_FOUND', 'Order context not found');
    return context;
  }

  private denyUnknownRecovery(reason: string): never {
    throw new RefundDomainError(
      'REFUND_AUTHORITATIVE_EVIDENCE_MISSING',
      `REFUND_UNKNOWN_RECOVERY_DENIED:${reason}`,
      422,
    );
  }

  private assertBindingAuthority(
    record: RefundRecord,
    context: RefundOrderContext,
    binding: UnknownRecoveryBindingSnapshot,
  ): void {
    if (binding.factMode !== MOCK_ONLY_FACT_MODE)
      this.denyUnknownRecovery('BINDING_FACT_MODE_INVALID');
    if (binding.status !== 'ACTIVE') this.denyUnknownRecovery('BINDING_INACTIVE');
    if (binding.journalId !== null) this.denyUnknownRecovery('BINDING_JOURNAL_NOT_NULL');
    if (
      binding.tenantId !== record.tenantId ||
      binding.tenantId !== context.tenantId ||
      record.tenantId !== context.tenantId
    ) {
      this.denyUnknownRecovery('BINDING_TENANT_MISMATCH');
    }
    if (
      binding.orderId !== record.orderId ||
      binding.orderId !== context.orderId ||
      record.orderId !== context.orderId
    ) {
      this.denyUnknownRecovery('BINDING_ORDER_MISMATCH');
    }
    if (binding.orderItemId !== record.orderItemId || binding.orderItemId !== context.orderItemId) {
      this.denyUnknownRecovery('BINDING_ORDER_ITEM_MISMATCH');
    }
    if (binding.orderNo !== record.orderNo || binding.orderNo !== context.orderNo) {
      this.denyUnknownRecovery('BINDING_ORDER_NO_MISMATCH');
    }
    if (
      record.evidenceMode !== 'MOCK_ONLY_ORDER_BINDING' ||
      context.evidenceMode !== 'MOCK_ONLY_ORDER_BINDING'
    ) {
      this.denyUnknownRecovery('BINDING_EVIDENCE_MODE_INVALID');
    }
    if (
      !record.bindingId ||
      !context.bindingId ||
      record.bindingId !== binding.bindingId ||
      context.bindingId !== binding.bindingId
    ) {
      this.denyUnknownRecovery('BINDING_ID_MISMATCH');
    }
    if (
      !record.bindingEvidenceSha256 ||
      !context.bindingEvidenceSha256 ||
      record.bindingEvidenceSha256 !== binding.evidenceSha256 ||
      context.bindingEvidenceSha256 !== binding.evidenceSha256
    ) {
      this.denyUnknownRecovery('BINDING_DIGEST_MISMATCH');
    }
    if (
      !record.paymentEventRef ||
      !context.paymentEventRef ||
      record.paymentEventRef !== binding.paymentEventRef ||
      context.paymentEventRef !== binding.paymentEventRef
    ) {
      this.denyUnknownRecovery('PAYMENT_EVENT_REF_MISMATCH');
    }
    if (
      !record.financialEventId ||
      !context.financialEventId ||
      record.financialEventId !== binding.financialEventId ||
      context.financialEventId !== binding.financialEventId
    ) {
      this.denyUnknownRecovery('FINANCIAL_EVENT_ID_MISMATCH');
    }
    if (!context.quoteSnapshot) this.denyUnknownRecovery('QUOTE_SNAPSHOT_MISSING');
    if (
      context.quoteSnapshot.quoteId !== binding.quoteId ||
      context.quoteSnapshot.quoteHash !== binding.quoteHash
    ) {
      this.denyUnknownRecovery('QUOTE_CONTEXT_MISMATCH');
    }
    if (binding.currency !== record.currency || binding.currency !== context.currency) {
      this.denyUnknownRecovery('CURRENCY_MISMATCH');
    }

    let amount: bigint;
    try {
      amount = BigInt(binding.amountMinor);
    } catch {
      return this.denyUnknownRecovery('BINDING_AMOUNT_INVALID');
    }
    if (
      amount <= 0n ||
      record.amountMinor <= 0n ||
      record.amountMinor !== record.refundIncrementMinor
    ) {
      this.denyUnknownRecovery('AMOUNT_MISMATCH');
    }
    if (context.amountMinor !== amount || context.quoteSnapshot.productAmountMinor !== amount) {
      this.denyUnknownRecovery('AMOUNT_MISMATCH');
    }
    if (record.cumulativeRefundMinor + record.amountMinor > amount) {
      this.denyUnknownRecovery('REFUND_EXCEEDS_BINDING_AMOUNT');
    }

    if (
      !isUlid(binding.bindingId) ||
      !isUlid(binding.tenantId) ||
      !isUlid(binding.orderId) ||
      !isUlid(binding.orderItemId) ||
      !isUlid(binding.quoteId) ||
      !isUlid(binding.checkoutAttemptId) ||
      !isUlid(binding.paymentEventId) ||
      !isUlid(binding.financialEventId) ||
      !/^[0-9a-f]{64}$/.test(binding.quoteHash) ||
      !/^[0-9a-f]{64}$/.test(binding.paymentEventDigest) ||
      !/^[0-9a-f]{64}$/.test(binding.financialEventDigest) ||
      !/^[0-9a-f]{64}$/.test(binding.evidenceSha256) ||
      binding.policyVersion !== ORDER_BINDING_POLICY_VERSION ||
      !/^[A-Z]{3}$/.test(binding.currency)
    ) {
      this.denyUnknownRecovery('BINDING_SHAPE_INVALID');
    }
    const recomputed = mockOrderBindingDigest({
      factMode: MOCK_ONLY_FACT_MODE,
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
    });
    if (recomputed !== binding.evidenceSha256)
      this.denyUnknownRecovery('BINDING_DIGEST_UNVERIFIABLE');
  }

  private assertAuthoritativeEvidence(
    record: RefundRecord,
    binding: UnknownRecoveryBindingSnapshot,
    digest: string,
    result: Extract<UnknownRecoveryEvidenceResult, { kind: 'AUTHORITATIVE' }>,
    resolution: UnknownResolutionInput['resolution'],
  ): void {
    const evidence = result.evidence;
    if (assertEvidenceDigestSafe(evidence.evidenceSha256) !== digest) {
      this.denyUnknownRecovery('EVIDENCE_DIGEST_MISMATCH');
    }
    if (
      evidence.tenantId !== binding.tenantId ||
      evidence.orderId !== binding.orderId ||
      evidence.orderItemId !== binding.orderItemId ||
      evidence.bindingId !== binding.bindingId ||
      evidence.paymentEventRef !== binding.paymentEventRef ||
      evidence.currency !== binding.currency ||
      evidence.amountMinor !== BigInt(binding.amountMinor)
    ) {
      this.denyUnknownRecovery('AUTHORITATIVE_EVIDENCE_CONTEXT_MISMATCH');
    }
    if (
      !record.providerRefundReference ||
      evidence.refundReference !== record.providerRefundReference
    ) {
      this.denyUnknownRecovery('AUTHORITATIVE_EVIDENCE_REF_MISMATCH');
    }
    if (evidence.status === 'UNKNOWN' || evidence.status === 'CONFLICT') {
      this.denyUnknownRecovery(`AUTHORITATIVE_STATUS_${evidence.status}`);
    }
    const expectedStatus =
      resolution === 'SUCCEEDED' ? 'SUCCESS' : resolution === 'FAILED' ? 'FAILED' : 'PENDING';
    if (evidence.status !== expectedStatus) {
      this.denyUnknownRecovery('RESOLUTION_AUTHORITATIVE_STATUS_MISMATCH');
    }
  }

  private assertGeneration(record: RefundRecord, expected?: number): void {
    if (expected !== undefined && expected !== record.generation) {
      throw new RefundDomainError('REFUND_STATE_CONFLICT', 'Refund generation conflict');
    }
  }

  private async transition(
    record: RefundRecord,
    to: RefundStatus,
    actorType: RefundActorType,
    actorId: string,
    reasonCode: string,
    evidenceDigest: string | null = null,
  ): Promise<RefundRecord> {
    assertRefundTransition(record.status, to, actorType);
    const now = new Date().toISOString();
    const audit = createRefundAudit({
      refundId: record.refundId,
      tenantId: record.tenantId,
      fromStatus: record.status,
      toStatus: to,
      actorType,
      actorId,
      reasonCode,
      evidenceSha256: evidenceDigest,
      idempotencyKey: record.idempotencyKey,
      createdAt: now,
    });
    const next: RefundRecord = {
      ...record,
      status: to,
      generation: record.generation + 1,
      updatedAt: now,
      audits: [...record.audits, audit],
    };
    await this.repository.appendAudit(audit);
    await this.repository.update(next);
    return next;
  }

  private async finalizeSuccess(
    record: RefundRecord,
    actorId: string,
    reasonCode: string,
    digest: string,
  ): Promise<RefundRecord> {
    const context = await this.mustContext(record);
    const posted = await this.ledger.postRefundSucceeded({
      tenantId: record.tenantId,
      refundId: record.refundId,
    });
    const needsReviewReason =
      posted.kind === 'FINANCIAL_IDEMPOTENCY_CONFLICT' ||
      posted.kind === 'UNKNOWN' ||
      (posted.kind === 'POSTING_REJECTED' && NEEDS_REVIEW_REASONS.has(posted.reason));
    const ledgerStatus = needsReviewReason ? 'NEEDS_REVIEW' : this.ledgerStatus(posted.kind);
    const journalId = 'journalId' in posted ? posted.journalId : null;
    const withLedger: RefundRecord = {
      ...record,
      ledgerStatus,
      ledgerJournalId: journalId,
    };
    if (needsReviewReason) {
      return this.transition(
        withLedger,
        'UNKNOWN',
        'PLATFORM',
        actorId,
        'REFUND_LEDGER_NEEDS_REVIEW',
        digest,
      );
    }
    if (posted.kind === 'REVERSAL_LIMIT_EXCEEDED' || posted.kind === 'POSTING_REJECTED') {
      return this.transition(withLedger, 'FAILED', 'PLATFORM', actorId, posted.kind, digest);
    }

    const succeeded = await this.transition(
      withLedger,
      'SUCCEEDED',
      'PLATFORM',
      actorId,
      reasonCode,
      digest,
    );
    const all = await this.repository.listByTenant(record.tenantId);
    const records = [...all.filter((item) => item.refundId !== succeeded.refundId), succeeded];
    // E-stage Binding evidence still carries a quote snapshot, but the
    // repository type permits a missing one for legacy/NO_BINDING contexts.
    // Never infer full-refund entitlement revocation without a principal.
    const principalMinor = context.quoteSnapshot?.productAmountMinor ?? null;
    const full =
      succeeded.amountMinor === context.amountMinor &&
      principalMinor !== null &&
      this.cumulativeFor(context, records) >= principalMinor;
    if (!full) return succeeded;

    const revoke = await this.entitlement.revokeAllForFullRefund({
      tenantId: record.tenantId,
      orderId: record.orderId,
      refundId: record.refundId,
      evidenceDigest: digest,
    });
    const revoked: RefundRecord = {
      ...succeeded,
      isFullRefund: true,
      entitlementRevoked: revoke.revoked || revoke.alreadyRevoked,
    };
    await this.repository.updateMetadata(revoked);
    return revoked;
  }

  private ledgerStatus(kind: string) {
    switch (kind) {
      case 'POSTED':
        return 'POSTED' as const;
      case 'OBSERVED_ONLY':
        return 'OBSERVED_ONLY' as const;
      case 'DUPLICATE_NOOP':
        return 'DUPLICATE_NOOP' as const;
      case 'FINANCIAL_IDEMPOTENCY_CONFLICT':
      case 'NEEDS_REVIEW':
      case 'UNKNOWN':
        return 'NEEDS_REVIEW' as const;
      case 'REVERSAL_LIMIT_EXCEEDED':
        return 'REVERSAL_LIMIT_EXCEEDED' as const;
      default:
        return 'POSTING_REJECTED' as const;
    }
  }
}

function assertEvidenceDigestSafe(value: unknown): string {
  try {
    return assertEvidenceDigest(value);
  } catch {
    throw new RefundDomainError('REFUND_EVIDENCE_INVALID', 'Refund evidence SHA-256 is invalid');
  }
}
