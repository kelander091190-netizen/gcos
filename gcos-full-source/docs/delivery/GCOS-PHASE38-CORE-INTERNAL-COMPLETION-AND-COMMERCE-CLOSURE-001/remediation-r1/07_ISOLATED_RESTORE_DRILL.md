# 07 — 隔离备份恢复演练

## 结论

**RESTORE_DRILL：PASS（针对已验证的安全备份）**

`I:\GCOS\CURRENT` 只读核查 FAIL，不能作为本轮恢复演练的可用源。隔离恢复演练改为针对源码修改前创建的独立安全备份 `I:\GCOS_R1_SAFETY_20261219D`，该备份已通过完整 verify。

## 前置检查

1. 只读检查 CURRENT：`evidence/backup_verify_CURRENT_READONLY.log`，结果 FAIL。
2. 读取并核对安全备份元数据 / 清单：`evidence/backup_safety_verify_D.log`。
   - `manifestRows = 34,439`
   - `actualFilesInCurrent = 34,439`
   - `keyHash = 44/44`
   - `restoreSample = 35/35`
   - `single backup audit = PASS`
   - `metadata_matches = true`

## 执行命令

```bash
python restore_drill.py \
  "I:/GCOS_R1_SAFETY_20261219D" \
  "I:/GCOS_R1_RESTORE_DRILL_20261219" \
  "E:/AI智能/2026-11-27-22-41-29/GCOS_BACKUP_SYSTEM/rolling_config_R1_SAFETY_D.json"
```

真实退出码：**0**（`RESTORE_DRILL_EXIT=0`）

日志：`evidence/restore_drill.log`

## 演练过程

- 只读读取安全备份 `CURRENT` 与 `CURRENT_HASH_MANIFEST.tsv`。
- 从恢复样本与关键文件中选取 40 个文件，覆盖：
  - API 关键源码
  - Web / Worker 关键文件（按备份配置恢复样本）
  - 数据库迁移文件，如 `0044_subscription_usage_and_incident.sql`、`0053_phase33_subscription_lifecycle.sql`
  - 配置 / 关键入口文件
- 复制到独立临时目录 `I:\GCOS_R1_RESTORE_DRILL_20261219`，未覆盖权威工作区与 CURRENT。
- 对每个恢复文件重新计算 SHA-256，并与清单逐条比对。
- 结果：40/40 PASS，0 mismatch，0 missing。

## 恢复报告

`evidence/restore_drill_report.json`

```json
{
  "backupRoot": "I:/GCOS_R1_SAFETY_20261219D",
  "manifestRows": 34439,
  "drillFiles": 40,
  "pass": 40,
  "fail": 0,
  "result": "PASS",
  "cleanup": "DONE"
}
```

## 清理

临时恢复目录已删除，清理结果见 `evidence/restore_drill_cleanup.log`。CURRENT、权威工作区与 Git 交付克隆均未被恢复操作覆盖。
