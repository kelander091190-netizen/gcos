# P0 非破坏性备份结果

```text
BACKUP_ID: GCOS_BACKUP_20261202_210717
PATH: <BACKUP_ROOT>/GCOS_BACKUP_20261202_210717
MODE: NON_DESTRUCTIVE / --no-prune
FILE_COUNT: 13414
TOTAL_BYTES: 1562289430
ZIP_COUNT: 22
CRC: PASS
RESTORE_SAMPLE: 12/12 PASS
MISSING_FILES: 0
PRUNE: PRUNE_SKIPPED
OLD_BACKUPS_DELETED: 0
```

执行方式：使用 `gcos_backup.py backup --config P0_BACKUP_CONFIG_SHORT.json --no-prune`。会话当前会话逐字记录已刷新到短路径稳定快照 `I:/.cs_pg16_01`；`staging_root=I:/.s11`；临时目录 `I:/.btmp`。

备份中已确认包含本轮证据目录的批准登记、修复前基线、复验脚本、首次失败日志、最终复验日志、离线验证日志、最终报告、状态摘要、备份配置与运行日志（两个独立 bucket 均存在）。

说明：`SHA256_MANIFEST.txt` 在备份完成后生成并写入 `BACKUP_RESULT.md` 的 SHA，因此最终清单本身不在本次备份快照内；其余最终交付文件均在备份中。
