# 10 — 备份、验证与隔离恢复演练

## 1. 硬门执行顺序

本轮遵守“备份 verify PASS 前源码冻结”：

1. 检查当前工作区与最近备份。
2. 第一版备份配置启动 bootstrap。
3. 第一版失败，未清理历史备份，未改 manifest。
4. 新建第二版配置，日志目录移出 sourceRoot。
5. 第二版 bootstrap PASS。
6. 独立 verify PASS。
7. 才解除源码冻结并继续工程工作。

## 2. 第一版失败

配置：`rolling_config_R1_1_SAFETY.json`  
目标：`I:/GCOS_R1_1_SAFETY_20261219`

失败原因：日志 `backup_bootstrap.log` 写在 sourceRoot 内的 evidence 目录，bootstrap 扫描期间文件大小变化。

```text
RuntimeError: size mismatch ... backup_bootstrap.log: expected=153 actual=257
```

处理：

- 复制失败日志到 `evidence/backup_bootstrap_FAILED_in_source.log`。
- 从 source evidence 中移除正在写入的日志。
- 未清理失败备份目录，未覆盖 `I:\GCOS\CURRENT`。

## 3. 第二版成功

配置：`rolling_config_R1_1_SAFETY_B.json`  
目标：`I:/GCOS_R1_1_SAFETY_20261219B`  
日志目录：`E:/AI智能/2026-11-27-22-41-29/GCOS_BACKUP_SYSTEM/R1_1_SAFETY_BACKUP_20261219B`（sourceRoot 外）

关键结果：

| 指标 | 值 |
|---|---|
| includedFiles | 34,487 |
| includedBytes | 2,406,592,000 |
| excludedFiles | 76,509 |
| keyHash | 44/44 |
| restoreSample | 35/35 |
| manifest | PASS |
| actual count / bytes / metadata | PASS |
| single backup structure | PASS |
| bootstrap elapsed | 2474.3s |

独立 verify：`VERIFY_B_EXIT=0`，`manifestHash=97e088d583b8eeec2f6a83a06a84ebdef070315616febc1a9dce31305fa17c0f`。

日志：

- `evidence/backup_bootstrap_FAILED_in_source.log`
- `evidence/backup_bootstrap_B.log`
- `evidence/backup_verify_B.log`

## 4. 隔离恢复演练

脚本：`evidence/run_restore_drill.py`  
恢复源：`I:/GCOS_R1_1_SAFETY_20261219B/CURRENT`  
目标隔离目录：`E:\AI智能\2026-11-27-22-41-29\GCOS_R1_1_RESTORE_DRILL_20261219B`

演练内容：

- 从 `RESTORE_VERIFICATION.tsv` 读取固定 35 文件样本。
- 从 backup CURRENT 复制到全新隔离目录。
- 对 source-at-backup-time、backup CURRENT、restored copy 做三方 SHA-256 比对。
- 不删除任何文件；目标目录保留作为证据。

结果：

```text
RESTORE_DRILL result=PASS files=35 bytes=1214553 pass=35 fail=0
RESTORE_DRILL_EXIT=0
```

报告：

- `evidence/restore_drill_result.json`
- `evidence/restore_drill_result.tsv`

## 5. 备份完整性结论

**BACKUP_INTEGRITY：PASS**  
**RESTORE_DRILL：PASS**

未创建第二份全量滚动备份；恢复演练只复制 35 文件样本到隔离目录，符合单份滚动增量备份规则。
