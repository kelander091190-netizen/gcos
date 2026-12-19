/**
 * Phase 13 reporting transport. The server derives tenant/platform identity
 * from httpOnly cookies; this module sends only the UTC range and optional
 * currency. No balance, withdrawable amount or real-income concept exists.
 */
import { opsCall, OpsApiError } from './ops-api';

export const REPORTING_MOCK_WARNING =
  '报表数据来自内部模拟（SIMULATED_MOCK_ONLY / MOCK_PAYMENT）。金额均为 minor 单位字符串，不代表实际到账、可用资金或已结算事实；缺失事实显示“无数据”，不会补 0。';

export interface ReportPeriod {
  readonly from: string;
  readonly to: string;
}

export interface ReportingQuery extends Partial<ReportPeriod> {
  readonly currency?: 'USD' | 'CNY' | 'EUR';
}

export interface ReportSource {
  readonly id: string;
  readonly relation: string;
  readonly role: string;
  readonly availability: 'AVAILABLE' | 'NOT_AVAILABLE';
  readonly factMode: string;
  readonly note: string;
}

export interface MoneyByCurrency {
  readonly currency: string;
  readonly amountMinor: string | null;
  readonly count: number;
}

export interface MerchantReportOverview {
  readonly schemaVersion: string;
  readonly timezone: 'UTC';
  readonly period: ReportPeriod;
  readonly factMode: string;
  readonly paymentMode: string;
  readonly scope: 'MERCHANT';
  readonly currency: string | null;
  readonly sources: readonly ReportSource[];
  readonly metrics: {
    readonly products: { readonly total: number; readonly active: number };
    readonly orders: {
      readonly paidOrderCount: number;
      readonly paidAmountByCurrency: readonly MoneyByCurrency[];
      readonly statusDistribution: Readonly<Record<string, number>>;
    };
    readonly refunds: {
      readonly succeededCount: number;
      readonly amountByCurrency: readonly MoneyByCurrency[];
    };
    readonly fulfillment: { readonly digitalDeliveries: number };
    readonly financialObservation: { readonly observationCount: number };
    readonly settlementStatus: { readonly availability: string; readonly reason: string };
    readonly productSales: ReadonlyArray<{
      readonly productId: string;
      readonly productName: string;
      readonly currency: string;
      readonly orderCount: number;
      readonly amountMinor: string | null;
    }>;
  };
  readonly series: ReadonlyArray<{
    readonly utcDay: string;
    readonly currency: string;
    readonly orderCount: number;
    readonly paidAmountMinor: string | null;
    readonly refundCount: number;
    readonly refundAmountMinor: string | null;
  }>;
  readonly dedupe: { readonly rule: string };
}

export interface PlatformReportOverview {
  readonly schemaVersion: string;
  readonly timezone: 'UTC';
  readonly period: ReportPeriod;
  readonly factMode: string;
  readonly paymentMode: string;
  readonly scope: 'PLATFORM';
  readonly currency: string | null;
  readonly sources: readonly ReportSource[];
  readonly metrics: {
    readonly merchants: {
      readonly total: number;
      readonly active: number;
      readonly suspended: number;
      readonly statusDistribution: Readonly<Record<string, number>>;
    };
    readonly stores: { readonly total: number };
    readonly products: { readonly total: number };
    readonly orders: {
      readonly total: number;
      readonly mockPaid: number;
      readonly statusDistribution: Readonly<Record<string, number>>;
      readonly amountByCurrency: readonly MoneyByCurrency[];
    };
    readonly refunds: { readonly availability: string; readonly reason: string };
    readonly disputes: Readonly<Record<string, number>>;
    readonly riskEvents: {
      readonly total: number;
      readonly byKind: Readonly<Record<string, number>>;
      readonly observationOnly: true;
    };
    readonly providerStatus: { readonly availability: string; readonly reason: string };
    readonly outbox: {
      readonly byStatus: Readonly<Record<string, number>>;
      readonly externalDelivery: string;
    };
    readonly tasks: { readonly availability: string; readonly reason: string };
    readonly trends: ReadonlyArray<{
      readonly utcDay: string;
      readonly currency: string;
      readonly orderCount: number;
      readonly orderAmountMinor: string | null;
      readonly refundCount: number;
    }>;
  };
  readonly readModelMode: 'memory' | 'postgres';
  readonly boundedRead: { readonly platformOrders: number; readonly merchants: number };
  readonly dedupe: { readonly rule: string };
}

export interface OpsGovernanceView {
  readonly schemaVersion: string;
  readonly timezone: 'UTC';
  readonly factMode: string;
  readonly persistenceMode: 'memory' | 'shadow' | 'postgres';
  readonly outboxMode: 'memory' | 'shadow' | 'postgres';
  readonly readModelMode: 'memory' | 'postgres';
  readonly externalDelivery: string;
  readonly outbox: {
    readonly byStatus: Readonly<Record<string, number>>;
    readonly lastErrorReasons: readonly { readonly reason: string; readonly count: number }[];
  };
  readonly tasks: { readonly availability: string; readonly reason: string };
  readonly disputes: Readonly<Record<string, number>>;
  readonly tickets: Readonly<Record<string, number>>;
  readonly notes: readonly string[];
}

function queryString(query: ReportingQuery): string {
  const params = new URLSearchParams();
  if (query.from) params.set('from', query.from);
  if (query.to) params.set('to', query.to);
  if (query.currency) params.set('currency', query.currency);
  const s = params.toString();
  return s ? `?${s}` : '';
}

export const reportingApi = {
  merchantOverview: (query: ReportingQuery): Promise<MerchantReportOverview> =>
    opsCall<MerchantReportOverview>(`/merchant/reports/overview${queryString(query)}`),
  platformOverview: (query: ReportingQuery): Promise<PlatformReportOverview> =>
    opsCall<PlatformReportOverview>(`/platform/reports/overview${queryString(query)}`),
  governance: (): Promise<OpsGovernanceView> =>
    opsCall<OpsGovernanceView>('/platform/ops/governance'),
};

export type ReportingResult<T> = { ok: true; data: T } | { ok: false; error: OpsApiError };

async function asResult<T>(call: () => Promise<T>): Promise<ReportingResult<T>> {
  try {
    return { ok: true, data: await call() };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof OpsApiError
          ? error
          : new OpsApiError(String(error), {
              status: 0,
              code: 'INTERNAL_ERROR',
              retryable: false,
            }),
    };
  }
}

export const reportingResult = {
  merchantOverview: (query: ReportingQuery) => asResult(() => reportingApi.merchantOverview(query)),
  platformOverview: (query: ReportingQuery) => asResult(() => reportingApi.platformOverview(query)),
  governance: () => asResult(() => reportingApi.governance()),
};

/** Client-side default range: last 7 UTC days, rendered as strict ISO Z. */
export function defaultUtcRange(now: Date = new Date()): ReportPeriod {
  const to = new Date(now);
  const from = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  return { from: from.toISOString(), to: to.toISOString() };
}
