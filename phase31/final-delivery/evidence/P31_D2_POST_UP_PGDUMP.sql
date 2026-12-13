--
-- PostgreSQL database dump
--

-- Dumped from database version 16.6 (Debian 16.6-1.pgdg120+1)
-- Dumped by pg_dump version 16.6 (Debian 16.6-1.pgdg120+1)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: pgcrypto; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA public;


--
-- Name: EXTENSION pgcrypto; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON EXTENSION pgcrypto IS 'cryptographic functions';


--
-- Name: membership_role; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.membership_role AS ENUM (
    'MERCHANT_OWNER',
    'MERCHANT_STAFF',
    'MERCHANT_FINANCE'
);


--
-- Name: merchant_review_state; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.merchant_review_state AS ENUM (
    'NOT_SUBMITTED',
    'PENDING',
    'APPROVED',
    'REJECTED',
    'NEEDS_INFO'
);


--
-- Name: platform_role_name; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.platform_role_name AS ENUM (
    'PLATFORM_OWNER',
    'PLATFORM_ADMIN',
    'PLATFORM_SUPPORT',
    'PLATFORM_VIEWER'
);


--
-- Name: tenant_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.tenant_status AS ENUM (
    'active',
    'suspended',
    'closed'
);


--
-- Name: gcos_buyer_fulfillment_view(text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_buyer_fulfillment_view(p_buyer_ref text, p_email_digest text, p_order_no text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $_$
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
$_$;


--
-- Name: gcos_buyer_order_list(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_buyer_order_list(p_buyer_ref text, p_email_digest text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $_$
DECLARE
  v_result JSONB;
BEGIN
  IF p_buyer_ref !~ '^guest_[0-9A-HJKMNP-TV-Z]{26}$'
     OR p_email_digest !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'BUYER_ORDER_LIST_INPUT_INVALID' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC), '[]'::jsonb)
    INTO v_result
    FROM (
      SELECT o.order_no,
             o.status,
             o.buyer_email,
             o.amount_minor,
             o.pricing_currency,
             o.product_name_snapshot AS product_name,
             o.is_mock_payment,
             o.paid_at,
             o.created_at
        FROM public.guest_order_trust_anchor a
        JOIN public.customer_order o
          ON o.id = a.order_id AND o.tenant_id = a.tenant_id
       WHERE a.buyer_ref = p_buyer_ref
         AND a.email_digest = p_email_digest::CHAR(64)
         AND a.anchor_state = 'ACTIVE'
       ORDER BY o.created_at DESC
       LIMIT 100
    ) x;

  RETURN v_result;
END
$_$;


--
-- Name: gcos_buyer_order_resolve_internal(text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_buyer_order_resolve_internal(p_buyer_ref text, p_email_digest text, p_order_no text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $_$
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
$_$;


--
-- Name: gcos_commercial_v1_write_audit(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_commercial_v1_write_audit(p_payload jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_action TEXT := p_payload->>'action';
  v_target TEXT := p_payload->>'targetId';
  v_digest TEXT := p_payload->>'afterDigest';
BEGIN
  IF v_action IS NULL OR length(v_action) = 0 THEN
    RAISE EXCEPTION 'COMMERCIAL_V1_AUDIT_ACTION_INVALID' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.financial_audit_log (
    audit_id, owner_scope, tenant_id, actor_id, action, target_table,
    target_id, after_digest, reason_code, policy_version, request_id
  ) VALUES (
    substr(md5('financial-audit:commercial-v1:' || coalesce(p_payload->>'auditId', '') || ':' ||
              (p_payload->>'targetTable') || ':' || coalesce(v_target, '') || ':' ||
              coalesce(v_digest, '')), 1, 26),
    'PLATFORM', NULL::CHARACTER(26), (p_payload->>'actorId')::CHARACTER(26),
    v_action, p_payload->>'targetTable', v_target,
    NULLIF(v_digest, '')::CHARACTER(64), p_payload->>'reasonCode',
    coalesce((p_payload->>'policyVersion')::INT, 1), p_payload->>'requestId'
  )
  ON CONFLICT (audit_id) DO NOTHING;
END
$$;


--
-- Name: gcos_fee_line_build(character, character, timestamp with time zone, character, character varying, character[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_fee_line_build(p_quote_id character, p_tenant_id character, p_pricing_at timestamp with time zone, p_region_code character, p_pricing_currency character varying, p_fee_line_ids character[]) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $_$
DECLARE
  v_types       TEXT[] := ARRAY['buyer_platform_fee','merchant_commission'];
  v_type        TEXT;
  v_pol         RECORD;
  v_amount      BIGINT;
  v_rate        INT;
  v_i           INT;
  v_fee_line_id CHAR(26);
  v_prev_tenant TEXT := current_setting('app.tenant_id', true);
BEGIN
  IF public.gcos_tenant_id() IS DISTINCT FROM p_tenant_id THEN
    RAISE EXCEPTION 'TENANT_CONTEXT_MISMATCH' USING ERRCODE = '42501';
  END IF;
  -- Array boundary + id validation (strict order, all before first INSERT):
  IF p_fee_line_ids IS NULL THEN
    RAISE EXCEPTION 'FEELINE_ID_INVALID' USING ERRCODE = '22023';
  END IF;
  IF array_ndims(p_fee_line_ids) IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'FEELINE_ID_INVALID' USING ERRCODE = '22023';
  END IF;
  IF array_lower(p_fee_line_ids, 1) IS DISTINCT FROM 1
     OR array_upper(p_fee_line_ids, 1) IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION 'FEELINE_ID_INVALID' USING ERRCODE = '22023';
  END IF;
  FOR v_i IN 1..2 LOOP
    v_fee_line_id := p_fee_line_ids[v_i];
    IF v_fee_line_id IS NULL OR btrim(v_fee_line_id::text) = ''
       OR length(btrim(v_fee_line_id::text)) <> 26
       OR btrim(v_fee_line_id::text) !~ '^[0-9A-HJKMNP-TV-Z]{26}$' THEN
      RAISE EXCEPTION 'FEELINE_ID_INVALID' USING ERRCODE = '22023';
    END IF;
  END LOOP;
  IF btrim(p_fee_line_ids[1]::text) = btrim(p_fee_line_ids[2]::text) THEN
    RAISE EXCEPTION 'FEELINE_ID_INVALID' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.quote WHERE id=p_quote_id AND tenant_id=p_tenant_id) THEN
    RAISE EXCEPTION 'QUOTE_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  IF (SELECT pricing_currency FROM public.quote WHERE id=p_quote_id AND tenant_id=p_tenant_id)
       IS DISTINCT FROM p_pricing_currency THEN
    RAISE EXCEPTION 'FEELINE_CURRENCY_MISMATCH' USING ERRCODE = '22023';
  END IF;

  FOR v_i IN 1..2 LOOP
    v_type := v_types[v_i];
    v_fee_line_id := p_fee_line_ids[v_i];
    SELECT id, version, rate_bps INTO v_pol FROM public.fee_policy_region
     WHERE region_code=p_region_code AND fee_type=v_type
       AND status='enabled' AND effective_at<=p_pricing_at;
    IF NOT FOUND THEN
      SELECT id, version, rate_bps INTO v_pol FROM public.fee_policy_global
       WHERE fee_type=v_type AND status='enabled' AND effective_at<=p_pricing_at;
    END IF;
    IF NOT FOUND OR v_pol.rate_bps IS NULL OR v_pol.rate_bps = 0 THEN
      CONTINUE;
    END IF;

    v_rate := v_pol.rate_bps;
    v_amount := (
      SELECT floor(
        (SELECT product_amount_minor FROM public.quote
          WHERE id=p_quote_id AND tenant_id=p_tenant_id)::NUMERIC
        * v_rate::NUMERIC / 10000.0
      )::BIGINT
    );
    IF v_amount <= 0 THEN CONTINUE; END IF;

    INSERT INTO public.fee_line(id, tenant_id, quote_id, fee_type, policy_id, policy_version,
                                rate_bps, amount_minor, currency)
    VALUES (v_fee_line_id, p_tenant_id, p_quote_id, v_type, v_pol.id, v_pol.version,
            v_rate, v_amount, p_pricing_currency);
  END LOOP;
  PERFORM set_config('app.tenant_id', COALESCE(v_prev_tenant, ''), true);
END; $_$;


--
-- Name: gcos_fee_policy_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_fee_policy_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'POLICY_IMMUTABLE' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status IN ('enabled','history') THEN
    IF NEW.fee_type IS DISTINCT FROM OLD.fee_type
       OR NEW.rate_bps IS DISTINCT FROM OLD.rate_bps
       OR NEW.effective_at IS DISTINCT FROM OLD.effective_at
       OR NEW.version IS DISTINCT FROM OLD.version THEN
      RAISE EXCEPTION 'POLICY_CONTENT_IMMUTABLE' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END; $$;


--
-- Name: gcos_fee_policy_require(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_fee_policy_require(p_token_hash text, p_permission text) RETURNS character
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_actor   CHAR(26);
  v_role    TEXT;
  v_allowed TEXT[];
  v_now     TIMESTAMPTZ := clock_timestamp();
BEGIN
  IF p_permission = 'platform:fee:manage' THEN
    v_allowed := ARRAY['PLATFORM_OWNER'];
  ELSIF p_permission = 'platform:fee:read' THEN
    v_allowed := ARRAY['PLATFORM_OWNER','PLATFORM_ADMIN'];
  ELSE
    RAISE EXCEPTION 'PLATFORM_FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  IF p_token_hash IS NULL OR length(p_token_hash) <> 64 THEN
    RAISE EXCEPTION 'PLATFORM_UNAUTHENTICATED' USING ERRCODE = '42501';
  END IF;
  SELECT s.user_id, pr.role::text INTO v_actor, v_role
    FROM public.platform_session s
    JOIN public.platform_role pr ON pr.user_id = s.user_id AND pr.revoked_at IS NULL
    JOIN public.app_user u ON u.id = s.user_id AND u.deleted_at IS NULL
   WHERE s.token_hash = p_token_hash
     AND s.revoked_at IS NULL AND s.expires_at > v_now
   LIMIT 1;
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'PLATFORM_UNAUTHENTICATED' USING ERRCODE = '42501';
  END IF;

  IF NOT (v_role = ANY(v_allowed)) THEN
    RAISE EXCEPTION 'PLATFORM_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  RETURN v_actor;
END; $$;


--
-- Name: gcos_financial_assert_owner_scope(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_financial_assert_owner_scope(p_owner_scope text, p_tenant_id text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
BEGIN
  IF p_owner_scope = 'TENANT' THEN
    PERFORM public.gcos_financial_assert_tenant(p_tenant_id);
  ELSIF p_owner_scope = 'PLATFORM' THEN
    IF p_tenant_id IS NOT NULL THEN
      RAISE EXCEPTION 'FINANCIAL_PLATFORM_TENANT_NOT_NULL' USING ERRCODE = '42501';
    END IF;
    IF NOT public.gcos_financial_platform_visible() THEN
      RAISE EXCEPTION 'FINANCIAL_PLATFORM_CONTEXT_REQUIRED' USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'FINANCIAL_OWNER_SCOPE_INVALID' USING ERRCODE = '42501';
  END IF;
END
$$;


--
-- Name: gcos_financial_assert_tenant(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_financial_assert_tenant(p_tenant_id text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
BEGIN
  IF p_tenant_id IS NULL OR length(p_tenant_id) <> 26 THEN
    RAISE EXCEPTION 'FINANCIAL_TENANT_CONTEXT_INVALID' USING ERRCODE = '42501';
  END IF;
  IF public.gcos_tenant_id() IS DISTINCT FROM p_tenant_id::CHARACTER(26) THEN
    RAISE EXCEPTION 'FINANCIAL_TENANT_MISMATCH' USING ERRCODE = '42501';
  END IF;
END
$$;


--
-- Name: gcos_financial_get_event(text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_financial_get_event(p_tenant_id text, p_scope text, p_key text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v public.financial_event%ROWTYPE;
BEGIN
  IF p_tenant_id IS NULL THEN
    IF NOT public.gcos_financial_platform_visible() THEN
      RETURN NULL;
    END IF;
  ELSE
    PERFORM public.gcos_financial_assert_tenant(p_tenant_id);
  END IF;

  SELECT * INTO v
    FROM public.financial_event
   WHERE idempotency_scope = p_scope
     AND COALESCE(tenant_id::text, '') = COALESCE(p_tenant_id, '')
     AND idempotency_key = p_key;
  IF NOT FOUND THEN RETURN NULL; END IF;

  RETURN jsonb_build_object(
    'eventId', v.event_id::text,
    'tenantId', v.tenant_id::text,
    'ownerScope', v.owner_scope,
    'eventType', v.event_type,
    'sourceDomain', v.source_domain,
    'externalReference', v.external_reference,
    'idempotencyScope', v.idempotency_scope,
    'idempotencyKey', v.idempotency_key,
    'digest', v.first_digest::text,
    'firstDigest', v.first_digest::text,
    'amountMinor', v.amount_minor::text,
    'currency', v.currency::text,
    'effectiveAt', v.effective_at::text,
    'policyVersion', v.policy_version,
    'payloadSha256', v.payload_sha256::text,
    'recordedState', v.recorded_state
  );
END
$$;


--
-- Name: gcos_financial_get_journal(text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_financial_get_journal(p_tenant_id text, p_scope text, p_key text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  j public.journal%ROWTYPE;
  v_lines JSONB;
BEGIN
  IF p_tenant_id IS NULL THEN
    IF NOT public.gcos_financial_platform_visible() THEN RETURN NULL; END IF;
  ELSE
    PERFORM public.gcos_financial_assert_tenant(p_tenant_id);
  END IF;

  SELECT * INTO j FROM public.journal
   WHERE idempotency_scope = p_scope
     AND COALESCE(tenant_id::text, '') = COALESCE(p_tenant_id, '')
     AND idempotency_key = p_key;
  IF NOT FOUND THEN RETURN NULL; END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'lineNo', l.line_no,
    'accountCode', a.code,
    'direction', l.direction,
    'amountMinor', l.amount_minor::text,
    'currency', l.currency::text,
    'feeType', l.fee_type,
    'memo', l.memo
  ) ORDER BY l.line_no), '[]'::jsonb)
    INTO v_lines
    FROM public.journal_line l
    JOIN public.financial_account a ON a.account_id = l.account_id
   WHERE l.journal_id = j.journal_id;

  RETURN jsonb_build_object(
    'journalId', j.journal_id::text,
    'digest', j.journal_digest::text,
    'draft', jsonb_build_object(
      'journalType', j.journal_type,
      'ownerScope', j.owner_scope,
      'tenantId', j.tenant_id::text,
      'currency', j.currency::text,
      'businessDate', j.business_date::text,
      'sourceEventId', j.source_event_id::text,
      'reversalOfJournalId', j.reversal_of_journal_id::text,
      'idempotencyScope', j.idempotency_scope,
      'idempotencyKey', j.idempotency_key,
      'lines', v_lines
    )
  );
END
$$;


--
-- Name: gcos_financial_get_reversal_state(text, text, text, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_financial_get_reversal_state(p_original_journal_id text, p_currency text, p_fee_type text, p_for_update boolean) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  j public.journal%ROWTYPE;
  v public.financial_reversal_state%ROWTYPE;
BEGIN
  SELECT * INTO j FROM public.journal WHERE journal_id = p_original_journal_id;
  IF NOT FOUND THEN RETURN NULL; END IF;
  PERFORM public.gcos_financial_assert_owner_scope(j.owner_scope, j.tenant_id::text);

  IF p_for_update THEN
    SELECT * INTO v FROM public.financial_reversal_state
     WHERE original_journal_id = p_original_journal_id::CHARACTER(26)
       AND currency = p_currency::CHARACTER(3)
       AND fee_type = p_fee_type FOR UPDATE;
  ELSE
    SELECT * INTO v FROM public.financial_reversal_state
     WHERE original_journal_id = p_original_journal_id::CHARACTER(26)
       AND currency = p_currency::CHARACTER(3)
       AND fee_type = p_fee_type;
  END IF;
  IF NOT FOUND THEN RETURN NULL; END IF;

  RETURN jsonb_build_object(
    'originalJournalId', v.original_journal_id::text,
    'currency', v.currency::text,
    'Rcum', v.Rcum::text,
    'rBPrev', v.rBPrev::text,
    'rMPrev', v.rMPrev::text,
    'providerEvidenceDigest', v.provider_evidence_digest::text,
    'generation', v.generation,
    'roundingDeltaScaledB', v.rounding_delta_scaled_B::text,
    'roundingDeltaScaledM', v.rounding_delta_scaled_M::text
  );
END
$$;


--
-- Name: gcos_financial_idempotency_finalize(text, text, text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_financial_idempotency_finalize(p_scope text, p_tenant_id text, p_key text, p_journal_id text, p_outcome text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_count INT;
BEGIN
  IF p_tenant_id IS NULL THEN
    IF NOT public.gcos_financial_platform_visible() THEN
      RAISE EXCEPTION 'FINANCIAL_PLATFORM_CONTEXT_REQUIRED' USING ERRCODE = '42501';
    END IF;
  ELSE
    PERFORM public.gcos_financial_assert_tenant(p_tenant_id);
  END IF;

  UPDATE public.financial_idempotency
     SET first_journal_id = COALESCE(NULLIF(p_journal_id, ''), first_journal_id),
         outcome = p_outcome
   WHERE scope = p_scope
     AND COALESCE(tenant_id::text, '') = COALESCE(p_tenant_id, '')
     AND idempotency_key = p_key;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count = 0 THEN
    RAISE EXCEPTION 'FINANCIAL_IDEMPOTENCY_MISSING' USING ERRCODE = '22023';
  END IF;
END
$$;


--
-- Name: gcos_financial_idempotency_get(text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_financial_idempotency_get(p_scope text, p_tenant_id text, p_key text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v public.financial_idempotency%ROWTYPE;
BEGIN
  IF p_tenant_id IS NULL THEN
    IF NOT public.gcos_financial_platform_visible() THEN RETURN NULL; END IF;
  ELSE
    PERFORM public.gcos_financial_assert_tenant(p_tenant_id);
  END IF;

  SELECT * INTO v FROM public.financial_idempotency
   WHERE scope = p_scope
     AND COALESCE(tenant_id::text, '') = COALESCE(p_tenant_id, '')
     AND idempotency_key = p_key;
  IF NOT FOUND THEN RETURN NULL; END IF;

  RETURN jsonb_build_object(
    'idempotencyKey', jsonb_build_object(
      'scope', v.scope, 'tenantId', v.tenant_id::text, 'key', v.idempotency_key),
    'requestHash', v.request_hash::text,
    'firstEventId', v.first_event_id::text,
    'firstJournalId', v.first_journal_id::text,
    'outcome', v.outcome
  );
END
$$;


--
-- Name: gcos_financial_idempotency_insert(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_financial_idempotency_insert(p_payload jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_key JSONB := p_payload->'idempotencyKey';
  v_scope TEXT := v_key->>'scope';
  v_tenant TEXT := NULLIF(v_key->>'tenantId', '');
  v_idempotency_key TEXT := v_key->>'key';
  v_existing public.financial_idempotency%ROWTYPE;
BEGIN
  IF v_tenant IS NULL THEN
    IF NOT public.gcos_financial_platform_visible() THEN
      RAISE EXCEPTION 'FINANCIAL_PLATFORM_CONTEXT_REQUIRED' USING ERRCODE = '42501';
    END IF;
  ELSE
    PERFORM public.gcos_financial_assert_tenant(v_tenant);
  END IF;

  SELECT * INTO v_existing FROM public.financial_idempotency
   WHERE scope = v_scope
     AND COALESCE(tenant_id::text, '') = COALESCE(v_tenant, '')
     AND idempotency_key = v_idempotency_key;
  IF FOUND THEN
    IF v_existing.request_hash IS DISTINCT FROM (p_payload->>'requestHash')::CHARACTER(64) THEN
      RAISE EXCEPTION 'FINANCIAL_IDEMPOTENCY_DIGEST_CONFLICT' USING ERRCODE = '23505';
    END IF;
    RETURN;
  END IF;

  INSERT INTO public.financial_idempotency (
    id, scope, tenant_id, idempotency_key, request_hash,
    first_event_id, first_journal_id, outcome
  ) VALUES (
    substr(md5('financial-idempotency:' || v_scope || ':' || COALESCE(v_tenant, '') || ':' || v_idempotency_key), 1, 26),
    v_scope, v_tenant::CHARACTER(26), v_idempotency_key,
    (p_payload->>'requestHash')::CHARACTER(64),
    (p_payload->>'firstEventId')::CHARACTER(26), NULL, p_payload->>'outcome'
  );
END
$$;


--
-- Name: gcos_financial_immutable_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_financial_immutable_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
BEGIN
  RAISE EXCEPTION 'FINANCIAL_ROW_IMMUTABLE'
    USING ERRCODE = 'check_violation',
          DETAIL = format('table=%s op=%s', TG_TABLE_NAME, TG_OP);
END
$$;


--
-- Name: gcos_financial_observation_list_by_tenant(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_financial_observation_list_by_tenant(p_tenant_id text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  PERFORM set_config('app.tenant_id', p_tenant_id, true);
  RETURN COALESCE((
    SELECT jsonb_agg(to_jsonb(o) ORDER BY o.observed_at DESC, o.observation_id)
      FROM public.financial_observation o
     WHERE o.owner_scope = 'TENANT'
       AND o.tenant_id = p_tenant_id::CHARACTER(26)
  ), '[]'::jsonb);
END
$$;


--
-- Name: gcos_financial_open_reconciliation(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_financial_open_reconciliation(p_payload jsonb) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_tenant TEXT := NULLIF(p_payload->>'tenantId', '');
  v_owner TEXT := COALESCE(p_payload->>'ownerScope', CASE WHEN v_tenant IS NULL THEN 'PLATFORM' ELSE 'TENANT' END);
  v_case_id TEXT := p_payload->>'caseId';
BEGIN
  PERFORM public.gcos_financial_assert_owner_scope(v_owner, v_tenant);
  IF v_case_id IS NULL OR length(v_case_id) <> 26 THEN
    RAISE EXCEPTION 'FINANCIAL_RECONCILIATION_ID_INVALID' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_payload->'evidenceRefs') = 0 THEN
    RAISE EXCEPTION 'RECONCILIATION_EVIDENCE_MISSING' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.reconciliation_case (
    case_id, owner_scope, tenant_id, source_event_id, settlement_batch_id,
    expected_minor, actual_minor, difference_minor, currency, reason_code,
    status, evidence_refs
  ) VALUES (
    v_case_id::CHARACTER(26), v_owner, v_tenant::CHARACTER(26),
    NULLIF(p_payload->>'sourceEventId', '')::CHARACTER(26),
    NULLIF(p_payload->>'settlementBatchId', '')::CHARACTER(26),
    (p_payload->>'expectedMinor')::BIGINT, (p_payload->>'actualMinor')::BIGINT,
    (p_payload->>'differenceMinor')::BIGINT,
    (p_payload->>'currency')::CHARACTER(3), p_payload->>'reasonCode',
    'OPEN', COALESCE(p_payload->'evidenceRefs', '[]'::jsonb)
  );
  RETURN v_case_id;
END
$$;


--
-- Name: gcos_financial_platform_list_events(text, character, integer, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_financial_platform_list_events(p_token_hash text, p_tenant_id character DEFAULT NULL::bpchar, p_limit integer DEFAULT 100, p_after text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_cap INT;
  v     JSONB;
BEGIN
  PERFORM public.gcos_platform_require(p_token_hash, 'platform:ledger:read');
  v_cap := LEAST(GREATEST(coalesce(p_limit, 100), 1), 500);

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'eventId', e.event_id::text,
      'tenantId', e.tenant_id::text,
      'ownerScope', e.owner_scope,
      'eventType', e.event_type,
      'sourceDomain', e.source_domain,
      'externalReference', e.external_reference,
      'digest', e.first_digest::text,
      'amountMinor', e.amount_minor::text,
      'currency', e.currency::text,
      'recordedState', e.recorded_state,
      'policyVersion', e.policy_version,
      'effectiveAt', e.effective_at::text
    ) ORDER BY e.event_id), '[]'::jsonb)
    INTO v
    FROM (
      SELECT * FROM public.financial_event fe
       WHERE (p_tenant_id IS NULL OR fe.tenant_id = p_tenant_id)
         AND (p_after IS NULL OR fe.event_id::text > p_after)
       ORDER BY fe.event_id
       LIMIT v_cap
    ) e;
  RETURN v;
END
$$;


--
-- Name: FUNCTION gcos_financial_platform_list_events(p_token_hash text, p_tenant_id character, p_limit integer, p_after text); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.gcos_financial_platform_list_events(p_token_hash text, p_tenant_id character, p_limit integer, p_after text) IS 'Token-hash gated ledger event list. Fixed projection; no journal_line detail.';


--
-- Name: gcos_financial_platform_list_journals(text, character, integer, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_financial_platform_list_journals(p_token_hash text, p_tenant_id character DEFAULT NULL::bpchar, p_limit integer DEFAULT 100, p_after text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_cap INT;
  v     JSONB;
BEGIN
  PERFORM public.gcos_platform_require(p_token_hash, 'platform:ledger:read');
  v_cap := LEAST(GREATEST(coalesce(p_limit, 100), 1), 500);

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'journalId', j.journal_id::text,
      'tenantId', j.tenant_id::text,
      'ownerScope', j.owner_scope,
      'journalType', j.journal_type,
      'currency', j.currency::text,
      'businessDate', j.business_date::text,
      'postedAt', j.posted_at::text,
      'sourceEventId', j.source_event_id::text,
      'reversalOfJournalId', j.reversal_of_journal_id::text,
      'journalDigest', j.journal_digest::text
    ) ORDER BY j.journal_id), '[]'::jsonb)
    INTO v
    FROM (
      SELECT * FROM public.journal jr
       WHERE (p_tenant_id IS NULL OR jr.tenant_id = p_tenant_id)
         AND (p_after IS NULL OR jr.journal_id::text > p_after)
       ORDER BY jr.journal_id
       LIMIT v_cap
    ) j;
  RETURN v;
END
$$;


--
-- Name: gcos_financial_platform_visible(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_financial_platform_visible() RETURNS boolean
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_session TEXT := session_user;
BEGIN
  IF current_setting('app.financial_platform', true) IS DISTINCT FROM '1' THEN
    RETURN FALSE;
  END IF;
  RETURN EXISTS (
    SELECT 1
      FROM pg_catalog.pg_auth_members m
      JOIN pg_catalog.pg_roles r ON r.oid = m.roleid
      JOIN pg_catalog.pg_roles s ON s.oid = m.member
     WHERE r.rolname = 'gcos_financial_platform_reader'
       AND s.rolname = v_session
  );
END
$$;


--
-- Name: FUNCTION gcos_financial_platform_visible(); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.gcos_financial_platform_visible() IS 'Fail-closed platform context: session_user membership plus app.financial_platform=1.';


--
-- Name: gcos_financial_post_journal(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_financial_post_journal(p_payload jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $_$
DECLARE
  v_owner_scope TEXT := COALESCE(p_payload->>'ownerScope', 'TENANT');
  v_tenant TEXT := NULLIF(p_payload->>'tenantId', '');
  v_journal_id TEXT := p_payload->>'journalId';
  v_scope TEXT := p_payload->>'idempotencyScope';
  v_key TEXT := p_payload->>'idempotencyKey';
  v_digest TEXT := p_payload->>'digest';
  v_currency TEXT := p_payload->>'currency';
  v_business_date DATE := (p_payload->>'businessDate')::DATE;
  v_source_event_id TEXT := p_payload->>'sourceEventId';
  v_reversal_of TEXT := NULLIF(p_payload->>'reversalOfJournalId', '');
  v_existing JSONB;
  v_line JSONB;
  v_amount BIGINT;
  v_account_id TEXT;
  v_debit BIGINT := 0;
  v_credit BIGINT := 0;
  v_line_count INT := 0;
  v_line_numbers INT := 0;
BEGIN
  PERFORM public.gcos_financial_assert_owner_scope(v_owner_scope, v_tenant);
  IF v_journal_id IS NULL OR length(v_journal_id) <> 26 THEN
    RAISE EXCEPTION 'FINANCIAL_JOURNAL_ID_INVALID' USING ERRCODE = '22023';
  END IF;
  IF v_digest !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'FINANCIAL_JOURNAL_DIGEST_INVALID' USING ERRCODE = '22023';
  END IF;
  IF v_currency !~ '^[A-Z]{3}$' THEN
    RAISE EXCEPTION 'FINANCIAL_JOURNAL_CURRENCY_INVALID' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.financial_event WHERE event_id = v_source_event_id) THEN
    RAISE EXCEPTION 'FINANCIAL_JOURNAL_SOURCE_EVENT_MISSING' USING ERRCODE = '22023';
  END IF;
  IF v_reversal_of IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.journal WHERE journal_id = v_reversal_of) THEN
    RAISE EXCEPTION 'FINANCIAL_JOURNAL_REVERSAL_TARGET_MISSING' USING ERRCODE = '22023';
  END IF;

  v_existing := public.gcos_financial_get_journal(v_tenant, v_scope, v_key);
  IF v_existing IS NOT NULL THEN
    IF v_existing->>'digest' IS DISTINCT FROM v_digest THEN
      RAISE EXCEPTION 'FINANCIAL_JOURNAL_DIGEST_CONFLICT' USING ERRCODE = '23505';
    END IF;
    RETURN v_existing;
  END IF;

  SELECT count(*), count(DISTINCT t.line->>'lineNo')
    INTO v_line_count, v_line_numbers
    FROM jsonb_array_elements(p_payload->'lines') AS t(line);
  IF v_line_count < 2 OR v_line_count <> v_line_numbers THEN
    RAISE EXCEPTION 'FINANCIAL_JOURNAL_LINES_INVALID' USING ERRCODE = '22023';
  END IF;

  FOR v_line IN SELECT t.line FROM jsonb_array_elements(p_payload->'lines') AS t(line) LOOP
    IF v_line->>'currency' IS DISTINCT FROM v_currency THEN
      RAISE EXCEPTION 'FINANCIAL_JOURNAL_CURRENCY_MISMATCH' USING ERRCODE = '22023';
    END IF;
    IF (v_line->>'lineNo')::INT <= 0 THEN
      RAISE EXCEPTION 'FINANCIAL_JOURNAL_LINE_NO_INVALID' USING ERRCODE = '22023';
    END IF;
    v_amount := (v_line->>'amountMinor')::BIGINT;
    IF v_amount <= 0 OR v_amount > 9007199254740991 THEN
      RAISE EXCEPTION 'FINANCIAL_JOURNAL_LINE_AMOUNT_INVALID' USING ERRCODE = '22023';
    END IF;
    IF v_line->>'direction' = 'DEBIT' THEN
      v_debit := v_debit + v_amount;
    ELSIF v_line->>'direction' = 'CREDIT' THEN
      v_credit := v_credit + v_amount;
    ELSE
      RAISE EXCEPTION 'FINANCIAL_JOURNAL_DIRECTION_INVALID' USING ERRCODE = '22023';
    END IF;

    SELECT a.account_id::text INTO v_account_id
      FROM public.financial_account a
     WHERE a.code = v_line->>'accountCode'
       AND a.status = 'ENABLED'
       AND a.posting_enabled = TRUE;
    IF v_account_id IS NULL THEN
      RAISE EXCEPTION 'FINANCIAL_ACCOUNT_NOT_POSTABLE' USING ERRCODE = '22023';
    END IF;
  END LOOP;

  IF v_debit <> v_credit THEN
    RAISE EXCEPTION 'FINANCIAL_JOURNAL_NOT_BALANCED' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.journal (
    journal_id, owner_scope, tenant_id, journal_type, currency,
    business_date, source_event_id, reversal_of_journal_id,
    idempotency_scope, idempotency_key, journal_digest
  ) VALUES (
    v_journal_id::CHARACTER(26), v_owner_scope, v_tenant::CHARACTER(26),
    p_payload->>'journalType', v_currency::CHARACTER(3), v_business_date,
    v_source_event_id::CHARACTER(26), v_reversal_of::CHARACTER(26),
    v_scope, v_key, v_digest::CHARACTER(64)
  );

  INSERT INTO public.journal_line (
    line_id, journal_id, owner_scope, tenant_id, line_no, account_id,
    direction, amount_minor, currency, fee_type, tax_code, memo, source_reference
  )
  SELECT substr(md5('financial-journal-line:' || v_journal_id || ':' || (t.line->>'lineNo')), 1, 26),
         v_journal_id::CHARACTER(26), v_owner_scope, v_tenant::CHARACTER(26),
         (t.line->>'lineNo')::INT,
         substr(md5('gcos-financial-account:' || (t.line->>'accountCode')), 1, 26)::CHARACTER(26),
         t.line->>'direction', (t.line->>'amountMinor')::BIGINT,
         (t.line->>'currency')::CHARACTER(3), t.line->>'feeType',
         t.line->>'taxCode', t.line->>'memo', t.line->>'sourceReference'
    FROM jsonb_array_elements(p_payload->'lines') AS t(line);

  RETURN public.gcos_financial_get_journal(v_tenant, v_scope, v_key);
END
$_$;


--
-- Name: gcos_financial_record_event(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_financial_record_event(p_payload jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $_$
DECLARE
  v_owner_scope TEXT := COALESCE(p_payload->>'ownerScope', 'TENANT');
  v_tenant TEXT := NULLIF(p_payload->>'tenantId', '');
  v_event_id TEXT := p_payload->>'eventId';
  v_digest TEXT := p_payload->>'digest';
  v_amount BIGINT;
  v_existing public.financial_event%ROWTYPE;
  v_row public.financial_event%ROWTYPE;
BEGIN
  PERFORM public.gcos_financial_assert_owner_scope(v_owner_scope, v_tenant);
  IF v_event_id IS NULL OR length(v_event_id) <> 26 THEN
    RAISE EXCEPTION 'FINANCIAL_EVENT_ID_INVALID' USING ERRCODE = '22023';
  END IF;
  IF v_digest !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'FINANCIAL_EVENT_DIGEST_INVALID' USING ERRCODE = '22023';
  END IF;
  IF p_payload->>'payloadSha256' !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'FINANCIAL_EVENT_PAYLOAD_SHA_INVALID' USING ERRCODE = '22023';
  END IF;
  v_amount := (p_payload->>'amountMinor')::BIGINT;
  IF v_amount < 0 OR v_amount > 9007199254740991 THEN
    RAISE EXCEPTION 'FINANCIAL_EVENT_AMOUNT_INVALID' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_existing
    FROM public.financial_event
   WHERE idempotency_scope = p_payload->>'idempotencyScope'
     AND COALESCE(tenant_id::text, '') = COALESCE(v_tenant, '')
     AND idempotency_key = p_payload->>'idempotencyKey';
  IF FOUND THEN
    IF v_existing.first_digest IS DISTINCT FROM v_digest::CHARACTER(64) THEN
      RAISE EXCEPTION 'FINANCIAL_EVENT_DIGEST_CONFLICT' USING ERRCODE = '23505';
    END IF;
    RETURN public.gcos_financial_get_event(
      v_tenant, p_payload->>'idempotencyScope', p_payload->>'idempotencyKey');
  END IF;

  INSERT INTO public.financial_event (
    event_id, owner_scope, tenant_id, event_type, source_domain,
    external_reference, idempotency_scope, idempotency_key, request_hash,
    first_digest, amount_minor, currency, effective_at, policy_version,
    payload_sha256, recorded_state
  ) VALUES (
    v_event_id::CHARACTER(26), v_owner_scope, v_tenant::CHARACTER(26),
    p_payload->>'eventType', p_payload->>'sourceDomain',
    p_payload->>'externalReference', p_payload->>'idempotencyScope',
    p_payload->>'idempotencyKey', v_digest::CHARACTER(64), v_digest::CHARACTER(64),
    v_amount, (p_payload->>'currency')::CHARACTER(3),
    (p_payload->>'effectiveAt')::TIMESTAMPTZ,
    (p_payload->>'policyVersion')::INT,
    (p_payload->>'payloadSha256')::CHARACTER(64), 'OBSERVED'
  ) RETURNING * INTO v_row;

  INSERT INTO public.financial_event_state_transition (
    transition_id, event_id, owner_scope, tenant_id, state, reason_code, evidence_ref
  ) VALUES (
    substr(md5('financial-event-observed:' || v_event_id), 1, 26),
    v_row.event_id, v_row.owner_scope, v_row.tenant_id, 'OBSERVED',
    'INITIAL_RECORD', NULL
  );

  RETURN public.gcos_financial_get_event(
    v_tenant, p_payload->>'idempotencyScope', p_payload->>'idempotencyKey');
END
$_$;


--
-- Name: gcos_financial_record_observation(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_financial_record_observation(p_payload jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_tenant TEXT := NULLIF(p_payload->>'tenantId', '');
BEGIN
  PERFORM public.gcos_financial_assert_owner_scope('TENANT', v_tenant);
  IF p_payload->>'accountCode' NOT LIKE '9%' THEN
    RAISE EXCEPTION 'FINANCIAL_OBSERVATION_ACCOUNT_INVALID' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.financial_account a
     WHERE a.code = p_payload->>'accountCode'
       AND a.account_type = 'MEMO_OBSERVATION'
       AND a.status = 'ENABLED'
       AND a.posting_enabled = FALSE
  ) THEN
    RAISE EXCEPTION 'FINANCIAL_OBSERVATION_ACCOUNT_UNKNOWN' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.financial_event e WHERE e.event_id = p_payload->>'sourceEventId'
  ) THEN
    RAISE EXCEPTION 'FINANCIAL_OBSERVATION_EVENT_MISSING' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.financial_observation (
    observation_id, owner_scope, tenant_id, account_code, source_event_id,
    amount_minor, currency, provider_reference, payload_sha256
  ) VALUES (
    substr(md5('financial-observation:' || (p_payload->>'sourceEventId') || ':' ||
              (p_payload->>'accountCode') || ':' || (p_payload->>'payloadSha256')), 1, 26),
    'TENANT', v_tenant::CHARACTER(26), p_payload->>'accountCode',
    (p_payload->>'sourceEventId')::CHARACTER(26),
    (p_payload->>'amountMinor')::BIGINT, (p_payload->>'currency')::CHARACTER(3),
    p_payload->>'providerReference', (p_payload->>'payloadSha256')::CHARACTER(64)
  )
  ON CONFLICT (observation_id) DO NOTHING;
END
$$;


--
-- Name: gcos_financial_resolve_reversal_accounts(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_financial_resolve_reversal_accounts(p_payload jsonb) RETURNS TABLE(debit text, credit text)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_journal_id TEXT := p_payload->>'originalJournalId';
  j public.journal%ROWTYPE;
  v_delta BIGINT := (p_payload->>'delta')::BIGINT;
  v_ar BIGINT := (p_payload->>'arOutstandingMinor')::BIGINT;
  v_source TEXT := p_payload->>'providerFundSource';
  v_credit TEXT;
BEGIN
  SELECT * INTO j FROM public.journal WHERE journal_id = v_journal_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'FINANCIAL_REVERSAL_JOURNAL_MISSING' USING ERRCODE = '22023';
  END IF;
  PERFORM public.gcos_financial_assert_owner_scope(j.owner_scope, j.tenant_id::text);

  IF p_payload->>'providerRefundConfirmed' IS DISTINCT FROM 'true' OR v_delta <= 0 THEN
    RETURN QUERY SELECT 'NO_JOURNAL'::TEXT, 'NO_JOURNAL'::TEXT;
    RETURN;
  END IF;
  IF v_source = 'UNKNOWN' THEN
    RAISE EXCEPTION 'PROVIDER_FUND_SOURCE_UNKNOWN' USING ERRCODE = '22023';
  END IF;
  IF v_source = 'MERCHANT_PROCEEDS' THEN
    RAISE EXCEPTION 'GCOS_FEE_FROM_MERCHANT_PROCEEDS_NEEDS_POLICY' USING ERRCODE = '22023';
  END IF;
  IF v_ar < 0 THEN
    RAISE EXCEPTION 'AR_OUTSTANDING_UNKNOWN' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.financial_account a
     WHERE a.code = p_payload->>'contraRevenueCode'
       AND a.status = 'ENABLED' AND a.posting_enabled = TRUE
  ) THEN
    RAISE EXCEPTION 'FINANCIAL_ACCOUNT_NOT_POSTABLE' USING ERRCODE = '22023';
  END IF;

  IF v_ar >= v_delta THEN
    v_credit := p_payload->>'originalArCode';
  ELSIF v_source = 'GCOS_SETTLEMENT_RECEIVABLE' THEN
    v_credit := COALESCE(NULLIF(p_payload->>'settlementReceivableCode', ''), '1300-GCOS-CASH-CLEARING');
  ELSE
    v_credit := '1300-GCOS-CASH-CLEARING';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.financial_account a
     WHERE a.code = v_credit
       AND a.status = 'ENABLED' AND a.posting_enabled = TRUE
  ) THEN
    RAISE EXCEPTION 'FINANCIAL_ACCOUNT_NOT_POSTABLE' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY SELECT p_payload->>'contraRevenueCode', v_credit;
END
$$;


--
-- Name: gcos_financial_transition_event(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_financial_transition_event(p_payload jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_event public.financial_event%ROWTYPE;
  v_transition_id TEXT := p_payload->>'transitionId';
BEGIN
  SELECT * INTO v_event FROM public.financial_event
   WHERE event_id = p_payload->>'eventId';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'FINANCIAL_EVENT_NOT_FOUND' USING ERRCODE = '22023';
  END IF;
  PERFORM public.gcos_financial_assert_owner_scope(
    v_event.owner_scope, v_event.tenant_id::text);
  IF v_transition_id IS NULL OR length(v_transition_id) <> 26 THEN
    RAISE EXCEPTION 'FINANCIAL_TRANSITION_ID_INVALID' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.financial_event_state_transition (
    transition_id, event_id, owner_scope, tenant_id, state, reason_code, evidence_ref
  ) VALUES (
    v_transition_id::CHARACTER(26), v_event.event_id, v_event.owner_scope,
    v_event.tenant_id, p_payload->>'state', p_payload->>'reasonCode',
    p_payload->>'evidenceRef'
  )
  ON CONFLICT (event_id, state) DO NOTHING;
END
$$;


--
-- Name: gcos_financial_upsert_reversal_state(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_financial_upsert_reversal_state(p_payload jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_journal_id TEXT := p_payload->>'originalJournalId';
  j public.journal%ROWTYPE;
BEGIN
  SELECT * INTO j FROM public.journal WHERE journal_id = v_journal_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'FINANCIAL_REVERSAL_JOURNAL_MISSING' USING ERRCODE = '22023';
  END IF;
  PERFORM public.gcos_financial_assert_owner_scope(j.owner_scope, j.tenant_id::text);

  INSERT INTO public.financial_reversal_state (
    original_journal_id, currency, fee_type, owner_scope, tenant_id,
    Rcum, rBPrev, rMPrev, provider_evidence_digest, generation,
    rounding_delta_scaled_B, rounding_delta_scaled_M
  ) VALUES (
    v_journal_id::CHARACTER(26), (p_payload->>'currency')::CHARACTER(3),
    p_payload->>'feeType', j.owner_scope, j.tenant_id,
    (p_payload->>'Rcum')::BIGINT, (p_payload->>'rBPrev')::BIGINT,
    (p_payload->>'rMPrev')::BIGINT,
    (p_payload->>'providerEvidenceDigest')::CHARACTER(64),
    (p_payload->>'generation')::INT,
    (p_payload->>'roundingDeltaScaledB')::BIGINT,
    (p_payload->>'roundingDeltaScaledM')::BIGINT
  )
  ON CONFLICT (original_journal_id, currency, fee_type) DO UPDATE
     SET Rcum = EXCLUDED.Rcum,
         rBPrev = EXCLUDED.rBPrev,
         rMPrev = EXCLUDED.rMPrev,
         provider_evidence_digest = EXCLUDED.provider_evidence_digest,
         generation = EXCLUDED.generation,
         rounding_delta_scaled_B = EXCLUDED.rounding_delta_scaled_B,
         rounding_delta_scaled_M = EXCLUDED.rounding_delta_scaled_M,
         updated_at = now()
   WHERE public.financial_reversal_state.generation < EXCLUDED.generation;
END
$$;


--
-- Name: gcos_financial_write_audit(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_financial_write_audit(p_payload jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_tenant TEXT := NULLIF(p_payload->>'tenantId', '');
  v_owner TEXT := COALESCE(p_payload->>'ownerScope', CASE WHEN v_tenant IS NULL THEN 'PLATFORM' ELSE 'TENANT' END);
BEGIN
  PERFORM public.gcos_financial_assert_owner_scope(v_owner, v_tenant);
  INSERT INTO public.financial_audit_log (
    audit_id, owner_scope, tenant_id, actor_id, action, target_table,
    target_id, after_digest, reason_code, policy_version, request_id
  ) VALUES (
    substr(md5('financial-audit:' || coalesce(p_payload->>'auditId', '') || ':' ||
              (p_payload->>'targetTable') || ':' || (p_payload->>'targetId') || ':' ||
              (p_payload->>'afterDigest')), 1, 26),
    v_owner, v_tenant::CHARACTER(26), (p_payload->>'actorId')::CHARACTER(26),
    p_payload->>'action', p_payload->>'targetTable', p_payload->>'targetId',
    (p_payload->>'afterDigest')::CHARACTER(64), p_payload->>'reasonCode',
    (p_payload->>'policyVersion')::INT, p_payload->>'requestId'
  )
  ON CONFLICT (audit_id) DO NOTHING;
END
$$;


--
-- Name: gcos_guest_order_trust_anchor_create(character, text, character, text, character, character, boolean, text, character, character); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_guest_order_trust_anchor_create(p_order_id character, p_order_no text, p_tenant_id character, p_buyer_ref text, p_created_app_user_id character, p_email_digest character, p_email_verified boolean, p_source_channel text, p_quote_id character, p_checkout_attempt_id character) RETURNS character
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $_$
DECLARE
  v_anchor_id CHAR(26);
  v_digest    CHAR(64);
  v_existing  public.guest_order_trust_anchor%ROWTYPE;
BEGIN
  IF p_buyer_ref !~ '^guest_[0-9A-HJKMNP-TV-Z]{26}$' THEN
    RAISE EXCEPTION 'ANCHOR_BUYER_REF_INVALID' USING ERRCODE = '22023';
  END IF;
  IF p_order_no !~ '^GC-[0-9]{8}-[A-Z0-9]{8}$' THEN
    RAISE EXCEPTION 'ANCHOR_ORDER_NO_INVALID' USING ERRCODE = '22023';
  END IF;
  IF p_email_digest !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'ANCHOR_EMAIL_DIGEST_INVALID' USING ERRCODE = '22023';
  END IF;
  IF current_setting('app.tenant_id', true) IS DISTINCT FROM p_tenant_id THEN
    RAISE EXCEPTION 'ANCHOR_TENANT_CONTEXT_MISMATCH' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.customer_order o
     WHERE o.id = p_order_id AND o.order_no = p_order_no AND o.tenant_id = p_tenant_id
  ) THEN
    RAISE EXCEPTION 'ANCHOR_ORDER_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  IF p_created_app_user_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.app_user u WHERE u.id = p_created_app_user_id) THEN
    RAISE EXCEPTION 'ANCHOR_APP_USER_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  IF NOT (
    (p_source_channel = 'QUOTE_CHECKOUT'     AND p_quote_id IS NOT NULL)
    OR
    (p_source_channel = 'PUBLIC_BUYER_ORDER' AND p_quote_id IS NULL)
  ) THEN
    RAISE EXCEPTION 'ANCHOR_SOURCE_INVALID' USING ERRCODE = '22023';
  END IF;

  -- anchor_digest: fixed field order, explicit NULL, canonical JSON text.
  v_digest := encode(digest(
    json_build_array(
      p_order_id, p_order_no, p_tenant_id, p_buyer_ref, p_created_app_user_id,
      p_email_digest, p_email_verified, p_source_channel, p_quote_id,
      p_checkout_attempt_id
    )::text, 'sha256'), 'hex');

  SELECT * INTO v_existing
    FROM public.guest_order_trust_anchor a
   WHERE a.order_id = p_order_id AND a.order_no = p_order_no AND a.tenant_id = p_tenant_id;
  IF FOUND THEN
    IF v_existing.anchor_digest <> v_digest THEN
      RAISE EXCEPTION 'ANCHOR_DIGEST_CONFLICT' USING ERRCODE = '23505';
    END IF;
    RETURN v_existing.id; -- idempotent replay of identical binding
  END IF;

  v_anchor_id := upper(encode(gen_random_bytes(13), 'hex'))::CHAR(26);
  BEGIN
    INSERT INTO public.guest_order_trust_anchor (
      id, order_id, order_no, tenant_id, buyer_ref, created_app_user_id,
      email_digest, email_verified, source_channel, quote_id,
      checkout_attempt_id, anchor_digest, anchor_state)
    VALUES (
      v_anchor_id, p_order_id, p_order_no, p_tenant_id, p_buyer_ref,
      p_created_app_user_id, p_email_digest, p_email_verified, p_source_channel,
      p_quote_id, p_checkout_attempt_id, v_digest, 'ACTIVE');
  EXCEPTION WHEN unique_violation THEN
    -- Concurrent create: re-read and compare digest; never overwrite.
    SELECT * INTO v_existing
      FROM public.guest_order_trust_anchor a
     WHERE a.order_id = p_order_id AND a.order_no = p_order_no AND a.tenant_id = p_tenant_id;
    IF FOUND AND v_existing.anchor_digest = v_digest THEN
      RETURN v_existing.id;
    END IF;
    RAISE EXCEPTION 'ANCHOR_DIGEST_CONFLICT' USING ERRCODE = '23505';
  END;
  RETURN v_anchor_id;
END
$_$;


--
-- Name: gcos_guest_order_trust_anchor_immutable_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_guest_order_trust_anchor_immutable_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'ANCHOR_IMMUTABLE_NO_DELETE' USING ERRCODE = '55000';
  END IF;
  -- UPDATE: only ACTIVE -> REVOKED lifecycle transition.
  IF TG_OP = 'UPDATE' THEN
    IF OLD.anchor_state = 'REVOKED' THEN
      -- Idempotent repeat REVOKE with identical row is allowed.
      IF NEW IS NOT DISTINCT FROM OLD THEN RETURN NEW; END IF;
      RAISE EXCEPTION 'ANCHOR_REVOKED_IMMUTABLE' USING ERRCODE = '55000';
    END IF;
    IF NOT (OLD.anchor_state = 'ACTIVE' AND NEW.anchor_state = 'REVOKED') THEN
      RAISE EXCEPTION 'ANCHOR_STATE_TRANSITION_INVALID' USING ERRCODE = '55000';
    END IF;
    -- All binding fields must be unchanged (NEW IS NOT DISTINCT FROM OLD).
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.order_id IS DISTINCT FROM OLD.order_id
       OR NEW.order_no IS DISTINCT FROM OLD.order_no
       OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
       OR NEW.buyer_ref IS DISTINCT FROM OLD.buyer_ref
       OR NEW.created_app_user_id IS DISTINCT FROM OLD.created_app_user_id
       OR NEW.email_digest IS DISTINCT FROM OLD.email_digest
       OR NEW.email_verified IS DISTINCT FROM OLD.email_verified
       OR NEW.source_channel IS DISTINCT FROM OLD.source_channel
       OR NEW.quote_id IS DISTINCT FROM OLD.quote_id
       OR NEW.checkout_attempt_id IS DISTINCT FROM OLD.checkout_attempt_id
       OR NEW.anchor_digest IS DISTINCT FROM OLD.anchor_digest
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'ANCHOR_BINDING_IMMUTABLE' USING ERRCODE = '55000';
    END IF;
    IF NEW.revoked_at IS NULL OR NEW.revocation_reason IS NULL THEN
      RAISE EXCEPTION 'ANCHOR_REVOCATION_AUDIT_REQUIRED' USING ERRCODE = '55000';
    END IF;
  END IF;
  RETURN NEW;
END
$$;


--
-- Name: gcos_guest_order_trust_anchor_lookup(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_guest_order_trust_anchor_lookup(p_buyer_ref text, p_order_no text) RETURNS TABLE(anchor_id character, order_id character, tenant_id character, email_digest character, anchor_state text)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $_$
BEGIN
  IF p_buyer_ref !~ '^guest_[0-9A-HJKMNP-TV-Z]{26}$'
     OR p_order_no !~ '^GC-[0-9]{8}-[A-Z0-9]{8}$' THEN
    RETURN; -- uniform empty set; no enumeration signal
  END IF;
  RETURN QUERY
    SELECT a.id, a.order_id, a.tenant_id, a.email_digest, a.anchor_state
      FROM public.guest_order_trust_anchor a
     WHERE a.buyer_ref = p_buyer_ref
       AND a.order_no = p_order_no
       AND a.anchor_state = 'ACTIVE';
END
$_$;


--
-- Name: gcos_guest_order_trust_anchor_revoke(text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_guest_order_trust_anchor_revoke(p_buyer_ref text, p_order_no text, p_revocation_reason text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_state TEXT;
BEGIN
  IF p_revocation_reason IS NULL OR length(p_revocation_reason) = 0 THEN
    RAISE EXCEPTION 'ANCHOR_REVOKE_REASON_REQUIRED' USING ERRCODE = '22023';
  END IF;
  SELECT a.anchor_state INTO v_state
    FROM public.guest_order_trust_anchor a
   WHERE a.buyer_ref = p_buyer_ref AND a.order_no = p_order_no;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ANCHOR_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  IF v_state = 'REVOKED' THEN RETURN 'REVOKED'; END IF; -- idempotent
  UPDATE public.guest_order_trust_anchor a
     SET anchor_state = 'REVOKED',
         revocation_reason = p_revocation_reason,
         revoked_at = now(),
         updated_at = now()
   WHERE a.buyer_ref = p_buyer_ref AND a.order_no = p_order_no AND a.anchor_state = 'ACTIVE';
  RETURN 'REVOKED';
END
$$;


--
-- Name: gcos_identity_append_only_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_identity_append_only_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  RAISE EXCEPTION 'IDENTITY_APPEND_ONLY_VIOLATION'
    USING ERRCODE = '42501';
END
$$;


--
-- Name: gcos_identity_platform_review_visible(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_identity_platform_review_visible() RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT current_setting('app.identity_platform_review', true) = '1'
     AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL
$$;


--
-- Name: FUNCTION gcos_identity_platform_review_visible(); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.gcos_identity_platform_review_visible() IS 'Fail-closed platform read gate: both SET LOCAL GUCs must be present in the transaction.';


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: ops_outbox_entry; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ops_outbox_entry (
    id character(26) NOT NULL,
    dedupe_key text NOT NULL,
    scope text NOT NULL,
    principal_id text NOT NULL,
    type text NOT NULL,
    title text NOT NULL,
    body text NOT NULL,
    source_id text,
    status text DEFAULT 'PENDING'::text NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    last_error text,
    lease_owner text,
    lease_until_ms bigint,
    generation integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ops_outbox_entry_attempts_check CHECK ((attempts >= 0)),
    CONSTRAINT ops_outbox_entry_generation_check CHECK ((generation >= 1)),
    CONSTRAINT ops_outbox_entry_scope_check CHECK ((scope = ANY (ARRAY['BUYER'::text, 'MERCHANT'::text, 'PLATFORM'::text]))),
    CONSTRAINT ops_outbox_entry_status_check CHECK ((status = ANY (ARRAY['PENDING'::text, 'SENT'::text, 'DEAD_LETTER'::text])))
);


--
-- Name: TABLE ops_outbox_entry; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.ops_outbox_entry IS 'Internal-only notification outbox. NOOP delivery; persists intents across process restarts. No real external send.';


--
-- Name: gcos_ops_outbox_claim(text, integer, bigint, bigint); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_ops_outbox_claim(p_owner text, p_limit integer, p_now_ms bigint, p_lease_ms bigint) RETURNS SETOF public.ops_outbox_entry
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  IF p_owner IS NULL OR length(p_owner) = 0 OR p_limit < 1 OR p_limit > 500 THEN
    RAISE EXCEPTION 'OPS_OUTBOX_CLAIM_INVALID' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  WITH due AS (
    SELECT id FROM public.ops_outbox_entry
     WHERE status = 'PENDING'
       AND (lease_until_ms IS NULL OR lease_until_ms <= p_now_ms)
     ORDER BY created_at ASC
     FOR UPDATE SKIP LOCKED
     LIMIT p_limit
  )
  UPDATE public.ops_outbox_entry e
     SET lease_owner = p_owner,
         lease_until_ms = p_now_ms + p_lease_ms,
         generation = e.generation + 1,
         updated_at = now()
    FROM due
   WHERE e.id = due.id
  RETURNING e.*;
END
$$;


--
-- Name: FUNCTION gcos_ops_outbox_claim(p_owner text, p_limit integer, p_now_ms bigint, p_lease_ms bigint); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.gcos_ops_outbox_claim(p_owner text, p_limit integer, p_now_ms bigint, p_lease_ms bigint) IS 'Fenced at-least-once claim: SET LOCAL-free, SKIP LOCKED, generation monotonic; delivery remains NOOP.';


--
-- Name: gcos_ops_outbox_mark(character, text, text, integer, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_ops_outbox_mark(p_id character, p_status text, p_error text, p_max_attempts integer, p_owner text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE v_row public.ops_outbox_entry%ROWTYPE;
BEGIN
  IF p_status NOT IN ('PENDING','SENT','DEAD_LETTER') OR p_max_attempts < 1 THEN
    RAISE EXCEPTION 'OPS_OUTBOX_MARK_INVALID' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_row FROM public.ops_outbox_entry WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'OPS_OUTBOX_MARK_NOT_FOUND' USING ERRCODE = '22023';
  END IF;
  -- Fencing: a stale worker (different lease owner) must not overwrite state.
  IF v_row.lease_owner IS DISTINCT FROM p_owner THEN
    RAISE EXCEPTION 'OPS_OUTBOX_MARK_FENCED' USING ERRCODE = '40001';
  END IF;
  UPDATE public.ops_outbox_entry
     SET status = CASE
                    WHEN p_status = 'PENDING' AND v_row.attempts + 1 >= p_max_attempts
                      THEN 'DEAD_LETTER'
                    WHEN p_status = 'PENDING' THEN 'PENDING'
                    ELSE p_status
                  END,
         attempts = CASE WHEN p_status = 'PENDING' THEN v_row.attempts + 1 ELSE v_row.attempts END,
         last_error = p_error,
         lease_owner = NULL,
         lease_until_ms = NULL,
         updated_at = now()
   WHERE id = p_id;
END
$$;


--
-- Name: FUNCTION gcos_ops_outbox_mark(p_id character, p_status text, p_error text, p_max_attempts integer, p_owner text); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.gcos_ops_outbox_mark(p_id character, p_status text, p_error text, p_max_attempts integer, p_owner text) IS 'Mark claimed entry: status/attempts/lease only; intent body immutable; generation-fenced by lease owner.';


--
-- Name: gcos_order_binding_get_v1(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_order_binding_get_v1(p_tenant_id text, p_order_id text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_binding JSONB;
BEGIN
  PERFORM public.gcos_refund_assert_tenant(p_tenant_id);
  PERFORM public.gcos_refund_assert_ulid(p_order_id, 'orderId');

  SELECT to_jsonb(b) INTO v_binding
    FROM public.order_settlement_evidence_binding b
   WHERE b.tenant_id = p_tenant_id::CHARACTER(26)
     AND b.order_id = p_order_id::CHARACTER(26);
  RETURN v_binding;
END
$$;


--
-- Name: gcos_order_binding_insert_v1(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_order_binding_insert_v1(p_payload jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $_$
DECLARE
  v_tenant          TEXT := p_payload->>'tenantId';
  v_order_id        TEXT := p_payload->>'orderId';
  v_item_id         TEXT := p_payload->>'orderItemId';
  v_quote_id        TEXT := p_payload->>'quoteId';
  v_attempt_id      TEXT := p_payload->>'checkoutAttemptId';
  v_payment_event_id TEXT := p_payload->>'paymentEventId';
  v_external_ref    TEXT := p_payload->>'paymentEventRef';
  v_fin_event_id    TEXT := p_payload->>'financialEventId';
  v_canonical       JSON;
  v_expected_sha    TEXT;
  v_payment_digest  TEXT;
  v_fin_record      RECORD;
  v_existing        RECORD;
  v_binding_id      TEXT := p_payload->>'bindingId';
BEGIN
  PERFORM public.gcos_refund_assert_tenant(v_tenant);
  PERFORM public.gcos_refund_assert_ulid(v_order_id, 'orderId');
  PERFORM public.gcos_refund_assert_ulid(v_item_id, 'orderItemId');
  PERFORM public.gcos_refund_assert_ulid(v_quote_id, 'quoteId');
  PERFORM public.gcos_refund_assert_ulid(v_attempt_id, 'checkoutAttemptId');
  PERFORM public.gcos_refund_assert_ulid(v_payment_event_id, 'paymentEventId');
  PERFORM public.gcos_refund_assert_ulid(v_fin_event_id, 'financialEventId');
  PERFORM public.gcos_refund_assert_ulid(v_binding_id, 'bindingId');

  IF p_payload->>'factMode' IS DISTINCT FROM 'MOCK_ONLY'
     OR p_payload->>'journalId' IS NOT NULL THEN
    RAISE EXCEPTION 'ORDER_BINDING_FACT_MODE_INVALID' USING ERRCODE = '22023';
  END IF;
  IF p_payload->>'amountMinor' IS NULL OR (p_payload->>'amountMinor')::BIGINT <= 0 THEN
    RAISE EXCEPTION 'ORDER_BINDING_AMOUNT_INVALID' USING ERRCODE = '22023';
  END IF;
  IF p_payload->>'currency' !~ '^[A-Z]{3}$' THEN
    RAISE EXCEPTION 'ORDER_BINDING_CURRENCY_INVALID' USING ERRCODE = '22023';
  END IF;

  -- Order, item and quote must be the same tenant/order and quote must be consumed.
  IF NOT EXISTS (
    SELECT 1 FROM public.customer_order o
     WHERE o.id = v_order_id::CHARACTER(26)
       AND o.tenant_id = v_tenant::CHARACTER(26)
       AND o.order_no = p_payload->>'orderNo'
       AND o.status = 'paid'
  ) THEN
    RAISE EXCEPTION 'ORDER_BINDING_ORDER_MISMATCH' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.order_item i
     WHERE i.id = v_item_id::CHARACTER(26)
       AND i.tenant_id = v_tenant::CHARACTER(26)
       AND i.order_id = v_order_id::CHARACTER(26)
  ) THEN
    RAISE EXCEPTION 'ORDER_BINDING_ITEM_MISMATCH' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.quote q
     WHERE q.id = v_quote_id::CHARACTER(26)
       AND q.tenant_id = v_tenant::CHARACTER(26)
       AND q.status = 'consumed'
       AND q.consumed_order_id = v_order_id::CHARACTER(26)
       AND q.request_hash = p_payload->>'quoteHash'
       AND q.buyer_payable_total_minor::TEXT = p_payload->>'amountMinor'
       AND q.transaction_currency = p_payload->>'currency'
  ) THEN
    RAISE EXCEPTION 'ORDER_BINDING_QUOTE_MISMATCH' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.checkout_attempt a
     WHERE a.id = v_attempt_id::CHARACTER(26)
       AND a.tenant_id = v_tenant::CHARACTER(26)
       AND a.status = 'succeeded'
       AND a.order_id = v_order_id::CHARACTER(26)
       AND a.order_no = p_payload->>'orderNo'
       AND a.quote_id = v_quote_id::CHARACTER(26)
  ) THEN
    RAISE EXCEPTION 'ORDER_BINDING_CHECKOUT_MISMATCH' USING ERRCODE = '22023';
  END IF;

  -- Payment event must be the first immutable inbox record for this attempt.
  SELECT i.first_digest INTO v_payment_digest
    FROM public.provider_event_inbox i
   WHERE i.tenant_id = v_tenant::CHARACTER(26)
     AND i.payment_intent_id = v_attempt_id::CHARACTER(26)
     AND i.external_event_id = v_external_ref;
  IF v_payment_digest IS NULL OR v_payment_digest <> p_payload->>'paymentEventDigest' THEN
    RAISE EXCEPTION 'ORDER_BINDING_PAYMENT_EVENT_MISMATCH' USING ERRCODE = '22023';
  END IF;

  -- FinancialEvent must exist, be observed, and agree with amount/currency/digest.
  SELECT e.first_digest, e.amount_minor, e.currency, e.recorded_state
    INTO v_fin_record
    FROM public.financial_event e
   WHERE e.event_id = v_fin_event_id::CHARACTER(26)
     AND e.tenant_id = v_tenant::CHARACTER(26);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ORDER_BINDING_FINANCIAL_EVENT_MISSING' USING ERRCODE = '22023';
  END IF;
  IF v_fin_record.first_digest <> p_payload->>'financialEventDigest'
     OR v_fin_record.amount_minor::TEXT <> p_payload->>'amountMinor'
     OR v_fin_record.currency <> p_payload->>'currency'
     OR v_fin_record.recorded_state <> 'OBSERVED' THEN
    RAISE EXCEPTION 'ORDER_BINDING_FINANCIAL_EVENT_MISMATCH' USING ERRCODE = '22023';
  END IF;

  -- Canonical digest. Keys and value types must match the TypeScript builder.
  -- json_build_object preserves argument order; the TypeScript builder uses
  -- the identical key order. Do not replace with jsonb_build_object.
  v_canonical := json_build_object(
    'factMode', p_payload->>'factMode',
    'tenantId', p_payload->>'tenantId',
    'orderId', p_payload->>'orderId',
    'orderItemId', p_payload->>'orderItemId',
    'quoteId', p_payload->>'quoteId',
    'quoteHash', p_payload->>'quoteHash',
    'checkoutAttemptId', p_payload->>'checkoutAttemptId',
    'paymentEventId', p_payload->>'paymentEventId',
    'paymentEventRef', p_payload->>'paymentEventRef',
    'financialEventId', p_payload->>'financialEventId',
    'journalId', p_payload->'journalId',
    'amountMinor', p_payload->>'amountMinor',
    'currency', p_payload->>'currency',
    'policyVersion', p_payload->>'policyVersion'
  );
  v_expected_sha := encode(digest(convert_to(v_canonical::text, 'UTF8'), 'sha256'), 'hex');
  IF v_expected_sha <> p_payload->>'evidenceSha256' THEN
    RAISE EXCEPTION 'ORDER_BINDING_DIGEST_MISMATCH' USING ERRCODE = '22023';
  END IF;

  SELECT b.binding_id, b.evidence_sha256 INTO v_existing
    FROM public.order_settlement_evidence_binding b
   WHERE b.tenant_id = v_tenant::CHARACTER(26)
     AND b.order_id = v_order_id::CHARACTER(26);
  IF FOUND THEN
    IF v_existing.evidence_sha256 <> v_expected_sha THEN
      RAISE EXCEPTION 'ORDER_BINDING_DIGEST_CONFLICT' USING ERRCODE = '22023';
    END IF;
    RETURN jsonb_build_object(
      'bindingId', v_existing.binding_id,
      'evidenceSha256', v_existing.evidence_sha256,
      'duplicate', TRUE
    );
  END IF;

  INSERT INTO public.order_settlement_evidence_binding (
    binding_id, tenant_id, order_id, order_item_id, order_no, quote_id, quote_hash,
    checkout_attempt_id, payment_event_id, payment_event_ref, payment_event_digest,
    financial_event_id, financial_event_digest, journal_id, fact_mode,
    evidence_sha256, policy_version, amount_minor, currency, status, created_at
  ) VALUES (
    v_binding_id::CHARACTER(26), v_tenant::CHARACTER(26), v_order_id::CHARACTER(26),
    v_item_id::CHARACTER(26), p_payload->>'orderNo', v_quote_id::CHARACTER(26),
    p_payload->>'quoteHash', v_attempt_id::CHARACTER(26), v_payment_event_id::CHARACTER(26),
    v_external_ref, p_payload->>'paymentEventDigest', v_fin_event_id::CHARACTER(26),
    p_payload->>'financialEventDigest', NULL, 'MOCK_ONLY', v_expected_sha,
    1, (p_payload->>'amountMinor')::BIGINT, p_payload->>'currency', 'ACTIVE', now()
  );

  RETURN jsonb_build_object(
    'bindingId', v_binding_id,
    'evidenceSha256', v_expected_sha,
    'duplicate', FALSE
  );
END
$_$;


--
-- Name: gcos_order_binding_reject_mutation(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_order_binding_reject_mutation() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
BEGIN
  RAISE EXCEPTION 'ORDER_BINDING_IMMUTABLE' USING ERRCODE = '22023';
END
$$;


--
-- Name: gcos_order_binding_verify_v1(text, text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_order_binding_verify_v1(p_token_hash text, p_tenant_id text, p_order_id text, p_evidence_sha256 text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $_$
DECLARE
  v_binding JSONB;
BEGIN
  PERFORM public.gcos_refund_assert_tenant(p_tenant_id);
  PERFORM public.gcos_refund_assert_ulid(p_order_id, 'orderId');
  IF p_evidence_sha256 IS NULL OR p_evidence_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'ORDER_BINDING_VERIFY_DIGEST_INVALID' USING ERRCODE = '22023';
  END IF;

  SELECT to_jsonb(b) INTO v_binding
    FROM public.order_settlement_evidence_binding b
   WHERE b.tenant_id = p_tenant_id::CHARACTER(26)
     AND b.order_id = p_order_id::CHARACTER(26)
     AND b.evidence_sha256 = p_evidence_sha256
     AND b.fact_mode = 'MOCK_ONLY'
     AND b.status = 'ACTIVE';
  IF v_binding IS NULL THEN
    RETURN jsonb_build_object('verified', FALSE, 'reason', 'ORDER_BINDING_NOT_FOUND');
  END IF;
  RETURN jsonb_build_object(
    'verified', TRUE,
    'factMode', 'MOCK_ONLY',
    'journalId', NULL,
    'tokenHash', p_token_hash,
    'bindingId', v_binding->>'binding_id',
    'evidenceSha256', v_binding->>'evidence_sha256'
  );
END
$_$;


--
-- Name: gcos_pay_ei_append_only_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_pay_ei_append_only_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
BEGIN
  RAISE EXCEPTION 'PAY_EI_APPEND_ONLY_VIOLATION'
    USING ERRCODE = '55000',
          DETAIL = format('table=%s op=%s', TG_TABLE_NAME, TG_OP);
END
$$;


--
-- Name: alert_outbox; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.alert_outbox (
    alert_id text NOT NULL,
    tenant_id character(26) NOT NULL,
    dedupe_key text NOT NULL,
    type text NOT NULL,
    external_event_id text NOT NULL,
    payment_intent_id character(26) NOT NULL,
    payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    state text NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    available_at_ms bigint DEFAULT 0 NOT NULL,
    lease_owner text,
    lease_until_ms bigint,
    generation integer DEFAULT 1 NOT NULL,
    last_error text,
    created_at_ms bigint DEFAULT 0 NOT NULL,
    CONSTRAINT alert_outbox_attempts_chk CHECK ((attempts >= 0)),
    CONSTRAINT alert_outbox_generation_chk CHECK ((generation >= 1)),
    CONSTRAINT alert_outbox_state_chk CHECK ((state = ANY (ARRAY['PENDING'::text, 'SENDING'::text, 'SENT'::text, 'DEAD_LETTER'::text]))),
    CONSTRAINT alert_outbox_type_chk CHECK ((type = ANY (ARRAY['EVENT_ID_CONFLICT'::text, 'EVIDENCE_MISMATCH_QUARANTINE'::text, 'UNKNOWN_RECOVERY'::text])))
);

ALTER TABLE ONLY public.alert_outbox FORCE ROW LEVEL SECURITY;


--
-- Name: gcos_pay_ei_claim_alert(text, text, bigint, bigint); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_pay_ei_claim_alert(p_alert_id text, p_worker_id text, p_now_ms bigint, p_lease_ms bigint) RETURNS public.alert_outbox
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_row public.alert_outbox;
BEGIN
  UPDATE public.alert_outbox
     SET state = 'SENDING',
         lease_owner = p_worker_id,
         lease_until_ms = p_now_ms + p_lease_ms,
         generation = generation + 1
   WHERE alert_id = p_alert_id
     AND state NOT IN ('SENT','DEAD_LETTER')
     AND (state = 'PENDING' OR lease_until_ms <= p_now_ms)
  RETURNING * INTO v_row;
  RETURN v_row;
END
$$;


--
-- Name: worker_task; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.worker_task (
    task_id text NOT NULL,
    type text NOT NULL,
    tenant_id character(26) NOT NULL,
    operation_id text NOT NULL,
    external_event_id text NOT NULL,
    payment_intent_id character(26) NOT NULL,
    state text NOT NULL,
    generation integer DEFAULT 1 NOT NULL,
    attempt_id text,
    lease_owner text,
    lease_until_ms bigint,
    attempts integer DEFAULT 0 NOT NULL,
    last_error text,
    created_at_ms bigint NOT NULL,
    CONSTRAINT worker_task_attempts_chk CHECK ((attempts >= 0)),
    CONSTRAINT worker_task_generation_chk CHECK ((generation >= 1)),
    CONSTRAINT worker_task_state_chk CHECK ((state = ANY (ARRAY['PENDING'::text, 'IN_PROGRESS'::text, 'DONE'::text]))),
    CONSTRAINT worker_task_type_chk CHECK ((type = ANY (ARRAY['RECOVER_UNKNOWN'::text, 'FULFILLMENT'::text])))
);

ALTER TABLE ONLY public.worker_task FORCE ROW LEVEL SECURITY;


--
-- Name: gcos_pay_ei_claim_task(text, text, bigint, bigint); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_pay_ei_claim_task(p_task_id text, p_worker_id text, p_now_ms bigint, p_lease_ms bigint) RETURNS public.worker_task
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_row public.worker_task;
BEGIN
  UPDATE public.worker_task
     SET state = 'IN_PROGRESS',
         lease_owner = p_worker_id,
         lease_until_ms = p_now_ms + p_lease_ms,
         attempt_id = p_task_id || '-attempt-' || generation
   WHERE task_id = p_task_id
     AND state <> 'DONE'
     AND (state = 'PENDING' OR lease_until_ms <= p_now_ms)
  RETURNING * INTO v_row;
  RETURN v_row;
END
$$;


--
-- Name: gcos_pay_ei_complete_task(text, text, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_pay_ei_complete_task(p_task_id text, p_worker_id text, p_generation integer) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_count INTEGER;
BEGIN
  UPDATE public.worker_task
     SET state = 'DONE', lease_owner = NULL, lease_until_ms = NULL
   WHERE task_id = p_task_id
     AND state = 'IN_PROGRESS'
     AND lease_owner = p_worker_id
     AND generation = p_generation;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count > 0;
END
$$;


--
-- Name: gcos_pay_ei_fail_task(text, text, integer, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_pay_ei_fail_task(p_task_id text, p_worker_id text, p_generation integer, p_error text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_count INTEGER;
BEGIN
  UPDATE public.worker_task
     SET state = 'PENDING',
         lease_owner = NULL,
         lease_until_ms = NULL,
         attempt_id = NULL,
         attempts = attempts + 1,
         last_error = p_error
   WHERE task_id = p_task_id
     AND state = 'IN_PROGRESS'
     AND lease_owner = p_worker_id
     AND generation = p_generation;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count > 0;
END
$$;


--
-- Name: payment_operation; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payment_operation (
    operation_id text NOT NULL,
    tenant_id character(26) NOT NULL,
    provider text NOT NULL,
    external_event_id text NOT NULL,
    payment_intent_id character(26) NOT NULL,
    l1_key text NOT NULL,
    expected_generation integer DEFAULT 1 NOT NULL,
    active_attempt_id text NOT NULL,
    status text NOT NULL,
    side_effect_status text NOT NULL,
    updated_at_ms bigint NOT NULL,
    CONSTRAINT payment_operation_expected_generation_chk CHECK ((expected_generation >= 1)),
    CONSTRAINT payment_operation_side_effect_chk CHECK ((side_effect_status = ANY (ARRAY['NONE'::text, 'FULFILLED'::text, 'ALREADY_FULFILLED'::text, 'REJECTED'::text, 'DEFERRED'::text]))),
    CONSTRAINT payment_operation_status_chk CHECK ((status = ANY (ARRAY['IN_PROGRESS'::text, 'CONFIRMED_COMMITTED'::text, 'CONFIRMED_ROLLED_BACK'::text, 'UNKNOWN'::text])))
);

ALTER TABLE ONLY public.payment_operation FORCE ROW LEVEL SECURITY;


--
-- Name: gcos_pay_ei_get_operation(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_pay_ei_get_operation(p_operation_id text) RETURNS public.payment_operation
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
  SELECT * FROM public.payment_operation WHERE operation_id = p_operation_id
$$;


--
-- Name: gcos_pay_ei_list_due_alerts(bigint, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_pay_ei_list_due_alerts(p_now_ms bigint, p_limit integer) RETURNS SETOF public.alert_outbox
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
  SELECT * FROM public.alert_outbox
   WHERE (state = 'PENDING' OR (state = 'SENDING' AND lease_until_ms <= p_now_ms))
     AND available_at_ms <= p_now_ms
   ORDER BY available_at_ms ASC
   LIMIT p_limit
$$;


--
-- Name: gcos_pay_ei_list_due_tasks(bigint, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_pay_ei_list_due_tasks(p_now_ms bigint, p_limit integer) RETURNS SETOF public.worker_task
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
  SELECT * FROM public.worker_task
   WHERE state = 'PENDING'
      OR (state = 'IN_PROGRESS' AND lease_until_ms <= p_now_ms)
   ORDER BY created_at_ms ASC
   LIMIT p_limit
$$;


--
-- Name: gcos_pay_ei_list_unknown_operations(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_pay_ei_list_unknown_operations() RETURNS SETOF public.payment_operation
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
  SELECT * FROM public.payment_operation
   WHERE status = 'UNKNOWN'
   ORDER BY updated_at_ms ASC
$$;


--
-- Name: gcos_pay_ei_mark_alert_failed(text, text, integer, text, integer, bigint, bigint); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_pay_ei_mark_alert_failed(p_alert_id text, p_worker_id text, p_generation integer, p_error text, p_max_attempts integer, p_retry_delay_ms bigint, p_now_ms bigint) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_count INTEGER;
BEGIN
  UPDATE public.alert_outbox
     SET attempts = attempts + 1,
         last_error = p_error,
         lease_owner = NULL,
         lease_until_ms = NULL,
         state = CASE
           WHEN attempts + 1 >= p_max_attempts THEN 'DEAD_LETTER'
           ELSE 'PENDING'
         END,
         available_at_ms = CASE
           WHEN attempts + 1 >= p_max_attempts THEN available_at_ms
           ELSE p_now_ms + p_retry_delay_ms
         END
   WHERE alert_id = p_alert_id
     AND lease_owner = p_worker_id
     AND generation = p_generation
     AND state = 'SENDING';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count > 0;
END
$$;


--
-- Name: gcos_pay_ei_mark_alert_sent(text, text, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_pay_ei_mark_alert_sent(p_alert_id text, p_worker_id text, p_generation integer) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_count INTEGER;
BEGIN
  UPDATE public.alert_outbox
     SET state = 'SENT', lease_owner = NULL, lease_until_ms = NULL
   WHERE alert_id = p_alert_id
     AND lease_owner = p_worker_id
     AND generation = p_generation
     AND state = 'SENDING';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count > 0;
END
$$;


--
-- Name: gcos_pay_ei_reap_expired_tasks(bigint); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_pay_ei_reap_expired_tasks(p_now_ms bigint) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_count INTEGER;
BEGIN
  UPDATE public.worker_task
     SET state = 'PENDING',
         lease_owner = NULL,
         lease_until_ms = NULL,
         attempt_id = NULL,
         generation = generation + 1
   WHERE state = 'IN_PROGRESS'
     AND lease_until_ms <= p_now_ms;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END
$$;


--
-- Name: gcos_phase1_append_only_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_phase1_append_only_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  RAISE EXCEPTION 'PHASE1_APPEND_ONLY_VIOLATION' USING ERRCODE = '42501';
END
$$;


--
-- Name: gcos_platform_audit_list(text, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_platform_audit_list(p_token_hash text, p_limit integer DEFAULT 100) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v jsonb;
  n INT := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500);
BEGIN
  PERFORM gcos_platform_require(p_token_hash, 'platform:audit:read');
  SELECT COALESCE(jsonb_agg(x ORDER BY x.created_at DESC), '[]'::jsonb) INTO v FROM (
    SELECT a.id, a.actor_user_id, a.actor_role::text AS actor_role, a.action_type,
           a.target_type, a.target_id, a.reason, a.result, a.created_at
      FROM platform_audit_log a ORDER BY a.created_at DESC LIMIT n
  ) x;
  RETURN v;
END;
$$;


--
-- Name: gcos_platform_create_session(character, character, character, timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_platform_create_session(p_session_id character, p_user_id character, p_token_hash character, p_expires_at timestamp with time zone) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  INSERT INTO platform_session (id, user_id, token_hash, expires_at)
  VALUES (p_session_id, p_user_id, p_token_hash, p_expires_at);
END;
$$;


--
-- Name: gcos_platform_dashboard(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_platform_dashboard(p_token_hash text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v jsonb;
BEGIN
  PERFORM gcos_platform_require(p_token_hash, 'platform:dashboard:read');
  SELECT jsonb_build_object(
    'merchant_total',     (SELECT count(*) FROM tenant WHERE deleted_at IS NULL),
    'merchant_active',    (SELECT count(*) FROM tenant WHERE deleted_at IS NULL AND status = 'active'),
    'merchant_suspended', (SELECT count(*) FROM tenant WHERE deleted_at IS NULL AND status = 'suspended'),
    'store_total',        (SELECT count(*) FROM store WHERE deleted_at IS NULL),
    'product_published',  (SELECT count(*) FROM product WHERE status = 'active'),
    'order_total',        (SELECT count(*) FROM customer_order),
    'order_mock_paid',    (SELECT count(*) FROM customer_order WHERE status = 'paid' AND is_mock_payment),
    'payment_mode',       'MOCK_PAYMENT',
    'payment_notice',     'All transactions are simulated Mock Payments. This is NOT real platform revenue.',
    'recent_merchants', (
      SELECT COALESCE(jsonb_agg(x ORDER BY x.created_at DESC), '[]'::jsonb) FROM (
        SELECT t.id, t.name, t.status, t.created_at
          FROM tenant t WHERE t.deleted_at IS NULL ORDER BY t.created_at DESC LIMIT 5
      ) x),
    'recent_orders', (
      SELECT COALESCE(jsonb_agg(x ORDER BY x.created_at DESC), '[]'::jsonb) FROM (
        SELECT o.order_no, o.status, o.product_name_snapshot, o.amount_minor,
               o.pricing_currency, o.created_at
          FROM customer_order o ORDER BY o.created_at DESC LIMIT 5
      ) x)
  ) INTO v;
  RETURN v;
END;
$$;


--
-- Name: gcos_platform_merchant_detail(text, character); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_platform_merchant_detail(p_token_hash text, p_tenant_id character) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v jsonb;
BEGIN
  PERFORM gcos_platform_require(p_token_hash, 'platform:merchant:read');
  SELECT jsonb_build_object(
    'merchant', (
      SELECT jsonb_build_object('id', t.id, 'name', t.name, 'status', t.status,
                                'created_at', t.created_at,
                                'display_name', mp.display_name,
                                'contact_email', mp.contact_email)
        FROM tenant t LEFT JOIN merchant_profile mp ON mp.tenant_id = t.id
       WHERE t.id = p_tenant_id AND t.deleted_at IS NULL),
    'users', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('user_id', m.user_id, 'role', m.role::text,
                                                   'email', u.email)), '[]'::jsonb)
        FROM membership m JOIN app_user u ON u.id = m.user_id
       WHERE m.tenant_id = p_tenant_id),
    'stores', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'slug', s.slug,
                                                   'is_public', s.is_public, 'status',
                                                   CASE WHEN s.deleted_at IS NULL THEN 'active' ELSE 'deleted' END)), '[]'::jsonb)
        FROM store s WHERE s.tenant_id = p_tenant_id),
    'products', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'status', p.status,
                                                   'amount_minor', p.amount_minor,
                                                   'pricing_currency', p.pricing_currency)), '[]'::jsonb)
        FROM product p WHERE p.tenant_id = p_tenant_id),
    'orders', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('order_no', o.order_no, 'status', o.status,
                                                   'buyer_email', o.buyer_email,
                                                   'amount_minor', o.amount_minor,
                                                   'pricing_currency', o.pricing_currency,
                                                   'is_mock_payment', o.is_mock_payment,
                                                   'created_at', o.created_at)), '[]'::jsonb)
        FROM customer_order o WHERE o.tenant_id = p_tenant_id)
  ) INTO v;
  RETURN v;
END;
$$;


--
-- Name: gcos_platform_merchant_review_decide(text, character, text, text, character); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_platform_merchant_review_decide(p_token_hash text, p_tenant_id character, p_decision text, p_reason_code text, p_reviewer_user_id character) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_actor CHAR(26);
  v_cur   public.merchant_review_state;
  v_next  public.merchant_review_state;
BEGIN
  v_actor := public.gcos_platform_require(p_token_hash, 'platform:merchant:suspend');

  IF p_tenant_id IS NULL OR length(p_tenant_id::text) <> 26 THEN
    RAISE EXCEPTION 'COMMERCIAL_V1_REVIEW_TENANT_INVALID' USING ERRCODE = '42501';
  END IF;
  IF p_reviewer_user_id IS NOT NULL AND p_reviewer_user_id <> v_actor THEN
    RAISE EXCEPTION 'COMMERCIAL_V1_REVIEW_ACTOR_MISMATCH' USING ERRCODE = '42501';
  END IF;
  IF p_decision IS NULL OR upper(p_decision) NOT IN
       ('PENDING','APPROVED','REJECTED','NEEDS_INFO') THEN
    RAISE EXCEPTION 'COMMERCIAL_V1_REVIEW_DECISION_INVALID' USING ERRCODE = '22023';
  END IF;
  v_next := upper(p_decision)::public.merchant_review_state;

  SELECT state INTO v_cur FROM public.merchant_review WHERE tenant_id = p_tenant_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'COMMERCIAL_V1_REVIEW_TENANT_UNKNOWN' USING ERRCODE = '42501';
  END IF;

  -- State transition whitelist. Terminal states (APPROVED/REJECTED) are immutable.
  IF v_cur = 'NOT_SUBMITTED' AND v_next = 'PENDING' THEN
    NULL;
  ELSIF v_cur = 'PENDING' AND v_next IN ('APPROVED','REJECTED','NEEDS_INFO') THEN
    NULL;
  ELSIF v_cur = 'NEEDS_INFO' AND v_next = 'PENDING' THEN
    NULL;
  ELSE
    RAISE EXCEPTION 'COMMERCIAL_V1_REVIEW_TRANSITION_INVALID: %->%', v_cur, v_next
      USING ERRCODE = '40001';
  END IF;

  UPDATE public.merchant_review
     SET state = v_next,
         reason_code = NULLIF(p_reason_code, ''),
         reviewer_user_id = v_actor,
         reviewed_at = now(),
         updated_at = now()
   WHERE tenant_id = p_tenant_id;

  PERFORM public.gcos_commercial_v1_write_audit(jsonb_build_object(
    'auditId', 'review:' || p_tenant_id::text || ':' || v_next::text || ':' ||
               to_char(now() AT TIME ZONE 'UTC', 'YYYYMMDDHH24MISSUS'),
    'actorId', v_actor::text,
    'action', 'MERCHANT_REVIEW_DECIDE',
    'targetTable', 'merchant_review',
    'targetId', p_tenant_id::text,
    'policyVersion', 1
  ));

  RETURN jsonb_build_object(
    'tenantId', p_tenant_id::text,
    'state', v_next::text,
    'reviewerUserId', v_actor::text,
    'reviewedAt', now()::text
  );
END
$$;


--
-- Name: gcos_platform_merchant_review_list(text, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_platform_merchant_review_list(p_token_hash text, p_limit integer DEFAULT 100) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_actor CHAR(26);
  v_cap   INT;
  v       JSONB;
BEGIN
  v_actor := public.gcos_platform_require(p_token_hash, 'platform:merchant:read');
  v_cap := LEAST(GREATEST(coalesce(p_limit, 100), 1), 500);

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'tenantId', r.tenant_id::text,
      'state', r.state::text,
      'reasonCode', r.reason_code,
      'reviewerUserId', r.reviewer_user_id::text,
      'reviewedAt', r.reviewed_at::text,
      'policyVersion', r.policy_version,
      'createdAt', r.created_at::text,
      'updatedAt', r.updated_at::text
    ) ORDER BY r.updated_at DESC), '[]'::jsonb)
    INTO v
    FROM (
      SELECT * FROM public.merchant_review ORDER BY updated_at DESC LIMIT v_cap
    ) r;
  RETURN v;
END
$$;


--
-- Name: gcos_platform_merchants(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_platform_merchants(p_token_hash text, p_search text DEFAULT ''::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v jsonb;
  q TEXT := COALESCE(p_search, '');
BEGIN
  PERFORM gcos_platform_require(p_token_hash, 'platform:merchant:read');
  SELECT COALESCE(jsonb_agg(x ORDER BY x.created_at DESC), '[]'::jsonb) INTO v FROM (
    SELECT t.id, t.name, t.status, t.created_at,
           mp.display_name, mp.contact_email,
           (SELECT count(*) FROM membership m WHERE m.tenant_id = t.id) AS user_count,
           (SELECT count(*) FROM store s WHERE s.tenant_id = t.id AND s.deleted_at IS NULL) AS store_count,
           (SELECT count(*) FROM product p WHERE p.tenant_id = t.id) AS product_count,
           (SELECT count(*) FROM customer_order o WHERE o.tenant_id = t.id) AS order_count
      FROM tenant t
      LEFT JOIN merchant_profile mp ON mp.tenant_id = t.id
     WHERE t.deleted_at IS NULL
       AND (q = '' OR t.name ILIKE '%' || q || '%'
                  OR COALESCE(mp.contact_email,'') ILIKE '%' || q || '%'
                  OR t.id::text ILIKE '%' || q || '%')
     LIMIT 200
  ) x;
  RETURN v;
END;
$$;


--
-- Name: gcos_platform_orders(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_platform_orders(p_token_hash text, p_status text DEFAULT ''::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v jsonb;
  q TEXT := COALESCE(p_status, '');
BEGIN
  PERFORM gcos_platform_require(p_token_hash, 'platform:order:read');
  SELECT COALESCE(jsonb_agg(x ORDER BY x.created_at DESC), '[]'::jsonb) INTO v FROM (
    SELECT o.order_no, o.tenant_id, t.name AS merchant_name, o.store_id, o.product_id,
           o.product_name_snapshot AS product_name, o.buyer_email, o.status,
           o.is_mock_payment, o.amount_minor, o.pricing_currency,
           (SELECT count(*) FROM delivery_entitlement e
             WHERE e.order_id = o.id AND e.tenant_id = o.tenant_id AND e.status = 'active') AS entitlement_active,
           o.created_at
      FROM customer_order o JOIN tenant t ON t.id = o.tenant_id
     WHERE q = '' OR o.status = q
     LIMIT 400
  ) x;
  RETURN v;
END;
$$;


--
-- Name: gcos_platform_owner_bootstrap(character, text, text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_platform_owner_bootstrap(p_user_id character, p_email text, p_password_hash text, p_name text, p_operation_ref text DEFAULT NULL::text) RETURNS character
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_final   CHAR(26);
  v_audit   CHAR(26);
  v_count   INT;
BEGIN
  PERFORM pg_advisory_xact_lock(74100401041);

  SELECT count(*) INTO v_count
    FROM platform_role
   WHERE role = 'PLATFORM_OWNER' AND revoked_at IS NULL;
  IF v_count > 0 THEN
    RAISE EXCEPTION USING
      ERRCODE = '23514',
      MESSAGE = 'PLATFORM_OWNER_EXISTS: an active PLATFORM_OWNER already exists';
  END IF;

  INSERT INTO app_user (id, email, password_hash)
  VALUES (p_user_id, p_email, p_password_hash)
  ON CONFLICT (email) DO NOTHING
  RETURNING id INTO v_final;

  IF v_final IS NULL THEN
    SELECT id INTO v_final FROM app_user WHERE email = p_email;
    IF v_final IS NULL THEN
      RAISE EXCEPTION 'PLATFORM_BOOTSTRAP_USER_CONFLICT' USING ERRCODE = '23514';
    END IF;
    IF EXISTS (SELECT 1 FROM platform_role WHERE user_id = v_final AND revoked_at IS NULL) THEN
      RAISE EXCEPTION USING
        ERRCODE = '23514', MESSAGE = 'PLATFORM_ROLE_EXISTS: user already holds a platform role';
    END IF;
  END IF;

  -- 0008 partial unique index is the final authority (23505 on a race).
  INSERT INTO platform_role (user_id, role, display_name, created_by)
  VALUES (v_final, 'PLATFORM_OWNER', p_name, NULL);

  -- Honest actor: the operator is the ops-controlled flow, NOT the new owner.
  -- actor_user_id/actor_role are NULL; actor_source records the real principal.
  v_audit := substr(md5(random()::text || clock_timestamp()::text), 1, 26);
  INSERT INTO platform_audit_log
    (id, actor_user_id, actor_role, actor_source, action_type, target_type, target_id, reason, result, created_at, operation_ref)
  VALUES
    (v_audit, NULL, NULL, 'OPS_CONTROLLED', 'PLATFORM_OWNER_BOOTSTRAP', 'platform_role', v_final,
     'ops-controlled bootstrap', jsonb_build_object('result', 'created')::text, now(), p_operation_ref);

  RETURN v_final;
END;
$$;


--
-- Name: gcos_platform_owner_revoke(character, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_platform_owner_revoke(p_user_id character, p_reason text, p_operation_ref text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_audit CHAR(26);
BEGIN
  PERFORM pg_advisory_xact_lock(74100401041);
  IF p_reason IS NULL OR length(trim(p_reason)) < 3 THEN
    RAISE EXCEPTION 'PLATFORM_REASON_REQUIRED' USING ERRCODE = '22023';
  END IF;

  UPDATE platform_role
     SET revoked_at = now()
   WHERE user_id = p_user_id
     AND role = 'PLATFORM_OWNER'
     AND revoked_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0002', MESSAGE = 'PLATFORM_OWNER_NOT_FOUND: no active PLATFORM_OWNER for this user';
  END IF;

  UPDATE platform_session
     SET revoked_at = now()
   WHERE user_id = p_user_id AND revoked_at IS NULL;

  -- Honest actor: the operator is the ops-controlled flow, NOT the revoked user.
  v_audit := substr(md5(random()::text || clock_timestamp()::text), 1, 26);
  INSERT INTO platform_audit_log
    (id, actor_user_id, actor_role, actor_source, action_type, target_type, target_id, reason, result, created_at, operation_ref)
  VALUES
    (v_audit, NULL, NULL, 'OPS_CONTROLLED', 'PLATFORM_OWNER_REVOKE', 'platform_role', p_user_id,
     p_reason, jsonb_build_object('result', 'revoked')::text, now(), p_operation_ref);
END;
$$;


--
-- Name: gcos_platform_products(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_platform_products(p_token_hash text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v jsonb;
BEGIN
  PERFORM gcos_platform_require(p_token_hash, 'platform:product:read');
  SELECT COALESCE(jsonb_agg(x ORDER BY x.created_at DESC), '[]'::jsonb) INTO v FROM (
    SELECT p.id, p.tenant_id, t.name AS merchant_name, p.store_id, s.name AS store_name,
           p.name, p.category, p.status, p.amount_minor, p.pricing_currency,
           (p.digital_file_id IS NOT NULL) AS has_digital, p.created_at
      FROM product p
      JOIN tenant t ON t.id = p.tenant_id
      LEFT JOIN store s ON s.id = p.store_id AND s.tenant_id = p.tenant_id
     LIMIT 400
  ) x;
  RETURN v;
END;
$$;


--
-- Name: gcos_platform_report_aggregates(text, timestamp with time zone, timestamp with time zone, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_platform_report_aggregates(p_token_hash text, p_from timestamp with time zone, p_to timestamp with time zone, p_currency text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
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
$$;


--
-- Name: FUNCTION gcos_platform_report_aggregates(p_token_hash text, p_from timestamp with time zone, p_to timestamp with time zone, p_currency text); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.gcos_platform_report_aggregates(p_token_hash text, p_from timestamp with time zone, p_to timestamp with time zone, p_currency text) IS 'Phase 14 complete platform aggregate; permission-gated, Mock-only, no raw row exposure.';


--
-- Name: gcos_platform_require(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_platform_require(p_token_hash text, p_permission text) RETURNS character
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v RECORD;
BEGIN
  SELECT s.user_id, pr.role INTO v
    FROM platform_session s
    JOIN platform_role pr ON pr.user_id = s.user_id AND pr.revoked_at IS NULL
   WHERE s.token_hash = p_token_hash
     AND s.revoked_at IS NULL
     AND s.expires_at > now()
   LIMIT 1;
  IF v IS NULL THEN
    RAISE EXCEPTION 'PLATFORM_UNAUTHENTICATED' USING ERRCODE = '42501';
  END IF;
  IF NOT (p_permission = ANY(gcos_platform_role_permissions(v.role))) THEN
    RAISE EXCEPTION 'PLATFORM_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  RETURN v.user_id;
END;
$$;


--
-- Name: gcos_platform_resolve_session(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_platform_resolve_session(p_token_hash text) RETURNS TABLE(user_id character, role text, email text, display_name text, permissions text[])
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v RECORD;
BEGIN
  IF p_token_hash IS NULL OR length(p_token_hash) <> 64 THEN
    RETURN;
  END IF;
  SELECT s.user_id, pr.role, u.email, pr.display_name INTO v
    FROM platform_session s
    JOIN platform_role pr ON pr.user_id = s.user_id AND pr.revoked_at IS NULL
    JOIN app_user u ON u.id = s.user_id AND u.deleted_at IS NULL
   WHERE s.token_hash = p_token_hash
     AND s.revoked_at IS NULL
     AND s.expires_at > now()
   LIMIT 1;
  IF v IS NULL THEN
    RETURN;
  END IF;
  user_id := v.user_id;
  role := v.role::text;
  email := v.email;
  display_name := COALESCE(v.display_name, v.email);
  permissions := gcos_platform_role_permissions(v.role);
  RETURN NEXT;
END;
$$;


--
-- Name: gcos_platform_revoke_session(character); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_platform_revoke_session(p_token_hash character) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  UPDATE platform_session SET revoked_at = now()
   WHERE token_hash = p_token_hash AND revoked_at IS NULL;
END;
$$;


--
-- Name: gcos_platform_role_for_user(character); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_platform_role_for_user(p_user_id character) RETURNS TABLE(role text, display_name text, permissions text[])
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v RECORD;
BEGIN
  SELECT pr.role, pr.display_name INTO v
    FROM platform_role pr
   WHERE pr.user_id = p_user_id AND pr.revoked_at IS NULL;
  IF v IS NULL THEN
    RETURN;
  END IF;
  role := v.role::text;
  display_name := COALESCE(v.display_name, '');
  permissions := gcos_platform_role_permissions(v.role);
  RETURN NEXT;
END;
$$;


--
-- Name: gcos_platform_role_permissions(public.platform_role_name); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_platform_role_permissions(p_role public.platform_role_name) RETURNS text[]
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public'
    AS $$
  SELECT CASE p_role
    WHEN 'PLATFORM_OWNER' THEN ARRAY[
      'platform:dashboard:read','platform:merchant:read','platform:store:read',
      'platform:product:read','platform:order:read','platform:merchant:suspend',
      'platform:audit:read','platform:role:manage',
      'platform:refund:read','platform:refund:decide','platform:refund:submit',
      'platform:refund:resolve','platform:ledger:read','platform:risk:read',
      'platform:account:legal-hold','platform:account:recovery-approve']
    WHEN 'PLATFORM_ADMIN' THEN ARRAY[
      'platform:dashboard:read','platform:merchant:read','platform:store:read',
      'platform:product:read','platform:order:read','platform:merchant:suspend',
      'platform:audit:read',
      'platform:refund:read','platform:refund:decide','platform:refund:submit',
      'platform:refund:resolve','platform:ledger:read','platform:risk:read',
      'platform:account:legal-hold','platform:account:recovery-approve']
    WHEN 'PLATFORM_SUPPORT' THEN ARRAY[
      'platform:dashboard:read','platform:merchant:read','platform:store:read',
      'platform:product:read','platform:order:read','platform:merchant:suspend',
      'platform:refund:read','platform:refund:decide','platform:refund:submit',
      'platform:risk:read']
    WHEN 'PLATFORM_VIEWER' THEN ARRAY[
      'platform:dashboard:read','platform:merchant:read','platform:store:read',
      'platform:product:read','platform:order:read',
      'platform:refund:read','platform:risk:read']
    ELSE ARRAY[]::TEXT[]
  END::TEXT[];
$$;


--
-- Name: FUNCTION gcos_platform_role_permissions(p_role public.platform_role_name); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.gcos_platform_role_permissions(p_role public.platform_role_name) IS 'Phase 9 least-privilege matrix: legal-hold and recovery-approve are OWNER/ADMIN only.';


--
-- Name: gcos_platform_set_tenant_status(text, character, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_platform_set_tenant_status(p_token_hash text, p_tenant_id character, p_new_status text, p_reason text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_actor   CHAR(26);
  v_role    platform_role_name;
  v_old     tenant_status;
  v_audit_id CHAR(26);
BEGIN
  v_actor := gcos_platform_require(p_token_hash, 'platform:merchant:suspend');
  IF p_new_status NOT IN ('active', 'suspended') THEN
    RAISE EXCEPTION 'PLATFORM_INVALID_STATUS' USING ERRCODE = '22023';
  END IF;
  IF p_reason IS NULL OR length(trim(p_reason)) < 3 THEN
    RAISE EXCEPTION 'PLATFORM_REASON_REQUIRED' USING ERRCODE = '22023';
  END IF;

  SELECT status INTO v_old FROM tenant WHERE id = p_tenant_id AND deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PLATFORM_TENANT_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  SELECT role INTO v_role FROM platform_role WHERE user_id = v_actor;

  UPDATE tenant SET status = p_new_status::tenant_status WHERE id = p_tenant_id;

  v_audit_id := substr(md5(random()::text || clock_timestamp()::text), 1, 26);
  INSERT INTO platform_audit_log
    (id, actor_user_id, actor_role, action_type, target_type, target_id, reason, result, created_at)
  VALUES
    (v_audit_id, v_actor, v_role, 'MERCHANT_STATUS_CHANGE', 'tenant', p_tenant_id,
     p_reason,
     jsonb_build_object('from', v_old::text, 'to', p_new_status)::text,
     now());

  RETURN jsonb_build_object(
    'tenant_id', p_tenant_id, 'from', v_old::text, 'to', p_new_status,
    'audit_id', v_audit_id);
END;
$$;


--
-- Name: gcos_platform_stores(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_platform_stores(p_token_hash text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v jsonb;
BEGIN
  PERFORM gcos_platform_require(p_token_hash, 'platform:store:read');
  SELECT COALESCE(jsonb_agg(x ORDER BY x.created_at DESC), '[]'::jsonb) INTO v FROM (
    SELECT s.id, s.tenant_id, t.name AS merchant_name, s.name, s.slug, s.is_public,
           CASE WHEN s.deleted_at IS NULL THEN 'active' ELSE 'deleted' END AS status,
           s.created_at,
           (SELECT count(*) FROM product p WHERE p.store_id = s.id) AS product_count
      FROM store s JOIN tenant t ON t.id = s.tenant_id
     LIMIT 300
  ) x;
  RETURN v;
END;
$$;


--
-- Name: gcos_provider_account_tenant(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_provider_account_tenant(p_provider_id text, p_provider_account_id text) RETURNS character
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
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
$$;


--
-- Name: FUNCTION gcos_provider_account_tenant(p_provider_id text, p_provider_account_id text); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.gcos_provider_account_tenant(p_provider_id text, p_provider_account_id text) IS 'Maps a verified Provider account id to its GCOS tenant without requiring webhook callers to supply tenant_id.';


--
-- Name: gcos_quote_access_create(character, character, character, timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_quote_access_create(p_token_hash character, p_quote_id character, p_tenant_id character, p_credential_expires_at timestamp with time zone) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $_$
DECLARE
  v_existing public.quote_access%ROWTYPE;
BEGIN
  -- (1) fail-closed parameter validation; messages never carry plaintext/
  --     foreign-tenant data. token_hash must be lowercase 64-hex; quote_id and
  --     tenant_id must be 26-char Crockford ULIDs (same regex as shared lib).
  IF p_token_hash IS NULL OR length(p_token_hash) <> 64
     OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'QUOTE_ACCESS_INVALID' USING ERRCODE = '22023';
  END IF;
  IF p_quote_id IS NULL OR length(btrim(p_quote_id::text)) <> 26
     OR btrim(p_quote_id::text) !~ '^[0-9A-HJKMNP-TV-Z]{26}$' THEN
    RAISE EXCEPTION 'QUOTE_ACCESS_INVALID' USING ERRCODE = '22023';
  END IF;
  IF p_tenant_id IS NULL OR length(btrim(p_tenant_id::text)) <> 26
     OR btrim(p_tenant_id::text) !~ '^[0-9A-HJKMNP-TV-Z]{26}$' THEN
    RAISE EXCEPTION 'QUOTE_ACCESS_INVALID' USING ERRCODE = '22023';
  END IF;
  IF p_credential_expires_at IS NULL THEN
    RAISE EXCEPTION 'QUOTE_ACCESS_INVALID' USING ERRCODE = '22023';
  END IF;

  -- (2) U-1: illegal tenant context is rejected BEFORE any idempotency
  --     comparison / cross-tenant record read. 42501 pattern from 0013 §7.6.
  IF public.gcos_tenant_id() IS DISTINCT FROM p_tenant_id THEN
    RAISE EXCEPTION 'TENANT_CONTEXT_MISMATCH' USING ERRCODE = '42501';
  END IF;

  -- (3) quote must belong to the current tenant (pre-check avoids leaking a
  --     23503 FK violation; uniform P0002 anti-enumeration).
  IF NOT EXISTS (SELECT 1 FROM public.quote q
                  WHERE q.id = p_quote_id AND q.tenant_id = p_tenant_id) THEN
    RAISE EXCEPTION 'QUOTE_ACCESS_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  -- (4) atomic insert; normal path never raises 23505.
  INSERT INTO public.quote_access
    (token_hash, quote_id, tenant_id, credential_expires_at)
  VALUES
    (p_token_hash, p_quote_id, p_tenant_id, p_credential_expires_at)
  ON CONFLICT (token_hash) DO NOTHING;

  -- (5) explicit four-binding-field comparison after a conflict. READ
  --     COMMITTED: this SELECT is a new statement and sees the committed
  --     conflict row (see header for the concurrent-commit/rollback cases).
  IF NOT FOUND THEN
    SELECT a.* INTO v_existing
      FROM public.quote_access a WHERE a.token_hash = p_token_hash;
    IF NOT FOUND THEN
      -- Theoretically unreachable (ON CONFLICT did not insert yet no row
      -- exists, e.g. concurrent-rollback window). Fail closed.
      RAISE EXCEPTION 'QUOTE_ACCESS_INVALID' USING ERRCODE = '22023';
    END IF;
    -- All FOUR binding fields equal (token_hash is the PK and equality is
    -- implied by the SELECT, stated explicitly here for completeness).
    IF v_existing.token_hash          = p_token_hash
       AND v_existing.quote_id          = p_quote_id
       AND v_existing.tenant_id         = p_tenant_id
       AND v_existing.credential_expires_at = p_credential_expires_at THEN
      -- U-2: even if revoked_at is set, this is a zero-side-effect replay.
      -- No UPDATE; revoked_at / history_readable_until / rotated_to_hash are
      -- untouched; the credential is NOT reactivated.
      RETURN;
    END IF;
    -- Any binding field differs: U-1 cross-tenant same-hash or content drift
    -- => one uniform conflict. Fixed DETAIL; no other tenant's quote_id,
    -- tenant_id, status or record content is disclosed.
    RAISE EXCEPTION 'QUOTE_IDEMPOTENCY_CONFLICT' USING
      ERRCODE = '22023',
      DETAIL  = 'gcos:quote_access:same_hash_different_content';
  END IF;
END; $_$;


--
-- Name: gcos_quote_access_lookup(character, character, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_quote_access_lookup(p_token_hash character, p_quote_id character, p_intent text) RETURNS TABLE(tenant_id character, quote_id character, status text, expires_at timestamp with time zone, consumed_order_id character, request_hash character)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_tenant_id              CHAR(26);
  v_status                 TEXT;
  v_expires_at             TIMESTAMPTZ;
  v_consumed_order_id      CHAR(26);
  v_request_hash           CHAR(64);
  v_credential_expires_at  TIMESTAMPTZ;
  v_history_readable_until TIMESTAMPTZ;
  v_prev_tenant            TEXT := current_setting('app.tenant_id', true);
  v_now                    TIMESTAMPTZ := clock_timestamp();
BEGIN
  IF p_intent NOT IN ('CONSUME','HISTORY_READ') THEN
    RAISE EXCEPTION 'QUOTE_ACCESS_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  IF p_token_hash IS NULL OR length(p_token_hash) <> 64 OR p_quote_id IS NULL THEN
    RAISE EXCEPTION 'QUOTE_ACCESS_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  SELECT a.tenant_id INTO v_tenant_id
    FROM public.quote_access a
   WHERE a.token_hash = p_token_hash
     AND a.quote_id = p_quote_id
     AND a.revoked_at IS NULL
   LIMIT 1;
  IF v_tenant_id IS NULL THEN
    RAISE EXCEPTION 'QUOTE_ACCESS_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  PERFORM set_config('app.tenant_id', v_tenant_id, true);

  SELECT q.tenant_id, q.status, q.expires_at, q.consumed_order_id, q.request_hash,
         a.credential_expires_at, a.history_readable_until
    INTO v_tenant_id, v_status, v_expires_at, v_consumed_order_id, v_request_hash,
         v_credential_expires_at, v_history_readable_until
    FROM public.quote_access a JOIN public.quote q
      ON q.id = a.quote_id AND q.tenant_id = a.tenant_id
   WHERE a.token_hash = p_token_hash
     AND a.quote_id = p_quote_id
     AND a.revoked_at IS NULL
   LIMIT 1;
  IF v_tenant_id IS NULL THEN
    RAISE EXCEPTION 'QUOTE_ACCESS_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  IF p_intent = 'CONSUME' THEN
    IF v_status NOT IN ('active','consumed') OR v_now > v_credential_expires_at THEN
      RAISE EXCEPTION 'QUOTE_ACCESS_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;
  ELSE
    IF v_status <> 'consumed' OR v_history_readable_until IS NULL
       OR v_now > v_history_readable_until THEN
      RAISE EXCEPTION 'QUOTE_ACCESS_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;
  END IF;

  tenant_id := v_tenant_id; quote_id := p_quote_id; status := v_status;
  expires_at := v_expires_at; consumed_order_id := v_consumed_order_id;
  request_hash := v_request_hash;
  RETURN NEXT;
  PERFORM set_config('app.tenant_id', COALESCE(v_prev_tenant, ''), true);
END; $$;


--
-- Name: gcos_quote_access_revoke(character, character, character); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_quote_access_revoke(p_token_hash character, p_quote_id character, p_tenant_id character) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $_$
BEGIN
  -- (1) fail-closed parameter validation (token-free messages).
  IF p_token_hash IS NULL OR length(p_token_hash) <> 64
     OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'QUOTE_ACCESS_INVALID' USING ERRCODE = '22023';
  END IF;
  IF p_quote_id IS NULL OR length(btrim(p_quote_id::text)) <> 26
     OR btrim(p_quote_id::text) !~ '^[0-9A-HJKMNP-TV-Z]{26}$' THEN
    RAISE EXCEPTION 'QUOTE_ACCESS_INVALID' USING ERRCODE = '22023';
  END IF;
  IF p_tenant_id IS NULL OR length(btrim(p_tenant_id::text)) <> 26
     OR btrim(p_tenant_id::text) !~ '^[0-9A-HJKMNP-TV-Z]{26}$' THEN
    RAISE EXCEPTION 'QUOTE_ACCESS_INVALID' USING ERRCODE = '22023';
  END IF;

  -- (2) only the current tenant may revoke its own credential.
  IF public.gcos_tenant_id() IS DISTINCT FROM p_tenant_id THEN
    RAISE EXCEPTION 'TENANT_CONTEXT_MISMATCH' USING ERRCODE = '42501';
  END IF;

  -- (3) set revoked_at only; three-field binding + not-yet-revoked condition.
  --     ROW_COUNT is intentionally ignored: 0 rows (absent / already revoked /
  --     foreign tenant) is idempotent success with no existence disclosure.
  --     rotated_to_hash / history_readable_until / binding fields are NOT
  --     modified (OPEN-5 §10.2.C).
  UPDATE public.quote_access a
     SET revoked_at = clock_timestamp()
   WHERE a.token_hash = p_token_hash
     AND a.quote_id   = p_quote_id
     AND a.tenant_id  = p_tenant_id
     AND a.revoked_at IS NULL;
END; $_$;


--
-- Name: gcos_quote_cancel(character, character); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_quote_cancel(p_quote_id character, p_tenant_id character) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_prev_tenant TEXT := current_setting('app.tenant_id', true);
BEGIN
  IF public.gcos_tenant_id() IS DISTINCT FROM p_tenant_id THEN
    RAISE EXCEPTION 'TENANT_CONTEXT_MISMATCH' USING ERRCODE = '42501';
  END IF;
  UPDATE public.quote SET status='cancelled', updated_at=clock_timestamp()
   WHERE id=p_quote_id AND tenant_id=p_tenant_id AND status='active';
  PERFORM set_config('app.tenant_id', COALESCE(v_prev_tenant, ''), true);
END; $$;


--
-- Name: gcos_quote_column_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_quote_column_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'QUOTE_IMMUTABLE' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.id                          IS DISTINCT FROM OLD.id
     OR NEW.tenant_id                IS DISTINCT FROM OLD.tenant_id
     OR NEW.idempotency_key          IS DISTINCT FROM OLD.idempotency_key
     OR NEW.request_hash             IS DISTINCT FROM OLD.request_hash
     OR NEW.product_id               IS DISTINCT FROM OLD.product_id
     OR NEW.product_amount_minor     IS DISTINCT FROM OLD.product_amount_minor
     OR NEW.buyer_platform_fee_minor   IS DISTINCT FROM OLD.buyer_platform_fee_minor
     OR NEW.buyer_payable_total_minor  IS DISTINCT FROM OLD.buyer_payable_total_minor
     OR NEW.merchant_commission_minor  IS DISTINCT FROM OLD.merchant_commission_minor
     OR NEW.merchant_net_amount_minor  IS DISTINCT FROM OLD.merchant_net_amount_minor
     OR NEW.pricing_currency         IS DISTINCT FROM OLD.pricing_currency
     OR NEW.display_currency         IS DISTINCT FROM OLD.display_currency
     OR NEW.transaction_currency     IS DISTINCT FROM OLD.transaction_currency
     OR NEW.settlement_currency      IS DISTINCT FROM OLD.settlement_currency
     OR NEW.product_name_snapshot    IS DISTINCT FROM OLD.product_name_snapshot
     OR NEW.product_desc_snapshot    IS DISTINCT FROM OLD.product_desc_snapshot
     OR NEW.product_amount_snapshot  IS DISTINCT FROM OLD.product_amount_snapshot
     OR NEW.product_currency_snapshot IS DISTINCT FROM OLD.product_currency_snapshot
     OR NEW.expires_at               IS DISTINCT FROM OLD.expires_at
     OR NEW.created_at               IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'QUOTE_SNAPSHOT_IMMUTABLE' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.consumed_order_id IS NOT NULL
     AND NEW.consumed_order_id IS DISTINCT FROM OLD.consumed_order_id THEN
    RAISE EXCEPTION 'QUOTE_ORDER_IMMUTABLE' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.consumed_at IS NOT NULL
     AND NEW.consumed_at IS DISTINCT FROM OLD.consumed_at THEN
    RAISE EXCEPTION 'QUOTE_CONSUMED_AT_IMMUTABLE' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status IS DISTINCT FROM NEW.status THEN
    IF NOT (OLD.status = 'active'
            AND NEW.status IN ('consumed','expired','cancelled')) THEN
      RAISE EXCEPTION 'QUOTE_STATE_TRANSITION_DENIED' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END; $$;


--
-- Name: gcos_quote_consume(character, character, character); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_quote_consume(p_quote_id character, p_tenant_id character, p_order_id character) RETURNS TABLE(new_status text, consumed_order_id_out character, request_hash_out character, consumed_at_out timestamp with time zone)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_now            TIMESTAMPTZ;
  v_row            public.quote%ROWTYPE;
  v_bound_order_id CHAR(26);
  v_order_rec      public.customer_order%ROWTYPE;
  v_product_store  CHAR(26);
  v_prev_tenant    TEXT := current_setting('app.tenant_id', true);
BEGIN
  IF public.gcos_tenant_id() IS DISTINCT FROM p_tenant_id THEN
    RAISE EXCEPTION 'TENANT_CONTEXT_MISMATCH' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_row FROM public.quote
   WHERE id = p_quote_id AND tenant_id = p_tenant_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'QUOTE_ACCESS_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  v_now := clock_timestamp();

  IF v_row.status = 'consumed' THEN
    SELECT order_id INTO v_bound_order_id
      FROM public.quote_order_binding
     WHERE quote_id = p_quote_id AND tenant_id = p_tenant_id;
    IF FOUND AND v_bound_order_id IS DISTINCT FROM v_row.consumed_order_id THEN
      RAISE EXCEPTION 'QUOTE_ORDER_BINDING_MISMATCH' USING ERRCODE = '22023';
    END IF;
    new_status := 'consumed';
    consumed_order_id_out := v_row.consumed_order_id;
    request_hash_out := v_row.request_hash;
    consumed_at_out := v_row.consumed_at;
    PERFORM set_config('app.tenant_id', COALESCE(v_prev_tenant, ''), true);
    RETURN NEXT; RETURN;
  END IF;
  IF v_row.status IN ('expired','cancelled') THEN
    RAISE EXCEPTION 'QUOTE_TERMINAL' USING ERRCODE = 'P0002';
  END IF;

  SELECT order_id INTO v_bound_order_id
    FROM public.quote_order_binding
   WHERE quote_id = p_quote_id AND tenant_id = p_tenant_id;
  IF NOT FOUND OR v_bound_order_id IS DISTINCT FROM p_order_id THEN
    RAISE EXCEPTION 'QUOTE_ORDER_BINDING_MISMATCH' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_order_rec FROM public.customer_order
   WHERE id = p_order_id AND tenant_id = p_tenant_id;
  IF NOT FOUND OR v_order_rec.tenant_id IS DISTINCT FROM p_tenant_id THEN
    RAISE EXCEPTION 'QUOTE_ORDER_TENANT_MISMATCH' USING ERRCODE = '22023';
  END IF;
  IF v_order_rec.product_id IS DISTINCT FROM v_row.product_id THEN
    RAISE EXCEPTION 'QUOTE_ORDER_PRODUCT_MISMATCH' USING ERRCODE = '22023';
  END IF;
  IF btrim(v_order_rec.pricing_currency::text) IS DISTINCT FROM btrim(v_row.pricing_currency::text) THEN
    RAISE EXCEPTION 'QUOTE_ORDER_CURRENCY_MISMATCH' USING ERRCODE = '22023';
  END IF;
  SELECT store_id INTO v_product_store FROM public.product
   WHERE id = v_row.product_id AND tenant_id = p_tenant_id;
  IF NOT FOUND OR v_product_store IS DISTINCT FROM v_order_rec.store_id THEN
    RAISE EXCEPTION 'QUOTE_ORDER_STORE_MISMATCH' USING ERRCODE = '22023';
  END IF;
  -- >>> S1-B INCREMENT PATCH / OPEN-2 / D3 — ASSERTION 2 (consume) <<<
  -- Detect an order amount altered after bind (legacy 0006 direct write, MED-3)
  -- before the Quote status transition. 22023 + QUOTE_AMOUNT_MISMATCH -> 422.
  IF v_order_rec.amount_minor IS DISTINCT FROM v_row.product_amount_minor THEN
    RAISE EXCEPTION 'QUOTE_AMOUNT_MISMATCH' USING ERRCODE = '22023';
  END IF;

  IF v_now >= v_row.expires_at THEN
    UPDATE public.quote SET status='expired', updated_at=v_now
     WHERE id=p_quote_id AND tenant_id=p_tenant_id AND status='active';
    RAISE EXCEPTION 'QUOTE_EXPIRED' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.quote
     SET status='consumed', consumed_at=v_now,
         consumed_order_id=v_bound_order_id, updated_at=v_now
   WHERE id=p_quote_id AND tenant_id=p_tenant_id AND status='active'
     AND v_now < expires_at
   RETURNING status, consumed_order_id, request_hash, consumed_at
    INTO new_status, consumed_order_id_out, request_hash_out, consumed_at_out;
  IF NOT FOUND THEN
    SELECT status, consumed_order_id, request_hash, consumed_at
      INTO new_status, consumed_order_id_out, request_hash_out, consumed_at_out
      FROM public.quote WHERE id=p_quote_id AND tenant_id=p_tenant_id;
  END IF;
  PERFORM set_config('app.tenant_id', COALESCE(v_prev_tenant, ''), true);
  RETURN NEXT;
END; $$;


--
-- Name: gcos_quote_line_immutable(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_quote_line_immutable() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
BEGIN
  RAISE EXCEPTION 'QUOTE_LINE_IMMUTABLE'
    USING ERRCODE = '55000',
          MESSAGE = 'quote_line is immutable; create a new Quote to reprice';
END
$$;


--
-- Name: gcos_quote_order_bind(character, character, character); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_quote_order_bind(p_quote_id character, p_tenant_id character, p_order_id character) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_q             public.quote%ROWTYPE;
  v_o             public.customer_order%ROWTYPE;
  v_product_store CHAR(26);
  v_now           TIMESTAMPTZ;
  v_prev_tenant   TEXT := current_setting('app.tenant_id', true);
BEGIN
  IF public.gcos_tenant_id() IS DISTINCT FROM p_tenant_id THEN
    RAISE EXCEPTION 'TENANT_CONTEXT_MISMATCH' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_q FROM public.quote
   WHERE id = p_quote_id AND tenant_id = p_tenant_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'QUOTE_ACCESS_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  v_now := clock_timestamp();
  IF v_q.status <> 'active' THEN
    RAISE EXCEPTION 'QUOTE_BIND_STATE_DENIED' USING ERRCODE = '22023';
  END IF;
  IF v_q.expires_at <= v_now THEN
    RAISE EXCEPTION 'QUOTE_EXPIRED' USING ERRCODE = 'P0002';
  END IF;
  IF EXISTS (SELECT 1 FROM public.quote_order_binding
              WHERE quote_id=p_quote_id AND tenant_id=p_tenant_id AND order_id=p_order_id) THEN
    PERFORM set_config('app.tenant_id', COALESCE(v_prev_tenant, ''), true);
    RETURN;
  END IF;
  SELECT * INTO v_o FROM public.customer_order
   WHERE id = p_order_id AND tenant_id = p_tenant_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'QUOTE_ORDER_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  IF v_o.product_id IS DISTINCT FROM v_q.product_id THEN
    RAISE EXCEPTION 'QUOTE_ORDER_PRODUCT_MISMATCH' USING ERRCODE = '22023';
  END IF;
  IF btrim(v_o.pricing_currency::text) IS DISTINCT FROM btrim(v_q.pricing_currency::text) THEN
    RAISE EXCEPTION 'QUOTE_ORDER_CURRENCY_MISMATCH' USING ERRCODE = '22023';
  END IF;
  SELECT store_id INTO v_product_store FROM public.product
   WHERE id = v_q.product_id AND tenant_id = p_tenant_id;
  IF NOT FOUND OR v_product_store IS DISTINCT FROM v_o.store_id THEN
    RAISE EXCEPTION 'QUOTE_ORDER_STORE_MISMATCH' USING ERRCODE = '22023';
  END IF;
  -- >>> S1-B INCREMENT PATCH / OPEN-2 / D3 — ASSERTION 1 (bind) <<<
  -- customer_order.amount_minor must equal quote.product_amount_minor.
  -- Distinct 22023 + QUOTE_AMOUNT_MISMATCH => app maps to HTTP 422, never 409.
  IF v_o.amount_minor IS DISTINCT FROM v_q.product_amount_minor THEN
    RAISE EXCEPTION 'QUOTE_AMOUNT_MISMATCH' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.quote_order_binding(quote_id, tenant_id, order_id)
  VALUES (p_quote_id, p_tenant_id, p_order_id);
  PERFORM set_config('app.tenant_id', COALESCE(v_prev_tenant, ''), true);
END; $$;


--
-- Name: gcos_quote_order_finalize(character, character, character, text, text, bigint, text, text, character, character); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_quote_order_finalize(p_quote_id character, p_tenant_id character, p_order_id character, p_order_no text, p_buyer_email text, p_amount_minor bigint, p_product_name_snapshot text, p_product_desc_snapshot text, p_token_hash character, p_request_hash character) RETURNS TABLE(new_status text, consumed_order_id_out character, request_hash_out character)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_q             public.quote%ROWTYPE;
  v_store_id      CHAR(26);
  v_auth_tenant   CHAR(26);
  v_prev_tenant   TEXT := current_setting('app.tenant_id', true);
  v_now           TIMESTAMPTZ;
  v_consumed_at   TIMESTAMPTZ;
  v_facade        RECORD;
BEGIN
  SELECT l.tenant_id INTO v_facade
    FROM public.gcos_quote_access_lookup(p_token_hash, p_quote_id, 'CONSUME') AS l;
  v_auth_tenant := v_facade.tenant_id;
  IF p_tenant_id IS DISTINCT FROM v_auth_tenant THEN
    RAISE EXCEPTION 'TENANT_CONTEXT_MISMATCH' USING ERRCODE = '42501';
  END IF;
  IF v_prev_tenant IS NOT NULL AND v_prev_tenant <> ''
     AND btrim(v_prev_tenant) IS DISTINCT FROM btrim(v_auth_tenant::text) THEN
    RAISE EXCEPTION 'TENANT_CONTEXT_MISMATCH' USING ERRCODE = '42501';
  END IF;
  PERFORM set_config('app.tenant_id', v_auth_tenant, true);

  SELECT * INTO v_q FROM public.quote
   WHERE id = p_quote_id AND tenant_id = v_auth_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'QUOTE_ACCESS_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  v_now := clock_timestamp();

  IF v_q.status = 'consumed' THEN
    IF v_q.request_hash IS DISTINCT FROM p_request_hash THEN
      RAISE EXCEPTION 'QUOTE_IDEMPOTENCY_CONFLICT' USING ERRCODE = '22023';
    END IF;
    UPDATE public.quote_access
       SET history_readable_until = COALESCE(history_readable_until,
                                             v_q.consumed_at + interval '90 days')
     WHERE token_hash = p_token_hash AND quote_id = p_quote_id
       AND tenant_id = v_auth_tenant AND revoked_at IS NULL;
    new_status := 'consumed';
    consumed_order_id_out := v_q.consumed_order_id;
    request_hash_out := v_q.request_hash;
    PERFORM set_config('app.tenant_id', COALESCE(v_prev_tenant, ''), true);
    RETURN NEXT; RETURN;
  END IF;
  IF v_q.status IN ('expired','cancelled') THEN
    RAISE EXCEPTION 'QUOTE_TERMINAL' USING ERRCODE = 'P0002';
  END IF;
  IF v_now >= v_q.expires_at THEN
    RAISE EXCEPTION 'QUOTE_EXPIRED' USING ERRCODE = 'P0002';
  END IF;

  SELECT store_id INTO v_store_id FROM public.product
   WHERE id = v_q.product_id AND tenant_id = v_auth_tenant;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'QUOTE_PRODUCT_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  -- >>> S1-B INCREMENT PATCH / OPEN-2 / D3 — ASSERTION 3 (finalize) <<<
  -- Application-supplied amount must equal the Quote product principal.
  -- Fail-fast BEFORE customer_order INSERT; 22023 + QUOTE_AMOUNT_MISMATCH -> 422.
  IF p_amount_minor IS DISTINCT FROM v_q.product_amount_minor THEN
    RAISE EXCEPTION 'QUOTE_AMOUNT_MISMATCH' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.customer_order(
    id, tenant_id, order_no, store_id, product_id, status, buyer_email,
    amount_minor, pricing_currency, product_name_snapshot, product_desc_snapshot)
  VALUES (p_order_id, v_auth_tenant, p_order_no, v_store_id, v_q.product_id,
          'pending_payment', p_buyer_email, p_amount_minor, v_q.pricing_currency,
          p_product_name_snapshot, p_product_desc_snapshot);

  PERFORM public.gcos_quote_order_bind(p_quote_id, v_auth_tenant, p_order_id);

  SELECT c.new_status, c.consumed_order_id_out, c.request_hash_out, c.consumed_at_out
    INTO new_status, consumed_order_id_out, request_hash_out, v_consumed_at
    FROM public.gcos_quote_consume(p_quote_id, v_auth_tenant, p_order_id) AS c;

  UPDATE public.quote_access
     SET history_readable_until = v_consumed_at + interval '90 days'
   WHERE token_hash = p_token_hash AND quote_id = p_quote_id
     AND tenant_id = v_auth_tenant AND revoked_at IS NULL;

  PERFORM set_config('app.tenant_id', COALESCE(v_prev_tenant, ''), true);
  RETURN NEXT;
END; $$;


--
-- Name: gcos_reconciliation_case_list_v2(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_reconciliation_case_list_v2() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  PERFORM set_config('app.platform_context', '1', true);
  RETURN COALESCE((
    SELECT jsonb_agg(to_jsonb(c) ORDER BY c.created_at DESC, c.case_id)
      FROM public.reconciliation_case c
  ), '[]'::jsonb);
END
$$;


--
-- Name: gcos_refund_append_audit(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_refund_append_audit(p_payload jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
BEGIN
  PERFORM public.gcos_refund_assert_tenant(p_payload->>'tenantId');
  INSERT INTO public.refund_audit_log (
    audit_id, refund_id, tenant_id, action, from_status, to_status, actor_type,
    actor_id, reason_code, evidence_sha256, idempotency_key, request_id
  ) VALUES (
    p_payload->>'auditId', p_payload->>'refundId', (p_payload->>'tenantId')::CHARACTER(26),
    p_payload->>'action', p_payload->>'fromStatus', p_payload->>'toStatus',
    p_payload->>'actorType', p_payload->>'actorId', p_payload->>'reasonCode',
    NULLIF(p_payload->>'evidenceSha256', '')::CHARACTER(64),
    p_payload->>'idempotencyKey', p_payload->>'requestId'
  ) ON CONFLICT (audit_id) DO NOTHING;
END
$$;


--
-- Name: gcos_refund_assert_tenant(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_refund_assert_tenant(p_tenant_id text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
BEGIN
  IF p_tenant_id IS NULL OR length(p_tenant_id) <> 26 THEN
    RAISE EXCEPTION 'REFUND_TENANT_CONTEXT_INVALID' USING ERRCODE = '42501';
  END IF;
  IF public.gcos_tenant_id() IS DISTINCT FROM p_tenant_id::CHARACTER(26) THEN
    RAISE EXCEPTION 'REFUND_TENANT_MISMATCH' USING ERRCODE = '42501';
  END IF;
END
$$;


--
-- Name: gcos_refund_assert_ulid(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_refund_assert_ulid(p_id text, p_label text) RETURNS void
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $_$
BEGIN
  IF p_id IS NULL OR length(p_id) <> 26 OR p_id !~ '^[0-9A-HJKMNP-TV-Z]{26}$' THEN
    RAISE EXCEPTION 'REFUND_ULID_INVALID: %', p_label USING ERRCODE = '22023';
  END IF;
END
$_$;


--
-- Name: gcos_refund_claim_revoke_task(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_refund_claim_revoke_task(p_tenant_id text, p_lease_owner text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_task RECORD;
BEGIN
  PERFORM public.gcos_refund_assert_tenant(p_tenant_id);
  SELECT * INTO v_task
    FROM public.entitlement_revoke_task
   WHERE tenant_id = p_tenant_id::CHARACTER(26)
     AND (state = 'PENDING'
          OR (state = 'IN_PROGRESS' AND lease_until < now()))
   ORDER BY created_at
   FOR UPDATE SKIP LOCKED
   LIMIT 1;
  IF NOT FOUND THEN RETURN NULL; END IF;

  UPDATE public.entitlement_revoke_task
     SET state = 'IN_PROGRESS', lease_owner = p_lease_owner,
         lease_until = now() + INTERVAL '60 seconds',
         attempts = attempts + 1, generation = generation + 1, updated_at = now()
   WHERE task_id = v_task.task_id;
  RETURN jsonb_build_object('taskId', v_task.task_id, 'refundId', v_task.refund_id,
    'orderId', v_task.order_id, 'entitlementId', v_task.entitlement_id,
    'attempts', v_task.attempts + 1);
END
$$;


--
-- Name: gcos_refund_ensure_revoke_task(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_refund_ensure_revoke_task(p_payload jsonb) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_tenant TEXT := p_payload->>'tenantId';
  v_refund TEXT := p_payload->>'refundId';
  v_task   TEXT := p_payload->>'taskId';
  v_exist  TEXT;
BEGIN
  PERFORM public.gcos_refund_assert_tenant(v_tenant);
  SELECT task_id INTO v_exist FROM public.entitlement_revoke_task
   WHERE refund_id = v_refund::CHARACTER(26) AND tenant_id = v_tenant::CHARACTER(26);
  IF FOUND THEN RETURN v_exist; END IF;

  INSERT INTO public.entitlement_revoke_task (
    task_id, refund_id, tenant_id, order_id, entitlement_id, state,
    generation, attempts, evidence_sha256
  ) VALUES (
    v_task::CHARACTER(26), v_refund::CHARACTER(26), v_tenant::CHARACTER(26),
    (p_payload->>'orderId')::CHARACTER(26),
    NULLIF(p_payload->>'entitlementId', '')::CHARACTER(26),
    'PENDING', 1, 0,
    NULLIF(p_payload->>'evidenceSha256', '')::CHARACTER(64)
  );
  RETURN v_task;
END
$$;


--
-- Name: gcos_refund_find_evidence(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_refund_find_evidence(p_key text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v JSONB;
BEGIN
  SELECT jsonb_build_object('refundId', e.refund_id,
                            'firstDigest', e.first_evidence_sha256,
                            'providerRefundReference', e.provider_refund_reference)
    INTO v
    FROM public.refund_evidence_identity e
   WHERE e.tenant_id = public.gcos_tenant_id()
     AND e.idempotency_key = p_key
   LIMIT 1;
  RETURN v;
END
$$;


--
-- Name: gcos_refund_finish_revoke_task(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_refund_finish_revoke_task(p_payload jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_tenant TEXT := p_payload->>'tenantId';
  v_task   TEXT := p_payload->>'taskId';
  v_gen    INT := (p_payload->>'generation')::INT;
  v_state  TEXT := p_payload->>'state';
  v_ent    CHARACTER(26);
  v_ok     BOOLEAN;
BEGIN
  PERFORM public.gcos_refund_assert_tenant(v_tenant);
  IF v_state NOT IN ('DONE','DEAD_LETTER') THEN
    RAISE EXCEPTION 'REFUND_REVOKE_FINAL_STATE_INVALID' USING ERRCODE = '22023';
  END IF;
  UPDATE public.entitlement_revoke_task
     SET state = v_state, lease_owner = NULL, lease_until = NULL,
         last_error_code = p_payload->>'lastErrorCode',
         generation = generation + 1, updated_at = now()
   WHERE task_id = v_task::CHARACTER(26)
     AND tenant_id = v_tenant::CHARACTER(26)
     AND generation = v_gen
     AND state = 'IN_PROGRESS';
  GET DIAGNOSTICS v_ok = ROW_COUNT;
  IF NOT v_ok THEN
    RAISE EXCEPTION 'REFUND_REVOKE_TASK_GENERATION_CONFLICT' USING ERRCODE = '40001';
  END IF;
  -- A DONE task is the authoritative signal to revoke digital entitlement.
  -- Same transaction as the task state transition; retry-safe (status active
  -- predicate). DEAD_LETTER never revokes.
  IF v_state = 'DONE' THEN
    SELECT entitlement_id INTO v_ent
      FROM public.entitlement_revoke_task
     WHERE task_id = v_task::CHARACTER(26) AND tenant_id = v_tenant::CHARACTER(26);
    IF v_ent IS NOT NULL THEN
      UPDATE public.delivery_entitlement
         SET status = 'revoked'
       WHERE id = v_ent AND tenant_id = v_tenant::CHARACTER(26) AND status = 'active';
    END IF;
  END IF;
END
$$;


--
-- Name: gcos_refund_get(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_refund_get(p_tenant_id text, p_refund_id text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v JSONB;
BEGIN
  PERFORM public.gcos_refund_assert_tenant(p_tenant_id);
  SELECT to_jsonb(r) INTO v
    FROM public.refund_request r
   WHERE r.refund_id = p_refund_id::CHARACTER(26)
     AND r.tenant_id = p_tenant_id::CHARACTER(26);
  RETURN v;
END
$$;


--
-- Name: gcos_refund_get_audits(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_refund_get_audits(p_tenant_id text, p_refund_id text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v JSONB;
BEGIN
  PERFORM public.gcos_refund_assert_tenant(p_tenant_id);
  SELECT COALESCE(jsonb_agg(to_jsonb(a) ORDER BY a.created_at, a.audit_id), '[]'::jsonb) INTO v
    FROM public.refund_audit_log a
   WHERE a.tenant_id = p_tenant_id::CHARACTER(26)
     AND a.refund_id = p_refund_id::CHARACTER(26);
  RETURN v;
END
$$;


--
-- Name: gcos_refund_get_by_request_idem(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_refund_get_by_request_idem(p_key text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v JSONB;
BEGIN
  SELECT to_jsonb(r) INTO v
    FROM public.refund_request r
   WHERE r.tenant_id = public.gcos_tenant_id()
     AND r.idempotency_key = p_key
   LIMIT 1;
  RETURN v;
END
$$;


--
-- Name: gcos_refund_get_first_evidence(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_refund_get_first_evidence(p_refund_id text, p_provider_ref text) RETURNS text
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v TEXT;
BEGIN
  SELECT first_evidence_sha256 INTO v
    FROM public.refund_evidence_identity
   WHERE tenant_id = public.gcos_tenant_id()
     AND refund_id = p_refund_id::CHARACTER(26)
     AND provider_refund_reference = p_provider_ref
   LIMIT 1;
  RETURN v;
END
$$;


--
-- Name: gcos_refund_get_revoke_task(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_refund_get_revoke_task(p_tenant_id text, p_refund_id text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v JSONB;
BEGIN
  PERFORM public.gcos_refund_assert_tenant(p_tenant_id);
  SELECT jsonb_build_object(
    'taskId', t.task_id, 'refundId', t.refund_id, 'state', t.state,
    'generation', t.generation, 'attempts', t.attempts,
    'entitlementId', t.entitlement_id, 'evidenceSha256', t.evidence_sha256
  ) INTO v
    FROM public.entitlement_revoke_task t
   WHERE t.tenant_id = p_tenant_id::CHARACTER(26)
     AND t.refund_id = p_refund_id::CHARACTER(26);
  RETURN v;
END
$$;


--
-- Name: gcos_refund_immutable_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_refund_immutable_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
BEGIN
  RAISE EXCEPTION 'REFUND_ROW_IMMUTABLE'
    USING ERRCODE = 'check_violation',
          DETAIL = format('table=%s op=%s', TG_TABLE_NAME, TG_OP);
END
$$;


--
-- Name: gcos_refund_insert_request(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_refund_insert_request(p_payload jsonb) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_tenant      TEXT := p_payload->>'tenantId';
  v_refund_id   TEXT := p_payload->>'refundId';
  v_item_id     TEXT := p_payload->>'orderItemId';
  v_idem        TEXT := p_payload->>'idempotencyKey';
  v_amount      BIGINT := (p_payload->>'amountMinor')::BIGINT;
  v_principal   BIGINT := (p_payload->>'principalMinor')::BIGINT;
  v_occupied    BIGINT;
  v_item_amount BIGINT;
  v_existing    TEXT;
  v_ctx         JSONB;
BEGIN
  PERFORM public.gcos_refund_assert_tenant(v_tenant);
  PERFORM public.gcos_refund_assert_ulid(v_refund_id, 'refundId');
  PERFORM public.gcos_refund_assert_ulid(p_payload->>'orderId', 'orderId');
  PERFORM public.gcos_refund_assert_ulid(v_item_id, 'orderItemId');
  PERFORM public.gcos_refund_assert_ulid(p_payload->>'productId', 'productId');
  -- buyer_ref is a server-derived guest reference: guest_<ULID> (6+26=32 chars)
  -- or a bare 26-char ULID. Never accept an empty/unbounded value.
  IF p_payload->>'buyerRef' IS NULL
     OR (length(p_payload->>'buyerRef') <> 26
         AND NOT (length(p_payload->>'buyerRef') = 32
                  AND left(p_payload->>'buyerRef', 6) = 'guest_'))
     OR length(p_payload->>'buyerRef') > 64 THEN
    RAISE EXCEPTION 'REFUND_BUYER_REF_INVALID' USING ERRCODE = '22023';
  END IF;
  PERFORM public.gcos_refund_assert_ulid(p_payload->>'originalJournalId', 'originalJournalId');

  -- Idempotent replay: return the first refund id bound to this request key.
  SELECT refund_id INTO v_existing
    FROM public.refund_request
   WHERE tenant_id = v_tenant::CHARACTER(26)
     AND order_item_id = v_item_id
     AND idempotency_key = v_idem;
  IF FOUND THEN
    -- Same key with different financial content is a conflict, not a silent
    -- duplicate (DR-REF / I-02). Amount, currency and reason must match.
    IF (SELECT amount_minor FROM public.refund_request
         WHERE refund_id = v_existing AND tenant_id = v_tenant::CHARACTER(26))
       IS DISTINCT FROM v_amount
       OR (SELECT currency FROM public.refund_request
            WHERE refund_id = v_existing AND tenant_id = v_tenant::CHARACTER(26))
          IS DISTINCT FROM (p_payload->>'currency')::CHARACTER(3)
       OR (SELECT reason FROM public.refund_request
            WHERE refund_id = v_existing AND tenant_id = v_tenant::CHARACTER(26))
          IS DISTINCT FROM (p_payload->>'reason') THEN
      RAISE EXCEPTION 'REFUND_STATE_CONFLICT: same idempotency key, different request'
        USING ERRCODE = '22023';
    END IF;
    RETURN v_existing;
  END IF;

  IF v_amount IS NULL OR v_amount <= 0 OR v_amount > 9007199254740991 THEN
    RAISE EXCEPTION 'REFUND_AMOUNT_INVALID' USING ERRCODE = '22023';
  END IF;
  IF v_principal IS NULL OR v_principal < v_amount OR v_principal > 9007199254740991 THEN
    RAISE EXCEPTION 'REFUND_PRINCIPAL_INVALID' USING ERRCODE = '22023';
  END IF;

  v_ctx := public.gcos_refund_load_order_context(v_tenant, p_payload->>'orderId');
  SELECT amount_minor INTO v_item_amount
    FROM public.order_item
   WHERE id = v_item_id::CHARACTER(26) AND tenant_id = v_tenant::CHARACTER(26);
  IF v_item_amount IS NULL THEN
    RAISE EXCEPTION 'REFUND_ORDER_ITEM_NOT_FOUND' USING ERRCODE = '22023';
  END IF;
  IF (p_payload->>'currency') IS NULL OR (p_payload->>'currency') <> v_ctx->>'currency' THEN
    RAISE EXCEPTION 'REFUND_CURRENCY_MISMATCH' USING ERRCODE = '22023';
  END IF;

  v_occupied := public.gcos_refund_occupancy(v_tenant, v_item_id);
  IF v_occupied + v_amount > v_item_amount THEN
    RAISE EXCEPTION 'REFUND_LIMIT_EXCEEDED_ITEM' USING ERRCODE = '23514';
  END IF;
  IF v_occupied + v_amount > v_principal THEN
    RAISE EXCEPTION 'REFUND_LIMIT_EXCEEDED_PRINCIPAL' USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.refund_request (
    refund_id, tenant_id, order_id, order_item_id, order_no, product_id, buyer_ref,
    amount_minor, principal_minor, currency, reason, status, generation, reserved_minor,
    provider_status, provider_fund_source, ledger_status, idempotency_key,
    is_mock_refund, is_full_refund, cumulative_refund_minor, refund_increment_minor,
    quote_snapshot_jsonb, original_journal_id, ar_outstanding_minor, entitlement_id
  ) VALUES (
    v_refund_id::CHARACTER(26), v_tenant::CHARACTER(26),
    (p_payload->>'orderId')::CHARACTER(26), v_item_id::CHARACTER(26),
    v_ctx->>'orderNo', (p_payload->>'productId')::CHARACTER(26),
    (p_payload->>'buyerRef')::CHARACTER(26),
    v_amount, v_principal, (p_payload->>'currency')::CHARACTER(3),
    p_payload->>'reason', 'REQUESTED', 1, 0,
    'NONE', 'UNKNOWN', 'NOT_ATTEMPTED', v_idem,
    TRUE, COALESCE((p_payload->>'isFullRefund')::BOOLEAN, FALSE),
    0, 0,
    COALESCE(p_payload->'quoteSnapshot', '{}'::jsonb),
    (p_payload->>'originalJournalId')::CHARACTER(26),
    COALESCE((p_payload->>'arOutstandingMinor')::BIGINT, 0),
    NULLIF(p_payload->>'entitlementId', '')::CHARACTER(26)
  );

  INSERT INTO public.refund_status_transition (
    transition_id, refund_id, tenant_id, from_status, to_status, actor_type,
    actor_id, reason_code, idempotency_key, from_generation, to_generation
  ) VALUES (
    p_payload->>'transitionId', v_refund_id::CHARACTER(26), v_tenant::CHARACTER(26),
    NULL, 'REQUESTED', 'BUYER', p_payload->>'actorId',
    p_payload->>'reasonCode', v_idem, 0, 1
  );

  INSERT INTO public.refund_audit_log (
    audit_id, refund_id, tenant_id, action, from_status, to_status, actor_type,
    actor_id, reason_code, idempotency_key, request_id
  ) VALUES (
    p_payload->>'auditId', v_refund_id::CHARACTER(26), v_tenant::CHARACTER(26),
    'REQUEST', NULL, 'REQUESTED', 'BUYER', p_payload->>'actorId',
    p_payload->>'reasonCode', v_idem, p_payload->>'requestId'
  );

  RETURN v_refund_id;
END
$$;


--
-- Name: gcos_refund_insert_request_v2(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_refund_insert_request_v2(p_payload jsonb) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $_$
DECLARE
  v_tenant    TEXT := p_payload->>'tenantId';
  v_refund_id TEXT := p_payload->>'refundId';
  v_item_id   TEXT := p_payload->>'orderItemId';
  v_idem      TEXT := p_payload->>'idempotencyKey';
  v_amount    BIGINT := (p_payload->>'amountMinor')::BIGINT;
  v_principal BIGINT := (p_payload->>'principalMinor')::BIGINT;
  v_occupied  BIGINT;
  v_item_amt  BIGINT;
  v_existing  TEXT;
  v_ctx       JSONB;
  v_binding   JSONB;
BEGIN
  PERFORM public.gcos_refund_assert_tenant(v_tenant);
  PERFORM public.gcos_refund_assert_ulid(v_refund_id, 'refundId');
  PERFORM public.gcos_refund_assert_ulid(p_payload->>'orderId', 'orderId');
  PERFORM public.gcos_refund_assert_ulid(v_item_id, 'orderItemId');
  PERFORM public.gcos_refund_assert_ulid(p_payload->>'productId', 'productId');
  PERFORM public.gcos_refund_assert_ulid(p_payload->>'bindingId', 'bindingId');
  IF p_payload->>'bindingEvidenceSha256' !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'REFUND_BINDING_DIGEST_INVALID' USING ERRCODE = '22023';
  END IF;
  IF p_payload->>'buyerRef' IS NULL
     OR (length(p_payload->>'buyerRef') <> 26
         AND NOT (length(p_payload->>'buyerRef') = 32
                  AND left(p_payload->>'buyerRef', 6) = 'guest_')) THEN
    RAISE EXCEPTION 'REFUND_BUYER_REF_INVALID' USING ERRCODE = '22023';
  END IF;

  SELECT refund_id INTO v_existing
    FROM public.refund_request
   WHERE tenant_id = v_tenant::CHARACTER(26)
     AND order_item_id = v_item_id::CHARACTER(26)
     AND idempotency_key = v_idem;
  IF FOUND THEN
    IF (SELECT amount_minor FROM public.refund_request
         WHERE refund_id = v_existing AND tenant_id = v_tenant::CHARACTER(26))
       IS DISTINCT FROM v_amount
       OR (SELECT currency FROM public.refund_request
            WHERE refund_id = v_existing AND tenant_id = v_tenant::CHARACTER(26))
          IS DISTINCT FROM (p_payload->>'currency')::CHARACTER(3)
       OR (SELECT reason FROM public.refund_request
            WHERE refund_id = v_existing AND tenant_id = v_tenant::CHARACTER(26))
          IS DISTINCT FROM (p_payload->>'reason') THEN
      RAISE EXCEPTION 'REFUND_STATE_CONFLICT: same idempotency key, different request'
        USING ERRCODE = '22023';
    END IF;
    RETURN v_existing;
  END IF;

  IF v_amount IS NULL OR v_amount <= 0 OR v_amount > 9007199254740991 THEN
    RAISE EXCEPTION 'REFUND_AMOUNT_INVALID' USING ERRCODE = '22023';
  END IF;
  IF v_principal IS NULL OR v_principal < v_amount OR v_principal > 9007199254740991 THEN
    RAISE EXCEPTION 'REFUND_PRINCIPAL_INVALID' USING ERRCODE = '22023';
  END IF;

  v_ctx := public.gcos_refund_load_order_context_v2(v_tenant, p_payload->>'orderId');
  IF v_ctx->>'evidenceMode' IS DISTINCT FROM 'MOCK_ONLY_ORDER_BINDING' THEN
    RAISE EXCEPTION 'REFUND_AUTHORITATIVE_EVIDENCE_MISSING' USING ERRCODE = '22023';
  END IF;
  SELECT to_jsonb(b) INTO v_binding FROM public.order_settlement_evidence_binding b
   WHERE b.tenant_id = v_tenant::CHARACTER(26)
     AND b.order_id = (p_payload->>'orderId')::CHARACTER(26)
     AND b.binding_id = (p_payload->>'bindingId')::CHARACTER(26)
     AND b.evidence_sha256 = p_payload->>'bindingEvidenceSha256'
     AND b.fact_mode = 'MOCK_ONLY'
     AND b.status = 'ACTIVE';
  IF v_binding IS NULL THEN
    RAISE EXCEPTION 'REFUND_BINDING_EVIDENCE_MISMATCH' USING ERRCODE = '22023';
  END IF;

  SELECT amount_minor INTO v_item_amt
    FROM public.order_item
   WHERE id = v_item_id::CHARACTER(26) AND tenant_id = v_tenant::CHARACTER(26);
  IF v_item_amt IS NULL THEN
    RAISE EXCEPTION 'REFUND_ORDER_ITEM_NOT_FOUND' USING ERRCODE = '22023';
  END IF;
  IF (p_payload->>'currency') IS NULL OR (p_payload->>'currency') <> v_ctx->>'currency' THEN
    RAISE EXCEPTION 'REFUND_CURRENCY_MISMATCH' USING ERRCODE = '22023';
  END IF;

  v_occupied := public.gcos_refund_occupancy(v_tenant, v_item_id);
  IF v_occupied + v_amount > v_item_amt THEN
    RAISE EXCEPTION 'REFUND_LIMIT_EXCEEDED_ITEM' USING ERRCODE = '23514';
  END IF;
  IF v_occupied + v_amount > v_principal THEN
    RAISE EXCEPTION 'REFUND_LIMIT_EXCEEDED_PRINCIPAL' USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.refund_request (
    refund_id, tenant_id, order_id, order_item_id, order_no, product_id, buyer_ref,
    amount_minor, principal_minor, currency, reason, status, generation, reserved_minor,
    provider_status, provider_fund_source, ledger_status, idempotency_key,
    is_mock_refund, is_full_refund, cumulative_refund_minor, refund_increment_minor,
    quote_snapshot_jsonb, original_journal_id, authoritative_binding_id,
    ar_outstanding_minor, entitlement_id
  ) VALUES (
    v_refund_id::CHARACTER(26), v_tenant::CHARACTER(26),
    (p_payload->>'orderId')::CHARACTER(26), v_item_id::CHARACTER(26),
    v_ctx->>'orderNo', (p_payload->>'productId')::CHARACTER(26),
    (p_payload->>'buyerRef')::CHARACTER(26),
    v_amount, v_principal, (p_payload->>'currency')::CHARACTER(3),
    p_payload->>'reason', 'REQUESTED', 1, 0,
    'NONE', 'UNKNOWN', 'NOT_ATTEMPTED', v_idem,
    TRUE, COALESCE((p_payload->>'isFullRefund')::BOOLEAN, FALSE),
    0, 0,
    COALESCE(p_payload->'quoteSnapshot', '{}'::jsonb), NULL,
    (p_payload->>'bindingId')::CHARACTER(26),
    COALESCE((p_payload->>'arOutstandingMinor')::BIGINT, 0),
    NULLIF(p_payload->>'entitlementId', '')::CHARACTER(26)
  );

  INSERT INTO public.refund_status_transition (
    transition_id, refund_id, tenant_id, from_status, to_status, actor_type,
    actor_id, reason_code, idempotency_key, from_generation, to_generation
  ) VALUES (
    p_payload->>'transitionId', v_refund_id::CHARACTER(26), v_tenant::CHARACTER(26),
    NULL, 'REQUESTED', 'BUYER', p_payload->>'actorId',
    p_payload->>'reasonCode', v_idem, 0, 1
  );

  INSERT INTO public.refund_audit_log (
    audit_id, refund_id, tenant_id, action, from_status, to_status, actor_type,
    actor_id, reason_code, idempotency_key, request_id
  ) VALUES (
    p_payload->>'auditId', v_refund_id::CHARACTER(26), v_tenant::CHARACTER(26),
    'REQUEST', NULL, 'REQUESTED', 'BUYER', p_payload->>'actorId',
    p_payload->>'reasonCode', v_idem, p_payload->>'requestId'
  );

  RETURN v_refund_id;
END
$_$;


--
-- Name: gcos_refund_list_by_buyer(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_refund_list_by_buyer(p_tenant_id text, p_buyer_ref text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v JSONB;
BEGIN
  PERFORM public.gcos_refund_assert_tenant(p_tenant_id);
  SELECT COALESCE(jsonb_agg(to_jsonb(r) ORDER BY r.created_at DESC), '[]'::jsonb) INTO v
    FROM public.refund_request r
   WHERE r.tenant_id = p_tenant_id::CHARACTER(26) AND r.buyer_ref = p_buyer_ref;
  RETURN v;
END
$$;


--
-- Name: gcos_refund_list_by_tenant(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_refund_list_by_tenant(p_tenant_id text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v JSONB;
BEGIN
  PERFORM public.gcos_refund_assert_tenant(p_tenant_id);
  SELECT COALESCE(jsonb_agg(to_jsonb(r) ORDER BY r.created_at DESC), '[]'::jsonb) INTO v
    FROM public.refund_request r WHERE r.tenant_id = p_tenant_id::CHARACTER(26);
  RETURN v;
END
$$;


--
-- Name: gcos_refund_list_refunds_by_buyer(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_refund_list_refunds_by_buyer(p_buyer_ref text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v JSONB;
BEGIN
  IF p_buyer_ref IS NULL OR length(p_buyer_ref) = 0 OR length(p_buyer_ref) > 64 THEN
    RAISE EXCEPTION 'REFUND_BUYER_REF_INVALID' USING ERRCODE = '22023';
  END IF;
  SELECT COALESCE(jsonb_agg(to_jsonb(r) ORDER BY r.created_at DESC), '[]'::jsonb) INTO v
    FROM public.refund_request r WHERE r.buyer_ref = p_buyer_ref;
  RETURN v;
END
$$;


--
-- Name: gcos_refund_load_order_context(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_refund_load_order_context(p_tenant_id text, p_order_id text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_ctx JSONB;
  v_item JSONB;
  v_ent  JSONB;
  v_journal_id CHAR(26);
  v_buyer_ref TEXT;
  v_quote_id CHAR(26);
  v_quote JSONB;
  v_ent_id CHAR(26);
  v_ent_status TEXT;
  v_signal TEXT := 'NONE';
BEGIN
  PERFORM public.gcos_refund_assert_tenant(p_tenant_id);
  PERFORM public.gcos_refund_assert_ulid(p_order_id, 'orderId');

  SELECT jsonb_build_object(
    'orderId', o.id, 'tenantId', o.tenant_id, 'orderNo', o.order_no,
    'productId', o.product_id, 'orderStatus', o.status,
    'orderAmountMinor', o.amount_minor, 'currency', o.pricing_currency
  ) INTO v_ctx
  FROM public.customer_order o
  WHERE o.id = p_order_id::CHARACTER(26) AND o.tenant_id = p_tenant_id::CHARACTER(26);

  IF v_ctx IS NULL THEN
    RAISE EXCEPTION 'REFUND_ORDER_CONTEXT_NOT_FOUND' USING ERRCODE = '22023';
  END IF;
  IF v_ctx->>'orderStatus' <> 'paid' THEN
    RAISE EXCEPTION 'REFUND_ORDER_NOT_PAID' USING ERRCODE = '22023';
  END IF;

  SELECT jsonb_agg(jsonb_build_object(
    'orderItemId', i.id, 'productId', i.product_id,
    'amountMinor', i.amount_minor, 'currency', i.pricing_currency
  )) INTO v_item
  FROM public.order_item i
  WHERE i.order_id = p_order_id::CHARACTER(26) AND i.tenant_id = p_tenant_id::CHARACTER(26);

  SELECT jsonb_agg(jsonb_build_object(
    'entitlementId', e.id, 'status', e.status
  )) INTO v_ent
  FROM public.delivery_entitlement e
  WHERE e.order_id = p_order_id::CHARACTER(26) AND e.tenant_id = p_tenant_id::CHARACTER(26);

  SELECT e.id, e.status INTO v_ent_id, v_ent_status
  FROM public.delivery_entitlement e
  WHERE e.order_id = p_order_id::CHARACTER(26) AND e.tenant_id = p_tenant_id::CHARACTER(26)
  ORDER BY e.created_at LIMIT 1;

  SELECT a.buyer_ref, a.quote_id INTO v_buyer_ref, v_quote_id
  FROM public.guest_order_trust_anchor a
  WHERE a.order_id = p_order_id::CHARACTER(26) AND a.tenant_id = p_tenant_id::CHARACTER(26)
    AND a.anchor_state = 'ACTIVE'
  ORDER BY a.created_at DESC LIMIT 1;

  IF v_quote_id IS NULL THEN
    SELECT b.quote_id INTO v_quote_id
      FROM public.order_fulfillment_bridge b
     WHERE b.order_id = p_order_id::CHARACTER(26) AND b.tenant_id = p_tenant_id::CHARACTER(26)
     ORDER BY b.created_at DESC LIMIT 1;
  END IF;
  IF v_signal IS NULL THEN v_signal := 'NONE'; END IF;
  SELECT CASE WHEN b.status = 'CANDIDATE' THEN 'CANDIDATE' ELSE 'NONE' END INTO v_signal
  FROM public.order_fulfillment_bridge b
  WHERE b.order_id = p_order_id::CHARACTER(26) AND b.tenant_id = p_tenant_id::CHARACTER(26)
  ORDER BY b.created_at DESC LIMIT 1;

  IF v_quote_id IS NOT NULL THEN
    SELECT jsonb_build_object(
      'quoteId', q.id, 'quoteHash', q.request_hash,
      'productAmountMinor', q.product_amount_minor::TEXT,
      'buyerPlatformFeeMinor', q.buyer_platform_fee_minor::TEXT,
      'merchantCommissionMinor', q.merchant_commission_minor::TEXT,
      'buyerPayableTotalMinor', q.buyer_payable_total_minor::TEXT,
      'merchantNetAmountMinor', q.merchant_net_amount_minor::TEXT,
      'pricingCurrency', q.pricing_currency,
      'transactionCurrency', q.transaction_currency,
      'feePolicyVersion', 1
    ) INTO v_quote
    FROM public.quote q
    WHERE q.id = v_quote_id AND q.tenant_id = p_tenant_id::CHARACTER(26);
  END IF;

  SELECT j.journal_id INTO v_journal_id
  FROM public.journal j
  WHERE j.tenant_id = p_tenant_id::CHARACTER(26)
    AND j.owner_scope = 'TENANT'
    AND j.reversal_of_journal_id IS NULL
  ORDER BY j.posted_at DESC, j.journal_id DESC
  LIMIT 1;

  RETURN v_ctx || jsonb_build_object(
    'buyerRef', v_buyer_ref,
    'items', COALESCE(v_item, '[]'::jsonb),
    'entitlements', COALESCE(v_ent, '[]'::jsonb),
    'entitlementId', v_ent_id,
    'entitlementStatus', v_ent_status,
    'quoteSnapshot', v_quote,
    'arOutstandingMinor', 0,
    'fulfillmentSignal', COALESCE(v_signal, 'NONE'),
    'originalJournalId', v_journal_id
  );
END
$$;


--
-- Name: gcos_refund_load_order_context_v2(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_refund_load_order_context_v2(p_tenant_id text, p_order_id text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_ctx JSONB;
  v_item JSONB;
  v_ent JSONB;
  v_binding JSONB;
  v_evidence_mode TEXT := 'NO_AUTHORITATIVE_BINDING';
  v_buyer_ref TEXT;
  v_quote_id CHAR(26);
  v_quote JSONB;
  v_ent_id CHAR(26);
  v_ent_status TEXT;
  v_signal TEXT := 'NONE';
  v_order_item_id CHAR(26);
  v_journal_id CHAR(26);
BEGIN
  PERFORM public.gcos_refund_assert_tenant(p_tenant_id);
  PERFORM public.gcos_refund_assert_ulid(p_order_id, 'orderId');

  SELECT jsonb_build_object(
    'orderId', o.id, 'tenantId', o.tenant_id, 'orderNo', o.order_no,
    'productId', o.product_id, 'orderStatus', o.status,
    'orderAmountMinor', o.amount_minor, 'currency', o.pricing_currency
  ) INTO v_ctx
  FROM public.customer_order o
  WHERE o.id = p_order_id::CHARACTER(26) AND o.tenant_id = p_tenant_id::CHARACTER(26);

  IF v_ctx IS NULL THEN
    RAISE EXCEPTION 'REFUND_ORDER_CONTEXT_NOT_FOUND' USING ERRCODE = '22023';
  END IF;
  IF v_ctx->>'orderStatus' <> 'paid' THEN
    RAISE EXCEPTION 'REFUND_ORDER_NOT_PAID' USING ERRCODE = '22023';
  END IF;

  SELECT jsonb_agg(jsonb_build_object(
    'orderItemId', i.id, 'productId', i.product_id,
    'amountMinor', i.amount_minor, 'currency', i.pricing_currency
  )), min(i.id)
  INTO v_item, v_order_item_id
  FROM public.order_item i
  WHERE i.order_id = p_order_id::CHARACTER(26) AND i.tenant_id = p_tenant_id::CHARACTER(26);

  SELECT jsonb_agg(jsonb_build_object('entitlementId', e.id, 'status', e.status))
  INTO v_ent
  FROM public.delivery_entitlement e
  WHERE e.order_id = p_order_id::CHARACTER(26) AND e.tenant_id = p_tenant_id::CHARACTER(26);

  SELECT e.id, e.status INTO v_ent_id, v_ent_status
  FROM public.delivery_entitlement e
  WHERE e.order_id = p_order_id::CHARACTER(26) AND e.tenant_id = p_tenant_id::CHARACTER(26)
  ORDER BY e.created_at LIMIT 1;

  SELECT a.buyer_ref INTO v_buyer_ref
  FROM public.guest_order_trust_anchor a
  WHERE a.order_id = p_order_id::CHARACTER(26) AND a.tenant_id = p_tenant_id::CHARACTER(26)
    AND a.anchor_state = 'ACTIVE'
  ORDER BY a.created_at DESC LIMIT 1;

  SELECT b.status INTO v_signal
  FROM public.order_fulfillment_bridge b
  WHERE b.order_id = p_order_id::CHARACTER(26) AND b.tenant_id = p_tenant_id::CHARACTER(26)
  ORDER BY b.created_at DESC LIMIT 1;
  IF v_signal IS DISTINCT FROM 'CANDIDATE' THEN v_signal := 'NONE'; END IF;

  -- The ONLY authoritative evidence source is this order's own binding.
  SELECT to_jsonb(b) INTO v_binding
  FROM public.order_settlement_evidence_binding b
  WHERE b.tenant_id = p_tenant_id::CHARACTER(26)
    AND b.order_id = p_order_id::CHARACTER(26)
    AND b.fact_mode = 'MOCK_ONLY'
    AND b.status = 'ACTIVE';

  IF v_binding IS NOT NULL THEN
    v_evidence_mode := 'MOCK_ONLY_ORDER_BINDING';
    v_quote_id := (v_binding->>'quote_id')::CHARACTER(26);
    v_journal_id := NULL;
  ELSE
    -- Legacy orders: quote may be shown for explanation only; never authoritative.
    SELECT b.quote_id INTO v_quote_id
      FROM public.order_fulfillment_bridge b
     WHERE b.order_id = p_order_id::CHARACTER(26) AND b.tenant_id = p_tenant_id::CHARACTER(26)
     ORDER BY b.created_at DESC LIMIT 1;
    v_journal_id := NULL;
  END IF;

  IF v_quote_id IS NOT NULL THEN
    SELECT jsonb_build_object(
      'quoteId', q.id, 'quoteHash', q.request_hash,
      'productAmountMinor', q.product_amount_minor::TEXT,
      'buyerPlatformFeeMinor', q.buyer_platform_fee_minor::TEXT,
      'merchantCommissionMinor', q.merchant_commission_minor::TEXT,
      'buyerPayableTotalMinor', q.buyer_payable_total_minor::TEXT,
      'merchantNetAmountMinor', q.merchant_net_amount_minor::TEXT,
      'pricingCurrency', q.pricing_currency,
      'transactionCurrency', q.transaction_currency,
      'feePolicyVersion', 1
    ) INTO v_quote
    FROM public.quote q
    WHERE q.id = v_quote_id AND q.tenant_id = p_tenant_id::CHARACTER(26);
  END IF;

  RETURN v_ctx || jsonb_build_object(
    'buyerRef', v_buyer_ref,
    'orderItemId', v_order_item_id,
    'items', COALESCE(v_item, '[]'::jsonb),
    'entitlements', COALESCE(v_ent, '[]'::jsonb),
    'entitlementId', v_ent_id,
    'entitlementStatus', v_ent_status,
    'quoteSnapshot', v_quote,
    'arOutstandingMinor', 0,
    'fulfillmentSignal', COALESCE(v_signal, 'NONE'),
    'originalJournalId', v_journal_id,
    'journalId', v_journal_id,
    'evidenceMode', v_evidence_mode,
    'binding', v_binding,
    'bindingId', v_binding->>'binding_id',
    'bindingEvidenceSha256', v_binding->>'evidence_sha256',
    'paymentEventRef', v_binding->>'payment_event_ref',
    'financialEventId', v_binding->>'financial_event_id'
  );
END
$$;


--
-- Name: gcos_refund_occupancy(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_refund_occupancy(p_tenant_id text, p_order_item_id text) RETURNS bigint
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
  SELECT COALESCE(SUM(amount_minor), 0)::BIGINT
    FROM public.refund_request
   WHERE tenant_id = p_tenant_id::CHARACTER(26)
     AND order_item_id = p_order_item_id
     AND status IN ('APPROVED','PROCESSING','UNKNOWN','SUCCEEDED')
$$;


--
-- Name: gcos_refund_platform_get(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_refund_platform_get(p_refund_id text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v JSONB;
BEGIN
  IF NOT public.gcos_refund_platform_visible() THEN
    RAISE EXCEPTION 'REFUND_PLATFORM_CONTEXT_REQUIRED' USING ERRCODE = '42501';
  END IF;
  SELECT to_jsonb(r) INTO v
    FROM public.refund_request r WHERE r.refund_id = p_refund_id::CHARACTER(26);
  RETURN v;
END
$$;


--
-- Name: gcos_refund_platform_get_v2(text, character); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_refund_platform_get_v2(p_token_hash text, p_refund_id character) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v JSONB;
BEGIN
  PERFORM public.gcos_platform_require(p_token_hash, 'platform:refund:read');
  IF p_refund_id IS NULL OR length(p_refund_id::text) <> 26 THEN
    RAISE EXCEPTION 'REFUND_PLATFORM_CONTEXT_REQUIRED' USING ERRCODE = '42501';
  END IF;
  SELECT jsonb_build_object(
      'refundId', r.refund_id::text,
      'tenantId', r.tenant_id::text,
      'orderId', r.order_id::text,
      'orderNo', r.order_no,
      'amountMinor', r.amount_minor::text,
      'principalMinor', r.principal_minor::text,
      'currency', r.currency::text,
      'status', r.status,
      'generation', r.generation,
      'ledgerStatus', r.ledger_status,
      'providerStatus', r.provider_status,
      'evidenceDigest', r.evidence_digest::text,
      'createdAt', r.created_at::text,
      'updatedAt', r.updated_at::text
    ) INTO v
    FROM public.refund_request r WHERE r.refund_id = p_refund_id;
  RETURN v;
END
$$;


--
-- Name: gcos_refund_platform_list(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_refund_platform_list(p_tenant_id text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v JSONB;
BEGIN
  IF NOT public.gcos_refund_platform_visible() THEN
    RAISE EXCEPTION 'REFUND_PLATFORM_CONTEXT_REQUIRED' USING ERRCODE = '42501';
  END IF;
  SELECT COALESCE(jsonb_agg(to_jsonb(r) ORDER BY r.created_at DESC), '[]'::jsonb) INTO v
    FROM public.refund_request r
   WHERE p_tenant_id IS NULL OR r.tenant_id = p_tenant_id::CHARACTER(26);
  RETURN v;
END
$$;


--
-- Name: gcos_refund_platform_list_v2(text, character, integer, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_refund_platform_list_v2(p_token_hash text, p_tenant_id character DEFAULT NULL::bpchar, p_limit integer DEFAULT 100, p_after text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_cap INT;
  v     JSONB;
BEGIN
  PERFORM public.gcos_platform_require(p_token_hash, 'platform:refund:read');
  v_cap := LEAST(GREATEST(coalesce(p_limit, 100), 1), 500);

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'refundId', r.refund_id::text,
      'tenantId', r.tenant_id::text,
      'orderId', r.order_id::text,
      'orderNo', r.order_no,
      'amountMinor', r.amount_minor::text,
      'principalMinor', r.principal_minor::text,
      'currency', r.currency::text,
      'status', r.status,
      'generation', r.generation,
      'ledgerStatus', r.ledger_status,
      'providerStatus', r.provider_status,
      'evidenceDigest', r.evidence_digest::text,
      'createdAt', r.created_at::text
    ) ORDER BY r.refund_id), '[]'::jsonb)
    INTO v
    FROM (
      SELECT * FROM public.refund_request rr
       WHERE (p_tenant_id IS NULL OR rr.tenant_id = p_tenant_id)
         AND (p_after IS NULL OR rr.refund_id::text > p_after)
       ORDER BY rr.refund_id
       LIMIT v_cap
    ) r;
  RETURN v;
END
$$;


--
-- Name: FUNCTION gcos_refund_platform_list_v2(p_token_hash text, p_tenant_id character, p_limit integer, p_after text); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.gcos_refund_platform_list_v2(p_token_hash text, p_tenant_id character, p_limit integer, p_after text) IS 'Token-hash gated refund reader v2; 0025 reader signatures are unchanged.';


--
-- Name: gcos_refund_platform_visible(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_refund_platform_visible() RETURNS boolean
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_session TEXT := session_user;
BEGIN
  IF current_setting('app.refund_platform', true) IS DISTINCT FROM '1' THEN
    RETURN FALSE;
  END IF;
  RETURN EXISTS (
    SELECT 1
      FROM pg_catalog.pg_auth_members m
      JOIN pg_catalog.pg_roles r ON r.oid = m.roleid
      JOIN pg_catalog.pg_roles s ON s.oid = m.member
     WHERE r.rolname = 'gcos_refund_platform_reader'
       AND s.rolname = v_session
  );
END
$$;


--
-- Name: FUNCTION gcos_refund_platform_visible(); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.gcos_refund_platform_visible() IS 'Fail-closed platform context: session_user membership plus app.refund_platform=1.';


--
-- Name: gcos_refund_record_evidence(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_refund_record_evidence(p_payload jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $_$
DECLARE
  v_tenant TEXT := p_payload->>'tenantId';
  v_key    TEXT := p_payload->>'idempotencyKey';
  v_refund TEXT := p_payload->>'refundId';
  v_ref    TEXT := p_payload->>'providerRefundReference';
  v_digest TEXT := p_payload->>'evidenceSha256';
  v_first  TEXT;
  v_bound_refund TEXT;
BEGIN
  PERFORM public.gcos_refund_assert_tenant(v_tenant);
  IF v_key IS NULL OR v_ref IS NULL OR v_digest IS NULL
     OR v_digest !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'REFUND_EVIDENCE_INPUT_INVALID' USING ERRCODE = '22023';
  END IF;

  SELECT first_evidence_sha256, refund_id INTO v_first, v_bound_refund
    FROM public.refund_evidence_identity
   WHERE tenant_id = v_tenant::CHARACTER(26) AND idempotency_key = v_key;

  IF FOUND THEN
    IF v_first = v_digest THEN
      RETURN jsonb_build_object(
        'outcome', 'DUPLICATE_NOOP', 'refundId', v_bound_refund, 'firstDigest', v_first);
    END IF;
    -- Same key, different digest: never mutate the first digest; emit conflict.
    INSERT INTO public.refund_audit_log (
      audit_id, refund_id, tenant_id, action, actor_type, actor_id,
      reason_code, evidence_sha256, idempotency_key
    ) VALUES (
      p_payload->>'auditId', v_bound_refund, v_tenant::CHARACTER(26),
      'EVIDENCE_CONFLICT', 'PLATFORM', p_payload->>'actorId',
      'EVENT_ID_CONFLICT', v_digest::CHARACTER(64), v_key
    );
    RETURN jsonb_build_object(
      'outcome', 'EVENT_ID_CONFLICT', 'refundId', v_bound_refund, 'firstDigest', v_first);
  END IF;

  INSERT INTO public.refund_evidence_identity (
    tenant_id, idempotency_key, refund_id, provider_refund_reference, first_evidence_sha256
  ) VALUES (
    v_tenant::CHARACTER(26), v_key, v_refund::CHARACTER(26), v_ref, v_digest::CHARACTER(64)
  );
  RETURN jsonb_build_object(
    'outcome', 'FIRST_RECORDED', 'refundId', v_refund, 'firstDigest', v_digest);
END
$_$;


--
-- Name: gcos_refund_resolve_order_tenant(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_refund_resolve_order_tenant(p_order_id text) RETURNS text
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_tenant TEXT;
BEGIN
  PERFORM public.gcos_refund_assert_ulid(p_order_id, 'orderId');
  SELECT tenant_id::TEXT INTO v_tenant
    FROM public.customer_order WHERE id = p_order_id::CHARACTER(26);
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'REFUND_ORDER_CONTEXT_NOT_FOUND' USING ERRCODE = '22023';
  END IF;
  RETURN v_tenant;
END
$$;


--
-- Name: gcos_refund_resolve_refund_tenant(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_refund_resolve_refund_tenant(p_refund_id text) RETURNS text
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_tenant TEXT;
BEGIN
  PERFORM public.gcos_refund_assert_ulid(p_refund_id, 'refundId');
  SELECT tenant_id::TEXT INTO v_tenant
    FROM public.refund_request WHERE refund_id = p_refund_id::CHARACTER(26);
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'REFUND_NOT_FOUND' USING ERRCODE = '22023';
  END IF;
  RETURN v_tenant;
END
$$;


--
-- Name: gcos_refund_transition(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_refund_transition(p_payload jsonb) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_tenant    TEXT := p_payload->>'tenantId';
  v_refund_id TEXT := p_payload->>'refundId';
  v_from      TEXT;
  v_to        TEXT := p_payload->>'toStatus';
  v_gen       INT := (p_payload->>'generation')::INT;
  v_new_gen   INT;
  v_amount    BIGINT;
  v_item      TEXT;
  v_occ       BIGINT;
  v_item_amt  BIGINT;
  v_principal BIGINT;
  v_manual    BOOLEAN;
  v_occupies  BOOLEAN;
  v_actor     TEXT := p_payload->>'actorType';
  v_platform  BOOLEAN;
BEGIN
  PERFORM public.gcos_refund_assert_tenant(v_tenant);
  v_platform := public.gcos_refund_platform_visible();

  SELECT status, generation, amount_minor, order_item_id, principal_minor
    INTO v_from, v_gen, v_amount, v_item, v_principal
    FROM public.refund_request
   WHERE refund_id = v_refund_id::CHARACTER(26)
     AND tenant_id = v_tenant::CHARACTER(26)
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'REFUND_NOT_FOUND' USING ERRCODE = '22023';
  END IF;
  IF v_gen <> (p_payload->>'generation')::INT THEN
    RAISE EXCEPTION 'REFUND_GENERATION_CONFLICT' USING ERRCODE = '40001';
  END IF;

  SELECT manual_only, occupies_credit INTO v_manual, v_occupies
    FROM public.refund_allowed_transition
   WHERE from_status = v_from AND to_status = v_to;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'REFUND_ILLEGAL_TRANSITION: % -> %', v_from, v_to USING ERRCODE = '23514';
  END IF;
  IF v_manual AND NOT v_platform THEN
    RAISE EXCEPTION 'REFUND_PLATFORM_ONLY_TRANSITION' USING ERRCODE = '42501';
  END IF;

  IF v_occupies THEN
    SELECT amount_minor INTO v_item_amt
      FROM public.order_item
     WHERE id = v_item::CHARACTER(26) AND tenant_id = v_tenant::CHARACTER(26);
    -- Exclude this refund's own current occupancy: a state advance from
    -- APPROVED->PROCESSING->SUCCEEDED must not double-count the same amount.
    -- Only *other* occupying refunds constrain the candidate.
    SELECT COALESCE(SUM(amount_minor), 0) INTO v_occ
      FROM public.refund_request
     WHERE tenant_id = v_tenant::CHARACTER(26)
       AND order_item_id = v_item
       AND refund_id <> v_refund_id::CHARACTER(26)
       AND status IN ('APPROVED','PROCESSING','UNKNOWN','SUCCEEDED');
    IF v_occ + v_amount > v_item_amt OR v_occ + v_amount > v_principal THEN
      RAISE EXCEPTION 'REFUND_LIMIT_EXCEEDED_ON_TRANSITION' USING ERRCODE = '23514';
    END IF;
  END IF;

  v_new_gen := v_gen + 1;
  UPDATE public.refund_request
     SET status = v_to,
         generation = v_new_gen,
         reserved_minor = CASE
           WHEN v_to IN ('APPROVED','PROCESSING','UNKNOWN') THEN amount_minor
           ELSE 0 END,
         updated_at = now()
   WHERE refund_id = v_refund_id::CHARACTER(26) AND tenant_id = v_tenant::CHARACTER(26);

  INSERT INTO public.refund_status_transition (
    transition_id, refund_id, tenant_id, from_status, to_status, actor_type,
    actor_id, reason_code, evidence_sha256, idempotency_key, from_generation, to_generation
  ) VALUES (
    p_payload->>'transitionId', v_refund_id::CHARACTER(26), v_tenant::CHARACTER(26),
    v_from, v_to, v_actor, p_payload->>'actorId', p_payload->>'reasonCode',
    NULLIF(p_payload->>'evidenceSha256', '')::CHARACTER(64),
    p_payload->>'idempotencyKey', v_gen, v_new_gen
  );

  INSERT INTO public.refund_audit_log (
    audit_id, refund_id, tenant_id, action, from_status, to_status, actor_type,
    actor_id, reason_code, evidence_sha256, idempotency_key, request_id
  ) VALUES (
    p_payload->>'auditId', v_refund_id::CHARACTER(26), v_tenant::CHARACTER(26),
    p_payload->>'action', v_from, v_to, v_actor, p_payload->>'actorId',
    p_payload->>'reasonCode', NULLIF(p_payload->>'evidenceSha256', '')::CHARACTER(64),
    p_payload->>'idempotencyKey', p_payload->>'requestId'
  );

  RETURN v_new_gen;
END
$$;


--
-- Name: gcos_refund_update_metadata(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_refund_update_metadata(p_payload jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_tenant TEXT := p_payload->>'tenantId';
  v_id     TEXT := p_payload->>'refundId';
  v_gen    INT := (p_payload->>'generation')::INT;
BEGIN
  PERFORM public.gcos_refund_assert_tenant(v_tenant);
  UPDATE public.refund_request
     SET provider_status = COALESCE(p_payload->>'providerStatus', provider_status),
         provider_refund_reference = COALESCE(
           NULLIF(p_payload->>'providerRefundReference', ''), provider_refund_reference),
         provider_fund_source = COALESCE(p_payload->>'providerFundSource', provider_fund_source),
         ledger_status = COALESCE(p_payload->>'ledgerStatus', ledger_status),
         ledger_journal_id = COALESCE(
           NULLIF(p_payload->>'ledgerJournalId', '')::CHARACTER(26), ledger_journal_id),
         evidence_digest = COALESCE(
           NULLIF(p_payload->>'evidenceDigest', '')::CHARACTER(64), evidence_digest),
         cumulative_refund_minor = COALESCE(
           (p_payload->>'cumulativeRefundMinor')::BIGINT, cumulative_refund_minor),
         refund_increment_minor = COALESCE(
           (p_payload->>'refundIncrementMinor')::BIGINT, refund_increment_minor),
         entitlement_revoked = COALESCE(
           (p_payload->>'entitlementRevoked')::BOOLEAN, entitlement_revoked),
         updated_at = now()
   WHERE refund_id = v_id::CHARACTER(26)
     AND tenant_id = v_tenant::CHARACTER(26)
     AND generation = v_gen;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'REFUND_METADATA_GENERATION_CONFLICT' USING ERRCODE = '40001';
  END IF;
END
$$;


--
-- Name: gcos_sync_public_store_index(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_sync_public_store_index() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  DELETE FROM public_store_index
   WHERE store_id = NEW.id OR (TG_OP = 'UPDATE' AND slug = OLD.slug);
  IF NEW.deleted_at IS NULL THEN
    INSERT INTO public_store_index (slug, store_id, tenant_id, is_public, updated_at)
    VALUES (NEW.slug, NEW.id, NEW.tenant_id, NEW.is_public, now())
    ON CONFLICT (slug) DO UPDATE SET
      store_id  = EXCLUDED.store_id,
      tenant_id = EXCLUDED.tenant_id,
      is_public = EXCLUDED.is_public,
      updated_at = now();
  END IF;
  RETURN NEW;
END;
$$;


--
-- Name: gcos_sync_public_website_index(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_sync_public_website_index() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_website_id CHAR(26);
BEGIN
  IF TG_TABLE_NAME = 'website_publish' THEN
    v_website_id := COALESCE(NEW.website_id, OLD.website_id);
  ELSE
    v_website_id := COALESCE(NEW.id, OLD.id);
  END IF;

  DELETE FROM public_website_index WHERE website_id = v_website_id;

  -- Insert only when the site is live AND published with a valid release.
  -- Otherwise the deleted state remains => anonymous access is 404 (fail-closed).
  INSERT INTO public_website_index
    (slug, website_id, tenant_id, current_release_id, is_public, updated_at)
  SELECT w.slug, w.id, w.tenant_id, p.current_release_id, TRUE, now()
    FROM website w
    JOIN website_publish p ON p.website_id = w.id
   WHERE w.id = v_website_id
     AND w.deleted_at IS NULL
     AND p.status = 'published'
     AND p.current_release_id IS NOT NULL;

  RETURN COALESCE(NEW, OLD);
END;
$$;


--
-- Name: gcos_tenant_id(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_tenant_id() RETURNS character
    LANGUAGE sql STABLE
    AS $$
  SELECT NULLIF(current_setting('app.tenant_id', true), '')::character(26);
$$;


--
-- Name: gcos_tenant_is_active(character); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_tenant_is_active(p_tenant_id character) RETURNS boolean
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1 FROM tenant t
     WHERE t.id = p_tenant_id AND t.status = 'active' AND t.deleted_at IS NULL
  );
$$;


--
-- Name: gcos_user_id(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_user_id() RETURNS character
    LANGUAGE sql STABLE
    AS $$
  SELECT NULLIF(current_setting('app.user_id', true), '')::character(26);
$$;


--
-- Name: gcos_user_primary_tenant_id(character); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_user_primary_tenant_id(p_user_id character) RETURNS character
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE v_tenant CHAR(26);
BEGIN
  SELECT m.tenant_id INTO v_tenant
    FROM public.membership m
   WHERE m.user_id = p_user_id
   ORDER BY m.created_at, m.tenant_id
   LIMIT 1;
  RETURN v_tenant;
END
$$;


--
-- Name: FUNCTION gcos_user_primary_tenant_id(p_user_id character); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.gcos_user_primary_tenant_id(p_user_id character) IS 'Phase 14: deterministic primary tenant for MFA recovery; DEFINER read of membership, returns tenant id only.';


--
-- Name: gcos_website_immutable_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_website_immutable_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  RAISE EXCEPTION 'IMMUTABLE_ROW: % rows are append-only and cannot be modified',
    TG_TABLE_NAME
    USING ERRCODE = 'check_violation';
END;
$$;


--
-- Name: gcos_website_template_immutable_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_website_template_immutable_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  RAISE EXCEPTION 'IMMUTABLE_ROW: website_template rows are append-only'
    USING ERRCODE = 'check_violation';
END;
$$;


--
-- Name: account_lifecycle; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.account_lifecycle (
    tenant_id text NOT NULL,
    user_id text NOT NULL,
    state text NOT NULL,
    export_id text,
    export_expires_at timestamp with time zone,
    export_token_hash text,
    legal_hold boolean DEFAULT false NOT NULL,
    retention_basis text,
    closure_requested_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT account_lifecycle_state_check CHECK ((state = ANY (ARRAY['ACTIVE'::text, 'EXPORT_REQUESTED'::text, 'CLOSURE_REQUESTED'::text, 'VERIFIED'::text, 'GRACE'::text, 'CLOSED'::text, 'RETAINED'::text, 'PURGED_ELIGIBLE'::text])))
);

ALTER TABLE ONLY public.account_lifecycle FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE account_lifecycle; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.account_lifecycle IS 'Phase 7 account lifecycle request state. Excludes statutory deadlines; permanent delete never executed by this table.';


--
-- Name: account_lifecycle_audit; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.account_lifecycle_audit (
    id text NOT NULL,
    tenant_id text NOT NULL,
    user_id text NOT NULL,
    at timestamp with time zone DEFAULT now() NOT NULL,
    actor_id text NOT NULL,
    actor_scope text NOT NULL,
    action text NOT NULL,
    from_state text NOT NULL,
    to_state text NOT NULL,
    reason text,
    CONSTRAINT account_lifecycle_audit_actor_scope_check CHECK ((actor_scope = ANY (ARRAY['MERCHANT'::text, 'PLATFORM'::text, 'SYSTEM'::text])))
);

ALTER TABLE ONLY public.account_lifecycle_audit FORCE ROW LEVEL SECURITY;


--
-- Name: account_mapping_policy; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.account_mapping_policy (
    policy_id character(26) NOT NULL,
    policy_version integer NOT NULL,
    event_type text NOT NULL,
    source_domain text NOT NULL,
    fee_responsibility text,
    debit_account_code text NOT NULL,
    credit_account_code text NOT NULL,
    currency_scope text DEFAULT 'TRANSACTION'::text NOT NULL,
    status text NOT NULL,
    effective_from timestamp with time zone NOT NULL,
    effective_to timestamp with time zone,
    requires_reason boolean DEFAULT false NOT NULL,
    created_by character(26),
    approved_by character(26),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT account_mapping_policy_period_chk CHECK (((effective_to IS NULL) OR (effective_to > effective_from))),
    CONSTRAINT account_mapping_policy_policy_version_check CHECK ((policy_version > 0)),
    CONSTRAINT account_mapping_policy_source_domain_check CHECK ((source_domain = ANY (ARRAY['ORDER'::text, 'PAYMENT'::text, 'REFUND'::text, 'PROVIDER'::text, 'SETTLEMENT'::text, 'FEE'::text, 'RECONCILIATION'::text]))),
    CONSTRAINT account_mapping_policy_status_check CHECK ((status = ANY (ARRAY['DRAFT'::text, 'ENABLED'::text, 'DISABLED'::text, 'HISTORY'::text, 'OBSERVATION_ONLY'::text])))
);


--
-- Name: app_session; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.app_session (
    id character(26) NOT NULL,
    user_id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    token_hash text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    revoked_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    refresh_token_hash text,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    replaced_by character(26)
);


--
-- Name: TABLE app_session; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.app_session IS 'Server-side session; stores token hash only (PRD AUTH-003).';


--
-- Name: app_user; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.app_user (
    id character(26) NOT NULL,
    email text NOT NULL,
    password_hash text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    consent_tos_version text,
    consent_privacy_version text,
    consent_language text,
    consent_at timestamp with time zone,
    email_verified_at timestamp with time zone,
    failed_login_attempts integer DEFAULT 0 NOT NULL,
    locked_until timestamp with time zone
);


--
-- Name: TABLE app_user; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.app_user IS 'Global identity (PRD AUTH-001). No tenant_id, no RLS.';


--
-- Name: approved_currency; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.approved_currency (
    code character varying(3) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by character(26) NOT NULL,
    revoked_at timestamp with time zone,
    CONSTRAINT approved_currency_code_check CHECK (((code)::text ~ '^[A-Z]{3}$'::text))
);


--
-- Name: auth_security_event; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.auth_security_event (
    id character(26) NOT NULL,
    user_id character(26),
    event_type text NOT NULL,
    actor_id character(26),
    tenant_id character(26),
    ip_hash text,
    result text NOT NULL,
    reason text,
    request_id text,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: TABLE auth_security_event; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.auth_security_event IS 'Append-only account/security event log. No password/token/signed-URL/PAN columns by design; actor/action/result/reason/request-id captured.';


--
-- Name: buyer_audit_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.buyer_audit_log (
    id character(26) NOT NULL,
    actor_buyer_ref text,
    action_type text NOT NULL,
    target_type text NOT NULL,
    target_id text NOT NULL,
    result text NOT NULL,
    reason text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT buyer_audit_log_result_chk CHECK ((result = ANY (ARRAY['success'::text, 'failed'::text, 'conflict'::text])))
);


--
-- Name: buyer_cart_access; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.buyer_cart_access (
    cart_id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    buyer_session_id character(26) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: TABLE buyer_cart_access; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.buyer_cart_access IS 'Phase 17: server-written cart_id -> tenant_id / buyer_session_id anchor for guest Buyer Cart reads. Opaque ULIDs only; no RLS bypass and no client-supplied tenant.';


--
-- Name: buyer_claim_rate; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.buyer_claim_rate (
    scope text NOT NULL,
    scope_key text NOT NULL,
    bucket_start timestamp with time zone NOT NULL,
    count integer DEFAULT 1 NOT NULL,
    CONSTRAINT buyer_claim_rate_count_chk CHECK (((count > 0) AND (count <= 100))),
    CONSTRAINT buyer_claim_rate_scope_chk CHECK ((scope = ANY (ARRAY['order'::text, 'ip'::text])))
);


--
-- Name: buyer_identity_link; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.buyer_identity_link (
    id character(26) NOT NULL,
    app_user_id character(26) NOT NULL,
    buyer_ref text NOT NULL,
    verified_at timestamp with time zone NOT NULL,
    verification_method text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT buyer_identity_link_method_chk CHECK ((verification_method = ANY (ARRAY['EMAIL_CODE'::text, 'CLAIM_TOKEN'::text]))),
    CONSTRAINT buyer_identity_link_ref_chk CHECK ((buyer_ref ~ '^guest_[0-9A-HJKMNP-TV-Z]{26}$'::text))
);


--
-- Name: buyer_session; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.buyer_session (
    id character(26) NOT NULL,
    token_hash character(64) NOT NULL,
    csrf_hash character(64) NOT NULL,
    buyer_ref text NOT NULL,
    app_user_id character(26),
    email text,
    email_verified_at timestamp with time zone,
    risk_state text DEFAULT 'active'::text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    revoked_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT buyer_session_csrf_hash_chk CHECK ((csrf_hash ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT buyer_session_ref_chk CHECK ((buyer_ref ~ '^guest_[0-9A-HJKMNP-TV-Z]{26}$'::text)),
    CONSTRAINT buyer_session_risk_chk CHECK ((risk_state = ANY (ARRAY['active'::text, 'review'::text, 'blocked'::text]))),
    CONSTRAINT buyer_session_token_hash_chk CHECK ((token_hash ~ '^[0-9a-f]{64}$'::text))
);


--
-- Name: cart; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.cart (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    store_id character(26) NOT NULL,
    buyer_ref text NOT NULL,
    quote_id character(26) NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    version bigint DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT cart_status_check CHECK ((status = ANY (ARRAY['active'::text, 'checked_out'::text, 'cancelled'::text]))),
    CONSTRAINT cart_version_check CHECK (((version > 0) AND (version <= '9007199254740991'::bigint)))
);

ALTER TABLE ONLY public.cart FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE cart; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.cart IS 'MVP-05 S2 single-merchant cart header. RLS FORCE. Quote is a reference, not a credential.';


--
-- Name: cart_item; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.cart_item (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    cart_id character(26) NOT NULL,
    product_id character(26) NOT NULL,
    store_id character(26) NOT NULL,
    quantity integer NOT NULL,
    unit_amount_minor bigint NOT NULL,
    pricing_currency character(3) NOT NULL,
    name_snapshot text NOT NULL,
    description_snapshot text,
    version bigint DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT cart_item_pricing_currency_check CHECK ((pricing_currency ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT cart_item_quantity_check CHECK (((quantity >= 1) AND (quantity <= 99))),
    CONSTRAINT cart_item_unit_amount_minor_check CHECK (((unit_amount_minor >= 0) AND (unit_amount_minor <= '9007199254740991'::bigint))),
    CONSTRAINT cart_item_version_check CHECK (((version > 0) AND (version <= '9007199254740991'::bigint)))
);

ALTER TABLE ONLY public.cart_item FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE cart_item; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.cart_item IS 'MVP-05 S2 cart item with server-side price/name snapshots. RLS FORCE.';


--
-- Name: checkout_attempt; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.checkout_attempt (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    buyer_ref text NOT NULL,
    idempotency_key text NOT NULL,
    fingerprint character(64) NOT NULL,
    quote_id character(26) NOT NULL,
    cart_id character(26) NOT NULL,
    cart_version bigint NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    order_id character(26),
    order_no text,
    result_digest character(64),
    error_code text,
    expires_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT checkout_attempt_cart_version_chk CHECK (((cart_version > 0) AND (cart_version <= '9007199254740991'::bigint))),
    CONSTRAINT checkout_attempt_fingerprint_chk CHECK ((fingerprint ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT checkout_attempt_order_pair_chk CHECK ((((order_id IS NULL) AND (order_no IS NULL)) OR ((order_id IS NOT NULL) AND (order_no IS NOT NULL)))),
    CONSTRAINT checkout_attempt_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'succeeded'::text, 'failed'::text, 'conflict'::text, 'abandoned'::text]))),
    CONSTRAINT checkout_attempt_succeeded_chk CHECK (((status <> 'succeeded'::text) OR ((order_id IS NOT NULL) AND (result_digest IS NOT NULL))))
);

ALTER TABLE ONLY public.checkout_attempt FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE checkout_attempt; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.checkout_attempt IS 'MVP-05 S4 D-4: business idempotency scope (buyer_ref,idempotency_key)+fingerprint. No default pending timeout. No hard delete.';


--
-- Name: COLUMN checkout_attempt.expires_at; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.checkout_attempt.expires_at IS 'D-4 pending recovery window. No default value; auto-resume is fail-closed until a frozen timeout is configured.';


--
-- Name: claim_token; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.claim_token (
    id character(26) NOT NULL,
    token_hash character(64) NOT NULL,
    code_hash character(64) NOT NULL,
    buyer_ref text NOT NULL,
    order_no text NOT NULL,
    attempt_count integer DEFAULT 0 NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    code_expires_at timestamp with time zone NOT NULL,
    used_at timestamp with time zone,
    revoked_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT claim_token_attempt_chk CHECK (((attempt_count >= 0) AND (attempt_count <= 5))),
    CONSTRAINT claim_token_code_hash_chk CHECK ((code_hash ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT claim_token_hash_chk CHECK ((token_hash ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT claim_token_order_chk CHECK (((length(order_no) >= 1) AND (length(order_no) <= 128))),
    CONSTRAINT claim_token_ref_chk CHECK ((buyer_ref ~ '^guest_[0-9A-HJKMNP-TV-Z]{26}$'::text)),
    CONSTRAINT claim_token_ttl_chk CHECK (((code_expires_at > created_at) AND (code_expires_at <= expires_at) AND (expires_at > created_at)))
);


--
-- Name: customer_order; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.customer_order (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    order_no text NOT NULL,
    store_id character(26) NOT NULL,
    product_id character(26) NOT NULL,
    status text DEFAULT 'pending_payment'::text NOT NULL,
    buyer_email text NOT NULL,
    amount_minor bigint NOT NULL,
    pricing_currency character(3) NOT NULL,
    product_name_snapshot text NOT NULL,
    product_desc_snapshot text,
    is_mock_payment boolean DEFAULT true NOT NULL,
    paid_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT customer_order_amount_minor_check CHECK (((amount_minor >= 0) AND (amount_minor <= '9007199254740991'::bigint))),
    CONSTRAINT customer_order_order_no_check CHECK ((order_no ~ '^GC-[0-9]{8}-[A-Z0-9]{8}$'::text)),
    CONSTRAINT customer_order_pricing_currency_check CHECK ((pricing_currency ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT customer_order_status_check CHECK ((status = ANY (ARRAY['pending_payment'::text, 'paid'::text, 'cancelled'::text, 'payment_failed'::text])))
);

ALTER TABLE ONLY public.customer_order FORCE ROW LEVEL SECURITY;


--
-- Name: delivery_entitlement; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.delivery_entitlement (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    order_id character(26) NOT NULL,
    order_item_id character(26) NOT NULL,
    file_id character(26) NOT NULL,
    buyer_email text NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT delivery_entitlement_status_check CHECK ((status = ANY (ARRAY['active'::text, 'revoked'::text])))
);

ALTER TABLE ONLY public.delivery_entitlement FORCE ROW LEVEL SECURITY;


--
-- Name: email_verification_token; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.email_verification_token (
    id character(26) NOT NULL,
    user_id character(26) NOT NULL,
    email text NOT NULL,
    token_hash text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    used_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: entitlement_revoke_task; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.entitlement_revoke_task (
    task_id character(26) NOT NULL,
    refund_id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    order_id character(26) NOT NULL,
    entitlement_id character(26),
    state text DEFAULT 'PENDING'::text NOT NULL,
    generation integer DEFAULT 1 NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    lease_owner text,
    lease_until timestamp with time zone,
    evidence_sha256 character(64),
    last_error_code text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT entitlement_revoke_task_attempts_check CHECK ((attempts >= 0)),
    CONSTRAINT entitlement_revoke_task_generation_check CHECK ((generation >= 1)),
    CONSTRAINT entitlement_revoke_task_state_check CHECK ((state = ANY (ARRAY['PENDING'::text, 'IN_PROGRESS'::text, 'DONE'::text, 'DEAD_LETTER'::text])))
);

ALTER TABLE ONLY public.entitlement_revoke_task FORCE ROW LEVEL SECURITY;


--
-- Name: event_conflict_record; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.event_conflict_record (
    conflict_id text NOT NULL,
    tenant_id character(26) NOT NULL,
    provider text NOT NULL,
    external_event_id text NOT NULL,
    first_digest character(64) NOT NULL,
    conflict_digest character(64) NOT NULL,
    reason text NOT NULL,
    created_at_ms bigint NOT NULL,
    CONSTRAINT event_conflict_digests_chk CHECK (((first_digest ~ '^[0-9a-f]{64}$'::text) AND (conflict_digest ~ '^[0-9a-f]{64}$'::text)))
);

ALTER TABLE ONLY public.event_conflict_record FORCE ROW LEVEL SECURITY;


--
-- Name: fee_line; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fee_line (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    quote_id character(26) NOT NULL,
    fee_type text NOT NULL,
    policy_id character(26) NOT NULL,
    policy_version integer NOT NULL,
    rate_bps integer NOT NULL,
    amount_minor bigint NOT NULL,
    currency character varying(3) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT fee_line_amount_minor_check CHECK (((amount_minor >= 0) AND (amount_minor <= '9007199254740991'::bigint))),
    CONSTRAINT fee_line_currency_check CHECK (((currency)::text ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT fee_line_fee_type_check CHECK ((fee_type = ANY (ARRAY['buyer_platform_fee'::text, 'merchant_commission'::text]))),
    CONSTRAINT fee_line_rate_bps_check CHECK (((rate_bps >= 0) AND (rate_bps <= 10000)))
);

ALTER TABLE ONLY public.fee_line FORCE ROW LEVEL SECURITY;


--
-- Name: fee_policy_global; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fee_policy_global (
    id character(26) NOT NULL,
    fee_type text NOT NULL,
    version integer NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    rate_bps integer DEFAULT 0 NOT NULL,
    effective_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT fee_policy_global_fee_type_check CHECK ((fee_type = ANY (ARRAY['buyer_platform_fee'::text, 'merchant_commission'::text]))),
    CONSTRAINT fee_policy_global_rate_bps_check CHECK (((rate_bps >= 0) AND (rate_bps <= 10000))),
    CONSTRAINT fee_policy_global_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'enabled'::text, 'disabled'::text, 'history'::text]))),
    CONSTRAINT fee_policy_global_version_check CHECK ((version > 0))
);


--
-- Name: fee_policy_region; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fee_policy_region (
    id character(26) NOT NULL,
    region_code character(2) NOT NULL,
    fee_type text NOT NULL,
    version integer NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    rate_bps integer DEFAULT 0 NOT NULL,
    effective_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT fee_policy_region_fee_type_check CHECK ((fee_type = ANY (ARRAY['buyer_platform_fee'::text, 'merchant_commission'::text]))),
    CONSTRAINT fee_policy_region_rate_bps_check CHECK (((rate_bps >= 0) AND (rate_bps <= 10000))),
    CONSTRAINT fee_policy_region_region_code_check CHECK ((region_code ~ '^[A-Z]{2}$'::text)),
    CONSTRAINT fee_policy_region_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'enabled'::text, 'disabled'::text, 'history'::text]))),
    CONSTRAINT fee_policy_region_version_check CHECK ((version > 0))
);


--
-- Name: file_object; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.file_object (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    owner_user_id character(26) NOT NULL,
    object_key text NOT NULL,
    purpose text NOT NULL,
    filename text NOT NULL,
    content_type text NOT NULL,
    size_bytes bigint NOT NULL,
    sha256 character(64),
    status text DEFAULT 'pending'::text NOT NULL,
    scan_status text DEFAULT 'pending'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    upload_attempt integer DEFAULT 1 NOT NULL,
    incoming_version_id text,
    final_object_key text,
    final_version_id text,
    final_sha256 character(64),
    final_size_bytes bigint,
    scan_engine_version text,
    scan_signature_version text,
    scan_result_detail text,
    scan_job_id text,
    scanned_at timestamp with time zone,
    CONSTRAINT file_object_purpose_check CHECK ((purpose = ANY (ARRAY['product_cover'::text, 'digital_delivery'::text]))),
    CONSTRAINT file_object_scan_status_check CHECK ((scan_status = ANY (ARRAY['pending'::text, 'scanning'::text, 'clean'::text, 'infected'::text, 'error'::text, 'skipped'::text]))),
    CONSTRAINT file_object_size_bytes_check CHECK (((size_bytes > 0) AND (size_bytes <= 52428800))),
    CONSTRAINT file_object_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'quarantined'::text, 'scanning'::text, 'available'::text, 'blocked'::text, 'failed'::text])))
);

ALTER TABLE ONLY public.file_object FORCE ROW LEVEL SECURITY;


--
-- Name: financial_account; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.financial_account (
    account_id character(26) NOT NULL,
    code text NOT NULL,
    name text NOT NULL,
    account_type text NOT NULL,
    normal_balance text NOT NULL,
    posting_enabled boolean NOT NULL,
    requires_reason boolean DEFAULT false NOT NULL,
    status text NOT NULL,
    policy_version integer NOT NULL,
    effective_from timestamp with time zone NOT NULL,
    effective_to timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT financial_account_account_type_check CHECK ((account_type = ANY (ARRAY['ASSET'::text, 'LIABILITY'::text, 'EQUITY'::text, 'REVENUE'::text, 'CONTRA_REVENUE'::text, 'EXPENSE'::text, 'CLEARING'::text, 'MEMO_OBSERVATION'::text]))),
    CONSTRAINT financial_account_memo_no_posting_chk CHECK (((account_type <> 'MEMO_OBSERVATION'::text) OR (posting_enabled = false))),
    CONSTRAINT financial_account_normal_balance_check CHECK ((normal_balance = ANY (ARRAY['DEBIT'::text, 'CREDIT'::text, 'NONE'::text]))),
    CONSTRAINT financial_account_normal_balance_chk CHECK ((((account_type = 'MEMO_OBSERVATION'::text) AND (normal_balance = 'NONE'::text)) OR ((account_type <> 'MEMO_OBSERVATION'::text) AND (normal_balance = ANY (ARRAY['DEBIT'::text, 'CREDIT'::text]))))),
    CONSTRAINT financial_account_period_chk CHECK (((effective_to IS NULL) OR (effective_to > effective_from))),
    CONSTRAINT financial_account_policy_version_check CHECK ((policy_version > 0)),
    CONSTRAINT financial_account_status_check CHECK ((status = ANY (ARRAY['DRAFT'::text, 'ENABLED'::text, 'DISABLED'::text, 'HISTORY'::text])))
);


--
-- Name: financial_audit_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.financial_audit_log (
    audit_id character(26) NOT NULL,
    owner_scope text NOT NULL,
    tenant_id character(26),
    actor_id character(26),
    action text NOT NULL,
    target_table text NOT NULL,
    target_id text NOT NULL,
    before_digest character(64),
    after_digest character(64),
    reason_code text,
    policy_version integer,
    request_id text,
    recorded_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT financial_audit_log_owner_scope_check CHECK ((owner_scope = ANY (ARRAY['TENANT'::text, 'PLATFORM'::text]))),
    CONSTRAINT financial_audit_scope_chk CHECK ((((owner_scope = 'TENANT'::text) AND (tenant_id IS NOT NULL)) OR ((owner_scope = 'PLATFORM'::text) AND (tenant_id IS NULL))))
);

ALTER TABLE ONLY public.financial_audit_log FORCE ROW LEVEL SECURITY;


--
-- Name: financial_event; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.financial_event (
    event_id character(26) NOT NULL,
    owner_scope text NOT NULL,
    tenant_id character(26),
    event_type text NOT NULL,
    source_domain text NOT NULL,
    external_reference text,
    idempotency_scope text NOT NULL,
    idempotency_key text NOT NULL,
    request_hash character(64) NOT NULL,
    first_digest character(64) NOT NULL,
    amount_minor bigint NOT NULL,
    currency character(3) NOT NULL,
    source_currency character(3),
    settlement_currency character(3),
    fx_rate text,
    fx_provider text,
    fx_timestamp timestamp with time zone,
    rounding_delta bigint,
    effective_at timestamp with time zone NOT NULL,
    recorded_at timestamp with time zone DEFAULT now() NOT NULL,
    policy_version integer NOT NULL,
    payload_sha256 character(64) NOT NULL,
    recorded_state text NOT NULL,
    CONSTRAINT financial_event_amount_minor_check CHECK (((amount_minor >= 0) AND (amount_minor <= '9007199254740991'::bigint))),
    CONSTRAINT financial_event_currency_check CHECK ((currency ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT financial_event_owner_scope_check CHECK ((owner_scope = ANY (ARRAY['TENANT'::text, 'PLATFORM'::text]))),
    CONSTRAINT financial_event_recorded_state_check CHECK ((recorded_state = ANY (ARRAY['OBSERVED'::text, 'NEEDS_REVIEW'::text]))),
    CONSTRAINT financial_event_scope_chk CHECK ((((owner_scope = 'TENANT'::text) AND (tenant_id IS NOT NULL)) OR ((owner_scope = 'PLATFORM'::text) AND (tenant_id IS NULL)))),
    CONSTRAINT financial_event_source_domain_check CHECK ((source_domain = ANY (ARRAY['ORDER'::text, 'PAYMENT'::text, 'REFUND'::text, 'PROVIDER'::text, 'SETTLEMENT'::text, 'FEE'::text, 'RECONCILIATION'::text])))
);

ALTER TABLE ONLY public.financial_event FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE financial_event; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.financial_event IS 'Immutable financial fact. Current state is derived from append-only financial_event_state_transition.';


--
-- Name: financial_event_state_transition; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.financial_event_state_transition (
    transition_id character(26) NOT NULL,
    event_id character(26) NOT NULL,
    owner_scope text NOT NULL,
    tenant_id character(26),
    state text NOT NULL,
    reason_code text,
    evidence_ref text,
    recorded_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT financial_event_state_transition_owner_scope_check CHECK ((owner_scope = ANY (ARRAY['TENANT'::text, 'PLATFORM'::text]))),
    CONSTRAINT financial_event_state_transition_state_check CHECK ((state = ANY (ARRAY['OBSERVED'::text, 'POSTED'::text, 'REVERSED'::text, 'SUPERSEDED'::text, 'CANCELLED'::text, 'NEEDS_REVIEW'::text]))),
    CONSTRAINT financial_event_transition_scope_chk CHECK ((((owner_scope = 'TENANT'::text) AND (tenant_id IS NOT NULL)) OR ((owner_scope = 'PLATFORM'::text) AND (tenant_id IS NULL))))
);

ALTER TABLE ONLY public.financial_event_state_transition FORCE ROW LEVEL SECURITY;


--
-- Name: financial_idempotency; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.financial_idempotency (
    id character(26) NOT NULL,
    scope text NOT NULL,
    tenant_id character(26),
    idempotency_key text NOT NULL,
    request_hash character(64) NOT NULL,
    first_event_id character(26) NOT NULL,
    first_journal_id character(26),
    outcome text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT financial_idempotency_outcome_check CHECK ((outcome = ANY (ARRAY['INSERTED'::text, 'DUPLICATE_NOOP'::text, 'FINANCIAL_IDEMPOTENCY_CONFLICT'::text, 'NEEDS_REVIEW'::text])))
);

ALTER TABLE ONLY public.financial_idempotency FORCE ROW LEVEL SECURITY;


--
-- Name: financial_observation; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.financial_observation (
    observation_id character(26) NOT NULL,
    owner_scope text NOT NULL,
    tenant_id character(26),
    account_code text NOT NULL,
    source_event_id character(26) NOT NULL,
    amount_minor bigint,
    currency character(3),
    provider_reference text,
    payload_sha256 character(64) NOT NULL,
    observed_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT financial_observation_amount_minor_check CHECK ((amount_minor >= 0)),
    CONSTRAINT financial_observation_memo_chk CHECK ((account_code ~~ '9%'::text)),
    CONSTRAINT financial_observation_owner_scope_check CHECK ((owner_scope = ANY (ARRAY['TENANT'::text, 'PLATFORM'::text]))),
    CONSTRAINT financial_observation_scope_chk CHECK ((((owner_scope = 'TENANT'::text) AND (tenant_id IS NOT NULL)) OR ((owner_scope = 'PLATFORM'::text) AND (tenant_id IS NULL))))
);

ALTER TABLE ONLY public.financial_observation FORCE ROW LEVEL SECURITY;


--
-- Name: financial_operation; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.financial_operation (
    operation_id character(26) NOT NULL,
    owner_scope text NOT NULL,
    tenant_id character(26),
    idempotency_key text NOT NULL,
    status text NOT NULL,
    expected_generation integer NOT NULL,
    active_attempt_id text,
    result_digest character(64),
    last_error text,
    completed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT financial_operation_expected_generation_check CHECK ((expected_generation >= 1)),
    CONSTRAINT financial_operation_owner_scope_check CHECK ((owner_scope = ANY (ARRAY['TENANT'::text, 'PLATFORM'::text]))),
    CONSTRAINT financial_operation_scope_chk CHECK ((((owner_scope = 'TENANT'::text) AND (tenant_id IS NOT NULL)) OR ((owner_scope = 'PLATFORM'::text) AND (tenant_id IS NULL)))),
    CONSTRAINT financial_operation_status_check CHECK ((status = ANY (ARRAY['IN_PROGRESS'::text, 'CONFIRMED_COMMITTED'::text, 'CONFIRMED_ROLLED_BACK'::text, 'UNKNOWN'::text])))
);

ALTER TABLE ONLY public.financial_operation FORCE ROW LEVEL SECURITY;


--
-- Name: financial_reversal_state; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.financial_reversal_state (
    original_journal_id character(26) NOT NULL,
    currency character(3) NOT NULL,
    fee_type text NOT NULL,
    owner_scope text NOT NULL,
    tenant_id character(26),
    rcum bigint NOT NULL,
    rbprev bigint NOT NULL,
    rmprev bigint NOT NULL,
    provider_evidence_digest character(64) NOT NULL,
    generation integer NOT NULL,
    rounding_delta_scaled_b bigint NOT NULL,
    rounding_delta_scaled_m bigint NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT financial_reversal_state_currency_check CHECK ((currency ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT financial_reversal_state_fee_type_check CHECK ((fee_type = ANY (ARRAY['BUYER_FEE'::text, 'MERCHANT_COMMISSION'::text]))),
    CONSTRAINT financial_reversal_state_generation_check CHECK ((generation >= 1)),
    CONSTRAINT financial_reversal_state_owner_scope_check CHECK ((owner_scope = ANY (ARRAY['TENANT'::text, 'PLATFORM'::text]))),
    CONSTRAINT financial_reversal_state_rbprev_check CHECK ((rbprev >= 0)),
    CONSTRAINT financial_reversal_state_rcum_check CHECK ((rcum >= 0)),
    CONSTRAINT financial_reversal_state_rmprev_check CHECK ((rmprev >= 0)),
    CONSTRAINT financial_reversal_state_scope_chk CHECK ((((owner_scope = 'TENANT'::text) AND (tenant_id IS NOT NULL)) OR ((owner_scope = 'PLATFORM'::text) AND (tenant_id IS NULL))))
);

ALTER TABLE ONLY public.financial_reversal_state FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE financial_reversal_state; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.financial_reversal_state IS 'Cumulative refund state; update is fenced by generation and locked before journal.';


--
-- Name: guest_order_trust_anchor; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.guest_order_trust_anchor (
    id character(26) NOT NULL,
    order_id character(26) NOT NULL,
    order_no text NOT NULL,
    tenant_id character(26) NOT NULL,
    buyer_ref text NOT NULL,
    created_app_user_id character(26),
    email_digest character(64) NOT NULL,
    email_verified boolean DEFAULT false NOT NULL,
    source_channel text NOT NULL,
    quote_id character(26),
    checkout_attempt_id character(26),
    anchor_digest character(64) NOT NULL,
    anchor_state text DEFAULT 'ACTIVE'::text NOT NULL,
    revocation_reason text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    revoked_at timestamp with time zone,
    CONSTRAINT guest_order_trust_anchor_digest_chk CHECK ((anchor_digest ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT guest_order_trust_anchor_email_digest_chk CHECK ((email_digest ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT guest_order_trust_anchor_lifecycle_chk CHECK ((((anchor_state = 'ACTIVE'::text) AND (revoked_at IS NULL) AND (revocation_reason IS NULL)) OR ((anchor_state = 'REVOKED'::text) AND (revoked_at IS NOT NULL) AND (revocation_reason IS NOT NULL)))),
    CONSTRAINT guest_order_trust_anchor_order_no_chk CHECK ((order_no ~ '^GC-[0-9]{8}-[A-Z0-9]{8}$'::text)),
    CONSTRAINT guest_order_trust_anchor_ref_chk CHECK ((buyer_ref ~ '^guest_[0-9A-HJKMNP-TV-Z]{26}$'::text)),
    CONSTRAINT guest_order_trust_anchor_source_chk CHECK ((((source_channel = 'QUOTE_CHECKOUT'::text) AND (quote_id IS NOT NULL)) OR ((source_channel = 'PUBLIC_BUYER_ORDER'::text) AND (quote_id IS NULL)))),
    CONSTRAINT guest_order_trust_anchor_state_chk CHECK ((anchor_state = ANY (ARRAY['ACTIVE'::text, 'REVOKED'::text])))
);


--
-- Name: TABLE guest_order_trust_anchor; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.guest_order_trust_anchor IS 'MVP-05 S5 order-side immutable Guest Principal trust anchor. Precise-key domain; no direct gcos_app DML; no hard delete.';


--
-- Name: identity_access_audit; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.identity_access_audit (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    actor_ref character(26) NOT NULL,
    action text NOT NULL,
    object_id character(26),
    case_id character(26),
    purpose text,
    result text NOT NULL,
    policy_version integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT identity_audit_action_chk CHECK ((action = ANY (ARRAY['VIEW'::text, 'DOWNLOAD'::text, 'EXPORT'::text, 'VERIFY'::text, 'DELETE_REQUEST'::text]))),
    CONSTRAINT identity_audit_result_chk CHECK ((result = ANY (ARRAY['ALLOWED_METADATA'::text, 'DENIED_BY_POLICY'::text, 'NOT_SUPPORTED_IN_SOURCE_IMPL'::text, 'REQUESTED'::text])))
);

ALTER TABLE ONLY public.identity_access_audit FORCE ROW LEVEL SECURITY;


--
-- Name: identity_case; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.identity_case (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    type text NOT NULL,
    subject_type text NOT NULL,
    subject_id character(26) NOT NULL,
    state text NOT NULL,
    policy_version integer DEFAULT 1 NOT NULL,
    evidence_ids text[] DEFAULT '{}'::text[] NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT identity_case_policy_chk CHECK ((policy_version >= 1)),
    CONSTRAINT identity_case_subject_chk CHECK ((subject_type = ANY (ARRAY['ENTITY'::text, 'PERSON'::text]))),
    CONSTRAINT identity_case_type_chk CHECK ((type = ANY (ARRAY['KYB'::text, 'KYC'::text])))
);

ALTER TABLE ONLY public.identity_case FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE identity_case; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.identity_case IS 'KYB/KYC manual review case; state transitions are append-only in identity_review_history.';


--
-- Name: identity_decision; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.identity_decision (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    case_id character(26) NOT NULL,
    outcome text NOT NULL,
    reason_code text,
    actor_ref character(26) NOT NULL,
    policy_version integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT identity_decision_outcome_chk CHECK ((outcome = ANY (ARRAY['APPROVED'::text, 'REJECTED'::text, 'NEEDS_INFO'::text, 'VERIFIED'::text, 'WITHDRAWN'::text])))
);

ALTER TABLE ONLY public.identity_decision FORCE ROW LEVEL SECURITY;


--
-- Name: identity_encrypted_object; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.identity_encrypted_object (
    object_id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    case_id character(26) NOT NULL,
    purpose text NOT NULL,
    object_ref text NOT NULL,
    sha256 character(64) NOT NULL,
    size_bytes integer NOT NULL,
    content_type text NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    policy_version integer DEFAULT 1 NOT NULL,
    status text DEFAULT 'METADATA_RECORDED'::text NOT NULL,
    iv bytea,
    auth_tag bytea,
    ciphertext bytea,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT identity_object_envelope_chk CHECK ((((status = 'METADATA_RECORDED'::text) AND (iv IS NULL) AND (auth_tag IS NULL) AND (ciphertext IS NULL)) OR ((status = 'STORED_ENCRYPTED'::text) AND (octet_length(iv) = 12) AND (octet_length(auth_tag) = 16) AND (octet_length(ciphertext) > 0)) OR (status = 'DELETE_REQUESTED'::text))),
    CONSTRAINT identity_object_purpose_chk CHECK ((purpose = ANY (ARRAY['KYB_VERIFICATION'::text, 'KYC_VERIFICATION'::text, 'RISK_REVIEW'::text]))),
    CONSTRAINT identity_object_ref_chk CHECK ((object_ref ~~ 'identity-db://%'::text)),
    CONSTRAINT identity_object_sha_chk CHECK ((sha256 ~ '^[0-9a-fA-F]{64}$'::text)),
    CONSTRAINT identity_object_size_chk CHECK ((size_bytes > 0)),
    CONSTRAINT identity_object_status_chk CHECK ((status = ANY (ARRAY['METADATA_RECORDED'::text, 'STORED_ENCRYPTED'::text, 'DELETE_REQUESTED'::text]))),
    CONSTRAINT identity_object_type_chk CHECK ((content_type = ANY (ARRAY['application/json'::text, 'application/pdf'::text, 'image/png'::text, 'image/jpeg'::text])))
);

ALTER TABLE ONLY public.identity_encrypted_object FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE identity_encrypted_object; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.identity_encrypted_object IS 'AES-256-GCM ciphertext with SHA-256 checksum; object_ref is never a public URL.';


--
-- Name: identity_entity; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.identity_entity (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    subject_type text DEFAULT 'ENTITY'::text NOT NULL,
    legal_name text NOT NULL,
    registration_number text,
    country_code character(2) NOT NULL,
    registered_address text NOT NULL,
    contact_email text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT identity_entity_country_chk CHECK ((country_code ~ '^[A-Z]{2}$'::text)),
    CONSTRAINT identity_entity_name_chk CHECK (((length(legal_name) >= 1) AND (length(legal_name) <= 160))),
    CONSTRAINT identity_entity_subject_chk CHECK ((subject_type = ANY (ARRAY['ENTITY'::text, 'SOLE_PROPRIETOR'::text, 'INDIVIDUAL_CREATOR'::text])))
);

ALTER TABLE ONLY public.identity_entity FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE identity_entity; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.identity_entity IS 'Merchant / sole proprietor / individual creator subject profile. No payment capability.';


--
-- Name: identity_evidence; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.identity_evidence (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    case_id character(26) NOT NULL,
    document_type text NOT NULL,
    object_id character(26) NOT NULL,
    object_ref text NOT NULL,
    sha256 character(64) NOT NULL,
    size_bytes integer NOT NULL,
    content_type text NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    policy_version integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT identity_evidence_sha_chk CHECK ((sha256 ~ '^[0-9a-fA-F]{64}$'::text)),
    CONSTRAINT identity_evidence_size_chk CHECK ((size_bytes > 0))
);

ALTER TABLE ONLY public.identity_evidence FORCE ROW LEVEL SECURITY;


--
-- Name: identity_kyb_submission; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.identity_kyb_submission (
    tenant_id character(26) NOT NULL,
    entity_id character(26) NOT NULL,
    case_id character(26) NOT NULL,
    review_state text NOT NULL,
    submission_count integer DEFAULT 1 NOT NULL,
    last_submitted_at timestamp with time zone NOT NULL,
    last_submission_note text,
    last_evidence_sha256 character(64) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT identity_kyb_count_chk CHECK ((submission_count >= 1)),
    CONSTRAINT identity_kyb_sha_chk CHECK ((last_evidence_sha256 ~ '^[0-9a-fA-F]{64}$'::text)),
    CONSTRAINT identity_kyb_state_chk CHECK ((review_state = ANY (ARRAY['NOT_SUBMITTED'::text, 'PENDING'::text, 'APPROVED'::text, 'REJECTED'::text, 'NEEDS_INFO'::text])))
);

ALTER TABLE ONLY public.identity_kyb_submission FORCE ROW LEVEL SECURITY;


--
-- Name: identity_person; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.identity_person (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    display_name text NOT NULL,
    nationality character(2),
    masked_birth_date text,
    external_subject_ref text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT identity_person_masked_birth_chk CHECK (((masked_birth_date IS NULL) OR (masked_birth_date ~ '^(\d{4}-\*\*|\*\*\*\*-\*\*)$'::text))),
    CONSTRAINT identity_person_name_chk CHECK (((length(display_name) >= 1) AND (length(display_name) <= 120)))
);

ALTER TABLE ONLY public.identity_person FORCE ROW LEVEL SECURITY;


--
-- Name: identity_person_relationship; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.identity_person_relationship (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    entity_id character(26) NOT NULL,
    person_id character(26) NOT NULL,
    role text NOT NULL,
    scope text,
    valid_from date,
    valid_to date,
    status text DEFAULT 'ACTIVE'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT identity_relationship_role_chk CHECK ((role = ANY (ARRAY['UBO'::text, 'DIRECTOR'::text, 'LEGAL_REPRESENTATIVE'::text, 'AUTHORIZED_REPRESENTATIVE'::text, 'CONTROL_PERSON'::text, 'OTHER'::text]))),
    CONSTRAINT identity_relationship_status_chk CHECK ((status = ANY (ARRAY['ACTIVE'::text, 'INACTIVE'::text, 'EXPIRED'::text]))),
    CONSTRAINT identity_relationship_window_chk CHECK (((valid_to IS NULL) OR (valid_from IS NULL) OR (valid_to >= valid_from)))
);

ALTER TABLE ONLY public.identity_person_relationship FORCE ROW LEVEL SECURITY;


--
-- Name: identity_review_history; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.identity_review_history (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    case_id character(26) NOT NULL,
    action text NOT NULL,
    from_state text,
    to_state text,
    actor_ref character(26) NOT NULL,
    reason_code text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT identity_history_action_chk CHECK ((action = ANY (ARRAY['MERCHANT_SUBMITTED'::text, 'MERCHANT_SUPPLEMENTED'::text, 'MERCHANT_APPEALED'::text, 'PLATFORM_NEEDS_INFO'::text, 'PLATFORM_APPROVED'::text, 'PLATFORM_REJECTED'::text, 'KYC_OPENED'::text, 'KYC_SUBMITTED'::text, 'KYC_SUPPLEMENTED'::text, 'KYC_APPEALED'::text, 'KYC_NEEDS_INFO'::text, 'KYC_VERIFIED'::text, 'KYC_REJECTED'::text, 'KYC_EXPIRED'::text, 'KYC_SUSPENDED'::text, 'KYC_WITHDRAWN'::text])))
);

ALTER TABLE ONLY public.identity_review_history FORCE ROW LEVEL SECURITY;


--
-- Name: journal; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.journal (
    journal_id character(26) NOT NULL,
    owner_scope text NOT NULL,
    tenant_id character(26),
    journal_type text NOT NULL,
    currency character(3) NOT NULL,
    business_date date NOT NULL,
    posted_at timestamp with time zone DEFAULT now() NOT NULL,
    source_event_id character(26) NOT NULL,
    reversal_of_journal_id character(26),
    idempotency_scope text NOT NULL,
    idempotency_key text NOT NULL,
    journal_digest character(64) NOT NULL,
    CONSTRAINT journal_currency_check CHECK ((currency ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT journal_owner_scope_check CHECK ((owner_scope = ANY (ARRAY['TENANT'::text, 'PLATFORM'::text]))),
    CONSTRAINT journal_scope_chk CHECK ((((owner_scope = 'TENANT'::text) AND (tenant_id IS NOT NULL)) OR ((owner_scope = 'PLATFORM'::text) AND (tenant_id IS NULL))))
);

ALTER TABLE ONLY public.journal FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE journal; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.journal IS 'Immutable balanced journal. MEMO_OBSERVATION accounts never enter journal_line.';


--
-- Name: journal_line; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.journal_line (
    line_id character(26) NOT NULL,
    journal_id character(26) NOT NULL,
    owner_scope text NOT NULL,
    tenant_id character(26),
    line_no integer NOT NULL,
    account_id character(26) NOT NULL,
    direction text NOT NULL,
    amount_minor bigint NOT NULL,
    currency character(3) NOT NULL,
    fee_type text,
    tax_code text,
    memo text,
    source_reference text,
    CONSTRAINT journal_line_amount_minor_check CHECK (((amount_minor > 0) AND (amount_minor <= '9007199254740991'::bigint))),
    CONSTRAINT journal_line_currency_check CHECK ((currency ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT journal_line_direction_check CHECK ((direction = ANY (ARRAY['DEBIT'::text, 'CREDIT'::text]))),
    CONSTRAINT journal_line_line_no_check CHECK ((line_no > 0)),
    CONSTRAINT journal_line_owner_scope_check CHECK ((owner_scope = ANY (ARRAY['TENANT'::text, 'PLATFORM'::text]))),
    CONSTRAINT journal_line_scope_chk CHECK ((((owner_scope = 'TENANT'::text) AND (tenant_id IS NOT NULL)) OR ((owner_scope = 'PLATFORM'::text) AND (tenant_id IS NULL))))
);

ALTER TABLE ONLY public.journal_line FORCE ROW LEVEL SECURITY;


--
-- Name: ledger_recovery_task; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ledger_recovery_task (
    task_id character(26) NOT NULL,
    operation_id character(26) NOT NULL,
    owner_scope text NOT NULL,
    tenant_id character(26),
    task_type text NOT NULL,
    state text NOT NULL,
    generation integer DEFAULT 1 NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    lease_owner text,
    lease_until timestamp with time zone,
    last_error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ledger_recovery_task_owner_scope_check CHECK ((owner_scope = ANY (ARRAY['TENANT'::text, 'PLATFORM'::text]))),
    CONSTRAINT ledger_recovery_task_scope_chk CHECK ((((owner_scope = 'TENANT'::text) AND (tenant_id IS NOT NULL)) OR ((owner_scope = 'PLATFORM'::text) AND (tenant_id IS NULL)))),
    CONSTRAINT ledger_recovery_task_state_check CHECK ((state = ANY (ARRAY['PENDING'::text, 'IN_PROGRESS'::text, 'DONE'::text, 'DEAD_LETTER'::text]))),
    CONSTRAINT ledger_recovery_task_task_type_check CHECK ((task_type = ANY (ARRAY['UNKNOWN_RECOVERY'::text, 'POSTING_RETRY'::text, 'RECONCILIATION'::text])))
);

ALTER TABLE ONLY public.ledger_recovery_task FORCE ROW LEVEL SECURITY;


--
-- Name: membership; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.membership (
    tenant_id character(26) NOT NULL,
    user_id character(26) NOT NULL,
    role public.membership_role DEFAULT 'MERCHANT_OWNER'::public.membership_role NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.membership FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE membership; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.membership IS 'Server-side authorization root, unique(tenant_id,user_id).';


--
-- Name: merchant_entity_binding; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.merchant_entity_binding (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    entity_id character(26) NOT NULL,
    status text NOT NULL,
    source text DEFAULT 'INTERNAL_SIMULATION'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT merchant_entity_binding_source_check CHECK ((source = 'INTERNAL_SIMULATION'::text)),
    CONSTRAINT merchant_entity_binding_status_check CHECK ((status = ANY (ARRAY['ACTIVE'::text, 'INACTIVE'::text])))
);

ALTER TABLE ONLY public.merchant_entity_binding FORCE ROW LEVEL SECURITY;


--
-- Name: merchant_invitation; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.merchant_invitation (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    email text NOT NULL,
    role text NOT NULL,
    inviter_id character(26) NOT NULL,
    invitee_identity_ref character(26),
    token_hash character(64) NOT NULL,
    status text DEFAULT 'PENDING'::text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    responded_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT merchant_invitation_email_check CHECK (((length(email) >= 3) AND (length(email) <= 254))),
    CONSTRAINT merchant_invitation_expiry_chk CHECK ((expires_at > created_at)),
    CONSTRAINT merchant_invitation_role_check CHECK ((role = ANY (ARRAY['MERCHANT_STAFF'::text, 'MERCHANT_FINANCE'::text]))),
    CONSTRAINT merchant_invitation_status_check CHECK ((status = ANY (ARRAY['PENDING'::text, 'ACCEPTED'::text, 'REVOKED'::text, 'EXPIRED'::text, 'CANCELLED'::text]))),
    CONSTRAINT merchant_invitation_token_hash_check CHECK ((token_hash ~ '^[0-9a-f]{64}$'::text))
);

ALTER TABLE ONLY public.merchant_invitation FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE merchant_invitation; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.merchant_invitation IS 'Phase31 merchant team invitation state. Identity refs point to public.app_user; no merchant-domain identity table exists. membership.role is unchanged.';


--
-- Name: COLUMN merchant_invitation.invitee_identity_ref; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.merchant_invitation.invitee_identity_ref IS 'Existing app_user identity, populated on acceptance; pending email-only invitations may leave it NULL.';


--
-- Name: COLUMN merchant_invitation.token_hash; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.merchant_invitation.token_hash IS 'SHA-256 of the one-time invitation token; plaintext is never stored.';


--
-- Name: merchant_invitation_event; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.merchant_invitation_event (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    invitation_id character(26) NOT NULL,
    event text NOT NULL,
    from_status text,
    to_status text NOT NULL,
    actor_ref character(26) NOT NULL,
    reason text,
    occurred_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT merchant_invitation_event_event_check CHECK ((event = ANY (ARRAY['CREATE'::text, 'RESEND'::text, 'ACCEPT'::text, 'REVOKE'::text, 'EXPIRE'::text, 'CANCEL'::text]))),
    CONSTRAINT merchant_invitation_event_from_status_check CHECK (((from_status IS NULL) OR (from_status = ANY (ARRAY['PENDING'::text, 'ACCEPTED'::text, 'REVOKED'::text, 'EXPIRED'::text, 'CANCELLED'::text])))),
    CONSTRAINT merchant_invitation_event_to_status_check CHECK ((to_status = ANY (ARRAY['PENDING'::text, 'ACCEPTED'::text, 'REVOKED'::text, 'EXPIRED'::text, 'CANCELLED'::text])))
);

ALTER TABLE ONLY public.merchant_invitation_event FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE merchant_invitation_event; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.merchant_invitation_event IS 'Append-only invitation lifecycle events. gcos_app has SELECT/INSERT only; UPDATE/DELETE rejected by guard trigger.';


--
-- Name: merchant_onboarding; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.merchant_onboarding (
    tenant_id character(26) NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    legal_name text,
    business_type text,
    country_code text,
    public_profile jsonb DEFAULT '{}'::jsonb NOT NULL,
    sensitive_ref text,
    submitted_at timestamp with time zone,
    version integer DEFAULT 1 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT merchant_onboarding_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'submitted'::text, 'under_review'::text, 'more_info'::text, 'approved'::text, 'rejected'::text, 'suspended'::text, 'appeal'::text])))
);

ALTER TABLE ONLY public.merchant_onboarding FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE merchant_onboarding; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.merchant_onboarding IS 'Merchant onboarding draft/submission with public/sensitive separation; review transitions recorded in append-only merchant_onboarding_event.';


--
-- Name: merchant_onboarding_event; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.merchant_onboarding_event (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    from_status text,
    to_status text NOT NULL,
    actor_id character(26) NOT NULL,
    reason text NOT NULL,
    evidence_ref text,
    version integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.merchant_onboarding_event FORCE ROW LEVEL SECURITY;


--
-- Name: merchant_operating_config; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.merchant_operating_config (
    tenant_id character(26) NOT NULL,
    config jsonb DEFAULT '{}'::jsonb NOT NULL,
    version bigint DEFAULT 1 NOT NULL,
    updated_by character(26) NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT merchant_operating_config_config_check CHECK ((jsonb_typeof(config) = 'object'::text)),
    CONSTRAINT merchant_operating_config_version_check CHECK ((version >= 1))
);

ALTER TABLE ONLY public.merchant_operating_config FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE merchant_operating_config; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.merchant_operating_config IS 'Per-tenant operating configuration document with application-managed optimistic version. No payment/ledger fields.';


--
-- Name: COLUMN merchant_operating_config.version; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.merchant_operating_config.version IS 'Optimistic lock: writer must match the expected version in WHERE and increment by one; no DB trigger mutates it.';


--
-- Name: COLUMN merchant_operating_config.updated_by; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.merchant_operating_config.updated_by IS 'Existing public.app_user identity that performed the last write; no merchant-domain identity table exists.';


--
-- Name: merchant_permission; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.merchant_permission (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    permission_key text NOT NULL,
    description text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT merchant_permission_permission_key_check CHECK ((permission_key ~ '^[a-z][a-z0-9_.:-]{1,63}$'::text))
);

ALTER TABLE ONLY public.merchant_permission FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE merchant_permission; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.merchant_permission IS 'Capability strings for merchant UI/API authorization only; no payment, refund or ledger capability is defined here.';


--
-- Name: merchant_permission_audit; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.merchant_permission_audit (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    actor_id character(26) NOT NULL,
    actor_role text NOT NULL,
    action text NOT NULL,
    result text NOT NULL,
    resource text,
    request_id text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT merchant_permission_audit_result_check CHECK ((result = ANY (ARRAY['ALLOWED'::text, 'DENIED'::text])))
);

ALTER TABLE ONLY public.merchant_permission_audit FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE merchant_permission_audit; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.merchant_permission_audit IS 'Append-only merchant authorization decisions. Role comes from live DB membership, never from client input.';


--
-- Name: merchant_profile; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.merchant_profile (
    tenant_id character(26) NOT NULL,
    display_name text NOT NULL,
    contact_email text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.merchant_profile FORCE ROW LEVEL SECURITY;


--
-- Name: merchant_provider_binding; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.merchant_provider_binding (
    binding_id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    gcos_merchant_id character(26) NOT NULL,
    provider_id text NOT NULL,
    provider_account_id text NOT NULL,
    status text DEFAULT 'DRAFT'::text NOT NULL,
    environment text DEFAULT 'SANDBOX'::text NOT NULL,
    effective_at timestamp with time zone,
    approved_by text,
    evidence_sha256 text,
    version integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT merchant_provider_binding_environment_check CHECK ((environment = ANY (ARRAY['SANDBOX'::text, 'LIVE'::text]))),
    CONSTRAINT merchant_provider_binding_provider_check CHECK ((provider_id = 'airwallex'::text)),
    CONSTRAINT merchant_provider_binding_status_check CHECK ((status = ANY (ARRAY['DRAFT'::text, 'ACTIVE'::text, 'SUSPENDED'::text, 'RETIRED'::text])))
);

ALTER TABLE ONLY public.merchant_provider_binding FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE merchant_provider_binding; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.merchant_provider_binding IS 'Explicit merchant-level Provider binding. A transaction must resolve its binding before creation; payment failure/retry must not switch Provider or payee.';


--
-- Name: merchant_review; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.merchant_review (
    tenant_id character(26) NOT NULL,
    state public.merchant_review_state DEFAULT 'NOT_SUBMITTED'::public.merchant_review_state NOT NULL,
    reason_code text,
    reviewer_user_id character(26),
    reviewed_at timestamp with time zone,
    policy_version integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.merchant_review FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE merchant_review; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.merchant_review IS 'Independent KYB review state. APPROVED never auto-activates tenant.status.';


--
-- Name: merchant_role; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.merchant_role (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    role_key text NOT NULL,
    display_name text NOT NULL,
    description text,
    is_system boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT merchant_role_display_name_check CHECK (((length(display_name) >= 1) AND (length(display_name) <= 120))),
    CONSTRAINT merchant_role_role_key_check CHECK (((role_key = ANY (ARRAY['MERCHANT_OWNER'::text, 'MERCHANT_STAFF'::text, 'MERCHANT_FINANCE'::text])) OR (role_key ~ '^[A-Z][A-Z0-9_]{2,63}$'::text)))
);

ALTER TABLE ONLY public.merchant_role FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE merchant_role; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.merchant_role IS 'Additive per-tenant RBAC role catalogue. membership.role from 0001 stays the frozen authoritative role enum; this table does not redefine it.';


--
-- Name: COLUMN merchant_role.role_key; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.merchant_role.role_key IS 'MERCHANT_OWNER/STAFF/FINANCE mirror 0001 values; extra keys are additive custom roles and never mutate membership.role.';


--
-- Name: merchant_role_permission; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.merchant_role_permission (
    tenant_id character(26) NOT NULL,
    role_id character(26) NOT NULL,
    permission_id character(26) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.merchant_role_permission FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE merchant_role_permission; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.merchant_role_permission IS 'Role-to-capability mapping. DELETE is granted only for revoking a mapping; no identity rows are stored here.';


--
-- Name: merchant_subscription; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.merchant_subscription (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    plan_id text NOT NULL,
    plan_version text NOT NULL,
    features jsonb DEFAULT '[]'::jsonb NOT NULL,
    entitlements jsonb DEFAULT '[]'::jsonb NOT NULL,
    usage_limits jsonb DEFAULT '{}'::jsonb NOT NULL,
    allow_pause boolean DEFAULT true NOT NULL,
    allow_downgrade boolean DEFAULT false NOT NULL,
    state text NOT NULL,
    effective_from timestamp with time zone NOT NULL,
    expires_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT merchant_subscription_entitlements_check CHECK ((jsonb_typeof(entitlements) = 'array'::text)),
    CONSTRAINT merchant_subscription_expiry_ck CHECK (((expires_at IS NULL) OR (expires_at > effective_from))),
    CONSTRAINT merchant_subscription_features_check CHECK ((jsonb_typeof(features) = 'array'::text)),
    CONSTRAINT merchant_subscription_plan_id_check CHECK (((length(plan_id) >= 1) AND (length(plan_id) <= 64))),
    CONSTRAINT merchant_subscription_plan_version_check CHECK (((length(plan_version) >= 1) AND (length(plan_version) <= 32))),
    CONSTRAINT merchant_subscription_state_check CHECK ((state = ANY (ARRAY['TRIALING'::text, 'ACTIVE'::text, 'PAUSED'::text, 'EXPIRED'::text, 'CANCELED'::text]))),
    CONSTRAINT merchant_subscription_usage_limits_check CHECK ((jsonb_typeof(usage_limits) = 'object'::text))
);

ALTER TABLE ONLY public.merchant_subscription FORCE ROW LEVEL SECURITY;


--
-- Name: merchant_subscription_event; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.merchant_subscription_event (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    subscription_id character(26) NOT NULL,
    event text NOT NULL,
    from_state text,
    to_state text NOT NULL,
    actor_ref text NOT NULL,
    reason text,
    occurred_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT merchant_subscription_event_actor_ref_check CHECK (((length(actor_ref) >= 1) AND (length(actor_ref) <= 120))),
    CONSTRAINT merchant_subscription_event_event_check CHECK ((event = ANY (ARRAY['CREATE'::text, 'ACTIVATE'::text, 'PAUSE'::text, 'RESUME'::text, 'CANCEL'::text, 'EXPIRE'::text]))),
    CONSTRAINT merchant_subscription_event_from_state_check CHECK (((from_state IS NULL) OR (from_state = ANY (ARRAY['TRIALING'::text, 'ACTIVE'::text, 'PAUSED'::text, 'EXPIRED'::text, 'CANCELED'::text])))),
    CONSTRAINT merchant_subscription_event_to_state_check CHECK ((to_state = ANY (ARRAY['TRIALING'::text, 'ACTIVE'::text, 'PAUSED'::text, 'EXPIRED'::text, 'CANCELED'::text])))
);

ALTER TABLE ONLY public.merchant_subscription_event FORCE ROW LEVEL SECURITY;


--
-- Name: mfa_enrollment; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mfa_enrollment (
    id character(26) NOT NULL,
    user_id character(26) NOT NULL,
    secret_cipher text NOT NULL,
    secret_iv text NOT NULL,
    secret_tag text NOT NULL,
    enabled boolean DEFAULT false NOT NULL,
    confirmed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: mfa_recovery_code; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mfa_recovery_code (
    id character(26) NOT NULL,
    enrollment_id character(26) NOT NULL,
    code_hash text NOT NULL,
    used_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: mfa_recovery_request; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mfa_recovery_request (
    id character(26) NOT NULL,
    user_id character(26) NOT NULL,
    email_token_hash character(64) NOT NULL,
    status text DEFAULT 'PENDING_MANUAL_REVIEW'::text NOT NULL,
    reviewer_user_id character(26),
    reviewer_role text,
    review_reason text,
    evidence_ref text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    reviewed_at timestamp with time zone,
    completed_at timestamp with time zone,
    expires_at timestamp with time zone NOT NULL,
    tenant_id character(26) NOT NULL,
    CONSTRAINT mfa_recovery_request_status_check CHECK ((status = ANY (ARRAY['PENDING_MANUAL_REVIEW'::text, 'APPROVED'::text, 'REJECTED'::text, 'COMPLETED'::text, 'EXPIRED'::text])))
);

ALTER TABLE ONLY public.mfa_recovery_request FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE mfa_recovery_request; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.mfa_recovery_request IS 'Phase 14: tenant-scoped MFA recovery workflow; platform review uses server-side-only app.platform_context.';


--
-- Name: operation_attempt; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.operation_attempt (
    attempt_id text NOT NULL,
    tenant_id character(26) NOT NULL,
    operation_id text NOT NULL,
    generation integer NOT NULL,
    state text NOT NULL,
    lease_owner text,
    lease_until_ms bigint,
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL,
    CONSTRAINT operation_attempt_generation_chk CHECK ((generation >= 1)),
    CONSTRAINT operation_attempt_state_chk CHECK ((state = ANY (ARRAY['PENDING'::text, 'IN_PROGRESS'::text, 'DONE'::text, 'FAILED'::text])))
);

ALTER TABLE ONLY public.operation_attempt FORCE ROW LEVEL SECURITY;


--
-- Name: operation_control; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.operation_control (
    operation_id text NOT NULL,
    tenant_id character(26) NOT NULL,
    expected_generation integer DEFAULT 1 NOT NULL,
    active_attempt_id text NOT NULL,
    status text NOT NULL,
    updated_at_ms bigint NOT NULL,
    CONSTRAINT operation_control_generation_chk CHECK ((expected_generation >= 1)),
    CONSTRAINT operation_control_status_chk CHECK ((status = ANY (ARRAY['IN_PROGRESS'::text, 'CONFIRMED_COMMITTED'::text, 'CONFIRMED_ROLLED_BACK'::text, 'UNKNOWN'::text])))
);

ALTER TABLE ONLY public.operation_control FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE operation_control; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.operation_control IS 'PAY-EI operation control row. Always lock before operation_attempt.';


--
-- Name: ops_audit_entry; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ops_audit_entry (
    id text NOT NULL,
    actor_scope text NOT NULL,
    actor_id text NOT NULL,
    actor_role text,
    action text NOT NULL,
    target text NOT NULL,
    reason text,
    result text DEFAULT 'success'::text NOT NULL,
    request_id text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ops_audit_entry_actor_scope_check CHECK ((actor_scope = ANY (ARRAY['BUYER'::text, 'MERCHANT'::text, 'PLATFORM'::text, 'SYSTEM'::text])))
);


--
-- Name: ops_dispute; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ops_dispute (
    id text NOT NULL,
    order_no text NOT NULL,
    tenant_id text,
    buyer_ref text NOT NULL,
    reason text NOT NULL,
    status text NOT NULL,
    resolution_reason text,
    resolved_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ops_dispute_resolution_chk CHECK (((status = ANY (ARRAY['RESOLVED_BUYER'::text, 'RESOLVED_MERCHANT'::text])) = (resolution_reason IS NOT NULL))),
    CONSTRAINT ops_dispute_status_check CHECK ((status = ANY (ARRAY['OPEN'::text, 'EVIDENCE_REQUESTED'::text, 'RESPONDED'::text, 'UNDER_REVIEW'::text, 'RESOLVED_BUYER'::text, 'RESOLVED_MERCHANT'::text, 'CANCELLED'::text, 'CLOSED'::text]))),
    CONSTRAINT ops_dispute_tenant_buyer_chk CHECK (((tenant_id IS NULL) OR (length(tenant_id) > 0)))
);


--
-- Name: TABLE ops_dispute; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.ops_dispute IS 'Phase 7 internal ops dispute HEAD state; buyer rows have NULL tenant_id, merchant rows carry tenant_id.';


--
-- Name: ops_dispute_evidence; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ops_dispute_evidence (
    id text NOT NULL,
    dispute_id text NOT NULL,
    author_scope text NOT NULL,
    author_id text NOT NULL,
    content text NOT NULL,
    sha256 text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ops_dispute_evidence_author_scope_check CHECK ((author_scope = ANY (ARRAY['BUYER'::text, 'MERCHANT'::text, 'PLATFORM'::text, 'SYSTEM'::text])))
);


--
-- Name: ops_idempotency_request; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ops_idempotency_request (
    id character(26) NOT NULL,
    scope text NOT NULL,
    principal_id text NOT NULL,
    tenant_id character(26),
    tenant_key text NOT NULL,
    operation text NOT NULL,
    idempotency_key character varying(128) NOT NULL,
    request_hash character(64) NOT NULL,
    result_ref text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ops_idempotency_request_operation_check CHECK ((operation = ANY (ARRAY['DISPUTE_CREATE'::text, 'TICKET_CREATE'::text, 'DISPUTE_EVIDENCE_APPEND'::text, 'TICKET_REPLY'::text, 'TICKET_REOPEN'::text, 'NOTIFICATION_READ'::text, 'DISPUTE_STATUS'::text, 'TICKET_STATUS'::text]))),
    CONSTRAINT ops_idempotency_request_request_hash_check CHECK ((request_hash ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT ops_idempotency_request_scope_check CHECK ((scope = ANY (ARRAY['BUYER'::text, 'MERCHANT'::text, 'PLATFORM'::text, 'SYSTEM'::text])))
);


--
-- Name: TABLE ops_idempotency_request; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.ops_idempotency_request IS 'Phase 10 Ops create-request idempotency. RLS intentionally not enabled: buyer rows have no tenant_id and the table is never exposed by a list/read API. Tenant isolation is enforced by the composite unique key and server-derived actor/tenant scope. No DELETE/UPDATE grant to gcos_app.';


--
-- Name: ops_incident; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ops_incident (
    id character(26) NOT NULL,
    title text NOT NULL,
    severity text NOT NULL,
    state text NOT NULL,
    owner_ref text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ops_incident_severity_check CHECK ((severity = ANY (ARRAY['SEV1'::text, 'SEV2'::text, 'SEV3'::text, 'SEV4'::text]))),
    CONSTRAINT ops_incident_state_check CHECK ((state = ANY (ARRAY['DETECTED'::text, 'ACKNOWLEDGED'::text, 'INVESTIGATING'::text, 'MITIGATING'::text, 'RESOLVED'::text, 'POSTMORTEM'::text, 'CLOSED'::text]))),
    CONSTRAINT ops_incident_title_check CHECK (((length(title) >= 1) AND (length(title) <= 160)))
);


--
-- Name: ops_incident_event; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ops_incident_event (
    id character(26) NOT NULL,
    incident_id character(26) NOT NULL,
    from_state text,
    to_state text NOT NULL,
    actor_ref text NOT NULL,
    reason text NOT NULL,
    occurred_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ops_incident_event_actor_ref_check CHECK (((length(actor_ref) >= 1) AND (length(actor_ref) <= 120))),
    CONSTRAINT ops_incident_event_reason_check CHECK (((length(reason) >= 1) AND (length(reason) <= 200)))
);


--
-- Name: ops_notification; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ops_notification (
    id text NOT NULL,
    scope text NOT NULL,
    principal_id text NOT NULL,
    type text NOT NULL,
    title text NOT NULL,
    body text NOT NULL,
    source_id text,
    read_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ops_notification_scope_check CHECK ((scope = ANY (ARRAY['BUYER'::text, 'MERCHANT'::text, 'PLATFORM'::text])))
);


--
-- Name: ops_task; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ops_task (
    id character(26) NOT NULL,
    tenant_id character(26),
    scope text NOT NULL,
    task_type text NOT NULL,
    title text NOT NULL,
    state text DEFAULT 'OPEN'::text NOT NULL,
    priority text DEFAULT 'NORMAL'::text NOT NULL,
    created_by_ref character(26) NOT NULL,
    assignee_ref character(26),
    payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    due_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ops_task_payload_check CHECK ((jsonb_typeof(payload) = 'object'::text)),
    CONSTRAINT ops_task_priority_check CHECK ((priority = ANY (ARRAY['LOW'::text, 'NORMAL'::text, 'HIGH'::text, 'URGENT'::text]))),
    CONSTRAINT ops_task_scope_check CHECK ((scope = ANY (ARRAY['PLATFORM'::text, 'TENANT'::text]))),
    CONSTRAINT ops_task_scope_tenant_chk CHECK ((((scope = 'TENANT'::text) AND (tenant_id IS NOT NULL)) OR ((scope = 'PLATFORM'::text) AND (tenant_id IS NULL)))),
    CONSTRAINT ops_task_state_check CHECK ((state = ANY (ARRAY['OPEN'::text, 'ASSIGNED'::text, 'IN_PROGRESS'::text, 'DONE'::text, 'CANCELLED'::text]))),
    CONSTRAINT ops_task_task_type_check CHECK ((task_type ~ '^[a-z][a-z0-9_.:-]{1,63}$'::text)),
    CONSTRAINT ops_task_title_check CHECK (((length(title) >= 1) AND (length(title) <= 200)))
);

ALTER TABLE ONLY public.ops_task FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE ops_task; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.ops_task IS 'Independent ops work tracking. NOT the payment-domain worker_task (0023): no payment/refund/ledger state machine or money fields.';


--
-- Name: COLUMN ops_task.tenant_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.ops_task.tenant_id IS 'NULL iff scope = PLATFORM; tenant rows must carry a real tenant_id.';


--
-- Name: ops_task_event; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ops_task_event (
    id character(26) NOT NULL,
    tenant_id character(26),
    scope text NOT NULL,
    task_id character(26) NOT NULL,
    event text NOT NULL,
    from_state text,
    to_state text NOT NULL,
    actor_ref character(26) NOT NULL,
    note text,
    occurred_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ops_task_event_event_check CHECK ((event = ANY (ARRAY['CREATE'::text, 'ASSIGN'::text, 'UNASSIGN'::text, 'START'::text, 'COMPLETE'::text, 'CANCEL'::text, 'COMMENT'::text]))),
    CONSTRAINT ops_task_event_from_state_check CHECK (((from_state IS NULL) OR (from_state = ANY (ARRAY['OPEN'::text, 'ASSIGNED'::text, 'IN_PROGRESS'::text, 'DONE'::text, 'CANCELLED'::text])))),
    CONSTRAINT ops_task_event_scope_check CHECK ((scope = ANY (ARRAY['PLATFORM'::text, 'TENANT'::text]))),
    CONSTRAINT ops_task_event_scope_tenant_chk CHECK ((((scope = 'TENANT'::text) AND (tenant_id IS NOT NULL)) OR ((scope = 'PLATFORM'::text) AND (tenant_id IS NULL)))),
    CONSTRAINT ops_task_event_to_state_check CHECK ((to_state = ANY (ARRAY['OPEN'::text, 'ASSIGNED'::text, 'IN_PROGRESS'::text, 'DONE'::text, 'CANCELLED'::text])))
);

ALTER TABLE ONLY public.ops_task_event FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE ops_task_event; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.ops_task_event IS 'Append-only ops task history. SELECT/INSERT only for gcos_app; no UPDATE/DELETE grant.';


--
-- Name: ops_ticket; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ops_ticket (
    id text NOT NULL,
    owner_scope text NOT NULL,
    owner_id text NOT NULL,
    tenant_id text,
    subject text NOT NULL,
    body text NOT NULL,
    status text NOT NULL,
    assignee_id text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ops_ticket_owner_scope_check CHECK ((owner_scope = ANY (ARRAY['BUYER'::text, 'MERCHANT'::text]))),
    CONSTRAINT ops_ticket_status_check CHECK ((status = ANY (ARRAY['OPEN'::text, 'ASSIGNED'::text, 'IN_PROGRESS'::text, 'WAITING_CUSTOMER'::text, 'RESOLVED'::text, 'CLOSED'::text, 'REOPEN'::text, 'REOPENED'::text])))
);


--
-- Name: ops_ticket_reply; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ops_ticket_reply (
    id text NOT NULL,
    ticket_id text NOT NULL,
    author_scope text NOT NULL,
    author_id text NOT NULL,
    body text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ops_ticket_reply_author_scope_check CHECK ((author_scope = ANY (ARRAY['BUYER'::text, 'MERCHANT'::text, 'PLATFORM'::text, 'SYSTEM'::text])))
);


--
-- Name: order_access; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.order_access (
    token_hash character(64) NOT NULL,
    order_no text NOT NULL,
    order_id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: order_fulfillment_bridge; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.order_fulfillment_bridge (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    order_id character(26) NOT NULL,
    order_no text NOT NULL,
    quote_id character(26),
    anchor_id character(26) NOT NULL,
    checkout_attempt_id character(26),
    status text DEFAULT 'pending'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT order_fulfillment_bridge_order_no_chk CHECK ((order_no ~ '^GC-[0-9]{8}-[A-Z0-9]{8}$'::text)),
    CONSTRAINT order_fulfillment_bridge_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'ready'::text, 'fulfilled'::text])))
);

ALTER TABLE ONLY public.order_fulfillment_bridge FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE order_fulfillment_bridge; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.order_fulfillment_bridge IS 'MVP-05 D-7: same-transaction hand-off from consumed Quote order to server-derived Guest Principal trust anchor. No hard delete.';


--
-- Name: order_item; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.order_item (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    order_id character(26) NOT NULL,
    product_id character(26) NOT NULL,
    product_name text NOT NULL,
    product_description text,
    amount_minor bigint NOT NULL,
    pricing_currency character(3) NOT NULL,
    digital_file_id character(26),
    cover_file_id character(26),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT order_item_amount_minor_check CHECK (((amount_minor >= 0) AND (amount_minor <= '9007199254740991'::bigint))),
    CONSTRAINT order_item_pricing_currency_check CHECK ((pricing_currency ~ '^[A-Z]{3}$'::text))
);

ALTER TABLE ONLY public.order_item FORCE ROW LEVEL SECURITY;


--
-- Name: order_settlement_evidence_binding; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.order_settlement_evidence_binding (
    binding_id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    order_id character(26) NOT NULL,
    order_item_id character(26) NOT NULL,
    order_no text NOT NULL,
    quote_id character(26) NOT NULL,
    quote_hash character(64) NOT NULL,
    checkout_attempt_id character(26) NOT NULL,
    payment_event_id character(26) NOT NULL,
    payment_event_ref text NOT NULL,
    payment_event_digest character(64) NOT NULL,
    financial_event_id character(26) NOT NULL,
    financial_event_digest character(64) NOT NULL,
    journal_id character(26),
    fact_mode text NOT NULL,
    evidence_sha256 character(64) NOT NULL,
    policy_version integer NOT NULL,
    amount_minor bigint NOT NULL,
    currency character(3) NOT NULL,
    status text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT order_binding_amount_chk CHECK ((amount_minor > 0)),
    CONSTRAINT order_binding_currency_chk CHECK ((currency ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT order_binding_digest_chk CHECK (((evidence_sha256 ~ '^[0-9a-f]{64}$'::text) AND (payment_event_digest ~ '^[0-9a-f]{64}$'::text) AND (financial_event_digest ~ '^[0-9a-f]{64}$'::text) AND (quote_hash ~ '^[0-9a-f]{64}$'::text))),
    CONSTRAINT order_binding_fact_mode_chk CHECK ((fact_mode = 'MOCK_ONLY'::text)),
    CONSTRAINT order_binding_policy_chk CHECK ((policy_version = 1)),
    CONSTRAINT order_binding_status_chk CHECK ((status = 'ACTIVE'::text)),
    CONSTRAINT order_binding_ulid_chk CHECK (((binding_id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'::text) AND (tenant_id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'::text) AND (order_id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'::text) AND (order_item_id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'::text) AND (quote_id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'::text) AND (checkout_attempt_id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'::text) AND (payment_event_id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'::text) AND (financial_event_id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'::text))),
    CONSTRAINT order_binding_v1_no_journal_chk CHECK ((journal_id IS NULL))
);

ALTER TABLE ONLY public.order_settlement_evidence_binding FORCE ROW LEVEL SECURITY;


--
-- Name: password_reset_token; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.password_reset_token (
    id character(26) NOT NULL,
    user_id character(26) NOT NULL,
    token_hash text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    used_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: payment_state; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payment_state (
    tenant_id character(26) NOT NULL,
    payment_intent_id character(26) NOT NULL,
    state text NOT NULL,
    seen_event_ids jsonb DEFAULT '[]'::jsonb NOT NULL,
    seen_event_digests jsonb DEFAULT '{}'::jsonb NOT NULL,
    updated_at_ms bigint NOT NULL,
    CONSTRAINT payment_state_name_chk CHECK ((state = ANY (ARRAY['requires_payment'::text, 'processing'::text, 'succeeded'::text, 'failed'::text, 'cancelled'::text, 'unknown_review'::text, 'needs_review'::text])))
);

ALTER TABLE ONLY public.payment_state FORCE ROW LEVEL SECURITY;


--
-- Name: payment_state_transition_audit; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payment_state_transition_audit (
    audit_id text NOT NULL,
    tenant_id character(26) NOT NULL,
    payment_intent_id character(26) NOT NULL,
    external_event_id text NOT NULL,
    operation_id text NOT NULL,
    from_state text NOT NULL,
    to_state text NOT NULL,
    event_type text NOT NULL,
    reason text NOT NULL,
    fulfillment_signal text NOT NULL,
    result_kind text NOT NULL,
    requires_alert boolean NOT NULL,
    recorded_at_ms bigint NOT NULL,
    CONSTRAINT payment_state_transition_fulfillment_chk CHECK ((fulfillment_signal = ANY (ARRAY['NONE'::text, 'CANDIDATE'::text])))
);

ALTER TABLE ONLY public.payment_state_transition_audit FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE payment_state_transition_audit; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.payment_state_transition_audit IS 'Append-only PAY-SM fact projection. fact.to stored as to_state.';


--
-- Name: platform_audit_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.platform_audit_log (
    id character(26) NOT NULL,
    actor_user_id character(26),
    actor_role public.platform_role_name,
    action_type text NOT NULL,
    target_type text NOT NULL,
    target_id text,
    reason text,
    result text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    actor_source text DEFAULT 'PLATFORM_SESSION'::text NOT NULL,
    operation_ref text,
    CONSTRAINT platform_audit_actor_source_chk CHECK ((actor_source = ANY (ARRAY['PLATFORM_SESSION'::text, 'OPS_CONTROLLED'::text])))
);


--
-- Name: TABLE platform_audit_log; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.platform_audit_log IS 'Append-only platform audit trail. No secrets, tokens or credentials stored.';


--
-- Name: COLUMN platform_audit_log.actor_source; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.platform_audit_log.actor_source IS 'PLATFORM_SESSION = authenticated platform user (actor_user_id/actor_role set). OPS_CONTROLLED = controlled ops lifecycle flow; no human actor (actor_user_id/actor_role NULL).';


--
-- Name: COLUMN platform_audit_log.operation_ref; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.platform_audit_log.operation_ref IS 'Optional operator-supplied correlation id. Same ref on PLATFORM_OWNER_REVOKE + PLATFORM_OWNER_BOOTSTRAP marks one owner transfer.';


--
-- Name: platform_role; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.platform_role (
    user_id character(26) NOT NULL,
    role public.platform_role_name NOT NULL,
    display_name text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by character(26),
    revoked_at timestamp with time zone
);


--
-- Name: TABLE platform_role; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.platform_role IS 'Platform staff identity. Independent from merchant membership. No client input.';


--
-- Name: platform_session; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.platform_session (
    id character(26) NOT NULL,
    user_id character(26) NOT NULL,
    token_hash character(64) NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    revoked_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: TABLE platform_session; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.platform_session IS 'Independent platform session domain. Token hash only (PRD AUTH-003 pattern).';


--
-- Name: product; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.product (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    store_id character(26) NOT NULL,
    name text NOT NULL,
    description text,
    cover_file_id character(26),
    digital_file_id character(26),
    category text,
    amount_minor bigint NOT NULL,
    pricing_currency character(3) NOT NULL,
    type text DEFAULT 'digital'::text NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    archived_at timestamp with time zone,
    CONSTRAINT product_amount_minor_check CHECK (((amount_minor >= 0) AND (amount_minor <= '9007199254740991'::bigint))),
    CONSTRAINT product_pricing_currency_check CHECK ((pricing_currency ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT product_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'active'::text, 'archived'::text]))),
    CONSTRAINT product_type_check CHECK ((type = ANY (ARRAY['digital'::text, 'physical'::text])))
);

ALTER TABLE ONLY public.product FORCE ROW LEVEL SECURITY;


--
-- Name: product_category_policy; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.product_category_policy (
    category_code text NOT NULL,
    status text NOT NULL,
    policy_version text NOT NULL,
    reason text,
    updated_by character(26) NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT product_category_policy_status_check CHECK ((status = ANY (ARRAY['allowed'::text, 'restricted'::text, 'review_required'::text, 'prohibited'::text])))
);


--
-- Name: TABLE product_category_policy; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.product_category_policy IS 'Category admission policy; policy_version must be captured in order snapshots before publication/checkout.';


--
-- Name: provider_event_inbox; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.provider_event_inbox (
    l1_key text NOT NULL,
    provider text NOT NULL,
    external_event_id text NOT NULL,
    tenant_id character(26) NOT NULL,
    payment_intent_id character(26) NOT NULL,
    first_digest character(64) NOT NULL,
    first_summary text NOT NULL,
    event_type text NOT NULL,
    created_at_ms bigint NOT NULL,
    immutable boolean DEFAULT true NOT NULL,
    CONSTRAINT provider_event_inbox_digest_chk CHECK ((first_digest ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT provider_event_inbox_immutable_chk CHECK ((immutable IS TRUE))
);

ALTER TABLE ONLY public.provider_event_inbox FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE provider_event_inbox; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.provider_event_inbox IS 'PAY-EI L1 provider event identity. First digest/summary immutable; 23505 name provider_event_inbox_l1_uq.';


--
-- Name: provider_merchant_account; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.provider_merchant_account (
    tenant_id character(26) NOT NULL,
    provider_id text NOT NULL,
    provider_account_id text NOT NULL,
    gcos_merchant_id character(26) NOT NULL,
    legal_entity_type text NOT NULL,
    country_code text NOT NULL,
    onboarding_status text DEFAULT 'NOT_STARTED'::text NOT NULL,
    verification_status text DEFAULT 'UNKNOWN'::text NOT NULL,
    payment_activation_status text DEFAULT 'NOT_CONFIGURED'::text NOT NULL,
    payout_eligibility_status text DEFAULT 'NOT_CONFIGURED'::text NOT NULL,
    restricted_capability text,
    provider_last_verified_at timestamp with time zone,
    provider_status_source text DEFAULT 'UNVERIFIED'::text NOT NULL,
    status_reason text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT provider_merchant_account_entity_check CHECK ((legal_entity_type = ANY (ARRAY['MAINLAND_CHINA_NATURAL_PERSON'::text, 'MAINLAND_CHINA_INDIVIDUAL_BUSINESS'::text, 'MAINLAND_CHINA_COMPANY'::text, 'HONG_KONG_OR_OTHER_COMPANY'::text, 'OTHER_PROVIDER_APPROVED_LOCAL_ENTITY'::text]))),
    CONSTRAINT provider_merchant_account_onboarding_check CHECK ((onboarding_status = ANY (ARRAY['NOT_STARTED'::text, 'PENDING_PROVIDER_CONFIRMATION'::text, 'IN_PROGRESS'::text, 'ACTION_REQUIRED'::text, 'UNDER_REVIEW'::text, 'ENABLED'::text, 'RESTRICTED'::text, 'REJECTED'::text, 'UNKNOWN'::text]))),
    CONSTRAINT provider_merchant_account_payment_check CHECK ((payment_activation_status = ANY (ARRAY['NOT_CONFIGURED'::text, 'PENDING_PROVIDER_CONFIRMATION'::text, 'IN_PROGRESS'::text, 'ENABLED'::text, 'RESTRICTED'::text, 'DISABLED'::text, 'UNKNOWN'::text]))),
    CONSTRAINT provider_merchant_account_payout_check CHECK ((payout_eligibility_status = ANY (ARRAY['NOT_CONFIGURED'::text, 'PENDING_PROVIDER_CONFIRMATION'::text, 'ELIGIBLE'::text, 'RESTRICTED'::text, 'INELIGIBLE'::text, 'UNKNOWN'::text]))),
    CONSTRAINT provider_merchant_account_provider_check CHECK ((provider_id = 'airwallex'::text)),
    CONSTRAINT provider_merchant_account_verification_check CHECK ((verification_status = ANY (ARRAY['UNKNOWN'::text, 'PENDING_PROVIDER_CONFIRMATION'::text, 'IN_PROGRESS'::text, 'ACTION_REQUIRED'::text, 'VERIFIED'::text, 'RESTRICTED'::text, 'REJECTED'::text])))
);

ALTER TABLE ONLY public.provider_merchant_account FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE provider_merchant_account; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.provider_merchant_account IS 'Provider-independent merchant account state. GCOS internal approval never grants Provider payment/payout capability; all authority comes from Provider-confirmed evidence.';


--
-- Name: provider_onboarding_status; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.provider_onboarding_status (
    tenant_id character(26) NOT NULL,
    status text DEFAULT 'not_started'::text NOT NULL,
    status_source text DEFAULT 'INTERNAL_SIMULATION'::text NOT NULL,
    provider_ref text,
    updated_by character(26) NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT provider_onboarding_status_status_check CHECK ((status = ANY (ARRAY['not_started'::text, 'in_progress'::text, 'action_required'::text, 'pending_provider_review'::text, 'enabled'::text, 'restricted'::text, 'rejected'::text, 'unknown'::text])))
);

ALTER TABLE ONLY public.provider_onboarding_status FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE provider_onboarding_status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.provider_onboarding_status IS 'Observed provider onboarding status for display only. Never grants payment/settlement/payout capability; GCOS approval != provider enabled.';


--
-- Name: provider_transaction_binding; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.provider_transaction_binding (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    order_id character(26),
    payment_intent_id text,
    binding_id character(26) NOT NULL,
    provider_id text NOT NULL,
    provider_account_id text NOT NULL,
    provider_payment_reference text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.provider_transaction_binding FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE provider_transaction_binding; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.provider_transaction_binding IS 'Append-only snapshot of the Provider/payee chosen before a transaction. Never rebind after failure; downstream money flows resolve this snapshot.';


--
-- Name: provider_webhook_event; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.provider_webhook_event (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    provider_id text NOT NULL,
    provider_account_id text NOT NULL,
    provider_event_id text NOT NULL,
    event_type text NOT NULL,
    payload_sha256 text NOT NULL,
    signature_verified boolean DEFAULT false NOT NULL,
    sequence_hint text,
    received_at timestamp with time zone DEFAULT now() NOT NULL,
    processing_status text DEFAULT 'PENDING'::text NOT NULL,
    CONSTRAINT provider_webhook_event_provider_check CHECK ((provider_id = 'airwallex'::text)),
    CONSTRAINT provider_webhook_event_status_check CHECK ((processing_status = ANY (ARRAY['PENDING'::text, 'PROCESSING'::text, 'PROCESSED'::text, 'IGNORED'::text, 'FAILED'::text])))
);

ALTER TABLE ONLY public.provider_webhook_event FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE provider_webhook_event; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.provider_webhook_event IS 'Append-only Provider event record. Signature must be verified before insert; duplicate event ids are ignored; raw payload is never trusted as authority without Provider retrieve/reconciliation.';


--
-- Name: public_store_index; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.public_store_index (
    slug text NOT NULL,
    store_id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    is_public boolean DEFAULT false NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: public_website_index; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.public_website_index (
    slug text NOT NULL,
    website_id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    current_release_id character(26),
    is_public boolean DEFAULT false NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: quote; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.quote (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    idempotency_key character varying(255) NOT NULL,
    request_hash character(64) NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    product_amount_minor bigint NOT NULL,
    buyer_platform_fee_minor bigint DEFAULT 0 NOT NULL,
    buyer_payable_total_minor bigint NOT NULL,
    merchant_commission_minor bigint DEFAULT 0 NOT NULL,
    merchant_net_amount_minor bigint NOT NULL,
    pricing_currency character varying(3) NOT NULL,
    display_currency character varying(3) NOT NULL,
    transaction_currency character varying(3) NOT NULL,
    settlement_currency character varying(3) NOT NULL,
    product_id character(26) NOT NULL,
    product_name_snapshot text NOT NULL,
    product_desc_snapshot text,
    product_amount_snapshot bigint NOT NULL,
    product_currency_snapshot character varying(3) NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    consumed_at timestamp with time zone,
    consumed_order_id character(26),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT quote_amount_relation_chk CHECK (((buyer_payable_total_minor = (product_amount_minor + buyer_platform_fee_minor)) AND (merchant_net_amount_minor = (product_amount_minor - merchant_commission_minor)))),
    CONSTRAINT quote_buyer_payable_total_minor_check CHECK (((buyer_payable_total_minor >= 0) AND (buyer_payable_total_minor <= '9007199254740991'::bigint))),
    CONSTRAINT quote_buyer_platform_fee_minor_check CHECK (((buyer_platform_fee_minor >= 0) AND (buyer_platform_fee_minor <= '9007199254740991'::bigint))),
    CONSTRAINT quote_display_currency_check CHECK (((display_currency)::text ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT quote_merchant_commission_minor_check CHECK (((merchant_commission_minor >= 0) AND (merchant_commission_minor <= '9007199254740991'::bigint))),
    CONSTRAINT quote_merchant_net_amount_minor_check CHECK (((merchant_net_amount_minor >= 0) AND (merchant_net_amount_minor <= '9007199254740991'::bigint))),
    CONSTRAINT quote_pricing_currency_check CHECK (((pricing_currency)::text ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT quote_product_amount_minor_check CHECK (((product_amount_minor >= 0) AND (product_amount_minor <= '9007199254740991'::bigint))),
    CONSTRAINT quote_product_amount_same_chk CHECK ((product_amount_minor = product_amount_snapshot)),
    CONSTRAINT quote_same_currency_chk CHECK ((((display_currency)::text = (pricing_currency)::text) AND ((transaction_currency)::text = (pricing_currency)::text) AND ((settlement_currency)::text = (pricing_currency)::text))),
    CONSTRAINT quote_settlement_currency_check CHECK (((settlement_currency)::text ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT quote_status_check CHECK ((status = ANY (ARRAY['active'::text, 'consumed'::text, 'expired'::text, 'cancelled'::text]))),
    CONSTRAINT quote_transaction_currency_check CHECK (((transaction_currency)::text ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT quote_ttl_chk CHECK ((expires_at = (created_at + '00:30:00'::interval)))
);

ALTER TABLE ONLY public.quote FORCE ROW LEVEL SECURITY;


--
-- Name: quote_access; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.quote_access (
    token_hash character(64) NOT NULL,
    quote_id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    credential_expires_at timestamp with time zone NOT NULL,
    revoked_at timestamp with time zone,
    rotated_to_hash character(64),
    history_readable_until timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: quote_line; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.quote_line (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    quote_id character(26) NOT NULL,
    line_no integer NOT NULL,
    cart_item_id character(26) NOT NULL,
    product_id character(26) NOT NULL,
    product_version_id character(26) NOT NULL,
    quantity integer NOT NULL,
    option_snapshot_hash character(64) NOT NULL,
    unit_amount_minor bigint NOT NULL,
    line_amount_minor bigint NOT NULL,
    pricing_currency character varying(3) NOT NULL,
    region_code text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT quote_line_amount_chk CHECK (((unit_amount_minor >= 0) AND (unit_amount_minor <= '9007199254740991'::bigint) AND (line_amount_minor >= 0) AND (line_amount_minor <= '9007199254740991'::bigint))),
    CONSTRAINT quote_line_amount_relation_chk CHECK ((line_amount_minor = (unit_amount_minor * quantity))),
    CONSTRAINT quote_line_currency_chk CHECK (((pricing_currency)::text ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT quote_line_line_no_chk CHECK ((line_no >= 1)),
    CONSTRAINT quote_line_option_hash_chk CHECK ((option_snapshot_hash ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT quote_line_qty_chk CHECK (((quantity >= 1) AND (quantity <= 99))),
    CONSTRAINT quote_line_region_chk CHECK (((length(region_code) >= 1) AND (length(region_code) <= 16)))
);

ALTER TABLE ONLY public.quote_line FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE quote_line; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.quote_line IS 'MVP-05 S3 D-6: immutable multi-item server-trusted Quote line snapshot. RLS FORCE; no client write.';


--
-- Name: CONSTRAINT quote_line_amount_relation_chk ON quote_line; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON CONSTRAINT quote_line_amount_relation_chk ON public.quote_line IS 'line_amount_minor is a DB-checked derivation of unit_amount_minor * quantity, never a client input.';


--
-- Name: quote_order_binding; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.quote_order_binding (
    quote_id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    order_id character(26) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.quote_order_binding FORCE ROW LEVEL SECURITY;


--
-- Name: reconciliation_case; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.reconciliation_case (
    case_id character(26) NOT NULL,
    owner_scope text NOT NULL,
    tenant_id character(26),
    source_event_id character(26),
    settlement_batch_id character(26),
    expected_minor bigint NOT NULL,
    actual_minor bigint NOT NULL,
    currency character(3) NOT NULL,
    difference_minor bigint NOT NULL,
    reason_code text,
    status text NOT NULL,
    owner character(26),
    evidence_refs jsonb DEFAULT '[]'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    resolved_at timestamp with time zone,
    CONSTRAINT reconciliation_case_actual_minor_check CHECK (((actual_minor >= 0) AND (actual_minor <= '9007199254740991'::bigint))),
    CONSTRAINT reconciliation_case_currency_check CHECK ((currency ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT reconciliation_case_expected_minor_check CHECK (((expected_minor >= 0) AND (expected_minor <= '9007199254740991'::bigint))),
    CONSTRAINT reconciliation_case_owner_scope_check CHECK ((owner_scope = ANY (ARRAY['TENANT'::text, 'PLATFORM'::text]))),
    CONSTRAINT reconciliation_case_scope_chk CHECK ((((owner_scope = 'TENANT'::text) AND (tenant_id IS NOT NULL)) OR ((owner_scope = 'PLATFORM'::text) AND (tenant_id IS NULL)))),
    CONSTRAINT reconciliation_case_status_check CHECK ((status = ANY (ARRAY['OPEN'::text, 'IN_REVIEW'::text, 'RESOLVED'::text, 'REJECTED'::text])))
);

ALTER TABLE ONLY public.reconciliation_case FORCE ROW LEVEL SECURITY;


--
-- Name: recovery_audit; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.recovery_audit (
    recovery_id text NOT NULL,
    tenant_id character(26) NOT NULL,
    operation_id text NOT NULL,
    generation integer NOT NULL,
    attempt_id text NOT NULL,
    recovery_type text NOT NULL,
    evidence_ref text NOT NULL,
    decision text NOT NULL,
    created_at_ms bigint NOT NULL,
    CONSTRAINT recovery_audit_decision_chk CHECK ((decision = ANY (ARRAY['CONFIRMED_COMMITTED'::text, 'CONFIRMED_ROLLED_BACK'::text, 'STILL_UNKNOWN'::text])))
);

ALTER TABLE ONLY public.recovery_audit FORCE ROW LEVEL SECURITY;


--
-- Name: refund_allowed_transition; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.refund_allowed_transition (
    from_status text,
    to_status text NOT NULL,
    manual_only boolean DEFAULT false NOT NULL,
    occupies_credit boolean DEFAULT false NOT NULL,
    CONSTRAINT refund_allowed_transition_from_status_check CHECK (((from_status IS NULL) OR (from_status = ANY (ARRAY['REQUESTED'::text, 'UNDER_REVIEW'::text, 'APPROVED'::text, 'REJECTED'::text, 'PROCESSING'::text, 'SUCCEEDED'::text, 'FAILED'::text, 'UNKNOWN'::text, 'CANCELLED'::text])))),
    CONSTRAINT refund_allowed_transition_to_status_check CHECK ((to_status = ANY (ARRAY['REQUESTED'::text, 'UNDER_REVIEW'::text, 'APPROVED'::text, 'REJECTED'::text, 'PROCESSING'::text, 'SUCCEEDED'::text, 'FAILED'::text, 'UNKNOWN'::text, 'CANCELLED'::text])))
);

ALTER TABLE ONLY public.refund_allowed_transition FORCE ROW LEVEL SECURITY;


--
-- Name: refund_audit_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.refund_audit_log (
    audit_id character(26) NOT NULL,
    refund_id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    action text NOT NULL,
    from_status text,
    to_status text,
    actor_type text NOT NULL,
    actor_id text NOT NULL,
    reason_code text NOT NULL,
    evidence_sha256 character(64),
    idempotency_key text NOT NULL,
    request_id text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT refund_audit_log_action_check CHECK ((action = ANY (ARRAY['REQUEST'::text, 'REVIEW'::text, 'APPROVE'::text, 'REJECT'::text, 'SUBMIT'::text, 'CONFIRM'::text, 'FAIL'::text, 'UNKNOWN'::text, 'CANCEL'::text, 'RESOLVE'::text, 'REVOKE'::text, 'RESTORE'::text, 'EVIDENCE_CONFLICT'::text]))),
    CONSTRAINT refund_audit_log_actor_type_check CHECK ((actor_type = ANY (ARRAY['BUYER'::text, 'PLATFORM'::text])))
);

ALTER TABLE ONLY public.refund_audit_log FORCE ROW LEVEL SECURITY;


--
-- Name: refund_evidence_identity; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.refund_evidence_identity (
    tenant_id character(26) NOT NULL,
    idempotency_key text NOT NULL,
    refund_id character(26) NOT NULL,
    provider_refund_reference text NOT NULL,
    first_evidence_sha256 character(64) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT refund_evidence_identity_first_evidence_sha256_check CHECK ((first_evidence_sha256 ~ '^[a-f0-9]{64}$'::text))
);

ALTER TABLE ONLY public.refund_evidence_identity FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE refund_evidence_identity; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.refund_evidence_identity IS 'First-digest idempotency identity; key excludes digest; first digest immutable.';


--
-- Name: refund_request; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.refund_request (
    refund_id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    order_id character(26) NOT NULL,
    order_item_id character(26) NOT NULL,
    order_no text NOT NULL,
    product_id character(26) NOT NULL,
    buyer_ref text NOT NULL,
    amount_minor bigint NOT NULL,
    principal_minor bigint NOT NULL,
    currency character(3) NOT NULL,
    reason text NOT NULL,
    status text NOT NULL,
    generation integer DEFAULT 1 NOT NULL,
    reserved_minor bigint DEFAULT 0 NOT NULL,
    provider_status text DEFAULT 'NONE'::text NOT NULL,
    provider_refund_reference text,
    provider_fund_source text DEFAULT 'UNKNOWN'::text NOT NULL,
    ledger_status text DEFAULT 'NOT_ATTEMPTED'::text NOT NULL,
    ledger_journal_id character(26),
    evidence_digest character(64),
    idempotency_key text NOT NULL,
    is_mock_refund boolean DEFAULT true NOT NULL,
    is_full_refund boolean DEFAULT false NOT NULL,
    cumulative_refund_minor bigint DEFAULT 0 NOT NULL,
    refund_increment_minor bigint NOT NULL,
    entitlement_revoked boolean DEFAULT false NOT NULL,
    quote_snapshot_jsonb jsonb NOT NULL,
    original_journal_id character(26),
    ar_outstanding_minor bigint DEFAULT 0 NOT NULL,
    entitlement_id character(26),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    authoritative_binding_id character(26),
    CONSTRAINT refund_request_amount_chk CHECK (((amount_minor > 0) AND (amount_minor <= '9007199254740991'::bigint))),
    CONSTRAINT refund_request_currency_chk CHECK ((currency ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT refund_request_digest_chk CHECK (((evidence_digest IS NULL) OR (evidence_digest ~ '^[a-f0-9]{64}$'::text))),
    CONSTRAINT refund_request_generation_check CHECK ((generation >= 1)),
    CONSTRAINT refund_request_ledger_status_check CHECK ((ledger_status = ANY (ARRAY['NOT_ATTEMPTED'::text, 'OBSERVED_ONLY'::text, 'POSTED'::text, 'DUPLICATE_NOOP'::text, 'NEEDS_REVIEW'::text, 'REVERSAL_LIMIT_EXCEEDED'::text, 'POSTING_REJECTED'::text]))),
    CONSTRAINT refund_request_mock_chk CHECK ((is_mock_refund = true)),
    CONSTRAINT refund_request_nonneg_chk CHECK (((cumulative_refund_minor >= 0) AND (refund_increment_minor >= 0) AND (ar_outstanding_minor >= 0))),
    CONSTRAINT refund_request_principal_chk CHECK (((principal_minor >= amount_minor) AND (principal_minor <= '9007199254740991'::bigint))),
    CONSTRAINT refund_request_provider_fund_source_check CHECK ((provider_fund_source = ANY (ARRAY['MERCHANT_PROCEEDS'::text, 'GCOS_CASH_CLEARING'::text, 'GCOS_SETTLEMENT_RECEIVABLE'::text, 'UNKNOWN'::text]))),
    CONSTRAINT refund_request_provider_status_check CHECK ((provider_status = ANY (ARRAY['NONE'::text, 'PENDING'::text, 'SUCCEEDED'::text, 'FAILED'::text, 'UNKNOWN'::text, 'DUPLICATE'::text, 'CONFLICT'::text]))),
    CONSTRAINT refund_request_reserved_chk CHECK (((reserved_minor >= 0) AND (reserved_minor <= amount_minor))),
    CONSTRAINT refund_request_status_check CHECK ((status = ANY (ARRAY['REQUESTED'::text, 'UNDER_REVIEW'::text, 'APPROVED'::text, 'REJECTED'::text, 'PROCESSING'::text, 'SUCCEEDED'::text, 'FAILED'::text, 'UNKNOWN'::text, 'CANCELLED'::text])))
);

ALTER TABLE ONLY public.refund_request FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE refund_request; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.refund_request IS 'Authoritative R1 RefundRecord persistence. Occupancy = APPROVED/PROCESSING/UNKNOWN/SUCCEEDED only.';


--
-- Name: refund_status_transition; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.refund_status_transition (
    transition_id character(26) NOT NULL,
    refund_id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    from_status text,
    to_status text NOT NULL,
    actor_type text NOT NULL,
    actor_id text NOT NULL,
    reason_code text NOT NULL,
    evidence_sha256 character(64),
    idempotency_key text NOT NULL,
    from_generation integer NOT NULL,
    to_generation integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT refund_status_transition_actor_type_check CHECK ((actor_type = ANY (ARRAY['BUYER'::text, 'PLATFORM'::text]))),
    CONSTRAINT refund_status_transition_to_generation_check CHECK ((to_generation >= 1)),
    CONSTRAINT refund_status_transition_to_status_check CHECK ((to_status = ANY (ARRAY['REQUESTED'::text, 'UNDER_REVIEW'::text, 'APPROVED'::text, 'REJECTED'::text, 'PROCESSING'::text, 'SUCCEEDED'::text, 'FAILED'::text, 'UNKNOWN'::text, 'CANCELLED'::text])))
);

ALTER TABLE ONLY public.refund_status_transition FORCE ROW LEVEL SECURITY;


--
-- Name: reporting_metric_snapshot; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.reporting_metric_snapshot (
    snapshot_id character(26) NOT NULL,
    scope text NOT NULL,
    tenant_key text NOT NULL,
    metric_key text NOT NULL,
    utc_bucket timestamp with time zone NOT NULL,
    currency character(3) DEFAULT 'ALL'::bpchar NOT NULL,
    value_minor bigint,
    source_digest character(64) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT reporting_metric_snapshot_currency_chk CHECK ((currency ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT reporting_metric_snapshot_metric_key_check CHECK ((length(metric_key) > 0)),
    CONSTRAINT reporting_metric_snapshot_scope_check CHECK ((scope = ANY (ARRAY['MERCHANT'::text, 'PLATFORM'::text]))),
    CONSTRAINT reporting_metric_snapshot_scope_key_chk CHECK ((((scope = 'MERCHANT'::text) AND (tenant_key <> 'PLATFORM'::text)) OR ((scope = 'PLATFORM'::text) AND (tenant_key = 'PLATFORM'::text)))),
    CONSTRAINT reporting_metric_snapshot_source_digest_check CHECK ((source_digest ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT reporting_metric_snapshot_value_minor_check CHECK (((value_minor IS NULL) OR (value_minor >= 0)))
);

ALTER TABLE ONLY public.reporting_metric_snapshot FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE reporting_metric_snapshot; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.reporting_metric_snapshot IS 'Phase 13 append-only UTC metric snapshot. value_minor is a minor-unit integer; NULL means no confirmed fact. Platform rows require server-side app.platform_context=1; no cross-currency sums are represented.';


--
-- Name: COLUMN reporting_metric_snapshot.tenant_key; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.reporting_metric_snapshot.tenant_key IS 'MERCHANT rows must equal gcos_tenant_id(); PLATFORM rows are isolated behind app.platform_context and a separate platform read path.';


--
-- Name: COLUMN reporting_metric_snapshot.source_digest; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.reporting_metric_snapshot.source_digest IS 'SHA-256 of the source query/version/dedupe rule. The unique key prevents duplicate snapshots.';


--
-- Name: scan_result; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.scan_result (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    file_id character(26) NOT NULL,
    upload_attempt integer NOT NULL,
    object_version_id text NOT NULL,
    job_id text NOT NULL,
    scan_status text NOT NULL,
    engine_version text,
    signature_version text,
    result_detail text,
    scanned_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT scan_result_scan_status_check CHECK ((scan_status = ANY (ARRAY['clean'::text, 'infected'::text, 'error'::text, 'skipped'::text])))
);

ALTER TABLE ONLY public.scan_result FORCE ROW LEVEL SECURITY;


--
-- Name: service_order; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.service_order (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    order_no text NOT NULL,
    service_profile_id character(26) NOT NULL,
    title text NOT NULL,
    state text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT service_order_order_no_check CHECK ((order_no ~ '^GC-[0-9]{8}-[A-Z0-9]{8}$'::text)),
    CONSTRAINT service_order_state_check CHECK ((state = ANY (ARRAY['NOT_STARTED'::text, 'IN_PROGRESS'::text, 'DELIVERED'::text, 'COMPLETED'::text, 'BLOCKED'::text, 'EXCEPTION'::text, 'CANCELLED'::text]))),
    CONSTRAINT service_order_title_check CHECK (((length(title) >= 1) AND (length(title) <= 160)))
);

ALTER TABLE ONLY public.service_order FORCE ROW LEVEL SECURITY;


--
-- Name: service_order_event; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.service_order_event (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    order_no text NOT NULL,
    type text NOT NULL,
    from_state text NOT NULL,
    to_state text NOT NULL,
    actor_ref text NOT NULL,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT service_order_event_actor_ref_check CHECK (((length(actor_ref) >= 1) AND (length(actor_ref) <= 120))),
    CONSTRAINT service_order_event_type_check CHECK ((type = ANY (ARRAY['CREATED'::text, 'START'::text, 'MARK_DELIVERED'::text, 'COMPLETE'::text, 'BLOCK'::text, 'RAISE_EXCEPTION'::text, 'CANCEL'::text])))
);

ALTER TABLE ONLY public.service_order_event FORCE ROW LEVEL SECURITY;


--
-- Name: service_profile; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.service_profile (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    name text NOT NULL,
    description text,
    internal_only boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT service_profile_internal_only_check CHECK (internal_only),
    CONSTRAINT service_profile_name_check CHECK (((length(name) >= 1) AND (length(name) <= 120)))
);

ALTER TABLE ONLY public.service_profile FORCE ROW LEVEL SECURITY;


--
-- Name: settlement_application; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.settlement_application (
    application_id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    order_no text NOT NULL,
    reason text NOT NULL,
    idempotency_key text NOT NULL,
    status text DEFAULT 'REQUESTED'::text NOT NULL,
    fact_mode text DEFAULT 'UNVERIFIED'::text NOT NULL,
    requested_by character(26) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT settlement_application_fact_mode_check CHECK ((fact_mode = ANY (ARRAY['UNVERIFIED'::text, 'MOCK'::text, 'OBSERVATION_ONLY'::text]))),
    CONSTRAINT settlement_application_no_terminal_money_status_chk CHECK ((status <> ALL (ARRAY['PAID'::text, 'COMPLETED'::text]))),
    CONSTRAINT settlement_application_status_check CHECK ((status = ANY (ARRAY['REQUESTED'::text, 'REJECTED'::text, 'CANCELLED'::text])))
);

ALTER TABLE ONLY public.settlement_application FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE settlement_application; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.settlement_application IS 'Append-only settlement review requests only. A request is not a money movement and can never become a terminal payment state.';


--
-- Name: settlement_report_batch; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.settlement_report_batch (
    batch_id character(26) NOT NULL,
    provider text NOT NULL,
    file_sha256 character(64) NOT NULL,
    period_start timestamp with time zone NOT NULL,
    period_end timestamp with time zone NOT NULL,
    status text NOT NULL,
    imported_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT settlement_batch_period_chk CHECK ((period_end >= period_start)),
    CONSTRAINT settlement_report_batch_status_check CHECK ((status = ANY (ARRAY['IMPORTED'::text, 'PROCESSING'::text, 'FAILED'::text, 'CLOSED'::text])))
);


--
-- Name: store; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.store (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    name text NOT NULL,
    slug text NOT NULL,
    logo_url text,
    description text,
    is_public boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    CONSTRAINT store_slug_format_chk CHECK ((((length(slug) >= 3) AND (length(slug) <= 40)) AND (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text)))
);

ALTER TABLE ONLY public.store FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE store; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.store IS 'Merchant store (STORE-001). One active store per tenant. RLS FORCE.';


--
-- Name: COLUMN store.slug; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.store.slug IS 'Normalized lowercase ASCII 3-40; reserved words rejected in app layer.';


--
-- Name: tenant; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tenant (
    id character(26) NOT NULL,
    owner_user_id character(26) NOT NULL,
    name text NOT NULL,
    status public.tenant_status DEFAULT 'active'::public.tenant_status NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone
);

ALTER TABLE ONLY public.tenant FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE tenant; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.tenant IS 'Tenant = data isolation boundary (PRD TEN-001). RLS FORCE.';


--
-- Name: usage_event; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.usage_event (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    event_id text NOT NULL,
    metric text NOT NULL,
    quantity integer NOT NULL,
    occurred_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT usage_event_event_id_check CHECK (((length(event_id) >= 1) AND (length(event_id) <= 120))),
    CONSTRAINT usage_event_metric_check CHECK ((metric ~ '^[a-z0-9_.:-]{1,64}$'::text)),
    CONSTRAINT usage_event_quantity_check CHECK (((quantity > 0) AND (quantity <= 1000000)))
);

ALTER TABLE ONLY public.usage_event FORCE ROW LEVEL SECURITY;


--
-- Name: website; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.website (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    store_id character(26) NOT NULL,
    name text NOT NULL,
    slug text NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    CONSTRAINT website_slug_fmt_chk CHECK ((((length(slug) >= 3) AND (length(slug) <= 40)) AND (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text))),
    CONSTRAINT website_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'published'::text, 'unpublished'::text])))
);

ALTER TABLE ONLY public.website FORCE ROW LEVEL SECURITY;


--
-- Name: website_page; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.website_page (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    website_id character(26) NOT NULL,
    slug text NOT NULL,
    title text,
    is_home boolean DEFAULT false NOT NULL,
    draft_blocks jsonb DEFAULT '[]'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    CONSTRAINT website_page_blocks_chk CHECK ((jsonb_typeof(draft_blocks) = 'array'::text)),
    CONSTRAINT website_page_blocks_size_chk CHECK ((length((draft_blocks)::text) <= 2097152)),
    CONSTRAINT website_page_slug_fmt_chk CHECK ((((length(slug) >= 1) AND (length(slug) <= 40)) AND (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text)))
);

ALTER TABLE ONLY public.website_page FORCE ROW LEVEL SECURITY;


--
-- Name: website_publish; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.website_publish (
    website_id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    current_release_id character(26),
    previous_release_id character(26),
    status text DEFAULT 'unpublished'::text NOT NULL,
    last_error text,
    published_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT website_publish_status_check CHECK ((status = ANY (ARRAY['published'::text, 'unpublished'::text, 'failed'::text])))
);

ALTER TABLE ONLY public.website_publish FORCE ROW LEVEL SECURITY;


--
-- Name: website_release; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.website_release (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    website_id character(26) NOT NULL,
    release_no bigint NOT NULL,
    pages jsonb NOT NULL,
    theme_snapshot jsonb DEFAULT '{}'::jsonb NOT NULL,
    note text,
    immutable boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT website_release_immutable_chk CHECK ((immutable = true)),
    CONSTRAINT website_release_pages_chk CHECK ((jsonb_typeof(pages) = 'array'::text)),
    CONSTRAINT website_release_release_no_check CHECK ((release_no > 0)),
    CONSTRAINT website_release_theme_chk CHECK ((jsonb_typeof(theme_snapshot) = 'object'::text))
);

ALTER TABLE ONLY public.website_release FORCE ROW LEVEL SECURITY;


--
-- Name: website_template; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.website_template (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    name text NOT NULL,
    slug text NOT NULL,
    version integer NOT NULL,
    schema_version integer NOT NULL,
    site_template jsonb NOT NULL,
    immutable_hash character(64) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT website_template_immutable_hash_check CHECK ((immutable_hash ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT website_template_name_chk CHECK (((length(name) >= 1) AND (length(name) <= 120))),
    CONSTRAINT website_template_schema_version_check CHECK ((schema_version > 0)),
    CONSTRAINT website_template_site_chk CHECK ((jsonb_typeof(site_template) = 'object'::text)),
    CONSTRAINT website_template_site_size_chk CHECK ((length((site_template)::text) <= 2097152)),
    CONSTRAINT website_template_slug_chk CHECK ((((length(slug) >= 3) AND (length(slug) <= 40)) AND (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text))),
    CONSTRAINT website_template_version_check CHECK ((version > 0))
);

ALTER TABLE ONLY public.website_template FORCE ROW LEVEL SECURITY;


--
-- Name: website_theme; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.website_theme (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    website_id character(26) NOT NULL,
    name text,
    tokens jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT website_theme_tokens_chk CHECK ((jsonb_typeof(tokens) = 'object'::text))
);

ALTER TABLE ONLY public.website_theme FORCE ROW LEVEL SECURITY;


--
-- Name: website_version; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.website_version (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    website_id character(26) NOT NULL,
    page_id character(26) NOT NULL,
    version_no integer NOT NULL,
    blocks jsonb NOT NULL,
    theme_tokens jsonb DEFAULT '{}'::jsonb NOT NULL,
    immutable boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT website_version_blocks_chk CHECK ((jsonb_typeof(blocks) = 'array'::text)),
    CONSTRAINT website_version_immutable_chk CHECK ((immutable = true)),
    CONSTRAINT website_version_theme_chk CHECK ((jsonb_typeof(theme_tokens) = 'object'::text)),
    CONSTRAINT website_version_version_no_check CHECK ((version_no > 0))
);

ALTER TABLE ONLY public.website_version FORCE ROW LEVEL SECURITY;


--
-- Data for Name: account_lifecycle; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.account_lifecycle (tenant_id, user_id, state, export_id, export_expires_at, export_token_hash, legal_hold, retention_basis, closure_requested_at, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: account_lifecycle_audit; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.account_lifecycle_audit (id, tenant_id, user_id, at, actor_id, actor_scope, action, from_state, to_state, reason) FROM stdin;
\.


--
-- Data for Name: account_mapping_policy; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.account_mapping_policy (policy_id, policy_version, event_type, source_domain, fee_responsibility, debit_account_code, credit_account_code, currency_scope, status, effective_from, effective_to, requires_reason, created_by, approved_by, created_at) FROM stdin;
ee5f0a29c7e952e2ccd79ccdf5	1	PAYMENT_CAPTURED	PAYMENT	\N	9000-MERCHANT-PROCEEDS-OBS	9010-PROVIDER-SETTLEMENT-OBS	TRANSACTION	OBSERVATION_ONLY	2026-01-01 00:00:00+00	\N	f	\N	\N	2026-12-10 13:38:55.871677+00
e4239b251f01da452f964ccf11	1	ORDER_UNPAID	ORDER	\N	9000-MERCHANT-PROCEEDS-OBS	9000-MERCHANT-PROCEEDS-OBS	TRANSACTION	OBSERVATION_ONLY	2026-01-01 00:00:00+00	\N	f	\N	\N	2026-12-10 13:38:55.871677+00
5131b6c039f7dff840cc8a270c	1	REFUND_SUCCEEDED	REFUND	\N	9000-MERCHANT-PROCEEDS-OBS	9000-MERCHANT-PROCEEDS-OBS	TRANSACTION	OBSERVATION_ONLY	2026-01-01 00:00:00+00	\N	f	\N	\N	2026-12-10 13:38:55.871677+00
5f3b4cb037834642e2c3cf5379	1	PROVIDER_FEE	PROVIDER	\N	9020-PROVIDER-FEE-OBS	9020-PROVIDER-FEE-OBS	TRANSACTION	OBSERVATION_ONLY	2026-01-01 00:00:00+00	\N	f	\N	\N	2026-12-10 13:38:55.871677+00
13f5a83aa73d2b1f55729b5bb4	1	SETTLEMENT	SETTLEMENT	\N	9010-PROVIDER-SETTLEMENT-OBS	9010-PROVIDER-SETTLEMENT-OBS	TRANSACTION	OBSERVATION_ONLY	2026-01-01 00:00:00+00	\N	f	\N	\N	2026-12-10 13:38:55.871677+00
e123a97bbdcf8d082a0132e4d5	1	TAX	FEE	\N	9020-PROVIDER-FEE-OBS	9020-PROVIDER-FEE-OBS	TRANSACTION	HISTORY	2026-01-01 00:00:00+00	\N	f	\N	\N	2026-12-10 13:38:55.871677+00
\.


--
-- Data for Name: alert_outbox; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.alert_outbox (alert_id, tenant_id, dedupe_key, type, external_event_id, payment_intent_id, payload, state, attempts, available_at_ms, lease_owner, lease_until_ms, generation, last_error, created_at_ms) FROM stdin;
\.


--
-- Data for Name: app_session; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.app_session (id, user_id, tenant_id, token_hash, expires_at, revoked_at, created_at, refresh_token_hash, last_seen_at, replaced_by) FROM stdin;
\.


--
-- Data for Name: app_user; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.app_user (id, email, password_hash, created_at, deleted_at, consent_tos_version, consent_privacy_version, consent_language, consent_at, email_verified_at, failed_login_attempts, locked_until) FROM stdin;
01M9K63GN70DPCPZV9ZJY13BWC	negative-01M9K63GN7VPXYYSYB5R3Q8BBN@t.local	x	2026-12-11 18:33:32.584131+00	\N	\N	\N	\N	\N	\N	0	\N
\.


--
-- Data for Name: approved_currency; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.approved_currency (code, created_at, created_by, revoked_at) FROM stdin;
USD	2026-12-10 13:39:48.251699+00	39538D142D9B157BFDC1F4284F	\N
\.


--
-- Data for Name: auth_security_event; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.auth_security_event (id, user_id, event_type, actor_id, tenant_id, ip_hash, result, reason, request_id, metadata, created_at) FROM stdin;
01M9G30CBKX84Y02E4G1BVFQRD	01M9G30C82HJYKQW2RAP7ED3MF	LOGIN_FAILED	\N	\N	\N	DENIED	INVALID_PASSWORD	login	{}	2026-12-10 13:41:40.853207+00
01M9GGCMW911MBCA3K50257M60	01M9GGCMRG7KSM6MTCKHYNTNTE	LOGIN_FAILED	\N	\N	\N	DENIED	INVALID_PASSWORD	login	{}	2026-12-10 17:35:34.281516+00
01M9GHVVX829KMAJT1W667JJS8	01M9GHVVSK4DYDT55CDB2MHD6W	LOGIN_FAILED	\N	\N	\N	DENIED	INVALID_PASSWORD	login	{}	2026-12-10 18:01:21.577875+00
01M9GJ1182MTHCH1SM6V0CE140	01M9GJ114FJA2BMM60DTZQV8F5	LOGIN_FAILED	\N	\N	\N	DENIED	INVALID_PASSWORD	login	{}	2026-12-10 18:04:10.882731+00
01M9GT6VB7HVBKZJMVR53AY83H	01M9GT6V7FNQWGSXTFB9MPXNCG	LOGIN_FAILED	\N	\N	\N	DENIED	INVALID_PASSWORD	login	{}	2026-12-10 20:27:10.056251+00
01M9GTD7P34S1QD1K8Q5Q2KXN6	01M9GTD7JK8XY8J07T98CGX8XF	LOGIN_FAILED	\N	\N	\N	DENIED	INVALID_PASSWORD	login	{}	2026-12-10 20:30:39.300936+00
01M9GTM2Z6MV13WBSS7J21KGAW	01M9GTM2VTC0GB8FST41VPG78X	LOGIN_FAILED	\N	\N	\N	DENIED	INVALID_PASSWORD	login	{}	2026-12-10 20:34:23.848089+00
01M9GZSZT2E751TGC0MR8PE4PZ	01M9GZSZPJ7VXXCSHE0J7S36J1	LOGIN_FAILED	\N	\N	\N	DENIED	INVALID_PASSWORD	login	{}	2026-12-10 22:05:00.100352+00
01M9GZXV9CGCGHEAF6JTGWTT4H	01M9GZXV62DYJ7CZH0WBJG8FH3	LOGIN_FAILED	\N	\N	\N	DENIED	INVALID_PASSWORD	login	{}	2026-12-10 22:07:06.541632+00
\.


--
-- Data for Name: buyer_audit_log; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.buyer_audit_log (id, actor_buyer_ref, action_type, target_type, target_id, result, reason, created_at) FROM stdin;
01M9GH100TWQ65QQ8X0SBWHA2H	guest_01M9GH100N9M75SQ6RW235431M	BUYER_SESSION_CREATED	buyer_session	01M9GH100NBMRSXJEXRQE3TAR9	success	\N	2026-12-10 17:46:41.051257+00
01M9GH10KCSWXMGQ3PBN1E621P	guest_01M9GH10KAEASZY84275ABP24G	BUYER_SESSION_CREATED	buyer_session	01M9GH10KAN4W68AEHFR1P31PN	success	\N	2026-12-10 17:46:41.64574+00
01M9GH1AA5MWV2N90FHD51WTTN	guest_01M9GH1AA3ZY3DCG6T9WRCK9EQ	BUYER_SESSION_CREATED	buyer_session	01M9GH1AA37SW37YR1HTH24QVC	success	\N	2026-12-10 17:46:51.590774+00
01M9GHMH6VP08SZWKAZ1GJ3668	guest_01M9GHMH6Q4CXNKW8JE519KS0J	BUYER_SESSION_CREATED	buyer_session	01M9GHMH6QC2YH2FTRSRTYANQR	success	\N	2026-12-10 17:57:21.243754+00
01M9GHMX407TV5VH4RM6YFA32C	guest_01M9GHMX3X3BVNGFGQ2ZH05N12	BUYER_SESSION_CREATED	buyer_session	01M9GHMX3XA44KEMKN8T8JVKPJ	success	\N	2026-12-10 17:57:33.441039+00
01M9GHMXTF9RHGK1HGJCKYHECX	guest_01M9GHMXTD6J411HW1V52PY069	BUYER_SESSION_CREATED	buyer_session	01M9GHMXTD9DNWHXRTM5MR7JH5	success	\N	2026-12-10 17:57:34.160331+00
01M9GHNB0KW3EZEBF9DK501QVA	guest_01M9GHNB0HA9BW11EDNCY2GY2N	BUYER_SESSION_CREATED	buyer_session	01M9GHNB0HCKND8QDN7NVXYA02	success	\N	2026-12-10 17:57:47.668321+00
01M9GHNBS8RCGHX4HQA1EDSNFT	guest_01M9GHNBS5TSR221W3WAGHNZW2	BUYER_SESSION_CREATED	buyer_session	01M9GHNBS5WVMX5K49AEKJFZSN	success	\N	2026-12-10 17:57:48.457078+00
01M9GJ2P5VSWC9B44T7R18FZMJ	guest_01M9GJ2P5SRP1FWQJV1WVEQ6EB	BUYER_SESSION_CREATED	buyer_session	01M9GJ2P5S4XRQ4NKFDW02HXG5	success	\N	2026-12-10 18:05:05.085026+00
01M9GJ2PQ50GXRWQEXBHKAFCS8	guest_01M9GJ2PQ3TSNVS8ASRGYGBB58	BUYER_SESSION_CREATED	buyer_session	01M9GJ2PQ370W3DSG306KVRYM0	success	\N	2026-12-10 18:05:05.638667+00
01M9GJ2PX2G6D5RCZ3KJCNVXWK	guest_01M9GJ2PX05EFFJZ5X59ET9FGZ	BUYER_SESSION_CREATED	buyer_session	01M9GJ2PX0NVHV5FF0QRB57WXQ	success	\N	2026-12-10 18:05:05.827396+00
01M9GJ45T2XK063R7GEVT451ZH	guest_01M9GJ45SZZ9WYDKEB8T4T59ZP	BUYER_SESSION_CREATED	buyer_session	01M9GJ45SZ1R7M3J65MZMREP6D	success	\N	2026-12-10 18:05:53.859641+00
01M9GJ5M9EY0B6P28VPN31S01G	guest_01M9GJ5M998XVRAY3JRCMD624W	BUYER_SESSION_CREATED	buyer_session	01M9GJ5M99XSN8QKYFKYB84B3X	success	\N	2026-12-10 18:06:41.455456+00
01M9GJ5MX3XFGY9T22DKYMC8CY	guest_01M9GJ5MX18DA8K2KM95N7QNKN	BUYER_SESSION_CREATED	buyer_session	01M9GJ5MX14X4DNZPH1XF8P860	success	\N	2026-12-10 18:06:42.084319+00
01M9GJ5N3BZ241NK0ZD5G9ND2Q	guest_01M9GJ5N39CTJV7E7K2FNHSSA4	BUYER_SESSION_CREATED	buyer_session	01M9GJ5N39YR6R5EJJ2JRKKNG0	success	\N	2026-12-10 18:06:42.28431+00
01M9GJ61NDPCQCE32PZDH2G1T6	guest_01M9GJ61NBR6ZTF25QJ3BM5F93	BUYER_SESSION_CREATED	buyer_session	01M9GJ61NBAX1K2R3QNGFEDK8M	success	\N	2026-12-10 18:06:55.150086+00
01M9GJ6242CECYFH00X3DG865V	guest_01M9GJ6240V7QWGXX45PQGX9SZ	BUYER_SESSION_CREATED	buyer_session	01M9GJ624012J1V9SJP7GZ5EYP	success	\N	2026-12-10 18:06:55.619425+00
01M9GJ6299D20WHF4F3K7JADMS	guest_01M9GJ6297HY0Z58G1V9V2GJ9E	BUYER_SESSION_CREATED	buyer_session	01M9GJ6297R7CP32837F45J8FK	success	\N	2026-12-10 18:06:55.786281+00
01M9GS13XRRHYZ1X587VKXW45Q	guest_01M9GS13XNDY0TD4NQV1VWJN7Q	BUYER_SESSION_CREATED	buyer_session	01M9GS13XNWH90RNC0ZJEGMEZ5	success	\N	2026-12-10 20:06:33.657421+00
01M9GS14FRMBZVDF2B381Q12TY	guest_01M9GS14FPTXQA4QVA32YQ8KC0	BUYER_SESSION_CREATED	buyer_session	01M9GS14FPTHAZPM0RJMJVBHAY	success	\N	2026-12-10 20:06:34.233495+00
01M9GS14P7MFFXX8HZKE72F51A	guest_01M9GS14P5NDQYBGZ4SQTJJM1B	BUYER_SESSION_CREATED	buyer_session	01M9GS14P5C8Y59WXH65CC49Z4	success	\N	2026-12-10 20:06:34.439905+00
01M9GTNZQGTB458VWB2B6TWZ92	guest_01M9GTNZQDM5QH466YDJQMFC85	BUYER_SESSION_CREATED	buyer_session	01M9GTNZQDRXM202D1HFMXQNYC	success	\N	2026-12-10 20:35:26.064382+00
01M9GTP276RCDS47H8PM7GZQAR	guest_01M9GTP274W0N1ZWSBH72TYSQ8	BUYER_SESSION_CREATED	buyer_session	01M9GTP2740K6EGVJ3BM5EKDZY	success	\N	2026-12-10 20:35:28.61499+00
01M9GTP2D1T5TGWRRXC926CN1A	guest_01M9GTP2CZTGACCRF3WE2DEV1E	BUYER_SESSION_CREATED	buyer_session	01M9GTP2CZ9DK4Q2AABSP1CJ4R	success	\N	2026-12-10 20:35:28.801989+00
\.


--
-- Data for Name: buyer_cart_access; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.buyer_cart_access (cart_id, tenant_id, buyer_session_id, created_at) FROM stdin;
01M9GJ2PNXTQDYF92J4YE53X3C	01M9GJ2P4VB573NZTNPDWZ7MMT	01M9GJ2P5S4XRQ4NKFDW02HXG5	2026-12-10 18:05:05.604307+00
01M9GJ5MVT3SC0Z7DM818K2WGF	01M9GJ5KD2SQJK7WESG2DZE0T1	01M9GJ5M99XSN8QKYFKYB84B3X	2026-12-10 18:06:42.048576+00
01M9GJ62326AVDXZ7WPQF93P3N	01M9GJ61K0VCZ0XNP21SHP8SV8	01M9GJ61NBAX1K2R3QNGFEDK8M	2026-12-10 18:06:55.590521+00
01M9GS14ENJN2JP25BEK74XFEX	01M9GS13T8D9TTRBQKM394BDGK	01M9GS13XNWH90RNC0ZJEGMEZ5	2026-12-10 20:06:34.203491+00
01M9GTP25Z3FS5XWRKHY3PBR3H	01M9GTNZM777EZYX4MDQKGCED0	01M9GTNZQDRXM202D1HFMXQNYC	2026-12-10 20:35:28.580963+00
\.


--
-- Data for Name: buyer_claim_rate; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.buyer_claim_rate (scope, scope_key, bucket_start, count) FROM stdin;
\.


--
-- Data for Name: buyer_identity_link; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.buyer_identity_link (id, app_user_id, buyer_ref, verified_at, verification_method, created_at) FROM stdin;
\.


--
-- Data for Name: buyer_session; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.buyer_session (id, token_hash, csrf_hash, buyer_ref, app_user_id, email, email_verified_at, risk_state, expires_at, last_seen_at, revoked_at, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: cart; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.cart (id, tenant_id, store_id, buyer_ref, quote_id, status, version, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: cart_item; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.cart_item (id, tenant_id, cart_id, product_id, store_id, quantity, unit_amount_minor, pricing_currency, name_snapshot, description_snapshot, version, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: checkout_attempt; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.checkout_attempt (id, tenant_id, buyer_ref, idempotency_key, fingerprint, quote_id, cart_id, cart_version, status, order_id, order_no, result_digest, error_code, expires_at, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: claim_token; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.claim_token (id, token_hash, code_hash, buyer_ref, order_no, attempt_count, expires_at, code_expires_at, used_at, revoked_at, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: customer_order; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.customer_order (id, tenant_id, order_no, store_id, product_id, status, buyer_email, amount_minor, pricing_currency, product_name_snapshot, product_desc_snapshot, is_mock_payment, paid_at, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: delivery_entitlement; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.delivery_entitlement (id, tenant_id, order_id, order_item_id, file_id, buyer_email, status, created_at) FROM stdin;
\.


--
-- Data for Name: email_verification_token; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.email_verification_token (id, user_id, email, token_hash, expires_at, used_at, created_at) FROM stdin;
\.


--
-- Data for Name: entitlement_revoke_task; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.entitlement_revoke_task (task_id, refund_id, tenant_id, order_id, entitlement_id, state, generation, attempts, lease_owner, lease_until, evidence_sha256, last_error_code, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: event_conflict_record; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.event_conflict_record (conflict_id, tenant_id, provider, external_event_id, first_digest, conflict_digest, reason, created_at_ms) FROM stdin;
\.


--
-- Data for Name: fee_line; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.fee_line (id, tenant_id, quote_id, fee_type, policy_id, policy_version, rate_bps, amount_minor, currency, created_at) FROM stdin;
\.


--
-- Data for Name: fee_policy_global; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.fee_policy_global (id, fee_type, version, status, rate_bps, effective_at, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: fee_policy_region; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.fee_policy_region (id, region_code, fee_type, version, status, rate_bps, effective_at, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: file_object; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.file_object (id, tenant_id, owner_user_id, object_key, purpose, filename, content_type, size_bytes, sha256, status, scan_status, created_at, updated_at, upload_attempt, incoming_version_id, final_object_key, final_version_id, final_sha256, final_size_bytes, scan_engine_version, scan_signature_version, scan_result_detail, scan_job_id, scanned_at) FROM stdin;
\.


--
-- Data for Name: financial_account; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.financial_account (account_id, code, name, account_type, normal_balance, posting_enabled, requires_reason, status, policy_version, effective_from, effective_to, created_at) FROM stdin;
49f5f076080f2149cd77710e55	1200-BUYER-FEE-AR	Buyer platform fee receivable	ASSET	DEBIT	t	f	ENABLED	1	2026-01-01 00:00:00+00	\N	2026-12-10 13:38:55.871677+00
6faa5bbadc8370bfaf7f4a5440	1210-MERCH-COMM-AR	Merchant commission receivable	ASSET	DEBIT	t	f	ENABLED	1	2026-01-01 00:00:00+00	\N	2026-12-10 13:38:55.871677+00
caa3122186ff51801ccb84c185	1300-GCOS-CASH-CLEARING	GCOS cash clearing	CLEARING	DEBIT	t	f	ENABLED	1	2026-01-01 00:00:00+00	\N	2026-12-10 13:38:55.871677+00
0be2c9b322c7cc180ef2ba49de	2000-PROVIDER-FEE-AP	Provider fee payable	LIABILITY	CREDIT	f	f	ENABLED	1	2026-01-01 00:00:00+00	\N	2026-12-10 13:38:55.871677+00
d1f6a2d827350144df327e20cd	4000-BUYER-FEE-REV	Buyer platform fee revenue	REVENUE	CREDIT	t	f	ENABLED	1	2026-01-01 00:00:00+00	\N	2026-12-10 13:38:55.871677+00
4cf0684d64ffde9ce12519e04f	4010-MERCH-COMM-REV	Merchant commission revenue	REVENUE	CREDIT	t	f	ENABLED	1	2026-01-01 00:00:00+00	\N	2026-12-10 13:38:55.871677+00
2700d7e9df8311d662d8f504f5	4100-BUYER-FEE-CONTRA	Buyer platform fee contra revenue	CONTRA_REVENUE	DEBIT	t	f	ENABLED	1	2026-01-01 00:00:00+00	\N	2026-12-10 13:38:55.871677+00
3ffd27d44a7b38b3b89e880c5f	4110-MERCH-COMM-CONTRA	Merchant commission contra revenue	CONTRA_REVENUE	DEBIT	t	f	ENABLED	1	2026-01-01 00:00:00+00	\N	2026-12-10 13:38:55.871677+00
cfd42b7fc1243916958940b98b	5000-PROVIDER-PROCESSING-FEE	Provider processing fee	EXPENSE	DEBIT	f	f	ENABLED	1	2026-01-01 00:00:00+00	\N	2026-12-10 13:38:55.871677+00
fe48262f27b1e75ec7ccc4f1a4	5010-PROVIDER-REFUND-FEE	Provider refund fee	EXPENSE	DEBIT	f	f	ENABLED	1	2026-01-01 00:00:00+00	\N	2026-12-10 13:38:55.871677+00
a0c905074570ec436bc1d23869	5020-PROVIDER-DISPUTE-FEE	Provider dispute fee	EXPENSE	DEBIT	f	f	ENABLED	1	2026-01-01 00:00:00+00	\N	2026-12-10 13:38:55.871677+00
48c030984c16ad3ac4d1d94604	5030-PROVIDER-FX-FEE	Provider FX fee	EXPENSE	DEBIT	f	f	ENABLED	1	2026-01-01 00:00:00+00	\N	2026-12-10 13:38:55.871677+00
7f5b4f6fc29f5cc4270aeb0f1b	9000-MERCHANT-PROCEEDS-OBS	Merchant proceeds observation	MEMO_OBSERVATION	NONE	f	f	ENABLED	1	2026-01-01 00:00:00+00	\N	2026-12-10 13:38:55.871677+00
deaf3a6434439c1d1633a0662a	9010-PROVIDER-SETTLEMENT-OBS	Provider settlement observation	MEMO_OBSERVATION	NONE	f	f	ENABLED	1	2026-01-01 00:00:00+00	\N	2026-12-10 13:38:55.871677+00
d13bf2fe5b670e9dccaeabe01d	9020-PROVIDER-FEE-OBS	Provider fee observation	MEMO_OBSERVATION	NONE	f	f	ENABLED	1	2026-01-01 00:00:00+00	\N	2026-12-10 13:38:55.871677+00
\.


--
-- Data for Name: financial_audit_log; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.financial_audit_log (audit_id, owner_scope, tenant_id, actor_id, action, target_table, target_id, before_digest, after_digest, reason_code, policy_version, request_id, recorded_at) FROM stdin;
3383dc85e4f9ab310d86474a0d	TENANT	01M9GH0ZXVDY2WXZ156SCHC7N9	01M9GH0ZXVFJBHWSXC8RTFNK10	STORE_PUBLISHED	store	01M9GH101RNRMNX4FNRJ7AGFN9	\N	5adc9da09c0f640ea5bbdd75f8e53c41dc409d71f01e67dd55b4db9b1a461d0b	STORE_PUBLISHED	1	\N	2026-12-10 17:46:41.469464+00
3904ebad21911158a58adfa297	TENANT	01M9GHMX17HHZZ4E8Z474A3D68	01M9GHMX17C1X2W9R7DNGJK3G7	STORE_PUBLISHED	store	01M9GHMX4NRHJ81C7ZS8B6TA80	\N	9ff1f2ca13e33c13bb5962e12c100250fe72bdafcaec995643601e42dc075d86	STORE_PUBLISHED	1	\N	2026-12-10 17:57:33.926221+00
8d20254f5123a4acdf432bce55	TENANT	01M9GHNAXYBKJB3ZQJ3C0Q5HCP	01M9GHNAXYHFAMC2XRRN2N0ZVY	STORE_PUBLISHED	store	01M9GHNB148PJSJA4TPXQES9ZC	\N	67da7f59b3638704eec0b927005ef4a1a980d39d5c6a1a03cd25743df8922eaa	STORE_PUBLISHED	1	\N	2026-12-10 17:57:48.184758+00
568a325a92b44b2abbdfe685f4	TENANT	01M9GJ2P4VB573NZTNPDWZ7MMT	01M9GJ2P4VH46Q3NG951PCMN9A	STORE_PUBLISHED	store	01M9GJ2P758Z4E951GFA7FSD9J	\N	fb5ed179fecd84dadd546bd64b14b1db7dfd8ac31d478dc7d0db1b51c5cb21ae	STORE_PUBLISHED	1	\N	2026-12-10 18:05:05.546096+00
ea74399c1f6b6b3a323d29eea9	TENANT	01M9GJ5KD2SQJK7WESG2DZE0T1	01M9GJ5KD2Y2TDEFVQXW35H8XV	STORE_PUBLISHED	store	01M9GJ5MATW0FJ6GVCZ15N1AWQ	\N	1fb4268d29a48002af01f35f3218ba9616ef877ad4c3231ff31594431190225f	STORE_PUBLISHED	1	\N	2026-12-10 18:06:41.962093+00
b713840b9f27d9f135d85ab876	TENANT	01M9GJ61K0VCZ0XNP21SHP8SV8	01M9GJ61K0KZEXHNSW5JWYXFK0	STORE_PUBLISHED	store	01M9GJ61NS8JJ0PVVDKFJRS4BW	\N	e0913dff30f2830a16ed7e6d8be00e6607d8ccd02a87e80617129ab5fc057a6b	STORE_PUBLISHED	1	\N	2026-12-10 18:06:55.547593+00
a892d74156ddc5061ddce4f972	TENANT	01M9GS13T8D9TTRBQKM394BDGK	01M9GS13T8ST3C0A59YWCGV1PV	STORE_PUBLISHED	store	01M9GS13YD1SAM4YPJH0R3PC6B	\N	24103d21a59a98f893f030e4646c9087bc6b4e51621cc45d5cec6e5e0c2348c1	STORE_PUBLISHED	1	\N	2026-12-10 20:06:34.142366+00
58206fafd1b4337beb0f886b65	TENANT	01M9GTNZM777EZYX4MDQKGCED0	01M9GTNZM7K5HJHF4JMP5FZAGX	STORE_PUBLISHED	store	01M9GTNZQZPY2DFKSJ8K2YFDPQ	\N	c0cd4602b0091df709bfffe244ec41f708910c748f8d9c8f3b17001ba9377dd2	STORE_PUBLISHED	1	\N	2026-12-10 20:35:28.484766+00
\.


--
-- Data for Name: financial_event; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.financial_event (event_id, owner_scope, tenant_id, event_type, source_domain, external_reference, idempotency_scope, idempotency_key, request_hash, first_digest, amount_minor, currency, source_currency, settlement_currency, fx_rate, fx_provider, fx_timestamp, rounding_delta, effective_at, recorded_at, policy_version, payload_sha256, recorded_state) FROM stdin;
01TASK001FEV00000000000001	TENANT	01TASK001TEN00000000000001	PAYMENT_SUCCEEDED	ORDER	\N	TENANT	task001-fevent-idem	eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee	ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff	10000	USD	\N	\N	\N	\N	\N	\N	2026-12-10 15:36:39.635406+00	2026-12-10 15:36:39.635406+00	1	0000000000000000000000000000000000000000000000000000000000000000	OBSERVED
\.


--
-- Data for Name: financial_event_state_transition; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.financial_event_state_transition (transition_id, event_id, owner_scope, tenant_id, state, reason_code, evidence_ref, recorded_at) FROM stdin;
\.


--
-- Data for Name: financial_idempotency; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.financial_idempotency (id, scope, tenant_id, idempotency_key, request_hash, first_event_id, first_journal_id, outcome, created_at) FROM stdin;
\.


--
-- Data for Name: financial_observation; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.financial_observation (observation_id, owner_scope, tenant_id, account_code, source_event_id, amount_minor, currency, provider_reference, payload_sha256, observed_at) FROM stdin;
\.


--
-- Data for Name: financial_operation; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.financial_operation (operation_id, owner_scope, tenant_id, idempotency_key, status, expected_generation, active_attempt_id, result_digest, last_error, completed_at, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: financial_reversal_state; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.financial_reversal_state (original_journal_id, currency, fee_type, owner_scope, tenant_id, rcum, rbprev, rmprev, provider_evidence_digest, generation, rounding_delta_scaled_b, rounding_delta_scaled_m, updated_at) FROM stdin;
\.


--
-- Data for Name: guest_order_trust_anchor; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.guest_order_trust_anchor (id, order_id, order_no, tenant_id, buyer_ref, created_app_user_id, email_digest, email_verified, source_channel, quote_id, checkout_attempt_id, anchor_digest, anchor_state, revocation_reason, created_at, updated_at, revoked_at) FROM stdin;
\.


--
-- Data for Name: identity_access_audit; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.identity_access_audit (id, tenant_id, actor_ref, action, object_id, case_id, purpose, result, policy_version, created_at) FROM stdin;
\.


--
-- Data for Name: identity_case; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.identity_case (id, tenant_id, type, subject_type, subject_id, state, policy_version, evidence_ids, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: identity_decision; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.identity_decision (id, tenant_id, case_id, outcome, reason_code, actor_ref, policy_version, created_at) FROM stdin;
\.


--
-- Data for Name: identity_encrypted_object; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.identity_encrypted_object (object_id, tenant_id, case_id, purpose, object_ref, sha256, size_bytes, content_type, version, policy_version, status, iv, auth_tag, ciphertext, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: identity_entity; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.identity_entity (id, tenant_id, subject_type, legal_name, registration_number, country_code, registered_address, contact_email, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: identity_evidence; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.identity_evidence (id, tenant_id, case_id, document_type, object_id, object_ref, sha256, size_bytes, content_type, version, policy_version, created_at) FROM stdin;
\.


--
-- Data for Name: identity_kyb_submission; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.identity_kyb_submission (tenant_id, entity_id, case_id, review_state, submission_count, last_submitted_at, last_submission_note, last_evidence_sha256, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: identity_person; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.identity_person (id, tenant_id, display_name, nationality, masked_birth_date, external_subject_ref, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: identity_person_relationship; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.identity_person_relationship (id, tenant_id, entity_id, person_id, role, scope, valid_from, valid_to, status, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: identity_review_history; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.identity_review_history (id, tenant_id, case_id, action, from_state, to_state, actor_ref, reason_code, created_at) FROM stdin;
\.


--
-- Data for Name: journal; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.journal (journal_id, owner_scope, tenant_id, journal_type, currency, business_date, posted_at, source_event_id, reversal_of_journal_id, idempotency_scope, idempotency_key, journal_digest) FROM stdin;
\.


--
-- Data for Name: journal_line; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.journal_line (line_id, journal_id, owner_scope, tenant_id, line_no, account_id, direction, amount_minor, currency, fee_type, tax_code, memo, source_reference) FROM stdin;
\.


--
-- Data for Name: ledger_recovery_task; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.ledger_recovery_task (task_id, operation_id, owner_scope, tenant_id, task_type, state, generation, attempts, lease_owner, lease_until, last_error, created_at) FROM stdin;
\.


--
-- Data for Name: membership; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.membership (tenant_id, user_id, role, created_at) FROM stdin;
01M9K63GN7VPXYYSYB5R3Q8BBN	01M9K63GN70DPCPZV9ZJY13BWC	MERCHANT_OWNER	2026-12-11 18:33:32.588473+00
\.


--
-- Data for Name: merchant_entity_binding; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.merchant_entity_binding (id, tenant_id, entity_id, status, source, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: merchant_invitation; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.merchant_invitation (id, tenant_id, email, role, inviter_id, invitee_identity_ref, token_hash, status, expires_at, responded_at, created_at, updated_at) FROM stdin;
P31DINV0000000000000000010	01M9K63GN7VPXYYSYB5R3Q8BBN	invitee@example.test	MERCHANT_STAFF	01M9K63GN70DPCPZV9ZJY13BWC	\N	aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa	PENDING	2026-12-14 08:41:43.220603+00	\N	2026-12-13 08:41:43.220603+00	2026-12-13 08:41:43.220603+00
\.


--
-- Data for Name: merchant_invitation_event; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.merchant_invitation_event (id, tenant_id, invitation_id, event, from_status, to_status, actor_ref, reason, occurred_at, created_at) FROM stdin;
P31DINVE000000000000000010	01M9K63GN7VPXYYSYB5R3Q8BBN	P31DINV0000000000000000010	CREATE	\N	PENDING	01M9K63GN70DPCPZV9ZJY13BWC	\N	2026-12-13 08:41:43.220603+00	2026-12-13 08:41:43.220603+00
\.


--
-- Data for Name: merchant_onboarding; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.merchant_onboarding (tenant_id, status, legal_name, business_type, country_code, public_profile, sensitive_ref, submitted_at, version, updated_at) FROM stdin;
\.


--
-- Data for Name: merchant_onboarding_event; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.merchant_onboarding_event (id, tenant_id, from_status, to_status, actor_id, reason, evidence_ref, version, created_at) FROM stdin;
\.


--
-- Data for Name: merchant_operating_config; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.merchant_operating_config (tenant_id, config, version, updated_by, updated_at, created_at) FROM stdin;
01M9K63GN7VPXYYSYB5R3Q8BBN	{"k": "v2"}	2	01M9K63GN70DPCPZV9ZJY13BWC	2026-12-13 08:41:43.220603+00	2026-12-13 08:41:43.220603+00
\.


--
-- Data for Name: merchant_permission; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.merchant_permission (id, tenant_id, permission_key, description, created_at) FROM stdin;
P31DPERM000000000000000010	01M9K63GN7VPXYYSYB5R3Q8BBN	p31.test.read	\N	2026-12-13 08:41:43.220603+00
\.


--
-- Data for Name: merchant_permission_audit; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.merchant_permission_audit (id, tenant_id, actor_id, actor_role, action, result, resource, request_id, created_at) FROM stdin;
\.


--
-- Data for Name: merchant_profile; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.merchant_profile (tenant_id, display_name, contact_email, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: merchant_provider_binding; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.merchant_provider_binding (binding_id, tenant_id, gcos_merchant_id, provider_id, provider_account_id, status, environment, effective_at, approved_by, evidence_sha256, version, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: merchant_review; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.merchant_review (tenant_id, state, reason_code, reviewer_user_id, reviewed_at, policy_version, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: merchant_role; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.merchant_role (id, tenant_id, role_key, display_name, description, is_system, created_at, updated_at) FROM stdin;
P31DROLE000000000000000010	01M9K63GN7VPXYYSYB5R3Q8BBN	CUSTOM_AUDITOR	P31 auditor	\N	f	2026-12-13 08:41:43.220603+00	2026-12-13 08:41:43.220603+00
\.


--
-- Data for Name: merchant_role_permission; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.merchant_role_permission (tenant_id, role_id, permission_id, created_at) FROM stdin;
\.


--
-- Data for Name: merchant_subscription; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.merchant_subscription (id, tenant_id, plan_id, plan_version, features, entitlements, usage_limits, allow_pause, allow_downgrade, state, effective_from, expires_at, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: merchant_subscription_event; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.merchant_subscription_event (id, tenant_id, subscription_id, event, from_state, to_state, actor_ref, reason, occurred_at, created_at) FROM stdin;
\.


--
-- Data for Name: mfa_enrollment; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.mfa_enrollment (id, user_id, secret_cipher, secret_iv, secret_tag, enabled, confirmed_at, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: mfa_recovery_code; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.mfa_recovery_code (id, enrollment_id, code_hash, used_at, created_at) FROM stdin;
\.


--
-- Data for Name: mfa_recovery_request; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.mfa_recovery_request (id, user_id, email_token_hash, status, reviewer_user_id, reviewer_role, review_reason, evidence_ref, created_at, reviewed_at, completed_at, expires_at, tenant_id) FROM stdin;
\.


--
-- Data for Name: operation_attempt; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.operation_attempt (attempt_id, tenant_id, operation_id, generation, state, lease_owner, lease_until_ms, created_at_ms, updated_at_ms) FROM stdin;
\.


--
-- Data for Name: operation_control; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.operation_control (operation_id, tenant_id, expected_generation, active_attempt_id, status, updated_at_ms) FROM stdin;
\.


--
-- Data for Name: ops_audit_entry; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.ops_audit_entry (id, actor_scope, actor_id, actor_role, action, target, reason, result, request_id, created_at) FROM stdin;
\.


--
-- Data for Name: ops_dispute; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.ops_dispute (id, order_no, tenant_id, buyer_ref, reason, status, resolution_reason, resolved_by, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: ops_dispute_evidence; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.ops_dispute_evidence (id, dispute_id, author_scope, author_id, content, sha256, created_at) FROM stdin;
\.


--
-- Data for Name: ops_idempotency_request; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.ops_idempotency_request (id, scope, principal_id, tenant_id, tenant_key, operation, idempotency_key, request_hash, result_ref, created_at) FROM stdin;
\.


--
-- Data for Name: ops_incident; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.ops_incident (id, title, severity, state, owner_ref, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: ops_incident_event; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.ops_incident_event (id, incident_id, from_state, to_state, actor_ref, reason, occurred_at, created_at) FROM stdin;
\.


--
-- Data for Name: ops_notification; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.ops_notification (id, scope, principal_id, type, title, body, source_id, read_at, created_at) FROM stdin;
\.


--
-- Data for Name: ops_outbox_entry; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.ops_outbox_entry (id, dedupe_key, scope, principal_id, type, title, body, source_id, status, attempts, last_error, lease_owner, lease_until_ms, generation, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: ops_task; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.ops_task (id, tenant_id, scope, task_type, title, state, priority, created_by_ref, assignee_ref, payload, due_at, created_at, updated_at) FROM stdin;
P31DTASKT00000000000000001	01M9K63GN7VPXYYSYB5R3Q8BBN	TENANT	p31.test	tenant task	OPEN	NORMAL	01M9K63GN70DPCPZV9ZJY13BWC	\N	{}	\N	2026-12-13 08:41:43.220603+00	2026-12-13 08:41:43.220603+00
P31DTASKP00000000000000001	\N	PLATFORM	p31.test	platform task	OPEN	NORMAL	01M9K63GN70DPCPZV9ZJY13BWC	\N	{}	\N	2026-12-13 08:41:43.220603+00	2026-12-13 08:41:43.220603+00
\.


--
-- Data for Name: ops_task_event; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.ops_task_event (id, tenant_id, scope, task_id, event, from_state, to_state, actor_ref, note, occurred_at, created_at) FROM stdin;
P31DOPSE000000000000000010	01M9K63GN7VPXYYSYB5R3Q8BBN	TENANT	P31DTASKT00000000000000001	CREATE	\N	OPEN	01M9K63GN70DPCPZV9ZJY13BWC	\N	2026-12-13 08:41:43.220603+00	2026-12-13 08:41:43.220603+00
P31DOPSP000000000000000010	\N	PLATFORM	P31DTASKP00000000000000001	CREATE	\N	OPEN	01M9K63GN70DPCPZV9ZJY13BWC	\N	2026-12-13 08:41:43.220603+00	2026-12-13 08:41:43.220603+00
\.


--
-- Data for Name: ops_ticket; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.ops_ticket (id, owner_scope, owner_id, tenant_id, subject, body, status, assignee_id, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: ops_ticket_reply; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.ops_ticket_reply (id, ticket_id, author_scope, author_id, body, created_at) FROM stdin;
\.


--
-- Data for Name: order_access; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.order_access (token_hash, order_no, order_id, tenant_id, created_at) FROM stdin;
4111cda405aef17c3cb719aeada8b4e3bd405dccd1a59f0e2d600fc677477b32	GC-20261210-BB91C8A0	01M9G2Y1Z6K5KBJAY3B79E7BX1	7EEDEAE0F5DD107032DED6DA74	2026-12-10 13:40:24.662122+00
7741bddbd9176c46416f31ba4fd5ec8882b17af7e5962cb500210e7d8a4535e5	GC-20261210-6997BCE6	01M9G2Y23J8G3N204F2QQ71JB9	7EEDEAE0F5DD107032DED6DA74	2026-12-10 13:40:24.809619+00
1eb09639a1f3b037d80327bcee43a50c49c2578241e43a0cbc762be2142109ee	GC-20261210-030AC809	01M9G2YYK1FFR9277CD7VTE72W	C16F6E45C4F432E4C0553CA27D	2026-12-10 13:40:53.969668+00
51346a6b9218987e5bf5016e1e9db000b8e85781df6d5377b01ed480db03dced	GC-20261210-7C31555E	01M9G2YYQ42MN9MC6AF5QRS9NT	C16F6E45C4F432E4C0553CA27D	2026-12-10 13:40:54.107567+00
bd6bb3019447f6e397a3e7455d8fbaba046205c649fc1aad6306993e753fe592	GC-20261210-1239021B	01M9GGB6GV06P6DTS5JP3YW5PX	7D4DAF2B25AC0614B00DD52808	2026-12-10 17:34:46.79338+00
3ca4cab4b7016b0f5ff4da2418f7eeb3ee58013bb3d4d203290812b77dba3e54	GC-20261210-18AD209E	01M9GGB6N71AX4K0T696SJR3VQ	7D4DAF2B25AC0614B00DD52808	2026-12-10 17:34:46.941044+00
64ddb641f5f35623777fa897d271c1e9fd7ffc31b98d7817ba3a8d2e59c098c9	GC-20261210-056B5DCC	01M9GHMXMMSTQ6GHWTHA24PBDA	01M9GHMX17HHZZ4E8Z474A3D68	2026-12-10 17:57:33.968949+00
db12210e236cdd236ef7cbfbb8c3f748a6ede057dec57e03d4762d0f49f3512a	GC-20261210-844B41A5	01M9GHNBJ9AG61QBTES8B87CX8	01M9GHNAXYBKJB3ZQJ3C0Q5HCP	2026-12-10 17:57:48.231012+00
992ec7a70d8b9ad1c926d811d8e43dc894e0839a02957bd3e6a2f06ea03f0ee8	GC-20261210-633AD056	01M9GHNBQ6DY8EN1G600C5MM51	01M9GHNAXYBKJB3ZQJ3C0Q5HCP	2026-12-10 17:57:48.38759+00
f7290e31ab37e5e6cfd29bf293d53cc563be3e5c9ff4c1d8916f4dff327dbec1	GC-20261210-BBDFE302	01M9GHT6DTTCKZFKTBS4BD8P59	DCCBFA37AD0FFD1E9A1A661800	2026-12-10 18:00:26.795244+00
0f8240f1193d4f6e2936b29fe9da0328b768d87f3cf0806f485655aa6b8b323d	GC-20261210-F40882AA	01M9GHT6JDGTKGENT0TJEHXEWQ	DCCBFA37AD0FFD1E9A1A661800	2026-12-10 18:00:26.946716+00
1581640ccf1c271c58fc0d170b5d4f441438704e7d4c37e98f03f8b2e1c617ab	GC-20261210-CF1077E6	01M9GHZGXGS77G0PC82G44QBCG	AC273BF1AE5FFD5A1E1E4858D6	2026-12-10 18:03:21.376585+00
a5c8cc76042368922ac19c1874ce409644fc83133289bdbe056378a9a5d00030	GC-20261210-C6172083	01M9GHZH1CPZT4QMD0QV86HKAG	AC273BF1AE5FFD5A1E1E4858D6	2026-12-10 18:03:21.507302+00
1f16bb1a314c1ddce1d6d41015f4d54151779e2d7ec00f50bded9d9ae0c7022f	GC-20261210-15EA72A2	01M9GJ2PQZH7S7PHBBESCD7QAE	01M9GJ2P4VB573NZTNPDWZ7MMT	2026-12-10 18:05:05.661844+00
13cfdbad77428dc4d03bb90fb236a02bacdddeca16428527ac37333c5878422c	GC-20261210-BA0860A7	01M9GJ2PV0Q5ZP82W4VG8X33PD	01M9GJ2P4VB573NZTNPDWZ7MMT	2026-12-10 18:05:05.758441+00
9788d4728f5cc6300762bc2d82972636defe2c7abdad296b85acefa6003520d7	GC-20261210-6491A3B2	01M9GJ5MXTFBS757ABCYGFYVYJ	01M9GJ5KD2SQJK7WESG2DZE0T1	2026-12-10 18:06:42.103926+00
6fc2c9c2c41d536c67bad773fa84f5e309512d96133acdd4b015b2a84292a1e4	GC-20261210-435CEBF9	01M9GJ5N13GSRCVNBC4BP1V2KG	01M9GJ5KD2SQJK7WESG2DZE0T1	2026-12-10 18:06:42.210362+00
a61d5dd1ed0b07fb2ba95f128ee83f7b01d23baaeaf74fd9d6321083ff041061	GC-20261210-BED2D936	01M9GJ624SV7NAY5SMMP1QRNQD	01M9GJ61K0VCZ0XNP21SHP8SV8	2026-12-10 18:06:55.640129+00
666b5fed30dd670755a477d68c1f60c607391589597df81fff945864f0f292a4	GC-20261210-6903A8F2	01M9GJ627VJDPW3Y0MA4CXY5ED	01M9GJ61K0VCZ0XNP21SHP8SV8	2026-12-10 18:06:55.738645+00
6171e792ba6766ae19dd552578bbae3b5b64d12ef1780cf2c9ee8c803940c479	GC-20261210-17C9F797	01M9GS14GGD0R6FMG5YMRS6YCT	01M9GS13T8D9TTRBQKM394BDGK	2026-12-10 20:06:34.254246+00
392674fb6c7f745bb68ddc99a0a111d73c0a0d2e43edbd3b375421244533a2ae	GC-20261210-13B60E8F	01M9GS14MRW416X2PVSGB2ZH6X	01M9GS13T8D9TTRBQKM394BDGK	2026-12-10 20:06:34.391024+00
deb87f422faa7cd74bd58f353c063eb24417515a4756f4a3d52e8bac7ebc221b	GC-20261210-3355AF6A	01M9GT5BPFVG3PMY5YP5R6D9G1	A203C2FF4F048E501EF8DDA2D2	2026-12-10 20:26:21.248899+00
3ab56ae23090e7ebcb8c9811130c28fd8550553acbcaa72fbf2ac1dd2e2a0059	GC-20261210-E69F9F27	01M9GT5BTY3WW6B5ED37W715J3	A203C2FF4F048E501EF8DDA2D2	2026-12-10 20:26:21.395998+00
8810c15854283d3936e389fec84141f08a926378883ac084bac32dd5a5487d9a	GC-20261210-9E96E944	01M9GTBVMP2S5S7G3H5XNR869C	9367D1A3C30C91ADCAC02B25E9	2026-12-10 20:29:54.18263+00
6494d2faaaf2e513975b4b9bb1ea4c7d8d5b260e5a08966bb569bf0f0fb16321	GC-20261210-A3C2EF9C	01M9GTBVRFN9V614EN2NQC3T9Z	9367D1A3C30C91ADCAC02B25E9	2026-12-10 20:29:54.310294+00
3162b86b764c6fc3e89b1bb0ba92cb265ee8ecf8749ef34994778bbbf087f781	GC-20261210-0F6813CC	01M9GTJQDNPM9VZHTW69X3GH5R	9B91B817FD5EBE61E7F41743E9	2026-12-10 20:33:39.236221+00
be6eb8ba053a57ce55979263dc14944f735eff5dc0ee6ebc5f928c69c33c8c19	GC-20261210-3880875F	01M9GTJQHPRNXEG2E1E33DR87R	9B91B817FD5EBE61E7F41743E9	2026-12-10 20:33:39.371575+00
41ef0b2c4e6029a0c5b51efb852ebeb73c2fd3634eb8786d0f88c9a34cda1640	GC-20261210-CCEDEF3A	01M9GTP27X7YPR9598WZWSGDMY	01M9GTNZM777EZYX4MDQKGCED0	2026-12-10 20:35:28.635793+00
36b2ce2e2d54e2cf63dec3bcfe6aae25b385a014a58235f1ad7cfaf61d49bba1	GC-20261210-9190A7C2	01M9GTP2BGZ2RQKVTFQE7Y4Q99	01M9GTNZM777EZYX4MDQKGCED0	2026-12-10 20:35:28.750014+00
c0cedc046a1412b2e0c0bd8be528f767e7f9b03ed72e10a39678fb6d96247c50	GC-20261210-5C739CD3	01M9GZRMJYWGFVXD8ESCPVN5S9	72B8F17263B81BAFA068BAEEDD	2026-12-10 22:04:15.821217+00
75233f8feb685166fa56361963d4b10f4e867b83c5a1f04fe3f095d8a5353d23	GC-20261210-4BFA4B9E	01M9GZRMS5W5ZYYGZ5PZFK7NWZ	72B8F17263B81BAFA068BAEEDD	2026-12-10 22:04:16.028787+00
09ef8e4009f7c3a937b36599ce8e8b2053234283e0e4325160f495af3d382783	GC-20261210-00C5A673	01M9GZWFA5MF6478X19E9SCGXN	6655704969E036DB7ACE9F7803	2026-12-10 22:06:21.496216+00
5e42c269d56950d822d8abce78efca69d72ebb998e2f78eb23b778b0539bbcdd	GC-20261210-D73A0C78	01M9GZWFDT3YNSYPEPAF872X97	6655704969E036DB7ACE9F7803	2026-12-10 22:06:21.616383+00
\.


--
-- Data for Name: order_fulfillment_bridge; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.order_fulfillment_bridge (id, tenant_id, order_id, order_no, quote_id, anchor_id, checkout_attempt_id, status, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: order_item; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.order_item (id, tenant_id, order_id, product_id, product_name, product_description, amount_minor, pricing_currency, digital_file_id, cover_file_id, created_at) FROM stdin;
\.


--
-- Data for Name: order_settlement_evidence_binding; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.order_settlement_evidence_binding (binding_id, tenant_id, order_id, order_item_id, order_no, quote_id, quote_hash, checkout_attempt_id, payment_event_id, payment_event_ref, payment_event_digest, financial_event_id, financial_event_digest, journal_id, fact_mode, evidence_sha256, policy_version, amount_minor, currency, status, created_at) FROM stdin;
\.


--
-- Data for Name: password_reset_token; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.password_reset_token (id, user_id, token_hash, expires_at, used_at, created_at) FROM stdin;
\.


--
-- Data for Name: payment_operation; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.payment_operation (operation_id, tenant_id, provider, external_event_id, payment_intent_id, l1_key, expected_generation, active_attempt_id, status, side_effect_status, updated_at_ms) FROM stdin;
\.


--
-- Data for Name: payment_state; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.payment_state (tenant_id, payment_intent_id, state, seen_event_ids, seen_event_digests, updated_at_ms) FROM stdin;
\.


--
-- Data for Name: payment_state_transition_audit; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.payment_state_transition_audit (audit_id, tenant_id, payment_intent_id, external_event_id, operation_id, from_state, to_state, event_type, reason, fulfillment_signal, result_kind, requires_alert, recorded_at_ms) FROM stdin;
\.


--
-- Data for Name: platform_audit_log; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.platform_audit_log (id, actor_user_id, actor_role, action_type, target_type, target_id, reason, result, created_at, actor_source, operation_ref) FROM stdin;
\.


--
-- Data for Name: platform_role; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.platform_role (user_id, role, display_name, created_at, created_by, revoked_at) FROM stdin;
\.


--
-- Data for Name: platform_session; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.platform_session (id, user_id, token_hash, expires_at, revoked_at, created_at) FROM stdin;
\.


--
-- Data for Name: product; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.product (id, tenant_id, store_id, name, description, cover_file_id, digital_file_id, category, amount_minor, pricing_currency, type, status, created_at, updated_at, archived_at) FROM stdin;
\.


--
-- Data for Name: product_category_policy; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.product_category_policy (category_code, status, policy_version, reason, updated_by, updated_at) FROM stdin;
digital	allowed	P25-FIXTURE-1	Phase25 isolated fixture	01M9GHMX9TDPP362YBRW5V47E5	2026-12-10 17:57:33.751325+00
design_service	allowed	P26-DEFAULT-1	Digital service admission	00000000000000000000000000	2026-12-10 22:03:40.021862+00
physical	review_required	P26-DEFAULT-1	Not admitted without review	00000000000000000000000000	2026-12-10 22:03:40.025273+00
restricted	restricted	P26-DEFAULT-1	Existing listings only	00000000000000000000000000	2026-12-10 22:03:40.026525+00
prohibited	prohibited	P26-DEFAULT-1	Never admitted	00000000000000000000000000	2026-12-10 22:03:40.028055+00
\.


--
-- Data for Name: provider_event_inbox; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.provider_event_inbox (l1_key, provider, external_event_id, tenant_id, payment_intent_id, first_digest, first_summary, event_type, created_at_ms, immutable) FROM stdin;
\.


--
-- Data for Name: provider_merchant_account; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.provider_merchant_account (tenant_id, provider_id, provider_account_id, gcos_merchant_id, legal_entity_type, country_code, onboarding_status, verification_status, payment_activation_status, payout_eligibility_status, restricted_capability, provider_last_verified_at, provider_status_source, status_reason, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: provider_onboarding_status; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.provider_onboarding_status (tenant_id, status, status_source, provider_ref, updated_by, updated_at) FROM stdin;
\.


--
-- Data for Name: provider_transaction_binding; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.provider_transaction_binding (id, tenant_id, order_id, payment_intent_id, binding_id, provider_id, provider_account_id, provider_payment_reference, created_at) FROM stdin;
\.


--
-- Data for Name: provider_webhook_event; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.provider_webhook_event (id, tenant_id, provider_id, provider_account_id, provider_event_id, event_type, payload_sha256, signature_verified, sequence_hint, received_at, processing_status) FROM stdin;
\.


--
-- Data for Name: public_store_index; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.public_store_index (slug, store_id, tenant_id, is_public, updated_at) FROM stdin;
rt-ba4a9ca9d881a3c6dbc9bc4bd7	BA4A9CA9D881A3C6DBC9BC4BD7	B47D585ABDC2CD358DD600F65F	t	2026-12-10 13:39:48.255454+00
rt-3bfa1a7be7868b608d963af4b3	3BFA1A7BE7868B608D963AF4B3	D402DEB62057146F977A09FA70	t	2026-12-10 13:40:06.333617+00
rt-7c737df0fb6f3f82b19d3499c4	7C737DF0FB6F3F82B19D3499C4	7EEDEAE0F5DD107032DED6DA74	t	2026-12-10 13:40:24.342639+00
store-a-n2khjn	01M9G2YKT7S1T2T09KB9SPPT4V	01M9G2YKT70GE493E7ZKN2KHJN	t	2026-12-10 13:40:42.959964+00
store-a-pbq74f	01M9G2YM7EN2VHYTDG5MC0792M	01M9G2YM7E8122RYC3D0PBQ74F	t	2026-12-10 13:40:43.380312+00
store-a-bf1rse	01M9G2YMKB9J74SDCHQ8Z3BSC5	01M9G2YMKBS6NNVTV02XBF1RSE	t	2026-12-10 13:40:43.761506+00
store-a-209908	01M9G2YN0N10KP9G5XG4D8BFWY	01M9G2YN0NBBQ6MQ9Z42209908	t	2026-12-10 13:40:44.187328+00
store-a-dq65tj	01M9G2YNDS9JSZVZHAD03RNP9A	01M9G2YNDS7FESNNV6D0DQ65TJ	t	2026-12-10 13:40:44.606864+00
store-a-sjqxgq	01M9G2YNWCEW9VH5MX09Y4VNEX	01M9G2YNWCZR391CV9ASSJQXGQ	t	2026-12-10 13:40:45.075833+00
store-a-jeta5k	01M9G2YPD1QEJMANE6B7DN5PGV	01M9G2YPD18558GYEK4XJETA5K	t	2026-12-10 13:40:45.60696+00
store-b-zcv6tc	01M9G2YPE3N5E8GK12BK78H29C	01M9G2YPE3N8DRDXYJRPZCV6TC	t	2026-12-10 13:40:45.640005+00
store-a-n465p2	01M9G2YPTN324N1Z4Q77MA1NGM	01M9G2YPTNSXA8ZCQAAYN465P2	t	2026-12-10 13:40:46.042125+00
store-a-bzq6s3	01M9G2YQ6XM3J02F7R60GNJCB1	01M9G2YQ6XY91A6ER7MQBZQ6S3	t	2026-12-10 13:40:46.435555+00
store-a-jyks8r	01M9G2YQKSA47BWRWPFAXHQ4ZB	01M9G2YQKSA7K656A8X0JYKS8R	t	2026-12-10 13:40:46.84707+00
store-a-h7xtw5	01M9G2YQZVS4Q4AAZZACQT0563	01M9G2YQZT4E7N1S1HGQH7XTW5	t	2026-12-10 13:40:47.23228+00
store-b-w71ema	01M9G2YR01K0XZF7FF5C9K6T4Y	01M9G2YR01XZHF0XJJMTW71EMA	t	2026-12-10 13:40:47.237744+00
store-a-eaw01z	01M9G2YRD7QT26GXSRJPD4TCJK	01M9G2YRD75X1GY5Z4D0EAW01Z	t	2026-12-10 13:40:47.661154+00
store-a-rzgwn6	01M9G2YRT3HR2J68P1469Y7WAP	01M9G2YRT3FJPMNM4BPJRZGWN6	t	2026-12-10 13:40:48.074994+00
store-a-5d71dp	01M9G2YS828T8R572AXZ9CDKRX	01M9G2YS82Q3QPV9V2QT5D71DP	t	2026-12-10 13:40:48.518943+00
store-b-rj3p1d	01M9G2YS88QG9N7R935VTF49B1	01M9G2YS88Z91G3HJX4CRJ3P1D	t	2026-12-10 13:40:48.524107+00
store-a-4n5dk1	01M9G2YSMRK5JTQH8MQKMB7YH5	01M9G2YSMRTXM5HQ7S024N5DK1	t	2026-12-10 13:40:48.925755+00
rt-1aced3dd565ad40272b19fa027	1ACED3DD565AD40272B19FA027	C16F6E45C4F432E4C0553CA27D	t	2026-12-10 13:40:53.637549+00
store-a-59hrdr	01M9G2YZPYADA7R4N3PJH3SBXD	01M9G2YZPYYN3W4HEH4359HRDR	t	2026-12-10 13:40:55.142444+00
store-b-60ag24	01M9G2YZQ835ZWJ1BBK3M9Z87R	01M9G2YZQ8A7AGAMZMTD60AG24	t	2026-12-10 13:40:55.149095+00
store-a-xareaq	01M9G2Z035PVTD2CG9WFD5XW64	01M9G2Z035EEEBQ8EZK3XAREAQ	t	2026-12-10 13:40:55.531502+00
store-a-je617g	01M9G2Z0EC2MA34QJAX06JD52P	01M9G2Z0EC7KREJVKVG9JE617G	t	2026-12-10 13:40:55.890509+00
store-a-z7s74v	01M9G2Z0ST19E6733ADW2T2RBK	01M9G2Z0ST93442HX9KNZ7S74V	t	2026-12-10 13:40:56.25647+00
store-b-e81y28	01M9G2Z0T1Z2Z6S33VSMT0TQZB	01M9G2Z0T11R1A3CS0WBE81Y28	t	2026-12-10 13:40:56.261464+00
store-a-crpmhk	01M9G2Z15V2SMNJ079M1D81AFP	01M9G2Z15VQRW5360C3NCRPMHK	t	2026-12-10 13:40:56.641517+00
store-a-y1hmcd	01M9G2Z1JCCFVN49GTVWQZEX52	01M9G2Z1JCKCZ6V02978Y1HMCD	t	2026-12-10 13:40:57.041776+00
store-a-2qyj21	01M9G2Z207VRZVSC255ZE4VNAZ	01M9G2Z2075DAEPP25R82QYJ21	t	2026-12-10 13:40:57.485472+00
store-a-b6qwys	01M9G2Z2D0JTZR02QSZ1F02YZ8	01M9G2Z2D09JGYTNN8X8B6QWYS	t	2026-12-10 13:40:57.894185+00
store-a-j8fk86	01M9G2Z2SF9C6MR284ZV8JTA0P	01M9G2Z2SFEQT288ZHKGJ8FK86	t	2026-12-10 13:40:58.293648+00
store-b-2zwnkj	01M9G2Z2SPR01DYZVKGAP1SBSC	01M9G2Z2SPZKRYZ7AFKT2ZWNKJ	t	2026-12-10 13:40:58.299847+00
store-a-ke54ep	01M9G2Z36NV3N9H94GC7EDBH74	01M9G2Z36NBXFSSGWYDQKE54EP	t	2026-12-10 13:40:58.715022+00
store-a-wrkte8	01M9G2Z3MD0VKN950C1HWFAB46	01M9G2Z3MDHC79QEG03ZWRKTE8	t	2026-12-10 13:40:59.155297+00
store-a-nggt9n	01M9G2Z41NXGXCMJZWKWWFQJAH	01M9G2Z41N20X3VWCGAGNGGT9N	t	2026-12-10 13:40:59.579981+00
store-a-0cc1rt	01M9G2Z4F2D7D1H6M2RVJ43K6H	01M9G2Z4F2RK3FAE6HYN0CC1RT	t	2026-12-10 13:41:00.008564+00
store-a-eqgrpd	01M9G2ZNQ5ME30YW3FHHW5QF6N	01M9G2ZNQ5EESM3HKMSFEQGRPD	t	2026-12-10 13:41:17.677367+00
store-b-6fzk33	01M9G2ZNQFBCZYP1W0EWMHCEHN	01M9G2ZNQFPPYG6PCJ7C6FZK33	t	2026-12-10 13:41:17.684352+00
store-a-tyk5xh	01M9G2ZP4CXYPRAW1NQCXDET0X	01M9G2ZP4C9YW4R05NPATYK5XH	t	2026-12-10 13:41:18.098544+00
store-a-t67vzt	01M9G2ZPHCRXDTHKBPKPHP7Q6B	01M9G2ZPHCH0RAXXATDRT67VZT	t	2026-12-10 13:41:18.515171+00
store-a-0pjt7q	01M9G2ZPY32B37GBF3603HSRNX	01M9G2ZPY39BYHT026SD0PJT7Q	t	2026-12-10 13:41:18.921231+00
store-b-3k6cn1	01M9G2ZPYA9WWY0MWTT0FB5P5Y	01M9G2ZPYAV2DEYX4MVM3K6CN1	t	2026-12-10 13:41:18.926616+00
store-a-3xaptc	01M9G2ZQA2D9K38NMQHMHR1YH1	01M9G2ZQA2YSCWM34HHX3XAPTC	t	2026-12-10 13:41:19.305114+00
store-p1-1796910105410	01M9G30GT5WP1SKV5BXGZ79CDV	01M9G30GSFDVD48CB53WHANDV1	f	2026-12-10 13:41:45.41181+00
store-p2-1796910105822	01M9G30H71S8BQSQAN2475MXKV	01M9G30H6PCHWNDDZ15WWWR3RM	f	2026-12-10 13:41:45.824424+00
store-p3a-1796910106236	01M9G30HKYXAZNKJVXM6J3YJ8R	01M9G30HKKYKNKGFC2SFXNDDDQ	f	2026-12-10 13:41:46.237989+00
store-p3b-1796910106293	01M9G30HNQH94GP9YXSJ9P6Y4H	01M9G30HNE1SDHJD89ENN7QF1M	f	2026-12-10 13:41:46.29503+00
store-p4a-1796910106681	01M9G30J1T5ZV6D2D309HEMCC3	01M9G30J1HB4NS41AJ5E1DP637	f	2026-12-10 13:41:46.682578+00
store-p4b-1796910106735	01M9G30J3GNY33K46X0A61641C	01M9G30J38ZMWSCJ6ZJ3JKMCGJ	f	2026-12-10 13:41:46.736737+00
task001-store	01TASK001STO00000000000001	01TASK001TEN00000000000001	f	2026-12-10 15:36:39.635406+00
store-a-0z29ep	01M9GFYJMFX5V7NTAFG2P1ZBGA	01M9GFYJMFTM8MRCWC6G0Z29EP	t	2026-12-10 17:27:53.24263+00
store-b-k9stme	01M9GFYJN1CREXY6RTMTZJB2H0	01M9GFYJN1D75ENHEAD3K9STME	t	2026-12-10 17:27:53.253832+00
store-a-akwfxx	01M9GFYK0NWRRKDN0YH82PWAVE	01M9GFYK0N99PVDSPF2EAKWFXX	t	2026-12-10 17:27:53.626695+00
store-a-28zm2b	01M9GFYKBPR0ZZ7GSQA4ENGQT8	01M9GFYKBP60W8RY804Q28ZM2B	t	2026-12-10 17:27:53.97994+00
store-a-tfp0hh	01M9GFYKQ2AT90T51EMYCBDNYQ	01M9GFYKQ2BXJQF0JTBQTFP0HH	t	2026-12-10 17:27:54.344315+00
store-b-evg8ht	01M9GFYKQ9X3EKXVZMFS8G0XQ5	01M9GFYKQ9M5BR1FP26VEVG8HT	t	2026-12-10 17:27:54.349573+00
store-a-rjva36	01M9GFYM3HBTWY7C9Q44Q0C27X	01M9GFYM3HEH33CWBVE9RJVA36	t	2026-12-10 17:27:54.743576+00
store-a-h7revv	01M9GG95Z7MATA02RW48SCN0RC	01M9GG95Z754ZC5X47VDH7REVV	t	2026-12-10 17:33:40.722216+00
store-b-wzgvp1	01M9GG95ZPP0S8BP428M53KN44	01M9GG95ZPXE6F29TFEQWZGVP1	t	2026-12-10 17:33:40.732426+00
store-a-y3na76	01M9GG96DBS0V8SX5WJZQG0G1N	01M9GG96DBJ69B243VCWY3NA76	t	2026-12-10 17:33:41.170781+00
store-a-k8yvmh	01M9GG96TBX52VNFBD1XB1ZWAW	01M9GG96TBGBK4QJF29CK8YVMH	t	2026-12-10 17:33:41.585467+00
store-a-gfsqw6	01M9GG977QQ9STYN0W4CDJX0J4	01M9GG977QTF8HW3EEW2GFSQW6	t	2026-12-10 17:33:42.01338+00
store-b-3b6661	01M9GG977Y2TYRVNEG9NRQEAHD	01M9GG977YPVMBAJMPR13B6661	t	2026-12-10 17:33:42.019359+00
one-store-x	01M9GZY3PEWQM83VQRGRS06T83	01M9GZY3P3YB7619CJ71FHGE3V	f	2026-12-10 22:07:15.149116+00
iso-store-a	01M9GZY4EXGTF8EHKP6QJ9MYAC	01M9GZY4D25RMQG0PK42NP6MNH	f	2026-12-10 22:07:15.932381+00
trust-store-d	01M9GZY4TJYZTMM20MPCBJW532	01M9GZY4T9PADJHCJNH99A87XY	f	2026-12-10 22:07:16.305127+00
store-a-9aj46g	01M9GG97M8ECC9KVYR4XXK54D7	01M9GG97M8RFHWSZQC4V9AJ46G	t	2026-12-10 17:33:42.415248+00
store-a-b0s3z1	01M9GGABCHBRW2D3TE9JQD2E31	01M9GGABCHWCYPNYTR2WB0S3Z1	t	2026-12-10 17:34:19.033455+00
store-a-vm3a8c	01M9GGABTWHT54T7ASHBM2Y72W	01M9GGABTWA5VFAVB089VM3A8C	t	2026-12-10 17:34:19.491692+00
store-a-7we9zj	01M9GGAC7CGCRFRR696Z5SXY97	01M9GGAC7CGGJNZ70YN37WE9ZJ	t	2026-12-10 17:34:19.891141+00
store-a-axag9q	01M9GGACMC0CC2W5M1XTSWH9C5	01M9GGACMCB1MY3C1TGFAXAG9Q	t	2026-12-10 17:34:20.307509+00
store-a-kgzbm3	01M9GGAD1STQZ05ZAK6TKTFDTG	01M9GGAD1SAHJB5NYNV9KGZBM3	t	2026-12-10 17:34:20.737165+00
store-a-fbee5s	01M9GGADFSPXE29FN8RR2H79N6	01M9GGADFSJQ6Y7CM0XNFBEE5S	t	2026-12-10 17:34:21.183922+00
store-a-n4a3qh	01M9GGADXEAT8G7BHKSMAEMFQ1	01M9GGADXEWZNBCEHN6CN4A3QH	t	2026-12-10 17:34:21.622112+00
store-b-cybw4v	01M9GGADYJ4QZQ4A23P7T5YPX4	01M9GGADYJ7JYH9J9XP1CYBW4V	t	2026-12-10 17:34:21.65691+00
store-a-w2yaax	01M9GGAEBVM90AQGAEBEY9K1Z3	01M9GGAEBV3PV47J6MP5W2YAAX	t	2026-12-10 17:34:22.082323+00
store-a-8a9tpx	01M9GGAERY4WCD2M7W9X4KR0KT	01M9GGAERYA4RGT3D45R8A9TPX	t	2026-12-10 17:34:22.500688+00
store-a-px7p76	01M9GGAF6RQ902YBZZG97D9ZXM	01M9GGAF6RPTKCKCSAK4PX7P76	t	2026-12-10 17:34:22.943054+00
store-a-89nex1	01M9GGAFMMRF3EGMG55ACYXDZE	01M9GGAFMMR8T50QCA3C89NEX1	t	2026-12-10 17:34:23.387795+00
store-b-4hk48k	01M9GGAFMV6BG2SZ09RVNK8ST0	01M9GGAFMV1SSZZFWDFA4HK48K	t	2026-12-10 17:34:23.393571+00
store-a-hqgt4c	01M9GGAG1K8PGRQCZ5CTV77D9H	01M9GGAG1K7711QH2W0SHQGT4C	t	2026-12-10 17:34:23.80266+00
store-a-v0yxmm	01M9GGAGEPA3XR875HN4TK5SJH	01M9GGAGEP0601REB3NWV0YXMM	t	2026-12-10 17:34:24.222621+00
store-a-kbamvw	01M9GGAGW02BWFSPVXDGT34EBC	01M9GGAGW0G02K02YWM5KBAMVW	t	2026-12-10 17:34:24.647975+00
store-b-2vs6ma	01M9GGAGW8GHB4EMMWS20011Q1	01M9GGAGW8ZM0E77NR0V2VS6MA	t	2026-12-10 17:34:24.653228+00
store-a-c45mm9	01M9GGAH9AB2HGBEB2N8T2BTAD	01M9GGAH9A4NNA3XMKW1C45MM9	t	2026-12-10 17:34:25.07345+00
rt-f23d4ae5b26ff7793fc76c4d67	F23D4AE5B26FF7793FC76C4D67	7D4DAF2B25AC0614B00DD52808	t	2026-12-10 17:34:38.908264+00
store-a-8pr83g	01M9GGB7M6C5TAPM0QAVCEBNZ7	01M9GGB7M6EZTPTXTPMH8PR83G	t	2026-12-10 17:34:47.950819+00
store-b-4xtzj1	01M9GGB7MGQA0MQNHYRX0K0PJ3	01M9GGB7MG35HY0P3PZD4XTZJ1	t	2026-12-10 17:34:47.962644+00
store-a-1ec8hy	01M9GGB81HGMWB884JXNXRM0BX	01M9GGB81HTXZR6SZS4N1EC8HY	t	2026-12-10 17:34:48.375312+00
store-a-befcpz	01M9GGB8DGK3WTMGWC3EFT6F0R	01M9GGB8DG5W9NPH3GV5BEFCPZ	t	2026-12-10 17:34:48.758325+00
store-a-nxrjyq	01M9GGB8SF2PGSA3RXC271BZKK	01M9GGB8SFCNRPKBAJV3NXRJYQ	t	2026-12-10 17:34:49.141983+00
store-b-pekyk5	01M9GGB8SPYAH8PGPKTYXESCJS	01M9GGB8SPTDBPPCG29FPEKYK5	t	2026-12-10 17:34:49.146845+00
store-a-x2ktps	01M9GGB969WY3DGEDJJ4FAGFER	01M9GGB969FG0QA3VP0XX2KTPS	t	2026-12-10 17:34:49.551352+00
store-a-fkx0g1	01M9GGB9JYQX2NYGTSEFPB3WMZ	01M9GGB9JYDC6N44DXK1FKX0G1	t	2026-12-10 17:34:49.956688+00
store-a-m8mjqm	01M9GGBA0BZ2E4K6GG7A8XNJ2A	01M9GGBA0B627N75XZHQM8MJQM	t	2026-12-10 17:34:50.385747+00
store-a-ypk3en	01M9GGBACYXPCK47CHZ8KMCP56	01M9GGBACYJXRH001839YPK3EN	t	2026-12-10 17:34:50.789029+00
store-a-aqfycg	01M9GGBAV03ARXNJ4DE2QR4DMZ	01M9GGBAV0SAE4RZQ2P8AQFYCG	t	2026-12-10 17:34:51.241739+00
store-b-xcv86c	01M9GGBAVATHN1W35SXY26K1AW	01M9GGBAVAC3590GCHYKXCV86C	t	2026-12-10 17:34:51.249276+00
store-a-cer1fs	01M9GGBBFFT3SX1RYZHG6GKZWS	01M9GGBBFFXA19BJH20PCER1FS	t	2026-12-10 17:34:51.895079+00
store-a-kwmphp	01M9GGBC0N3DA6W24TM6M7KNDX	01M9GGBC0NDMSJSY42Y0KWMPHP	t	2026-12-10 17:34:52.443975+00
store-a-wea7td	01M9GGBCJ3NAJP3THBBN1GSG4N	01M9GGBCJ3VN3MYC3ZCQWEA7TD	t	2026-12-10 17:34:53.003049+00
store-a-cm54m4	01M9GGBD0C5EGV4DY2AB8DS58W	01M9GGBD0CSCKKR0NZWECM54M4	t	2026-12-10 17:34:53.458588+00
store-a-g7zwdw	01M9GGBY4H0M98BR3FR9NMG1YX	01M9GGBY4H40W7G3JVF4G7ZWDW	t	2026-12-10 17:35:11.000725+00
store-b-fdz361	01M9GGBY4WVH22J6A3531XCDMC	01M9GGBY4W3D7771MRS6FDZ361	t	2026-12-10 17:35:11.00927+00
store-a-ec61a2	01M9GGBYHQSTAJDJZ20NEJCS2Q	01M9GGBYHQFGHX7APHBQEC61A2	t	2026-12-10 17:35:11.422988+00
store-a-qz9z6p	01M9GGBYX7JDR1A6CCZBC7JP76	01M9GGBYX7EV045ZKMSPQZ9Z6P	t	2026-12-10 17:35:11.789499+00
store-a-vnep8n	01M9GGBZ91DEEVV2K8A8TCDHV8	01M9GGBZ91BYA0R8PQGBVNEP8N	t	2026-12-10 17:35:12.166386+00
store-b-n6vasj	01M9GGBZ97FSBKKNK9PKDAQ7GF	01M9GGBZ97531SBNJX9RN6VASJ	t	2026-12-10 17:35:12.172146+00
store-a-ejz7pb	01M9GGBZMBKH9EQRJFZFJ3Z4GR	01M9GGBZMBM1FM5VNYV0EJZ7PB	t	2026-12-10 17:35:12.529803+00
store-p1-1796924138536	01M9GGCS1AMNX4EVWFSWWHS6PQ	01M9GGCS0NWPW4M2Z79A5DMS1N	f	2026-12-10 17:35:38.536962+00
store-p2-1796924138935	01M9GGCSDSSHQAXNCCHD1NPTCW	01M9GGCSDD1F93KBTAVZNXF994	f	2026-12-10 17:35:38.936271+00
store-p3a-1796924139317	01M9GGCSSQJX6MWDSV5P3GCKK4	01M9GGCSSEYWYSQH4VRDK5G056	f	2026-12-10 17:35:39.318072+00
store-p3b-1796924139377	01M9GGCSVK2EB4XY9YABYJ59CQ	01M9GGCSV91KHM5PP0Y7QESHGR	f	2026-12-10 17:35:39.378429+00
store-p4a-1796924139758	01M9GGCT7GNADVNTSKYZVHH1KW	01M9GGCT753C2ZH3A02E9F40NV	f	2026-12-10 17:35:39.759321+00
store-p4b-1796924139816	01M9GGCT9AYF5YPN4J4B80YN0Q	01M9GGCT91B1SKJ5AGGZDBB646	f	2026-12-10 17:35:39.816962+00
p25-store-1796924800	01M9GH101RNRMNX4FNRJ7AGFN9	01M9GH0ZXVDY2WXZ156SCHC7N9	t	2026-12-10 17:46:41.469464+00
store-p1-1796924923356	01M9GH4QEZTMZDBT94D486ZGE8	01M9GH4QE64GCRM1E07AD4PXSC	f	2026-12-10 17:48:43.356879+00
store-p2-1796924923774	01M9GH4QVZPX6K2JZGW5TAEDEW	01M9GH4QVNMFT7ZMPBNHNPKSEE	f	2026-12-10 17:48:43.774759+00
store-p3a-1796924924155	01M9GH4R7X8HNJS9EWPWQTQ84J	01M9GH4R7H9CSP3B4MPB28ERAD	f	2026-12-10 17:48:44.155917+00
store-p3b-1796924924209	01M9GH4R9KY4SC58HFDN3M6M3A	01M9GH4R9AN6SK2WRYYGVEF43M	f	2026-12-10 17:48:44.20982+00
store-p4a-1796924924587	01M9GH4RNDE7C7G5STA9TG5VS2	01M9GH4RN3QP029Q6AT9QASVR1	f	2026-12-10 17:48:44.58839+00
store-p4b-1796924924643	01M9GH4RQ4VTVCV0TTAXRQ93KH	01M9GH4RPWSE1Z4VK13QAJBHBM	f	2026-12-10 17:48:44.643436+00
store-p25-gate-1796924925052	01M9GH4S3YTTMJTQ9MSFTQF0XJ	01M9GH4S3M663D4ZXGWJQGNR2Z	f	2026-12-10 17:48:45.052993+00
store-p1-1796924933211	01M9GH512Y110G9VBE5C8RA36F	01M9GH5129DHW6XW10ZVXH3M13	f	2026-12-10 17:48:53.213724+00
store-p2-1796924933617	01M9GH51FKW1ZPFCAD8PE5WWPP	01M9GH51F91R52NVK4XG5G6SET	f	2026-12-10 17:48:53.619737+00
store-p3a-1796924933987	01M9GH51V5HQX7G5F97F2YX6V8	01M9GH51TWNGV47M02X7YTH9BE	f	2026-12-10 17:48:53.98927+00
store-p3b-1796924934043	01M9GH51WX4MS7KS5TQD9E3D0V	01M9GH51WKHMDHJFD6V1712FPG	f	2026-12-10 17:48:54.04516+00
store-p4a-1796924934426	01M9GH528V9THZRK10DNSK8A3Z	01M9GH528J4HARPNH4TZJZ6H6X	f	2026-12-10 17:48:54.427676+00
store-p4b-1796924934483	01M9GH52ANJ600TSMJN0M9BE0N	01M9GH52ABDR8VAQ4WF8XJENRP	f	2026-12-10 17:48:54.485422+00
store-p25-gate-1796924934890	01M9GH52QBNNPNAA566QMX2MW5	01M9GH52Q2P5ZCC6XA05QY4E2S	f	2026-12-10 17:48:54.891916+00
store-p1-1796924950591	01M9GH5J22YY4GD5W4MZVX0HNF	01M9GH5J17NECDDEDY23VW9TFK	f	2026-12-10 17:49:10.591984+00
store-p2-1796924951019	01M9GH5JFEYRP4YNQM7DH9N7QK	01M9GH5JF2QPWJCW74TG2JE7Y8	f	2026-12-10 17:49:11.020264+00
store-p3a-1796924951451	01M9GH5JWX4WXNES8W8A0RETHM	01M9GH5JWFTEHFKBQXKXNEPRF9	f	2026-12-10 17:49:11.451463+00
store-p3b-1796924951515	01M9GH5JYXGXW2ZS9R0WMXERB4	01M9GH5JYJN84T21KJT64XF89H	f	2026-12-10 17:49:11.515735+00
store-p4a-1796924951952	01M9GH5KCJFD24STGSMJG705S6	01M9GH5KC6E8PGFPV69RH3DQQF	f	2026-12-10 17:49:11.952465+00
store-p4b-1796924952013	01M9GH5KEET2WKEK5T59K5NBEN	01M9GH5KE5RS299S93QFVQGT9C	f	2026-12-10 17:49:12.013546+00
store-p25-gate-1796924952461	01M9GH5KWGGK065C4GF1X74QV4	01M9GH5KW4Q9B4VEDP0Y3VX3MJ	f	2026-12-10 17:49:12.461929+00
p25-store-1796925440	01M9GHMH7N3FZBAYPVGW9VW1N5	01M9GHMH31AHKGXFFVP5NK2RFS	f	2026-12-10 17:57:21.266979+00
p25-store-1796925453	01M9GHMX4NRHJ81C7ZS8B6TA80	01M9GHMX17HHZZ4E8Z474A3D68	t	2026-12-10 17:57:33.926221+00
p25-store-1796925467	01M9GHNB148PJSJA4TPXQES9ZC	01M9GHNAXYBKJB3ZQJ3C0Q5HCP	t	2026-12-10 17:57:48.184758+00
store-a-kxz4c8	01M9GHSVH0MR70W76F9TVNMRY9	01M9GHSVH0X7FMRGZYWNKXZ4C8	t	2026-12-10 18:00:15.656899+00
store-a-jx0zjh	01M9GHSVYXJQZ4FMBJ14H4RFZF	01M9GHSVYXDE4Y8E5AKXJX0ZJH	t	2026-12-10 18:00:16.099406+00
store-a-yxyhyz	01M9GHSWAXY3SSJNC2VGFCQVC6	01M9GHSWAXMVCT7V5YC2YXYHYZ	t	2026-12-10 18:00:16.483301+00
store-a-6zkc49	01M9GHSWQ5G6JYBMABEXC5Z677	01M9GHSWQ5XJPBC2EA9W6ZKC49	t	2026-12-10 18:00:16.878599+00
store-a-g9fnet	01M9GHSX32VPHYTHE5TAHKGTMH	01M9GHSX326NYK6XNNDPG9FNET	t	2026-12-10 18:00:17.256718+00
store-a-gv3418	01M9GHSXEKJT54C19JWZCNTN68	01M9GHSXEK0N7KFCD8YNGV3418	t	2026-12-10 18:00:17.624208+00
store-a-jgn0q0	01M9GHSXV2FCYCYHSQYP1A5CEW	01M9GHSXV28T928R82RMJGN0Q0	t	2026-12-10 18:00:18.023784+00
store-b-1def3h	01M9GHSXW3K1D9JPFTRJ3ZAFRR	01M9GHSXW304PAMPEBTD1DEF3H	t	2026-12-10 18:00:18.055311+00
store-a-5r2bx6	01M9GHSY89R26YHAD4VT36NQPX	01M9GHSY890NC9BGRMVS5R2BX6	t	2026-12-10 18:00:18.447304+00
store-a-q9qghk	01M9GHSYKXMJWQEMW3R84FP03H	01M9GHSYKXKCEPBHSM3PQ9QGHK	t	2026-12-10 18:00:18.818873+00
store-a-qtbgxg	01M9GHSZ0KDQN30089BMFXM52W	01M9GHSZ0K3YRM0RYP49QTBGXG	t	2026-12-10 18:00:19.226325+00
store-a-jrw95k	01M9GHSZDANAK74CSVNTYJ2VX8	01M9GHSZDAYXK4QA4ERZJRW95K	t	2026-12-10 18:00:19.631658+00
store-b-qx5mcd	01M9GHSZDGJ63FSHXDY1TENSJC	01M9GHSZDGBPX9RV125QQX5MCD	t	2026-12-10 18:00:19.638311+00
store-a-n1973s	01M9GHSZRJV44F2TBNMA7NF77Y	01M9GHSZRJ5NWTGZD6QZN1973S	t	2026-12-10 18:00:19.991867+00
store-a-aqdy3x	01M9GHT043N13J7P0YKDW4JHC9	01M9GHT043J5SFBS8X01AQDY3X	t	2026-12-10 18:00:20.36136+00
store-a-vcd8ze	01M9GHT0GM3YTFPMZPE2VVE96M	01M9GHT0GMEAKWCBGK45VCD8ZE	t	2026-12-10 18:00:20.761359+00
store-b-j5z3mt	01M9GHT0GT9MKMYRWZQX05SG85	01M9GHT0GTXS4DEGDEAQJ5Z3MT	t	2026-12-10 18:00:20.766237+00
store-a-z0xz5x	01M9GHT0W8WBKP8DX619N6BZ6Z	01M9GHT0W8AY212EPHJQZ0XZ5X	t	2026-12-10 18:00:21.134861+00
rt-bcceb3e28a4b552e8fa4900545	BCCEB3E28A4B552E8FA4900545	DCCBFA37AD0FFD1E9A1A661800	t	2026-12-10 18:00:26.43138+00
store-a-htjept	01M9GHT7NT561G4VPTQTYEMZ9D	01M9GHT7NTPTV2MEVTYNHTJEPT	t	2026-12-10 18:00:28.098291+00
store-b-npgdy6	01M9GHT7P4RR88B2KSM3SYM3G9	01M9GHT7P4Y7YX41MW0MNPGDY6	t	2026-12-10 18:00:28.10448+00
store-a-bbzaga	01M9GHT8204NHZ690XGF7R0A5Z	01M9GHT820FX6Y7H5S70BBZAGA	t	2026-12-10 18:00:28.48499+00
store-a-svj2z0	01M9GHT8DD7W552CJPMWYGDKNB	01M9GHT8DDNAGWR0KRDVSVJ2Z0	t	2026-12-10 18:00:28.850933+00
store-a-37qmj7	01M9GHT8RYHEB2KE2FZJ2PSV05	01M9GHT8RY54S3HWVX0K37QMJ7	t	2026-12-10 18:00:29.220213+00
store-b-ckh0zv	01M9GHT8S5730K3XAA1P9A2HD6	01M9GHT8S5TJ7BEH2WVPCKH0ZV	t	2026-12-10 18:00:29.225227+00
store-a-0q0zwd	01M9GHT94NQ377N2NHHMYKX0T2	01M9GHT94N6XFWRZ3ZPB0Q0ZWD	t	2026-12-10 18:00:29.595239+00
store-a-15rhm5	01M9GHT9G95NBNNA9NPF45EDJZ	01M9GHT9G9XG5HECGBW915RHM5	t	2026-12-10 18:00:29.966255+00
store-a-dz46cq	01M9GHT9WHGAFDR8RN8TC7JHZE	01M9GHT9WH4CYKWHGGC7DZ46CQ	t	2026-12-10 18:00:30.359075+00
store-a-xp7hcj	01M9GHTA99FTY3HWN1SYCVXA0S	01M9GHTA999J1S53WB3NXP7HCJ	t	2026-12-10 18:00:30.766984+00
store-a-tqv5nd	01M9GHTAMHF3PMWP9CB6JHYNGN	01M9GHTAMHH7NAABRMJ1TQV5ND	t	2026-12-10 18:00:31.126891+00
store-b-ekvze6	01M9GHTAMRE12D6BJBK2AGG9N6	01M9GHTAMR1GKP3QD86BEKVZE6	t	2026-12-10 18:00:31.131821+00
store-a-s4pcra	01M9GHTAZE8HJ3NVJ8TS0M54Z4	01M9GHTAZE0JN6V3RR7HS4PCRA	t	2026-12-10 18:00:31.47584+00
store-a-matnkn	01M9GHTBBCM0S3V8Z39D42YAYK	01M9GHTBBCHVYVE847PDMATNKN	t	2026-12-10 18:00:31.858496+00
store-a-789wr5	01M9GHTBQ2EZSP5KD4D3V3NYXR	01M9GHTBQ22J7WZGQARJ789WR5	t	2026-12-10 18:00:32.232108+00
store-a-knbgd3	01M9GHTC2Z29XQCZBAV073M23D	01M9GHTC2Z2628S409VGKNBGD3	t	2026-12-10 18:00:32.61321+00
store-a-v5h14t	01M9GHV05EMJVCK8H5PZFPX82S	01M9GHV05E7PV5KDJSMDV5H14T	t	2026-12-10 18:00:53.175103+00
store-b-9mkwqr	01M9GHV05S5YPD19C6W3SX435J	01M9GHV05ST1VA8V2F4R9MKWQR	t	2026-12-10 18:00:53.183391+00
store-a-aj51cz	01M9GHV0MAAQVWW27XRAXZSQZZ	01M9GHV0MAE2SEE6GBXSAJ51CZ	t	2026-12-10 18:00:53.648941+00
store-a-9vqjwa	01M9GHV12YQPPN1PWRRNED91GJ	01M9GHV12Y4Y21E9TBMZ9VQJWA	t	2026-12-10 18:00:54.115757+00
store-a-5yr5ww	01M9GHV1R9SQ46Q4JX0204B1DD	01M9GHV1R9DXWK407AH65YR5WW	t	2026-12-10 18:00:54.799409+00
store-b-xzqpd5	01M9GHV1RGQET4Y9WS59SD1YEB	01M9GHV1RG62Q21QHDVPXZQPD5	t	2026-12-10 18:00:54.804259+00
store-a-mbc67k	01M9GHV24Z5JYXGGBG7WC5MRGD	01M9GHV24ZYDA7VT7YR9MBC67K	t	2026-12-10 18:00:55.206143+00
store-p1-1796925672651	01M9GHVK6FCM43T6B4N1H6Y94A	01M9GHVK5P1CK9N5BTYG0JRYVW	f	2026-12-10 18:01:12.652755+00
store-p2-1796925673114	01M9GHVKMWMKQ3W7PWNNMRKSAD	01M9GHVKMJNFY30S3WCY3BR12P	f	2026-12-10 18:01:13.115435+00
store-p3a-1796925673568	01M9GHVM33QAVARZSVEB09GTDA	01M9GHVM2QMQY2CH482WVVZAJS	f	2026-12-10 18:01:13.569665+00
store-p3b-1796925673630	01M9GHVM507GPD30KW1KZ0YS2X	01M9GHVM4QP882G25Y49ZG9289	f	2026-12-10 18:01:13.631368+00
store-p4a-1796925674092	01M9GHVMKEYWWECGB4XKG7RNVN	01M9GHVMK0V1610M2C60BZXDNQ	f	2026-12-10 18:01:14.092657+00
store-p4b-1796925674158	01M9GHVMNHJ29549SY1QND094J	01M9GHVMN3YVP78FFVWCRASK1G	f	2026-12-10 18:01:14.158753+00
store-p25-gate-1796925674676	01M9GHVN5QVY5BRQ07Z1NE5HK4	01M9GHVN575J0FG9PPMP88CGQH	f	2026-12-10 18:01:14.676983+00
store-p1-1796925770195	01M9GHYJEP18EXDX5V787TZKCR	01M9GHYJDZBC15DGB5EXS6KZWK	f	2026-12-10 18:02:50.197326+00
store-p2-1796925770587	01M9GHYJTX6A9Y7254ZHSG349Z	01M9GHYJTKQZT54SKJF4H39ESX	f	2026-12-10 18:02:50.588785+00
store-p3a-1796925770962	01M9GHYK6M31J39PSRQPKCFC48	01M9GHYK6961CJ49F466CY6P99	f	2026-12-10 18:02:50.964374+00
store-p3b-1796925771021	01M9GHYK8F7X9MBZ7F3R4WY2SQ	01M9GHYK85Y5S3YVQPAZTTJZXA	f	2026-12-10 18:02:51.02311+00
store-p4a-1796925771415	01M9GHYKMRBWPBVACVVY3PKRRQ	01M9GHYKMFTBZ3YR7CD7YWD84C	f	2026-12-10 18:02:51.416936+00
store-p4b-1796925771472	01M9GHYKPHNWCCPDGPE5JGC5CT	01M9GHYKP8XYR4VW9Y901CJBNK	f	2026-12-10 18:02:51.474297+00
store-p25-gate-1796925771871	01M9GHYM312QM9FFFAF9SJQDMD	01M9GHYM2PPC0CH4TJTB317VYD	f	2026-12-10 18:02:51.872782+00
store-a-79qftq	01M9GHZ6EYYP9JZ6REA79BP184	01M9GHZ6EYMFAHW04B6J79QFTQ	t	2026-12-10 18:03:10.694506+00
store-a-jps8y1	01M9GHZ6V9VGR3YFBSPB4QXVC3	01M9GHZ6V96MY6BDVY24JPS8Y1	t	2026-12-10 18:03:11.087701+00
store-a-ds8633	01M9GHZ75HD604PVFP1378TVKE	01M9GHZ75HJRZZMN066MDS8633	t	2026-12-10 18:03:11.416203+00
store-a-bzdggb	01M9GHZ7GQ2EKV6DVG1NA2N0FE	01M9GHZ7GQZHWYHKNYNHBZDGGB	t	2026-12-10 18:03:11.773435+00
store-a-mqrrf0	01M9GHZ7VNBC082KESZ78JYP6F	01M9GHZ7VNACZZWZPMDRMQRRF0	t	2026-12-10 18:03:12.124447+00
store-a-bv1sym	01M9GHZ87KW6063C6TRRBMX2CW	01M9GHZ87KR0KMPPX33XBV1SYM	t	2026-12-10 18:03:12.506303+00
store-a-td12wq	01M9GHZ8KHJR1MZTM9VWZGG5T4	01M9GHZ8KHP1ES1XEJPCTD12WQ	t	2026-12-10 18:03:12.887452+00
store-b-9gwzqb	01M9GHZ8MSA5BF23G4SZZGTZAK	01M9GHZ8MS7YGFT2192V9GWZQB	t	2026-12-10 18:03:12.926835+00
store-a-cjywak	01M9GHZ90S57Y5GKX3P11PV70E	01M9GHZ90SBE1M9MVWGFCJYWAK	t	2026-12-10 18:03:13.312282+00
store-a-8h9wzv	01M9GHZ9CVSTT2MP35MJRSY7Z5	01M9GHZ9CVH4TNAZR4QK8H9WZV	t	2026-12-10 18:03:13.698791+00
store-a-f88cav	01M9GHZ9RRH25S3FXGAK4ENQBX	01M9GHZ9RR6C7B0TDFRMF88CAV	t	2026-12-10 18:03:14.078159+00
store-a-crp39x	01M9GHZA4KYAJWEYXNCFQ59JNJ	01M9GHZA4KMT8GQEHS2JCRP39X	t	2026-12-10 18:03:14.458105+00
store-b-57wbh9	01M9GHZA4TXECTDH25XSGC5TES	01M9GHZA4TDZPP73D7RV57WBH9	t	2026-12-10 18:03:14.463972+00
store-a-jbzp55	01M9GHZAGRDQYYFEGFHEZQCGCZ	01M9GHZAGRAZQYAS83XPJBZP55	t	2026-12-10 18:03:14.847318+00
store-a-fxagma	01M9GHZAWW9B4EBP2AT3NZEBMC	01M9GHZAWWQTH12YS69FFXAGMA	t	2026-12-10 18:03:15.236897+00
store-a-4yr8kh	01M9GHZB9X9KHSGEMSQ2ZS70NT	01M9GHZB9X305KNK514P4YR8KH	t	2026-12-10 18:03:15.651945+00
store-b-ygh9w8	01M9GHZBA4P8D8CE9AXHJRFXV4	01M9GHZBA3A1N1GJ433ZYGH9W8	t	2026-12-10 18:03:15.657459+00
store-a-qry6zx	01M9GHZBPWPBQQVPFP0G75Q2J6	01M9GHZBPW575J6HDTP4QRY6ZX	t	2026-12-10 18:03:16.068008+00
rt-efb286e6305011e7bf91626370	EFB286E6305011E7BF91626370	AC273BF1AE5FFD5A1E1E4858D6	t	2026-12-10 18:03:20.961287+00
store-a-sx2as7	01M9GHZHZ4DF7SXRZZ792G3X8D	01M9GHZHZ4XWCJJ60MBWSX2AS7	t	2026-12-10 18:03:22.475343+00
store-b-ax578y	01M9GHZHZD7BZCQ1N6KQWJP1KZ	01M9GHZHZDFQH57N9YD6AX578Y	t	2026-12-10 18:03:22.481489+00
store-a-48ht4b	01M9GHZJAHS8A5YRN8EWQ7HECE	01M9GHZJAH0T8PBKVS7448HT4B	t	2026-12-10 18:03:22.838693+00
store-a-pygw0e	01M9GHZJNVZQXNEKZGXG8CP7E5	01M9GHZJNV16R6F8Y8NKPYGW0E	t	2026-12-10 18:03:23.202058+00
store-a-cacqnk	01M9GHZK1M29FF5HKB284Z8A7C	01M9GHZK1MH3E85XE3A2CACQNK	t	2026-12-10 18:03:23.578087+00
store-b-x4gmyn	01M9GHZK1VD5FDK73KX4XT77VC	01M9GHZK1VHH4AG1E8VJX4GMYN	t	2026-12-10 18:03:23.58377+00
store-a-kwvsea	01M9GHZKD1YME0ECPNAQP1M8NM	01M9GHZKD1033RF4T7QMKWVSEA	t	2026-12-10 18:03:23.942352+00
store-a-nbrv22	01M9GHZKRYJ2N7BMZ1D5DEQT07	01M9GHZKRY5TFVV43XKJNBRV22	t	2026-12-10 18:03:24.323736+00
store-a-brq26h	01M9GHZM5BEGKG1QZPG1RSM7YM	01M9GHZM5BSJJADQDMSXBRQ26H	t	2026-12-10 18:03:24.721247+00
store-a-khb2ae	01M9GHZMHA7A5JBFXZPJEVB671	01M9GHZMHADSK1YP9W23KHB2AE	t	2026-12-10 18:03:25.105315+00
store-a-vcz46t	01M9GHZMWVA2T0E5SFZXCMMZ5T	01M9GHZMWVN55J31FX9GVCZ46T	t	2026-12-10 18:03:25.474056+00
store-b-q93r1k	01M9GHZMX38A5F9D258HKBM6S6	01M9GHZMX37XA9HTXCN1Q93R1K	t	2026-12-10 18:03:25.482251+00
store-a-s2py1m	01M9GHZN9N6J6Y25JFW6TETE8X	01M9GHZN9NFGGMYQWAGPS2PY1M	t	2026-12-10 18:03:25.884005+00
store-a-e19s1z	01M9GHZNPDPJ85QXVJ3JAFT32H	01M9GHZNPD859JKPYRQ2E19S1Z	t	2026-12-10 18:03:26.293941+00
store-a-421qe1	01M9GHZP30SJ6MDGQ9R766672N	01M9GHZP30B8K9VH39N5421QE1	t	2026-12-10 18:03:26.694079+00
store-a-fngjfw	01M9GHZPEGDMM9CDNBXWHN7ZQE	01M9GHZPEGZ18FVWS8TVFNGJFW	t	2026-12-10 18:03:27.062322+00
store-a-vvrxzv	01M9GJ07PYQ7KQEY5VVWVABY2B	01M9GJ07PYPC4W3SBT8XVVRXZV	t	2026-12-10 18:03:44.742314+00
store-b-efmcyd	01M9GJ07Q7664TQ78ZK918W1A6	01M9GJ07Q7524GDSRS65EFMCYD	t	2026-12-10 18:03:44.748836+00
store-a-mbzm2c	01M9GJ082P8M4K47V725M5T828	01M9GJ082PNMFJ6HKC5XMBZM2C	t	2026-12-10 18:03:45.116433+00
store-a-hn4y9d	01M9GJ08EKFAC4SWSYFF7TCK2F	01M9GJ08EKXRV89Z8N4FHN4Y9D	t	2026-12-10 18:03:45.498477+00
store-a-4w3jxm	01M9GJ08SSR0YYKG1EQ0M9M8PV	01M9GJ08SS2TPZ5YX0D44W3JXM	t	2026-12-10 18:03:45.85547+00
store-b-09fqcp	01M9GJ08SZYE8KWEWCMT658K7J	01M9GJ08SZ9VBGQ7Y0BV09FQCP	t	2026-12-10 18:03:45.860728+00
store-a-ahbp1j	01M9GJ094Z6CB1P2A8KYE6FPCP	01M9GJ094ZGE2MPAT7ZAAHBP1J	t	2026-12-10 18:03:46.214556+00
store-p1-1796925843024	01M9GJ0SJKP1HQ05EDEA8CEHPC	01M9GJ0SHV4TGGGE6XX9Y2D426	f	2026-12-10 18:04:03.026076+00
store-p2-1796925843428	01M9GJ0SZ6240B41MK9DBVTBP4	01M9GJ0SYVEHQ2RKK5PS87KXEQ	f	2026-12-10 18:04:03.429652+00
store-p3a-1796925843816	01M9GJ0TBA7EW86CXHN0E8V8D7	01M9GJ0TB1YP35FXV7T0QQ9QFT	f	2026-12-10 18:04:03.81771+00
store-p3b-1796925843875	01M9GJ0TD40S51BK4TM0420KJX	01M9GJ0TCW49HFJVP4K229HHQ0	f	2026-12-10 18:04:03.876325+00
store-p4a-1796925844269	01M9GJ0TSF687VTQM8D9MAG3TM	01M9GJ0TS6GYD61C6Z8M74V6A2	f	2026-12-10 18:04:04.270768+00
store-p4b-1796925844324	01M9GJ0TV55S5H3HS7BH9M442A	01M9GJ0TTX914Z66S21KS29FCQ	f	2026-12-10 18:04:04.325051+00
store-p25-gate-1796925844717	01M9GJ0V7F3E33JY5BJ0TTT5JM	01M9GJ0V76DWC8ZTD97BTVMQ46	f	2026-12-10 18:04:04.718075+00
p25-store-1796925904	01M9GJ2P758Z4E951GFA7FSD9J	01M9GJ2P4VB573NZTNPDWZ7MMT	t	2026-12-10 18:05:05.546096+00
p25-store-1796926000	01M9GJ5MATW0FJ6GVCZ15N1AWQ	01M9GJ5KD2SQJK7WESG2DZE0T1	t	2026-12-10 18:06:41.962093+00
p25-store-1796926014	01M9GJ61NS8JJ0PVVDKFJRS4BW	01M9GJ61K0VCZ0XNP21SHP8SV8	t	2026-12-10 18:06:55.547593+00
p25-store-1796933193	01M9GS13YD1SAM4YPJH0R3PC6B	01M9GS13T8D9TTRBQKM394BDGK	t	2026-12-10 20:06:34.142366+00
store-a-dawf3e	01M9GT4ZXQNC9F10NFDV4EHMA6	01M9GT4ZXQJGHAX9KWHJDAWF3E	t	2026-12-10 20:26:09.215712+00
store-a-eytfc9	01M9GT50B58EE8ZP50BEBST8A7	01M9GT50B5S9EQRNSGJBEYTFC9	t	2026-12-10 20:26:09.644238+00
store-a-0j3mgg	01M9GT50QH9ZD8PMK92RZ3YHJ7	01M9GT50QHS4WZP9PW040J3MGG	t	2026-12-10 20:26:10.042285+00
store-a-5apfp9	01M9GT5146BEGP740EP3GBGS97	01M9GT5146P74NJFVMFZ5APFP9	t	2026-12-10 20:26:10.445252+00
store-a-ctzh32	01M9GT51G1H60DRPRR7NNS228V	01M9GT51G13ADD3BSAK8CTZH32	t	2026-12-10 20:26:10.823588+00
store-a-6skfvv	01M9GT51VH7WDA40ZS0PN1RB29	01M9GT51VHQD5XZSRD3N6SKFVV	t	2026-12-10 20:26:11.191405+00
store-a-zkpqza	01M9GT5292EQCQ666SXXW9VYN5	01M9GT5292R2FY2Y6D2XZKPQZA	t	2026-12-10 20:26:11.625494+00
store-b-y3cf2c	01M9GT52A49ENS7YK1FV55RXS6	01M9GT52A4KD6C1FA9P7Y3CF2C	t	2026-12-10 20:26:11.65863+00
store-a-h2hzgy	01M9GT52NWY1AS595E1AT8VPT2	01M9GT52NW5XHSG0VMEQH2HZGY	t	2026-12-10 20:26:12.034522+00
store-a-mg1pse	01M9GT531NQV6PTBJ24KWVACV6	01M9GT531NCDRD6GVFHBMG1PSE	t	2026-12-10 20:26:12.412573+00
store-a-ycj68v	01M9GT53E0EPQ42HZ7M5C7DKBJ	01M9GT53E0PSQK1XSQCPYCJ68V	t	2026-12-10 20:26:12.807132+00
store-a-kq21k0	01M9GT53TVXSESEY17BDJ09F6R	01M9GT53TV6XS6J1XT96KQ21K0	t	2026-12-10 20:26:13.217344+00
store-b-t8gsxc	01M9GT53V1BMS4078DVS73FGM3	01M9GT53V19K551KN05JT8GSXC	t	2026-12-10 20:26:13.221861+00
store-a-7gtt6z	01M9GT5479SJ7ADNPJDWGAMTEK	01M9GT54795K4KV4FGT77GTT6Z	t	2026-12-10 20:26:13.616514+00
store-a-wcrh0k	01M9GT54KMQTDZ5M6WYNTXT02T	01M9GT54KM2B7TV4Q3RYWCRH0K	t	2026-12-10 20:26:14.014497+00
store-a-1c9r7q	01M9GT54ZXWPHNAHQTHR9M2BT5	01M9GT54ZXDEA64791ZM1C9R7Q	t	2026-12-10 20:26:14.40422+00
store-b-ct2bth	01M9GT5503NHE5EHDN7KDWSCQ6	01M9GT5503MY76K9WNAWCT2BTH	t	2026-12-10 20:26:14.409553+00
store-a-c9bf33	01M9GT55C4TQ26MWKY0EBFA8BR	01M9GT55C4E5NKTX0PDPC9BF33	t	2026-12-10 20:26:14.795253+00
rt-391c93ba2d4d4746d542ae4494	391C93BA2D4D4746D542AE4494	A203C2FF4F048E501EF8DDA2D2	t	2026-12-10 20:26:20.92537+00
store-a-67mz8w	01M9GT5CRVQABHKJB1AJW7FNBC	01M9GT5CRVKDH59FF8QK67MZ8W	t	2026-12-10 20:26:22.372358+00
store-b-xpcn0k	01M9GT5CS5BKDXD5RQ4BQYCN0Y	01M9GT5CS58HE0F9Z86DXPCN0K	t	2026-12-10 20:26:22.379438+00
store-a-hwvq15	01M9GT5D5TEEBWXZD37SK1NRE8	01M9GT5D5TYAFBVB1F0NHWVQ15	t	2026-12-10 20:26:22.785789+00
store-a-9wq2fk	01M9GT5DHWY7BSMB9R91WAPXRS	01M9GT5DHWSPSMZ77ZD19WQ2FK	t	2026-12-10 20:26:23.170257+00
store-a-czq3d4	01M9GT5DWXMB6SQXJ2MC5D1TJX	01M9GT5DWX9XXYXE1T1BCZQ3D4	t	2026-12-10 20:26:23.523611+00
store-b-7p7s5x	01M9GT5DX308DFSVH44FW9M2E8	01M9GT5DX36VE5EX3ZDZ7P7S5X	t	2026-12-10 20:26:23.529568+00
store-a-mvrm0a	01M9GT5E80334TDS4G10721KGA	01M9GT5E80DJ9JSQVQG9MVRM0A	t	2026-12-10 20:26:23.878733+00
store-a-01fca0	01M9GT5EM0CBKWN7QTRENMVD9E	01M9GT5EM04PNECZ5AAE01FCA0	t	2026-12-10 20:26:24.2629+00
store-a-g1zgyz	01M9GT5F0Q1JJ685T5MYAPDKQQ	01M9GT5F0QDZWSPMNFY8G1ZGYZ	t	2026-12-10 20:26:24.670102+00
store-a-hdbp6p	01M9GT5FBTMQ88JHPJNAYCCP40	01M9GT5FBTB9HJBZ6ZR3HDBP6P	t	2026-12-10 20:26:25.024871+00
store-a-kg83t2	01M9GT5FQT7DTMF3QVMFR76M34	01M9GT5FQT4Z7CW3CT9RKG83T2	t	2026-12-10 20:26:25.40857+00
store-b-1nx27z	01M9GT5FR0C0T8PFCKFTQ2GZEA	01M9GT5FR0YSFK7RF57Z1NX27Z	t	2026-12-10 20:26:25.413841+00
store-a-drwtph	01M9GT5G3TZ9PNBRY7GTDXS09C	01M9GT5G3TTVWCAVCBSTDRWTPH	t	2026-12-10 20:26:25.795001+00
store-a-kwk4ja	01M9GT5GH8XGNXEWQ36K7DGWF6	01M9GT5GH8ESVR5EX7XMKWK4JA	t	2026-12-10 20:26:26.2236+00
store-a-7a7q44	01M9GT5GY2SJ4CJK66HBVSBJVE	01M9GT5GY2CNVKAF1ZH57A7Q44	t	2026-12-10 20:26:26.634432+00
store-a-0tb16f	01M9GT5HBH56R7N30733V9HMFG	01M9GT5HBH63SQHZ9H8M0TB16F	t	2026-12-10 20:26:27.064929+00
store-a-dyjcg9	01M9GT622WTR774VHYQ917Y6FZ	01M9GT622WAGGKAAQSJVDYJCG9	t	2026-12-10 20:26:44.200405+00
store-b-5ysdw0	01M9GT623B2T09XYW5BGNJ0ACW	01M9GT623B9SQ6P71QP15YSDW0	t	2026-12-10 20:26:44.208511+00
store-a-tjkzrm	01M9GT62FBZQENTJYZBXS21EW1	01M9GT62FBGRNXHHKVT3TJKZRM	t	2026-12-10 20:26:44.59293+00
store-a-169enr	01M9GT62VDN27W9R71PJN68QWM	01M9GT62VDWBWF20A0YB169ENR	t	2026-12-10 20:26:44.979758+00
store-a-89sa24	01M9GT637E7X4JRZP868FW7S9J	01M9GT637ERM4WH3XKMQ89SA24	t	2026-12-10 20:26:45.365249+00
store-b-nmeaqq	01M9GT637PBN3GDRDZXSHNJH0Q	01M9GT637PVMVW39QQ5MNMEAQQ	t	2026-12-10 20:26:45.370638+00
store-a-pvy4rw	01M9GT63K2FKEGBT7NDRZR2GW3	01M9GT63K20WR46W5XVWPVY4RW	t	2026-12-10 20:26:45.736782+00
store-p1-1796934421708	01M9GT6K6G18NR3J8TD6R0HR40	01M9GT6K5JKA932VTBJXP1JR18	f	2026-12-10 20:27:01.7097+00
store-p2-1796934422168	01M9GT6KMVANG2M82JJAXX0DBH	01M9GT6KMFTGXYM91HCCHX7H9Z	f	2026-12-10 20:27:02.170065+00
store-p3a-1796934422577	01M9GT6M1KA6N2SKAAX4KVS3NY	01M9GT6M196XY2T69ATK1PBMW6	f	2026-12-10 20:27:02.57916+00
store-p3b-1796934422632	01M9GT6M3AQHP71AHYHS6FFWXK	01M9GT6M32451W0G217ENT421J	f	2026-12-10 20:27:02.634168+00
store-p4a-1796934423037	01M9GT6MFZA3NC5K8K1QP2WTBN	01M9GT6MFKTZFWTAJ804JAHRM8	f	2026-12-10 20:27:03.038947+00
store-p4b-1796934423095	01M9GT6MHT89XRGQ49XFFJMT23	01M9GT6MHG2JZ4W9RZCV502QDS	f	2026-12-10 20:27:03.097169+00
store-p25-gate-1796934423538	01M9GT6MZMV8GYTSZC1BDMG0ZQ	01M9GT6MZ9V06PRNQA0BAYFBK5	f	2026-12-10 20:27:03.539556+00
store-a-sf5jdy	01M9GTBJAASZKVS8P0ZH2XMBP9	01M9GTBJAAH8WP1K60QNSF5JDY	t	2026-12-10 20:29:44.657213+00
store-a-j1abbx	01M9GTBJP3DJ64S6KM0YKCHK4K	01M9GTBJP3HFPQJWXYW6J1ABBX	t	2026-12-10 20:29:45.032285+00
store-a-wjewry	01M9GTBK0MM4SGGS4VP5CBYYJ1	01M9GTBK0MNWDG9GF8VWWJEWRY	t	2026-12-10 20:29:45.369569+00
store-a-qgxes6	01M9GTBKBWMXCYBMXTCWK9H4EC	01M9GTBKBW91DGX1APDXQGXES6	t	2026-12-10 20:29:45.730388+00
store-a-tmjd35	01M9GTBKQ2DWW6H6J901DA70ZS	01M9GTBKQ2TQ9D1WQSESTMJD35	t	2026-12-10 20:29:46.087925+00
store-a-9ydbcb	01M9GTBM22JZSF0TPB0BZEB1W9	01M9GTBM22CKEB165GC19YDBCB	t	2026-12-10 20:29:46.439387+00
store-a-41bcm6	01M9GTBMDHTEXBPXMYCD3NM1M8	01M9GTBMDHT68C2T1C0B41BCM6	t	2026-12-10 20:29:46.806821+00
store-b-2phd2g	01M9GTBMEE74V1XKYDDJF8X3FJ	01M9GTBMEESCTM3MW8FM2PHD2G	t	2026-12-10 20:29:46.83467+00
store-a-b4yrp7	01M9GTBMSZQNJW54478W4Z95BG	01M9GTBMSZ8VXAT59ZSAB4YRP7	t	2026-12-10 20:29:47.204802+00
store-a-erq94r	01M9GTBN54WDJS00M77BMRPCZF	01M9GTBN54K2RJC8Y6QYERQ94R	t	2026-12-10 20:29:47.561257+00
store-a-e294af	01M9GTBNG50JXEF4K5XKMQN44H	01M9GTBNG55R0AW07YKYE294AF	t	2026-12-10 20:29:47.914808+00
store-a-637n60	01M9GTBNWARXB3Z4PD6T56DG4M	01M9GTBNWAY7CDTPQ588637N60	t	2026-12-10 20:29:48.304282+00
store-b-33q0d3	01M9GTBNWH065PNNMDZR3DZMZ5	01M9GTBNWHS7W9VNZ5MT33Q0D3	t	2026-12-10 20:29:48.308903+00
store-a-2ng3wb	01M9GTBP76HGK6HXK7V3J0W58G	01M9GTBP76ZW072F8M8C2NG3WB	t	2026-12-10 20:29:48.651551+00
store-a-kqrz3t	01M9GTBPJAFZQVKRGN7FDFGWNX	01M9GTBPJAX79XB9224JKQRZ3T	t	2026-12-10 20:29:49.008708+00
store-a-y41abe	01M9GTBPXHN2JBZ3QDXZ0RAY8B	01M9GTBPXH91WNY3M3WDY41ABE	t	2026-12-10 20:29:49.366679+00
store-b-tdc746	01M9GTBPXQ3F62KQPCRVR98YHR	01M9GTBPXQ6NEWWQE3WSTDC746	t	2026-12-10 20:29:49.372775+00
store-a-bxbjbj	01M9GTBQ8R5PFTTB7RHGS79ASD	01M9GTBQ8RH4XRT33QHZBXBJBJ	t	2026-12-10 20:29:49.725324+00
rt-9f88c77582086a8cc700ecc289	9F88C77582086A8CC700ECC289	9367D1A3C30C91ADCAC02B25E9	t	2026-12-10 20:29:53.860569+00
store-a-hv67jb	01M9GTBWME6NY06E4NSB6ETEGM	01M9GTBWME8VC5J5RA19HV67JB	t	2026-12-10 20:29:55.22007+00
store-b-zzkbem	01M9GTBWMP9BHFR23XQVZD0ZF1	01M9GTBWMPQS857J6TVNZZKBEM	t	2026-12-10 20:29:55.226759+00
store-a-mb3pap	01M9GTBX06D335JA7RF9XZ54AC	01M9GTBX06PJXBN7TN5NMB3PAP	t	2026-12-10 20:29:55.595245+00
store-a-f236va	01M9GTBXAJ9G6YMSZZJN09Z1YP	01M9GTBXAJYY0RB6R72NF236VA	t	2026-12-10 20:29:55.927241+00
store-a-e21rge	01M9GTBXMY3K6K4DBXYB2MQE24	01M9GTBXMYYPGSMP9F29E21RGE	t	2026-12-10 20:29:56.259274+00
store-b-ex96sd	01M9GTBXN41HXGBEVXCN3J9MN0	01M9GTBXN4WYPNWKF2X9EX96SD	t	2026-12-10 20:29:56.264147+00
store-a-hrz6nv	01M9GTBXZR28VF2VE2TMDXP8EP	01M9GTBXZRY7RSJ9A0DNHRZ6NV	t	2026-12-10 20:29:56.606576+00
store-a-9qt0fn	01M9GTBYAX1RH5DG40P1KKT8ZA	01M9GTBYAX7RE7WG78PJ9QT0FN	t	2026-12-10 20:29:56.961611+00
store-a-qq5fbj	01M9GTBYPC7QKRQJ2G8QFCEJWY	01M9GTBYPCAP63XQBBM4QQ5FBJ	t	2026-12-10 20:29:57.329739+00
store-a-wtpwtm	01M9GTBZ15GRWAW9JQKXWE7EHY	01M9GTBZ15MB8ZFZBQ6WWTPWTM	t	2026-12-10 20:29:57.674656+00
store-a-nt1cvh	01M9GTBZCCERSDGXBAPJ1ATHCD	01M9GTBZCCN30811RJW5NT1CVH	t	2026-12-10 20:29:58.03358+00
store-b-f88fd9	01M9GTBZCK402J04K32ADMMG23	01M9GTBZCK5B7W6RXBMBF88FD9	t	2026-12-10 20:29:58.039024+00
store-a-evf57v	01M9GTBZQ2Q2JN5DGDJN137224	01M9GTBZQ2YFEJ2S0FHTEVF57V	t	2026-12-10 20:29:58.374983+00
store-a-kx543a	01M9GTC02AA6RQRGGASZP4HKTK	01M9GTC02AA327AGEY8HKX543A	t	2026-12-10 20:29:58.736077+00
store-a-738szz	01M9GTC0DJ2GTB1TNZ5F8T3YYZ	01M9GTC0DJSTDFGJY4XT738SZZ	t	2026-12-10 20:29:59.094451+00
store-a-9jsce2	01M9GTC0RAJAQNYMBPK8QE92M7	01M9GTC0RA56EH89DXW29JSCE2	t	2026-12-10 20:29:59.439468+00
store-a-xknt8x	01M9GTCG526HFJG4TY50AZD4SV	01M9GTCG52C6KX3HPR9CXKNT8X	t	2026-12-10 20:30:15.209534+00
store-b-50jjn6	01M9GTCG5BKSD5HYFWFYNANKE9	01M9GTCG5B83T426A23250JJN6	t	2026-12-10 20:30:15.216422+00
store-a-mz5c1p	01M9GTCGK02TMTFRTHMSB9RN4N	01M9GTCGK0X4XY8KHFD5MZ5C1P	t	2026-12-10 20:30:15.654164+00
store-a-yh2mhv	01M9GTCGYQ622K7T702TW2JT55	01M9GTCGYQCAB9BJMJGDYH2MHV	t	2026-12-10 20:30:16.029054+00
store-a-mw7btw	01M9GTCHA46X190VPPBAJC5MKH	01M9GTCHA4FYCTHH7HBKMW7BTW	t	2026-12-10 20:30:16.394586+00
store-b-dvp749	01M9GTCHABWDHAWVQ5JYN1CAFD	01M9GTCHABFCM2CBBWG8DVP749	t	2026-12-10 20:30:16.39932+00
store-a-tk1hdz	01M9GTCHNAGDZ21CX0KMHA53EB	01M9GTCHNAMYACZX9B7BTK1HDZ	t	2026-12-10 20:30:16.751565+00
store-p1-1796934631401	01M9GTCZZCHJ07BCAB40DXVWK7	01M9GTCZYNW2BMVS8V9R7GZXMW	f	2026-12-10 20:30:31.402734+00
store-p2-1796934631811	01M9GTD0C5W7F60CWSNV56GJWP	01M9GTD0BTCF2HK70FGG121JBN	f	2026-12-10 20:30:31.812155+00
store-p3a-1796934632183	01M9GTD0QT2B309BY875AYAAW3	01M9GTD0QF834P7YV394PQHBPD	f	2026-12-10 20:30:32.184428+00
store-p3b-1796934632240	01M9GTD0SJH8HA8M5WFF9MZAVW	01M9GTD0S9T2JG8A06TV0A8S0G	f	2026-12-10 20:30:32.241369+00
store-p4a-1796934632610	01M9GTD155RTKC722NEN8JC59H	01M9GTD14SP9ST62WWNQGBNP2S	f	2026-12-10 20:30:32.611492+00
store-p4b-1796934632667	01M9GTD16W2J4125DDAP9EXHF8	01M9GTD16KQGWJV741WE5XAG37	f	2026-12-10 20:30:32.667917+00
store-p25-gate-1796934633078	01M9GTD1KR2JZXBECJX0KQADCX	01M9GTD1KE26G9QED62989RX0Y	f	2026-12-10 20:30:33.079204+00
store-a-jb09zg	01M9GTJE2SJQ8R5WJY379VDDXH	01M9GTJE2SDJX3T42KBTJB09ZG	t	2026-12-10 20:33:29.695692+00
store-a-1jn9bg	01M9GTJEESNC3CMTGPF7NWB0NT	01M9GTJEESAPSJNM7TBM1JN9BG	t	2026-12-10 20:33:30.07831+00
store-a-00fpww	01M9GTJERS159HX8XC6YC6ZF09	01M9GTJERS1XR5ZS17V900FPWW	t	2026-12-10 20:33:30.398161+00
store-a-c2c6vf	01M9GTJF3KV6G2BG91GW2VQEMZ	01M9GTJF3KEC194VMZYGC2C6VF	t	2026-12-10 20:33:30.744573+00
store-a-egm7b5	01M9GTJFEZQAHMBZGEM031KMGK	01M9GTJFEZT60A3WMDN6EGM7B5	t	2026-12-10 20:33:31.10867+00
store-a-kza7g8	01M9GTJFT8E3NASPX6VXNDMKT0	01M9GTJFT84AX463JCSFKZA7G8	t	2026-12-10 20:33:31.469533+00
store-a-mmqmnr	01M9GTJG5J2PQYQ1S5V5MAFSAQ	01M9GTJG5JFQ8SSCKMRCMMQMNR	t	2026-12-10 20:33:31.831831+00
store-b-gaepky	01M9GTJG6HYXME99S71142CEKC	01M9GTJG6HPBS895NQXNGAEPKY	t	2026-12-10 20:33:31.861153+00
store-a-03gb3s	01M9GTJGHAQFPETHAFVYXBXW41	01M9GTJGHA8GHZB59JSP03GB3S	t	2026-12-10 20:33:32.206876+00
store-a-7a95kc	01M9GTJGWC4Z4CTW38HS36QJ6G	01M9GTJGWCA5XY41W0XJ7A95KC	t	2026-12-10 20:33:32.562234+00
store-a-egm6tm	01M9GTJH751TQAEXQSVV7RGRWK	01M9GTJH7512ZG7FZ5HCEGM6TM	t	2026-12-10 20:33:32.906355+00
store-a-4m6fwb	01M9GTJHJ7JXJZNN790589PK9J	01M9GTJHJ7NGZ7VYFZX34M6FWB	t	2026-12-10 20:33:33.260089+00
store-b-8y6h3n	01M9GTJHJD6G47ZG5SHZNJZQQJ	01M9GTJHJDEWZRX0KK5J8Y6H3N	t	2026-12-10 20:33:33.265084+00
store-a-mhpgm8	01M9GTJHXSD8PN57FCZ6EG9VX6	01M9GTJHXS01D4VBD6YSMHPGM8	t	2026-12-10 20:33:33.632048+00
store-a-8d95zr	01M9GTJJ8PWZMMSKG0WZGT4BVH	01M9GTJJ8PF8K9RG6MRP8D95ZR	t	2026-12-10 20:33:33.980225+00
store-a-jzqnd8	01M9GTJJM2P2Q0A5X2NQ1BZE6F	01M9GTJJM2FJ26JQHP77JZQND8	t	2026-12-10 20:33:34.343365+00
store-b-qkfna5	01M9GTJJM827Q13XBZ1RKB2Z89	01M9GTJJM8V90RBZW6E2QKFNA5	t	2026-12-10 20:33:34.348601+00
store-a-heptfg	01M9GTJJZP568700K3QJKBRVV9	01M9GTJJZP6RJYVNP6F2HEPTFG	t	2026-12-10 20:33:34.716419+00
rt-c73d91abd7cc050f644cfcee4f	C73D91ABD7CC050F644CFCEE4F	9B91B817FD5EBE61E7F41743E9	t	2026-12-10 20:33:38.883519+00
store-a-ye5587	01M9GTJREHBC09BRFYAFJ0RZCR	01M9GTJREH5MZSMMAXJ2YE5587	t	2026-12-10 20:33:40.312801+00
store-b-ptzjcb	01M9GTJRETGV7K6X41A70J1BP2	01M9GTJRETWYA3T3SSD1PTZJCB	t	2026-12-10 20:33:40.32056+00
store-a-ahqtxv	01M9GTJRTPSFFNEX68DFXSJR7Y	01M9GTJRTPXWJBM0BGPGAHQTXV	t	2026-12-10 20:33:40.701422+00
store-a-355r1h	01M9GTJS65R3NQBW85K0RBSATZ	01M9GTJS65H86CJV2CH5355R1H	t	2026-12-10 20:33:41.067846+00
store-a-1tvme8	01M9GTJSGSNGH2T2ZR0GNVZZYX	01M9GTJSGSC2TEM74K4V1TVME8	t	2026-12-10 20:33:41.4063+00
store-b-7yzm9z	01M9GTJSGZWE6RB71961C6BH92	01M9GTJSGZ13D5HAVVHS7YZM9Z	t	2026-12-10 20:33:41.411511+00
store-a-mpncke	01M9GTJSVHSXFHJCNCPXJQVPHZ	01M9GTJSVHESKNV5FJWYMPNCKE	t	2026-12-10 20:33:41.75145+00
store-a-tt2c5n	01M9GTJT7SMN8F6ZNHWA2VZBCQ	01M9GTJT7STW25YZ6X6XTT2C5N	t	2026-12-10 20:33:42.142698+00
store-a-836a6w	01M9GTJTKZPKWGX3ESQ7HYFM3K	01M9GTJTKZT3S0SR7ZKT836A6W	t	2026-12-10 20:33:42.533881+00
store-a-79w1cc	01M9GTJTZ7KK8Y4VQ1F5HPET2V	01M9GTJTZ7SW2GEZF51879W1CC	t	2026-12-10 20:33:42.892575+00
store-a-6z0mbz	01M9GTJVATKZ49TMV8TW8677EP	01M9GTJVATYCEASYKB7Z6Z0MBZ	t	2026-12-10 20:33:43.264549+00
store-b-hp1qfq	01M9GTJVB12DWP1W019A1JTX32	01M9GTJVB1W8Z97X7G7AHP1QFQ	t	2026-12-10 20:33:43.270465+00
store-a-vbyheq	01M9GTJVP9B45RN3JCPY8QR1AY	01M9GTJVP9WWAVKKZDWWVBYHEQ	t	2026-12-10 20:33:43.630648+00
store-a-awenja	01M9GTJW1B57K2RPR5975DNAZE	01M9GTJW1BBWQZG3CQ48AWENJA	t	2026-12-10 20:33:43.984751+00
store-a-214emn	01M9GTJWBYCZVE1EXAAQ7C3BJJ	01M9GTJWBY4YXHEK10XZ214EMN	t	2026-12-10 20:33:44.323592+00
store-a-jjn4nd	01M9GTJWQ66GH886FTQM4C3R7P	01M9GTJWQ6SYW16GSX33JJN4ND	t	2026-12-10 20:33:44.682933+00
store-a-8yh416	01M9GTKC1K1K4VFHSNNSY3P6YR	01M9GTKC1KYQ71E2A4858YH416	t	2026-12-10 20:34:00.378935+00
store-b-b2cw8w	01M9GTKC1VQ4PHF62HZJQQW6AS	01M9GTKC1VDJYQHHXFFTB2CW8W	t	2026-12-10 20:34:00.385144+00
store-a-gyt0xz	01M9GTKCDP3YW9R06P4NAGV2V3	01M9GTKCDPSN57MX080SGYT0XZ	t	2026-12-10 20:34:00.764047+00
store-a-gadj0x	01M9GTKCRX981VEVETZXBWAZPM	01M9GTKCRXWATBPDJK54GADJ0X	t	2026-12-10 20:34:01.124413+00
store-a-yyhppk	01M9GTKD4WPK1ZX77C3FK06AV0	01M9GTKD4WWYM19PW9R3YYHPPK	t	2026-12-10 20:34:01.506725+00
store-b-s045j7	01M9GTKD527NN1DDWFAZ43B0TS	01M9GTKD52T87D20ZRF9S045J7	t	2026-12-10 20:34:01.51172+00
store-a-yncbwd	01M9GTKDF71P29XCMENP23QET9	01M9GTKDF73ZEE0P39ESYNCBWD	t	2026-12-10 20:34:01.838149+00
store-p1-1796934856306	01M9GTKVKM46ZS8J4TREY75X4P	01M9GTKVJY5DD5Y3N9CDNPBB04	f	2026-12-10 20:34:16.307404+00
store-p2-1796934856691	01M9GTKVZM71TXGNHFDVH98XHK	01M9GTKVZB400TA3SKVTGVHKKY	f	2026-12-10 20:34:16.691902+00
store-p3a-1796934857081	01M9GTKWBV2TSQTE09YA7AFVEB	01M9GTKWBHHBJ0T03VZMV43GX2	f	2026-12-10 20:34:17.082554+00
store-p3b-1796934857135	01M9GTKWDG05X4P5YGWGDHQ7HV	01M9GTKWD95HRFP3YAKN200JJ9	f	2026-12-10 20:34:17.136059+00
store-p4a-1796934857505	01M9GTKWS4XS8KYSF3K3Q4TEMB	01M9GTKWRSYN02RCG9MXQ0RNA0	f	2026-12-10 20:34:17.50665+00
store-p4b-1796934857562	01M9GTKWTVH2CPX0WY2HDQX1RG	01M9GTKWTJARSYQX88AZNRB82K	f	2026-12-10 20:34:17.562778+00
store-p25-gate-1796934857957	01M9GTKX772AP49JGP6HYRB0GR	01M9GTKX6XCKR90DXVR97VA4CV	f	2026-12-10 20:34:17.957768+00
p25-store-1796934925	01M9GTNZQZPY2DFKSJ8K2YFDPQ	01M9GTNZM777EZYX4MDQKGCED0	t	2026-12-10 20:35:28.484766+00
store-a-dnvran	01M9GZR7Q6289F1E6NHKJWCQG1	01M9GZR7Q63HGGD4YTK2DNVRAN	t	2026-12-10 22:04:02.66992+00
store-a-2eq6ha	01M9GZR83NWXAXWYA43TZJN3ZF	01M9GZR83NB0FB0D5KCR2EQ6HA	t	2026-12-10 22:04:03.067145+00
store-a-avetxp	01M9GZR8ENF4WV7B4YTQD8CR7W	01M9GZR8ENZ0102TXT59AVETXP	t	2026-12-10 22:04:03.418796+00
store-a-kjm3dm	01M9GZR8TAC1K0EHWTCQE1H2K1	01M9GZR8TAEQ9BYEFC2WKJM3DM	t	2026-12-10 22:04:03.792494+00
store-a-kd7av1	01M9GZR95PTDBJ8S0N1E7PHEVT	01M9GZR95P7JENPPPFV4KD7AV1	t	2026-12-10 22:04:04.155978+00
store-a-0wa562	01M9GZR9GJ2K7Q5VFTC05PPRST	01M9GZR9GJR0V0S2JV5B0WA562	t	2026-12-10 22:04:04.504106+00
store-a-vz5hbq	01M9GZR9YBQK6DHQAAJJW925AP	01M9GZR9YBP2JWM1H3XVVZ5HBQ	t	2026-12-10 22:04:04.946178+00
store-b-rjp1as	01M9GZR9ZH3HFJGJ9KS8EDD0E5	01M9GZR9ZHQXHW0XEJXKRJP1AS	t	2026-12-10 22:04:04.983233+00
store-a-nhx6a5	01M9GZRAB7W35FJ1816SC5NFS5	01M9GZRAB743YKSX0PPANHX6A5	t	2026-12-10 22:04:05.357447+00
store-a-jcfvm7	01M9GZRAP2FW2WNJ2J04ER9VNR	01M9GZRAP2JVQQPPXD07JCFVM7	t	2026-12-10 22:04:05.703691+00
store-a-03zmft	01M9GZRB18S412DD45FT4CJ4T9	01M9GZRB18T646SW509K03ZMFT	t	2026-12-10 22:04:06.063436+00
store-a-3fp8hn	01M9GZRBCPKSPH1G4XXDA7EZP4	01M9GZRBCP0J4MMHRVW73FP8HN	t	2026-12-10 22:04:06.427542+00
store-b-bjp2d3	01M9GZRBCVB56EYP2M2CGQYXM0	01M9GZRBCV59N3BXMT1RBJP2D3	t	2026-12-10 22:04:06.432156+00
store-a-gvnkn8	01M9GZRBR4AR8KJPTJCMZEFNDA	01M9GZRBR4RJW8Q42AY8GVNKN8	t	2026-12-10 22:04:06.794369+00
store-a-dadjb7	01M9GZRC2Z4S4745G7W2SFP0XF	01M9GZRC2Z5KBAB3WBBRDADJB7	t	2026-12-10 22:04:07.141043+00
store-a-y6q49d	01M9GZRCE7SVR6VC6VF7ND60S3	01M9GZRCE72NB80B6VAYY6Q49D	t	2026-12-10 22:04:07.502619+00
store-b-86jbvf	01M9GZRCEFQRVB3GRP7R34M933	01M9GZRCEFHBYKNK1T8Z86JBVF	t	2026-12-10 22:04:07.50763+00
store-a-x4m1jh	01M9GZRCTDG5NKNNRP87AH4TGA	01M9GZRCTDHY5249TJQ1X4M1JH	t	2026-12-10 22:04:07.891208+00
rt-41c7845c9621f1d5acba5eaf83	41C7845C9621F1D5ACBA5EAF83	72B8F17263B81BAFA068BAEEDD	t	2026-12-10 22:04:13.340962+00
store-a-amt48t	01M9GZRNMFCX4JNZAAP1CMTAZC	01M9GZRNMFABRC8MZ7CMAMT48T	t	2026-12-10 22:04:16.918197+00
store-b-x9d8t2	01M9GZRNMQGMTK37Q91C77EAZK	01M9GZRNMQ4KP4G8QHVTX9D8T2	t	2026-12-10 22:04:16.924383+00
store-a-wgyk9f	01M9GZRP0V0KDY2AE373A288JH	01M9GZRP0VR0KQHMR37PWGYK9F	t	2026-12-10 22:04:17.313638+00
store-a-3y3nwb	01M9GZRPB931A694JEF1CPP6VD	01M9GZRPB945W6G4NCNM3Y3NWB	t	2026-12-10 22:04:17.647563+00
store-a-rgc174	01M9GZRPP207J99HQKZP4AFTDC	01M9GZRPP218479H0CWRRGC174	t	2026-12-10 22:04:17.991382+00
store-b-7hcngv	01M9GZRPP8TBVZWYZAA9HFHCDF	01M9GZRPP8CMFB6SRJJ07HCNGV	t	2026-12-10 22:04:17.996954+00
store-a-k7phsh	01M9GZRQ0QYHYP8JGKK3NHX6V6	01M9GZRQ0Q3QGCMSGX52K7PHSH	t	2026-12-10 22:04:18.33417+00
store-a-7kvjgx	01M9GZRQBDSR2WAF9HA2T6XP7X	01M9GZRQBD4EZH3NMZ4H7KVJGX	t	2026-12-10 22:04:18.674234+00
store-a-at0rcj	01M9GZRQQFC55HVBPD9Q8S2KHJ	01M9GZRQQFA8M9Q12THDAT0RCJ	t	2026-12-10 22:04:19.061649+00
store-a-997ny5	01M9GZRR1XAWZ25SPZ65JK4W3R	01M9GZRR1X9JEG7KDQMX997NY5	t	2026-12-10 22:04:19.396044+00
store-a-s61vja	01M9GZRRCW34PKJVV2M3PPN4P9	01M9GZRRCW8GJJ79MN34S61VJA	t	2026-12-10 22:04:19.746566+00
store-b-yw1dqf	01M9GZRRD36686KKZ9SRA7D4WD	01M9GZRRD3R1J8SVNMV3YW1DQF	t	2026-12-10 22:04:19.751286+00
store-a-phhkk9	01M9GZRRQFF4SDRKBNV6C5BY2S	01M9GZRRQFEMNPAT4208PHHKK9	t	2026-12-10 22:04:20.085549+00
store-a-pg6rh0	01M9GZRS2H4BDSZYBA9M50ZHV0	01M9GZRS2H58CF6HFRWDPG6RH0	t	2026-12-10 22:04:20.439989+00
store-a-4r1k7y	01M9GZRSDG47FVSDPN59ERNMY0	01M9GZRSDGR3K8Y3KQ3X4R1K7Y	t	2026-12-10 22:04:20.790634+00
store-a-gxrf65	01M9GZRSRCF8V485VERNK7772N	01M9GZRSRC4RX3GAN4G4GXRF65	t	2026-12-10 22:04:21.137813+00
store-a-0n1kqj	01M9GZS8Z0G0732BNS56RBB7G0	01M9GZS8Z0G5355WE9HZ0N1KQJ	t	2026-12-10 22:04:36.711088+00
store-b-2yxegb	01M9GZS8Z8WB763BHEWVTGXY2T	01M9GZS8Z8BHTE4FTR7D2YXEGB	t	2026-12-10 22:04:36.717107+00
store-a-gf1hbx	01M9GZS9A26D8NS7K1JFB62YYK	01M9GZS9A2JPYN8KB7XHGF1HBX	t	2026-12-10 22:04:37.062594+00
store-a-7y6w00	01M9GZS9MHY7GTD7JXT6SB7KG7	01M9GZS9MHG3DVRKKPJQ7Y6W00	t	2026-12-10 22:04:37.398736+00
store-a-tp7qrm	01M9GZSA03EFY007BQND9JJ72Z	01M9GZSA03A5SMS16SRBTP7QRM	t	2026-12-10 22:04:37.768911+00
store-b-623zgv	01M9GZSA0AYQ0ZQNQ0H2S1PGZZ	01M9GZSA0ACTXC21KXG6623ZGV	t	2026-12-10 22:04:37.773897+00
store-a-5q8dqv	01M9GZSAARABAGP7H91RRBDBM6	01M9GZSAARMT5TNBCK045Q8DQV	t	2026-12-10 22:04:38.109043+00
store-p1-1796940292625	01M9GZSRGK4JJW4RKR4RQ65T7Q	01M9GZSRFZK8RKFNYTPAKDSAC5	f	2026-12-10 22:04:52.626463+00
store-p2-1796940293010	01M9GZSRWMY2G1QE2ABR99A42G	01M9GZSRWAMVAXMHKHBZVP5AXT	f	2026-12-10 22:04:53.010916+00
store-p3a-1796940293377	01M9GZSS83G1BD1BZ3EJQ08WJF	01M9GZSS7T1CSG0EE07V6MQM24	f	2026-12-10 22:04:53.378635+00
store-p3b-1796940293432	01M9GZSS9TSRQYYSEARBF2AY1S	01M9GZSS9H15NSZCZBGAJQBVCS	f	2026-12-10 22:04:53.43335+00
store-p4a-1796940293796	01M9GZSSN6JF1X1VDABKVVSKZP	01M9GZSSMWD3KDKC7XEWH0VZ7C	f	2026-12-10 22:04:53.797073+00
store-p4b-1796940293850	01M9GZSSPVG3Y2R3KFNCBRQD02	01M9GZSSPKBQWF8VJ1X91E7H59	f	2026-12-10 22:04:53.850874+00
store-p25-gate-1796940294210	01M9GZST24NKV6SH1M6P5E27ND	01M9GZST1V8SBW2R783B6WSCX3	f	2026-12-10 22:04:54.211607+00
store-a-km13xr	01M9GZW6NCYC6GAH3TWKHAWAHF	01M9GZW6NC9J96JSMS0GKM13XR	t	2026-12-10 22:06:12.659508+00
store-a-g8j6mb	01M9GZW70J9ZD49EMP3887NGEM	01M9GZW70JE4P3QRQ9WHG8J6MB	t	2026-12-10 22:06:13.016551+00
store-a-cx68qe	01M9GZW7ANWX8WRZNRGDMBX4RF	01M9GZW7ANSGJRPSTB8ACX68QE	t	2026-12-10 22:06:13.33915+00
store-a-gm6p4b	01M9GZW7NHDP8DP3YZ47ZTS9NQ	01M9GZW7NHBF1GZ5HGSJGM6P4B	t	2026-12-10 22:06:13.687573+00
store-a-cp504q	01M9GZW7ZW01JJPYE8GP661MBY	01M9GZW7ZW68HGF9CK5ZCP504Q	t	2026-12-10 22:06:14.017182+00
store-a-z7t9ea	01M9GZW8AKZ51TJ381XYEBPDJW	01M9GZW8AKZQP527C509Z7T9EA	t	2026-12-10 22:06:14.361488+00
store-a-y47rzv	01M9GZW8P58ZT4CB0A7WRGQG2W	01M9GZW8P5XC8XQCHJD5Y47RZV	t	2026-12-10 22:06:14.73081+00
store-b-tm6326	01M9GZW8Q6RKRQA7Y19Q3RCSMF	01M9GZW8Q6X1RCPT52K2TM6326	t	2026-12-10 22:06:14.762091+00
store-a-hwphvk	01M9GZW92G0E8QJ8BK6REQBBND	01M9GZW92GN7JWC0JEYTHWPHVK	t	2026-12-10 22:06:15.126884+00
store-a-0hgsqh	01M9GZW9E2TZW2QTM7G79YXXAY	01M9GZW9E2HTCVNR12AT0HGSQH	t	2026-12-10 22:06:15.495269+00
store-a-ew909t	01M9GZW9T1NZNJHFPP6W0A9Y6W	01M9GZW9T1N9WVF1WG4WEW909T	t	2026-12-10 22:06:15.878273+00
store-a-hmpw81	01M9GZWA5X86X4FXJVZ1YQWNRQ	01M9GZWA5X8PRYD6YZZDHMPW81	t	2026-12-10 22:06:16.258984+00
store-b-zd4cv8	01M9GZWA63P1XQKSQBMPMW9894	01M9GZWA63SH5TXAGX4SZD4CV8	t	2026-12-10 22:06:16.264564+00
store-a-ncvq0m	01M9GZWAHCSC0AR9HW7KT55S7D	01M9GZWAHCQNA1M7YCTGNCVQ0M	t	2026-12-10 22:06:16.626055+00
store-a-mthgcw	01M9GZWAWEN57XFAQNQ4TNDA5Q	01M9GZWAWE73PNR45CE0MTHGCW	t	2026-12-10 22:06:16.980345+00
store-a-4xgevh	01M9GZWB7ZKD3TS1VKJKWAHXJ9	01M9GZWB7ZHD3SKX9GN94XGEVH	t	2026-12-10 22:06:17.349005+00
store-b-xr4yq7	01M9GZWB856WQ4S0H12WBRQ3JN	01M9GZWB85BK7PF5MZXJXR4YQ7	t	2026-12-10 22:06:17.353653+00
store-a-phaw4x	01M9GZWBKRE7MT24E33NPAZDYA	01M9GZWBKRW6T893Q9PYPHAW4X	t	2026-12-10 22:06:17.725717+00
rt-1ba5bad1b74b3e89553f373207	1BA5BAD1B74B3E89553F373207	6655704969E036DB7ACE9F7803	t	2026-12-10 22:06:21.215881+00
store-a-y83rc1	01M9GZWG8MGC541N7RB4F1J717	01M9GZWG8MZ14XHCPDM6Y83RC1	t	2026-12-10 22:06:22.491702+00
store-b-dvvche	01M9GZWG8W5RK9N7E0MJFTV014	01M9GZWG8WET0XDKMY3VDVVCHE	t	2026-12-10 22:06:22.49743+00
store-a-gejcz8	01M9GZWGKHYNW1D48J5K9A8XYD	01M9GZWGKHV3XYRESJN6GEJCZ8	t	2026-12-10 22:06:22.839531+00
store-a-6xmvy6	01M9GZWGXKP7AGK44HNEMJTKPY	01M9GZWGXKTFPMPHB8EZ6XMVY6	t	2026-12-10 22:06:23.161192+00
store-a-ejvkne	01M9GZWH8N4SS9W0NJA0FNE0E3	01M9GZWH8N9SS2W7M6XGEJVKNE	t	2026-12-10 22:06:23.515962+00
store-b-z63740	01M9GZWH8XHT6ECXBS1SGES7Q3	01M9GZWH8X94TT2GAHG8Z63740	t	2026-12-10 22:06:23.521708+00
store-a-bxzp9d	01M9GZWHM3W7Q6FSB39NBE9V8R	01M9GZWHM3DGJQNM9KDVBXZP9D	t	2026-12-10 22:06:23.880068+00
store-a-6av7tf	01M9GZWHZCPHC2WG6A1B21YMD7	01M9GZWHZCF2RHDKFQTV6AV7TF	t	2026-12-10 22:06:24.242717+00
store-a-3s1zsv	01M9GZWJBKA4PY64PZPDBJJHC9	01M9GZWJBKY66GQZFEXN3S1ZSV	t	2026-12-10 22:06:24.63486+00
store-a-5qvfra	01M9GZWJPP463KCK3VRVKVM4J2	01M9GZWJPP2N24KSD49K5QVFRA	t	2026-12-10 22:06:24.988198+00
store-a-dvzdr0	01M9GZWK20E4TG4XGR1KFJ1W0F	01M9GZWK20MQM6RN1M6ADVZDR0	t	2026-12-10 22:06:25.350064+00
store-b-gjtsy1	01M9GZWK261J0443JEPEHNY2JQ	01M9GZWK267T9DCK1WPVGJTSY1	t	2026-12-10 22:06:25.35466+00
store-a-axarme	01M9GZWKCRDW8FW95J6JF5BN1H	01M9GZWKCRJKSRJQVTF7AXARME	t	2026-12-10 22:06:25.694139+00
store-a-mq8aaz	01M9GZWKR0TXF3MKQNEY6FCRDA	01M9GZWKR0JE5QQPDX56MQ8AAZ	t	2026-12-10 22:06:26.054117+00
store-a-5anspp	01M9GZWM2RTA93WTCKJCPS4WWY	01M9GZWM2Q461KDQS5ZX5ANSPP	t	2026-12-10 22:06:26.397018+00
store-a-bmn74w	01M9GZWME7CYDRX4HZ9V40HB8A	01M9GZWME7TDPX1VG07DBMN74W	t	2026-12-10 22:06:26.765286+00
store-a-h5j27d	01M9GZX3RCJJH8HMDEMP17SJVX	01M9GZX3RCX4M4WQ2SYWH5J27D	t	2026-12-10 22:06:42.450906+00
store-b-txm4v2	01M9GZX3RNTNJPPYJCA6Q7VYXQ	01M9GZX3RND48EMBM3EPTXM4V2	t	2026-12-10 22:06:42.457567+00
store-a-yz0fqg	01M9GZX44NFRB5P52PFZWE9SDV	01M9GZX44NM79JZ7GWV1YZ0FQG	t	2026-12-10 22:06:42.842187+00
store-a-70pqwp	01M9GZX4FHGMAZ5K59SFGZZA18	01M9GZX4FHTDE61WC46570PQWP	t	2026-12-10 22:06:43.190749+00
store-a-ezvmgy	01M9GZX4V1E0K0RX2KBZGXSDP8	01M9GZX4V10M8KAG67A5EZVMGY	t	2026-12-10 22:06:43.55864+00
store-b-7zer68	01M9GZX4V7RP66XVXEVCX7ZRQ8	01M9GZX4V7RQG17RF0727ZER68	t	2026-12-10 22:06:43.563151+00
store-a-s6mytr	01M9GZX567ZZMRSFJBBRH2VSG3	01M9GZX567ZJ67FYM4YXS6MYTR	t	2026-12-10 22:06:43.917572+00
store-p1-1796940418464	01M9GZXKD3KRYDRNHD10XHNBZX	01M9GZXKCBB8X5R2RV3507SWS5	f	2026-12-10 22:06:58.465991+00
store-p2-1796940418904	01M9GZXKTT8V955AGH9EFVJJTJ	01M9GZXKTFNC1KW86JR270EZVT	f	2026-12-10 22:06:58.90564+00
store-p3a-1796940419329	01M9GZXM83DCXD08PR18WF0KXR	01M9GZXM7RKHHWRD789NJ3APE5	f	2026-12-10 22:06:59.330317+00
store-p3b-1796940419386	01M9GZXM9WJDSZ9K7C64P9YH3Y	01M9GZXM9KNN48E5Q0GDSBCTEM	f	2026-12-10 22:06:59.387471+00
store-p4a-1796940419814	01M9GZXMQ8DS8CWPS7BNMZW3H1	01M9GZXMPX04YT37CVRVJ0YDP2	f	2026-12-10 22:06:59.815567+00
store-p4b-1796940419871	01M9GZXMS08D3W48MXG4BAW6TV	01M9GZXMRRVWFWMA3FVZYFWS65	f	2026-12-10 22:06:59.871842+00
store-p25-gate-1796940420313	01M9GZXN6V4FW67E7QSAQCKB5G	01M9GZXN6H8N363W0J72Z7M4MQ	f	2026-12-10 22:07:00.314422+00
store-a-test	01M9GZY39JND9ZXZJX1MBAZJAZ	01M9GZY38Y57J2CQTHKN3EJNNT	t	2026-12-10 22:07:14.736298+00
p27-store-1796982016	01M9J7K2K1HDQ3YBNAJS4979ZV	01M9J7K2FC58AY3PT3RHD0ZQYT	f	2026-12-11 09:40:16.608231+00
store-a-fxs4bp	01M9JZG1D3XNC5C3JAHVY96BN0	01M9JZG1D3B1M4NDF6P7FXS4BP	t	2026-12-11 16:38:02.927038+00
store-b-641kj1	01M9JZG1DQC7KQZA39YH0ZTMGX	01M9JZG1DQDRHGV6RRET641KJ1	t	2026-12-11 16:38:02.941405+00
store-a-fqfg61	01M9JZG1WT8XZGSBEKG8W3973A	01M9JZG1WTAMP2Y33ZMQFQFG61	t	2026-12-11 16:38:03.428022+00
store-a-jrrjdr	01M9JZG2CK43BXQN7KKAX80AXH	01M9JZG2CKTEKAQSDTTFJRRJDR	t	2026-12-11 16:38:03.935028+00
store-a-xv478n	01M9JZG2TYMNFWE81N8QTQ7MP5	01M9JZG2TY4GVHVFSJT5XV478N	t	2026-12-11 16:38:04.389938+00
store-b-qrj8z6	01M9JZG2V79JF94EQERFFPQC0D	01M9JZG2V7D3QMNQX7KYQRJ8Z6	t	2026-12-11 16:38:04.397325+00
store-a-en7eys	01M9JZG3DTPSDS81SGV74TTZES	01M9JZG3DTEC70NWH9VYEN7EYS	t	2026-12-11 16:38:04.993601+00
store-a-9pjx8j	01M9JZG3W37DECPB70R19A3EPY	01M9JZG3W3CGMKM6E9DN9PJX8J	t	2026-12-11 16:38:05.453561+00
store-a-1vka82	01M9JZG4CBWX8AVFF3AYD9Q674	01M9JZG4CB1HKCGWKM6F1VKA82	t	2026-12-11 16:38:05.972764+00
store-a-82e5hm	01M9JZG4VZ8GA73Z0359RD4JRB	01M9JZG4VZFBYM6CQVCV82E5HM	t	2026-12-11 16:38:06.472043+00
store-a-ndbc5c	01M9JZG5FS0K77TZ5S0WT9WP8K	01M9JZG5FSP94M2G3DKANDBC5C	t	2026-12-11 16:38:07.111229+00
store-a-twz73a	01M9JZG60M5PZEM0RJFYYG36GM	01M9JZG60M2RK3WEFHJ7TWZ73A	t	2026-12-11 16:38:07.645001+00
store-a-9w7s2n	01M9JZG6EV4SMSJ4YYFJGYJBQC	01M9JZG6EV524BTBAWD39W7S2N	t	2026-12-11 16:38:08.099991+00
store-a-1y1cje	01M9JZG6YDHBAF23AYWT563D3S	01M9JZG6YD5WFNYMZ9CE1Y1CJE	t	2026-12-11 16:38:08.59725+00
store-b-s84zeb	01M9JZG6YPSAMSGKFXFHHJRSCJ	01M9JZG6YP478FXYGNFNS84ZEB	t	2026-12-11 16:38:08.604395+00
store-a-hzs1h1	01M9JZG7EKCSJDD2AJDK3H72WG	01M9JZG7EKT48FZYFHZKHZS1H1	t	2026-12-11 16:38:09.116991+00
store-a-1ecgye	01M9JZG7ZZ5P15JG1ME5MJEJ8Z	01M9JZG7ZZN8QPE0KP031ECGYE	t	2026-12-11 16:38:09.671372+00
store-a-e6qnrq	01M9JZG8FP52CE2WM9YR70FB6T	01M9JZG8FP1TA060ETE0E6QNRQ	t	2026-12-11 16:38:10.176532+00
store-a-pex2v5	01M9JZG8Z4TPA8DAKPF5PW18XE	01M9JZG8Z47QXMGVVKQZPEX2V5	t	2026-12-11 16:38:10.667512+00
store-a-4pv1fq	01M9JZR33EV5ZQNBVF44STAPVV	01M9JZR33EFV92J1B8MJ4PV1FQ	t	2026-12-11 16:42:26.810298+00
store-b-pggaft	01M9JZR3406FD2V09H46Q6R5AM	01M9JZR340WSVEG6H11NPGGAFT	t	2026-12-11 16:42:26.824214+00
store-a-q586ww	01M9JZR3KYS3VK10Q10QKX15R8	01M9JZR3KY5XS08T543ZQ586WW	t	2026-12-11 16:42:27.33822+00
store-a-xtxxx8	01M9JZR42QDK4J6491QFWG6R3N	01M9JZR42PYH509W1RCDXTXXX8	t	2026-12-11 16:42:27.808481+00
store-a-sk84bw	01M9JZR4H92ZGS2N63YGFXYQ8X	01M9JZR4H9181QJ0357XSK84BW	t	2026-12-11 16:42:28.273276+00
store-b-ywvj0y	01M9JZR4HJCTRYNENQEMFEN54Y	01M9JZR4HJ0B5XX2Z98DYWVJ0Y	t	2026-12-11 16:42:28.281532+00
store-a-bzw3yw	01M9JZR5095Q9T2PXZMS0C8311	01M9JZR509PSXF7GEHYDBZW3YW	t	2026-12-11 16:42:28.755275+00
store-a-vczdx0	01M9JZR5F9RGQPG63HN30QW2PM	01M9JZR5F951QK1A70R1VCZDX0	t	2026-12-11 16:42:29.234135+00
store-a-ysbt8n	01M9JZR5YC8DKXZ3DVJA3MCNFS	01M9JZR5YC8V03SMCRHJYSBT8N	t	2026-12-11 16:42:29.718152+00
store-a-txqsws	01M9JZR6EC4GAYH7BG4J7QP0A2	01M9JZR6EC9SVQ52BK6XTXQSWS	t	2026-12-11 16:42:30.230328+00
store-a-t82sdr	01M9JZR6XM07ZYD37WB9SSP41Y	01M9JZR6XMTE4AY0EAA0T82SDR	t	2026-12-11 16:42:30.717735+00
store-a-5hhrn6	01M9JZR7E1ZR394RPPM2ZJ049F	01M9JZR7E1PFKMZGA6JM5HHRN6	t	2026-12-11 16:42:31.243634+00
store-a-b1d508	01M9JZR7YJWPXF6GV2J631779W	01M9JZR7YJWP6J1Q925JB1D508	t	2026-12-11 16:42:31.771939+00
store-a-f4d745	01M9JZR8EY4RK720YTSK664QRX	01M9JZR8EYJAX9VHPGAEF4D745	t	2026-12-11 16:42:32.296122+00
store-b-yazg0g	01M9JZR8F9DC318QYZHZ94WY4M	01M9JZR8F95TVS6HZNT1YAZG0G	t	2026-12-11 16:42:32.304671+00
store-a-y20mw5	01M9JZR8ZB5P54V9QMT393S697	01M9JZR8ZB9AKQRNNY33Y20MW5	t	2026-12-11 16:42:32.820327+00
store-a-2krgvm	01M9JZR9FTVXXRGT1WY6FR3BND	01M9JZR9FT1TZAJ77EB82KRGVM	t	2026-12-11 16:42:33.346761+00
store-a-v2xwmm	01M9JZR9ZJGDBEN1J2X1WYQA56	01M9JZR9ZJPYJ7YHEZWFV2XWMM	t	2026-12-11 16:42:33.85111+00
store-a-y88mp0	01M9JZRAFC464CDNTR8950F3K4	01M9JZRAFCNSPM7KKVXMY88MP0	t	2026-12-11 16:42:34.357845+00
store-a-75dqt6	01M9JZS3HQHC0FYZ1864WBDN7C	01M9JZS3HQWB4NN0QPPM75DQT6	t	2026-12-11 16:43:00.035548+00
store-b-cnj1xd	01M9JZS3J6TBWJQPZJ74P1W7SK	01M9JZS3J69KSH7FMHQCCNJ1XD	t	2026-12-11 16:43:00.04645+00
store-a-bb2seb	01M9JZS426XTRHWG8V3QNHJSX2	01M9JZS426Y432KTFDMJBB2SEB	t	2026-12-11 16:43:00.559826+00
store-a-bpm9na	01M9JZS4HAJAQ81RW0HADC5TFN	01M9JZS4HAQ5CYHJ4D8PBPM9NA	t	2026-12-11 16:43:01.042385+00
store-a-weyfd4	01M9JZS50XBJ37ESHMGSTNED3X	01M9JZS50XKP10W5R0T8WEYFD4	t	2026-12-11 16:43:01.541662+00
store-b-xfg528	01M9JZS516MZKNCHWHVF1V5NS8	01M9JZS5164KJTXD6D7JXFG528	t	2026-12-11 16:43:01.550226+00
store-a-eqbjcg	01M9JZS5HE39SS1CKHB5JTJJZ7	01M9JZS5HEXQSA0GNN5MEQBJCG	t	2026-12-11 16:43:02.071252+00
store-a-pefm6m	01M9JZS668KEZE1PJCEERT98WC	01M9JZS668QERGEBKJ7TPEFM6M	t	2026-12-11 16:43:02.737659+00
store-a-pxtf7w	01M9JZS6R36VCYNQ3HWTVT9AHM	01M9JZS6R3CR9SXJA5NNPXTF7W	t	2026-12-11 16:43:03.30839+00
store-a-xg0v00	01M9JZS7ADVXVE43HTMHYG16TN	01M9JZS7ADFC5R694Z4QXG0V00	t	2026-12-11 16:43:03.896112+00
store-a-03gq09	01M9JZS7W0TPT59WPFVRKPHNNW	01M9JZS7W00T1140WK9X03GQ09	t	2026-12-11 16:43:04.45832+00
store-a-75nn5f	01M9JZS8HB086HVPJNDVTQV8RW	01M9JZS8HBKBK6GPXDG775NN5F	t	2026-12-11 16:43:05.142661+00
store-a-t7ywcg	01M9JZS93MNYEXSN63FJRYBRW9	01M9JZS93M1EM6QGGN10T7YWCG	t	2026-12-11 16:43:05.725965+00
store-a-36541y	01M9JZS9N6PHYT0780WDDTBRP6	01M9JZS9N6K1QMDKFC1X36541Y	t	2026-12-11 16:43:06.288028+00
store-b-6ac6h5	01M9JZS9NHZQKKRXY8A1EZPMHH	01M9JZS9NH1ANE2JWXPR6AC6H5	t	2026-12-11 16:43:06.296368+00
store-a-nq7cnr	01M9JZSA6MVCHSQ8FKCH036HC1	01M9JZSA6MAB132NJDKGNQ7CNR	t	2026-12-11 16:43:06.845547+00
store-a-ryk6yj	01M9JZSARVX5H2TAETR8XAQD36	01M9JZSARVPWH8683N5PRYK6YJ	t	2026-12-11 16:43:07.428925+00
store-a-5qh61d	01M9JZSB92PWJ0FT5TMQ492JTS	01M9JZSB92ZCZNN5KNKD5QH61D	t	2026-12-11 16:43:07.947178+00
store-a-7tx70b	01M9JZSBSDT54HB3577HWN2CHM	01M9JZSBSDP87GV2WKHP7TX70B	t	2026-12-11 16:43:08.469406+00
store-concurrent-dbqdcb	01M9JZSD6MPWF390RMTX50JDK3	01M9JZSD6M5R9JE1H8C0DBQDCB	t	2026-12-11 16:43:09.920038+00
store-precision-r66k0r	01M9JZSDPFGGAF2X8WTWK31VJM	01M9JZSDPFAQ7977CCCGR66K0R	t	2026-12-11 16:43:10.423888+00
store-preview-1pcs30	01M9JZSE7XA5FWRPE3QHGNR187	01M9JZSE7XBYPWF3FZJV1PCS30	t	2026-12-11 16:43:10.983122+00
store-rls-a-y68wat	01M9JZSET0Q45GGB3ZWFKRQEG9	01M9JZSET02Z185ENPW4Y68WAT	t	2026-12-11 16:43:11.562007+00
store-rls-b-mecd40	01M9JZSETEWNAHHB29GXXRR7GN	01M9JZSETEP9DXXVNZC3MECD40	t	2026-12-11 16:43:11.57403+00
store-negative-f3dcbh	01M9JZSFCSR6R9JNQ6PJAS4QR9	01M9JZSFCS6ZVCV2Q1NEF3DCBH	t	2026-12-11 16:43:12.162173+00
store-a-nwmxs0	01M9JZT8AMWR9SW3TM0MEFFY86	01M9JZT8AM5YCC5XB562NWMXS0	t	2026-12-11 16:43:37.694094+00
store-b-0r2v2a	01M9JZT8B16E30FFF14CEJHQCY	01M9JZT8B18Z3DREKG2Y0R2V2A	t	2026-12-11 16:43:37.704925+00
store-a-8gvq1w	01M9JZT8W7VT45WJ26ZTNN3ADB	01M9JZT8W7PPM83VXCKM8GVQ1W	t	2026-12-11 16:43:38.256777+00
store-a-7xmxhr	01M9JZT9BT889ZY0H6NA4FW0DW	01M9JZT9BTG0ES2PN9NZ7XMXHR	t	2026-12-11 16:43:38.755494+00
store-a-7b3ags	01M9JZT9TAFFSRSG68D4K1RFZF	01M9JZT9TA2RHW3EMM0P7B3AGS	t	2026-12-11 16:43:39.218688+00
store-b-stvz0m	01M9JZT9TMZ46HKN9TQ7Z858A5	01M9JZT9TMP9NVCSEAK7STVZ0M	t	2026-12-11 16:43:39.227308+00
store-a-w9e9ms	01M9JZTA9XQKJ881NFW6S6XX5Q	01M9JZTA9XQT08FD7KF7W9E9MS	t	2026-12-11 16:43:39.717577+00
store-a-1xc604	01M9JZTAXHFTRWPF965Q98YSVG	01M9JZTAXHZGRGSQE7GJ1XC604	t	2026-12-11 16:43:40.345733+00
store-a-t0y96r	01M9JZTBDZJEPP5MMRHT0EAMAP	01M9JZTBDZTTSAFVFH1ET0Y96R	t	2026-12-11 16:43:40.871792+00
store-a-e6t4r5	01M9JZTBZBFM8P4CFZ846VZWDC	01M9JZTBZBHDYTDVFXVHE6T4R5	t	2026-12-11 16:43:41.427085+00
store-a-51dt8r	01M9JZTCHJXA7RVDS5CGASJ3BC	01M9JZTCHJYH3KMDYC0J51DT8R	t	2026-12-11 16:43:42.011143+00
store-a-rzgppx	01M9JZTD3V0464XDAHHF9NYHZ3	01M9JZTD3VY5N1GR12G3RZGPPX	t	2026-12-11 16:43:42.598284+00
store-a-10rq5z	01M9JZTDNS8J4SXNKFG532RSE5	01M9JZTDNSECPKF7YCCH10RQ5Z	t	2026-12-11 16:43:43.169536+00
store-a-v4s0a1	01M9JZTE5Y9FRZ9D86X06Q8WWJ	01M9JZTE5Y54ZDW6FZ81V4S0A1	t	2026-12-11 16:43:43.686388+00
store-b-hqa1rr	01M9JZTE68YWENNR1F0H7BJ5JS	01M9JZTE68J6CA7V3B15HQA1RR	t	2026-12-11 16:43:43.695357+00
store-a-jxqjkn	01M9JZTEPSVJ7J782GGEAVCSAQ	01M9JZTEPS6681BYPP2VJXQJKN	t	2026-12-11 16:43:44.225118+00
store-a-v55z6n	01M9JZTF7V4BM2MXVWE5HKQ5F9	01M9JZTF7VMEE552A4HEV55Z6N	t	2026-12-11 16:43:44.77169+00
store-a-amaajn	01M9JZTFRFKSN2GSMBKVMHF590	01M9JZTFRF24PREBW6K7AMAAJN	t	2026-12-11 16:43:45.303698+00
store-a-q4bn6j	01M9JZTG874WWKMR2NGKM3HPGE	01M9JZTG878THB8W88X0Q4BN6J	t	2026-12-11 16:43:45.807549+00
store-concurrent-1pgt1z	01M9JZTHN467EYC1N85P7E312X	01M9JZTHN4YEGXD1QC6H1PGT1Z	t	2026-12-11 16:43:47.247753+00
store-precision-24gksg	01M9JZTJ68G990KJPHPX90YEMN	01M9JZTJ6898FXY2TFWX24GKSG	t	2026-12-11 16:43:47.795029+00
store-preview-vcvbt4	01M9JZTJTBPQHZPACS7WMKVFZZ	01M9JZTJTBHKGMWC3SXAVCVBT4	t	2026-12-11 16:43:48.437388+00
store-rls-a-10kz3h	01M9JZTKCH2N2QYEC0T2GCJRB2	01M9JZTKCH9XXRSSN97W10KZ3H	t	2026-12-11 16:43:49.022396+00
store-rls-b-v7s7rn	01M9JZTKD0H93SYY5TASK0DGZB	01M9JZTKD0ZM9APZBTMSV7S7RN	t	2026-12-11 16:43:49.036092+00
store-negative-b25h0p	01M9JZTKXXGTJ04VFVW37A7MYS	01M9JZTKXXPMPH7TMDYCB25H0P	t	2026-12-11 16:43:49.573121+00
store-a-mvrken	01M9K4XQQGJCXQBHEW41NPTSF5	01M9K4XQQGA164TQ0MEGMVRKEN	t	2026-12-11 18:12:54.655572+00
store-b-prf6cw	01M9K4XQRAFF3XSCCZRZA1C9QG	01M9K4XQRAN8G992W1S0PRF6CW	t	2026-12-11 18:12:54.672+00
store-a-mnbaqv	01M9K4XR60D58ZRVKA5X11PEW1	01M9K4XR605QD5KN011MMNBAQV	t	2026-12-11 18:12:55.110057+00
store-a-62c0sp	01M9K4XRJXWTX40PXMKR05Q624	01M9K4XRJX8T5Q4SCFHM62C0SP	t	2026-12-11 18:12:55.524696+00
store-a-3r5asm	01M9K4XRZD0SXRZTKP9Z46Z1SV	01M9K4XRZDPC82PDV4T23R5ASM	t	2026-12-11 18:12:55.923552+00
store-b-4v4mh1	01M9K4XRZN4N0ZYTNYDW1CY76S	01M9K4XRZNF7HYJQ4MEB4V4MH1	t	2026-12-11 18:12:55.929634+00
store-a-yjsv4k	01M9K4XSBS4MMGCVKD3R4F6D8B	01M9K4XSBSRXVC2PCC08YJSV4K	t	2026-12-11 18:12:56.320692+00
store-a-m44tsm	01M9K4XSR28Z7SP61GEDY5WVSX	01M9K4XSR27XZ78KMNYTM44TSM	t	2026-12-11 18:12:56.712365+00
store-a-0myz7g	01M9K4XT4HS6MX9WKVM7WRHDRX	01M9K4XT4H99EX0XM8VC0MYZ7G	t	2026-12-11 18:12:57.111707+00
store-a-82z7bs	01M9K4XTHPS8P51FVKNN0B7T10	01M9K4XTHP39BGC86AMR82Z7BS	t	2026-12-11 18:12:57.531577+00
store-a-mpzrmz	01M9K4XTXPGYQ2SWPWEXK2H8G7	01M9K4XTXPMDZ08QT75SMPZRMZ	t	2026-12-11 18:12:57.915971+00
store-a-a4gv3p	01M9K4XVB61M84N8FQZZG66XSQ	01M9K4XVB6S1221AX4VMA4GV3P	t	2026-12-11 18:12:58.347094+00
store-a-5k1xx3	01M9K4XVPZMSMENY4TRFKMDBMB	01M9K4XVPZTP10FSEMGX5K1XX3	t	2026-12-11 18:12:58.724882+00
store-a-e4yfwr	01M9K4XW2KJMWQJ7Q1F7SPNFD1	01M9K4XW2KM0VDAXK64NE4YFWR	t	2026-12-11 18:12:59.096612+00
store-b-kecvv4	01M9K4XW2S1GKDRNQVV5JM1JP4	01M9K4XW2SMF87ATB5QZKECVV4	t	2026-12-11 18:12:59.102175+00
store-a-ztygks	01M9K4XWER6JXPT4R4S911WJZK	01M9K4XWERHJEENXFE6NZTYGKS	t	2026-12-11 18:12:59.486114+00
store-a-retv0z	01M9K4XWV7E1C9WXCGRJGZFPEB	01M9K4XWV71HWJWMSVG4RETV0Z	t	2026-12-11 18:12:59.884786+00
store-a-2x5dqa	01M9K4XX7C8BE71YBC1CFA2BHH	01M9K4XX7C8REZAS31N12X5DQA	t	2026-12-11 18:13:00.273176+00
store-a-sq6k32	01M9K4XXKMACW54WE6Z8B02NZW	01M9K4XXKMHSK8V6N5ADSQ6K32	t	2026-12-11 18:13:00.666011+00
store-a-xnbt14	01M9K4Y00Y1P6ABXH22G3JZ2VP	01M9K4Y00Y5375WW9ACCXNBT14	t	2026-12-11 18:13:03.142337+00
store-a-hy20z3	01M9K4Y0E9M0NK08QMXT2MERGK	01M9K4Y0E93P84J0BWM6HY20Z3	t	2026-12-11 18:13:03.567623+00
store-a-6e60s5	01M9K4Y0TZT39QQRPCRP2KS6PH	01M9K4Y0TZ1WBHBH48386E60S5	t	2026-12-11 18:13:03.974044+00
store-a-1vjwth	01M9K4Y18N6KTBYGRMNT75V3HH	01M9K4Y18NYHH5VFX5MC1VJWTH	t	2026-12-11 18:13:04.41206+00
store-a-qbtzhv	01M9K4Y1NYR51AB5N0FH1WDWD7	01M9K4Y1NYYFBZP6209NQBTZHV	t	2026-12-11 18:13:04.838078+00
store-a-q9yxfg	01M9K4Y23TWC9PKYYKJBQZWWAB	01M9K4Y23TSGMS50XX1SQ9YXFG	t	2026-12-11 18:13:05.280079+00
store-a-1d2erg	01M9K4Y2HAJY1Y1YJ92SN3J15F	01M9K4Y2HA19AWT03EFZ1D2ERG	t	2026-12-11 18:13:05.713157+00
store-b-x4twyc	01M9K4Y2JQVGWK7XFGV2CKRHHD	01M9K4Y2JQPAZ3KJPE7VX4TWYC	t	2026-12-11 18:13:05.756679+00
store-a-z0ba00	01M9K4Y2ZHS1FW0JKBHC7J8WTQ	01M9K4Y2ZH3EK99R06DRZ0BA00	t	2026-12-11 18:13:06.167936+00
store-a-tccqmf	01M9K4Y3C3GSTNKVHQJWR97E4B	01M9K4Y3C3R1QCEN3JQWTCCQMF	t	2026-12-11 18:13:06.568881+00
store-a-y6dmme	01M9K4Y3QZJTGVMEX47C5HQRQ3	01M9K4Y3QZF850DTZTX1Y6DMME	t	2026-12-11 18:13:06.949561+00
store-a-hntgkj	01M9K4Y44MYJJZM4ZP06MRBYDR	01M9K4Y44MQXMAZCB2ACHNTGKJ	t	2026-12-11 18:13:07.354644+00
store-b-y6f4tb	01M9K4Y44V1XS52B8NQ4JV7HGW	01M9K4Y44VVJFAAZY5F3Y6F4TB	t	2026-12-11 18:13:07.360962+00
store-a-1rp9rw	01M9K4Y4GDAE36Q9WDBEC4W77Y	01M9K4Y4GD33JQGCRHZG1RP9RW	t	2026-12-11 18:13:07.730739+00
store-a-wc3acj	01M9K4Y4W8D8KQMJVATT1WJC2C	01M9K4Y4W8AY9W7FNBYZWC3ACJ	t	2026-12-11 18:13:08.109815+00
store-a-htr0gp	01M9K4Y580K4RQ585K57AJH0WH	01M9K4Y580TDFCGRFQ0MHTR0GP	t	2026-12-11 18:13:08.486234+00
store-b-kvzzmt	01M9K4Y587A0MKNJQVQWV25N4N	01M9K4Y587RACE6CHTCBKVZZMT	t	2026-12-11 18:13:08.491331+00
store-a-k61crw	01M9K4Y5MA2GZW1179QZJFDHV7	01M9K4Y5MA3WB3GWQE93K61CRW	t	2026-12-11 18:13:08.880718+00
store-a-2xt2x8	01M9K4Y6N71DHAG430M0RAQHTH	01M9K4Y6N7NV77SFKC4F2XT2X8	t	2026-12-11 18:13:09.93568+00
store-b-nk2y81	01M9K4Y6NHWY5YVHH6J0M6GQ9V	01M9K4Y6NH31E0410S42NK2Y81	t	2026-12-11 18:13:09.943666+00
store-a-x7b8ab	01M9K4Y71QCXMSC0TM3MDF5TF4	01M9K4Y71QR4BNBVDC1MX7B8AB	t	2026-12-11 18:13:10.333298+00
store-a-8jzr3n	01M9K4Y7DV81B8EK7G7GE3BY1D	01M9K4Y7DVZ87ZJZZKMR8JZR3N	t	2026-12-11 18:13:10.722269+00
store-a-mex6nv	01M9K4Y7SXSC7YTMMVAG1ARFYB	01M9K4Y7SXQAQT9SPAJ0MEX6NV	t	2026-12-11 18:13:11.107993+00
store-b-zgzdsy	01M9K4Y7T4JD48NB4VHHHAFQH5	01M9K4Y7T4CJZQZF6G2PZGZDSY	t	2026-12-11 18:13:11.112642+00
store-a-eqxjr4	01M9K4Y857083JZ5XC2MVT292G	01M9K4Y857JY64SVTD7BEQXJR4	t	2026-12-11 18:13:11.470942+00
store-fr1a-d2pzd8	01M9K4Y95MBB78K7SY3EYG35NE	01M9K4Y95MS067GS3XSRD2PZD8	t	2026-12-11 18:13:12.508868+00
store-fr1b-914v9y	01M9K4Y9JJ21PX0XS7XHZQQV9M	01M9K4Y9JJC25871CBDV914V9Y	t	2026-12-11 18:13:12.921598+00
store-fr2-qs8cfx	01M9K4Y9YHCYJ482WX0B0QJX3B	01M9K4Y9YHSNXXBAVEHHQS8CFX	t	2026-12-11 18:13:13.303464+00
store-fr3-kaxxhq	01M9K4YAB9RDTQMR617YC01ZZH	01M9K4YAB9AJB0ZNCR4WKAXXHQ	t	2026-12-11 18:13:13.712755+00
store-d9-bc8b67	01M9K4YATJ55ANF01BB7CPFEQ1	01M9K4YATJQ055RFTHF7BC8B67	t	2026-12-11 18:13:14.200126+00
store-concurrent-41dn28	01M9K4YBTFSCWHTC53FE8BR2NS	01M9K4YBTFCNMCFSNWCJ41DN28	t	2026-12-11 18:13:15.225312+00
store-precision-ay04a9	01M9K4YC92H1DDKSER2W33SNEH	01M9K4YC92Y92MYZK3SQAY04A9	t	2026-12-11 18:13:15.689922+00
store-preview-03j7x5	01M9K4YCNFGHYQX4B22RN73NQS	01M9K4YCNF8WD7HMVGBZ03J7X5	t	2026-12-11 18:13:16.085933+00
store-rls-a-qdj0xw	01M9K4YD20SHGGFSHFSZS8H5Y5	01M9K4YD20QM7VJWTDJ5QDJ0XW	t	2026-12-11 18:13:16.486078+00
store-rls-b-f9c8ry	01M9K4YD26QAY58CVVAVW04XRH	01M9K4YD2665RCDJ4J75F9C8RY	t	2026-12-11 18:13:16.491467+00
store-negative-2wfc40	01M9K4YDEB0YWPPTBHB367WS01	01M9K4YDEBK827NDCD0F2WFC40	t	2026-12-11 18:13:16.88084+00
store-a-mzg9pb	01M9K4ZYN2A33JEN2KW1VSJFJK	01M9K4ZYN2XMXTCGEFNRMZG9PB	t	2026-12-11 18:14:07.277115+00
store-b-qv644h	01M9K4ZYNHWBMS2H1TYMFATJHC	01M9K4ZYNH19XM0M95BHQV644H	t	2026-12-11 18:14:07.286165+00
store-a-x471bd	01M9K4ZZ3W7PD6GE6F7H6PXCEY	01M9K4ZZ3W2Q4SA3HXR7X471BD	t	2026-12-11 18:14:07.747838+00
store-a-sf5vzn	01M9K4ZZGP0XZRE81ZQR7GTE0K	01M9K4ZZGP6THZC0PSMASF5VZN	t	2026-12-11 18:14:08.156425+00
store-a-9mcn4j	01M9K4ZZWC9D7Q1YWM5ZW514AZ	01M9K4ZZWCVQM9N0D5RS9MCN4J	t	2026-12-11 18:14:08.530682+00
store-b-qtp2fz	01M9K4ZZWKGK9CR84NPRN3Y1W3	01M9K4ZZWK0RPPNS2MRBQTP2FZ	t	2026-12-11 18:14:08.536673+00
store-a-9t4zkv	01M9K5008M7GZG69VGPE9P49RK	01M9K5008MTNQ57660JB9T4ZKV	t	2026-12-11 18:14:08.921896+00
store-a-pm0tj4	01M9K500M3VYC8JBJG9WXSM67T	01M9K500M36K8F836KY0PM0TJ4	t	2026-12-11 18:14:09.29045+00
store-a-ksj7p0	01M9K50102W8SE8K0GR5TCAAQ6	01M9K50102XQRM1W6PDAKSJ7P0	t	2026-12-11 18:14:09.671483+00
store-a-q7zxtr	01M9K501CQM7SPDXWQDXTTJRH9	01M9K501CQS6RS6RKTXSQ7ZXTR	t	2026-12-11 18:14:10.077055+00
store-a-xvmrq0	01M9K501SGPVKBXJCS2Z47V2PW	01M9K501SG0CS9XT79V3XVMRQ0	t	2026-12-11 18:14:10.48744+00
store-a-mscbbe	01M9K50275G9KWRXD9KTTWEQMQ	01M9K50275B8WS52KMHBMSCBBE	t	2026-12-11 18:14:10.924609+00
store-a-ry62fa	01M9K502KPM9H19Y8X59E2CAVA	01M9K502KPM86VRFMSH4RY62FA	t	2026-12-11 18:14:11.325107+00
store-a-wmstcw	01M9K50313FM9KSJFTN33A59JK	01M9K50313EG6P0TPD4JWMSTCW	t	2026-12-11 18:14:11.755176+00
store-b-e543hz	01M9K5031D3E6KEVFV80ZX5APN	01M9K5031D335FWV2N5QE543HZ	t	2026-12-11 18:14:11.763058+00
store-a-qrxqdf	01M9K503E23GBFW3SVG2ZD50W2	01M9K503E29EBZ89Z3PMQRXQDF	t	2026-12-11 18:14:12.167987+00
store-a-h2cp92	01M9K503W6NJW6DT0PS83N821E	01M9K503W6790WH233Y0H2CP92	t	2026-12-11 18:14:12.620811+00
store-a-eghkd0	01M9K50493XVA1H87CG54Z36EB	01M9K50493264YSEC01QEGHKD0	t	2026-12-11 18:14:13.034547+00
store-a-ndqn1x	01M9K504P6Z2DGD53MJJPHXBPZ	01M9K504P6J1K0SDCEZTNDQN1X	t	2026-12-11 18:14:13.453476+00
store-a-fj6ez8	01M9K505YR5RD09JHBPW7WG5HW	01M9K505YR4CWMM7YTSPFJ6EZ8	t	2026-12-11 18:14:14.75305+00
store-a-s28jyr	01M9K506CQG1NWTB5R6S25F5KN	01M9K506CQ234T9QWBSQS28JYR	t	2026-12-11 18:14:15.196508+00
store-a-c7enp8	01M9K506RM93DZMYN5GGY4HZ3Z	01M9K506RMP998B82N1ZC7ENP8	t	2026-12-11 18:14:15.578043+00
store-a-zvj0r4	01M9K50763V3KVAC720NKWA43F	01M9K507632PD440424JZVJ0R4	t	2026-12-11 18:14:16.008935+00
store-a-xb8zpy	01M9K507JNWD9QCBJY5NR41Y47	01M9K507JNH9MWC74SVWXB8ZPY	t	2026-12-11 18:14:16.410362+00
store-a-v89r3e	01M9K507Z555VM4HDWKRZD883C	01M9K507Z52A340TSQEQV89R3E	t	2026-12-11 18:14:16.810075+00
store-a-k4s2vc	01M9K508CDJXRVWYEQW3Y0G134	01M9K508CD7E1GEDHNP7K4S2VC	t	2026-12-11 18:14:17.235046+00
store-b-d5r5y1	01M9K508DJYX2WDA5HNZF330NT	01M9K508DJYCND287Y0YD5R5Y1	t	2026-12-11 18:14:17.27041+00
store-a-ambzbe	01M9K508T1V3M8K1FS2XQ2WMZJ	01M9K508T14GHX7C5C8HAMBZBE	t	2026-12-11 18:14:17.670461+00
store-a-yvjagm	01M9K5096FBVR3NAHSAHJPDA4M	01M9K5096FR4Y17Y3S26YVJAGM	t	2026-12-11 18:14:18.069273+00
store-a-9kme50	01M9K509KFS1CMVBYKN0K8JKWG	01M9K509KFXG0D1ZHBMJ9KME50	t	2026-12-11 18:14:18.484512+00
store-a-p8bzqe	01M9K50A0C5WCRK5846KRSCBK3	01M9K50A0CXBGK0WN20MP8BZQE	t	2026-12-11 18:14:18.898018+00
store-b-zdarkr	01M9K50A0KCYEESPJEHVFB1CMB	01M9K50A0K55FFBPK1DDZDARKR	t	2026-12-11 18:14:18.903669+00
store-a-ztd2zt	01M9K50AD56AD0YMMZVV1YKBXF	01M9K50AD5CXDJBC32TVZTD2ZT	t	2026-12-11 18:14:19.306468+00
store-a-3ve0g3	01M9K50B20B6J46XEH8FFB3CX2	01M9K50B20H80AK0DNK83VE0G3	t	2026-12-11 18:14:19.973345+00
store-a-wj8jbe	01M9K50BEN6D1KN3KADSM40VMP	01M9K50BENNQSHV7K5W8WJ8JBE	t	2026-12-11 18:14:20.380523+00
store-b-nfjv45	01M9K50BEXF558M9KGYZQEN99G	01M9K50BEX4YSZAGQC39NFJV45	t	2026-12-11 18:14:20.385638+00
store-a-rxtx7e	01M9K50BVEQ2WPQXY1MDE289Y7	01M9K50BVEPCTHR0A8VRRXTX7E	t	2026-12-11 18:14:20.787621+00
store-a-ryya80	01M9K50CW3YM83GZR6SXZB1M9J	01M9K50CW3EPMGTA3YY8RYYA80	t	2026-12-11 18:14:21.834115+00
store-b-y8y4b6	01M9K50CWCZNN3CMRG8F5EJM44	01M9K50CWC56EA99TVZ3Y8Y4B6	t	2026-12-11 18:14:21.839727+00
store-a-1d5sh3	01M9K50D8H1MGQGST7WAH9KWYF	01M9K50D8HMDNHR9B8S41D5SH3	t	2026-12-11 18:14:22.231037+00
store-a-v7fqg8	01M9K50DMFMTSD6Y05VXYW39C2	01M9K50DMFFE7PE4CR3SV7FQG8	t	2026-12-11 18:14:22.613142+00
store-a-6kgxg4	01M9K50E0VCFV09J2J2CPT20H6	01M9K50E0VRS3QSPTXM16KGXG4	t	2026-12-11 18:14:23.008705+00
store-b-70nry8	01M9K50E120E2MA02C4J3Z7P7D	01M9K50E12MMZVN33HR070NRY8	t	2026-12-11 18:14:23.014233+00
store-a-3sxhfx	01M9K50ECFPXFPG319J1BVMTE1	01M9K50ECFCB50HZW4MP3SXHFX	t	2026-12-11 18:14:23.381589+00
store-fr1a-q8cdh7	01M9K50FAGT96GN5HM9Y2NEMSS	01M9K50FAG8RT4J60YD3Q8CDH7	t	2026-12-11 18:14:24.345234+00
store-fr1b-be0nsr	01M9K50FPT87CZYZ98FPZGW9SF	01M9K50FPTFJ8RTDFJ8XBE0NSR	t	2026-12-11 18:14:24.736243+00
store-fr2-mbtsy6	01M9K50G2K8QSBA63QCSSK5WW4	01M9K50G2K2WWFARRASTMBTSY6	t	2026-12-11 18:14:25.112929+00
store-fr3-f1z431	01M9K50GEXE5ZKGZZT5H9KFBR8	01M9K50GEXKH6ZRMEW8BF1Z431	t	2026-12-11 18:14:25.507645+00
store-d9-3pgkxk	01M9K50GXPHBCNXM7V0D7RS0XN	01M9K50GXPV1MRWGPJ953PGKXK	t	2026-12-11 18:14:25.980673+00
store-d9other-1paxef	01M9K50GZ30NM8VF75PJNY4FRJ	01M9K50GZ3WPCE4ZJ26X1PAXEF	t	2026-12-11 18:14:26.024825+00
store-concurrent-nmx4ra	01M9K50HTXRX3SHESZWAPRDA6Q	01M9K50HTX81G9T2QAWQNMX4RA	t	2026-12-11 18:14:26.916946+00
store-precision-kx163z	01M9K50J7DCTP5KSZZTV3AQRWY	01M9K50J7D0V0MV28FEPKX163Z	t	2026-12-11 18:14:27.315373+00
store-preview-q15s2s	01M9K50JKPRWZR19PGXTSC2DMD	01M9K50JKPD3DB40C1C3Q15S2S	t	2026-12-11 18:14:27.709273+00
store-rls-a-2enz7f	01M9K50K0Z5DRNZC81Z69DXWQF	01M9K50K0ZBRAWDA8JPK2ENZ7F	t	2026-12-11 18:14:28.135221+00
store-rls-b-rhbw4b	01M9K50K18FNZHX9A26FKVRKKT	01M9K50K18C9D21YW0WARHBW4B	t	2026-12-11 18:14:28.141762+00
store-negative-sn9p79	01M9K50KE6TFDBWKHWRDEJZCYX	01M9K50KE69ADT7TQQC7SN9P79	t	2026-12-11 18:14:28.557119+00
store-a-pmh170	01M9K62SR6D6ND8Z8STQ3QV56Z	01M9K62SR6DPCZXCNMM9PMH170	t	2026-12-11 18:33:09.135265+00
store-b-q5jr7a	01M9K62SRN6X94W25X55XFXW6E	01M9K62SRNW85CY194R0Q5JR7A	t	2026-12-11 18:33:09.148718+00
store-a-67y3s5	01M9K62T628KS3NZQWN8M5M0A1	01M9K62T6210TFXCXRAJ67Y3S5	t	2026-12-11 18:33:09.578267+00
store-a-fqp0t0	01M9K62TJ9JQQ3NPE2X9EQKSND	01M9K62TJ9C581ZN046EFQP0T0	t	2026-12-11 18:33:09.969586+00
store-a-a1v137	01M9K62TYFRJBRF7XQ6VWASPQ8	01M9K62TYFFCD3JTX71PA1V137	t	2026-12-11 18:33:10.359087+00
store-b-bqkc5p	01M9K62TYQFH7B3STW2QETXPAV	01M9K62TYQD9VKMVVVX9BQKC5P	t	2026-12-11 18:33:10.365106+00
store-a-svzt09	01M9K62VBQTTM8R88631QASKYV	01M9K62VBQ8F3QHQ9K0JSVZT09	t	2026-12-11 18:33:10.783351+00
store-a-69f4py	01M9K62VTMA3010HP1XX6ZQ4SV	01M9K62VTMQ3BGYF43VH69F4PY	t	2026-12-11 18:33:11.260994+00
store-a-6hdbdh	01M9K62W7A4CQV7D42NVF7MXB8	01M9K62W7A6R1JKZHKQK6HDBDH	t	2026-12-11 18:33:11.665736+00
store-a-p90des	01M9K62WMSQASX26K0QSH1CTRV	01M9K62WMS1146N3WM53P90DES	t	2026-12-11 18:33:12.096989+00
store-a-nx4kgd	01M9K62X26W51S3TZ63BT5FNJG	01M9K62X26B2G03R0G31NX4KGD	t	2026-12-11 18:33:12.526656+00
store-a-w0znsg	01M9K62XT56F1TDA9SSBY9WREQ	01M9K62XT5B39EC5GDX3W0ZNSG	t	2026-12-11 18:33:13.294415+00
store-a-cqbzdd	01M9K62YA9AP7EG8BE7NZXD0NS	01M9K62YA9K9844Y6CDECQBZDD	t	2026-12-11 18:33:13.808275+00
store-a-d8hq0x	01M9K62YQHA9HTSGQ0BV1Q7ZFC	01M9K62YQHTGVQ5VD8TXD8HQ0X	t	2026-12-11 18:33:14.234086+00
store-b-5ndgjw	01M9K62YQTE74KBQ3T41TBJPYZ	01M9K62YQTDQ5YHNW7FP5NDGJW	t	2026-12-11 18:33:14.241069+00
store-a-hazmet	01M9K62Z6996D0T5Z7J1GDTWFY	01M9K62Z69EF03R763EDHAZMET	t	2026-12-11 18:33:14.703657+00
store-a-ekd81h	01M9K62ZPZNF20DWM9RMHE4F4G	01M9K62ZPZ2TX48Q3JCREKD81H	t	2026-12-11 18:33:15.241134+00
store-a-n9cc5f	01M9K630717TZFF79PTWEN2EXS	01M9K6307128X0KYV6EYN9CC5F	t	2026-12-11 18:33:15.753243+00
store-a-20q26y	01M9K630P0RPQXGVPCWF5GE3CG	01M9K630P0XJ9AGK4S0W20Q26Y	t	2026-12-11 18:33:16.232325+00
store-a-abe5rd	01M9K632490SQ8FH33HWZG69WT	01M9K63249DYXNFWRS36ABE5RD	t	2026-12-11 18:33:17.715806+00
store-a-qaq4ct	01M9K632KDVXKS9CE07TYM9RNF	01M9K632KDDQ5A6K4K7SQAQ4CT	t	2026-12-11 18:33:18.195093+00
store-a-8hwjqd	01M9K632ZN3JJHGQA5E8D28CCS	01M9K632ZNJDW3RH61TT8HWJQD	t	2026-12-11 18:33:18.587294+00
store-a-xx5grr	01M9K633CQJ9MA5EYZHKDWHJF7	01M9K633CQW95VNJMHTCXX5GRR	t	2026-12-11 18:33:19.00522+00
store-a-nhy48m	01M9K633TAGN957KN986CQJYXH	01M9K633TAMY3P7D5E3KNHY48M	t	2026-12-11 18:33:19.441036+00
store-a-vy1s8j	01M9K63481J7MC18QW5BSGSHBR	01M9K63481J1Q7JCZV2XVY1S8J	t	2026-12-11 18:33:19.880018+00
store-a-b08err	01M9K634Q8V84GYT4GFT1CSTS3	01M9K634Q87H9WASEXQHB08ERR	t	2026-12-11 18:33:20.365527+00
store-b-se9554	01M9K634RGH7HF7VV16231R5R4	01M9K634RGNQD8DXB5YRSE9554	t	2026-12-11 18:33:20.406553+00
store-a-s0y4ff	01M9K63561EQPZDQYKK42KPNKR	01M9K635612C4KJMDTZRS0Y4FF	t	2026-12-11 18:33:20.839735+00
store-a-m3xkt1	01M9K635MH0ZGPEAG30R587R2B	01M9K635MHBZJQKGZQXRM3XKT1	t	2026-12-11 18:33:21.303759+00
store-a-v32k9v	01M9K6361YH43KZNWP3PF73ENR	01M9K6361YZNF7YSE8C5V32K9V	t	2026-12-11 18:33:21.732134+00
store-a-d36m4b	01M9K636F0TETBGZ1R0EK70TQQ	01M9K636F0VBNC1RATZGD36M4B	t	2026-12-11 18:33:22.150044+00
store-b-4sza7b	01M9K636F7VS88N17WF2PBP7CT	01M9K636F7CSD8AHYBX74SZA7B	t	2026-12-11 18:33:22.161568+00
store-a-sx5k1q	01M9K636W2K516PY269A9WBP9K	01M9K636W20VT6QCTW9ZSX5K1Q	t	2026-12-11 18:33:22.569015+00
store-a-fjtnan	01M9K637HJQMWAZSB8SVKPN7ZW	01M9K637HJ7DE12T3A30FJTNAN	t	2026-12-11 18:33:23.257274+00
store-a-r1vt4h	01M9K637ZRDDXS4WDDJ13RRNJD	01M9K637ZRW07PH5FPXBR1VT4H	t	2026-12-11 18:33:23.710394+00
store-b-80nm4r	01M9K637ZZPJPZ9AK7S0NTWZ8A	01M9K637ZZKHRGX0YAFV80NM4R	t	2026-12-11 18:33:23.717139+00
store-a-a6vmbc	01M9K638EAA77D6R9Y0KX39FGD	01M9K638EASJEWXJVA2QA6VMBC	t	2026-12-11 18:33:24.17694+00
store-fr1a-kvtn2y	01M9K639VPB8V8B8J0S5PDE54K	01M9K639VPHPME0ZB3GCKVTN2Y	t	2026-12-11 18:33:25.630619+00
store-fr1b-x97jp2	01M9K63A8GGDX3EK6T4EDQ9VG2	01M9K63A8GBSX6BK9AXAX97JP2	t	2026-12-11 18:33:26.039904+00
store-fr2-0aa7wz	01M9K63AN0X84T4XYDMTM61NTW	01M9K63AN076XR62N4YP0AA7WZ	t	2026-12-11 18:33:26.439081+00
store-fr2pool-n51x00	01M9K63B263KTRNG33SWKK7RS4	01M9K63B26PSX7Z047VHN51X00	t	2026-12-11 18:33:26.860016+00
store-fr3-xgypb5	01M9K63BEMFFB6YBXFKRK508GX	01M9K63BEM45Z6973S3BXGYPB5	t	2026-12-11 18:33:27.258444+00
store-d9-qsdqrn	01M9K63BW07JEM1163R5SZE5KK	01M9K63BW000H4MY5GTYQSDQRN	t	2026-12-11 18:33:27.686619+00
store-d9other-jgf9c5	01M9K63BXEQQC0MP01H6R4RX2B	01M9K63BXE1HGG5XR04BJGF9C5	t	2026-12-11 18:33:27.731475+00
store-a-y0n57v	01M9K63CVVJASJFWTKM60AN0PQ	01M9K63CVVG9VGBT8TSDY0N57V	t	2026-12-11 18:33:28.707416+00
store-b-sdr835	01M9K63CW57209AB0XMM4DJK5J	01M9K63CW5MFSSXTW291SDR835	t	2026-12-11 18:33:28.714305+00
store-a-1t4a3z	01M9K63D7TPMKFK9HHH4VWC7F0	01M9K63D7T2D8EYQE97X1T4A3Z	t	2026-12-11 18:33:29.089642+00
store-a-7ehm37	01M9K63DK3HCV0ECMK37NGV3JE	01M9K63DK3TS9V6H3TTV7EHM37	t	2026-12-11 18:33:29.449702+00
store-a-t6rv5g	01M9K63DYP1GQHGBAFJ8QT8GCN	01M9K63DYPFFBVBSX9X4T6RV5G	t	2026-12-11 18:33:29.82129+00
store-b-v4xdk0	01M9K63DYXXF4NHW1G8A2978NY	01M9K63DYXGTZ4HT3XBNV4XDK0	t	2026-12-11 18:33:29.826793+00
store-a-2prhv4	01M9K63E9J8FQEJ4DVDTNRWYZQ	01M9K63E9JEQ7A178RNW2PRHV4	t	2026-12-11 18:33:30.16886+00
store-concurrent-yf8d3n	01M9K63F6RXHES4RNR8CF1TBAJ	01M9K63F6R9APRTQ9Q4DYF8D3N	t	2026-12-11 18:33:31.103495+00
store-precision-cs3896	01M9K63FJCTEGQDB1XXYEE1MRN	01M9K63FJCPZJKWRTG95CS3896	t	2026-12-11 18:33:31.474582+00
store-preview-z3py65	01M9K63FXFPP5MQEHBT6MCYW8T	01M9K63FXFFSC9D3QVXFZ3PY65	t	2026-12-11 18:33:31.829015+00
store-rls-a-ennht4	01M9K63G9403624QNSP1BZG96J	01M9K63G94X4XP0GN04RENNHT4	t	2026-12-11 18:33:32.202369+00
store-rls-b-2gfwg6	01M9K63G9BR75CF0Q204SEFV0T	01M9K63G9BYC35HQKX3D2GFWG6	t	2026-12-11 18:33:32.208343+00
store-negative-3q8bbn	01M9K63GN7F53HJTD9107HTQQ5	01M9K63GN7VPXYYSYB5R3Q8BBN	t	2026-12-11 18:33:32.589944+00
\.


--
-- Data for Name: public_website_index; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.public_website_index (slug, website_id, tenant_id, current_release_id, is_public, updated_at) FROM stdin;
\.


--
-- Data for Name: quote; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.quote (id, tenant_id, idempotency_key, request_hash, status, product_amount_minor, buyer_platform_fee_minor, buyer_payable_total_minor, merchant_commission_minor, merchant_net_amount_minor, pricing_currency, display_currency, transaction_currency, settlement_currency, product_id, product_name_snapshot, product_desc_snapshot, product_amount_snapshot, product_currency_snapshot, expires_at, consumed_at, consumed_order_id, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: quote_access; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.quote_access (token_hash, quote_id, tenant_id, credential_expires_at, revoked_at, rotated_to_hash, history_readable_until, created_at) FROM stdin;
\.


--
-- Data for Name: quote_line; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.quote_line (id, tenant_id, quote_id, line_no, cart_item_id, product_id, product_version_id, quantity, option_snapshot_hash, unit_amount_minor, line_amount_minor, pricing_currency, region_code, created_at) FROM stdin;
\.


--
-- Data for Name: quote_order_binding; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.quote_order_binding (quote_id, tenant_id, order_id, created_at) FROM stdin;
\.


--
-- Data for Name: reconciliation_case; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.reconciliation_case (case_id, owner_scope, tenant_id, source_event_id, settlement_batch_id, expected_minor, actual_minor, currency, difference_minor, reason_code, status, owner, evidence_refs, created_at, resolved_at) FROM stdin;
\.


--
-- Data for Name: recovery_audit; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.recovery_audit (recovery_id, tenant_id, operation_id, generation, attempt_id, recovery_type, evidence_ref, decision, created_at_ms) FROM stdin;
\.


--
-- Data for Name: refund_allowed_transition; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.refund_allowed_transition (from_status, to_status, manual_only, occupies_credit) FROM stdin;
UNKNOWN	SUCCEEDED	t	t
PROCESSING	SUCCEEDED	f	t
\N	REQUESTED	f	f
UNKNOWN	PROCESSING	t	t
APPROVED	PROCESSING	f	t
UNDER_REVIEW	APPROVED	f	t
APPROVED	CANCELLED	f	f
REQUESTED	CANCELLED	f	f
REQUESTED	UNDER_REVIEW	f	f
UNKNOWN	FAILED	t	f
PROCESSING	FAILED	f	f
UNDER_REVIEW	REJECTED	f	f
REQUESTED	REJECTED	f	f
PROCESSING	UNKNOWN	f	t
\.


--
-- Data for Name: refund_audit_log; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.refund_audit_log (audit_id, refund_id, tenant_id, action, from_status, to_status, actor_type, actor_id, reason_code, evidence_sha256, idempotency_key, request_id, created_at) FROM stdin;
\.


--
-- Data for Name: refund_evidence_identity; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.refund_evidence_identity (tenant_id, idempotency_key, refund_id, provider_refund_reference, first_evidence_sha256, created_at) FROM stdin;
\.


--
-- Data for Name: refund_request; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.refund_request (refund_id, tenant_id, order_id, order_item_id, order_no, product_id, buyer_ref, amount_minor, principal_minor, currency, reason, status, generation, reserved_minor, provider_status, provider_refund_reference, provider_fund_source, ledger_status, ledger_journal_id, evidence_digest, idempotency_key, is_mock_refund, is_full_refund, cumulative_refund_minor, refund_increment_minor, entitlement_revoked, quote_snapshot_jsonb, original_journal_id, ar_outstanding_minor, entitlement_id, created_at, updated_at, authoritative_binding_id) FROM stdin;
\.


--
-- Data for Name: refund_status_transition; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.refund_status_transition (transition_id, refund_id, tenant_id, from_status, to_status, actor_type, actor_id, reason_code, evidence_sha256, idempotency_key, from_generation, to_generation, created_at) FROM stdin;
\.


--
-- Data for Name: reporting_metric_snapshot; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.reporting_metric_snapshot (snapshot_id, scope, tenant_key, metric_key, utc_bucket, currency, value_minor, source_digest, created_at) FROM stdin;
\.


--
-- Data for Name: scan_result; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.scan_result (id, tenant_id, file_id, upload_attempt, object_version_id, job_id, scan_status, engine_version, signature_version, result_detail, scanned_at) FROM stdin;
\.


--
-- Data for Name: service_order; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.service_order (id, tenant_id, order_no, service_profile_id, title, state, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: service_order_event; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.service_order_event (id, tenant_id, order_no, type, from_state, to_state, actor_ref, note, created_at) FROM stdin;
\.


--
-- Data for Name: service_profile; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.service_profile (id, tenant_id, name, description, internal_only, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: settlement_application; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.settlement_application (application_id, tenant_id, order_no, reason, idempotency_key, status, fact_mode, requested_by, created_at) FROM stdin;
\.


--
-- Data for Name: settlement_report_batch; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.settlement_report_batch (batch_id, provider, file_sha256, period_start, period_end, status, imported_at) FROM stdin;
\.


--
-- Data for Name: store; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.store (id, tenant_id, name, slug, logo_url, description, is_public, created_at, updated_at, deleted_at) FROM stdin;
01M9K63GN7F53HJTD9107HTQQ5	01M9K63GN7VPXYYSYB5R3Q8BBN	negative Store	store-negative-3q8bbn	\N	\N	t	2026-12-11 18:33:32.589944+00	2026-12-11 18:33:32.589944+00	\N
\.


--
-- Data for Name: tenant; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.tenant (id, owner_user_id, name, status, created_at, deleted_at) FROM stdin;
01M9K63GN7VPXYYSYB5R3Q8BBN	01M9K63GN70DPCPZV9ZJY13BWC	negative Tenant	active	2026-12-11 18:33:32.58673+00	\N
\.


--
-- Data for Name: usage_event; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.usage_event (id, tenant_id, event_id, metric, quantity, occurred_at, created_at) FROM stdin;
\.


--
-- Data for Name: website; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.website (id, tenant_id, store_id, name, slug, status, created_at, updated_at, deleted_at) FROM stdin;
01M9K63GNMAWFCKTN00EJYD4JG	01M9K63GN7VPXYYSYB5R3Q8BBN	01M9K63GN7F53HJTD9107HTQQ5	Neg	neg-3q8bbn	draft	2026-12-11 18:33:32.594965+00	2026-12-11 18:33:32.594965+00	\N
\.


--
-- Data for Name: website_page; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.website_page (id, tenant_id, website_id, slug, title, is_home, draft_blocks, created_at, updated_at, deleted_at) FROM stdin;
01M9K63GNPMQPQSD0QRZXGZHX3	01M9K63GN7VPXYYSYB5R3Q8BBN	01M9K63GNMAWFCKTN00EJYD4JG	home	Neg	t	[]	2026-12-11 18:33:32.594965+00	2026-12-11 18:33:32.594965+00	\N
\.


--
-- Data for Name: website_publish; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.website_publish (website_id, tenant_id, current_release_id, previous_release_id, status, last_error, published_at, updated_at) FROM stdin;
01M9K63GNMAWFCKTN00EJYD4JG	01M9K63GN7VPXYYSYB5R3Q8BBN	\N	\N	unpublished	\N	\N	2026-12-11 18:33:32.594965+00
\.


--
-- Data for Name: website_release; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.website_release (id, tenant_id, website_id, release_no, pages, theme_snapshot, note, immutable, created_at) FROM stdin;
\.


--
-- Data for Name: website_template; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.website_template (id, tenant_id, name, slug, version, schema_version, site_template, immutable_hash, created_at) FROM stdin;
\.


--
-- Data for Name: website_theme; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.website_theme (id, tenant_id, website_id, name, tokens, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: website_version; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.website_version (id, tenant_id, website_id, page_id, version_no, blocks, theme_tokens, immutable, created_at) FROM stdin;
\.


--
-- Data for Name: worker_task; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.worker_task (task_id, type, tenant_id, operation_id, external_event_id, payment_intent_id, state, generation, attempt_id, lease_owner, lease_until_ms, attempts, last_error, created_at_ms) FROM stdin;
\.


--
-- Name: account_lifecycle_audit account_lifecycle_audit_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_lifecycle_audit
    ADD CONSTRAINT account_lifecycle_audit_pkey PRIMARY KEY (id);


--
-- Name: account_lifecycle account_lifecycle_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_lifecycle
    ADD CONSTRAINT account_lifecycle_pkey PRIMARY KEY (tenant_id, user_id);


--
-- Name: account_mapping_policy account_mapping_policy_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_mapping_policy
    ADD CONSTRAINT account_mapping_policy_pkey PRIMARY KEY (policy_id);


--
-- Name: alert_outbox alert_outbox_dedupe_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.alert_outbox
    ADD CONSTRAINT alert_outbox_dedupe_uq UNIQUE (tenant_id, dedupe_key);


--
-- Name: alert_outbox alert_outbox_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.alert_outbox
    ADD CONSTRAINT alert_outbox_pkey PRIMARY KEY (alert_id);


--
-- Name: app_session app_session_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.app_session
    ADD CONSTRAINT app_session_pkey PRIMARY KEY (id);


--
-- Name: app_session app_session_token_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.app_session
    ADD CONSTRAINT app_session_token_hash_key UNIQUE (token_hash);


--
-- Name: app_user app_user_email_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.app_user
    ADD CONSTRAINT app_user_email_key UNIQUE (email);


--
-- Name: app_user app_user_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.app_user
    ADD CONSTRAINT app_user_pkey PRIMARY KEY (id);


--
-- Name: approved_currency approved_currency_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.approved_currency
    ADD CONSTRAINT approved_currency_pkey PRIMARY KEY (code);


--
-- Name: auth_security_event auth_security_event_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.auth_security_event
    ADD CONSTRAINT auth_security_event_pkey PRIMARY KEY (id);


--
-- Name: buyer_audit_log buyer_audit_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.buyer_audit_log
    ADD CONSTRAINT buyer_audit_log_pkey PRIMARY KEY (id);


--
-- Name: buyer_cart_access buyer_cart_access_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.buyer_cart_access
    ADD CONSTRAINT buyer_cart_access_pkey PRIMARY KEY (cart_id);


--
-- Name: buyer_claim_rate buyer_claim_rate_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.buyer_claim_rate
    ADD CONSTRAINT buyer_claim_rate_pkey PRIMARY KEY (scope, scope_key, bucket_start);


--
-- Name: buyer_identity_link buyer_identity_link_buyer_ref_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.buyer_identity_link
    ADD CONSTRAINT buyer_identity_link_buyer_ref_key UNIQUE (buyer_ref);


--
-- Name: buyer_identity_link buyer_identity_link_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.buyer_identity_link
    ADD CONSTRAINT buyer_identity_link_pkey PRIMARY KEY (id);


--
-- Name: buyer_session buyer_session_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.buyer_session
    ADD CONSTRAINT buyer_session_pkey PRIMARY KEY (id);


--
-- Name: buyer_session buyer_session_token_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.buyer_session
    ADD CONSTRAINT buyer_session_token_hash_key UNIQUE (token_hash);


--
-- Name: cart cart_id_store_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cart
    ADD CONSTRAINT cart_id_store_tenant_uq UNIQUE (id, store_id, tenant_id);


--
-- Name: cart cart_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cart
    ADD CONSTRAINT cart_id_tenant_uq UNIQUE (id, tenant_id);


--
-- Name: cart_item cart_item_cart_product_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cart_item
    ADD CONSTRAINT cart_item_cart_product_tenant_uq UNIQUE (cart_id, product_id, tenant_id);


--
-- Name: cart_item cart_item_cart_product_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cart_item
    ADD CONSTRAINT cart_item_cart_product_uq UNIQUE (cart_id, product_id);


--
-- Name: cart_item cart_item_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cart_item
    ADD CONSTRAINT cart_item_id_tenant_uq UNIQUE (id, tenant_id);


--
-- Name: cart_item cart_item_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cart_item
    ADD CONSTRAINT cart_item_pkey PRIMARY KEY (id);


--
-- Name: cart cart_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cart
    ADD CONSTRAINT cart_pkey PRIMARY KEY (id);


--
-- Name: checkout_attempt checkout_attempt_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.checkout_attempt
    ADD CONSTRAINT checkout_attempt_id_tenant_uq UNIQUE (id, tenant_id);


--
-- Name: checkout_attempt checkout_attempt_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.checkout_attempt
    ADD CONSTRAINT checkout_attempt_pkey PRIMARY KEY (id);


--
-- Name: checkout_attempt checkout_attempt_scope_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.checkout_attempt
    ADD CONSTRAINT checkout_attempt_scope_uq UNIQUE (tenant_id, buyer_ref, idempotency_key);


--
-- Name: claim_token claim_token_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.claim_token
    ADD CONSTRAINT claim_token_pkey PRIMARY KEY (id);


--
-- Name: claim_token claim_token_token_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.claim_token
    ADD CONSTRAINT claim_token_token_hash_key UNIQUE (token_hash);


--
-- Name: customer_order customer_order_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.customer_order
    ADD CONSTRAINT customer_order_id_tenant_uq UNIQUE (id, tenant_id);


--
-- Name: customer_order customer_order_order_no_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.customer_order
    ADD CONSTRAINT customer_order_order_no_key UNIQUE (order_no);


--
-- Name: customer_order customer_order_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.customer_order
    ADD CONSTRAINT customer_order_pkey PRIMARY KEY (id);


--
-- Name: delivery_entitlement delivery_entitlement_order_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.delivery_entitlement
    ADD CONSTRAINT delivery_entitlement_order_id_key UNIQUE (order_id);


--
-- Name: delivery_entitlement delivery_entitlement_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.delivery_entitlement
    ADD CONSTRAINT delivery_entitlement_pkey PRIMARY KEY (id);


--
-- Name: email_verification_token email_verification_token_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_verification_token
    ADD CONSTRAINT email_verification_token_pkey PRIMARY KEY (id);


--
-- Name: email_verification_token email_verification_token_token_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_verification_token
    ADD CONSTRAINT email_verification_token_token_hash_key UNIQUE (token_hash);


--
-- Name: delivery_entitlement entitlement_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.delivery_entitlement
    ADD CONSTRAINT entitlement_id_tenant_uq UNIQUE (id, tenant_id);


--
-- Name: entitlement_revoke_task entitlement_revoke_task_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.entitlement_revoke_task
    ADD CONSTRAINT entitlement_revoke_task_pkey PRIMARY KEY (task_id);


--
-- Name: event_conflict_record event_conflict_first_conflict_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.event_conflict_record
    ADD CONSTRAINT event_conflict_first_conflict_uq UNIQUE (tenant_id, provider, external_event_id, conflict_digest);


--
-- Name: event_conflict_record event_conflict_record_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.event_conflict_record
    ADD CONSTRAINT event_conflict_record_pkey PRIMARY KEY (conflict_id);


--
-- Name: fee_line fee_line_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fee_line
    ADD CONSTRAINT fee_line_id_tenant_uq UNIQUE (id, tenant_id);


--
-- Name: fee_line fee_line_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fee_line
    ADD CONSTRAINT fee_line_pkey PRIMARY KEY (id);


--
-- Name: fee_line fee_line_quote_type_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fee_line
    ADD CONSTRAINT fee_line_quote_type_uq UNIQUE (quote_id, fee_type);


--
-- Name: fee_policy_global fee_policy_global_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fee_policy_global
    ADD CONSTRAINT fee_policy_global_pkey PRIMARY KEY (id);


--
-- Name: fee_policy_global fee_policy_global_type_version_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fee_policy_global
    ADD CONSTRAINT fee_policy_global_type_version_uq UNIQUE (fee_type, version);


--
-- Name: fee_policy_region fee_policy_region_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fee_policy_region
    ADD CONSTRAINT fee_policy_region_pkey PRIMARY KEY (id);


--
-- Name: fee_policy_region fee_policy_region_scope_version_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fee_policy_region
    ADD CONSTRAINT fee_policy_region_scope_version_uq UNIQUE (region_code, fee_type, version);


--
-- Name: file_object file_object_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.file_object
    ADD CONSTRAINT file_object_id_tenant_uq UNIQUE (id, tenant_id);


--
-- Name: file_object file_object_object_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.file_object
    ADD CONSTRAINT file_object_object_key_key UNIQUE (object_key);


--
-- Name: file_object file_object_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.file_object
    ADD CONSTRAINT file_object_pkey PRIMARY KEY (id);


--
-- Name: financial_account financial_account_code_version_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.financial_account
    ADD CONSTRAINT financial_account_code_version_uq UNIQUE (code, policy_version, effective_from);


--
-- Name: financial_account financial_account_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.financial_account
    ADD CONSTRAINT financial_account_pkey PRIMARY KEY (account_id);


--
-- Name: financial_audit_log financial_audit_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.financial_audit_log
    ADD CONSTRAINT financial_audit_log_pkey PRIMARY KEY (audit_id);


--
-- Name: financial_event financial_event_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.financial_event
    ADD CONSTRAINT financial_event_pkey PRIMARY KEY (event_id);


--
-- Name: financial_event_state_transition financial_event_state_transition_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.financial_event_state_transition
    ADD CONSTRAINT financial_event_state_transition_pkey PRIMARY KEY (transition_id);


--
-- Name: financial_event_state_transition financial_event_transition_once_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.financial_event_state_transition
    ADD CONSTRAINT financial_event_transition_once_uq UNIQUE (event_id, state);


--
-- Name: financial_idempotency financial_idempotency_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.financial_idempotency
    ADD CONSTRAINT financial_idempotency_pkey PRIMARY KEY (id);


--
-- Name: financial_observation financial_observation_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.financial_observation
    ADD CONSTRAINT financial_observation_pkey PRIMARY KEY (observation_id);


--
-- Name: financial_operation financial_operation_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.financial_operation
    ADD CONSTRAINT financial_operation_pkey PRIMARY KEY (operation_id);


--
-- Name: financial_reversal_state financial_reversal_state_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.financial_reversal_state
    ADD CONSTRAINT financial_reversal_state_pkey PRIMARY KEY (original_journal_id, currency, fee_type);


--
-- Name: guest_order_trust_anchor guest_order_trust_anchor_order_no_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.guest_order_trust_anchor
    ADD CONSTRAINT guest_order_trust_anchor_order_no_uq UNIQUE (order_no);


--
-- Name: guest_order_trust_anchor guest_order_trust_anchor_order_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.guest_order_trust_anchor
    ADD CONSTRAINT guest_order_trust_anchor_order_uq UNIQUE (order_id, order_no, tenant_id);


--
-- Name: guest_order_trust_anchor guest_order_trust_anchor_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.guest_order_trust_anchor
    ADD CONSTRAINT guest_order_trust_anchor_pkey PRIMARY KEY (id);


--
-- Name: identity_access_audit identity_access_audit_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.identity_access_audit
    ADD CONSTRAINT identity_access_audit_pkey PRIMARY KEY (id);


--
-- Name: identity_access_audit identity_audit_tenant_id_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.identity_access_audit
    ADD CONSTRAINT identity_audit_tenant_id_uq UNIQUE (tenant_id, id);


--
-- Name: identity_case identity_case_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.identity_case
    ADD CONSTRAINT identity_case_pkey PRIMARY KEY (id);


--
-- Name: identity_case identity_case_tenant_id_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.identity_case
    ADD CONSTRAINT identity_case_tenant_id_uq UNIQUE (tenant_id, id);


--
-- Name: identity_decision identity_decision_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.identity_decision
    ADD CONSTRAINT identity_decision_pkey PRIMARY KEY (id);


--
-- Name: identity_decision identity_decision_tenant_id_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.identity_decision
    ADD CONSTRAINT identity_decision_tenant_id_uq UNIQUE (tenant_id, id);


--
-- Name: identity_encrypted_object identity_encrypted_object_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.identity_encrypted_object
    ADD CONSTRAINT identity_encrypted_object_pkey PRIMARY KEY (object_id);


--
-- Name: identity_entity identity_entity_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.identity_entity
    ADD CONSTRAINT identity_entity_pkey PRIMARY KEY (id);


--
-- Name: identity_entity identity_entity_tenant_id_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.identity_entity
    ADD CONSTRAINT identity_entity_tenant_id_uq UNIQUE (tenant_id, id);


--
-- Name: identity_evidence identity_evidence_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.identity_evidence
    ADD CONSTRAINT identity_evidence_pkey PRIMARY KEY (id);


--
-- Name: identity_evidence identity_evidence_tenant_id_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.identity_evidence
    ADD CONSTRAINT identity_evidence_tenant_id_uq UNIQUE (tenant_id, id);


--
-- Name: identity_review_history identity_history_tenant_id_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.identity_review_history
    ADD CONSTRAINT identity_history_tenant_id_uq UNIQUE (tenant_id, id);


--
-- Name: identity_kyb_submission identity_kyb_submission_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.identity_kyb_submission
    ADD CONSTRAINT identity_kyb_submission_pkey PRIMARY KEY (tenant_id);


--
-- Name: identity_encrypted_object identity_object_tenant_id_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.identity_encrypted_object
    ADD CONSTRAINT identity_object_tenant_id_uq UNIQUE (tenant_id, object_id);


--
-- Name: identity_person identity_person_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.identity_person
    ADD CONSTRAINT identity_person_pkey PRIMARY KEY (id);


--
-- Name: identity_person_relationship identity_person_relationship_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.identity_person_relationship
    ADD CONSTRAINT identity_person_relationship_pkey PRIMARY KEY (id);


--
-- Name: identity_person identity_person_tenant_id_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.identity_person
    ADD CONSTRAINT identity_person_tenant_id_uq UNIQUE (tenant_id, id);


--
-- Name: identity_person_relationship identity_relationship_tenant_id_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.identity_person_relationship
    ADD CONSTRAINT identity_relationship_tenant_id_uq UNIQUE (tenant_id, id);


--
-- Name: identity_review_history identity_review_history_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.identity_review_history
    ADD CONSTRAINT identity_review_history_pkey PRIMARY KEY (id);


--
-- Name: journal_line journal_line_no_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.journal_line
    ADD CONSTRAINT journal_line_no_uq UNIQUE (journal_id, line_no);


--
-- Name: journal_line journal_line_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.journal_line
    ADD CONSTRAINT journal_line_pkey PRIMARY KEY (line_id);


--
-- Name: journal journal_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.journal
    ADD CONSTRAINT journal_pkey PRIMARY KEY (journal_id);


--
-- Name: ledger_recovery_task ledger_recovery_task_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ledger_recovery_task
    ADD CONSTRAINT ledger_recovery_task_pkey PRIMARY KEY (task_id);


--
-- Name: membership membership_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.membership
    ADD CONSTRAINT membership_pkey PRIMARY KEY (tenant_id, user_id);


--
-- Name: merchant_entity_binding merchant_entity_binding_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_entity_binding
    ADD CONSTRAINT merchant_entity_binding_id_tenant_uq UNIQUE (tenant_id, id);


--
-- Name: merchant_entity_binding merchant_entity_binding_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_entity_binding
    ADD CONSTRAINT merchant_entity_binding_pkey PRIMARY KEY (id);


--
-- Name: merchant_entity_binding merchant_entity_binding_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_entity_binding
    ADD CONSTRAINT merchant_entity_binding_tenant_uq UNIQUE (tenant_id);


--
-- Name: merchant_invitation_event merchant_invitation_event_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_invitation_event
    ADD CONSTRAINT merchant_invitation_event_id_tenant_uq UNIQUE (tenant_id, id);


--
-- Name: merchant_invitation_event merchant_invitation_event_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_invitation_event
    ADD CONSTRAINT merchant_invitation_event_pkey PRIMARY KEY (id);


--
-- Name: merchant_invitation merchant_invitation_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_invitation
    ADD CONSTRAINT merchant_invitation_id_tenant_uq UNIQUE (tenant_id, id);


--
-- Name: merchant_invitation merchant_invitation_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_invitation
    ADD CONSTRAINT merchant_invitation_pkey PRIMARY KEY (id);


--
-- Name: merchant_invitation merchant_invitation_token_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_invitation
    ADD CONSTRAINT merchant_invitation_token_uq UNIQUE (token_hash);


--
-- Name: merchant_onboarding_event merchant_onboarding_event_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_onboarding_event
    ADD CONSTRAINT merchant_onboarding_event_pkey PRIMARY KEY (id);


--
-- Name: merchant_onboarding merchant_onboarding_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_onboarding
    ADD CONSTRAINT merchant_onboarding_pkey PRIMARY KEY (tenant_id);


--
-- Name: merchant_operating_config merchant_operating_config_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_operating_config
    ADD CONSTRAINT merchant_operating_config_pkey PRIMARY KEY (tenant_id);


--
-- Name: merchant_permission_audit merchant_permission_audit_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_permission_audit
    ADD CONSTRAINT merchant_permission_audit_pkey PRIMARY KEY (id);


--
-- Name: merchant_permission merchant_permission_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_permission
    ADD CONSTRAINT merchant_permission_id_tenant_uq UNIQUE (tenant_id, id);


--
-- Name: merchant_permission merchant_permission_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_permission
    ADD CONSTRAINT merchant_permission_pkey PRIMARY KEY (id);


--
-- Name: merchant_permission merchant_permission_tenant_key_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_permission
    ADD CONSTRAINT merchant_permission_tenant_key_uq UNIQUE (tenant_id, permission_key);


--
-- Name: merchant_profile merchant_profile_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_profile
    ADD CONSTRAINT merchant_profile_pkey PRIMARY KEY (tenant_id);


--
-- Name: merchant_provider_binding merchant_provider_binding_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_provider_binding
    ADD CONSTRAINT merchant_provider_binding_pkey PRIMARY KEY (binding_id);


--
-- Name: merchant_review merchant_review_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_review
    ADD CONSTRAINT merchant_review_pkey PRIMARY KEY (tenant_id);


--
-- Name: merchant_role merchant_role_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_role
    ADD CONSTRAINT merchant_role_id_tenant_uq UNIQUE (tenant_id, id);


--
-- Name: merchant_role_permission merchant_role_permission_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_role_permission
    ADD CONSTRAINT merchant_role_permission_pkey PRIMARY KEY (tenant_id, role_id, permission_id);


--
-- Name: merchant_role merchant_role_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_role
    ADD CONSTRAINT merchant_role_pkey PRIMARY KEY (id);


--
-- Name: merchant_role merchant_role_tenant_key_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_role
    ADD CONSTRAINT merchant_role_tenant_key_uq UNIQUE (tenant_id, role_key);


--
-- Name: merchant_subscription_event merchant_subscription_event_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_subscription_event
    ADD CONSTRAINT merchant_subscription_event_id_tenant_uq UNIQUE (tenant_id, id);


--
-- Name: merchant_subscription_event merchant_subscription_event_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_subscription_event
    ADD CONSTRAINT merchant_subscription_event_pkey PRIMARY KEY (id);


--
-- Name: merchant_subscription merchant_subscription_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_subscription
    ADD CONSTRAINT merchant_subscription_id_tenant_uq UNIQUE (tenant_id, id);


--
-- Name: merchant_subscription merchant_subscription_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_subscription
    ADD CONSTRAINT merchant_subscription_pkey PRIMARY KEY (id);


--
-- Name: merchant_subscription merchant_subscription_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_subscription
    ADD CONSTRAINT merchant_subscription_tenant_uq UNIQUE (tenant_id);


--
-- Name: mfa_enrollment mfa_enrollment_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mfa_enrollment
    ADD CONSTRAINT mfa_enrollment_pkey PRIMARY KEY (id);


--
-- Name: mfa_enrollment mfa_enrollment_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mfa_enrollment
    ADD CONSTRAINT mfa_enrollment_user_id_key UNIQUE (user_id);


--
-- Name: mfa_recovery_code mfa_recovery_code_code_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mfa_recovery_code
    ADD CONSTRAINT mfa_recovery_code_code_hash_key UNIQUE (code_hash);


--
-- Name: mfa_recovery_code mfa_recovery_code_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mfa_recovery_code
    ADD CONSTRAINT mfa_recovery_code_pkey PRIMARY KEY (id);


--
-- Name: mfa_recovery_request mfa_recovery_request_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mfa_recovery_request
    ADD CONSTRAINT mfa_recovery_request_pkey PRIMARY KEY (id);


--
-- Name: operation_attempt operation_attempt_operation_generation_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.operation_attempt
    ADD CONSTRAINT operation_attempt_operation_generation_uq UNIQUE (operation_id, generation);


--
-- Name: operation_attempt operation_attempt_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.operation_attempt
    ADD CONSTRAINT operation_attempt_pkey PRIMARY KEY (attempt_id);


--
-- Name: operation_control operation_control_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.operation_control
    ADD CONSTRAINT operation_control_pkey PRIMARY KEY (operation_id);


--
-- Name: ops_audit_entry ops_audit_entry_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_audit_entry
    ADD CONSTRAINT ops_audit_entry_pkey PRIMARY KEY (id);


--
-- Name: ops_dispute_evidence ops_dispute_evidence_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_dispute_evidence
    ADD CONSTRAINT ops_dispute_evidence_pkey PRIMARY KEY (id);


--
-- Name: ops_dispute ops_dispute_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_dispute
    ADD CONSTRAINT ops_dispute_pkey PRIMARY KEY (id);


--
-- Name: ops_idempotency_request ops_idempotency_request_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_idempotency_request
    ADD CONSTRAINT ops_idempotency_request_pkey PRIMARY KEY (id);


--
-- Name: ops_idempotency_request ops_idempotency_request_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_idempotency_request
    ADD CONSTRAINT ops_idempotency_request_uq UNIQUE (scope, principal_id, tenant_key, operation, idempotency_key);


--
-- Name: ops_incident_event ops_incident_event_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_incident_event
    ADD CONSTRAINT ops_incident_event_pkey PRIMARY KEY (id);


--
-- Name: ops_incident ops_incident_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_incident
    ADD CONSTRAINT ops_incident_pkey PRIMARY KEY (id);


--
-- Name: ops_notification ops_notification_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_notification
    ADD CONSTRAINT ops_notification_pkey PRIMARY KEY (id);


--
-- Name: ops_outbox_entry ops_outbox_entry_dedupe_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_outbox_entry
    ADD CONSTRAINT ops_outbox_entry_dedupe_key_key UNIQUE (dedupe_key);


--
-- Name: ops_outbox_entry ops_outbox_entry_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_outbox_entry
    ADD CONSTRAINT ops_outbox_entry_pkey PRIMARY KEY (id);


--
-- Name: ops_task_event ops_task_event_id_scope_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_task_event
    ADD CONSTRAINT ops_task_event_id_scope_uq UNIQUE (id, scope);


--
-- Name: ops_task_event ops_task_event_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_task_event
    ADD CONSTRAINT ops_task_event_pkey PRIMARY KEY (id);


--
-- Name: ops_task ops_task_id_scope_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_task
    ADD CONSTRAINT ops_task_id_scope_uq UNIQUE (id, scope);


--
-- Name: ops_task ops_task_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_task
    ADD CONSTRAINT ops_task_pkey PRIMARY KEY (id);


--
-- Name: ops_ticket ops_ticket_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_ticket
    ADD CONSTRAINT ops_ticket_pkey PRIMARY KEY (id);


--
-- Name: ops_ticket_reply ops_ticket_reply_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_ticket_reply
    ADD CONSTRAINT ops_ticket_reply_pkey PRIMARY KEY (id);


--
-- Name: order_access order_access_order_no_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_access
    ADD CONSTRAINT order_access_order_no_key UNIQUE (order_no);


--
-- Name: order_access order_access_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_access
    ADD CONSTRAINT order_access_pkey PRIMARY KEY (token_hash);


--
-- Name: order_settlement_evidence_binding order_binding_tenant_order_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_settlement_evidence_binding
    ADD CONSTRAINT order_binding_tenant_order_uq UNIQUE (tenant_id, order_id);


--
-- Name: order_fulfillment_bridge order_fulfillment_bridge_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_fulfillment_bridge
    ADD CONSTRAINT order_fulfillment_bridge_id_tenant_uq UNIQUE (id, tenant_id);


--
-- Name: order_fulfillment_bridge order_fulfillment_bridge_order_no_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_fulfillment_bridge
    ADD CONSTRAINT order_fulfillment_bridge_order_no_uq UNIQUE (order_no);


--
-- Name: order_fulfillment_bridge order_fulfillment_bridge_order_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_fulfillment_bridge
    ADD CONSTRAINT order_fulfillment_bridge_order_uq UNIQUE (order_id, order_no, tenant_id);


--
-- Name: order_fulfillment_bridge order_fulfillment_bridge_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_fulfillment_bridge
    ADD CONSTRAINT order_fulfillment_bridge_pkey PRIMARY KEY (id);


--
-- Name: order_item order_item_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_item
    ADD CONSTRAINT order_item_id_tenant_uq UNIQUE (id, tenant_id);


--
-- Name: order_item order_item_order_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_item
    ADD CONSTRAINT order_item_order_uq UNIQUE (order_id);


--
-- Name: order_item order_item_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_item
    ADD CONSTRAINT order_item_pkey PRIMARY KEY (id);


--
-- Name: order_settlement_evidence_binding order_settlement_evidence_binding_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_settlement_evidence_binding
    ADD CONSTRAINT order_settlement_evidence_binding_pkey PRIMARY KEY (binding_id);


--
-- Name: password_reset_token password_reset_token_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.password_reset_token
    ADD CONSTRAINT password_reset_token_pkey PRIMARY KEY (id);


--
-- Name: password_reset_token password_reset_token_token_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.password_reset_token
    ADD CONSTRAINT password_reset_token_token_hash_key UNIQUE (token_hash);


--
-- Name: payment_operation payment_operation_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_operation
    ADD CONSTRAINT payment_operation_pkey PRIMARY KEY (operation_id);


--
-- Name: payment_state payment_state_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_state
    ADD CONSTRAINT payment_state_pkey PRIMARY KEY (tenant_id, payment_intent_id);


--
-- Name: payment_state_transition_audit payment_state_transition_audit_event_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_state_transition_audit
    ADD CONSTRAINT payment_state_transition_audit_event_uq UNIQUE (tenant_id, external_event_id, operation_id);


--
-- Name: payment_state_transition_audit payment_state_transition_audit_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_state_transition_audit
    ADD CONSTRAINT payment_state_transition_audit_pkey PRIMARY KEY (audit_id);


--
-- Name: platform_audit_log platform_audit_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_audit_log
    ADD CONSTRAINT platform_audit_log_pkey PRIMARY KEY (id);


--
-- Name: platform_role platform_role_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_role
    ADD CONSTRAINT platform_role_pkey PRIMARY KEY (user_id);


--
-- Name: platform_session platform_session_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_session
    ADD CONSTRAINT platform_session_pkey PRIMARY KEY (id);


--
-- Name: platform_session platform_session_token_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_session
    ADD CONSTRAINT platform_session_token_hash_key UNIQUE (token_hash);


--
-- Name: product_category_policy product_category_policy_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_category_policy
    ADD CONSTRAINT product_category_policy_pkey PRIMARY KEY (category_code);


--
-- Name: product product_id_store_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product
    ADD CONSTRAINT product_id_store_tenant_uq UNIQUE (id, store_id, tenant_id);


--
-- Name: product product_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product
    ADD CONSTRAINT product_id_tenant_uq UNIQUE (id, tenant_id);


--
-- Name: product product_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product
    ADD CONSTRAINT product_pkey PRIMARY KEY (id);


--
-- Name: provider_event_inbox provider_event_inbox_l1_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.provider_event_inbox
    ADD CONSTRAINT provider_event_inbox_l1_uq UNIQUE (provider, external_event_id);


--
-- Name: provider_event_inbox provider_event_inbox_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.provider_event_inbox
    ADD CONSTRAINT provider_event_inbox_pkey PRIMARY KEY (l1_key);


--
-- Name: provider_merchant_account provider_merchant_account_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.provider_merchant_account
    ADD CONSTRAINT provider_merchant_account_pkey PRIMARY KEY (tenant_id);


--
-- Name: provider_onboarding_status provider_onboarding_status_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.provider_onboarding_status
    ADD CONSTRAINT provider_onboarding_status_pkey PRIMARY KEY (tenant_id);


--
-- Name: provider_transaction_binding provider_transaction_binding_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.provider_transaction_binding
    ADD CONSTRAINT provider_transaction_binding_pkey PRIMARY KEY (id);


--
-- Name: provider_webhook_event provider_webhook_event_dedupe_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.provider_webhook_event
    ADD CONSTRAINT provider_webhook_event_dedupe_uq UNIQUE (provider_id, provider_event_id);


--
-- Name: provider_webhook_event provider_webhook_event_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.provider_webhook_event
    ADD CONSTRAINT provider_webhook_event_pkey PRIMARY KEY (id);


--
-- Name: public_store_index public_store_index_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.public_store_index
    ADD CONSTRAINT public_store_index_pkey PRIMARY KEY (slug);


--
-- Name: public_website_index public_website_index_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.public_website_index
    ADD CONSTRAINT public_website_index_pkey PRIMARY KEY (slug);


--
-- Name: quote_order_binding qob_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quote_order_binding
    ADD CONSTRAINT qob_id_tenant_uq UNIQUE (quote_id, tenant_id);


--
-- Name: quote_order_binding qob_order_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quote_order_binding
    ADD CONSTRAINT qob_order_tenant_uq UNIQUE (order_id, tenant_id);


--
-- Name: quote_access quote_access_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quote_access
    ADD CONSTRAINT quote_access_pkey PRIMARY KEY (token_hash);


--
-- Name: quote quote_consumed_order_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quote
    ADD CONSTRAINT quote_consumed_order_uq UNIQUE (consumed_order_id);


--
-- Name: quote quote_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quote
    ADD CONSTRAINT quote_id_tenant_uq UNIQUE (id, tenant_id);


--
-- Name: quote quote_idem_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quote
    ADD CONSTRAINT quote_idem_uq UNIQUE (tenant_id, idempotency_key);


--
-- Name: quote_line quote_line_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quote_line
    ADD CONSTRAINT quote_line_id_tenant_uq UNIQUE (id, tenant_id);


--
-- Name: quote_line quote_line_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quote_line
    ADD CONSTRAINT quote_line_pkey PRIMARY KEY (id);


--
-- Name: quote_line quote_line_quote_cart_item_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quote_line
    ADD CONSTRAINT quote_line_quote_cart_item_uq UNIQUE (tenant_id, quote_id, cart_item_id);


--
-- Name: quote_line quote_line_quote_line_no_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quote_line
    ADD CONSTRAINT quote_line_quote_line_no_uq UNIQUE (tenant_id, quote_id, line_no);


--
-- Name: quote quote_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quote
    ADD CONSTRAINT quote_pkey PRIMARY KEY (id);


--
-- Name: reconciliation_case reconciliation_case_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reconciliation_case
    ADD CONSTRAINT reconciliation_case_pkey PRIMARY KEY (case_id);


--
-- Name: recovery_audit recovery_audit_evidence_ref_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recovery_audit
    ADD CONSTRAINT recovery_audit_evidence_ref_uq UNIQUE (evidence_ref);


--
-- Name: recovery_audit recovery_audit_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recovery_audit
    ADD CONSTRAINT recovery_audit_pkey PRIMARY KEY (recovery_id);


--
-- Name: refund_allowed_transition refund_allowed_transition_from_status_to_status_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refund_allowed_transition
    ADD CONSTRAINT refund_allowed_transition_from_status_to_status_key UNIQUE (from_status, to_status);


--
-- Name: refund_audit_log refund_audit_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refund_audit_log
    ADD CONSTRAINT refund_audit_log_pkey PRIMARY KEY (audit_id);


--
-- Name: refund_evidence_identity refund_evidence_identity_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refund_evidence_identity
    ADD CONSTRAINT refund_evidence_identity_pkey PRIMARY KEY (tenant_id, idempotency_key);


--
-- Name: refund_evidence_identity refund_evidence_ref_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refund_evidence_identity
    ADD CONSTRAINT refund_evidence_ref_uq UNIQUE (refund_id, provider_refund_reference);


--
-- Name: refund_request refund_request_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refund_request
    ADD CONSTRAINT refund_request_id_tenant_uq UNIQUE (refund_id, tenant_id);


--
-- Name: refund_request refund_request_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refund_request
    ADD CONSTRAINT refund_request_pkey PRIMARY KEY (refund_id);


--
-- Name: refund_request refund_request_provider_ref_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refund_request
    ADD CONSTRAINT refund_request_provider_ref_uq UNIQUE (tenant_id, provider_refund_reference);


--
-- Name: refund_request refund_request_request_idem_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refund_request
    ADD CONSTRAINT refund_request_request_idem_uq UNIQUE (tenant_id, order_item_id, idempotency_key);


--
-- Name: refund_status_transition refund_status_transition_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refund_status_transition
    ADD CONSTRAINT refund_status_transition_pkey PRIMARY KEY (transition_id);


--
-- Name: refund_status_transition refund_transition_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refund_status_transition
    ADD CONSTRAINT refund_transition_uq UNIQUE (refund_id, idempotency_key, to_status, to_generation);


--
-- Name: reporting_metric_snapshot reporting_metric_snapshot_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reporting_metric_snapshot
    ADD CONSTRAINT reporting_metric_snapshot_pkey PRIMARY KEY (snapshot_id);


--
-- Name: reporting_metric_snapshot reporting_metric_snapshot_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reporting_metric_snapshot
    ADD CONSTRAINT reporting_metric_snapshot_uq UNIQUE (scope, tenant_key, metric_key, utc_bucket, currency);


--
-- Name: entitlement_revoke_task revoke_task_refund_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.entitlement_revoke_task
    ADD CONSTRAINT revoke_task_refund_uq UNIQUE (refund_id);


--
-- Name: scan_result scan_result_file_attempt_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.scan_result
    ADD CONSTRAINT scan_result_file_attempt_uq UNIQUE (file_id, upload_attempt);


--
-- Name: scan_result scan_result_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.scan_result
    ADD CONSTRAINT scan_result_id_tenant_uq UNIQUE (id, tenant_id);


--
-- Name: scan_result scan_result_job_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.scan_result
    ADD CONSTRAINT scan_result_job_uq UNIQUE (job_id);


--
-- Name: scan_result scan_result_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.scan_result
    ADD CONSTRAINT scan_result_pkey PRIMARY KEY (id);


--
-- Name: service_order_event service_order_event_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.service_order_event
    ADD CONSTRAINT service_order_event_id_tenant_uq UNIQUE (tenant_id, id);


--
-- Name: service_order_event service_order_event_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.service_order_event
    ADD CONSTRAINT service_order_event_pkey PRIMARY KEY (id);


--
-- Name: service_order service_order_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.service_order
    ADD CONSTRAINT service_order_id_tenant_uq UNIQUE (tenant_id, id);


--
-- Name: service_order service_order_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.service_order
    ADD CONSTRAINT service_order_pkey PRIMARY KEY (id);


--
-- Name: service_order service_order_tenant_order_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.service_order
    ADD CONSTRAINT service_order_tenant_order_uq UNIQUE (tenant_id, order_no);


--
-- Name: service_profile service_profile_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.service_profile
    ADD CONSTRAINT service_profile_id_tenant_uq UNIQUE (tenant_id, id);


--
-- Name: service_profile service_profile_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.service_profile
    ADD CONSTRAINT service_profile_pkey PRIMARY KEY (id);


--
-- Name: settlement_application settlement_application_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.settlement_application
    ADD CONSTRAINT settlement_application_id_tenant_uq UNIQUE (application_id, tenant_id);


--
-- Name: settlement_application settlement_application_idem_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.settlement_application
    ADD CONSTRAINT settlement_application_idem_uq UNIQUE (tenant_id, idempotency_key);


--
-- Name: settlement_application settlement_application_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.settlement_application
    ADD CONSTRAINT settlement_application_pkey PRIMARY KEY (application_id);


--
-- Name: settlement_report_batch settlement_batch_hash_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.settlement_report_batch
    ADD CONSTRAINT settlement_batch_hash_uq UNIQUE (provider, file_sha256);


--
-- Name: settlement_report_batch settlement_report_batch_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.settlement_report_batch
    ADD CONSTRAINT settlement_report_batch_pkey PRIMARY KEY (batch_id);


--
-- Name: store store_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.store
    ADD CONSTRAINT store_id_tenant_uq UNIQUE (id, tenant_id);


--
-- Name: store store_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.store
    ADD CONSTRAINT store_pkey PRIMARY KEY (id);


--
-- Name: tenant tenant_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tenant
    ADD CONSTRAINT tenant_pkey PRIMARY KEY (id);


--
-- Name: usage_event usage_event_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.usage_event
    ADD CONSTRAINT usage_event_pkey PRIMARY KEY (id);


--
-- Name: usage_event usage_event_tenant_event_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.usage_event
    ADD CONSTRAINT usage_event_tenant_event_uq UNIQUE (tenant_id, event_id);


--
-- Name: website website_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.website
    ADD CONSTRAINT website_id_tenant_uq UNIQUE (id, tenant_id);


--
-- Name: website_page website_page_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.website_page
    ADD CONSTRAINT website_page_id_tenant_uq UNIQUE (id, tenant_id);


--
-- Name: website_page website_page_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.website_page
    ADD CONSTRAINT website_page_pkey PRIMARY KEY (id);


--
-- Name: website website_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.website
    ADD CONSTRAINT website_pkey PRIMARY KEY (id);


--
-- Name: website_publish website_publish_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.website_publish
    ADD CONSTRAINT website_publish_id_tenant_uq UNIQUE (website_id, tenant_id);


--
-- Name: website_publish website_publish_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.website_publish
    ADD CONSTRAINT website_publish_pkey PRIMARY KEY (website_id);


--
-- Name: website_release website_release_no_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.website_release
    ADD CONSTRAINT website_release_no_uq UNIQUE (website_id, release_no);


--
-- Name: website_release website_release_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.website_release
    ADD CONSTRAINT website_release_pkey PRIMARY KEY (id);


--
-- Name: website_template website_template_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.website_template
    ADD CONSTRAINT website_template_id_tenant_uq UNIQUE (id, tenant_id);


--
-- Name: website_template website_template_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.website_template
    ADD CONSTRAINT website_template_pkey PRIMARY KEY (id);


--
-- Name: website_template website_template_tenant_slug_version_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.website_template
    ADD CONSTRAINT website_template_tenant_slug_version_uq UNIQUE (tenant_id, slug, version);


--
-- Name: website_theme website_theme_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.website_theme
    ADD CONSTRAINT website_theme_pkey PRIMARY KEY (id);


--
-- Name: website_version website_version_page_no_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.website_version
    ADD CONSTRAINT website_version_page_no_uq UNIQUE (page_id, version_no);


--
-- Name: website_version website_version_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.website_version
    ADD CONSTRAINT website_version_pkey PRIMARY KEY (id);


--
-- Name: worker_task worker_task_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.worker_task
    ADD CONSTRAINT worker_task_pkey PRIMARY KEY (task_id);


--
-- Name: account_lifecycle_audit_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX account_lifecycle_audit_idx ON public.account_lifecycle_audit USING btree (tenant_id, user_id, at);


--
-- Name: account_mapping_policy_version_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX account_mapping_policy_version_uq ON public.account_mapping_policy USING btree (policy_version, event_type, source_domain, COALESCE(fee_responsibility, ''::text), debit_account_code, credit_account_code);


--
-- Name: alert_outbox_due_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX alert_outbox_due_idx ON public.alert_outbox USING btree (state, available_at_ms, lease_until_ms);


--
-- Name: app_session_refresh_uniq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX app_session_refresh_uniq ON public.app_session USING btree (refresh_token_hash) WHERE (refresh_token_hash IS NOT NULL);


--
-- Name: app_session_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX app_session_user_idx ON public.app_session USING btree (user_id);


--
-- Name: auth_security_event_type_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX auth_security_event_type_idx ON public.auth_security_event USING btree (event_type, created_at DESC);


--
-- Name: auth_security_event_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX auth_security_event_user_idx ON public.auth_security_event USING btree (user_id);


--
-- Name: buyer_identity_link_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX buyer_identity_link_user_idx ON public.buyer_identity_link USING btree (app_user_id);


--
-- Name: buyer_session_app_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX buyer_session_app_user_idx ON public.buyer_session USING btree (app_user_id);


--
-- Name: buyer_session_buyer_ref_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX buyer_session_buyer_ref_idx ON public.buyer_session USING btree (buyer_ref);


--
-- Name: cart_active_buyer_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX cart_active_buyer_uq ON public.cart USING btree (tenant_id, store_id, buyer_ref) WHERE (status = 'active'::text);


--
-- Name: cart_item_cart_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX cart_item_cart_idx ON public.cart_item USING btree (tenant_id, cart_id);


--
-- Name: cart_lookup_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX cart_lookup_idx ON public.cart USING btree (tenant_id, id);


--
-- Name: checkout_attempt_buyer_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX checkout_attempt_buyer_idx ON public.checkout_attempt USING btree (tenant_id, buyer_ref, idempotency_key);


--
-- Name: checkout_attempt_quote_success_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX checkout_attempt_quote_success_uq ON public.checkout_attempt USING btree (tenant_id, quote_id) WHERE (status = 'succeeded'::text);


--
-- Name: claim_token_buyer_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX claim_token_buyer_idx ON public.claim_token USING btree (buyer_ref);


--
-- Name: claim_token_order_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX claim_token_order_idx ON public.claim_token USING btree (order_no);


--
-- Name: customer_order_id_no_tenant_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX customer_order_id_no_tenant_uq ON public.customer_order USING btree (id, order_no, tenant_id);


--
-- Name: customer_order_tenant_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX customer_order_tenant_created_idx ON public.customer_order USING btree (tenant_id, created_at DESC);


--
-- Name: customer_order_tenant_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX customer_order_tenant_status_idx ON public.customer_order USING btree (tenant_id, status);


--
-- Name: email_verification_token_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX email_verification_token_user_idx ON public.email_verification_token USING btree (user_id);


--
-- Name: entitlement_tenant_order_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX entitlement_tenant_order_idx ON public.delivery_entitlement USING btree (tenant_id, order_id);


--
-- Name: fee_policy_global_one_enabled; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX fee_policy_global_one_enabled ON public.fee_policy_global USING btree (fee_type) WHERE (status = 'enabled'::text);


--
-- Name: fee_policy_region_one_enabled; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX fee_policy_region_one_enabled ON public.fee_policy_region USING btree (region_code, fee_type) WHERE (status = 'enabled'::text);


--
-- Name: file_object_final_key_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX file_object_final_key_uq ON public.file_object USING btree (final_object_key) WHERE (final_object_key IS NOT NULL);


--
-- Name: financial_event_scope_tenant_idem_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX financial_event_scope_tenant_idem_uq ON public.financial_event USING btree (idempotency_scope, COALESCE(tenant_id, (''::text)::bpchar), idempotency_key);


--
-- Name: financial_event_source_ref_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX financial_event_source_ref_idx ON public.financial_event USING btree (source_domain, external_reference);


--
-- Name: financial_event_transition_event_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX financial_event_transition_event_idx ON public.financial_event_state_transition USING btree (event_id, recorded_at);


--
-- Name: financial_idempotency_scope_tenant_key_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX financial_idempotency_scope_tenant_key_uq ON public.financial_idempotency USING btree (scope, COALESCE(tenant_id, (''::text)::bpchar), idempotency_key);


--
-- Name: financial_operation_scope_tenant_idem_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX financial_operation_scope_tenant_idem_uq ON public.financial_operation USING btree (owner_scope, COALESCE(tenant_id, (''::text)::bpchar), idempotency_key);


--
-- Name: guest_order_trust_anchor_buyer_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX guest_order_trust_anchor_buyer_idx ON public.guest_order_trust_anchor USING btree (buyer_ref, anchor_state, created_at DESC);


--
-- Name: guest_order_trust_anchor_order_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX guest_order_trust_anchor_order_idx ON public.guest_order_trust_anchor USING btree (tenant_id, order_no);


--
-- Name: identity_audit_tenant_actor_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX identity_audit_tenant_actor_idx ON public.identity_access_audit USING btree (tenant_id, actor_ref, created_at);


--
-- Name: identity_case_tenant_subject_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX identity_case_tenant_subject_idx ON public.identity_case USING btree (tenant_id, subject_id);


--
-- Name: identity_case_tenant_type_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX identity_case_tenant_type_idx ON public.identity_case USING btree (tenant_id, type, updated_at DESC);


--
-- Name: identity_decision_tenant_case_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX identity_decision_tenant_case_idx ON public.identity_decision USING btree (tenant_id, case_id, created_at DESC);


--
-- Name: identity_entity_tenant_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX identity_entity_tenant_idx ON public.identity_entity USING btree (tenant_id, updated_at DESC);


--
-- Name: identity_evidence_tenant_case_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX identity_evidence_tenant_case_idx ON public.identity_evidence USING btree (tenant_id, case_id, created_at DESC);


--
-- Name: identity_history_tenant_case_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX identity_history_tenant_case_idx ON public.identity_review_history USING btree (tenant_id, case_id, created_at);


--
-- Name: identity_object_tenant_case_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX identity_object_tenant_case_idx ON public.identity_encrypted_object USING btree (tenant_id, case_id, created_at DESC);


--
-- Name: identity_person_tenant_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX identity_person_tenant_idx ON public.identity_person USING btree (tenant_id, updated_at DESC);


--
-- Name: identity_relationship_tenant_entity_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX identity_relationship_tenant_entity_idx ON public.identity_person_relationship USING btree (tenant_id, entity_id);


--
-- Name: identity_relationship_tenant_person_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX identity_relationship_tenant_person_idx ON public.identity_person_relationship USING btree (tenant_id, person_id);


--
-- Name: journal_line_account_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX journal_line_account_idx ON public.journal_line USING btree (account_id, currency);


--
-- Name: journal_scope_tenant_idem_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX journal_scope_tenant_idem_uq ON public.journal USING btree (idempotency_scope, COALESCE(tenant_id, (''::text)::bpchar), idempotency_key);


--
-- Name: journal_source_event_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX journal_source_event_idx ON public.journal USING btree (source_event_id);


--
-- Name: merchant_entity_binding_entity_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX merchant_entity_binding_entity_idx ON public.merchant_entity_binding USING btree (tenant_id, entity_id);


--
-- Name: merchant_invitation_event_invitation_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX merchant_invitation_event_invitation_idx ON public.merchant_invitation_event USING btree (tenant_id, invitation_id, occurred_at);


--
-- Name: merchant_invitation_event_tenant_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX merchant_invitation_event_tenant_idx ON public.merchant_invitation_event USING btree (tenant_id, occurred_at DESC);


--
-- Name: merchant_invitation_tenant_email_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX merchant_invitation_tenant_email_idx ON public.merchant_invitation USING btree (tenant_id, email);


--
-- Name: merchant_invitation_tenant_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX merchant_invitation_tenant_status_idx ON public.merchant_invitation USING btree (tenant_id, status, created_at DESC);


--
-- Name: merchant_onboarding_event_tenant_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX merchant_onboarding_event_tenant_idx ON public.merchant_onboarding_event USING btree (tenant_id, created_at DESC);


--
-- Name: merchant_operating_config_updated_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX merchant_operating_config_updated_idx ON public.merchant_operating_config USING btree (updated_at DESC);


--
-- Name: merchant_permission_audit_actor_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX merchant_permission_audit_actor_idx ON public.merchant_permission_audit USING btree (tenant_id, actor_id, created_at DESC);


--
-- Name: merchant_permission_audit_tenant_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX merchant_permission_audit_tenant_idx ON public.merchant_permission_audit USING btree (tenant_id, created_at DESC);


--
-- Name: merchant_permission_tenant_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX merchant_permission_tenant_idx ON public.merchant_permission USING btree (tenant_id, permission_key);


--
-- Name: merchant_provider_binding_active_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX merchant_provider_binding_active_uq ON public.merchant_provider_binding USING btree (tenant_id) WHERE (status = 'ACTIVE'::text);


--
-- Name: merchant_provider_binding_entity_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX merchant_provider_binding_entity_idx ON public.merchant_provider_binding USING btree (gcos_merchant_id, provider_id, status);


--
-- Name: merchant_provider_binding_external_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX merchant_provider_binding_external_uq ON public.merchant_provider_binding USING btree (provider_id, provider_account_id);


--
-- Name: merchant_role_tenant_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX merchant_role_tenant_idx ON public.merchant_role USING btree (tenant_id, role_key);


--
-- Name: merchant_subscription_event_tenant_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX merchant_subscription_event_tenant_idx ON public.merchant_subscription_event USING btree (tenant_id, occurred_at DESC);


--
-- Name: mfa_recovery_code_enrollment_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mfa_recovery_code_enrollment_idx ON public.mfa_recovery_code USING btree (enrollment_id);


--
-- Name: mfa_recovery_request_tenant_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mfa_recovery_request_tenant_idx ON public.mfa_recovery_request USING btree (tenant_id, status, created_at DESC);


--
-- Name: mfa_recovery_request_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mfa_recovery_request_user_idx ON public.mfa_recovery_request USING btree (user_id, status, created_at DESC);


--
-- Name: ops_audit_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ops_audit_created_idx ON public.ops_audit_entry USING btree (created_at DESC);


--
-- Name: ops_dispute_buyer_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ops_dispute_buyer_idx ON public.ops_dispute USING btree (buyer_ref, created_at DESC);


--
-- Name: ops_dispute_evidence_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ops_dispute_evidence_idx ON public.ops_dispute_evidence USING btree (dispute_id, created_at);


--
-- Name: ops_dispute_tenant_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ops_dispute_tenant_idx ON public.ops_dispute USING btree (tenant_id, created_at DESC);


--
-- Name: ops_idempotency_request_result_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ops_idempotency_request_result_idx ON public.ops_idempotency_request USING btree (result_ref);


--
-- Name: ops_incident_event_incident_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ops_incident_event_incident_idx ON public.ops_incident_event USING btree (incident_id, occurred_at);


--
-- Name: ops_incident_state_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ops_incident_state_idx ON public.ops_incident USING btree (state, created_at DESC);


--
-- Name: ops_notification_owner_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ops_notification_owner_idx ON public.ops_notification USING btree (scope, principal_id, created_at DESC);


--
-- Name: ops_outbox_due_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ops_outbox_due_idx ON public.ops_outbox_entry USING btree (status, lease_until_ms, created_at);


--
-- Name: ops_outbox_scope_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ops_outbox_scope_idx ON public.ops_outbox_entry USING btree (scope, principal_id);


--
-- Name: ops_task_assignee_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ops_task_assignee_idx ON public.ops_task USING btree (assignee_ref, state) WHERE (assignee_ref IS NOT NULL);


--
-- Name: ops_task_event_task_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ops_task_event_task_idx ON public.ops_task_event USING btree (task_id, occurred_at);


--
-- Name: ops_task_event_tenant_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ops_task_event_tenant_idx ON public.ops_task_event USING btree (tenant_id, occurred_at DESC);


--
-- Name: ops_task_platform_state_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ops_task_platform_state_idx ON public.ops_task USING btree (state, created_at DESC) WHERE (scope = 'PLATFORM'::text);


--
-- Name: ops_task_tenant_state_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ops_task_tenant_state_idx ON public.ops_task USING btree (tenant_id, state, created_at DESC);


--
-- Name: ops_ticket_owner_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ops_ticket_owner_idx ON public.ops_ticket USING btree (owner_scope, owner_id, created_at DESC);


--
-- Name: ops_ticket_reply_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ops_ticket_reply_idx ON public.ops_ticket_reply USING btree (ticket_id, created_at);


--
-- Name: order_access_order_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX order_access_order_idx ON public.order_access USING btree (order_no);


--
-- Name: order_binding_tenant_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX order_binding_tenant_created_idx ON public.order_settlement_evidence_binding USING btree (tenant_id, created_at DESC);


--
-- Name: order_fulfillment_bridge_anchor_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX order_fulfillment_bridge_anchor_idx ON public.order_fulfillment_bridge USING btree (anchor_id);


--
-- Name: order_fulfillment_bridge_tenant_order_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX order_fulfillment_bridge_tenant_order_idx ON public.order_fulfillment_bridge USING btree (tenant_id, order_no);


--
-- Name: order_item_tenant_order_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX order_item_tenant_order_idx ON public.order_item USING btree (tenant_id, order_id);


--
-- Name: password_reset_token_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX password_reset_token_user_idx ON public.password_reset_token USING btree (user_id);


--
-- Name: payment_operation_event_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX payment_operation_event_idx ON public.payment_operation USING btree (tenant_id, external_event_id, updated_at_ms DESC);


--
-- Name: payment_state_transition_audit_intent_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX payment_state_transition_audit_intent_idx ON public.payment_state_transition_audit USING btree (tenant_id, payment_intent_id, recorded_at_ms DESC);


--
-- Name: platform_audit_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX platform_audit_created_idx ON public.platform_audit_log USING btree (created_at DESC);


--
-- Name: platform_role_single_active_owner_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX platform_role_single_active_owner_uq ON public.platform_role USING btree (role) WHERE ((role = 'PLATFORM_OWNER'::public.platform_role_name) AND (revoked_at IS NULL));


--
-- Name: INDEX platform_role_single_active_owner_uq; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON INDEX public.platform_role_single_active_owner_uq IS 'MVP-04.1: guarantees at most one active PLATFORM_OWNER. DB-enforced, not app-level.';


--
-- Name: platform_session_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX platform_session_user_idx ON public.platform_session USING btree (user_id);


--
-- Name: product_tenant_store_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX product_tenant_store_idx ON public.product USING btree (tenant_id, store_id, status);


--
-- Name: provider_event_inbox_tenant_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX provider_event_inbox_tenant_idx ON public.provider_event_inbox USING btree (tenant_id, payment_intent_id, created_at_ms DESC);


--
-- Name: provider_merchant_account_entity_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX provider_merchant_account_entity_idx ON public.provider_merchant_account USING btree (gcos_merchant_id, provider_id);


--
-- Name: provider_merchant_account_external_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX provider_merchant_account_external_uq ON public.provider_merchant_account USING btree (provider_id, provider_account_id);


--
-- Name: provider_transaction_binding_intent_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX provider_transaction_binding_intent_uq ON public.provider_transaction_binding USING btree (tenant_id, payment_intent_id) WHERE (payment_intent_id IS NOT NULL);


--
-- Name: provider_transaction_binding_order_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX provider_transaction_binding_order_uq ON public.provider_transaction_binding USING btree (tenant_id, order_id) WHERE (order_id IS NOT NULL);


--
-- Name: provider_webhook_event_account_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX provider_webhook_event_account_idx ON public.provider_webhook_event USING btree (provider_id, provider_account_id, received_at DESC);


--
-- Name: provider_webhook_event_tenant_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX provider_webhook_event_tenant_idx ON public.provider_webhook_event USING btree (tenant_id, received_at DESC);


--
-- Name: public_store_index_tenant_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX public_store_index_tenant_idx ON public.public_store_index USING btree (tenant_id);


--
-- Name: public_website_index_site_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX public_website_index_site_idx ON public.public_website_index USING btree (website_id);


--
-- Name: public_website_index_tenant_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX public_website_index_tenant_idx ON public.public_website_index USING btree (tenant_id);


--
-- Name: quote_access_quote_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX quote_access_quote_idx ON public.quote_access USING btree (quote_id, tenant_id);


--
-- Name: quote_line_quote_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX quote_line_quote_idx ON public.quote_line USING btree (tenant_id, quote_id, line_no);


--
-- Name: refund_audit_refund_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX refund_audit_refund_idx ON public.refund_audit_log USING btree (refund_id, created_at);


--
-- Name: refund_request_buyer_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX refund_request_buyer_created_idx ON public.refund_request USING btree (buyer_ref, created_at DESC);


--
-- Name: refund_request_tenant_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX refund_request_tenant_created_idx ON public.refund_request USING btree (tenant_id, created_at DESC);


--
-- Name: refund_request_tenant_item_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX refund_request_tenant_item_status_idx ON public.refund_request USING btree (tenant_id, order_item_id, status);


--
-- Name: refund_request_tenant_order_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX refund_request_tenant_order_idx ON public.refund_request USING btree (tenant_id, order_id);


--
-- Name: refund_request_tenant_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX refund_request_tenant_status_idx ON public.refund_request USING btree (tenant_id, status);


--
-- Name: reporting_metric_snapshot_lookup_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reporting_metric_snapshot_lookup_idx ON public.reporting_metric_snapshot USING btree (scope, tenant_key, utc_bucket DESC, metric_key);


--
-- Name: revoke_task_state_lease_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX revoke_task_state_lease_idx ON public.entitlement_revoke_task USING btree (state, lease_until);


--
-- Name: revoke_task_tenant_refund_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX revoke_task_tenant_refund_idx ON public.entitlement_revoke_task USING btree (tenant_id, refund_id);


--
-- Name: scan_result_tenant_file_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX scan_result_tenant_file_idx ON public.scan_result USING btree (tenant_id, file_id);


--
-- Name: service_order_event_tenant_order_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX service_order_event_tenant_order_idx ON public.service_order_event USING btree (tenant_id, order_no, created_at);


--
-- Name: service_order_tenant_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX service_order_tenant_idx ON public.service_order USING btree (tenant_id, updated_at DESC);


--
-- Name: service_profile_tenant_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX service_profile_tenant_idx ON public.service_profile USING btree (tenant_id, updated_at DESC);


--
-- Name: settlement_application_order_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX settlement_application_order_idx ON public.settlement_application USING btree (tenant_id, order_no);


--
-- Name: settlement_application_tenant_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX settlement_application_tenant_created_idx ON public.settlement_application USING btree (tenant_id, created_at DESC);


--
-- Name: store_slug_active_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX store_slug_active_uq ON public.store USING btree (slug) WHERE (deleted_at IS NULL);


--
-- Name: store_tenant_active_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX store_tenant_active_uq ON public.store USING btree (tenant_id) WHERE (deleted_at IS NULL);


--
-- Name: store_tenant_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX store_tenant_idx ON public.store USING btree (tenant_id);


--
-- Name: usage_event_tenant_metric_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX usage_event_tenant_metric_idx ON public.usage_event USING btree (tenant_id, metric, occurred_at DESC);


--
-- Name: website_page_home_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX website_page_home_uq ON public.website_page USING btree (website_id) WHERE (is_home AND (deleted_at IS NULL));


--
-- Name: website_page_site_slug_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX website_page_site_slug_uq ON public.website_page USING btree (website_id, slug) WHERE (deleted_at IS NULL);


--
-- Name: website_page_tenant_site_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX website_page_tenant_site_idx ON public.website_page USING btree (tenant_id, website_id);


--
-- Name: website_publish_tenant_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX website_publish_tenant_idx ON public.website_publish USING btree (tenant_id);


--
-- Name: website_release_tenant_site_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX website_release_tenant_site_idx ON public.website_release USING btree (tenant_id, website_id, release_no DESC);


--
-- Name: website_slug_active_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX website_slug_active_uq ON public.website USING btree (slug) WHERE (deleted_at IS NULL);


--
-- Name: website_template_tenant_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX website_template_tenant_idx ON public.website_template USING btree (tenant_id, created_at DESC);


--
-- Name: website_tenant_active_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX website_tenant_active_uq ON public.website USING btree (tenant_id) WHERE (deleted_at IS NULL);


--
-- Name: website_tenant_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX website_tenant_idx ON public.website USING btree (tenant_id);


--
-- Name: website_theme_tenant_site_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX website_theme_tenant_site_idx ON public.website_theme USING btree (tenant_id, website_id);


--
-- Name: website_version_tenant_site_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX website_version_tenant_site_idx ON public.website_version USING btree (tenant_id, website_id, page_id);


--
-- Name: worker_task_due_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX worker_task_due_idx ON public.worker_task USING btree (state, lease_until_ms, created_at_ms);


--
-- Name: worker_task_recover_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX worker_task_recover_uq ON public.worker_task USING btree (operation_id, type) WHERE ((type = 'RECOVER_UNKNOWN'::text) AND (state <> 'DONE'::text));


--
-- Name: auth_security_event auth_security_event_append_only; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER auth_security_event_append_only BEFORE DELETE OR UPDATE ON public.auth_security_event FOR EACH ROW EXECUTE FUNCTION public.gcos_phase1_append_only_guard();


--
-- Name: guest_order_trust_anchor guest_order_trust_anchor_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER guest_order_trust_anchor_immutable BEFORE DELETE OR UPDATE ON public.guest_order_trust_anchor FOR EACH ROW EXECUTE FUNCTION public.gcos_guest_order_trust_anchor_immutable_guard();


--
-- Name: identity_access_audit identity_audit_append_only; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER identity_audit_append_only BEFORE DELETE OR UPDATE ON public.identity_access_audit FOR EACH ROW EXECUTE FUNCTION public.gcos_identity_append_only_guard();


--
-- Name: identity_decision identity_decision_append_only; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER identity_decision_append_only BEFORE DELETE OR UPDATE ON public.identity_decision FOR EACH ROW EXECUTE FUNCTION public.gcos_identity_append_only_guard();


--
-- Name: identity_evidence identity_evidence_append_only; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER identity_evidence_append_only BEFORE DELETE OR UPDATE ON public.identity_evidence FOR EACH ROW EXECUTE FUNCTION public.gcos_identity_append_only_guard();


--
-- Name: identity_review_history identity_history_append_only; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER identity_history_append_only BEFORE DELETE OR UPDATE ON public.identity_review_history FOR EACH ROW EXECUTE FUNCTION public.gcos_identity_append_only_guard();


--
-- Name: merchant_invitation_event merchant_invitation_event_append_only; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER merchant_invitation_event_append_only BEFORE DELETE OR UPDATE ON public.merchant_invitation_event FOR EACH ROW EXECUTE FUNCTION public.gcos_phase1_append_only_guard();


--
-- Name: merchant_onboarding_event merchant_onboarding_event_append_only; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER merchant_onboarding_event_append_only BEFORE DELETE OR UPDATE ON public.merchant_onboarding_event FOR EACH ROW EXECUTE FUNCTION public.gcos_phase1_append_only_guard();


--
-- Name: merchant_permission_audit merchant_permission_audit_append_only; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER merchant_permission_audit_append_only BEFORE DELETE OR UPDATE ON public.merchant_permission_audit FOR EACH ROW EXECUTE FUNCTION public.gcos_phase1_append_only_guard();


--
-- Name: ops_task_event ops_task_event_append_only; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER ops_task_event_append_only BEFORE DELETE OR UPDATE ON public.ops_task_event FOR EACH ROW EXECUTE FUNCTION public.gcos_phase1_append_only_guard();


--
-- Name: order_settlement_evidence_binding order_binding_immutable_trg; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER order_binding_immutable_trg BEFORE DELETE OR UPDATE ON public.order_settlement_evidence_binding FOR EACH ROW EXECUTE FUNCTION public.gcos_order_binding_reject_mutation();


--
-- Name: event_conflict_record pay_ei_event_conflict_record_append_only; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER pay_ei_event_conflict_record_append_only BEFORE DELETE OR UPDATE ON public.event_conflict_record FOR EACH ROW EXECUTE FUNCTION public.gcos_pay_ei_append_only_guard();


--
-- Name: provider_event_inbox pay_ei_provider_event_inbox_append_only; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER pay_ei_provider_event_inbox_append_only BEFORE DELETE OR UPDATE ON public.provider_event_inbox FOR EACH ROW EXECUTE FUNCTION public.gcos_pay_ei_append_only_guard();


--
-- Name: recovery_audit pay_ei_recovery_audit_append_only; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER pay_ei_recovery_audit_append_only BEFORE DELETE OR UPDATE ON public.recovery_audit FOR EACH ROW EXECUTE FUNCTION public.gcos_pay_ei_append_only_guard();


--
-- Name: payment_state_transition_audit pay_ei_transition_audit_append_only; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER pay_ei_transition_audit_append_only BEFORE DELETE OR UPDATE ON public.payment_state_transition_audit FOR EACH ROW EXECUTE FUNCTION public.gcos_pay_ei_append_only_guard();


--
-- Name: provider_transaction_binding provider_transaction_binding_append_only; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER provider_transaction_binding_append_only BEFORE DELETE OR UPDATE ON public.provider_transaction_binding FOR EACH ROW EXECUTE FUNCTION public.gcos_phase1_append_only_guard();


--
-- Name: provider_webhook_event provider_webhook_event_append_only; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER provider_webhook_event_append_only BEFORE DELETE OR UPDATE ON public.provider_webhook_event FOR EACH ROW EXECUTE FUNCTION public.gcos_phase1_append_only_guard();


--
-- Name: quote_line quote_line_no_update_no_delete; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER quote_line_no_update_no_delete BEFORE DELETE OR UPDATE ON public.quote_line FOR EACH ROW EXECUTE FUNCTION public.gcos_quote_line_immutable();


--
-- Name: settlement_application settlement_application_append_only; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER settlement_application_append_only BEFORE DELETE OR UPDATE ON public.settlement_application FOR EACH ROW EXECUTE FUNCTION public.gcos_phase1_append_only_guard();


--
-- Name: account_mapping_policy trg_account_mapping_policy_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_account_mapping_policy_immutable BEFORE DELETE OR UPDATE ON public.account_mapping_policy FOR EACH ROW EXECUTE FUNCTION public.gcos_financial_immutable_guard();


--
-- Name: fee_line trg_fee_line_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_fee_line_immutable BEFORE DELETE OR UPDATE ON public.fee_line FOR EACH ROW EXECUTE FUNCTION public.gcos_website_immutable_guard();


--
-- Name: fee_policy_global trg_fee_policy_global_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_fee_policy_global_guard BEFORE DELETE OR UPDATE ON public.fee_policy_global FOR EACH ROW EXECUTE FUNCTION public.gcos_fee_policy_guard();


--
-- Name: fee_policy_region trg_fee_policy_region_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_fee_policy_region_guard BEFORE DELETE OR UPDATE ON public.fee_policy_region FOR EACH ROW EXECUTE FUNCTION public.gcos_fee_policy_guard();


--
-- Name: financial_audit_log trg_financial_audit_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_financial_audit_immutable BEFORE DELETE OR UPDATE ON public.financial_audit_log FOR EACH ROW EXECUTE FUNCTION public.gcos_financial_immutable_guard();


--
-- Name: financial_event trg_financial_event_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_financial_event_immutable BEFORE DELETE OR UPDATE ON public.financial_event FOR EACH ROW EXECUTE FUNCTION public.gcos_financial_immutable_guard();


--
-- Name: financial_event_state_transition trg_financial_event_state_transition_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_financial_event_state_transition_immutable BEFORE DELETE OR UPDATE ON public.financial_event_state_transition FOR EACH ROW EXECUTE FUNCTION public.gcos_financial_immutable_guard();


--
-- Name: financial_observation trg_financial_observation_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_financial_observation_immutable BEFORE DELETE OR UPDATE ON public.financial_observation FOR EACH ROW EXECUTE FUNCTION public.gcos_financial_immutable_guard();


--
-- Name: journal trg_journal_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_journal_immutable BEFORE DELETE OR UPDATE ON public.journal FOR EACH ROW EXECUTE FUNCTION public.gcos_financial_immutable_guard();


--
-- Name: journal_line trg_journal_line_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_journal_line_immutable BEFORE DELETE OR UPDATE ON public.journal_line FOR EACH ROW EXECUTE FUNCTION public.gcos_financial_immutable_guard();


--
-- Name: quote trg_quote_column_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_quote_column_guard BEFORE DELETE OR UPDATE ON public.quote FOR EACH ROW EXECUTE FUNCTION public.gcos_quote_column_guard();


--
-- Name: refund_audit_log trg_refund_audit_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_refund_audit_immutable BEFORE DELETE OR UPDATE ON public.refund_audit_log FOR EACH ROW EXECUTE FUNCTION public.gcos_refund_immutable_guard();


--
-- Name: refund_evidence_identity trg_refund_evidence_identity_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_refund_evidence_identity_immutable BEFORE DELETE OR UPDATE ON public.refund_evidence_identity FOR EACH ROW EXECUTE FUNCTION public.gcos_refund_immutable_guard();


--
-- Name: refund_status_transition trg_refund_transition_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_refund_transition_immutable BEFORE DELETE OR UPDATE ON public.refund_status_transition FOR EACH ROW EXECUTE FUNCTION public.gcos_refund_immutable_guard();


--
-- Name: store trg_store_public_index; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_store_public_index AFTER INSERT OR UPDATE ON public.store FOR EACH ROW EXECUTE FUNCTION public.gcos_sync_public_store_index();


--
-- Name: website trg_website_public_index; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_website_public_index AFTER INSERT OR DELETE OR UPDATE ON public.website FOR EACH ROW EXECUTE FUNCTION public.gcos_sync_public_website_index();


--
-- Name: website_publish trg_website_publish_public_index; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_website_publish_public_index AFTER INSERT OR DELETE OR UPDATE ON public.website_publish FOR EACH ROW EXECUTE FUNCTION public.gcos_sync_public_website_index();


--
-- Name: website_release trg_website_release_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_website_release_immutable BEFORE DELETE OR UPDATE ON public.website_release FOR EACH ROW EXECUTE FUNCTION public.gcos_website_immutable_guard();


--
-- Name: website_template trg_website_template_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_website_template_immutable BEFORE DELETE OR UPDATE ON public.website_template FOR EACH ROW EXECUTE FUNCTION public.gcos_website_template_immutable_guard();


--
-- Name: website_version trg_website_version_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_website_version_immutable BEFORE DELETE OR UPDATE ON public.website_version FOR EACH ROW EXECUTE FUNCTION public.gcos_website_immutable_guard();


--
-- Name: app_session app_session_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.app_session
    ADD CONSTRAINT app_session_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.app_user(id);


--
-- Name: buyer_identity_link buyer_identity_link_app_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.buyer_identity_link
    ADD CONSTRAINT buyer_identity_link_app_user_id_fkey FOREIGN KEY (app_user_id) REFERENCES public.app_user(id);


--
-- Name: buyer_session buyer_session_app_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.buyer_session
    ADD CONSTRAINT buyer_session_app_user_id_fkey FOREIGN KEY (app_user_id) REFERENCES public.app_user(id);


--
-- Name: cart_item cart_item_cart_store_tenant_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cart_item
    ADD CONSTRAINT cart_item_cart_store_tenant_fk FOREIGN KEY (cart_id, store_id, tenant_id) REFERENCES public.cart(id, store_id, tenant_id);


--
-- Name: cart_item cart_item_cart_tenant_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cart_item
    ADD CONSTRAINT cart_item_cart_tenant_fk FOREIGN KEY (cart_id, tenant_id) REFERENCES public.cart(id, tenant_id);


--
-- Name: cart_item cart_item_product_store_tenant_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cart_item
    ADD CONSTRAINT cart_item_product_store_tenant_fk FOREIGN KEY (product_id, store_id, tenant_id) REFERENCES public.product(id, store_id, tenant_id);


--
-- Name: CONSTRAINT cart_item_product_store_tenant_fk ON cart_item; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON CONSTRAINT cart_item_product_store_tenant_fk ON public.cart_item IS '0014-added DB anchor: an item product must belong to the item/cart store within its tenant.';


--
-- Name: cart_item cart_item_product_tenant_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cart_item
    ADD CONSTRAINT cart_item_product_tenant_fk FOREIGN KEY (product_id, tenant_id) REFERENCES public.product(id, tenant_id);


--
-- Name: cart_item cart_item_store_tenant_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cart_item
    ADD CONSTRAINT cart_item_store_tenant_fk FOREIGN KEY (store_id, tenant_id) REFERENCES public.store(id, tenant_id);


--
-- Name: cart_item cart_item_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cart_item
    ADD CONSTRAINT cart_item_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: cart cart_quote_tenant_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cart
    ADD CONSTRAINT cart_quote_tenant_fk FOREIGN KEY (quote_id, tenant_id) REFERENCES public.quote(id, tenant_id);


--
-- Name: cart cart_store_tenant_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cart
    ADD CONSTRAINT cart_store_tenant_fk FOREIGN KEY (store_id, tenant_id) REFERENCES public.store(id, tenant_id);


--
-- Name: cart cart_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cart
    ADD CONSTRAINT cart_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: checkout_attempt checkout_attempt_order_tenant_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.checkout_attempt
    ADD CONSTRAINT checkout_attempt_order_tenant_fk FOREIGN KEY (order_id, tenant_id) REFERENCES public.customer_order(id, tenant_id);


--
-- Name: checkout_attempt checkout_attempt_quote_tenant_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.checkout_attempt
    ADD CONSTRAINT checkout_attempt_quote_tenant_fk FOREIGN KEY (quote_id, tenant_id) REFERENCES public.quote(id, tenant_id);


--
-- Name: checkout_attempt checkout_attempt_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.checkout_attempt
    ADD CONSTRAINT checkout_attempt_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: customer_order customer_order_product_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.customer_order
    ADD CONSTRAINT customer_order_product_fk FOREIGN KEY (product_id, tenant_id) REFERENCES public.product(id, tenant_id);


--
-- Name: customer_order customer_order_store_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.customer_order
    ADD CONSTRAINT customer_order_store_fk FOREIGN KEY (store_id, tenant_id) REFERENCES public.store(id, tenant_id);


--
-- Name: customer_order customer_order_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.customer_order
    ADD CONSTRAINT customer_order_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: delivery_entitlement delivery_entitlement_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.delivery_entitlement
    ADD CONSTRAINT delivery_entitlement_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: email_verification_token email_verification_token_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_verification_token
    ADD CONSTRAINT email_verification_token_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.app_user(id);


--
-- Name: delivery_entitlement entitlement_file_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.delivery_entitlement
    ADD CONSTRAINT entitlement_file_fk FOREIGN KEY (file_id, tenant_id) REFERENCES public.file_object(id, tenant_id);


--
-- Name: delivery_entitlement entitlement_item_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.delivery_entitlement
    ADD CONSTRAINT entitlement_item_fk FOREIGN KEY (order_item_id, tenant_id) REFERENCES public.order_item(id, tenant_id);


--
-- Name: delivery_entitlement entitlement_order_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.delivery_entitlement
    ADD CONSTRAINT entitlement_order_fk FOREIGN KEY (order_id, tenant_id) REFERENCES public.customer_order(id, tenant_id);


--
-- Name: fee_line fee_line_quote_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fee_line
    ADD CONSTRAINT fee_line_quote_fk FOREIGN KEY (quote_id, tenant_id) REFERENCES public.quote(id, tenant_id);


--
-- Name: fee_line fee_line_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fee_line
    ADD CONSTRAINT fee_line_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: file_object file_object_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.file_object
    ADD CONSTRAINT file_object_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: financial_event_state_transition financial_event_state_transition_event_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.financial_event_state_transition
    ADD CONSTRAINT financial_event_state_transition_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.financial_event(event_id);


--
-- Name: financial_observation financial_observation_source_event_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.financial_observation
    ADD CONSTRAINT financial_observation_source_event_id_fkey FOREIGN KEY (source_event_id) REFERENCES public.financial_event(event_id);


--
-- Name: financial_reversal_state financial_reversal_state_original_journal_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.financial_reversal_state
    ADD CONSTRAINT financial_reversal_state_original_journal_id_fkey FOREIGN KEY (original_journal_id) REFERENCES public.journal(journal_id);


--
-- Name: guest_order_trust_anchor guest_order_trust_anchor_app_user_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.guest_order_trust_anchor
    ADD CONSTRAINT guest_order_trust_anchor_app_user_fk FOREIGN KEY (created_app_user_id) REFERENCES public.app_user(id);


--
-- Name: guest_order_trust_anchor guest_order_trust_anchor_order_triple_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.guest_order_trust_anchor
    ADD CONSTRAINT guest_order_trust_anchor_order_triple_fk FOREIGN KEY (order_id, order_no, tenant_id) REFERENCES public.customer_order(id, order_no, tenant_id) MATCH FULL ON UPDATE RESTRICT ON DELETE RESTRICT;


--
-- Name: guest_order_trust_anchor guest_order_trust_anchor_tenant_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.guest_order_trust_anchor
    ADD CONSTRAINT guest_order_trust_anchor_tenant_fk FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: identity_decision identity_decision_case_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.identity_decision
    ADD CONSTRAINT identity_decision_case_fk FOREIGN KEY (tenant_id, case_id) REFERENCES public.identity_case(tenant_id, id);


--
-- Name: identity_evidence identity_evidence_case_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.identity_evidence
    ADD CONSTRAINT identity_evidence_case_fk FOREIGN KEY (tenant_id, case_id) REFERENCES public.identity_case(tenant_id, id);


--
-- Name: identity_review_history identity_history_case_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.identity_review_history
    ADD CONSTRAINT identity_history_case_fk FOREIGN KEY (tenant_id, case_id) REFERENCES public.identity_case(tenant_id, id);


--
-- Name: identity_kyb_submission identity_kyb_case_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.identity_kyb_submission
    ADD CONSTRAINT identity_kyb_case_fk FOREIGN KEY (tenant_id, case_id) REFERENCES public.identity_case(tenant_id, id);


--
-- Name: identity_kyb_submission identity_kyb_entity_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.identity_kyb_submission
    ADD CONSTRAINT identity_kyb_entity_fk FOREIGN KEY (tenant_id, entity_id) REFERENCES public.identity_entity(tenant_id, id);


--
-- Name: identity_encrypted_object identity_object_case_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.identity_encrypted_object
    ADD CONSTRAINT identity_object_case_fk FOREIGN KEY (tenant_id, case_id) REFERENCES public.identity_case(tenant_id, id);


--
-- Name: identity_person_relationship identity_relationship_entity_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.identity_person_relationship
    ADD CONSTRAINT identity_relationship_entity_fk FOREIGN KEY (tenant_id, entity_id) REFERENCES public.identity_entity(tenant_id, id);


--
-- Name: identity_person_relationship identity_relationship_person_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.identity_person_relationship
    ADD CONSTRAINT identity_relationship_person_fk FOREIGN KEY (tenant_id, person_id) REFERENCES public.identity_person(tenant_id, id);


--
-- Name: journal_line journal_line_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.journal_line
    ADD CONSTRAINT journal_line_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.financial_account(account_id);


--
-- Name: journal_line journal_line_journal_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.journal_line
    ADD CONSTRAINT journal_line_journal_id_fkey FOREIGN KEY (journal_id) REFERENCES public.journal(journal_id);


--
-- Name: journal journal_reversal_of_journal_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.journal
    ADD CONSTRAINT journal_reversal_of_journal_id_fkey FOREIGN KEY (reversal_of_journal_id) REFERENCES public.journal(journal_id);


--
-- Name: journal journal_source_event_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.journal
    ADD CONSTRAINT journal_source_event_id_fkey FOREIGN KEY (source_event_id) REFERENCES public.financial_event(event_id);


--
-- Name: ledger_recovery_task ledger_recovery_task_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ledger_recovery_task
    ADD CONSTRAINT ledger_recovery_task_operation_id_fkey FOREIGN KEY (operation_id) REFERENCES public.financial_operation(operation_id);


--
-- Name: membership membership_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.membership
    ADD CONSTRAINT membership_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: membership membership_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.membership
    ADD CONSTRAINT membership_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.app_user(id);


--
-- Name: merchant_entity_binding merchant_entity_binding_entity_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_entity_binding
    ADD CONSTRAINT merchant_entity_binding_entity_fk FOREIGN KEY (tenant_id, entity_id) REFERENCES public.identity_entity(tenant_id, id);


--
-- Name: merchant_entity_binding merchant_entity_binding_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_entity_binding
    ADD CONSTRAINT merchant_entity_binding_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: merchant_invitation_event merchant_invitation_event_actor_ref_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_invitation_event
    ADD CONSTRAINT merchant_invitation_event_actor_ref_fkey FOREIGN KEY (actor_ref) REFERENCES public.app_user(id);


--
-- Name: merchant_invitation_event merchant_invitation_event_invitation_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_invitation_event
    ADD CONSTRAINT merchant_invitation_event_invitation_fk FOREIGN KEY (tenant_id, invitation_id) REFERENCES public.merchant_invitation(tenant_id, id);


--
-- Name: merchant_invitation_event merchant_invitation_event_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_invitation_event
    ADD CONSTRAINT merchant_invitation_event_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: merchant_invitation merchant_invitation_invitee_identity_ref_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_invitation
    ADD CONSTRAINT merchant_invitation_invitee_identity_ref_fkey FOREIGN KEY (invitee_identity_ref) REFERENCES public.app_user(id);


--
-- Name: merchant_invitation merchant_invitation_inviter_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_invitation
    ADD CONSTRAINT merchant_invitation_inviter_id_fkey FOREIGN KEY (inviter_id) REFERENCES public.app_user(id);


--
-- Name: merchant_invitation merchant_invitation_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_invitation
    ADD CONSTRAINT merchant_invitation_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: merchant_operating_config merchant_operating_config_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_operating_config
    ADD CONSTRAINT merchant_operating_config_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: merchant_operating_config merchant_operating_config_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_operating_config
    ADD CONSTRAINT merchant_operating_config_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.app_user(id);


--
-- Name: merchant_permission_audit merchant_permission_audit_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_permission_audit
    ADD CONSTRAINT merchant_permission_audit_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: merchant_permission merchant_permission_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_permission
    ADD CONSTRAINT merchant_permission_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: merchant_profile merchant_profile_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_profile
    ADD CONSTRAINT merchant_profile_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: merchant_review merchant_review_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_review
    ADD CONSTRAINT merchant_review_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: merchant_role_permission merchant_role_permission_permission_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_role_permission
    ADD CONSTRAINT merchant_role_permission_permission_fk FOREIGN KEY (tenant_id, permission_id) REFERENCES public.merchant_permission(tenant_id, id);


--
-- Name: merchant_role_permission merchant_role_permission_role_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_role_permission
    ADD CONSTRAINT merchant_role_permission_role_fk FOREIGN KEY (tenant_id, role_id) REFERENCES public.merchant_role(tenant_id, id);


--
-- Name: merchant_role_permission merchant_role_permission_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_role_permission
    ADD CONSTRAINT merchant_role_permission_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: merchant_role merchant_role_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_role
    ADD CONSTRAINT merchant_role_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: merchant_subscription_event merchant_subscription_event_sub_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_subscription_event
    ADD CONSTRAINT merchant_subscription_event_sub_fk FOREIGN KEY (tenant_id, subscription_id) REFERENCES public.merchant_subscription(tenant_id, id);


--
-- Name: merchant_subscription_event merchant_subscription_event_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_subscription_event
    ADD CONSTRAINT merchant_subscription_event_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: merchant_subscription merchant_subscription_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_subscription
    ADD CONSTRAINT merchant_subscription_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: mfa_enrollment mfa_enrollment_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mfa_enrollment
    ADD CONSTRAINT mfa_enrollment_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.app_user(id);


--
-- Name: mfa_recovery_code mfa_recovery_code_enrollment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mfa_recovery_code
    ADD CONSTRAINT mfa_recovery_code_enrollment_id_fkey FOREIGN KEY (enrollment_id) REFERENCES public.mfa_enrollment(id) ON DELETE CASCADE;


--
-- Name: mfa_recovery_request mfa_recovery_request_tenant_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mfa_recovery_request
    ADD CONSTRAINT mfa_recovery_request_tenant_fk FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: mfa_recovery_request mfa_recovery_request_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mfa_recovery_request
    ADD CONSTRAINT mfa_recovery_request_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.app_user(id);


--
-- Name: ops_dispute_evidence ops_dispute_evidence_dispute_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_dispute_evidence
    ADD CONSTRAINT ops_dispute_evidence_dispute_id_fkey FOREIGN KEY (dispute_id) REFERENCES public.ops_dispute(id);


--
-- Name: ops_incident_event ops_incident_event_incident_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_incident_event
    ADD CONSTRAINT ops_incident_event_incident_id_fkey FOREIGN KEY (incident_id) REFERENCES public.ops_incident(id);


--
-- Name: ops_task ops_task_assignee_ref_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_task
    ADD CONSTRAINT ops_task_assignee_ref_fkey FOREIGN KEY (assignee_ref) REFERENCES public.app_user(id);


--
-- Name: ops_task ops_task_created_by_ref_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_task
    ADD CONSTRAINT ops_task_created_by_ref_fkey FOREIGN KEY (created_by_ref) REFERENCES public.app_user(id);


--
-- Name: ops_task_event ops_task_event_actor_ref_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_task_event
    ADD CONSTRAINT ops_task_event_actor_ref_fkey FOREIGN KEY (actor_ref) REFERENCES public.app_user(id);


--
-- Name: ops_task_event ops_task_event_task_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_task_event
    ADD CONSTRAINT ops_task_event_task_fk FOREIGN KEY (task_id, scope) REFERENCES public.ops_task(id, scope);


--
-- Name: ops_task_event ops_task_event_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_task_event
    ADD CONSTRAINT ops_task_event_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: ops_task ops_task_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_task
    ADD CONSTRAINT ops_task_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: ops_ticket_reply ops_ticket_reply_ticket_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_ticket_reply
    ADD CONSTRAINT ops_ticket_reply_ticket_id_fkey FOREIGN KEY (ticket_id) REFERENCES public.ops_ticket(id);


--
-- Name: order_settlement_evidence_binding order_binding_checkout_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_settlement_evidence_binding
    ADD CONSTRAINT order_binding_checkout_fk FOREIGN KEY (checkout_attempt_id, tenant_id) REFERENCES public.checkout_attempt(id, tenant_id);


--
-- Name: order_settlement_evidence_binding order_binding_event_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_settlement_evidence_binding
    ADD CONSTRAINT order_binding_event_fk FOREIGN KEY (financial_event_id) REFERENCES public.financial_event(event_id);


--
-- Name: order_settlement_evidence_binding order_binding_item_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_settlement_evidence_binding
    ADD CONSTRAINT order_binding_item_fk FOREIGN KEY (order_item_id, tenant_id) REFERENCES public.order_item(id, tenant_id);


--
-- Name: order_settlement_evidence_binding order_binding_order_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_settlement_evidence_binding
    ADD CONSTRAINT order_binding_order_fk FOREIGN KEY (order_id, tenant_id) REFERENCES public.customer_order(id, tenant_id);


--
-- Name: order_settlement_evidence_binding order_binding_quote_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_settlement_evidence_binding
    ADD CONSTRAINT order_binding_quote_fk FOREIGN KEY (quote_id, tenant_id) REFERENCES public.quote(id, tenant_id);


--
-- Name: order_fulfillment_bridge order_fulfillment_bridge_anchor_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_fulfillment_bridge
    ADD CONSTRAINT order_fulfillment_bridge_anchor_fk FOREIGN KEY (anchor_id) REFERENCES public.guest_order_trust_anchor(id) ON UPDATE RESTRICT ON DELETE RESTRICT;


--
-- Name: order_fulfillment_bridge order_fulfillment_bridge_attempt_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_fulfillment_bridge
    ADD CONSTRAINT order_fulfillment_bridge_attempt_fk FOREIGN KEY (checkout_attempt_id) REFERENCES public.checkout_attempt(id) ON UPDATE RESTRICT ON DELETE RESTRICT;


--
-- Name: order_fulfillment_bridge order_fulfillment_bridge_order_triple_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_fulfillment_bridge
    ADD CONSTRAINT order_fulfillment_bridge_order_triple_fk FOREIGN KEY (order_id, order_no, tenant_id) REFERENCES public.customer_order(id, order_no, tenant_id) MATCH FULL ON UPDATE RESTRICT ON DELETE RESTRICT;


--
-- Name: order_fulfillment_bridge order_fulfillment_bridge_quote_tenant_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_fulfillment_bridge
    ADD CONSTRAINT order_fulfillment_bridge_quote_tenant_fk FOREIGN KEY (quote_id, tenant_id) REFERENCES public.quote(id, tenant_id) MATCH FULL ON UPDATE RESTRICT ON DELETE RESTRICT;


--
-- Name: order_fulfillment_bridge order_fulfillment_bridge_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_fulfillment_bridge
    ADD CONSTRAINT order_fulfillment_bridge_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: order_item order_item_file_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_item
    ADD CONSTRAINT order_item_file_fk FOREIGN KEY (digital_file_id, tenant_id) REFERENCES public.file_object(id, tenant_id);


--
-- Name: order_item order_item_order_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_item
    ADD CONSTRAINT order_item_order_fk FOREIGN KEY (order_id, tenant_id) REFERENCES public.customer_order(id, tenant_id);


--
-- Name: order_item order_item_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_item
    ADD CONSTRAINT order_item_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: password_reset_token password_reset_token_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.password_reset_token
    ADD CONSTRAINT password_reset_token_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.app_user(id);


--
-- Name: platform_role platform_role_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_role
    ADD CONSTRAINT platform_role_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.app_user(id);


--
-- Name: platform_session platform_session_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_session
    ADD CONSTRAINT platform_session_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.app_user(id);


--
-- Name: product product_cover_file_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product
    ADD CONSTRAINT product_cover_file_fk FOREIGN KEY (cover_file_id, tenant_id) REFERENCES public.file_object(id, tenant_id);


--
-- Name: product product_digital_file_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product
    ADD CONSTRAINT product_digital_file_fk FOREIGN KEY (digital_file_id, tenant_id) REFERENCES public.file_object(id, tenant_id);


--
-- Name: product product_store_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product
    ADD CONSTRAINT product_store_fk FOREIGN KEY (store_id, tenant_id) REFERENCES public.store(id, tenant_id);


--
-- Name: product product_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product
    ADD CONSTRAINT product_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: quote_order_binding qob_order_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quote_order_binding
    ADD CONSTRAINT qob_order_fk FOREIGN KEY (order_id, tenant_id) REFERENCES public.customer_order(id, tenant_id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: quote_order_binding qob_quote_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quote_order_binding
    ADD CONSTRAINT qob_quote_fk FOREIGN KEY (quote_id, tenant_id) REFERENCES public.quote(id, tenant_id);


--
-- Name: quote_access quote_access_quote_tenant_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quote_access
    ADD CONSTRAINT quote_access_quote_tenant_fk FOREIGN KEY (quote_id, tenant_id) REFERENCES public.quote(id, tenant_id);


--
-- Name: quote quote_consumed_order_tenant_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quote
    ADD CONSTRAINT quote_consumed_order_tenant_fk FOREIGN KEY (consumed_order_id, tenant_id) REFERENCES public.customer_order(id, tenant_id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: quote_line quote_line_product_tenant_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quote_line
    ADD CONSTRAINT quote_line_product_tenant_fk FOREIGN KEY (product_id, tenant_id) REFERENCES public.product(id, tenant_id);


--
-- Name: quote_line quote_line_quote_tenant_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quote_line
    ADD CONSTRAINT quote_line_quote_tenant_fk FOREIGN KEY (quote_id, tenant_id) REFERENCES public.quote(id, tenant_id);


--
-- Name: CONSTRAINT quote_line_quote_tenant_fk ON quote_line; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON CONSTRAINT quote_line_quote_tenant_fk ON public.quote_line IS 'quote_line belongs to the same tenant as its Quote; composite FK prevents cross-tenant line attach.';


--
-- Name: quote_line quote_line_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quote_line
    ADD CONSTRAINT quote_line_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: quote quote_pricing_approved_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quote
    ADD CONSTRAINT quote_pricing_approved_fk FOREIGN KEY (pricing_currency) REFERENCES public.approved_currency(code);


--
-- Name: quote quote_product_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quote
    ADD CONSTRAINT quote_product_fk FOREIGN KEY (product_id, tenant_id) REFERENCES public.product(id, tenant_id);


--
-- Name: quote quote_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quote
    ADD CONSTRAINT quote_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: reconciliation_case reconciliation_case_settlement_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reconciliation_case
    ADD CONSTRAINT reconciliation_case_settlement_batch_id_fkey FOREIGN KEY (settlement_batch_id) REFERENCES public.settlement_report_batch(batch_id);


--
-- Name: reconciliation_case reconciliation_case_source_event_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reconciliation_case
    ADD CONSTRAINT reconciliation_case_source_event_id_fkey FOREIGN KEY (source_event_id) REFERENCES public.financial_event(event_id);


--
-- Name: refund_audit_log refund_audit_refund_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refund_audit_log
    ADD CONSTRAINT refund_audit_refund_fk FOREIGN KEY (refund_id, tenant_id) REFERENCES public.refund_request(refund_id, tenant_id);


--
-- Name: refund_evidence_identity refund_evidence_identity_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refund_evidence_identity
    ADD CONSTRAINT refund_evidence_identity_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: refund_request refund_request_item_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refund_request
    ADD CONSTRAINT refund_request_item_fk FOREIGN KEY (order_item_id, tenant_id) REFERENCES public.order_item(id, tenant_id);


--
-- Name: refund_request refund_request_order_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refund_request
    ADD CONSTRAINT refund_request_order_fk FOREIGN KEY (order_id, tenant_id) REFERENCES public.customer_order(id, tenant_id);


--
-- Name: refund_request refund_request_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refund_request
    ADD CONSTRAINT refund_request_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: refund_status_transition refund_transition_refund_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refund_status_transition
    ADD CONSTRAINT refund_transition_refund_fk FOREIGN KEY (refund_id, tenant_id) REFERENCES public.refund_request(refund_id, tenant_id);


--
-- Name: entitlement_revoke_task revoke_task_refund_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.entitlement_revoke_task
    ADD CONSTRAINT revoke_task_refund_fk FOREIGN KEY (refund_id, tenant_id) REFERENCES public.refund_request(refund_id, tenant_id);


--
-- Name: scan_result scan_result_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.scan_result
    ADD CONSTRAINT scan_result_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: service_order_event service_order_event_order_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.service_order_event
    ADD CONSTRAINT service_order_event_order_fk FOREIGN KEY (tenant_id, order_no) REFERENCES public.service_order(tenant_id, order_no);


--
-- Name: service_order_event service_order_event_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.service_order_event
    ADD CONSTRAINT service_order_event_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: service_order service_order_profile_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.service_order
    ADD CONSTRAINT service_order_profile_fk FOREIGN KEY (tenant_id, service_profile_id) REFERENCES public.service_profile(tenant_id, id);


--
-- Name: service_order service_order_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.service_order
    ADD CONSTRAINT service_order_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: service_profile service_profile_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.service_profile
    ADD CONSTRAINT service_profile_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: settlement_application settlement_application_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.settlement_application
    ADD CONSTRAINT settlement_application_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: store store_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.store
    ADD CONSTRAINT store_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: tenant tenant_owner_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tenant
    ADD CONSTRAINT tenant_owner_user_id_fkey FOREIGN KEY (owner_user_id) REFERENCES public.app_user(id);


--
-- Name: usage_event usage_event_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.usage_event
    ADD CONSTRAINT usage_event_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: website_page website_page_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.website_page
    ADD CONSTRAINT website_page_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: website_page website_page_website_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.website_page
    ADD CONSTRAINT website_page_website_fk FOREIGN KEY (website_id, tenant_id) REFERENCES public.website(id, tenant_id);


--
-- Name: website_publish website_publish_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.website_publish
    ADD CONSTRAINT website_publish_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: website_publish website_publish_website_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.website_publish
    ADD CONSTRAINT website_publish_website_fk FOREIGN KEY (website_id, tenant_id) REFERENCES public.website(id, tenant_id);


--
-- Name: website_release website_release_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.website_release
    ADD CONSTRAINT website_release_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: website_release website_release_website_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.website_release
    ADD CONSTRAINT website_release_website_fk FOREIGN KEY (website_id, tenant_id) REFERENCES public.website(id, tenant_id);


--
-- Name: website website_store_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.website
    ADD CONSTRAINT website_store_fk FOREIGN KEY (store_id, tenant_id) REFERENCES public.store(id, tenant_id);


--
-- Name: website_template website_template_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.website_template
    ADD CONSTRAINT website_template_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: website website_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.website
    ADD CONSTRAINT website_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: website_theme website_theme_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.website_theme
    ADD CONSTRAINT website_theme_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: website_theme website_theme_website_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.website_theme
    ADD CONSTRAINT website_theme_website_fk FOREIGN KEY (website_id, tenant_id) REFERENCES public.website(id, tenant_id);


--
-- Name: website_version website_version_page_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.website_version
    ADD CONSTRAINT website_version_page_fk FOREIGN KEY (page_id, tenant_id) REFERENCES public.website_page(id, tenant_id);


--
-- Name: website_version website_version_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.website_version
    ADD CONSTRAINT website_version_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: website_version website_version_website_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.website_version
    ADD CONSTRAINT website_version_website_fk FOREIGN KEY (website_id, tenant_id) REFERENCES public.website(id, tenant_id);


--
-- Name: account_lifecycle; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.account_lifecycle ENABLE ROW LEVEL SECURITY;

--
-- Name: account_lifecycle_audit; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.account_lifecycle_audit ENABLE ROW LEVEL SECURITY;

--
-- Name: account_lifecycle_audit account_lifecycle_audit_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY account_lifecycle_audit_tenant_isolation ON public.account_lifecycle_audit USING (((tenant_id = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.platform_context'::text, true) = '1'::text))) WITH CHECK (((tenant_id = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.platform_context'::text, true) = '1'::text)));


--
-- Name: account_lifecycle account_lifecycle_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY account_lifecycle_tenant_isolation ON public.account_lifecycle USING (((tenant_id = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.platform_context'::text, true) = '1'::text))) WITH CHECK (((tenant_id = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.platform_context'::text, true) = '1'::text)));


--
-- Name: alert_outbox; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.alert_outbox ENABLE ROW LEVEL SECURITY;

--
-- Name: cart; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.cart ENABLE ROW LEVEL SECURITY;

--
-- Name: cart cart_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY cart_isolation ON public.cart USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: cart_item; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.cart_item ENABLE ROW LEVEL SECURITY;

--
-- Name: cart_item cart_item_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY cart_item_isolation ON public.cart_item USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: checkout_attempt; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.checkout_attempt ENABLE ROW LEVEL SECURITY;

--
-- Name: checkout_attempt checkout_attempt_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY checkout_attempt_isolation ON public.checkout_attempt USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: customer_order; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.customer_order ENABLE ROW LEVEL SECURITY;

--
-- Name: customer_order customer_order_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY customer_order_isolation ON public.customer_order USING ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26))) WITH CHECK ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26)));


--
-- Name: delivery_entitlement; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.delivery_entitlement ENABLE ROW LEVEL SECURITY;

--
-- Name: delivery_entitlement entitlement_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY entitlement_isolation ON public.delivery_entitlement USING ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26))) WITH CHECK ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26)));


--
-- Name: entitlement_revoke_task; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.entitlement_revoke_task ENABLE ROW LEVEL SECURITY;

--
-- Name: entitlement_revoke_task entitlement_revoke_task_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY entitlement_revoke_task_tenant_isolation ON public.entitlement_revoke_task USING (((tenant_id = public.gcos_tenant_id()) OR public.gcos_refund_platform_visible())) WITH CHECK (((tenant_id = public.gcos_tenant_id()) OR public.gcos_refund_platform_visible()));


--
-- Name: event_conflict_record; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.event_conflict_record ENABLE ROW LEVEL SECURITY;

--
-- Name: fee_line; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.fee_line ENABLE ROW LEVEL SECURITY;

--
-- Name: fee_line fee_line_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY fee_line_isolation ON public.fee_line USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: file_object; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.file_object ENABLE ROW LEVEL SECURITY;

--
-- Name: file_object file_object_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY file_object_isolation ON public.file_object USING ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26))) WITH CHECK ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26)));


--
-- Name: financial_audit_log; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.financial_audit_log ENABLE ROW LEVEL SECURITY;

--
-- Name: financial_audit_log financial_audit_log_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY financial_audit_log_tenant_isolation ON public.financial_audit_log USING ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND public.gcos_financial_platform_visible()))) WITH CHECK ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND public.gcos_financial_platform_visible())));


--
-- Name: financial_event; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.financial_event ENABLE ROW LEVEL SECURITY;

--
-- Name: financial_event_state_transition; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.financial_event_state_transition ENABLE ROW LEVEL SECURITY;

--
-- Name: financial_event_state_transition financial_event_state_transition_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY financial_event_state_transition_tenant_isolation ON public.financial_event_state_transition USING ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND public.gcos_financial_platform_visible()))) WITH CHECK ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND public.gcos_financial_platform_visible())));


--
-- Name: financial_event financial_event_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY financial_event_tenant_isolation ON public.financial_event USING ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND public.gcos_financial_platform_visible()))) WITH CHECK ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND public.gcos_financial_platform_visible())));


--
-- Name: financial_idempotency; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.financial_idempotency ENABLE ROW LEVEL SECURITY;

--
-- Name: financial_idempotency financial_idempotency_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY financial_idempotency_tenant_isolation ON public.financial_idempotency USING (((tenant_id = public.gcos_tenant_id()) OR ((tenant_id IS NULL) AND public.gcos_financial_platform_visible()))) WITH CHECK (((tenant_id = public.gcos_tenant_id()) OR ((tenant_id IS NULL) AND public.gcos_financial_platform_visible())));


--
-- Name: financial_observation; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.financial_observation ENABLE ROW LEVEL SECURITY;

--
-- Name: financial_observation financial_observation_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY financial_observation_tenant_isolation ON public.financial_observation USING ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND public.gcos_financial_platform_visible()))) WITH CHECK ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND public.gcos_financial_platform_visible())));


--
-- Name: financial_operation; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.financial_operation ENABLE ROW LEVEL SECURITY;

--
-- Name: financial_operation financial_operation_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY financial_operation_tenant_isolation ON public.financial_operation USING ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND public.gcos_financial_platform_visible()))) WITH CHECK ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND public.gcos_financial_platform_visible())));


--
-- Name: financial_reversal_state; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.financial_reversal_state ENABLE ROW LEVEL SECURITY;

--
-- Name: financial_reversal_state financial_reversal_state_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY financial_reversal_state_tenant_isolation ON public.financial_reversal_state USING ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND public.gcos_financial_platform_visible()))) WITH CHECK ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND public.gcos_financial_platform_visible())));


--
-- Name: identity_access_audit; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.identity_access_audit ENABLE ROW LEVEL SECURITY;

--
-- Name: identity_access_audit identity_audit_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY identity_audit_tenant_isolation ON public.identity_access_audit TO gcos_app USING (((tenant_id = public.gcos_tenant_id()) OR public.gcos_identity_platform_review_visible())) WITH CHECK (((tenant_id = public.gcos_tenant_id()) AND (NOT public.gcos_identity_platform_review_visible())));


--
-- Name: identity_case; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.identity_case ENABLE ROW LEVEL SECURITY;

--
-- Name: identity_case identity_case_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY identity_case_tenant_isolation ON public.identity_case TO gcos_app USING (((tenant_id = public.gcos_tenant_id()) OR public.gcos_identity_platform_review_visible())) WITH CHECK (((tenant_id = public.gcos_tenant_id()) AND (NOT public.gcos_identity_platform_review_visible())));


--
-- Name: identity_decision; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.identity_decision ENABLE ROW LEVEL SECURITY;

--
-- Name: identity_decision identity_decision_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY identity_decision_tenant_isolation ON public.identity_decision TO gcos_app USING (((tenant_id = public.gcos_tenant_id()) OR public.gcos_identity_platform_review_visible())) WITH CHECK (((tenant_id = public.gcos_tenant_id()) AND (NOT public.gcos_identity_platform_review_visible())));


--
-- Name: identity_encrypted_object; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.identity_encrypted_object ENABLE ROW LEVEL SECURITY;

--
-- Name: identity_entity; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.identity_entity ENABLE ROW LEVEL SECURITY;

--
-- Name: identity_entity identity_entity_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY identity_entity_tenant_isolation ON public.identity_entity TO gcos_app USING (((tenant_id = public.gcos_tenant_id()) OR public.gcos_identity_platform_review_visible())) WITH CHECK (((tenant_id = public.gcos_tenant_id()) AND (NOT public.gcos_identity_platform_review_visible())));


--
-- Name: identity_evidence; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.identity_evidence ENABLE ROW LEVEL SECURITY;

--
-- Name: identity_evidence identity_evidence_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY identity_evidence_tenant_isolation ON public.identity_evidence TO gcos_app USING (((tenant_id = public.gcos_tenant_id()) OR public.gcos_identity_platform_review_visible())) WITH CHECK (((tenant_id = public.gcos_tenant_id()) AND (NOT public.gcos_identity_platform_review_visible())));


--
-- Name: identity_review_history identity_history_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY identity_history_tenant_isolation ON public.identity_review_history TO gcos_app USING (((tenant_id = public.gcos_tenant_id()) OR public.gcos_identity_platform_review_visible())) WITH CHECK (((tenant_id = public.gcos_tenant_id()) AND (NOT public.gcos_identity_platform_review_visible())));


--
-- Name: identity_kyb_submission; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.identity_kyb_submission ENABLE ROW LEVEL SECURITY;

--
-- Name: identity_kyb_submission identity_kyb_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY identity_kyb_tenant_isolation ON public.identity_kyb_submission TO gcos_app USING (((tenant_id = public.gcos_tenant_id()) OR public.gcos_identity_platform_review_visible())) WITH CHECK (((tenant_id = public.gcos_tenant_id()) AND (NOT public.gcos_identity_platform_review_visible())));


--
-- Name: identity_encrypted_object identity_object_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY identity_object_tenant_isolation ON public.identity_encrypted_object TO gcos_app USING (((tenant_id = public.gcos_tenant_id()) OR public.gcos_identity_platform_review_visible())) WITH CHECK (((tenant_id = public.gcos_tenant_id()) AND (NOT public.gcos_identity_platform_review_visible())));


--
-- Name: identity_person; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.identity_person ENABLE ROW LEVEL SECURITY;

--
-- Name: identity_person_relationship; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.identity_person_relationship ENABLE ROW LEVEL SECURITY;

--
-- Name: identity_person identity_person_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY identity_person_tenant_isolation ON public.identity_person TO gcos_app USING (((tenant_id = public.gcos_tenant_id()) OR public.gcos_identity_platform_review_visible())) WITH CHECK (((tenant_id = public.gcos_tenant_id()) AND (NOT public.gcos_identity_platform_review_visible())));


--
-- Name: identity_person_relationship identity_relationship_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY identity_relationship_tenant_isolation ON public.identity_person_relationship TO gcos_app USING (((tenant_id = public.gcos_tenant_id()) OR public.gcos_identity_platform_review_visible())) WITH CHECK (((tenant_id = public.gcos_tenant_id()) AND (NOT public.gcos_identity_platform_review_visible())));


--
-- Name: identity_review_history; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.identity_review_history ENABLE ROW LEVEL SECURITY;

--
-- Name: journal; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.journal ENABLE ROW LEVEL SECURITY;

--
-- Name: journal_line; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.journal_line ENABLE ROW LEVEL SECURITY;

--
-- Name: journal_line journal_line_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY journal_line_tenant_isolation ON public.journal_line USING ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND public.gcos_financial_platform_visible()))) WITH CHECK ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND public.gcos_financial_platform_visible())));


--
-- Name: journal journal_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY journal_tenant_isolation ON public.journal USING ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND public.gcos_financial_platform_visible()))) WITH CHECK ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND public.gcos_financial_platform_visible())));


--
-- Name: ledger_recovery_task; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ledger_recovery_task ENABLE ROW LEVEL SECURITY;

--
-- Name: ledger_recovery_task ledger_recovery_task_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ledger_recovery_task_tenant_isolation ON public.ledger_recovery_task USING ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND public.gcos_financial_platform_visible()))) WITH CHECK ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND public.gcos_financial_platform_visible())));


--
-- Name: membership; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.membership ENABLE ROW LEVEL SECURITY;

--
-- Name: membership membership_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY membership_isolation ON public.membership USING (((tenant_id = public.gcos_tenant_id()) OR (user_id = public.gcos_user_id()))) WITH CHECK (((tenant_id = public.gcos_tenant_id()) OR (user_id = public.gcos_user_id())));


--
-- Name: merchant_entity_binding; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.merchant_entity_binding ENABLE ROW LEVEL SECURITY;

--
-- Name: merchant_entity_binding merchant_entity_binding_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY merchant_entity_binding_isolation ON public.merchant_entity_binding USING ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26))) WITH CHECK ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26)));


--
-- Name: merchant_invitation; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.merchant_invitation ENABLE ROW LEVEL SECURITY;

--
-- Name: merchant_invitation_event; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.merchant_invitation_event ENABLE ROW LEVEL SECURITY;

--
-- Name: merchant_invitation_event merchant_invitation_event_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY merchant_invitation_event_tenant_isolation ON public.merchant_invitation_event USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: merchant_invitation merchant_invitation_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY merchant_invitation_tenant_isolation ON public.merchant_invitation USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: merchant_onboarding; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.merchant_onboarding ENABLE ROW LEVEL SECURITY;

--
-- Name: merchant_onboarding_event; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.merchant_onboarding_event ENABLE ROW LEVEL SECURITY;

--
-- Name: merchant_onboarding_event merchant_onboarding_event_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY merchant_onboarding_event_isolation ON public.merchant_onboarding_event USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: merchant_onboarding merchant_onboarding_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY merchant_onboarding_isolation ON public.merchant_onboarding USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: merchant_operating_config; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.merchant_operating_config ENABLE ROW LEVEL SECURITY;

--
-- Name: merchant_operating_config merchant_operating_config_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY merchant_operating_config_tenant_isolation ON public.merchant_operating_config USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: merchant_permission; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.merchant_permission ENABLE ROW LEVEL SECURITY;

--
-- Name: merchant_permission_audit; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.merchant_permission_audit ENABLE ROW LEVEL SECURITY;

--
-- Name: merchant_permission_audit merchant_permission_audit_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY merchant_permission_audit_tenant_isolation ON public.merchant_permission_audit USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: merchant_permission merchant_permission_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY merchant_permission_tenant_isolation ON public.merchant_permission USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: merchant_profile; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.merchant_profile ENABLE ROW LEVEL SECURITY;

--
-- Name: merchant_provider_binding; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.merchant_provider_binding ENABLE ROW LEVEL SECURITY;

--
-- Name: merchant_provider_binding merchant_provider_binding_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY merchant_provider_binding_isolation ON public.merchant_provider_binding USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: merchant_review; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.merchant_review ENABLE ROW LEVEL SECURITY;

--
-- Name: merchant_review merchant_review_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY merchant_review_tenant_isolation ON public.merchant_review USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: merchant_role; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.merchant_role ENABLE ROW LEVEL SECURITY;

--
-- Name: merchant_role_permission; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.merchant_role_permission ENABLE ROW LEVEL SECURITY;

--
-- Name: merchant_role_permission merchant_role_permission_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY merchant_role_permission_tenant_isolation ON public.merchant_role_permission USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: merchant_role merchant_role_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY merchant_role_tenant_isolation ON public.merchant_role USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: merchant_subscription; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.merchant_subscription ENABLE ROW LEVEL SECURITY;

--
-- Name: merchant_subscription_event; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.merchant_subscription_event ENABLE ROW LEVEL SECURITY;

--
-- Name: merchant_subscription_event merchant_subscription_event_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY merchant_subscription_event_isolation ON public.merchant_subscription_event USING ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26))) WITH CHECK ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26)));


--
-- Name: merchant_subscription merchant_subscription_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY merchant_subscription_isolation ON public.merchant_subscription USING ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26))) WITH CHECK ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26)));


--
-- Name: mfa_recovery_request; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.mfa_recovery_request ENABLE ROW LEVEL SECURITY;

--
-- Name: mfa_recovery_request mfa_recovery_request_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY mfa_recovery_request_tenant_isolation ON public.mfa_recovery_request USING (((tenant_id = public.gcos_tenant_id()) OR (current_setting('app.platform_context'::text, true) = '1'::text))) WITH CHECK (((tenant_id = public.gcos_tenant_id()) OR (current_setting('app.platform_context'::text, true) = '1'::text)));


--
-- Name: operation_attempt; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.operation_attempt ENABLE ROW LEVEL SECURITY;

--
-- Name: operation_control; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.operation_control ENABLE ROW LEVEL SECURITY;

--
-- Name: ops_task; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ops_task ENABLE ROW LEVEL SECURITY;

--
-- Name: ops_task_event; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ops_task_event ENABLE ROW LEVEL SECURITY;

--
-- Name: ops_task_event ops_task_event_scope_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ops_task_event_scope_isolation ON public.ops_task_event USING ((((scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((scope = 'PLATFORM'::text) AND (current_setting('app.platform_ops_scope'::text, true) = '1'::text) AND (NULLIF(current_setting('app.platform_actor_id'::text, true), ''::text) IS NOT NULL)))) WITH CHECK ((((scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((scope = 'PLATFORM'::text) AND (current_setting('app.platform_ops_scope'::text, true) = '1'::text) AND (NULLIF(current_setting('app.platform_actor_id'::text, true), ''::text) IS NOT NULL))));


--
-- Name: ops_task ops_task_scope_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ops_task_scope_isolation ON public.ops_task USING ((((scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((scope = 'PLATFORM'::text) AND (current_setting('app.platform_ops_scope'::text, true) = '1'::text) AND (NULLIF(current_setting('app.platform_actor_id'::text, true), ''::text) IS NOT NULL)))) WITH CHECK ((((scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((scope = 'PLATFORM'::text) AND (current_setting('app.platform_ops_scope'::text, true) = '1'::text) AND (NULLIF(current_setting('app.platform_actor_id'::text, true), ''::text) IS NOT NULL))));


--
-- Name: order_settlement_evidence_binding order_binding_owner_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY order_binding_owner_all ON public.order_settlement_evidence_binding TO gcos_order_binding_owner USING (true) WITH CHECK (true);


--
-- Name: order_settlement_evidence_binding order_binding_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY order_binding_tenant_isolation ON public.order_settlement_evidence_binding USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: order_fulfillment_bridge; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.order_fulfillment_bridge ENABLE ROW LEVEL SECURITY;

--
-- Name: order_fulfillment_bridge order_fulfillment_bridge_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY order_fulfillment_bridge_isolation ON public.order_fulfillment_bridge USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: order_item; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.order_item ENABLE ROW LEVEL SECURITY;

--
-- Name: order_item order_item_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY order_item_isolation ON public.order_item USING ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26))) WITH CHECK ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26)));


--
-- Name: order_settlement_evidence_binding; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.order_settlement_evidence_binding ENABLE ROW LEVEL SECURITY;

--
-- Name: alert_outbox pay_ei_alert_outbox_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pay_ei_alert_outbox_isolation ON public.alert_outbox USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: event_conflict_record pay_ei_event_conflict_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pay_ei_event_conflict_isolation ON public.event_conflict_record USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: operation_attempt pay_ei_operation_attempt_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pay_ei_operation_attempt_isolation ON public.operation_attempt USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: operation_control pay_ei_operation_control_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pay_ei_operation_control_isolation ON public.operation_control USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: payment_operation pay_ei_payment_operation_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pay_ei_payment_operation_isolation ON public.payment_operation USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: payment_state pay_ei_payment_state_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pay_ei_payment_state_isolation ON public.payment_state USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: provider_event_inbox pay_ei_provider_event_inbox_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pay_ei_provider_event_inbox_isolation ON public.provider_event_inbox USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: recovery_audit pay_ei_recovery_audit_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pay_ei_recovery_audit_isolation ON public.recovery_audit USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: payment_state_transition_audit pay_ei_transition_audit_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pay_ei_transition_audit_isolation ON public.payment_state_transition_audit USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: worker_task pay_ei_worker_task_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pay_ei_worker_task_isolation ON public.worker_task USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: payment_operation; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.payment_operation ENABLE ROW LEVEL SECURITY;

--
-- Name: payment_state; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.payment_state ENABLE ROW LEVEL SECURITY;

--
-- Name: payment_state_transition_audit; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.payment_state_transition_audit ENABLE ROW LEVEL SECURITY;

--
-- Name: product; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.product ENABLE ROW LEVEL SECURITY;

--
-- Name: product product_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY product_isolation ON public.product USING ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26))) WITH CHECK ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26)));


--
-- Name: merchant_profile profile_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY profile_isolation ON public.merchant_profile USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: provider_event_inbox; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.provider_event_inbox ENABLE ROW LEVEL SECURITY;

--
-- Name: provider_merchant_account; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.provider_merchant_account ENABLE ROW LEVEL SECURITY;

--
-- Name: provider_merchant_account provider_merchant_account_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY provider_merchant_account_isolation ON public.provider_merchant_account USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: provider_onboarding_status; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.provider_onboarding_status ENABLE ROW LEVEL SECURITY;

--
-- Name: provider_onboarding_status provider_onboarding_status_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY provider_onboarding_status_isolation ON public.provider_onboarding_status USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: provider_transaction_binding; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.provider_transaction_binding ENABLE ROW LEVEL SECURITY;

--
-- Name: provider_transaction_binding provider_transaction_binding_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY provider_transaction_binding_isolation ON public.provider_transaction_binding USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: provider_webhook_event; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.provider_webhook_event ENABLE ROW LEVEL SECURITY;

--
-- Name: provider_webhook_event provider_webhook_event_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY provider_webhook_event_isolation ON public.provider_webhook_event USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: quote; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.quote ENABLE ROW LEVEL SECURITY;

--
-- Name: quote quote_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY quote_isolation ON public.quote USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: quote_line; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.quote_line ENABLE ROW LEVEL SECURITY;

--
-- Name: quote_line quote_line_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY quote_line_isolation ON public.quote_line USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: quote_order_binding; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.quote_order_binding ENABLE ROW LEVEL SECURITY;

--
-- Name: quote_order_binding quote_order_binding_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY quote_order_binding_isolation ON public.quote_order_binding USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: reconciliation_case; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.reconciliation_case ENABLE ROW LEVEL SECURITY;

--
-- Name: reconciliation_case reconciliation_case_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY reconciliation_case_tenant_isolation ON public.reconciliation_case USING ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND public.gcos_financial_platform_visible()))) WITH CHECK ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND public.gcos_financial_platform_visible())));


--
-- Name: recovery_audit; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.recovery_audit ENABLE ROW LEVEL SECURITY;

--
-- Name: refund_allowed_transition; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.refund_allowed_transition ENABLE ROW LEVEL SECURITY;

--
-- Name: refund_allowed_transition refund_allowed_transition_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY refund_allowed_transition_read ON public.refund_allowed_transition USING (((public.gcos_tenant_id() IS NOT NULL) OR public.gcos_refund_platform_visible())) WITH CHECK (public.gcos_refund_platform_visible());


--
-- Name: refund_audit_log; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.refund_audit_log ENABLE ROW LEVEL SECURITY;

--
-- Name: refund_audit_log refund_audit_log_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY refund_audit_log_tenant_isolation ON public.refund_audit_log USING (((tenant_id = public.gcos_tenant_id()) OR public.gcos_refund_platform_visible())) WITH CHECK (((tenant_id = public.gcos_tenant_id()) OR public.gcos_refund_platform_visible()));


--
-- Name: refund_evidence_identity; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.refund_evidence_identity ENABLE ROW LEVEL SECURITY;

--
-- Name: refund_evidence_identity refund_evidence_identity_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY refund_evidence_identity_tenant_isolation ON public.refund_evidence_identity USING (((tenant_id = public.gcos_tenant_id()) OR public.gcos_refund_platform_visible())) WITH CHECK (((tenant_id = public.gcos_tenant_id()) OR public.gcos_refund_platform_visible()));


--
-- Name: refund_request; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.refund_request ENABLE ROW LEVEL SECURITY;

--
-- Name: refund_request refund_request_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY refund_request_tenant_isolation ON public.refund_request USING (((tenant_id = public.gcos_tenant_id()) OR public.gcos_refund_platform_visible())) WITH CHECK (((tenant_id = public.gcos_tenant_id()) OR public.gcos_refund_platform_visible()));


--
-- Name: refund_status_transition; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.refund_status_transition ENABLE ROW LEVEL SECURITY;

--
-- Name: refund_status_transition refund_status_transition_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY refund_status_transition_tenant_isolation ON public.refund_status_transition USING (((tenant_id = public.gcos_tenant_id()) OR public.gcos_refund_platform_visible())) WITH CHECK (((tenant_id = public.gcos_tenant_id()) OR public.gcos_refund_platform_visible()));


--
-- Name: reporting_metric_snapshot; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.reporting_metric_snapshot ENABLE ROW LEVEL SECURITY;

--
-- Name: reporting_metric_snapshot reporting_metric_snapshot_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY reporting_metric_snapshot_isolation ON public.reporting_metric_snapshot USING ((((scope = 'MERCHANT'::text) AND (tenant_key = (public.gcos_tenant_id())::text)) OR ((scope = 'PLATFORM'::text) AND (tenant_key = 'PLATFORM'::text) AND (current_setting('app.platform_context'::text, true) = '1'::text)))) WITH CHECK ((((scope = 'MERCHANT'::text) AND (tenant_key = (public.gcos_tenant_id())::text)) OR ((scope = 'PLATFORM'::text) AND (tenant_key = 'PLATFORM'::text) AND (current_setting('app.platform_context'::text, true) = '1'::text))));


--
-- Name: scan_result; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.scan_result ENABLE ROW LEVEL SECURITY;

--
-- Name: scan_result scan_result_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY scan_result_isolation ON public.scan_result USING ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26))) WITH CHECK ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26)));


--
-- Name: service_order; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.service_order ENABLE ROW LEVEL SECURITY;

--
-- Name: service_order_event; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.service_order_event ENABLE ROW LEVEL SECURITY;

--
-- Name: service_order_event service_order_event_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY service_order_event_isolation ON public.service_order_event USING ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26))) WITH CHECK ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26)));


--
-- Name: service_order service_order_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY service_order_isolation ON public.service_order USING ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26))) WITH CHECK ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26)));


--
-- Name: service_profile; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.service_profile ENABLE ROW LEVEL SECURITY;

--
-- Name: service_profile service_profile_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY service_profile_isolation ON public.service_profile USING ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26))) WITH CHECK ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26)));


--
-- Name: settlement_application; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.settlement_application ENABLE ROW LEVEL SECURITY;

--
-- Name: settlement_application settlement_application_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY settlement_application_tenant_isolation ON public.settlement_application USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: store; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.store ENABLE ROW LEVEL SECURITY;

--
-- Name: store store_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY store_isolation ON public.store USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: tenant; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tenant ENABLE ROW LEVEL SECURITY;

--
-- Name: tenant tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.tenant USING ((id = public.gcos_tenant_id())) WITH CHECK ((id = public.gcos_tenant_id()));


--
-- Name: usage_event; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.usage_event ENABLE ROW LEVEL SECURITY;

--
-- Name: usage_event usage_event_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY usage_event_isolation ON public.usage_event USING ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26))) WITH CHECK ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26)));


--
-- Name: website; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.website ENABLE ROW LEVEL SECURITY;

--
-- Name: website website_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY website_isolation ON public.website USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: website_page; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.website_page ENABLE ROW LEVEL SECURITY;

--
-- Name: website_page website_page_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY website_page_isolation ON public.website_page USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: website_publish; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.website_publish ENABLE ROW LEVEL SECURITY;

--
-- Name: website_publish website_publish_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY website_publish_isolation ON public.website_publish USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: website_release; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.website_release ENABLE ROW LEVEL SECURITY;

--
-- Name: website_release website_release_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY website_release_isolation ON public.website_release USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: website_template; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.website_template ENABLE ROW LEVEL SECURITY;

--
-- Name: website_template website_template_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY website_template_isolation ON public.website_template USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: website_theme; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.website_theme ENABLE ROW LEVEL SECURITY;

--
-- Name: website_theme website_theme_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY website_theme_isolation ON public.website_theme USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: website_version; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.website_version ENABLE ROW LEVEL SECURITY;

--
-- Name: website_version website_version_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY website_version_isolation ON public.website_version USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: worker_task; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.worker_task ENABLE ROW LEVEL SECURITY;

--
-- PostgreSQL database dump complete
--

