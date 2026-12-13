-- GCOS Phase33 / C-FINOPS — 0052 UP — versioned fee-rule snapshot persistence.
-- FILE CREATION ONLY — NOT EXECUTED — NO PRODUCTION CONNECTION.
--
-- Scope discipline:
--   * Additive to 0001-0051. Does NOT modify any frozen migration, payment /
--     webhook / amount file, or the payment state machine.
--   * This table records OBSERVATION_ONLY fee calculations. A row is NOT a
--     charge, NOT collected funds and NOT a settlement fact. No wallet,
--     payout or money movement is created.
--   * tenant_id exists and is nullable ONLY for PLATFORM-scope rows. A CHECK
--     enforces TENANT => tenant_id NOT NULL, PLATFORM => tenant_id IS NULL.
--   * RLS is ENABLE + FORCE with a scope branch. TENANT rows require
--     public.gcos_tenant_id(); PLATFORM rows require BOTH transaction-local
--     GUCs app.platform_ops_scope='1' and a non-empty app.platform_actor_id.
--     With no GUCs set, PLATFORM rows are invisible (fail closed).
--   * gcos_app receives SELECT + INSERT only; no UPDATE/DELETE grant, so the
--     history is append-only. BYPASSRLS is explicitly rejected below.
--   * Money is NUMERIC(20,0) integer minor units with an explicit CHAR(3)
--     ISO-4217 currency. No floating-point column exists.
--   * snapshot_key is the SHA-256 idempotency key minted by the domain; it is
--     the PRIMARY KEY so a replay is an ON CONFLICT DO NOTHING no-op.
-- Dependencies: 0001 (tenant, gcos_tenant_id).
-- Down: 0052_phase33_fee_rules.down.sql (strict reverse).
-- Execution policy: file creation only; isolated PG16 Up/Down + RLS verification
--   is performed by the F group, never on production or the authoritative ledger.

BEGIN;

-- Fail closed if the application role could bypass the tenant boundary.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname = 'gcos_app' AND rolbypassrls
  ) THEN
    RAISE EXCEPTION 'PHASE33_0052_BYPASSRLS_FORBIDDEN: gcos_app must not have BYPASSRLS';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.fee_snapshot (
  snapshot_key           TEXT PRIMARY KEY,
  tenant_id              CHAR(26) REFERENCES public.tenant(id),
  owner_scope            TEXT NOT NULL CHECK (owner_scope IN ('TENANT', 'PLATFORM')),
  order_id               TEXT,
  policy_id              TEXT NOT NULL,
  rule_version           TEXT NOT NULL CHECK (length(rule_version) BETWEEN 1 AND 64),
  rule_type              TEXT NOT NULL CHECK (rule_type IN ('PERCENT', 'FIXED', 'FIXED_PLUS_PERCENT')),
  region                 TEXT NOT NULL CHECK (length(region) BETWEEN 1 AND 16),
  business_type          TEXT NOT NULL CHECK (length(business_type) BETWEEN 1 AND 64),
  plan_id                TEXT NOT NULL CHECK (length(plan_id) BETWEEN 1 AND 64),
  approval_ref           TEXT NOT NULL CHECK (length(approval_ref) BETWEEN 1 AND 128),
  original_amount_minor  NUMERIC(20,0) NOT NULL CHECK (original_amount_minor >= 0),
  platform_fee_minor     NUMERIC(20,0) NOT NULL CHECK (
                           platform_fee_minor >= 0 AND platform_fee_minor <= original_amount_minor
                         ),
  currency               CHAR(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  basis                  JSONB NOT NULL DEFAULT '{}'::JSONB
                           CHECK (jsonb_typeof(basis) = 'object'),
  fact_label             TEXT NOT NULL DEFAULT 'INTERNAL_SIMULATION_OBSERVATION_ONLY'
                           CHECK (fact_label = 'INTERNAL_SIMULATION_OBSERVATION_ONLY'),
  source_event_id        TEXT,
  calculated_at          TIMESTAMPTZ NOT NULL,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fee_snapshot_scope_tenant_chk CHECK (
    (owner_scope = 'TENANT'  AND tenant_id IS NOT NULL) OR
    (owner_scope = 'PLATFORM' AND tenant_id IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS fee_snapshot_tenant_time_idx
  ON public.fee_snapshot (tenant_id, calculated_at DESC, snapshot_key ASC);
CREATE INDEX IF NOT EXISTS fee_snapshot_order_idx
  ON public.fee_snapshot (order_id, calculated_at DESC) WHERE order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS fee_snapshot_currency_time_idx
  ON public.fee_snapshot (currency, calculated_at DESC);

COMMENT ON TABLE public.fee_snapshot IS
  'Phase33 versioned fee calculation snapshots. OBSERVATION_ONLY: not a charge, not collected funds, not a payout.';
COMMENT ON COLUMN public.fee_snapshot.snapshot_key IS
  'SHA-256 domain idempotency key; PRIMARY KEY makes append idempotent.';
COMMENT ON COLUMN public.fee_snapshot.original_amount_minor IS
  'Integer minor units of the observed order amount (NUMERIC, never float).';
COMMENT ON COLUMN public.fee_snapshot.platform_fee_minor IS
  'Integer minor units of the simulated platform fee. Observation only.';
COMMENT ON COLUMN public.fee_snapshot.currency IS
  'Explicit ISO-4217 currency; different currencies are never added together.';
COMMENT ON COLUMN public.fee_snapshot.tenant_id IS
  'NULL iff owner_scope = PLATFORM; tenant rows must carry a real tenant_id.';

-- RLS: ENABLE + FORCE, tenant / fail-closed platform scope branch.
ALTER TABLE public.fee_snapshot ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fee_snapshot FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fee_snapshot_scope_isolation ON public.fee_snapshot;
CREATE POLICY fee_snapshot_scope_isolation ON public.fee_snapshot
  USING (
    (owner_scope = 'TENANT' AND tenant_id = public.gcos_tenant_id())
    OR
    (owner_scope = 'PLATFORM'
     AND current_setting('app.platform_ops_scope', true) = '1'
     AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL)
  )
  WITH CHECK (
    (owner_scope = 'TENANT' AND tenant_id = public.gcos_tenant_id())
    OR
    (owner_scope = 'PLATFORM'
     AND current_setting('app.platform_ops_scope', true) = '1'
     AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL)
  );

-- Least privilege: append-only, no DELETE/UPDATE and no public access.
REVOKE ALL ON public.fee_snapshot FROM PUBLIC, gcos_test_app;
REVOKE ALL ON public.fee_snapshot FROM gcos_app;
GRANT SELECT, INSERT ON public.fee_snapshot TO gcos_app;

COMMIT;
