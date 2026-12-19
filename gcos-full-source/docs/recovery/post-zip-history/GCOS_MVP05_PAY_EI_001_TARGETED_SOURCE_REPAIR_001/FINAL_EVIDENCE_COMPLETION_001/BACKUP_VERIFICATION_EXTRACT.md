# P0 备份验证结果提取

来源：
- `../P0_BACKUP_RUN.log`（运行日志，SHA-256 `afaaf3e5258901d31c074656b3ba8558e2ca3659b678f8e5a6838382b7e466fe`）
- `../BACKUP_RESULT.md`（结果摘要，SHA-256 `20c05c2d808781e581f20e143f628d8a976bdfaa4cc67d1589ee8e4c2c53bb19`）

本文件仅提取原始结果，不执行新备份，不删除旧备份。

## 1. 备份身份与模式

```text
BACKUP_ID: GCOS_BACKUP_20261202_210717
PATH: <BACKUP_ROOT>/GCOS_BACKUP_20261202_210717
MODE: NON_DESTRUCTIVE / --no-prune
non_destructive: true
```

## 2. 验证结果

| 项目 | 原始值 | 判定 |
|---|---:|---|
| file_count | 13414 | 已记录 |
| total_bytes | 1562289430 | 已记录 |
| zip_count | 22 | 已记录 |
| crc | PASS | PASS |
| restore_sample.sampled | 12 | 已记录 |
| restore_sample.verified | 12 | PASS |
| restore_sample.mismatches | 0 | PASS |
| restore_sample.result | PASS | PASS |
| missing_files | 0 | PASS |
| prune.action | PRUNE_SKIPPED | PASS |
| prune.deleted | 0 | PASS |

## 3. 证据纳入确认

备份中已确认存在本轮证据目录中以下文件的两个独立 bucket 副本：

- `FOUNDER_APPROVAL_REGISTRATION.md`
- `PRE_REPAIR_BASELINE.md`
- `PG16_PAY_EI_001_TARGETED_REVALIDATION.js`
- `PG16_TARGETED_REVALIDATION_FIRST_ATTEMPT.log`
- `PG16_TARGETED_REVALIDATION.log`
- `OFFLINE_VALIDATION.log`
- `FINAL_ACCEPTANCE_REPORT.md`
- `EVIDENCE_INDEX.md`
- `STATUS.md`
- `P0_BACKUP_CONFIG_SHORT.json`
- `P0_BACKUP_RUN.log`

## 4. 边界

- 本轮未重新执行备份。
- 未删除任何旧备份。
- `SHA256_MANIFEST.txt` 在备份后生成，因此不在该备份快照内；该事实已由 `BACKUP_RESULT.md` 明确记录。
- 本补充证据目录中的新文件不在 `GCOS_BACKUP_20261202_210717` 快照内；本轮未获授权执行新备份，也未擅自执行。
