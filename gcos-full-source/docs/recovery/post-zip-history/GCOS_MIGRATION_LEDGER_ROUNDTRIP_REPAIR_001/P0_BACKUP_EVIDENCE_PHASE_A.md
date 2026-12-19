# P0 备份证据 — 阶段 A 完成

**任务编号：** `GCOS-MIGRATION-LEDGER-ROUNDTRIP-REPAIR-001`  
**备份编号：** `GCOS_BACKUP_20261202_030245`  
**备份模式：** `NON_DESTRUCTIVE (--no-prune)`  

---

## 1. 备份结果

```text
BACKUP DATA VERIFICATION PASS — AUDIT LOG APPEND INCOMPLETE
```

| 项目 | 值 |
|---|---|
| 备份编号 | `GCOS_BACKUP_20261202_030245` |
| 备份路径 | `<BACKUP_ROOT>/GCOS_BACKUP_20261202_030245` |
| 文件数量 | 10,450 |
| 总字节数 | 980,491,675 |
| ZIP 文件数量 | 22 |
| 逐文件 SHA-256 校验 | 10,450 / 10,450 PASS |
| ZIP CRC / testzip | 22 / 22 PASS |
| 恢复抽样 | 12 / 12 PASS，0 mismatch |
| 关键文件完整性 | PASS |
| 缺失源文件 | 无 |
| 保留模式 | 非破坏性，未删除/移动/覆盖旧备份 |

---

## 2. 审计日志追加异常

备份程序在 `append_log()` 阶段再次抛出已知 `PermissionError`：

```text
PermissionError: [Errno 13] Permission denied: '<BACKUP_ROOT>\\_backup_system\\backup_log.ndjson'
```

该异常发生在备份数据复制、SHA 校验、CRC 校验和恢复抽样完成之后。按既有口径记录为：

```text
BACKUP DATA VERIFICATION PASS — AUDIT LOG APPEND INCOMPLETE
```

未重试、未修改账本、未删除任何备份。

---

## 3. 会话稳定快照

备份前刷新短路径快照：

```text
I:/.gcos_mlr_snap/WORKBUDDY_CURRENT/1e16c140-4afd-480b-8f3d-5119c130c4eb.jsonl
SHA-256: 16bb1a6b09cb43797e968da50e8eec648ea2bfbb18071d7b8c947a9d52a37677
```

备份配置使用：

```text
staging_root = I:/.s11
TMPDIR/TEMP/TMP = I:/.btmp
```

---

## 4. 本轮备份范围说明

备份包含 successor V2 控制文件、生成器、状态机、执行器、校验器、测试、权威状态索引、派生账本、离线证据、独立复审报告及本目录阶段 A 交付物。

`P0_BACKUP_EVIDENCE_PHASE_A.md` 与更新后的 `DELIVERY_SHA256.txt` 在备份完成后写入/更新，不声称已包含在本次备份内部。

---

## 5. 声明

```text
旧控制文件、旧 harness、旧派生账本、旧校验器、冻结 Migration 均未修改。
未连接数据库/Redis/生产环境。
未执行 SQL/DDL/DML/UP/DOWN/Migration。
阶段 A 判定：PASS WITH NON-BLOCKING FINDINGS。
阶段 B：NOT AUTHORIZED。
```
