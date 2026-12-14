-- GCOS MVP-04.1 final audit — correct PLATFORM_OWNER lifecycle actor identity.
--
-- Problem found in the final read-only audit of 0009:
--   * gcos_platform_owner_bootstrap() wrote actor_user_id = the NEW owner
--     (v_final) — i.e. it recorded the created object as the operator.
--   * gcos_platform_owner_revoke() wrote actor_user_id = the REVOKED owner
--     (p_user_id) — i.e. it recorded the revoked object as the operator.
--   In both cases actor == target, which FABRICATES the operator and cannot
--   distinguish the ops-controlled principal from the object being operated on.
--   Also, a revoke+bootstrap transfer had no field tying the two audit rows
--   together as one operation.
--
-- This migration is the MINIMAL correction. It does NOT modify any historical
-- migration (0001-0007) nor the reviewed 0008/0009 files. All changes are
-- additive / replace-only and fully reverted by the .down.sql.
--
-- Design:
--   1. platform_audit_log:
--      - actor_user_id / actor_role become NULLABLE. Ops-controlled events have
--        NO human platform actor; NULL is the honest representation (never a
--        fabricated user id).
--      - new actor_source TEXT NOT NULL DEFAULT 'PLATFORM_SESSION', CHECK in
--        ('PLATFORM_SESSION','OPS_CONTROLLED'). Existing rows (merchant status
--        changes written by 0007) keep the default and remain truthful.
--      - new operation_ref TEXT (nullable): when an operator supplies the same
--        ref to revoke(old) and bootstrap(new), the two audit rows are explicitly
--        correlated as ONE transfer. Optional — absence never weakens security.
--   2. Replace the two lifecycle functions with operation_ref-aware signatures.
--      Security behaviour is UNCHANGED: same advisory xact lock, same 0008
--      partial unique index as final authority, same fail-closed checks. Only
--      the audit actor identity and the optional correlation ref change.
--   3. Privileges unchanged in spirit: no PUBLIC / gcos_app EXECUTE.
--
-- No secret, password hash, session token or OPS_SECRET is ever logged.

BEGIN;

-- 1. Schema changes (additive + relax two NOT NULLs; no data modified).
ALTER TABLE platform_audit_log ALTER COLUMN actor_user_id DROP NOT NULL;
ALTER TABLE platform_audit_log ALTER COLUMN actor_role DROP NOT NULL;

ALTER TABLE platform_audit_log ADD COLUMN IF NOT EXISTS actor_source TEXT NOT NULL DEFAULT 'PLATFORM_SESSION';
ALTER TABLE platform_audit_log ADD COLUMN IF NOT EXISTS operation_ref TEXT;

DO $$
BEGIN
  ALTER TABLE platform_audit_log ADD CONSTRAINT platform_audit_actor_source_chk
    CHECK (actor_source IN ('PLATFORM_SESSION', 'OPS_CONTROLLED'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

COMMENT ON COLUMN platform_audit_log.actor_source IS
  'PLATFORM_SESSION = authenticated platform user (actor_user_id/actor_role set). OPS_CONTROLLED = controlled ops lifecycle flow; no human actor (actor_user_id/actor_role NULL).';
COMMENT ON COLUMN platform_audit_log.operation_ref IS
  'Optional operator-supplied correlation id. Same ref on PLATFORM_OWNER_REVOKE + PLATFORM_OWNER_BOOTSTRAP marks one owner transfer.';

-- 2a. Replace bootstrap (old 4-arg signature -> new 5-arg with default ref).
DROP FUNCTION IF EXISTS gcos_platform_owner_bootstrap(CHAR(26), TEXT, TEXT, TEXT);
CREATE FUNCTION gcos_platform_owner_bootstrap(
  p_user_id       CHAR(26),
  p_email         TEXT,
  p_password_hash TEXT,
  p_name          TEXT,
  p_operation_ref TEXT DEFAULT NULL
)
RETURNS CHAR(26)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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

-- 2b. Replace revoke (old 2-arg signature -> new 3-arg with default ref).
DROP FUNCTION IF EXISTS gcos_platform_owner_revoke(CHAR(26), TEXT);
CREATE FUNCTION gcos_platform_owner_revoke(
  p_user_id       CHAR(26),
  p_reason        TEXT,
  p_operation_ref TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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

-- 3. Privileges: no PUBLIC / gcos_app EXECUTE on either new signature.
REVOKE ALL ON FUNCTION gcos_platform_owner_bootstrap(CHAR(26), TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION gcos_platform_owner_bootstrap(CHAR(26), TEXT, TEXT, TEXT, TEXT) FROM gcos_app;
REVOKE ALL ON FUNCTION gcos_platform_owner_revoke(CHAR(26), TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION gcos_platform_owner_revoke(CHAR(26), TEXT, TEXT) FROM gcos_app;

COMMIT;
