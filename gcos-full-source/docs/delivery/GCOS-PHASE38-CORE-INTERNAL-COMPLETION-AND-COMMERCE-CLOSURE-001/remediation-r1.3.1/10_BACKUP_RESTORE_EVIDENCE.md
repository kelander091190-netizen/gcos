# 10 — 备份完整性与恢复抽样证据

## 1. 备份硬门

源码修改前完成独立安全备份（任务书强制要求），配置：

```text
E:/AI智能/2026-11-27-22-41-29/GCOS_BACKUP_SYSTEM/rolling_config_R1_3_1_SAFETY_D.json
```

- sourceRoot：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`
- backupRoot：`I:/GCOS_R1_3_1_SAFETY_20261220D`
- 模式：单份滚动增量（SINGLE_ROLLING_INCREMENTAL），retention=1
- 实现：direct-write（无 `os.replace`，无 staging 发布，无删除）

## 2. Bootstrap 结果

```json
{
  "status": "PASS",
  "type": "BOOTSTRAP_DIRECT",
  "at": "2026-12-20T07:24:03+08:00",
  "includedFiles": 34650,
  "includedBytes": 2415807720,
  "excludedFiles": 81098,
  "excludedBytes": 16471668731,
  "copiedFiles": 34650,
  "copiedBytes": 2415807720,
  "keyHash": "44/44",
  "restoreSample": "35/35",
  "verify": {
    "manifest": { "result": "PASS", "checked": 34650, "mismatches": [] },
    "actualCount": 34650,
    "actualBytes": 2415807720,
    "manifestRows": 34650,
    "countMatchesManifest": true,
    "bytesMatchesManifest": true,
    "keyOk": 44,
    "keyBad": 0,
    "single": { "result": "PASS", "backupDirs": ["CURRENT"], "unexpected": [] }
  }
}
```

## 3. 独立 verify 结果

```json
{
  "status": "PASS",
  "at": "2026-12-20T07:25:07+08:00",
  "manifestRows": 34650,
  "badManifestRows": 0,
  "duplicateRows": 0,
  "actualFilesInCurrent": 34650,
  "actualBytesInCurrent": 2415807720,
  "manifestHash": "2d0ee3847bb5b6982d7d1fb1f87f0ed1654e7c08fe706d459a1d3654f0e2830d",
  "keyHash": "44/44",
  "restoreSample": "35/35",
  "single": { "result": "PASS", "backupDirs": ["CURRENT"], "unexpected": [] }
}
```

独立 verify 在 bootstrap 完成后由独立流程执行，全部 checks 为 true：manifest_rows_valid、source_current_manifest_identical、manifest_sha_pass、count_matches、bytes_matches、key_hash_all_pass、restore_sample_35_35、single_backup_audit、metadata_matches。

## 4. 恢复抽样

- restore sample：35/35 PASS。
- key files：44/44 哈希一致。
- 未关闭 safe-delete guard；未强删历史备份或历史 CURRENT。

## 5. 证据

- `evidence/backup_bootstrap_r1_3_1.log`
- `evidence/backup_verify_r1_3_1.log`
