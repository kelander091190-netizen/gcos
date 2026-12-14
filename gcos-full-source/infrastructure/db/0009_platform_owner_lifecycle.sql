-- GCOS MVP-04.1 security fix — controlled, audited PLATFORM_OWNER lifecycle.
--
-- Complements 0008 (the DB-level single-active-owner unique index). Provides
-- the ONLY sanctioned, database-enforced paths to CREATE or REVOKE an owner,
-- each fully audited. No path can stack a second ACTIVE owner:
--   * gcos_platform_owner_bootstrap: creates the first owner atomically. A
--     fixed advisory xact lock serializes concurrent calls; the 0008 partial
--     unique index is the final authority (23505 on violation).
--   * gcos_platform_owner_revoke: revokes the current owner (sets revoked_at),
--     immediately invalidating it because every permission check in 0007 joins
--     on `revoked_at IS NULL`. After revocation a new owner may be bootstrapped.
--
-- Both are SECURITY DEFINER, owned by the migration role (DB owner), with a
-- FIXED search_path and NO execute grant to PUBLIC or to gcos_app. They are
-- callable only by the operations/superuser connection used by the bootstrap
-- script. Application roles can neither call them nor write the base tables.
--
-- Audit rows go to the append-only platform_audit_log (0007). No secret,
-- password hash, session token or OPS_SECRET is ever written to the log.
--
-- Re-runnable: CREATE OR REPLACE + IF NOT EXISTS; grants/REVOKES are idempotent.

BEGIN;

-- 1. Bootstrap: atomically create the FIRST active owner (or fail).
CREATE OR REPLACE FUNCTION gcos_platform_owner_bootstrap(
  p_user_id       CHAR(26),
  p_email         TEXT,
  p_password_hash TEXT,
  p_name          TEXT
)
RETURNS CHAR(26)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_final   CHAR(26);
  v_audit   CHAR(26);
  v_count   INT;
BEGIN
  -- Serialize all lifecycle changes for this database. Transaction-scoped.
  PERFORM pg_advisory_xact_lock(74100401041);

  -- Friendly pre-check (not the security boundary; 0008 index is authoritative).
  SELECT count(*) INTO v_count
    FROM platform_role
   WHERE role = 'PLATFORM_OWNER' AND revoked_at IS NULL;
  IF v_count > 0 THEN
    RAISE EXCEPTION USING
      ERRCODE = '23514',
      MESSAGE = 'PLATFORM_OWNER_EXISTS: an active PLATFORM_OWNER already exists';
  END IF;

  -- Create or reuse a non-platform user.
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

  -- The 0008 partial unique index is the final authority. A racing process
  -- raises 23505 here and the entire transaction rolls back.
  INSERT INTO platform_role (user_id, role, display_name, created_by)
  VALUES (v_final, 'PLATFORM_OWNER', p_name, NULL);

  -- Append-only audit: creation. Never store the password hash or any secret.
  v_audit := substr(md5(random()::text || clock_timestamp()::text), 1, 26);
  INSERT INTO platform_audit_log
    (id, actor_user_id, actor_role, action_type, target_type, target_id, reason, result, created_at)
  VALUES
    (v_audit, v_final, 'PLATFORM_OWNER', 'PLATFORM_OWNER_BOOTSTRAP', 'app_user', v_final,
     'ops bootstrap', jsonb_build_object('result', 'created')::text, now());

  RETURN v_final;
END;
$$;

-- 2. Revoke: disable the current owner. Permission checks in 0007 join on
--    revoked_at IS NULL, so this takes effect immediately for every session.
CREATE OR REPLACE FUNCTION gcos_platform_owner_revoke(
  p_user_id CHAR(26),
  p_reason  TEXT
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

  -- Also revoke all platform sessions of that user so no stale session keeps
  -- working (defense in depth; identity resolution already fails via role join).
  UPDATE platform_session
     SET revoked_at = now()
   WHERE user_id = p_user_id AND revoked_at IS NULL;

  v_audit := substr(md5(random()::text || clock_timestamp()::text), 1, 26);
  INSERT INTO platform_audit_log
    (id, actor_user_id, actor_role, action_type, target_type, target_id, reason, result, created_at)
  VALUES
    (v_audit, p_user_id, 'PLATFORM_OWNER', 'PLATFORM_OWNER_REVOKE', 'app_user', p_user_id,
     p_reason, jsonb_build_object('result', 'revoked')::text, now());
END;
$$;

-- 3. Privileges: revoke PUBLIC (and gcos_app defensively) for both functions.
--    Only the DB owner / superuser (migration role) retains EXECUTE by default.
REVOKE ALL ON FUNCTION gcos_platform_owner_bootstrap(CHAR(26), TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION gcos_platform_owner_revoke(CHAR(26), TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION gcos_platform_owner_bootstrap(CHAR(26), TEXT, TEXT, TEXT) FROM gcos_app;
REVOKE ALL ON FUNCTION gcos_platform_owner_revoke(CHAR(26), TEXT) FROM gcos_app;

COMMIT;
