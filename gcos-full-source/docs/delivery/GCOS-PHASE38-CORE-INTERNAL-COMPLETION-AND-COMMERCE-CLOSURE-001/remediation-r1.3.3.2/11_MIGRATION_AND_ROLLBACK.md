# R1.3.3.2 — Migration & Rollback

New files only: `infrastructure/db/0077_phase38_r1_3_3_2_trusted_buyer_identity.sql` and `.down.sql`. Frozen 0072–0076 untouched.

## Up

- Preconditions: `gcos_app`, 0075 verifier and 0076 helper present, pgcrypto available.
- Creates `gcos_buyer_assert_owner` (NOLOGIN/NOSUPERUSER/NOBYPASSRLS), secret table, `gcos_buyer_assert_valid()` SECURITY DEFINER, `gcos_trusted_buyer_id()`, `gcos_trusted_platform_actor_id()`.
- Replaces `gcos_trusted_tenant_id()` with the service-read rule (SEC-014 still closed).
- Replaces both dispute RLS policies; raw `app.user_id` / `app.platform_ops_scope` are no longer authorization sources.
- Secret injected from psql variable `:'buyer_assertion_secret'`; no production secret hardcoded.

## Down (safe / fail-closed)

Down does **not** restore the unsafe raw-GUC buyer branch. Buyer-owned rows become invisible after Down (availability impact), while merchant and platform branches keep working through the trusted helpers. The platform helper is retained. The tenant helper is restored to the user-bound-only R1.3.3 form. This is an explicit, verified safe rollback, not a claim that the previous boundary was secure.

## Verification

`evidence/pg16_r1_3_3_2_migration_drill.log` records Up → state → Down → state → Re-Up → final state with exit code 0 at every step. Final state: `app_reads_buyer_secret=false`, `app_exec_buyer_verifier=false`, `app_bypassrls=false`, `dispute_policy_uses_raw_user=false`, `raw_platform_policies=0`.

The authoritative migration ledger was not modified; 0077 is not registered as applied in production.
