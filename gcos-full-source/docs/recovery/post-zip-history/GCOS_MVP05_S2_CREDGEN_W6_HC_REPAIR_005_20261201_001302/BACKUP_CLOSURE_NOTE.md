# REPAIR005 强制收尾备份记录

任务：`GCOS-MVP05-S2-CREDGEN-PUBLISH-EVIDENCE-RECOVERY-REPAIR-005`

性质：收尾备份证据补充（本文件在备份发布之后生成，故不在该快照内）。

## 结论

```text
BACKUP PASS — WITH KNOWN LOG APPEND FAILURE
```

正式快照：`<BACKUP_ROOT>/GCOS_BACKUP_20261201_003336`

## 成功快照核验

- 备份编号：`GCOS_BACKUP_20261201_003336`
- 备份时间（UTC）：`2026-11-30T16:38:09+00:00`
- 状态：`BACKUP PASS`
- 文件数：`6706`
- 总字节：`570448420`（约 544.02 MiB）
- ZIP 文件数：`22`
- ZIP CRC / `zipfile.testzip()`：`PASS`（22/22）
- 恢复抽样：`12/12 PASS`，不一致 `0`
- 清单 SHA-256：`6706/6706 PASS`
- 生成文件 SHA-256：`7/7 PASS`
- 关键文件：`8/8 存在`
- `verify` 复跑：`6706` 项 + `7` 项生成文件，`mismatches=[]`，`result=PASS`
- `index.json` 已登记该快照，状态 `PASS`
- `FILE_MANIFEST.csv` 中 REPAIR005 证据目录文件数：`110`

关键源码源端/备份端 SHA-256 对照：`4/4 MATCH`

```text
scripts/credgen/state.py
scripts/credgen/credgen.py
tests/credgen/hardcrash_worker.py
tests/credgen/test_independent_process_hard_crash.py
```

## 执行过程与两次失败（必须留痕）

1. 第一次执行 `GCOS_BACKUP_SYSTEM/RUN_BACKUP.cmd` 失败：
   ```text
   RuntimeError: copy hash mismatch
   ```
   源为本次会话正在写入的逐字 transcript `1e16c140-...jsonl`。这是已知的“复制后源端继续追加”竞态，非源码损坏。

2. 第二次重试失败：
   ```text
   FileNotFoundError: [WinError 3] 系统找不到指定的路径
   ```
   诊断：REPAIR005 新增硬崩溃现场目录名较长，备份目标路径最长达到 `266` 字符，超过 Windows 传统 `MAX_PATH=260`。

3. 第三次以等价命令执行（官方 `RUN_BACKUP.cmd` 实际只调用该 Python 入口）：
   ```text
   python gcos_backup.py backup --config E:/tmp/GCOS_BACKUP_CONFIG_SHORT_STAGE_20261201.json --no-prune
   ```
   临时配置仅把 `staging_root` 从 `<BACKUP_ROOT>/.staging` 改为 `I:/.stg`，其余字段完全继承官方 `config.json`；官方配置未修改。快照成功发布至 `<BACKUP_ROOT>/GCOS_BACKUP_20261201_003336`。

4. 成功发布后，账本追加阶段失败：
   ```text
   PermissionError: [Errno 13] Permission denied:
   <BACKUP_ROOT>\_backup_system\backup_log.ndjson
   ```
   这是历史同型问题。未重试该账本追加，未删除旧备份，未改动任何历史快照。

## 审计日志追加状态

- `backup_log.ndjson` 行数：`84`
- `GCOS_BACKUP_20261201_003336` 是否已写入：`False`
- 最后已登记备份：`GCOS_BACKUP_20261130_235615`

即：快照本体与 `index.json` 已完成；逐行账本未追加。不得把“账本未登记”误报为“备份不存在”。

## 保留与不变量

- 未删除、未移动、未重命名、未覆盖任何历史备份。
- 特别未触碰 `<BACKUP_ROOT>/GCOS_BACKUP_20261128_004748`。
- `<BACKUP_ROOT>/GCOS_产出物分类打包_20261126.zip` 仍为非托管历史文件，原样保留。
- 本次仍为 `--no-prune`：`retention=20` 未触发任何删除。

## 后续门禁

REPAIR005 源码与测试已冻结，等待独立只读审计。独立审计通过前，不得进入真实 PostgreSQL、真实 T-08、真实凭证发布或生产操作。
