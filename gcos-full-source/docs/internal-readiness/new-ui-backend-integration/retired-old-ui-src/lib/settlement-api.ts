import { requestApi } from './api-result';
/**
 * Phase 13 settlement API helpers. Same-origin /api/v1 + cookie auth as the
 * existing merchant helpers. This module has no business rules: the API owns
 * the seven-domain policy and all fail-closed decisions.
 *
 * No money amount, wallet, transfer execution or tenant field is sent here.
 */
interface Ok<T> {
  ok: true;
  data: T;
  request_id: string;
}
interface Fail {
  error: { code: string; message: string; request_id: string; retryable: boolean };
}
export type ApiResult<T> = Ok<T> | Fail;

async function call<T>(path: string, init?: RequestInit): Promise<ApiResult<T>> {
  return requestApi<T>(path, init);
}

export interface SettlementDomainStatus {
  status: string;
  description: string;
  source: string;
  observed_at: string | null;
}

export type SettlementFactMode = 'UNVERIFIED' | 'MOCK' | 'OBSERVATION_ONLY';

export interface SettlementSource {
  domain: string;
  table: string;
  note: string;
  observed_at: string | null;
}

export interface SettlementTimelineEntry {
  at: string;
  domain: string;
  event: string;
  detail: string;
}

export interface SettlementApplicationView {
  application_id: string;
  order_no: string;
  status: 'REQUESTED' | 'REJECTED' | 'CANCELLED';
  fact_mode: SettlementFactMode;
  requested_at: string;
}

export interface SettlementCenterView {
  provider_funds_status: SettlementDomainStatus;
  fulfillment_status: SettlementDomainStatus;
  dispute_status: SettlementDomainStatus;
  observation_status: SettlementDomainStatus;
  settlement_eligibility: SettlementDomainStatus & {
    eligible: boolean;
    reasons: string[];
  };
  settlement_request_status: SettlementDomainStatus & { application_count: number };
  payout_status: SettlementDomainStatus;
  sources: SettlementSource[];
  timeline: SettlementTimelineEntry[];
  ineligible_reasons: string[];
  fact_mode: SettlementFactMode;
}

export function getSettlementCenter(): Promise<ApiResult<SettlementCenterView>> {
  return call('/merchant/settlement/center');
}

export function listSettlementApplications(): Promise<ApiResult<SettlementApplicationView[]>> {
  return call('/merchant/settlement/applications');
}

function readCsrfCookie(): string {
  if (typeof document === 'undefined') return '';
  const match = document.cookie.match(/(?:^|;\s*)gcos_csrf=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : '';
}

/** Review request only. The server rejects it unless all seven domains pass. */
export function createSettlementApplication(input: {
  orderNo: string;
  reason: string;
  idempotencyKey: string;
}): Promise<ApiResult<SettlementApplicationView>> {
  return call('/merchant/settlement/applications', {
    method: 'POST',
    headers: { 'x-csrf-token': readCsrfCookie() },
    body: JSON.stringify(input),
  });
}

export function isOk<T>(result: ApiResult<T>): result is Ok<T> {
  return (result as Ok<T>).ok === true;
}
