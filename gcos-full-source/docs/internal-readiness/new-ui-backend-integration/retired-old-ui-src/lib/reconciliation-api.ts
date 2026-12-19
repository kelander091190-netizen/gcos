/**
 * Work package D — read-only client for the platform reconciliation workbench.
 * Same-origin API proxy, dedicated platform cookie is sent by the browser;
 * no client-supplied role or tenant identity is computed here.
 */
import type { ApiResult } from './platform-api';
import { requestApi } from './api-result';
import type { FactMode } from './fact-mode-label';

export interface ReconciliationCase {
  caseId: string;
  tenantId: string | null;
  sourceEventId: string | null;
  expectedMinor: string;
  actualMinor: string;
  currency: string;
  reasonCode: string;
  factMode: FactMode;
}

export interface ReconciliationResponse {
  factMode: FactMode;
  cases: readonly ReconciliationCase[];
}

export interface ObservationRow {
  observationId: string;
  ownerScope: string;
  tenantId: string | null;
  accountCode: string;
  sourceEventId: string;
  amountMinor: string;
  currency: string | null;
  providerReference: string | null;
  payloadSha256: string;
  observedAt: string;
  factMode: FactMode;
}

export interface ObservationResponse {
  factMode: FactMode;
  rows: readonly ObservationRow[];
}

async function read(path: string): Promise<ApiResult<unknown>> {
  return requestApi<unknown>(path);
}

export async function fetchReconciliation(): Promise<ApiResult<ReconciliationResponse>> {
  return (await read('/platform/reconciliation')) as ApiResult<ReconciliationResponse>;
}

export async function fetchFinancialObservation(): Promise<ApiResult<ObservationResponse>> {
  return (await read('/platform/financial-observation')) as ApiResult<ObservationResponse>;
}
