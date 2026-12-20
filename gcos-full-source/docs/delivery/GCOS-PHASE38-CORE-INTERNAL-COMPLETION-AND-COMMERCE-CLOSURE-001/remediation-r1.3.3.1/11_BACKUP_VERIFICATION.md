# R1.3.3.1 — Backup and restore verification

## 1. Gate

Backup Bootstrap PASS and independent Verify PASS were completed **before any source edit**.
No source file was modified prior to this gate.

## 2. Attempts (no-prune)

| Attempt | Root | Result | Evidence |
|---|---|---|---|
| J | `I:/GCOS_R1_3_3_1_SAFETY_20261220J` | FAILED — self-referential log (backup log written inside source dir changed size during copy: expected 158, actual 262) | `evidence/backup_bootstrap_r1_3_3_1_attempt1_J_FAILED.log` |
| K | `I:/GCOS_R1_3_3_1_SAFETY_20261220K` | **PASS** | `evidence/backup_bootstrap_r1_3_3_1_K.log`, `evidence/backup_verify_r1_3_3_1_K.log` |

J root and its `.staging` residue were **preserved** (no cleanup, no overwrite). K used a new
root; its log was written outside the source tree to avoid the self-reference that broke J.
No historical backup (R1.3/R1.3.1/R1.3.2/R1.3.3) was deleted, cleaned or overwritten.

## 3. Verified values (K)

Bootstrap:
- includedFiles **34784**, includedBytes **2419031122**
- keyHash **55/55**, restoreSample **35/35**, mismatches 0
- post-publish verify: manifest PASS, checked 34784, actual 34784

Independent Verify (separate process):
- status **PASS**, manifestRows **34784**, actualFilesInCurrent **34784**,
  actualBytesInCurrent **2419031122**
- keyHash **55/55**, restoreSample **35/35**
- manifestHash `532870b7b997c8c4b6505003630b06444f5c71a3ee67a942845f3a1df48189a2`

Config: `GCOS_BACKUP_SYSTEM/rolling_config_R1_3_3_1_SAFETY_K.json`
(no-prune single-rolling scheme, source = authoritative workspace).
