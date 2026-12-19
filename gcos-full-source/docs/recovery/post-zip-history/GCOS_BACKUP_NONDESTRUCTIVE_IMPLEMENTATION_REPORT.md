# GCOS 非破坏性备份改造与完整快照生成实施报告

- 文件：`GCOS_BACKUP_NONDESTRUCTIVE_IMPLEMENTATION_REPORT.md`
- 任务编号：`GCOS-BACKUP-NONDESTRUCTIVE-IMPLEMENTATION-001`
- 日期：2026-11-28
- 授权状态：FOUNDER APPROVED
- 授权依据：2026-11-28 创始人批准 R1 + R3；批准“0014a 正式补丁实施及冻结账本 SHA 更新”之后的非破坏性备份改造与完整快照生成。
- 备份根目录：`<BACKUP_ROOT>`
- 最新冻结基线：`GCOS-MVP05-S2-0014A-REFREEZE-20261128-ADF51A93-C336F18A`
- 0014a Up SHA-256：`adf51a9315632572a972bc9117f046600fa8ec76905522a17c694d9c597bafed`
- Migration Ledger SHA-256：`c336f18a275dcdd24eac679100c7b2c4a5881f605f08b43ce3efb9f15d066dfa`
- 新备份 ID：`GCOS_BACKUP_20261128_162649`
- 最终状态：**PASS — NONDESTRUCTIVE BACKUP SYSTEM IMPLEMENTED AND FULL SNAPSHOT VERIFIED**

> 本 PASS 表示脚本改造、R3 政策修订、静态验证、一次完整非破坏性备份与备份后验证均通过。它不表示 PostgreSQL 被连接，不表示任何 SQL/Migration/G12/T1–T12 被执行，也不表示 CartModule 已切换。

---

## 一、授权与边界遵守

| 授权/禁止项 | 状态 |
|---|---|
| 修改 `GCOS_BACKUP_SYSTEM/gcos_backup.py` | 已完成 |
| 增加显式 `--no-prune` | 已完成 |
| 修改 `RUN_BACKUP.cmd` 显式启用 `--no-prune` | 已完成 |
| 修改必要备份配置 | 未需要；`config.json` 未修改 |
| 修订正式永久备份政策 | 已完成，载体见 §5 |
| 静态验证 | 已完成，31/31 PASS |
| 执行一次完整备份 | 已完成，1 次 |
| 官方 verify / 恢复抽样 | 已完成 |
| 删除任何历史备份 | 未执行 |
| 覆盖/移动/重命名/修改历史备份 | 未执行 |
| 删除 `GCOS_BACKUP_20261128_004748` | 未执行 |
| 删除或修改非托管 ZIP | 未执行 |
| 清理未知 staging | 未执行 |
| 修改 GCOS 正式业务源码 | 未执行 |
| 修改任何 Migration、冻结账本、数据库文件 | 未执行 |
| 连接 PostgreSQL / 执行 SQL/Migration/G12/T1–T12 | 未执行 |
| 切换 CartModule | 未执行 |
| 修改密码、环境变量、支付密钥 | 未执行 |
| 修改备份根目录 `<BACKUP_ROOT>` | 未修改配置；仅由授权备份程序创建新备份目录 |

---

## 二、实施前只读基线（阶段 A）

证据目录：`GCOS_BACKUP_SYSTEM/GCOS_BACKUP_NONDESTRUCTIVE_IMPLEMENTATION_001/`

- 基线清单：`A_BASELINE_ROOT_LISTING.json`
- 25 个受管备份逐项状态：`A_BASELINE_MANAGED_BACKUPS.csv`
- 关键文件 SHA：`A_BASELINE_KEY_FILE_SHA256.csv`
- 基线摘要：`A_BASELINE_SUMMARY.json`
- 基线检查：`A_BASELINE_CHECKS.log`
- 修改前文件副本：`before/`

阶段 A 结果：

| 项目 | 值 |
|---|---:|
| 严格受管备份数 | 25 |
| 索引登记备份数 | 25 |
| 最旧备份 | `GCOS_BACKUP_20261128_004748` |
| 004748 文件数 | 2,539 |
| 004748 字节数 | 178,236,630 |
| 非托管 ZIP | `GCOS_产出物分类打包_20261126.zip` |
| 非托管 ZIP 大小 | 21,445,988 bytes |
| 非托管 ZIP SHA-256 | `c8eee09a034bdb1d7e0310344bcba13f0c6c0618536e3871d6ad54fcf2c5b5c2` |
| I: 总容量 | 169,369,292,800 bytes |
| I: 已用 | 5,296,738,304 bytes |
| I: 可用 | 164,072,554,496 bytes |
| 基线错误数 | 0 |

阶段 A 同时确认 `deletion_log.ndjson` 没有 `DELETED` 记录，25 个受管备份均 `system_id=GCOS_BACKUP_SYSTEM_V1`、`status=PASS`。

---

## 三、非破坏性脚本改造（阶段 B）

### 3.1 `gcos_backup.py`

修改前 SHA：`8eb4f9236cafd56667d9ee37b5028e044264a03ac755fa36bae08a7dce79629e`  
修改后 SHA：`8ef776ff3286f93e62fc0b75797a43d3ccbaaad58a47d599176d64b6dbe5788d`  
差异：`D_FINAL_DIFF_gcos_backup.diff`

实现内容：

- `backup(config_path, no_prune=False)` 新增显式参数；
- `backup` 子命令新增 `--no-prune`；
- `main()` 将 `args.no_prune` 传入 `backup()`；
- `no_prune=True` 时：
  - 保留 staging 写入、完整性检查、manifest、SHA、CRC、恢复抽样与 `os.replace(staging, final)`；
  - 不调用 `prune()`；
  - 记录 `NONDESTRUCTIVE_MODE_NO_PRUNE`；
  - 返回结果包含 `"non_destructive": true`；
- `BACKUP_META.json` 新增 `non_destructive_mode` 字段；
- `GCOS_BACKUP_REPORT.md` 新增“保留模式”章节，明确非破坏性状态；
- `prune()` 改为 R3 安全停止检查，不再调用 `shutil.rmtree()`；
- selftest 从“21→20 删除”改为“21 超 20 安全停止且不删除”。

### 3.2 `RUN_BACKUP.cmd`

修改前 SHA：`5fe4657f04a5e939d213bd224ff5dcf8f579c36a0b85ca673ab43a4f1e644c77`  
修改后 SHA：`96778f46d2a45a414273ae0d1d65ba90fcea310aa2142957f083877b9a716835`  
差异：`D_FINAL_DIFF_RUN_BACKUP.diff`

正式入口现为：

```cmd
python "%~dp0gcos_backup.py" backup --config "%~dp0config.json" --no-prune
```

因此正式入口不会进入旧自动删除路径。

### 3.3 `config.json`

修改前后 SHA 均为：`936f4d79595dc68bfaaa28ba5b399cde449fa13c7bd7a5859eb4b232c63ba94d`

未修改配置。`retention=20` 保留为安全停止阈值，不再是删除授权。

---

## 四、R3 安全停止规则

`prune()` 现在：

- 计算 `managed_count` 与 `over_threshold_count`；
- 返回 `over_threshold` 清单；
- 返回 `deleted: []`；
- 超限返回：

```text
reason = SAFE_STOP_RETENTION_LIMIT_REACHED
safe_stop = true
```

- 不再调用 `shutil.rmtree()`；
- 不移动、不重命名、不覆盖历史快照；
- 磁盘空间不足仍由原有 `usage.free < sum(...) * 1.2` 门禁 fail-closed。

默认 `backup`（不带 `--no-prune`）也不会删除历史备份；正式入口则显式 `no_prune=True`，直接跳过 prune。

---

## 五、永久备份政策修订（阶段 C）

搜索结果：未发现独立命名的永久政策文件；现有正式制度载体为：

- `GCOS_BACKUP_SYSTEM/README_BACKUP_SYSTEM.md`：包含制度编号 `GCOS-PERMANENT-BACKUP-POLICY-001` 与“执行顺序（与制度第五节一致）”；
- `config.json`：`policy_id = GCOS-PERMANENT-BACKUP-POLICY-001`。

为避免创建重复或冲突政策，本次修订 `README_BACKUP_SYSTEM.md`，未新建第二个政策文件。

修改前 SHA：`a59b63ee829b97a9fc72ed822191849b41e592070f857b837f4d1c7cd5a9b05a`  
修改后 SHA：`199adc8e14caad99a2820d5947309ff76a4bf71d5bb570d95906e484850c89db`  
差异：`D_FINAL_DIFF_POLICY.diff`

新增/修订内容：

1. 正式命令改为 `--no-prune`；
2. `prune --dry-run` 改为“只报告，不删除”；
3. 执行顺序第 10 步改为“索引/日志 + 非破坏性跳过或安全停止”；
4. 新增“R3 非破坏性保留规则”章节，明确区分：
   - 新备份生成；
   - 完整性验证；
   - 历史备份清理；
   - 创始人授权流程；
5. 明确磁盘不足停止新备份，不删除历史快照释放空间；
6. 明确未来清理必须独立授权，不得与备份生成绑定。

---

## 六、静态验证（阶段 D）

日志：`D_STATIC_VERIFICATION.log`

结果：**31 项检查，31 PASS，0 FAIL**。

关键检查：

| 检查 | 结果 |
|---|---|
| `py_compile` | PASS |
| `backup --help` 含 `--no-prune` | PASS |
| selftest overall | PASS |
| selftest 21 超 20 安全停止、不删除 | PASS |
| `prune()` 源码与 AST 无删除/移动调用 | PASS |
| `backup()` 有 `no_prune` 参数与分支 | PASS |
| `--no-prune` 分支不调用 prune/rmtree | PASS |
| 非 `--no-prune` 分支调用安全 prune | PASS |
| collision guard 保留 | PASS |
| 容量不足 fail-closed 保留 | PASS |
| `os.replace(staging, final)` 保留 | PASS |
| 全脚本 `shutil.rmtree` 目标仅 `tmp`/`staging` | PASS |
| `RUN_BACKUP.cmd` 显式 `--no-prune` | PASS |
| `config.retention=20`、`backup_root=<BACKUP_ROOT>` | PASS |
| 政策文件含 R3 全部必要标记 | PASS |
| 临时库运行 prune：21→21、无删除、safe_stop | PASS |

静态验证通过后，才进入正式备份。

---

## 七、完整非破坏性备份（阶段 E）

正式入口执行 1 次，`RUN_BACKUP.cmd`。结果保存于 `E_BACKUP_RESULT.json`。

| 项目 | 值 |
|---|---:|
| 新备份 ID | `GCOS_BACKUP_20261128_162649` |
| 路径 | `<BACKUP_ROOT>\GCOS_BACKUP_20261128_162649` |
| `non_destructive` | `true` |
| 文件数 | 3,307 |
| 总字节数 | 222,480,179 |
| ZIP 数 | 13 |
| CRC 汇总 | PASS |
| restore sample | 12/12 PASS |
| missing files | 0 |
| prune 模式 | `NON_DESTRUCTIVE` |
| prune 动作 | `PRUNE_SKIPPED` |
| deleted | 0 |

新快照包含完整工作区、源码、网站、设计档案、对话、决策、报告、备份程序、修改后政策文件、0014A 补丁、冻结账本与本轮证据，不是增量备份。

---

## 八、备份后验证（阶段 F）

日志与证据：

- `F_VERIFY_OUTPUT.json`
- `F_RESTORE_SAMPLE_OUTPUT.json`
- `F_APPROVED_SHA_CHECK.json`
- `F_POST_RECONCILIATION.json`
- `F_BACKUP_VERIFICATION.log`
- `F_BACKUP_VERIFICATION_FIRST_ATTEMPT_WRONG_PATH.log`

### 8.1 官方 verify

`verify --id GCOS_BACKUP_20261128_162649`：

- 检查文件 3,307；
- SHA mismatches 0；
- generated files checked 7；
- generated mismatches 0；
- 8 个关键文件全部存在；
- 结果：PASS。

### 8.2 官方恢复抽样

`restore --id ... --sample --dest <临时目录>`：

- restored 12；
- mismatches 0；
- 结果：PASS。

### 8.3 批准 SHA 与冻结基线

新备份内两份副本均核验：

| 项目 | 期望 | 实际 | 结果 |
|---|---|---|---|
| 0014a Up（source_code） | `adf51a93...bafed` | `adf51a93...bafed` | PASS |
| 0014a Up（workspace copy） | `adf51a93...bafed` | `adf51a93...bafed` | PASS |
| Ledger（source_code） | `c336f18a...66dfa` | `c336f18a...66dfa` | PASS |
| Ledger（workspace copy） | `c336f18a...66dfa` | `c336f18a...66dfa` | PASS |

冻结基线标识 `GCOS-MVP05-S2-0014A-REFREEZE-20261128-ADF51A93-C336F18A` 已在新备份内的 0014A 实施报告中被检出。新备份自身的 `GCOS_BACKUP_REPORT.md` 明确记录 `NON_DESTRUCTIVE (--no-prune; prune skipped)`，`BACKUP_META.json` 中 `non_destructive_mode=true`。

### 8.4 历史备份对账

| 项目 | 结果 |
|---|---:|
| 实施前受管备份 | 25 |
| 实施后受管备份 | 26 |
| 原 25 个 ID 是否全部存在 | 是 |
| 原 25 个备份文件数/字节/manifest SHA/meta SHA 是否变化 | 否 |
| `GCOS_BACKUP_20261128_004748` 文件数/字节 | 2,539 / 178,236,630，未变 |
| 非托管 ZIP SHA | `c8eee09a...b5c2`，未变 |
| 历史目录被移动/重命名/覆盖 | 未发现 |
| `deletion_log.ndjson` 中 `DELETED` | 0 |
| 最后一条删除日志 | `NONDESTRUCTIVE_MODE_NO_PRUNE` |
| `.staging` 条目 | 0 |
| 备份后可用空间 | 163,837,370,368 bytes（约 152.65 GiB） |

### 8.5 验证脚本路径误判说明

第一次备份后验证得到 24/25，唯一 FAIL 是验证脚本把“非破坏性模式标记”错误地查找于 0014A 补丁报告，而该标记实际位于新备份自身的 `GCOS_BACKUP_REPORT.md`。这不是备份缺陷；已保留原始日志 `F_BACKUP_VERIFICATION_FIRST_ATTEMPT_WRONG_PATH.log`，修正检查路径后重跑得到 25/25 PASS，且未重跑备份、未改动任何历史备份。

---

## 九、未执行事项

本任务明确未执行：

- PostgreSQL 连接；
- SQL、UP/Down Migration；
- G12、T1–T12；
- CartModule 切换；
- 应用源码、Migration、冻结账本修改；
- 历史备份删除、覆盖、移动、重命名；
- 非托管 ZIP 修改；
- 备份策略以外的系统配置修改；
- 数据库密码、环境变量、支付密钥修改。

数据库仍保持 B 阶段证明的 step 14 状态，本任务未重新连接验证。

---

## 十、证据索引

本任务证据目录：

`GCOS_BACKUP_SYSTEM/GCOS_BACKUP_NONDESTRUCTIVE_IMPLEMENTATION_001/`

包含：

- A 阶段基线清单、CSV、SHA、摘要、检查日志；
- B/C 阶段修改前文件副本及最终差异；
- D 阶段静态验证日志与最终文件 SHA；
- E 阶段备份结果；
- F 阶段 verify、restore sample、SHA 检查、对账、验证日志；
- 第一次验证路径误判日志。

最终证据 SHA 清单：`GCOS_BACKUP_NONDESTRUCTIVE_IMPLEMENTATION_SHA256.csv`

---

## 十一、最终状态

**PASS — NONDESTRUCTIVE BACKUP SYSTEM IMPLEMENTED AND FULL SNAPSHOT VERIFIED**

含义：

- R1 非破坏性备份模式已实现；
- R3 安全停止规则已写入正式政策载体；
- 静态验证 31/31 PASS；
- 完整新备份 `GCOS_BACKUP_20261128_162649` 已生成；
- 官方 verify 与恢复抽样 PASS；
- 0014A 重冻结成果已确认在新备份中；
- 25 个历史备份与非托管 ZIP 均未改变；
- 没有任何 DELETED 记录；
- 未连接数据库、未执行任何 SQL/Migration。

完成后立即停止，等待创始人下一阶段指令。
