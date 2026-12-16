# ROLLING_BACKUP_REPORT — 唯一滚动备份（任务书第十七章）

- 备份体系：`E://AI智能//2026-11-27-22-41-29//GCOS_BACKUP_SYSTEM//gcos_rolling_sync.py` + `rolling_config.json`；目标唯一：`I://GCOS//CURRENT`；retention=1；单向增量；不传播源端删除；不新建完整备份槽；未使用 `gcos_backup.py backup`。
- 执行命令：`python gcos_rolling_sync.py sync --config rolling_config.json` → 完成后 `python gcos_rolling_sync.py verify --config rolling_config.json`。
- 本轮共执行两次**增量** sync（同一 `I://GCOS//CURRENT`，无任何第二份备份/完整备份目录）。

## 第 1 次增量 sync（主体交付）

| 指标 | 值 |
| --- | --- |
| type / status | INCREMENTAL / PASS |
| 同步时间 | 2026-12-16T10:30:39+08:00（耗时 551.1s） |
| 新文件 / 修改 / 修复缺失 | 117 / 7 / 0 |
| 未变化 | 59,484 |
| 源端删除未传播 | 0 |
| 实际复制 | 124 文件，1,323,988 字节（仅变化文件，临时文件 + SHA256 校验 + 单文件替换） |
| 复制后 CURRENT 总量 | 59,608 文件 / 1,171,110,523 字节 |
| KEY_HASH_VERIFICATION / RESTORE_VERIFICATION | 44/44 PASS / 35/35 PASS |

## 第 2 次增量 sync（收尾，纳入回填后的最终报告与证据）

| 指标 | 值 |
| --- | --- |
| type / status | INCREMENTAL / PASS |
| 同步时间 | 2026-12-16T10:40:25+08:00（耗时 122.4s；运行日志 `sync_run_20261216_104026.log`） |
| 新文件 / 修改 / 修复缺失 | 5 / 0 / 0 |
| 未变化 | 59,608 |
| 源端删除未传播 | 0 |
| 实际复制 | 5 文件，16,861 字节（`FINAL_DELIVERY_REPORT.md`、`EXECUTION_SUMMARY.md`、`GIT_DELIVERY_REPORT.md`、`ROLLING_BACKUP_REPORT.md`、`evidence/backup/rolling_verify_final.json`） |
| CURRENT 总量 | 59,613 文件 / 1,171,127,384 字节 |
| 排除（node_modules/.next 等） | 26,852 文件 / 9,236,760,416 字节 |
| KEY_HASH_VERIFICATION / RESTORE_VERIFICATION | 44/44 PASS / 35/35 PASS |

- 过程说明（如实记录）：第 1 次成功后，第 2 次 sync 首次执行在复制/收尾阶段因宿主环境的删除钩子报 `SAFE_DELETE_BULK_GUARD_ERROR (WinError 5)` 中断（`SYNC_EXIT=1`），留下空目录 `I://GCOS//.staging` 与 `.restore_tmp` 临时目录，metadata 仍为第 1 次的记录（5 个新文件已落盘但未入 manifest）。只读检查确认 CURRENT 文件与字节数为 59,613 / 1,171,127,384、无损坏；随后移除空目录 `.staging`（脚本自有临时目录，脚本自身每次同步结束也会删除），重跑 `sync` 成功（`SYNC_EXIT=0`），输出 status PASS、new=5、copied=5/16,861B，manifest 59,613 行与 CURRENT 一致；再执行 `verify` → `VERIFY_EXIT=0`。
- 最终 verify（`evidence/backup/rolling_verify_final.json`）：status PASS，at 2026-12-16T10:41:46+08:00，9 项检查全部 true，manifestRows 59,613、badManifestRows 0、duplicateRows 0、actualFilesInCurrent 59,613、actualBytesInCurrent 1,171,127,384，manifestHash `2221411c36d3b8e9ccfb3ab7a99bc4761b9eaab12bd6ab0bdf20dd0e8f4b1898`，keyHash 44/44，restoreSample 35/35，单备份审计 PASS（backupDirs=[CURRENT]，fullBackupDirs=[]，unexpected=[]）。
- 单份备份约束：`I://GCOS` 顶层仅 `CURRENT` 一个备份目录 + 根级校验清单（BACKUP_CONFIG.json、BACKUP_METADATA.json、SOURCE/CURRENT_HASH_MANIFEST.tsv、EXCLUSION_MANIFEST.tsv、KEY_HASH_VERIFICATION.tsv、RESTORE_VERIFICATION.*、ROLLING_SYNC_LOG.ndjson），无 `GCOS_BACKUP_<时间戳>` 目录；未删除任何历史备份或目标文件；未新建第二份完整备份。
- 说明：本报告本身以及 `SHA256SUMS.txt`、`BASELINE_LOCK_REPORT.md` 的本次校正写入后，还会执行一次增量 sync 以纳入这些收尾文档；最终数据一律以 `I://GCOS//ROLLING_BACKUP_20261216//last_sync_result.json` 与 `verify` 输出为准。
