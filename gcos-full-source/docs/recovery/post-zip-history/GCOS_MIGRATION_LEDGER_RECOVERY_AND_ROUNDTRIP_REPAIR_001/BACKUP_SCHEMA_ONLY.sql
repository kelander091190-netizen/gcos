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
-- Name: EXTENSION pgcrypto; Type: COMMENT; Schema: -; Owner: 
--

COMMENT ON EXTENSION pgcrypto IS 'cryptographic functions';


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
-- Name: gcos_migration_assert_allowed(text, text, text); Type: FUNCTION; Schema: public; Owner: gcos_test_admin
--

CREATE FUNCTION public.gcos_migration_assert_allowed(p_migration_id text, p_direction text, p_file_sha256 text) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_catalog'
    AS $$
DECLARE
  v_file_rel       TEXT;
  v_applied_sha    CHAR(64);
  v_open_attempt   BIGINT;
BEGIN
  v_file_rel := public.gcos_migration_validate_registry(
    p_migration_id, p_direction, p_file_sha256);

  PERFORM public.gcos_migration_assert_no_unknown_attempt(p_migration_id, p_direction);

  SELECT a.file_sha256
    INTO v_applied_sha
    FROM public.gcos_migration_applied a
   WHERE a.migration_id = p_migration_id;

  IF FOUND THEN
    IF v_applied_sha <> p_file_sha256 THEN
      RAISE EXCEPTION 'MIGRATION_SHA_MISMATCH: % already applied with SHA %, cannot treat % as executed',
        p_migration_id, v_applied_sha, p_file_sha256
        USING ERRCODE = '55000';
    END IF;
    RAISE EXCEPTION 'MIGRATION_ALREADY_APPLIED: % is already applied; replay is forbidden',
      p_migration_id
      USING ERRCODE = '55000';
  END IF;

  -- 0009/0010 replay and ordering gate.
  IF p_migration_id = '0009_platform_owner_lifecycle' AND p_direction = 'UP'
     AND EXISTS (
       SELECT 1
         FROM public.gcos_migration_applied a
        WHERE a.migration_id = '0010_platform_owner_audit_identity'
          AND a.direction = 'UP'
     ) THEN
    RAISE EXCEPTION 'MIGRATION_REPLAY_FORBIDDEN_AFTER_0010: 0009 cannot be replayed after 0010'
      USING ERRCODE = '55000';
  END IF;

  IF p_migration_id = '0010_platform_owner_audit_identity' AND p_direction = 'UP'
     AND NOT EXISTS (
       SELECT 1
         FROM public.gcos_migration_applied a
        WHERE a.migration_id = '0009_platform_owner_lifecycle'
          AND a.direction = 'UP'
     ) THEN
    RAISE EXCEPTION 'MIGRATION_PRECONDITION_FAILED: 0010 requires 0009 UP to be applied first'
      USING ERRCODE = '55000';
  END IF;

  SELECT a.attempt_id
    INTO v_open_attempt
    FROM public.gcos_migration_attempt a
   WHERE a.migration_id = p_migration_id
     AND a.direction = p_direction
     AND a.file_sha256 = p_file_sha256
     AND a.attempt_status = 'ATTEMPTING'
   ORDER BY a.attempt_id DESC
   LIMIT 1;

  IF v_open_attempt IS NULL THEN
    RAISE EXCEPTION 'MIGRATION_ATTEMPT_NOT_REGISTERED: %/% has no open external attempt',
      p_migration_id, p_direction
      USING ERRCODE = '55000';
  END IF;
END
$$;


ALTER FUNCTION public.gcos_migration_assert_allowed(p_migration_id text, p_direction text, p_file_sha256 text) OWNER TO gcos_test_admin;

--
-- Name: gcos_migration_assert_no_unknown_attempt(text, text); Type: FUNCTION; Schema: public; Owner: gcos_test_admin
--

CREATE FUNCTION public.gcos_migration_assert_no_unknown_attempt(p_migration_id text, p_direction text) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_catalog'
    AS $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM public.gcos_migration_attempt a
     WHERE a.migration_id = p_migration_id
       AND a.direction = p_direction
       AND a.attempt_status = 'UNKNOWN'
  ) THEN
    RAISE EXCEPTION 'MIGRATION_OUTCOME_UNKNOWN: %/% has an unresolved UNKNOWN attempt',
      p_migration_id, p_direction
      USING ERRCODE = '55000';
  END IF;
END
$$;


ALTER FUNCTION public.gcos_migration_assert_no_unknown_attempt(p_migration_id text, p_direction text) OWNER TO gcos_test_admin;

--
-- Name: gcos_migration_attempt_begin(text, text, text, text); Type: FUNCTION; Schema: public; Owner: gcos_test_admin
--

CREATE FUNCTION public.gcos_migration_attempt_begin(p_migration_id text, p_direction text, p_file_sha256 text, p_evidence_ref text DEFAULT NULL::text) RETURNS bigint
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_catalog'
    AS $$
DECLARE
  v_file_rel      TEXT;
  v_applied_sha   CHAR(64);
  v_attempt_id    BIGINT;
BEGIN
  v_file_rel := public.gcos_migration_validate_registry(
    p_migration_id, p_direction, p_file_sha256);

  PERFORM public.gcos_migration_assert_no_unknown_attempt(p_migration_id, p_direction);

  SELECT a.file_sha256
    INTO v_applied_sha
    FROM public.gcos_migration_applied a
   WHERE a.migration_id = p_migration_id;

  IF FOUND THEN
    IF v_applied_sha <> p_file_sha256 THEN
      RAISE EXCEPTION 'MIGRATION_SHA_MISMATCH: % already applied with SHA %, cannot treat % as executed',
        p_migration_id, v_applied_sha, p_file_sha256
        USING ERRCODE = '55000';
    END IF;
    RAISE EXCEPTION 'MIGRATION_ALREADY_APPLIED: % is already applied; replay is forbidden',
      p_migration_id
      USING ERRCODE = '55000';
  END IF;

  IF p_migration_id = '0009_platform_owner_lifecycle' AND p_direction = 'UP'
     AND EXISTS (
       SELECT 1
         FROM public.gcos_migration_applied a
        WHERE a.migration_id = '0010_platform_owner_audit_identity'
          AND a.direction = 'UP'
     ) THEN
    RAISE EXCEPTION 'MIGRATION_REPLAY_FORBIDDEN_AFTER_0010: 0009 cannot be replayed after 0010'
      USING ERRCODE = '55000';
  END IF;

  IF p_migration_id = '0010_platform_owner_audit_identity' AND p_direction = 'UP'
     AND NOT EXISTS (
       SELECT 1
         FROM public.gcos_migration_applied a
        WHERE a.migration_id = '0009_platform_owner_lifecycle'
          AND a.direction = 'UP'
     ) THEN
    RAISE EXCEPTION 'MIGRATION_PRECONDITION_FAILED: 0010 requires 0009 UP to be applied first'
      USING ERRCODE = '55000';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM public.gcos_migration_attempt a
     WHERE a.migration_id = p_migration_id
       AND a.direction = p_direction
       AND a.attempt_status = 'ATTEMPTING'
  ) THEN
    RAISE EXCEPTION 'MIGRATION_ATTEMPT_ALREADY_OPEN: %/% already has an ATTEMPTING record',
      p_migration_id, p_direction
      USING ERRCODE = '55000';
  END IF;

  INSERT INTO public.gcos_migration_attempt
    (migration_id, direction, file_sha256, attempt_status,
     transaction_result, evidence_ref, operator)
  VALUES
    (p_migration_id, p_direction, p_file_sha256, 'ATTEMPTING',
     'UNKNOWN', p_evidence_ref, session_user)
  RETURNING attempt_id INTO v_attempt_id;

  RETURN v_attempt_id;
END
$$;


ALTER FUNCTION public.gcos_migration_attempt_begin(p_migration_id text, p_direction text, p_file_sha256 text, p_evidence_ref text) OWNER TO gcos_test_admin;

--
-- Name: gcos_migration_attempt_finish(bigint, text, text, text, text); Type: FUNCTION; Schema: public; Owner: gcos_test_admin
--

CREATE FUNCTION public.gcos_migration_attempt_finish(p_attempt_id bigint, p_outcome text, p_sqlstate text DEFAULT NULL::text, p_error_message text DEFAULT NULL::text, p_evidence_ref text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_catalog'
    AS $$
DECLARE
  v_attempt        public.gcos_migration_attempt%ROWTYPE;
  v_new_status     TEXT;
  v_new_txn_result TEXT;
BEGIN
  IF p_outcome NOT IN ('SUCCEEDED','FAILED','UNKNOWN') THEN
    RAISE EXCEPTION 'MIGRATION_OUTCOME_INVALID: outcome must be SUCCEEDED, FAILED or UNKNOWN'
      USING ERRCODE = '55000';
  END IF;

  SELECT * INTO v_attempt
    FROM public.gcos_migration_attempt
   WHERE attempt_id = p_attempt_id
     AND attempt_status IN ('ATTEMPTING','UNKNOWN')
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MIGRATION_ATTEMPT_NOT_OPEN: attempt % is absent or already terminal', p_attempt_id
      USING ERRCODE = '55000';
  END IF;

  IF p_outcome = 'SUCCEEDED' THEN
    IF NOT EXISTS (
      SELECT 1
        FROM public.gcos_migration_applied a
       WHERE a.migration_id = v_attempt.migration_id
         AND a.direction = v_attempt.direction
         AND a.file_sha256 = v_attempt.file_sha256
    ) THEN
      RAISE EXCEPTION 'MIGRATION_OUTCOME_INCONSISTENT: attempt % reports success but no APPLIED row exists',
        p_attempt_id
        USING ERRCODE = '55000';
    END IF;
    v_new_status := 'SUCCEEDED';
    v_new_txn_result := 'COMMITTED';
  ELSIF p_outcome = 'FAILED' THEN
    IF EXISTS (
      SELECT 1
        FROM public.gcos_migration_applied a
       WHERE a.migration_id = v_attempt.migration_id
         AND a.direction = v_attempt.direction
         AND a.file_sha256 = v_attempt.file_sha256
    ) THEN
      RAISE EXCEPTION 'MIGRATION_OUTCOME_INCONSISTENT: attempt % reports failure but an APPLIED row exists',
        p_attempt_id
        USING ERRCODE = '55000';
    END IF;
    v_new_status := 'FAILED';
    v_new_txn_result := 'ROLLED_BACK';
  ELSE
    v_new_status := 'UNKNOWN';
    v_new_txn_result := 'UNKNOWN';
  END IF;

  UPDATE public.gcos_migration_attempt a
     SET attempt_status = v_new_status,
         transaction_result = v_new_txn_result,
         finished_at = CASE WHEN p_outcome = 'UNKNOWN' THEN NULL ELSE now() END,
         sqlstate = p_sqlstate,
         error_message = p_error_message,
         evidence_ref = COALESCE(p_evidence_ref, a.evidence_ref)
   WHERE a.attempt_id = p_attempt_id;
END
$$;


ALTER FUNCTION public.gcos_migration_attempt_finish(p_attempt_id bigint, p_outcome text, p_sqlstate text, p_error_message text, p_evidence_ref text) OWNER TO gcos_test_admin;

--
-- Name: gcos_migration_attempt_resolve(bigint, text, text); Type: FUNCTION; Schema: public; Owner: gcos_test_admin
--

CREATE FUNCTION public.gcos_migration_attempt_resolve(p_attempt_id bigint, p_resolved_status text, p_resolution_evidence text) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_catalog'
    AS $$
DECLARE
  v_attempt        public.gcos_migration_attempt%ROWTYPE;
  v_new_txn_result TEXT;
BEGIN
  IF p_resolved_status NOT IN ('SUCCEEDED','FAILED') THEN
    RAISE EXCEPTION 'MIGRATION_RESOLUTION_INVALID: resolved status must be SUCCEEDED or FAILED'
      USING ERRCODE = '55000';
  END IF;

  IF p_resolution_evidence IS NULL OR length(btrim(p_resolution_evidence)) = 0 THEN
    RAISE EXCEPTION 'MIGRATION_RESOLUTION_EVIDENCE_REQUIRED: founder-authorized evidence reference is mandatory'
      USING ERRCODE = '55000';
  END IF;

  SELECT * INTO v_attempt
    FROM public.gcos_migration_attempt
   WHERE attempt_id = p_attempt_id
     AND attempt_status = 'UNKNOWN'
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MIGRATION_ATTEMPT_NOT_UNKNOWN: attempt % is absent or not UNKNOWN', p_attempt_id
      USING ERRCODE = '55000';
  END IF;

  IF p_resolved_status = 'SUCCEEDED' THEN
    IF NOT EXISTS (
      SELECT 1
        FROM public.gcos_migration_applied a
       WHERE a.migration_id = v_attempt.migration_id
         AND a.direction = v_attempt.direction
         AND a.file_sha256 = v_attempt.file_sha256
    ) THEN
      RAISE EXCEPTION 'MIGRATION_RESOLUTION_INCONSISTENT: no APPLIED row supports SUCCEEDED resolution'
        USING ERRCODE = '55000';
    END IF;
    v_new_txn_result := 'COMMITTED';
  ELSE
    IF EXISTS (
      SELECT 1
        FROM public.gcos_migration_applied a
       WHERE a.migration_id = v_attempt.migration_id
         AND a.direction = v_attempt.direction
         AND a.file_sha256 = v_attempt.file_sha256
    ) THEN
      RAISE EXCEPTION 'MIGRATION_RESOLUTION_INCONSISTENT: APPLIED row exists; cannot resolve as FAILED'
        USING ERRCODE = '55000';
    END IF;
    v_new_txn_result := 'ROLLED_BACK';
  END IF;

  UPDATE public.gcos_migration_attempt a
     SET attempt_status = p_resolved_status,
         transaction_result = v_new_txn_result,
         finished_at = now(),
         resolved_by = session_user,
         resolved_at = now(),
         resolution_evidence_ref = p_resolution_evidence
   WHERE a.attempt_id = p_attempt_id;
END
$$;


ALTER FUNCTION public.gcos_migration_attempt_resolve(p_attempt_id bigint, p_resolved_status text, p_resolution_evidence text) OWNER TO gcos_test_admin;

--
-- Name: gcos_migration_mark_applied(text, text, text, text); Type: FUNCTION; Schema: public; Owner: gcos_test_admin
--

CREATE FUNCTION public.gcos_migration_mark_applied(p_migration_id text, p_direction text, p_file_sha256 text, p_evidence_ref text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_catalog'
    AS $$
DECLARE
  v_file_rel TEXT;
BEGIN
  PERFORM public.gcos_migration_assert_allowed(
    p_migration_id, p_direction, p_file_sha256);

  SELECT r.file_rel
    INTO v_file_rel
    FROM public.gcos_migration_sha_registry r
   WHERE r.migration_key = p_migration_id || ':' || p_direction;

  INSERT INTO public.gcos_migration_applied
    (migration_id, direction, file_rel, file_sha256,
     applied_at, transaction_result, recorded_by, evidence_ref)
  VALUES
    (p_migration_id, p_direction, v_file_rel, p_file_sha256,
     now(), 'COMMITTED', session_user, p_evidence_ref);
END
$$;


ALTER FUNCTION public.gcos_migration_mark_applied(p_migration_id text, p_direction text, p_file_sha256 text, p_evidence_ref text) OWNER TO gcos_test_admin;

--
-- Name: gcos_migration_registry_seed(); Type: FUNCTION; Schema: public; Owner: gcos_test_admin
--

CREATE FUNCTION public.gcos_migration_registry_seed() RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_catalog'
    AS $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT *
      FROM (VALUES
        ('0001_auth_tenant:DOWN', '0001_auth_tenant', 'DOWN', 'infrastructure/db/0001_auth_tenant.down.sql', '66a16bb0e6f2f2aa713ffeff9f6f828c05596222cde77255ca97de871165cab2', 999),
        ('0001_auth_tenant:UP', '0001_auth_tenant', 'UP', 'infrastructure/db/0001_auth_tenant.sql', 'fd4dbfb266618d08f238768fd93e2a5a3085a9daccd44870766d54763ddaa87d', 1),
        ('0002_store:DOWN', '0002_store', 'DOWN', 'infrastructure/db/0002_store.down.sql', 'd5aebc5ad1d657ab66afa85413b37ab39fbab39bdcbcc51c7cfc84f4b3625498', 998),
        ('0002_store:UP', '0002_store', 'UP', 'infrastructure/db/0002_store.sql', '2994cefbdca18b46d3ce67832467650b0477e8c88ec9cb9fa603bb67a30513fa', 2),
        ('0003_file_object:DOWN', '0003_file_object', 'DOWN', 'infrastructure/db/0003_file_object.down.sql', '92789014b13e5c62fb4a7995d6f96cdcaff9a62a47a12b252bc597c913bd483f', 997),
        ('0003_file_object:UP', '0003_file_object', 'UP', 'infrastructure/db/0003_file_object.sql', '23a787ba88f583462a000dcafffd73ba23ee346ffd2258eebecd2e9c2195d3e4', 3),
        ('0004_product:DOWN', '0004_product', 'DOWN', 'infrastructure/db/0004_product.down.sql', '0b109ff7236116ac1c7e409293a7c05d8de15ff301402e4c2cf2013bcd176a2f', 996),
        ('0004_product:UP', '0004_product', 'UP', 'infrastructure/db/0004_product.sql', '2596fa964faf4b0fb5edcd04f336cf8ed51b5c6371d9c956343032578e4f88b9', 4),
        ('0005_file_scan_security:DOWN', '0005_file_scan_security', 'DOWN', 'infrastructure/db/0005_file_scan_security.down.sql', '9263cd42a69347db774dfd248a0c759c31ac34ba317a616c425fb279a635adb9', 995),
        ('0005_file_scan_security:UP', '0005_file_scan_security', 'UP', 'infrastructure/db/0005_file_scan_security.sql', 'b0efde0d4096140202e0b2422e87217f592e142fec4adf91d3f358d481b74a87', 5),
        ('0006_orders_delivery:DOWN', '0006_orders_delivery', 'DOWN', 'infrastructure/db/0006_orders_delivery.down.sql', 'f69d6f4ffed0db7760575ce27e695c4af8db9b9e4bbb8506e997c019fb60e01b', 994),
        ('0006_orders_delivery:UP', '0006_orders_delivery', 'UP', 'infrastructure/db/0006_orders_delivery.sql', '365d2cd457651b010144b277386de813ffd3dc17ea54107fbb98783a7f9b8627', 6),
        ('0007_platform_admin:DOWN', '0007_platform_admin', 'DOWN', 'infrastructure/db/0007_platform_admin.down.sql', 'b429ab36f896f135c767db363fd930ec658878ca451d5ee4d9a0c1d3f0b54a8a', 993),
        ('0007_platform_admin:UP', '0007_platform_admin', 'UP', 'infrastructure/db/0007_platform_admin.sql', '75a1453a8e9aea157db1ce5775fecd5e5f7b7a99e71a03da1bdee36e059b1cb7', 7),
        ('0008_platform_owner_uniqueness:DOWN', '0008_platform_owner_uniqueness', 'DOWN', 'infrastructure/db/0008_platform_owner_uniqueness.down.sql', 'c57fe146fd920981aa76cd8c804cdc99acde5489c49999d5a45122877e32cb35', 992),
        ('0008_platform_owner_uniqueness:UP', '0008_platform_owner_uniqueness', 'UP', 'infrastructure/db/0008_platform_owner_uniqueness.sql', 'd9c9cb2e04bb38c0ad444811486764077257195dbe42929e11b5c1b60abfbd3c', 8),
        ('0009_platform_owner_lifecycle:DOWN', '0009_platform_owner_lifecycle', 'DOWN', 'infrastructure/db/0009_platform_owner_lifecycle.down.sql', 'd42225d93c939fa92b6c3530b04427f00ec664f76037f56dbde36aec37b9eb4e', 991),
        ('0009_platform_owner_lifecycle:UP', '0009_platform_owner_lifecycle', 'UP', 'infrastructure/db/0009_platform_owner_lifecycle.sql', 'e2a6ef128204c5c8f56d00c06e8643d72a1ecee5a746067d8735c1e7158b4bc0', 9),
        ('0010_platform_owner_audit_identity:DOWN', '0010_platform_owner_audit_identity', 'DOWN', 'infrastructure/db/0010_platform_owner_audit_identity.down.sql', '3e52329b74deae842161b1bd3e000266386b270ed772f0e82baa1d7e3e2a60c9', 990),
        ('0010_platform_owner_audit_identity:UP', '0010_platform_owner_audit_identity', 'UP', 'infrastructure/db/0010_platform_owner_audit_identity.sql', 'b6f19c05a0fa9ce7d2dcf0f452ba971945a8499045860fc5d971c617363a4e94', 10),
        ('0011_website_builder:DOWN', '0011_website_builder', 'DOWN', 'infrastructure/db/0011_website_builder.down.sql', '25e944d7cb42fb4b40cee1f57bfee4a115789d628785c3322e8257f49c18ce3c', 989),
        ('0011_website_builder:UP', '0011_website_builder', 'UP', 'infrastructure/db/0011_website_builder.sql', 'fd61bcbdbc18ead55020ab8b138b2903cb347d6b1e4bda97e52d012f3ce0404d', 11),
        ('0012_website_public_index_acl:DOWN', '0012_website_public_index_acl', 'DOWN', 'infrastructure/db/0012_website_public_index_acl.down.sql', 'a099b2d237982a388d60f1ade97c02bfea8f99274332a58873eb1a0c9f702069', 988),
        ('0012_website_public_index_acl:UP', '0012_website_public_index_acl', 'UP', 'infrastructure/db/0012_website_public_index_acl.sql', '4d650c99122e12cf93d68b5980f55e90bf8ded4344a3fb09f7588b9ff29e8e51', 12),
        ('0013_quote_access_write.patch:DOWN', '0013_quote_access_write.patch', 'DOWN', 'infrastructure/db/0013_quote_access_write.patch.down.sql', 'a45f498a5eecee3d628367ad6396421f094b1976550d5204a4727112484c2334', 986),
        ('0013_quote_access_write.patch:UP', '0013_quote_access_write.patch', 'UP', 'infrastructure/db/0013_quote_access_write.patch.sql', '08f2669ee6204d9140942a4bd21c37f898fe8dd089b4ff66d4a0b95c85b8c5e4', 14),
        ('0013_quote_fee:DOWN', '0013_quote_fee', 'DOWN', 'infrastructure/db/0013_quote_fee.down.sql', '0c8c073e11f14b363a2d94b9344bbd015ae08e31d0c75fb9d7727a7e1ef9cdb0', 987),
        ('0013_quote_fee:UP', '0013_quote_fee', 'UP', 'infrastructure/db/0013_quote_fee.sql', 'a7ef1228d135921c3e29a0c80943c4cccb227e9e21471b978cef46f87adcc0bb', 13),
        ('0014a_cart_guard_fix:UP', '0014a_cart_guard_fix', 'UP', 'infrastructure/db/0014a_cart_guard_fix.sql', 'adf51a9315632572a972bc9117f046600fa8ec76905522a17c694d9c597bafed', 15),
        ('0014a_cart_guard_fix:DOWN', '0014a_cart_guard_fix', 'DOWN', 'infrastructure/db/0014a_cart_guard_fix.down.sql', '101d71f3e476ed7561280288ff877b170ed1057c9a7a823a014b9c45e71b8107', 985),
        ('0014_cart:DOWN', '0014_cart', 'DOWN', 'infrastructure/db/0014_cart.down.sql', '16265935cceb37adb82d094e03623a95bd8c01ba8a5ba09f5ff39b518871f6e4', 984),
        ('0014_cart:UP', '0014_cart', 'UP', 'infrastructure/db/0014_cart.sql', '5c8291cb0306d136f3ed08c6e4f344edf120cf3309663e13a487b0b4732bcf97', 16),
        ('0015_security_definer_owner_hardening:DOWN', '0015_security_definer_owner_hardening', 'DOWN', 'infrastructure/db/0015_security_definer_owner_hardening.down.sql', '0f6f07ac9bb429491ce9814ea3ccb5eed23434358c10b54789cba9da18920699', 983),
        ('0015_security_definer_owner_hardening:UP', '0015_security_definer_owner_hardening', 'UP', 'infrastructure/db/0015_security_definer_owner_hardening.sql', '9ee0c37a776ed9eb1c6dc623adb2ac185cc8f131046d89a57a8574e7d1c1e6e7', 17)
      ) AS v(migration_key, migration_id, direction, file_rel, expected_sha256, step_order)
  LOOP
    -- The real guard: r is the seed row; compare against stored registry row.
    IF EXISTS (
      SELECT 1
        FROM public.gcos_migration_sha_registry s
       WHERE s.migration_key = r.migration_key
         AND s.expected_sha256 <> r.expected_sha256
    ) THEN
      RAISE EXCEPTION 'MIGRATION_REGISTRY_SHA_CONFLICT: % already registered with a different SHA-256',
        r.migration_key
        USING ERRCODE = '55000';
    END IF;

    INSERT INTO public.gcos_migration_sha_registry
      (migration_key, migration_id, direction, file_rel, expected_sha256, step_order, enabled)
    VALUES
      (r.migration_key, r.migration_id, r.direction, r.file_rel, r.expected_sha256, r.step_order, TRUE)
    ON CONFLICT (migration_key) DO NOTHING;
  END LOOP;
END
$$;


ALTER FUNCTION public.gcos_migration_registry_seed() OWNER TO gcos_test_admin;

--
-- Name: gcos_migration_validate_registry(text, text, text); Type: FUNCTION; Schema: public; Owner: gcos_test_admin
--

CREATE FUNCTION public.gcos_migration_validate_registry(p_migration_id text, p_direction text, p_file_sha256 text) RETURNS text
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_catalog'
    AS $_$
DECLARE
  v_expected_sha  CHAR(64);
  v_file_rel      TEXT;
BEGIN
  IF p_file_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'MIGRATION_SHA_INVALID: %/% supplied SHA-256 is not lowercase hex(64)',
      p_migration_id, p_direction
      USING ERRCODE = '55000';
  END IF;

  SELECT r.expected_sha256, r.file_rel
    INTO v_expected_sha, v_file_rel
    FROM public.gcos_migration_sha_registry r
   WHERE r.migration_key = p_migration_id || ':' || p_direction
     AND r.enabled;

  IF v_expected_sha IS NULL THEN
    RAISE EXCEPTION 'MIGRATION_NOT_REGISTERED: %/% is not in the enabled SHA registry',
      p_migration_id, p_direction
      USING ERRCODE = '55000';
  END IF;

  IF v_expected_sha <> p_file_sha256 THEN
    RAISE EXCEPTION 'MIGRATION_SHA_MISMATCH: %/% expected %, got %',
      p_migration_id, p_direction, v_expected_sha, p_file_sha256
      USING ERRCODE = '55000';
  END IF;

  RETURN v_file_rel;
END
$_$;


ALTER FUNCTION public.gcos_migration_validate_registry(p_migration_id text, p_direction text, p_file_sha256 text) OWNER TO gcos_test_admin;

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

SET default_tablespace = '';

SET default_table_access_method = heap;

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
-- Name: gcos_migration_applied; Type: TABLE; Schema: public; Owner: gcos_test_admin
--

CREATE TABLE public.gcos_migration_applied (
    migration_id text NOT NULL,
    direction text NOT NULL,
    file_rel text NOT NULL,
    file_sha256 character(64) NOT NULL,
    applied_at timestamp with time zone DEFAULT now() NOT NULL,
    transaction_result text DEFAULT 'COMMITTED'::text NOT NULL,
    recorded_by text DEFAULT SESSION_USER NOT NULL,
    evidence_ref text,
    CONSTRAINT gcos_migration_applied_direction_check CHECK ((direction = ANY (ARRAY['UP'::text, 'DOWN'::text]))),
    CONSTRAINT gcos_migration_applied_file_sha256_check CHECK ((file_sha256 ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT gcos_migration_applied_transaction_result_check CHECK ((transaction_result = 'COMMITTED'::text))
);


ALTER TABLE public.gcos_migration_applied OWNER TO gcos_test_admin;

--
-- Name: gcos_migration_attempt; Type: TABLE; Schema: public; Owner: gcos_test_admin
--

CREATE TABLE public.gcos_migration_attempt (
    attempt_id bigint NOT NULL,
    migration_id text NOT NULL,
    direction text NOT NULL,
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
    CONSTRAINT gcos_migration_attempt_attempt_status_check CHECK ((attempt_status = ANY (ARRAY['ATTEMPTING'::text, 'SUCCEEDED'::text, 'FAILED'::text, 'UNKNOWN'::text]))),
    CONSTRAINT gcos_migration_attempt_direction_check CHECK ((direction = ANY (ARRAY['UP'::text, 'DOWN'::text]))),
    CONSTRAINT gcos_migration_attempt_file_sha256_check CHECK ((file_sha256 ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT gcos_migration_attempt_transaction_result_check CHECK ((transaction_result = ANY (ARRAY['UNKNOWN'::text, 'COMMITTED'::text, 'ROLLED_BACK'::text])))
);


ALTER TABLE public.gcos_migration_attempt OWNER TO gcos_test_admin;

--
-- Name: gcos_migration_attempt_attempt_id_seq; Type: SEQUENCE; Schema: public; Owner: gcos_test_admin
--

CREATE SEQUENCE public.gcos_migration_attempt_attempt_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.gcos_migration_attempt_attempt_id_seq OWNER TO gcos_test_admin;

--
-- Name: gcos_migration_attempt_attempt_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: gcos_test_admin
--

ALTER SEQUENCE public.gcos_migration_attempt_attempt_id_seq OWNED BY public.gcos_migration_attempt.attempt_id;


--
-- Name: gcos_migration_sha_registry; Type: TABLE; Schema: public; Owner: gcos_test_admin
--

CREATE TABLE public.gcos_migration_sha_registry (
    migration_key text NOT NULL,
    migration_id text NOT NULL,
    direction text NOT NULL,
    file_rel text NOT NULL,
    expected_sha256 character(64) NOT NULL,
    step_order integer NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    CONSTRAINT gcos_migration_sha_registry_check CHECK ((migration_key = ((migration_id || ':'::text) || direction))),
    CONSTRAINT gcos_migration_sha_registry_direction_check CHECK ((direction = ANY (ARRAY['UP'::text, 'DOWN'::text]))),
    CONSTRAINT gcos_migration_sha_registry_expected_sha256_check CHECK ((expected_sha256 ~ '^[0-9a-f]{64}$'::text))
);


ALTER TABLE public.gcos_migration_sha_registry OWNER TO gcos_test_admin;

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
-- Name: gcos_migration_attempt attempt_id; Type: DEFAULT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.gcos_migration_attempt ALTER COLUMN attempt_id SET DEFAULT nextval('public.gcos_migration_attempt_attempt_id_seq'::regclass);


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
-- Name: gcos_migration_applied gcos_migration_applied_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.gcos_migration_applied
    ADD CONSTRAINT gcos_migration_applied_pkey PRIMARY KEY (migration_id);


--
-- Name: gcos_migration_attempt gcos_migration_attempt_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.gcos_migration_attempt
    ADD CONSTRAINT gcos_migration_attempt_pkey PRIMARY KEY (attempt_id);


--
-- Name: gcos_migration_sha_registry gcos_migration_sha_registry_direction_step_order_key; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.gcos_migration_sha_registry
    ADD CONSTRAINT gcos_migration_sha_registry_direction_step_order_key UNIQUE (direction, step_order);


--
-- Name: gcos_migration_sha_registry gcos_migration_sha_registry_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE ONLY public.gcos_migration_sha_registry
    ADD CONSTRAINT gcos_migration_sha_registry_pkey PRIMARY KEY (migration_key);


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
-- Name: quote quote_pkey; Type: CONSTRAINT; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE ONLY public.quote
    ADD CONSTRAINT quote_pkey PRIMARY KEY (id);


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
-- Name: app_session_user_idx; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE INDEX app_session_user_idx ON public.app_session USING btree (user_id);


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
-- Name: gcos_migration_attempt_lookup_idx; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE INDEX gcos_migration_attempt_lookup_idx ON public.gcos_migration_attempt USING btree (migration_id, direction, attempt_id DESC);


--
-- Name: order_access_order_idx; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE INDEX order_access_order_idx ON public.order_access USING btree (order_no);


--
-- Name: order_item_tenant_order_idx; Type: INDEX; Schema: public; Owner: gcos_test_admin
--

CREATE INDEX order_item_tenant_order_idx ON public.order_item USING btree (tenant_id, order_id);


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
-- Name: quote trg_quote_column_guard; Type: TRIGGER; Schema: public; Owner: gcos_s1_owner
--

CREATE TRIGGER trg_quote_column_guard BEFORE DELETE OR UPDATE ON public.quote FOR EACH ROW EXECUTE FUNCTION public.gcos_quote_column_guard();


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
-- Name: order_item; Type: ROW SECURITY; Schema: public; Owner: gcos_test_admin
--

ALTER TABLE public.order_item ENABLE ROW LEVEL SECURITY;

--
-- Name: order_item order_item_isolation; Type: POLICY; Schema: public; Owner: gcos_test_admin
--

CREATE POLICY order_item_isolation ON public.order_item USING ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26))) WITH CHECK ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26)));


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
-- Name: quote; Type: ROW SECURITY; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE public.quote ENABLE ROW LEVEL SECURITY;

--
-- Name: quote quote_isolation; Type: POLICY; Schema: public; Owner: gcos_s1_owner
--

CREATE POLICY quote_isolation ON public.quote USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


--
-- Name: quote_order_binding; Type: ROW SECURITY; Schema: public; Owner: gcos_s1_owner
--

ALTER TABLE public.quote_order_binding ENABLE ROW LEVEL SECURITY;

--
-- Name: quote_order_binding quote_order_binding_isolation; Type: POLICY; Schema: public; Owner: gcos_s1_owner
--

CREATE POLICY quote_order_binding_isolation ON public.quote_order_binding USING ((tenant_id = public.gcos_tenant_id())) WITH CHECK ((tenant_id = public.gcos_tenant_id()));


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
-- Name: SCHEMA public; Type: ACL; Schema: -; Owner: pg_database_owner
--

GRANT USAGE ON SCHEMA public TO gcos_app;
GRANT USAGE ON SCHEMA public TO gcos_s1_owner;
GRANT USAGE ON SCHEMA public TO gcos_platform_definer_rls;
GRANT USAGE ON SCHEMA public TO gcos_platform_definer;
GRANT USAGE ON SCHEMA public TO gcos_ops_definer;
GRANT USAGE ON SCHEMA public TO gcos_public_index_definer;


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
-- Name: FUNCTION gcos_migration_assert_allowed(p_migration_id text, p_direction text, p_file_sha256 text); Type: ACL; Schema: public; Owner: gcos_test_admin
--

REVOKE ALL ON FUNCTION public.gcos_migration_assert_allowed(p_migration_id text, p_direction text, p_file_sha256 text) FROM PUBLIC;


--
-- Name: FUNCTION gcos_migration_assert_no_unknown_attempt(p_migration_id text, p_direction text); Type: ACL; Schema: public; Owner: gcos_test_admin
--

REVOKE ALL ON FUNCTION public.gcos_migration_assert_no_unknown_attempt(p_migration_id text, p_direction text) FROM PUBLIC;


--
-- Name: FUNCTION gcos_migration_attempt_begin(p_migration_id text, p_direction text, p_file_sha256 text, p_evidence_ref text); Type: ACL; Schema: public; Owner: gcos_test_admin
--

REVOKE ALL ON FUNCTION public.gcos_migration_attempt_begin(p_migration_id text, p_direction text, p_file_sha256 text, p_evidence_ref text) FROM PUBLIC;


--
-- Name: FUNCTION gcos_migration_attempt_finish(p_attempt_id bigint, p_outcome text, p_sqlstate text, p_error_message text, p_evidence_ref text); Type: ACL; Schema: public; Owner: gcos_test_admin
--

REVOKE ALL ON FUNCTION public.gcos_migration_attempt_finish(p_attempt_id bigint, p_outcome text, p_sqlstate text, p_error_message text, p_evidence_ref text) FROM PUBLIC;


--
-- Name: FUNCTION gcos_migration_attempt_resolve(p_attempt_id bigint, p_resolved_status text, p_resolution_evidence text); Type: ACL; Schema: public; Owner: gcos_test_admin
--

REVOKE ALL ON FUNCTION public.gcos_migration_attempt_resolve(p_attempt_id bigint, p_resolved_status text, p_resolution_evidence text) FROM PUBLIC;


--
-- Name: FUNCTION gcos_migration_mark_applied(p_migration_id text, p_direction text, p_file_sha256 text, p_evidence_ref text); Type: ACL; Schema: public; Owner: gcos_test_admin
--

REVOKE ALL ON FUNCTION public.gcos_migration_mark_applied(p_migration_id text, p_direction text, p_file_sha256 text, p_evidence_ref text) FROM PUBLIC;


--
-- Name: FUNCTION gcos_migration_registry_seed(); Type: ACL; Schema: public; Owner: gcos_test_admin
--

REVOKE ALL ON FUNCTION public.gcos_migration_registry_seed() FROM PUBLIC;


--
-- Name: FUNCTION gcos_migration_validate_registry(p_migration_id text, p_direction text, p_file_sha256 text); Type: ACL; Schema: public; Owner: gcos_test_admin
--

REVOKE ALL ON FUNCTION public.gcos_migration_validate_registry(p_migration_id text, p_direction text, p_file_sha256 text) FROM PUBLIC;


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
-- Name: FUNCTION gcos_quote_order_bind(p_quote_id character, p_tenant_id character, p_order_id character); Type: ACL; Schema: public; Owner: gcos_s1_owner
--

REVOKE ALL ON FUNCTION public.gcos_quote_order_bind(p_quote_id character, p_tenant_id character, p_order_id character) FROM PUBLIC;


--
-- Name: FUNCTION gcos_quote_order_finalize(p_quote_id character, p_tenant_id character, p_order_id character, p_order_no text, p_buyer_email text, p_amount_minor bigint, p_product_name_snapshot text, p_product_desc_snapshot text, p_token_hash character, p_request_hash character); Type: ACL; Schema: public; Owner: gcos_s1_owner
--

REVOKE ALL ON FUNCTION public.gcos_quote_order_finalize(p_quote_id character, p_tenant_id character, p_order_id character, p_order_no text, p_buyer_email text, p_amount_minor bigint, p_product_name_snapshot text, p_product_desc_snapshot text, p_token_hash character, p_request_hash character) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gcos_quote_order_finalize(p_quote_id character, p_tenant_id character, p_order_id character, p_order_no text, p_buyer_email text, p_amount_minor bigint, p_product_name_snapshot text, p_product_desc_snapshot text, p_token_hash character, p_request_hash character) TO gcos_app;


--
-- Name: FUNCTION gcos_sync_public_store_index(); Type: ACL; Schema: public; Owner: gcos_public_index_definer
--

REVOKE ALL ON FUNCTION public.gcos_sync_public_store_index() FROM PUBLIC;


--
-- Name: FUNCTION gcos_sync_public_website_index(); Type: ACL; Schema: public; Owner: gcos_public_index_definer
--

REVOKE ALL ON FUNCTION public.gcos_sync_public_website_index() FROM PUBLIC;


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
-- Name: TABLE cart; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.cart TO gcos_app;


--
-- Name: TABLE cart_item; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.cart_item TO gcos_app;


--
-- Name: TABLE customer_order; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.customer_order TO gcos_app;
GRANT SELECT ON TABLE public.customer_order TO gcos_platform_definer_rls;
GRANT SELECT,INSERT ON TABLE public.customer_order TO gcos_s1_owner;


--
-- Name: TABLE delivery_entitlement; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.delivery_entitlement TO gcos_app;
GRANT SELECT ON TABLE public.delivery_entitlement TO gcos_platform_definer_rls;


--
-- Name: TABLE fee_line; Type: ACL; Schema: public; Owner: gcos_s1_owner
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fee_line TO gcos_app;


--
-- Name: TABLE file_object; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.file_object TO gcos_app;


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
-- Name: TABLE order_access; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.order_access TO gcos_app;


--
-- Name: TABLE order_item; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.order_item TO gcos_app;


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


--
-- Name: TABLE scan_result; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.scan_result TO gcos_app;


--
-- Name: TABLE store; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.store TO gcos_app;
GRANT SELECT ON TABLE public.store TO gcos_platform_definer_rls;


--
-- Name: TABLE tenant; Type: ACL; Schema: public; Owner: gcos_test_admin
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.tenant TO gcos_app;
GRANT SELECT,UPDATE ON TABLE public.tenant TO gcos_platform_definer_rls;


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

