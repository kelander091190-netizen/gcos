-- GCOS next-security-boundary — 0066 platform database security boundary (Down).
-- Strict reverse of 0066 Up: restores the GUC-based platform RLS predicates
-- (exact 0065 text), the 0061 replay_v3 body, the original identity helper,
-- the pre-0066 grants, removes the ops_audit_entry policies and drops the
-- gcos_platform_app role. Isolated PG16 scratch databases only.

BEGIN;

DO $pre$
BEGIN
  IF to_regclass('public.ops_audit_entry') IS NULL THEN
    RAISE EXCEPTION 'NEXT_0066_DOWN_PRECONDITION_FAILED: ops_audit_entry missing' USING ERRCODE = '55000';
  END IF;
  IF to_regprocedure('public.gcos_ops_outbox_replay_v3(character,text)') IS NULL THEN
    RAISE EXCEPTION 'NEXT_0066_DOWN_PRECONDITION_FAILED: gcos_ops_outbox_replay_v3 missing' USING ERRCODE = '55000';
  END IF;
END
$pre$;

-- ---------------------------------------------------------------------------
-- 1. ops_audit_entry: drop the 0066 policies, restore no-RLS state + comment.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS ops_audit_entry_no_delete ON public.ops_audit_entry;
DROP POLICY IF EXISTS ops_audit_entry_no_update ON public.ops_audit_entry;
DROP POLICY IF EXISTS ops_audit_entry_select_scope ON public.ops_audit_entry;
DROP POLICY IF EXISTS ops_audit_entry_insert_scope ON public.ops_audit_entry;
ALTER TABLE public.ops_audit_entry NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public.ops_audit_entry DISABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.ops_audit_entry IS NULL;

-- ---------------------------------------------------------------------------
-- 2. Restore the DELETE grants tightened in 0066 Up §5c.
-- ---------------------------------------------------------------------------
GRANT DELETE ON TABLE
  public.delivery_entitlement,
  public.identity_case,
  public.identity_entity,
  public.identity_kyb_submission,
  public.identity_person,
  public.identity_person_relationship,
  public.merchant_role_permission,
  public.mfa_enrollment,
  public.scan_result,
  public.website_publish,
  public.website_release,
  public.website_version
TO gcos_app;

-- ---------------------------------------------------------------------------
-- 3. Outbox delivery-attempt write grant back to gcos_app.
-- ---------------------------------------------------------------------------
REVOKE INSERT, UPDATE ON TABLE public.ops_outbox_delivery_attempt FROM gcos_platform_app;
GRANT INSERT, UPDATE ON TABLE public.ops_outbox_delivery_attempt TO gcos_app;

-- ---------------------------------------------------------------------------
-- 4. Revoke the platform-table grants handed to gcos_platform_app (§5a).
--    Same table selection as the Up; every privilege of that role is revoked.
-- ---------------------------------------------------------------------------
DO $tblrevoke$
DECLARE
  r RECORD;
  n INTEGER := 0;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_platform_app') THEN
    FOR r IN
      SELECT c.relname
        FROM pg_class c
        JOIN pg_namespace n2 ON n2.oid = c.relnamespace
       WHERE n2.nspname = 'public'
         AND c.relkind IN ('r', 'p')
         AND (c.relname LIKE 'ops\_%'
              OR c.relname LIKE 'platform\_%'
              OR c.relname LIKE 'media\_%'
              OR c.relname IN ('fee_snapshot','account_lifecycle','account_lifecycle_audit',
                               'mfa_recovery_request','reporting_metric_snapshot',
                               'file_security_event','provider_webhook_audit','order_access'))
       ORDER BY c.relname
    LOOP
      EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM gcos_platform_app', r.relname);
      n := n + 1;
    END LOOP;
  END IF;
  RAISE NOTICE 'NEXT_0066 down: platform table grants revoked on % tables', n;
END
$tblrevoke$;

-- ---------------------------------------------------------------------------
-- 5. EXECUTE grants: revoke from gcos_platform_app, restore to gcos_app
--    (exact pre-0066 holder set; PUBLIC stays revoked as before 0066).
-- ---------------------------------------------------------------------------
DO $fnrevoke$
DECLARE
  fn TEXT;
  sigs TEXT[] := ARRAY[
    'public.gcos_ops_outbox_claim(text,integer,bigint,bigint)',
    'public.gcos_ops_outbox_mark(character,text,text,integer,text)',
    'public.gcos_ops_outbox_claim_v2(text,integer,bigint,bigint)',
    'public.gcos_ops_outbox_claim_v3(text,integer,bigint,bigint)',
    'public.gcos_ops_outbox_renew_v3(character,text,bigint,bigint,bigint)',
    'public.gcos_ops_outbox_complete_v3(character,text,bigint,bigint)',
    'public.gcos_ops_outbox_fail_v3(character,text,bigint,text,bigint,integer,bigint)',
    'public.gcos_ops_outbox_dead_letter_v3(character,text,bigint,text,bigint)',
    'public.gcos_ops_outbox_replay_v3(character,text)',
    'public.gcos_file_scan_claim(text,integer)',
    'public.gcos_platform_report_aggregates(text,timestamp with time zone,timestamp with time zone,text)'
  ];
BEGIN
  FOREACH fn IN ARRAY sigs LOOP
    IF to_regprocedure(fn) IS NULL THEN
      RAISE EXCEPTION 'NEXT_0066_DOWN_FUNCTION_MISSING: %', fn USING ERRCODE = '55000';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_platform_app') THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM gcos_platform_app', fn);
    END IF;
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO gcos_app', fn);
  END LOOP;
END
$fnrevoke$;

-- ---------------------------------------------------------------------------
-- 6. Restore the 0061 bodies of the two functions changed by 0066.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_ops_outbox_replay_v3(
  p_id CHAR(26), p_reason TEXT
)
RETURNS SETOF public.ops_outbox_entry
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
DECLARE v_scope  TEXT := current_setting('app.platform_ops_scope', true);
        v_actor  TEXT := NULLIF(current_setting('app.platform_actor_id', true), '');
        v_role   TEXT := NULLIF(current_setting('app.platform_actor_role', true), '');
        v_req    TEXT := NULLIF(current_setting('app.request_id', true), '');
        v_status TEXT;
        v_audit  TEXT;
BEGIN
  IF v_scope IS DISTINCT FROM '1' OR v_actor IS NULL THEN
    RAISE EXCEPTION 'OPS_OUTBOX_REPLAY_FORBIDDEN' USING ERRCODE = '42501';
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
$fn$;

COMMENT ON FUNCTION public.gcos_ops_outbox_replay_v3(CHAR(26), TEXT) IS
  '0061 platform-only replay: requires app.platform_ops_scope=1 AND non-empty app.platform_actor_id (else 42501); DEAD_LETTER only; writes ops_audit_entry in the same transaction.';

CREATE OR REPLACE FUNCTION public.gcos_identity_platform_review_visible()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = pg_catalog, public
AS $fn$
  SELECT current_setting('app.identity_platform_review', true) = '1'
     AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL
$fn$;

COMMENT ON FUNCTION public.gcos_identity_platform_review_visible() IS
  'Fail-closed platform read gate: both SET LOCAL GUCs must be present in the transaction.';

-- ---------------------------------------------------------------------------
-- 7. Restore the GUC-based platform predicate in every rewritten RLS policy.
--    Reverse mapping (exact 0065 text):
--      mfa_recovery_request / reporting_metric_snapshot:
--        current_user = 'gcos_platform_app'::name
--          -> current_setting('app.platform_context'::text, true) = '1'::text
--      all other tables:
--        (current_user = 'gcos_platform_app'::name)
--          -> (current_setting('app.platform_ops_scope'::text, true) = '1'::text) AND (NULLIF(current_setting('app.platform_actor_id'::text, true), ''::text) IS NOT NULL)
-- ---------------------------------------------------------------------------
DO $policyback$
DECLARE
  r         RECORD;
  q2        TEXT;
  w2        TEXT;
  n         INTEGER := 0;
  n_left    INTEGER := 0;
  re_role   CONSTANT TEXT := 'current_user[[:space:]]*=[[:space:]]*''gcos_platform_app''::name';
  re_role_p CONSTANT TEXT := '\([[:space:]]*current_user[[:space:]]*=[[:space:]]*''gcos_platform_app''::name[[:space:]]*\)';
  inv_ctx   CONSTANT TEXT := 'current_setting(''app.platform_context''::text, true) = ''1''::text';
  inv_ops   CONSTANT TEXT := '(current_setting(''app.platform_ops_scope''::text, true) = ''1''::text) AND (NULLIF(current_setting(''app.platform_actor_id''::text, true), ''''::text) IS NOT NULL)';
BEGIN
  FOR r IN
    SELECT schemaname, tablename, policyname, qual, with_check
      FROM pg_policies
     WHERE schemaname = 'public'
       AND (COALESCE(qual, '') ILIKE '%gcos_platform_app%' OR COALESCE(with_check, '') ILIKE '%gcos_platform_app%')
       AND tablename <> 'ops_audit_entry'
     ORDER BY tablename, policyname
  LOOP
    q2 := r.qual;
    w2 := r.with_check;
    IF r.tablename IN ('mfa_recovery_request', 'reporting_metric_snapshot') THEN
      IF q2 IS NOT NULL THEN q2 := regexp_replace(q2, re_role, inv_ctx, 'gi'); END IF;
      IF w2 IS NOT NULL THEN w2 := regexp_replace(w2, re_role, inv_ctx, 'gi'); END IF;
    ELSE
      IF q2 IS NOT NULL THEN q2 := regexp_replace(q2, re_role_p, inv_ops, 'gi'); END IF;
      IF w2 IS NOT NULL THEN w2 := regexp_replace(w2, re_role_p, inv_ops, 'gi'); END IF;
    END IF;

    IF COALESCE(q2, '') ILIKE '%gcos_platform_app%' OR COALESCE(w2, '') ILIKE '%gcos_platform_app%' THEN
      RAISE EXCEPTION 'NEXT_0066_DOWN_POLICY_UNMATCHED: %.% still references the database role', r.tablename, r.policyname
        USING ERRCODE = '55000';
    END IF;

    IF q2 IS NOT NULL AND w2 IS NOT NULL THEN
      EXECUTE format('ALTER POLICY %I ON %I.%I USING (%s) WITH CHECK (%s)', r.policyname, r.schemaname, r.tablename, q2, w2);
    ELSIF q2 IS NOT NULL THEN
      EXECUTE format('ALTER POLICY %I ON %I.%I USING (%s)', r.policyname, r.schemaname, r.tablename, q2);
    ELSIF w2 IS NOT NULL THEN
      EXECUTE format('ALTER POLICY %I ON %I.%I WITH CHECK (%s)', r.policyname, r.schemaname, r.tablename, w2);
    END IF;
    n := n + 1;
  END LOOP;

  SELECT count(*) INTO n_left FROM pg_policies WHERE schemaname = 'public' AND (COALESCE(qual, '') ILIKE '%gcos_platform_app%' OR COALESCE(with_check, '') ILIKE '%gcos_platform_app%');
  IF n_left <> 0 THEN
    RAISE EXCEPTION 'NEXT_0066_DOWN_POLICY_LEFTOVER: % policies still reference gcos_platform_app', n_left USING ERRCODE = '55000';
  END IF;
  RAISE NOTICE 'NEXT_0066 down: restored GUC predicate on % policies', n;
END
$policyback$;

-- ---------------------------------------------------------------------------
-- 8. Drop the dedicated platform role. All of its privileges have been
--    revoked above; it owns no object.
-- ---------------------------------------------------------------------------
--    NOTE: roles are cluster-wide. In a single-database deployment the DROP
--    below removes the role. In a shared scratch cluster where OTHER databases
--    still hold grants for gcos_platform_app (e.g. a teammate's earlier draft
--    scratch DB) PostgreSQL raises dependent_objects_still_exist; Down then
--    keeps the role object (with zero privileges in THIS database, all revoked
--    above) and reports it as a NOTICE instead of aborting the rollback.
DO $drop$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_platform_app') THEN
    EXECUTE 'REVOKE USAGE ON SCHEMA public FROM gcos_platform_app';
    BEGIN
      EXECUTE 'DROP ROLE gcos_platform_app';
    EXCEPTION WHEN dependent_objects_still_exist THEN
      RAISE NOTICE 'NEXT_0066_DOWN_ROLE_RETAINED: gcos_platform_app still has grants in other databases of this cluster; this database has revoked every privilege it granted.';
    END;
  END IF;
END
$drop$;

COMMIT;
