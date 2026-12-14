-- GCOS Phase 14 P0-A/P1-C: extend Ops mutation idempotency and bounded-report
-- closure. Internal-only; no production data, no real money, no Provider.
--
-- This migration does not modify frozen 0001-0030 semantics. It widens two
-- CHECK constraints and adds one permission-gated aggregate function so the
-- platform report can be complete without relying on a truncated row list.

BEGIN;

ALTER TABLE public.ops_idempotency_request
  DROP CONSTRAINT IF EXISTS ops_idempotency_request_operation_check;
ALTER TABLE public.ops_idempotency_request
  ADD CONSTRAINT ops_idempotency_request_operation_check
  CHECK (operation IN (
    'DISPUTE_CREATE', 'TICKET_CREATE',
    'DISPUTE_EVIDENCE_APPEND', 'TICKET_REPLY', 'TICKET_REOPEN',
    'NOTIFICATION_READ', 'DISPUTE_STATUS', 'TICKET_STATUS'
  ));

-- In-memory ticket lifecycle already uses WAITING_CUSTOMER / REOPEN. Align the
-- persisted bounded state set without granting DELETE or widening RLS.
ALTER TABLE public.ops_ticket
  DROP CONSTRAINT IF EXISTS ops_ticket_status_check;
ALTER TABLE public.ops_ticket
  ADD CONSTRAINT ops_ticket_status_check
  CHECK (status IN (
    'OPEN','ASSIGNED','IN_PROGRESS','WAITING_CUSTOMER',
    'RESOLVED','CLOSED','REOPEN','REOPENED'
  ));

-- Complete, permission-gated aggregates for the platform report. The existing
-- 0007 DEFINER row list remains untouched; this function aggregates all rows
-- in the requested half-open UTC window and never returns raw identities.
CREATE OR REPLACE FUNCTION public.gcos_platform_report_aggregates(
  p_token_hash TEXT,
  p_from TIMESTAMPTZ,
  p_to TIMESTAMPTZ,
  p_currency TEXT DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE v jsonb;
BEGIN
  PERFORM gcos_platform_require(p_token_hash, 'platform:dashboard:read');
  SELECT jsonb_build_object(
    'status_distribution', (
      SELECT COALESCE(jsonb_object_agg(x.status, x.cnt), '{}'::jsonb)
        FROM (
          SELECT o.status::text AS status, count(*)::int AS cnt
            FROM public.customer_order o
           WHERE o.created_at >= p_from AND o.created_at < p_to
             AND (p_currency IS NULL OR o.pricing_currency = p_currency)
           GROUP BY o.status
        ) x
    ),
    'amount_by_currency', (
      SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.currency), '[]'::jsonb)
        FROM (
          SELECT o.pricing_currency::text AS currency,
                 count(*)::int AS count,
                 sum(o.amount_minor)::text AS amount_minor
            FROM public.customer_order o
           WHERE o.created_at >= p_from AND o.created_at < p_to
             AND (p_currency IS NULL OR o.pricing_currency = p_currency)
           GROUP BY o.pricing_currency
        ) x
    ),
    'daily_series', (
      SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.utc_day, x.currency), '[]'::jsonb)
        FROM (
          SELECT to_char(o.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS utc_day,
                 o.pricing_currency::text AS currency,
                 count(*)::int AS count,
                 sum(o.amount_minor)::text AS amount_minor
            FROM public.customer_order o
           WHERE o.created_at >= p_from AND o.created_at < p_to
             AND (p_currency IS NULL OR o.pricing_currency = p_currency)
           GROUP BY 1, 2
        ) x
    ),
    'bounded_read', false,
    'source', 'DEFINER(0040):gcos_platform_report_aggregates',
    'fact_mode', 'MOCK_ONLY'
  ) INTO v;
  RETURN v;
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_platform_report_aggregates(TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gcos_platform_report_aggregates(TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT) TO gcos_app;

COMMENT ON FUNCTION public.gcos_platform_report_aggregates(TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT) IS
  'Phase 14 complete platform aggregate; permission-gated, Mock-only, no raw row exposure.';

COMMIT;
