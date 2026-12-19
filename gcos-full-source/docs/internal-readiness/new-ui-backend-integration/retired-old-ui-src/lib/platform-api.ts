import { requestApi } from './api-result';
/**
 * Platform console API client. Calls go to the same-origin /api/v1 proxy; the
 * browser sends BOTH cookies automatically, but the NestJS PlatformGuard only
 * honors the dedicated gcos_platform_session cookie — a merchant session can
 * never authenticate platform APIs. No role/tenant_id is computed here.
 */

/** Second unified implementation: platform incident + SLA projection. */
export interface PlatformIncidentSla {
  responseDueAt: string;
  resolutionDueAt: string;
  state: 'WITHIN_TARGET' | 'RESPONSE_BREACHED' | 'RESOLUTION_BREACHED' | 'CLOSED';
  breached: boolean;
}

export interface PlatformIncidentEvent {
  at: string;
  actor: string;
  from: string | null;
  to: string;
  reason: string;
}

export interface PlatformIncident {
  incident: {
    id: string;
    title: string;
    severity: 'SEV1' | 'SEV2' | 'SEV3' | 'SEV4';
    ownerId: string | null;
    createdAt: string;
    state:
      | 'DETECTED'
      | 'ACKNOWLEDGED'
      | 'INVESTIGATING'
      | 'MITIGATING'
      | 'RESOLVED'
      | 'POSTMORTEM'
      | 'CLOSED';
    events: PlatformIncidentEvent[];
  };
  sla: PlatformIncidentSla | null;
  escalation: 'NONE' | 'L1_RESPONSE' | 'L2_RESOLUTION';
}

export interface PlatformIdentity {
  user_id: string;
  role: string;
  email: string;
  display_name: string;
  permissions: string[];
}

interface Ok<T> {
  ok: true;
  data: T;
  request_id: string;
}
interface Fail {
  ok: false;
  error: { code: string; message: string; request_id: string; retryable: boolean };
}
export type ApiResult<T> = Ok<T> | Fail;

async function call<T>(path: string, init?: RequestInit): Promise<ApiResult<T>> {
  return requestApi<T>(path, init);
}

export function platformLogin(
  email: string,
  password: string,
): Promise<ApiResult<PlatformIdentity>> {
  return call('/platform/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
}

export function platformLogout(): Promise<ApiResult<{ logged_out: boolean }>> {
  return call('/platform/auth/logout', { method: 'POST' });
}

export function platformMe(): Promise<ApiResult<PlatformIdentity>> {
  return call('/platform/auth/me');
}

export interface PlatformDashboard {
  merchant_total: number;
  merchant_active: number;
  merchant_suspended: number;
  store_total: number;
  product_published: number;
  order_total: number;
  order_mock_paid: number;
  payment_mode: string;
  payment_notice: string;
  recent_merchants: Array<{ id: string; name: string; status: string; created_at: string }>;
  recent_orders: Array<{
    order_no: string;
    status: string;
    product_name_snapshot: string;
    amount_minor: number;
    pricing_currency: string;
    created_at: string;
  }>;
}

export interface MerchantRow {
  id: string;
  name: string;
  status: string;
  created_at: string;
  display_name: string | null;
  contact_email: string | null;
  user_count: number;
  store_count: number;
  product_count: number;
  order_count: number;
}

export interface MerchantDetail {
  merchant: {
    id: string;
    name: string;
    status: string;
    created_at: string;
    display_name: string | null;
    contact_email: string | null;
  } | null;
  users: Array<{ user_id: string; role: string; email: string }>;
  stores: Array<{ id: string; name: string; slug: string; is_public: boolean; status: string }>;
  products: Array<{
    id: string;
    name: string;
    status: string;
    amount_minor: number;
    pricing_currency: string;
  }>;
  orders: Array<{
    order_no: string;
    status: string;
    buyer_email: string;
    amount_minor: number;
    pricing_currency: string;
    is_mock_payment: boolean;
    created_at: string;
  }>;
}

export interface StoreRow {
  id: string;
  tenant_id: string;
  merchant_name: string;
  name: string;
  slug: string;
  is_public: boolean;
  status: string;
  created_at: string;
  product_count: number;
}
export interface ProductRow {
  id: string;
  tenant_id: string;
  merchant_name: string;
  store_id: string;
  store_name: string | null;
  name: string;
  category: string | null;
  status: string;
  amount_minor: number;
  pricing_currency: string;
  has_digital: boolean;
  created_at: string;
}
export interface OrderRefundLink {
  refundId: string;
  status: string;
  amountMinor: string;
  currency: string;
  createdAt: string;
}
export interface OrderRow {
  order_no: string;
  tenant_id: string;
  merchant_name: string;
  product_name: string;
  buyer_email: string;
  status: string;
  is_mock_payment: boolean;
  amount_minor: number;
  pricing_currency: string;
  entitlement_active: number;
  created_at: string;
  refunds?: OrderRefundLink[];
}
export interface AuditRow {
  id: string;
  actor_user_id: string;
  actor_role: string;
  action_type: string;
  target_type: string;
  target_id: string | null;
  reason: string | null;
  result: string;
  created_at: string;
}

export interface PlatformRefundView {
  refundId: string;
  status: string;
  providerStatus: string;
  ledgerStatus: string;
  amountMinor: string;
  currency: string;
  isFullRefund: boolean;
  entitlementRevoked: boolean;
  /** D-3 Policy B: false means executable refund actions must stay disabled. */
  authoritativeEvidenceAvailable?: boolean;
  evidenceMode?: 'MOCK_ONLY_ORDER_BINDING' | 'NO_AUTHORITATIVE_BINDING';
  evidenceDigest?: string | null;
  statusHistory?: Array<{ action?: string; reasonCode?: string; createdAt?: string }>;
  generation: number;
  createdAt: string;
  updatedAt: string;
}

export interface PlatformLedgerResponse {
  mode: 'FINANCIAL_EVENT_INDEX';
  raw_journal_access: 'BLOCKED_UNAUTHORIZED_ROLE';
  items: Array<{
    tenant_id: string;
    source: 'FINANCIAL_EVENT' | 'REFUND';
    reference: string;
    order_no: string;
    status: string;
    amount_minor: string;
    currency: string;
    event_id: string | null;
    journal_id: string | null;
    recorded_state: string | null;
    digest: string | null;
    policy_version: number | null;
  }>;
}

export interface PlatformMerchantReview {
  tenantId: string;
  state: 'NOT_SUBMITTED' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'NEEDS_INFO' | string;
  reasonCode: string | null;
  reviewerUserId: string | null;
  reviewedAt: string | null;
  policyVersion: number;
  createdAt: string;
  updatedAt: string;
}

export interface PlatformMerchantReviewDecision {
  tenantId: string;
  state: string;
  reviewerUserId: string;
  reviewedAt: string;
}

export interface PlatformLedgerEvent {
  eventId: string;
  tenantId: string;
  ownerScope: string;
  eventType: string;
  sourceDomain: string;
  externalReference: string | null;
  digest: string | null;
  amountMinor: string;
  currency: string;
  recordedState: string;
  policyVersion: number;
  effectiveAt: string;
}

export interface PlatformLedgerJournal {
  journalId: string;
  tenantId: string;
  ownerScope: string;
  journalType: string;
  currency: string;
  businessDate: string;
  postedAt: string;
  sourceEventId: string | null;
  reversalOfJournalId: string | null;
  journalDigest: string | null;
}

export interface PlatformLedgerProjection {
  events: PlatformLedgerEvent[];
  journals: PlatformLedgerJournal[];
}

export interface PlatformRiskItem {
  kind:
    'REFUND_UNKNOWN' | 'REFUND_LEDGER_REVIEW' | 'ORDER_ENTITLEMENT_MISSING' | 'MERCHANT_SUSPENDED';
  tenant_id: string;
  reference: string;
  detail: string;
}

export const platformApi = {
  dashboard: () => call<PlatformDashboard>('/platform/dashboard'),
  merchants: (search: string) =>
    call<MerchantRow[]>(`/platform/merchants?search=${encodeURIComponent(search)}`),
  merchantDetail: (id: string) =>
    call<MerchantDetail>(`/platform/merchants/${encodeURIComponent(id)}`),
  setStatus: (id: string, status: string, reason: string, confirmPassword: string) =>
    call<{ tenant_id: string; from: string; to: string; audit_id: string }>(
      `/platform/merchants/${encodeURIComponent(id)}/status`,
      { method: 'POST', body: JSON.stringify({ status, reason, confirmPassword }) },
    ),
  stores: () => call<StoreRow[]>('/platform/stores'),
  products: () => call<ProductRow[]>('/platform/products'),
  orders: (status: string) =>
    call<OrderRow[]>(`/platform/orders?status=${encodeURIComponent(status)}`),
  audit: (limit = 100) => call<AuditRow[]>(`/platform/audit?limit=${limit}`),
  refunds: (tenantId?: string) =>
    call<PlatformRefundView[]>(
      `/platform/refunds${tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : ''}`,
    ),
  refundReview: (refundId: string, confirmPassword: string) =>
    call<PlatformRefundView>(`/platform/refunds/${encodeURIComponent(refundId)}/review`, {
      method: 'POST',
      body: JSON.stringify({ confirmPassword }),
    }),
  refundDecision: (
    refundId: string,
    decision: 'APPROVED' | 'REJECTED',
    reasonCode: string,
    confirmPassword: string,
    expectedGeneration?: number,
  ) =>
    call<PlatformRefundView>(`/platform/refunds/${encodeURIComponent(refundId)}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision, reasonCode, confirmPassword, expectedGeneration }),
    }),
  refundSubmit: (
    refundId: string,
    scenario: 'SUCCESS' | 'FAIL' | 'UNKNOWN' | 'DUPLICATE' | 'CONFLICT',
    confirmPassword: string,
    expectedGeneration?: number,
  ) =>
    call<PlatformRefundView>(`/platform/refunds/${encodeURIComponent(refundId)}/submit`, {
      method: 'POST',
      body: JSON.stringify({ channel: 'MOCK', scenario, confirmPassword, expectedGeneration }),
    }),
  refundResolveUnknown: (
    refundId: string,
    resolution: 'PROCESSING' | 'SUCCEEDED' | 'FAILED',
    evidenceSha256: string,
    reasonCode: string,
    confirmPassword: string,
    expectedGeneration?: number,
  ) =>
    call<PlatformRefundView>(`/platform/refunds/${encodeURIComponent(refundId)}/resolve-unknown`, {
      method: 'POST',
      body: JSON.stringify({
        resolution,
        evidenceSha256,
        reasonCode,
        confirmPassword,
        expectedGeneration,
      }),
    }),
  orderDetail: (orderNo: string) =>
    call<OrderRow>(`/platform/orders/${encodeURIComponent(orderNo)}/detail`),
  ledger: () => call<PlatformLedgerResponse>('/platform/ledger'),
  /** Migration 0026: dedicated read-only event/journal projection. */
  ledgerProjection: (afterEvents?: string, afterJournals?: string) => {
    const q = new URLSearchParams();
    if (afterEvents) q.set('afterEvents', afterEvents);
    if (afterJournals) q.set('afterJournals', afterJournals);
    const suffix = q.toString();
    return call<PlatformLedgerProjection>(
      `/platform/ledger/projection${suffix ? `?${suffix}` : ''}`,
    );
  },
  risk: () => call<PlatformRiskItem[]>('/platform/risk'),
  /** Second unified implementation: incident list with derived SLA state. */
  incidents: (limit?: number) =>
    call<PlatformIncident[]>(
      `/platform/ops/incidents${limit === undefined ? '' : `?limit=${limit}`}`,
    ),
  incident: (id: string) =>
    call<PlatformIncident>(`/platform/ops/incidents/${encodeURIComponent(id)}`),
  createIncident: (input: { title: string; severity: 'SEV1' | 'SEV2' | 'SEV3' | 'SEV4' }) =>
    call<PlatformIncident>('/platform/ops/incidents', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  transitionIncident: (id: string, to: string, reason: string) =>
    call<PlatformIncident>(`/platform/ops/incidents/${encodeURIComponent(id)}/transitions`, {
      method: 'POST',
      body: JSON.stringify({ to, reason }),
    }),
  /** Migration 0026: token-hash gated KYB review list and step-up decision. */
  merchantReviews: () => call<PlatformMerchantReview[]>('/platform/merchant-reviews'),
  decideMerchantReview: (
    tenantId: string,
    decision: 'PENDING' | 'APPROVED' | 'REJECTED' | 'NEEDS_INFO',
    reasonCode: string,
    confirmPassword: string,
  ) =>
    call<PlatformMerchantReviewDecision>(
      `/platform/merchant-reviews/${encodeURIComponent(tenantId)}/decide`,
      { method: 'POST', body: JSON.stringify({ decision, reasonCode, confirmPassword }) },
    ),
};

export function formatMoney(minor: number, currency: string): string {
  try {
    return new Intl.NumberFormat('zh-CN', { style: 'currency', currency }).format(minor / 100);
  } catch {
    return `${currency} ${(minor / 100).toFixed(2)}`;
  }
}

export function fmtDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('zh-CN');
}

/**
 * UI mirror of the API compatibility aliases. Migration 0026 dedicated bits are
 * authoritative when present; the alias is only a rollback/legacy fallback so
 * an old deployment does not instantly hide existing routes.
 */
const UI_PERMISSION_ALIASES: Readonly<Record<string, string>> = Object.freeze({
  'platform:refund:read': 'platform:order:read',
  'platform:refund:decide': 'platform:audit:read',
  'platform:refund:submit': 'platform:audit:read',
  // D-2 FINAL: no legacy alias. `refund:resolve` is OWNER/ADMIN only.
  'platform:ledger:read': 'platform:audit:read',
  'platform:risk:read': 'platform:order:read',
});

export function effectiveUIPermissions(
  required: string,
  sessionPermissions: readonly string[],
): string[] {
  const alias = UI_PERMISSION_ALIASES[required];
  if (!alias) return [required];
  if (sessionPermissions.includes(required)) return [required];
  return [alias];
}

export function hasPlatformPermission(
  identity: PlatformIdentity | null,
  permission: string,
): boolean {
  if (!identity) return false;
  return effectiveUIPermissions(permission, identity.permissions).some((p) =>
    identity.permissions.includes(p),
  );
}
