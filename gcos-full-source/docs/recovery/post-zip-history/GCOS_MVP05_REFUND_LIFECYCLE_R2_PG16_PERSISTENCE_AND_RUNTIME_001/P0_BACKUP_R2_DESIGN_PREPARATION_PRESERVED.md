# P0_BACKUP_R2.md

## R2 设计准备收尾 P0 非破坏性备份

- 备份 ID：`GCOS_BACKUP_20261203_163224`
- 路径：`<BACKUP_ROOT>/GCOS_BACKUP_20261203_163224`
- 模式：`--no-prune` / `NON_DESTRUCTIVE` / `PRUNE_SKIPPED`
- 临时配置：`GCOS_BACKUP_SYSTEM/TEMP_CONFIG_REFUND_R2_20261203.json`
- 会话逐字记录静态快照：`I:/.btmp/WB_SNAPSHOT_R2`（避免主会话 jsonl 持续写入造成复制竞态）
- staging root：`I:/s`（短路径，规避 Windows 长路径问题）

### 执行结果

```text
file_count      14430
total_bytes     1811042107
zip_count       22
crc             PASS
restore_sample  12/12 PASS / 0 mismatches
missing_files   []
prune           PRUNE_SKIPPED / deleted=[]
EXIT            0
```

### 发布后验证

```text
backup_id             GCOS_BACKUP_20261203_163224
checked               14430
mismatches            []
generated_checked    7
generated_mismatches  []
critical_files        all true
result                PASS
EXIT                  0
```

### 覆盖内容

- R2 设计准备 10 份交付文件与 SHA 清单。
- R2 只读核验脚本与日志。
- R1 最终源码、测试、报告与 SHA 证据。
- G0 / Founder Decision Archive / Refund Design Proposal 历史证据。
- 工作区记忆与项目全量源码。
- 会话逐字记录静态快照与相关会话。

本备份未删除、移动、覆盖任何历史备份。
