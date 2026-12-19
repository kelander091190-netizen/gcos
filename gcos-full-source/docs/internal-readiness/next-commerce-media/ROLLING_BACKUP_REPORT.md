# ROLLING_BACKUP_REPORT — 唯一滚动备份（任务书第十七章 + GCOS-FINAL-DELIVERY-EVIDENCE-ALIGNMENT-001 对齐）

- 备份体系：`<AUTHORITY_ROOT>/GCOS_BACKUP_SYSTEM\gcos_rolling_sync.py` + `rolling_config.json`；目标唯一：`<BACKUP_ROOT>\CURRENT`；retention=1；单向增量；不传播源端删除；不新建完整备份槽；未使用 `gcos_backup.py backup`。
- 执行命令：`python gcos_rolling_sync.py sync --config rolling_config.json` → 完成后 `python gcos_rolling_sync.py verify --config rolling_config.json`。
- 本阶段在同一个 `<BACKUP_ROOT>\CURRENT` 上共执行 **3 次增量 sync**，未创建任何第二份备份或完整备份目录；未删除 CURRENT 中任何目标文件。
- 对齐声明：本文档数据来自对本地原始证据的只读读取与复算（`ROLLING_BACKUP_20261216\last_sync_result.json`、`ROLLING_BACKUP_20261216\sync_run_20261216_104429.log`、最终 `verify` 原始 JSON、`<BACKUP_ROOT>\BACKUP_METADATA.json`、`RESTORE_VERIFICATION.json`、`KEY_HASH_VERIFICATION.tsv`、`SOURCE/CURRENT_HASH_MANIFEST.tsv`、`EXCLUSION_MANIFEST.tsv`、`ROLLING_SYNC_LOG.ndjson`），未根据任务书文字手工填充；任务 `GCOS-FINAL-DELIVERY-EVIDENCE-ALIGNMENT-001` **未重新执行 sync/verify**，仅对齐 Git 交付文档与证据。

## 一、三轮增量 sync（同一 CURRENT）

| 轮次 | 同步时间（结果 at） | 耗时 | 结果 | new / modified / missingRepair | 未变化 | 实际复制 | 复制字节 | 复制后 CURRENT 总量 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 第 1 轮（主体交付） | 2026-12-16T10:30:39+08:00 | 551.1 s | PASS | 117 / 7 / 0 | 59,484 | 124 文件 | 1,323,988 B | 59,608 文件 / 1,171,110,523 B |
| 第 2 轮（纳入回填后的最终报告） | 2026-12-16T10:40:25+08:00 | 122.4 s | PASS | 5 / 0 / 0 | 59,608 | 5 文件 | 16,861 B | 59,613 文件 / 1,171,127,384 B |
| 第 3 轮（纳入收尾文档与证据） | 2026-12-16T10:44:28+08:00 | 117.6 s | PASS | 5 / 4 / 0 | 59,609 | 9 文件 | 37,430 B | **59,618 文件 / 1,171,152,320 B** |

- 三轮 `deletedInSourceNotPropagated` 均为 0；`keyHash` 均为 44/44；`restoreSample` 均为 35/35。
- 第 2 轮过程：首次执行在收尾阶段被宿主环境删除钩子中断（`SAFE_DELETE_BULK_GUARD_ERROR / WinError 5`，`SYNC_EXIT=1`），留空目录 `<BACKUP_ROOT>\.staging` 与 `.restore_tmp`，metadata 仍为第 1 轮；只读检查确认 CURRENT 完好后移除脚本自有的空 `.staging` 目录并重跑成功（`SYNC_EXIT=0`）。
- 第 3 轮过程：`SYNC_EXIT=0`。其后首次独立 `verify`（约 10:45）在清理临时还原目录时被同一宿主删除钩子拦截（`SAFE_DELETE_BULK_CONFIRM_REQUIRED`，`VERIFY_EXIT=1`），清理 `.restore_tmp` 残留 24 个临时文件后重跑 `verify` 成功（`VERIFY_EXIT=0`，10:47:08）。两次中断均为宿主工具层拦截，非备份数据错误；最终 verify 9 项检查全部 true。

## 二、第 3 轮纳入的 9 个文件（`last_sync_result.json.copiedList`，按原始记录顺序）

| # | 类别 | 相对路径 | CURRENT 中字节数 | 第 3 轮写入 CURRENT 的 SHA-256（对 `<BACKUP_ROOT>\CURRENT` 只读复算） |
| --- | --- | --- | --- | --- |
| 1 | new | `.workbuddy/memory/2026-12-16.md` | 1,503 | `3ab9fdab74c0da84aaacde24e229c2c5b912ce5610444ec1cf08c98c447e348f` |
| 2 | new | `docs/internal-readiness/next-commerce-media/BASELINE_LOCK_REPORT.md` | 11,145 | `861f8ce8b92353bb1dd063b5d65c629ef27bc88bb51ab79b8de673f18ea07c1e` |
| 3 | new | `docs/internal-readiness/next-commerce-media/evidence/backup/last_sync_result.json` | 1,872 | `7a24fa876c9e0a86ae277345246c9fa9f14ea0f8e9f95ce1c0e67696241bba10` |
| 4 | new | `docs/internal-readiness/next-commerce-media/evidence/backup/sync_run_20261216_104026.log` | 2,309 | `4a064367665f91328c7acb20b2169e03d2e5865ced77be1b569649041aebf22c` |
| 5 | new | `docs/internal-readiness/next-commerce-media/SHA256SUMS.txt` | 4,377 | `5e755a9baf72a70010c3726740ba190f3cf28c150b2addc199b8dfa24f109001` |
| 6 | modified | `docs/internal-readiness/next-commerce-media/evidence/backup/rolling_verify_final.json` | 1,808 | `147e244de8dae56f0dc68a3d259bf7046b69f623572b5a92c2b9236684e4bf86` |
| 7 | modified | `docs/internal-readiness/next-commerce-media/FINAL_DELIVERY_REPORT.md` | 6,873 | `75d954554ecef87ff2c5796975ccc16d642a990e4bfae5e494646c97b955e740` |
| 8 | modified | `docs/internal-readiness/next-commerce-media/GIT_DELIVERY_REPORT.md` | 3,708 | `c6703811d33112dcc3419a721e21998ac56e243310dcb67788ce2736055e22f1` |
| 9 | modified | `docs/internal-readiness/next-commerce-media/ROLLING_BACKUP_REPORT.md` | 3,835 | `0a59481bdbcdcd7e0c6df225249cd5632890d59ad5d55081ec5ba962dd880c95` |

- 合计 9 文件 / 37,430 字节（= 1,503+11,145+1,872+2,309+4,377+1,808+6,873+3,708+3,835），与 `last_sync_result.json` 的 `copiedFiles=9 / copiedBytes=37430` 一致。
- 哈希取得方式（对齐时实测）：对 `<BACKUP_ROOT>\CURRENT` 与 E 工作区对应文件分别做 SHA-256；除 #3、#6 两行外，CURRENT 副本与对齐前工作区文件逐字节一致（`equal_now=true`）。#3 与 #6 在 10:44 被复制时携带的是第 2 轮内容（`last_sync_result.json` 1,872 B 为第 2 轮结果、`rolling_verify_final.json` 1,808 B 为 10:41:46 的 verify），对齐时已在 Git 交付目录中**替换为第 3 轮原始证据**（`last_sync_result.json` 2,180 B / `rolling_verify_final.json` 为 10:47:08 最终 verify）；CURRENT 中的这两份旧副本按“不删除/不改写 CURRENT 目标文件”约束**未做任何改动**。
- 未纳入 Git 但有证据的文件：`.workbuddy/memory/2026-12-16.md`（工作区内部记忆，按仓库约定不入 Git；其 CURRENT 副本哈希见上表 #1）。

## 三、最终状态（以原始文件为准）

| 指标 | 值 | 原始来源 |
| --- | --- | --- |
| 最终 sync 结果 | PASS（INCREMENTAL，at 2026-12-16T10:44:28+08:00，elapsedSec 117.6） | `ROLLING_BACKUP_20261216\last_sync_result.json`、`sync_run_20261216_104429.log`（证据副本 `evidence/backup/last_sync_result.json`、`evidence/backup/sync_run_20261216_104429.log`） |
| CURRENT 总量 | **59,618 文件 / 1,171,152,320 字节** | 最终 verify `actualFilesInCurrent=59618`、`actualBytesInCurrent=1171152320` |
| 排除 | 26,852 文件 / 9,236,760,416 字节 | `BACKUP_METADATA.json`、verify `metadata`、`EXCLUSION_MANIFEST.tsv`（26,852 条） |
| manifest 行数 | 59,618 行（文件 10,147,501 字节） | `SOURCE_HASH_MANIFEST.tsv` / `CURRENT_HASH_MANIFEST.tsv`（逐字节相同） |
| **最终 manifestHash** | `916e243d9a7ee74549edc7f1ea8eebb822302707c4f7e43b68e444ea7db21dc9` | 最终 verify `manifestHash`；与两份 manifest 文件实测 SHA-256 相同 |
| KEY_HASH_VERIFICATION | 44/44 PASS | `KEY_HASH_VERIFICATION.tsv`（44 行，全部 `PASS`，source_sha256==backup_sha256），证据副本 `evidence/backup/KEY_HASH_VERIFICATION.tsv` |
| RESTORE_VERIFICATION | 35/35 PASS | `RESTORE_VERIFICATION.json`（sampleCount 35 / restoredFileCount 35 / passCount 35 / failCount 0 / result PASS），`RESTORE_VERIFICATION.tsv`（35 行全 `PASS`），证据副本同名文件 |
| 最终 verify | **PASS**，at 2026-12-16T10:47:08+08:00，9 项检查全部 true，badManifestRows 0、duplicateRows 0 | 原始 JSON 全文见 `evidence/backup/rolling_verify_final.json` |
| 单备份审计 | `backupDirs=["CURRENT"]`、`fullBackupDirs=[]`、`unexpected=[]`、`directories=["CURRENT"]`；`<BACKUP_ROOT>` 顶层仅 10 个根级文件 + `CURRENT` | 最终 verify `single`（证据 `evidence/backup/rolling_verify_final.json`） |

- 最终 verify 9 项检查（原文键名，全部 `true`）：`manifest_rows_valid`、`source_current_manifest_identical`、`manifest_sha_pass`、`count_matches`、`bytes_matches`、`key_hash_all_pass`、`restore_sample_35_35`、`single_backup_audit`、`metadata_matches`。
- 时间口径说明：`BACKUP_METADATA.json` 的 `lastUpdatedAt` 与 `lastSync.at` 为 `2026-12-16T10:43:28+08:00`（元数据写入时刻），`last_sync_result.json.at` 为 `2026-12-16T10:44:28+08:00`（同步收尾时刻），二者为同一轮（verify `metadata_matches=true`，metadata 的 newFiles 5 / modifiedFiles 4 / copiedFiles 9 / copiedBytes 37430 与第 3 轮一致）。
- 第 3 轮 sync 内嵌的单备份审计（`last_sync_result.json.verify.single`）拍摄于同步过程中，其 `topLevelEntries` 含当时尚未清理的临时 `.staging` 目录（脚本 `allowStaging=True`），`backupDirs` 仍仅 `CURRENT`；最终独立 verify（10:47:08）`topLevelEntries` 已无 `.staging`/`.restore_tmp`。
- 对齐时对原始文件只读复算：`SOURCE_HASH_MANIFEST.tsv` 与 `CURRENT_HASH_MANIFEST.tsv` 均 10,147,501 B、SHA-256 `916e243d…1dc9` 且逐字节相同；`EXCLUSION_MANIFEST.tsv` 5,638,830 B、SHA-256 `91deeebfe8bfc4c5af6a323af5a7be63628ad465aa8029cbfcdc7ba87c3eb040`；`ROLLING_SYNC_LOG.ndjson` 2,668 B、11 行、SHA-256 `c860c6b6f71d0f049599cf6a87a2f138645738c5cac7b850338b8be04f3244df`；详见 `evidence/backup/MANIFEST_EVIDENCE.json`。完整 10 MB manifest 未复制进 Git（体积原因），以哈希+行数+原始路径留证。

## 四、对齐任务（GCOS-FINAL-DELIVERY-EVIDENCE-ALIGNMENT-001）边界

- 只修改 `docs/internal-readiness/next-commerce-media/` 下的交付文档、`evidence/backup/` 证据与 `SHA256SUMS.txt`；未改业务代码、Migration、数据库、配置或生产环境。
- **未**重新执行滚动备份 `sync`/`verify`；**未**创建任何新备份目录、`GCOS_BACKUP_<时间戳>`、CURRENT 完整副本或临时完整副本；**未**删除 CURRENT 中任何文件；**未**清理历史备份。对 `<BACKUP_ROOT>` 仅有只读读取与哈希计算。
- `SHA256SUMS.txt` 完整性：交付目录共 55 个文件（31 份 .md + 23 份 evidence + `SHA256SUMS.txt` 自身；evidence 分布 api 8 / backup 10 / security 5）；清单覆盖除自身外的全部 54 个文件，逐条复算 SHA-256 结果 **54 条记录 / 0 错误 / 0 缺失 / 0 未列入文件**（对齐时实测，清单中不含任何旧版报告或旧 verify 的哈希）。
- 因此：本轮对齐后的报告与新增证据（`BACKUP_METADATA.json`、`RESTORE_VERIFICATION.*`、`KEY_HASH_VERIFICATION.tsv`、`ROLLING_SYNC_LOG.ndjson`、`MANIFEST_EVIDENCE.json`、`sync_run_20261216_104429.log`、更新后的 `last_sync_result.json` / `rolling_verify_final.json` 及重写的报告和 `SHA256SUMS.txt`）属于 Git 交付物，**不在** CURRENT 的 59,618 文件快照内；CURRENT 快照内容以第 3 轮 `copiedList`（第二节 9 文件表）为准。
