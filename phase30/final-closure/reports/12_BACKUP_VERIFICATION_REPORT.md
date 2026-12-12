# 滚动备份与恢复抽样报告

- 唯一权威源：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
- 唯一恢复点：`I:/GCOS/CURRENT`
- 策略：`RUNNABLE_RECOVERY_MIRROR`，`retention=1`，单份滚动备份，不建历史堆栈
- 更新方式：隐藏 staging + 全量同步 + source/current manifest 比对 + 关键文件 SHA256 校验 + 旧 CURRENT 保护
- 结果日志：`evidence/backup/BACKUP_UPDATE_LOG.txt`、`evidence/backup/RESTORE_VERIFY_LOG.txt`、`evidence/backup/BACKUP_METADATA.json`

## 本轮实测结果

| 项 | 结果 |
|---|---|
| `BACKUP_RESULT` | `SUCCESS` |
| `included_files` | 57,288 |
| `included_bytes` | 866,994,050 |
| `excluded_files` | 14,257 |
| `excluded_bytes` | 5,299,845,773 |
| `key_files_verified` | 34/34 PASS |
| `RESTORE_RESULT` | `PASS samples=26/26 temp_cleanup=PASS` |
| `lastUpdatedAt` | 2026-12-13T01:04:20.5440245+08:00 |

恢复样本覆盖关键源码、冻结文件、依赖锁文件、`node_modules/.pnpm/lock.yaml`、E2E 结果、三环境矩阵、交互矩阵、源码哈希清单、截图清单与正式报告。恢复临时目录已清理。

## 口径说明

- 文件数、字节数与关键文件数取自备份日志与 `BACKUP_METADATA.json`，不是报告自指估算。
- 备份写入后若仅更新本报告文字，恢复点仍以日志与元数据为准；不影响可运行工作区的恢复能力。
- 备份可用于 E 盘工作区失效时恢复 `I:/GCOS/CURRENT`；不包含生产数据库、真实 Provider 凭据或真实资金状态。
