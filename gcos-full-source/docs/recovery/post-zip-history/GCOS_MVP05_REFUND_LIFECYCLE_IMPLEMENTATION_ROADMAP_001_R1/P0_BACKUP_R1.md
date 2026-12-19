# P0_BACKUP_R1.md

## R1 收尾 P0 非破坏性备份

- 备份 ID：`GCOS_BACKUP_20261203_160723`
- 路径：`<BACKUP_ROOT>/GCOS_BACKUP_20261203_160723`
- 模式：`--no-prune` / `NON_DESTRUCTIVE` / `PRUNE_SKIPPED`
- 临时配置：`GCOS_BACKUP_SYSTEM/TEMP_CONFIG_REFUND_R1_20261203.json`
- 会话逐字记录静态快照：`I:/.btmp/WB_SNAPSHOT_R1`（避免主会话 jsonl 持续写入造成复制竞态）
- staging root：`I:/s`（短路径，规避 Windows 长路径问题）

### 执行结果

```text
file_count      14375
total_bytes     1797978945
zip_count       22
crc             PASS
restore_sample  12/12 PASS / 0 mismatches
missing_files   []
prune           PRUNE_SKIPPED / deleted=[]
EXIT            0
```

### 发布后验证

```text
backup_id             GCOS_BACKUP_20261203_160723
checked               14375
mismatches            []
generated_checked    7
generated_mismatches  []
critical_files        all true
result                PASS
EXIT                  0
```

日志：

- `GCOS_BACKUP_SYSTEM/BACKUP_EXECUTION_REFUND_R1.log`
- `GCOS_BACKUP_SYSTEM/BACKUP_VERIFY_REFUND_R1.log`

本备份未删除、移动、覆盖任何历史备份。
