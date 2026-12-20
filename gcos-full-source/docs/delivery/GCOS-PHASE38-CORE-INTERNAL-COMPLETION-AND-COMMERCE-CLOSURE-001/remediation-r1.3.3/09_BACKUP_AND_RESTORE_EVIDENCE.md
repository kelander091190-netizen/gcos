# 09 — Backup and Restore Evidence (R1.3.3)

Task: `GCOS-PHASE38-R1.3.3-GLOBAL-TENANT-RLS-TRUST-AND-ISOLATION-CLOSURE-001`

## 1. Precondition gate

Per the task, no source was modified until a safe backup passed both an
implementation-time bootstrap and an independent verify.

- Successful backup root: `I:/GCOS_R1_3_3_SAFETY_20261220I`
- Two failed attempts were preserved, never cleaned or overwritten:
  - `I:/GCOS_R1_3_3_SAFETY_20261220G` — bootstrap exit 1 (interrupted after ~20000 files)
  - `I:/GCOS_R1_3_3_SAFETY_20261220H` — bootstrap exit 127 (Python/environment error)
  - Evidence: `evidence/backup_bootstrap_r1_3_3_attempt{1,2}_*_FAILED.log`

## 2. Bootstrap result (implementation)

```
"status": "PASS",
"includedFiles": 34741,
"includedBytes": 2417978099,
"keyHash": "48/48",
"restoreSample": "35/35",
"manifestRows": 34741,
"mismatches": []
```
Log: `evidence/backup_bootstrap_r1_3_3_I.log`.

## 3. Independent verify result

```
"status": "PASS",
"manifestRows": 34741,
"actualFilesInCurrent": 34741,
"actualBytesInCurrent": 2417978099,
"keyHash": "48/48",
"restoreSample": "35/35",
"mismatches": 0
```
Log: `evidence/backup_verify_r1_3_3_I.log`.
Key-hash cross-check: `evidence/r1_3_3_KEY_HASH_VERIFICATION.tsv`.

## 4. Restore drill

The PG16 migration drill restores the authoritative schema into an isolated database
(`gcos_r1_3_3_pg16_test`) from `evidence/r1_3_3_schema.sql` + `r1_3_3_roles.sql` +
`r1_3_3_provider_seed.sql`, then re-applies 0073/0074/0075/0076. This is the database
restore path exercised this round; all steps passed (`pg16_r1_3_3_migration_drill.log`).
The filesystem backup `I:/GCOS_R1_3_3_SAFETY_20261220I` was not overwritten or cleaned.
