# ROLLING_BACKUP_REPORT — 唯一滚动备份（任务书第十七章）

- 备份体系：`E://AI智能//2026-11-27-22-41-29//GCOS_BACKUP_SYSTEM//gcos_rolling_sync.py` + `rolling_config.json`；目标唯一：`I://GCOS//CURRENT`；retention=1；单向增量；不传播源端删除；不新建完整备份槽；未使用 `gcos_backup.py backup`。
- 执行命令：`python gcos_rolling_sync.py sync --config rolling_config.json` → 完成后 `python gcos_rolling_sync.py verify --config rolling_config.json`。
- 本次同步结果（`ROLLING_BACKUP_20261216\last_sync_result.json`）：

| 指标 | 值 |
| --- | --- |
| type / status | INCREMENTAL / PASS |
| 同步时间 | 2026-12-16T10:30:39+08:00（耗时 551.1s） |
| 新文件 / 修改 / 修复缺失 | 117 / 7 / 0 |
| 未变化 | 59,484 |
| 源端删除未传播 | 0 |
| 实际复制 | 124 文件，1,323,988 字节（仅变化文件，临时文件 + SHA256 校验 + 单文件替换） |
| CURRENT 总量 | 59,608 文件 / 1,171,110,523 字节 |
| 排除（node_modules/.next 等） | 26,852 文件 / 9,236,760,416 字节 |
| KEY_HASH_VERIFICATION | 44/44 PASS |
| RESTORE_VERIFICATION | 35/35 PASS |
| 计数/字节与 manifest 一致 | true / true |
| 单备份审计 | backupDirs=[CURRENT]，fullBackupDirs=[]，unexpected=[] |

- verify（`evidence/backup/rolling_verify_final.json`）：status PASS，at 2026-12-16T10:31:59+08:00，全部 9 项检查 true，manifestHash `0c70e7e64585f69be46e27d88003ed2b227f53992f4a75980f3d87e77a4971f4`。
- 未创建任何 `GCOS_BACKUP_<时间戳>` 目录或第二份完整备份；未删除历史备份或目标文件；I 盘空间充足（同步前检查可用约 157G）。
- 说明：本报告写入后还将执行一次增量 sync 以纳入最终报告文档（仅新增少量 md 文件），其数据以 `last_sync_result.json` 最新记录为准。
