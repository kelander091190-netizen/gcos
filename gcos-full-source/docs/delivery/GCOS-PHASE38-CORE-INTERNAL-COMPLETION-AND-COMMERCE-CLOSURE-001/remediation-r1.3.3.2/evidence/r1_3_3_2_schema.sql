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
    'PLATFORM_VIEWER',
    'PLATFORM_SRE'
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


SET default_tablespace = '';

SET default_table_access_method = heap;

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
    detected_mime text,
    extension text,
    scan_attempts integer DEFAULT 0 NOT NULL,
    quarantine_reason text,
    CONSTRAINT file_object_purpose_check CHECK ((purpose = ANY (ARRAY['product_cover'::text, 'digital_delivery'::text]))),
    CONSTRAINT file_object_scan_status_check CHECK ((scan_status = ANY (ARRAY['pending'::text, 'scanning'::text, 'clean'::text, 'infected'::text, 'error'::text, 'skipped'::text]))),
    CONSTRAINT file_object_size_bytes_check CHECK (((size_bytes > 0) AND (size_bytes <= 52428800))),
    CONSTRAINT file_object_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'quarantined'::text, 'scanning'::text, 'available'::text, 'blocked'::text, 'failed'::text])))
);

ALTER TABLE ONLY public.file_object FORCE ROW LEVEL SECURITY;


--
-- Name: gcos_file_scan_claim(text, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_file_scan_claim(p_owner text, p_limit integer) RETURNS SETOF public.file_object
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  IF p_owner IS NULL OR length(p_owner) = 0 OR p_limit < 1 OR p_limit > 100 THEN
    RAISE EXCEPTION 'FILE_SCAN_CLAIM_INVALID' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  WITH due AS (
    SELECT id FROM public.file_object
     WHERE status = 'quarantined'
       AND scan_status = 'pending'
       AND (quarantine_reason IS NULL OR quarantine_reason NOT LIKE 'BLOCKED:%')
       AND (scan_job_id IS NULL OR scan_job_id = '' OR scan_job_id = p_owner)
     ORDER BY updated_at ASC
     FOR UPDATE SKIP LOCKED
     LIMIT p_limit
  )
  UPDATE public.file_object f
     SET scan_status = 'scanning',
         scan_attempts = f.scan_attempts + 1,
         scan_job_id = p_owner,
         updated_at = now()
    FROM due
   WHERE f.id = due.id
  RETURNING f.*;
END
$$;


--
-- Name: gcos_file_security_event_append_only(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_file_security_event_append_only() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'FILE_SECURITY_EVENT_DELETE_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  RAISE EXCEPTION 'FILE_SECURITY_EVENT_UPDATE_FORBIDDEN' USING ERRCODE = '42501';
END
$$;


--
-- Name: FUNCTION gcos_file_security_event_append_only(); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.gcos_file_security_event_append_only() IS '0064 append-only guard for file_security_event: UPDATE and DELETE raise 42501 for every role.';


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
  SELECT current_user = 'gcos_platform_app'::name
$$;


--
-- Name: FUNCTION gcos_identity_platform_review_visible(); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.gcos_identity_platform_review_visible() IS '0066: identity platform review visibility is the database role gcos_platform_app (was: settable GUC app.identity_platform_review).';


--
-- Name: gcos_internal_set_tenant_context(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_internal_set_tenant_context(p_tenant_id text, p_user_id text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
DECLARE
  v_secret TEXT;
BEGIN
  IF p_tenant_id IS NULL OR p_tenant_id !~* '^[0-9A-HJKMNP-TV-Z]{26}$' THEN
    RAISE EXCEPTION 'INT_CLOSURE_0067_TENANT_INVALID' USING ERRCODE = '22023';
  END IF;
  IF p_user_id IS NOT NULL AND p_user_id !~* '^[0-9A-HJKMNP-TV-Z]{26}$' THEN
    RAISE EXCEPTION 'INT_CLOSURE_0067_USER_INVALID' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.tenant t WHERE t.id = p_tenant_id) THEN
    RAISE EXCEPTION 'INT_CLOSURE_0067_TENANT_NOT_FOUND' USING ERRCODE = '23503';
  END IF;
  IF p_user_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.membership m
     WHERE m.tenant_id = p_tenant_id AND m.user_id = p_user_id
  ) THEN
    RAISE EXCEPTION 'INT_CLOSURE_0067_MEMBERSHIP_NOT_FOUND' USING ERRCODE = '23503';
  END IF;

  SELECT s.secret INTO v_secret FROM public.gcos_tenant_context_seal s WHERE s.singleton;

  PERFORM set_config('app.tenant_id', p_tenant_id, true);
  IF p_user_id IS NOT NULL THEN
    PERFORM set_config('app.user_id', p_user_id, true);
  END IF;
  PERFORM set_config('app.tenant_ctx_seal', v_secret, true);
END
$_$;


--
-- Name: gcos_internal_tenant_context_valid(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_internal_tenant_context_valid() RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
DECLARE
  v_tenant TEXT := current_setting('app.tenant_id', true);
  v_seal   TEXT := current_setting('app.tenant_ctx_seal', true);
  v_secret TEXT;
BEGIN
  IF v_tenant IS NULL OR v_tenant !~* '^[0-9A-HJKMNP-TV-Z]{26}$' THEN
    RETURN false;
  END IF;
  SELECT s.secret INTO v_secret FROM public.gcos_tenant_context_seal s WHERE s.singleton;
  IF v_seal IS NULL OR v_secret IS NULL OR v_seal <> v_secret THEN
    RETURN false;
  END IF;
  RETURN EXISTS (SELECT 1 FROM public.tenant t WHERE t.id = v_tenant);
END
$_$;


--
-- Name: gcos_media_asset_version_file_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_media_asset_version_file_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  -- Historical rows that already miss a file_object stay updatable as long as
  -- the reference itself is untouched (they are reported by the view below).
  IF TG_OP = 'UPDATE'
     AND NEW.file_id   IS NOT DISTINCT FROM OLD.file_id
     AND NEW.tenant_id IS NOT DISTINCT FROM OLD.tenant_id THEN
    RETURN NEW;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.file_object f
     WHERE f.id = NEW.file_id
       AND f.tenant_id = NEW.tenant_id
  ) THEN
    RAISE EXCEPTION 'MEDIA_ASSET_VERSION_FILE_MISSING' USING ERRCODE = '23503';
  END IF;

  RETURN NEW;
END
$$;


--
-- Name: FUNCTION gcos_media_asset_version_file_guard(); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.gcos_media_asset_version_file_guard() IS '0063 integrity guard: media_asset_version.file_id must exist in file_object for the same tenant on INSERT and on file_id/tenant_id change. SECURITY INVOKER so file_object RLS applies to the caller.';


--
-- Name: gcos_meter_and_confirm(character, text, text, timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_meter_and_confirm(p_tenant_id character, p_idempotency_key text, p_event_id text, p_occurred_at timestamp with time zone) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_res         public.quota_reservation%ROWTYPE;
  v_ins         INTEGER;
  v_conf        JSONB;
  v_metric      TEXT;
  v_qty         INTEGER;
  v_key_metric  TEXT;
  v_key_ref     TEXT;
  v_conf_ok     BOOLEAN;
  v_prev_tenant TEXT;
  v_found       BOOLEAN;
BEGIN
  IF session_user = 'gcos_app'::name THEN
    IF NULLIF(current_setting('app.tenant_id', true), '') IS DISTINCT FROM p_tenant_id::text THEN
      RAISE EXCEPTION 'QUOTA_TENANT_CONTEXT_MISMATCH'
        USING ERRCODE = '42501';
    END IF;
  ELSIF session_user NOT IN ('gcos_platform_app'::name, 'migadmin'::name) THEN
    RAISE EXCEPTION 'QUOTA_METER_FORBIDDEN'
      USING ERRCODE = '42501';
  END IF;

  v_prev_tenant := current_setting('app.tenant_id', true);
  PERFORM set_config('app.tenant_id', p_tenant_id::text, true);

  SELECT * INTO v_res
    FROM public.quota_reservation
   WHERE tenant_id = p_tenant_id AND idempotency_key = p_idempotency_key
   FOR UPDATE;
  v_found := FOUND;

  PERFORM set_config('app.tenant_id', COALESCE(v_prev_tenant, ''), true);

  IF NOT v_found THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'RESERVATION_NOT_FOUND');
  END IF;

  v_key_metric := split_part(p_idempotency_key, ':', 1);
  v_key_ref    := substr(p_idempotency_key, length(v_key_metric) + 2);
  IF v_res.tenant_id      IS DISTINCT FROM p_tenant_id
     OR v_res.metric      IS DISTINCT FROM v_key_metric
     OR v_res.business_ref IS DISTINCT FROM v_key_ref THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'IDEMPOTENCY_CONFLICT');
  END IF;

  IF v_res.state = 'CONFIRMED' THEN
    RETURN jsonb_build_object(
      'ok', TRUE, 'code', 'ALREADY_CONFIRMED', 'usage_inserted', 0,
      'event_id', p_event_id, 'metric', v_res.metric, 'quantity', v_res.quantity,
      'confirm', jsonb_build_object('ok', TRUE, 'code', 'ALREADY_CONFIRMED')
    );
  END IF;

  IF v_res.state <> 'RESERVED' THEN
    RETURN jsonb_build_object(
      'ok', FALSE, 'code', 'INVALID_STATE', 'state', v_res.state,
      'confirm', jsonb_build_object('ok', FALSE, 'code', 'INVALID_STATE', 'state', v_res.state)
    );
  END IF;

  v_metric := v_res.metric;
  v_qty    := v_res.quantity;
  PERFORM set_config('app.tenant_id', p_tenant_id::text, true);

  INSERT INTO public.usage_event (id, tenant_id, event_id, metric, quantity, occurred_at)
  VALUES (
    'M' || substr(replace(p_event_id, '-', ''), 1, 25),
    p_tenant_id, p_event_id, v_metric, v_qty, COALESCE(p_occurred_at, now())
  )
  ON CONFLICT (tenant_id, event_id) DO NOTHING;
  GET DIAGNOSTICS v_ins = ROW_COUNT;

  v_conf := public.gcos_quota_confirm(p_tenant_id, v_res.id);
  v_conf_ok := (v_conf->>'ok') = 'true'
               AND (v_conf->>'code') IN ('CONFIRMED', 'ALREADY_CONFIRMED');

  IF NOT v_conf_ok THEN
    PERFORM set_config('app.tenant_id', COALESCE(v_prev_tenant, ''), true);
    RETURN jsonb_build_object(
      'ok', FALSE, 'code', 'CONFIRM_FAILED', 'usage_inserted', v_ins,
      'event_id', p_event_id, 'metric', v_metric, 'quantity', v_qty,
      'confirm', v_conf
    );
  END IF;

  PERFORM set_config('app.tenant_id', COALESCE(v_prev_tenant, ''), true);
  RETURN jsonb_build_object(
    'ok', TRUE, 'code', 'CONFIRMED', 'usage_inserted', v_ins,
    'event_id', p_event_id, 'metric', v_metric, 'quantity', v_qty,
    'confirm', v_conf
  );
END
$$;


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
    next_attempt_at_ms bigint,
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
-- Name: gcos_ops_outbox_claim_v2(text, integer, bigint, bigint); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_ops_outbox_claim_v2(p_owner text, p_limit integer, p_now_ms bigint, p_lease_ms bigint) RETURNS SETOF public.ops_outbox_entry
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  IF p_owner IS NULL OR length(p_owner) = 0 OR p_limit < 1 OR p_limit > 500
     OR p_lease_ms < 1000 OR p_lease_ms > 3600000 THEN
    RAISE EXCEPTION 'OPS_OUTBOX_CLAIM_INVALID' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  WITH due AS (
    SELECT id FROM public.ops_outbox_entry
     WHERE status = 'PENDING'
       AND (lease_until_ms IS NULL OR lease_until_ms <= p_now_ms)
       AND (next_attempt_at_ms IS NULL OR next_attempt_at_ms <= p_now_ms)
     ORDER BY created_at ASC, id ASC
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
-- Name: gcos_ops_outbox_claim_v3(text, integer, bigint, bigint); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_ops_outbox_claim_v3(p_owner text, p_limit integer, p_now_ms bigint, p_lease_ms bigint) RETURNS SETOF public.ops_outbox_entry
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  IF p_owner IS NULL OR length(p_owner) = 0 OR length(p_owner) > 200
     OR p_limit IS NULL OR p_limit < 1 OR p_limit > 500
     OR p_now_ms IS NULL OR p_now_ms < 0
     OR p_lease_ms IS NULL OR p_lease_ms < 1000 OR p_lease_ms > 3600000 THEN
    RAISE EXCEPTION 'OPS_OUTBOX_CLAIM_INVALID' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  WITH due AS (
    SELECT id FROM public.ops_outbox_entry
     WHERE status = 'PENDING'
       AND (lease_until_ms IS NULL OR lease_until_ms <= p_now_ms)
       AND (next_attempt_at_ms IS NULL OR next_attempt_at_ms <= p_now_ms)
     ORDER BY created_at ASC, id ASC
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
-- Name: FUNCTION gcos_ops_outbox_claim_v3(p_owner text, p_limit integer, p_now_ms bigint, p_lease_ms bigint); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.gcos_ops_outbox_claim_v3(p_owner text, p_limit integer, p_now_ms bigint, p_lease_ms bigint) IS '0061 fenced claim: PENDING + lease expired + backoff elapsed, FOR UPDATE SKIP LOCKED, generation+1.';


--
-- Name: gcos_ops_outbox_complete_v2(character, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_ops_outbox_complete_v2(p_id character, p_owner text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE v_row public.ops_outbox_entry%ROWTYPE;
BEGIN
  SELECT * INTO v_row FROM public.ops_outbox_entry WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'OPS_OUTBOX_NOT_FOUND' USING ERRCODE = '22023';
  END IF;
  IF v_row.lease_owner IS DISTINCT FROM p_owner THEN
    RAISE EXCEPTION 'OPS_OUTBOX_FENCED' USING ERRCODE = '40001';
  END IF;
  IF v_row.status <> 'PENDING' THEN
    RAISE EXCEPTION 'OPS_OUTBOX_NOT_PENDING' USING ERRCODE = '22023';
  END IF;
  UPDATE public.ops_outbox_entry
     SET status = 'SENT',
         attempts = attempts + 1,
         last_error = NULL,
         lease_owner = NULL,
         lease_until_ms = NULL,
         next_attempt_at_ms = NULL,
         updated_at = now()
   WHERE id = p_id;
END
$$;


--
-- Name: gcos_ops_outbox_complete_v3(character, text, bigint, bigint); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_ops_outbox_complete_v3(p_id character, p_owner text, p_generation bigint, p_now_ms bigint) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE v_status TEXT;
BEGIN
  IF p_id IS NULL OR length(btrim(p_id)) = 0
     OR p_owner IS NULL OR length(p_owner) = 0 OR length(p_owner) > 200
     OR p_generation IS NULL OR p_generation < 1
     OR p_now_ms IS NULL OR p_now_ms < 0 THEN
    RAISE EXCEPTION 'OPS_OUTBOX_COMPLETE_INVALID' USING ERRCODE = '22023';
  END IF;

  UPDATE public.ops_outbox_entry
     SET status = 'SENT',
         attempts = attempts + 1,
         last_error = NULL,
         lease_owner = NULL,
         lease_until_ms = NULL,
         next_attempt_at_ms = NULL,
         updated_at = now()
   WHERE id = p_id
     AND status = 'PENDING'
     AND lease_owner = p_owner
     AND generation = p_generation
     AND (lease_until_ms IS NULL OR lease_until_ms > p_now_ms)
  RETURNING status INTO v_status;

  IF v_status IS NULL THEN
    RAISE EXCEPTION 'OPS_OUTBOX_FENCED' USING ERRCODE = '40001';
  END IF;

  RETURN v_status;
END
$$;


--
-- Name: FUNCTION gcos_ops_outbox_complete_v3(p_id character, p_owner text, p_generation bigint, p_now_ms bigint); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.gcos_ops_outbox_complete_v3(p_id character, p_owner text, p_generation bigint, p_now_ms bigint) IS '0061 fenced complete: CAS on status+lease_owner+generation+lease expiry; mismatch raises OPS_OUTBOX_FENCED (40001). Returns SENT.';


--
-- Name: gcos_ops_outbox_dead_letter_v3(character, text, bigint, text, bigint); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_ops_outbox_dead_letter_v3(p_id character, p_owner text, p_generation bigint, p_error text, p_now_ms bigint) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE v_status TEXT;
BEGIN
  IF p_id IS NULL OR length(btrim(p_id)) = 0
     OR p_owner IS NULL OR length(p_owner) = 0 OR length(p_owner) > 200
     OR p_generation IS NULL OR p_generation < 1
     OR p_now_ms IS NULL OR p_now_ms < 0 THEN
    RAISE EXCEPTION 'OPS_OUTBOX_DEAD_LETTER_INVALID' USING ERRCODE = '22023';
  END IF;

  UPDATE public.ops_outbox_entry
     SET status = 'DEAD_LETTER',
         last_error = left(coalesce(p_error, 'FORCED_DEAD_LETTER'), 1000),
         lease_owner = NULL,
         lease_until_ms = NULL,
         next_attempt_at_ms = NULL,
         updated_at = now()
   WHERE id = p_id
     AND status = 'PENDING'
     AND lease_owner = p_owner
     AND generation = p_generation
     AND (lease_until_ms IS NULL OR lease_until_ms > p_now_ms)
  RETURNING status INTO v_status;

  IF v_status IS NULL THEN
    RAISE EXCEPTION 'OPS_OUTBOX_FENCED' USING ERRCODE = '40001';
  END IF;

  RETURN v_status;
END
$$;


--
-- Name: FUNCTION gcos_ops_outbox_dead_letter_v3(p_id character, p_owner text, p_generation bigint, p_error text, p_now_ms bigint); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.gcos_ops_outbox_dead_letter_v3(p_id character, p_owner text, p_generation bigint, p_error text, p_now_ms bigint) IS '0061 fenced forced dead-letter (attempts unchanged). Returns DEAD_LETTER.';


--
-- Name: gcos_ops_outbox_delivery_attempt_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_ops_outbox_delivery_attempt_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'OPS_OUTBOX_ATTEMPT_DELETE_FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  IF OLD.status <> 'IN_PROGRESS' THEN
    RAISE EXCEPTION 'OPS_OUTBOX_ATTEMPT_UPDATE_FORBIDDEN: attempt already final (status=%)', OLD.status
      USING ERRCODE = '22023';
  END IF;
  IF NEW.status NOT IN ('SUCCEEDED','FAILED','UNKNOWN','FENCED') THEN
    RAISE EXCEPTION 'OPS_OUTBOX_ATTEMPT_UPDATE_FORBIDDEN: status must move IN_PROGRESS -> terminal (got %)', NEW.status
      USING ERRCODE = '22023';
  END IF;
  IF NEW.id               IS DISTINCT FROM OLD.id
     OR NEW.entry_id      IS DISTINCT FROM OLD.entry_id
     OR NEW.attempt_no    IS DISTINCT FROM OLD.attempt_no
     OR NEW.generation    IS DISTINCT FROM OLD.generation
     OR NEW.worker_owner  IS DISTINCT FROM OLD.worker_owner
     OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
     OR NEW.sink_name     IS DISTINCT FROM OLD.sink_name
     OR NEW.started_at    IS DISTINCT FROM OLD.started_at
     OR NEW.created_at    IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'OPS_OUTBOX_ATTEMPT_UPDATE_FORBIDDEN: only status/finished_at/external_ref/error_code/error_message may change'
      USING ERRCODE = '22023';
  END IF;
  IF NEW.finished_at IS NULL THEN
    RAISE EXCEPTION 'OPS_OUTBOX_ATTEMPT_UPDATE_FORBIDDEN: finished_at is required on a terminal transition'
      USING ERRCODE = '22023';
  END IF;

  RETURN NEW;
END
$$;


--
-- Name: gcos_ops_outbox_fail_v2(character, text, text, bigint, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_ops_outbox_fail_v2(p_id character, p_owner text, p_error text, p_backoff_ms bigint, p_max_attempts integer) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE v_row public.ops_outbox_entry%ROWTYPE;
        v_next INTEGER;
        v_status TEXT;
BEGIN
  IF p_max_attempts < 1 OR p_max_attempts > 50 OR p_backoff_ms < 0 OR p_backoff_ms > 86400000 THEN
    RAISE EXCEPTION 'OPS_OUTBOX_FAIL_INVALID' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_row FROM public.ops_outbox_entry WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'OPS_OUTBOX_NOT_FOUND' USING ERRCODE = '22023';
  END IF;
  IF v_row.lease_owner IS DISTINCT FROM p_owner THEN
    RAISE EXCEPTION 'OPS_OUTBOX_FENCED' USING ERRCODE = '40001';
  END IF;
  v_next := v_row.attempts + 1;
  IF v_next >= p_max_attempts THEN
    v_status := 'DEAD_LETTER';
  ELSE
    v_status := 'PENDING';
  END IF;
  UPDATE public.ops_outbox_entry
     SET status = v_status,
         attempts = v_next,
         last_error = left(coalesce(p_error, 'UNKNOWN'), 1000),
         lease_owner = NULL,
         lease_until_ms = NULL,
         next_attempt_at_ms = CASE WHEN v_status = 'PENDING'
                                   THEN (extract(epoch FROM now()) * 1000)::BIGINT + p_backoff_ms
                                   ELSE NULL END,
         updated_at = now()
   WHERE id = p_id;
  RETURN v_status;
END
$$;


--
-- Name: gcos_ops_outbox_fail_v3(character, text, bigint, text, bigint, integer, bigint); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_ops_outbox_fail_v3(p_id character, p_owner text, p_generation bigint, p_error text, p_backoff_ms bigint, p_max_attempts integer, p_now_ms bigint) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE v_status TEXT;
BEGIN
  IF p_id IS NULL OR length(btrim(p_id)) = 0
     OR p_owner IS NULL OR length(p_owner) = 0 OR length(p_owner) > 200
     OR p_generation IS NULL OR p_generation < 1
     OR p_backoff_ms IS NULL OR p_backoff_ms < 0 OR p_backoff_ms > 86400000
     OR p_max_attempts IS NULL OR p_max_attempts < 1 OR p_max_attempts > 50
     OR p_now_ms IS NULL OR p_now_ms < 0 THEN
    RAISE EXCEPTION 'OPS_OUTBOX_FAIL_INVALID' USING ERRCODE = '22023';
  END IF;

  UPDATE public.ops_outbox_entry
     SET status = CASE WHEN attempts + 1 >= p_max_attempts THEN 'DEAD_LETTER' ELSE 'PENDING' END,
         attempts = attempts + 1,
         last_error = left(coalesce(p_error, 'UNKNOWN'), 1000),
         lease_owner = NULL,
         lease_until_ms = NULL,
         next_attempt_at_ms = CASE WHEN attempts + 1 >= p_max_attempts
                                   THEN NULL
                                   ELSE p_now_ms + p_backoff_ms END,
         updated_at = now()
   WHERE id = p_id
     AND status = 'PENDING'
     AND lease_owner = p_owner
     AND generation = p_generation
     AND (lease_until_ms IS NULL OR lease_until_ms > p_now_ms)
  RETURNING status INTO v_status;

  IF v_status IS NULL THEN
    RAISE EXCEPTION 'OPS_OUTBOX_FENCED' USING ERRCODE = '40001';
  END IF;

  RETURN v_status;
END
$$;


--
-- Name: FUNCTION gcos_ops_outbox_fail_v3(p_id character, p_owner text, p_generation bigint, p_error text, p_backoff_ms bigint, p_max_attempts integer, p_now_ms bigint); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.gcos_ops_outbox_fail_v3(p_id character, p_owner text, p_generation bigint, p_error text, p_backoff_ms bigint, p_max_attempts integer, p_now_ms bigint) IS '0061 fenced fail: CAS as complete_v3; returns PENDING (backoff) or DEAD_LETTER (attempts+1 >= max).';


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
-- Name: gcos_ops_outbox_renew_v3(character, text, bigint, bigint, bigint); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_ops_outbox_renew_v3(p_id character, p_owner text, p_generation bigint, p_now_ms bigint, p_lease_ms bigint) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE v_ok BOOLEAN := false;
BEGIN
  IF p_id IS NULL OR length(btrim(p_id)) = 0
     OR p_owner IS NULL OR length(p_owner) = 0 OR length(p_owner) > 200
     OR p_generation IS NULL OR p_generation < 1
     OR p_now_ms IS NULL OR p_now_ms < 0
     OR p_lease_ms IS NULL OR p_lease_ms < 1000 OR p_lease_ms > 3600000 THEN
    RAISE EXCEPTION 'OPS_OUTBOX_RENEW_INVALID' USING ERRCODE = '22023';
  END IF;

  UPDATE public.ops_outbox_entry
     SET lease_until_ms = p_now_ms + p_lease_ms,
         updated_at = now()
   WHERE id = p_id
     AND lease_owner = p_owner
     AND generation = p_generation
     AND status = 'PENDING'
     AND lease_until_ms IS NOT NULL
     AND lease_until_ms > p_now_ms
  RETURNING true INTO v_ok;

  RETURN COALESCE(v_ok, false);
END
$$;


--
-- Name: FUNCTION gcos_ops_outbox_renew_v3(p_id character, p_owner text, p_generation bigint, p_now_ms bigint, p_lease_ms bigint); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.gcos_ops_outbox_renew_v3(p_id character, p_owner text, p_generation bigint, p_now_ms bigint, p_lease_ms bigint) IS '0061 lease renewal CAS (id+owner+generation+PENDING+unexpired lease). FALSE = lost the fence.';


--
-- Name: gcos_ops_outbox_replay(character); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_ops_outbox_replay(p_id character) RETURNS SETOF public.ops_outbox_entry
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE v_row public.ops_outbox_entry%ROWTYPE;
BEGIN
  SELECT * INTO v_row FROM public.ops_outbox_entry WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'OPS_OUTBOX_NOT_FOUND' USING ERRCODE = '22023';
  END IF;
  IF v_row.status <> 'DEAD_LETTER' THEN
    RAISE EXCEPTION 'OPS_OUTBOX_REPLAY_NOT_DEAD_LETTER' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  UPDATE public.ops_outbox_entry
     SET status = 'PENDING',
         attempts = 0,
         lease_owner = NULL,
         lease_until_ms = NULL,
         next_attempt_at_ms = NULL,
         updated_at = now()
   WHERE id = p_id
  RETURNING *;
END
$$;


--
-- Name: gcos_ops_outbox_replay_v3(character, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_ops_outbox_replay_v3(p_id character, p_reason text) RETURNS SETOF public.ops_outbox_entry
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE v_actor  TEXT := NULLIF(current_setting('app.platform_actor_id', true), '');
        v_role   TEXT := NULLIF(current_setting('app.platform_actor_role', true), '');
        v_req    TEXT := NULLIF(current_setting('app.request_id', true), '');
        v_status TEXT;
        v_audit  TEXT;
BEGIN
  -- 0066: authorization = database login role (not a settable GUC).
  -- Inside SECURITY DEFINER current_user is the owner (migadmin), so the
  -- invoker identity is session_user.
  IF session_user <> 'gcos_platform_app'::name THEN
    RAISE EXCEPTION 'OPS_OUTBOX_REPLAY_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  -- actor is required for the audit trail only (never for authorization).
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'OPS_OUTBOX_REPLAY_INVALID' USING ERRCODE = '22023';
  END IF;
  IF p_id IS NULL OR length(btrim(p_id)) = 0
     OR p_reason IS NULL OR length(btrim(p_reason)) = 0 OR length(p_reason) > 1000 THEN
    RAISE EXCEPTION 'OPS_OUTBOX_REPLAY_INVALID' USING ERRCODE = '22023';
  END IF;

  SELECT status INTO v_status
    FROM public.ops_outbox_entry
   WHERE id = p_id
     FOR UPDATE;

  IF v_status IS NULL THEN
    RAISE EXCEPTION 'OPS_OUTBOX_NOT_FOUND' USING ERRCODE = '22023';
  END IF;
  IF v_status <> 'DEAD_LETTER' THEN
    RAISE EXCEPTION 'OPS_OUTBOX_REPLAY_NOT_DEAD_LETTER' USING ERRCODE = '22023';
  END IF;

  v_audit := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 26));
  INSERT INTO public.ops_audit_entry
    (id, actor_scope, actor_id, actor_role, action, target, reason, result, request_id)
  VALUES
    (v_audit, 'PLATFORM', v_actor, v_role, 'OUTBOX_REPLAY', p_id, p_reason, 'REPLAY', v_req);

  RETURN QUERY
  UPDATE public.ops_outbox_entry
     SET status = 'PENDING',
         attempts = 0,
         lease_owner = NULL,
         lease_until_ms = NULL,
         next_attempt_at_ms = NULL,
         updated_at = now()
   WHERE id = p_id
  RETURNING *;
END
$$;


--
-- Name: FUNCTION gcos_ops_outbox_replay_v3(p_id character, p_reason text); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.gcos_ops_outbox_replay_v3(p_id character, p_reason text) IS '0066 platform-role-only replay: requires session_user = gcos_platform_app (42501 otherwise); DEAD_LETTER only; actor_id GUC is audit-only; writes ops_audit_entry in the same transaction.';


--
-- Name: gcos_order_access_resolve(text, character); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_order_access_resolve(p_order_no text, p_token_hash character) RETURNS TABLE(tenant_id_out character, order_id_out character)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $_$
BEGIN
  IF p_order_no IS NULL OR length(p_order_no) = 0 OR length(p_order_no) > 128 THEN
    RETURN;
  END IF;
  IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT oa.tenant_id, oa.order_id
      FROM public.order_access oa
     WHERE oa.order_no = p_order_no
       AND oa.token_hash = p_token_hash
     LIMIT 1;
END
$_$;


--
-- Name: FUNCTION gcos_order_access_resolve(p_order_no text, p_token_hash character); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.gcos_order_access_resolve(p_order_no text, p_token_hash character) IS 'Buyer order-access token resolver (definer, BYPASSRLS owner). Returns tenant_id + order_id only; fail-closed.';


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
  SELECT CASE p_role::text
    WHEN 'PLATFORM_OWNER' THEN ARRAY[
      'platform:dashboard:read','platform:merchant:read','platform:store:read',
      'platform:product:read','platform:order:read','platform:merchant:suspend',
      'platform:audit:read','platform:role:manage',
      'platform:refund:read','platform:refund:decide','platform:refund:submit',
      'platform:refund:resolve','platform:ledger:read','platform:risk:read',
      'platform:account:legal-hold','platform:account:recovery-approve',
      'platform:ops:outbox:read','platform:ops:outbox:manage',
      'platform:ops:sla:read','platform:ops:sla:manage',
      'platform:ops:media:read']
    WHEN 'PLATFORM_ADMIN' THEN ARRAY[
      'platform:dashboard:read','platform:merchant:read','platform:store:read',
      'platform:product:read','platform:order:read','platform:merchant:suspend',
      'platform:audit:read',
      'platform:refund:read','platform:refund:decide','platform:refund:submit',
      'platform:refund:resolve','platform:ledger:read','platform:risk:read',
      'platform:account:legal-hold','platform:account:recovery-approve',
      'platform:ops:outbox:read','platform:ops:outbox:manage',
      'platform:ops:sla:read','platform:ops:sla:manage',
      'platform:ops:media:read']
    WHEN 'PLATFORM_SUPPORT' THEN ARRAY[
      'platform:dashboard:read','platform:merchant:read','platform:store:read',
      'platform:product:read','platform:order:read','platform:merchant:suspend',
      'platform:refund:read','platform:refund:decide','platform:refund:submit',
      'platform:risk:read',
      'platform:ops:outbox:read','platform:ops:sla:read',
      'platform:ops:media:read']
    WHEN 'PLATFORM_VIEWER' THEN ARRAY[
      'platform:dashboard:read','platform:merchant:read','platform:store:read',
      'platform:product:read','platform:order:read',
      'platform:refund:read','platform:risk:read',
      'platform:ops:media:read']
    WHEN 'PLATFORM_SRE' THEN ARRAY[
      'platform:dashboard:read','platform:role:manage',
      'platform:ops:outbox:read','platform:ops:outbox:manage',
      'platform:ops:sla:read','platform:ops:sla:manage',
      'platform:ops:media:read']
    ELSE ARRAY[]::TEXT[]
  END::TEXT[];
$$;


--
-- Name: FUNCTION gcos_platform_role_permissions(p_role public.platform_role_name); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.gcos_platform_role_permissions(p_role public.platform_role_name) IS '0062 end-state matrix + 0065 platform:ops:media:read (read-only platform Media monitoring); OWNER 21 / ADMIN 20 / SUPPORT 13 / VIEWER 8 / SRE 7.';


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
-- Name: gcos_quota_confirm(character, character); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_quota_confirm(p_tenant_id character, p_reservation_id character) RETURNS jsonb
    LANGUAGE plpgsql
    AS $$
DECLARE
  v_state   TEXT;
  v_updated INTEGER;
BEGIN
  SELECT state INTO v_state
    FROM public.quota_reservation
   WHERE tenant_id = p_tenant_id AND id = p_reservation_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'NOT_FOUND');
  END IF;
  IF v_state = 'CONFIRMED' THEN
    RETURN jsonb_build_object('ok', TRUE, 'code', 'ALREADY_CONFIRMED');
  END IF;
  IF v_state <> 'RESERVED' THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'INVALID_STATE', 'state', v_state);
  END IF;
  UPDATE public.quota_reservation
     SET state = 'CONFIRMED', decided_at = now()
   WHERE tenant_id = p_tenant_id AND id = p_reservation_id AND state = 'RESERVED';
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'CONFIRM_RACE_LOST');
  END IF;
  RETURN jsonb_build_object('ok', TRUE, 'code', 'CONFIRMED');
END
$$;


--
-- Name: gcos_quota_expire_stale(timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_quota_expire_stale(p_older_than timestamp with time zone) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_count INTEGER;
BEGIN
  IF session_user NOT IN ('gcos_platform_app'::name, 'migadmin'::name) THEN
    RAISE EXCEPTION 'QUOTA_EXPIRE_FORBIDDEN'
      USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('gcos|quota_expire_stale', 0));

  UPDATE public.quota_reservation AS qr
     SET state = 'EXPIRED', decided_at = now()
   WHERE qr.state = 'RESERVED'
     AND qr.created_at < p_older_than
     AND NOT EXISTS (
       SELECT 1
         FROM public.media_distribution AS md
        WHERE md.id = qr.business_ref
          AND md.tenant_id = qr.tenant_id
          AND (
            md.status IN ('RETRY_WAIT', 'UNKNOWN_RESULT', 'PROCESSING', 'PUBLISHING')
            OR (md.status = 'QUEUED' AND md.next_attempt_at > now())
          )
     );
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END
$$;


--
-- Name: gcos_quota_release(character, character); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_quota_release(p_tenant_id character, p_reservation_id character) RETURNS jsonb
    LANGUAGE plpgsql
    AS $$
DECLARE
  v_state   TEXT;
  v_updated INTEGER;
BEGIN
  SELECT state INTO v_state
    FROM public.quota_reservation
   WHERE tenant_id = p_tenant_id AND id = p_reservation_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'NOT_FOUND');
  END IF;
  IF v_state = 'RELEASED' THEN
    RETURN jsonb_build_object('ok', TRUE, 'code', 'ALREADY_RELEASED');
  END IF;
  IF v_state <> 'RESERVED' THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'INVALID_STATE', 'state', v_state);
  END IF;
  UPDATE public.quota_reservation
     SET state = 'RELEASED', decided_at = now()
   WHERE tenant_id = p_tenant_id AND id = p_reservation_id AND state = 'RESERVED';
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'RELEASE_RACE_LOST');
  END IF;
  RETURN jsonb_build_object('ok', TRUE, 'code', 'RELEASED');
END
$$;


--
-- Name: gcos_quota_release_by_key(character, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_quota_release_by_key(p_tenant_id character, p_idempotency_key text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_res       public.quota_reservation%ROWTYPE;
  v_updated   INTEGER;
  v_key_metric TEXT;
  v_key_ref    TEXT;
  v_prev_tenant TEXT;
  v_found     BOOLEAN;
BEGIN
  IF session_user = 'gcos_app'::name THEN
    IF NULLIF(current_setting('app.tenant_id', true), '') IS DISTINCT FROM p_tenant_id::text THEN
      RAISE EXCEPTION 'QUOTA_TENANT_CONTEXT_MISMATCH'
        USING ERRCODE = '42501';
    END IF;
  ELSIF session_user NOT IN ('gcos_platform_app'::name, 'migadmin'::name) THEN
    RAISE EXCEPTION 'QUOTA_RELEASE_FORBIDDEN'
      USING ERRCODE = '42501';
  END IF;

  v_prev_tenant := current_setting('app.tenant_id', true);
  PERFORM set_config('app.tenant_id', p_tenant_id::text, true);

  SELECT * INTO v_res
    FROM public.quota_reservation
   WHERE tenant_id = p_tenant_id AND idempotency_key = p_idempotency_key
   FOR UPDATE;
  v_found := FOUND;

  PERFORM set_config('app.tenant_id', COALESCE(v_prev_tenant, ''), true);

  IF NOT v_found THEN
    RETURN jsonb_build_object('ok', TRUE, 'code', 'NO_RESERVATION');
  END IF;

  v_key_metric := split_part(p_idempotency_key, ':', 1);
  v_key_ref    := substr(p_idempotency_key, length(v_key_metric) + 2);
  IF v_res.tenant_id    IS DISTINCT FROM p_tenant_id
     OR v_res.metric    IS DISTINCT FROM v_key_metric
     OR v_res.business_ref IS DISTINCT FROM v_key_ref THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'IDEMPOTENCY_CONFLICT');
  END IF;

  IF v_res.state = 'CONFIRMED' THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'INVALID_STATE', 'state', v_res.state);
  END IF;
  IF v_res.state IN ('RELEASED', 'EXPIRED') THEN
    RETURN jsonb_build_object('ok', TRUE, 'code', 'ALREADY_RELEASED', 'state', v_res.state);
  END IF;
  IF v_res.state <> 'RESERVED' THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'INVALID_STATE', 'state', v_res.state);
  END IF;

  UPDATE public.quota_reservation
     SET state = 'RELEASED', decided_at = now()
   WHERE tenant_id = p_tenant_id AND idempotency_key = p_idempotency_key
     AND state = 'RESERVED';
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'RELEASE_RACE_LOST');
  END IF;
  RETURN jsonb_build_object('ok', TRUE, 'code', 'RELEASED');
END
$$;


--
-- Name: gcos_quota_reserve(character, character, text, text, timestamp with time zone, timestamp with time zone, integer, text, integer, text, text, text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gcos_quota_reserve(p_id character, p_tenant_id character, p_metric text, p_billing_period text, p_period_start timestamp with time zone, p_period_end timestamp with time zone, p_quantity integer, p_idempotency_key text, p_limit integer, p_plan_id text, p_subscription_id text, p_business_ref text, p_correlation_id text, p_source text) RETURNS jsonb
    LANGUAGE plpgsql
    AS $$
DECLARE
  v_lock_key  BIGINT;
  v_used      INTEGER;
  v_reserved  INTEGER;
  v_existing  public.quota_reservation%ROWTYPE;
  v_conflict  BOOLEAN;
BEGIN
  IF p_quantity IS NULL OR p_quantity <= 0 OR p_limit IS NULL OR p_limit < 0 THEN
    RETURN jsonb_build_object('allowed', FALSE, 'code', 'INVALID_INPUT');
  END IF;

  -- Transaction-scoped advisory lock; released automatically at COMMIT/ROLLBACK.
  -- Taken BEFORE the idempotency read so the re-check below is inside the
  -- critical section (a pre-lock read was the original TOCTOU gap).
  v_lock_key := hashtextextended(p_tenant_id || '|' || p_metric || '|' || p_billing_period, 0);
  PERFORM pg_advisory_xact_lock(v_lock_key);

  -- Exact idempotency re-check under the lock.
  SELECT * INTO v_existing
    FROM public.quota_reservation
   WHERE tenant_id = p_tenant_id AND idempotency_key = p_idempotency_key;
  IF FOUND THEN
    v_conflict :=
         v_existing.tenant_id      IS DISTINCT FROM p_tenant_id
      OR v_existing.metric         IS DISTINCT FROM p_metric
      OR v_existing.business_ref   IS DISTINCT FROM p_business_ref
      OR v_existing.billing_period IS DISTINCT FROM p_billing_period
      OR v_existing.quantity       IS DISTINCT FROM p_quantity
      OR v_existing.quota_limit    IS DISTINCT FROM p_limit;
    IF v_conflict THEN
      RETURN jsonb_build_object(
        'allowed', FALSE, 'code', 'IDEMPOTENCY_CONFLICT',
        'reservation_id', v_existing.id, 'state', v_existing.state
      );
    END IF;
    RETURN jsonb_build_object(
      'allowed', (v_existing.state = 'RESERVED'),
      'code', CASE WHEN v_existing.state = 'RESERVED' THEN 'RESERVED' ELSE 'ALREADY_DECIDED' END,
      'reservation_id', v_existing.id,
      'state', v_existing.state,
      'replayed', TRUE,
      'quota_limit', v_existing.quota_limit
    );
  END IF;

  -- Re-read usage and live reservations under the lock. Never reuse a pre-lock read.
  SELECT COALESCE(SUM(quantity), 0)::INTEGER INTO v_used
    FROM public.usage_event
   WHERE tenant_id = p_tenant_id AND metric = p_metric
     AND occurred_at >= p_period_start AND occurred_at < p_period_end;

  SELECT COALESCE(SUM(quantity), 0)::INTEGER INTO v_reserved
    FROM public.quota_reservation
   WHERE tenant_id = p_tenant_id AND metric = p_metric
     AND billing_period = p_billing_period AND state = 'RESERVED';

  IF (v_used + v_reserved + p_quantity) > p_limit THEN
    RETURN jsonb_build_object(
      'allowed', FALSE, 'code', 'EXCEEDED',
      'quota_limit', p_limit, 'used', v_used,
      'reserved', v_reserved, 'requested', p_quantity
    );
  END IF;

  BEGIN
    INSERT INTO public.quota_reservation
      (id, tenant_id, metric, billing_period, quantity, state, idempotency_key,
       business_ref, correlation_id, source, quota_limit, plan_id, subscription_id)
    VALUES
      (p_id, p_tenant_id, p_metric, p_billing_period, p_quantity, 'RESERVED',
       p_idempotency_key, p_business_ref, p_correlation_id, p_source, p_limit,
       p_plan_id, p_subscription_id);
  EXCEPTION WHEN unique_violation THEN
    -- 23505 is NOT success: re-read the winner and validate it. Under the
    -- advisory lock this only happens for a same-key/different-period key; a
    -- genuine field mismatch must surface as IDEMPOTENCY_CONFLICT.
    SELECT * INTO v_existing
      FROM public.quota_reservation
     WHERE tenant_id = p_tenant_id AND idempotency_key = p_idempotency_key;
    IF NOT FOUND THEN
      RAISE;  -- unexpected conflict source; never swallow it
    END IF;
    v_conflict :=
         v_existing.tenant_id      IS DISTINCT FROM p_tenant_id
      OR v_existing.metric         IS DISTINCT FROM p_metric
      OR v_existing.business_ref   IS DISTINCT FROM p_business_ref
      OR v_existing.billing_period IS DISTINCT FROM p_billing_period
      OR v_existing.quantity       IS DISTINCT FROM p_quantity
      OR v_existing.quota_limit    IS DISTINCT FROM p_limit;
    IF v_conflict THEN
      RETURN jsonb_build_object(
        'allowed', FALSE, 'code', 'IDEMPOTENCY_CONFLICT',
        'reservation_id', v_existing.id, 'state', v_existing.state
      );
    END IF;
    RETURN jsonb_build_object(
      'allowed', (v_existing.state = 'RESERVED'),
      'code', CASE WHEN v_existing.state = 'RESERVED' THEN 'RESERVED' ELSE 'ALREADY_DECIDED' END,
      'reservation_id', v_existing.id,
      'state', v_existing.state,
      'replayed', TRUE,
      'quota_limit', v_existing.quota_limit
    );
  END;

  RETURN jsonb_build_object(
    'allowed', TRUE, 'code', 'RESERVED',
    'reservation_id', p_id, 'quota_limit', p_limit,
    'used', v_used, 'reserved', v_reserved + p_quantity,
    'replayed', FALSE
  );
END
$$;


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
-- Name: FUNCTION gcos_reconciliation_case_list_v2(); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.gcos_reconciliation_case_list_v2() IS 'Internal-closure 0070: platform-only SECURITY DEFINER reconciliation read; gcos_app EXECUTE revoked because the body reads platform GUCs.';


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
    idempotency_key text,
    CONSTRAINT customer_order_amount_minor_check CHECK (((amount_minor >= 0) AND (amount_minor <= '9007199254740991'::bigint))),
    CONSTRAINT customer_order_order_no_check CHECK ((order_no ~ '^GC-[0-9]{8}-[A-Z0-9]{8}$'::text)),
    CONSTRAINT customer_order_pricing_currency_check CHECK ((pricing_currency ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT customer_order_status_check CHECK ((status = ANY (ARRAY['pending_payment'::text, 'paid'::text, 'cancelled'::text, 'payment_failed'::text])))
);

ALTER TABLE ONLY public.customer_order FORCE ROW LEVEL SECURITY;


--
-- Name: COLUMN customer_order.idempotency_key; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.customer_order.idempotency_key IS 'Phase32 optional legacy-order idempotency key; server-validated, never x-request-id; NULL = legacy no-key path';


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
-- Name: fee_snapshot; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fee_snapshot (
    snapshot_key text NOT NULL,
    tenant_id character(26),
    owner_scope text NOT NULL,
    order_id text,
    policy_id text NOT NULL,
    rule_version text NOT NULL,
    rule_type text NOT NULL,
    region text NOT NULL,
    business_type text NOT NULL,
    plan_id text NOT NULL,
    approval_ref text NOT NULL,
    original_amount_minor numeric(20,0) NOT NULL,
    platform_fee_minor numeric(20,0) NOT NULL,
    currency character(3) NOT NULL,
    basis jsonb DEFAULT '{}'::jsonb NOT NULL,
    fact_label text DEFAULT 'INTERNAL_SIMULATION_OBSERVATION_ONLY'::text NOT NULL,
    source_event_id text,
    calculated_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT fee_snapshot_approval_ref_check CHECK (((length(approval_ref) >= 1) AND (length(approval_ref) <= 128))),
    CONSTRAINT fee_snapshot_basis_check CHECK ((jsonb_typeof(basis) = 'object'::text)),
    CONSTRAINT fee_snapshot_business_type_check CHECK (((length(business_type) >= 1) AND (length(business_type) <= 64))),
    CONSTRAINT fee_snapshot_check CHECK (((platform_fee_minor >= (0)::numeric) AND (platform_fee_minor <= original_amount_minor))),
    CONSTRAINT fee_snapshot_currency_check CHECK ((currency ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT fee_snapshot_fact_label_check CHECK ((fact_label = 'INTERNAL_SIMULATION_OBSERVATION_ONLY'::text)),
    CONSTRAINT fee_snapshot_original_amount_minor_check CHECK ((original_amount_minor >= (0)::numeric)),
    CONSTRAINT fee_snapshot_owner_scope_check CHECK ((owner_scope = ANY (ARRAY['TENANT'::text, 'PLATFORM'::text]))),
    CONSTRAINT fee_snapshot_plan_id_check CHECK (((length(plan_id) >= 1) AND (length(plan_id) <= 64))),
    CONSTRAINT fee_snapshot_region_check CHECK (((length(region) >= 1) AND (length(region) <= 16))),
    CONSTRAINT fee_snapshot_rule_type_check CHECK ((rule_type = ANY (ARRAY['PERCENT'::text, 'FIXED'::text, 'FIXED_PLUS_PERCENT'::text]))),
    CONSTRAINT fee_snapshot_rule_version_check CHECK (((length(rule_version) >= 1) AND (length(rule_version) <= 64))),
    CONSTRAINT fee_snapshot_scope_tenant_chk CHECK ((((owner_scope = 'TENANT'::text) AND (tenant_id IS NOT NULL)) OR ((owner_scope = 'PLATFORM'::text) AND (tenant_id IS NULL))))
);

ALTER TABLE ONLY public.fee_snapshot FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE fee_snapshot; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.fee_snapshot IS 'Phase33 versioned fee calculation snapshots. OBSERVATION_ONLY: not a charge, not collected funds, not a payout.';


--
-- Name: COLUMN fee_snapshot.snapshot_key; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.fee_snapshot.snapshot_key IS 'SHA-256 domain idempotency key; PRIMARY KEY makes append idempotent.';


--
-- Name: COLUMN fee_snapshot.tenant_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.fee_snapshot.tenant_id IS 'NULL iff owner_scope = PLATFORM; tenant rows must carry a real tenant_id.';


--
-- Name: COLUMN fee_snapshot.original_amount_minor; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.fee_snapshot.original_amount_minor IS 'Integer minor units of the observed order amount (NUMERIC, never float).';


--
-- Name: COLUMN fee_snapshot.platform_fee_minor; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.fee_snapshot.platform_fee_minor IS 'Integer minor units of the simulated platform fee. Observation only.';


--
-- Name: COLUMN fee_snapshot.currency; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.fee_snapshot.currency IS 'Explicit ISO-4217 currency; different currencies are never added together.';


--
-- Name: file_security_event; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.file_security_event (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    file_id character(26) NOT NULL,
    event_type text NOT NULL,
    detail jsonb DEFAULT '{}'::jsonb NOT NULL,
    actor_id text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    reason_code text,
    actor_role text,
    resource_type text,
    resource_id text,
    request_id text,
    CONSTRAINT file_security_event_event_type_check CHECK ((event_type = ANY (ARRAY['MAGIC_MISMATCH'::text, 'EXTENSION_MISMATCH'::text, 'SIZE_LIMIT_EXCEEDED'::text, 'TYPE_NOT_ALLOWED'::text, 'SCAN_STARTED'::text, 'SCAN_CLEAN'::text, 'SCAN_INFECTED'::text, 'SCAN_FAILED'::text, 'SCAN_RETRY'::text, 'DOWNLOAD_DENIED'::text])))
);

ALTER TABLE ONLY public.file_security_event FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE file_security_event; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.file_security_event IS 'Append-only file security audit (magic/extension/size/scan transitions). No UPDATE/DELETE grant.';


--
-- Name: COLUMN file_security_event.reason_code; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.file_security_event.reason_code IS 'Machine-readable denial reason for DOWNLOAD_DENIED (e.g. NOT_OWNER, QUARANTINED, SCAN_NOT_CLEAN, LINK_EXPIRED).';


--
-- Name: COLUMN file_security_event.actor_role; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.file_security_event.actor_role IS 'Role of the actor at decision time (BUYER / MERCHANT / PLATFORM / SYSTEM).';


--
-- Name: COLUMN file_security_event.resource_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.file_security_event.resource_type IS 'Resource the access was attempted on (e.g. file_object, media_asset_version).';


--
-- Name: COLUMN file_security_event.resource_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.file_security_event.resource_id IS 'Identifier of the resource the access was attempted on.';


--
-- Name: COLUMN file_security_event.request_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.file_security_event.request_id IS 'Correlation id of the denied request; joins to the HTTP request log.';


--
-- Name: finance_governance_decision_guard; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_governance_decision_guard (
    application_id character(26) NOT NULL,
    decision_event_id character(26) NOT NULL,
    status text NOT NULL,
    decided_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT finance_governance_decision_guard_status_check CHECK ((status = ANY (ARRAY['APPROVED'::text, 'REJECTED'::text])))
);


--
-- Name: TABLE finance_governance_decision_guard; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.finance_governance_decision_guard IS 'P0-03: DB-level claim that exactly one final APPROVAL_DECISION exists per application_id. Append-only for app roles.';


--
-- Name: finance_governance_period_guard; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_governance_period_guard (
    period text NOT NULL,
    state text NOT NULL,
    transition_event_id character(26) NOT NULL,
    changed_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT finance_governance_period_guard_state_check CHECK ((state = ANY (ARRAY['LOCKED'::text, 'CLOSED'::text])))
);


--
-- Name: TABLE finance_governance_period_guard; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.finance_governance_period_guard IS 'P0-03: DB-level claim for monotonic accounting-period transitions (OPEN->LOCKED->CLOSED). No reopen path.';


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
-- Name: gcos_internal_definer_owner_reassign; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.gcos_internal_definer_owner_reassign (
    func_oid oid NOT NULL,
    func_signature text NOT NULL,
    original_owner name NOT NULL,
    reassigned_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: gcos_tenant_context_seal; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.gcos_tenant_context_seal (
    singleton boolean DEFAULT true NOT NULL,
    secret text NOT NULL,
    rotated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT gcos_tenant_context_seal_singleton_check CHECK (singleton)
);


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
-- Name: media_analytics_daily; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.media_analytics_daily (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    merchant_id character(26) NOT NULL,
    day date NOT NULL,
    channel_account_id character(26) DEFAULT ''::bpchar NOT NULL,
    asset_id character(26) DEFAULT ''::bpchar NOT NULL,
    source_type text NOT NULL,
    impressions bigint DEFAULT 0 NOT NULL,
    clicks bigint DEFAULT 0 NOT NULL,
    visits bigint DEFAULT 0 NOT NULL,
    leads bigint DEFAULT 0 NOT NULL,
    orders bigint DEFAULT 0 NOT NULL,
    revenue_minor bigint DEFAULT 0 NOT NULL,
    currency character(3) DEFAULT 'CNY'::bpchar NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT media_analytics_daily_clicks_check CHECK ((clicks >= 0)),
    CONSTRAINT media_analytics_daily_currency_check CHECK ((currency ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT media_analytics_daily_impressions_check CHECK ((impressions >= 0)),
    CONSTRAINT media_analytics_daily_leads_check CHECK ((leads >= 0)),
    CONSTRAINT media_analytics_daily_orders_check CHECK ((orders >= 0)),
    CONSTRAINT media_analytics_daily_revenue_minor_check CHECK ((revenue_minor >= 0)),
    CONSTRAINT media_analytics_daily_visits_check CHECK ((visits >= 0))
);

ALTER TABLE ONLY public.media_analytics_daily FORCE ROW LEVEL SECURITY;


--
-- Name: COLUMN media_analytics_daily.channel_account_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.media_analytics_daily.channel_account_id IS 'Empty string is the "no dimension" sentinel. CHAR(26) blank-pads it on storage, but bpchar comparison ignores trailing blanks so it compares equal to '''' and the UNIQUE constraint treats all sentinel rows as the same key.';


--
-- Name: media_asset; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.media_asset (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    merchant_id character(26) NOT NULL,
    title text NOT NULL,
    description text,
    category text,
    tags text[] DEFAULT '{}'::text[] NOT NULL,
    cover_file_id character(26),
    status text DEFAULT 'DRAFT'::text NOT NULL,
    review_status text DEFAULT 'NOT_REQUIRED'::text NOT NULL,
    current_version integer DEFAULT 1 NOT NULL,
    source_type text DEFAULT 'UPLOAD'::text NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    archived_at timestamp with time zone,
    deleted_at timestamp with time zone,
    CONSTRAINT media_asset_current_version_check CHECK ((current_version >= 1)),
    CONSTRAINT media_asset_review_status_check CHECK ((review_status = ANY (ARRAY['NOT_REQUIRED'::text, 'PENDING'::text, 'APPROVED'::text, 'REJECTED'::text]))),
    CONSTRAINT media_asset_source_type_check CHECK ((source_type = ANY (ARRAY['UPLOAD'::text, 'IMPORT'::text]))),
    CONSTRAINT media_asset_status_check CHECK ((status = ANY (ARRAY['DRAFT'::text, 'ACTIVE'::text, 'ARCHIVED'::text, 'DELETED'::text]))),
    CONSTRAINT media_asset_title_check CHECK (((length(title) >= 1) AND (length(title) <= 200)))
);

ALTER TABLE ONLY public.media_asset FORCE ROW LEVEL SECURITY;


--
-- Name: COLUMN media_asset.cover_file_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.media_asset.cover_file_id IS 'Logical reference to file_object.id (validated by the service under tenant RLS); no FK by design.';


--
-- Name: media_asset_version; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.media_asset_version (
    id character(26) NOT NULL,
    asset_id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    merchant_id character(26) NOT NULL,
    version_no integer NOT NULL,
    file_id character(26) NOT NULL,
    file_name text NOT NULL,
    content_type text NOT NULL,
    size_bytes bigint NOT NULL,
    sha256 text,
    scan_status text DEFAULT 'PENDING_SCAN'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT media_asset_version_content_type_check CHECK (((length(content_type) >= 3) AND (length(content_type) <= 127))),
    CONSTRAINT media_asset_version_file_name_check CHECK (((length(file_name) >= 1) AND (length(file_name) <= 255))),
    CONSTRAINT media_asset_version_scan_status_check CHECK ((scan_status = ANY (ARRAY['UPLOADED'::text, 'PENDING_SCAN'::text, 'SCANNING'::text, 'CLEAN'::text, 'INFECTED'::text, 'SCAN_FAILED'::text, 'QUARANTINED'::text]))),
    CONSTRAINT media_asset_version_sha256_check CHECK (((sha256 IS NULL) OR (sha256 ~ '^[0-9a-f]{64}$'::text))),
    CONSTRAINT media_asset_version_size_bytes_check CHECK ((size_bytes >= 0)),
    CONSTRAINT media_asset_version_version_no_check CHECK ((version_no >= 1))
);

ALTER TABLE ONLY public.media_asset_version FORCE ROW LEVEL SECURITY;


--
-- Name: COLUMN media_asset_version.file_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.media_asset_version.file_id IS 'Logical reference to file_object.id (0003). Types match (CHAR(26)) but no FK: file_object.purpose only allows product_cover/digital_delivery and Media imports may be registered without a file_object row (scan_status PENDING_SCAN).';


--
-- Name: media_asset_version_missing_file_v; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.media_asset_version_missing_file_v WITH (security_invoker='true') AS
 SELECT id AS asset_version_id,
    tenant_id,
    merchant_id,
    asset_id,
    version_no,
    file_id,
    file_name,
    content_type,
    scan_status,
    created_at
   FROM public.media_asset_version v
  WHERE (NOT (EXISTS ( SELECT 1
           FROM public.file_object f
          WHERE ((f.id = v.file_id) AND (f.tenant_id = v.tenant_id)))));


--
-- Name: VIEW media_asset_version_missing_file_v; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON VIEW public.media_asset_version_missing_file_v IS 'Rows of media_asset_version whose file_id has no matching file_object row for the same tenant (historical debt). security_invoker=true: RLS of the caller applies.';


--
-- Name: media_attribution_touch; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.media_attribution_touch (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    merchant_id character(26) NOT NULL,
    visitor_ref text NOT NULL,
    touch_type text NOT NULL,
    channel_account_id character(26),
    asset_id character(26),
    campaign_id character(26),
    tracking_link_id character(26),
    traffic_event_id character(26),
    occurred_at timestamp with time zone NOT NULL,
    is_first_touch boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT media_attribution_touch_touch_type_check CHECK ((touch_type = ANY (ARRAY['CLICK'::text, 'VISIT'::text]))),
    CONSTRAINT media_attribution_touch_visitor_ref_check CHECK (((length(visitor_ref) >= 1) AND (length(visitor_ref) <= 80)))
);

ALTER TABLE ONLY public.media_attribution_touch FORCE ROW LEVEL SECURITY;


--
-- Name: media_campaign; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.media_campaign (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    merchant_id character(26) NOT NULL,
    name text NOT NULL,
    objective text,
    status text DEFAULT 'DRAFT'::text NOT NULL,
    starts_at timestamp with time zone,
    ends_at timestamp with time zone,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT media_campaign_dates_chk CHECK (((ends_at IS NULL) OR (starts_at IS NULL) OR (ends_at > starts_at))),
    CONSTRAINT media_campaign_name_check CHECK (((length(name) >= 1) AND (length(name) <= 120))),
    CONSTRAINT media_campaign_status_check CHECK ((status = ANY (ARRAY['DRAFT'::text, 'ACTIVE'::text, 'PAUSED'::text, 'ENDED'::text])))
);

ALTER TABLE ONLY public.media_campaign FORCE ROW LEVEL SECURITY;


--
-- Name: media_channel_account; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.media_channel_account (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    merchant_id character(26) NOT NULL,
    provider_code text NOT NULL,
    external_account_ref text,
    display_name text NOT NULL,
    status text DEFAULT 'DISCONNECTED'::text NOT NULL,
    auth_mode text DEFAULT 'MOCK'::text NOT NULL,
    granted_scopes text[] DEFAULT '{}'::text[] NOT NULL,
    token_expires_at timestamp with time zone,
    last_health_at timestamp with time zone,
    last_health_status text,
    last_error text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    CONSTRAINT media_channel_account_auth_mode_check CHECK ((auth_mode = 'MOCK'::text)),
    CONSTRAINT media_channel_account_display_name_check CHECK (((length(display_name) >= 1) AND (length(display_name) <= 120))),
    CONSTRAINT media_channel_account_status_check CHECK ((status = ANY (ARRAY['CONNECTED'::text, 'DISCONNECTED'::text, 'AUTH_EXPIRED'::text, 'INSUFFICIENT_SCOPE'::text, 'PAUSED'::text, 'ERROR'::text])))
);

ALTER TABLE ONLY public.media_channel_account FORCE ROW LEVEL SECURITY;


--
-- Name: media_channel_provider; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.media_channel_provider (
    code text NOT NULL,
    display_name text NOT NULL,
    capabilities jsonb DEFAULT '{}'::jsonb NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT media_channel_provider_code_check CHECK ((code ~ '^[a-z][a-z0-9_]{1,63}$'::text)),
    CONSTRAINT media_channel_provider_display_name_check CHECK (((length(display_name) >= 1) AND (length(display_name) <= 120)))
);

ALTER TABLE ONLY public.media_channel_provider FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE media_channel_provider; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.media_channel_provider IS 'Global read-only media provider catalog (mock providers only). gcos_app has SELECT only.';


--
-- Name: media_distribution; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.media_distribution (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    merchant_id character(26) NOT NULL,
    asset_id character(26),
    channel_account_id character(26),
    campaign_id character(26),
    idempotency_key text NOT NULL,
    status text DEFAULT 'DRAFT'::text NOT NULL,
    caption text,
    schedule_at timestamp with time zone,
    attempt_count integer DEFAULT 0 NOT NULL,
    max_attempts integer DEFAULT 3 NOT NULL,
    next_attempt_at timestamp with time zone,
    lease_owner text,
    lease_until timestamp with time zone,
    result jsonb,
    error_code text,
    error_message text,
    request_id text,
    platform_post_ref text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    cancelled_at timestamp with time zone,
    generation bigint DEFAULT 0 NOT NULL,
    publish_intent_at timestamp with time zone,
    provider_idempotency_key text,
    external_request_id text,
    external_status text,
    reconciliation_required boolean DEFAULT false NOT NULL,
    reconciled_at timestamp with time zone,
    published_at timestamp with time zone,
    last_attempt_id character(26),
    CONSTRAINT media_distribution_attempt_count_check CHECK ((attempt_count >= 0)),
    CONSTRAINT media_distribution_idempotency_key_check CHECK (((length(idempotency_key) >= 1) AND (length(idempotency_key) <= 200))),
    CONSTRAINT media_distribution_max_attempts_check CHECK (((max_attempts >= 1) AND (max_attempts <= 10))),
    CONSTRAINT media_distribution_status_check CHECK ((status = ANY (ARRAY['DRAFT'::text, 'QUEUED'::text, 'PROCESSING'::text, 'PUBLISHING'::text, 'RETRY_WAIT'::text, 'SUCCEEDED'::text, 'FAILED'::text, 'CANCELLED'::text, 'DEAD_LETTER'::text, 'UNKNOWN_RESULT'::text])))
);

ALTER TABLE ONLY public.media_distribution FORCE ROW LEVEL SECURITY;


--
-- Name: COLUMN media_distribution.campaign_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.media_distribution.campaign_id IS 'Additive extension: nullable campaign dimension so the worker can stamp campaign_id on MOCK_ADAPTER traffic events.';


--
-- Name: COLUMN media_distribution.generation; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.media_distribution.generation IS 'Fencing token: every worker claim increments it; a write must carry the generation it claimed with.';


--
-- Name: COLUMN media_distribution.publish_intent_at; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.media_distribution.publish_intent_at IS 'Set BEFORE the external provider call is issued, so a crash between intent and response is reconcilable.';


--
-- Name: COLUMN media_distribution.provider_idempotency_key; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.media_distribution.provider_idempotency_key IS 'Idempotency key sent to the provider; must be stable across retries of the same publish intent.';


--
-- Name: COLUMN media_distribution.reconciliation_required; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.media_distribution.reconciliation_required IS 'true when the outcome of an external call is unknown (timeout / crash / UNKNOWN_RESULT) and must be reconciled before any retry.';


--
-- Name: media_distribution_attempt; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.media_distribution_attempt (
    id character(26) NOT NULL,
    distribution_id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    merchant_id character(26) NOT NULL,
    attempt_no integer NOT NULL,
    status text NOT NULL,
    worker_id text,
    error_code text,
    error_message text,
    request_id text,
    started_at timestamp with time zone NOT NULL,
    finished_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    generation bigint DEFAULT 0 NOT NULL,
    idempotency_key text,
    external_request_id text,
    external_status text,
    result_payload jsonb,
    adapter_name text,
    CONSTRAINT media_distribution_attempt_attempt_no_check CHECK ((attempt_no >= 1)),
    CONSTRAINT media_distribution_attempt_status_check CHECK ((status = ANY (ARRAY['PROCESSING'::text, 'SUCCEEDED'::text, 'FAILED'::text, 'TIMEOUT'::text, 'UNKNOWN'::text, 'FENCED'::text])))
);

ALTER TABLE ONLY public.media_distribution_attempt FORCE ROW LEVEL SECURITY;


--
-- Name: COLUMN media_distribution_attempt.generation; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.media_distribution_attempt.generation IS 'media_distribution.generation the attempt was started under; FENCED means the worker lost the fence.';


--
-- Name: COLUMN media_distribution_attempt.result_payload; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.media_distribution_attempt.result_payload IS 'Adapter/provider result snapshot (mock adapters only; no real provider credentials or payload secrets).';


--
-- Name: media_growth_insight; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.media_growth_insight (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    merchant_id character(26) NOT NULL,
    insight_type text NOT NULL,
    severity text NOT NULL,
    entity_type text NOT NULL,
    entity_id text NOT NULL,
    rule_code text NOT NULL,
    rule_version text NOT NULL,
    title text NOT NULL,
    summary text NOT NULL,
    evidence jsonb DEFAULT '{}'::jsonb NOT NULL,
    metric_snapshot jsonb DEFAULT '{}'::jsonb NOT NULL,
    status text DEFAULT 'OPEN'::text NOT NULL,
    action_note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT media_growth_insight_severity_check CHECK ((severity = ANY (ARRAY['INFO'::text, 'LOW'::text, 'MEDIUM'::text, 'HIGH'::text]))),
    CONSTRAINT media_growth_insight_status_check CHECK ((status = ANY (ARRAY['OPEN'::text, 'ACKNOWLEDGED'::text, 'ACTIONED'::text, 'DISMISSED'::text])))
);

ALTER TABLE ONLY public.media_growth_insight FORCE ROW LEVEL SECURITY;


--
-- Name: media_lead; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.media_lead (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    merchant_id character(26) NOT NULL,
    display_name text,
    contact_email text,
    contact_phone text,
    consent_status text DEFAULT 'UNKNOWN'::text NOT NULL,
    consent_source text,
    consent_at timestamp with time zone,
    status text DEFAULT 'NEW'::text NOT NULL,
    source_channel_account_id character(26),
    source_asset_id character(26),
    source_campaign_id character(26),
    source_tracking_link_id character(26),
    first_seen_at timestamp with time zone NOT NULL,
    last_seen_at timestamp with time zone NOT NULL,
    converted_order_no text,
    assigned_to text,
    retention_until date,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    expired_at timestamp with time zone,
    anonymized_at timestamp with time zone,
    retention_policy_id character(26),
    CONSTRAINT media_lead_consent_contact_chk CHECK (((consent_status = 'CONSENTED'::text) OR ((contact_email IS NULL) AND (contact_phone IS NULL)))),
    CONSTRAINT media_lead_consent_status_check CHECK ((consent_status = ANY (ARRAY['CONSENTED'::text, 'WITHDRAWN'::text, 'UNKNOWN'::text]))),
    CONSTRAINT media_lead_status_check CHECK ((status = ANY (ARRAY['NEW'::text, 'CONTACTED'::text, 'QUALIFIED'::text, 'CONVERTED'::text, 'LOST'::text])))
);

ALTER TABLE ONLY public.media_lead FORCE ROW LEVEL SECURITY;


--
-- Name: COLUMN media_lead.retention_until; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.media_lead.retention_until IS 'NULL unless MEDIA_LEAD_RETENTION_DAYS is configured (pending business decision; no default retention period is invented).';


--
-- Name: COLUMN media_lead.expired_at; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.media_lead.expired_at IS 'Set by the retention job when the policy marks the lead expired (purge_mode=MARK_EXPIRED).';


--
-- Name: COLUMN media_lead.anonymized_at; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.media_lead.anonymized_at IS 'Set by the retention job when contact PII was anonymized (purge_mode=ANONYMIZE).';


--
-- Name: COLUMN media_lead.retention_policy_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.media_lead.retention_policy_id IS 'Logical reference to media_lead_retention_policy.id (no FK: policy rows are merchant-scoped configuration and may be recreated).';


--
-- Name: media_lead_activity; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.media_lead_activity (
    id character(26) NOT NULL,
    lead_id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    merchant_id character(26) NOT NULL,
    activity_type text NOT NULL,
    note text,
    actor_id text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT media_lead_activity_activity_type_check CHECK ((activity_type = ANY (ARRAY['NOTE'::text, 'STATUS_CHANGE'::text, 'ASSIGNMENT'::text, 'CONTACT'::text, 'CONVERSION'::text])))
);

ALTER TABLE ONLY public.media_lead_activity FORCE ROW LEVEL SECURITY;


--
-- Name: media_lead_retention_policy; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.media_lead_retention_policy (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    merchant_id character(26) NOT NULL,
    retention_days integer,
    purge_mode text DEFAULT 'MARK_EXPIRED'::text NOT NULL,
    enabled boolean DEFAULT false NOT NULL,
    decision_status text DEFAULT 'PENDING_BUSINESS_DECISION'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT media_lead_retention_policy_purge_mode_check CHECK ((purge_mode = ANY (ARRAY['MARK_EXPIRED'::text, 'ANONYMIZE'::text]))),
    CONSTRAINT media_lead_retention_policy_retention_days_check CHECK (((retention_days IS NULL) OR (retention_days > 0)))
);

ALTER TABLE ONLY public.media_lead_retention_policy FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE media_lead_retention_policy; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.media_lead_retention_policy IS 'Per (tenant, merchant) lead retention policy. Disabled + PENDING_BUSINESS_DECISION by default: no retention period is invented without business sign-off.';


--
-- Name: COLUMN media_lead_retention_policy.decision_status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.media_lead_retention_policy.decision_status IS 'Free text by design (no CHECK in the taskbook); seeded with PENDING_BUSINESS_DECISION. A CHECK constraint is a follow-up decision.';


--
-- Name: media_order_attribution; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.media_order_attribution (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    merchant_id character(26) NOT NULL,
    order_no text NOT NULL,
    order_id character(26),
    model text NOT NULL,
    attributed_revenue_minor bigint NOT NULL,
    currency character(3) DEFAULT 'CNY'::bpchar NOT NULL,
    touch_ids text[] DEFAULT '{}'::text[] NOT NULL,
    computed_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT media_order_attribution_attributed_revenue_minor_check CHECK ((attributed_revenue_minor >= 0)),
    CONSTRAINT media_order_attribution_currency_check CHECK ((currency ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT media_order_attribution_model_check CHECK ((model = ANY (ARRAY['FIRST_TOUCH'::text, 'LAST_TOUCH'::text, 'LINEAR'::text])))
);

ALTER TABLE ONLY public.media_order_attribution FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE media_order_attribution; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.media_order_attribution IS 'Attribution results per order/model. order_no is the authoritative customer_order business key (no FK); attributed_revenue_minor is copied from customer_order.amount_minor. Media never writes to order/payment tables.';


--
-- Name: media_tracking_link; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.media_tracking_link (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    merchant_id character(26) NOT NULL,
    campaign_id character(26),
    slug text NOT NULL,
    destination_path text NOT NULL,
    utm_source text,
    utm_medium text,
    utm_campaign text,
    utm_content text,
    channel_account_id character(26),
    asset_id character(26),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone,
    is_active boolean DEFAULT true NOT NULL,
    click_count bigint DEFAULT 0 NOT NULL,
    last_click_at timestamp with time zone,
    CONSTRAINT media_tracking_link_destination_path_check CHECK (((destination_path = '/'::text) OR ((destination_path ~ '^/[A-Za-z0-9._~/%+-]*$'::text) AND (destination_path !~ '^//'::text) AND (destination_path !~ '\.\.'::text)))),
    CONSTRAINT media_tracking_link_slug_check CHECK ((slug ~ '^[0-9a-z]{10}$'::text))
);

ALTER TABLE ONLY public.media_tracking_link FORCE ROW LEVEL SECURITY;


--
-- Name: COLUMN media_tracking_link.expires_at; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.media_tracking_link.expires_at IS 'NULL = never expires. A public redirect must fail closed when expires_at < now() or is_active = false.';


--
-- Name: COLUMN media_tracking_link.click_count; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.media_tracking_link.click_count IS 'Best-effort counter maintained by the public redirect path; authoritative facts stay in media_traffic_event.';


--
-- Name: media_traffic_event; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.media_traffic_event (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    merchant_id character(26) NOT NULL,
    event_type text NOT NULL,
    source_type text NOT NULL,
    channel_account_id character(26),
    asset_id character(26),
    distribution_id character(26),
    campaign_id character(26),
    tracking_link_id character(26),
    visitor_ref text,
    occurred_at timestamp with time zone NOT NULL,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT media_traffic_event_event_type_check CHECK ((event_type = ANY (ARRAY['IMPRESSION'::text, 'CLICK'::text, 'VISIT'::text]))),
    CONSTRAINT media_traffic_event_source_type_check CHECK ((source_type = ANY (ARRAY['MOCK_ADAPTER'::text, 'GCOS_STORE'::text, 'INTERNAL'::text])))
);

ALTER TABLE ONLY public.media_traffic_event FORCE ROW LEVEL SECURITY;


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
    billing_period_key text,
    applied_renewal_keys jsonb DEFAULT '[]'::jsonb NOT NULL,
    CONSTRAINT merchant_subscription_applied_renewal_keys_chk CHECK ((jsonb_typeof(applied_renewal_keys) = 'array'::text)),
    CONSTRAINT merchant_subscription_billing_period_key_chk CHECK (((billing_period_key IS NULL) OR ((length(billing_period_key) >= 1) AND (length(billing_period_key) <= 64)))),
    CONSTRAINT merchant_subscription_entitlements_check CHECK ((jsonb_typeof(entitlements) = 'array'::text)),
    CONSTRAINT merchant_subscription_expiry_ck CHECK (((expires_at IS NULL) OR (expires_at > effective_from))),
    CONSTRAINT merchant_subscription_features_check CHECK ((jsonb_typeof(features) = 'array'::text)),
    CONSTRAINT merchant_subscription_plan_id_check CHECK (((length(plan_id) >= 1) AND (length(plan_id) <= 64))),
    CONSTRAINT merchant_subscription_plan_version_check CHECK (((length(plan_version) >= 1) AND (length(plan_version) <= 32))),
    CONSTRAINT merchant_subscription_state_phase33_chk CHECK ((state = ANY (ARRAY['TRIALING'::text, 'ACTIVE'::text, 'PAUSED'::text, 'EXPIRED'::text, 'CANCELED'::text, 'RENEWING'::text, 'PAST_DUE'::text, 'GRACE_PERIOD'::text]))),
    CONSTRAINT merchant_subscription_usage_limits_check CHECK ((jsonb_typeof(usage_limits) = 'object'::text))
);

ALTER TABLE ONLY public.merchant_subscription FORCE ROW LEVEL SECURITY;


--
-- Name: COLUMN merchant_subscription.billing_period_key; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.merchant_subscription.billing_period_key IS 'Phase33 INTERNAL_SIMULATION: last billing period whose entitlement grant was applied (YYYY-MM). Not a charge.';


--
-- Name: COLUMN merchant_subscription.applied_renewal_keys; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.merchant_subscription.applied_renewal_keys IS 'Phase33 INTERNAL_SIMULATION: event idempotency keys already consumed; replay is a no-op.';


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
    event_key text,
    CONSTRAINT merchant_subscription_event_actor_ref_check CHECK (((length(actor_ref) >= 1) AND (length(actor_ref) <= 120))),
    CONSTRAINT merchant_subscription_event_event_key_chk CHECK (((event_key IS NULL) OR ((length(event_key) >= 1) AND (length(event_key) <= 120)))),
    CONSTRAINT merchant_subscription_event_event_phase33_chk CHECK ((event = ANY (ARRAY['CREATE'::text, 'ACTIVATE'::text, 'PAUSE'::text, 'RESUME'::text, 'CANCEL'::text, 'EXPIRE'::text, 'RENEW_START'::text, 'RENEW_SUCCEEDED'::text, 'RENEW_FAILED'::text, 'ENTER_GRACE'::text, 'SUSPEND'::text, 'RESUME_FROM_GRACE'::text, 'UPGRADE'::text, 'DOWNGRADE'::text]))),
    CONSTRAINT merchant_subscription_event_from_state_phase33_chk CHECK (((from_state IS NULL) OR (from_state = ANY (ARRAY['TRIALING'::text, 'ACTIVE'::text, 'PAUSED'::text, 'EXPIRED'::text, 'CANCELED'::text, 'RENEWING'::text, 'PAST_DUE'::text, 'GRACE_PERIOD'::text])))),
    CONSTRAINT merchant_subscription_event_to_state_phase33_chk CHECK ((to_state = ANY (ARRAY['TRIALING'::text, 'ACTIVE'::text, 'PAUSED'::text, 'EXPIRED'::text, 'CANCELED'::text, 'RENEWING'::text, 'PAST_DUE'::text, 'GRACE_PERIOD'::text])))
);

ALTER TABLE ONLY public.merchant_subscription_event FORCE ROW LEVEL SECURITY;


--
-- Name: COLUMN merchant_subscription_event.event_key; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.merchant_subscription_event.event_key IS 'Phase33 renewal event idempotency key; UNIQUE(tenant_id,event_key), NULL for legacy rows.';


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

ALTER TABLE ONLY public.ops_audit_entry FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE ops_audit_entry; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.ops_audit_entry IS '0066: append-only; actor_scope=PLATFORM rows are readable/writable only by database role gcos_platform_app. gcos_app may write/read non-PLATFORM rows only.';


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

ALTER TABLE ONLY public.ops_dispute FORCE ROW LEVEL SECURITY;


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

ALTER TABLE ONLY public.ops_dispute_evidence FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE ops_dispute_evidence; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.ops_dispute_evidence IS 'Append-only ops dispute evidence. 0056: FORCE RLS via parent-dispute visibility.';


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
-- Name: ops_outbox_delivery_attempt; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ops_outbox_delivery_attempt (
    id character(26) NOT NULL,
    entry_id character(26) NOT NULL,
    attempt_no integer NOT NULL,
    generation bigint NOT NULL,
    worker_owner text NOT NULL,
    idempotency_key text NOT NULL,
    sink_name text,
    status text NOT NULL,
    external_ref text,
    error_code text,
    error_message text,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ops_outbox_delivery_attempt_attempt_no_check CHECK ((attempt_no >= 1)),
    CONSTRAINT ops_outbox_delivery_attempt_idempotency_key_check CHECK (((length(idempotency_key) >= 1) AND (length(idempotency_key) <= 200))),
    CONSTRAINT ops_outbox_delivery_attempt_status_check CHECK ((status = ANY (ARRAY['IN_PROGRESS'::text, 'SUCCEEDED'::text, 'FAILED'::text, 'UNKNOWN'::text, 'FENCED'::text]))),
    CONSTRAINT ops_outbox_delivery_attempt_worker_owner_check CHECK (((length(worker_owner) >= 1) AND (length(worker_owner) <= 200)))
);


--
-- Name: TABLE ops_outbox_delivery_attempt; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.ops_outbox_delivery_attempt IS 'Per-attempt delivery trail for ops_outbox_entry (0061). One row per worker attempt; IN_PROGRESS -> terminal only; DELETE forbidden by trigger.';


--
-- Name: COLUMN ops_outbox_delivery_attempt.generation; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.ops_outbox_delivery_attempt.generation IS 'ops_outbox_entry.generation observed by the worker when the attempt started (fencing token).';


--
-- Name: COLUMN ops_outbox_delivery_attempt.status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.ops_outbox_delivery_attempt.status IS 'IN_PROGRESS -> SUCCEEDED | FAILED | UNKNOWN | FENCED. FENCED = the worker lost the lease (generation/lease CAS failed).';


--
-- Name: ops_platform_setting; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ops_platform_setting (
    key text NOT NULL,
    value text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by text NOT NULL,
    CONSTRAINT ops_platform_setting_key_check CHECK (((length(key) >= 1) AND (length(key) <= 128)))
);

ALTER TABLE ONLY public.ops_platform_setting FORCE ROW LEVEL SECURITY;


--
-- Name: ops_platform_user; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ops_platform_user (
    id text NOT NULL,
    email text NOT NULL,
    display_name text DEFAULT ''::text NOT NULL,
    role text NOT NULL,
    status text DEFAULT 'ACTIVE'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    CONSTRAINT ops_platform_user_id_check CHECK (((length(id) >= 1) AND (length(id) <= 128))),
    CONSTRAINT ops_platform_user_role_check CHECK ((role = ANY (ARRAY['PLATFORM_OWNER'::text, 'PLATFORM_ADMIN'::text, 'PLATFORM_SUPPORT'::text, 'PLATFORM_VIEWER'::text, 'PLATFORM_SRE'::text]))),
    CONSTRAINT ops_platform_user_status_check CHECK ((status = ANY (ARRAY['ACTIVE'::text, 'SUSPENDED'::text])))
);

ALTER TABLE ONLY public.ops_platform_user FORCE ROW LEVEL SECURITY;


--
-- Name: ops_sla_event; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ops_sla_event (
    id character(26) NOT NULL,
    instance_id character(26) NOT NULL,
    tenant_id character(26),
    event_type text NOT NULL,
    detail jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ops_sla_event_event_type_check CHECK ((event_type = ANY (ARRAY['STARTED'::text, 'WARNED'::text, 'BREACHED'::text, 'ESCALATED'::text, 'PAUSED'::text, 'RESUMED'::text, 'MET'::text, 'CANCELLED'::text])))
);

ALTER TABLE ONLY public.ops_sla_event FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE ops_sla_event; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.ops_sla_event IS 'Append-only SLA lifecycle events (STARTED/WARNED/BREACHED/ESCALATED/PAUSED/RESUMED/MET/CANCELLED).';


--
-- Name: ops_sla_instance; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ops_sla_instance (
    id character(26) NOT NULL,
    rule_id character(26) NOT NULL,
    rule_code text NOT NULL,
    rule_version integer NOT NULL,
    business_type text NOT NULL,
    business_ref text NOT NULL,
    tenant_id character(26),
    status text DEFAULT 'RUNNING'::text NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    due_at timestamp with time zone,
    paused_at timestamp with time zone,
    paused_total_seconds bigint DEFAULT 0 NOT NULL,
    warned_at timestamp with time zone,
    breached_at timestamp with time zone,
    escalated_at timestamp with time zone,
    completed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ops_sla_instance_paused_total_seconds_check CHECK ((paused_total_seconds >= 0)),
    CONSTRAINT ops_sla_instance_status_check CHECK ((status = ANY (ARRAY['RUNNING'::text, 'PAUSED'::text, 'WARNED'::text, 'BREACHED'::text, 'MET'::text, 'CANCELLED'::text])))
);

ALTER TABLE ONLY public.ops_sla_instance FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE ops_sla_instance; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.ops_sla_instance IS 'One SLA clock per business entity (rule_code+business_type+business_ref unique). Pause/resume adjusts due_at.';


--
-- Name: ops_sla_rule; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ops_sla_rule (
    id character(26) NOT NULL,
    code text NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    business_type text NOT NULL,
    trigger_event text NOT NULL,
    duration_seconds integer,
    pause_allowed boolean DEFAULT false NOT NULL,
    priority text DEFAULT 'MEDIUM'::text NOT NULL,
    warn_ratio numeric(4,3) DEFAULT 0.800 NOT NULL,
    escalation_role text,
    enabled boolean DEFAULT false NOT NULL,
    decision_status text DEFAULT 'PENDING_BUSINESS_DECISION'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ops_sla_rule_decision_status_check CHECK ((decision_status = ANY (ARRAY['APPROVED'::text, 'PENDING_BUSINESS_DECISION'::text]))),
    CONSTRAINT ops_sla_rule_duration_seconds_check CHECK (((duration_seconds IS NULL) OR (duration_seconds > 0))),
    CONSTRAINT ops_sla_rule_priority_check CHECK ((priority = ANY (ARRAY['LOW'::text, 'MEDIUM'::text, 'HIGH'::text, 'URGENT'::text]))),
    CONSTRAINT ops_sla_rule_version_check CHECK ((version >= 1)),
    CONSTRAINT ops_sla_rule_warn_ratio_check CHECK (((warn_ratio > (0)::numeric) AND (warn_ratio <= (1)::numeric)))
);

ALTER TABLE ONLY public.ops_sla_rule FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE ops_sla_rule; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.ops_sla_rule IS 'SLA rule definitions (versioned). Seeded disabled with decision_status=PENDING_BUSINESS_DECISION: no time limits are invented without business sign-off.';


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

ALTER TABLE ONLY public.order_access FORCE ROW LEVEL SECURITY;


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
-- Name: platform_feature_flag; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.platform_feature_flag (
    id character(26) NOT NULL,
    key text NOT NULL,
    description text NOT NULL,
    module text NOT NULL,
    kind text NOT NULL,
    default_enabled boolean DEFAULT false NOT NULL,
    state text NOT NULL,
    version integer NOT NULL,
    effective_from timestamp with time zone,
    expires_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by text NOT NULL,
    updated_by text NOT NULL,
    submitted_by text,
    approved_by text,
    approved_role text,
    approved_at timestamp with time zone,
    CONSTRAINT platform_feature_flag_approval_chk CHECK (((state = 'PENDING_APPROVAL'::text) = (submitted_by IS NOT NULL))),
    CONSTRAINT platform_feature_flag_dates_chk CHECK (((expires_at IS NULL) OR (effective_from IS NULL) OR (expires_at > effective_from))),
    CONSTRAINT platform_feature_flag_default_enabled_check CHECK ((default_enabled = false)),
    CONSTRAINT platform_feature_flag_description_check CHECK (((length(description) >= 1) AND (length(description) <= 500))),
    CONSTRAINT platform_feature_flag_key_check CHECK ((key ~ '^[a-z0-9_.:-]{1,128}$'::text)),
    CONSTRAINT platform_feature_flag_kind_check CHECK ((kind = ANY (ARRAY['BOOLEAN'::text, 'ROLLOUT_PERCENT'::text, 'KILL_SWITCH'::text]))),
    CONSTRAINT platform_feature_flag_module_check CHECK ((module = ANY (ARRAY['CHECKOUT'::text, 'PAYMENT'::text, 'PROVIDER'::text, 'FEE'::text, 'WEBSITE'::text, 'ONBOARDING'::text, 'OPS'::text]))),
    CONSTRAINT platform_feature_flag_state_check CHECK ((state = ANY (ARRAY['DRAFT'::text, 'PENDING_APPROVAL'::text, 'ENABLED'::text, 'DISABLED'::text, 'ARCHIVED'::text]))),
    CONSTRAINT platform_feature_flag_version_check CHECK ((version >= 1))
);

ALTER TABLE ONLY public.platform_feature_flag FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE platform_feature_flag; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.platform_feature_flag IS 'ADM-006 feature flag HEAD/history. default_enabled is constraint-enforced FALSE; every committed mutation increments version.';


--
-- Name: platform_feature_flag_event; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.platform_feature_flag_event (
    id character(26) NOT NULL,
    flag_id character(26) NOT NULL,
    flag_version integer NOT NULL,
    event text NOT NULL,
    from_state text NOT NULL,
    to_state text NOT NULL,
    actor_id text NOT NULL,
    actor_role text NOT NULL,
    approver_id text,
    approver_role text,
    reason text NOT NULL,
    evidence_ref text,
    request_id character(26) NOT NULL,
    occurred_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT platform_feature_flag_event_event_check CHECK ((event = ANY (ARRAY['CREATE'::text, 'SUBMIT'::text, 'APPROVE'::text, 'REJECT'::text, 'ENABLE'::text, 'DISABLE'::text, 'ROLLBACK'::text, 'ARCHIVE'::text, 'EVALUATE'::text]))),
    CONSTRAINT platform_feature_flag_event_flag_version_check CHECK ((flag_version >= 1)),
    CONSTRAINT platform_feature_flag_event_from_state_check CHECK ((from_state = ANY (ARRAY['DRAFT'::text, 'PENDING_APPROVAL'::text, 'ENABLED'::text, 'DISABLED'::text, 'ARCHIVED'::text]))),
    CONSTRAINT platform_feature_flag_event_to_state_check CHECK ((to_state = ANY (ARRAY['DRAFT'::text, 'PENDING_APPROVAL'::text, 'ENABLED'::text, 'DISABLED'::text, 'ARCHIVED'::text])))
);

ALTER TABLE ONLY public.platform_feature_flag_event FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE platform_feature_flag_event; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.platform_feature_flag_event IS 'Append-only ADM-006 audit history. INSERT/SELECT only for gcos_app; update/delete blocked by trigger.';


--
-- Name: platform_feature_flag_scope; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.platform_feature_flag_scope (
    id character(26) NOT NULL,
    flag_id character(26) NOT NULL,
    flag_version integer NOT NULL,
    environment text,
    country_code text,
    tenant_id character(26),
    provider_code text,
    module text,
    enabled boolean NOT NULL,
    rollout_percent integer,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT platform_feature_flag_scope_country_code_check CHECK ((country_code ~ '^[A-Z]{2}$'::text)),
    CONSTRAINT platform_feature_flag_scope_environment_check CHECK ((environment = ANY (ARRAY['development'::text, 'preproduction'::text, 'production'::text]))),
    CONSTRAINT platform_feature_flag_scope_flag_version_check CHECK ((flag_version >= 1)),
    CONSTRAINT platform_feature_flag_scope_module_check CHECK ((module = ANY (ARRAY['CHECKOUT'::text, 'PAYMENT'::text, 'PROVIDER'::text, 'FEE'::text, 'WEBSITE'::text, 'ONBOARDING'::text, 'OPS'::text]))),
    CONSTRAINT platform_feature_flag_scope_provider_code_check CHECK (((provider_code IS NULL) OR ((length(provider_code) >= 1) AND (length(provider_code) <= 64)))),
    CONSTRAINT platform_feature_flag_scope_rollout_percent_check CHECK (((rollout_percent IS NULL) OR ((rollout_percent >= 0) AND (rollout_percent <= 100))))
);

ALTER TABLE ONLY public.platform_feature_flag_scope FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE platform_feature_flag_scope; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.platform_feature_flag_scope IS 'ADM-006 five-dimension scope (environment/country/tenant/provider/module). NULL dimension means wildcard; most specific match wins.';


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
-- Name: provider_webhook_audit; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.provider_webhook_audit (
    id character(26) NOT NULL,
    provider_id text NOT NULL,
    provider_event_id text NOT NULL,
    event_type text NOT NULL,
    tenant_id character(26),
    signature_verified boolean NOT NULL,
    duplicate boolean NOT NULL,
    processing_status text NOT NULL,
    associated_payment_reference text,
    payload_sha256 character(64) NOT NULL,
    authoritative boolean DEFAULT false NOT NULL,
    observed_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT provider_webhook_audit_authoritative_check CHECK ((authoritative = false)),
    CONSTRAINT provider_webhook_audit_event_type_check CHECK (((length(event_type) >= 1) AND (length(event_type) <= 128))),
    CONSTRAINT provider_webhook_audit_payload_sha256_check CHECK ((payload_sha256 ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT provider_webhook_audit_processing_status_check CHECK ((processing_status = ANY (ARRAY['SIGNATURE_REJECTED'::text, 'TENANT_UNRESOLVED'::text, 'RECORDED_PENDING_REVIEW'::text, 'DUPLICATE_SUPPRESSED'::text]))),
    CONSTRAINT provider_webhook_audit_provider_event_id_check CHECK (((length(provider_event_id) >= 1) AND (length(provider_event_id) <= 512))),
    CONSTRAINT provider_webhook_audit_provider_id_check CHECK ((provider_id ~ '^[a-z0-9_.-]{1,64}$'::text))
);

ALTER TABLE ONLY public.provider_webhook_audit FORCE ROW LEVEL SECURITY;


--
-- Name: TABLE provider_webhook_audit; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.provider_webhook_audit IS 'Append-only provider webhook intake audit. OBSERVATION_ONLY, authoritative=FALSE constraint. Tenant + fail-closed dual-GUC platform RLS. Separate from 0036 provider_webhook_event.';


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
-- Name: quota_reservation; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.quota_reservation (
    id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    metric text NOT NULL,
    billing_period text NOT NULL,
    quantity integer NOT NULL,
    state text NOT NULL,
    idempotency_key text NOT NULL,
    business_ref text,
    correlation_id text,
    source text DEFAULT 'SERVER_AUTHORITATIVE'::text NOT NULL,
    quota_limit integer NOT NULL,
    plan_id text,
    subscription_id text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    decided_at timestamp with time zone,
    CONSTRAINT quota_reservation_billing_period_check CHECK (((length(billing_period) >= 1) AND (length(billing_period) <= 64))),
    CONSTRAINT quota_reservation_idempotency_key_check CHECK (((length(idempotency_key) >= 1) AND (length(idempotency_key) <= 200))),
    CONSTRAINT quota_reservation_metric_check CHECK ((metric ~ '^[a-z0-9_.:-]{1,64}$'::text)),
    CONSTRAINT quota_reservation_quantity_check CHECK (((quantity > 0) AND (quantity <= 1000000))),
    CONSTRAINT quota_reservation_quota_limit_check CHECK ((quota_limit >= 0)),
    CONSTRAINT quota_reservation_state_check CHECK ((state = ANY (ARRAY['RESERVED'::text, 'CONFIRMED'::text, 'RELEASED'::text, 'EXPIRED'::text])))
);

ALTER TABLE ONLY public.quota_reservation FORCE ROW LEVEL SECURITY;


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
-- Name: fee_snapshot fee_snapshot_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fee_snapshot
    ADD CONSTRAINT fee_snapshot_pkey PRIMARY KEY (snapshot_key);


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
-- Name: file_security_event file_security_event_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.file_security_event
    ADD CONSTRAINT file_security_event_pkey PRIMARY KEY (id);


--
-- Name: finance_governance_decision_guard finance_governance_decision_guard_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_governance_decision_guard
    ADD CONSTRAINT finance_governance_decision_guard_pkey PRIMARY KEY (application_id);


--
-- Name: finance_governance_period_guard finance_governance_period_guard_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_governance_period_guard
    ADD CONSTRAINT finance_governance_period_guard_pkey PRIMARY KEY (period, state);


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
-- Name: gcos_internal_definer_owner_reassign gcos_internal_definer_owner_reassign_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gcos_internal_definer_owner_reassign
    ADD CONSTRAINT gcos_internal_definer_owner_reassign_pkey PRIMARY KEY (func_oid);


--
-- Name: gcos_tenant_context_seal gcos_tenant_context_seal_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gcos_tenant_context_seal
    ADD CONSTRAINT gcos_tenant_context_seal_pkey PRIMARY KEY (singleton);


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
-- Name: media_analytics_daily media_analytics_daily_key_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_analytics_daily
    ADD CONSTRAINT media_analytics_daily_key_uq UNIQUE (tenant_id, day, channel_account_id, asset_id, source_type);


--
-- Name: media_analytics_daily media_analytics_daily_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_analytics_daily
    ADD CONSTRAINT media_analytics_daily_pkey PRIMARY KEY (id);


--
-- Name: media_asset media_asset_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_asset
    ADD CONSTRAINT media_asset_pkey PRIMARY KEY (id);


--
-- Name: media_asset_version media_asset_version_asset_version_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_asset_version
    ADD CONSTRAINT media_asset_version_asset_version_uq UNIQUE (asset_id, version_no);


--
-- Name: media_asset_version media_asset_version_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_asset_version
    ADD CONSTRAINT media_asset_version_pkey PRIMARY KEY (id);


--
-- Name: media_attribution_touch media_attribution_touch_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_attribution_touch
    ADD CONSTRAINT media_attribution_touch_pkey PRIMARY KEY (id);


--
-- Name: media_campaign media_campaign_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_campaign
    ADD CONSTRAINT media_campaign_pkey PRIMARY KEY (id);


--
-- Name: media_channel_account media_channel_account_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_channel_account
    ADD CONSTRAINT media_channel_account_pkey PRIMARY KEY (id);


--
-- Name: media_channel_provider media_channel_provider_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_channel_provider
    ADD CONSTRAINT media_channel_provider_pkey PRIMARY KEY (code);


--
-- Name: media_distribution_attempt media_distribution_attempt_dist_attempt_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_distribution_attempt
    ADD CONSTRAINT media_distribution_attempt_dist_attempt_uq UNIQUE (distribution_id, attempt_no);


--
-- Name: media_distribution_attempt media_distribution_attempt_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_distribution_attempt
    ADD CONSTRAINT media_distribution_attempt_pkey PRIMARY KEY (id);


--
-- Name: media_distribution media_distribution_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_distribution
    ADD CONSTRAINT media_distribution_pkey PRIMARY KEY (id);


--
-- Name: media_distribution media_distribution_tenant_idempotency_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_distribution
    ADD CONSTRAINT media_distribution_tenant_idempotency_uq UNIQUE (tenant_id, idempotency_key);


--
-- Name: media_growth_insight media_growth_insight_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_growth_insight
    ADD CONSTRAINT media_growth_insight_pkey PRIMARY KEY (id);


--
-- Name: media_lead_activity media_lead_activity_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_lead_activity
    ADD CONSTRAINT media_lead_activity_pkey PRIMARY KEY (id);


--
-- Name: media_lead media_lead_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_lead
    ADD CONSTRAINT media_lead_pkey PRIMARY KEY (id);


--
-- Name: media_lead_retention_policy media_lead_retention_policy_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_lead_retention_policy
    ADD CONSTRAINT media_lead_retention_policy_pkey PRIMARY KEY (id);


--
-- Name: media_lead_retention_policy media_lead_retention_policy_tenant_merchant_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_lead_retention_policy
    ADD CONSTRAINT media_lead_retention_policy_tenant_merchant_uq UNIQUE (tenant_id, merchant_id);


--
-- Name: media_order_attribution media_order_attribution_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_order_attribution
    ADD CONSTRAINT media_order_attribution_pkey PRIMARY KEY (id);


--
-- Name: media_order_attribution media_order_attribution_tenant_order_model_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_order_attribution
    ADD CONSTRAINT media_order_attribution_tenant_order_model_uq UNIQUE (tenant_id, order_no, model);


--
-- Name: media_tracking_link media_tracking_link_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_tracking_link
    ADD CONSTRAINT media_tracking_link_pkey PRIMARY KEY (id);


--
-- Name: media_tracking_link media_tracking_link_slug_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_tracking_link
    ADD CONSTRAINT media_tracking_link_slug_key UNIQUE (slug);


--
-- Name: media_traffic_event media_traffic_event_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_traffic_event
    ADD CONSTRAINT media_traffic_event_pkey PRIMARY KEY (id);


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
-- Name: merchant_subscription_event merchant_subscription_event_tenant_event_key_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merchant_subscription_event
    ADD CONSTRAINT merchant_subscription_event_tenant_event_key_uq UNIQUE (tenant_id, event_key);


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
-- Name: ops_outbox_delivery_attempt ops_outbox_delivery_attempt_entry_attempt_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_outbox_delivery_attempt
    ADD CONSTRAINT ops_outbox_delivery_attempt_entry_attempt_uq UNIQUE (entry_id, attempt_no);


--
-- Name: ops_outbox_delivery_attempt ops_outbox_delivery_attempt_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_outbox_delivery_attempt
    ADD CONSTRAINT ops_outbox_delivery_attempt_pkey PRIMARY KEY (id);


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
-- Name: ops_platform_setting ops_platform_setting_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_platform_setting
    ADD CONSTRAINT ops_platform_setting_pkey PRIMARY KEY (key);


--
-- Name: ops_platform_user ops_platform_user_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_platform_user
    ADD CONSTRAINT ops_platform_user_pkey PRIMARY KEY (id);


--
-- Name: ops_sla_event ops_sla_event_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_sla_event
    ADD CONSTRAINT ops_sla_event_pkey PRIMARY KEY (id);


--
-- Name: ops_sla_instance ops_sla_instance_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_sla_instance
    ADD CONSTRAINT ops_sla_instance_pkey PRIMARY KEY (id);


--
-- Name: ops_sla_instance ops_sla_instance_rule_code_business_type_business_ref_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_sla_instance
    ADD CONSTRAINT ops_sla_instance_rule_code_business_type_business_ref_key UNIQUE (rule_code, business_type, business_ref);


--
-- Name: ops_sla_rule ops_sla_rule_code_version_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_sla_rule
    ADD CONSTRAINT ops_sla_rule_code_version_key UNIQUE (code, version);


--
-- Name: ops_sla_rule ops_sla_rule_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_sla_rule
    ADD CONSTRAINT ops_sla_rule_pkey PRIMARY KEY (id);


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
-- Name: platform_feature_flag_event platform_feature_flag_event_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_feature_flag_event
    ADD CONSTRAINT platform_feature_flag_event_pkey PRIMARY KEY (id);


--
-- Name: platform_feature_flag platform_feature_flag_id_version_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_feature_flag
    ADD CONSTRAINT platform_feature_flag_id_version_uq UNIQUE (id, version);


--
-- Name: platform_feature_flag platform_feature_flag_key_version_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_feature_flag
    ADD CONSTRAINT platform_feature_flag_key_version_uq UNIQUE (key, version);


--
-- Name: platform_feature_flag platform_feature_flag_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_feature_flag
    ADD CONSTRAINT platform_feature_flag_pkey PRIMARY KEY (id);


--
-- Name: platform_feature_flag_scope platform_feature_flag_scope_dedupe_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_feature_flag_scope
    ADD CONSTRAINT platform_feature_flag_scope_dedupe_uq UNIQUE NULLS NOT DISTINCT (flag_id, flag_version, environment, country_code, tenant_id, provider_code, module);


--
-- Name: platform_feature_flag_scope platform_feature_flag_scope_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_feature_flag_scope
    ADD CONSTRAINT platform_feature_flag_scope_pkey PRIMARY KEY (id);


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
-- Name: provider_webhook_audit provider_webhook_audit_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.provider_webhook_audit
    ADD CONSTRAINT provider_webhook_audit_pkey PRIMARY KEY (id);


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
-- Name: quota_reservation quota_reservation_idem_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quota_reservation
    ADD CONSTRAINT quota_reservation_idem_uq UNIQUE (tenant_id, idempotency_key);


--
-- Name: quota_reservation quota_reservation_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quota_reservation
    ADD CONSTRAINT quota_reservation_pkey PRIMARY KEY (id);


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
-- Name: customer_order_idempotency_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX customer_order_idempotency_uq ON public.customer_order USING btree (tenant_id, buyer_email, product_id, idempotency_key) WHERE (idempotency_key IS NOT NULL);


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
-- Name: fee_snapshot_currency_time_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fee_snapshot_currency_time_idx ON public.fee_snapshot USING btree (currency, calculated_at DESC);


--
-- Name: fee_snapshot_order_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fee_snapshot_order_idx ON public.fee_snapshot USING btree (order_id, calculated_at DESC) WHERE (order_id IS NOT NULL);


--
-- Name: fee_snapshot_tenant_time_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fee_snapshot_tenant_time_idx ON public.fee_snapshot USING btree (tenant_id, calculated_at DESC, snapshot_key);


--
-- Name: file_object_final_key_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX file_object_final_key_uq ON public.file_object USING btree (final_object_key) WHERE (final_object_key IS NOT NULL);


--
-- Name: file_security_event_download_denied_file_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX file_security_event_download_denied_file_idx ON public.file_security_event USING btree (file_id, created_at DESC) WHERE (event_type = 'DOWNLOAD_DENIED'::text);


--
-- Name: file_security_event_download_denied_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX file_security_event_download_denied_idx ON public.file_security_event USING btree (tenant_id, created_at DESC) WHERE (event_type = 'DOWNLOAD_DENIED'::text);


--
-- Name: file_security_event_file_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX file_security_event_file_idx ON public.file_security_event USING btree (file_id, created_at DESC);


--
-- Name: file_security_event_request_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX file_security_event_request_idx ON public.file_security_event USING btree (request_id) WHERE (request_id IS NOT NULL);


--
-- Name: file_security_event_tenant_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX file_security_event_tenant_idx ON public.file_security_event USING btree (tenant_id, created_at DESC);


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
-- Name: media_analytics_daily_tenant_day_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX media_analytics_daily_tenant_day_idx ON public.media_analytics_daily USING btree (tenant_id, day DESC);


--
-- Name: media_asset_tags_gin_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX media_asset_tags_gin_idx ON public.media_asset USING gin (tags);


--
-- Name: media_asset_tenant_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX media_asset_tenant_status_idx ON public.media_asset USING btree (tenant_id, status);


--
-- Name: media_asset_version_tenant_file_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX media_asset_version_tenant_file_idx ON public.media_asset_version USING btree (tenant_id, file_id);


--
-- Name: media_attribution_touch_first_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX media_attribution_touch_first_uq ON public.media_attribution_touch USING btree (tenant_id, visitor_ref) WHERE is_first_touch;


--
-- Name: media_attribution_touch_tenant_visitor_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX media_attribution_touch_tenant_visitor_idx ON public.media_attribution_touch USING btree (tenant_id, visitor_ref, occurred_at);


--
-- Name: media_campaign_tenant_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX media_campaign_tenant_created_idx ON public.media_campaign USING btree (tenant_id, created_at DESC);


--
-- Name: media_channel_account_external_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX media_channel_account_external_uq ON public.media_channel_account USING btree (tenant_id, provider_code, external_account_ref) WHERE ((deleted_at IS NULL) AND (external_account_ref IS NOT NULL));


--
-- Name: media_channel_account_tenant_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX media_channel_account_tenant_idx ON public.media_channel_account USING btree (tenant_id, deleted_at);


--
-- Name: media_distribution_attempt_tenant_started_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX media_distribution_attempt_tenant_started_idx ON public.media_distribution_attempt USING btree (tenant_id, started_at DESC);


--
-- Name: media_distribution_due_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX media_distribution_due_idx ON public.media_distribution USING btree (status, next_attempt_at) WHERE (status = ANY (ARRAY['QUEUED'::text, 'RETRY_WAIT'::text]));


--
-- Name: media_distribution_generation_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX media_distribution_generation_idx ON public.media_distribution USING btree (id, generation);


--
-- Name: media_distribution_lease_expiry_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX media_distribution_lease_expiry_idx ON public.media_distribution USING btree (lease_until) WHERE (status = 'PROCESSING'::text);


--
-- Name: media_distribution_reconcile_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX media_distribution_reconcile_idx ON public.media_distribution USING btree (reconciliation_required, updated_at) WHERE reconciliation_required;


--
-- Name: media_distribution_tenant_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX media_distribution_tenant_created_idx ON public.media_distribution USING btree (tenant_id, created_at DESC);


--
-- Name: media_distribution_tenant_status_next_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX media_distribution_tenant_status_next_idx ON public.media_distribution USING btree (tenant_id, status, next_attempt_at);


--
-- Name: media_growth_insight_live_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX media_growth_insight_live_uq ON public.media_growth_insight USING btree (tenant_id, rule_code, entity_type, entity_id) WHERE (status = ANY (ARRAY['OPEN'::text, 'ACKNOWLEDGED'::text]));


--
-- Name: media_growth_insight_tenant_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX media_growth_insight_tenant_status_idx ON public.media_growth_insight USING btree (tenant_id, status, created_at DESC);


--
-- Name: media_lead_activity_tenant_lead_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX media_lead_activity_tenant_lead_idx ON public.media_lead_activity USING btree (tenant_id, lead_id, created_at DESC);


--
-- Name: media_lead_retention_policy_tenant_enabled_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX media_lead_retention_policy_tenant_enabled_idx ON public.media_lead_retention_policy USING btree (tenant_id, enabled);


--
-- Name: media_lead_tenant_last_seen_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX media_lead_tenant_last_seen_idx ON public.media_lead USING btree (tenant_id, last_seen_at DESC);


--
-- Name: media_lead_tenant_order_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX media_lead_tenant_order_idx ON public.media_lead USING btree (tenant_id, converted_order_no) WHERE (converted_order_no IS NOT NULL);


--
-- Name: media_lead_tenant_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX media_lead_tenant_status_idx ON public.media_lead USING btree (tenant_id, status);


--
-- Name: media_order_attribution_tenant_model_computed_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX media_order_attribution_tenant_model_computed_idx ON public.media_order_attribution USING btree (tenant_id, model, computed_at DESC);


--
-- Name: media_tracking_link_active_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX media_tracking_link_active_idx ON public.media_tracking_link USING btree (tenant_id, is_active, expires_at);


--
-- Name: media_tracking_link_tenant_campaign_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX media_tracking_link_tenant_campaign_idx ON public.media_tracking_link USING btree (tenant_id, campaign_id);


--
-- Name: media_traffic_event_tenant_distribution_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX media_traffic_event_tenant_distribution_idx ON public.media_traffic_event USING btree (tenant_id, distribution_id);


--
-- Name: media_traffic_event_tenant_occurred_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX media_traffic_event_tenant_occurred_idx ON public.media_traffic_event USING btree (tenant_id, occurred_at);


--
-- Name: media_traffic_event_tenant_type_source_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX media_traffic_event_tenant_type_source_idx ON public.media_traffic_event USING btree (tenant_id, event_type, source_type);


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
-- Name: ops_outbox_delivery_attempt_entry_started_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ops_outbox_delivery_attempt_entry_started_idx ON public.ops_outbox_delivery_attempt USING btree (entry_id, started_at DESC);


--
-- Name: ops_outbox_delivery_attempt_in_progress_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ops_outbox_delivery_attempt_in_progress_idx ON public.ops_outbox_delivery_attempt USING btree (entry_id) WHERE (status = 'IN_PROGRESS'::text);


--
-- Name: ops_outbox_delivery_attempt_worker_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ops_outbox_delivery_attempt_worker_idx ON public.ops_outbox_delivery_attempt USING btree (worker_owner, started_at DESC);


--
-- Name: ops_outbox_due_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ops_outbox_due_idx ON public.ops_outbox_entry USING btree (status, lease_until_ms, created_at);


--
-- Name: ops_outbox_due_v2_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ops_outbox_due_v2_idx ON public.ops_outbox_entry USING btree (status, next_attempt_at_ms, lease_until_ms, created_at);


--
-- Name: ops_outbox_fencing_v3_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ops_outbox_fencing_v3_idx ON public.ops_outbox_entry USING btree (id, lease_owner, generation);


--
-- Name: ops_outbox_pending_due_v3_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ops_outbox_pending_due_v3_idx ON public.ops_outbox_entry USING btree (lease_until_ms, next_attempt_at_ms, created_at) WHERE (status = 'PENDING'::text);


--
-- Name: ops_outbox_scope_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ops_outbox_scope_idx ON public.ops_outbox_entry USING btree (scope, principal_id);


--
-- Name: ops_platform_user_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ops_platform_user_status_idx ON public.ops_platform_user USING btree (status) WHERE (deleted_at IS NULL);


--
-- Name: ops_sla_event_instance_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ops_sla_event_instance_idx ON public.ops_sla_event USING btree (instance_id, created_at);


--
-- Name: ops_sla_instance_due_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ops_sla_instance_due_idx ON public.ops_sla_instance USING btree (status, due_at);


--
-- Name: ops_sla_instance_tenant_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ops_sla_instance_tenant_idx ON public.ops_sla_instance USING btree (tenant_id, status);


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
-- Name: platform_feature_flag_event_flag_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX platform_feature_flag_event_flag_idx ON public.platform_feature_flag_event USING btree (flag_id, occurred_at DESC);


--
-- Name: platform_feature_flag_key_head_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX platform_feature_flag_key_head_idx ON public.platform_feature_flag USING btree (key, version DESC);


--
-- Name: platform_feature_flag_module_state_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX platform_feature_flag_module_state_idx ON public.platform_feature_flag USING btree (module, state, version DESC);


--
-- Name: platform_feature_flag_scope_flag_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX platform_feature_flag_scope_flag_idx ON public.platform_feature_flag_scope USING btree (flag_id, flag_version);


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
-- Name: provider_webhook_audit_event_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX provider_webhook_audit_event_idx ON public.provider_webhook_audit USING btree (provider_id, provider_event_id, created_at);


--
-- Name: provider_webhook_audit_tenant_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX provider_webhook_audit_tenant_idx ON public.provider_webhook_audit USING btree (tenant_id, observed_at DESC);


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
-- Name: quota_reservation_active_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX quota_reservation_active_idx ON public.quota_reservation USING btree (tenant_id, metric, billing_period, state) WHERE (state = 'RESERVED'::text);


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
-- Name: file_security_event file_security_event_append_only_trg; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER file_security_event_append_only_trg BEFORE DELETE OR UPDATE ON public.file_security_event FOR EACH ROW EXECUTE FUNCTION public.gcos_file_security_event_append_only();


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
-- Name: media_asset_version media_asset_version_file_guard_trg; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER media_asset_version_file_guard_trg BEFORE INSERT OR UPDATE ON public.media_asset_version FOR EACH ROW EXECUTE FUNCTION public.gcos_media_asset_version_file_guard();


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
-- Name: ops_outbox_delivery_attempt ops_outbox_delivery_attempt_guard_trg; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER ops_outbox_delivery_attempt_guard_trg BEFORE DELETE OR UPDATE ON public.ops_outbox_delivery_attempt FOR EACH ROW EXECUTE FUNCTION public.gcos_ops_outbox_delivery_attempt_guard();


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
-- Name: platform_feature_flag_event platform_feature_flag_event_append_only; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER platform_feature_flag_event_append_only BEFORE DELETE OR UPDATE ON public.platform_feature_flag_event FOR EACH ROW EXECUTE FUNCTION public.gcos_phase1_append_only_guard();


--
-- Name: provider_transaction_binding provider_transaction_binding_append_only; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER provider_transaction_binding_append_only BEFORE DELETE OR UPDATE ON public.provider_transaction_binding FOR EACH ROW EXECUTE FUNCTION public.gcos_phase1_append_only_guard();


--
-- Name: provider_webhook_audit provider_webhook_audit_append_only; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER provider_webhook_audit_append_only BEFORE DELETE OR UPDATE ON public.provider_webhook_audit FOR EACH ROW EXECUTE FUNCTION public.gcos_phase1_append_only_guard();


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
-- Name: fee_snapshot fee_snapshot_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fee_snapshot
    ADD CONSTRAINT fee_snapshot_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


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
-- Name: media_analytics_daily media_analytics_daily_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_analytics_daily
    ADD CONSTRAINT media_analytics_daily_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: media_asset media_asset_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_asset
    ADD CONSTRAINT media_asset_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: media_asset_version media_asset_version_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_asset_version
    ADD CONSTRAINT media_asset_version_asset_id_fkey FOREIGN KEY (asset_id) REFERENCES public.media_asset(id);


--
-- Name: media_asset_version media_asset_version_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_asset_version
    ADD CONSTRAINT media_asset_version_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: media_attribution_touch media_attribution_touch_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_attribution_touch
    ADD CONSTRAINT media_attribution_touch_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: media_campaign media_campaign_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_campaign
    ADD CONSTRAINT media_campaign_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: media_channel_account media_channel_account_provider_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_channel_account
    ADD CONSTRAINT media_channel_account_provider_code_fkey FOREIGN KEY (provider_code) REFERENCES public.media_channel_provider(code);


--
-- Name: media_channel_account media_channel_account_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_channel_account
    ADD CONSTRAINT media_channel_account_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: media_distribution media_distribution_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_distribution
    ADD CONSTRAINT media_distribution_asset_id_fkey FOREIGN KEY (asset_id) REFERENCES public.media_asset(id);


--
-- Name: media_distribution_attempt media_distribution_attempt_distribution_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_distribution_attempt
    ADD CONSTRAINT media_distribution_attempt_distribution_id_fkey FOREIGN KEY (distribution_id) REFERENCES public.media_distribution(id);


--
-- Name: media_distribution_attempt media_distribution_attempt_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_distribution_attempt
    ADD CONSTRAINT media_distribution_attempt_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: media_distribution media_distribution_campaign_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_distribution
    ADD CONSTRAINT media_distribution_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES public.media_campaign(id);


--
-- Name: media_distribution media_distribution_channel_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_distribution
    ADD CONSTRAINT media_distribution_channel_account_id_fkey FOREIGN KEY (channel_account_id) REFERENCES public.media_channel_account(id);


--
-- Name: media_distribution media_distribution_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_distribution
    ADD CONSTRAINT media_distribution_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: media_growth_insight media_growth_insight_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_growth_insight
    ADD CONSTRAINT media_growth_insight_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: media_lead_activity media_lead_activity_lead_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_lead_activity
    ADD CONSTRAINT media_lead_activity_lead_id_fkey FOREIGN KEY (lead_id) REFERENCES public.media_lead(id);


--
-- Name: media_lead_activity media_lead_activity_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_lead_activity
    ADD CONSTRAINT media_lead_activity_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: media_lead_retention_policy media_lead_retention_policy_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_lead_retention_policy
    ADD CONSTRAINT media_lead_retention_policy_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: media_lead media_lead_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_lead
    ADD CONSTRAINT media_lead_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: media_order_attribution media_order_attribution_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_order_attribution
    ADD CONSTRAINT media_order_attribution_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: media_tracking_link media_tracking_link_campaign_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_tracking_link
    ADD CONSTRAINT media_tracking_link_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES public.media_campaign(id);


--
-- Name: media_tracking_link media_tracking_link_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_tracking_link
    ADD CONSTRAINT media_tracking_link_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: media_traffic_event media_traffic_event_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_traffic_event
    ADD CONSTRAINT media_traffic_event_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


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
-- Name: ops_outbox_delivery_attempt ops_outbox_delivery_attempt_entry_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_outbox_delivery_attempt
    ADD CONSTRAINT ops_outbox_delivery_attempt_entry_id_fkey FOREIGN KEY (entry_id) REFERENCES public.ops_outbox_entry(id);


--
-- Name: ops_sla_event ops_sla_event_instance_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_sla_event
    ADD CONSTRAINT ops_sla_event_instance_id_fkey FOREIGN KEY (instance_id) REFERENCES public.ops_sla_instance(id);


--
-- Name: ops_sla_instance ops_sla_instance_rule_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_sla_instance
    ADD CONSTRAINT ops_sla_instance_rule_id_fkey FOREIGN KEY (rule_id) REFERENCES public.ops_sla_rule(id);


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
-- Name: platform_feature_flag_event platform_feature_flag_event_flag_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_feature_flag_event
    ADD CONSTRAINT platform_feature_flag_event_flag_id_fkey FOREIGN KEY (flag_id) REFERENCES public.platform_feature_flag(id);


--
-- Name: platform_feature_flag_scope platform_feature_flag_scope_flag_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_feature_flag_scope
    ADD CONSTRAINT platform_feature_flag_scope_flag_fk FOREIGN KEY (flag_id, flag_version) REFERENCES public.platform_feature_flag(id, version);


--
-- Name: platform_feature_flag_scope platform_feature_flag_scope_flag_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_feature_flag_scope
    ADD CONSTRAINT platform_feature_flag_scope_flag_id_fkey FOREIGN KEY (flag_id) REFERENCES public.platform_feature_flag(id);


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
-- Name: quota_reservation quota_reservation_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quota_reservation
    ADD CONSTRAINT quota_reservation_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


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

CREATE POLICY account_lifecycle_audit_tenant_isolation ON public.account_lifecycle_audit USING ((((tenant_id = (public.gcos_tenant_id())::text) AND (user_id = (public.gcos_user_id())::text)) OR (CURRENT_USER = 'gcos_platform_app'::name))) WITH CHECK ((((tenant_id = (public.gcos_tenant_id())::text) AND (user_id = (public.gcos_user_id())::text)) OR (CURRENT_USER = 'gcos_platform_app'::name)));


--
-- Name: account_lifecycle account_lifecycle_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY account_lifecycle_tenant_isolation ON public.account_lifecycle USING ((((tenant_id = (public.gcos_tenant_id())::text) AND (user_id = (public.gcos_user_id())::text)) OR (CURRENT_USER = 'gcos_platform_app'::name))) WITH CHECK ((((tenant_id = (public.gcos_tenant_id())::text) AND (user_id = (public.gcos_user_id())::text)) OR (CURRENT_USER = 'gcos_platform_app'::name)));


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
-- Name: fee_snapshot; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.fee_snapshot ENABLE ROW LEVEL SECURITY;

--
-- Name: fee_snapshot fee_snapshot_scope_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY fee_snapshot_scope_isolation ON public.fee_snapshot USING ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND (CURRENT_USER = 'gcos_platform_app'::name)))) WITH CHECK ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND (CURRENT_USER = 'gcos_platform_app'::name))));


--
-- Name: file_object; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.file_object ENABLE ROW LEVEL SECURITY;

--
-- Name: file_object file_object_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY file_object_isolation ON public.file_object USING ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26))) WITH CHECK ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26)));


--
-- Name: file_security_event; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.file_security_event ENABLE ROW LEVEL SECURITY;

--
-- Name: file_security_event file_security_event_insert_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY file_security_event_insert_isolation ON public.file_security_event FOR INSERT WITH CHECK (((tenant_id = public.gcos_tenant_id()) OR (CURRENT_USER = 'gcos_platform_app'::name)));


--
-- Name: file_security_event file_security_event_tenant_platform_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY file_security_event_tenant_platform_isolation ON public.file_security_event FOR SELECT USING (((tenant_id = public.gcos_tenant_id()) OR (CURRENT_USER = 'gcos_platform_app'::name)));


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
-- Name: media_analytics_daily; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.media_analytics_daily ENABLE ROW LEVEL SECURITY;

--
-- Name: media_analytics_daily media_analytics_daily_tenant_platform_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY media_analytics_daily_tenant_platform_isolation ON public.media_analytics_daily USING (((tenant_id = public.gcos_tenant_id()) OR (CURRENT_USER = 'gcos_platform_app'::name))) WITH CHECK (((tenant_id = public.gcos_tenant_id()) OR (CURRENT_USER = 'gcos_platform_app'::name)));


--
-- Name: media_asset; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.media_asset ENABLE ROW LEVEL SECURITY;

--
-- Name: media_asset media_asset_tenant_platform_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY media_asset_tenant_platform_isolation ON public.media_asset USING (((tenant_id = public.gcos_tenant_id()) OR (CURRENT_USER = 'gcos_platform_app'::name))) WITH CHECK (((tenant_id = public.gcos_tenant_id()) OR (CURRENT_USER = 'gcos_platform_app'::name)));


--
-- Name: media_asset_version; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.media_asset_version ENABLE ROW LEVEL SECURITY;

--
-- Name: media_asset_version media_asset_version_tenant_platform_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY media_asset_version_tenant_platform_isolation ON public.media_asset_version USING (((tenant_id = public.gcos_tenant_id()) OR (CURRENT_USER = 'gcos_platform_app'::name))) WITH CHECK (((tenant_id = public.gcos_tenant_id()) OR (CURRENT_USER = 'gcos_platform_app'::name)));


--
-- Name: media_attribution_touch; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.media_attribution_touch ENABLE ROW LEVEL SECURITY;

--
-- Name: media_attribution_touch media_attribution_touch_tenant_platform_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY media_attribution_touch_tenant_platform_isolation ON public.media_attribution_touch USING (((tenant_id = public.gcos_tenant_id()) OR (CURRENT_USER = 'gcos_platform_app'::name))) WITH CHECK (((tenant_id = public.gcos_tenant_id()) OR (CURRENT_USER = 'gcos_platform_app'::name)));


--
-- Name: media_campaign; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.media_campaign ENABLE ROW LEVEL SECURITY;

--
-- Name: media_campaign media_campaign_tenant_platform_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY media_campaign_tenant_platform_isolation ON public.media_campaign USING (((tenant_id = public.gcos_tenant_id()) OR (CURRENT_USER = 'gcos_platform_app'::name))) WITH CHECK (((tenant_id = public.gcos_tenant_id()) OR (CURRENT_USER = 'gcos_platform_app'::name)));


--
-- Name: media_channel_account; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.media_channel_account ENABLE ROW LEVEL SECURITY;

--
-- Name: media_channel_account media_channel_account_tenant_platform_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY media_channel_account_tenant_platform_isolation ON public.media_channel_account USING (((tenant_id = public.gcos_tenant_id()) OR (CURRENT_USER = 'gcos_platform_app'::name))) WITH CHECK (((tenant_id = public.gcos_tenant_id()) OR (CURRENT_USER = 'gcos_platform_app'::name)));


--
-- Name: media_channel_provider; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.media_channel_provider ENABLE ROW LEVEL SECURITY;

--
-- Name: media_channel_provider media_channel_provider_read_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY media_channel_provider_read_all ON public.media_channel_provider FOR SELECT USING (((CURRENT_USER = 'gcos_platform_app'::name) OR ((NULLIF(current_setting('app.tenant_id'::text, true), ''::text) IS NOT NULL) AND (enabled = true))));


--
-- Name: media_distribution; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.media_distribution ENABLE ROW LEVEL SECURITY;

--
-- Name: media_distribution_attempt; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.media_distribution_attempt ENABLE ROW LEVEL SECURITY;

--
-- Name: media_distribution_attempt media_distribution_attempt_tenant_platform_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY media_distribution_attempt_tenant_platform_isolation ON public.media_distribution_attempt USING (((tenant_id = public.gcos_tenant_id()) OR (CURRENT_USER = 'gcos_platform_app'::name))) WITH CHECK (((tenant_id = public.gcos_tenant_id()) OR (CURRENT_USER = 'gcos_platform_app'::name)));


--
-- Name: media_distribution media_distribution_tenant_platform_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY media_distribution_tenant_platform_isolation ON public.media_distribution USING (((tenant_id = public.gcos_tenant_id()) OR (CURRENT_USER = 'gcos_platform_app'::name) OR (CURRENT_USER = 'gcos_quota_definer_owner'::name))) WITH CHECK (((tenant_id = public.gcos_tenant_id()) OR (CURRENT_USER = 'gcos_platform_app'::name) OR (CURRENT_USER = 'gcos_quota_definer_owner'::name)));


--
-- Name: media_growth_insight; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.media_growth_insight ENABLE ROW LEVEL SECURITY;

--
-- Name: media_growth_insight media_growth_insight_tenant_platform_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY media_growth_insight_tenant_platform_isolation ON public.media_growth_insight USING (((tenant_id = public.gcos_tenant_id()) OR (CURRENT_USER = 'gcos_platform_app'::name))) WITH CHECK (((tenant_id = public.gcos_tenant_id()) OR (CURRENT_USER = 'gcos_platform_app'::name)));


--
-- Name: media_lead; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.media_lead ENABLE ROW LEVEL SECURITY;

--
-- Name: media_lead_activity; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.media_lead_activity ENABLE ROW LEVEL SECURITY;

--
-- Name: media_lead_activity media_lead_activity_tenant_platform_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY media_lead_activity_tenant_platform_isolation ON public.media_lead_activity USING (((tenant_id = public.gcos_tenant_id()) OR (CURRENT_USER = 'gcos_platform_app'::name))) WITH CHECK (((tenant_id = public.gcos_tenant_id()) OR (CURRENT_USER = 'gcos_platform_app'::name)));


--
-- Name: media_lead_retention_policy; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.media_lead_retention_policy ENABLE ROW LEVEL SECURITY;

--
-- Name: media_lead_retention_policy media_lead_retention_policy_tenant_platform_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY media_lead_retention_policy_tenant_platform_isolation ON public.media_lead_retention_policy USING (((tenant_id = public.gcos_tenant_id()) OR (CURRENT_USER = 'gcos_platform_app'::name))) WITH CHECK (((tenant_id = public.gcos_tenant_id()) OR (CURRENT_USER = 'gcos_platform_app'::name)));


--
-- Name: media_lead media_lead_tenant_platform_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY media_lead_tenant_platform_isolation ON public.media_lead USING (((tenant_id = public.gcos_tenant_id()) OR (CURRENT_USER = 'gcos_platform_app'::name))) WITH CHECK (((tenant_id = public.gcos_tenant_id()) OR (CURRENT_USER = 'gcos_platform_app'::name)));


--
-- Name: media_order_attribution; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.media_order_attribution ENABLE ROW LEVEL SECURITY;

--
-- Name: media_order_attribution media_order_attribution_tenant_platform_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY media_order_attribution_tenant_platform_isolation ON public.media_order_attribution USING (((tenant_id = public.gcos_tenant_id()) OR (CURRENT_USER = 'gcos_platform_app'::name))) WITH CHECK (((tenant_id = public.gcos_tenant_id()) OR (CURRENT_USER = 'gcos_platform_app'::name)));


--
-- Name: media_tracking_link; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.media_tracking_link ENABLE ROW LEVEL SECURITY;

--
-- Name: media_tracking_link media_tracking_link_tenant_platform_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY media_tracking_link_tenant_platform_isolation ON public.media_tracking_link USING (((tenant_id = public.gcos_tenant_id()) OR (CURRENT_USER = 'gcos_platform_app'::name))) WITH CHECK (((tenant_id = public.gcos_tenant_id()) OR (CURRENT_USER = 'gcos_platform_app'::name)));


--
-- Name: media_traffic_event; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.media_traffic_event ENABLE ROW LEVEL SECURITY;

--
-- Name: media_traffic_event media_traffic_event_tenant_platform_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY media_traffic_event_tenant_platform_isolation ON public.media_traffic_event USING (((tenant_id = public.gcos_tenant_id()) OR (CURRENT_USER = 'gcos_platform_app'::name))) WITH CHECK (((tenant_id = public.gcos_tenant_id()) OR (CURRENT_USER = 'gcos_platform_app'::name)));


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

CREATE POLICY mfa_recovery_request_tenant_isolation ON public.mfa_recovery_request USING (((tenant_id = public.gcos_tenant_id()) OR (CURRENT_USER = 'gcos_platform_app'::name))) WITH CHECK (((tenant_id = public.gcos_tenant_id()) OR (CURRENT_USER = 'gcos_platform_app'::name)));


--
-- Name: operation_attempt; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.operation_attempt ENABLE ROW LEVEL SECURITY;

--
-- Name: operation_control; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.operation_control ENABLE ROW LEVEL SECURITY;

--
-- Name: ops_audit_entry; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ops_audit_entry ENABLE ROW LEVEL SECURITY;

--
-- Name: ops_audit_entry ops_audit_entry_insert_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ops_audit_entry_insert_scope ON public.ops_audit_entry FOR INSERT WITH CHECK (((actor_scope <> 'PLATFORM'::text) OR (CURRENT_USER = 'gcos_platform_app'::name)));


--
-- Name: ops_audit_entry ops_audit_entry_no_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ops_audit_entry_no_delete ON public.ops_audit_entry FOR DELETE USING (false);


--
-- Name: ops_audit_entry ops_audit_entry_no_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ops_audit_entry_no_update ON public.ops_audit_entry FOR UPDATE USING (false) WITH CHECK (false);


--
-- Name: ops_audit_entry ops_audit_entry_select_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ops_audit_entry_select_scope ON public.ops_audit_entry FOR SELECT USING (((actor_scope <> 'PLATFORM'::text) OR (CURRENT_USER = 'gcos_platform_app'::name)));


--
-- Name: ops_dispute; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ops_dispute ENABLE ROW LEVEL SECURITY;

--
-- Name: ops_dispute_evidence; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ops_dispute_evidence ENABLE ROW LEVEL SECURITY;

--
-- Name: ops_dispute_evidence ops_dispute_evidence_parent_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ops_dispute_evidence_parent_isolation ON public.ops_dispute_evidence USING ((EXISTS ( SELECT 1
   FROM public.ops_dispute d
  WHERE ((d.id = ops_dispute_evidence.dispute_id) AND (((d.tenant_id IS NOT NULL) AND (d.tenant_id = (public.gcos_tenant_id())::text)) OR ((d.tenant_id IS NULL) AND (NULLIF(current_setting('app.tenant_id'::text, true), ''::text) IS NULL) AND (NULLIF(current_setting('app.user_id'::text, true), ''::text) IS NOT NULL) AND (d.buyer_ref = current_setting('app.user_id'::text, true))) OR (CURRENT_USER = 'gcos_platform_app'::name)))))) WITH CHECK ((((author_scope = ANY (ARRAY['BUYER'::text, 'MERCHANT'::text])) AND (EXISTS ( SELECT 1
   FROM public.ops_dispute d
  WHERE ((d.id = ops_dispute_evidence.dispute_id) AND (((d.tenant_id IS NOT NULL) AND (d.tenant_id = (public.gcos_tenant_id())::text)) OR ((d.tenant_id IS NULL) AND (NULLIF(current_setting('app.tenant_id'::text, true), ''::text) IS NULL) AND (NULLIF(current_setting('app.user_id'::text, true), ''::text) IS NOT NULL) AND (d.buyer_ref = current_setting('app.user_id'::text, true)))))))) OR ((author_scope = ANY (ARRAY['PLATFORM'::text, 'SYSTEM'::text])) AND (CURRENT_USER = 'gcos_platform_app'::name))));


--
-- Name: ops_dispute ops_dispute_tenant_platform_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ops_dispute_tenant_platform_isolation ON public.ops_dispute USING ((((tenant_id IS NOT NULL) AND (tenant_id = (public.gcos_tenant_id())::text)) OR ((tenant_id IS NULL) AND (NULLIF(current_setting('app.tenant_id'::text, true), ''::text) IS NULL) AND (NULLIF(current_setting('app.user_id'::text, true), ''::text) IS NOT NULL) AND (buyer_ref = current_setting('app.user_id'::text, true))) OR (CURRENT_USER = 'gcos_platform_app'::name))) WITH CHECK ((((tenant_id IS NOT NULL) AND (tenant_id = (public.gcos_tenant_id())::text)) OR ((tenant_id IS NULL) AND (NULLIF(current_setting('app.tenant_id'::text, true), ''::text) IS NULL) AND (NULLIF(current_setting('app.user_id'::text, true), ''::text) IS NOT NULL) AND (buyer_ref = current_setting('app.user_id'::text, true))) OR (CURRENT_USER = 'gcos_platform_app'::name)));


--
-- Name: ops_platform_setting; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ops_platform_setting ENABLE ROW LEVEL SECURITY;

--
-- Name: ops_platform_setting ops_platform_setting_scope_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ops_platform_setting_scope_isolation ON public.ops_platform_setting USING ((CURRENT_USER = 'gcos_platform_app'::name)) WITH CHECK ((CURRENT_USER = 'gcos_platform_app'::name));


--
-- Name: ops_platform_user; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ops_platform_user ENABLE ROW LEVEL SECURITY;

--
-- Name: ops_platform_user ops_platform_user_scope_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ops_platform_user_scope_isolation ON public.ops_platform_user USING ((CURRENT_USER = 'gcos_platform_app'::name)) WITH CHECK ((CURRENT_USER = 'gcos_platform_app'::name));


--
-- Name: ops_sla_event; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ops_sla_event ENABLE ROW LEVEL SECURITY;

--
-- Name: ops_sla_event ops_sla_event_insert_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ops_sla_event_insert_isolation ON public.ops_sla_event FOR INSERT WITH CHECK ((((tenant_id IS NOT NULL) AND (tenant_id = public.gcos_tenant_id())) OR (CURRENT_USER = 'gcos_platform_app'::name)));


--
-- Name: ops_sla_event ops_sla_event_tenant_platform_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ops_sla_event_tenant_platform_isolation ON public.ops_sla_event FOR SELECT USING ((((tenant_id IS NOT NULL) AND (tenant_id = public.gcos_tenant_id())) OR (CURRENT_USER = 'gcos_platform_app'::name)));


--
-- Name: ops_sla_instance; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ops_sla_instance ENABLE ROW LEVEL SECURITY;

--
-- Name: ops_sla_instance ops_sla_instance_tenant_platform_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ops_sla_instance_tenant_platform_isolation ON public.ops_sla_instance USING ((((tenant_id IS NOT NULL) AND (tenant_id = public.gcos_tenant_id())) OR (CURRENT_USER = 'gcos_platform_app'::name))) WITH CHECK ((((tenant_id IS NOT NULL) AND (tenant_id = public.gcos_tenant_id())) OR (CURRENT_USER = 'gcos_platform_app'::name)));


--
-- Name: ops_sla_rule; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ops_sla_rule ENABLE ROW LEVEL SECURITY;

--
-- Name: ops_sla_rule ops_sla_rule_platform_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ops_sla_rule_platform_write ON public.ops_sla_rule USING ((CURRENT_USER = 'gcos_platform_app'::name)) WITH CHECK ((CURRENT_USER = 'gcos_platform_app'::name));


--
-- Name: ops_sla_rule ops_sla_rule_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ops_sla_rule_read ON public.ops_sla_rule FOR SELECT USING ((CURRENT_USER = 'gcos_platform_app'::name));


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

CREATE POLICY ops_task_event_scope_isolation ON public.ops_task_event USING ((((scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((scope = 'PLATFORM'::text) AND (CURRENT_USER = 'gcos_platform_app'::name)))) WITH CHECK ((((scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((scope = 'PLATFORM'::text) AND (CURRENT_USER = 'gcos_platform_app'::name))));


--
-- Name: ops_task ops_task_scope_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ops_task_scope_isolation ON public.ops_task USING ((((scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((scope = 'PLATFORM'::text) AND (CURRENT_USER = 'gcos_platform_app'::name)))) WITH CHECK ((((scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((scope = 'PLATFORM'::text) AND (CURRENT_USER = 'gcos_platform_app'::name))));


--
-- Name: order_access; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.order_access ENABLE ROW LEVEL SECURITY;

--
-- Name: order_access order_access_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY order_access_tenant_isolation ON public.order_access USING (((tenant_id = public.gcos_tenant_id()) OR (CURRENT_USER = 'gcos_platform_app'::name))) WITH CHECK (((tenant_id = public.gcos_tenant_id()) OR (CURRENT_USER = 'gcos_platform_app'::name)));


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
-- Name: platform_feature_flag; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.platform_feature_flag ENABLE ROW LEVEL SECURITY;

--
-- Name: platform_feature_flag_event; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.platform_feature_flag_event ENABLE ROW LEVEL SECURITY;

--
-- Name: platform_feature_flag_event platform_feature_flag_event_scope_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY platform_feature_flag_event_scope_isolation ON public.platform_feature_flag_event USING ((CURRENT_USER = 'gcos_platform_app'::name)) WITH CHECK ((CURRENT_USER = 'gcos_platform_app'::name));


--
-- Name: platform_feature_flag_scope; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.platform_feature_flag_scope ENABLE ROW LEVEL SECURITY;

--
-- Name: platform_feature_flag platform_feature_flag_scope_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY platform_feature_flag_scope_isolation ON public.platform_feature_flag USING ((CURRENT_USER = 'gcos_platform_app'::name)) WITH CHECK ((CURRENT_USER = 'gcos_platform_app'::name));


--
-- Name: platform_feature_flag_scope platform_feature_flag_scope_scope_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY platform_feature_flag_scope_scope_isolation ON public.platform_feature_flag_scope USING ((((tenant_id IS NOT NULL) AND (tenant_id = public.gcos_tenant_id())) OR (CURRENT_USER = 'gcos_platform_app'::name))) WITH CHECK ((((tenant_id IS NOT NULL) AND (tenant_id = public.gcos_tenant_id())) OR (CURRENT_USER = 'gcos_platform_app'::name)));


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
-- Name: provider_webhook_audit; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.provider_webhook_audit ENABLE ROW LEVEL SECURITY;

--
-- Name: provider_webhook_audit provider_webhook_audit_scope_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY provider_webhook_audit_scope_isolation ON public.provider_webhook_audit USING ((((tenant_id IS NOT NULL) AND (tenant_id = public.gcos_tenant_id())) OR (CURRENT_USER = 'gcos_platform_app'::name))) WITH CHECK ((((tenant_id IS NOT NULL) AND (tenant_id = public.gcos_tenant_id())) OR (CURRENT_USER = 'gcos_platform_app'::name)));


--
-- Name: provider_webhook_event; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.provider_webhook_event ENABLE ROW LEVEL SECURITY;

--
-- Name: provider_webhook_event provider_webhook_event_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY provider_webhook_event_isolation ON public.provider_webhook_event USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: quota_reservation; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.quota_reservation ENABLE ROW LEVEL SECURITY;

--
-- Name: quota_reservation quota_reservation_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY quota_reservation_isolation ON public.quota_reservation USING (((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26)) OR (CURRENT_USER = 'gcos_platform_app'::name) OR (CURRENT_USER = 'gcos_quota_definer_owner'::name))) WITH CHECK (((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26)) OR (CURRENT_USER = 'gcos_platform_app'::name) OR (CURRENT_USER = 'gcos_quota_definer_owner'::name)));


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

CREATE POLICY reporting_metric_snapshot_isolation ON public.reporting_metric_snapshot USING ((((scope = 'MERCHANT'::text) AND (tenant_key = (public.gcos_tenant_id())::text)) OR ((scope = 'PLATFORM'::text) AND (tenant_key = 'PLATFORM'::text) AND (CURRENT_USER = 'gcos_platform_app'::name)))) WITH CHECK ((((scope = 'MERCHANT'::text) AND (tenant_key = (public.gcos_tenant_id())::text)) OR ((scope = 'PLATFORM'::text) AND (tenant_key = 'PLATFORM'::text) AND (CURRENT_USER = 'gcos_platform_app'::name))));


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

CREATE POLICY usage_event_isolation ON public.usage_event USING (((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26)) OR (CURRENT_USER = 'gcos_quota_definer_owner'::name))) WITH CHECK (((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26)) OR (CURRENT_USER = 'gcos_quota_definer_owner'::name)));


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
-- Name: SCHEMA public; Type: ACL; Schema: -; Owner: -
--

GRANT USAGE ON SCHEMA public TO gcos_app;
GRANT USAGE ON SCHEMA public TO gcos_s1_owner;
GRANT USAGE ON SCHEMA public TO gcos_platform_definer_rls;
GRANT USAGE ON SCHEMA public TO gcos_platform_definer;
GRANT USAGE ON SCHEMA public TO gcos_ops_definer;
GRANT USAGE ON SCHEMA public TO gcos_public_index_definer;
GRANT USAGE ON SCHEMA public TO gcos_financial_platform_app;
GRANT USAGE ON SCHEMA public TO gcos_refund_platform_app;
GRANT USAGE ON SCHEMA public TO gcos_commercial_v1_definer;
GRANT USAGE ON SCHEMA public TO gcos_order_binding_owner;
GRANT USAGE ON SCHEMA public TO gcos_platform_app;
GRANT USAGE ON SCHEMA public TO gcos_tenant_ctx_owner;
GRANT ALL ON SCHEMA public TO gcos_internal_definer_owner;
GRANT USAGE ON SCHEMA public TO gcos_quota_definer_owner;


--
-- Name: TYPE membership_role; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TYPE public.membership_role TO gcos_app;


--
-- Name: TYPE platform_role_name; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TYPE public.platform_role_name TO gcos_app;


--
-- Name: TYPE tenant_status; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TYPE public.tenant_status TO gcos_app;


--
-- Name: FUNCTION gcos_buyer_fulfillment_view(p_buyer_ref text, p_email_digest text, p_order_no text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_buyer_fulfillment_view(p_buyer_ref text, p_email_digest text, p_order_no text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_buyer_fulfillment_view(p_buyer_ref text, p_email_digest text, p_order_no text) TO gcos_app;


--
-- Name: FUNCTION gcos_buyer_order_list(p_buyer_ref text, p_email_digest text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_buyer_order_list(p_buyer_ref text, p_email_digest text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_buyer_order_list(p_buyer_ref text, p_email_digest text) TO gcos_app;


--
-- Name: FUNCTION gcos_buyer_order_resolve_internal(p_buyer_ref text, p_email_digest text, p_order_no text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_buyer_order_resolve_internal(p_buyer_ref text, p_email_digest text, p_order_no text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_buyer_order_resolve_internal(p_buyer_ref text, p_email_digest text, p_order_no text) TO gcos_app;


--
-- Name: FUNCTION gcos_commercial_v1_write_audit(p_payload jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_commercial_v1_write_audit(p_payload jsonb) FROM PUBLIC;


--
-- Name: FUNCTION gcos_fee_line_build(p_quote_id character, p_tenant_id character, p_pricing_at timestamp with time zone, p_region_code character, p_pricing_currency character varying, p_fee_line_ids character[]); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_fee_line_build(p_quote_id character, p_tenant_id character, p_pricing_at timestamp with time zone, p_region_code character, p_pricing_currency character varying, p_fee_line_ids character[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_fee_line_build(p_quote_id character, p_tenant_id character, p_pricing_at timestamp with time zone, p_region_code character, p_pricing_currency character varying, p_fee_line_ids character[]) TO gcos_app;


--
-- Name: FUNCTION gcos_fee_policy_guard(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_fee_policy_guard() FROM PUBLIC;


--
-- Name: FUNCTION gcos_fee_policy_require(p_token_hash text, p_permission text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_fee_policy_require(p_token_hash text, p_permission text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_fee_policy_require(p_token_hash text, p_permission text) TO gcos_app;


--
-- Name: TABLE file_object; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.file_object TO gcos_app;
GRANT SELECT ON TABLE public.file_object TO gcos_refund_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.file_object TO gcos_internal_definer_owner;


--
-- Name: FUNCTION gcos_file_scan_claim(p_owner text, p_limit integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_file_scan_claim(p_owner text, p_limit integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_file_scan_claim(p_owner text, p_limit integer) TO gcos_platform_app;


--
-- Name: FUNCTION gcos_file_security_event_append_only(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_file_security_event_append_only() FROM PUBLIC;


--
-- Name: FUNCTION gcos_financial_assert_owner_scope(p_owner_scope text, p_tenant_id text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_financial_assert_owner_scope(p_owner_scope text, p_tenant_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_financial_assert_owner_scope(p_owner_scope text, p_tenant_id text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_financial_assert_owner_scope(p_owner_scope text, p_tenant_id text) TO gcos_financial_platform_app;
GRANT ALL ON FUNCTION public.gcos_financial_assert_owner_scope(p_owner_scope text, p_tenant_id text) TO gcos_test_app;


--
-- Name: FUNCTION gcos_financial_assert_tenant(p_tenant_id text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_financial_assert_tenant(p_tenant_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_financial_assert_tenant(p_tenant_id text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_financial_assert_tenant(p_tenant_id text) TO gcos_financial_platform_app;
GRANT ALL ON FUNCTION public.gcos_financial_assert_tenant(p_tenant_id text) TO gcos_test_app;


--
-- Name: FUNCTION gcos_financial_get_event(p_tenant_id text, p_scope text, p_key text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_financial_get_event(p_tenant_id text, p_scope text, p_key text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_financial_get_event(p_tenant_id text, p_scope text, p_key text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_financial_get_event(p_tenant_id text, p_scope text, p_key text) TO gcos_financial_platform_app;


--
-- Name: FUNCTION gcos_financial_get_journal(p_tenant_id text, p_scope text, p_key text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_financial_get_journal(p_tenant_id text, p_scope text, p_key text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_financial_get_journal(p_tenant_id text, p_scope text, p_key text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_financial_get_journal(p_tenant_id text, p_scope text, p_key text) TO gcos_financial_platform_app;


--
-- Name: FUNCTION gcos_financial_get_reversal_state(p_original_journal_id text, p_currency text, p_fee_type text, p_for_update boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_financial_get_reversal_state(p_original_journal_id text, p_currency text, p_fee_type text, p_for_update boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_financial_get_reversal_state(p_original_journal_id text, p_currency text, p_fee_type text, p_for_update boolean) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_financial_get_reversal_state(p_original_journal_id text, p_currency text, p_fee_type text, p_for_update boolean) TO gcos_financial_platform_app;


--
-- Name: FUNCTION gcos_financial_idempotency_finalize(p_scope text, p_tenant_id text, p_key text, p_journal_id text, p_outcome text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_financial_idempotency_finalize(p_scope text, p_tenant_id text, p_key text, p_journal_id text, p_outcome text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_financial_idempotency_finalize(p_scope text, p_tenant_id text, p_key text, p_journal_id text, p_outcome text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_financial_idempotency_finalize(p_scope text, p_tenant_id text, p_key text, p_journal_id text, p_outcome text) TO gcos_financial_platform_app;


--
-- Name: FUNCTION gcos_financial_idempotency_get(p_scope text, p_tenant_id text, p_key text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_financial_idempotency_get(p_scope text, p_tenant_id text, p_key text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_financial_idempotency_get(p_scope text, p_tenant_id text, p_key text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_financial_idempotency_get(p_scope text, p_tenant_id text, p_key text) TO gcos_financial_platform_app;


--
-- Name: FUNCTION gcos_financial_idempotency_insert(p_payload jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_financial_idempotency_insert(p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_financial_idempotency_insert(p_payload jsonb) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_financial_idempotency_insert(p_payload jsonb) TO gcos_financial_platform_app;


--
-- Name: FUNCTION gcos_financial_immutable_guard(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_financial_immutable_guard() FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_financial_immutable_guard() TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_financial_immutable_guard() TO gcos_financial_platform_app;


--
-- Name: FUNCTION gcos_financial_observation_list_by_tenant(p_tenant_id text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_financial_observation_list_by_tenant(p_tenant_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_financial_observation_list_by_tenant(p_tenant_id text) TO gcos_app;


--
-- Name: FUNCTION gcos_financial_open_reconciliation(p_payload jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_financial_open_reconciliation(p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_financial_open_reconciliation(p_payload jsonb) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_financial_open_reconciliation(p_payload jsonb) TO gcos_financial_platform_app;


--
-- Name: FUNCTION gcos_financial_platform_list_events(p_token_hash text, p_tenant_id character, p_limit integer, p_after text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_financial_platform_list_events(p_token_hash text, p_tenant_id character, p_limit integer, p_after text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_financial_platform_list_events(p_token_hash text, p_tenant_id character, p_limit integer, p_after text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_financial_platform_list_events(p_token_hash text, p_tenant_id character, p_limit integer, p_after text) TO gcos_test_app;


--
-- Name: FUNCTION gcos_financial_platform_list_journals(p_token_hash text, p_tenant_id character, p_limit integer, p_after text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_financial_platform_list_journals(p_token_hash text, p_tenant_id character, p_limit integer, p_after text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_financial_platform_list_journals(p_token_hash text, p_tenant_id character, p_limit integer, p_after text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_financial_platform_list_journals(p_token_hash text, p_tenant_id character, p_limit integer, p_after text) TO gcos_test_app;


--
-- Name: FUNCTION gcos_financial_platform_visible(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_financial_platform_visible() FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_financial_platform_visible() TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_financial_platform_visible() TO gcos_financial_platform_app;
GRANT ALL ON FUNCTION public.gcos_financial_platform_visible() TO gcos_test_app;
GRANT ALL ON FUNCTION public.gcos_financial_platform_visible() TO gcos_refund_owner;
GRANT ALL ON FUNCTION public.gcos_financial_platform_visible() TO gcos_order_binding_owner;


--
-- Name: FUNCTION gcos_financial_post_journal(p_payload jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_financial_post_journal(p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_financial_post_journal(p_payload jsonb) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_financial_post_journal(p_payload jsonb) TO gcos_financial_platform_app;


--
-- Name: FUNCTION gcos_financial_record_event(p_payload jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_financial_record_event(p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_financial_record_event(p_payload jsonb) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_financial_record_event(p_payload jsonb) TO gcos_financial_platform_app;


--
-- Name: FUNCTION gcos_financial_record_observation(p_payload jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_financial_record_observation(p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_financial_record_observation(p_payload jsonb) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_financial_record_observation(p_payload jsonb) TO gcos_financial_platform_app;


--
-- Name: FUNCTION gcos_financial_resolve_reversal_accounts(p_payload jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_financial_resolve_reversal_accounts(p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_financial_resolve_reversal_accounts(p_payload jsonb) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_financial_resolve_reversal_accounts(p_payload jsonb) TO gcos_financial_platform_app;


--
-- Name: FUNCTION gcos_financial_transition_event(p_payload jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_financial_transition_event(p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_financial_transition_event(p_payload jsonb) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_financial_transition_event(p_payload jsonb) TO gcos_financial_platform_app;


--
-- Name: FUNCTION gcos_financial_upsert_reversal_state(p_payload jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_financial_upsert_reversal_state(p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_financial_upsert_reversal_state(p_payload jsonb) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_financial_upsert_reversal_state(p_payload jsonb) TO gcos_financial_platform_app;


--
-- Name: FUNCTION gcos_financial_write_audit(p_payload jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_financial_write_audit(p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_financial_write_audit(p_payload jsonb) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_financial_write_audit(p_payload jsonb) TO gcos_financial_platform_app;


--
-- Name: FUNCTION gcos_guest_order_trust_anchor_create(p_order_id character, p_order_no text, p_tenant_id character, p_buyer_ref text, p_created_app_user_id character, p_email_digest character, p_email_verified boolean, p_source_channel text, p_quote_id character, p_checkout_attempt_id character); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_guest_order_trust_anchor_create(p_order_id character, p_order_no text, p_tenant_id character, p_buyer_ref text, p_created_app_user_id character, p_email_digest character, p_email_verified boolean, p_source_channel text, p_quote_id character, p_checkout_attempt_id character) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_guest_order_trust_anchor_create(p_order_id character, p_order_no text, p_tenant_id character, p_buyer_ref text, p_created_app_user_id character, p_email_digest character, p_email_verified boolean, p_source_channel text, p_quote_id character, p_checkout_attempt_id character) TO gcos_app;


--
-- Name: FUNCTION gcos_guest_order_trust_anchor_immutable_guard(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_guest_order_trust_anchor_immutable_guard() FROM PUBLIC;


--
-- Name: FUNCTION gcos_guest_order_trust_anchor_lookup(p_buyer_ref text, p_order_no text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_guest_order_trust_anchor_lookup(p_buyer_ref text, p_order_no text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_guest_order_trust_anchor_lookup(p_buyer_ref text, p_order_no text) TO gcos_app;


--
-- Name: FUNCTION gcos_guest_order_trust_anchor_revoke(p_buyer_ref text, p_order_no text, p_revocation_reason text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_guest_order_trust_anchor_revoke(p_buyer_ref text, p_order_no text, p_revocation_reason text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_guest_order_trust_anchor_revoke(p_buyer_ref text, p_order_no text, p_revocation_reason text) TO gcos_app;


--
-- Name: FUNCTION gcos_identity_append_only_guard(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_identity_append_only_guard() FROM PUBLIC;


--
-- Name: FUNCTION gcos_identity_platform_review_visible(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_identity_platform_review_visible() FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_identity_platform_review_visible() TO gcos_app;


--
-- Name: FUNCTION gcos_internal_set_tenant_context(p_tenant_id text, p_user_id text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_internal_set_tenant_context(p_tenant_id text, p_user_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_internal_set_tenant_context(p_tenant_id text, p_user_id text) TO gcos_app;


--
-- Name: FUNCTION gcos_internal_tenant_context_valid(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_internal_tenant_context_valid() FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_internal_tenant_context_valid() TO gcos_app;


--
-- Name: FUNCTION gcos_media_asset_version_file_guard(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_media_asset_version_file_guard() FROM PUBLIC;


--
-- Name: FUNCTION gcos_meter_and_confirm(p_tenant_id character, p_idempotency_key text, p_event_id text, p_occurred_at timestamp with time zone); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_meter_and_confirm(p_tenant_id character, p_idempotency_key text, p_event_id text, p_occurred_at timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_meter_and_confirm(p_tenant_id character, p_idempotency_key text, p_event_id text, p_occurred_at timestamp with time zone) TO gcos_platform_app;
GRANT ALL ON FUNCTION public.gcos_meter_and_confirm(p_tenant_id character, p_idempotency_key text, p_event_id text, p_occurred_at timestamp with time zone) TO gcos_app;


--
-- Name: TABLE ops_outbox_entry; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.ops_outbox_entry TO gcos_app;
GRANT SELECT,INSERT ON TABLE public.ops_outbox_entry TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ops_outbox_entry TO gcos_internal_definer_owner;


--
-- Name: FUNCTION gcos_ops_outbox_claim(p_owner text, p_limit integer, p_now_ms bigint, p_lease_ms bigint); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_ops_outbox_claim(p_owner text, p_limit integer, p_now_ms bigint, p_lease_ms bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_ops_outbox_claim(p_owner text, p_limit integer, p_now_ms bigint, p_lease_ms bigint) TO gcos_platform_app;


--
-- Name: FUNCTION gcos_ops_outbox_claim_v2(p_owner text, p_limit integer, p_now_ms bigint, p_lease_ms bigint); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_ops_outbox_claim_v2(p_owner text, p_limit integer, p_now_ms bigint, p_lease_ms bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_ops_outbox_claim_v2(p_owner text, p_limit integer, p_now_ms bigint, p_lease_ms bigint) TO gcos_platform_app;


--
-- Name: FUNCTION gcos_ops_outbox_claim_v3(p_owner text, p_limit integer, p_now_ms bigint, p_lease_ms bigint); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_ops_outbox_claim_v3(p_owner text, p_limit integer, p_now_ms bigint, p_lease_ms bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_ops_outbox_claim_v3(p_owner text, p_limit integer, p_now_ms bigint, p_lease_ms bigint) TO gcos_platform_app;


--
-- Name: FUNCTION gcos_ops_outbox_complete_v2(p_id character, p_owner text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_ops_outbox_complete_v2(p_id character, p_owner text) FROM PUBLIC;


--
-- Name: FUNCTION gcos_ops_outbox_complete_v3(p_id character, p_owner text, p_generation bigint, p_now_ms bigint); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_ops_outbox_complete_v3(p_id character, p_owner text, p_generation bigint, p_now_ms bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_ops_outbox_complete_v3(p_id character, p_owner text, p_generation bigint, p_now_ms bigint) TO gcos_platform_app;


--
-- Name: FUNCTION gcos_ops_outbox_dead_letter_v3(p_id character, p_owner text, p_generation bigint, p_error text, p_now_ms bigint); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_ops_outbox_dead_letter_v3(p_id character, p_owner text, p_generation bigint, p_error text, p_now_ms bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_ops_outbox_dead_letter_v3(p_id character, p_owner text, p_generation bigint, p_error text, p_now_ms bigint) TO gcos_platform_app;


--
-- Name: FUNCTION gcos_ops_outbox_delivery_attempt_guard(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_ops_outbox_delivery_attempt_guard() FROM PUBLIC;


--
-- Name: FUNCTION gcos_ops_outbox_fail_v2(p_id character, p_owner text, p_error text, p_backoff_ms bigint, p_max_attempts integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_ops_outbox_fail_v2(p_id character, p_owner text, p_error text, p_backoff_ms bigint, p_max_attempts integer) FROM PUBLIC;


--
-- Name: FUNCTION gcos_ops_outbox_fail_v3(p_id character, p_owner text, p_generation bigint, p_error text, p_backoff_ms bigint, p_max_attempts integer, p_now_ms bigint); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_ops_outbox_fail_v3(p_id character, p_owner text, p_generation bigint, p_error text, p_backoff_ms bigint, p_max_attempts integer, p_now_ms bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_ops_outbox_fail_v3(p_id character, p_owner text, p_generation bigint, p_error text, p_backoff_ms bigint, p_max_attempts integer, p_now_ms bigint) TO gcos_platform_app;


--
-- Name: FUNCTION gcos_ops_outbox_mark(p_id character, p_status text, p_error text, p_max_attempts integer, p_owner text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_ops_outbox_mark(p_id character, p_status text, p_error text, p_max_attempts integer, p_owner text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_ops_outbox_mark(p_id character, p_status text, p_error text, p_max_attempts integer, p_owner text) TO gcos_platform_app;


--
-- Name: FUNCTION gcos_ops_outbox_renew_v3(p_id character, p_owner text, p_generation bigint, p_now_ms bigint, p_lease_ms bigint); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_ops_outbox_renew_v3(p_id character, p_owner text, p_generation bigint, p_now_ms bigint, p_lease_ms bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_ops_outbox_renew_v3(p_id character, p_owner text, p_generation bigint, p_now_ms bigint, p_lease_ms bigint) TO gcos_platform_app;


--
-- Name: FUNCTION gcos_ops_outbox_replay(p_id character); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_ops_outbox_replay(p_id character) FROM PUBLIC;


--
-- Name: FUNCTION gcos_ops_outbox_replay_v3(p_id character, p_reason text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_ops_outbox_replay_v3(p_id character, p_reason text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_ops_outbox_replay_v3(p_id character, p_reason text) TO gcos_platform_app;


--
-- Name: FUNCTION gcos_order_access_resolve(p_order_no text, p_token_hash character); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_order_access_resolve(p_order_no text, p_token_hash character) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_order_access_resolve(p_order_no text, p_token_hash character) TO gcos_app;


--
-- Name: FUNCTION gcos_order_binding_get_v1(p_tenant_id text, p_order_id text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_order_binding_get_v1(p_tenant_id text, p_order_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_order_binding_get_v1(p_tenant_id text, p_order_id text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_order_binding_get_v1(p_tenant_id text, p_order_id text) TO gcos_test_app;


--
-- Name: FUNCTION gcos_order_binding_insert_v1(p_payload jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_order_binding_insert_v1(p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_order_binding_insert_v1(p_payload jsonb) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_order_binding_insert_v1(p_payload jsonb) TO gcos_test_app;


--
-- Name: FUNCTION gcos_order_binding_reject_mutation(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_order_binding_reject_mutation() FROM PUBLIC;


--
-- Name: FUNCTION gcos_order_binding_verify_v1(p_token_hash text, p_tenant_id text, p_order_id text, p_evidence_sha256 text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_order_binding_verify_v1(p_token_hash text, p_tenant_id text, p_order_id text, p_evidence_sha256 text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_order_binding_verify_v1(p_token_hash text, p_tenant_id text, p_order_id text, p_evidence_sha256 text) TO gcos_refund_platform_app;


--
-- Name: FUNCTION gcos_pay_ei_append_only_guard(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_pay_ei_append_only_guard() FROM PUBLIC;


--
-- Name: TABLE alert_outbox; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.alert_outbox TO gcos_app;
GRANT SELECT,UPDATE ON TABLE public.alert_outbox TO gcos_platform_definer_rls;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.alert_outbox TO gcos_internal_definer_owner;


--
-- Name: FUNCTION gcos_pay_ei_claim_alert(p_alert_id text, p_worker_id text, p_now_ms bigint, p_lease_ms bigint); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_pay_ei_claim_alert(p_alert_id text, p_worker_id text, p_now_ms bigint, p_lease_ms bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_pay_ei_claim_alert(p_alert_id text, p_worker_id text, p_now_ms bigint, p_lease_ms bigint) TO gcos_app;


--
-- Name: TABLE worker_task; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.worker_task TO gcos_app;
GRANT SELECT,UPDATE ON TABLE public.worker_task TO gcos_platform_definer_rls;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.worker_task TO gcos_internal_definer_owner;


--
-- Name: FUNCTION gcos_pay_ei_claim_task(p_task_id text, p_worker_id text, p_now_ms bigint, p_lease_ms bigint); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_pay_ei_claim_task(p_task_id text, p_worker_id text, p_now_ms bigint, p_lease_ms bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_pay_ei_claim_task(p_task_id text, p_worker_id text, p_now_ms bigint, p_lease_ms bigint) TO gcos_app;


--
-- Name: FUNCTION gcos_pay_ei_complete_task(p_task_id text, p_worker_id text, p_generation integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_pay_ei_complete_task(p_task_id text, p_worker_id text, p_generation integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_pay_ei_complete_task(p_task_id text, p_worker_id text, p_generation integer) TO gcos_app;


--
-- Name: FUNCTION gcos_pay_ei_fail_task(p_task_id text, p_worker_id text, p_generation integer, p_error text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_pay_ei_fail_task(p_task_id text, p_worker_id text, p_generation integer, p_error text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_pay_ei_fail_task(p_task_id text, p_worker_id text, p_generation integer, p_error text) TO gcos_app;


--
-- Name: TABLE payment_operation; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.payment_operation TO gcos_app;
GRANT SELECT,UPDATE ON TABLE public.payment_operation TO gcos_platform_definer_rls;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.payment_operation TO gcos_internal_definer_owner;


--
-- Name: COLUMN payment_operation.status; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(status) ON TABLE public.payment_operation TO gcos_app;


--
-- Name: COLUMN payment_operation.side_effect_status; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(side_effect_status) ON TABLE public.payment_operation TO gcos_app;


--
-- Name: COLUMN payment_operation.updated_at_ms; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(updated_at_ms) ON TABLE public.payment_operation TO gcos_app;


--
-- Name: FUNCTION gcos_pay_ei_get_operation(p_operation_id text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_pay_ei_get_operation(p_operation_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_pay_ei_get_operation(p_operation_id text) TO gcos_app;


--
-- Name: FUNCTION gcos_pay_ei_list_due_alerts(p_now_ms bigint, p_limit integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_pay_ei_list_due_alerts(p_now_ms bigint, p_limit integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_pay_ei_list_due_alerts(p_now_ms bigint, p_limit integer) TO gcos_app;


--
-- Name: FUNCTION gcos_pay_ei_list_due_tasks(p_now_ms bigint, p_limit integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_pay_ei_list_due_tasks(p_now_ms bigint, p_limit integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_pay_ei_list_due_tasks(p_now_ms bigint, p_limit integer) TO gcos_app;


--
-- Name: FUNCTION gcos_pay_ei_list_unknown_operations(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_pay_ei_list_unknown_operations() FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_pay_ei_list_unknown_operations() TO gcos_app;


--
-- Name: FUNCTION gcos_pay_ei_mark_alert_failed(p_alert_id text, p_worker_id text, p_generation integer, p_error text, p_max_attempts integer, p_retry_delay_ms bigint, p_now_ms bigint); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_pay_ei_mark_alert_failed(p_alert_id text, p_worker_id text, p_generation integer, p_error text, p_max_attempts integer, p_retry_delay_ms bigint, p_now_ms bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_pay_ei_mark_alert_failed(p_alert_id text, p_worker_id text, p_generation integer, p_error text, p_max_attempts integer, p_retry_delay_ms bigint, p_now_ms bigint) TO gcos_app;


--
-- Name: FUNCTION gcos_pay_ei_mark_alert_sent(p_alert_id text, p_worker_id text, p_generation integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_pay_ei_mark_alert_sent(p_alert_id text, p_worker_id text, p_generation integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_pay_ei_mark_alert_sent(p_alert_id text, p_worker_id text, p_generation integer) TO gcos_app;


--
-- Name: FUNCTION gcos_pay_ei_reap_expired_tasks(p_now_ms bigint); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_pay_ei_reap_expired_tasks(p_now_ms bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_pay_ei_reap_expired_tasks(p_now_ms bigint) TO gcos_app;


--
-- Name: FUNCTION gcos_phase1_append_only_guard(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_phase1_append_only_guard() FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_phase1_append_only_guard() TO gcos_app;


--
-- Name: FUNCTION gcos_platform_audit_list(p_token_hash text, p_limit integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_platform_audit_list(p_token_hash text, p_limit integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_platform_audit_list(p_token_hash text, p_limit integer) TO gcos_app;


--
-- Name: FUNCTION gcos_platform_create_session(p_session_id character, p_user_id character, p_token_hash character, p_expires_at timestamp with time zone); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_platform_create_session(p_session_id character, p_user_id character, p_token_hash character, p_expires_at timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_platform_create_session(p_session_id character, p_user_id character, p_token_hash character, p_expires_at timestamp with time zone) TO gcos_app;


--
-- Name: FUNCTION gcos_platform_dashboard(p_token_hash text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_platform_dashboard(p_token_hash text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_platform_dashboard(p_token_hash text) TO gcos_app;


--
-- Name: FUNCTION gcos_platform_merchant_detail(p_token_hash text, p_tenant_id character); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_platform_merchant_detail(p_token_hash text, p_tenant_id character) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_platform_merchant_detail(p_token_hash text, p_tenant_id character) TO gcos_app;


--
-- Name: FUNCTION gcos_platform_merchant_review_decide(p_token_hash text, p_tenant_id character, p_decision text, p_reason_code text, p_reviewer_user_id character); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_platform_merchant_review_decide(p_token_hash text, p_tenant_id character, p_decision text, p_reason_code text, p_reviewer_user_id character) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_platform_merchant_review_decide(p_token_hash text, p_tenant_id character, p_decision text, p_reason_code text, p_reviewer_user_id character) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_platform_merchant_review_decide(p_token_hash text, p_tenant_id character, p_decision text, p_reason_code text, p_reviewer_user_id character) TO gcos_test_app;


--
-- Name: FUNCTION gcos_platform_merchant_review_list(p_token_hash text, p_limit integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_platform_merchant_review_list(p_token_hash text, p_limit integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_platform_merchant_review_list(p_token_hash text, p_limit integer) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_platform_merchant_review_list(p_token_hash text, p_limit integer) TO gcos_test_app;


--
-- Name: FUNCTION gcos_platform_merchants(p_token_hash text, p_search text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_platform_merchants(p_token_hash text, p_search text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_platform_merchants(p_token_hash text, p_search text) TO gcos_app;


--
-- Name: FUNCTION gcos_platform_orders(p_token_hash text, p_status text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_platform_orders(p_token_hash text, p_status text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_platform_orders(p_token_hash text, p_status text) TO gcos_app;


--
-- Name: FUNCTION gcos_platform_owner_bootstrap(p_user_id character, p_email text, p_password_hash text, p_name text, p_operation_ref text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_platform_owner_bootstrap(p_user_id character, p_email text, p_password_hash text, p_name text, p_operation_ref text) FROM PUBLIC;


--
-- Name: FUNCTION gcos_platform_owner_revoke(p_user_id character, p_reason text, p_operation_ref text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_platform_owner_revoke(p_user_id character, p_reason text, p_operation_ref text) FROM PUBLIC;


--
-- Name: FUNCTION gcos_platform_products(p_token_hash text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_platform_products(p_token_hash text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_platform_products(p_token_hash text) TO gcos_app;


--
-- Name: FUNCTION gcos_platform_report_aggregates(p_token_hash text, p_from timestamp with time zone, p_to timestamp with time zone, p_currency text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_platform_report_aggregates(p_token_hash text, p_from timestamp with time zone, p_to timestamp with time zone, p_currency text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_platform_report_aggregates(p_token_hash text, p_from timestamp with time zone, p_to timestamp with time zone, p_currency text) TO gcos_platform_app;


--
-- Name: FUNCTION gcos_platform_require(p_token_hash text, p_permission text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_platform_require(p_token_hash text, p_permission text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_platform_require(p_token_hash text, p_permission text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_platform_require(p_token_hash text, p_permission text) TO gcos_platform_definer_rls;
GRANT ALL ON FUNCTION public.gcos_platform_require(p_token_hash text, p_permission text) TO gcos_commercial_v1_definer;


--
-- Name: FUNCTION gcos_platform_resolve_session(p_token_hash text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_platform_resolve_session(p_token_hash text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_platform_resolve_session(p_token_hash text) TO gcos_app;


--
-- Name: FUNCTION gcos_platform_revoke_session(p_token_hash character); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_platform_revoke_session(p_token_hash character) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_platform_revoke_session(p_token_hash character) TO gcos_app;


--
-- Name: FUNCTION gcos_platform_role_for_user(p_user_id character); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_platform_role_for_user(p_user_id character) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_platform_role_for_user(p_user_id character) TO gcos_app;


--
-- Name: FUNCTION gcos_platform_role_permissions(p_role public.platform_role_name); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_platform_role_permissions(p_role public.platform_role_name) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_platform_role_permissions(p_role public.platform_role_name) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_platform_role_permissions(p_role public.platform_role_name) TO gcos_platform_definer;


--
-- Name: FUNCTION gcos_platform_set_tenant_status(p_token_hash text, p_tenant_id character, p_new_status text, p_reason text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_platform_set_tenant_status(p_token_hash text, p_tenant_id character, p_new_status text, p_reason text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_platform_set_tenant_status(p_token_hash text, p_tenant_id character, p_new_status text, p_reason text) TO gcos_app;


--
-- Name: FUNCTION gcos_platform_stores(p_token_hash text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_platform_stores(p_token_hash text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_platform_stores(p_token_hash text) TO gcos_app;


--
-- Name: FUNCTION gcos_provider_account_tenant(p_provider_id text, p_provider_account_id text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_provider_account_tenant(p_provider_id text, p_provider_account_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_provider_account_tenant(p_provider_id text, p_provider_account_id text) TO gcos_app;


--
-- Name: FUNCTION gcos_quota_confirm(p_tenant_id character, p_reservation_id character); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_quota_confirm(p_tenant_id character, p_reservation_id character) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_quota_confirm(p_tenant_id character, p_reservation_id character) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_quota_confirm(p_tenant_id character, p_reservation_id character) TO gcos_quota_definer_owner;


--
-- Name: FUNCTION gcos_quota_expire_stale(p_older_than timestamp with time zone); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_quota_expire_stale(p_older_than timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_quota_expire_stale(p_older_than timestamp with time zone) TO gcos_platform_app;


--
-- Name: FUNCTION gcos_quota_release(p_tenant_id character, p_reservation_id character); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_quota_release(p_tenant_id character, p_reservation_id character) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_quota_release(p_tenant_id character, p_reservation_id character) TO gcos_app;


--
-- Name: FUNCTION gcos_quota_release_by_key(p_tenant_id character, p_idempotency_key text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_quota_release_by_key(p_tenant_id character, p_idempotency_key text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_quota_release_by_key(p_tenant_id character, p_idempotency_key text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_quota_release_by_key(p_tenant_id character, p_idempotency_key text) TO gcos_platform_app;


--
-- Name: FUNCTION gcos_quota_reserve(p_id character, p_tenant_id character, p_metric text, p_billing_period text, p_period_start timestamp with time zone, p_period_end timestamp with time zone, p_quantity integer, p_idempotency_key text, p_limit integer, p_plan_id text, p_subscription_id text, p_business_ref text, p_correlation_id text, p_source text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_quota_reserve(p_id character, p_tenant_id character, p_metric text, p_billing_period text, p_period_start timestamp with time zone, p_period_end timestamp with time zone, p_quantity integer, p_idempotency_key text, p_limit integer, p_plan_id text, p_subscription_id text, p_business_ref text, p_correlation_id text, p_source text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_quota_reserve(p_id character, p_tenant_id character, p_metric text, p_billing_period text, p_period_start timestamp with time zone, p_period_end timestamp with time zone, p_quantity integer, p_idempotency_key text, p_limit integer, p_plan_id text, p_subscription_id text, p_business_ref text, p_correlation_id text, p_source text) TO gcos_app;


--
-- Name: FUNCTION gcos_quote_access_create(p_token_hash character, p_quote_id character, p_tenant_id character, p_credential_expires_at timestamp with time zone); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_quote_access_create(p_token_hash character, p_quote_id character, p_tenant_id character, p_credential_expires_at timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_quote_access_create(p_token_hash character, p_quote_id character, p_tenant_id character, p_credential_expires_at timestamp with time zone) TO gcos_app;


--
-- Name: FUNCTION gcos_quote_access_lookup(p_token_hash character, p_quote_id character, p_intent text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_quote_access_lookup(p_token_hash character, p_quote_id character, p_intent text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_quote_access_lookup(p_token_hash character, p_quote_id character, p_intent text) TO gcos_app;


--
-- Name: FUNCTION gcos_quote_access_revoke(p_token_hash character, p_quote_id character, p_tenant_id character); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_quote_access_revoke(p_token_hash character, p_quote_id character, p_tenant_id character) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_quote_access_revoke(p_token_hash character, p_quote_id character, p_tenant_id character) TO gcos_app;


--
-- Name: FUNCTION gcos_quote_cancel(p_quote_id character, p_tenant_id character); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_quote_cancel(p_quote_id character, p_tenant_id character) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_quote_cancel(p_quote_id character, p_tenant_id character) TO gcos_app;


--
-- Name: FUNCTION gcos_quote_column_guard(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_quote_column_guard() FROM PUBLIC;


--
-- Name: FUNCTION gcos_quote_consume(p_quote_id character, p_tenant_id character, p_order_id character); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_quote_consume(p_quote_id character, p_tenant_id character, p_order_id character) FROM PUBLIC;


--
-- Name: FUNCTION gcos_quote_line_immutable(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_quote_line_immutable() FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_quote_line_immutable() TO gcos_app;


--
-- Name: FUNCTION gcos_quote_order_bind(p_quote_id character, p_tenant_id character, p_order_id character); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_quote_order_bind(p_quote_id character, p_tenant_id character, p_order_id character) FROM PUBLIC;


--
-- Name: FUNCTION gcos_quote_order_finalize(p_quote_id character, p_tenant_id character, p_order_id character, p_order_no text, p_buyer_email text, p_amount_minor bigint, p_product_name_snapshot text, p_product_desc_snapshot text, p_token_hash character, p_request_hash character); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_quote_order_finalize(p_quote_id character, p_tenant_id character, p_order_id character, p_order_no text, p_buyer_email text, p_amount_minor bigint, p_product_name_snapshot text, p_product_desc_snapshot text, p_token_hash character, p_request_hash character) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_quote_order_finalize(p_quote_id character, p_tenant_id character, p_order_id character, p_order_no text, p_buyer_email text, p_amount_minor bigint, p_product_name_snapshot text, p_product_desc_snapshot text, p_token_hash character, p_request_hash character) TO gcos_app;


--
-- Name: FUNCTION gcos_reconciliation_case_list_v2(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_reconciliation_case_list_v2() FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_reconciliation_case_list_v2() TO gcos_platform_app;


--
-- Name: FUNCTION gcos_refund_append_audit(p_payload jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_refund_append_audit(p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_append_audit(p_payload jsonb) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_append_audit(p_payload jsonb) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_assert_tenant(p_tenant_id text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_refund_assert_tenant(p_tenant_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_assert_tenant(p_tenant_id text) TO gcos_order_binding_owner;


--
-- Name: FUNCTION gcos_refund_assert_ulid(p_id text, p_label text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_refund_assert_ulid(p_id text, p_label text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_assert_ulid(p_id text, p_label text) TO gcos_order_binding_owner;


--
-- Name: FUNCTION gcos_refund_claim_revoke_task(p_tenant_id text, p_lease_owner text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_refund_claim_revoke_task(p_tenant_id text, p_lease_owner text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_claim_revoke_task(p_tenant_id text, p_lease_owner text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_claim_revoke_task(p_tenant_id text, p_lease_owner text) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_ensure_revoke_task(p_payload jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_refund_ensure_revoke_task(p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_ensure_revoke_task(p_payload jsonb) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_ensure_revoke_task(p_payload jsonb) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_find_evidence(p_key text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_refund_find_evidence(p_key text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_find_evidence(p_key text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_find_evidence(p_key text) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_finish_revoke_task(p_payload jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_refund_finish_revoke_task(p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_finish_revoke_task(p_payload jsonb) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_finish_revoke_task(p_payload jsonb) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_get(p_tenant_id text, p_refund_id text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_refund_get(p_tenant_id text, p_refund_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_get(p_tenant_id text, p_refund_id text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_get(p_tenant_id text, p_refund_id text) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_get_audits(p_tenant_id text, p_refund_id text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_refund_get_audits(p_tenant_id text, p_refund_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_get_audits(p_tenant_id text, p_refund_id text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_get_audits(p_tenant_id text, p_refund_id text) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_get_by_request_idem(p_key text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_refund_get_by_request_idem(p_key text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_get_by_request_idem(p_key text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_get_by_request_idem(p_key text) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_get_first_evidence(p_refund_id text, p_provider_ref text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_refund_get_first_evidence(p_refund_id text, p_provider_ref text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_get_first_evidence(p_refund_id text, p_provider_ref text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_get_first_evidence(p_refund_id text, p_provider_ref text) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_get_revoke_task(p_tenant_id text, p_refund_id text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_refund_get_revoke_task(p_tenant_id text, p_refund_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_get_revoke_task(p_tenant_id text, p_refund_id text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_get_revoke_task(p_tenant_id text, p_refund_id text) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_immutable_guard(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_refund_immutable_guard() FROM PUBLIC;


--
-- Name: FUNCTION gcos_refund_insert_request(p_payload jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_refund_insert_request(p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_insert_request(p_payload jsonb) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_insert_request(p_payload jsonb) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_insert_request_v2(p_payload jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_refund_insert_request_v2(p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_insert_request_v2(p_payload jsonb) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_insert_request_v2(p_payload jsonb) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_list_by_buyer(p_tenant_id text, p_buyer_ref text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_refund_list_by_buyer(p_tenant_id text, p_buyer_ref text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_list_by_buyer(p_tenant_id text, p_buyer_ref text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_list_by_buyer(p_tenant_id text, p_buyer_ref text) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_list_by_tenant(p_tenant_id text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_refund_list_by_tenant(p_tenant_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_list_by_tenant(p_tenant_id text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_list_by_tenant(p_tenant_id text) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_list_refunds_by_buyer(p_buyer_ref text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_refund_list_refunds_by_buyer(p_buyer_ref text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_list_refunds_by_buyer(p_buyer_ref text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_list_refunds_by_buyer(p_buyer_ref text) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_load_order_context(p_tenant_id text, p_order_id text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_refund_load_order_context(p_tenant_id text, p_order_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_load_order_context(p_tenant_id text, p_order_id text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_load_order_context(p_tenant_id text, p_order_id text) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_load_order_context_v2(p_tenant_id text, p_order_id text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_refund_load_order_context_v2(p_tenant_id text, p_order_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_load_order_context_v2(p_tenant_id text, p_order_id text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_load_order_context_v2(p_tenant_id text, p_order_id text) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_occupancy(p_tenant_id text, p_order_item_id text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_refund_occupancy(p_tenant_id text, p_order_item_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_occupancy(p_tenant_id text, p_order_item_id text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_occupancy(p_tenant_id text, p_order_item_id text) TO gcos_test_app;
GRANT ALL ON FUNCTION public.gcos_refund_occupancy(p_tenant_id text, p_order_item_id text) TO gcos_order_binding_owner;


--
-- Name: FUNCTION gcos_refund_platform_get(p_refund_id text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_refund_platform_get(p_refund_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_platform_get(p_refund_id text) TO gcos_refund_platform_app;


--
-- Name: FUNCTION gcos_refund_platform_get_v2(p_token_hash text, p_refund_id character); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_refund_platform_get_v2(p_token_hash text, p_refund_id character) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_platform_get_v2(p_token_hash text, p_refund_id character) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_platform_get_v2(p_token_hash text, p_refund_id character) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_platform_list(p_tenant_id text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_refund_platform_list(p_tenant_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_platform_list(p_tenant_id text) TO gcos_refund_platform_app;


--
-- Name: FUNCTION gcos_refund_platform_list_v2(p_token_hash text, p_tenant_id character, p_limit integer, p_after text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_refund_platform_list_v2(p_token_hash text, p_tenant_id character, p_limit integer, p_after text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_platform_list_v2(p_token_hash text, p_tenant_id character, p_limit integer, p_after text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_platform_list_v2(p_token_hash text, p_tenant_id character, p_limit integer, p_after text) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_platform_visible(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_refund_platform_visible() FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_platform_visible() TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_platform_visible() TO gcos_test_app;
GRANT ALL ON FUNCTION public.gcos_refund_platform_visible() TO gcos_refund_platform_app;
GRANT ALL ON FUNCTION public.gcos_refund_platform_visible() TO gcos_order_binding_owner;


--
-- Name: FUNCTION gcos_refund_record_evidence(p_payload jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_refund_record_evidence(p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_record_evidence(p_payload jsonb) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_record_evidence(p_payload jsonb) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_resolve_order_tenant(p_order_id text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_refund_resolve_order_tenant(p_order_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_resolve_order_tenant(p_order_id text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_resolve_order_tenant(p_order_id text) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_resolve_refund_tenant(p_refund_id text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_refund_resolve_refund_tenant(p_refund_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_resolve_refund_tenant(p_refund_id text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_resolve_refund_tenant(p_refund_id text) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_transition(p_payload jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_refund_transition(p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_transition(p_payload jsonb) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_transition(p_payload jsonb) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_update_metadata(p_payload jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_refund_update_metadata(p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_update_metadata(p_payload jsonb) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_update_metadata(p_payload jsonb) TO gcos_test_app;


--
-- Name: FUNCTION gcos_sync_public_store_index(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_sync_public_store_index() FROM PUBLIC;


--
-- Name: FUNCTION gcos_sync_public_website_index(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_sync_public_website_index() FROM PUBLIC;


--
-- Name: FUNCTION gcos_tenant_id(); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.gcos_tenant_id() TO gcos_refund_owner;
GRANT ALL ON FUNCTION public.gcos_tenant_id() TO gcos_order_binding_owner;


--
-- Name: FUNCTION gcos_tenant_is_active(p_tenant_id character); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_tenant_is_active(p_tenant_id character) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_tenant_is_active(p_tenant_id character) TO gcos_app;


--
-- Name: FUNCTION gcos_user_primary_tenant_id(p_user_id character); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gcos_user_primary_tenant_id(p_user_id character) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_user_primary_tenant_id(p_user_id character) TO gcos_app;


--
-- Name: TABLE account_lifecycle; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.account_lifecycle TO gcos_app;
GRANT SELECT,INSERT,UPDATE ON TABLE public.account_lifecycle TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.account_lifecycle TO gcos_internal_definer_owner;


--
-- Name: TABLE account_lifecycle_audit; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.account_lifecycle_audit TO gcos_app;
GRANT SELECT,INSERT ON TABLE public.account_lifecycle_audit TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.account_lifecycle_audit TO gcos_internal_definer_owner;


--
-- Name: TABLE account_mapping_policy; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.account_mapping_policy TO gcos_internal_definer_owner;


--
-- Name: TABLE app_session; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.app_session TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.app_session TO gcos_internal_definer_owner;


--
-- Name: TABLE app_user; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.app_user TO gcos_app;
GRANT SELECT ON TABLE public.app_user TO gcos_platform_definer_rls;
GRANT SELECT ON TABLE public.app_user TO gcos_platform_definer;
GRANT SELECT,INSERT ON TABLE public.app_user TO gcos_ops_definer;
GRANT SELECT ON TABLE public.app_user TO gcos_s1_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.app_user TO gcos_internal_definer_owner;


--
-- Name: TABLE approved_currency; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.approved_currency TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.approved_currency TO gcos_internal_definer_owner;


--
-- Name: TABLE auth_security_event; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.auth_security_event TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.auth_security_event TO gcos_internal_definer_owner;


--
-- Name: TABLE buyer_audit_log; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.buyer_audit_log TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.buyer_audit_log TO gcos_internal_definer_owner;


--
-- Name: TABLE buyer_cart_access; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.buyer_cart_access TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.buyer_cart_access TO gcos_internal_definer_owner;


--
-- Name: TABLE buyer_claim_rate; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.buyer_claim_rate TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.buyer_claim_rate TO gcos_internal_definer_owner;


--
-- Name: COLUMN buyer_claim_rate.count; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(count) ON TABLE public.buyer_claim_rate TO gcos_app;


--
-- Name: TABLE buyer_identity_link; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.buyer_identity_link TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.buyer_identity_link TO gcos_internal_definer_owner;


--
-- Name: TABLE buyer_session; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.buyer_session TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.buyer_session TO gcos_internal_definer_owner;


--
-- Name: COLUMN buyer_session.app_user_id; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(app_user_id) ON TABLE public.buyer_session TO gcos_app;


--
-- Name: COLUMN buyer_session.email; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(email) ON TABLE public.buyer_session TO gcos_app;


--
-- Name: COLUMN buyer_session.email_verified_at; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(email_verified_at) ON TABLE public.buyer_session TO gcos_app;


--
-- Name: COLUMN buyer_session.risk_state; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(risk_state) ON TABLE public.buyer_session TO gcos_app;


--
-- Name: COLUMN buyer_session.last_seen_at; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(last_seen_at) ON TABLE public.buyer_session TO gcos_app;


--
-- Name: COLUMN buyer_session.revoked_at; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(revoked_at) ON TABLE public.buyer_session TO gcos_app;


--
-- Name: COLUMN buyer_session.updated_at; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(updated_at) ON TABLE public.buyer_session TO gcos_app;


--
-- Name: TABLE cart; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.cart TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.cart TO gcos_internal_definer_owner;


--
-- Name: TABLE cart_item; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.cart_item TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.cart_item TO gcos_internal_definer_owner;


--
-- Name: TABLE checkout_attempt; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.checkout_attempt TO gcos_app;
GRANT SELECT ON TABLE public.checkout_attempt TO gcos_order_binding_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.checkout_attempt TO gcos_internal_definer_owner;


--
-- Name: TABLE claim_token; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.claim_token TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.claim_token TO gcos_internal_definer_owner;


--
-- Name: COLUMN claim_token.attempt_count; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(attempt_count) ON TABLE public.claim_token TO gcos_app;


--
-- Name: COLUMN claim_token.used_at; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(used_at) ON TABLE public.claim_token TO gcos_app;


--
-- Name: COLUMN claim_token.revoked_at; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(revoked_at) ON TABLE public.claim_token TO gcos_app;


--
-- Name: COLUMN claim_token.updated_at; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(updated_at) ON TABLE public.claim_token TO gcos_app;


--
-- Name: TABLE customer_order; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.customer_order TO gcos_app;
GRANT SELECT ON TABLE public.customer_order TO gcos_platform_definer_rls;
GRANT SELECT,INSERT ON TABLE public.customer_order TO gcos_s1_owner;
GRANT SELECT ON TABLE public.customer_order TO gcos_refund_owner;
GRANT SELECT ON TABLE public.customer_order TO gcos_order_binding_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.customer_order TO gcos_internal_definer_owner;


--
-- Name: TABLE delivery_entitlement; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.delivery_entitlement TO gcos_app;
GRANT SELECT ON TABLE public.delivery_entitlement TO gcos_platform_definer_rls;
GRANT SELECT ON TABLE public.delivery_entitlement TO gcos_refund_owner;
GRANT SELECT ON TABLE public.delivery_entitlement TO gcos_order_binding_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.delivery_entitlement TO gcos_internal_definer_owner;


--
-- Name: COLUMN delivery_entitlement.status; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(status) ON TABLE public.delivery_entitlement TO gcos_refund_owner;


--
-- Name: TABLE email_verification_token; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.email_verification_token TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.email_verification_token TO gcos_internal_definer_owner;


--
-- Name: TABLE entitlement_revoke_task; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.entitlement_revoke_task TO gcos_refund_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.entitlement_revoke_task TO gcos_internal_definer_owner;


--
-- Name: TABLE event_conflict_record; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.event_conflict_record TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.event_conflict_record TO gcos_internal_definer_owner;


--
-- Name: TABLE fee_line; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fee_line TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fee_line TO gcos_internal_definer_owner;


--
-- Name: TABLE fee_policy_global; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fee_policy_global TO gcos_internal_definer_owner;


--
-- Name: TABLE fee_policy_region; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fee_policy_region TO gcos_internal_definer_owner;


--
-- Name: TABLE fee_snapshot; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.fee_snapshot TO gcos_app;
GRANT SELECT,INSERT ON TABLE public.fee_snapshot TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fee_snapshot TO gcos_internal_definer_owner;


--
-- Name: TABLE file_security_event; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.file_security_event TO gcos_app;
GRANT SELECT,INSERT ON TABLE public.file_security_event TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.file_security_event TO gcos_internal_definer_owner;


--
-- Name: TABLE finance_governance_decision_guard; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.finance_governance_decision_guard TO gcos_app;
GRANT SELECT,INSERT ON TABLE public.finance_governance_decision_guard TO gcos_test_app;


--
-- Name: TABLE finance_governance_period_guard; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.finance_governance_period_guard TO gcos_app;
GRANT SELECT,INSERT ON TABLE public.finance_governance_period_guard TO gcos_test_app;


--
-- Name: TABLE financial_account; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.financial_account TO gcos_internal_definer_owner;


--
-- Name: TABLE financial_audit_log; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.financial_audit_log TO gcos_commercial_v1_definer;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.financial_audit_log TO gcos_internal_definer_owner;


--
-- Name: TABLE financial_event; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.financial_event TO gcos_refund_owner;
GRANT SELECT ON TABLE public.financial_event TO gcos_commercial_v1_definer;
GRANT SELECT ON TABLE public.financial_event TO gcos_order_binding_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.financial_event TO gcos_internal_definer_owner;


--
-- Name: TABLE financial_event_state_transition; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.financial_event_state_transition TO gcos_internal_definer_owner;


--
-- Name: TABLE financial_idempotency; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.financial_idempotency TO gcos_internal_definer_owner;


--
-- Name: TABLE financial_observation; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.financial_observation TO gcos_internal_definer_owner;


--
-- Name: TABLE financial_operation; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.financial_operation TO gcos_internal_definer_owner;


--
-- Name: TABLE financial_reversal_state; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.financial_reversal_state TO gcos_refund_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.financial_reversal_state TO gcos_internal_definer_owner;


--
-- Name: TABLE gcos_tenant_context_seal; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.gcos_tenant_context_seal TO gcos_internal_definer_owner;


--
-- Name: TABLE guest_order_trust_anchor; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.guest_order_trust_anchor TO gcos_refund_owner;
GRANT SELECT ON TABLE public.guest_order_trust_anchor TO gcos_order_binding_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.guest_order_trust_anchor TO gcos_internal_definer_owner;


--
-- Name: TABLE identity_access_audit; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.identity_access_audit TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.identity_access_audit TO gcos_internal_definer_owner;


--
-- Name: TABLE identity_case; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.identity_case TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.identity_case TO gcos_internal_definer_owner;


--
-- Name: TABLE identity_decision; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.identity_decision TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.identity_decision TO gcos_internal_definer_owner;


--
-- Name: TABLE identity_encrypted_object; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.identity_encrypted_object TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.identity_encrypted_object TO gcos_internal_definer_owner;


--
-- Name: TABLE identity_entity; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.identity_entity TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.identity_entity TO gcos_internal_definer_owner;


--
-- Name: TABLE identity_evidence; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.identity_evidence TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.identity_evidence TO gcos_internal_definer_owner;


--
-- Name: TABLE identity_kyb_submission; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.identity_kyb_submission TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.identity_kyb_submission TO gcos_internal_definer_owner;


--
-- Name: TABLE identity_person; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.identity_person TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.identity_person TO gcos_internal_definer_owner;


--
-- Name: TABLE identity_person_relationship; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.identity_person_relationship TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.identity_person_relationship TO gcos_internal_definer_owner;


--
-- Name: TABLE identity_review_history; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.identity_review_history TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.identity_review_history TO gcos_internal_definer_owner;


--
-- Name: TABLE journal; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.journal TO gcos_refund_owner;
GRANT SELECT ON TABLE public.journal TO gcos_commercial_v1_definer;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.journal TO gcos_internal_definer_owner;


--
-- Name: TABLE journal_line; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.journal_line TO gcos_internal_definer_owner;


--
-- Name: TABLE ledger_recovery_task; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ledger_recovery_task TO gcos_internal_definer_owner;


--
-- Name: TABLE media_analytics_daily; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.media_analytics_daily TO gcos_app;
GRANT SELECT,INSERT,UPDATE ON TABLE public.media_analytics_daily TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.media_analytics_daily TO gcos_internal_definer_owner;


--
-- Name: TABLE media_asset; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.media_asset TO gcos_app;
GRANT SELECT,INSERT,UPDATE ON TABLE public.media_asset TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.media_asset TO gcos_internal_definer_owner;


--
-- Name: TABLE media_asset_version; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.media_asset_version TO gcos_app;
GRANT SELECT,INSERT,UPDATE ON TABLE public.media_asset_version TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.media_asset_version TO gcos_internal_definer_owner;


--
-- Name: TABLE media_asset_version_missing_file_v; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.media_asset_version_missing_file_v TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.media_asset_version_missing_file_v TO gcos_internal_definer_owner;


--
-- Name: TABLE media_attribution_touch; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.media_attribution_touch TO gcos_app;
GRANT SELECT,INSERT ON TABLE public.media_attribution_touch TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.media_attribution_touch TO gcos_internal_definer_owner;


--
-- Name: TABLE media_campaign; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.media_campaign TO gcos_app;
GRANT SELECT,INSERT,UPDATE ON TABLE public.media_campaign TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.media_campaign TO gcos_internal_definer_owner;


--
-- Name: TABLE media_channel_account; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.media_channel_account TO gcos_app;
GRANT SELECT,INSERT,UPDATE ON TABLE public.media_channel_account TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.media_channel_account TO gcos_internal_definer_owner;


--
-- Name: TABLE media_channel_provider; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.media_channel_provider TO gcos_app;
GRANT SELECT ON TABLE public.media_channel_provider TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.media_channel_provider TO gcos_internal_definer_owner;


--
-- Name: TABLE media_distribution; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.media_distribution TO gcos_app;
GRANT SELECT,INSERT,UPDATE ON TABLE public.media_distribution TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.media_distribution TO gcos_internal_definer_owner;
GRANT SELECT ON TABLE public.media_distribution TO gcos_quota_definer_owner;


--
-- Name: TABLE media_distribution_attempt; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.media_distribution_attempt TO gcos_app;
GRANT SELECT,INSERT,UPDATE ON TABLE public.media_distribution_attempt TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.media_distribution_attempt TO gcos_internal_definer_owner;


--
-- Name: TABLE media_growth_insight; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.media_growth_insight TO gcos_app;
GRANT SELECT,INSERT,UPDATE ON TABLE public.media_growth_insight TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.media_growth_insight TO gcos_internal_definer_owner;


--
-- Name: TABLE media_lead; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.media_lead TO gcos_app;
GRANT SELECT,INSERT,UPDATE ON TABLE public.media_lead TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.media_lead TO gcos_internal_definer_owner;


--
-- Name: TABLE media_lead_activity; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.media_lead_activity TO gcos_app;
GRANT SELECT,INSERT ON TABLE public.media_lead_activity TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.media_lead_activity TO gcos_internal_definer_owner;


--
-- Name: TABLE media_lead_retention_policy; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.media_lead_retention_policy TO gcos_app;
GRANT SELECT,INSERT,UPDATE ON TABLE public.media_lead_retention_policy TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.media_lead_retention_policy TO gcos_internal_definer_owner;


--
-- Name: TABLE media_order_attribution; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.media_order_attribution TO gcos_app;
GRANT SELECT,INSERT,UPDATE ON TABLE public.media_order_attribution TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.media_order_attribution TO gcos_internal_definer_owner;


--
-- Name: TABLE media_tracking_link; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.media_tracking_link TO gcos_app;
GRANT SELECT,INSERT,UPDATE ON TABLE public.media_tracking_link TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.media_tracking_link TO gcos_internal_definer_owner;


--
-- Name: TABLE media_traffic_event; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.media_traffic_event TO gcos_app;
GRANT SELECT,INSERT ON TABLE public.media_traffic_event TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.media_traffic_event TO gcos_internal_definer_owner;


--
-- Name: TABLE membership; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.membership TO gcos_app;
GRANT SELECT ON TABLE public.membership TO gcos_platform_definer_rls;
GRANT SELECT ON TABLE public.membership TO gcos_tenant_ctx_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.membership TO gcos_internal_definer_owner;


--
-- Name: TABLE merchant_entity_binding; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.merchant_entity_binding TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.merchant_entity_binding TO gcos_internal_definer_owner;


--
-- Name: TABLE merchant_invitation; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.merchant_invitation TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.merchant_invitation TO gcos_internal_definer_owner;


--
-- Name: TABLE merchant_invitation_event; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.merchant_invitation_event TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.merchant_invitation_event TO gcos_internal_definer_owner;


--
-- Name: TABLE merchant_onboarding; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.merchant_onboarding TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.merchant_onboarding TO gcos_internal_definer_owner;


--
-- Name: TABLE merchant_onboarding_event; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.merchant_onboarding_event TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.merchant_onboarding_event TO gcos_internal_definer_owner;


--
-- Name: TABLE merchant_operating_config; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.merchant_operating_config TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.merchant_operating_config TO gcos_internal_definer_owner;


--
-- Name: TABLE merchant_permission; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.merchant_permission TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.merchant_permission TO gcos_internal_definer_owner;


--
-- Name: TABLE merchant_permission_audit; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.merchant_permission_audit TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.merchant_permission_audit TO gcos_internal_definer_owner;


--
-- Name: TABLE merchant_profile; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.merchant_profile TO gcos_app;
GRANT SELECT ON TABLE public.merchant_profile TO gcos_platform_definer_rls;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.merchant_profile TO gcos_internal_definer_owner;


--
-- Name: TABLE merchant_provider_binding; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.merchant_provider_binding TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.merchant_provider_binding TO gcos_internal_definer_owner;


--
-- Name: TABLE merchant_review; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.merchant_review TO gcos_app;
GRANT SELECT ON TABLE public.merchant_review TO gcos_test_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.merchant_review TO gcos_internal_definer_owner;


--
-- Name: TABLE merchant_role; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.merchant_role TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.merchant_role TO gcos_internal_definer_owner;


--
-- Name: TABLE merchant_role_permission; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.merchant_role_permission TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.merchant_role_permission TO gcos_internal_definer_owner;


--
-- Name: TABLE merchant_subscription; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.merchant_subscription TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.merchant_subscription TO gcos_internal_definer_owner;


--
-- Name: TABLE merchant_subscription_event; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.merchant_subscription_event TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.merchant_subscription_event TO gcos_internal_definer_owner;


--
-- Name: TABLE mfa_enrollment; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.mfa_enrollment TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.mfa_enrollment TO gcos_internal_definer_owner;


--
-- Name: TABLE mfa_recovery_code; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.mfa_recovery_code TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.mfa_recovery_code TO gcos_internal_definer_owner;


--
-- Name: TABLE mfa_recovery_request; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.mfa_recovery_request TO gcos_app;
GRANT SELECT,INSERT,UPDATE ON TABLE public.mfa_recovery_request TO gcos_test_app;
GRANT SELECT,INSERT,UPDATE ON TABLE public.mfa_recovery_request TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.mfa_recovery_request TO gcos_internal_definer_owner;


--
-- Name: TABLE operation_attempt; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.operation_attempt TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.operation_attempt TO gcos_internal_definer_owner;


--
-- Name: COLUMN operation_attempt.state; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(state) ON TABLE public.operation_attempt TO gcos_app;


--
-- Name: COLUMN operation_attempt.lease_owner; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(lease_owner) ON TABLE public.operation_attempt TO gcos_app;


--
-- Name: COLUMN operation_attempt.lease_until_ms; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(lease_until_ms) ON TABLE public.operation_attempt TO gcos_app;


--
-- Name: COLUMN operation_attempt.updated_at_ms; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(updated_at_ms) ON TABLE public.operation_attempt TO gcos_app;


--
-- Name: TABLE operation_control; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.operation_control TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.operation_control TO gcos_internal_definer_owner;


--
-- Name: COLUMN operation_control.expected_generation; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(expected_generation) ON TABLE public.operation_control TO gcos_app;


--
-- Name: COLUMN operation_control.active_attempt_id; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(active_attempt_id) ON TABLE public.operation_control TO gcos_app;


--
-- Name: COLUMN operation_control.status; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(status) ON TABLE public.operation_control TO gcos_app;


--
-- Name: COLUMN operation_control.updated_at_ms; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(updated_at_ms) ON TABLE public.operation_control TO gcos_app;


--
-- Name: TABLE ops_audit_entry; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.ops_audit_entry TO gcos_app;
GRANT SELECT,INSERT ON TABLE public.ops_audit_entry TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ops_audit_entry TO gcos_internal_definer_owner;


--
-- Name: TABLE ops_dispute; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.ops_dispute TO gcos_app;
GRANT SELECT,INSERT,UPDATE ON TABLE public.ops_dispute TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ops_dispute TO gcos_internal_definer_owner;


--
-- Name: TABLE ops_dispute_evidence; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.ops_dispute_evidence TO gcos_app;
GRANT SELECT,INSERT ON TABLE public.ops_dispute_evidence TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ops_dispute_evidence TO gcos_internal_definer_owner;


--
-- Name: TABLE ops_idempotency_request; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.ops_idempotency_request TO gcos_app;
GRANT SELECT,INSERT ON TABLE public.ops_idempotency_request TO gcos_test_app;
GRANT SELECT,INSERT ON TABLE public.ops_idempotency_request TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ops_idempotency_request TO gcos_internal_definer_owner;


--
-- Name: TABLE ops_incident; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.ops_incident TO gcos_app;
GRANT SELECT,INSERT,UPDATE ON TABLE public.ops_incident TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ops_incident TO gcos_internal_definer_owner;


--
-- Name: TABLE ops_incident_event; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.ops_incident_event TO gcos_app;
GRANT SELECT,INSERT ON TABLE public.ops_incident_event TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ops_incident_event TO gcos_internal_definer_owner;


--
-- Name: TABLE ops_notification; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.ops_notification TO gcos_app;
GRANT SELECT,INSERT,UPDATE ON TABLE public.ops_notification TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ops_notification TO gcos_internal_definer_owner;


--
-- Name: TABLE ops_outbox_delivery_attempt; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.ops_outbox_delivery_attempt TO gcos_app;
GRANT SELECT,INSERT,UPDATE ON TABLE public.ops_outbox_delivery_attempt TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ops_outbox_delivery_attempt TO gcos_internal_definer_owner;


--
-- Name: TABLE ops_platform_setting; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.ops_platform_setting TO gcos_app;
GRANT SELECT,INSERT,UPDATE ON TABLE public.ops_platform_setting TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ops_platform_setting TO gcos_internal_definer_owner;


--
-- Name: TABLE ops_platform_user; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.ops_platform_user TO gcos_app;
GRANT SELECT,INSERT,UPDATE ON TABLE public.ops_platform_user TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ops_platform_user TO gcos_internal_definer_owner;


--
-- Name: TABLE ops_sla_event; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.ops_sla_event TO gcos_app;
GRANT SELECT,INSERT ON TABLE public.ops_sla_event TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ops_sla_event TO gcos_internal_definer_owner;


--
-- Name: TABLE ops_sla_instance; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.ops_sla_instance TO gcos_app;
GRANT SELECT,INSERT,UPDATE ON TABLE public.ops_sla_instance TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ops_sla_instance TO gcos_internal_definer_owner;


--
-- Name: TABLE ops_sla_rule; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.ops_sla_rule TO gcos_app;
GRANT SELECT,INSERT,UPDATE ON TABLE public.ops_sla_rule TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ops_sla_rule TO gcos_internal_definer_owner;


--
-- Name: TABLE ops_task; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.ops_task TO gcos_app;
GRANT SELECT,INSERT,UPDATE ON TABLE public.ops_task TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ops_task TO gcos_internal_definer_owner;


--
-- Name: TABLE ops_task_event; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.ops_task_event TO gcos_app;
GRANT SELECT,INSERT ON TABLE public.ops_task_event TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ops_task_event TO gcos_internal_definer_owner;


--
-- Name: TABLE ops_ticket; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.ops_ticket TO gcos_app;
GRANT SELECT,INSERT,UPDATE ON TABLE public.ops_ticket TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ops_ticket TO gcos_internal_definer_owner;


--
-- Name: TABLE ops_ticket_reply; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.ops_ticket_reply TO gcos_app;
GRANT SELECT,INSERT ON TABLE public.ops_ticket_reply TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ops_ticket_reply TO gcos_internal_definer_owner;


--
-- Name: TABLE order_access; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.order_access TO gcos_app;
GRANT SELECT ON TABLE public.order_access TO gcos_platform_definer_rls;
GRANT SELECT,INSERT ON TABLE public.order_access TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.order_access TO gcos_internal_definer_owner;


--
-- Name: TABLE order_fulfillment_bridge; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.order_fulfillment_bridge TO gcos_app;
GRANT SELECT ON TABLE public.order_fulfillment_bridge TO gcos_refund_owner;
GRANT SELECT ON TABLE public.order_fulfillment_bridge TO gcos_order_binding_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.order_fulfillment_bridge TO gcos_internal_definer_owner;


--
-- Name: COLUMN order_fulfillment_bridge.status; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(status) ON TABLE public.order_fulfillment_bridge TO gcos_app;


--
-- Name: COLUMN order_fulfillment_bridge.updated_at; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(updated_at) ON TABLE public.order_fulfillment_bridge TO gcos_app;


--
-- Name: TABLE order_item; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.order_item TO gcos_app;
GRANT SELECT ON TABLE public.order_item TO gcos_refund_owner;
GRANT SELECT ON TABLE public.order_item TO gcos_order_binding_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.order_item TO gcos_internal_definer_owner;


--
-- Name: TABLE order_settlement_evidence_binding; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.order_settlement_evidence_binding TO gcos_internal_definer_owner;


--
-- Name: TABLE password_reset_token; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.password_reset_token TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.password_reset_token TO gcos_internal_definer_owner;


--
-- Name: TABLE payment_state; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.payment_state TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.payment_state TO gcos_internal_definer_owner;


--
-- Name: COLUMN payment_state.state; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(state) ON TABLE public.payment_state TO gcos_app;


--
-- Name: COLUMN payment_state.seen_event_ids; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(seen_event_ids) ON TABLE public.payment_state TO gcos_app;


--
-- Name: COLUMN payment_state.seen_event_digests; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(seen_event_digests) ON TABLE public.payment_state TO gcos_app;


--
-- Name: COLUMN payment_state.updated_at_ms; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(updated_at_ms) ON TABLE public.payment_state TO gcos_app;


--
-- Name: TABLE payment_state_transition_audit; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.payment_state_transition_audit TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.payment_state_transition_audit TO gcos_internal_definer_owner;


--
-- Name: TABLE platform_audit_log; Type: ACL; Schema: public; Owner: -
--

GRANT INSERT ON TABLE public.platform_audit_log TO gcos_platform_definer_rls;
GRANT SELECT ON TABLE public.platform_audit_log TO gcos_platform_definer;
GRANT INSERT ON TABLE public.platform_audit_log TO gcos_ops_definer;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.platform_audit_log TO gcos_internal_definer_owner;


--
-- Name: TABLE platform_feature_flag; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.platform_feature_flag TO gcos_app;
GRANT SELECT,INSERT,UPDATE ON TABLE public.platform_feature_flag TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.platform_feature_flag TO gcos_internal_definer_owner;


--
-- Name: TABLE platform_feature_flag_event; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.platform_feature_flag_event TO gcos_app;
GRANT SELECT,INSERT ON TABLE public.platform_feature_flag_event TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.platform_feature_flag_event TO gcos_internal_definer_owner;


--
-- Name: TABLE platform_feature_flag_scope; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.platform_feature_flag_scope TO gcos_app;
GRANT SELECT,INSERT,UPDATE ON TABLE public.platform_feature_flag_scope TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.platform_feature_flag_scope TO gcos_internal_definer_owner;


--
-- Name: TABLE platform_role; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.platform_role TO gcos_platform_definer_rls;
GRANT SELECT ON TABLE public.platform_role TO gcos_platform_definer;
GRANT SELECT,INSERT,UPDATE ON TABLE public.platform_role TO gcos_ops_definer;
GRANT SELECT ON TABLE public.platform_role TO gcos_s1_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.platform_role TO gcos_internal_definer_owner;


--
-- Name: TABLE platform_session; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.platform_session TO gcos_platform_definer;
GRANT UPDATE ON TABLE public.platform_session TO gcos_ops_definer;
GRANT SELECT ON TABLE public.platform_session TO gcos_s1_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.platform_session TO gcos_internal_definer_owner;


--
-- Name: COLUMN platform_session.user_id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(user_id) ON TABLE public.platform_session TO gcos_ops_definer;


--
-- Name: COLUMN platform_session.revoked_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(revoked_at) ON TABLE public.platform_session TO gcos_ops_definer;


--
-- Name: TABLE product; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.product TO gcos_app;
GRANT SELECT ON TABLE public.product TO gcos_platform_definer_rls;
GRANT SELECT ON TABLE public.product TO gcos_s1_owner;
GRANT SELECT ON TABLE public.product TO gcos_refund_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.product TO gcos_internal_definer_owner;


--
-- Name: TABLE product_category_policy; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.product_category_policy TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.product_category_policy TO gcos_internal_definer_owner;


--
-- Name: TABLE provider_event_inbox; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.provider_event_inbox TO gcos_app;
GRANT SELECT ON TABLE public.provider_event_inbox TO gcos_order_binding_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.provider_event_inbox TO gcos_internal_definer_owner;


--
-- Name: TABLE provider_merchant_account; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.provider_merchant_account TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.provider_merchant_account TO gcos_internal_definer_owner;


--
-- Name: TABLE provider_onboarding_status; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.provider_onboarding_status TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.provider_onboarding_status TO gcos_internal_definer_owner;


--
-- Name: TABLE provider_transaction_binding; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.provider_transaction_binding TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.provider_transaction_binding TO gcos_internal_definer_owner;


--
-- Name: TABLE provider_webhook_audit; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.provider_webhook_audit TO gcos_app;
GRANT SELECT,INSERT ON TABLE public.provider_webhook_audit TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.provider_webhook_audit TO gcos_internal_definer_owner;


--
-- Name: TABLE provider_webhook_event; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.provider_webhook_event TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.provider_webhook_event TO gcos_internal_definer_owner;


--
-- Name: TABLE public_store_index; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.public_store_index TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.public_store_index TO gcos_public_index_definer;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.public_store_index TO gcos_internal_definer_owner;


--
-- Name: TABLE public_website_index; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.public_website_index TO gcos_app;
GRANT SELECT,INSERT,DELETE ON TABLE public.public_website_index TO gcos_public_index_definer;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.public_website_index TO gcos_internal_definer_owner;


--
-- Name: TABLE quota_reservation; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.quota_reservation TO gcos_app;
GRANT SELECT ON TABLE public.quota_reservation TO gcos_test_app;
GRANT SELECT,UPDATE ON TABLE public.quota_reservation TO gcos_quota_definer_owner;


--
-- Name: TABLE quote; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.quote TO gcos_app;
GRANT SELECT ON TABLE public.quote TO gcos_refund_owner;
GRANT SELECT ON TABLE public.quote TO gcos_order_binding_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.quote TO gcos_internal_definer_owner;


--
-- Name: TABLE quote_access; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.quote_access TO gcos_internal_definer_owner;


--
-- Name: TABLE quote_line; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.quote_line TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.quote_line TO gcos_internal_definer_owner;


--
-- Name: TABLE quote_order_binding; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.quote_order_binding TO gcos_internal_definer_owner;


--
-- Name: TABLE reconciliation_case; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.reconciliation_case TO gcos_internal_definer_owner;


--
-- Name: TABLE recovery_audit; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.recovery_audit TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.recovery_audit TO gcos_internal_definer_owner;


--
-- Name: TABLE refund_allowed_transition; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.refund_allowed_transition TO gcos_refund_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.refund_allowed_transition TO gcos_internal_definer_owner;


--
-- Name: TABLE refund_audit_log; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.refund_audit_log TO gcos_refund_platform_app;
GRANT SELECT,INSERT ON TABLE public.refund_audit_log TO gcos_order_binding_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.refund_audit_log TO gcos_internal_definer_owner;


--
-- Name: TABLE refund_evidence_identity; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.refund_evidence_identity TO gcos_refund_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.refund_evidence_identity TO gcos_internal_definer_owner;


--
-- Name: TABLE refund_request; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.refund_request TO gcos_refund_platform_app;
GRANT SELECT ON TABLE public.refund_request TO gcos_commercial_v1_definer;
GRANT SELECT,INSERT ON TABLE public.refund_request TO gcos_order_binding_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.refund_request TO gcos_internal_definer_owner;


--
-- Name: TABLE refund_status_transition; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.refund_status_transition TO gcos_refund_platform_app;
GRANT SELECT,INSERT ON TABLE public.refund_status_transition TO gcos_order_binding_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.refund_status_transition TO gcos_internal_definer_owner;


--
-- Name: TABLE reporting_metric_snapshot; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.reporting_metric_snapshot TO gcos_app;
GRANT SELECT,INSERT ON TABLE public.reporting_metric_snapshot TO gcos_test_app;
GRANT SELECT,INSERT ON TABLE public.reporting_metric_snapshot TO gcos_platform_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.reporting_metric_snapshot TO gcos_internal_definer_owner;


--
-- Name: TABLE scan_result; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.scan_result TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.scan_result TO gcos_internal_definer_owner;


--
-- Name: TABLE service_order; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.service_order TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.service_order TO gcos_internal_definer_owner;


--
-- Name: TABLE service_order_event; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.service_order_event TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.service_order_event TO gcos_internal_definer_owner;


--
-- Name: TABLE service_profile; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.service_profile TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.service_profile TO gcos_internal_definer_owner;


--
-- Name: TABLE settlement_application; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.settlement_application TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.settlement_application TO gcos_internal_definer_owner;


--
-- Name: TABLE settlement_report_batch; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.settlement_report_batch TO gcos_internal_definer_owner;


--
-- Name: TABLE store; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.store TO gcos_app;
GRANT SELECT ON TABLE public.store TO gcos_platform_definer_rls;
GRANT SELECT ON TABLE public.store TO gcos_refund_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.store TO gcos_internal_definer_owner;


--
-- Name: TABLE tenant; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.tenant TO gcos_app;
GRANT SELECT,UPDATE ON TABLE public.tenant TO gcos_platform_definer_rls;
GRANT SELECT ON TABLE public.tenant TO gcos_refund_owner;
GRANT SELECT ON TABLE public.tenant TO gcos_tenant_ctx_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.tenant TO gcos_internal_definer_owner;


--
-- Name: TABLE usage_event; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.usage_event TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.usage_event TO gcos_internal_definer_owner;
GRANT SELECT ON TABLE public.usage_event TO gcos_test_app;
GRANT SELECT,INSERT ON TABLE public.usage_event TO gcos_quota_definer_owner;


--
-- Name: TABLE website; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.website TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.website TO gcos_internal_definer_owner;


--
-- Name: COLUMN website.id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(id) ON TABLE public.website TO gcos_public_index_definer;


--
-- Name: COLUMN website.tenant_id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(tenant_id) ON TABLE public.website TO gcos_public_index_definer;


--
-- Name: COLUMN website.slug; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(slug) ON TABLE public.website TO gcos_public_index_definer;


--
-- Name: COLUMN website.deleted_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(deleted_at) ON TABLE public.website TO gcos_public_index_definer;


--
-- Name: TABLE website_page; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.website_page TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.website_page TO gcos_internal_definer_owner;


--
-- Name: TABLE website_publish; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.website_publish TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.website_publish TO gcos_internal_definer_owner;


--
-- Name: COLUMN website_publish.website_id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(website_id) ON TABLE public.website_publish TO gcos_public_index_definer;


--
-- Name: COLUMN website_publish.current_release_id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(current_release_id) ON TABLE public.website_publish TO gcos_public_index_definer;


--
-- Name: COLUMN website_publish.status; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(status) ON TABLE public.website_publish TO gcos_public_index_definer;


--
-- Name: TABLE website_release; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.website_release TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.website_release TO gcos_internal_definer_owner;


--
-- Name: TABLE website_template; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.website_template TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.website_template TO gcos_internal_definer_owner;


--
-- Name: TABLE website_theme; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.website_theme TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.website_theme TO gcos_internal_definer_owner;


--
-- Name: TABLE website_version; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.website_version TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.website_version TO gcos_internal_definer_owner;


--
-- PostgreSQL database dump complete
--

