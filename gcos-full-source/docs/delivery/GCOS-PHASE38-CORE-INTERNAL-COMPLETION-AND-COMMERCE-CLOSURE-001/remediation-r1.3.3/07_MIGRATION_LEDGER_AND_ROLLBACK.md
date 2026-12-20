# 07 — Migration Ledger and Rollback (R1.3.3)

Task: `GCOS-PHASE38-R1.3.3-GLOBAL-TENANT-RLS-TRUST-AND-ISOLATION-CLOSURE-001`

## 1. Mandated questions — answered

**Is 0076 registered in the formal migration ledger?** No. The frozen authority
`infrastructure/db/postgres_migration_ledger_control_v2.sql` registers only through
`0022_bridge_quote_optional`; the derived ledgers `MIGRATION_EXECUTION_LEDGER.md` /
`_V2.md` top out at `0042_phase17_buyer_cart_access`. 0072–0076 are all unregistered.
This is the established R1.1/R1.2/R1.3/R1.3.1/R1.3.2 pattern: security migrations are
delivered as isolated drill + explicit "not registered" marking, never by silently
editing the frozen ledger.

**Does the runner support back-registration?** Not within this round's authority.
`gcos_migration_import_legacy_applied_v2()` requires an auditable evidence reference,
and `MIGRATION_LEDGER_AUTHORITY_STATUS.md` marks phase B (write operations) as
`NOT AUTHORIZED`, with an explicit rule that old APPLIED history must not be silently
rewritten. 0076 is a new migration, not legacy APPLIED backfill. Back-registration is
a founder-level decision (register + re-freeze + independent review) and is out of scope.

**What happens if a DB has the migration executed but the ledger does not record it?**
The verifier `scripts/verify-migration-ledger.mjs` only checks registered rows; it
does not discover or execute unregistered files. The successor executor runs only
entries present in the V2 registry seed with a matching `expected_sha256`. Therefore a
0076-applied database is simply invisible to the runner; it will not re-apply 0076,
and it will not skip a *registered* migration. There is no automatic double-apply path
via the runner.

**Repeated execution risk?** 0076 Up uses `CREATE OR REPLACE FUNCTION` and
`DROP POLICY IF EXISTS ... ; CREATE POLICY ...` throughout, so re-application is
idempotent. The drill proves this: 0076 Up → Down → Re-Up all exit 0 and the final
state matches the first Up (see 03 §4).

**Must 0074 / 0075 be back-registered?** Not in this round; same authority constraint
as above. They are delivered the same way.

**Are 0076 independent upgrade / rollback possible?** Yes. 0076 is self-contained
(preconditions on 0074/0075 signatures and the 0075 verifier) and has a paired Down.
It can be applied or rolled back independently of the abandoned write-path ledger.

**Does 0076 Down restore an unsafe state?** Yes — by design and explicitly labelled.
Down restores raw-GUC helpers and 17 forgeable policies (`raw_guc_policy_count=17`,
`quota_reservation_trusted=false`). It is a TEST-ONLY rollback. The database after
Down is NOT safe for business operation and must not be deployed.

## 2. Execution order (Up, if/when authorized)

```
0072 → 0073 → 0074 → 0075 → 0076
```
0076 depends on 0074's `gcos_quota_confirm/release(CHAR(26),CHAR(26))` signatures and
0075's verifier `gcos_tenant_assert_valid(TEXT,CHAR(TEXT),TEXT)` + secret table.

## 3. Verification evidence

```
$ node scripts/verify-migration-ledger.mjs
[verify-migration-ledger] PASS: 54 migration files verified OK
```
Log: R1.3.2 `evidence/verify_migration_ledger.log` (unchanged; no ledger file was
modified this round). Drill log: `evidence/pg16_r1_3_3_migration_drill.log`.
