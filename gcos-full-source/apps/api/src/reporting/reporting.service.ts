import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Pool } from 'pg';
import { DATABASE_POOL, withAuthenticatedTenant } from '../db/database.module';
import { PLATFORM_DATABASE_POOL } from '../db/platform-database.module';
import type { AuthContext } from '../auth/session.guard';
import { hashToken } from '../auth/crypto';
import { OPS_READ_STORE, type OpsReadStorePort } from '../ops/persistence/postgres-ops-read.store';
import {
  OPS_PERSISTENCE_MODE_ENV,
  readOpsPersistenceMode,
} from '../ops/persistence/ops-persistence-mode';
import { OPS_OUTBOX_MODE_ENV, readOpsOutboxMode } from '../ops/outbox-mode';
import type { ReportQueryDto } from './reporting.dto';
import {
  FINANCIAL_OBSERVATION_SQL,
  FULFILLMENT_SQL,
  ORDER_SERIES_SQL,
  ORDER_STATUS_SQL,
  PAID_ORDERS_SQL,
  PLATFORM_AGGREGATE_SQL,
  PLATFORM_DASHBOARD_SQL,
  PRODUCT_COUNTS_SQL,
  PRODUCT_SALES_SQL,
  REFUND_SERIES_SQL,
  REFUNDS_SQL,
} from './reporting-sql';
import {
  REPORT_DEDUPE_RULE,
  REPORT_FACT_MODE,
  REPORT_PAYMENT_MODE,
  REPORT_SCHEMA_VERSION,
  REPORT_TIMEZONE,
  type MerchantReportOverview,
  type MerchantReportSeriesPoint,
  type MoneyByCurrency,
  type OpsGovernanceView,
  type PlatformReportOverview,
  type PlatformReportSeriesPoint,
  type ReportPeriod,
  type ReportSource,
} from './reporting.types';

type SqlRow = Record<string, unknown>;
const PLATFORM_ORDER_LIMIT = 400;
const PLATFORM_MERCHANT_LIMIT = 200;

function count(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/** Money is a decimal string from SQL BIGINT; absence stays null (never 0). */
function toMoney(value: unknown): string | null {
  return value == null ? null : String(value);
}

function moneyRows(rows: readonly SqlRow[], countKey = 'count'): MoneyByCurrency[] {
  return rows.map((row) => ({
    currency: String(row.currency),
    amountMinor: toMoney(row.amount_minor),
    count: count(row[countKey]),
  }));
}

const MERCHANT_SOURCES: readonly ReportSource[] = Object.freeze([
  {
    id: 'customer_order',
    relation: 'public.customer_order',
    role: 'PAID_ORDER_FACT',
    availability: 'AVAILABLE',
    factMode: 'MOCK_ONLY',
    note: 'status=paid 且 paid_at 落在 UTC 区间；金额按 pricing_currency 分组，COUNT(DISTINCT id)。',
  },
  {
    id: 'refund_request',
    relation: 'public.refund_request',
    role: 'REFUND_FACT',
    availability: 'AVAILABLE',
    factMode: 'MOCK_ONLY',
    note: 'is_mock_refund=true；仅 SUCCEEDED 计入退款金额，COUNT(DISTINCT refund_id)。',
  },
  {
    id: 'delivery_entitlement',
    relation: 'public.delivery_entitlement',
    role: 'DIGITAL_FULFILLMENT_FACT',
    availability: 'AVAILABLE',
    factMode: 'MOCK_ONLY',
    note: 'status=active 的数字交付凭证，与订单事实分别读取，不参与金额求和。',
  },
  {
    id: 'product',
    relation: 'public.product',
    role: 'PRODUCT_CATALOG',
    availability: 'AVAILABLE',
    factMode: 'MOCK_ONLY',
    note: '本租户商品目录与销售表现；商品数为目录快照，不按 UTC 区间过滤。',
  },
  {
    id: 'financial_observation',
    relation: 'public.financial_observation',
    role: 'OBSERVATION_ONLY',
    availability: 'AVAILABLE',
    factMode: 'OBSERVATION_ONLY',
    note: '账务观察计数，不得与订单/退款金额相加，不构成入账或结算事实。',
  },
  {
    id: 'order_settlement_evidence_binding',
    relation: 'public.order_settlement_evidence_binding',
    role: 'SETTLEMENT_STATUS',
    availability: 'NOT_AVAILABLE',
    factMode: 'NONE',
    note: '该表只记录 MOCK_ONLY 证据绑定，不提供可确认的结算状态分布；返回 NOT_AVAILABLE 而非 0。',
  },
]);

const PLATFORM_SOURCES: readonly ReportSource[] = Object.freeze([
  {
    id: 'gcos_platform_dashboard',
    relation: 'DEFINER(0007): gcos_platform_dashboard',
    role: 'PLATFORM_AGGREGATE',
    availability: 'AVAILABLE',
    factMode: 'MOCK_ONLY',
    note: '以 platform:dashboard:read 的 DEFINER 读取；明细列表有上限，Phase 14 全量聚合来自 0040 DEFINER。',
  },
  {
    id: 'ops_dispute',
    relation: 'public.ops_dispute / ops_ticket / ops_outbox_entry',
    role: 'INTERNAL_OPS_READ_MODEL',
    availability: 'AVAILABLE',
    factMode: 'NOOP',
    note: '只读治理统计；externalDelivery 恒为 NOOP_NO_EXTERNAL_IO，不代表外部投递。',
  },
  {
    id: 'refund_request',
    relation: 'DEFINER(0026): gcos_refund_platform_list_v2',
    role: 'REFUND_FACT',
    availability: 'NOT_AVAILABLE',
    factMode: 'MOCK_ONLY',
    note: '该 DEFINER 需要 platform:refund:read；本端点仅持有 dashboard:read，故不读取并返回 NOT_AVAILABLE。',
  },
  {
    id: 'merchant_provider_binding',
    relation: 'public.merchant_provider_binding',
    role: 'PROVIDER_STATUS',
    availability: 'NOT_AVAILABLE',
    factMode: 'OBSERVATION_ONLY',
    note: '无 platform:dashboard:read 可用的平台级 Provider 状态读取路径；不显示余额或提现能力。',
  },
  {
    id: 'task_registry',
    relation: 'NONE',
    role: 'TASK_RUNTIME',
    availability: 'NOT_AVAILABLE',
    factMode: 'NONE',
    note: '当前代码库没有任务运行登记表；返回 NOT_AVAILABLE 而非“运行中/0”。',
  },
]);

@Injectable()
export class ReportingService {
  constructor(
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    @Inject(OPS_READ_STORE) private readonly opsRead: OpsReadStorePort,
    // 0066: platform reporting calls gcos_platform_report_aggregates, whose
    // EXECUTE was revoked from gcos_app; it must run on the platform pool.
    @Optional() @Inject(PLATFORM_DATABASE_POOL) private readonly platformPool?: Pool,
  ) {}

  /** Merchant tenant is ALWAYS taken from SessionGuard, never from the query. */
  async merchantOverview(
    auth: AuthContext,
    query: ReportQueryDto,
  ): Promise<MerchantReportOverview> {
    if (!auth?.tenantId) throw new Error('AUTH_TENANT_CONTEXT_REQUIRED');
    const period: ReportPeriod = { from: query.from, to: query.to };
    const currency = query.currency ?? null;
    const params: unknown[] = [auth.tenantId, query.from, query.to, currency];

    const data = await withAuthenticatedTenant(this.pool, auth, async (client) => {
      const [
        paid,
        statuses,
        refunds,
        fulfillment,
        products,
        sales,
        observations,
        orderSeries,
        refundSeries,
      ] = await Promise.all([
        client.query<SqlRow>(PAID_ORDERS_SQL, params),
        client.query<SqlRow>(ORDER_STATUS_SQL, params),
        client.query<SqlRow>(REFUNDS_SQL, params),
        client.query<SqlRow>(FULFILLMENT_SQL, params),
        client.query<SqlRow>(PRODUCT_COUNTS_SQL, [auth.tenantId]),
        client.query<SqlRow>(PRODUCT_SALES_SQL, params),
        client.query<SqlRow>(FINANCIAL_OBSERVATION_SQL, params),
        client.query<SqlRow>(ORDER_SERIES_SQL, params),
        client.query<SqlRow>(REFUND_SERIES_SQL, params),
      ]);
      return {
        paid: paid.rows,
        statuses: statuses.rows,
        refunds: refunds.rows,
        fulfillment: fulfillment.rows[0],
        products: products.rows[0],
        sales: sales.rows,
        observations: observations.rows,
        orderSeries: orderSeries.rows,
        refundSeries: refundSeries.rows,
      };
    });

    const statusDistribution: Record<string, number> = {};
    for (const row of data.statuses) {
      const key = `${String(row.status)}|${String(row.currency)}`;
      statusDistribution[key] = count(row.count);
    }

    return {
      schemaVersion: REPORT_SCHEMA_VERSION,
      timezone: REPORT_TIMEZONE,
      period,
      factMode: REPORT_FACT_MODE,
      paymentMode: REPORT_PAYMENT_MODE,
      scope: 'MERCHANT',
      currency,
      sources: MERCHANT_SOURCES,
      metrics: {
        products: {
          total: count(data.products?.total),
          active: count(data.products?.active),
        },
        orders: {
          paidOrderCount: data.paid.reduce((sum, row) => sum + count(row.count), 0),
          paidAmountByCurrency: moneyRows(data.paid),
          statusDistribution,
        },
        refunds: {
          succeededCount: data.refunds.reduce((sum, row) => sum + count(row.succeeded_count), 0),
          amountByCurrency: moneyRows(data.refunds, 'succeeded_count'),
        },
        fulfillment: { digitalDeliveries: count(data.fulfillment?.count) },
        financialObservation: {
          observationCount: data.observations.reduce((sum, row) => sum + count(row.count), 0),
        },
        settlementStatus: {
          availability: 'NOT_AVAILABLE',
          reason:
            '0038 snapshot 表只提供存储结构；当前没有可确认的结算状态事实源，不返回 0 或“已结算”。',
        },
        productSales: data.sales.map((row) => ({
          productId: String(row.product_id),
          productName: String(row.product_name),
          currency: String(row.currency),
          orderCount: count(row.count),
          amountMinor: toMoney(row.amount_minor),
        })),
      },
      series: mergeSeries(data.orderSeries, data.refundSeries),
      dedupe: { rule: REPORT_DEDUPE_RULE },
    };
  }

  /**
   * Platform overview uses only the existing 0007 DEFINER under
   * platform:dashboard:read plus the read-only Ops read model. It never
   * upgrades the caller's permission set and never writes.
   */
  async platformOverview(
    tokenHash: string,
    query: ReportQueryDto,
  ): Promise<PlatformReportOverview> {
    const period: ReportPeriod = { from: query.from, to: query.to };
    const currency = query.currency ?? null;
    const [dashboardResult, aggregateResult, opsSnapshot] = await Promise.all([
      // gcos_platform_dashboard is token-self-authenticating and remains granted
      // only to gcos_app after 0066; calling it on the platform pool would 42501.
      // gcos_platform_report_aggregates WAS moved to gcos_platform_app by 0066.
      // Revisit both in 0067 once the platform console routes are switched.
      this.pool.query<SqlRow>(PLATFORM_DASHBOARD_SQL, [tokenHash]),
      (this.platformPool ?? this.pool).query<SqlRow>(PLATFORM_AGGREGATE_SQL, [tokenHash, query.from, query.to, currency]),
      this.opsRead.snapshot(),
    ]);
    const dashboard = (dashboardResult.rows[0]?.data ?? {}) as Record<string, unknown>;
    const aggregate = (aggregateResult.rows[0]?.data ?? {}) as Record<string, unknown>;
    const aggregateStatus = (aggregate.status_distribution ?? {}) as Record<string, number>;
    const aggregateAmounts = moneyRows(asRows(aggregate.amount_by_currency));

    // Phase 14: status/amount aggregates come from the permission-gated
    // DEFINER aggregate over ALL rows in the window, not the bounded row list.
    const statusDistribution: Record<string, number> = { ...aggregateStatus };
    const merchantStatus: Record<string, number> = {};
    if (dashboard.merchant_active != null) merchantStatus.active = count(dashboard.merchant_active);
    if (dashboard.merchant_suspended != null) {
      merchantStatus.suspended = count(dashboard.merchant_suspended);
    }

    const riskByKind: Record<string, number> = {
      MERCHANT_SUSPENDED: count(dashboard.merchant_suspended),
    };
    if (opsSnapshot.outbox.DEAD_LETTER) {
      riskByKind.OUTBOX_DEAD_LETTER = opsSnapshot.outbox.DEAD_LETTER;
    }
    const openDisputes =
      (opsSnapshot.disputes.OPEN ?? 0) + (opsSnapshot.disputes.UNDER_REVIEW ?? 0);
    if (openDisputes) riskByKind.OPEN_OPS_DISPUTE = openDisputes;

    return {
      schemaVersion: REPORT_SCHEMA_VERSION,
      timezone: REPORT_TIMEZONE,
      period,
      factMode: REPORT_FACT_MODE,
      paymentMode: REPORT_PAYMENT_MODE,
      scope: 'PLATFORM',
      currency,
      sources: PLATFORM_SOURCES,
      metrics: {
        merchants: {
          total: count(dashboard.merchant_total),
          active: count(dashboard.merchant_active),
          suspended: count(dashboard.merchant_suspended),
          statusDistribution: merchantStatus,
        },
        stores: { total: count(dashboard.store_total) },
        products: { total: count(dashboard.product_published) },
        orders: {
          total: count(dashboard.order_total),
          mockPaid: count(dashboard.order_mock_paid),
          statusDistribution,
          amountByCurrency: aggregateAmounts,
        },
        refunds: {
          availability: 'NOT_AVAILABLE',
          reason: '缺少 platform:dashboard:read 权限内可用的退款 DEFINER 读取路径；不填 0。',
        },
        disputes: { ...opsSnapshot.disputes },
        riskEvents: {
          total: Object.values(riskByKind).reduce((sum, n) => sum + n, 0),
          byKind: riskByKind,
          observationOnly: true,
        },
        providerStatus: {
          availability: 'NOT_AVAILABLE',
          reason: '当前没有平台级 Provider 状态 DEFINER 视图；不推断真实第三方状态。',
        },
        outbox: {
          byStatus: { ...opsSnapshot.outbox },
          externalDelivery: 'NOOP_NO_EXTERNAL_IO',
        },
        tasks: {
          availability: 'NOT_AVAILABLE',
          reason: '当前没有任务运行态登记表；不伪装为运行中或 0。',
        },
        trends: aggregateTrends(asRows(aggregate.daily_series)),
      },
      readModelMode: this.opsRead.mode,
      boundedRead: {
        platformOrders: PLATFORM_ORDER_LIMIT,
        merchants: PLATFORM_MERCHANT_LIMIT,
        aggregateComplete: true,
        aggregateSource: 'DEFINER(0040):gcos_platform_report_aggregates',
        note: '订单状态分布、币种金额与日趋势来自全量聚合；0007 行列表仍受上限约束，仅作明细预览。',
      },
      dedupe: { rule: REPORT_DEDUPE_RULE },
    };
  }

  /** Read-only governance view. No relay, no claim, no delivery is performed. */
  async governance(): Promise<OpsGovernanceView> {
    const persistenceMode = readOpsPersistenceMode();
    const outboxMode = readOpsOutboxMode();
    const snapshot = await this.opsRead.snapshot();
    return {
      schemaVersion: REPORT_SCHEMA_VERSION,
      timezone: REPORT_TIMEZONE,
      factMode: REPORT_FACT_MODE,
      persistenceMode,
      outboxMode,
      readModelMode: this.opsRead.mode,
      externalDelivery: 'NOOP_NO_EXTERNAL_IO',
      outbox: {
        byStatus: { ...snapshot.outbox },
        lastErrorReasons: snapshot.lastErrorReasons.slice(),
      },
      tasks: {
        availability: 'NOT_AVAILABLE',
        reason: '当前没有任务运行态登记表；不显示虚构的任务状态。',
      },
      disputes: { ...snapshot.disputes },
      tickets: { ...snapshot.tickets },
      notes: [
        `${OPS_PERSISTENCE_MODE_ENV}=${persistenceMode} 只影响只读视图的读取来源；写路径保持现有实现，未做内存/PG 原子混写。`,
        `${OPS_OUTBOX_MODE_ENV}=${outboxMode}；NOOP sink 在所有模式下都不执行外部投递。`,
        'SENT/LOCAL_DELIVERED 仅表示进程内标记，不证明任何外部系统已收到消息。',
      ],
    };
  }
}

function asRows(value: unknown): SqlRow[] {
  return Array.isArray(value) ? (value as SqlRow[]) : [];
}

interface MutableSeriesPoint {
  utcDay: string;
  currency: string;
  orderCount: number;
  paidAmountMinor: string | null;
  refundCount: number;
  refundAmountMinor: string | null;
}

function mergeSeries(
  orderRows: readonly SqlRow[],
  refundRows: readonly SqlRow[],
): MerchantReportSeriesPoint[] {
  const merged = new Map<string, MutableSeriesPoint>();
  for (const row of orderRows) {
    const key = `${String(row.utc_day)}|${String(row.currency)}`;
    merged.set(key, {
      utcDay: String(row.utc_day),
      currency: String(row.currency),
      orderCount: count(row.count),
      paidAmountMinor: toMoney(row.amount_minor),
      refundCount: 0,
      refundAmountMinor: null,
    });
  }
  for (const row of refundRows) {
    const key = `${String(row.utc_day)}|${String(row.currency)}`;
    const point = merged.get(key) ?? {
      utcDay: String(row.utc_day),
      currency: String(row.currency),
      orderCount: 0,
      paidAmountMinor: null,
      refundCount: 0,
      refundAmountMinor: null,
    };
    point.refundCount = count(row.count);
    point.refundAmountMinor = toMoney(row.amount_minor);
    merged.set(key, point);
  }
  return [...merged.values()].sort(
    (a, b) => a.utcDay.localeCompare(b.utcDay) || a.currency.localeCompare(b.currency),
  );
}

function aggregateTrends(rows: readonly SqlRow[]): PlatformReportSeriesPoint[] {
  return rows.map((row) => ({
    utcDay: String(row.utc_day),
    currency: String(row.currency),
    orderCount: count(row.count),
    orderAmountMinor: toMoney(row.amount_minor),
    refundCount: 0,
  }));
}

/** Exported for tests that assert no client-side identity/tenant override. */
export function reportTokenFromCookie(cookie: unknown): string {
  return hashToken(typeof cookie === 'string' ? cookie : '');
}
