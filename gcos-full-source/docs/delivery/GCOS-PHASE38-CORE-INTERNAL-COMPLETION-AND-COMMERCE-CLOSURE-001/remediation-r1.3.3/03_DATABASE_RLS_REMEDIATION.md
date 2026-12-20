# 03 — Database RLS Remediation (R1.3.3)

Task: `GCOS-PHASE38-R1.3.3-GLOBAL-TENANT-RLS-TRUST-AND-ISOLATION-CLOSURE-001`

## 1. Frozen migrations

0072 / 0073 / 0074 / 0075 were NOT edited. 0076 is a new migration that
`CREATE OR REPLACE`s functions and re-creates policies with the same name/command.

## 2. 0076 Up — exact changes

1. Precondition guard: requires `gcos_app`, `gcos_tenant_assert_owner`, the 0075
   verifier signature and an installed HMAC secret; otherwise fails with 55000.
2. `gcos_r1_3_3_membership_ok(CHAR(26),TEXT)` — SECURITY DEFINER, owner
   `gcos_tenant_ctx_owner`, fixed `search_path`, REVOKE from PUBLIC, GRANT to
   `gcos_tenant_assert_owner`.
3. `gcos_trusted_tenant_id()` / `gcos_trusted_user_id()` — SECURITY DEFINER, owner
   `gcos_tenant_assert_owner`, fixed `search_path`, fail closed for `gcos_app`.
4. `gcos_tenant_id()` / `gcos_user_id()` — delegate to the trusted helpers.
5. Re-created 13 inline raw-GUC policies → `gcos_tenant_id()`.
6. **`quota_reservation_isolation` → `gcos_tenant_id()`** (correction this round;
   see §5) with platform / quota-definer-owner bypasses preserved.
7. `gcos_internal_set_tenant_context()` — `gcos_app` hard-denied; NULL-user bypass
   and raw-seal reuse removed.
8. `gcos_internal_tenant_context_valid()` — fail closed for `gcos_app`.
9. `ops_sla_rule_platform_write` → `current_user = 'gcos_platform_app'`.
10. Safety assertions: assert owner is NOLOGIN/NOSUPERUSER/NOBYPASSRLS; trusted
    helpers are SECURITY DEFINER; `gcos_app` has no table UPDATE on quota_reservation
    / usage_event, no BYPASSRLS, and cannot read the HMAC secret.

## 3. 0076 Down — test-only rollback

Restores the raw-GUC helpers, all 13 inline policies, the forgeable
`quota_reservation_isolation`, the GUC-based `ops_sla_rule_platform_write`, and the
original 0067 setter/verifier; drops the three trusted helpers. After Down the
measured `raw_guc_policy_count` is 17 (13 + quota_reservation + 3 pre-existing),
`quota_reservation_trusted=false`, `tenant_id_provolatile='s'` — i.e. the database is
back to a forgeable state. **Down is for isolated test rollback only; business must
not run on a Down database.**

## 4. PG16 drill (isolated container `gcos-r1-3-1-pg16`, DB `gcos_r1_3_3_pg16_test`)

Sequence: restore authoritative schema → reapply 0073 owner boundary → 0074 Up →
0075 Up → 0076 Up → state → 0076 Down → state → 0076 Re-Up → final state.
Script: `scripts/r1_3_3_pg16_migration_drill.sh`.
Raw log: `evidence/pg16_r1_3_3_migration_drill.log`.

Final state (verbatim from log):

```
"raw_guc_policy_count": 3,
"quota_reservation_trusted": true,
"quota_rls_forced": true,
"app_update_quota": false,
"app_bypassrls": false,
"app_read_secret": false,
"trusted_tenant_exists": true,
"trusted_tenant_prosecdef": true,
"trusted_tenant_owner": "gcos_tenant_assert_owner",
"tenant_id_provolatile": "v",
"verifier_exists": true
```

All three steps exited 0; `R1_3_3_MIGRATION_DRILL_END status=PASS`.

## 5. Correction made during this round (P0)

The initial 0076 draft and audit table listed only 13 raw-GUC policies and claimed
`raw_guc_policy_count=0`. Live audit with `pg_get_expr()` showed 4 remaining raw-GUC
policies; the drill's own counter was a false negative because `polqual::text`
encodes string constants as byte arrays, so the `LIKE '%current_setting(''app.tenant_id''%'`
pattern never matched. A live attack confirmed `quota_reservation_isolation` allowed a
bare forged `app.tenant_id` to read another tenant's reservation. The policy was added
to 0076 Up/Down and the drill counter was corrected to use `pg_get_expr()`. After
re-running the drill the counter reports the true 3 remaining policies (all explained
in 02 §8 / 10_KNOWN_GAPS.md), and `quota_reservation_trusted=true`.

## 6. Remaining raw-GUC policies (intentionally not hard-closed this round)

- `ops_dispute_tenant_platform_isolation` — tenant branch uses `gcos_tenant_id()`;
  buyer branch (`tenant_id IS NULL`) uses raw `app.user_id` = `buyer_ref`.
- `ops_dispute_evidence_parent_isolation` — parent-isolation subquery over `ops_dispute`,
  same buyer branch.
- `media_channel_provider_read_all` — global reference table, `app.tenant_id != ''`
  used only as a "has context" gate; not tenant-private data.

See `10_KNOWN_GAPS.md` for the buyer-identity gap and its required follow-up design.
