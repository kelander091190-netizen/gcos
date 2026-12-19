\set ON_ERROR_STOP on
-- Phase31 Workstream D2 — isolated PG16 behavioral verification for 0046-0049.
-- Target (asserted below): gcos_full_mig_verify_008 on container gcos-migverify-pg16.
-- ONLY tenant/app_user rows already present in the isolated DB are referenced.
-- No production connection, no money/payment/ledger object, no identity table creation.

BEGIN;

-- ---------------------------------------------------------------------------
-- T-0 identity / target guard
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF current_database()::text <> 'gcos_full_mig_verify_008' THEN
    RAISE EXCEPTION 'D2_TARGET_DB_MISMATCH: %', current_database();
  END IF;
  RAISE NOTICE 'D2-T0 PASS target database identity';
END
$$;

-- Fixture ids (all CHAR(26), padded explicitly).
\set ta 01M9K63GN7VPXYYSYB5R3Q8BBN
\set tb 0000000000000000000000000B
\set au 01M9K63GN70DPCPZV9ZJY13BWC

-- ===========================================================================
-- SECTION 1 — tenant_id + ENABLE/FORCE RLS + gcos_tenant_id() predicate
-- Tables: merchant_invitation (0046), merchant_role/merchant_permission (0047),
--          merchant_operating_config (0049). gcos_app is the grantee.
-- Pattern: insert own-tenant row as gcos_app with correct app.tenant_id,
--          then read with correct GUC (visible), wrong GUC and no GUC (invisible).
-- ===========================================================================

-- Seed own-tenant rows as the application role (WITH CHECK exercises the policy).
SET ROLE gcos_app;
SELECT set_config('app.tenant_id', :'ta', false);

INSERT INTO public.merchant_invitation
  (id, tenant_id, email, role, inviter_id, token_hash, expires_at)
VALUES (rpad('P31DINV000000000000000001',26,'0'), :'ta', 'invitee@example.test',
        'MERCHANT_STAFF', :'au', repeat('a',64), now() + interval '1 day');

INSERT INTO public.merchant_role (id, tenant_id, role_key, display_name)
VALUES (rpad('P31DROLE00000000000000001',26,'0'), :'ta', 'CUSTOM_AUDITOR', 'P31 auditor');

INSERT INTO public.merchant_permission (id, tenant_id, permission_key)
VALUES (rpad('P31DPERM00000000000000001',26,'0'), :'ta', 'p31.test.read');

INSERT INTO public.merchant_operating_config (tenant_id, config, updated_by)
VALUES (:'ta', '{"k":"v"}'::jsonb, :'au');
RESET ROLE;

-- Read-back with correct GUC: all four own-tenant rows must be visible.
SET ROLE gcos_app;
SELECT set_config('app.tenant_id', :'ta', false);
DO $$
DECLARE n_inv INT; n_role INT; n_perm INT; n_cfg INT;
BEGIN
  SELECT count(*) INTO n_inv FROM public.merchant_invitation;
  SELECT count(*) INTO n_role FROM public.merchant_role WHERE role_key='CUSTOM_AUDITOR';
  SELECT count(*) INTO n_perm FROM public.merchant_permission WHERE permission_key='p31.test.read';
  SELECT count(*) INTO n_cfg FROM public.merchant_operating_config;
  IF n_inv<>1 OR n_role<>1 OR n_perm<>1 OR n_cfg<>1 THEN
    RAISE EXCEPTION 'D2-T1 CORRECT_GUC_VISIBILITY_FAILED: inv=%,role=%,perm=%,cfg=%',n_inv,n_role,n_perm,n_cfg;
  END IF;
  RAISE NOTICE 'D2-T1 PASS correct app.tenant_id sees own tenant rows (0046/0047/0049)';
END $$;

-- Wrong GUC: zero rows from all four tables (fail-closed).
SELECT set_config('app.tenant_id', :'tb', false);
DO $$
DECLARE n INT;
BEGIN
  SELECT (SELECT count(*) FROM public.merchant_invitation)
       + (SELECT count(*) FROM public.merchant_role WHERE role_key='CUSTOM_AUDITOR')
       + (SELECT count(*) FROM public.merchant_permission WHERE permission_key='p31.test.read')
       + (SELECT count(*) FROM public.merchant_operating_config) INTO n;
  IF n<>0 THEN RAISE EXCEPTION 'D2-T2 WRONG_GUC_LEAK: %', n; END IF;
  RAISE NOTICE 'D2-T2 PASS wrong app.tenant_id sees zero rows (fail-closed)';
END $$;

-- No GUC (empty): gcos_tenant_id() returns NULL -> zero rows.
SELECT set_config('app.tenant_id', '', false);
DO $$
DECLARE n INT;
BEGIN
  SELECT (SELECT count(*) FROM public.merchant_invitation)
       + (SELECT count(*) FROM public.merchant_role)
       + (SELECT count(*) FROM public.merchant_permission)
       + (SELECT count(*) FROM public.merchant_operating_config) INTO n;
  IF n<>0 THEN RAISE EXCEPTION 'D2-T3 NO_GUC_LEAK: %', n; END IF;
  RAISE NOTICE 'D2-T3 PASS no app.tenant_id sees zero rows (fail-closed)';
END $$;
RESET ROLE;

-- Cross-tenant INSERT is rejected by WITH CHECK (gcos_app, wrong tenant).
SET ROLE gcos_app;
SELECT set_config('app.tenant_id', :'tb', false);
DO $$
DECLARE
  v_ta   CONSTANT CHAR(26) := '01M9K63GN7VPXYYSYB5R3Q8BBN';
  v_au   CONSTANT CHAR(26) := '01M9K63GN70DPCPZV9ZJY13BWC';
BEGIN
  BEGIN
    INSERT INTO public.merchant_operating_config (tenant_id, config, updated_by)
    VALUES (v_ta, '{}'::jsonb, v_au);
    RAISE EXCEPTION 'D2-T4 EXPECTED_CROSS_TENANT_INSERT_FAILURE';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL; -- RLS WITH CHECK violation -> 42501
  END;
  RAISE NOTICE 'D2-T4 PASS cross-tenant INSERT rejected by RLS WITH CHECK';
END $$;
RESET ROLE;

-- ===========================================================================
-- SECTION 2 — append-only event tables (0046 merchant_invitation_event,
--             0048 ops_task_event): guard trigger rejects UPDATE and DELETE.
-- gcos_app has SELECT/INSERT only (verified structurally); to prove the TRIGGER
-- specifically fires, UPDATE/DELETE are attempted as the superuser owner context
-- (triggers fire for superuser; BYPASSRLS only relaxes RLS, not triggers).
-- ===========================================================================

-- Seed a parent invitation row (idempotent) and one event row.
INSERT INTO public.merchant_invitation
  (id, tenant_id, email, role, inviter_id, token_hash, expires_at)
SELECT rpad('P31DINV000000000000000001',26,'0'), :'ta', 'invitee@example.test',
       'MERCHANT_STAFF', :'au', repeat('a',64), now() + interval '1 day'
WHERE NOT EXISTS (SELECT 1 FROM public.merchant_invitation
                  WHERE id=rpad('P31DINV000000000000000001',26,'0'));

INSERT INTO public.merchant_invitation_event
  (id, tenant_id, invitation_id, event, to_status, actor_ref, occurred_at)
VALUES (rpad('P31DINVE00000000000000001',26,'0'), :'ta',
        rpad('P31DINV000000000000000001',26,'0'), 'CREATE', 'PENDING', :'au', now());

DO $$
BEGIN
  BEGIN
    UPDATE public.merchant_invitation_event SET reason='mutated'
     WHERE id=rpad('P31DINVE00000000000000001',26,'0');
    RAISE EXCEPTION 'D2-T5 EXPECTED_APPEND_ONLY_UPDATE_FAILURE';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM NOT LIKE 'PHASE1_APPEND_ONLY_VIOLATION%' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'D2-T5 PASS 0046 invitation_event UPDATE rejected by append-only guard';

  BEGIN
    DELETE FROM public.merchant_invitation_event
     WHERE id=rpad('P31DINVE00000000000000001',26,'0');
    RAISE EXCEPTION 'D2-T6 EXPECTED_APPEND_ONLY_DELETE_FAILURE';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM NOT LIKE 'PHASE1_APPEND_ONLY_VIOLATION%' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'D2-T6 PASS 0046 invitation_event DELETE rejected by append-only guard';
END $$;

-- gcos_app can SELECT and INSERT the event table.
SET ROLE gcos_app;
SELECT set_config('app.tenant_id', :'ta', false);
DO $$
DECLARE n INT;
BEGIN
  SELECT count(*) INTO n FROM public.merchant_invitation_event;
  IF n<>1 THEN RAISE EXCEPTION 'D2-T7 EVENT_SELECT_FAILED: %', n; END IF;
  RAISE NOTICE 'D2-T7 PASS gcos_app SELECT on append-only event table';
END $$;
RESET ROLE;

-- gcos_app UPDATE on event table is denied by privilege (no UPDATE grant).
SET ROLE gcos_app;
SELECT set_config('app.tenant_id', :'ta', false);
DO $$
BEGIN
  BEGIN
    UPDATE public.merchant_invitation_event SET reason='x'
     WHERE id=rpad('P31DINVE00000000000000001',26,'0');
    RAISE EXCEPTION 'D2-T8 EXPECTED_APP_GRANT_DENY';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
  RAISE NOTICE 'D2-T8 PASS gcos_app UPDATE on event table denied (no UPDATE grant)';
END $$;
RESET ROLE;

-- ===========================================================================
-- SECTION 3 — 0048 ops_task scope branch: PLATFORM fail-closed by default,
-- visible only with BOTH app.platform_ops_scope='1' AND app.platform_actor_id set.
-- TENANT rows follow gcos_tenant_id().
-- ===========================================================================

-- Seed one TENANT row and one PLATFORM row as owner (superuser context).
INSERT INTO public.ops_task (id, tenant_id, scope, task_type, title, created_by_ref)
VALUES (rpad('P31DTASKT00000000000000001',26,'0'), :'ta', 'TENANT', 'p31.test', 'tenant task', :'au');
INSERT INTO public.ops_task (id, tenant_id, scope, task_type, title, created_by_ref)
VALUES (rpad('P31DTASKP00000000000000001',26,'0'), NULL, 'PLATFORM', 'p31.test', 'platform task', :'au');

INSERT INTO public.ops_task_event (id, tenant_id, scope, task_id, event, to_state, actor_ref, occurred_at)
VALUES (rpad('P31DOPSE00000000000000001',26,'0'), :'ta', 'TENANT',
        rpad('P31DTASKT00000000000000001',26,'0'), 'CREATE', 'OPEN', :'au', now());
INSERT INTO public.ops_task_event (id, scope, task_id, event, to_state, actor_ref, occurred_at)
VALUES (rpad('P31DOPSP00000000000000001',26,'0'), 'PLATFORM',
        rpad('P31DTASKP00000000000000001',26,'0'), 'CREATE', 'OPEN', :'au', now());

SET ROLE gcos_app;
SELECT set_config('app.tenant_id', :'ta', false);
DO $$
DECLARE n_t INT; n_p INT;
BEGIN
  SELECT count(*) INTO n_t FROM public.ops_task WHERE scope='TENANT';
  SELECT count(*) INTO n_p FROM public.ops_task WHERE scope='PLATFORM';
  IF n_t<>1 THEN RAISE EXCEPTION 'D2-T9 TENANT_VISIBILITY_FAILED: %', n_t; END IF;
  IF n_p<>0 THEN RAISE EXCEPTION 'D2-T10 PLATFORM_NOT_FAIL_CLOSED: %', n_p; END IF;
  RAISE NOTICE 'D2-T9/T10 PASS TENANT row visible; PLATFORM row invisible with no platform GUCs';
END $$;

-- Set platform GUCs in the SAME transaction/session: PLATFORM row becomes visible.
SELECT set_config('app.platform_ops_scope', '1', false);
SELECT set_config('app.platform_actor_id', :'au', false);
DO $$
DECLARE n_p INT; n_e INT;
BEGIN
  SELECT count(*) INTO n_p FROM public.ops_task WHERE scope='PLATFORM';
  SELECT count(*) INTO n_e FROM public.ops_task_event WHERE scope='PLATFORM';
  IF n_p<>1 THEN RAISE EXCEPTION 'D2-T11 PLATFORM_VISIBLE_FAILED: %', n_p; END IF;
  IF n_e<>1 THEN RAISE EXCEPTION 'D2-T12 PLATFORM_EVENT_VISIBLE_FAILED: %', n_e; END IF;
  RAISE NOTICE 'D2-T11/T12 PASS PLATFORM task+event visible with scope=1 and actor_id set';
END $$;

-- Empty actor_id -> fail closed again even if scope flag is 1.
SELECT set_config('app.platform_actor_id', '', false);
DO $$
DECLARE n_p INT;
BEGIN
  SELECT count(*) INTO n_p FROM public.ops_task WHERE scope='PLATFORM';
  IF n_p<>0 THEN RAISE EXCEPTION 'D2-T13 PLATFORM_EMPTY_ACTOR_LEAK: %', n_p; END IF;
  RAISE NOTICE 'D2-T13 PASS PLATFORM row invisible with empty app.platform_actor_id';
END $$;
RESET ROLE;

-- 0048 ops_task_event append-only UPDATE/DELETE rejection by guard trigger.
DO $$
BEGIN
  BEGIN
    UPDATE public.ops_task_event SET note='mutated'
     WHERE id=rpad('P31DOPSP00000000000000001',26,'0');
    RAISE EXCEPTION 'D2-T14 EXPECTED_OPS_APPEND_ONLY_UPDATE_FAILURE';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM NOT LIKE 'PHASE1_APPEND_ONLY_VIOLATION%' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'D2-T14 PASS 0048 ops_task_event UPDATE rejected by append-only guard';

  BEGIN
    DELETE FROM public.ops_task_event
     WHERE id=rpad('P31DOPSP00000000000000001',26,'0');
    RAISE EXCEPTION 'D2-T15 EXPECTED_OPS_APPEND_ONLY_DELETE_FAILURE';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM NOT LIKE 'PHASE1_APPEND_ONLY_VIOLATION%' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'D2-T15 PASS 0048 ops_task_event DELETE rejected by append-only guard';
END $$;

-- ===========================================================================
-- SECTION 4 — 0049 optimistic version field present and writable incrementally
-- ===========================================================================
SET ROLE gcos_app;
SELECT set_config('app.tenant_id', :'ta', false);
DO $$
DECLARE
  v_ta CONSTANT CHAR(26) := '01M9K63GN7VPXYYSYB5R3Q8BBN';
  v_au CONSTANT CHAR(26) := '01M9K63GN70DPCPZV9ZJY13BWC';
  v_before BIGINT; v_after BIGINT;
BEGIN
  SELECT version INTO v_before FROM public.merchant_operating_config;
  UPDATE public.merchant_operating_config
     SET config='{"k":"v2"}'::jsonb, version=version+1, updated_by=v_au, updated_at=now()
   WHERE tenant_id=v_ta AND version=v_before;
  SELECT version INTO v_after FROM public.merchant_operating_config;
  IF v_after<>v_before+1 THEN RAISE EXCEPTION 'D2-T16 VERSION_LOCK_FAILED: % -> %', v_before, v_after; END IF;
  RAISE NOTICE 'D2-T16 PASS 0049 version optimistic increment (updated_by FK to app_user)';
END $$;
RESET ROLE;

COMMIT;

DO $$ BEGIN RAISE NOTICE 'D2 BEHAVIOR SUITE COMPLETE — all T0..T16 assertions passed'; END $$;
