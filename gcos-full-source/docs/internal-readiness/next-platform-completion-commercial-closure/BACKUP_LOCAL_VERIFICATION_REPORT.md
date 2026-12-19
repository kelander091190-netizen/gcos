# BACKUP_LOCAL_VERIFICATION_REPORT — I 盘本地只读核验

- 任务书 §6：不根据 GitHub 报告推测磁盘状态，由 WorkBuddy 在本地实际检查 `<BACKUP_ROOT>\CURRENT`。
- 执行：2026-12-18（+08），只读 `os.walk` + 元数据/日志读取；未写 I 盘、未删任何暂存目录、未新建备份。

## 1. 实测 vs 任务书提供数据（逐项一致）
| 项 | 任务书数据 | 本地实测 | 结论 |
|---|---:|---:|---|
| `CURRENT` 文件数 | 67,443 | **67,443** | 一致 |
| `CURRENT` 总字节 | 2,686,805,982 | **2,686,805,982** | 一致 |
| 新增 | 24 | 24 | 一致 |
| 修改 | 73 | 73 | 一致 |
| 复制文件 | 97 | 97 | 一致 |
| 增量字节 | 1,565,344 | 1,565,344 | 一致 |
| keyHash | 44/44 | 44/44 | 一致 |
| restoreSample | 35/35 | 35/35 | 一致 |
| manifestHash | `0c1e02be…` | `CURRENT_HASH_MANIFEST.tsv` SHA-256 `0c1e02be61553f41…` | 一致 |

## 2. 元数据与校验文件（实测 SHA-256 前 16）
- `BACKUP_METADATA.json`：1,082 B，`d2e2674653c90643`；`lastUpdatedAt=2026-12-17T20:33:51+08:00`、`includedFiles=67443`、`includedBytes=2686805982`、`singleRollingBackup=true`、`retention=1`。
- `CURRENT_HASH_MANIFEST.tsv`：11,555,460 B，`0c1e02be61553f41`。
- `KEY_HASH_VERIFICATION.tsv`：8,264 B，`417cd388beb54d6c`（44/44）。
- `RESTORE_VERIFICATION.json`：355 B，`b37bce6c5cc4b706`（35/35，`verifiedAt=2026-12-17T20:33:51+08:00`）。
- `ROLLING_SYNC_LOG.ndjson`：4,322 B，末两行均为 `INCREMENTAL_SYNC_PASS`（`19:47:37` 与 `20:35:02`，后者即上表数据）。

## 3. 历史失败与暂存目录（如实保留）
- 日志中仍有历史 `INCREMENTAL_SYNC_FAILED_ROLLED_BACK`（`2026-12-17T14:52:28+08:00`，因并发改写文件触发 `size mismatch`，`appliedBeforeFailure=17, rollbackErrors=[]`）；其后重试 PASS。**未删除、未改写该记录**。
- 暂存目录实际存在且位于备份根**之外**：`<BACKUP_ROOT>_STAGING_LEFTOVER_20261217`、`<BACKUP_ROOT>_STAGING_LEFTOVER_20261217B`、`<BACKUP_ROOT>_STAGING_LEFTOVER_20261217C`；`<BACKUP_ROOT>` 根内无 `.staging`/`.restore_tmp`。按任务书**不得清理**，本轮未动。
- `<BACKUP_ROOT>` 根仅 `CURRENT/` + 元数据/日志，无 `GCOS_BACKUP_*` 完整备份目录，无第二份完整副本。

## 4. 结论
`BACKUP_STATUS: PASS`（本地实测与任务书数据逐项一致，verify 9 项全 true）。历史失败与暂存目录如实保留；本轮未执行任何备份写入或删除。
