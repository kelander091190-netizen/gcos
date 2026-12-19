# 交付 8 — 备份验证

- 备份体系：`<BACKUP_ROOT>\CURRENT`，单份滚动增量（retention=1，no-prune）。
- 变更前保护：改动前抽查关键源码（finance-governance/health/step-up/account-lifecycle）在 CURRENT 均 SYNCED，确认基线可恢复。
- 本轮同步：20 个文件（7 个代码变更 + 新交付目录全部文件），逐文件 SHA256 校验。
- 结果：**BACKUP_SYNC=PASS**

| 验证项 | 结果 |
|---|---|
| 文件复制 + SHA256 逐文件校验 | 20/20 PASS |
| SOURCE / CURRENT hash manifest 一致性 | PASS（manifestHash 以 `<BACKUP_ROOT>\BACKUP_METADATA.json` 的 `lastSync.manifestHash` 为准） |
| manifest 行数（source=current） | 见 `<BACKUP_ROOT>\BACKUP_METADATA.json` 的 `includedFiles` |
| KEY_HASH_VERIFICATION | 44/44 PASS，fail=0 |
| RESTORE_VERIFICATION（随机抽样 35） | 35/35 PASS，fail=0 |
| includedFiles | 68,593 |
| includedBytes | 以 `<BACKUP_ROOT>\BACKUP_METADATA.json` 为准 |
| no-prune / singleRollingBackup | 均为 True，未删除任何文件 |

- 权威元数据：`<BACKUP_ROOT>\BACKUP_METADATA.json`（lastSync.taskId=`GCOS-UNIFIED-REMAINING-FUNCTIONS-COMPLETION-001`）、`<BACKUP_ROOT>\ROLLING_SYNC_LOG.ndjson`。
