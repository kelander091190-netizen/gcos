# P0 Backup Result — PG16 Runtime Validation

## Execution

- Required command form: `RUN_BACKUP.cmd --no-prune`.
- Direct `RUN_BACKUP.cmd` attempt failed before any backup was created with `FileNotFoundError: [WinError 3]` during `shutil.copy2`, consistent with the known conversation-path/length race. No files were deleted and no prune occurred.
- Workaround used the same `gcos_backup.py backup --no-prune` program with a temporary short-path config:
  - conversation sources copied to stable short snapshots `I:/.cs_pg16_01` … `I:/.cs_pg16_04`;
  - `staging_root = I:/.s9`;
  - `TMP/TEMP/TMPDIR = I:/.btmp`;
  - `backup_root` unchanged at `<BACKUP_ROOT>`;
  - no prune, no deletion of old backups.
- Config: `P0_BACKUP_CONFIG_SHORT.json`
- Log: `P0_BACKUP_EXECUTION.log`

## Result

```json
{
  "backup_id": "GCOS_BACKUP_20261202_201536",
  "path": "<BACKUP_ROOT>\\GCOS_BACKUP_20261202_201536",
  "non_destructive": true,
  "file_count": 11144,
  "total_bytes": 1135715070,
  "zip_count": 22,
  "crc": "PASS",
  "restore_sample": {
    "sampled": 12,
    "verified": 12,
    "mismatches": [],
    "result": "PASS"
  },
  "missing_files": [],
  "prune": {
    "mode": "NON_DESTRUCTIVE",
    "action": "PRUNE_SKIPPED",
    "deleted": []
  }
}
```

Conclusion: `P0 BACKUP: PASS — NON-DESTRUCTIVE, NO OLD BACKUP DELETED`.
