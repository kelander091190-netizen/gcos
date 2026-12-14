-- GCOS Phase 11: Airwallex-first Provider foundation.
-- FILE CREATION ONLY — NOT EXECUTED — NO PRODUCTION CONNECTION.
--
-- Scope: provider-independent merchant account/binding state, append-only
-- provider webhook events, and reuse of the existing 0031 ops_outbox_entry for
-- atomic internal processing intents. NO real Provider API, NO real funds,
-- NO wallet, NO MoR, NO merchant-owned balance.
--
-- Frozen 0001-0035 SQL, PAY-SM, payment/refund/checkout/finalize semantics
-- remain byte-identical. 0036 is additive and tenant-scoped.
--
-- RLS note: merchant/provider tables carry a real tenant_id and use FORCE RLS.
-- provider_webhook_event is written only after a SECURITY DEFINER lookup maps
-- provider_account_id to a tenant; unknown provider accounts are rejected and
-- no payload is persisted.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Provider-neutral merchant account state
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.provider_merchant_account (
  tenant_id                  CHAR(26) PRIMARY KEY,
  provider_id                TEXT NOT NULL,
  provider_account_id        TEXT NOT NULL,
  gcos_merchant_id           CHAR(26) NOT NULL,
  legal_entity_type          TEXT NOT NULL,
  country_code               TEXT NOT NULL,
  onboarding_status          TEXT NOT NULL DEFAULT 'NOT_STARTED',
  verification_status        TEXT NOT NULL DEFAULT 'UNKNOWN',
  payment_activation_status  TEXT NOT NULL DEFAULT 'NOT_CONFIGURED',
  payout_eligibility_status  TEXT NOT NULL DEFAULT 'NOT_CONFIGURED',
  restricted_capability      TEXT,
  provider_last_verified_at  TIMESTAMPTZ,
  provider_status_source     TEXT NOT NULL DEFAULT 'UNVERIFIED',
  status_reason              TEXT,
  created_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT provider_merchant_account_provider_check
    CHECK (provider_id IN ('airwallex')),
  CONSTRAINT provider_merchant_account_entity_check
    CHECK (legal_entity_type IN (
      'MAINLAND_CHINA_NATURAL_PERSON',
      'MAINLAND_CHINA_INDIVIDUAL_BUSINESS',
      'MAINLAND_CHINA_COMPANY',
      'HONG_KONG_OR_OTHER_COMPANY',
      'OTHER_PROVIDER_APPROVED_LOCAL_ENTITY'
    )),
  CONSTRAINT provider_merchant_account_onboarding_check
    CHECK (onboarding_status IN (
      'NOT_STARTED','PENDING_PROVIDER_CONFIRMATION','IN_PROGRESS','ACTION_REQUIRED',
      'UNDER_REVIEW','ENABLED','RESTRICTED','REJECTED','UNKNOWN'
    )),
  CONSTRAINT provider_merchant_account_verification_check
    CHECK (verification_status IN (
      'UNKNOWN','PENDING_PROVIDER_CONFIRMATION','IN_PROGRESS','ACTION_REQUIRED',
      'VERIFIED','RESTRICTED','REJECTED'
    )),
  CONSTRAINT provider_merchant_account_payment_check
    CHECK (payment_activation_status IN (
      'NOT_CONFIGURED','PENDING_PROVIDER_CONFIRMATION','IN_PROGRESS','ENABLED',
      'RESTRICTED','DISABLED','UNKNOWN'
    )),
  CONSTRAINT provider_merchant_account_payout_check
    CHECK (payout_eligibility_status IN (
      'NOT_CONFIGURED','PENDING_PROVIDER_CONFIRMATION','ELIGIBLE','RESTRICTED',
      'INELIGIBLE','UNKNOWN'
    ))
);

CREATE UNIQUE INDEX IF NOT EXISTS provider_merchant_account_external_uq
  ON public.provider_merchant_account (provider_id, provider_account_id);
CREATE INDEX IF NOT EXISTS provider_merchant_account_entity_idx
  ON public.provider_merchant_account (gcos_merchant_id, provider_id);

COMMENT ON TABLE public.provider_merchant_account IS
  'Provider-independent merchant account state. GCOS internal approval never grants Provider payment/payout capability; all authority comes from Provider-confirmed evidence.';

-- ---------------------------------------------------------------------------
-- 2. Explicit merchant-level Provider binding. No automatic routing.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.merchant_provider_binding (
  binding_id              CHAR(26) PRIMARY KEY,
  tenant_id               CHAR(26) NOT NULL,
  gcos_merchant_id        CHAR(26) NOT NULL,
  provider_id             TEXT NOT NULL,
  provider_account_id     TEXT NOT NULL,
  status                  TEXT NOT NULL DEFAULT 'DRAFT',
  environment             TEXT NOT NULL DEFAULT 'SANDBOX',
  effective_at            TIMESTAMPTZ,
  approved_by             TEXT,
  evidence_sha256         TEXT,
  version                 INTEGER NOT NULL DEFAULT 1,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT merchant_provider_binding_provider_check
    CHECK (provider_id IN ('airwallex')),
  CONSTRAINT merchant_provider_binding_status_check
    CHECK (status IN ('DRAFT','ACTIVE','SUSPENDED','RETIRED')),
  CONSTRAINT merchant_provider_binding_environment_check
    CHECK (environment IN ('SANDBOX','LIVE'))
);

CREATE UNIQUE INDEX IF NOT EXISTS merchant_provider_binding_active_uq
  ON public.merchant_provider_binding (tenant_id)
  WHERE status = 'ACTIVE';
CREATE UNIQUE INDEX IF NOT EXISTS merchant_provider_binding_external_uq
  ON public.merchant_provider_binding (provider_id, provider_account_id);
CREATE INDEX IF NOT EXISTS merchant_provider_binding_entity_idx
  ON public.merchant_provider_binding (gcos_merchant_id, provider_id, status);

COMMENT ON TABLE public.merchant_provider_binding IS
  'Explicit merchant-level Provider binding. A transaction must resolve its binding before creation; payment failure/retry must not switch Provider or payee.';

-- ---------------------------------------------------------------------------
-- 3. Transaction binding snapshot (append-only). Refund/dispute/payout and
--    reconciliation must resolve back to the original transaction binding.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.provider_transaction_binding (
  id                         CHAR(26) PRIMARY KEY,
  tenant_id                  CHAR(26) NOT NULL,
  order_id                   CHAR(26),
  payment_intent_id          TEXT,
  binding_id                 CHAR(26) NOT NULL,
  provider_id                TEXT NOT NULL,
  provider_account_id        TEXT NOT NULL,
  provider_payment_reference TEXT,
  created_at                 TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS provider_transaction_binding_order_uq
  ON public.provider_transaction_binding (tenant_id, order_id)
  WHERE order_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS provider_transaction_binding_intent_uq
  ON public.provider_transaction_binding (tenant_id, payment_intent_id)
  WHERE payment_intent_id IS NOT NULL;

CREATE TRIGGER provider_transaction_binding_append_only
  BEFORE UPDATE OR DELETE ON public.provider_transaction_binding
  FOR EACH ROW EXECUTE FUNCTION public.gcos_phase1_append_only_guard();

COMMENT ON TABLE public.provider_transaction_binding IS
  'Append-only snapshot of the Provider/payee chosen before a transaction. Never rebind after failure; downstream money flows resolve this snapshot.';

-- ---------------------------------------------------------------------------
-- 4. Provider webhook events (append-only, idempotent, tenant-scoped)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.provider_webhook_event (
  id                    CHAR(26) PRIMARY KEY,
  tenant_id             CHAR(26) NOT NULL,
  provider_id           TEXT NOT NULL,
  provider_account_id   TEXT NOT NULL,
  provider_event_id     TEXT NOT NULL,
  event_type            TEXT NOT NULL,
  payload_sha256        TEXT NOT NULL,
  signature_verified    BOOLEAN NOT NULL DEFAULT FALSE,
  sequence_hint         TEXT,
  received_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  processing_status     TEXT NOT NULL DEFAULT 'PENDING',
  CONSTRAINT provider_webhook_event_provider_check
    CHECK (provider_id IN ('airwallex')),
  CONSTRAINT provider_webhook_event_status_check
    CHECK (processing_status IN ('PENDING','PROCESSING','PROCESSED','IGNORED','FAILED')),
  CONSTRAINT provider_webhook_event_dedupe_uq
    UNIQUE (provider_id, provider_event_id)
);

CREATE INDEX IF NOT EXISTS provider_webhook_event_tenant_idx
  ON public.provider_webhook_event (tenant_id, received_at DESC);
CREATE INDEX IF NOT EXISTS provider_webhook_event_account_idx
  ON public.provider_webhook_event (provider_id, provider_account_id, received_at DESC);

CREATE TRIGGER provider_webhook_event_append_only
  BEFORE UPDATE OR DELETE ON public.provider_webhook_event
  FOR EACH ROW EXECUTE FUNCTION public.gcos_phase1_append_only_guard();

COMMENT ON TABLE public.provider_webhook_event IS
  'Append-only Provider event record. Signature must be verified before insert; duplicate event ids are ignored; raw payload is never trusted as authority without Provider retrieve/reconciliation.';

-- ---------------------------------------------------------------------------
-- 5. SECURITY DEFINER resolver for webhook tenant mapping
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_provider_account_tenant(
  p_provider_id TEXT, p_provider_account_id TEXT
)
RETURNS CHAR(26)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
DECLARE v_tenant CHAR(26);
BEGIN
  IF p_provider_id IS NULL OR p_provider_account_id IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT tenant_id INTO v_tenant
    FROM public.provider_merchant_account
   WHERE provider_id = p_provider_id
     AND provider_account_id = p_provider_account_id;
  RETURN v_tenant;
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_provider_account_tenant(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gcos_provider_account_tenant(TEXT, TEXT) TO gcos_app;

COMMENT ON FUNCTION public.gcos_provider_account_tenant(TEXT, TEXT) IS
  'Maps a verified Provider account id to its GCOS tenant without requiring webhook callers to supply tenant_id.';

-- ---------------------------------------------------------------------------
-- 6. RLS (real tenant_id on every new tenant-owned table)
-- ---------------------------------------------------------------------------
ALTER TABLE public.provider_merchant_account ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provider_merchant_account FORCE  ROW LEVEL SECURITY;
CREATE POLICY provider_merchant_account_isolation ON public.provider_merchant_account
  USING (tenant_id = public.gcos_tenant_id())
  WITH CHECK (tenant_id = public.gcos_tenant_id());

ALTER TABLE public.merchant_provider_binding ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.merchant_provider_binding FORCE  ROW LEVEL SECURITY;
CREATE POLICY merchant_provider_binding_isolation ON public.merchant_provider_binding
  USING (tenant_id = public.gcos_tenant_id())
  WITH CHECK (tenant_id = public.gcos_tenant_id());

ALTER TABLE public.provider_transaction_binding ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provider_transaction_binding FORCE  ROW LEVEL SECURITY;
CREATE POLICY provider_transaction_binding_isolation ON public.provider_transaction_binding
  USING (tenant_id = public.gcos_tenant_id())
  WITH CHECK (tenant_id = public.gcos_tenant_id());

ALTER TABLE public.provider_webhook_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provider_webhook_event FORCE  ROW LEVEL SECURITY;
CREATE POLICY provider_webhook_event_isolation ON public.provider_webhook_event
  USING (tenant_id = public.gcos_tenant_id())
  WITH CHECK (tenant_id = public.gcos_tenant_id());

-- ---------------------------------------------------------------------------
-- 7. Least-privilege grants. No UPDATE/DELETE on append-only tables.
-- ---------------------------------------------------------------------------
REVOKE ALL ON public.provider_merchant_account FROM PUBLIC;
REVOKE ALL ON public.merchant_provider_binding FROM PUBLIC;
REVOKE ALL ON public.provider_transaction_binding FROM PUBLIC;
REVOKE ALL ON public.provider_webhook_event FROM PUBLIC;

GRANT SELECT, INSERT, UPDATE ON public.provider_merchant_account TO gcos_app;
GRANT SELECT, INSERT, UPDATE ON public.merchant_provider_binding TO gcos_app;
GRANT SELECT, INSERT ON public.provider_transaction_binding TO gcos_app;
GRANT SELECT, INSERT ON public.provider_webhook_event TO gcos_app;

COMMIT;
