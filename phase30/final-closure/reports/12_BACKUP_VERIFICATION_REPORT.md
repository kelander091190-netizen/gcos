# 滚动备份与恢复抽样报告

- 唯一权威源：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
- 唯一恢复点：`I:/GCOS/CURRENT`
- 策略：`retention=1`，单份滚动备份，不建历史堆栈
- 更新方式：隐藏 staging + 全量同步 + source/current manifest 比对 + 关键文件 SHA256 校验 + 旧 CURRENT 保护
- 结果日志：`evidence/backup/BACKUP_UPDATE_LOG.txt`、`evidence/backup/RESTORE_VERIFY_LOG.txt`、`evidence/backup/BACKUP_METADATA.json`
- 判定：以实际日志中的 `BACKUP_RESULT` 与 `RESTORE_RESULT` 为准；报告不固化会自指的文件数/字节数。
- 恢复抽样：对关键源码、报告、E2E 证据、矩阵、截图清单和 manifest 做实际恢复比对。
- 最终更新结果：`BACKUP_RESULT: SUCCESS`
- included_files=6844
- included_bytes=179427689
- key_files_verified=33/33 PASS
- 恢复抽样：`RESTORE_RESULT: PASS samples=20/20 temp_cleanup=PASS`
- 判定：`PASS`
