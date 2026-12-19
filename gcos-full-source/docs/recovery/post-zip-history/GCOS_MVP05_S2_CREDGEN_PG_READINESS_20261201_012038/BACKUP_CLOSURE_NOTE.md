# PostgreSQL 就绪评估 — 强制收尾备份补充说明

- 任务编号：`GCOS-MVP05-S2-CREDGEN-POSTGRES-READINESS-ASSESSMENT-001`
- 备份制度：`GCOS-PERMANENT-BACKUP-POLICY-001`（P0 / PERMANENT / MANDATORY）
- 最终快照：`<BACKUP_ROOT>/GCOS_BACKUP_20261201_014147`
- 最终结论：

```text
BACKUP PASS — WITH KNOWN LOG APPEND FAILURE
```

---

## 1. 发布快照核验

官方备份程序 `gcos_backup.py backup --no-prune` 已发布快照 `GCOS_BACKUP_20261201_014147`。核验结果：

| 项目 | 结果 |
|---|---|
| `GCOS_BACKUP_REPORT.md` | 存在；状态 `BACKUP PASS` |
| `manifests/FILE_MANIFEST.csv` | 存在；7,754 行文件记录 |
| `manifests/BACKUP_META.json` | 存在；`status=PASS`；`non_destructive_mode=true` |
| `manifests/RESTORE_SAMPLE.json` | 存在；`sampled=12`、`verified=12`、`mismatches=[]`、`result=PASS` |
| `manifests/SOURCE_INDEX.json` | 存在 |
| `manifests/GENERATED_FILE_SHA256.csv` | 存在 |
| `restore_instructions/RESTORE.md` | 存在 |
| `conversations/CONVERSATION_INDEX.md` | 存在 |
| 逐文件 SHA-256 | 7,754 / 7,754 复制后复核一致 |
| ZIP 校验 | 22 个 ZIP；CRC32 与 `zipfile.testzip()` 全部 `testzip=OK` |
| 缺失源文件 | 报告记载“无” |
| 本任务新增评估文件 | 7 个文件源/快照 SHA 全部 MATCH |
| 旧备份 | 未删除、未移动、未重命名、未覆盖 |

快照统计：

```text
file_count=7754
total_bytes=586918881
zip_count=22
non_destructive_mode=true
```

---

## 2. 前三次官方包装脚本尝试（未发布快照）

按永久备份制度，本轮首先尝试官方包装脚本 `RUN_BACKUP.cmd`。三次均未发布快照，具体问题如下：

1. **第一次**：复制阶段 `FileNotFoundError: [WinError 3]`。随后以只读枚举与逐文件复制诊断 7,749 个文件，均可复制，诊断副本 `COPY_ALL_OK 7749`；诊断临时目录已清理。
2. **第二次**：复制阶段在瞬时 `tool-results/chatcmpl-tool-*.txt` 处发生竞态；该源文件随后消失，复核 `copy2` 返回 `FileNotFoundError [WinError 2]`。脚本异常清理阶段又触发 safe-delete 批量确认拦截，未删除任何文件。
3. **第三次**：当前会话逐字 `*.jsonl` 在复制与 SHA 复核之间继续追加，触发 `RuntimeError: copy hash mismatch`。

三次失败均保留现场日志/临时目录，未先删除旧备份，未将失败快照冒充成功。

---

## 3. 稳定会话快照与最终成功尝试

为避免改变备份范围，先固定四个会话源目录的瞬时状态，再使用**官方备份程序**执行备份：

- 官方 `GCOS_BACKUP_SYSTEM/config.json` **未修改**；
- 仅新增临时配置 `BACKUP_TEMP_CONFIG.json`，把四个 conversation source 的 `path` 指向稳定快照，并将 `staging_root` 改为 `I:/.stg`；
- 稳定快照逐文件清单见 `BACKUP_SNAPSHOT_MANIFEST.txt`：
  - `conversation_current`: 800 files copied / 0 skipped
  - `conversation_related`: 1 file copied / 0 skipped
  - `conversation_automation`: 19 files copied / 0 skipped
  - `conversation_other_sessions`: 1 file copied / 0 skipped
- 最终备份命令等价于官方包装脚本调用，但使用上述临时配置并带 `--no-prune`。

稳定快照保留在 `I:/.gcos_snap/`，其清单与临时配置已随备份进入快照。未删除任何既有备份或原始会话文件。

---

## 4. 已知账本追加失败

快照本体已发布且 `BACKUP_META.json` 状态为 `PASS`，但最后追加 `<BACKUP_ROOT>/_backup_system/backup_log.ndjson` 时失败：

```text
PermissionError: [Errno 13] Permission denied:
<BACKUP_ROOT>\_backup_system\backup_log.ndjson
```

复核：`backup_log.ndjson` 中未出现 `GCOS_BACKUP_20261201_014147` 记录。按既有处置规则，未重试、未删除旧备份、未修改账本文件。结论为：

```text
SNAPSHOT PASS — LOG APPEND FAILED
```

---

## 5. 残留临时目录

失败的官方包装脚本在原 staging 根目录下留下多个未发布 staging 目录；其中本轮相关的是：

- `<BACKUP_ROOT>/.staging/GCOS_BACKUP_20261201_013955`
- `<BACKUP_ROOT>/.staging/GCOS_BACKUP_20261201_014100`

由于 safe-delete 批量确认拦截，本轮**未执行删除**。这些目录不是发布快照，不作为恢复目标；清理须创始人逐项授权。

---

## 6. 停止声明

本补充证据只记录备份执行与核验事实。未连接 PostgreSQL，未执行 SQL/Migration，未修改源码或凭证，未修改官方备份配置，未删除任何旧备份或临时目录。
