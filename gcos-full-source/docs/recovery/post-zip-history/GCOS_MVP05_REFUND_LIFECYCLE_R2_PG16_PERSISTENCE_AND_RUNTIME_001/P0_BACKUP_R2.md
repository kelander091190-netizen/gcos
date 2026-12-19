# P0_BACKUP_R2.md

## R2 正式实施收尾 P0 非破坏性备份

- 备份 ID：`GCOS_BACKUP_20261203_173812`
- 路径：`<BACKUP_ROOT>/GCOS_BACKUP_20261203_173812`
- 模式：`--no-prune` / `NON_DESTRUCTIVE` / `PRUNE_SKIPPED`
- 配置：`GCOS_BACKUP_SYSTEM/TEMP_CONFIG_REFUND_R2_FINAL_20261203.json`
- 会话逐字记录静态快照：`I:/.btmp/WB_SNAPSHOT_R2_FINAL`
- staging root：`I:/s`（短路径，规避 Windows 长路径问题）

### 执行结果

```text
file_count      15023
total_bytes     1848635407
zip_count       22
crc             PASS
restore_sample  12/12 PASS / 0 mismatches
missing_files   []
prune           PRUNE_SKIPPED / deleted=[] / safe_stop=false / reason=null
EXIT            0
```

### 发布后验证

```text
backup_id             GCOS_BACKUP_20261203_173812
checked               15023
mismatches            []
generated_checked    7
generated_mismatches  []
critical_files        all true
result                PASS
EXIT                  0
```

关键文件核验：

```text
GCOS_BACKUP_REPORT.md: true
manifests/FILE_MANIFEST.csv: true
manifests/SOURCE_INDEX.json: true
manifests/BACKUP_META.json: true
manifests/RESTORE_SAMPLE.json: true
manifests/GENERATED_FILE_SHA256.csv: true
restore_instructions/RESTORE.md: true
conversations/CONVERSATION_INDEX.md: true
```

### 覆盖内容

- R2 正式实施源码：PostgreSQL Refund Repository、Entitlement Revocation adapter、DI 接线与隔离构建配置。
- Migration 0025 Up/Down 与隔离 registry extension。
- PG16 102 项测试矩阵脚本、日志、JSON 结果与 schema dump。
- R2 冻结边界核验脚本与日志。
- R2 全量回归与隔离 NestJS 构建日志。
- R1、G0、创始人决策档案、退款设计提案历史证据。
- 工作区记忆、项目全量源码与审计轨迹。
- 当前会话逐字记录静态快照及相关会话。
- 设计准备阶段的历史报告副本：`FINAL_ACCEPTANCE_REPORT_DESIGN_PREPARATION_PRESERVED.md`、`SHA256_MANIFEST_DESIGN_PREPARATION_PRESERVED.txt`、`P0_BACKUP_R2_DESIGN_PREPARATION_PRESERVED.md`。

本备份未删除、移动或覆盖任何历史备份；`PRUNE_SKIPPED`。

本文件为备份后生成的说明文件；最终 `FINAL_ACCEPTANCE_REPORT.md` 与 `SHA256_MANIFEST.txt` 在本次备份完成后定稿，备份内保留的是其已归档的设计准备阶段历史版本。
