# P0 非破坏性备份结果

```text
BACKUP_ID: GCOS_BACKUP_20261202_215138
PATH: <BACKUP_ROOT>/GCOS_BACKUP_20261202_215138
MODE: NON_DESTRUCTIVE / --no-prune
FILE_COUNT: 13555
TOTAL_BYTES: 1566112787
ZIP_COUNT: 22
CRC: PASS
RESTORE_SAMPLE: 12/12 PASS
MISSING_FILES: 0
PRUNE: PRUNE_SKIPPED
OLD_BACKUPS_DELETED: 0
```

执行方式：`gcos_backup.py backup --config P0_BACKUP_CONFIG_SHORT.json --no-prune`。  
会话快照来源沿用已核验短路径 `I:/.cs_pg16_01`–`I:/.cs_pg16_04`；`staging_root=I:/.s12`；临时目录 `I:/.btmp`。

本次备份包含本轮源码、测试、只读探查脚本与日志、决策请求、报告草稿和备份配置。`SHA256_MANIFEST.txt` 与最终报告中的备份段落是在备份完成后写入的，因此最终清单本身不在该快照内；其余最终交付文件均已纳入。未删除任何旧备份。
