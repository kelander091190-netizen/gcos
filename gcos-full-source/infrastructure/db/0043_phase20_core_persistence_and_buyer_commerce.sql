-- GCOS Phase 20 — FILE CREATION ONLY. NOT EXECUTED. NO DATABASE CONNECTION.
-- Adds durable service fulfillment + merchant entity binding structures and two
-- narrow buyer DEFINER readers. Frozen migrations, ledger control SQL and V2
-- control table are untouched. No production/business state is changed.

BEGIN;

-- 1. Service fulfillment -----------------------------------------------------
CREATE TABLE IF NOT EXISTS public.service_profile (
  id           CHAR(26) PRIMARY KEY,
  tenant_id    CHAR(26) NOT NULL REFERENCES public.tenant(id),
  name         TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  description  TEXT,
  internal_only BOOLEAN NOT NULL DEFAULT TRUE CHECK (internal_only),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT service_profile_id_tenant_uq UNIQUE (tenant_id, id)
);

CREATE TABLE IF NOT EXISTS public.service_order (
  id                CHAR(26) PRIMARY KEY,
  tenant_id         CHAR(26) NOT NULL REFERENCES public.tenant(id),
  order_no          TEXT NOT NULL CHECK (order_no ~ '^GC-[0-9]{8}-[A-Z0-9]{8}$'),
  service_profile_id CHAR(26) NOT NULL,
  title             TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 160),
  state             TEXT NOT NULL CHECK (state IN (
                      'NOT_STARTED','IN_PROGRESS','DELIVERED','COMPLETED',
                      'BLOCKED','EXCEPTION','CANCELLED')),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT service_order_id_tenant_uq UNIQUE (tenant_id, id),
  CONSTRAINT service_order_tenant_order_uq UNIQUE (tenant_id, order_no),
  CONSTRAINT service_order_profile_fk FOREIGN KEY (tenant_id, service_profile_id)
    REFERENCES public.service_profile (tenant_id, id)
);

CREATE TABLE IF NOT EXISTS public.service_order_event (
  id         CHAR(26) PRIMARY KEY,
  tenant_id  CHAR(26) NOT NULL REFERENCES public.tenant(id),
  order_no   TEXT NOT NULL,
  type       TEXT NOT NULL CHECK (type IN (
               'CREATED','START','MARK_DELIVERED','COMPLETE','BLOCK',
               'RAISE_EXCEPTION','CANCEL')),
  from_state TEXT NOT NULL,
  to_state   TEXT NOT NULL,
  actor_ref  TEXT NOT NULL CHECK (length(actor_ref) BETWEEN 1 AND 120),
  note       TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT service_order_event_id_tenant_uq UNIQUE (tenant_id, id),
  CONSTRAINT service_order_event_order_fk FOREIGN KEY (tenant_id, order_no)
    REFERENCES public.service_order (tenant_id, order_no)
);

CREATE INDEX IF NOT EXISTS service_profile_tenant_idx
  ON public.service_profile (tenant_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS service_order_tenant_idx
  ON public.service_order (tenant_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS service_order_event_tenant_order_idx
  ON public.service_order_event (tenant_id, order_no, created_at);

ALTER TABLE public.service_profile ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_profile FORCE ROW LEVEL SECURITY;
ALTER TABLE public.service_order ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_order FORCE ROW LEVEL SECURITY;
ALTER TABLE public.service_order_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_order_event FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS service_profile_isolation ON public.service_profile;
CREATE POLICY service_profile_isolation ON public.service_profile
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::CHARACTER(26))
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::CHARACTER(26));

DROP POLICY IF EXISTS service_order_isolation ON public.service_order;
CREATE POLICY service_order_isolation ON public.service_order
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::CHARACTER(26))
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::CHARACTER(26));

DROP POLICY IF EXISTS service_order_event_isolation ON public.service_order_event;
CREATE POLICY service_order_event_isolation ON public.service_order_event
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::CHARACTER(26))
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::CHARACTER(26));

REVOKE ALL ON public.service_profile, public.service_order, public.service_order_event FROM PUBLIC, gcos_test_app;
GRANT SELECT, INSERT, UPDATE ON public.service_profile TO gcos_app;
GRANT SELECT, INSERT, UPDATE ON public.service_order TO gcos_app;
GRANT SELECT, INSERT ON public.service_order_event TO gcos_app;

-- 2. Merchant entity binding ------------------------------------------------
CREATE TABLE IF NOT EXISTS public.merchant_entity_binding (
  id         CHAR(26) PRIMARY KEY,
  tenant_id  CHAR(26) NOT NULL REFERENCES public.tenant(id),
  entity_id  CHAR(26) NOT NULL,
  status     TEXT NOT NULL CHECK (status IN ('ACTIVE','INACTIVE')),
  source     TEXT NOT NULL DEFAULT 'INTERNAL_SIMULATION'
               CHECK (source = 'INTERNAL_SIMULATION'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT merchant_entity_binding_id_tenant_uq UNIQUE (tenant_id, id),
  CONSTRAINT merchant_entity_binding_tenant_uq UNIQUE (tenant_id),
  CONSTRAINT merchant_entity_binding_entity_fk FOREIGN KEY (tenant_id, entity_id)
    REFERENCES public.identity_entity (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS merchant_entity_binding_entity_idx
  ON public.merchant_entity_binding (tenant_id, entity_id);

ALTER TABLE public.merchant_entity_binding ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.merchant_entity_binding FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS merchant_entity_binding_isolation ON public.merchant_entity_binding;
CREATE POLICY merchant_entity_binding_isolation ON public.merchant_entity_binding
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::CHARACTER(26))
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::CHARACTER(26));

REVOKE ALL ON public.merchant_entity_binding FROM PUBLIC, gcos_test_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.merchant_entity_binding TO gcos_app;

-- 3. Buyer order resolver (no internal id exposed to anonymous callers) -----
CREATE OR REPLACE FUNCTION public.gcos_buyer_order_resolve_internal(
  p_buyer_ref    TEXT,
  p_email_digest TEXT,
  p_order_no     TEXT
)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_result JSONB;
BEGIN
  IF p_buyer_ref !~ '^guest_[0-9A-HJKMNP-TV-Z]{26}$'
     OR p_email_digest !~ '^[0-9a-f]{64}$'
     OR p_order_no !~ '^GC-[0-9]{8}-[A-Z0-9]{8}$' THEN
    RAISE EXCEPTION 'BUYER_ORDER_RESOLVE_INPUT_INVALID' USING ERRCODE = '22023';
  END IF;

  SELECT jsonb_build_object(
           'order_id', o.id,
           'tenant_id', o.tenant_id,
           'order_no', o.order_no,
           'status', o.status,
           'buyer_email', o.buyer_email,
           'amount_minor', o.amount_minor,
           'pricing_currency', o.pricing_currency,
           'is_mock_payment', o.is_mock_payment
         )
    INTO v_result
    FROM public.guest_order_trust_anchor a
    JOIN public.customer_order o
      ON o.id = a.order_id AND o.tenant_id = a.tenant_id
   WHERE a.buyer_ref = p_buyer_ref
     AND a.email_digest = p_email_digest::CHAR(64)
     AND a.anchor_state = 'ACTIVE'
     AND o.order_no = p_order_no
   LIMIT 1;

  RETURN v_result;
END
$fn$;

ALTER FUNCTION public.gcos_buyer_order_resolve_internal(TEXT, TEXT, TEXT)
  OWNER TO gcos_s1_owner;
REVOKE ALL ON FUNCTION public.gcos_buyer_order_resolve_internal(TEXT, TEXT, TEXT) FROM PUBLIC, gcos_test_app;
GRANT EXECUTE ON FUNCTION public.gcos_buyer_order_resolve_internal(TEXT, TEXT, TEXT) TO gcos_app;

-- 4. Buyer authoritative fulfillment view -----------------------------------
CREATE OR REPLACE FUNCTION public.gcos_buyer_fulfillment_view(
  p_buyer_ref    TEXT,
  p_email_digest TEXT,
  p_order_no     TEXT
)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_order_id   CHAR(26);
  v_tenant_id  CHAR(26);
  v_result     JSONB;
BEGIN
  IF p_buyer_ref !~ '^guest_[0-9A-HJKMNP-TV-Z]{26}$'
     OR p_email_digest !~ '^[0-9a-f]{64}$'
     OR p_order_no !~ '^GC-[0-9]{8}-[A-Z0-9]{8}$' THEN
    RAISE EXCEPTION 'BUYER_FULFILLMENT_INPUT_INVALID' USING ERRCODE = '22023';
  END IF;

  SELECT a.order_id, a.tenant_id
    INTO v_order_id, v_tenant_id
    FROM public.guest_order_trust_anchor a
    JOIN public.customer_order o
      ON o.id = a.order_id AND o.tenant_id = a.tenant_id
   WHERE a.buyer_ref = p_buyer_ref
     AND a.email_digest = p_email_digest::CHAR(64)
     AND a.anchor_state = 'ACTIVE'
     AND o.order_no = p_order_no
   LIMIT 1;

  IF v_order_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT jsonb_build_object(
           'order_no', p_order_no,
           'order_status', o.status,
           'payment_fact_mode', CASE WHEN o.is_mock_payment THEN 'MOCK_ONLY' ELSE 'UNKNOWN' END,
           'entitlements', COALESCE((
             SELECT jsonb_agg(jsonb_build_object(
                      'entitlement_id', e.id,
                      'status', e.status,
                      'created_at', e.created_at))
               FROM public.delivery_entitlement e
              WHERE e.tenant_id = o.tenant_id AND e.order_id = o.id), '[]'::JSONB),
           'service_fulfillment', COALESCE((
             SELECT jsonb_agg(jsonb_build_object(
                      'service_order_id', s.id,
                      'state', s.state,
                      'title', s.title,
                      'updated_at', s.updated_at))
               FROM public.service_order s
              WHERE s.tenant_id = o.tenant_id AND s.order_no = o.order_no), '[]'::JSONB),
           'latest_refund_status', (
             SELECT r.status FROM public.refund_request r
              WHERE r.tenant_id = o.tenant_id AND r.order_id = o.id
              ORDER BY r.created_at DESC LIMIT 1)
         )
    INTO v_result
    FROM public.customer_order o
   WHERE o.id = v_order_id AND o.tenant_id = v_tenant_id;

  RETURN v_result;
END
$fn$;

ALTER FUNCTION public.gcos_buyer_fulfillment_view(TEXT, TEXT, TEXT)
  OWNER TO gcos_s1_owner;
REVOKE ALL ON FUNCTION public.gcos_buyer_fulfillment_view(TEXT, TEXT, TEXT) FROM PUBLIC, gcos_test_app;
GRANT EXECUTE ON FUNCTION public.gcos_buyer_fulfillment_view(TEXT, TEXT, TEXT) TO gcos_app;

COMMIT;
