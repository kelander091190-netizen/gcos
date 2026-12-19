# 备份验证 — GCOS-PARTIAL-ACCEPTANCE-CLOSURE-001

- 备份体系：`<BACKUP_ROOT>\CURRENT`，单份滚动增量（retention=1，no-prune，不删除历史备份/暂存/恢复点）。
- 执行方式：仅增量同步本任务 16 个新交付文件（含验收台账、更新矩阵、7 项交付文档、生成/同步脚本、测试日志），逐文件 SHA256 校验。
- 结果：**BACKUP_SYNC=PASS**

| 验证项 | 结果 |
|---|---|
| 新增文件复制 + SHA256 逐文件校验 | 16/16 PASS |
| SOURCE / CURRENT hash manifest 一致性 | PASS（manifestHash 以 `<BACKUP_ROOT>\BACKUP_METADATA.json` 的 `lastSync.manifestHash` 为准） |
| manifest 行数（source=current） | 68,575 / 68,575（含本验证文档自身） |
| KEY_HASH_VERIFICATION | 44/44 PASS，fail=0 |
| RESTORE_VERIFICATION（随机抽样 35 文件） | 35/35 PASS，fail=0 |
| includedFiles | 68,575 |
| includedBytes | 以 `<BACKUP_ROOT>\BACKUP_METADATA.json` 为准 |
| no-prune / singleRollingBackup | 均为 True，未删除任何文件 |

- 权威元数据：`<BACKUP_ROOT>\BACKUP_METADATA.json`（lastSync.taskId=`GCOS-PARTIAL-ACCEPTANCE-CLOSURE-001`）、`<BACKUP_ROOT>\ROLLING_SYNC_LOG.ndjson`。
- 说明：本轮无业务源码改动（纯验收/文档任务），Git 克隆 HEAD 仍为 `e1fafa5e`，未提交/未推送/未改 main。
