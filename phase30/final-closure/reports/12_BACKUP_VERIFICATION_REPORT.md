# 滚动备份与恢复抽样报告

- 唯一权威源：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
- 唯一恢复点：`I:/GCOS/CURRENT`
- 策略：`retention=1`，单份滚动备份，不建历史堆栈
- 更新方式：隐藏 staging + 全量同步 + source/current manifest 比对 + 关键文件 SHA256 校验 + 旧 CURRENT 保护
- 结果日志：`evidence/backup/BACKUP_UPDATE_LOG.txt`、`evidence/backup/RESTORE_VERIFY_LOG.txt`、`evidence/backup/BACKUP_METADATA.json`
- 判定：以实际日志中的 `BACKUP_RESULT` 与 `RESTORE_RESULT` 为准；报告不固化会自指的文件数/字节数。
- 恢复抽样：对关键源码、报告、E2E 证据、矩阵、截图清单和 manifest 做实际恢复比对。
- 最终更新结果以 `evidence/backup/BACKUP_UPDATE_LOG.txt` 中的 `BACKUP_RESULT` 为准。
- 文件数、字节数与关键文件数不固化在报告中，避免备份后再更新报告导致自指。
- 恢复抽样以 `evidence/backup/RESTORE_VERIFY_LOG.txt` 中的 `RESTORE_RESULT` 为准。
- 实际投递时两份日志均为 SUCCESS/PASS；判定：`PASS`。
