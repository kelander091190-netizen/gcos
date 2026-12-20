# R1.3.3.1 — Migration and rollback

## 1. Migrations touched this round

**No migration was modified or added.** Frozen history 0072–0076 remain byte-identical.
This round fixed an application test (SEC-014) and added a NestJS call-chain test only.

## 2. PG16 Up/Down/Re-Up verification (real)

`scripts/r1_3_3_pg16_migration_drill.sh` re-run this round on `gcos_r1_3_3_pg16_test`.
Sequence: 0073 Up → 0074 Up → 0075 Up → 0076 Up → 0076 Down → 0076 Re-Up.

Final state (AFTER_0076_REUP_FINAL):
- `raw_guc_policy_count = 3` (media_channel_provider + 2 dispute buyer branches)
- `quota_reservation_trusted = true`
- `trusted_tenant_exists / trusted_user_exists / membership_ok_exists = true`
- `trusted_tenant_prosecdef = true`, owner `gcos_tenant_assert_owner`
- `app_bypassrls = false`, `app_read_secret = false`, `app_exec_trusted_tenant = true`

Down state (AFTER_0076_DOWN) honestly shows `raw_guc_policy_count = 17`,
`quota_reservation_trusted = false` — i.e. the pre-0076 unsafe posture.

Log: `evidence/pg16_migration_drill.log` (status=PASS).

## 3. 0076 Down is NOT a production rollback

After 0076 Down, `gcos_tenant_id()` reverts to raw `app.tenant_id`, i.e. the forged-GUC
path that R1.3.3 closed is reopened. **Down is only for isolated test-environment rollback
drills; it must not be used as a production rollback plan.** Production rollback would require
a separate reviewed migration that restores trusted identity with a corrected compatibility
design.

## 4. Migration ledger registration status (honest)

`verify-migration-ledger.mjs` PASS (54 files), but the frozen ledger covers only up to 0042.
Migrations 0074, 0075 and 0076 are **NOT registered** in the historical ledger — this is the
existing R1.3.1/R1.3.2/R1.3.3 convention (Phase B ledger update not authorized). They are
delivered as isolated drill migrations with explicit "not registered" status. Nothing in this
round claims they are registered.

## 5. Production database

No production migration was executed. Only the isolated PG16 drill container was used.
