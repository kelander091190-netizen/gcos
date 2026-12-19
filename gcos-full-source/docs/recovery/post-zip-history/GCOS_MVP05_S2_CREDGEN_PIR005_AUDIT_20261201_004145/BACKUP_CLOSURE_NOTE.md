# PIR005 独立审计收尾备份记录

任务：`GCOS-MVP05-S2-CREDGEN-PIR005-INDEPENDENT-AUDIT-001`

本文件在备份发布后生成，因此不在该快照内。

## 结论

```text
BACKUP PASS — WITH KNOWN LOG APPEND FAILURE
```

正式快照：`<BACKUP_ROOT>/GCOS_BACKUP_20261201_010824`

## 成功快照核验

- 备份编号：`GCOS_BACKUP_20261201_010824`
- 备份时间（UTC）：`2026-11-30T17:14:02+00:00`
- 状态：`BACKUP PASS`
- 文件数：`7716`
- 总字节：`580908185`（约 554.0 MiB）
- ZIP 文件数：`22`
- ZIP CRC / `zipfile.testzip()`：`PASS`（22/22）
- 恢复抽样：`12/12 PASS`，不一致 `0`
- 清单 SHA-256：`7716/7716 PASS`
- 生成文件 SHA-256：`7/7 PASS`
- 关键文件：`8/8 存在`
- 独立 `verify`：清单 `7716` 项、生成文件 `7` 项，`mismatches=[]`，`result=PASS`
- `index.json`：已登记该快照，状态 `PASS`

源端/备份端 SHA 对照：

```text
PIR005_INDEPENDENT_AUDIT_REPORT.md      MATCH
INDEPENDENT_AUDIT_SHA256_V3.csv         MATCH
```

## 执行过程与失败留痕

1. 短暂存配置后首次执行备份，`copy_and_manifest` 通过，但在 `sample_restore` 阶段失败：
   ```text
   FileNotFoundError: [WinError 3] 系统找不到指定的路径
   ```
   原因：恢复抽样默认临时目录在 Windows 用户 Temp 路径，叠加审计证据的相对路径超过 `MAX_PATH=260`。这是备份程序路径限制，不是审计证据损坏。

2. 处置：创建短临时目录 `I:/.t`，设置 `TMPDIR/TEMP/TMP=I:/.t` 后用等价 Python 入口重跑。官方 `config.json` 未修改；仅复用此前已有的临时配置把 `staging_root` 设为 `I:/.stg`。官方 `RUN_BACKUP.cmd` 未改动。

3. 快照发布后，`backup_log.ndjson` 追加再次失败：
   ```text
   PermissionError: [Errno 13] Permission denied:
   <BACKUP_ROOT>\_backup_system\backup_log.ndjson
   ```
   这是历史同型问题。未重试账本追加，未删除旧备份，未修改备份系统。

## 审计日志追加状态

- `backup_log.ndjson` 行数：`84`
- `GCOS_BACKUP_20261201_010824` 是否已写入：`False`
- 最后已登记备份：`GCOS_BACKUP_20261130_235615`

即：快照本体、报告、清单与 `index.json` 完整；逐行账本未追加。不得把“账本未登记”误报为“备份不存在”。

## 保留与不变量

- 未删除、未移动、未重命名、未覆盖任何历史备份。
- 特别未触碰 `<BACKUP_ROOT>/GCOS_BACKUP_20261128_004748`。
- `<BACKUP_ROOT>/GCOS_产出物分类打包_20261126.zip` 仍为非托管历史文件，原样保留。
- 本次仍为 `--no-prune`：`retention=20` 未触发任何删除。
- 负向探针原始短路径证据根目录未删除：
  `<USER_HOME>\AppData\Local\Temp\pir005neg_20261130_165344`。

## 当前门禁

PIR005 独立审计结论为 `INDEPENDENT AUDIT PASS`。该结论仅覆盖离线源码级关闭；真实 PostgreSQL、真实 T-08、真实凭证与生产环境仍 NOT TESTED。
