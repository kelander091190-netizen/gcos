# P0 备份证据 — 阶段 B 授权包

**性质：** 补充证据文件，不属于任务书列明的 9 项必交交付物。  
**备份编号：** `GCOS_BACKUP_20261202_045037`  
**备份模式：** `NON_DESTRUCTIVE (--no-prune)`

---

## 1. 备份结果

```text
BACKUP DATA VERIFICATION PASS — AUDIT LOG APPEND INCOMPLETE
```

| 项目 | 值 |
|---|---|
| 备份编号 | `GCOS_BACKUP_20261202_045037` |
| 备份路径 | `<BACKUP_ROOT>/GCOS_BACKUP_20261202_045037` |
| 文件数量 | 10,471 |
| 总字节数 | 992,006,375 |
| ZIP 文件数量 | 22 |
| 逐文件 SHA-256 校验 | 10,471 / 10,471 PASS |
| ZIP CRC / testzip | 22 / 22 PASS |
| 恢复抽样 | 12 / 12 PASS，0 mismatch |
| 缺失源文件 | 无 |
| 保留模式 | 非破坏性，未删除/移动/覆盖旧备份 |

权威报告：`<BACKUP_ROOT>/GCOS_BACKUP_20261202_045037/GCOS_BACKUP_REPORT.md`。

---

## 2. 审计日志追加异常

备份程序在 `append_log()` 阶段抛出已知 `PermissionError`：

```text
PermissionError: [Errno 13] Permission denied: '<BACKUP_ROOT>\\_backup_system\\backup_log.ndjson'
```

该异常发生在数据复制、SHA 校验、CRC 校验、恢复抽样全部完成之后。按既有口径记录，不重试、不修改账本、不删除备份。

---

## 3. 会话稳定快照

```text
短路径: I:/.gcos_pb_snap/WORKBUDDY_CURRENT
会话文件: 1e16c140-4afd-480b-8f3d-5119c130c4eb.jsonl
SHA-256: f626d4f542b48e4070db5a2a9fa5f346aaac5f023df0c8eaf68538c7acf76588
staging_root: I:/.s18
TMPDIR/TEMP/TMP: I:/.btmp
配置: GCOS_BACKUP_SYSTEM/TEMP_CONFIG_PHASEB_AUTH_20261202_0449.json
```

四路会话快照均使用短路径 `I:/.gcos_pb_snap/`，避免 Windows 长路径与当前会话竞态。

---

## 4. 时间边界

本证据文件在备份完成后写入，因此**不声称已包含在上述备份内部**。9 项必交交付物与 `SHA256_MANIFEST.txt` 均在备份前完成并已纳入备份。

---

## 5. 声明

```text
未连接 PostgreSQL/Redis。
未执行 SQL/DDL/DML/Migration。
未修改源码、控制文件、数据库结构或历史记录。
未删除、覆盖或清理任何备份。
PHASE B REAL DATABASE ROUNDTRIP: NOT AUTHORIZED
FINAL STATUS: READY WITH CONDITIONS
```
