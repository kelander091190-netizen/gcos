-- GCOS MVP-05 S2 - 0015 SECURITY DEFINER owner/ACL hardening (Down)
--
-- FILE CREATION ONLY. NOT EXECUTED. NO DATABASE CONNECTION.
--
-- Fail-closed no-op by design.
--
-- 0015 Up changes high-privilege Owner, ACL and column-level grants. An
-- automatic rollback could restore SUPERUSER-owned SECURITY DEFINER functions,
-- reopen PUBLIC EXECUTE, or remove protections without evidence. Therefore
-- this Down never executes DDL. It always raises SQLSTATE 42501 with the exact
-- error identifier SECURITY_DOWN_AUTOMATIC_ROLLBACK_FORBIDDEN.
--
-- Manual recovery is permitted ONLY under a separate founder authorization,
-- performed by a DBA with full pre/post Owner/ACL/RLS evidence and a repeat
-- of the G12 acceptance suite.

BEGIN;

DO $$
BEGIN
  RAISE EXCEPTION 'SECURITY_DOWN_AUTOMATIC_ROLLBACK_FORBIDDEN'
    USING ERRCODE = '42501',
          HINT = 'Manual recovery requires separate founder authorization and full Owner/ACL/RLS evidence.';
END
$$;

COMMIT;
