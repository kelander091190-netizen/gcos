-- GCOS next-security-boundary — 0066 platform database security boundary (Up).
--
-- Context: GCOS-NEXT-SECURITY-BOUNDARY-AND-COMMERCE-FINAL-CLOSURE-001 (D-001 P0).
-- Target architecture (team-lead ruling):
--   * merchant/buyer business connection : role gcos_app (unchanged)
--   * platform operations connection     : NEW login role gcos_platform_app
--   * the two roles are NOT members of each other; neither can SET ROLE to the
--     other; both are NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE.
--   * platform branches of RLS policies are decided by the DATABASE ROLE
--     (current_user = 'gcos_platform_app'::name), NOT by a settable GUC.
--     gcos_app forging app.platform_ops_scope / app.platform_actor_id /
--     app.platform_context can no longer reach platform rows.
--   * platform operations (outbox family, file scan claim, platform report
--     aggregates) are executable by gcos_platform_app only; gcos_app loses
--     EXECUTE.
--   * ops_audit_entry: gcos_app may no longer INSERT/SELECT actor_scope
--     'PLATFORM' rows (RLS); platform audit rows are written by
--     gcos_platform_app; the table is append-only for every non-owner role.
--
-- Password provisioning is NOT in this migration. Operator sets it out-of-band:
--     psql -v ON_ERROR_STOP=1 -v pw="$GCOS_PLATFORM_APP_PASSWORD" \
--          -d "$DB" -c "ALTER ROLE gcos_platform_app PASSWORD :'pw';"
--   interactive alternative: \password gcos_platform_app
--   Isolated PG16 container (local trust auth) needs no password.
--
-- Frozen 0001..0065 are not modified.
-- Idempotent: role creation is guarded by pg_roles; the policy rewrite is a
-- no-op when no GUC predicate remains; functions use CREATE OR REPLACE;
-- grants are idempotent.
-- Down: 0066_phase_platform_security_boundary.down.sql restores the exact
-- pre-0066 state (GUC predicates, original function bodies, original grants,
-- role dropped). Execution: isolated PG16 scratch databases only; NOT
-- registered in the authoritative ledger (Phase B not authorized).

BEGIN;

-- ---------------------------------------------------------------------------
-- 0. Preconditions (raise, never silently continue).
-- ---------------------------------------------------------------------------
DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_app') THEN
    RAISE EXCEPTION 'NEXT_0066_PRECONDITION_FAILED: role gcos_app missing' USING ERRCODE = '55000';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_app' AND (rolsuper OR rolbypassrls)) THEN
    RAISE EXCEPTION 'NEXT_0066_PRECONDITION_FAILED: gcos_app must be NOSUPERUSER NOBYPASSRLS' USING ERRCODE = '55000';
  END IF;
  IF to_regprocedure('public.gcos_ops_outbox_replay_v3(character,text)') IS NULL
     OR to_regprocedure('public.gcos_ops_outbox_claim_v3(text,integer,bigint,bigint)') IS NULL THEN
    RAISE EXCEPTION 'NEXT_0066_PRECONDITION_FAILED: 0061 outbox v3 functions missing' USING ERRCODE = '55000';
  END IF;
  IF to_regprocedure('public.gcos_identity_platform_review_visible()') IS NULL THEN
    RAISE EXCEPTION 'NEXT_0066_PRECONDITION_FAILED: gcos_identity_platform_review_visible() missing' USING ERRCODE = '55000';
  END IF;
  IF to_regclass('public.ops_audit_entry') IS NULL THEN
    RAISE EXCEPTION 'NEXT_0066_PRECONDITION_FAILED: ops_audit_entry missing (0032)' USING ERRCODE = '55000';
  END IF;
END
$pre$;

-- ---------------------------------------------------------------------------
-- 1. New login role gcos_platform_app (no password here).
-- ---------------------------------------------------------------------------
DO $role$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_platform_app') THEN
    CREATE ROLE gcos_platform_app LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
  ELSE
    -- Existing role: harden attributes only; password is never touched here.
    ALTER ROLE gcos_platform_app LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
END
$role$;

-- ---------------------------------------------------------------------------
-- 2. Defensive: the two roles must never be members of each other.
--    (REVOKE of a non-existent membership only emits a WARNING.)
-- ---------------------------------------------------------------------------
REVOKE gcos_platform_app FROM gcos_app;
REVOKE gcos_app FROM gcos_platform_app;

GRANT USAGE ON SCHEMA public TO gcos_platform_app;

-- ---------------------------------------------------------------------------
-- 3. RLS policy rewrite: platform branch GUC -> database role.
--    Text forms stored by PostgreSQL at 0065 (pg_policies.qual / with_check):
--      (A) (current_setting('app.platform_ops_scope'::text, true) = '1'::text) AND (NULLIF(current_setting('app.platform_actor_id'::text, true), ''::text) IS NOT NULL)
--      (B) current_setting('app.platform_context'::text, true) = '1'::text
--    (A) is replaced by  (current_user = 'gcos_platform_app'::name)
--    (B) is replaced by  current_user = 'gcos_platform_app'::name
--    Tenant / buyer branches are left untouched. The actor GUC is no longer an
--    authorization input; it is audit-only for SECURITY DEFINER functions.
--    At 0065 this rewrites 37 policies: 35 with platform_ops_scope + 2 with
--    platform_context (mfa_recovery_request, reporting_metric_snapshot).
-- ---------------------------------------------------------------------------
DO $policy$
DECLARE
  r         RECORD;
  q2        TEXT;
  w2        TEXT;
  n_total   INTEGER := 0;
  n_ops     INTEGER := 0;
  n_ctx     INTEGER := 0;
  n_left    INTEGER := 0;
  p_ops     CONSTANT TEXT := '(current_setting(''app.platform_ops_scope''::text, true) = ''1''::text) AND (NULLIF(current_setting(''app.platform_actor_id''::text, true), ''''::text) IS NOT NULL)';
  p_ctx     CONSTANT TEXT := 'current_setting(''app.platform_context''::text, true) = ''1''::text';
  repl      CONSTANT TEXT := 'current_user = ''gcos_platform_app''::name';
BEGIN
  FOR r IN
    SELECT schemaname, tablename, policyname, qual, with_check
      FROM pg_policies
     WHERE schemaname = 'public'
       AND (COALESCE(qual, '') LIKE '%platform_ops_scope%'
         OR COALESCE(with_check, '') LIKE '%platform_ops_scope%'
         OR COALESCE(qual, '') LIKE '%platform_context%'
         OR COALESCE(with_check, '') LIKE '%platform_context%')
     ORDER BY tablename, policyname
  LOOP
    q2 := r.qual;
    w2 := r.with_check;
    IF COALESCE(q2, '') LIKE '%platform_ops_scope%' OR COALESCE(w2, '') LIKE '%platform_ops_scope%' THEN
      n_ops := n_ops + 1;
      IF q2 IS NOT NULL THEN q2 := replace(q2, p_ops, '(' || repl || ')'); END IF;
      IF w2 IS NOT NULL THEN w2 := replace(w2, p_ops, '(' || repl || ')'); END IF;
    END IF;
    IF COALESCE(q2, '') LIKE '%platform_context%' OR COALESCE(w2, '') LIKE '%platform_context%' THEN
      n_ctx := n_ctx + 1;
      IF q2 IS NOT NULL THEN q2 := replace(q2, p_ctx, repl); END IF;
      IF w2 IS NOT NULL THEN w2 := replace(w2, p_ctx, repl); END IF;
    END IF;

    -- Fail loud if a known form did not match (never leave a GUC predicate).
    IF COALESCE(q2, '') ~ 'platform_ops_scope|platform_actor_id|platform_context'
       OR COALESCE(w2, '') ~ 'platform_ops_scope|platform_actor_id|platform_context' THEN
      RAISE EXCEPTION 'NEXT_0066_POLICY_REWRITE_UNMATCHED: %.% still references a platform GUC after rewrite', r.tablename, r.policyname
        USING ERRCODE = '55000';
    END IF;

    IF q2 IS NOT NULL AND w2 IS NOT NULL THEN
      EXECUTE format('ALTER POLICY %I ON %I.%I USING (%s) WITH CHECK (%s)', r.policyname, r.schemaname, r.tablename, q2, w2);
    ELSIF q2 IS NOT NULL THEN
      EXECUTE format('ALTER POLICY %I ON %I.%I USING (%s)', r.policyname, r.schemaname, r.tablename, q2);
    ELSIF w2 IS NOT NULL THEN
      EXECUTE format('ALTER POLICY %I ON %I.%I WITH CHECK (%s)', r.policyname, r.schemaname, r.tablename, w2);
    ELSE
      RAISE EXCEPTION 'NEXT_0066_POLICY_EMPTY: %.% has neither USING nor WITH CHECK', r.tablename, r.policyname
        USING ERRCODE = '55000';
    END IF;
    n_total := n_total + 1;
  END LOOP;

  SELECT count(*) INTO n_left
    FROM pg_policies
   WHERE schemaname = 'public'
     AND (COALESCE(qual, '') ~ 'platform_ops_scope|platform_actor_id|platform_context'
       OR COALESCE(with_check, '') ~ 'platform_ops_scope|platform_actor_id|platform_context');
  IF n_left <> 0 THEN
    RAISE EXCEPTION 'NEXT_0066_POLICY_LEFTOVER: % policy expression(s) still reference a platform GUC', n_left
      USING ERRCODE = '55000';
  END IF;

  RAISE NOTICE 'NEXT_0066 policy rewrite: total=% (ops_scope=% platform_context=%) leftover=%', n_total, n_ops, n_ctx, n_left;
END
$policy$;

-- ---------------------------------------------------------------------------
-- 4a. Identity platform review visibility helper. It is referenced by the
--     identity_* RLS policies and was a pure GUC predicate
--     (app.identity_platform_review='1' AND actor non-empty) -> forgeable by
--     gcos_app. Now role-based. SECURITY INVOKER (as before) so current_user
--     is the caller of the policy.
--     NOTE: gcos_refund_platform_visible() and gcos_financial_platform_visible()
--     are NOT changed: they already bind to session_user membership in
--     gcos_refund_platform_reader / gcos_financial_platform_reader (gcos_app is
--     not a member), so they are not forgeable by the merchant role.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_identity_platform_review_visible()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = pg_catalog, public
AS $fn$
  SELECT current_user = 'gcos_platform_app'::name
$fn$;

COMMENT ON FUNCTION public.gcos_identity_platform_review_visible() IS
  '0066: identity platform review visibility is the database role gcos_platform_app (was: settable GUC app.identity_platform_review).';

-- ---------------------------------------------------------------------------
-- 4b. Outbox replay v3: authorization by database role instead of GUC.
--     SECURITY DEFINER subtlety: inside a SECURITY DEFINER function
--     current_user is the owner (migadmin), therefore the caller identity is
--     session_user (the login role). gcos_app can neither log in as nor
--     SET ROLE to gcos_platform_app (no membership).
--     actor_id / actor_role / request_id GUCs remain AUDIT-ONLY inputs for
--     the ops_audit_entry row; they are not an authorization input.
--     Signature, return type, owner and search_path are unchanged.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_ops_outbox_replay_v3(
  p_id CHAR(26), p_reason TEXT
)
RETURNS SETOF public.ops_outbox_entry
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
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
$fn$;

COMMENT ON FUNCTION public.gcos_ops_outbox_replay_v3(CHAR(26), TEXT) IS
  '0066 platform-role-only replay: requires session_user = gcos_platform_app (42501 otherwise); DEAD_LETTER only; actor_id GUC is audit-only; writes ops_audit_entry in the same transaction.';

-- ---------------------------------------------------------------------------
-- 4c. EXECUTE convergence: platform operations belong to gcos_platform_app.
--     Revoked from gcos_app -> granted to gcos_platform_app:
--       gcos_ops_outbox_claim(text,integer,bigint,bigint)                       (0031)
--       gcos_ops_outbox_mark(character,text,text,integer,text)                  (0031)
--       gcos_ops_outbox_claim_v2(text,integer,bigint,bigint)                    (0058)
--       gcos_ops_outbox_claim_v3(text,integer,bigint,bigint)                    (0061)
--       gcos_ops_outbox_renew_v3(character,text,bigint,bigint,bigint)           (0061)
--       gcos_ops_outbox_complete_v3(character,text,bigint,bigint)               (0061)
--       gcos_ops_outbox_fail_v3(character,text,bigint,text,bigint,integer,bigint) (0061)
--       gcos_ops_outbox_dead_letter_v3(character,text,bigint,text,bigint)       (0061)
--       gcos_ops_outbox_replay_v3(character,text)                               (0061/0066)
--       gcos_file_scan_claim(text,integer)                                      (0059)
--       gcos_platform_report_aggregates(text,timestamptz,timestamptz,text)      (0007-era)
--     Deliberately NOT revoked from gcos_app:
--       * auth/session helpers used by PlatformGuard on the app pool:
--         gcos_platform_resolve_session, gcos_platform_create_session,
--         gcos_platform_revoke_session, gcos_platform_role_for_user,
--         gcos_platform_require, gcos_platform_role_permissions;
--       * policy-referenced helpers: gcos_tenant_id, gcos_user_id,
--         gcos_identity_platform_review_visible, gcos_refund_platform_visible,
--         gcos_financial_platform_visible (revoking a helper would make every
--         policy that calls it fail with 42501 for gcos_app);
--       * platform console functions that authenticate a platform session token
--         inside the function body (gcos_platform_dashboard/merchants/orders/
--         stores/products/merchant_detail/audit_list/merchant_review_*/
--         set_tenant_status, gcos_refund_platform_get_v2/list_v2,
--         gcos_financial_platform_list_events/journals) — see report.
--     The unsafe 0058 complete_v2/fail_v2/replay were already revoked from
--     gcos_app by 0061 and are NOT granted to gcos_platform_app either.
-- ---------------------------------------------------------------------------
DO $fngrant$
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
      RAISE EXCEPTION 'NEXT_0066_FUNCTION_MISSING: %', fn USING ERRCODE = '55000';
    END IF;
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM gcos_app', fn);
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO gcos_platform_app', fn);
  END LOOP;
END
$fngrant$;

-- ---------------------------------------------------------------------------
-- 5a. Minimum privileges for gcos_platform_app on platform tables.
--     "Platform table" here = every public table whose name starts with
--     ops_ / platform_ / media_, plus the platform-scoped audit / config
--     tables: fee_snapshot, account_lifecycle, account_lifecycle_audit,
--     mfa_recovery_request, reporting_metric_snapshot, file_security_event,
--     provider_webhook_audit, order_access.
--     The platform role receives exactly the SELECT/INSERT/UPDATE bits that
--     gcos_app holds on those tables — never DELETE, never TRUNCATE.
-- ---------------------------------------------------------------------------
DO $tblgrant$
DECLARE
  r RECORD;
  n INTEGER := 0;
BEGIN
  FOR r IN
    SELECT c.relname,
           has_table_privilege('gcos_app', c.oid, 'SELECT') AS s,
           has_table_privilege('gcos_app', c.oid, 'INSERT') AS i,
           has_table_privilege('gcos_app', c.oid, 'UPDATE') AS u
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
    IF r.s THEN EXECUTE format('GRANT SELECT ON TABLE public.%I TO gcos_platform_app', r.relname); END IF;
    IF r.i THEN EXECUTE format('GRANT INSERT ON TABLE public.%I TO gcos_platform_app', r.relname); END IF;
    IF r.u THEN EXECUTE format('GRANT UPDATE ON TABLE public.%I TO gcos_platform_app', r.relname); END IF;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'NEXT_0066 platform tables granted: %', n;
END
$tblgrant$;

-- ---------------------------------------------------------------------------
-- 5b. Outbox delivery-attempt rows are written by the platform worker only.
--     gcos_app keeps SELECT (observability) but loses INSERT/UPDATE.
--     ops_outbox_entry keeps gcos_app INSERT: enqueue happens inside
--     merchant/buyer transactions (producer path) — see report.
-- ---------------------------------------------------------------------------
REVOKE INSERT, UPDATE ON TABLE public.ops_outbox_delivery_attempt FROM gcos_app;
GRANT INSERT, UPDATE ON TABLE public.ops_outbox_delivery_attempt TO gcos_platform_app;

-- ---------------------------------------------------------------------------
-- 5c. DELETE tightening on tables the merchant connection must never delete
--     from (previous audit: gcos_app held DELETE on 31 tables).
--     Only tables with no production DELETE path are revoked. Kept on purpose
--     (business flows delete them): app_session, app_user, cart, cart_item,
--     customer_order, fee_line, file_object, membership,
--     merchant_entity_binding, merchant_profile, mfa_recovery_code,
--     order_item, product, public_store_index, store, tenant, website,
--     website_page, website_theme.
-- ---------------------------------------------------------------------------
REVOKE DELETE ON TABLE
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
FROM gcos_app;

-- ---------------------------------------------------------------------------
-- 6. Platform audit write boundary on ops_audit_entry.
--    Before 0066: no RLS; gcos_app (S/I) could INSERT actor_scope='PLATFORM'.
--    After: ENABLE + FORCE RLS, append-only; PLATFORM rows are readable and
--    writable only by the gcos_platform_app database role. Non-PLATFORM rows
--    (BUYER/MERCHANT/SYSTEM) keep working for gcos_app.
-- ---------------------------------------------------------------------------
ALTER TABLE public.ops_audit_entry ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ops_audit_entry FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ops_audit_entry_insert_scope ON public.ops_audit_entry;
CREATE POLICY ops_audit_entry_insert_scope ON public.ops_audit_entry
  FOR INSERT
  WITH CHECK (actor_scope <> 'PLATFORM' OR current_user = 'gcos_platform_app'::name);

DROP POLICY IF EXISTS ops_audit_entry_select_scope ON public.ops_audit_entry;
CREATE POLICY ops_audit_entry_select_scope ON public.ops_audit_entry
  FOR SELECT
  USING (actor_scope <> 'PLATFORM' OR current_user = 'gcos_platform_app'::name);

DROP POLICY IF EXISTS ops_audit_entry_no_update ON public.ops_audit_entry;
CREATE POLICY ops_audit_entry_no_update ON public.ops_audit_entry
  FOR UPDATE
  USING (false)
  WITH CHECK (false);

DROP POLICY IF EXISTS ops_audit_entry_no_delete ON public.ops_audit_entry;
CREATE POLICY ops_audit_entry_no_delete ON public.ops_audit_entry
  FOR DELETE
  USING (false);

COMMENT ON TABLE public.ops_audit_entry IS
  '0066: append-only; actor_scope=PLATFORM rows are readable/writable only by database role gcos_platform_app. gcos_app may write/read non-PLATFORM rows only.';

COMMIT;
