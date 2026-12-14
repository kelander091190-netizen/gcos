/**
 * Phase 13 canonical read SQL.
 *
 * Invariants enforced here (and by static tests):
 *  - every query is parameterized ($n only, never interpolated input);
 *  - every tenant query binds tenant_id and a half-open UTC [from,to) range;
 *  - money is SUM(... )::text in minor units and grouped by currency;
 *  - COUNT(DISTINCT primary_key) prevents fact duplication;
 *  - refund, order, entitlement and observation sources are never joined for a
 *    money sum (series are read separately and merged by UTC day + currency);
 *  - Mock facts are explicitly labelled MOCK_ONLY, never "real revenue".
 */

export const PAID_ORDERS_SQL = `
SELECT o.pricing_currency::text AS currency,
       COUNT(DISTINCT o.id)::int AS count,
       SUM(o.amount_minor)::text AS amount_minor,
       COUNT(DISTINCT o.id) FILTER (WHERE o.is_mock_payment)::int AS mock_count
  FROM public.customer_order o
 WHERE o.tenant_id = $1
   AND o.status = 'paid'
   AND o.paid_at >= $2::timestamptz
   AND o.paid_at <  $3::timestamptz
   AND ($4::text IS NULL OR o.pricing_currency = $4::text)
 GROUP BY o.pricing_currency
 ORDER BY o.pricing_currency
`;

export const ORDER_STATUS_SQL = `
SELECT o.status::text AS status,
       o.pricing_currency::text AS currency,
       COUNT(DISTINCT o.id)::int AS count
  FROM public.customer_order o
 WHERE o.tenant_id = $1
   AND o.created_at >= $2::timestamptz
   AND o.created_at <  $3::timestamptz
   AND ($4::text IS NULL OR o.pricing_currency = $4::text)
 GROUP BY o.status, o.pricing_currency
 ORDER BY o.status, o.pricing_currency
`;

/**
 * P17-C: gcos_app has no base-table privilege on refund_request (0025/0026).
 * Read the same facts through the permission-gated DEFINER list helper and
 * aggregate the returned JSONB. No amount or status semantic is changed.
 */
export const REFUNDS_SQL = `
SELECT r.currency::text AS currency,
       COUNT(DISTINCT r.refund_id)::int AS count,
       COUNT(DISTINCT r.refund_id) FILTER (WHERE r.status = 'SUCCEEDED')::int AS succeeded_count,
       SUM(r.amount_minor) FILTER (WHERE r.status = 'SUCCEEDED')::text AS amount_minor
  FROM jsonb_to_recordset(public.gcos_refund_list_by_tenant($1)) AS r(
         refund_id text, currency text, status text, amount_minor numeric,
         is_mock_refund boolean, created_at timestamptz)
 WHERE r.is_mock_refund = TRUE
   AND r.created_at >= $2::timestamptz
   AND r.created_at <  $3::timestamptz
   AND ($4::text IS NULL OR r.currency = $4::text)
 GROUP BY r.currency
 ORDER BY r.currency
`;

export const FULFILLMENT_SQL = `
SELECT COUNT(DISTINCT e.id)::int AS count
  FROM public.customer_order o
  JOIN public.delivery_entitlement e
    ON e.order_id = o.id AND e.tenant_id = o.tenant_id
 WHERE o.tenant_id = $1
   AND o.status = 'paid'
   AND e.status = 'active'
   AND o.paid_at >= $2::timestamptz
   AND o.paid_at <  $3::timestamptz
   AND ($4::text IS NULL OR o.pricing_currency = $4::text)
`;

export const PRODUCT_COUNTS_SQL = `
SELECT COUNT(*)::int AS total,
       COUNT(*) FILTER (WHERE p.status = 'active')::int AS active
  FROM public.product p
 WHERE p.tenant_id = $1
`;

export const PRODUCT_SALES_SQL = `
SELECT o.product_id::text AS product_id,
       o.product_name_snapshot::text AS product_name,
       o.pricing_currency::text AS currency,
       COUNT(DISTINCT o.id)::int AS count,
       SUM(o.amount_minor)::text AS amount_minor
  FROM public.customer_order o
 WHERE o.tenant_id = $1
   AND o.status = 'paid'
   AND o.paid_at >= $2::timestamptz
   AND o.paid_at <  $3::timestamptz
   AND ($4::text IS NULL OR o.pricing_currency = $4::text)
 GROUP BY o.product_id, o.product_name_snapshot, o.pricing_currency
 ORDER BY o.pricing_currency, COUNT(DISTINCT o.id) DESC, o.product_id
`;

/** P17-C: tenant-checked DEFINER reader; gcos_app has no base-table privilege. */
export const FINANCIAL_OBSERVATION_SQL = `
SELECT f.currency::text AS currency,
       COUNT(DISTINCT f.observation_id)::int AS count
  FROM jsonb_to_recordset(public.gcos_financial_observation_list_by_tenant($1)) AS f(
         observation_id text, currency text, owner_scope text, tenant_id text,
         observed_at timestamptz)
 WHERE f.owner_scope = 'TENANT'
   AND f.observed_at >= $2::timestamptz
   AND f.observed_at <  $3::timestamptz
   AND ($4::text IS NULL OR f.currency = $4::text)
 GROUP BY f.currency
 ORDER BY f.currency
`;

export const ORDER_SERIES_SQL = `
SELECT to_char(o.paid_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS utc_day,
       o.pricing_currency::text AS currency,
       COUNT(DISTINCT o.id)::int AS count,
       SUM(o.amount_minor)::text AS amount_minor
  FROM public.customer_order o
 WHERE o.tenant_id = $1
   AND o.status = 'paid'
   AND o.paid_at >= $2::timestamptz
   AND o.paid_at <  $3::timestamptz
   AND ($4::text IS NULL OR o.pricing_currency = $4::text)
 GROUP BY 1, 2
 ORDER BY 1, 2
`;

/** P17-C: DEFINER-backed refund series; same window/currency/status semantics. */
export const REFUND_SERIES_SQL = `
SELECT to_char(r.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS utc_day,
       r.currency::text AS currency,
       COUNT(DISTINCT r.refund_id) FILTER (WHERE r.status = 'SUCCEEDED')::int AS count,
       SUM(r.amount_minor) FILTER (WHERE r.status = 'SUCCEEDED')::text AS amount_minor
  FROM jsonb_to_recordset(public.gcos_refund_list_by_tenant($1)) AS r(
         refund_id text, currency text, status text, amount_minor numeric,
         is_mock_refund boolean, created_at timestamptz)
 WHERE r.is_mock_refund = TRUE
   AND r.created_at >= $2::timestamptz
   AND r.created_at <  $3::timestamptz
   AND ($4::text IS NULL OR r.currency = $4::text)
 GROUP BY 1, 2
 ORDER BY 1, 2
`;

/** Platform DEFINER reads: dashboard is the only cross-tenant entry used here. */
export const PLATFORM_DASHBOARD_SQL = `
SELECT public.gcos_platform_dashboard($1) AS data
`;

/** Phase 14: complete aggregate over all rows in the UTC window, not a bounded list. */
export const PLATFORM_AGGREGATE_SQL = `
SELECT public.gcos_platform_report_aggregates($1,$2::timestamptz,$3::timestamptz,$4::text) AS data
`;
