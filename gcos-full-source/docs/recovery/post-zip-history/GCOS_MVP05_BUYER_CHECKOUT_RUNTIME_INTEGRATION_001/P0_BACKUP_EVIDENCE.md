# P0 备份证据

**任务编号：** `GCOS-MVP05-BUYER-CHECKOUT-RUNTIME-INTEGRATION-001`  
**备份策略：** `GCOS-PERMANENT-BACKUP-POLICY-001`  
**模式：** `--no-prune`，仅新增，不删除、不覆盖、不清理

---

## 1. 备份结果

```text
BACKUP_ID: GCOS_BACKUP_20261202_014455
PATH: <BACKUP_ROOT>/GCOS_BACKUP_20261202_014455
FILE_COUNT: 8523
TOTAL_BYTES: 879,138,966
STATUS: PASS
NON_DESTRUCTIVE_MODE: true
RESTORE_SAMPLE: 12 sampled / 12 verified / 0 mismatches / PASS
FINAL_SHA256_CHECK: 42 OK / 0 bad
```

## 2. 竞态与长路径处理

- 当前会话 jsonl 先复制到短路径稳定快照：
  ```text
  I:/.gcos_bk_conv/1e16c140-4afd-480b-8f3d-5119c130c4eb.jsonl
  SHA-256: 1d87cbf8da753ff129b404570dcf000878edc1fd4736a1a3548cacd38e945641
  ```
- 临时配置把 `conversation_current.path` 指向该快照，`staging_root` 改为 `I:/.s5`。
- 第一次执行因默认临时目录过长触发 `WinError 3`；第二次设置：
  ```text
  TMPDIR=I:/.btmp
  TEMP=I:/.btmp
  TMP=I:/.btmp
  ```
  后备份数据验证通过。
- `backup_log.ndjson` 追加仍报 `PermissionError`。按既有统一口径记录：
  ```text
  BACKUP DATA VERIFICATION PASS — AUDIT LOG APPEND INCOMPLETE
  ```

---

## 3. 结论

```text
P0 BACKUP: PASS — DATA VERIFIED
AUDIT LOG APPEND: INCOMPLETE（已知权限问题，未修改账本）
旧备份: 未删除、未 prune、未覆盖
```
