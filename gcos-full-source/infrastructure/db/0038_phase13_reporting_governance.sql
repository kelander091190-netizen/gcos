-- GCOS Phase 13 — reporting metric snapshot storage + governance read model.
-- FILE CREATION; applied only in explicitly isolated PG16 test databases.
-- Does NOT modify 0007/0024/0025/0031/0032/0035 text and introduces no new
-- permission bit, no real-funds path, no external delivery and no default-mode
-- change. gcos_app receives SELECT/INSERT only; no DELETE and no UPDATE.
--
-- Tenant business rows use tenant_key = gcos_tenant_id() and are protected by
-- FORCE RLS. Platform rows use tenant_key = 'PLATFORM' and are readable ONLY
-- when the server-side-only app.platform_context GUC is '1'; no request field
-- can supply that context.

BEGIN;

CREATE TABLE IF NOT EXISTS public.reporting_metric_snapshot (
  snapshot_id   CHAR(26)     PRIMARY KEY,
  scope         TEXT         NOT NULL
                             CHECK (scope IN ('MERCHANT','PLATFORM')),
  tenant_key    TEXT         NOT NULL,
  metric_key    TEXT         NOT NULL CHECK (length(metric_key) > 0),
  utc_bucket    TIMESTAMPTZ  NOT NULL,
  currency      CHAR(3)      NOT NULL DEFAULT 'ALL',
  value_minor   BIGINT       CHECK (value_minor IS NULL OR value_minor >= 0),
  source_digest CHAR(64)     NOT NULL CHECK (source_digest ~ '^[0-9a-f]{64}$'),
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT now(),
  CONSTRAINT reporting_metric_snapshot_currency_chk
    CHECK (currency ~ '^[A-Z]{3}$'),
  CONSTRAINT reporting_metric_snapshot_scope_key_chk
    CHECK (
      (scope = 'MERCHANT' AND tenant_key <> 'PLATFORM')
      OR (scope = 'PLATFORM' AND tenant_key = 'PLATFORM')
    ),
  CONSTRAINT reporting_metric_snapshot_uq
    UNIQUE (scope, tenant_key, metric_key, utc_bucket, currency)
);

CREATE INDEX IF NOT EXISTS reporting_metric_snapshot_lookup_idx
  ON public.reporting_metric_snapshot (scope, tenant_key, utc_bucket DESC, metric_key);

REVOKE ALL ON public.reporting_metric_snapshot FROM PUBLIC;
GRANT SELECT, INSERT ON public.reporting_metric_snapshot TO gcos_app;
GRANT SELECT, INSERT ON public.reporting_metric_snapshot TO gcos_test_app;

ALTER TABLE public.reporting_metric_snapshot ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reporting_metric_snapshot FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS reporting_metric_snapshot_isolation ON public.reporting_metric_snapshot;
CREATE POLICY reporting_metric_snapshot_isolation ON public.reporting_metric_snapshot
  USING (
    (scope = 'MERCHANT' AND tenant_key = gcos_tenant_id())
    OR (
      scope = 'PLATFORM'
      AND tenant_key = 'PLATFORM'
      AND current_setting('app.platform_context', true) = '1'
    )
  )
  WITH CHECK (
    (scope = 'MERCHANT' AND tenant_key = gcos_tenant_id())
    OR (
      scope = 'PLATFORM'
      AND tenant_key = 'PLATFORM'
      AND current_setting('app.platform_context', true) = '1'
    )
  );

COMMENT ON TABLE public.reporting_metric_snapshot IS
  'Phase 13 append-only UTC metric snapshot. value_minor is a minor-unit integer; NULL means no confirmed fact. Platform rows require server-side app.platform_context=1; no cross-currency sums are represented.';
COMMENT ON COLUMN public.reporting_metric_snapshot.tenant_key IS
  'MERCHANT rows must equal gcos_tenant_id(); PLATFORM rows are isolated behind app.platform_context and a separate platform read path.';
COMMENT ON COLUMN public.reporting_metric_snapshot.source_digest IS
  'SHA-256 of the source query/version/dedupe rule. The unique key prevents duplicate snapshots.';

COMMIT;
