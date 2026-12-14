-- GCOS Phase 13: merchant fine-grained RBAC audit + settlement application intake.
-- FILE CREATION ONLY — NOT EXECUTED — NO PRODUCTION CONNECTION.
--
-- Additive to 0001-0036. No frozen migration, PAY-SM, Checkout, Refund,
-- FeeLine or Ledger semantics are modified. No money amount, wallet, transfer
-- or Provider execution state is introduced.
--
-- Both tables carry a real tenant_id, use ENABLE + FORCE RLS, and are
-- append-only for gcos_app (SELECT/INSERT only).

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Merchant permission decision audit (append-only)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.merchant_permission_audit (
  id           CHAR(26) PRIMARY KEY,
  tenant_id    CHAR(26) NOT NULL REFERENCES public.tenant(id),
  actor_id     CHAR(26) NOT NULL,
  actor_role   TEXT NOT NULL,
  action       TEXT NOT NULL,
  result       TEXT NOT NULL CHECK (result IN ('ALLOWED','DENIED')),
  resource     TEXT,
  request_id   TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS merchant_permission_audit_tenant_idx
  ON public.merchant_permission_audit (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS merchant_permission_audit_actor_idx
  ON public.merchant_permission_audit (tenant_id, actor_id, created_at DESC);

CREATE TRIGGER merchant_permission_audit_append_only
  BEFORE UPDATE OR DELETE ON public.merchant_permission_audit
  FOR EACH ROW EXECUTE FUNCTION public.gcos_phase1_append_only_guard();

COMMENT ON TABLE public.merchant_permission_audit IS
  'Append-only merchant authorization decisions. Role comes from live DB membership, never from client input.';

-- ---------------------------------------------------------------------------
-- 2. Settlement review application (append-only, no money state)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.settlement_application (
  application_id   CHAR(26) PRIMARY KEY,
  tenant_id        CHAR(26) NOT NULL REFERENCES public.tenant(id),
  order_no         TEXT NOT NULL,
  reason           TEXT NOT NULL,
  idempotency_key  TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'REQUESTED'
                   CHECK (status IN ('REQUESTED','REJECTED','CANCELLED')),
  fact_mode        TEXT NOT NULL DEFAULT 'UNVERIFIED'
                   CHECK (fact_mode IN ('UNVERIFIED','MOCK','OBSERVATION_ONLY')),
  requested_by     CHAR(26) NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT settlement_application_id_tenant_uq UNIQUE (application_id, tenant_id),
  CONSTRAINT settlement_application_idem_uq UNIQUE (tenant_id, idempotency_key),
  CONSTRAINT settlement_application_no_terminal_money_status_chk
    CHECK (status NOT IN ('PAID','COMPLETED'))
);

CREATE INDEX IF NOT EXISTS settlement_application_tenant_created_idx
  ON public.settlement_application (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS settlement_application_order_idx
  ON public.settlement_application (tenant_id, order_no);

CREATE TRIGGER settlement_application_append_only
  BEFORE UPDATE OR DELETE ON public.settlement_application
  FOR EACH ROW EXECUTE FUNCTION public.gcos_phase1_append_only_guard();

COMMENT ON TABLE public.settlement_application IS
  'Append-only settlement review requests only. A request is not a money movement and can never become a terminal payment state.';

-- ---------------------------------------------------------------------------
-- 3. RLS (real tenant_id on every new tenant-owned table)
-- ---------------------------------------------------------------------------
ALTER TABLE public.merchant_permission_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.merchant_permission_audit FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS merchant_permission_audit_tenant_isolation ON public.merchant_permission_audit;
CREATE POLICY merchant_permission_audit_tenant_isolation ON public.merchant_permission_audit
  USING (tenant_id = public.gcos_tenant_id())
  WITH CHECK (tenant_id = public.gcos_tenant_id());

ALTER TABLE public.settlement_application ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.settlement_application FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS settlement_application_tenant_isolation ON public.settlement_application;
CREATE POLICY settlement_application_tenant_isolation ON public.settlement_application
  USING (tenant_id = public.gcos_tenant_id())
  WITH CHECK (tenant_id = public.gcos_tenant_id());

-- ---------------------------------------------------------------------------
-- 4. Least-privilege grants. No UPDATE/DELETE grant to gcos_app.
-- ---------------------------------------------------------------------------
REVOKE ALL ON public.merchant_permission_audit FROM PUBLIC;
REVOKE ALL ON public.settlement_application FROM PUBLIC;
REVOKE ALL ON public.merchant_permission_audit FROM gcos_app;
REVOKE ALL ON public.settlement_application FROM gcos_app;

GRANT SELECT, INSERT ON public.merchant_permission_audit TO gcos_app;
GRANT SELECT, INSERT ON public.settlement_application TO gcos_app;

COMMIT;
