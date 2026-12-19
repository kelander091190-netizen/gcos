/**
 * Merchant subscription + usage Web API client (second unified implementation).
 *
 * Transport only. The tenant is derived from the httpOnly session cookie on the
 * server; this client never sends a tenant id. Every response carries an
 * INTERNAL_SIMULATION marker: no plan is charged and no usage unit is priced.
 */

const API_BASE = '/api/v1';

export type SubscriptionState = 'TRIALING' | 'ACTIVE' | 'PAUSED' | 'EXPIRED' | 'CANCELED';
export type SubscriptionEvent = 'ACTIVATE' | 'PAUSE' | 'RESUME' | 'CANCEL' | 'EXPIRE';

export interface PlanSnapshot {
  planId: string;
  version: string;
  features: readonly string[];
  entitlements: readonly string[];
  usageLimits: Readonly<Record<string, number>>;
  allowPause: boolean;
  allowDowngrade: boolean;
}

export interface SubscriptionHistoryEntry {
  at: string;
  event: SubscriptionEvent;
  from: SubscriptionState;
  to: SubscriptionState;
}

export interface Subscription {
  id: string;
  tenantId: string;
  plan: PlanSnapshot;
  state: SubscriptionState;
  effectiveFrom: string;
  expiresAt: string | null;
  history: readonly SubscriptionHistoryEntry[];
}

export interface SimulationMarker {
  mode: 'INTERNAL_SIMULATION';
  chargeStatus: 'NOT_PRICED';
  monetaryEffect: 'NONE';
}

export interface SubscriptionView {
  subscription: Subscription;
  simulation: SimulationMarker;
}

export interface SubscriptionEventRecord {
  id: string;
  event: SubscriptionEvent | 'CREATE';
  fromState: SubscriptionState | null;
  toState: SubscriptionState;
  actorRef: string;
  reason: string | null;
  occurredAt: string;
}

export interface EntitlementResponse {
  decision: {
    allowed: boolean;
    code:
      | 'ALLOWED'
      | 'INACTIVE_SUBSCRIPTION'
      | 'EXPIRED_SUBSCRIPTION'
      | 'NOT_ENTITLED'
      | 'NOT_EFFECTIVE';
    mode: 'INTERNAL_SIMULATION';
  };
  subscriptionId: string | null;
}

export interface QuotaDecision {
  state: 'OK' | 'WARNING' | 'EXCEEDED';
  used: number;
  limit: number;
  threshold: number;
}

export interface UsageBill {
  tenantId: string;
  from: string;
  to: string;
  unitsByMetric: Readonly<Record<string, number>>;
  chargeStatus: 'NOT_PRICED';
  monetaryEffect: 'NONE';
  mode: 'INTERNAL_SIMULATION';
}

/** Error carrying the server error code so callers can distinguish 404 states. */
export class SubscriptionApiError extends Error {
  constructor(
    message: string,
    readonly code: string | undefined,
  ) {
    super(message);
    this.name = 'SubscriptionApiError';
  }
}

interface Envelope<T> {
  ok: boolean;
  data: T;
  error?: { code?: string; message?: string };
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...init,
      credentials: 'include',
      headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) },
      cache: 'no-store',
    });
  } catch {
    throw new SubscriptionApiError('网络连接失败，请重试', undefined);
  }
  const body = (await res.json().catch(() => ({}))) as Envelope<T>;
  if (!res.ok || body.ok !== true) {
    throw new SubscriptionApiError(body.error?.message ?? '请求失败，请重试', body.error?.code);
  }
  return body.data;
}

export async function getSubscription(): Promise<SubscriptionView> {
  return call<SubscriptionView>('/merchant/subscription');
}

export async function createTrialSubscription(input: {
  planId: string;
  planVersion: string;
  features: string[];
  entitlements: string[];
  usageLimits?: Record<string, number>;
  trialDays: number;
}): Promise<SubscriptionView> {
  return call<SubscriptionView>('/merchant/subscription', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function transitionSubscription(
  event: SubscriptionEvent,
  reason?: string,
): Promise<SubscriptionView> {
  return call<SubscriptionView>('/merchant/subscription/transitions', {
    method: 'POST',
    body: JSON.stringify({ event, reason }),
  });
}

export async function checkEntitlement(feature: string): Promise<EntitlementResponse> {
  return call<EntitlementResponse>(
    `/merchant/subscription/entitlement?feature=${encodeURIComponent(feature)}`,
  );
}

export async function listSubscriptionEvents(): Promise<SubscriptionEventRecord[]> {
  return call<SubscriptionEventRecord[]>('/merchant/subscription/events');
}

export async function recordUsage(input: {
  eventId: string;
  metric: string;
  quantity: number;
  occurredAt: string;
}): Promise<{ status: 'RECORDED' | 'DUPLICATE_IGNORED'; mode: 'INTERNAL_SIMULATION' }> {
  return call('/merchant/usage/events', { method: 'POST', body: JSON.stringify(input) });
}

export async function getUsageQuota(query: {
  metric: string;
  from: string;
  to: string;
  limit: number;
}): Promise<QuotaDecision> {
  const params = new URLSearchParams({
    metric: query.metric,
    from: query.from,
    to: query.to,
    limit: String(query.limit),
  });
  return call<QuotaDecision>(`/merchant/usage/quota?${params.toString()}`);
}

export async function getUsageBill(query: {
  from: string;
  to: string;
  metrics: string[];
}): Promise<UsageBill> {
  const params = new URLSearchParams({ from: query.from, to: query.to });
  if (query.metrics.length > 0) params.set('metrics', query.metrics.join(','));
  return call<UsageBill>(`/merchant/usage/bill?${params.toString()}`);
}
