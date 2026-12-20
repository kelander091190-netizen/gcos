# R1.3.3.2 — Backup Verification

Policy: no-prune rolling single-current incremental; historical failure retained.

| Round | Result | Notes |
|---|---|---|
| L (`GCOS_R1_3_3_2_SAFETY_BACKUP_20261220L`) | FAILED | Bootstrap log was written inside the backup source tree, causing a size mismatch (same class as the prior J failure). Evidence preserved in `evidence/backup_bootstrap_r1_3_3_2_L.log`. |
| M (`GCOS_R1_3_3_2_SAFETY_BACKUP_20261220M`) | PASS | Log written outside the source tree. Bootstrap + independent Verify both PASS. |

M results: 34,819 included files / 2,419,248,619 bytes; 82,122 excluded files; key hash 55/55 PASS; restore sample 35/35 PASS; `CURRENT` only, no unexpected backup directories; `lastUpdatedAt=2026-12-20T14:17:50+08:00`.

Evidence: `evidence/backup_bootstrap_r1_3_3_2_M.log`, `evidence/backup_verify_r1_3_3_2_M.log`. No historical backup was pruned or deleted.
