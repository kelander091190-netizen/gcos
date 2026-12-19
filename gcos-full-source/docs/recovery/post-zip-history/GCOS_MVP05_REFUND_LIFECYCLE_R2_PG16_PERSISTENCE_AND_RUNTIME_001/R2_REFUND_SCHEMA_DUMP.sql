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
-- Name: public; Type: SCHEMA; Schema: -; Owner: pg_database_owner
--

CREATE SCHEMA public;


ALTER SCHEMA public OWNER TO pg_database_owner;

--
-- Name: SCHEMA public; Type: COMMENT; Schema: -; Owner: pg_database_owner
--

COMMENT ON SCHEMA public IS 'standard public schema';


--
-- Name: membership_role; Type: TYPE; Schema: public; Owner: gcos_test_admin
--

CREATE TYPE public.membership_role AS ENUM (
    'MERCHANT_OWNER',
    'MERCHANT_STAFF',
    'MERCHANT_FINANCE'
);


ALTER TYPE public.membership_role OWNER TO gcos_test_admin;

--
-- Name: platform_role_name; Type: TYPE; Schema: public; Owner: gcos_test_admin
--

CREATE TYPE public.platform_role_name AS ENUM (
    'PLATFORM_OWNER',
    'PLATFORM_ADMIN',
    'PLATFORM_SUPPORT',
    'PLATFORM_VIEWER'
);


ALTER TYPE public.platform_role_name OWNER TO gcos_test_admin;

--
-- Name: tenant_status; Type: TYPE; Schema: public; Owner: gcos_test_admin
--

CREATE TYPE public.tenant_status AS ENUM (
    'active',
    'suspended',
    'closed'
);


ALTER TYPE public.tenant_status OWNER TO gcos_test_admin;

--
-- Name: gcos_fee_line_build(character, character, timestamp with time zone, character, character varying, character[]); Type: FUNCTION; Schema: public; Owner: gcos_s1_owner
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


ALTER FUNCTION public.gcos_fee_line_build(p_quote_id character, p_tenant_id character, p_pricing_at timestamp with time zone, p_region_code character, p_pricing_currency character varying, p_fee_line_ids character[]) OWNER TO gcos_s1_owner;

--
-- Name: gcos_fee_policy_guard(); Type: FUNCTION; Schema: public; Owner: gcos_s1_owner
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


ALTER FUNCTION public.gcos_fee_policy_guard() OWNER TO gcos_s1_owner;

--
-- Name: gcos_fee_policy_require(text, text); Type: FUNCTION; Schema: public; Owner: gcos_s1_owner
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


ALTER FUNCTION public.gcos_fee_policy_require(p_token_hash text, p_permission text) OWNER TO gcos_s1_owner;

--
-- Name: gcos_financial_assert_owner_scope(text, text); Type: FUNCTION; Schema: public; Owner: gcos_financial_owner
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


ALTER FUNCTION public.gcos_financial_assert_owner_scope(p_owner_scope text, p_tenant_id text) OWNER TO gcos_financial_owner;

--
-- Name: gcos_financial_assert_tenant(text); Type: FUNCTION; Schema: public; Owner: gcos_financial_owner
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


ALTER FUNCTION public.gcos_financial_assert_tenant(p_tenant_id text) OWNER TO gcos_financial_owner;

--
-- Name: gcos_financial_get_event(text, text, text); Type: FUNCTION; Schema: public; Owner: gcos_financial_owner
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


ALTER FUNCTION public.gcos_financial_get_event(p_tenant_id text, p_scope text, p_key text) OWNER TO gcos_financial_owner;

--
-- Name: gcos_financial_get_journal(text, text, text); Type: FUNCTION; Schema: public; Owner: gcos_financial_owner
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


ALTER FUNCTION public.gcos_financial_get_journal(p_tenant_id text, p_scope text, p_key text) OWNER TO gcos_financial_owner;

--
-- Name: gcos_financial_get_reversal_state(text, text, text, boolean); Type: FUNCTION; Schema: public; Owner: gcos_financial_owner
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


ALTER FUNCTION public.gcos_financial_get_reversal_state(p_original_journal_id text, p_currency text, p_fee_type text, p_for_update boolean) OWNER TO gcos_financial_owner;

--
-- Name: gcos_financial_idempotency_finalize(text, text, text, text, text); Type: FUNCTION; Schema: public; Owner: gcos_financial_owner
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


ALTER FUNCTION public.gcos_financial_idempotency_finalize(p_scope text, p_tenant_id text, p_key text, p_journal_id text, p_outcome text) OWNER TO gcos_financial_owner;

--
-- Name: gcos_financial_idempotency_get(text, text, text); Type: FUNCTION; Schema: public; Owner: gcos_financial_owner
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


ALTER FUNCTION public.gcos_financial_idempotency_get(p_scope text, p_tenant_id text, p_key text) OWNER TO gcos_financial_owner;

--
-- Name: gcos_financial_idempotency_insert(jsonb); Type: FUNCTION; Schema: public; Owner: gcos_financial_owner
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


ALTER FUNCTION public.gcos_financial_idempotency_insert(p_payload jsonb) OWNER TO gcos_financial_owner;

--
-- Name: gcos_financial_immutable_guard(); Type: FUNCTION; Schema: public; Owner: gcos_financial_owner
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


ALTER FUNCTION public.gcos_financial_immutable_guard() OWNER TO gcos_financial_owner;

--
-- Name: gcos_financial_open_reconciliation(jsonb); Type: FUNCTION; Schema: public; Owner: gcos_financial_owner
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


ALTER FUNCTION public.gcos_financial_open_reconciliation(p_payload jsonb) OWNER TO gcos_financial_owner;

--
-- Name: gcos_financial_platform_visible(); Type: FUNCTION; Schema: public; Owner: gcos_financial_owner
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


ALTER FUNCTION public.gcos_financial_platform_visible() OWNER TO gcos_financial_owner;

--
-- Name: FUNCTION gcos_financial_platform_visible(); Type: COMMENT; Schema: public; Owner: gcos_financial_owner
--

COMMENT ON FUNCTION public.gcos_financial_platform_visible() IS 'Fail-closed platform context: session_user membership plus app.financial_platform=1.';


--
-- Name: gcos_financial_post_journal(jsonb); Type: FUNCTION; Schema: public; Owner: gcos_financial_owner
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


ALTER FUNCTION public.gcos_financial_post_journal(p_payload jsonb) OWNER TO gcos_financial_owner;

--
-- Name: gcos_financial_record_event(jsonb); Type: FUNCTION; Schema: public; Owner: gcos_financial_owner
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


ALTER FUNCTION public.gcos_financial_record_event(p_payload jsonb) OWNER TO gcos_financial_owner;

--
-- Name: gcos_financial_record_observation(jsonb); Type: FUNCTION; Schema: public; Owner: gcos_financial_owner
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


ALTER FUNCTION public.gcos_financial_record_observation(p_payload jsonb) OWNER TO gcos_financial_owner;

--
-- Name: gcos_financial_resolve_reversal_accounts(jsonb); Type: FUNCTION; Schema: public; Owner: gcos_financial_owner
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


ALTER FUNCTION public.gcos_financial_resolve_reversal_accounts(p_payload jsonb) OWNER TO gcos_financial_owner;

--
-- Name: gcos_financial_transition_event(jsonb); Type: FUNCTION; Schema: public; Owner: gcos_financial_owner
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


ALTER FUNCTION public.gcos_financial_transition_event(p_payload jsonb) OWNER TO gcos_financial_owner;

--
-- Name: gcos_financial_upsert_reversal_state(jsonb); Type: FUNCTION; Schema: public; Owner: gcos_financial_owner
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


ALTER FUNCTION public.gcos_financial_upsert_reversal_state(p_payload jsonb) OWNER TO gcos_financial_owner;

--
-- Name: gcos_financial_write_audit(jsonb); Type: FUNCTION; Schema: public; Owner: gcos_financial_owner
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


ALTER FUNCTION public.gcos_financial_write_audit(p_payload jsonb) OWNER TO gcos_financial_owner;

--
-- Name: gcos_guest_order_trust_anchor_create(character, text, character, text, character, character, boolean, text, character, character); Type: FUNCTION; Schema: public; Owner: gcos_s1_owner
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


ALTER FUNCTION public.gcos_guest_order_trust_anchor_create(p_order_id character, p_order_no text, p_tenant_id character, p_buyer_ref text, p_created_app_user_id character, p_email_digest character, p_email_verified boolean, p_source_channel text, p_quote_id character, p_checkout_attempt_id character) OWNER TO gcos_s1_owner;

--
-- Name: gcos_guest_order_trust_anchor_immutable_guard(); Type: FUNCTION; Schema: public; Owner: gcos_s1_owner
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


ALTER FUNCTION public.gcos_guest_order_trust_anchor_immutable_guard() OWNER TO gcos_s1_owner;

--
-- Name: gcos_guest_order_trust_anchor_lookup(text, text); Type: FUNCTION; Schema: public; Owner: gcos_s1_owner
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


ALTER FUNCTION public.gcos_guest_order_trust_anchor_lookup(p_buyer_ref text, p_order_no text) OWNER TO gcos_s1_owner;

--
-- Name: gcos_guest_order_trust_anchor_revoke(text, text, text); Type: FUNCTION; Schema: public; Owner: gcos_s1_owner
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


ALTER FUNCTION public.gcos_guest_order_trust_anchor_revoke(p_buyer_ref text, p_order_no text, p_revocation_reason text) OWNER TO gcos_s1_owner;

--
-- Name: gcos_migration_assert_allowed_v2(text, text, integer, text); Type: FUNCTION; Schema: public; Owner: gcos_test_admin
--

CREATE FUNCTION public.gcos_migration_assert_allowed_v2(p_migration_id text, p_direction text, p_generation integer, p_file_sha256 text) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_catalog'
    AS $$
DECLARE
  v_file_rel       TEXT;
  v_current        public.gcos_migration_current_v2%ROWTYPE;
  v_open_attempt   BIGINT;
BEGIN
  PERFORM public.gcos_migration_assert_no_unknown_attempt_v2();
  v_file_rel := public.gcos_migration_validate_registry_v2(
    p_migration_id, p_direction, p_file_sha256);

  SELECT * INTO v_current
    FROM public.gcos_migration_current_v2
   WHERE migration_id = p_migration_id;

  IF FOUND THEN
    IF v_current.direction = p_direction THEN
      RAISE EXCEPTION 'MIGRATION_SAME_DIRECTION_REPLAY: %/% generation % already current',
        p_migration_id, p_direction, v_current.generation USING ERRCODE = '55000';
    END IF;
    IF p_direction = 'DOWN' AND v_current.direction <> 'UP' THEN
      RAISE EXCEPTION 'MIGRATION_DOWN_PRECONDITION_FAILED: % current direction is %',
        p_migration_id, v_current.direction USING ERRCODE = '55000';
    END IF;
    IF v_current.generation >= p_generation THEN
      RAISE EXCEPTION 'MIGRATION_GENERATION_STALE: % target generation % is not newer than %',
        p_migration_id, p_generation, v_current.generation USING ERRCODE = '55000';
    END IF;
  ELSE
    IF p_direction = 'DOWN' THEN
      RAISE EXCEPTION 'MIGRATION_DOWN_PRECONDITION_FAILED: % has no UP current state',
        p_migration_id USING ERRCODE = '55000';
    END IF;
    IF p_generation <> 1 THEN
      RAISE EXCEPTION 'MIGRATION_GENERATION_INVALID: % first generation must be 1',
        p_migration_id USING ERRCODE = '55000';
    END IF;
  END IF;

  IF p_migration_id = '0009_platform_owner_lifecycle' AND p_direction = 'UP'
     AND EXISTS (
       SELECT 1 FROM public.gcos_migration_current_v2
        WHERE migration_id = '0010_platform_owner_audit_identity'
          AND direction = 'UP'
     ) THEN
    RAISE EXCEPTION 'MIGRATION_REPLAY_FORBIDDEN_AFTER_0010: 0009 cannot be replayed after 0010'
      USING ERRCODE = '55000';
  END IF;

  IF p_migration_id = '0010_platform_owner_audit_identity' AND p_direction = 'UP'
     AND NOT EXISTS (
       SELECT 1 FROM public.gcos_migration_current_v2
        WHERE migration_id = '0009_platform_owner_lifecycle'
          AND direction = 'UP'
     ) THEN
    RAISE EXCEPTION 'MIGRATION_PRECONDITION_FAILED: 0010 requires 0009 UP current state'
      USING ERRCODE = '55000';
  END IF;

  SELECT a.attempt_id INTO v_open_attempt
    FROM public.gcos_migration_attempt_v2 a
   WHERE a.migration_id = p_migration_id
     AND a.direction = p_direction
     AND a.generation = p_generation
     AND a.file_sha256 = p_file_sha256
     AND a.attempt_status = 'ATTEMPTING'
   ORDER BY a.attempt_id DESC
   LIMIT 1;

  IF v_open_attempt IS NULL THEN
    RAISE EXCEPTION 'MIGRATION_ATTEMPT_NOT_REGISTERED: %/% generation % has no open attempt',
      p_migration_id, p_direction, p_generation USING ERRCODE = '55000';
  END IF;
END
$$;


ALTER FUNCTION public.gcos_migration_assert_allowed_v2(p_migration_id text, p_direction text, p_generation integer, p_file_sha256 text) OWNER TO gcos_test_admin;

--
-- Name: gcos_migration_assert_attempt_allowed_v2(bigint, text); Type: FUNCTION; Schema: public; Owner: gcos_test_admin
--

CREATE FUNCTION public.gcos_migration_assert_attempt_allowed_v2(p_attempt_id bigint, p_file_sha256 text) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_catalog'
    AS $$
DECLARE
  v_attempt public.gcos_migration_attempt_v2%ROWTYPE;
BEGIN
  SELECT * INTO v_attempt
    FROM public.gcos_migration_attempt_v2
   WHERE attempt_id = p_attempt_id
     AND attempt_status = 'ATTEMPTING'
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MIGRATION_ATTEMPT_NOT_OPEN: attempt % is absent or not ATTEMPTING',
      p_attempt_id USING ERRCODE = '55000';
  END IF;

  IF v_attempt.file_sha256 <> p_file_sha256 THEN
    RAISE EXCEPTION 'MIGRATION_ATTEMPT_SHA_MISMATCH: attempt % SHA differs from supplied SHA',
      p_attempt_id USING ERRCODE = '55000';
  END IF;

  PERFORM public.gcos_migration_assert_allowed_v2(
    v_attempt.migration_id, v_attempt.direction, v_attempt.generation, p_file_sha256);
END
$$;


ALTER FUNCTION public.gcos_migration_assert_attempt_allowed_v2(p_attempt_id bigint, p_file_sha256 text) OWNER TO gcos_test_admin;

--
-- Name: gcos_migration_assert_no_unknown_attempt_v2(); Type: FUNCTION; Schema: public; Owner: gcos_test_admin
--

CREATE FUNCTION public.gcos_migration_assert_no_unknown_attempt_v2() RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_catalog'
    AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.gcos_migration_attempt_v2
     WHERE attempt_status = 'UNKNOWN'
  ) THEN
    RAISE EXCEPTION 'MIGRATION_UNKNOWN_GLOBAL_BLOCK: unresolved UNKNOWN attempt blocks all migrations'
      USING ERRCODE = '55000';
  END IF;
END
$$;


ALTER FUNCTION public.gcos_migration_assert_no_unknown_attempt_v2() OWNER TO gcos_test_admin;

--
-- Name: gcos_migration_attempt_abort_v2(bigint, text, text, character); Type: FUNCTION; Schema: public; Owner: gcos_test_admin
--

CREATE FUNCTION public.gcos_migration_attempt_abort_v2(p_attempt_id bigint, p_resolved_status text, p_resolution_evidence text, p_evidence_sha256 character) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_catalog'
    AS $_$
DECLARE
  v_attempt public.gcos_migration_attempt_v2%ROWTYPE;
BEGIN
  IF p_resolved_status NOT IN ('FAILED','UNKNOWN') THEN
    RAISE EXCEPTION 'MIGRATION_ATTEMPT_ABORT_STATUS_INVALID: resolved status must be FAILED or UNKNOWN'
      USING ERRCODE = '55000';
  END IF;

  IF p_resolution_evidence IS NULL OR length(btrim(p_resolution_evidence)) < 8 THEN
    RAISE EXCEPTION 'MIGRATION_ATTEMPT_ABORT_EVIDENCE_REQUIRED'
      USING ERRCODE = '55000';
  END IF;

  IF p_evidence_sha256 IS NULL OR p_evidence_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'MIGRATION_ATTEMPT_ABORT_EVIDENCE_SHA_INVALID'
      USING ERRCODE = '55000';
  END IF;

  SELECT * INTO v_attempt
    FROM public.gcos_migration_attempt_v2
   WHERE attempt_id = p_attempt_id
     AND attempt_status = 'ATTEMPTING'
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MIGRATION_ATTEMPT_NOT_OPEN: attempt % is absent or not ATTEMPTING',
      p_attempt_id USING ERRCODE = '55000';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.gcos_migration_applied_v2 a
     WHERE a.migration_id = v_attempt.migration_id
       AND a.direction = v_attempt.direction
       AND a.generation = v_attempt.generation
  ) THEN
    RAISE EXCEPTION 'MIGRATION_ATTEMPT_ABORT_INCONSISTENT: APPLIED row exists for attempt %',
      p_attempt_id USING ERRCODE = '55000';
  END IF;

  UPDATE public.gcos_migration_attempt_v2 a
     SET attempt_status = p_resolved_status,
         transaction_result = CASE WHEN p_resolved_status = 'FAILED'
                                   THEN 'ROLLED_BACK' ELSE 'UNKNOWN' END,
         finished_at = now(),
         resolved_by = session_user,
         resolved_at = now(),
         resolution_evidence_ref = p_resolution_evidence,
         evidence_sha256 = p_evidence_sha256
   WHERE a.attempt_id = p_attempt_id;
END
$_$;


ALTER FUNCTION public.gcos_migration_attempt_abort_v2(p_attempt_id bigint, p_resolved_status text, p_resolution_evidence text, p_evidence_sha256 character) OWNER TO gcos_test_admin;

--
-- Name: gcos_migration_attempt_begin_v2(text, text, text, text); Type: FUNCTION; Schema: public; Owner: gcos_test_admin
--

CREATE FUNCTION public.gcos_migration_attempt_begin_v2(p_migration_id text, p_direction text, p_file_sha256 text, p_evidence_ref text DEFAULT NULL::text) RETURNS bigint
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_catalog'
    AS $$
DECLARE
  v_generation INTEGER;
  v_attempt_id BIGINT;
BEGIN
  PERFORM public.gcos_migration_assert_no_unknown_attempt_v2();
  PERFORM public.gcos_migration_validate_registry_v2(
    p_migration_id, p_direction, p_file_sha256);
  v_generation := public.gcos_migration_target_generation_v2(p_migration_id);

  IF EXISTS (
    SELECT 1 FROM public.gcos_migration_current_v2
     WHERE migration_id = p_migration_id AND direction = p_direction
  ) THEN
    RAISE EXCEPTION 'MIGRATION_SAME_DIRECTION_REPLAY: %/% already current',
      p_migration_id, p_direction USING ERRCODE = '55000';
  END IF;

  IF p_direction = 'DOWN' AND NOT EXISTS (
    SELECT 1 FROM public.gcos_migration_current_v2
     WHERE migration_id = p_migration_id AND direction = 'UP'
  ) THEN
    RAISE EXCEPTION 'MIGRATION_DOWN_PRECONDITION_FAILED: % has no UP current state',
      p_migration_id USING ERRCODE = '55000';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.gcos_migration_attempt_v2
     WHERE migration_id = p_migration_id
       AND direction = p_direction
       AND generation = v_generation
       AND attempt_status = 'ATTEMPTING'
  ) THEN
    RAISE EXCEPTION 'MIGRATION_ATTEMPT_ALREADY_OPEN: %/% generation % already open',
      p_migration_id, p_direction, v_generation USING ERRCODE = '55000';
  END IF;

  INSERT INTO public.gcos_migration_attempt_v2
    (migration_id, direction, generation, file_sha256, attempt_status,
     transaction_result, evidence_ref, operator)
  VALUES
    (p_migration_id, p_direction, v_generation, p_file_sha256, 'ATTEMPTING',
     'UNKNOWN', p_evidence_ref, session_user)
  RETURNING attempt_id INTO v_attempt_id;

  RETURN v_attempt_id;
END
$$;


ALTER FUNCTION public.gcos_migration_attempt_begin_v2(p_migration_id text, p_direction text, p_file_sha256 text, p_evidence_ref text) OWNER TO gcos_test_admin;

--
-- Name: gcos_migration_attempt_finish_v2(bigint, text, text, text, text); Type: FUNCTION; Schema: public; Owner: gcos_test_admin
--

CREATE FUNCTION public.gcos_migration_attempt_finish_v2(p_attempt_id bigint, p_outcome text, p_sqlstate text DEFAULT NULL::text, p_error_message text DEFAULT NULL::text, p_evidence_ref text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_catalog'
    AS $$
DECLARE
  v_attempt        public.gcos_migration_attempt_v2%ROWTYPE;
  v_new_status     TEXT;
  v_new_txn_result TEXT;
BEGIN
  IF p_outcome NOT IN ('SUCCEEDED','FAILED','UNKNOWN') THEN
    RAISE EXCEPTION 'MIGRATION_OUTCOME_INVALID: outcome must be SUCCEEDED, FAILED or UNKNOWN'
      USING ERRCODE = '55000';
  END IF;

  SELECT * INTO v_attempt
    FROM public.gcos_migration_attempt_v2
   WHERE attempt_id = p_attempt_id
     AND attempt_status = 'ATTEMPTING'
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MIGRATION_ATTEMPT_NOT_OPEN: attempt % is absent or not ATTEMPTING',
      p_attempt_id USING ERRCODE = '55000';
  END IF;

  IF p_outcome = 'SUCCEEDED' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.gcos_migration_applied_v2 a
       WHERE a.migration_id = v_attempt.migration_id
         AND a.direction = v_attempt.direction
         AND a.generation = v_attempt.generation
         AND a.file_sha256 = v_attempt.file_sha256
    ) THEN
      RAISE EXCEPTION 'MIGRATION_OUTCOME_INCONSISTENT: attempt % reports success but no APPLIED row exists',
        p_attempt_id USING ERRCODE = '55000';
    END IF;
    v_new_status := 'SUCCEEDED';
    v_new_txn_result := 'COMMITTED';
  ELSIF p_outcome = 'FAILED' THEN
    IF EXISTS (
      SELECT 1 FROM public.gcos_migration_applied_v2 a
       WHERE a.migration_id = v_attempt.migration_id
         AND a.direction = v_attempt.direction
         AND a.generation = v_attempt.generation
         AND a.file_sha256 = v_attempt.file_sha256
    ) THEN
      RAISE EXCEPTION 'MIGRATION_OUTCOME_INCONSISTENT: attempt % reports failure but an APPLIED row exists',
        p_attempt_id USING ERRCODE = '55000';
    END IF;
    v_new_status := 'FAILED';
    v_new_txn_result := 'ROLLED_BACK';
  ELSE
    v_new_status := 'UNKNOWN';
    v_new_txn_result := 'UNKNOWN';
  END IF;

  UPDATE public.gcos_migration_attempt_v2 a
     SET attempt_status = v_new_status,
         transaction_result = v_new_txn_result,
         finished_at = CASE WHEN p_outcome = 'UNKNOWN' THEN NULL ELSE now() END,
         sqlstate = p_sqlstate,
         error_message = p_error_message,
         evidence_ref = COALESCE(p_evidence_ref, a.evidence_ref)
   WHERE a.attempt_id = p_attempt_id;
END
$$;


ALTER FUNCTION public.gcos_migration_attempt_finish_v2(p_attempt_id bigint, p_outcome text, p_sqlstate text, p_error_message text, p_evidence_ref text) OWNER TO gcos_test_admin;

--
-- Name: gcos_migration_attempt_resolve_v2(bigint, text, text, character); Type: FUNCTION; Schema: public; Owner: gcos_test_admin
--

CREATE FUNCTION public.gcos_migration_attempt_resolve_v2(p_attempt_id bigint, p_resolved_status text, p_resolution_evidence text, p_evidence_sha256 character) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_catalog'
    AS $_$
DECLARE
  v_attempt        public.gcos_migration_attempt_v2%ROWTYPE;
  v_new_txn_result TEXT;
BEGIN
  IF p_resolved_status NOT IN ('SUCCEEDED','FAILED') THEN
    RAISE EXCEPTION 'MIGRATION_RESOLUTION_INVALID: resolved status must be SUCCEEDED or FAILED'
      USING ERRCODE = '55000';
  END IF;

  IF p_resolution_evidence IS NULL OR length(btrim(p_resolution_evidence)) < 8 THEN
    RAISE EXCEPTION 'MIGRATION_RESOLUTION_EVIDENCE_REQUIRED: verifiable evidence reference is mandatory'
      USING ERRCODE = '55000';
  END IF;

  IF p_evidence_sha256 IS NULL OR p_evidence_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'MIGRATION_RESOLUTION_EVIDENCE_SHA_INVALID: evidence SHA-256 must be lowercase hex(64)'
      USING ERRCODE = '55000';
  END IF;

  SELECT * INTO v_attempt
    FROM public.gcos_migration_attempt_v2
   WHERE attempt_id = p_attempt_id
     AND attempt_status = 'UNKNOWN'
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MIGRATION_ATTEMPT_NOT_UNKNOWN: attempt % is absent or not UNKNOWN',
      p_attempt_id USING ERRCODE = '55000';
  END IF;

  IF p_resolved_status = 'SUCCEEDED' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.gcos_migration_applied_v2 a
       WHERE a.migration_id = v_attempt.migration_id
         AND a.direction = v_attempt.direction
         AND a.generation = v_attempt.generation
         AND a.file_sha256 = v_attempt.file_sha256
    ) THEN
      RAISE EXCEPTION 'MIGRATION_RESOLUTION_INCONSISTENT: no APPLIED row supports SUCCEEDED resolution'
        USING ERRCODE = '55000';
    END IF;
    v_new_txn_result := 'COMMITTED';
  ELSE
    IF EXISTS (
      SELECT 1 FROM public.gcos_migration_applied_v2 a
       WHERE a.migration_id = v_attempt.migration_id
         AND a.direction = v_attempt.direction
         AND a.generation = v_attempt.generation
         AND a.file_sha256 = v_attempt.file_sha256
    ) THEN
      RAISE EXCEPTION 'MIGRATION_RESOLUTION_INCONSISTENT: APPLIED row exists; cannot resolve as FAILED'
        USING ERRCODE = '55000';
    END IF;
    v_new_txn_result := 'ROLLED_BACK';
  END IF;

  UPDATE public.gcos_migration_attempt_v2 a
     SET attempt_status = p_resolved_status,
         transaction_result = v_new_txn_result,
         finished_at = now(),
         resolved_by = session_user,
         resolved_at = now(),
         resolution_evidence_ref = p_resolution_evidence,
         evidence_sha256 = p_evidence_sha256
   WHERE a.attempt_id = p_attempt_id;
END
$_$;


ALTER FUNCTION public.gcos_migration_attempt_resolve_v2(p_attempt_id bigint, p_resolved_status text, p_resolution_evidence text, p_evidence_sha256 character) OWNER TO gcos_test_admin;

--
-- Name: gcos_migration_baseline_assert_lifecycle_allowed_v2(text, text); Type: FUNCTION; Schema: public; Owner: gcos_test_admin
--

CREATE FUNCTION public.gcos_migration_baseline_assert_lifecycle_allowed_v2(p_migration_id text, p_direction text) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_catalog'
    AS $$
DECLARE
  v_state TEXT := public.gcos_migration_baseline_state_v2(p_migration_id);
BEGIN
  IF v_state = 'NOT_VERIFIED' THEN
    RAISE EXCEPTION 'MIGRATION_BASELINE_NOT_VERIFIED: % has no verified lifecycle state',
      p_migration_id USING ERRCODE = '55000';
  END IF;

  IF p_direction = 'DOWN' AND v_state = 'NOT_APPLIED' THEN
    RAISE EXCEPTION 'MIGRATION_BASELINE_NOT_APPLIED: % cannot be DOWNed',
      p_migration_id USING ERRCODE = '55000';
  END IF;
END
$$;


ALTER FUNCTION public.gcos_migration_baseline_assert_lifecycle_allowed_v2(p_migration_id text, p_direction text) OWNER TO gcos_test_admin;

--
-- Name: gcos_migration_baseline_mark_applied_v2(text, text, character); Type: FUNCTION; Schema: public; Owner: gcos_test_admin
--

CREATE FUNCTION public.gcos_migration_baseline_mark_applied_v2(p_migration_id text, p_evidence_ref text, p_evidence_sha256 character) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_catalog'
    AS $_$
BEGIN
  IF p_evidence_ref IS NULL OR length(btrim(p_evidence_ref)) < 8 THEN
    RAISE EXCEPTION 'MIGRATION_BASELINE_EVIDENCE_REQUIRED'
      USING ERRCODE = '55000';
  END IF;
  IF p_evidence_sha256 IS NULL OR p_evidence_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'MIGRATION_BASELINE_EVIDENCE_SHA_INVALID'
      USING ERRCODE = '55000';
  END IF;

  UPDATE public.gcos_migration_baseline_v2 b
     SET state = 'APPLIED',
         evidence_ref = p_evidence_ref,
         evidence_sha256 = p_evidence_sha256,
         verified_at = now(),
         recorded_by = session_user
   WHERE b.migration_id = p_migration_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MIGRATION_BASELINE_MISSING: %', p_migration_id
      USING ERRCODE = '55000';
  END IF;
END
$_$;


ALTER FUNCTION public.gcos_migration_baseline_mark_applied_v2(p_migration_id text, p_evidence_ref text, p_evidence_sha256 character) OWNER TO gcos_test_admin;

--
-- Name: gcos_migration_baseline_restore_v2(text, text, character, jsonb); Type: FUNCTION; Schema: public; Owner: gcos_test_admin
--

CREATE FUNCTION public.gcos_migration_baseline_restore_v2(p_target_database text, p_evidence_ref text, p_evidence_sha256 character, p_state_json jsonb) RETURNS integer
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_catalog'
    AS $_$
DECLARE
  v_item        JSONB;
  v_migration_id TEXT;
  v_state       TEXT;
  v_file_rel    TEXT;
  v_sha         CHAR(64);
  v_applied_at  TIMESTAMPTZ;
  v_count       INTEGER := 0;
BEGIN
  IF p_target_database IS NULL OR p_target_database <> current_database() THEN
    RAISE EXCEPTION 'MIGRATION_BASELINE_TARGET_MISMATCH: % is not current database %',
      p_target_database, current_database() USING ERRCODE = '55000';
  END IF;

  IF p_evidence_ref IS NULL OR length(btrim(p_evidence_ref)) < 8 THEN
    RAISE EXCEPTION 'MIGRATION_BASELINE_EVIDENCE_REQUIRED'
      USING ERRCODE = '55000';
  END IF;

  IF p_evidence_sha256 IS NULL OR p_evidence_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'MIGRATION_BASELINE_EVIDENCE_SHA_INVALID'
      USING ERRCODE = '55000';
  END IF;

  IF jsonb_typeof(p_state_json) <> 'array' OR jsonb_array_length(p_state_json) <> 24 THEN
    RAISE EXCEPTION 'MIGRATION_BASELINE_JSON_INVALID: expected array of 24 migration states'
      USING ERRCODE = '55000';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.gcos_migration_attempt_v2
     WHERE attempt_status IN ('UNKNOWN','ATTEMPTING')
  ) THEN
    RAISE EXCEPTION 'MIGRATION_BASELINE_OPEN_ATTEMPT_BLOCK: UNKNOWN or ATTEMPTING must be formally resolved first'
      USING ERRCODE = '55000';
  END IF;

  IF (SELECT count(*) FROM public.gcos_migration_registry_v2) <> 48 THEN
    RAISE EXCEPTION 'MIGRATION_BASELINE_REGISTRY_INVALID: expected 48 registry rows'
      USING ERRCODE = '55000';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_state_json)
  LOOP
    v_migration_id := v_item->>'migration_id';
    v_state := v_item->>'state';

    IF v_migration_id IS NULL OR v_state IS NULL THEN
      RAISE EXCEPTION 'MIGRATION_BASELINE_JSON_FIELD_MISSING'
        USING ERRCODE = '55000';
    END IF;
    IF v_state NOT IN ('APPLIED','SUPERSEDED','NOT_APPLIED','NOT_VERIFIED') THEN
      RAISE EXCEPTION 'MIGRATION_BASELINE_STATE_INVALID: %/%', v_migration_id, v_state
        USING ERRCODE = '55000';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.gcos_migration_registry_v2
       WHERE migration_id = v_migration_id AND direction = 'UP'
    ) THEN
      RAISE EXCEPTION 'MIGRATION_BASELINE_NOT_REGISTERED: %', v_migration_id
        USING ERRCODE = '55000';
    END IF;
    IF (v_item->>'evidence_sha256') !~ '^[0-9a-f]{64}$' THEN
      RAISE EXCEPTION 'MIGRATION_BASELINE_ROW_SHA_INVALID: %', v_migration_id
        USING ERRCODE = '55000';
    END IF;
  END LOOP;

  DELETE FROM public.gcos_migration_current_v2;
  DELETE FROM public.gcos_migration_applied_v2;
  DELETE FROM public.gcos_migration_baseline_v2;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_state_json)
  LOOP
    v_migration_id := v_item->>'migration_id';
    v_state := v_item->>'state';

    INSERT INTO public.gcos_migration_baseline_v2
      (migration_id, state, generation, evidence_ref, evidence_sha256,
       verified_at, recorded_by, notes)
    VALUES
      (v_migration_id, v_state, 1,
       COALESCE(v_item->>'evidence_ref', p_evidence_ref),
       (v_item->>'evidence_sha256')::CHAR(64),
       COALESCE((v_item->>'verified_at')::TIMESTAMPTZ, now()),
       session_user,
       v_item->>'notes');

    IF v_state IN ('APPLIED','SUPERSEDED') THEN
      SELECT r.file_rel, r.expected_sha256
        INTO v_file_rel, v_sha
        FROM public.gcos_migration_registry_v2 r
       WHERE r.migration_id = v_migration_id AND r.direction = 'UP';

      v_applied_at := COALESCE((v_item->>'applied_at')::TIMESTAMPTZ, now());

      INSERT INTO public.gcos_migration_applied_v2
        (migration_id, direction, generation, file_rel, file_sha256,
         applied_at, transaction_result, recorded_by, evidence_ref)
      VALUES
        (v_migration_id, 'UP', 1, v_file_rel, v_sha, v_applied_at,
         'COMMITTED', session_user,
         COALESCE(v_item->>'evidence_ref', p_evidence_ref));

      INSERT INTO public.gcos_migration_current_v2
        (migration_id, direction, generation, file_rel, file_sha256,
         applied_at, evidence_ref, recorded_by)
      VALUES
        (v_migration_id, 'UP', 1, v_file_rel, v_sha, v_applied_at,
         COALESCE(v_item->>'evidence_ref', p_evidence_ref), session_user);

      v_count := v_count + 1;
    END IF;
  END LOOP;

  INSERT INTO public.gcos_migration_baseline_restore_audit_v2
    (target_database, evidence_ref, evidence_sha256, summary)
  VALUES
    (p_target_database, p_evidence_ref, p_evidence_sha256,
     jsonb_build_object(
       'states', 24,
       'lifecycle_applied', v_count,
       'source', 'LIVE_STRUCTURE_EVIDENCE',
       'legacy_committed_is_structural_proof', false
     ));

  PERFORM public.gcos_migration_assert_no_unknown_attempt_v2();
  RETURN v_count;
END
$_$;


ALTER FUNCTION public.gcos_migration_baseline_restore_v2(p_target_database text, p_evidence_ref text, p_evidence_sha256 character, p_state_json jsonb) OWNER TO gcos_test_admin;

--
-- Name: gcos_migration_baseline_state_v2(text); Type: FUNCTION; Schema: public; Owner: gcos_test_admin
--

CREATE FUNCTION public.gcos_migration_baseline_state_v2(p_migration_id text) RETURNS text
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_catalog'
    AS $$
DECLARE
  v_state TEXT;
BEGIN
  SELECT state INTO v_state
    FROM public.gcos_migration_baseline_v2
   WHERE migration_id = p_migration_id;

  RETURN COALESCE(v_state, 'NOT_APPLIED');
END
$$;


ALTER FUNCTION public.gcos_migration_baseline_state_v2(p_migration_id text) OWNER TO gcos_test_admin;

--
-- Name: gcos_migration_import_legacy_applied_v2(text); Type: FUNCTION; Schema: public; Owner: gcos_test_admin
--

CREATE FUNCTION public.gcos_migration_import_legacy_applied_v2(p_evidence_ref text) RETURNS integer
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_catalog'
    AS $$
DECLARE
  r           RECORD;
  v_count     INTEGER := 0;
  v_file_rel  TEXT;
BEGIN
  IF p_evidence_ref IS NULL OR length(btrim(p_evidence_ref)) < 8 THEN
    RAISE EXCEPTION 'MIGRATION_LEGACY_IMPORT_EVIDENCE_REQUIRED'
      USING ERRCODE = '55000';
  END IF;

  IF to_regclass('public.gcos_migration_applied') IS NULL THEN
    RETURN 0;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.gcos_migration_applied WHERE direction <> 'UP'
  ) THEN
    RAISE EXCEPTION 'MIGRATION_LEGACY_DOWN_STATE_UNEXPECTED: manual recovery required'
      USING ERRCODE = '55000';
  END IF;

  FOR r IN
    SELECT a.migration_id, a.file_sha256, a.file_rel
      FROM public.gcos_migration_applied a
     ORDER BY a.migration_id
  LOOP
    SELECT s.file_rel INTO v_file_rel
      FROM public.gcos_migration_registry_v2 s
     WHERE s.migration_key = r.migration_id || ':UP';

    IF v_file_rel IS NULL THEN
      RAISE EXCEPTION 'MIGRATION_LEGACY_NOT_REGISTERED: %', r.migration_id
        USING ERRCODE = '55000';
    END IF;

    IF r.file_sha256 <> (
      SELECT s.expected_sha256 FROM public.gcos_migration_registry_v2 s
       WHERE s.migration_key = r.migration_id || ':UP'
    ) THEN
      RAISE EXCEPTION 'MIGRATION_LEGACY_SHA_CONFLICT: %', r.migration_id
        USING ERRCODE = '55000';
    END IF;

    INSERT INTO public.gcos_migration_applied_v2
      (migration_id, direction, generation, file_rel, file_sha256,
       applied_at, transaction_result, recorded_by, evidence_ref)
    VALUES
      (r.migration_id, 'UP', 1, v_file_rel, r.file_sha256, now(),
       'COMMITTED', session_user, p_evidence_ref)
    ON CONFLICT (migration_id, direction, generation) DO NOTHING;

    INSERT INTO public.gcos_migration_current_v2
      (migration_id, direction, generation, file_rel, file_sha256,
       applied_at, evidence_ref, recorded_by)
    VALUES
      (r.migration_id, 'UP', 1, v_file_rel, r.file_sha256, now(),
       p_evidence_ref, session_user)
    ON CONFLICT (migration_id) DO NOTHING;

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END
$$;


ALTER FUNCTION public.gcos_migration_import_legacy_applied_v2(p_evidence_ref text) OWNER TO gcos_test_admin;

--
-- Name: gcos_migration_mark_applied_v2(bigint, text, text); Type: FUNCTION; Schema: public; Owner: gcos_test_admin
--

CREATE FUNCTION public.gcos_migration_mark_applied_v2(p_attempt_id bigint, p_file_sha256 text, p_evidence_ref text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_catalog'
    AS $$
DECLARE
  v_attempt public.gcos_migration_attempt_v2%ROWTYPE;
  v_file_rel TEXT;
BEGIN
  SELECT * INTO v_attempt
    FROM public.gcos_migration_attempt_v2
   WHERE attempt_id = p_attempt_id
     AND attempt_status = 'ATTEMPTING'
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MIGRATION_ATTEMPT_NOT_OPEN: attempt % is absent or not ATTEMPTING',
      p_attempt_id USING ERRCODE = '55000';
  END IF;

  PERFORM public.gcos_migration_assert_allowed_v2(
    v_attempt.migration_id, v_attempt.direction, v_attempt.generation, p_file_sha256);

  SELECT r.file_rel INTO v_file_rel
    FROM public.gcos_migration_registry_v2 r
   WHERE r.migration_key = v_attempt.migration_id || ':' || v_attempt.direction;

  INSERT INTO public.gcos_migration_applied_v2
    (migration_id, direction, generation, file_rel, file_sha256,
     applied_at, transaction_result, recorded_by, evidence_ref)
  VALUES
    (v_attempt.migration_id, v_attempt.direction, v_attempt.generation,
     v_file_rel, p_file_sha256, now(), 'COMMITTED', session_user,
     COALESCE(p_evidence_ref, v_attempt.evidence_ref));

  INSERT INTO public.gcos_migration_current_v2
    (migration_id, direction, generation, file_rel, file_sha256,
     applied_at, evidence_ref, recorded_by)
  VALUES
    (v_attempt.migration_id, v_attempt.direction, v_attempt.generation,
     v_file_rel, p_file_sha256, now(),
     COALESCE(p_evidence_ref, v_attempt.evidence_ref), session_user)
  ON CONFLICT (migration_id) DO UPDATE
     SET direction = EXCLUDED.direction,
         generation = EXCLUDED.generation,
         file_rel = EXCLUDED.file_rel,
         file_sha256 = EXCLUDED.file_sha256,
         applied_at = EXCLUDED.applied_at,
         evidence_ref = EXCLUDED.evidence_ref,
         recorded_by = EXCLUDED.recorded_by;
END
$$;


ALTER FUNCTION public.gcos_migration_mark_applied_v2(p_attempt_id bigint, p_file_sha256 text, p_evidence_ref text) OWNER TO gcos_test_admin;

--
-- Name: gcos_migration_registry_extend_0023_pay_ei(); Type: FUNCTION; Schema: public; Owner: gcos_test_admin
--

CREATE FUNCTION public.gcos_migration_registry_extend_0023_pay_ei() RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_catalog'
    AS $$
DECLARE
  v_up_sha   CONSTANT TEXT := '7aee7f8f390eb80668e1665af984c4fe87978f95474cecfc62b0877d75268ee8';
  v_down_sha CONSTANT TEXT := '82bdc0a91a0b931f61fd5c052ab2aba0e24aa67924b22cc783b96e373e217de4';
  r RECORD;
BEGIN
  FOR r IN
    SELECT *
      FROM (VALUES
        ('0023_payment_event_intake:UP',
         '0023_payment_event_intake', 'UP',
         'infrastructure/db/0023_payment_event_intake.sql', v_up_sha, 25),
        ('0023_payment_event_intake:DOWN',
         '0023_payment_event_intake', 'DOWN',
         'infrastructure/db/0023_payment_event_intake.down.sql', v_down_sha, 25)
      ) AS x(migration_key, migration_id, direction, file_rel, expected_sha256, step_order)
  LOOP
    IF EXISTS (
      SELECT 1 FROM public.gcos_migration_registry_v2 s
       WHERE s.migration_key = r.migration_key
    ) THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.gcos_migration_registry_v2 s
         WHERE s.migration_key = r.migration_key
           AND s.migration_id = r.migration_id
           AND s.direction = r.direction
           AND s.file_rel = r.file_rel
           AND s.expected_sha256 = r.expected_sha256
           AND s.step_order = r.step_order
      ) THEN
        RAISE EXCEPTION 'MIGRATION_REGISTRY_0023_CONFLICT: %', r.migration_key
          USING ERRCODE = '55000';
      END IF;
    ELSE
      INSERT INTO public.gcos_migration_registry_v2
        (migration_key, migration_id, direction, file_rel, expected_sha256, step_order, enabled)
      VALUES
        (r.migration_key, r.migration_id, r.direction, r.file_rel,
         r.expected_sha256, r.step_order, TRUE);
    END IF;
  END LOOP;
END
$$;


ALTER FUNCTION public.gcos_migration_registry_extend_0023_pay_ei() OWNER TO gcos_test_admin;

--
-- Name: gcos_migration_registry_extend_0024_financial_ledger(); Type: FUNCTION; Schema: public; Owner: gcos_test_admin
--

CREATE FUNCTION public.gcos_migration_registry_extend_0024_financial_ledger() RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_catalog'
    AS $$
DECLARE
  v_up_sha   CONSTANT TEXT := 'f7ab0570caf2e3c41ed2d86454ccfe01e9c1c2a1fc103790455ed67135fca80d';
  v_down_sha CONSTANT TEXT := 'fe9db5128204e4e94887239e178b23c74a5234a08a8e70bea5886b077c4005d5';
  r RECORD;
BEGIN
  FOR r IN
    SELECT *
      FROM (VALUES
        ('0024_financial_ledger:UP',
         '0024_financial_ledger', 'UP',
         'infrastructure/db/0024_financial_ledger.sql', v_up_sha, 26),
        ('0024_financial_ledger:DOWN',
         '0024_financial_ledger', 'DOWN',
         'infrastructure/db/0024_financial_ledger.down.sql', v_down_sha, 26)
      ) AS x(migration_key, migration_id, direction, file_rel, expected_sha256, step_order)
  LOOP
    IF EXISTS (
      SELECT 1 FROM public.gcos_migration_registry_v2 s
       WHERE s.migration_key = r.migration_key
    ) THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.gcos_migration_registry_v2 s
         WHERE s.migration_key = r.migration_key
           AND s.migration_id = r.migration_id
           AND s.direction = r.direction
           AND s.file_rel = r.file_rel
           AND s.expected_sha256 = r.expected_sha256
           AND s.step_order = r.step_order
      ) THEN
        RAISE EXCEPTION 'MIGRATION_REGISTRY_0024_CONFLICT: %', r.migration_key
          USING ERRCODE = '55000';
      END IF;
    ELSE
      INSERT INTO public.gcos_migration_registry_v2
        (migration_key, migration_id, direction, file_rel, expected_sha256, step_order, enabled)
      VALUES
        (r.migration_key, r.migration_id, r.direction, r.file_rel,
         r.expected_sha256, r.step_order, TRUE);
    END IF;
  END LOOP;
END
$$;


ALTER FUNCTION public.gcos_migration_registry_extend_0024_financial_ledger() OWNER TO gcos_test_admin;

--
-- Name: gcos_migration_registry_extend_0025_refund_lifecycle(); Type: FUNCTION; Schema: public; Owner: gcos_test_admin
--

CREATE FUNCTION public.gcos_migration_registry_extend_0025_refund_lifecycle() RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_catalog'
    AS $$
DECLARE
  v_up_sha   CONSTANT TEXT := '7a3909e49ab0eec872f21fffc30b7dd21da9810c4549a4805579da9ef5a8f80f';
  v_down_sha CONSTANT TEXT := '16edc522fab0a953d85ab9b619e84f9e1475426da7ccc47411455fdae30abba3';
  r RECORD;
BEGIN
  FOR r IN
    SELECT *
      FROM (VALUES
        ('0025_refund_lifecycle:UP',
         '0025_refund_lifecycle', 'UP',
         'infrastructure/db/0025_refund_lifecycle.sql', v_up_sha, 27),
        ('0025_refund_lifecycle:DOWN',
         '0025_refund_lifecycle', 'DOWN',
         'infrastructure/db/0025_refund_lifecycle.down.sql', v_down_sha, 27)
      ) AS x(migration_key, migration_id, direction, file_rel, expected_sha256, step_order)
  LOOP
    IF EXISTS (
      SELECT 1 FROM public.gcos_migration_registry_v2 s
       WHERE s.migration_key = r.migration_key
    ) THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.gcos_migration_registry_v2 s
         WHERE s.migration_key = r.migration_key
           AND s.migration_id = r.migration_id
           AND s.direction = r.direction
           AND s.file_rel = r.file_rel
           AND s.expected_sha256 = r.expected_sha256
           AND s.step_order = r.step_order
      ) THEN
        RAISE EXCEPTION 'MIGRATION_REGISTRY_0025_CONFLICT: %', r.migration_key
          USING ERRCODE = '55000';
      END IF;
    ELSE
      INSERT INTO public.gcos_migration_registry_v2
        (migration_key, migration_id, direction, file_rel, expected_sha256, step_order, enabled)
      VALUES
        (r.migration_key, r.migration_id, r.direction, r.file_rel,
         r.expected_sha256, r.step_order, TRUE);
    END IF;
  END LOOP;
END
$$;


ALTER FUNCTION public.gcos_migration_registry_extend_0025_refund_lifecycle() OWNER TO gcos_test_admin;

--
-- Name: gcos_migration_registry_seed_v2(); Type: FUNCTION; Schema: public; Owner: gcos_test_admin
--

CREATE FUNCTION public.gcos_migration_registry_seed_v2() RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_catalog'
    AS $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT *
      FROM (VALUES
        ('0001_auth_tenant:UP', '0001_auth_tenant', 'UP', 'infrastructure/db/0001_auth_tenant.sql', 'fd4dbfb266618d08f238768fd93e2a5a3085a9daccd44870766d54763ddaa87d', 1),
        ('0002_store:UP', '0002_store', 'UP', 'infrastructure/db/0002_store.sql', '2994cefbdca18b46d3ce67832467650b0477e8c88ec9cb9fa603bb67a30513fa', 2),
        ('0003_file_object:UP', '0003_file_object', 'UP', 'infrastructure/db/0003_file_object.sql', '23a787ba88f583462a000dcafffd73ba23ee346ffd2258eebecd2e9c2195d3e4', 3),
        ('0004_product:UP', '0004_product', 'UP', 'infrastructure/db/0004_product.sql', '2596fa964faf4b0fb5edcd04f336cf8ed51b5c6371d9c956343032578e4f88b9', 4),
        ('0005_file_scan_security:UP', '0005_file_scan_security', 'UP', 'infrastructure/db/0005_file_scan_security.sql', 'b0efde0d4096140202e0b2422e87217f592e142fec4adf91d3f358d481b74a87', 5),
        ('0006_orders_delivery:UP', '0006_orders_delivery', 'UP', 'infrastructure/db/0006_orders_delivery.sql', '365d2cd457651b010144b277386de813ffd3dc17ea54107fbb98783a7f9b8627', 6),
        ('0007_platform_admin:UP', '0007_platform_admin', 'UP', 'infrastructure/db/0007_platform_admin.sql', '75a1453a8e9aea157db1ce5775fecd5e5f7b7a99e71a03da1bdee36e059b1cb7', 7),
        ('0008_platform_owner_uniqueness:UP', '0008_platform_owner_uniqueness', 'UP', 'infrastructure/db/0008_platform_owner_uniqueness.sql', 'd9c9cb2e04bb38c0ad444811486764077257195dbe42929e11b5c1b60abfbd3c', 8),
        ('0009_platform_owner_lifecycle:UP', '0009_platform_owner_lifecycle', 'UP', 'infrastructure/db/0009_platform_owner_lifecycle.sql', 'e2a6ef128204c5c8f56d00c06e8643d72a1ecee5a746067d8735c1e7158b4bc0', 9),
        ('0010_platform_owner_audit_identity:UP', '0010_platform_owner_audit_identity', 'UP', 'infrastructure/db/0010_platform_owner_audit_identity.sql', 'b6f19c05a0fa9ce7d2dcf0f452ba971945a8499045860fc5d971c617363a4e94', 10),
        ('0011_website_builder:UP', '0011_website_builder', 'UP', 'infrastructure/db/0011_website_builder.sql', 'fd61bcbdbc18ead55020ab8b138b2903cb347d6b1e4bda97e52d012f3ce0404d', 11),
        ('0012_website_public_index_acl:UP', '0012_website_public_index_acl', 'UP', 'infrastructure/db/0012_website_public_index_acl.sql', '4d650c99122e12cf93d68b5980f55e90bf8ded4344a3fb09f7588b9ff29e8e51', 12),
        ('0013_quote_fee:UP', '0013_quote_fee', 'UP', 'infrastructure/db/0013_quote_fee.sql', 'a7ef1228d135921c3e29a0c80943c4cccb227e9e21471b978cef46f87adcc0bb', 13),
        ('0013_quote_access_write.patch:UP', '0013_quote_access_write.patch', 'UP', 'infrastructure/db/0013_quote_access_write.patch.sql', '08f2669ee6204d9140942a4bd21c37f898fe8dd089b4ff66d4a0b95c85b8c5e4', 14),
        ('0014a_cart_guard_fix:UP', '0014a_cart_guard_fix', 'UP', 'infrastructure/db/0014a_cart_guard_fix.sql', 'adf51a9315632572a972bc9117f046600fa8ec76905522a17c694d9c597bafed', 15),
        ('0014_cart:UP', '0014_cart', 'UP', 'infrastructure/db/0014_cart.sql', '5c8291cb0306d136f3ed08c6e4f344edf120cf3309663e13a487b0b4732bcf97', 16),
        ('0015_security_definer_owner_hardening:UP', '0015_security_definer_owner_hardening', 'UP', 'infrastructure/db/0015_security_definer_owner_hardening.sql', '9ee0c37a776ed9eb1c6dc623adb2ac185cc8f131046d89a57a8574e7d1c1e6e7', 17),
        ('0016_buyer_session:UP', '0016_buyer_session', 'UP', 'infrastructure/db/0016_buyer_session.sql', '41a2f811418e616d86cb94fb54bf02c1df70abea493a3dc7bafdcb5ab3ef4bdf', 18),
        ('0017_buyer_identity:UP', '0017_buyer_identity', 'UP', 'infrastructure/db/0017_buyer_identity.sql', 'a4e0e08ae574f045a668c0425ff8b6134f3ddf2aab12946ae7e598c4d904ae4b', 19),
        ('0018_quote_line:UP', '0018_quote_line', 'UP', 'infrastructure/db/0018_quote_line.sql', 'a3c072d5a58112d4c4409fa79371803a1bb626bcb35b1373d788c93cc06bc6ec', 20),
        ('0019_checkout_attempt:UP', '0019_checkout_attempt', 'UP', 'infrastructure/db/0019_checkout_attempt.sql', '50cae28d27629e8c1966a2460e298c058f392e746c5614ff222255b98cf1b7fe', 21),
        ('0020_guest_order_trust_anchor:UP', '0020_guest_order_trust_anchor', 'UP', 'infrastructure/db/0020_guest_order_trust_anchor.sql', '945e78d0e445ae7d9633da60dda3a2ff9055b6790a9c8fa9b4d10b6d9c6a891a', 22),
        ('0021_order_fulfillment_bridge:UP', '0021_order_fulfillment_bridge', 'UP', 'infrastructure/db/0021_order_fulfillment_bridge.sql', '165caaa94ca5971cdd0c4b71fb8534d1a924b3e1a383691c1296c36af7e2b4fb', 23),
        ('0022_bridge_quote_optional:UP', '0022_bridge_quote_optional', 'UP', 'infrastructure/db/0022_bridge_quote_optional.sql', 'aaacdd92ff372742b0cebd8b523692062ec606e709716bf1fc790d175c464e78', 24),
        ('0022_bridge_quote_optional:DOWN', '0022_bridge_quote_optional', 'DOWN', 'infrastructure/db/0022_bridge_quote_optional.down.sql', '0a2c534a845e33ab3b6006ff3ab6be6bc5e21cf9944b919b6b9fe1e43254a7c5', 1),
        ('0021_order_fulfillment_bridge:DOWN', '0021_order_fulfillment_bridge', 'DOWN', 'infrastructure/db/0021_order_fulfillment_bridge.down.sql', 'e6e97ff8c660d7cde469304ce7fc2ec9e1ac64f1ba61c99d6734593ef3a711cd', 2),
        ('0020_guest_order_trust_anchor:DOWN', '0020_guest_order_trust_anchor', 'DOWN', 'infrastructure/db/0020_guest_order_trust_anchor.down.sql', 'bd520bb6f8e5d150a60f65108e30d8c131892e395f9f1ca89ccd110a69dc813d', 3),
        ('0019_checkout_attempt:DOWN', '0019_checkout_attempt', 'DOWN', 'infrastructure/db/0019_checkout_attempt.down.sql', '5ed646677547e12f0051fa93e3aae278f4bfa8064b31a902837601fde52d15b2', 4),
        ('0018_quote_line:DOWN', '0018_quote_line', 'DOWN', 'infrastructure/db/0018_quote_line.down.sql', 'cdb24b4e7c69e5dc5ecd1f869154b0c43353a6049713b04778426a2807d1d0f7', 5),
        ('0017_buyer_identity:DOWN', '0017_buyer_identity', 'DOWN', 'infrastructure/db/0017_buyer_identity.down.sql', '3b3403b295abe5a43ce225b10065c056fad416b7b05367e9b59390fd6000b28f', 6),
        ('0016_buyer_session:DOWN', '0016_buyer_session', 'DOWN', 'infrastructure/db/0016_buyer_session.down.sql', 'bd63b2d9faa8218122fb4f59eefab98fc677431b8a07a9d0dac00dd3454cc591', 7),
        ('0015_security_definer_owner_hardening:DOWN', '0015_security_definer_owner_hardening', 'DOWN', 'infrastructure/db/0015_security_definer_owner_hardening.down.sql', '0f6f07ac9bb429491ce9814ea3ccb5eed23434358c10b54789cba9da18920699', 8),
        ('0014_cart:DOWN', '0014_cart', 'DOWN', 'infrastructure/db/0014_cart.down.sql', '16265935cceb37adb82d094e03623a95bd8c01ba8a5ba09f5ff39b518871f6e4', 9),
        ('0014a_cart_guard_fix:DOWN', '0014a_cart_guard_fix', 'DOWN', 'infrastructure/db/0014a_cart_guard_fix.down.sql', '101d71f3e476ed7561280288ff877b170ed1057c9a7a823a014b9c45e71b8107', 10),
        ('0013_quote_access_write.patch:DOWN', '0013_quote_access_write.patch', 'DOWN', 'infrastructure/db/0013_quote_access_write.patch.down.sql', 'a45f498a5eecee3d628367ad6396421f094b1976550d5204a4727112484c2334', 11),
        ('0013_quote_fee:DOWN', '0013_quote_fee', 'DOWN', 'infrastructure/db/0013_quote_fee.down.sql', '0c8c073e11f14b363a2d94b9344bbd015ae08e31d0c75fb9d7727a7e1ef9cdb0', 12),
        ('0012_website_public_index_acl:DOWN', '0012_website_public_index_acl', 'DOWN', 'infrastructure/db/0012_website_public_index_acl.down.sql', 'a099b2d237982a388d60f1ade97c02bfea8f99274332a58873eb1a0c9f702069', 13),
        ('0011_website_builder:DOWN', '0011_website_builder', 'DOWN', 'infrastructure/db/0011_website_builder.down.sql', '25e944d7cb42fb4b40cee1f57bfee4a115789d628785c3322e8257f49c18ce3c', 14),
        ('0010_platform_owner_audit_identity:DOWN', '0010_platform_owner_audit_identity', 'DOWN', 'infrastructure/db/0010_platform_owner_audit_identity.down.sql', '3e52329b74deae842161b1bd3e000266386b270ed772f0e82baa1d7e3e2a60c9', 15),
        ('0009_platform_owner_lifecycle:DOWN', '0009_platform_owner_lifecycle', 'DOWN', 'infrastructure/db/0009_platform_owner_lifecycle.down.sql', 'd42225d93c939fa92b6c3530b04427f00ec664f76037f56dbde36aec37b9eb4e', 16),
        ('0008_platform_owner_uniqueness:DOWN', '0008_platform_owner_uniqueness', 'DOWN', 'infrastructure/db/0008_platform_owner_uniqueness.down.sql', 'c57fe146fd920981aa76cd8c804cdc99acde5489c49999d5a45122877e32cb35', 17),
        ('0007_platform_admin:DOWN', '0007_platform_admin', 'DOWN', 'infrastructure/db/0007_platform_admin.down.sql', 'b429ab36f896f135c767db363fd930ec658878ca451d5ee4d9a0c1d3f0b54a8a', 18),
        ('0006_orders_delivery:DOWN', '0006_orders_delivery', 'DOWN', 'infrastructure/db/0006_orders_delivery.down.sql', 'f69d6f4ffed0db7760575ce27e695c4af8db9b9e4bbb8506e997c019fb60e01b', 19),
        ('0005_file_scan_security:DOWN', '0005_file_scan_security', 'DOWN', 'infrastructure/db/0005_file_scan_security.down.sql', '9263cd42a69347db774dfd248a0c759c31ac34ba317a616c425fb279a635adb9', 20),
        ('0004_product:DOWN', '0004_product', 'DOWN', 'infrastructure/db/0004_product.down.sql', '0b109ff7236116ac1c7e409293a7c05d8de15ff301402e4c2cf2013bcd176a2f', 21),
        ('0003_file_object:DOWN', '0003_file_object', 'DOWN', 'infrastructure/db/0003_file_object.down.sql', '92789014b13e5c62fb4a7995d6f96cdcaff9a62a47a12b252bc597c913bd483f', 22),
        ('0002_store:DOWN', '0002_store', 'DOWN', 'infrastructure/db/0002_store.down.sql', 'd5aebc5ad1d657ab66afa85413b37ab39fbab39bdcbcc51c7cfc84f4b3625498', 23),
        ('0001_auth_tenant:DOWN', '0001_auth_tenant', 'DOWN', 'infrastructure/db/0001_auth_tenant.down.sql', '66a16bb0e6f2f2aa713ffeff9f6f828c05596222cde77255ca97de871165cab2', 24)
      ) AS v(migration_key, migration_id, direction, file_rel, expected_sha256, step_order)
  LOOP
    IF EXISTS (
      SELECT 1 FROM public.gcos_migration_registry_v2 s
       WHERE s.migration_key = r.migration_key
         AND (s.expected_sha256 <> r.expected_sha256
              OR s.file_rel <> r.file_rel
              OR s.step_order <> r.step_order)
    ) THEN
      RAISE EXCEPTION 'MIGRATION_REGISTRY_V2_CONFLICT: % differs from authoritative seed',
        r.migration_key USING ERRCODE = '55000';
    END IF;

    INSERT INTO public.gcos_migration_registry_v2
      (migration_key, migration_id, direction, file_rel, expected_sha256, step_order, enabled)
    VALUES
      (r.migration_key, r.migration_id, r.direction, r.file_rel,
       r.expected_sha256, r.step_order, TRUE)
    ON CONFLICT (migration_key) DO NOTHING;
  END LOOP;
END
$$;


ALTER FUNCTION public.gcos_migration_registry_seed_v2() OWNER TO gcos_test_admin;

--
-- Name: gcos_migration_target_generation_v2(text); Type: FUNCTION; Schema: public; Owner: gcos_test_admin
--

CREATE FUNCTION public.gcos_migration_target_generation_v2(p_migration_id text) RETURNS integer
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_catalog'
    AS $$
DECLARE
  v_generation INTEGER;
BEGIN
  SELECT c.generation + 1 INTO v_generation
    FROM public.gcos_migration_current_v2 c
   WHERE c.migration_id = p_migration_id;

  RETURN COALESCE(v_generation, 1);
END
$$;


ALTER FUNCTION public.gcos_migration_target_generation_v2(p_migration_id text) OWNER TO gcos_test_admin;

--
-- Name: gcos_migration_validate_registry_v2(text, text, text); Type: FUNCTION; Schema: public; Owner: gcos_test_admin
--

CREATE FUNCTION public.gcos_migration_validate_registry_v2(p_migration_id text, p_direction text, p_file_sha256 text) RETURNS text
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_catalog'
    AS $_$
DECLARE
  v_expected_sha CHAR(64);
  v_file_rel     TEXT;
BEGIN
  IF p_file_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'MIGRATION_SHA_INVALID: %/% supplied SHA-256 is not lowercase hex(64)',
      p_migration_id, p_direction USING ERRCODE = '55000';
  END IF;

  SELECT r.expected_sha256, r.file_rel
    INTO v_expected_sha, v_file_rel
    FROM public.gcos_migration_registry_v2 r
   WHERE r.migration_key = p_migration_id || ':' || p_direction
     AND r.enabled;

  IF v_expected_sha IS NULL THEN
    RAISE EXCEPTION 'MIGRATION_NOT_REGISTERED: %/% is not in successor registry',
      p_migration_id, p_direction USING ERRCODE = '55000';
  END IF;

  IF v_expected_sha <> p_file_sha256 THEN
    RAISE EXCEPTION 'MIGRATION_SHA_MISMATCH: %/% expected %, got %',
      p_migration_id, p_direction, v_expected_sha, p_file_sha256
      USING ERRCODE = '55000';
  END IF;

  RETURN v_file_rel;
END
$_$;


ALTER FUNCTION public.gcos_migration_validate_registry_v2(p_migration_id text, p_direction text, p_file_sha256 text) OWNER TO gcos_test_admin;

--
-- Name: gcos_pay_ei_append_only_guard(); Type: FUNCTION; Schema: public; Owner: gcos_s1_owner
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


ALTER FUNCTION public.gcos_pay_ei_append_only_guard() OWNER TO gcos_s1_owner;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: alert_outbox; Type: TABLE; Schema: public; Owner: gcos_s1_owner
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


ALTER TABLE public.alert_outbox OWNER TO gcos_s1_owner;

--
-- Name: gcos_pay_ei_claim_alert(text, text, bigint, bigint); Type: FUNCTION; Schema: public; Owner: gcos_platform_definer_rls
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


ALTER FUNCTION public.gcos_pay_ei_claim_alert(p_alert_id text, p_worker_id text, p_now_ms bigint, p_lease_ms bigint) OWNER TO gcos_platform_definer_rls;

--
-- Name: worker_task; Type: TABLE; Schema: public; Owner: gcos_s1_owner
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


ALTER TABLE public.worker_task OWNER TO gcos_s1_owner;

--
-- Name: gcos_pay_ei_claim_task(text, text, bigint, bigint); Type: FUNCTION; Schema: public; Owner: gcos_platform_definer_rls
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


ALTER FUNCTION public.gcos_pay_ei_claim_task(p_task_id text, p_worker_id text, p_now_ms bigint, p_lease_ms bigint) OWNER TO gcos_platform_definer_rls;

--
-- Name: gcos_pay_ei_complete_task(text, text, integer); Type: FUNCTION; Schema: public; Owner: gcos_platform_definer_rls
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


ALTER FUNCTION public.gcos_pay_ei_complete_task(p_task_id text, p_worker_id text, p_generation integer) OWNER TO gcos_platform_definer_rls;

--
-- Name: gcos_pay_ei_fail_task(text, text, integer, text); Type: FUNCTION; Schema: public; Owner: gcos_platform_definer_rls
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


ALTER FUNCTION public.gcos_pay_ei_fail_task(p_task_id text, p_worker_id text, p_generation integer, p_error text) OWNER TO gcos_platform_definer_rls;

--
-- Name: payment_operation; Type: TABLE; Schema: public; Owner: gcos_s1_owner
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


ALTER TABLE public.payment_operation OWNER TO gcos_s1_owner;

--
-- Name: gcos_pay_ei_get_operation(text); Type: FUNCTION; Schema: public; Owner: gcos_platform_definer_rls
--

CREATE FUNCTION public.gcos_pay_ei_get_operation(p_operation_id text) RETURNS public.payment_operation
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
  SELECT * FROM public.payment_operation WHERE operation_id = p_operation_id
$$;


ALTER FUNCTION public.gcos_pay_ei_get_operation(p_operation_id text) OWNER TO gcos_platform_definer_rls;

--
-- Name: gcos_pay_ei_list_due_alerts(bigint, integer); Type: FUNCTION; Schema: public; Owner: gcos_platform_definer_rls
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


ALTER FUNCTION public.gcos_pay_ei_list_due_alerts(p_now_ms bigint, p_limit integer) OWNER TO gcos_platform_definer_rls;

--
-- Name: gcos_pay_ei_list_due_tasks(bigint, integer); Type: FUNCTION; Schema: public; Owner: gcos_platform_definer_rls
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


ALTER FUNCTION public.gcos_pay_ei_list_due_tasks(p_now_ms bigint, p_limit integer) OWNER TO gcos_platform_definer_rls;

--
-- Name: gcos_pay_ei_list_unknown_operations(); Type: FUNCTION; Schema: public; Owner: gcos_platform_definer_rls
--

CREATE FUNCTION public.gcos_pay_ei_list_unknown_operations() RETURNS SETOF public.payment_operation
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
  SELECT * FROM public.payment_operation
   WHERE status = 'UNKNOWN'
   ORDER BY updated_at_ms ASC
$$;


ALTER FUNCTION public.gcos_pay_ei_list_unknown_operations() OWNER TO gcos_platform_definer_rls;

--
-- Name: gcos_pay_ei_mark_alert_failed(text, text, integer, text, integer, bigint, bigint); Type: FUNCTION; Schema: public; Owner: gcos_platform_definer_rls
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


ALTER FUNCTION public.gcos_pay_ei_mark_alert_failed(p_alert_id text, p_worker_id text, p_generation integer, p_error text, p_max_attempts integer, p_retry_delay_ms bigint, p_now_ms bigint) OWNER TO gcos_platform_definer_rls;

--
-- Name: gcos_pay_ei_mark_alert_sent(text, text, integer); Type: FUNCTION; Schema: public; Owner: gcos_platform_definer_rls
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


ALTER FUNCTION public.gcos_pay_ei_mark_alert_sent(p_alert_id text, p_worker_id text, p_generation integer) OWNER TO gcos_platform_definer_rls;

--
-- Name: gcos_pay_ei_reap_expired_tasks(bigint); Type: FUNCTION; Schema: public; Owner: gcos_platform_definer_rls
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


ALTER FUNCTION public.gcos_pay_ei_reap_expired_tasks(p_now_ms bigint) OWNER TO gcos_platform_definer_rls;

--
-- Name: gcos_platform_audit_list(text, integer); Type: FUNCTION; Schema: public; Owner: gcos_platform_definer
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


ALTER FUNCTION public.gcos_platform_audit_list(p_token_hash text, p_limit integer) OWNER TO gcos_platform_definer;

--
-- Name: gcos_platform_create_session(character, character, character, timestamp with time zone); Type: FUNCTION; Schema: public; Owner: gcos_platform_definer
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


ALTER FUNCTION public.gcos_platform_create_session(p_session_id character, p_user_id character, p_token_hash character, p_expires_at timestamp with time zone) OWNER TO gcos_platform_definer;

--
-- Name: gcos_platform_dashboard(text); Type: FUNCTION; Schema: public; Owner: gcos_platform_definer_rls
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


ALTER FUNCTION public.gcos_platform_dashboard(p_token_hash text) OWNER TO gcos_platform_definer_rls;

--
-- Name: gcos_platform_merchant_detail(text, character); Type: FUNCTION; Schema: public; Owner: gcos_platform_definer_rls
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


ALTER FUNCTION public.gcos_platform_merchant_detail(p_token_hash text, p_tenant_id character) OWNER TO gcos_platform_definer_rls;

--
-- Name: gcos_platform_merchants(text, text); Type: FUNCTION; Schema: public; Owner: gcos_platform_definer_rls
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


ALTER FUNCTION public.gcos_platform_merchants(p_token_hash text, p_search text) OWNER TO gcos_platform_definer_rls;

--
-- Name: gcos_platform_orders(text, text); Type: FUNCTION; Schema: public; Owner: gcos_platform_definer_rls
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


ALTER FUNCTION public.gcos_platform_orders(p_token_hash text, p_status text) OWNER TO gcos_platform_definer_rls;

--
-- Name: gcos_platform_owner_bootstrap(character, text, text, text, text); Type: FUNCTION; Schema: public; Owner: gcos_ops_definer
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


ALTER FUNCTION public.gcos_platform_owner_bootstrap(p_user_id character, p_email text, p_password_hash text, p_name text, p_operation_ref text) OWNER TO gcos_ops_definer;

--
-- Name: gcos_platform_owner_revoke(character, text, text); Type: FUNCTION; Schema: public; Owner: gcos_ops_definer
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


ALTER FUNCTION public.gcos_platform_owner_revoke(p_user_id character, p_reason text, p_operation_ref text) OWNER TO gcos_ops_definer;

--
-- Name: gcos_platform_products(text); Type: FUNCTION; Schema: public; Owner: gcos_platform_definer_rls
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


ALTER FUNCTION public.gcos_platform_products(p_token_hash text) OWNER TO gcos_platform_definer_rls;

--
-- Name: gcos_platform_require(text, text); Type: FUNCTION; Schema: public; Owner: gcos_platform_definer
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


ALTER FUNCTION public.gcos_platform_require(p_token_hash text, p_permission text) OWNER TO gcos_platform_definer;

--
-- Name: gcos_platform_resolve_session(text); Type: FUNCTION; Schema: public; Owner: gcos_platform_definer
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


ALTER FUNCTION public.gcos_platform_resolve_session(p_token_hash text) OWNER TO gcos_platform_definer;

--
-- Name: gcos_platform_revoke_session(character); Type: FUNCTION; Schema: public; Owner: gcos_platform_definer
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


ALTER FUNCTION public.gcos_platform_revoke_session(p_token_hash character) OWNER TO gcos_platform_definer;

--
-- Name: gcos_platform_role_for_user(character); Type: FUNCTION; Schema: public; Owner: gcos_platform_definer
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


ALTER FUNCTION public.gcos_platform_role_for_user(p_user_id character) OWNER TO gcos_platform_definer;

--
-- Name: gcos_platform_role_permissions(public.platform_role_name); Type: FUNCTION; Schema: public; Owner: gcos_test_admin
--

CREATE FUNCTION public.gcos_platform_role_permissions(p_role public.platform_role_name) RETURNS text[]
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public'
    AS $$
  SELECT CASE p_role
    WHEN 'PLATFORM_OWNER' THEN ARRAY[
      'platform:dashboard:read','platform:merchant:read','platform:store:read',
      'platform:product:read','platform:order:read','platform:merchant:suspend',
      'platform:audit:read','platform:role:manage']
    WHEN 'PLATFORM_ADMIN' THEN ARRAY[
      'platform:dashboard:read','platform:merchant:read','platform:store:read',
      'platform:product:read','platform:order:read','platform:merchant:suspend',
      'platform:audit:read']
    WHEN 'PLATFORM_SUPPORT' THEN ARRAY[
      'platform:dashboard:read','platform:merchant:read','platform:store:read',
      'platform:product:read','platform:order:read','platform:merchant:suspend']
    WHEN 'PLATFORM_VIEWER' THEN ARRAY[
      'platform:dashboard:read','platform:merchant:read','platform:store:read',
      'platform:product:read','platform:order:read']
    ELSE ARRAY[]::TEXT[]
  END::TEXT[];
$$;


ALTER FUNCTION public.gcos_platform_role_permissions(p_role public.platform_role_name) OWNER TO gcos_test_admin;

--
-- Name: gcos_platform_set_tenant_status(text, character, text, text); Type: FUNCTION; Schema: public; Owner: gcos_platform_definer_rls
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


ALTER FUNCTION public.gcos_platform_set_tenant_status(p_token_hash text, p_tenant_id character, p_new_status text, p_reason text) OWNER TO gcos_platform_definer_rls;

--
-- Name: gcos_platform_stores(text); Type: FUNCTION; Schema: public; Owner: gcos_platform_definer_rls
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


ALTER FUNCTION public.gcos_platform_stores(p_token_hash text) OWNER TO gcos_platform_definer_rls;

--
-- Name: gcos_quote_access_create(character, character, character, timestamp with time zone); Type: FUNCTION; Schema: public; Owner: gcos_s1_owner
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


ALTER FUNCTION public.gcos_quote_access_create(p_token_hash character, p_quote_id character, p_tenant_id character, p_credential_expires_at timestamp with time zone) OWNER TO gcos_s1_owner;

--
-- Name: gcos_quote_access_lookup(character, character, text); Type: FUNCTION; Schema: public; Owner: gcos_s1_owner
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


ALTER FUNCTION public.gcos_quote_access_lookup(p_token_hash character, p_quote_id character, p_intent text) OWNER TO gcos_s1_owner;

--
-- Name: gcos_quote_access_revoke(character, character, character); Type: FUNCTION; Schema: public; Owner: gcos_s1_owner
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


ALTER FUNCTION public.gcos_quote_access_revoke(p_token_hash character, p_quote_id character, p_tenant_id character) OWNER TO gcos_s1_owner;

--
-- Name: gcos_quote_cancel(character, character); Type: FUNCTION; Schema: public; Owner: gcos_s1_owner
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


ALTER FUNCTION public.gcos_quote_cancel(p_quote_id character, p_tenant_id character) OWNER TO gcos_s1_owner;

--
-- Name: gcos_quote_column_guard(); Type: FUNCTION; Schema: public; Owner: gcos_s1_owner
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


ALTER FUNCTION public.gcos_quote_column_guard() OWNER TO gcos_s1_owner;

--
-- Name: gcos_quote_consume(character, character, character); Type: FUNCTION; Schema: public; Owner: gcos_s1_owner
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


ALTER FUNCTION public.gcos_quote_consume(p_quote_id character, p_tenant_id character, p_order_id character) OWNER TO gcos_s1_owner;

--
-- Name: gcos_quote_line_immutable(); Type: FUNCTION; Schema: public; Owner: gcos_s1_owner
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


ALTER FUNCTION public.gcos_quote_line_immutable() OWNER TO gcos_s1_owner;

--
-- Name: gcos_quote_order_bind(character, character, character); Type: FUNCTION; Schema: public; Owner: gcos_s1_owner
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


ALTER FUNCTION public.gcos_quote_order_bind(p_quote_id character, p_tenant_id character, p_order_id character) OWNER TO gcos_s1_owner;

--
-- Name: gcos_quote_order_finalize(character, character, character, text, text, bigint, text, text, character, character); Type: FUNCTION; Schema: public; Owner: gcos_s1_owner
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


ALTER FUNCTION public.gcos_quote_order_finalize(p_quote_id character, p_tenant_id character, p_order_id character, p_order_no text, p_buyer_email text, p_amount_minor bigint, p_product_name_snapshot text, p_product_desc_snapshot text, p_token_hash character, p_request_hash character) OWNER TO gcos_s1_owner;

--
-- Name: gcos_refund_append_audit(jsonb); Type: FUNCTION; Schema: public; Owner: gcos_refund_owner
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


ALTER FUNCTION public.gcos_refund_append_audit(p_payload jsonb) OWNER TO gcos_refund_owner;

--
-- Name: gcos_refund_assert_tenant(text); Type: FUNCTION; Schema: public; Owner: gcos_refund_owner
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


ALTER FUNCTION public.gcos_refund_assert_tenant(p_tenant_id text) OWNER TO gcos_refund_owner;

--
-- Name: gcos_refund_assert_ulid(text, text); Type: FUNCTION; Schema: public; Owner: gcos_refund_owner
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


ALTER FUNCTION public.gcos_refund_assert_ulid(p_id text, p_label text) OWNER TO gcos_refund_owner;

--
-- Name: gcos_refund_claim_revoke_task(text, text); Type: FUNCTION; Schema: public; Owner: gcos_refund_owner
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


ALTER FUNCTION public.gcos_refund_claim_revoke_task(p_tenant_id text, p_lease_owner text) OWNER TO gcos_refund_owner;

--
-- Name: gcos_refund_ensure_revoke_task(jsonb); Type: FUNCTION; Schema: public; Owner: gcos_refund_owner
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


ALTER FUNCTION public.gcos_refund_ensure_revoke_task(p_payload jsonb) OWNER TO gcos_refund_owner;

--
-- Name: gcos_refund_find_evidence(text); Type: FUNCTION; Schema: public; Owner: gcos_refund_owner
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


ALTER FUNCTION public.gcos_refund_find_evidence(p_key text) OWNER TO gcos_refund_owner;

--
-- Name: gcos_refund_finish_revoke_task(jsonb); Type: FUNCTION; Schema: public; Owner: gcos_refund_owner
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


ALTER FUNCTION public.gcos_refund_finish_revoke_task(p_payload jsonb) OWNER TO gcos_refund_owner;

--
-- Name: gcos_refund_get(text, text); Type: FUNCTION; Schema: public; Owner: gcos_refund_owner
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


ALTER FUNCTION public.gcos_refund_get(p_tenant_id text, p_refund_id text) OWNER TO gcos_refund_owner;

--
-- Name: gcos_refund_get_audits(text, text); Type: FUNCTION; Schema: public; Owner: gcos_refund_owner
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


ALTER FUNCTION public.gcos_refund_get_audits(p_tenant_id text, p_refund_id text) OWNER TO gcos_refund_owner;

--
-- Name: gcos_refund_get_by_request_idem(text); Type: FUNCTION; Schema: public; Owner: gcos_refund_owner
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


ALTER FUNCTION public.gcos_refund_get_by_request_idem(p_key text) OWNER TO gcos_refund_owner;

--
-- Name: gcos_refund_get_first_evidence(text, text); Type: FUNCTION; Schema: public; Owner: gcos_refund_owner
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


ALTER FUNCTION public.gcos_refund_get_first_evidence(p_refund_id text, p_provider_ref text) OWNER TO gcos_refund_owner;

--
-- Name: gcos_refund_get_revoke_task(text, text); Type: FUNCTION; Schema: public; Owner: gcos_refund_owner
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


ALTER FUNCTION public.gcos_refund_get_revoke_task(p_tenant_id text, p_refund_id text) OWNER TO gcos_refund_owner;

--
-- Name: gcos_refund_immutable_guard(); Type: FUNCTION; Schema: public; Owner: gcos_refund_owner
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


ALTER FUNCTION public.gcos_refund_immutable_guard() OWNER TO gcos_refund_owner;

--
-- Name: gcos_refund_insert_request(jsonb); Type: FUNCTION; Schema: public; Owner: gcos_refund_owner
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


ALTER FUNCTION public.gcos_refund_insert_request(p_payload jsonb) OWNER TO gcos_refund_owner;

--
-- Name: gcos_refund_list_by_buyer(text, text); Type: FUNCTION; Schema: public; Owner: gcos_refund_owner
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


ALTER FUNCTION public.gcos_refund_list_by_buyer(p_tenant_id text, p_buyer_ref text) OWNER TO gcos_refund_owner;

--
-- Name: gcos_refund_list_by_tenant(text); Type: FUNCTION; Schema: public; Owner: gcos_refund_owner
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


ALTER FUNCTION public.gcos_refund_list_by_tenant(p_tenant_id text) OWNER TO gcos_refund_owner;

--
-- Name: gcos_refund_list_refunds_by_buyer(text); Type: FUNCTION; Schema: public; Owner: gcos_refund_owner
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


ALTER FUNCTION public.gcos_refund_list_refunds_by_buyer(p_buyer_ref text) OWNER TO gcos_refund_owner;

--
-- Name: gcos_refund_load_order_context(text, text); Type: FUNCTION; Schema: public; Owner: gcos_refund_owner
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


ALTER FUNCTION public.gcos_refund_load_order_context(p_tenant_id text, p_order_id text) OWNER TO gcos_refund_owner;

--
-- Name: gcos_refund_occupancy(text, text); Type: FUNCTION; Schema: public; Owner: gcos_refund_owner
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


ALTER FUNCTION public.gcos_refund_occupancy(p_tenant_id text, p_order_item_id text) OWNER TO gcos_refund_owner;

--
-- Name: gcos_refund_platform_get(text); Type: FUNCTION; Schema: public; Owner: gcos_refund_owner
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


ALTER FUNCTION public.gcos_refund_platform_get(p_refund_id text) OWNER TO gcos_refund_owner;

--
-- Name: gcos_refund_platform_list(text); Type: FUNCTION; Schema: public; Owner: gcos_refund_owner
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


ALTER FUNCTION public.gcos_refund_platform_list(p_tenant_id text) OWNER TO gcos_refund_owner;

--
-- Name: gcos_refund_platform_visible(); Type: FUNCTION; Schema: public; Owner: gcos_refund_owner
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


ALTER FUNCTION public.gcos_refund_platform_visible() OWNER TO gcos_refund_owner;

--
-- Name: FUNCTION gcos_refund_platform_visible(); Type: COMMENT; Schema: public; Owner: gcos_refund_owner
--

COMMENT ON FUNCTION public.gcos_refund_platform_visible() IS 'Fail-closed platform context: session_user membership plus app.refund_platform=1.';


--
-- Name: gcos_refund_record_evidence(jsonb); Type: FUNCTION; Schema: public; Owner: gcos_refund_owner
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


ALTER FUNCTION public.gcos_refund_record_evidence(p_payload jsonb) OWNER TO gcos_refund_owner;

--
-- Name: gcos_refund_resolve_order_tenant(text); Type: FUNCTION; Schema: public; Owner: gcos_refund_owner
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


ALTER FUNCTION public.gcos_refund_resolve_order_tenant(p_order_id text) OWNER TO gcos_refund_owner;

--
-- Name: gcos_refund_resolve_refund_tenant(text); Type: FUNCTION; Schema: public; Owner: gcos_refund_owner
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


ALTER FUNCTION public.gcos_refund_resolve_refund_tenant(p_refund_id text) OWNER TO gcos_refund_owner;

--
-- Name: gcos_refund_transition(jsonb); Type: FUNCTION; Schema: public; Owner: gcos_refund_owner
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


ALTER FUNCTION public.gcos_refund_transition(p_payload jsonb) OWNER TO gcos_refund_owner;

--
-- Name: gcos_refund_update_metadata(jsonb); Type: FUNCTION; Schema: public; Owner: gcos_refund_owner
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


ALTER FUNCTION public.gcos_refund_update_metadata(p_payload jsonb) OWNER TO gcos_refund_owner;

--
-- Name: gcos_sync_public_store_index(); Type: FUNCTION; Schema: public; Owner: gcos_public_index_definer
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


ALTER FUNCTION public.gcos_sync_public_store_index() OWNER TO gcos_public_index_definer;

--
-- Name: gcos_sync_public_website_index(); Type: FUNCTION; Schema: public; Owner: gcos_public_index_definer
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


ALTER FUNCTION public.gcos_sync_public_website_index() OWNER TO gcos_public_index_definer;

--
-- Name: gcos_tenant_id(); Type: FUNCTION; Schema: public; Owner: gcos_test_admin
--

CREATE FUNCTION public.gcos_tenant_id() RETURNS character
    LANGUAGE sql STABLE
    AS $$
  SELECT NULLIF(current_setting('app.tenant_id', true), '')::character(26);
$$;


ALTER FUNCTION public.gcos_tenant_id() OWNER TO gcos_test_admin;

--
-- Name: gcos_tenant_is_active(character); Type: FUNCTION; Schema: public; Owner: gcos_platform_definer_rls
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


ALTER FUNCTION public.gcos_tenant_is_active(p_tenant_id character) OWNER TO gcos_platform_definer_rls;

--
-- Name: gcos_user_id(); Type: FUNCTION; Schema: public; Owner: gcos_test_admin
--

CREATE FUNCTION public.gcos_user_id() RETURNS character
    LANGUAGE sql STABLE
    AS $$
  SELECT NULLIF(current_setting('app.user_id', true), '')::character(26);
$$;


ALTER FUNCTION public.gcos_user_id() OWNER TO gcos_test_admin;

--
-- Name: gcos_website_immutable_guard(); Type: FUNCTION; Schema: public; Owner: gcos_test_admin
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


ALTER FUNCTION public.gcos_website_immutable_guard() OWNER TO gcos_test_admin;

--
-- Name: account_mapping_policy; Type: TABLE; Schema: public; Owner: gcos_financial_owner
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


ALTER TABLE public.account_mapping_policy OWNER TO gcos_financial_owner;

--
-- Name: app_session; Type: TABLE; Schema: public; Owner: gcos_test_admin
--

CREATE TABLE public.app_session (
    id character(26) NOT NULL,
    user_id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    token_hash text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    revoked_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.app_session OWNER TO gcos_test_admin;

--
-- Name: TABLE app_session; Type: COMMENT; Schema: public; Owner: gcos_test_admin
--

COMMENT ON TABLE public.app_session IS 'Server-side session; stores token hash only (PRD AUTH-003).';


--
-- Name: app_user; Type: TABLE; Schema: public; Owner: gcos_test_admin
--

CREATE TABLE public.app_user (
    id character(26) NOT NULL,
    email text NOT NULL,
    password_hash text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone
);


ALTER TABLE public.app_user OWNER TO gcos_test_admin;

--
-- Name: TABLE app_user; Type: COMMENT; Schema: public; Owner: gcos_test_admin
--

COMMENT ON TABLE public.app_user IS 'Global identity (PRD AUTH-001). No tenant_id, no RLS.';


--
-- Name: approved_currency; Type: TABLE; Schema: public; Owner: gcos_s1_owner
--

CREATE TABLE public.approved_currency (
    code character varying(3) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by character(26) NOT NULL,
    revoked_at timestamp with time zone,
    CONSTRAINT approved_currency_code_check CHECK (((code)::text ~ '^[A-Z]{3}$'::text))
);


ALTER TABLE public.approved_currency OWNER TO gcos_s1_owner;

--
-- Name: buyer_audit_log; Type: TABLE; Schema: public; Owner: gcos_test_admin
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


ALTER TABLE public.buyer_audit_log OWNER TO gcos_test_admin;

--
-- Name: buyer_claim_rate; Type: TABLE; Schema: public; Owner: gcos_test_admin
--

CREATE TABLE public.buyer_claim_rate (
    scope text NOT NULL,
    scope_key text NOT NULL,
    bucket_start timestamp with time zone NOT NULL,
    count integer DEFAULT 1 NOT NULL,
    CONSTRAINT buyer_claim_rate_count_chk CHECK (((count > 0) AND (count <= 100))),
    CONSTRAINT buyer_claim_rate_scope_chk CHECK ((scope = ANY (ARRAY['order'::text, 'ip'::text])))
);


ALTER TABLE public.buyer_claim_rate OWNER TO gcos_test_admin;

--
-- Name: buyer_identity_link; Type: TABLE; Schema: public; Owner: gcos_test_admin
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


ALTER TABLE public.buyer_identity_link OWNER TO gcos_test_admin;

--
-- Name: buyer_session; Type: TABLE; Schema: public; Owner: gcos_test_admin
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


ALTER TABLE public.buyer_session OWNER TO gcos_test_admin;

--
-- Name: cart; Type: TABLE; Schema: public; Owner: gcos_test_admin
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


ALTER TABLE public.cart OWNER TO gcos_test_admin;

--
-- Name: TABLE cart; Type: COMMENT; Schema: public; Owner: gcos_test_admin
--

COMMENT ON TABLE public.cart IS 'MVP-05 S2 single-merchant cart header. RLS FORCE. Quote is a reference, not a credential.';


--
-- Name: cart_item; Type: TABLE; Schema: public; Owner: gcos_test_admin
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


ALTER TABLE public.cart_item OWNER TO gcos_test_admin;

--
-- Name: TABLE cart_item; Type: COMMENT; Schema: public; Owner: gcos_test_admin
--

COMMENT ON TABLE public.cart_item IS 'MVP-05 S2 cart item with server-side price/name snapshots. RLS FORCE.';


--
-- Name: checkout_attempt; Type: TABLE; Schema: public; Owner: gcos_test_admin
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


ALTER TABLE public.checkout_attempt OWNER TO gcos_test_admin;

--
-- Name: TABLE checkout_attempt; Type: COMMENT; Schema: public; Owner: gcos_test_admin
--

COMMENT ON TABLE public.checkout_attempt IS 'MVP-05 S4 D-4: business idempotency scope (buyer_ref,idempotency_key)+fingerprint. No default pending timeout. No hard delete.';


--
-- Name: COLUMN checkout_attempt.expires_at; Type: COMMENT; Schema: public; Owner: gcos_test_admin
--

COMMENT ON COLUMN public.checkout_attempt.expires_at IS 'D-4 pending recovery window. No default value; auto-resume is fail-closed until a frozen timeout is configured.';


--
-- Name: claim_token; Type: TABLE; Schema: public; Owner: gcos_test_admin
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


ALTER TABLE public.claim_token OWNER TO gcos_test_admin;

--
-- Name: customer_order; Type: TABLE; Schema: public; Owner: gcos_test_admin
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


ALTER TABLE public.customer_order OWNER TO gcos_test_admin;

--
-- Name: delivery_entitlement; Type: TABLE; Schema: public; Owner: gcos_test_admin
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


ALTER TABLE public.delivery_entitlement OWNER TO gcos_test_admin;

--
-- Name: entitlement_revoke_task; Type: TABLE; Schema: public; Owner: gcos_refund_owner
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


ALTER TABLE public.entitlement_revoke_task OWNER TO gcos_refund_owner;

--
-- Name: event_conflict_record; Type: TABLE; Schema: public; Owner: gcos_s1_owner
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


ALTER TABLE public.event_conflict_record OWNER TO gcos_s1_owner;

--
-- Name: fee_line; Type: TABLE; Schema: public; Owner: gcos_s1_owner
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


ALTER TABLE public.fee_line OWNER TO gcos_s1_owner;

--
-- Name: fee_policy_global; Type: TABLE; Schema: public; Owner: gcos_s1_owner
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


ALTER TABLE public.fee_policy_global OWNER TO gcos_s1_owner;

--
-- Name: fee_policy_region; Type: TABLE; Schema: public; Owner: gcos_s1_owner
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


ALTER TABLE public.fee_policy_region OWNER TO gcos_s1_owner;

--
-- Name: file_object; Type: TABLE; Schema: public; Owner: gcos_test_admin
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


ALTER TABLE public.file_object OWNER TO gcos_test_admin;

--
-- Name: financial_account; Type: TABLE; Schema: public; Owner: gcos_financial_owner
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


ALTER TABLE public.financial_account OWNER TO gcos_financial_owner;

--
-- Name: financial_audit_log; Type: TABLE; Schema: public; Owner: gcos_financial_owner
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


ALTER TABLE public.financial_audit_log OWNER TO gcos_financial_owner;

--
-- Name: financial_event; Type: TABLE; Schema: public; Owner: gcos_financial_owner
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


ALTER TABLE public.financial_event OWNER TO gcos_financial_owner;

--
-- Name: TABLE financial_event; Type: COMMENT; Schema: public; Owner: gcos_financial_owner
--

COMMENT ON TABLE public.financial_event IS 'Immutable financial fact. Current state is derived from append-only financial_event_state_transition.';


--
-- Name: financial_event_state_transition; Type: TABLE; Schema: public; Owner: gcos_financial_owner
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


ALTER TABLE public.financial_event_state_transition OWNER TO gcos_financial_owner;

--
-- Name: financial_idempotency; Type: TABLE; Schema: public; Owner: gcos_financial_owner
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


ALTER TABLE public.financial_idempotency OWNER TO gcos_financial_owner;

--
-- Name: financial_observation; Type: TABLE; Schema: public; Owner: gcos_financial_owner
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


ALTER TABLE public.financial_observation OWNER TO gcos_financial_owner;

--
-- Name: financial_operation; Type: TABLE; Schema: public; Owner: gcos_financial_owner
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


ALTER TABLE public.financial_operation OWNER TO gcos_financial_owner;

--
-- Name: financial_reversal_state; Type: TABLE; Schema: public; Owner: gcos_financial_owner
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


ALTER TABLE public.financial_reversal_state OWNER TO gcos_financial_owner;

--
-- Name: TABLE financial_reversal_state; Type: COMMENT; Schema: public; Owner: gcos_financial_owner
--

COMMENT ON TABLE public.financial_reversal_state IS 'Cumulative refund state; update is fenced by generation and locked before journal.';


--
-- Name: gcos_migration_applied_v2; Type: TABLE; Schema: public; Owner: gcos_test_admin
--

CREATE TABLE public.gcos_migration_applied_v2 (
    migration_id text NOT NULL,
    direction text NOT NULL,
    generation integer NOT NULL,
    file_rel text NOT NULL,
    file_sha256 character(64) NOT NULL,
    applied_at timestamp with time zone DEFAULT now() NOT NULL,
    transaction_result text DEFAULT 'COMMITTED'::text NOT NULL,
    recorded_by text DEFAULT SESSION_USER NOT NULL,
    evidence_ref text,
    CONSTRAINT gcos_migration_applied_v2_direction_check CHECK ((direction = ANY (ARRAY['UP'::text, 'DOWN'::text]))),
    CONSTRAINT gcos_migration_applied_v2_file_sha256_check CHECK ((file_sha256 ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT gcos_migration_applied_v2_generation_check CHECK ((generation > 0)),
    CONSTRAINT gcos_migration_applied_v2_transaction_result_check CHECK ((transaction_result = 'COMMITTED'::text))
);


ALTER TABLE public.gcos_migration_applied_v2 OWNER TO gcos_test_admin;

--
-- Name: gcos_migration_attempt_v2; Type: TABLE; Schema: public; Owner: gcos_test_admin
--

CREATE TABLE public.gcos_migration_attempt_v2 (
    attempt_id bigint NOT NULL,
    migration_id text NOT NULL,
    direction text NOT NULL,
    generation integer NOT NULL,
    file_sha256 character(64) NOT NULL,
    attempt_status text DEFAULT 'ATTEMPTING'::text NOT NULL,
    transaction_result text DEFAULT 'UNKNOWN'::text NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    sqlstate text,
    error_message text,
    evidence_ref text,
    operator text DEFAULT SESSION_USER NOT NULL,
    resolved_by text,
    resolved_at timestamp with time zone,
    resolution_evidence_ref text,
    evidence_sha256 character(64),
    CONSTRAINT gcos_migration_attempt_v2_attempt_status_check CHECK ((attempt_status = ANY (ARRAY['ATTEMPTING'::text, 'SUCCEEDED'::text, 'FAILED'::text, 'UNKNOWN'::text]))),
    CONSTRAINT gcos_migration_attempt_v2_direction_check CHECK ((direction = ANY (ARRAY['UP'::text, 'DOWN'::text]))),
    CONSTRAINT gcos_migration_attempt_v2_evidence_sha_chk CHECK (((evidence_sha256 IS NULL) OR (evidence_sha256 ~ '^[0-9a-f]{64}$'::text))),
    CONSTRAINT gcos_migration_attempt_v2_file_sha256_check CHECK ((file_sha256 ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT gcos_migration_attempt_v2_generation_check CHECK ((generation > 0)),
    CONSTRAINT gcos_migration_attempt_v2_transaction_result_check CHECK ((transaction_result = ANY (ARRAY['UNKNOWN'::text, 'COMMITTED'::text, 'ROLLED_BACK'::text])))
);


ALTER TABLE public.gcos_migration_attempt_v2 OWNER TO gcos_test_admin;

--
-- Name: gcos_migration_attempt_v2_attempt_id_seq; Type: SEQUENCE; Schema: public; Owner: gcos_test_admin
--

CREATE SEQUENCE public.gcos_migration_attempt_v2_attempt_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.gcos_migration_attempt_v2_attempt_id_seq OWNER TO gcos_test_admin;

--
-- Name: gcos_migration_attempt_v2_attempt_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: gcos_test_admin
--

ALTER SEQUENCE public.gcos_migration_attempt_v2_attempt_id_seq OWNED BY public.gcos_migration_attempt_v2.attempt_id;


--
-- Name: gcos_migration_baseline_restore_audit_v2; Type: TABLE; Schema: public; Owner: gcos_test_admin
--

CREATE TABLE public.gcos_migration_baseline_restore_audit_v2 (
    restore_id bigint NOT NULL,
    target_database text NOT NULL,
    evidence_ref text NOT NULL,
    evidence_sha256 character(64) NOT NULL,
    restored_at timestamp with time zone DEFAULT now() NOT NULL,
    recorded_by text DEFAULT SESSION_USER NOT NULL,
    summary jsonb NOT NULL,
    CONSTRAINT gcos_migration_baseline_restore_audit_v2_evidence_sha256_check CHECK ((evidence_sha256 ~ '^[0-9a-f]{64}$'::text))
);


ALTER TABLE public.gcos_migration_baseline_restore_audit_v2 OWNER TO gcos_test_admin;

--
-- Name: gcos_migration_baseline_restore_audit_v2_restore_id_seq; Type: SEQUENCE; Schema: public; Owner: gcos_test_admin
--

CREATE SEQUENCE public.gcos_migration_baseline_restore_audit_v2_restore_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.gcos_migration_baseline_restore_audit_v2_restore_id_seq OWNER TO gcos_test_admin;

--
-- Name: gcos_migration_baseline_restore_audit_v2_restore_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: gcos_test_admin
--

ALTER SEQUENCE public.gcos_migration_baseline_restore_audit_v2_restore_id_seq OWNED BY public.gcos_migration_baseline_restore_audit_v2.restore_id;


--
-- Name: gcos_migration_baseline_v2; Type: TABLE; Schema: public; Owner: gcos_test_admin
--

CREATE TABLE public.gcos_migration_baseline_v2 (
    migration_id text NOT NULL,
    state text NOT NULL,
    generation integer NOT NULL,
    evidence_ref text NOT NULL,
    evidence_sha256 character(64) NOT NULL,
    verified_at timestamp with time zone DEFAULT now() NOT NULL,
    recorded_by text DEFAULT SESSION_USER NOT NULL,
    notes text,
    CONSTRAINT gcos_migration_baseline_v2_evidence_sha256_check CHECK ((evidence_sha256 ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT gcos_migration_baseline_v2_generation_check CHECK ((generation > 0)),
    CONSTRAINT gcos_migration_baseline_v2_state_check CHECK ((state = ANY (ARRAY['APPLIED'::text, 'SUPERSEDED'::text, 'NOT_APPLIED'::text, 'NOT_VERIFIED'::text])))
);


ALTER TABLE public.gcos_migration_baseline_v2 OWNER TO gcos_test_admin;

--
-- Name: gcos_migration_current_v2; Type: TABLE; Schema: public; Owner: gcos_test_admin
--

CREATE TABLE public.gcos_migration_current_v2 (
    migration_id text NOT NULL,
    direction text NOT NULL,
    generation integer NOT NULL,
    file_rel text NOT NULL,
    file_sha256 character(64) NOT NULL,
    applied_at timestamp with time zone DEFAULT now() NOT NULL,
    evidence_ref text,
    recorded_by text DEFAULT SESSION_USER NOT NULL,
    CONSTRAINT gcos_migration_current_v2_direction_check CHECK ((direction = ANY (ARRAY['UP'::text, 'DOWN'::text]))),
    CONSTRAINT gcos_migration_current_v2_file_sha256_check CHECK ((file_sha256 ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT gcos_migration_current_v2_generation_check CHECK ((generation > 0))
);


ALTER TABLE public.gcos_migration_current_v2 OWNER TO gcos_test_admin;

--
-- Name: gcos_migration_registry_v2; Type: TABLE; Schema: public; Owner: gcos_test_admin
--

CREATE TABLE public.gcos_migration_registry_v2 (
    migration_key text NOT NULL,
    migration_id text NOT NULL,
    direction text NOT NULL,
    file_rel text NOT NULL,
    expected_sha256 character(64) NOT NULL,
    step_order integer NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    CONSTRAINT gcos_migration_registry_v2_check CHECK ((migration_key = ((migration_id || ':'::text) || direction))),
    CONSTRAINT gcos_migration_registry_v2_direction_check CHECK ((direction = ANY (ARRAY['UP'::text, 'DOWN'::text]))),
    CONSTRAINT gcos_migration_registry_v2_expected_sha256_check CHECK ((expected_sha256 ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT gcos_migration_registry_v2_step_order_check CHECK ((step_order > 0))
);


ALTER TABLE public.gcos_migration_registry_v2 OWNER TO gcos_test_admin;

--
-- Name: guest_order_trust_anchor; Type: TABLE; Schema: public; Owner: gcos_s1_owner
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


ALTER TABLE public.guest_order_trust_anchor OWNER TO gcos_s1_owner;

--
-- Name: TABLE guest_order_trust_anchor; Type: COMMENT; Schema: public; Owner: gcos_s1_owner
--

COMMENT ON TABLE public.guest_order_trust_anchor IS 'MVP-05 S5 order-side immutable Guest Principal trust anchor. Precise-key domain; no direct gcos_app DML; no hard delete.';


--
-- Name: journal; Type: TABLE; Schema: public; Owner: gcos_financial_owner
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


ALTER TABLE public.journal OWNER TO gcos_financial_owner;

--
-- Name: TABLE journal; Type: COMMENT; Schema: public; Owner: gcos_financial_owner
--

COMMENT ON TABLE public.journal IS 'Immutable balanced journal. MEMO_OBSERVATION accounts never enter journal_line.';


--
-- Name: journal_line; Type: TABLE; Schema: public; Owner: gcos_financial_owner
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


ALTER TABLE public.journal_line OWNER TO gcos_financial_owner;

--
-- Name: ledger_recovery_task; Type: TABLE; Schema: public; Owner: gcos_financial_owner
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


ALTER TABLE public.ledger_recovery_task OWNER TO gcos_financial_owner;

--
-- Name: membership; Type: TABLE; Schema: public; Owner: gcos_test_admin
--

CREATE TABLE public.membership (
    tenant_id character(26) NOT NULL,
    user_id character(26) NOT NULL,
    role public.membership_role DEFAULT 'MERCHANT_OWNER'::public.membership_role NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.membership FORCE ROW LEVEL SECURITY;


ALTER TABLE public.membership OWNER TO gcos_test_admin;

--
-- Name: TABLE membership; Type: COMMENT; Schema: public; Owner: gcos_test_admin
--

COMMENT ON TABLE public.membership IS 'Server-side authorization root, unique(tenant_id,user_id).';


--
-- Name: merchant_profile; Type: TABLE; Schema: public; Owner: gcos_test_admin
--

CREATE TABLE public.merchant_profile (
    tenant_id character(26) NOT NULL,
    display_name text NOT NULL,
    contact_email text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.merchant_profile FORCE ROW LEVEL SECURITY;


ALTER TABLE public.merchant_profile OWNER TO gcos_test_admin;

--
-- Name: operation_attempt; Type: TABLE; Schema: public; Owner: gcos_s1_owner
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


ALTER TABLE public.operation_attempt OWNER TO gcos_s1_owner;

--
-- Name: operation_control; Type: TABLE; Schema: public; Owner: gcos_s1_owner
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


ALTER TABLE public.operation_control OWNER TO gcos_s1_owner;

--
-- Name: TABLE operation_control; Type: COMMENT; Schema: public; Owner: gcos_s1_owner
--

COMMENT ON TABLE public.operation_control IS 'PAY-EI operation control row. Always lock before operation_attempt.';


--
-- Name: order_access; Type: TABLE; Schema: public; Owner: gcos_test_admin
--

CREATE TABLE public.order_access (
    token_hash character(64) NOT NULL,
    order_no text NOT NULL,
    order_id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.order_access OWNER TO gcos_test_admin;

--
-- Name: order_fulfillment_bridge; Type: TABLE; Schema: public; Owner: gcos_test_admin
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


ALTER TABLE public.order_fulfillment_bridge OWNER TO gcos_test_admin;

--
-- Name: TABLE order_fulfillment_bridge; Type: COMMENT; Schema: public; Owner: gcos_test_admin
--

COMMENT ON TABLE public.order_fulfillment_bridge IS 'MVP-05 D-7: same-transaction hand-off from consumed Quote order to server-derived Guest Principal trust anchor. No hard delete.';


--
-- Name: order_item; Type: TABLE; Schema: public; Owner: gcos_test_admin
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


ALTER TABLE public.order_item OWNER TO gcos_test_admin;

--
-- Name: payment_state; Type: TABLE; Schema: public; Owner: gcos_s1_owner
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


ALTER TABLE public.payment_state OWNER TO gcos_s1_owner;

--
-- Name: payment_state_transition_audit; Type: TABLE; Schema: public; Owner: gcos_s1_owner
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


ALTER TABLE public.payment_state_transition_audit OWNER TO gcos_s1_owner;

--
-- Name: TABLE payment_state_transition_audit; Type: COMMENT; Schema: public; Owner: gcos_s1_owner
--

COMMENT ON TABLE public.payment_state_transition_audit IS 'Append-only PAY-SM fact projection. fact.to stored as to_state.';


--
-- Name: platform_audit_log; Type: TABLE; Schema: public; Owner: gcos_test_admin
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


ALTER TABLE public.platform_audit_log OWNER TO gcos_test_admin;

--
-- Name: TABLE platform_audit_log; Type: COMMENT; Schema: public; Owner: gcos_test_admin
--

COMMENT ON TABLE public.platform_audit_log IS 'Append-only platform audit trail. No secrets, tokens or credentials stored.';


--
-- Name: COLUMN platform_audit_log.actor_source; Type: COMMENT; Schema: public; Owner: gcos_test_admin
--

COMMENT ON COLUMN public.platform_audit_log.actor_source IS 'PLATFORM_SESSION = authenticated platform user (actor_user_id/actor_role set). OPS_CONTROLLED = controlled ops lifecycle flow; no human actor (actor_user_id/actor_role NULL).';


--
-- Name: COLUMN platform_audit_log.operation_ref; Type: COMMENT; Schema: public; Owner: gcos_test_admin
--

COMMENT ON COLUMN public.platform_audit_log.operation_ref IS 'Optional operator-supplied correlation id. Same ref on PLATFORM_OWNER_REVOKE + PLATFORM_OWNER_BOOTSTRAP marks one owner transfer.';


--
-- Name: platform_role; Type: TABLE; Schema: public; Owner: gcos_test_admin
--

CREATE TABLE public.platform_role (
    user_id character(26) NOT NULL,
    role public.platform_role_name NOT NULL,
    display_name text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by character(26),
    revoked_at timestamp with time zone
);


ALTER TABLE public.platform_role OWNER TO gcos_test_admin;

--
-- Name: TABLE platform_role; Type: COMMENT; Schema: public; Owner: gcos_test_admin
--

COMMENT ON TABLE public.platform_role IS 'Platform staff identity. Independent from merchant membership. No client input.';


--
-- Name: platform_session; Type: TABLE; Schema: public; Owner: gcos_test_admin
--

CREATE TABLE public.platform_session (
    id character(26) NOT NULL,
    user_id character(26) NOT NULL,
    token_hash character(64) NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    revoked_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.platform_session OWNER TO gcos_test_admin;

--
-- Name: TABLE platform_session; Type: COMMENT; Schema: public; Owner: gcos_test_admin
--

COMMENT ON TABLE public.platform_session IS 'Independent platform session domain. Token hash only (PRD AUTH-003 pattern).';


--
-- Name: product; Type: TABLE; Schema: public; Owner: gcos_test_admin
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


ALTER TABLE public.product OWNER TO gcos_test_admin;

--
-- Name: provider_event_inbox; Type: TABLE; Schema: public; Owner: gcos_s1_owner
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


ALTER TABLE public.provider_event_inbox OWNER TO gcos_s1_owner;

--
-- Name: TABLE provider_event_inbox; Type: COMMENT; Schema: public; Owner: gcos_s1_owner
--

COMMENT ON TABLE public.provider_event_inbox IS 'PAY-EI L1 provider event identity. First digest/summary immutable; 23505 name provider_event_inbox_l1_uq.';


--
-- Name: public_store_index; Type: TABLE; Schema: public; Owner: gcos_test_admin
--

CREATE TABLE public.public_store_index (
    slug text NOT NULL,
    store_id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    is_public boolean DEFAULT false NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.public_store_index OWNER TO gcos_test_admin;

--
-- Name: public_website_index; Type: TABLE; Schema: public; Owner: gcos_test_admin
--

CREATE TABLE public.public_website_index (
    slug text NOT NULL,
    website_id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    current_release_id character(26),
    is_public boolean DEFAULT false NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.public_website_index OWNER TO gcos_test_admin;

--
-- Name: quote; Type: TABLE; Schema: public; Owner: gcos_s1_owner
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


ALTER TABLE public.quote OWNER TO gcos_s1_owner;

--
-- Name: quote_access; Type: TABLE; Schema: public; Owner: gcos_s1_owner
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


ALTER TABLE public.quote_access OWNER TO gcos_s1_owner;

--
-- Name: quote_line; Type: TABLE; Schema: public; Owner: gcos_test_admin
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


ALTER TABLE public.quote_line OWNER TO gcos_test_admin;

--
-- Name: TABLE quote_line; Type: COMMENT; Schema: public; Owner: gcos_test_admin
--

COMMENT ON TABLE public.quote_line IS 'MVP-05 S3 D-6: immutable multi-item server-trusted Quote line snapshot. RLS FORCE; no client write.';


--
-- Name: CONSTRAINT quote_line_amount_relation_chk ON quote_line; Type: COMMENT; Schema: public; Owner: gcos_test_admin
--

COMMENT ON CONSTRAINT quote_line_amount_relation_chk ON public.quote_line IS 'line_amount_minor is a DB-checked derivation of unit_amount_minor * quantity, never a client input.';


--
-- Name: quote_order_binding; Type: TABLE; Schema: public; Owner: gcos_s1_owner
--

CREATE TABLE public.quote_order_binding (
    quote_id character(26) NOT NULL,
    tenant_id character(26) NOT NULL,
    order_id character(26) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.quote_order_binding FORCE ROW LEVEL SECURITY;


ALTER TABLE public.quote_order_binding OWNER TO gcos_s1_owner;

--
-- Name: reconciliation_case; Type: TABLE; Schema: public; Owner: gcos_financial_owner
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


ALTER TABLE public.reconciliation_case OWNER TO gcos_financial_owner;

--
-- Name: recovery_audit; Type: TABLE; Schema: public; Owner: gcos_s1_owner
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


ALTER TABLE public.recovery_audit OWNER TO gcos_s1_owner;

--
-- Name: refund_allowed_transition; Type: TABLE; Schema: public; Owner: gcos_refund_owner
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


ALTER TABLE public.refund_allowed_transition OWNER TO gcos_refund_owner;

--
-- Name: refund_audit_log; Type: TABLE; Schema: public; Owner: gcos_refund_owner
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


ALTER TABLE public.refund_audit_log OWNER TO gcos_refund_owner;

--
-- Name: refund_evidence_identity; Type: TABLE; Schema: public; Owner: gcos_refund_owner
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


ALTER TABLE public.refund_evidence_identity OWNER TO gcos_refund_owner;

--
-- Name: TABLE refund_evidence_identity; Type: COMMENT; Schema: public; Owner: gcos_refund_owner
--

COMMENT ON TABLE public.refund_evidence_identity IS 'First-digest idempotency identity; key excludes digest; first digest immutable.';


--
-- Name: refund_request; Type: TABLE; Schema: public; Owner: gcos_refund_owner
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
    original_journal_id character(26) NOT NULL,
    ar_outstanding_minor bigint DEFAULT 0 NOT NULL,
    entitlement_id character(26),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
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


ALTER TABLE public.refund_request OWNER TO gcos_refund_owner;

--
-- Name: TABLE refund_request; Type: COMMENT; Schema: public; Owner: gcos_refund_owner
--

COMMENT ON TABLE public.refund_request IS 'Authoritative R1 RefundRecord persistence. Occupancy = APPROVED/PROCESSING/UNKNOWN/SUCCEEDED only.';


--
-- Name: refund_status_transition; Type: TABLE; Schema: public; Owner: gcos_refund_owner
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


ALTER TABLE public.refund_status_transition OWNER TO gcos_refund_owner;

--
-- Name: scan_result; Type: TABLE; Schema: public; Owner: gcos_test_admin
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


ALTER TABLE public.scan_result OWNER TO gcos_test_admin;

--
-- Name: settlement_report_batch; Type: TABLE; Schema: public; Owner: gcos_financial_owner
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


ALTER TABLE public.settlement_report_batch OWNER TO gcos_financial_owner;

--
-- Name: store; Type: TABLE; Schema: public; Owner: gcos_test_admin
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


ALTER TABLE public.store OWNER TO gcos_test_admin;

--
-- Name: TABLE store; Type: COMMENT; Schema: public; Owner: gcos_test_admin
--

COMMENT ON TABLE public.store IS 'Merchant store (STORE-001). One active store per tenant. RLS FORCE.';


--
-- Name: COLUMN store.slug; Type: COMMENT; Schema: public; Owner: gcos_test_admin
--

COMMENT ON COLUMN public.store.slug IS 'Normalized lowercase ASCII 3-40; reserved words rejected in app layer.';


--
-- Name: tenant; Type: TABLE; Schema: public; Owner: gcos_test_admin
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


ALTER TABLE public.tenant OWNER TO gcos_test_admin;

--
-- Name: TABLE tenant; Type: COMMENT; Schema: public; Owner: gcos_test_admin
--

COMMENT ON TABLE public.tenant IS 'Tenant = data isolation boundary (PRD TEN-001). RLS FORCE.';


--
-- Name: website; Type: TABLE; Schema: public; Owner: gcos_test_admin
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


ALTER TABLE public.website OWNER TO gcos_test_admin;

--
-- Name: website_page; Type: TABLE; Schema: public; Owner: gcos_test_admin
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


ALTER TABLE public.website_page OWNER TO gcos_test_admin;

--
-- Name: website_publish; Type: TABLE; Schema: public; Owner: gcos_test_admin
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


ALTER TABLE public.website_publish OWNER TO gcos_test_admin;

--
-- Name: website_release; Type: TABLE; Schema: public; Owner: gcos_test_admin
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


ALTER TABLE public.website_release OWNER TO gcos_test_admin;

--
-- Name: website_theme; Type: TABLE; Schema: public; Owner: gcos_test_admin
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


ALTER TABLE public.website_theme OWNER TO gcos_test_admin;

--
-- Name: website_version; Type: TABLE; Schema: public; Owner: gcos_test_admin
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


ALTER TABLE public.website_version OWNER TO gcos_test_admin;

--
-- Name: gcos_migration_attempt_v2 attempt_id; Type: DEFAULT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.gcos_migration_attempt_v2 ALTER COLUMN attempt_id SET DEFAULT nextval('public.gcos_migration_attempt_v2_attempt_id_seq'::regclass);


--
-- Name: gcos_migration_baseline_restore_audit_v2 restore_id; Type: DEFAULT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.gcos_migration_baseline_restore_audit_v2 ALTER COLUMN restore_id SET DEFAULT nextval('public.gcos_migration_baseline_restore_audit_v2_restore_id_seq'::regclass);


--
-- Name: account_mapping_policy account_mapping_policy_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_financial_owner
--

ALTER TABLE ONLY public.account_mapping_policy
    ADD CONSTRAINT account_mapping_policy_pkey PRIMARY KEY (policy_id);


--
-- Name: alert_outbox alert_outbox_dedupe_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.alert_outbox
    ADD CONSTRAINT alert_outbox_dedupe_uq UNIQUE (tenant_id, dedupe_key);


--
-- Name: alert_outbox alert_outbox_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.alert_outbox
    ADD CONSTRAINT alert_outbox_pkey PRIMARY KEY (alert_id);


--
-- Name: app_session app_session_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.app_session
    ADD CONSTRAINT app_session_pkey PRIMARY KEY (id);


--
-- Name: app_session app_session_token_hash_key; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.app_session
    ADD CONSTRAINT app_session_token_hash_key UNIQUE (token_hash);


--
-- Name: app_user app_user_email_key; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.app_user
    ADD CONSTRAINT app_user_email_key UNIQUE (email);


--
-- Name: app_user app_user_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.app_user
    ADD CONSTRAINT app_user_pkey PRIMARY KEY (id);


--
-- Name: approved_currency approved_currency_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.approved_currency
    ADD CONSTRAINT approved_currency_pkey PRIMARY KEY (code);


--
-- Name: buyer_audit_log buyer_audit_log_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.buyer_audit_log
    ADD CONSTRAINT buyer_audit_log_pkey PRIMARY KEY (id);


--
-- Name: buyer_claim_rate buyer_claim_rate_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.buyer_claim_rate
    ADD CONSTRAINT buyer_claim_rate_pkey PRIMARY KEY (scope, scope_key, bucket_start);


--
-- Name: buyer_identity_link buyer_identity_link_buyer_ref_key; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.buyer_identity_link
    ADD CONSTRAINT buyer_identity_link_buyer_ref_key UNIQUE (buyer_ref);


--
-- Name: buyer_identity_link buyer_identity_link_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.buyer_identity_link
    ADD CONSTRAINT buyer_identity_link_pkey PRIMARY KEY (id);


--
-- Name: buyer_session buyer_session_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.buyer_session
    ADD CONSTRAINT buyer_session_pkey PRIMARY KEY (id);


--
-- Name: buyer_session buyer_session_token_hash_key; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.buyer_session
    ADD CONSTRAINT buyer_session_token_hash_key UNIQUE (token_hash);


--
-- Name: cart cart_id_store_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.cart
    ADD CONSTRAINT cart_id_store_tenant_uq UNIQUE (id, store_id, tenant_id);


--
-- Name: cart cart_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.cart
    ADD CONSTRAINT cart_id_tenant_uq UNIQUE (id, tenant_id);


--
-- Name: cart_item cart_item_cart_product_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.cart_item
    ADD CONSTRAINT cart_item_cart_product_tenant_uq UNIQUE (cart_id, product_id, tenant_id);


--
-- Name: cart_item cart_item_cart_product_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.cart_item
    ADD CONSTRAINT cart_item_cart_product_uq UNIQUE (cart_id, product_id);


--
-- Name: cart_item cart_item_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.cart_item
    ADD CONSTRAINT cart_item_id_tenant_uq UNIQUE (id, tenant_id);


--
-- Name: cart_item cart_item_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.cart_item
    ADD CONSTRAINT cart_item_pkey PRIMARY KEY (id);


--
-- Name: cart cart_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.cart
    ADD CONSTRAINT cart_pkey PRIMARY KEY (id);


--
-- Name: checkout_attempt checkout_attempt_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.checkout_attempt
    ADD CONSTRAINT checkout_attempt_id_tenant_uq UNIQUE (id, tenant_id);


--
-- Name: checkout_attempt checkout_attempt_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.checkout_attempt
    ADD CONSTRAINT checkout_attempt_pkey PRIMARY KEY (id);


--
-- Name: checkout_attempt checkout_attempt_scope_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.checkout_attempt
    ADD CONSTRAINT checkout_attempt_scope_uq UNIQUE (tenant_id, buyer_ref, idempotency_key);


--
-- Name: claim_token claim_token_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.claim_token
    ADD CONSTRAINT claim_token_pkey PRIMARY KEY (id);


--
-- Name: claim_token claim_token_token_hash_key; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.claim_token
    ADD CONSTRAINT claim_token_token_hash_key UNIQUE (token_hash);


--
-- Name: customer_order customer_order_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.customer_order
    ADD CONSTRAINT customer_order_id_tenant_uq UNIQUE (id, tenant_id);


--
-- Name: customer_order customer_order_order_no_key; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.customer_order
    ADD CONSTRAINT customer_order_order_no_key UNIQUE (order_no);


--
-- Name: customer_order customer_order_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.customer_order
    ADD CONSTRAINT customer_order_pkey PRIMARY KEY (id);


--
-- Name: delivery_entitlement delivery_entitlement_order_id_key; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.delivery_entitlement
    ADD CONSTRAINT delivery_entitlement_order_id_key UNIQUE (order_id);


--
-- Name: delivery_entitlement delivery_entitlement_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.delivery_entitlement
    ADD CONSTRAINT delivery_entitlement_pkey PRIMARY KEY (id);


--
-- Name: delivery_entitlement entitlement_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.delivery_entitlement
    ADD CONSTRAINT entitlement_id_tenant_uq UNIQUE (id, tenant_id);


--
-- Name: entitlement_revoke_task entitlement_revoke_task_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_refund_owner
--

ALTER TABLE ONLY public.entitlement_revoke_task
    ADD CONSTRAINT entitlement_revoke_task_pkey PRIMARY KEY (task_id);


--
-- Name: event_conflict_record event_conflict_first_conflict_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.event_conflict_record
    ADD CONSTRAINT event_conflict_first_conflict_uq UNIQUE (tenant_id, provider, external_event_id, conflict_digest);


--
-- Name: event_conflict_record event_conflict_record_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.event_conflict_record
    ADD CONSTRAINT event_conflict_record_pkey PRIMARY KEY (conflict_id);


--
-- Name: fee_line fee_line_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.fee_line
    ADD CONSTRAINT fee_line_id_tenant_uq UNIQUE (id, tenant_id);


--
-- Name: fee_line fee_line_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.fee_line
    ADD CONSTRAINT fee_line_pkey PRIMARY KEY (id);


--
-- Name: fee_line fee_line_quote_type_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.fee_line
    ADD CONSTRAINT fee_line_quote_type_uq UNIQUE (quote_id, fee_type);


--
-- Name: fee_policy_global fee_policy_global_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.fee_policy_global
    ADD CONSTRAINT fee_policy_global_pkey PRIMARY KEY (id);


--
-- Name: fee_policy_global fee_policy_global_type_version_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.fee_policy_global
    ADD CONSTRAINT fee_policy_global_type_version_uq UNIQUE (fee_type, version);


--
-- Name: fee_policy_region fee_policy_region_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.fee_policy_region
    ADD CONSTRAINT fee_policy_region_pkey PRIMARY KEY (id);


--
-- Name: fee_policy_region fee_policy_region_scope_version_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.fee_policy_region
    ADD CONSTRAINT fee_policy_region_scope_version_uq UNIQUE (region_code, fee_type, version);


--
-- Name: file_object file_object_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.file_object
    ADD CONSTRAINT file_object_id_tenant_uq UNIQUE (id, tenant_id);


--
-- Name: file_object file_object_object_key_key; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.file_object
    ADD CONSTRAINT file_object_object_key_key UNIQUE (object_key);


--
-- Name: file_object file_object_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.file_object
    ADD CONSTRAINT file_object_pkey PRIMARY KEY (id);


--
-- Name: financial_account financial_account_code_version_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_financial_owner
--

ALTER TABLE ONLY public.financial_account
    ADD CONSTRAINT financial_account_code_version_uq UNIQUE (code, policy_version, effective_from);


--
-- Name: financial_account financial_account_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_financial_owner
--

ALTER TABLE ONLY public.financial_account
    ADD CONSTRAINT financial_account_pkey PRIMARY KEY (account_id);


--
-- Name: financial_audit_log financial_audit_log_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_financial_owner
--

ALTER TABLE ONLY public.financial_audit_log
    ADD CONSTRAINT financial_audit_log_pkey PRIMARY KEY (audit_id);


--
-- Name: financial_event financial_event_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_financial_owner
--

ALTER TABLE ONLY public.financial_event
    ADD CONSTRAINT financial_event_pkey PRIMARY KEY (event_id);


--
-- Name: financial_event_state_transition financial_event_state_transition_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_financial_owner
--

ALTER TABLE ONLY public.financial_event_state_transition
    ADD CONSTRAINT financial_event_state_transition_pkey PRIMARY KEY (transition_id);


--
-- Name: financial_event_state_transition financial_event_transition_once_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_financial_owner
--

ALTER TABLE ONLY public.financial_event_state_transition
    ADD CONSTRAINT financial_event_transition_once_uq UNIQUE (event_id, state);


--
-- Name: financial_idempotency financial_idempotency_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_financial_owner
--

ALTER TABLE ONLY public.financial_idempotency
    ADD CONSTRAINT financial_idempotency_pkey PRIMARY KEY (id);


--
-- Name: financial_observation financial_observation_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_financial_owner
--

ALTER TABLE ONLY public.financial_observation
    ADD CONSTRAINT financial_observation_pkey PRIMARY KEY (observation_id);


--
-- Name: financial_operation financial_operation_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_financial_owner
--

ALTER TABLE ONLY public.financial_operation
    ADD CONSTRAINT financial_operation_pkey PRIMARY KEY (operation_id);


--
-- Name: financial_reversal_state financial_reversal_state_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_financial_owner
--

ALTER TABLE ONLY public.financial_reversal_state
    ADD CONSTRAINT financial_reversal_state_pkey PRIMARY KEY (original_journal_id, currency, fee_type);


--
-- Name: gcos_migration_applied_v2 gcos_migration_applied_v2_migration_id_generation_key; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.gcos_migration_applied_v2
    ADD CONSTRAINT gcos_migration_applied_v2_migration_id_generation_key UNIQUE (migration_id, generation);


--
-- Name: gcos_migration_applied_v2 gcos_migration_applied_v2_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.gcos_migration_applied_v2
    ADD CONSTRAINT gcos_migration_applied_v2_pkey PRIMARY KEY (migration_id, direction, generation);


--
-- Name: gcos_migration_attempt_v2 gcos_migration_attempt_v2_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.gcos_migration_attempt_v2
    ADD CONSTRAINT gcos_migration_attempt_v2_pkey PRIMARY KEY (attempt_id);


--
-- Name: gcos_migration_baseline_restore_audit_v2 gcos_migration_baseline_restore_audit_v2_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.gcos_migration_baseline_restore_audit_v2
    ADD CONSTRAINT gcos_migration_baseline_restore_audit_v2_pkey PRIMARY KEY (restore_id);


--
-- Name: gcos_migration_baseline_v2 gcos_migration_baseline_v2_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.gcos_migration_baseline_v2
    ADD CONSTRAINT gcos_migration_baseline_v2_pkey PRIMARY KEY (migration_id);


--
-- Name: gcos_migration_current_v2 gcos_migration_current_v2_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.gcos_migration_current_v2
    ADD CONSTRAINT gcos_migration_current_v2_pkey PRIMARY KEY (migration_id);


--
-- Name: gcos_migration_registry_v2 gcos_migration_registry_v2_direction_step_order_key; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.gcos_migration_registry_v2
    ADD CONSTRAINT gcos_migration_registry_v2_direction_step_order_key UNIQUE (direction, step_order);


--
-- Name: gcos_migration_registry_v2 gcos_migration_registry_v2_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.gcos_migration_registry_v2
    ADD CONSTRAINT gcos_migration_registry_v2_pkey PRIMARY KEY (migration_key);


--
-- Name: guest_order_trust_anchor guest_order_trust_anchor_order_no_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.guest_order_trust_anchor
    ADD CONSTRAINT guest_order_trust_anchor_order_no_uq UNIQUE (order_no);


--
-- Name: guest_order_trust_anchor guest_order_trust_anchor_order_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.guest_order_trust_anchor
    ADD CONSTRAINT guest_order_trust_anchor_order_uq UNIQUE (order_id, order_no, tenant_id);


--
-- Name: guest_order_trust_anchor guest_order_trust_anchor_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.guest_order_trust_anchor
    ADD CONSTRAINT guest_order_trust_anchor_pkey PRIMARY KEY (id);


--
-- Name: journal_line journal_line_no_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_financial_owner
--

ALTER TABLE ONLY public.journal_line
    ADD CONSTRAINT journal_line_no_uq UNIQUE (journal_id, line_no);


--
-- Name: journal_line journal_line_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_financial_owner
--

ALTER TABLE ONLY public.journal_line
    ADD CONSTRAINT journal_line_pkey PRIMARY KEY (line_id);


--
-- Name: journal journal_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_financial_owner
--

ALTER TABLE ONLY public.journal
    ADD CONSTRAINT journal_pkey PRIMARY KEY (journal_id);


--
-- Name: ledger_recovery_task ledger_recovery_task_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_financial_owner
--

ALTER TABLE ONLY public.ledger_recovery_task
    ADD CONSTRAINT ledger_recovery_task_pkey PRIMARY KEY (task_id);


--
-- Name: membership membership_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.membership
    ADD CONSTRAINT membership_pkey PRIMARY KEY (tenant_id, user_id);


--
-- Name: merchant_profile merchant_profile_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.merchant_profile
    ADD CONSTRAINT merchant_profile_pkey PRIMARY KEY (tenant_id);


--
-- Name: operation_attempt operation_attempt_operation_generation_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.operation_attempt
    ADD CONSTRAINT operation_attempt_operation_generation_uq UNIQUE (operation_id, generation);


--
-- Name: operation_attempt operation_attempt_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.operation_attempt
    ADD CONSTRAINT operation_attempt_pkey PRIMARY KEY (attempt_id);


--
-- Name: operation_control operation_control_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.operation_control
    ADD CONSTRAINT operation_control_pkey PRIMARY KEY (operation_id);


--
-- Name: order_access order_access_order_no_key; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.order_access
    ADD CONSTRAINT order_access_order_no_key UNIQUE (order_no);


--
-- Name: order_access order_access_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.order_access
    ADD CONSTRAINT order_access_pkey PRIMARY KEY (token_hash);


--
-- Name: order_fulfillment_bridge order_fulfillment_bridge_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.order_fulfillment_bridge
    ADD CONSTRAINT order_fulfillment_bridge_id_tenant_uq UNIQUE (id, tenant_id);


--
-- Name: order_fulfillment_bridge order_fulfillment_bridge_order_no_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.order_fulfillment_bridge
    ADD CONSTRAINT order_fulfillment_bridge_order_no_uq UNIQUE (order_no);


--
-- Name: order_fulfillment_bridge order_fulfillment_bridge_order_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.order_fulfillment_bridge
    ADD CONSTRAINT order_fulfillment_bridge_order_uq UNIQUE (order_id, order_no, tenant_id);


--
-- Name: order_fulfillment_bridge order_fulfillment_bridge_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.order_fulfillment_bridge
    ADD CONSTRAINT order_fulfillment_bridge_pkey PRIMARY KEY (id);


--
-- Name: order_item order_item_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.order_item
    ADD CONSTRAINT order_item_id_tenant_uq UNIQUE (id, tenant_id);


--
-- Name: order_item order_item_order_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.order_item
    ADD CONSTRAINT order_item_order_uq UNIQUE (order_id);


--
-- Name: order_item order_item_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.order_item
    ADD CONSTRAINT order_item_pkey PRIMARY KEY (id);


--
-- Name: payment_operation payment_operation_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.payment_operation
    ADD CONSTRAINT payment_operation_pkey PRIMARY KEY (operation_id);


--
-- Name: payment_state payment_state_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.payment_state
    ADD CONSTRAINT payment_state_pkey PRIMARY KEY (tenant_id, payment_intent_id);


--
-- Name: payment_state_transition_audit payment_state_transition_audit_event_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.payment_state_transition_audit
    ADD CONSTRAINT payment_state_transition_audit_event_uq UNIQUE (tenant_id, external_event_id, operation_id);


--
-- Name: payment_state_transition_audit payment_state_transition_audit_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.payment_state_transition_audit
    ADD CONSTRAINT payment_state_transition_audit_pkey PRIMARY KEY (audit_id);


--
-- Name: platform_audit_log platform_audit_log_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.platform_audit_log
    ADD CONSTRAINT platform_audit_log_pkey PRIMARY KEY (id);


--
-- Name: platform_role platform_role_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.platform_role
    ADD CONSTRAINT platform_role_pkey PRIMARY KEY (user_id);


--
-- Name: platform_session platform_session_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.platform_session
    ADD CONSTRAINT platform_session_pkey PRIMARY KEY (id);


--
-- Name: platform_session platform_session_token_hash_key; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.platform_session
    ADD CONSTRAINT platform_session_token_hash_key UNIQUE (token_hash);


--
-- Name: product product_id_store_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.product
    ADD CONSTRAINT product_id_store_tenant_uq UNIQUE (id, store_id, tenant_id);


--
-- Name: product product_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.product
    ADD CONSTRAINT product_id_tenant_uq UNIQUE (id, tenant_id);


--
-- Name: product product_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.product
    ADD CONSTRAINT product_pkey PRIMARY KEY (id);


--
-- Name: provider_event_inbox provider_event_inbox_l1_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.provider_event_inbox
    ADD CONSTRAINT provider_event_inbox_l1_uq UNIQUE (provider, external_event_id);


--
-- Name: provider_event_inbox provider_event_inbox_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.provider_event_inbox
    ADD CONSTRAINT provider_event_inbox_pkey PRIMARY KEY (l1_key);


--
-- Name: public_store_index public_store_index_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.public_store_index
    ADD CONSTRAINT public_store_index_pkey PRIMARY KEY (slug);


--
-- Name: public_website_index public_website_index_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.public_website_index
    ADD CONSTRAINT public_website_index_pkey PRIMARY KEY (slug);


--
-- Name: quote_order_binding qob_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.quote_order_binding
    ADD CONSTRAINT qob_id_tenant_uq UNIQUE (quote_id, tenant_id);


--
-- Name: quote_order_binding qob_order_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.quote_order_binding
    ADD CONSTRAINT qob_order_tenant_uq UNIQUE (order_id, tenant_id);


--
-- Name: quote_access quote_access_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.quote_access
    ADD CONSTRAINT quote_access_pkey PRIMARY KEY (token_hash);


--
-- Name: quote quote_consumed_order_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.quote
    ADD CONSTRAINT quote_consumed_order_uq UNIQUE (consumed_order_id);


--
-- Name: quote quote_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.quote
    ADD CONSTRAINT quote_id_tenant_uq UNIQUE (id, tenant_id);


--
-- Name: quote quote_idem_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.quote
    ADD CONSTRAINT quote_idem_uq UNIQUE (tenant_id, idempotency_key);


--
-- Name: quote_line quote_line_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.quote_line
    ADD CONSTRAINT quote_line_id_tenant_uq UNIQUE (id, tenant_id);


--
-- Name: quote_line quote_line_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.quote_line
    ADD CONSTRAINT quote_line_pkey PRIMARY KEY (id);


--
-- Name: quote_line quote_line_quote_cart_item_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.quote_line
    ADD CONSTRAINT quote_line_quote_cart_item_uq UNIQUE (tenant_id, quote_id, cart_item_id);


--
-- Name: quote_line quote_line_quote_line_no_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.quote_line
    ADD CONSTRAINT quote_line_quote_line_no_uq UNIQUE (tenant_id, quote_id, line_no);


--
-- Name: quote quote_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.quote
    ADD CONSTRAINT quote_pkey PRIMARY KEY (id);


--
-- Name: reconciliation_case reconciliation_case_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_financial_owner
--

ALTER TABLE ONLY public.reconciliation_case
    ADD CONSTRAINT reconciliation_case_pkey PRIMARY KEY (case_id);


--
-- Name: recovery_audit recovery_audit_evidence_ref_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.recovery_audit
    ADD CONSTRAINT recovery_audit_evidence_ref_uq UNIQUE (evidence_ref);


--
-- Name: recovery_audit recovery_audit_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.recovery_audit
    ADD CONSTRAINT recovery_audit_pkey PRIMARY KEY (recovery_id);


--
-- Name: refund_allowed_transition refund_allowed_transition_from_status_to_status_key; Type: CONSTRAINT; Schema: public; Owner: gcos_refund_owner
--

ALTER TABLE ONLY public.refund_allowed_transition
    ADD CONSTRAINT refund_allowed_transition_from_status_to_status_key UNIQUE (from_status, to_status);


--
-- Name: refund_audit_log refund_audit_log_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_refund_owner
--

ALTER TABLE ONLY public.refund_audit_log
    ADD CONSTRAINT refund_audit_log_pkey PRIMARY KEY (audit_id);


--
-- Name: refund_evidence_identity refund_evidence_identity_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_refund_owner
--

ALTER TABLE ONLY public.refund_evidence_identity
    ADD CONSTRAINT refund_evidence_identity_pkey PRIMARY KEY (tenant_id, idempotency_key);


--
-- Name: refund_evidence_identity refund_evidence_ref_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_refund_owner
--

ALTER TABLE ONLY public.refund_evidence_identity
    ADD CONSTRAINT refund_evidence_ref_uq UNIQUE (refund_id, provider_refund_reference);


--
-- Name: refund_request refund_request_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_refund_owner
--

ALTER TABLE ONLY public.refund_request
    ADD CONSTRAINT refund_request_id_tenant_uq UNIQUE (refund_id, tenant_id);


--
-- Name: refund_request refund_request_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_refund_owner
--

ALTER TABLE ONLY public.refund_request
    ADD CONSTRAINT refund_request_pkey PRIMARY KEY (refund_id);


--
-- Name: refund_request refund_request_provider_ref_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_refund_owner
--

ALTER TABLE ONLY public.refund_request
    ADD CONSTRAINT refund_request_provider_ref_uq UNIQUE (tenant_id, provider_refund_reference);


--
-- Name: refund_request refund_request_request_idem_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_refund_owner
--

ALTER TABLE ONLY public.refund_request
    ADD CONSTRAINT refund_request_request_idem_uq UNIQUE (tenant_id, order_item_id, idempotency_key);


--
-- Name: refund_status_transition refund_status_transition_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_refund_owner
--

ALTER TABLE ONLY public.refund_status_transition
    ADD CONSTRAINT refund_status_transition_pkey PRIMARY KEY (transition_id);


--
-- Name: refund_status_transition refund_transition_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_refund_owner
--

ALTER TABLE ONLY public.refund_status_transition
    ADD CONSTRAINT refund_transition_uq UNIQUE (refund_id, idempotency_key, to_status, to_generation);


--
-- Name: entitlement_revoke_task revoke_task_refund_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_refund_owner
--

ALTER TABLE ONLY public.entitlement_revoke_task
    ADD CONSTRAINT revoke_task_refund_uq UNIQUE (refund_id);


--
-- Name: scan_result scan_result_file_attempt_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.scan_result
    ADD CONSTRAINT scan_result_file_attempt_uq UNIQUE (file_id, upload_attempt);


--
-- Name: scan_result scan_result_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.scan_result
    ADD CONSTRAINT scan_result_id_tenant_uq UNIQUE (id, tenant_id);


--
-- Name: scan_result scan_result_job_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.scan_result
    ADD CONSTRAINT scan_result_job_uq UNIQUE (job_id);


--
-- Name: scan_result scan_result_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.scan_result
    ADD CONSTRAINT scan_result_pkey PRIMARY KEY (id);


--
-- Name: settlement_report_batch settlement_batch_hash_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_financial_owner
--

ALTER TABLE ONLY public.settlement_report_batch
    ADD CONSTRAINT settlement_batch_hash_uq UNIQUE (provider, file_sha256);


--
-- Name: settlement_report_batch settlement_report_batch_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_financial_owner
--

ALTER TABLE ONLY public.settlement_report_batch
    ADD CONSTRAINT settlement_report_batch_pkey PRIMARY KEY (batch_id);


--
-- Name: store store_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.store
    ADD CONSTRAINT store_id_tenant_uq UNIQUE (id, tenant_id);


--
-- Name: store store_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.store
    ADD CONSTRAINT store_pkey PRIMARY KEY (id);


--
-- Name: tenant tenant_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.tenant
    ADD CONSTRAINT tenant_pkey PRIMARY KEY (id);


--
-- Name: website website_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.website
    ADD CONSTRAINT website_id_tenant_uq UNIQUE (id, tenant_id);


--
-- Name: website_page website_page_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.website_page
    ADD CONSTRAINT website_page_id_tenant_uq UNIQUE (id, tenant_id);


--
-- Name: website_page website_page_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.website_page
    ADD CONSTRAINT website_page_pkey PRIMARY KEY (id);


--
-- Name: website website_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.website
    ADD CONSTRAINT website_pkey PRIMARY KEY (id);


--
-- Name: website_publish website_publish_id_tenant_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.website_publish
    ADD CONSTRAINT website_publish_id_tenant_uq UNIQUE (website_id, tenant_id);


--
-- Name: website_publish website_publish_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.website_publish
    ADD CONSTRAINT website_publish_pkey PRIMARY KEY (website_id);


--
-- Name: website_release website_release_no_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.website_release
    ADD CONSTRAINT website_release_no_uq UNIQUE (website_id, release_no);


--
-- Name: website_release website_release_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.website_release
    ADD CONSTRAINT website_release_pkey PRIMARY KEY (id);


--
-- Name: website_theme website_theme_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.website_theme
    ADD CONSTRAINT website_theme_pkey PRIMARY KEY (id);


--
-- Name: website_version website_version_page_no_uq; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.website_version
    ADD CONSTRAINT website_version_page_no_uq UNIQUE (page_id, version_no);


--
-- Name: website_version website_version_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.website_version
    ADD CONSTRAINT website_version_pkey PRIMARY KEY (id);


--
-- Name: worker_task worker_task_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.worker_task
    ADD CONSTRAINT worker_task_pkey PRIMARY KEY (task_id);


--
-- Name: account_mapping_policy_version_uq; Type: INDEX; Schema: public; Owner: gcos_financial_owner
--

CREATE UNIQUE INDEX account_mapping_policy_version_uq ON public.account_mapping_policy USING btree (policy_version, event_type, source_domain, COALESCE(fee_responsibility, ''::text), debit_account_code, credit_account_code);


--
-- Name: alert_outbox_due_idx; Type: INDEX; Schema: public; Owner: gcos_s1_owner
--

CREATE INDEX alert_outbox_due_idx ON public.alert_outbox USING btree (state, available_at_ms, lease_until_ms);


--
-- Name: app_session_user_idx; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE INDEX app_session_user_idx ON public.app_session USING btree (user_id);


--
-- Name: buyer_identity_link_user_idx; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE INDEX buyer_identity_link_user_idx ON public.buyer_identity_link USING btree (app_user_id);


--
-- Name: buyer_session_app_user_idx; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE INDEX buyer_session_app_user_idx ON public.buyer_session USING btree (app_user_id);


--
-- Name: buyer_session_buyer_ref_idx; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE INDEX buyer_session_buyer_ref_idx ON public.buyer_session USING btree (buyer_ref);


--
-- Name: cart_active_buyer_uq; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE UNIQUE INDEX cart_active_buyer_uq ON public.cart USING btree (tenant_id, store_id, buyer_ref) WHERE (status = 'active'::text);


--
-- Name: cart_item_cart_idx; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE INDEX cart_item_cart_idx ON public.cart_item USING btree (tenant_id, cart_id);


--
-- Name: cart_lookup_idx; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE INDEX cart_lookup_idx ON public.cart USING btree (tenant_id, id);


--
-- Name: checkout_attempt_buyer_idx; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE INDEX checkout_attempt_buyer_idx ON public.checkout_attempt USING btree (tenant_id, buyer_ref, idempotency_key);


--
-- Name: checkout_attempt_quote_success_uq; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE UNIQUE INDEX checkout_attempt_quote_success_uq ON public.checkout_attempt USING btree (tenant_id, quote_id) WHERE (status = 'succeeded'::text);


--
-- Name: claim_token_buyer_idx; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE INDEX claim_token_buyer_idx ON public.claim_token USING btree (buyer_ref);


--
-- Name: claim_token_order_idx; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE INDEX claim_token_order_idx ON public.claim_token USING btree (order_no);


--
-- Name: customer_order_id_no_tenant_uq; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE UNIQUE INDEX customer_order_id_no_tenant_uq ON public.customer_order USING btree (id, order_no, tenant_id);


--
-- Name: customer_order_tenant_created_idx; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE INDEX customer_order_tenant_created_idx ON public.customer_order USING btree (tenant_id, created_at DESC);


--
-- Name: customer_order_tenant_status_idx; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE INDEX customer_order_tenant_status_idx ON public.customer_order USING btree (tenant_id, status);


--
-- Name: entitlement_tenant_order_idx; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE INDEX entitlement_tenant_order_idx ON public.delivery_entitlement USING btree (tenant_id, order_id);


--
-- Name: fee_policy_global_one_enabled; Type: INDEX; Schema: public; Owner: gcos_s1_owner
--

CREATE UNIQUE INDEX fee_policy_global_one_enabled ON public.fee_policy_global USING btree (fee_type) WHERE (status = 'enabled'::text);


--
-- Name: fee_policy_region_one_enabled; Type: INDEX; Schema: public; Owner: gcos_s1_owner
--

CREATE UNIQUE INDEX fee_policy_region_one_enabled ON public.fee_policy_region USING btree (region_code, fee_type) WHERE (status = 'enabled'::text);


--
-- Name: file_object_final_key_uq; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE UNIQUE INDEX file_object_final_key_uq ON public.file_object USING btree (final_object_key) WHERE (final_object_key IS NOT NULL);


--
-- Name: financial_event_scope_tenant_idem_uq; Type: INDEX; Schema: public; Owner: gcos_financial_owner
--

CREATE UNIQUE INDEX financial_event_scope_tenant_idem_uq ON public.financial_event USING btree (idempotency_scope, COALESCE(tenant_id, (''::text)::bpchar), idempotency_key);


--
-- Name: financial_event_source_ref_idx; Type: INDEX; Schema: public; Owner: gcos_financial_owner
--

CREATE INDEX financial_event_source_ref_idx ON public.financial_event USING btree (source_domain, external_reference);


--
-- Name: financial_event_transition_event_idx; Type: INDEX; Schema: public; Owner: gcos_financial_owner
--

CREATE INDEX financial_event_transition_event_idx ON public.financial_event_state_transition USING btree (event_id, recorded_at);


--
-- Name: financial_idempotency_scope_tenant_key_uq; Type: INDEX; Schema: public; Owner: gcos_financial_owner
--

CREATE UNIQUE INDEX financial_idempotency_scope_tenant_key_uq ON public.financial_idempotency USING btree (scope, COALESCE(tenant_id, (''::text)::bpchar), idempotency_key);


--
-- Name: financial_operation_scope_tenant_idem_uq; Type: INDEX; Schema: public; Owner: gcos_financial_owner
--

CREATE UNIQUE INDEX financial_operation_scope_tenant_idem_uq ON public.financial_operation USING btree (owner_scope, COALESCE(tenant_id, (''::text)::bpchar), idempotency_key);


--
-- Name: gcos_migration_attempt_v2_lookup_idx; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE INDEX gcos_migration_attempt_v2_lookup_idx ON public.gcos_migration_attempt_v2 USING btree (migration_id, direction, generation, attempt_id DESC);


--
-- Name: guest_order_trust_anchor_buyer_idx; Type: INDEX; Schema: public; Owner: gcos_s1_owner
--

CREATE INDEX guest_order_trust_anchor_buyer_idx ON public.guest_order_trust_anchor USING btree (buyer_ref, anchor_state, created_at DESC);


--
-- Name: guest_order_trust_anchor_order_idx; Type: INDEX; Schema: public; Owner: gcos_s1_owner
--

CREATE INDEX guest_order_trust_anchor_order_idx ON public.guest_order_trust_anchor USING btree (tenant_id, order_no);


--
-- Name: journal_line_account_idx; Type: INDEX; Schema: public; Owner: gcos_financial_owner
--

CREATE INDEX journal_line_account_idx ON public.journal_line USING btree (account_id, currency);


--
-- Name: journal_scope_tenant_idem_uq; Type: INDEX; Schema: public; Owner: gcos_financial_owner
--

CREATE UNIQUE INDEX journal_scope_tenant_idem_uq ON public.journal USING btree (idempotency_scope, COALESCE(tenant_id, (''::text)::bpchar), idempotency_key);


--
-- Name: journal_source_event_idx; Type: INDEX; Schema: public; Owner: gcos_financial_owner
--

CREATE INDEX journal_source_event_idx ON public.journal USING btree (source_event_id);


--
-- Name: order_access_order_idx; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE INDEX order_access_order_idx ON public.order_access USING btree (order_no);


--
-- Name: order_fulfillment_bridge_anchor_idx; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE INDEX order_fulfillment_bridge_anchor_idx ON public.order_fulfillment_bridge USING btree (anchor_id);


--
-- Name: order_fulfillment_bridge_tenant_order_idx; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE INDEX order_fulfillment_bridge_tenant_order_idx ON public.order_fulfillment_bridge USING btree (tenant_id, order_no);


--
-- Name: order_item_tenant_order_idx; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE INDEX order_item_tenant_order_idx ON public.order_item USING btree (tenant_id, order_id);


--
-- Name: payment_operation_event_idx; Type: INDEX; Schema: public; Owner: gcos_s1_owner
--

CREATE INDEX payment_operation_event_idx ON public.payment_operation USING btree (tenant_id, external_event_id, updated_at_ms DESC);


--
-- Name: payment_state_transition_audit_intent_idx; Type: INDEX; Schema: public; Owner: gcos_s1_owner
--

CREATE INDEX payment_state_transition_audit_intent_idx ON public.payment_state_transition_audit USING btree (tenant_id, payment_intent_id, recorded_at_ms DESC);


--
-- Name: platform_audit_created_idx; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE INDEX platform_audit_created_idx ON public.platform_audit_log USING btree (created_at DESC);


--
-- Name: platform_role_single_active_owner_uq; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE UNIQUE INDEX platform_role_single_active_owner_uq ON public.platform_role USING btree (role) WHERE ((role = 'PLATFORM_OWNER'::public.platform_role_name) AND (revoked_at IS NULL));


--
-- Name: INDEX platform_role_single_active_owner_uq; Type: COMMENT; Schema: public; Owner: gcos_test_admin
--

COMMENT ON INDEX public.platform_role_single_active_owner_uq IS 'MVP-04.1: guarantees at most one active PLATFORM_OWNER. DB-enforced, not app-level.';


--
-- Name: platform_session_user_idx; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE INDEX platform_session_user_idx ON public.platform_session USING btree (user_id);


--
-- Name: product_tenant_store_idx; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE INDEX product_tenant_store_idx ON public.product USING btree (tenant_id, store_id, status);


--
-- Name: provider_event_inbox_tenant_idx; Type: INDEX; Schema: public; Owner: gcos_s1_owner
--

CREATE INDEX provider_event_inbox_tenant_idx ON public.provider_event_inbox USING btree (tenant_id, payment_intent_id, created_at_ms DESC);


--
-- Name: public_store_index_tenant_idx; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE INDEX public_store_index_tenant_idx ON public.public_store_index USING btree (tenant_id);


--
-- Name: public_website_index_site_idx; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE INDEX public_website_index_site_idx ON public.public_website_index USING btree (website_id);


--
-- Name: public_website_index_tenant_idx; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE INDEX public_website_index_tenant_idx ON public.public_website_index USING btree (tenant_id);


--
-- Name: quote_access_quote_idx; Type: INDEX; Schema: public; Owner: gcos_s1_owner
--

CREATE INDEX quote_access_quote_idx ON public.quote_access USING btree (quote_id, tenant_id);


--
-- Name: quote_line_quote_idx; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE INDEX quote_line_quote_idx ON public.quote_line USING btree (tenant_id, quote_id, line_no);


--
-- Name: refund_audit_refund_idx; Type: INDEX; Schema: public; Owner: gcos_refund_owner
--

CREATE INDEX refund_audit_refund_idx ON public.refund_audit_log USING btree (refund_id, created_at);


--
-- Name: refund_request_buyer_created_idx; Type: INDEX; Schema: public; Owner: gcos_refund_owner
--

CREATE INDEX refund_request_buyer_created_idx ON public.refund_request USING btree (buyer_ref, created_at DESC);


--
-- Name: refund_request_tenant_created_idx; Type: INDEX; Schema: public; Owner: gcos_refund_owner
--

CREATE INDEX refund_request_tenant_created_idx ON public.refund_request USING btree (tenant_id, created_at DESC);


--
-- Name: refund_request_tenant_item_status_idx; Type: INDEX; Schema: public; Owner: gcos_refund_owner
--

CREATE INDEX refund_request_tenant_item_status_idx ON public.refund_request USING btree (tenant_id, order_item_id, status);


--
-- Name: refund_request_tenant_order_idx; Type: INDEX; Schema: public; Owner: gcos_refund_owner
--

CREATE INDEX refund_request_tenant_order_idx ON public.refund_request USING btree (tenant_id, order_id);


--
-- Name: refund_request_tenant_status_idx; Type: INDEX; Schema: public; Owner: gcos_refund_owner
--

CREATE INDEX refund_request_tenant_status_idx ON public.refund_request USING btree (tenant_id, status);


--
-- Name: revoke_task_state_lease_idx; Type: INDEX; Schema: public; Owner: gcos_refund_owner
--

CREATE INDEX revoke_task_state_lease_idx ON public.entitlement_revoke_task USING btree (state, lease_until);


--
-- Name: revoke_task_tenant_refund_idx; Type: INDEX; Schema: public; Owner: gcos_refund_owner
--

CREATE INDEX revoke_task_tenant_refund_idx ON public.entitlement_revoke_task USING btree (tenant_id, refund_id);


--
-- Name: scan_result_tenant_file_idx; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE INDEX scan_result_tenant_file_idx ON public.scan_result USING btree (tenant_id, file_id);


--
-- Name: store_slug_active_uq; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE UNIQUE INDEX store_slug_active_uq ON public.store USING btree (slug) WHERE (deleted_at IS NULL);


--
-- Name: store_tenant_active_uq; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE UNIQUE INDEX store_tenant_active_uq ON public.store USING btree (tenant_id) WHERE (deleted_at IS NULL);


--
-- Name: store_tenant_idx; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE INDEX store_tenant_idx ON public.store USING btree (tenant_id);


--
-- Name: website_page_home_uq; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE UNIQUE INDEX website_page_home_uq ON public.website_page USING btree (website_id) WHERE (is_home AND (deleted_at IS NULL));


--
-- Name: website_page_site_slug_uq; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE UNIQUE INDEX website_page_site_slug_uq ON public.website_page USING btree (website_id, slug) WHERE (deleted_at IS NULL);


--
-- Name: website_page_tenant_site_idx; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE INDEX website_page_tenant_site_idx ON public.website_page USING btree (tenant_id, website_id);


--
-- Name: website_publish_tenant_idx; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE INDEX website_publish_tenant_idx ON public.website_publish USING btree (tenant_id);


--
-- Name: website_release_tenant_site_idx; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE INDEX website_release_tenant_site_idx ON public.website_release USING btree (tenant_id, website_id, release_no DESC);


--
-- Name: website_slug_active_uq; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE UNIQUE INDEX website_slug_active_uq ON public.website USING btree (slug) WHERE (deleted_at IS NULL);


--
-- Name: website_tenant_active_uq; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE UNIQUE INDEX website_tenant_active_uq ON public.website USING btree (tenant_id) WHERE (deleted_at IS NULL);


--
-- Name: website_tenant_idx; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE INDEX website_tenant_idx ON public.website USING btree (tenant_id);


--
-- Name: website_theme_tenant_site_idx; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE INDEX website_theme_tenant_site_idx ON public.website_theme USING btree (tenant_id, website_id);


--
-- Name: website_version_tenant_site_idx; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE INDEX website_version_tenant_site_idx ON public.website_version USING btree (tenant_id, website_id, page_id);


--
-- Name: worker_task_due_idx; Type: INDEX; Schema: public; Owner: gcos_s1_owner
--

CREATE INDEX worker_task_due_idx ON public.worker_task USING btree (state, lease_until_ms, created_at_ms);


--
-- Name: worker_task_recover_uq; Type: INDEX; Schema: public; Owner: gcos_s1_owner
--

CREATE UNIQUE INDEX worker_task_recover_uq ON public.worker_task USING btree (operation_id, type) WHERE ((type = 'RECOVER_UNKNOWN'::text) AND (state <> 'DONE'::text));


--
-- Name: guest_order_trust_anchor guest_order_trust_anchor_immutable; Type: TRIGGER; Schema: public; Owner: gcos_s1_owner
--

CREATE TRIGGER guest_order_trust_anchor_immutable BEFORE DELETE OR UPDATE ON public.guest_order_trust_anchor FOR EACH ROW EXECUTE FUNCTION public.gcos_guest_order_trust_anchor_immutable_guard();


--
-- Name: event_conflict_record pay_ei_event_conflict_record_append_only; Type: TRIGGER; Schema: public; Owner: gcos_s1_owner
--

CREATE TRIGGER pay_ei_event_conflict_record_append_only BEFORE DELETE OR UPDATE ON public.event_conflict_record FOR EACH ROW EXECUTE FUNCTION public.gcos_pay_ei_append_only_guard();


--
-- Name: provider_event_inbox pay_ei_provider_event_inbox_append_only; Type: TRIGGER; Schema: public; Owner: gcos_s1_owner
--

CREATE TRIGGER pay_ei_provider_event_inbox_append_only BEFORE DELETE OR UPDATE ON public.provider_event_inbox FOR EACH ROW EXECUTE FUNCTION public.gcos_pay_ei_append_only_guard();


--
-- Name: recovery_audit pay_ei_recovery_audit_append_only; Type: TRIGGER; Schema: public; Owner: gcos_s1_owner
--

CREATE TRIGGER pay_ei_recovery_audit_append_only BEFORE DELETE OR UPDATE ON public.recovery_audit FOR EACH ROW EXECUTE FUNCTION public.gcos_pay_ei_append_only_guard();


--
-- Name: payment_state_transition_audit pay_ei_transition_audit_append_only; Type: TRIGGER; Schema: public; Owner: gcos_s1_owner
--

CREATE TRIGGER pay_ei_transition_audit_append_only BEFORE DELETE OR UPDATE ON public.payment_state_transition_audit FOR EACH ROW EXECUTE FUNCTION public.gcos_pay_ei_append_only_guard();


--
-- Name: quote_line quote_line_no_update_no_delete; Type: TRIGGER; Schema: public; Owner: gcos_test_admin
--

CREATE TRIGGER quote_line_no_update_no_delete BEFORE DELETE OR UPDATE ON public.quote_line FOR EACH ROW EXECUTE FUNCTION public.gcos_quote_line_immutable();


--
-- Name: account_mapping_policy trg_account_mapping_policy_immutable; Type: TRIGGER; Schema: public; Owner: gcos_financial_owner
--

CREATE TRIGGER trg_account_mapping_policy_immutable BEFORE DELETE OR UPDATE ON public.account_mapping_policy FOR EACH ROW EXECUTE FUNCTION public.gcos_financial_immutable_guard();


--
-- Name: fee_line trg_fee_line_immutable; Type: TRIGGER; Schema: public; Owner: gcos_s1_owner
--

CREATE TRIGGER trg_fee_line_immutable BEFORE DELETE OR UPDATE ON public.fee_line FOR EACH ROW EXECUTE FUNCTION public.gcos_website_immutable_guard();


--
-- Name: fee_policy_global trg_fee_policy_global_guard; Type: TRIGGER; Schema: public; Owner: gcos_s1_owner
--

CREATE TRIGGER trg_fee_policy_global_guard BEFORE DELETE OR UPDATE ON public.fee_policy_global FOR EACH ROW EXECUTE FUNCTION public.gcos_fee_policy_guard();


--
-- Name: fee_policy_region trg_fee_policy_region_guard; Type: TRIGGER; Schema: public; Owner: gcos_s1_owner
--

CREATE TRIGGER trg_fee_policy_region_guard BEFORE DELETE OR UPDATE ON public.fee_policy_region FOR EACH ROW EXECUTE FUNCTION public.gcos_fee_policy_guard();


--
-- Name: financial_audit_log trg_financial_audit_immutable; Type: TRIGGER; Schema: public; Owner: gcos_financial_owner
--

CREATE TRIGGER trg_financial_audit_immutable BEFORE DELETE OR UPDATE ON public.financial_audit_log FOR EACH ROW EXECUTE FUNCTION public.gcos_financial_immutable_guard();


--
-- Name: financial_event trg_financial_event_immutable; Type: TRIGGER; Schema: public; Owner: gcos_financial_owner
--

CREATE TRIGGER trg_financial_event_immutable BEFORE DELETE OR UPDATE ON public.financial_event FOR EACH ROW EXECUTE FUNCTION public.gcos_financial_immutable_guard();


--
-- Name: financial_event_state_transition trg_financial_event_state_transition_immutable; Type: TRIGGER; Schema: public; Owner: gcos_financial_owner
--

CREATE TRIGGER trg_financial_event_state_transition_immutable BEFORE DELETE OR UPDATE ON public.financial_event_state_transition FOR EACH ROW EXECUTE FUNCTION public.gcos_financial_immutable_guard();


--
-- Name: financial_observation trg_financial_observation_immutable; Type: TRIGGER; Schema: public; Owner: gcos_financial_owner
--

CREATE TRIGGER trg_financial_observation_immutable BEFORE DELETE OR UPDATE ON public.financial_observation FOR EACH ROW EXECUTE FUNCTION public.gcos_financial_immutable_guard();


--
-- Name: journal trg_journal_immutable; Type: TRIGGER; Schema: public; Owner: gcos_financial_owner
--

CREATE TRIGGER trg_journal_immutable BEFORE DELETE OR UPDATE ON public.journal FOR EACH ROW EXECUTE FUNCTION public.gcos_financial_immutable_guard();


--
-- Name: journal_line trg_journal_line_immutable; Type: TRIGGER; Schema: public; Owner: gcos_financial_owner
--

CREATE TRIGGER trg_journal_line_immutable BEFORE DELETE OR UPDATE ON public.journal_line FOR EACH ROW EXECUTE FUNCTION public.gcos_financial_immutable_guard();


--
-- Name: quote trg_quote_column_guard; Type: TRIGGER; Schema: public; Owner: gcos_s1_owner
--

CREATE TRIGGER trg_quote_column_guard BEFORE DELETE OR UPDATE ON public.quote FOR EACH ROW EXECUTE FUNCTION public.gcos_quote_column_guard();


--
-- Name: refund_audit_log trg_refund_audit_immutable; Type: TRIGGER; Schema: public; Owner: gcos_refund_owner
--

CREATE TRIGGER trg_refund_audit_immutable BEFORE DELETE OR UPDATE ON public.refund_audit_log FOR EACH ROW EXECUTE FUNCTION public.gcos_refund_immutable_guard();


--
-- Name: refund_evidence_identity trg_refund_evidence_identity_immutable; Type: TRIGGER; Schema: public; Owner: gcos_refund_owner
--

CREATE TRIGGER trg_refund_evidence_identity_immutable BEFORE DELETE OR UPDATE ON public.refund_evidence_identity FOR EACH ROW EXECUTE FUNCTION public.gcos_refund_immutable_guard();


--
-- Name: refund_status_transition trg_refund_transition_immutable; Type: TRIGGER; Schema: public; Owner: gcos_refund_owner
--

CREATE TRIGGER trg_refund_transition_immutable BEFORE DELETE OR UPDATE ON public.refund_status_transition FOR EACH ROW EXECUTE FUNCTION public.gcos_refund_immutable_guard();


--
-- Name: store trg_store_public_index; Type: TRIGGER; Schema: public; Owner: gcos_test_admin
--

CREATE TRIGGER trg_store_public_index AFTER INSERT OR UPDATE ON public.store FOR EACH ROW EXECUTE FUNCTION public.gcos_sync_public_store_index();


--
-- Name: website trg_website_public_index; Type: TRIGGER; Schema: public; Owner: gcos_test_admin
--

CREATE TRIGGER trg_website_public_index AFTER INSERT OR DELETE OR UPDATE ON public.website FOR EACH ROW EXECUTE FUNCTION public.gcos_sync_public_website_index();


--
-- Name: website_publish trg_website_publish_public_index; Type: TRIGGER; Schema: public; Owner: gcos_test_admin
--

CREATE TRIGGER trg_website_publish_public_index AFTER INSERT OR DELETE OR UPDATE ON public.website_publish FOR EACH ROW EXECUTE FUNCTION public.gcos_sync_public_website_index();


--
-- Name: website_release trg_website_release_immutable; Type: TRIGGER; Schema: public; Owner: gcos_test_admin
--

CREATE TRIGGER trg_website_release_immutable BEFORE DELETE OR UPDATE ON public.website_release FOR EACH ROW EXECUTE FUNCTION public.gcos_website_immutable_guard();


--
-- Name: website_version trg_website_version_immutable; Type: TRIGGER; Schema: public; Owner: gcos_test_admin
--

CREATE TRIGGER trg_website_version_immutable BEFORE DELETE OR UPDATE ON public.website_version FOR EACH ROW EXECUTE FUNCTION public.gcos_website_immutable_guard();


--
-- Name: app_session app_session_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.app_session
    ADD CONSTRAINT app_session_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.app_user(id);


--
-- Name: buyer_identity_link buyer_identity_link_app_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.buyer_identity_link
    ADD CONSTRAINT buyer_identity_link_app_user_id_fkey FOREIGN KEY (app_user_id) REFERENCES public.app_user(id);


--
-- Name: buyer_session buyer_session_app_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.buyer_session
    ADD CONSTRAINT buyer_session_app_user_id_fkey FOREIGN KEY (app_user_id) REFERENCES public.app_user(id);


--
-- Name: cart_item cart_item_cart_store_tenant_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.cart_item
    ADD CONSTRAINT cart_item_cart_store_tenant_fk FOREIGN KEY (cart_id, store_id, tenant_id) REFERENCES public.cart(id, store_id, tenant_id);


--
-- Name: cart_item cart_item_cart_tenant_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.cart_item
    ADD CONSTRAINT cart_item_cart_tenant_fk FOREIGN KEY (cart_id, tenant_id) REFERENCES public.cart(id, tenant_id);


--
-- Name: cart_item cart_item_product_store_tenant_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.cart_item
    ADD CONSTRAINT cart_item_product_store_tenant_fk FOREIGN KEY (product_id, store_id, tenant_id) REFERENCES public.product(id, store_id, tenant_id);


--
-- Name: CONSTRAINT cart_item_product_store_tenant_fk ON cart_item; Type: COMMENT; Schema: public; Owner: gcos_test_admin
--

COMMENT ON CONSTRAINT cart_item_product_store_tenant_fk ON public.cart_item IS '0014-added DB anchor: an item product must belong to the item/cart store within its tenant.';


--
-- Name: cart_item cart_item_product_tenant_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.cart_item
    ADD CONSTRAINT cart_item_product_tenant_fk FOREIGN KEY (product_id, tenant_id) REFERENCES public.product(id, tenant_id);


--
-- Name: cart_item cart_item_store_tenant_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.cart_item
    ADD CONSTRAINT cart_item_store_tenant_fk FOREIGN KEY (store_id, tenant_id) REFERENCES public.store(id, tenant_id);


--
-- Name: cart_item cart_item_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.cart_item
    ADD CONSTRAINT cart_item_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: cart cart_quote_tenant_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.cart
    ADD CONSTRAINT cart_quote_tenant_fk FOREIGN KEY (quote_id, tenant_id) REFERENCES public.quote(id, tenant_id);


--
-- Name: cart cart_store_tenant_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.cart
    ADD CONSTRAINT cart_store_tenant_fk FOREIGN KEY (store_id, tenant_id) REFERENCES public.store(id, tenant_id);


--
-- Name: cart cart_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.cart
    ADD CONSTRAINT cart_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: checkout_attempt checkout_attempt_order_tenant_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.checkout_attempt
    ADD CONSTRAINT checkout_attempt_order_tenant_fk FOREIGN KEY (order_id, tenant_id) REFERENCES public.customer_order(id, tenant_id);


--
-- Name: checkout_attempt checkout_attempt_quote_tenant_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.checkout_attempt
    ADD CONSTRAINT checkout_attempt_quote_tenant_fk FOREIGN KEY (quote_id, tenant_id) REFERENCES public.quote(id, tenant_id);


--
-- Name: checkout_attempt checkout_attempt_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.checkout_attempt
    ADD CONSTRAINT checkout_attempt_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: customer_order customer_order_product_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.customer_order
    ADD CONSTRAINT customer_order_product_fk FOREIGN KEY (product_id, tenant_id) REFERENCES public.product(id, tenant_id);


--
-- Name: customer_order customer_order_store_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.customer_order
    ADD CONSTRAINT customer_order_store_fk FOREIGN KEY (store_id, tenant_id) REFERENCES public.store(id, tenant_id);


--
-- Name: customer_order customer_order_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.customer_order
    ADD CONSTRAINT customer_order_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: delivery_entitlement delivery_entitlement_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.delivery_entitlement
    ADD CONSTRAINT delivery_entitlement_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: delivery_entitlement entitlement_file_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.delivery_entitlement
    ADD CONSTRAINT entitlement_file_fk FOREIGN KEY (file_id, tenant_id) REFERENCES public.file_object(id, tenant_id);


--
-- Name: delivery_entitlement entitlement_item_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.delivery_entitlement
    ADD CONSTRAINT entitlement_item_fk FOREIGN KEY (order_item_id, tenant_id) REFERENCES public.order_item(id, tenant_id);


--
-- Name: delivery_entitlement entitlement_order_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.delivery_entitlement
    ADD CONSTRAINT entitlement_order_fk FOREIGN KEY (order_id, tenant_id) REFERENCES public.customer_order(id, tenant_id);


--
-- Name: fee_line fee_line_quote_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.fee_line
    ADD CONSTRAINT fee_line_quote_fk FOREIGN KEY (quote_id, tenant_id) REFERENCES public.quote(id, tenant_id);


--
-- Name: fee_line fee_line_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.fee_line
    ADD CONSTRAINT fee_line_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: file_object file_object_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.file_object
    ADD CONSTRAINT file_object_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: financial_event_state_transition financial_event_state_transition_event_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_financial_owner
--

ALTER TABLE ONLY public.financial_event_state_transition
    ADD CONSTRAINT financial_event_state_transition_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.financial_event(event_id);


--
-- Name: financial_observation financial_observation_source_event_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_financial_owner
--

ALTER TABLE ONLY public.financial_observation
    ADD CONSTRAINT financial_observation_source_event_id_fkey FOREIGN KEY (source_event_id) REFERENCES public.financial_event(event_id);


--
-- Name: financial_reversal_state financial_reversal_state_original_journal_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_financial_owner
--

ALTER TABLE ONLY public.financial_reversal_state
    ADD CONSTRAINT financial_reversal_state_original_journal_id_fkey FOREIGN KEY (original_journal_id) REFERENCES public.journal(journal_id);


--
-- Name: guest_order_trust_anchor guest_order_trust_anchor_app_user_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.guest_order_trust_anchor
    ADD CONSTRAINT guest_order_trust_anchor_app_user_fk FOREIGN KEY (created_app_user_id) REFERENCES public.app_user(id);


--
-- Name: guest_order_trust_anchor guest_order_trust_anchor_order_triple_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.guest_order_trust_anchor
    ADD CONSTRAINT guest_order_trust_anchor_order_triple_fk FOREIGN KEY (order_id, order_no, tenant_id) REFERENCES public.customer_order(id, order_no, tenant_id) MATCH FULL ON UPDATE RESTRICT ON DELETE RESTRICT;


--
-- Name: guest_order_trust_anchor guest_order_trust_anchor_tenant_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.guest_order_trust_anchor
    ADD CONSTRAINT guest_order_trust_anchor_tenant_fk FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: journal_line journal_line_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_financial_owner
--

ALTER TABLE ONLY public.journal_line
    ADD CONSTRAINT journal_line_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.financial_account(account_id);


--
-- Name: journal_line journal_line_journal_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_financial_owner
--

ALTER TABLE ONLY public.journal_line
    ADD CONSTRAINT journal_line_journal_id_fkey FOREIGN KEY (journal_id) REFERENCES public.journal(journal_id);


--
-- Name: journal journal_reversal_of_journal_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_financial_owner
--

ALTER TABLE ONLY public.journal
    ADD CONSTRAINT journal_reversal_of_journal_id_fkey FOREIGN KEY (reversal_of_journal_id) REFERENCES public.journal(journal_id);


--
-- Name: journal journal_source_event_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_financial_owner
--

ALTER TABLE ONLY public.journal
    ADD CONSTRAINT journal_source_event_id_fkey FOREIGN KEY (source_event_id) REFERENCES public.financial_event(event_id);


--
-- Name: ledger_recovery_task ledger_recovery_task_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_financial_owner
--

ALTER TABLE ONLY public.ledger_recovery_task
    ADD CONSTRAINT ledger_recovery_task_operation_id_fkey FOREIGN KEY (operation_id) REFERENCES public.financial_operation(operation_id);


--
-- Name: membership membership_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.membership
    ADD CONSTRAINT membership_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: membership membership_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.membership
    ADD CONSTRAINT membership_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.app_user(id);


--
-- Name: merchant_profile merchant_profile_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.merchant_profile
    ADD CONSTRAINT merchant_profile_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: order_fulfillment_bridge order_fulfillment_bridge_anchor_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.order_fulfillment_bridge
    ADD CONSTRAINT order_fulfillment_bridge_anchor_fk FOREIGN KEY (anchor_id) REFERENCES public.guest_order_trust_anchor(id) ON UPDATE RESTRICT ON DELETE RESTRICT;


--
-- Name: order_fulfillment_bridge order_fulfillment_bridge_attempt_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.order_fulfillment_bridge
    ADD CONSTRAINT order_fulfillment_bridge_attempt_fk FOREIGN KEY (checkout_attempt_id) REFERENCES public.checkout_attempt(id) ON UPDATE RESTRICT ON DELETE RESTRICT;


--
-- Name: order_fulfillment_bridge order_fulfillment_bridge_order_triple_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.order_fulfillment_bridge
    ADD CONSTRAINT order_fulfillment_bridge_order_triple_fk FOREIGN KEY (order_id, order_no, tenant_id) REFERENCES public.customer_order(id, order_no, tenant_id) MATCH FULL ON UPDATE RESTRICT ON DELETE RESTRICT;


--
-- Name: order_fulfillment_bridge order_fulfillment_bridge_quote_tenant_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.order_fulfillment_bridge
    ADD CONSTRAINT order_fulfillment_bridge_quote_tenant_fk FOREIGN KEY (quote_id, tenant_id) REFERENCES public.quote(id, tenant_id) MATCH FULL ON UPDATE RESTRICT ON DELETE RESTRICT;


--
-- Name: order_fulfillment_bridge order_fulfillment_bridge_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.order_fulfillment_bridge
    ADD CONSTRAINT order_fulfillment_bridge_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: order_item order_item_file_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.order_item
    ADD CONSTRAINT order_item_file_fk FOREIGN KEY (digital_file_id, tenant_id) REFERENCES public.file_object(id, tenant_id);


--
-- Name: order_item order_item_order_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.order_item
    ADD CONSTRAINT order_item_order_fk FOREIGN KEY (order_id, tenant_id) REFERENCES public.customer_order(id, tenant_id);


--
-- Name: order_item order_item_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.order_item
    ADD CONSTRAINT order_item_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: platform_role platform_role_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.platform_role
    ADD CONSTRAINT platform_role_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.app_user(id);


--
-- Name: platform_session platform_session_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.platform_session
    ADD CONSTRAINT platform_session_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.app_user(id);


--
-- Name: product product_cover_file_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.product
    ADD CONSTRAINT product_cover_file_fk FOREIGN KEY (cover_file_id, tenant_id) REFERENCES public.file_object(id, tenant_id);


--
-- Name: product product_digital_file_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.product
    ADD CONSTRAINT product_digital_file_fk FOREIGN KEY (digital_file_id, tenant_id) REFERENCES public.file_object(id, tenant_id);


--
-- Name: product product_store_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.product
    ADD CONSTRAINT product_store_fk FOREIGN KEY (store_id, tenant_id) REFERENCES public.store(id, tenant_id);


--
-- Name: product product_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.product
    ADD CONSTRAINT product_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: quote_order_binding qob_order_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.quote_order_binding
    ADD CONSTRAINT qob_order_fk FOREIGN KEY (order_id, tenant_id) REFERENCES public.customer_order(id, tenant_id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: quote_order_binding qob_quote_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.quote_order_binding
    ADD CONSTRAINT qob_quote_fk FOREIGN KEY (quote_id, tenant_id) REFERENCES public.quote(id, tenant_id);


--
-- Name: quote_access quote_access_quote_tenant_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.quote_access
    ADD CONSTRAINT quote_access_quote_tenant_fk FOREIGN KEY (quote_id, tenant_id) REFERENCES public.quote(id, tenant_id);


--
-- Name: quote quote_consumed_order_tenant_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.quote
    ADD CONSTRAINT quote_consumed_order_tenant_fk FOREIGN KEY (consumed_order_id, tenant_id) REFERENCES public.customer_order(id, tenant_id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: quote_line quote_line_product_tenant_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.quote_line
    ADD CONSTRAINT quote_line_product_tenant_fk FOREIGN KEY (product_id, tenant_id) REFERENCES public.product(id, tenant_id);


--
-- Name: quote_line quote_line_quote_tenant_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.quote_line
    ADD CONSTRAINT quote_line_quote_tenant_fk FOREIGN KEY (quote_id, tenant_id) REFERENCES public.quote(id, tenant_id);


--
-- Name: CONSTRAINT quote_line_quote_tenant_fk ON quote_line; Type: COMMENT; Schema: public; Owner: gcos_test_admin
--

COMMENT ON CONSTRAINT quote_line_quote_tenant_fk ON public.quote_line IS 'quote_line belongs to the same tenant as its Quote; composite FK prevents cross-tenant line attach.';


--
-- Name: quote_line quote_line_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.quote_line
    ADD CONSTRAINT quote_line_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: quote quote_pricing_approved_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.quote
    ADD CONSTRAINT quote_pricing_approved_fk FOREIGN KEY (pricing_currency) REFERENCES public.approved_currency(code);


--
-- Name: quote quote_product_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.quote
    ADD CONSTRAINT quote_product_fk FOREIGN KEY (product_id, tenant_id) REFERENCES public.product(id, tenant_id);


--
-- Name: quote quote_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.quote
    ADD CONSTRAINT quote_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: reconciliation_case reconciliation_case_settlement_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_financial_owner
--

ALTER TABLE ONLY public.reconciliation_case
    ADD CONSTRAINT reconciliation_case_settlement_batch_id_fkey FOREIGN KEY (settlement_batch_id) REFERENCES public.settlement_report_batch(batch_id);


--
-- Name: reconciliation_case reconciliation_case_source_event_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_financial_owner
--

ALTER TABLE ONLY public.reconciliation_case
    ADD CONSTRAINT reconciliation_case_source_event_id_fkey FOREIGN KEY (source_event_id) REFERENCES public.financial_event(event_id);


--
-- Name: refund_audit_log refund_audit_refund_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_refund_owner
--

ALTER TABLE ONLY public.refund_audit_log
    ADD CONSTRAINT refund_audit_refund_fk FOREIGN KEY (refund_id, tenant_id) REFERENCES public.refund_request(refund_id, tenant_id);


--
-- Name: refund_evidence_identity refund_evidence_identity_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_refund_owner
--

ALTER TABLE ONLY public.refund_evidence_identity
    ADD CONSTRAINT refund_evidence_identity_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: refund_request refund_request_item_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_refund_owner
--

ALTER TABLE ONLY public.refund_request
    ADD CONSTRAINT refund_request_item_fk FOREIGN KEY (order_item_id, tenant_id) REFERENCES public.order_item(id, tenant_id);


--
-- Name: refund_request refund_request_order_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_refund_owner
--

ALTER TABLE ONLY public.refund_request
    ADD CONSTRAINT refund_request_order_fk FOREIGN KEY (order_id, tenant_id) REFERENCES public.customer_order(id, tenant_id);


--
-- Name: refund_request refund_request_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_refund_owner
--

ALTER TABLE ONLY public.refund_request
    ADD CONSTRAINT refund_request_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: refund_status_transition refund_transition_refund_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_refund_owner
--

ALTER TABLE ONLY public.refund_status_transition
    ADD CONSTRAINT refund_transition_refund_fk FOREIGN KEY (refund_id, tenant_id) REFERENCES public.refund_request(refund_id, tenant_id);


--
-- Name: entitlement_revoke_task revoke_task_refund_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_refund_owner
--

ALTER TABLE ONLY public.entitlement_revoke_task
    ADD CONSTRAINT revoke_task_refund_fk FOREIGN KEY (refund_id, tenant_id) REFERENCES public.refund_request(refund_id, tenant_id);


--
-- Name: scan_result scan_result_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.scan_result
    ADD CONSTRAINT scan_result_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: store store_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.store
    ADD CONSTRAINT store_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: tenant tenant_owner_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.tenant
    ADD CONSTRAINT tenant_owner_user_id_fkey FOREIGN KEY (owner_user_id) REFERENCES public.app_user(id);


--
-- Name: website_page website_page_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.website_page
    ADD CONSTRAINT website_page_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: website_page website_page_website_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.website_page
    ADD CONSTRAINT website_page_website_fk FOREIGN KEY (website_id, tenant_id) REFERENCES public.website(id, tenant_id);


--
-- Name: website_publish website_publish_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.website_publish
    ADD CONSTRAINT website_publish_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: website_publish website_publish_website_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.website_publish
    ADD CONSTRAINT website_publish_website_fk FOREIGN KEY (website_id, tenant_id) REFERENCES public.website(id, tenant_id);


--
-- Name: website_release website_release_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.website_release
    ADD CONSTRAINT website_release_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: website_release website_release_website_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.website_release
    ADD CONSTRAINT website_release_website_fk FOREIGN KEY (website_id, tenant_id) REFERENCES public.website(id, tenant_id);


--
-- Name: website website_store_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.website
    ADD CONSTRAINT website_store_fk FOREIGN KEY (store_id, tenant_id) REFERENCES public.store(id, tenant_id);


--
-- Name: website website_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.website
    ADD CONSTRAINT website_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: website_theme website_theme_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.website_theme
    ADD CONSTRAINT website_theme_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: website_theme website_theme_website_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.website_theme
    ADD CONSTRAINT website_theme_website_fk FOREIGN KEY (website_id, tenant_id) REFERENCES public.website(id, tenant_id);


--
-- Name: website_version website_version_page_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.website_version
    ADD CONSTRAINT website_version_page_fk FOREIGN KEY (page_id, tenant_id) REFERENCES public.website_page(id, tenant_id);


--
-- Name: website_version website_version_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.website_version
    ADD CONSTRAINT website_version_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: website_version website_version_website_fk; Type: FK CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.website_version
    ADD CONSTRAINT website_version_website_fk FOREIGN KEY (website_id, tenant_id) REFERENCES public.website(id, tenant_id);


--
-- Name: alert_outbox; Type: ROW SECURITY; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE public.alert_outbox ENABLE ROW LEVEL SECURITY;

--
-- Name: cart; Type: ROW SECURITY; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE public.cart ENABLE ROW LEVEL SECURITY;

--
-- Name: cart cart_isolation; Type: POLICY; Schema: public; Owner: gcos_test_admin
--

CREATE POLICY cart_isolation ON public.cart USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: cart_item; Type: ROW SECURITY; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE public.cart_item ENABLE ROW LEVEL SECURITY;

--
-- Name: cart_item cart_item_isolation; Type: POLICY; Schema: public; Owner: gcos_test_admin
--

CREATE POLICY cart_item_isolation ON public.cart_item USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: checkout_attempt; Type: ROW SECURITY; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE public.checkout_attempt ENABLE ROW LEVEL SECURITY;

--
-- Name: checkout_attempt checkout_attempt_isolation; Type: POLICY; Schema: public; Owner: gcos_test_admin
--

CREATE POLICY checkout_attempt_isolation ON public.checkout_attempt USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: customer_order; Type: ROW SECURITY; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE public.customer_order ENABLE ROW LEVEL SECURITY;

--
-- Name: customer_order customer_order_isolation; Type: POLICY; Schema: public; Owner: gcos_test_admin
--

CREATE POLICY customer_order_isolation ON public.customer_order USING ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26))) WITH CHECK ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26)));


--
-- Name: delivery_entitlement; Type: ROW SECURITY; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE public.delivery_entitlement ENABLE ROW LEVEL SECURITY;

--
-- Name: delivery_entitlement entitlement_isolation; Type: POLICY; Schema: public; Owner: gcos_test_admin
--

CREATE POLICY entitlement_isolation ON public.delivery_entitlement USING ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26))) WITH CHECK ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26)));


--
-- Name: entitlement_revoke_task; Type: ROW SECURITY; Schema: public; Owner: gcos_refund_owner
--

ALTER TABLE public.entitlement_revoke_task ENABLE ROW LEVEL SECURITY;

--
-- Name: entitlement_revoke_task entitlement_revoke_task_tenant_isolation; Type: POLICY; Schema: public; Owner: gcos_refund_owner
--

CREATE POLICY entitlement_revoke_task_tenant_isolation ON public.entitlement_revoke_task USING (((tenant_id = public.gcos_tenant_id()) OR public.gcos_refund_platform_visible())) WITH CHECK (((tenant_id = public.gcos_tenant_id()) OR public.gcos_refund_platform_visible()));


--
-- Name: event_conflict_record; Type: ROW SECURITY; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE public.event_conflict_record ENABLE ROW LEVEL SECURITY;

--
-- Name: fee_line; Type: ROW SECURITY; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE public.fee_line ENABLE ROW LEVEL SECURITY;

--
-- Name: fee_line fee_line_isolation; Type: POLICY; Schema: public; Owner: gcos_s1_owner
--

CREATE POLICY fee_line_isolation ON public.fee_line USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: file_object; Type: ROW SECURITY; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE public.file_object ENABLE ROW LEVEL SECURITY;

--
-- Name: file_object file_object_isolation; Type: POLICY; Schema: public; Owner: gcos_test_admin
--

CREATE POLICY file_object_isolation ON public.file_object USING ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26))) WITH CHECK ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26)));


--
-- Name: financial_audit_log; Type: ROW SECURITY; Schema: public; Owner: gcos_financial_owner
--

ALTER TABLE public.financial_audit_log ENABLE ROW LEVEL SECURITY;

--
-- Name: financial_audit_log financial_audit_log_tenant_isolation; Type: POLICY; Schema: public; Owner: gcos_financial_owner
--

CREATE POLICY financial_audit_log_tenant_isolation ON public.financial_audit_log USING ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND public.gcos_financial_platform_visible()))) WITH CHECK ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND public.gcos_financial_platform_visible())));


--
-- Name: financial_event; Type: ROW SECURITY; Schema: public; Owner: gcos_financial_owner
--

ALTER TABLE public.financial_event ENABLE ROW LEVEL SECURITY;

--
-- Name: financial_event_state_transition; Type: ROW SECURITY; Schema: public; Owner: gcos_financial_owner
--

ALTER TABLE public.financial_event_state_transition ENABLE ROW LEVEL SECURITY;

--
-- Name: financial_event_state_transition financial_event_state_transition_tenant_isolation; Type: POLICY; Schema: public; Owner: gcos_financial_owner
--

CREATE POLICY financial_event_state_transition_tenant_isolation ON public.financial_event_state_transition USING ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND public.gcos_financial_platform_visible()))) WITH CHECK ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND public.gcos_financial_platform_visible())));


--
-- Name: financial_event financial_event_tenant_isolation; Type: POLICY; Schema: public; Owner: gcos_financial_owner
--

CREATE POLICY financial_event_tenant_isolation ON public.financial_event USING ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND public.gcos_financial_platform_visible()))) WITH CHECK ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND public.gcos_financial_platform_visible())));


--
-- Name: financial_idempotency; Type: ROW SECURITY; Schema: public; Owner: gcos_financial_owner
--

ALTER TABLE public.financial_idempotency ENABLE ROW LEVEL SECURITY;

--
-- Name: financial_idempotency financial_idempotency_tenant_isolation; Type: POLICY; Schema: public; Owner: gcos_financial_owner
--

CREATE POLICY financial_idempotency_tenant_isolation ON public.financial_idempotency USING (((tenant_id = public.gcos_tenant_id()) OR ((tenant_id IS NULL) AND public.gcos_financial_platform_visible()))) WITH CHECK (((tenant_id = public.gcos_tenant_id()) OR ((tenant_id IS NULL) AND public.gcos_financial_platform_visible())));


--
-- Name: financial_observation; Type: ROW SECURITY; Schema: public; Owner: gcos_financial_owner
--

ALTER TABLE public.financial_observation ENABLE ROW LEVEL SECURITY;

--
-- Name: financial_observation financial_observation_tenant_isolation; Type: POLICY; Schema: public; Owner: gcos_financial_owner
--

CREATE POLICY financial_observation_tenant_isolation ON public.financial_observation USING ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND public.gcos_financial_platform_visible()))) WITH CHECK ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND public.gcos_financial_platform_visible())));


--
-- Name: financial_operation; Type: ROW SECURITY; Schema: public; Owner: gcos_financial_owner
--

ALTER TABLE public.financial_operation ENABLE ROW LEVEL SECURITY;

--
-- Name: financial_operation financial_operation_tenant_isolation; Type: POLICY; Schema: public; Owner: gcos_financial_owner
--

CREATE POLICY financial_operation_tenant_isolation ON public.financial_operation USING ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND public.gcos_financial_platform_visible()))) WITH CHECK ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND public.gcos_financial_platform_visible())));


--
-- Name: financial_reversal_state; Type: ROW SECURITY; Schema: public; Owner: gcos_financial_owner
--

ALTER TABLE public.financial_reversal_state ENABLE ROW LEVEL SECURITY;

--
-- Name: financial_reversal_state financial_reversal_state_tenant_isolation; Type: POLICY; Schema: public; Owner: gcos_financial_owner
--

CREATE POLICY financial_reversal_state_tenant_isolation ON public.financial_reversal_state USING ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND public.gcos_financial_platform_visible()))) WITH CHECK ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND public.gcos_financial_platform_visible())));


--
-- Name: journal; Type: ROW SECURITY; Schema: public; Owner: gcos_financial_owner
--

ALTER TABLE public.journal ENABLE ROW LEVEL SECURITY;

--
-- Name: journal_line; Type: ROW SECURITY; Schema: public; Owner: gcos_financial_owner
--

ALTER TABLE public.journal_line ENABLE ROW LEVEL SECURITY;

--
-- Name: journal_line journal_line_tenant_isolation; Type: POLICY; Schema: public; Owner: gcos_financial_owner
--

CREATE POLICY journal_line_tenant_isolation ON public.journal_line USING ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND public.gcos_financial_platform_visible()))) WITH CHECK ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND public.gcos_financial_platform_visible())));


--
-- Name: journal journal_tenant_isolation; Type: POLICY; Schema: public; Owner: gcos_financial_owner
--

CREATE POLICY journal_tenant_isolation ON public.journal USING ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND public.gcos_financial_platform_visible()))) WITH CHECK ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND public.gcos_financial_platform_visible())));


--
-- Name: ledger_recovery_task; Type: ROW SECURITY; Schema: public; Owner: gcos_financial_owner
--

ALTER TABLE public.ledger_recovery_task ENABLE ROW LEVEL SECURITY;

--
-- Name: ledger_recovery_task ledger_recovery_task_tenant_isolation; Type: POLICY; Schema: public; Owner: gcos_financial_owner
--

CREATE POLICY ledger_recovery_task_tenant_isolation ON public.ledger_recovery_task USING ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND public.gcos_financial_platform_visible()))) WITH CHECK ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND public.gcos_financial_platform_visible())));


--
-- Name: membership; Type: ROW SECURITY; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE public.membership ENABLE ROW LEVEL SECURITY;

--
-- Name: membership membership_isolation; Type: POLICY; Schema: public; Owner: gcos_test_admin
--

CREATE POLICY membership_isolation ON public.membership USING (((tenant_id = public.gcos_tenant_id()) OR (user_id = public.gcos_user_id()))) WITH CHECK (((tenant_id = public.gcos_tenant_id()) OR (user_id = public.gcos_user_id())));


--
-- Name: merchant_profile; Type: ROW SECURITY; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE public.merchant_profile ENABLE ROW LEVEL SECURITY;

--
-- Name: operation_attempt; Type: ROW SECURITY; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE public.operation_attempt ENABLE ROW LEVEL SECURITY;

--
-- Name: operation_control; Type: ROW SECURITY; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE public.operation_control ENABLE ROW LEVEL SECURITY;

--
-- Name: order_fulfillment_bridge; Type: ROW SECURITY; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE public.order_fulfillment_bridge ENABLE ROW LEVEL SECURITY;

--
-- Name: order_fulfillment_bridge order_fulfillment_bridge_isolation; Type: POLICY; Schema: public; Owner: gcos_test_admin
--

CREATE POLICY order_fulfillment_bridge_isolation ON public.order_fulfillment_bridge USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: order_item; Type: ROW SECURITY; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE public.order_item ENABLE ROW LEVEL SECURITY;

--
-- Name: order_item order_item_isolation; Type: POLICY; Schema: public; Owner: gcos_test_admin
--

CREATE POLICY order_item_isolation ON public.order_item USING ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26))) WITH CHECK ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26)));


--
-- Name: alert_outbox pay_ei_alert_outbox_isolation; Type: POLICY; Schema: public; Owner: gcos_s1_owner
--

CREATE POLICY pay_ei_alert_outbox_isolation ON public.alert_outbox USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: event_conflict_record pay_ei_event_conflict_isolation; Type: POLICY; Schema: public; Owner: gcos_s1_owner
--

CREATE POLICY pay_ei_event_conflict_isolation ON public.event_conflict_record USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: operation_attempt pay_ei_operation_attempt_isolation; Type: POLICY; Schema: public; Owner: gcos_s1_owner
--

CREATE POLICY pay_ei_operation_attempt_isolation ON public.operation_attempt USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: operation_control pay_ei_operation_control_isolation; Type: POLICY; Schema: public; Owner: gcos_s1_owner
--

CREATE POLICY pay_ei_operation_control_isolation ON public.operation_control USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: payment_operation pay_ei_payment_operation_isolation; Type: POLICY; Schema: public; Owner: gcos_s1_owner
--

CREATE POLICY pay_ei_payment_operation_isolation ON public.payment_operation USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: payment_state pay_ei_payment_state_isolation; Type: POLICY; Schema: public; Owner: gcos_s1_owner
--

CREATE POLICY pay_ei_payment_state_isolation ON public.payment_state USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: provider_event_inbox pay_ei_provider_event_inbox_isolation; Type: POLICY; Schema: public; Owner: gcos_s1_owner
--

CREATE POLICY pay_ei_provider_event_inbox_isolation ON public.provider_event_inbox USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: recovery_audit pay_ei_recovery_audit_isolation; Type: POLICY; Schema: public; Owner: gcos_s1_owner
--

CREATE POLICY pay_ei_recovery_audit_isolation ON public.recovery_audit USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: payment_state_transition_audit pay_ei_transition_audit_isolation; Type: POLICY; Schema: public; Owner: gcos_s1_owner
--

CREATE POLICY pay_ei_transition_audit_isolation ON public.payment_state_transition_audit USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: worker_task pay_ei_worker_task_isolation; Type: POLICY; Schema: public; Owner: gcos_s1_owner
--

CREATE POLICY pay_ei_worker_task_isolation ON public.worker_task USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: payment_operation; Type: ROW SECURITY; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE public.payment_operation ENABLE ROW LEVEL SECURITY;

--
-- Name: payment_state; Type: ROW SECURITY; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE public.payment_state ENABLE ROW LEVEL SECURITY;

--
-- Name: payment_state_transition_audit; Type: ROW SECURITY; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE public.payment_state_transition_audit ENABLE ROW LEVEL SECURITY;

--
-- Name: product; Type: ROW SECURITY; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE public.product ENABLE ROW LEVEL SECURITY;

--
-- Name: product product_isolation; Type: POLICY; Schema: public; Owner: gcos_test_admin
--

CREATE POLICY product_isolation ON public.product USING ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26))) WITH CHECK ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26)));


--
-- Name: merchant_profile profile_isolation; Type: POLICY; Schema: public; Owner: gcos_test_admin
--

CREATE POLICY profile_isolation ON public.merchant_profile USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: provider_event_inbox; Type: ROW SECURITY; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE public.provider_event_inbox ENABLE ROW LEVEL SECURITY;

--
-- Name: quote; Type: ROW SECURITY; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE public.quote ENABLE ROW LEVEL SECURITY;

--
-- Name: quote quote_isolation; Type: POLICY; Schema: public; Owner: gcos_s1_owner
--

CREATE POLICY quote_isolation ON public.quote USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: quote_line; Type: ROW SECURITY; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE public.quote_line ENABLE ROW LEVEL SECURITY;

--
-- Name: quote_line quote_line_isolation; Type: POLICY; Schema: public; Owner: gcos_test_admin
--

CREATE POLICY quote_line_isolation ON public.quote_line USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: quote_order_binding; Type: ROW SECURITY; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE public.quote_order_binding ENABLE ROW LEVEL SECURITY;

--
-- Name: quote_order_binding quote_order_binding_isolation; Type: POLICY; Schema: public; Owner: gcos_s1_owner
--

CREATE POLICY quote_order_binding_isolation ON public.quote_order_binding USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: reconciliation_case; Type: ROW SECURITY; Schema: public; Owner: gcos_financial_owner
--

ALTER TABLE public.reconciliation_case ENABLE ROW LEVEL SECURITY;

--
-- Name: reconciliation_case reconciliation_case_tenant_isolation; Type: POLICY; Schema: public; Owner: gcos_financial_owner
--

CREATE POLICY reconciliation_case_tenant_isolation ON public.reconciliation_case USING ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND public.gcos_financial_platform_visible()))) WITH CHECK ((((owner_scope = 'TENANT'::text) AND (tenant_id = public.gcos_tenant_id())) OR ((owner_scope = 'PLATFORM'::text) AND public.gcos_financial_platform_visible())));


--
-- Name: recovery_audit; Type: ROW SECURITY; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE public.recovery_audit ENABLE ROW LEVEL SECURITY;

--
-- Name: refund_allowed_transition; Type: ROW SECURITY; Schema: public; Owner: gcos_refund_owner
--

ALTER TABLE public.refund_allowed_transition ENABLE ROW LEVEL SECURITY;

--
-- Name: refund_allowed_transition refund_allowed_transition_read; Type: POLICY; Schema: public; Owner: gcos_refund_owner
--

CREATE POLICY refund_allowed_transition_read ON public.refund_allowed_transition USING (((public.gcos_tenant_id() IS NOT NULL) OR public.gcos_refund_platform_visible())) WITH CHECK (public.gcos_refund_platform_visible());


--
-- Name: refund_audit_log; Type: ROW SECURITY; Schema: public; Owner: gcos_refund_owner
--

ALTER TABLE public.refund_audit_log ENABLE ROW LEVEL SECURITY;

--
-- Name: refund_audit_log refund_audit_log_tenant_isolation; Type: POLICY; Schema: public; Owner: gcos_refund_owner
--

CREATE POLICY refund_audit_log_tenant_isolation ON public.refund_audit_log USING (((tenant_id = public.gcos_tenant_id()) OR public.gcos_refund_platform_visible())) WITH CHECK (((tenant_id = public.gcos_tenant_id()) OR public.gcos_refund_platform_visible()));


--
-- Name: refund_evidence_identity; Type: ROW SECURITY; Schema: public; Owner: gcos_refund_owner
--

ALTER TABLE public.refund_evidence_identity ENABLE ROW LEVEL SECURITY;

--
-- Name: refund_evidence_identity refund_evidence_identity_tenant_isolation; Type: POLICY; Schema: public; Owner: gcos_refund_owner
--

CREATE POLICY refund_evidence_identity_tenant_isolation ON public.refund_evidence_identity USING (((tenant_id = public.gcos_tenant_id()) OR public.gcos_refund_platform_visible())) WITH CHECK (((tenant_id = public.gcos_tenant_id()) OR public.gcos_refund_platform_visible()));


--
-- Name: refund_request; Type: ROW SECURITY; Schema: public; Owner: gcos_refund_owner
--

ALTER TABLE public.refund_request ENABLE ROW LEVEL SECURITY;

--
-- Name: refund_request refund_request_tenant_isolation; Type: POLICY; Schema: public; Owner: gcos_refund_owner
--

CREATE POLICY refund_request_tenant_isolation ON public.refund_request USING (((tenant_id = public.gcos_tenant_id()) OR public.gcos_refund_platform_visible())) WITH CHECK (((tenant_id = public.gcos_tenant_id()) OR public.gcos_refund_platform_visible()));


--
-- Name: refund_status_transition; Type: ROW SECURITY; Schema: public; Owner: gcos_refund_owner
--

ALTER TABLE public.refund_status_transition ENABLE ROW LEVEL SECURITY;

--
-- Name: refund_status_transition refund_status_transition_tenant_isolation; Type: POLICY; Schema: public; Owner: gcos_refund_owner
--

CREATE POLICY refund_status_transition_tenant_isolation ON public.refund_status_transition USING (((tenant_id = public.gcos_tenant_id()) OR public.gcos_refund_platform_visible())) WITH CHECK (((tenant_id = public.gcos_tenant_id()) OR public.gcos_refund_platform_visible()));


--
-- Name: scan_result; Type: ROW SECURITY; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE public.scan_result ENABLE ROW LEVEL SECURITY;

--
-- Name: scan_result scan_result_isolation; Type: POLICY; Schema: public; Owner: gcos_test_admin
--

CREATE POLICY scan_result_isolation ON public.scan_result USING ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26))) WITH CHECK ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26)));


--
-- Name: store; Type: ROW SECURITY; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE public.store ENABLE ROW LEVEL SECURITY;

--
-- Name: store store_isolation; Type: POLICY; Schema: public; Owner: gcos_test_admin
--

CREATE POLICY store_isolation ON public.store USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: tenant; Type: ROW SECURITY; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE public.tenant ENABLE ROW LEVEL SECURITY;

--
-- Name: tenant tenant_isolation; Type: POLICY; Schema: public; Owner: gcos_test_admin
--

CREATE POLICY tenant_isolation ON public.tenant USING ((id = public.gcos_tenant_id())) WITH CHECK ((id = public.gcos_tenant_id()));


--
-- Name: website; Type: ROW SECURITY; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE public.website ENABLE ROW LEVEL SECURITY;

--
-- Name: website website_isolation; Type: POLICY; Schema: public; Owner: gcos_test_admin
--

CREATE POLICY website_isolation ON public.website USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: website_page; Type: ROW SECURITY; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE public.website_page ENABLE ROW LEVEL SECURITY;

--
-- Name: website_page website_page_isolation; Type: POLICY; Schema: public; Owner: gcos_test_admin
--

CREATE POLICY website_page_isolation ON public.website_page USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: website_publish; Type: ROW SECURITY; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE public.website_publish ENABLE ROW LEVEL SECURITY;

--
-- Name: website_publish website_publish_isolation; Type: POLICY; Schema: public; Owner: gcos_test_admin
--

CREATE POLICY website_publish_isolation ON public.website_publish USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: website_release; Type: ROW SECURITY; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE public.website_release ENABLE ROW LEVEL SECURITY;

--
-- Name: website_release website_release_isolation; Type: POLICY; Schema: public; Owner: gcos_test_admin
--

CREATE POLICY website_release_isolation ON public.website_release USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: website_theme; Type: ROW SECURITY; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE public.website_theme ENABLE ROW LEVEL SECURITY;

--
-- Name: website_theme website_theme_isolation; Type: POLICY; Schema: public; Owner: gcos_test_admin
--

CREATE POLICY website_theme_isolation ON public.website_theme USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: website_version; Type: ROW SECURITY; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE public.website_version ENABLE ROW LEVEL SECURITY;

--
-- Name: website_version website_version_isolation; Type: POLICY; Schema: public; Owner: gcos_test_admin
--

CREATE POLICY website_version_isolation ON public.website_version USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: worker_task; Type: ROW SECURITY; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE public.worker_task ENABLE ROW LEVEL SECURITY;

--
-- Name: SCHEMA public; Type: ACL; Schema: -; Owner: pg_database_owner
--

GRANT USAGE ON SCHEMA public TO gcos_app;
GRANT USAGE ON SCHEMA public TO gcos_s1_owner;
GRANT USAGE ON SCHEMA public TO gcos_platform_definer_rls;
GRANT USAGE ON SCHEMA public TO gcos_platform_definer;
GRANT USAGE ON SCHEMA public TO gcos_ops_definer;
GRANT USAGE ON SCHEMA public TO gcos_public_index_definer;
GRANT USAGE ON SCHEMA public TO gcos_financial_platform_app;
GRANT USAGE ON SCHEMA public TO gcos_refund_platform_app;


--
-- Name: TYPE membership_role; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT ALL ON TYPE public.membership_role TO gcos_app;


--
-- Name: TYPE platform_role_name; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT ALL ON TYPE public.platform_role_name TO gcos_app;


--
-- Name: TYPE tenant_status; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT ALL ON TYPE public.tenant_status TO gcos_app;


--
-- Name: FUNCTION gcos_fee_line_build(p_quote_id character, p_tenant_id character, p_pricing_at timestamp with time zone, p_region_code character, p_pricing_currency character varying, p_fee_line_ids character[]); Type: ACL; Schema: public; Owner: gcos_s1_owner
--

REVOKE ALL ON FUNCTION public.gcos_fee_line_build(p_quote_id character, p_tenant_id character, p_pricing_at timestamp with time zone, p_region_code character, p_pricing_currency character varying, p_fee_line_ids character[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_fee_line_build(p_quote_id character, p_tenant_id character, p_pricing_at timestamp with time zone, p_region_code character, p_pricing_currency character varying, p_fee_line_ids character[]) TO gcos_app;


--
-- Name: FUNCTION gcos_fee_policy_guard(); Type: ACL; Schema: public; Owner: gcos_s1_owner
--

REVOKE ALL ON FUNCTION public.gcos_fee_policy_guard() FROM PUBLIC;


--
-- Name: FUNCTION gcos_fee_policy_require(p_token_hash text, p_permission text); Type: ACL; Schema: public; Owner: gcos_s1_owner
--

REVOKE ALL ON FUNCTION public.gcos_fee_policy_require(p_token_hash text, p_permission text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_fee_policy_require(p_token_hash text, p_permission text) TO gcos_app;


--
-- Name: FUNCTION gcos_financial_assert_owner_scope(p_owner_scope text, p_tenant_id text); Type: ACL; Schema: public; Owner: gcos_financial_owner
--

REVOKE ALL ON FUNCTION public.gcos_financial_assert_owner_scope(p_owner_scope text, p_tenant_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_financial_assert_owner_scope(p_owner_scope text, p_tenant_id text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_financial_assert_owner_scope(p_owner_scope text, p_tenant_id text) TO gcos_financial_platform_app;
GRANT ALL ON FUNCTION public.gcos_financial_assert_owner_scope(p_owner_scope text, p_tenant_id text) TO gcos_test_app;


--
-- Name: FUNCTION gcos_financial_assert_tenant(p_tenant_id text); Type: ACL; Schema: public; Owner: gcos_financial_owner
--

REVOKE ALL ON FUNCTION public.gcos_financial_assert_tenant(p_tenant_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_financial_assert_tenant(p_tenant_id text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_financial_assert_tenant(p_tenant_id text) TO gcos_financial_platform_app;
GRANT ALL ON FUNCTION public.gcos_financial_assert_tenant(p_tenant_id text) TO gcos_test_app;


--
-- Name: FUNCTION gcos_financial_get_event(p_tenant_id text, p_scope text, p_key text); Type: ACL; Schema: public; Owner: gcos_financial_owner
--

REVOKE ALL ON FUNCTION public.gcos_financial_get_event(p_tenant_id text, p_scope text, p_key text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_financial_get_event(p_tenant_id text, p_scope text, p_key text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_financial_get_event(p_tenant_id text, p_scope text, p_key text) TO gcos_financial_platform_app;


--
-- Name: FUNCTION gcos_financial_get_journal(p_tenant_id text, p_scope text, p_key text); Type: ACL; Schema: public; Owner: gcos_financial_owner
--

REVOKE ALL ON FUNCTION public.gcos_financial_get_journal(p_tenant_id text, p_scope text, p_key text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_financial_get_journal(p_tenant_id text, p_scope text, p_key text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_financial_get_journal(p_tenant_id text, p_scope text, p_key text) TO gcos_financial_platform_app;


--
-- Name: FUNCTION gcos_financial_get_reversal_state(p_original_journal_id text, p_currency text, p_fee_type text, p_for_update boolean); Type: ACL; Schema: public; Owner: gcos_financial_owner
--

REVOKE ALL ON FUNCTION public.gcos_financial_get_reversal_state(p_original_journal_id text, p_currency text, p_fee_type text, p_for_update boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_financial_get_reversal_state(p_original_journal_id text, p_currency text, p_fee_type text, p_for_update boolean) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_financial_get_reversal_state(p_original_journal_id text, p_currency text, p_fee_type text, p_for_update boolean) TO gcos_financial_platform_app;


--
-- Name: FUNCTION gcos_financial_idempotency_finalize(p_scope text, p_tenant_id text, p_key text, p_journal_id text, p_outcome text); Type: ACL; Schema: public; Owner: gcos_financial_owner
--

REVOKE ALL ON FUNCTION public.gcos_financial_idempotency_finalize(p_scope text, p_tenant_id text, p_key text, p_journal_id text, p_outcome text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_financial_idempotency_finalize(p_scope text, p_tenant_id text, p_key text, p_journal_id text, p_outcome text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_financial_idempotency_finalize(p_scope text, p_tenant_id text, p_key text, p_journal_id text, p_outcome text) TO gcos_financial_platform_app;


--
-- Name: FUNCTION gcos_financial_idempotency_get(p_scope text, p_tenant_id text, p_key text); Type: ACL; Schema: public; Owner: gcos_financial_owner
--

REVOKE ALL ON FUNCTION public.gcos_financial_idempotency_get(p_scope text, p_tenant_id text, p_key text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_financial_idempotency_get(p_scope text, p_tenant_id text, p_key text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_financial_idempotency_get(p_scope text, p_tenant_id text, p_key text) TO gcos_financial_platform_app;


--
-- Name: FUNCTION gcos_financial_idempotency_insert(p_payload jsonb); Type: ACL; Schema: public; Owner: gcos_financial_owner
--

REVOKE ALL ON FUNCTION public.gcos_financial_idempotency_insert(p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_financial_idempotency_insert(p_payload jsonb) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_financial_idempotency_insert(p_payload jsonb) TO gcos_financial_platform_app;


--
-- Name: FUNCTION gcos_financial_immutable_guard(); Type: ACL; Schema: public; Owner: gcos_financial_owner
--

REVOKE ALL ON FUNCTION public.gcos_financial_immutable_guard() FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_financial_immutable_guard() TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_financial_immutable_guard() TO gcos_financial_platform_app;


--
-- Name: FUNCTION gcos_financial_open_reconciliation(p_payload jsonb); Type: ACL; Schema: public; Owner: gcos_financial_owner
--

REVOKE ALL ON FUNCTION public.gcos_financial_open_reconciliation(p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_financial_open_reconciliation(p_payload jsonb) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_financial_open_reconciliation(p_payload jsonb) TO gcos_financial_platform_app;


--
-- Name: FUNCTION gcos_financial_platform_visible(); Type: ACL; Schema: public; Owner: gcos_financial_owner
--

REVOKE ALL ON FUNCTION public.gcos_financial_platform_visible() FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_financial_platform_visible() TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_financial_platform_visible() TO gcos_financial_platform_app;
GRANT ALL ON FUNCTION public.gcos_financial_platform_visible() TO gcos_test_app;
GRANT ALL ON FUNCTION public.gcos_financial_platform_visible() TO gcos_refund_owner;


--
-- Name: FUNCTION gcos_financial_post_journal(p_payload jsonb); Type: ACL; Schema: public; Owner: gcos_financial_owner
--

REVOKE ALL ON FUNCTION public.gcos_financial_post_journal(p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_financial_post_journal(p_payload jsonb) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_financial_post_journal(p_payload jsonb) TO gcos_financial_platform_app;


--
-- Name: FUNCTION gcos_financial_record_event(p_payload jsonb); Type: ACL; Schema: public; Owner: gcos_financial_owner
--

REVOKE ALL ON FUNCTION public.gcos_financial_record_event(p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_financial_record_event(p_payload jsonb) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_financial_record_event(p_payload jsonb) TO gcos_financial_platform_app;


--
-- Name: FUNCTION gcos_financial_record_observation(p_payload jsonb); Type: ACL; Schema: public; Owner: gcos_financial_owner
--

REVOKE ALL ON FUNCTION public.gcos_financial_record_observation(p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_financial_record_observation(p_payload jsonb) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_financial_record_observation(p_payload jsonb) TO gcos_financial_platform_app;


--
-- Name: FUNCTION gcos_financial_resolve_reversal_accounts(p_payload jsonb); Type: ACL; Schema: public; Owner: gcos_financial_owner
--

REVOKE ALL ON FUNCTION public.gcos_financial_resolve_reversal_accounts(p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_financial_resolve_reversal_accounts(p_payload jsonb) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_financial_resolve_reversal_accounts(p_payload jsonb) TO gcos_financial_platform_app;


--
-- Name: FUNCTION gcos_financial_transition_event(p_payload jsonb); Type: ACL; Schema: public; Owner: gcos_financial_owner
--

REVOKE ALL ON FUNCTION public.gcos_financial_transition_event(p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_financial_transition_event(p_payload jsonb) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_financial_transition_event(p_payload jsonb) TO gcos_financial_platform_app;


--
-- Name: FUNCTION gcos_financial_upsert_reversal_state(p_payload jsonb); Type: ACL; Schema: public; Owner: gcos_financial_owner
--

REVOKE ALL ON FUNCTION public.gcos_financial_upsert_reversal_state(p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_financial_upsert_reversal_state(p_payload jsonb) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_financial_upsert_reversal_state(p_payload jsonb) TO gcos_financial_platform_app;


--
-- Name: FUNCTION gcos_financial_write_audit(p_payload jsonb); Type: ACL; Schema: public; Owner: gcos_financial_owner
--

REVOKE ALL ON FUNCTION public.gcos_financial_write_audit(p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_financial_write_audit(p_payload jsonb) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_financial_write_audit(p_payload jsonb) TO gcos_financial_platform_app;


--
-- Name: FUNCTION gcos_guest_order_trust_anchor_create(p_order_id character, p_order_no text, p_tenant_id character, p_buyer_ref text, p_created_app_user_id character, p_email_digest character, p_email_verified boolean, p_source_channel text, p_quote_id character, p_checkout_attempt_id character); Type: ACL; Schema: public; Owner: gcos_s1_owner
--

REVOKE ALL ON FUNCTION public.gcos_guest_order_trust_anchor_create(p_order_id character, p_order_no text, p_tenant_id character, p_buyer_ref text, p_created_app_user_id character, p_email_digest character, p_email_verified boolean, p_source_channel text, p_quote_id character, p_checkout_attempt_id character) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_guest_order_trust_anchor_create(p_order_id character, p_order_no text, p_tenant_id character, p_buyer_ref text, p_created_app_user_id character, p_email_digest character, p_email_verified boolean, p_source_channel text, p_quote_id character, p_checkout_attempt_id character) TO gcos_app;


--
-- Name: FUNCTION gcos_guest_order_trust_anchor_immutable_guard(); Type: ACL; Schema: public; Owner: gcos_s1_owner
--

REVOKE ALL ON FUNCTION public.gcos_guest_order_trust_anchor_immutable_guard() FROM PUBLIC;


--
-- Name: FUNCTION gcos_guest_order_trust_anchor_lookup(p_buyer_ref text, p_order_no text); Type: ACL; Schema: public; Owner: gcos_s1_owner
--

REVOKE ALL ON FUNCTION public.gcos_guest_order_trust_anchor_lookup(p_buyer_ref text, p_order_no text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_guest_order_trust_anchor_lookup(p_buyer_ref text, p_order_no text) TO gcos_app;


--
-- Name: FUNCTION gcos_guest_order_trust_anchor_revoke(p_buyer_ref text, p_order_no text, p_revocation_reason text); Type: ACL; Schema: public; Owner: gcos_s1_owner
--

REVOKE ALL ON FUNCTION public.gcos_guest_order_trust_anchor_revoke(p_buyer_ref text, p_order_no text, p_revocation_reason text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_guest_order_trust_anchor_revoke(p_buyer_ref text, p_order_no text, p_revocation_reason text) TO gcos_app;


--
-- Name: FUNCTION gcos_migration_assert_allowed_v2(p_migration_id text, p_direction text, p_generation integer, p_file_sha256 text); Type: ACL; Schema: public; Owner: gcos_test_admin
--

REVOKE ALL ON FUNCTION public.gcos_migration_assert_allowed_v2(p_migration_id text, p_direction text, p_generation integer, p_file_sha256 text) FROM PUBLIC;


--
-- Name: FUNCTION gcos_migration_assert_attempt_allowed_v2(p_attempt_id bigint, p_file_sha256 text); Type: ACL; Schema: public; Owner: gcos_test_admin
--

REVOKE ALL ON FUNCTION public.gcos_migration_assert_attempt_allowed_v2(p_attempt_id bigint, p_file_sha256 text) FROM PUBLIC;


--
-- Name: FUNCTION gcos_migration_assert_no_unknown_attempt_v2(); Type: ACL; Schema: public; Owner: gcos_test_admin
--

REVOKE ALL ON FUNCTION public.gcos_migration_assert_no_unknown_attempt_v2() FROM PUBLIC;


--
-- Name: FUNCTION gcos_migration_attempt_abort_v2(p_attempt_id bigint, p_resolved_status text, p_resolution_evidence text, p_evidence_sha256 character); Type: ACL; Schema: public; Owner: gcos_test_admin
--

REVOKE ALL ON FUNCTION public.gcos_migration_attempt_abort_v2(p_attempt_id bigint, p_resolved_status text, p_resolution_evidence text, p_evidence_sha256 character) FROM PUBLIC;


--
-- Name: FUNCTION gcos_migration_attempt_begin_v2(p_migration_id text, p_direction text, p_file_sha256 text, p_evidence_ref text); Type: ACL; Schema: public; Owner: gcos_test_admin
--

REVOKE ALL ON FUNCTION public.gcos_migration_attempt_begin_v2(p_migration_id text, p_direction text, p_file_sha256 text, p_evidence_ref text) FROM PUBLIC;


--
-- Name: FUNCTION gcos_migration_attempt_finish_v2(p_attempt_id bigint, p_outcome text, p_sqlstate text, p_error_message text, p_evidence_ref text); Type: ACL; Schema: public; Owner: gcos_test_admin
--

REVOKE ALL ON FUNCTION public.gcos_migration_attempt_finish_v2(p_attempt_id bigint, p_outcome text, p_sqlstate text, p_error_message text, p_evidence_ref text) FROM PUBLIC;


--
-- Name: FUNCTION gcos_migration_attempt_resolve_v2(p_attempt_id bigint, p_resolved_status text, p_resolution_evidence text, p_evidence_sha256 character); Type: ACL; Schema: public; Owner: gcos_test_admin
--

REVOKE ALL ON FUNCTION public.gcos_migration_attempt_resolve_v2(p_attempt_id bigint, p_resolved_status text, p_resolution_evidence text, p_evidence_sha256 character) FROM PUBLIC;


--
-- Name: FUNCTION gcos_migration_baseline_assert_lifecycle_allowed_v2(p_migration_id text, p_direction text); Type: ACL; Schema: public; Owner: gcos_test_admin
--

REVOKE ALL ON FUNCTION public.gcos_migration_baseline_assert_lifecycle_allowed_v2(p_migration_id text, p_direction text) FROM PUBLIC;


--
-- Name: FUNCTION gcos_migration_baseline_mark_applied_v2(p_migration_id text, p_evidence_ref text, p_evidence_sha256 character); Type: ACL; Schema: public; Owner: gcos_test_admin
--

REVOKE ALL ON FUNCTION public.gcos_migration_baseline_mark_applied_v2(p_migration_id text, p_evidence_ref text, p_evidence_sha256 character) FROM PUBLIC;


--
-- Name: FUNCTION gcos_migration_baseline_restore_v2(p_target_database text, p_evidence_ref text, p_evidence_sha256 character, p_state_json jsonb); Type: ACL; Schema: public; Owner: gcos_test_admin
--

REVOKE ALL ON FUNCTION public.gcos_migration_baseline_restore_v2(p_target_database text, p_evidence_ref text, p_evidence_sha256 character, p_state_json jsonb) FROM PUBLIC;


--
-- Name: FUNCTION gcos_migration_baseline_state_v2(p_migration_id text); Type: ACL; Schema: public; Owner: gcos_test_admin
--

REVOKE ALL ON FUNCTION public.gcos_migration_baseline_state_v2(p_migration_id text) FROM PUBLIC;


--
-- Name: FUNCTION gcos_migration_import_legacy_applied_v2(p_evidence_ref text); Type: ACL; Schema: public; Owner: gcos_test_admin
--

REVOKE ALL ON FUNCTION public.gcos_migration_import_legacy_applied_v2(p_evidence_ref text) FROM PUBLIC;


--
-- Name: FUNCTION gcos_migration_mark_applied_v2(p_attempt_id bigint, p_file_sha256 text, p_evidence_ref text); Type: ACL; Schema: public; Owner: gcos_test_admin
--

REVOKE ALL ON FUNCTION public.gcos_migration_mark_applied_v2(p_attempt_id bigint, p_file_sha256 text, p_evidence_ref text) FROM PUBLIC;


--
-- Name: FUNCTION gcos_migration_registry_extend_0023_pay_ei(); Type: ACL; Schema: public; Owner: gcos_test_admin
--

REVOKE ALL ON FUNCTION public.gcos_migration_registry_extend_0023_pay_ei() FROM PUBLIC;


--
-- Name: FUNCTION gcos_migration_registry_extend_0024_financial_ledger(); Type: ACL; Schema: public; Owner: gcos_test_admin
--

REVOKE ALL ON FUNCTION public.gcos_migration_registry_extend_0024_financial_ledger() FROM PUBLIC;


--
-- Name: FUNCTION gcos_migration_registry_extend_0025_refund_lifecycle(); Type: ACL; Schema: public; Owner: gcos_test_admin
--

REVOKE ALL ON FUNCTION public.gcos_migration_registry_extend_0025_refund_lifecycle() FROM PUBLIC;


--
-- Name: FUNCTION gcos_migration_registry_seed_v2(); Type: ACL; Schema: public; Owner: gcos_test_admin
--

REVOKE ALL ON FUNCTION public.gcos_migration_registry_seed_v2() FROM PUBLIC;


--
-- Name: FUNCTION gcos_migration_target_generation_v2(p_migration_id text); Type: ACL; Schema: public; Owner: gcos_test_admin
--

REVOKE ALL ON FUNCTION public.gcos_migration_target_generation_v2(p_migration_id text) FROM PUBLIC;


--
-- Name: FUNCTION gcos_migration_validate_registry_v2(p_migration_id text, p_direction text, p_file_sha256 text); Type: ACL; Schema: public; Owner: gcos_test_admin
--

REVOKE ALL ON FUNCTION public.gcos_migration_validate_registry_v2(p_migration_id text, p_direction text, p_file_sha256 text) FROM PUBLIC;


--
-- Name: FUNCTION gcos_pay_ei_append_only_guard(); Type: ACL; Schema: public; Owner: gcos_s1_owner
--

REVOKE ALL ON FUNCTION public.gcos_pay_ei_append_only_guard() FROM PUBLIC;


--
-- Name: TABLE alert_outbox; Type: ACL; Schema: public; Owner: gcos_s1_owner
--

GRANT SELECT,INSERT ON TABLE public.alert_outbox TO gcos_app;
GRANT SELECT,UPDATE ON TABLE public.alert_outbox TO gcos_platform_definer_rls;


--
-- Name: FUNCTION gcos_pay_ei_claim_alert(p_alert_id text, p_worker_id text, p_now_ms bigint, p_lease_ms bigint); Type: ACL; Schema: public; Owner: gcos_platform_definer_rls
--

REVOKE ALL ON FUNCTION public.gcos_pay_ei_claim_alert(p_alert_id text, p_worker_id text, p_now_ms bigint, p_lease_ms bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_pay_ei_claim_alert(p_alert_id text, p_worker_id text, p_now_ms bigint, p_lease_ms bigint) TO gcos_app;


--
-- Name: TABLE worker_task; Type: ACL; Schema: public; Owner: gcos_s1_owner
--

GRANT SELECT,INSERT ON TABLE public.worker_task TO gcos_app;
GRANT SELECT,UPDATE ON TABLE public.worker_task TO gcos_platform_definer_rls;


--
-- Name: FUNCTION gcos_pay_ei_claim_task(p_task_id text, p_worker_id text, p_now_ms bigint, p_lease_ms bigint); Type: ACL; Schema: public; Owner: gcos_platform_definer_rls
--

REVOKE ALL ON FUNCTION public.gcos_pay_ei_claim_task(p_task_id text, p_worker_id text, p_now_ms bigint, p_lease_ms bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_pay_ei_claim_task(p_task_id text, p_worker_id text, p_now_ms bigint, p_lease_ms bigint) TO gcos_app;


--
-- Name: FUNCTION gcos_pay_ei_complete_task(p_task_id text, p_worker_id text, p_generation integer); Type: ACL; Schema: public; Owner: gcos_platform_definer_rls
--

REVOKE ALL ON FUNCTION public.gcos_pay_ei_complete_task(p_task_id text, p_worker_id text, p_generation integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_pay_ei_complete_task(p_task_id text, p_worker_id text, p_generation integer) TO gcos_app;


--
-- Name: FUNCTION gcos_pay_ei_fail_task(p_task_id text, p_worker_id text, p_generation integer, p_error text); Type: ACL; Schema: public; Owner: gcos_platform_definer_rls
--

REVOKE ALL ON FUNCTION public.gcos_pay_ei_fail_task(p_task_id text, p_worker_id text, p_generation integer, p_error text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_pay_ei_fail_task(p_task_id text, p_worker_id text, p_generation integer, p_error text) TO gcos_app;


--
-- Name: TABLE payment_operation; Type: ACL; Schema: public; Owner: gcos_s1_owner
--

GRANT SELECT,INSERT ON TABLE public.payment_operation TO gcos_app;
GRANT SELECT,UPDATE ON TABLE public.payment_operation TO gcos_platform_definer_rls;


--
-- Name: COLUMN payment_operation.status; Type: ACL; Schema: public; Owner: gcos_s1_owner
--

GRANT UPDATE(status) ON TABLE public.payment_operation TO gcos_app;


--
-- Name: COLUMN payment_operation.side_effect_status; Type: ACL; Schema: public; Owner: gcos_s1_owner
--

GRANT UPDATE(side_effect_status) ON TABLE public.payment_operation TO gcos_app;


--
-- Name: COLUMN payment_operation.updated_at_ms; Type: ACL; Schema: public; Owner: gcos_s1_owner
--

GRANT UPDATE(updated_at_ms) ON TABLE public.payment_operation TO gcos_app;


--
-- Name: FUNCTION gcos_pay_ei_get_operation(p_operation_id text); Type: ACL; Schema: public; Owner: gcos_platform_definer_rls
--

REVOKE ALL ON FUNCTION public.gcos_pay_ei_get_operation(p_operation_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_pay_ei_get_operation(p_operation_id text) TO gcos_app;


--
-- Name: FUNCTION gcos_pay_ei_list_due_alerts(p_now_ms bigint, p_limit integer); Type: ACL; Schema: public; Owner: gcos_platform_definer_rls
--

REVOKE ALL ON FUNCTION public.gcos_pay_ei_list_due_alerts(p_now_ms bigint, p_limit integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_pay_ei_list_due_alerts(p_now_ms bigint, p_limit integer) TO gcos_app;


--
-- Name: FUNCTION gcos_pay_ei_list_due_tasks(p_now_ms bigint, p_limit integer); Type: ACL; Schema: public; Owner: gcos_platform_definer_rls
--

REVOKE ALL ON FUNCTION public.gcos_pay_ei_list_due_tasks(p_now_ms bigint, p_limit integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_pay_ei_list_due_tasks(p_now_ms bigint, p_limit integer) TO gcos_app;


--
-- Name: FUNCTION gcos_pay_ei_list_unknown_operations(); Type: ACL; Schema: public; Owner: gcos_platform_definer_rls
--

REVOKE ALL ON FUNCTION public.gcos_pay_ei_list_unknown_operations() FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_pay_ei_list_unknown_operations() TO gcos_app;


--
-- Name: FUNCTION gcos_pay_ei_mark_alert_failed(p_alert_id text, p_worker_id text, p_generation integer, p_error text, p_max_attempts integer, p_retry_delay_ms bigint, p_now_ms bigint); Type: ACL; Schema: public; Owner: gcos_platform_definer_rls
--

REVOKE ALL ON FUNCTION public.gcos_pay_ei_mark_alert_failed(p_alert_id text, p_worker_id text, p_generation integer, p_error text, p_max_attempts integer, p_retry_delay_ms bigint, p_now_ms bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_pay_ei_mark_alert_failed(p_alert_id text, p_worker_id text, p_generation integer, p_error text, p_max_attempts integer, p_retry_delay_ms bigint, p_now_ms bigint) TO gcos_app;


--
-- Name: FUNCTION gcos_pay_ei_mark_alert_sent(p_alert_id text, p_worker_id text, p_generation integer); Type: ACL; Schema: public; Owner: gcos_platform_definer_rls
--

REVOKE ALL ON FUNCTION public.gcos_pay_ei_mark_alert_sent(p_alert_id text, p_worker_id text, p_generation integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_pay_ei_mark_alert_sent(p_alert_id text, p_worker_id text, p_generation integer) TO gcos_app;


--
-- Name: FUNCTION gcos_pay_ei_reap_expired_tasks(p_now_ms bigint); Type: ACL; Schema: public; Owner: gcos_platform_definer_rls
--

REVOKE ALL ON FUNCTION public.gcos_pay_ei_reap_expired_tasks(p_now_ms bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_pay_ei_reap_expired_tasks(p_now_ms bigint) TO gcos_app;


--
-- Name: FUNCTION gcos_platform_audit_list(p_token_hash text, p_limit integer); Type: ACL; Schema: public; Owner: gcos_platform_definer
--

REVOKE ALL ON FUNCTION public.gcos_platform_audit_list(p_token_hash text, p_limit integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_platform_audit_list(p_token_hash text, p_limit integer) TO gcos_app;


--
-- Name: FUNCTION gcos_platform_create_session(p_session_id character, p_user_id character, p_token_hash character, p_expires_at timestamp with time zone); Type: ACL; Schema: public; Owner: gcos_platform_definer
--

REVOKE ALL ON FUNCTION public.gcos_platform_create_session(p_session_id character, p_user_id character, p_token_hash character, p_expires_at timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_platform_create_session(p_session_id character, p_user_id character, p_token_hash character, p_expires_at timestamp with time zone) TO gcos_app;


--
-- Name: FUNCTION gcos_platform_dashboard(p_token_hash text); Type: ACL; Schema: public; Owner: gcos_platform_definer_rls
--

REVOKE ALL ON FUNCTION public.gcos_platform_dashboard(p_token_hash text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_platform_dashboard(p_token_hash text) TO gcos_app;


--
-- Name: FUNCTION gcos_platform_merchant_detail(p_token_hash text, p_tenant_id character); Type: ACL; Schema: public; Owner: gcos_platform_definer_rls
--

REVOKE ALL ON FUNCTION public.gcos_platform_merchant_detail(p_token_hash text, p_tenant_id character) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_platform_merchant_detail(p_token_hash text, p_tenant_id character) TO gcos_app;


--
-- Name: FUNCTION gcos_platform_merchants(p_token_hash text, p_search text); Type: ACL; Schema: public; Owner: gcos_platform_definer_rls
--

REVOKE ALL ON FUNCTION public.gcos_platform_merchants(p_token_hash text, p_search text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_platform_merchants(p_token_hash text, p_search text) TO gcos_app;


--
-- Name: FUNCTION gcos_platform_orders(p_token_hash text, p_status text); Type: ACL; Schema: public; Owner: gcos_platform_definer_rls
--

REVOKE ALL ON FUNCTION public.gcos_platform_orders(p_token_hash text, p_status text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_platform_orders(p_token_hash text, p_status text) TO gcos_app;


--
-- Name: FUNCTION gcos_platform_owner_bootstrap(p_user_id character, p_email text, p_password_hash text, p_name text, p_operation_ref text); Type: ACL; Schema: public; Owner: gcos_ops_definer
--

REVOKE ALL ON FUNCTION public.gcos_platform_owner_bootstrap(p_user_id character, p_email text, p_password_hash text, p_name text, p_operation_ref text) FROM PUBLIC;


--
-- Name: FUNCTION gcos_platform_owner_revoke(p_user_id character, p_reason text, p_operation_ref text); Type: ACL; Schema: public; Owner: gcos_ops_definer
--

REVOKE ALL ON FUNCTION public.gcos_platform_owner_revoke(p_user_id character, p_reason text, p_operation_ref text) FROM PUBLIC;


--
-- Name: FUNCTION gcos_platform_products(p_token_hash text); Type: ACL; Schema: public; Owner: gcos_platform_definer_rls
--

REVOKE ALL ON FUNCTION public.gcos_platform_products(p_token_hash text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_platform_products(p_token_hash text) TO gcos_app;


--
-- Name: FUNCTION gcos_platform_require(p_token_hash text, p_permission text); Type: ACL; Schema: public; Owner: gcos_platform_definer
--

REVOKE ALL ON FUNCTION public.gcos_platform_require(p_token_hash text, p_permission text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_platform_require(p_token_hash text, p_permission text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_platform_require(p_token_hash text, p_permission text) TO gcos_platform_definer_rls;


--
-- Name: FUNCTION gcos_platform_resolve_session(p_token_hash text); Type: ACL; Schema: public; Owner: gcos_platform_definer
--

REVOKE ALL ON FUNCTION public.gcos_platform_resolve_session(p_token_hash text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_platform_resolve_session(p_token_hash text) TO gcos_app;


--
-- Name: FUNCTION gcos_platform_revoke_session(p_token_hash character); Type: ACL; Schema: public; Owner: gcos_platform_definer
--

REVOKE ALL ON FUNCTION public.gcos_platform_revoke_session(p_token_hash character) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_platform_revoke_session(p_token_hash character) TO gcos_app;


--
-- Name: FUNCTION gcos_platform_role_for_user(p_user_id character); Type: ACL; Schema: public; Owner: gcos_platform_definer
--

REVOKE ALL ON FUNCTION public.gcos_platform_role_for_user(p_user_id character) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_platform_role_for_user(p_user_id character) TO gcos_app;


--
-- Name: FUNCTION gcos_platform_role_permissions(p_role public.platform_role_name); Type: ACL; Schema: public; Owner: gcos_test_admin
--

REVOKE ALL ON FUNCTION public.gcos_platform_role_permissions(p_role public.platform_role_name) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_platform_role_permissions(p_role public.platform_role_name) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_platform_role_permissions(p_role public.platform_role_name) TO gcos_platform_definer;


--
-- Name: FUNCTION gcos_platform_set_tenant_status(p_token_hash text, p_tenant_id character, p_new_status text, p_reason text); Type: ACL; Schema: public; Owner: gcos_platform_definer_rls
--

REVOKE ALL ON FUNCTION public.gcos_platform_set_tenant_status(p_token_hash text, p_tenant_id character, p_new_status text, p_reason text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_platform_set_tenant_status(p_token_hash text, p_tenant_id character, p_new_status text, p_reason text) TO gcos_app;


--
-- Name: FUNCTION gcos_platform_stores(p_token_hash text); Type: ACL; Schema: public; Owner: gcos_platform_definer_rls
--

REVOKE ALL ON FUNCTION public.gcos_platform_stores(p_token_hash text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_platform_stores(p_token_hash text) TO gcos_app;


--
-- Name: FUNCTION gcos_quote_access_create(p_token_hash character, p_quote_id character, p_tenant_id character, p_credential_expires_at timestamp with time zone); Type: ACL; Schema: public; Owner: gcos_s1_owner
--

REVOKE ALL ON FUNCTION public.gcos_quote_access_create(p_token_hash character, p_quote_id character, p_tenant_id character, p_credential_expires_at timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_quote_access_create(p_token_hash character, p_quote_id character, p_tenant_id character, p_credential_expires_at timestamp with time zone) TO gcos_app;


--
-- Name: FUNCTION gcos_quote_access_lookup(p_token_hash character, p_quote_id character, p_intent text); Type: ACL; Schema: public; Owner: gcos_s1_owner
--

REVOKE ALL ON FUNCTION public.gcos_quote_access_lookup(p_token_hash character, p_quote_id character, p_intent text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_quote_access_lookup(p_token_hash character, p_quote_id character, p_intent text) TO gcos_app;


--
-- Name: FUNCTION gcos_quote_access_revoke(p_token_hash character, p_quote_id character, p_tenant_id character); Type: ACL; Schema: public; Owner: gcos_s1_owner
--

REVOKE ALL ON FUNCTION public.gcos_quote_access_revoke(p_token_hash character, p_quote_id character, p_tenant_id character) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_quote_access_revoke(p_token_hash character, p_quote_id character, p_tenant_id character) TO gcos_app;


--
-- Name: FUNCTION gcos_quote_cancel(p_quote_id character, p_tenant_id character); Type: ACL; Schema: public; Owner: gcos_s1_owner
--

REVOKE ALL ON FUNCTION public.gcos_quote_cancel(p_quote_id character, p_tenant_id character) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_quote_cancel(p_quote_id character, p_tenant_id character) TO gcos_app;


--
-- Name: FUNCTION gcos_quote_column_guard(); Type: ACL; Schema: public; Owner: gcos_s1_owner
--

REVOKE ALL ON FUNCTION public.gcos_quote_column_guard() FROM PUBLIC;


--
-- Name: FUNCTION gcos_quote_consume(p_quote_id character, p_tenant_id character, p_order_id character); Type: ACL; Schema: public; Owner: gcos_s1_owner
--

REVOKE ALL ON FUNCTION public.gcos_quote_consume(p_quote_id character, p_tenant_id character, p_order_id character) FROM PUBLIC;


--
-- Name: FUNCTION gcos_quote_line_immutable(); Type: ACL; Schema: public; Owner: gcos_s1_owner
--

REVOKE ALL ON FUNCTION public.gcos_quote_line_immutable() FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_quote_line_immutable() TO gcos_app;


--
-- Name: FUNCTION gcos_quote_order_bind(p_quote_id character, p_tenant_id character, p_order_id character); Type: ACL; Schema: public; Owner: gcos_s1_owner
--

REVOKE ALL ON FUNCTION public.gcos_quote_order_bind(p_quote_id character, p_tenant_id character, p_order_id character) FROM PUBLIC;


--
-- Name: FUNCTION gcos_quote_order_finalize(p_quote_id character, p_tenant_id character, p_order_id character, p_order_no text, p_buyer_email text, p_amount_minor bigint, p_product_name_snapshot text, p_product_desc_snapshot text, p_token_hash character, p_request_hash character); Type: ACL; Schema: public; Owner: gcos_s1_owner
--

REVOKE ALL ON FUNCTION public.gcos_quote_order_finalize(p_quote_id character, p_tenant_id character, p_order_id character, p_order_no text, p_buyer_email text, p_amount_minor bigint, p_product_name_snapshot text, p_product_desc_snapshot text, p_token_hash character, p_request_hash character) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_quote_order_finalize(p_quote_id character, p_tenant_id character, p_order_id character, p_order_no text, p_buyer_email text, p_amount_minor bigint, p_product_name_snapshot text, p_product_desc_snapshot text, p_token_hash character, p_request_hash character) TO gcos_app;


--
-- Name: FUNCTION gcos_refund_append_audit(p_payload jsonb); Type: ACL; Schema: public; Owner: gcos_refund_owner
--

REVOKE ALL ON FUNCTION public.gcos_refund_append_audit(p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_append_audit(p_payload jsonb) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_append_audit(p_payload jsonb) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_assert_tenant(p_tenant_id text); Type: ACL; Schema: public; Owner: gcos_refund_owner
--

REVOKE ALL ON FUNCTION public.gcos_refund_assert_tenant(p_tenant_id text) FROM PUBLIC;


--
-- Name: FUNCTION gcos_refund_assert_ulid(p_id text, p_label text); Type: ACL; Schema: public; Owner: gcos_refund_owner
--

REVOKE ALL ON FUNCTION public.gcos_refund_assert_ulid(p_id text, p_label text) FROM PUBLIC;


--
-- Name: FUNCTION gcos_refund_claim_revoke_task(p_tenant_id text, p_lease_owner text); Type: ACL; Schema: public; Owner: gcos_refund_owner
--

REVOKE ALL ON FUNCTION public.gcos_refund_claim_revoke_task(p_tenant_id text, p_lease_owner text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_claim_revoke_task(p_tenant_id text, p_lease_owner text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_claim_revoke_task(p_tenant_id text, p_lease_owner text) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_ensure_revoke_task(p_payload jsonb); Type: ACL; Schema: public; Owner: gcos_refund_owner
--

REVOKE ALL ON FUNCTION public.gcos_refund_ensure_revoke_task(p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_ensure_revoke_task(p_payload jsonb) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_ensure_revoke_task(p_payload jsonb) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_find_evidence(p_key text); Type: ACL; Schema: public; Owner: gcos_refund_owner
--

REVOKE ALL ON FUNCTION public.gcos_refund_find_evidence(p_key text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_find_evidence(p_key text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_find_evidence(p_key text) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_finish_revoke_task(p_payload jsonb); Type: ACL; Schema: public; Owner: gcos_refund_owner
--

REVOKE ALL ON FUNCTION public.gcos_refund_finish_revoke_task(p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_finish_revoke_task(p_payload jsonb) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_finish_revoke_task(p_payload jsonb) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_get(p_tenant_id text, p_refund_id text); Type: ACL; Schema: public; Owner: gcos_refund_owner
--

REVOKE ALL ON FUNCTION public.gcos_refund_get(p_tenant_id text, p_refund_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_get(p_tenant_id text, p_refund_id text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_get(p_tenant_id text, p_refund_id text) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_get_audits(p_tenant_id text, p_refund_id text); Type: ACL; Schema: public; Owner: gcos_refund_owner
--

REVOKE ALL ON FUNCTION public.gcos_refund_get_audits(p_tenant_id text, p_refund_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_get_audits(p_tenant_id text, p_refund_id text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_get_audits(p_tenant_id text, p_refund_id text) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_get_by_request_idem(p_key text); Type: ACL; Schema: public; Owner: gcos_refund_owner
--

REVOKE ALL ON FUNCTION public.gcos_refund_get_by_request_idem(p_key text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_get_by_request_idem(p_key text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_get_by_request_idem(p_key text) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_get_first_evidence(p_refund_id text, p_provider_ref text); Type: ACL; Schema: public; Owner: gcos_refund_owner
--

REVOKE ALL ON FUNCTION public.gcos_refund_get_first_evidence(p_refund_id text, p_provider_ref text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_get_first_evidence(p_refund_id text, p_provider_ref text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_get_first_evidence(p_refund_id text, p_provider_ref text) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_get_revoke_task(p_tenant_id text, p_refund_id text); Type: ACL; Schema: public; Owner: gcos_refund_owner
--

REVOKE ALL ON FUNCTION public.gcos_refund_get_revoke_task(p_tenant_id text, p_refund_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_get_revoke_task(p_tenant_id text, p_refund_id text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_get_revoke_task(p_tenant_id text, p_refund_id text) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_immutable_guard(); Type: ACL; Schema: public; Owner: gcos_refund_owner
--

REVOKE ALL ON FUNCTION public.gcos_refund_immutable_guard() FROM PUBLIC;


--
-- Name: FUNCTION gcos_refund_insert_request(p_payload jsonb); Type: ACL; Schema: public; Owner: gcos_refund_owner
--

REVOKE ALL ON FUNCTION public.gcos_refund_insert_request(p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_insert_request(p_payload jsonb) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_insert_request(p_payload jsonb) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_list_by_buyer(p_tenant_id text, p_buyer_ref text); Type: ACL; Schema: public; Owner: gcos_refund_owner
--

REVOKE ALL ON FUNCTION public.gcos_refund_list_by_buyer(p_tenant_id text, p_buyer_ref text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_list_by_buyer(p_tenant_id text, p_buyer_ref text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_list_by_buyer(p_tenant_id text, p_buyer_ref text) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_list_by_tenant(p_tenant_id text); Type: ACL; Schema: public; Owner: gcos_refund_owner
--

REVOKE ALL ON FUNCTION public.gcos_refund_list_by_tenant(p_tenant_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_list_by_tenant(p_tenant_id text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_list_by_tenant(p_tenant_id text) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_list_refunds_by_buyer(p_buyer_ref text); Type: ACL; Schema: public; Owner: gcos_refund_owner
--

REVOKE ALL ON FUNCTION public.gcos_refund_list_refunds_by_buyer(p_buyer_ref text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_list_refunds_by_buyer(p_buyer_ref text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_list_refunds_by_buyer(p_buyer_ref text) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_load_order_context(p_tenant_id text, p_order_id text); Type: ACL; Schema: public; Owner: gcos_refund_owner
--

REVOKE ALL ON FUNCTION public.gcos_refund_load_order_context(p_tenant_id text, p_order_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_load_order_context(p_tenant_id text, p_order_id text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_load_order_context(p_tenant_id text, p_order_id text) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_occupancy(p_tenant_id text, p_order_item_id text); Type: ACL; Schema: public; Owner: gcos_refund_owner
--

REVOKE ALL ON FUNCTION public.gcos_refund_occupancy(p_tenant_id text, p_order_item_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_occupancy(p_tenant_id text, p_order_item_id text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_occupancy(p_tenant_id text, p_order_item_id text) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_platform_get(p_refund_id text); Type: ACL; Schema: public; Owner: gcos_refund_owner
--

REVOKE ALL ON FUNCTION public.gcos_refund_platform_get(p_refund_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_platform_get(p_refund_id text) TO gcos_refund_platform_app;


--
-- Name: FUNCTION gcos_refund_platform_list(p_tenant_id text); Type: ACL; Schema: public; Owner: gcos_refund_owner
--

REVOKE ALL ON FUNCTION public.gcos_refund_platform_list(p_tenant_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_platform_list(p_tenant_id text) TO gcos_refund_platform_app;


--
-- Name: FUNCTION gcos_refund_platform_visible(); Type: ACL; Schema: public; Owner: gcos_refund_owner
--

REVOKE ALL ON FUNCTION public.gcos_refund_platform_visible() FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_platform_visible() TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_platform_visible() TO gcos_test_app;
GRANT ALL ON FUNCTION public.gcos_refund_platform_visible() TO gcos_refund_platform_app;


--
-- Name: FUNCTION gcos_refund_record_evidence(p_payload jsonb); Type: ACL; Schema: public; Owner: gcos_refund_owner
--

REVOKE ALL ON FUNCTION public.gcos_refund_record_evidence(p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_record_evidence(p_payload jsonb) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_record_evidence(p_payload jsonb) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_resolve_order_tenant(p_order_id text); Type: ACL; Schema: public; Owner: gcos_refund_owner
--

REVOKE ALL ON FUNCTION public.gcos_refund_resolve_order_tenant(p_order_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_resolve_order_tenant(p_order_id text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_resolve_order_tenant(p_order_id text) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_resolve_refund_tenant(p_refund_id text); Type: ACL; Schema: public; Owner: gcos_refund_owner
--

REVOKE ALL ON FUNCTION public.gcos_refund_resolve_refund_tenant(p_refund_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_resolve_refund_tenant(p_refund_id text) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_resolve_refund_tenant(p_refund_id text) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_transition(p_payload jsonb); Type: ACL; Schema: public; Owner: gcos_refund_owner
--

REVOKE ALL ON FUNCTION public.gcos_refund_transition(p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_transition(p_payload jsonb) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_transition(p_payload jsonb) TO gcos_test_app;


--
-- Name: FUNCTION gcos_refund_update_metadata(p_payload jsonb); Type: ACL; Schema: public; Owner: gcos_refund_owner
--

REVOKE ALL ON FUNCTION public.gcos_refund_update_metadata(p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_refund_update_metadata(p_payload jsonb) TO gcos_app;
GRANT ALL ON FUNCTION public.gcos_refund_update_metadata(p_payload jsonb) TO gcos_test_app;


--
-- Name: FUNCTION gcos_sync_public_store_index(); Type: ACL; Schema: public; Owner: gcos_public_index_definer
--

REVOKE ALL ON FUNCTION public.gcos_sync_public_store_index() FROM PUBLIC;


--
-- Name: FUNCTION gcos_sync_public_website_index(); Type: ACL; Schema: public; Owner: gcos_public_index_definer
--

REVOKE ALL ON FUNCTION public.gcos_sync_public_website_index() FROM PUBLIC;


--
-- Name: FUNCTION gcos_tenant_id(); Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT ALL ON FUNCTION public.gcos_tenant_id() TO gcos_refund_owner;


--
-- Name: FUNCTION gcos_tenant_is_active(p_tenant_id character); Type: ACL; Schema: public; Owner: gcos_platform_definer_rls
--

REVOKE ALL ON FUNCTION public.gcos_tenant_is_active(p_tenant_id character) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_tenant_is_active(p_tenant_id character) TO gcos_app;


--
-- Name: TABLE app_session; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.app_session TO gcos_app;


--
-- Name: TABLE app_user; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.app_user TO gcos_app;
GRANT SELECT ON TABLE public.app_user TO gcos_platform_definer_rls;
GRANT SELECT ON TABLE public.app_user TO gcos_platform_definer;
GRANT SELECT,INSERT ON TABLE public.app_user TO gcos_ops_definer;
GRANT SELECT ON TABLE public.app_user TO gcos_s1_owner;


--
-- Name: TABLE approved_currency; Type: ACL; Schema: public; Owner: gcos_s1_owner
--

GRANT SELECT ON TABLE public.approved_currency TO gcos_app;


--
-- Name: TABLE buyer_audit_log; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT ON TABLE public.buyer_audit_log TO gcos_app;


--
-- Name: TABLE buyer_claim_rate; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT ON TABLE public.buyer_claim_rate TO gcos_app;


--
-- Name: COLUMN buyer_claim_rate.count; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT UPDATE(count) ON TABLE public.buyer_claim_rate TO gcos_app;


--
-- Name: TABLE buyer_identity_link; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT ON TABLE public.buyer_identity_link TO gcos_app;


--
-- Name: TABLE buyer_session; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT ON TABLE public.buyer_session TO gcos_app;


--
-- Name: COLUMN buyer_session.app_user_id; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT UPDATE(app_user_id) ON TABLE public.buyer_session TO gcos_app;


--
-- Name: COLUMN buyer_session.email; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT UPDATE(email) ON TABLE public.buyer_session TO gcos_app;


--
-- Name: COLUMN buyer_session.email_verified_at; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT UPDATE(email_verified_at) ON TABLE public.buyer_session TO gcos_app;


--
-- Name: COLUMN buyer_session.risk_state; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT UPDATE(risk_state) ON TABLE public.buyer_session TO gcos_app;


--
-- Name: COLUMN buyer_session.last_seen_at; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT UPDATE(last_seen_at) ON TABLE public.buyer_session TO gcos_app;


--
-- Name: COLUMN buyer_session.revoked_at; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT UPDATE(revoked_at) ON TABLE public.buyer_session TO gcos_app;


--
-- Name: COLUMN buyer_session.updated_at; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT UPDATE(updated_at) ON TABLE public.buyer_session TO gcos_app;


--
-- Name: TABLE cart; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.cart TO gcos_app;


--
-- Name: TABLE cart_item; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.cart_item TO gcos_app;


--
-- Name: TABLE checkout_attempt; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.checkout_attempt TO gcos_app;


--
-- Name: TABLE claim_token; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT ON TABLE public.claim_token TO gcos_app;


--
-- Name: COLUMN claim_token.attempt_count; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT UPDATE(attempt_count) ON TABLE public.claim_token TO gcos_app;


--
-- Name: COLUMN claim_token.used_at; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT UPDATE(used_at) ON TABLE public.claim_token TO gcos_app;


--
-- Name: COLUMN claim_token.revoked_at; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT UPDATE(revoked_at) ON TABLE public.claim_token TO gcos_app;


--
-- Name: COLUMN claim_token.updated_at; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT UPDATE(updated_at) ON TABLE public.claim_token TO gcos_app;


--
-- Name: TABLE customer_order; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.customer_order TO gcos_app;
GRANT SELECT ON TABLE public.customer_order TO gcos_platform_definer_rls;
GRANT SELECT,INSERT ON TABLE public.customer_order TO gcos_s1_owner;
GRANT SELECT ON TABLE public.customer_order TO gcos_refund_owner;


--
-- Name: TABLE delivery_entitlement; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.delivery_entitlement TO gcos_app;
GRANT SELECT ON TABLE public.delivery_entitlement TO gcos_platform_definer_rls;
GRANT SELECT ON TABLE public.delivery_entitlement TO gcos_refund_owner;


--
-- Name: COLUMN delivery_entitlement.status; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT UPDATE(status) ON TABLE public.delivery_entitlement TO gcos_refund_owner;


--
-- Name: TABLE entitlement_revoke_task; Type: ACL; Schema: public; Owner: gcos_refund_owner
--

GRANT SELECT ON TABLE public.entitlement_revoke_task TO gcos_refund_platform_app;


--
-- Name: TABLE event_conflict_record; Type: ACL; Schema: public; Owner: gcos_s1_owner
--

GRANT SELECT,INSERT ON TABLE public.event_conflict_record TO gcos_app;


--
-- Name: TABLE fee_line; Type: ACL; Schema: public; Owner: gcos_s1_owner
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fee_line TO gcos_app;


--
-- Name: TABLE file_object; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.file_object TO gcos_app;
GRANT SELECT ON TABLE public.file_object TO gcos_refund_owner;


--
-- Name: TABLE financial_event; Type: ACL; Schema: public; Owner: gcos_financial_owner
--

GRANT SELECT ON TABLE public.financial_event TO gcos_refund_owner;


--
-- Name: TABLE financial_reversal_state; Type: ACL; Schema: public; Owner: gcos_financial_owner
--

GRANT SELECT ON TABLE public.financial_reversal_state TO gcos_refund_owner;


--
-- Name: TABLE guest_order_trust_anchor; Type: ACL; Schema: public; Owner: gcos_s1_owner
--

GRANT SELECT ON TABLE public.guest_order_trust_anchor TO gcos_refund_owner;


--
-- Name: TABLE journal; Type: ACL; Schema: public; Owner: gcos_financial_owner
--

GRANT SELECT ON TABLE public.journal TO gcos_refund_owner;


--
-- Name: TABLE membership; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.membership TO gcos_app;
GRANT SELECT ON TABLE public.membership TO gcos_platform_definer_rls;


--
-- Name: TABLE merchant_profile; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.merchant_profile TO gcos_app;
GRANT SELECT ON TABLE public.merchant_profile TO gcos_platform_definer_rls;


--
-- Name: TABLE operation_attempt; Type: ACL; Schema: public; Owner: gcos_s1_owner
--

GRANT SELECT,INSERT ON TABLE public.operation_attempt TO gcos_app;


--
-- Name: COLUMN operation_attempt.state; Type: ACL; Schema: public; Owner: gcos_s1_owner
--

GRANT UPDATE(state) ON TABLE public.operation_attempt TO gcos_app;


--
-- Name: COLUMN operation_attempt.lease_owner; Type: ACL; Schema: public; Owner: gcos_s1_owner
--

GRANT UPDATE(lease_owner) ON TABLE public.operation_attempt TO gcos_app;


--
-- Name: COLUMN operation_attempt.lease_until_ms; Type: ACL; Schema: public; Owner: gcos_s1_owner
--

GRANT UPDATE(lease_until_ms) ON TABLE public.operation_attempt TO gcos_app;


--
-- Name: COLUMN operation_attempt.updated_at_ms; Type: ACL; Schema: public; Owner: gcos_s1_owner
--

GRANT UPDATE(updated_at_ms) ON TABLE public.operation_attempt TO gcos_app;


--
-- Name: TABLE operation_control; Type: ACL; Schema: public; Owner: gcos_s1_owner
--

GRANT SELECT,INSERT ON TABLE public.operation_control TO gcos_app;


--
-- Name: COLUMN operation_control.expected_generation; Type: ACL; Schema: public; Owner: gcos_s1_owner
--

GRANT UPDATE(expected_generation) ON TABLE public.operation_control TO gcos_app;


--
-- Name: COLUMN operation_control.active_attempt_id; Type: ACL; Schema: public; Owner: gcos_s1_owner
--

GRANT UPDATE(active_attempt_id) ON TABLE public.operation_control TO gcos_app;


--
-- Name: COLUMN operation_control.status; Type: ACL; Schema: public; Owner: gcos_s1_owner
--

GRANT UPDATE(status) ON TABLE public.operation_control TO gcos_app;


--
-- Name: COLUMN operation_control.updated_at_ms; Type: ACL; Schema: public; Owner: gcos_s1_owner
--

GRANT UPDATE(updated_at_ms) ON TABLE public.operation_control TO gcos_app;


--
-- Name: TABLE order_access; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.order_access TO gcos_app;


--
-- Name: TABLE order_fulfillment_bridge; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT ON TABLE public.order_fulfillment_bridge TO gcos_app;
GRANT SELECT ON TABLE public.order_fulfillment_bridge TO gcos_refund_owner;


--
-- Name: COLUMN order_fulfillment_bridge.status; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT UPDATE(status) ON TABLE public.order_fulfillment_bridge TO gcos_app;


--
-- Name: COLUMN order_fulfillment_bridge.updated_at; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT UPDATE(updated_at) ON TABLE public.order_fulfillment_bridge TO gcos_app;


--
-- Name: TABLE order_item; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.order_item TO gcos_app;
GRANT SELECT ON TABLE public.order_item TO gcos_refund_owner;


--
-- Name: TABLE payment_state; Type: ACL; Schema: public; Owner: gcos_s1_owner
--

GRANT SELECT,INSERT ON TABLE public.payment_state TO gcos_app;


--
-- Name: COLUMN payment_state.state; Type: ACL; Schema: public; Owner: gcos_s1_owner
--

GRANT UPDATE(state) ON TABLE public.payment_state TO gcos_app;


--
-- Name: COLUMN payment_state.seen_event_ids; Type: ACL; Schema: public; Owner: gcos_s1_owner
--

GRANT UPDATE(seen_event_ids) ON TABLE public.payment_state TO gcos_app;


--
-- Name: COLUMN payment_state.seen_event_digests; Type: ACL; Schema: public; Owner: gcos_s1_owner
--

GRANT UPDATE(seen_event_digests) ON TABLE public.payment_state TO gcos_app;


--
-- Name: COLUMN payment_state.updated_at_ms; Type: ACL; Schema: public; Owner: gcos_s1_owner
--

GRANT UPDATE(updated_at_ms) ON TABLE public.payment_state TO gcos_app;


--
-- Name: TABLE payment_state_transition_audit; Type: ACL; Schema: public; Owner: gcos_s1_owner
--

GRANT SELECT,INSERT ON TABLE public.payment_state_transition_audit TO gcos_app;


--
-- Name: TABLE platform_audit_log; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT INSERT ON TABLE public.platform_audit_log TO gcos_platform_definer_rls;
GRANT SELECT ON TABLE public.platform_audit_log TO gcos_platform_definer;
GRANT INSERT ON TABLE public.platform_audit_log TO gcos_ops_definer;


--
-- Name: TABLE platform_role; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT ON TABLE public.platform_role TO gcos_platform_definer_rls;
GRANT SELECT ON TABLE public.platform_role TO gcos_platform_definer;
GRANT SELECT,INSERT,UPDATE ON TABLE public.platform_role TO gcos_ops_definer;
GRANT SELECT ON TABLE public.platform_role TO gcos_s1_owner;


--
-- Name: TABLE platform_session; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.platform_session TO gcos_platform_definer;
GRANT UPDATE ON TABLE public.platform_session TO gcos_ops_definer;
GRANT SELECT ON TABLE public.platform_session TO gcos_s1_owner;


--
-- Name: TABLE product; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.product TO gcos_app;
GRANT SELECT ON TABLE public.product TO gcos_platform_definer_rls;
GRANT SELECT ON TABLE public.product TO gcos_s1_owner;
GRANT SELECT ON TABLE public.product TO gcos_refund_owner;


--
-- Name: TABLE provider_event_inbox; Type: ACL; Schema: public; Owner: gcos_s1_owner
--

GRANT SELECT,INSERT ON TABLE public.provider_event_inbox TO gcos_app;


--
-- Name: TABLE public_store_index; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.public_store_index TO gcos_app;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.public_store_index TO gcos_public_index_definer;


--
-- Name: TABLE public_website_index; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT ON TABLE public.public_website_index TO gcos_app;
GRANT SELECT,INSERT,DELETE ON TABLE public.public_website_index TO gcos_public_index_definer;


--
-- Name: TABLE quote; Type: ACL; Schema: public; Owner: gcos_s1_owner
--

GRANT SELECT,INSERT ON TABLE public.quote TO gcos_app;
GRANT SELECT ON TABLE public.quote TO gcos_refund_owner;


--
-- Name: TABLE quote_line; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT ON TABLE public.quote_line TO gcos_app;


--
-- Name: TABLE recovery_audit; Type: ACL; Schema: public; Owner: gcos_s1_owner
--

GRANT SELECT,INSERT ON TABLE public.recovery_audit TO gcos_app;


--
-- Name: TABLE refund_allowed_transition; Type: ACL; Schema: public; Owner: gcos_refund_owner
--

GRANT SELECT ON TABLE public.refund_allowed_transition TO gcos_refund_platform_app;


--
-- Name: TABLE refund_audit_log; Type: ACL; Schema: public; Owner: gcos_refund_owner
--

GRANT SELECT ON TABLE public.refund_audit_log TO gcos_refund_platform_app;


--
-- Name: TABLE refund_evidence_identity; Type: ACL; Schema: public; Owner: gcos_refund_owner
--

GRANT SELECT ON TABLE public.refund_evidence_identity TO gcos_refund_platform_app;


--
-- Name: TABLE refund_request; Type: ACL; Schema: public; Owner: gcos_refund_owner
--

GRANT SELECT ON TABLE public.refund_request TO gcos_refund_platform_app;


--
-- Name: TABLE refund_status_transition; Type: ACL; Schema: public; Owner: gcos_refund_owner
--

GRANT SELECT ON TABLE public.refund_status_transition TO gcos_refund_platform_app;


--
-- Name: TABLE scan_result; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.scan_result TO gcos_app;


--
-- Name: TABLE store; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.store TO gcos_app;
GRANT SELECT ON TABLE public.store TO gcos_platform_definer_rls;
GRANT SELECT ON TABLE public.store TO gcos_refund_owner;


--
-- Name: TABLE tenant; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.tenant TO gcos_app;
GRANT SELECT,UPDATE ON TABLE public.tenant TO gcos_platform_definer_rls;
GRANT SELECT ON TABLE public.tenant TO gcos_refund_owner;


--
-- Name: TABLE website; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.website TO gcos_app;


--
-- Name: COLUMN website.id; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT(id) ON TABLE public.website TO gcos_public_index_definer;


--
-- Name: COLUMN website.tenant_id; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT(tenant_id) ON TABLE public.website TO gcos_public_index_definer;


--
-- Name: COLUMN website.slug; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT(slug) ON TABLE public.website TO gcos_public_index_definer;


--
-- Name: COLUMN website.deleted_at; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT(deleted_at) ON TABLE public.website TO gcos_public_index_definer;


--
-- Name: TABLE website_page; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.website_page TO gcos_app;


--
-- Name: TABLE website_publish; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.website_publish TO gcos_app;


--
-- Name: COLUMN website_publish.website_id; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT(website_id) ON TABLE public.website_publish TO gcos_public_index_definer;


--
-- Name: COLUMN website_publish.current_release_id; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT(current_release_id) ON TABLE public.website_publish TO gcos_public_index_definer;


--
-- Name: COLUMN website_publish.status; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT(status) ON TABLE public.website_publish TO gcos_public_index_definer;


--
-- Name: TABLE website_release; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.website_release TO gcos_app;


--
-- Name: TABLE website_theme; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.website_theme TO gcos_app;


--
-- Name: TABLE website_version; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.website_version TO gcos_app;


--
-- PostgreSQL database dump complete
--

