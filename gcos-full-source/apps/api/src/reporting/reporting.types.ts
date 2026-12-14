/**
 * GCOS Phase 13 reporting contract (read-only, UTC, minor units).
 *
 * No field in this contract is a real balance, withdrawable amount or external
 * settlement fact. All money is transmitted as a decimal STRING in minor
 * units; absent facts are represented by `null`/NOT_AVAILABLE, never by 0.
 */

export const REPORT_SCHEMA_VERSION = '1.0' as const;
export const REPORT_TIMEZONE = 'UTC' as const;
export const REPORT_FACT_MODE = 'SIMULATED_MOCK_ONLY' as const;
export const REPORT_PAYMENT_MODE = 'MOCK_PAYMENT' as const;
export const REPORT_CURRENCIES = ['USD', 'CNY', 'EUR'] as const;
export type ReportCurrency = (typeof REPORT_CURRENCIES)[number];

export const REPORT_DEDUPE_RULE =
  'One logical fact per primary key: customer_order.id for paid orders, refund_request.refund_id for refunds, delivery_entitlement.id for fulfilment and financial_observation.observation_id for observations. Each source is aggregated independently and never joined for money sums; amounts are grouped by currency and never added across currencies.';

export interface ReportPeriod {
  readonly from: string;
  readonly to: string;
}

export interface ReportSource {
  readonly id: string;
  readonly relation: string;
  readonly role: string;
  readonly availability: 'AVAILABLE' | 'NOT_AVAILABLE';
  readonly factMode: 'MOCK_ONLY' | 'OBSERVATION_ONLY' | 'NOOP' | 'NONE';
  readonly note: string;
}

export interface UnavailableMetric {
  readonly availability: 'NOT_AVAILABLE';
  readonly reason: string;
}

export interface MoneyByCurrency {
  readonly currency: string;
  /** Decimal string in minor units. `null` means "no confirmed rows", not zero. */
  readonly amountMinor: string | null;
  readonly count: number;
}

export interface MerchantReportSeriesPoint {
  readonly utcDay: string;
  readonly currency: string;
  readonly orderCount: number;
  readonly paidAmountMinor: string | null;
  readonly refundCount: number;
  readonly refundAmountMinor: string | null;
}

export interface ProductSalesPoint {
  readonly productId: string;
  readonly productName: string;
  readonly currency: string;
  readonly orderCount: number;
  readonly amountMinor: string | null;
}

export interface MerchantReportOverview {
  readonly schemaVersion: typeof REPORT_SCHEMA_VERSION;
  readonly timezone: typeof REPORT_TIMEZONE;
  readonly period: ReportPeriod;
  readonly factMode: typeof REPORT_FACT_MODE;
  readonly paymentMode: typeof REPORT_PAYMENT_MODE;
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
    readonly settlementStatus: UnavailableMetric;
    readonly productSales: readonly ProductSalesPoint[];
  };
  readonly series: readonly MerchantReportSeriesPoint[];
  readonly dedupe: { readonly rule: string };
}

export interface PlatformReportSeriesPoint {
  readonly utcDay: string;
  readonly currency: string;
  readonly orderCount: number;
  readonly orderAmountMinor: string | null;
  readonly refundCount: number;
}

export interface PlatformReportOverview {
  readonly schemaVersion: typeof REPORT_SCHEMA_VERSION;
  readonly timezone: typeof REPORT_TIMEZONE;
  readonly period: ReportPeriod;
  readonly factMode: typeof REPORT_FACT_MODE;
  readonly paymentMode: typeof REPORT_PAYMENT_MODE;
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
    readonly refunds: UnavailableMetric;
    readonly disputes: Readonly<Record<string, number>>;
    readonly riskEvents: {
      readonly total: number;
      readonly byKind: Readonly<Record<string, number>>;
      readonly observationOnly: true;
    };
    readonly providerStatus: UnavailableMetric;
    readonly outbox: {
      readonly byStatus: Readonly<Record<string, number>>;
      readonly externalDelivery: 'NOOP_NO_EXTERNAL_IO';
    };
    readonly tasks: UnavailableMetric;
    readonly trends: readonly PlatformReportSeriesPoint[];
  };
  readonly readModelMode: 'memory' | 'postgres';
  readonly boundedRead: {
    readonly platformOrders: 400;
    readonly merchants: 200;
    readonly aggregateComplete: boolean;
    readonly aggregateSource: string;
    readonly note: string;
  };
  readonly dedupe: { readonly rule: string };
}

export interface OpsGovernanceView {
  readonly schemaVersion: typeof REPORT_SCHEMA_VERSION;
  readonly timezone: typeof REPORT_TIMEZONE;
  readonly factMode: typeof REPORT_FACT_MODE;
  readonly persistenceMode: 'memory' | 'shadow' | 'postgres';
  readonly outboxMode: 'memory' | 'shadow' | 'postgres';
  readonly readModelMode: 'memory' | 'postgres';
  readonly externalDelivery: 'NOOP_NO_EXTERNAL_IO';
  readonly outbox: {
    readonly byStatus: Readonly<Record<string, number>>;
    readonly lastErrorReasons: ReadonlyArray<{ readonly reason: string; readonly count: number }>;
  };
  readonly tasks: UnavailableMetric;
  readonly disputes: Readonly<Record<string, number>>;
  readonly tickets: Readonly<Record<string, number>>;
  readonly notes: readonly string[];
}
