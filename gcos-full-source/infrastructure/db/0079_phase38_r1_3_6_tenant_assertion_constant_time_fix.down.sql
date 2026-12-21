-- Phase38 R1.3.3.6 security rollback guard.
--
-- The pre-0079 verifier used an XOR accumulator that was proven to accept
-- forged signatures (8/200 wrong-key probes in the isolated PG16 test).
-- Restoring that implementation would reintroduce a known tenant-authentication
-- vulnerability. Therefore this migration is intentionally NOT reversible by
-- automatic SQL rollback. Keep the secure verifier installed and restore a
-- database backup / apply a separately reviewed forward fix if rollback is
-- operationally required.
--
-- This file deliberately raises an exception. It must never replace
-- gcos_tenant_assert_valid() with the vulnerable pre-0079 implementation.

BEGIN;

DO $rollback_guard$
BEGIN
  RAISE EXCEPTION USING
    ERRCODE = '55000',
    MESSAGE = '0079_DOWN_REFUSED_SECURITY_REGRESSION',
    DETAIL = 'Migration 0079 fixes a verified tenant assertion signature bypass. Automatic downgrade is prohibited.',
    HINT = 'Keep the secure verifier installed. Use a separately reviewed forward migration or an approved database restore procedure.';
END
$rollback_guard$;

COMMIT;
