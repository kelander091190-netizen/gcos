-- Rollback for 0010_platform_owner_audit_identity.sql
-- Precisely reverses 0010: restores the 0009 function signatures, drops the
-- two added columns, and re-applies NOT NULL. NO row is ever deleted.
-- This down does NOT touch the 0008 single-active-owner unique index, so it
-- can never be used to bypass OWNER uniqueness protection.
--
-- SAFETY: if any audit row has NULL actor_user_id/actor_role (i.e. data written
-- by 0010's honest ops identity), re-applying NOT NULL would be destructive.
-- In that case the rollback REFUSES and reports, leaving data intact. An
-- operator must decide explicitly how to handle such rows before rolling back.

BEGIN;

-- 1. Drop the 0010 signatures (function bodies reference the new columns, so
--    they must be removed before the columns are dropped).
DROP FUNCTION IF EXISTS gcos_platform_owner_bootstrap(CHAR(26), TEXT, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS gcos_platform_owner_revoke(CHAR(26), TEXT, TEXT);

-- 2. Refuse to proceed if 0010 wrote ops-controlled (NULL-actor) audit rows.
DO $$
DECLARE n INT;
BEGIN
  SELECT count(*) INTO n
    FROM platform_audit_log
   WHERE actor_user_id IS NULL OR actor_role IS NULL;
  IF n > 0 THEN
    RAISE EXCEPTION
      'PLATFORM_AUDIT_ROLLBACK_BLOCKED: % audit row(s) use ops-controlled NULL actor identity; resolve manually before rollback (no data deleted)',
      n
      USING ERRCODE = '23514';
  END IF;
END $$;

-- 3. Restore column constraints and drop the added columns.
ALTER TABLE platform_audit_log DROP CONSTRAINT IF EXISTS platform_audit_actor_source_chk;
ALTER TABLE platform_audit_log DROP COLUMN IF EXISTS operation_ref;
ALTER TABLE platform_audit_log DROP COLUMN IF EXISTS actor_source;
ALTER TABLE platform_audit_log ALTER COLUMN actor_role SET NOT NULL;
ALTER TABLE platform_audit_log ALTER COLUMN actor_user_id SET NOT NULL;

-- 4. Restore the exact 0009 lifecycle function definitions.
CREATE OR REPLACE FUNCTION gcos_platform_owner_bootstrap(
  p_user_id CHAR(26), p_email TEXT, p_password_hash TEXT, p_name TEXT)
RETURNS CHAR(26)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_final CHAR(26); v_audit CHAR(26); v_count INT;
BEGIN
  PERFORM pg_advisory_xact_lock(74100401041);
  SELECT count(*) INTO v_count FROM platform_role
   WHERE role = 'PLATFORM_OWNER' AND revoked_at IS NULL;
  IF v_count > 0 THEN
    RAISE EXCEPTION USING ERRCODE = '23514',
      MESSAGE = 'PLATFORM_OWNER_EXISTS: an active PLATFORM_OWNER already exists';
  END IF;
  INSERT INTO app_user (id, email, password_hash)
  VALUES (p_user_id, p_email, p_password_hash)
  ON CONFLICT (email) DO NOTHING RETURNING id INTO v_final;
  IF v_final IS NULL THEN
    SELECT id INTO v_final FROM app_user WHERE email = p_email;
    IF v_final IS NULL THEN
      RAISE EXCEPTION 'PLATFORM_BOOTSTRAP_USER_CONFLICT' USING ERRCODE = '23514';
    END IF;
    IF EXISTS (SELECT 1 FROM platform_role WHERE user_id = v_final AND revoked_at IS NULL) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'PLATFORM_ROLE_EXISTS: user already holds a platform role';
    END IF;
  END IF;
  INSERT INTO platform_role (user_id, role, display_name, created_by)
  VALUES (v_final, 'PLATFORM_OWNER', p_name, NULL);
  v_audit := substr(md5(random()::text || clock_timestamp()::text), 1, 26);
  INSERT INTO platform_audit_log
    (id, actor_user_id, actor_role, action_type, target_type, target_id, reason, result, created_at)
  VALUES
    (v_audit, v_final, 'PLATFORM_OWNER', 'PLATFORM_OWNER_BOOTSTRAP', 'app_user', v_final,
     'ops bootstrap', jsonb_build_object('result', 'created')::text, now());
  RETURN v_final;
END;
$$;

CREATE OR REPLACE FUNCTION gcos_platform_owner_revoke(
  p_user_id CHAR(26), p_reason TEXT)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_audit CHAR(26);
BEGIN
  PERFORM pg_advisory_xact_lock(74100401041);
  IF p_reason IS NULL OR length(trim(p_reason)) < 3 THEN
    RAISE EXCEPTION 'PLATFORM_REASON_REQUIRED' USING ERRCODE = '22023';
  END IF;
  UPDATE platform_role SET revoked_at = now()
   WHERE user_id = p_user_id AND role = 'PLATFORM_OWNER' AND revoked_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'PLATFORM_OWNER_NOT_FOUND: no active PLATFORM_OWNER for this user';
  END IF;
  UPDATE platform_session SET revoked_at = now()
   WHERE user_id = p_user_id AND revoked_at IS NULL;
  v_audit := substr(md5(random()::text || clock_timestamp()::text), 1, 26);
  INSERT INTO platform_audit_log
    (id, actor_user_id, actor_role, action_type, target_type, target_id, reason, result, created_at)
  VALUES
    (v_audit, p_user_id, 'PLATFORM_OWNER', 'PLATFORM_OWNER_REVOKE', 'app_user', p_user_id,
     p_reason, jsonb_build_object('result', 'revoked')::text, now());
END;
$$;

REVOKE ALL ON FUNCTION gcos_platform_owner_bootstrap(CHAR(26), TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION gcos_platform_owner_bootstrap(CHAR(26), TEXT, TEXT, TEXT) FROM gcos_app;
REVOKE ALL ON FUNCTION gcos_platform_owner_revoke(CHAR(26), TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION gcos_platform_owner_revoke(CHAR(26), TEXT) FROM gcos_app;

COMMIT;
