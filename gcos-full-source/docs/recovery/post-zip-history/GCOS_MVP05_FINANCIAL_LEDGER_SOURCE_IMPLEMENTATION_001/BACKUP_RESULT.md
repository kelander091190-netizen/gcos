# P0 备份结果

配置：`TEMP_CONFIG_FINANCIAL_LEDGER_FINAL_GATE.json`  
策略：`GCOS-PERMANENT-BACKUP-POLICY-001` / NON_DESTRUCTIVE / `--no-prune`

## 备份

```text
backup_id: GCOS_BACKUP_20261203_005341
path: <BACKUP_ROOT>\GCOS_BACKUP_20261203_005341
file_count: 11,495
total_bytes: 1,581,637,464
zip_count: 22
crc: PASS
restore_sample: 12/12 PASS
missing_files: 0
prune: PRUNE_SKIPPED
```

## 验证

```text
checked: 11,495
mismatches: []
generated_checked: 7
generated_mismatches: []
critical_files: 8/8 true
result: PASS
```

原始数据：

- `P0_BACKUP_FINAL_GATE.log`
- `P0_BACKUP_VERIFY_FINAL_GATE.log`

首次尝试因短路径 staging 目录名过长，在 260 字符目标路径处触发 `WinError 3`；未删除任何文件，随后改用更短 staging `I:/.b` 成功。当前会话快照使用短路径 `I:/.fg_snap_20261203/WORKBUDDY_CURRENT`，临时目录 `I:/.btmp`。

本轮未删除、未 prune 任何历史备份。`SHA256_MANIFEST.txt` 在本次备份结果写入后重新生成；如清单文件在备份后被刷新，其内容仍由本目录的 SHA 校验覆盖。
