/**
 * Buyer refund request transport (INTERNAL_SIMULATION / LOCAL_ONLY).
 * The frozen PAY-008 / DR-REF semantics remain server-side; this module only
 * submits the existing request/cancel/get endpoints with the required CSRF
 * and Idempotency-Key headers.
 */
import { opsCall } from './ops-api';

export interface BuyerRefundView {
  refundId: string;
  status: string;
  providerStatus: string;
  ledgerStatus: string;
  amountMinor: string;
  currency: string;
  isMockRefund: true;
  authoritativeEvidenceAvailable: boolean;
  evidenceMode?: 'MOCK_ONLY_ORDER_BINDING' | 'NO_AUTHORITATIVE_BINDING';
  evidenceDigest: string | null;
  providerRefundReference: string | null;
  createdAt: string;
  updatedAt: string;
}

export function createBuyerRefundRequest(input: {
  csrfToken: string;
  /** Public display order number (GC-YYYYMMDD-XXXXXXXX), never an internal id. */
  orderNo: string;
  amountMinor: number;
  currency: string;
  reason: string;
  idempotencyKey: string;
}): Promise<BuyerRefundView> {
  const { csrfToken, idempotencyKey, orderNo, ...body } = input;
  return opsCall<BuyerRefundView>(
    `/buyer/orders/${encodeURIComponent(orderNo)}/refund-requests`,
    {
      method: 'POST',
      headers: { 'idempotency-key': idempotencyKey },
      body: JSON.stringify({
        reason: body.reason,
        amount: { amount_minor: body.amountMinor, currency: body.currency },
      }),
    },
    { csrfToken },
  );
}

export function getBuyerRefund(csrfToken: string, refundId: string): Promise<BuyerRefundView> {
  return opsCall<BuyerRefundView>(`/buyer/refunds/${encodeURIComponent(refundId)}`, undefined, {
    csrfToken,
  });
}

export function cancelBuyerRefund(csrfToken: string, refundId: string): Promise<BuyerRefundView> {
  return opsCall<BuyerRefundView>(
    `/buyer/refunds/${encodeURIComponent(refundId)}/cancel`,
    { method: 'POST', body: JSON.stringify({}) },
    { csrfToken },
  );
}
