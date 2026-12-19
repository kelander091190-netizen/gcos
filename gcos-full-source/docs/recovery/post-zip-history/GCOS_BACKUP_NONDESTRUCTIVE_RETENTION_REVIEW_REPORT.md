# GCOS 备份保留策略兼容性审查报告

- 文件：`GCOS_BACKUP_NONDESTRUCTIVE_RETENTION_REVIEW_REPORT.md`
- 任务编号：`GCOS-BACKUP-RETENTION-NONDESTRUCTIVE-REVIEW-001`
- 日期：2026-11-28
- 类型：READ-ONLY REVIEW + NON-DESTRUCTIVE DESIGN
- 备份根目录：`<BACKUP_ROOT>`
- 禁止删除：`GCOS_BACKUP_20261128_004748`
- 最新冻结基线：`GCOS-MVP05-S2-0014A-REFREEZE-20261128-ADF51A93-C336F18A`
- 0014a Up SHA-256：`adf51a9315632572a972bc9117f046600fa8ec76905522a17c694d9c597bafed`
- Migration Ledger SHA-256：`c336f18a275dcdd24eac679100c7b2c4a5881f605f08b43ce3efb9f15d066dfa`
- 最终状态：**REVIEW COMPLETE — AWAITING FOUNDER APPROVAL**

> 本报告只做只读审查与方案设计。未运行 `RUN_BACKUP.cmd`，未执行备份，未删除、覆盖、移动或修改任何历史备份，未修改备份脚本或配置，未连接 PostgreSQL，未执行 SQL/Migration，未修改正式源码、Migration 或冻结账本。

---

## 一、当前基线

### 1.1 当前备份数量与容量

只读检查结果：

| 项目 | 值 |
|---|---:|
| 备份根目录 | `<BACKUP_ROOT>` |
| I: 盘总容量 | 169,369,292,800 bytes（约 157.72 GiB） |
| I: 盘已用 | 5,296,738,304 bytes（约 4.93 GiB） |
| I: 盘可用 | 164,072,554,496 bytes（约 152.79 GiB） |
| 严格受管备份数（system_id + PASS） | 25 |
| 索引登记备份数 | 25 |
| 受管备份文件总数 | 71,061 |
| 受管备份总字节 | 4,732,859,636 bytes（约 4.41 GiB） |
| 根目录文件总数（含非托管） | 71,065 |
| 根目录总字节（含非托管） | 4,754,332,859 bytes（约 4.43 GiB） |
| 最旧受管备份 | `GCOS_BACKUP_20261128_004748` |
| 最新受管备份 | `GCOS_BACKUP_20261128_155959` |

非托管历史文件：

| 文件 | 大小(bytes) | 状态 |
|---|---:|---|
| `GCOS_产出物分类打包_20261126.zip` | 21,445,988 | 原样保留，未修改 |

其他根目录对象：

- `.staging`：存在且为空，0 个条目；
- `_backup_system`：存在，包含 `index.json`、`backup_log.ndjson`、`deletion_log.ndjson` 等系统状态。

最新受管备份 `GCOS_BACKUP_20261128_155959` 创建于 15:59:59 左右，早于本轮 0014A 补丁实施与重冻结（16:12 后），**因此尚不包含最新冻结基线 `GCOS-MVP05-S2-0014A-REFREEZE-20261128-ADF51A93-C336F18A` 的完整成果**。这是当前需要新备份的背景。

### 1.2 历史删除记录观察

- `deletion_log.ndjson` 共 20 行；
- 20 行均为 `PRUNE_AFTER_SUCCESSFUL_BACKUP`，且 `deleted: []`；
- 未发现任何 `DELETED` 记录；
- `backup_log.ndjson` 共 25 行，记录 25 次 `BACKUP_PASS`；
- 最后 5 个备份在 `backup_log` 中存在，但在 `deletion_log` 中没有对应 prune 记录；
- 这与“备份发布成功后 prune 阶段被中断/拒绝”一致，但本报告不把该推断当作已证明事实；可确认的事实是：当前 25 个备份均存在，没有任何历史备份被实际删除。

---

## 二、备份脚本触发删除的具体逻辑

### 2.1 配置

`GCOS_BACKUP_SYSTEM/config.json`：

```json
"retention": 20,
"backup_root": "<BACKUP_ROOT>",
"staging_root": "<BACKUP_ROOT>/.staging",
"system_state_dir": "<BACKUP_ROOT>/_backup_system"
```

`RUN_BACKUP.cmd` 仅调用：

```cmd
python "%~dp0gcos_backup.py" backup --config "%~dp0config.json"
```

### 2.2 正式备份流程

`gcos_backup.py` 的 `backup()` 流程：

1. `backup_id = "GCOS_BACKUP_" + stamp()`；
2. `staging = <BACKUP_ROOT>/.staging/<backup_id>`；
3. `final = <BACKUP_ROOT>/<backup_id>`；
4. 若 staging 或 final 已存在，抛出 `backup id collision`，不覆盖；
5. 所有文件先写入 staging；
6. 生成 manifest、restore sample、report、meta 与 generated sidecar；
7. 执行 final integrity check；
8. `os.replace(staging, final)` 原子发布到**新的正式目录**；
9. 更新 `_backup_system/index.json` 与 `backup_log.ndjson`；
10. **无条件调用** `prune(root, cfg["retention"], protect_id=backup_id)`；
11. 写入 `deletion_log.ndjson`。

关键代码位置：`gcos_backup.py` 第 535–539、579、608–611 行。

### 2.3 prune 删除逻辑

`gcos_backup.py` 第 498–511 行：

```python
def prune(root, retention, protect_id=None, dry_run=False):
    backups = managed_backups(root)
    keep = set(backups[-retention:]) if retention > 0 else set()
    to_delete = [p for p in backups if p not in keep and p.name != protect_id]
    deleted = []
    for p in to_delete:
        if dry_run:
            deleted.append({"path": str(p), "action": "WOULD_DELETE"})
            continue
        if p.parent.resolve() != root.resolve() or not BACKUP_DIR_RE.match(p.name):
            raise RuntimeError("refusing to delete unmanaged path: %s" % p)
        shutil.rmtree(p)
        deleted.append({"path": str(p), "action": "DELETED"})
```

要点：

- `retention=20`；
- `backups` 按目录名排序；
- `keep` 只保留最后 20 个；
- `protect_id` 在 `backup()` 中只传入**本次新备份 ID**，不保护任何历史备份；
- `to_delete` 中每一项都会被 `shutil.rmtree(p)` 删除；
- `--dry-run` 只存在于 `prune` 子命令，`backup()` 调用时没有传入 `dry_run=True`；
- 删除失败会在新备份发布并写入 `backup_log` 之后抛出异常，因此可能出现“新备份已发布但命令失败、没有 deletion_log”的状态。

### 2.4 新备份为何会触发删除

当前严格受管备份数为 25。执行一次新备份后：

- 受管备份数将变为 26；
- `keep = backups[-20:]` 会保留最后 20 个；
- `to_delete` 将包含最早 6 个：

| 顺序 | 将被删除的备份 |
|---:|---|
| 1 | `GCOS_BACKUP_20261128_004748`（禁止删除） |
| 2 | `GCOS_BACKUP_20261128_005104` |
| 3 | `GCOS_BACKUP_20261128_005118` |
| 4 | `GCOS_BACKUP_20261128_005343` |
| 5 | `GCOS_BACKUP_20261128_010258` |
| 6 | `GCOS_BACKUP_20261128_011418` |

因此，新备份触发删除不是磁盘容量不足，也不是文件损坏，而是**当前配置下发布成功后的强制滚动保留逻辑**。此前用户拒绝 `GCOS_BACKUP_20261128_004748` 的 bulk delete，导致 `shutil.rmtree` 被安全策略阻断，备份命令在发布后停止。

---

## 三、不删除历史备份的可行方案

### 3.1 方案 R1（推荐）：官方备份增加“非破坏性发布”模式

核心设计：

- 保留现有 `staging -> 验证 -> 原子发布到新目录` 流程；
- 在 `backup()` 中增加显式开关，例如 `--no-prune` 或配置 `non_destructive: true`；
- 当开关启用时，发布新备份后**不调用 `prune()`**，或调用一个 `safe_stop=True` 的 prune 变体：只记录 `SAFE_STOP_RETENTION_LIMIT_REACHED`，不执行删除；
- 索引与日志照常记录新备份；
- 历史备份目录完全不进入删除路径。

静态安全判断：

| 检查 | 结论 |
|---|---|
| 是否覆盖历史备份 | 否。final 路径为新的带时间戳目录，且碰撞检查会先中止。 |
| 是否移动历史备份 | 否。`os.replace(staging, final)` 只移动本次 staging 到新 final。 |
| 是否修改历史备份内容 | 否。不调用 `finalize_existing`，不写入历史备份目录。 |
| 是否删除历史备份 | 否。禁用 prune 或令其 safe-stop。 |
| 是否影响非托管 ZIP | 否。非托管 ZIP 不在 staging/final 路径上。 |
| 是否改变脚本默认行为 | 若采用 opt-in 开关，默认行为不变；只有显式启用时非破坏性。 |

结论：**这是最安全、可审计、与现有备份程序兼容的方案，但需要创始人授权修改备份脚本或新增受控 wrapper。**

### 3.2 方案 R2：独立备份根目录，完全不触碰 `<BACKUP_ROOT>`

核心设计：

- 新建独立配置，例如 `config.nondestructive.json`；
- `backup_root` 指向独立目录，例如 `<BACKUP_ROOT>_NONDESTRUCTIVE\managed`；
- `staging_root` 指向该独立目录下的 `.staging`；
- 用现有脚本运行备份，新快照完全写入独立根目录；
- `<BACKUP_ROOT>` 中的 25 个历史备份与非托管 ZIP 不被访问为写入目标。

优点：

- 不需要改 `gcos_backup.py` 的主逻辑；
- 可以生成并验证完整快照；
- 历史备份零触碰。

缺点：

- 新快照不在主备份根 `<BACKUP_ROOT>`，需要恢复流程额外记录第二个根目录；
- 需要新增/修改配置文件，仍需创始人授权；
- 不解决主备份根中长期超过 20 份的问题；
- 若后续又复制到 `<BACKUP_ROOT>`，仍需避免触发官方 prune。

结论：可作为一次性隔离快照方案，但不建议替代 R1 作为长期主方案。

### 3.3 方案 R3：将“达到 20 份”改为安全停止而非自动删除

核心设计：

- 修改 `prune()`：当 `len(backups) > retention` 时，记录安全停止事件并退出；
- 输出 `WOULD_DELETE` 清单供创始人审阅，但不执行 `shutil.rmtree()`；
- 新备份仍可发布， retention 上限不再通过自动删除强制执行。

优点：

- 从制度上消除“备份成功必然删旧”的冲突；
- 与用户“不删除任何历史备份”的诉求一致。

缺点：

- 改变默认滚动语义，需要正式修订 `GCOS-PERMANENT-BACKUP-POLICY-001` 或增加明确例外；
- 快照数量会持续增长，需另行容量监控；
- 若未来确需清理，必须走独立、显式、逐项授权的清理流程。

结论：技术上可行，但属于策略变更，不应在本任务中实施。

### 3.4 方案 R4：未来独立清理流程（本次不实施）

若创始人未来希望恢复 20 份上限，应单独授权：

1. 列出候选备份完整清单、大小、日期、SHA；
2. 明确保留/排除名单；
3. 先将候选备份完整复制到独立归档位置并验证；
4. 使用可恢复的 trash/归档移动，而不是直接 `rmtree`；
5. 逐项确认并记录；
6. 更新账本与恢复说明。

该流程必须与“生成新备份”解耦，不能作为备份命令的隐式副作用。

---

## 四、方案风险与验证方法

### 4.1 主要风险

| 风险 | 说明 | 缓解 |
|---|---|---|
| 策略冲突 | 当前制度写“最多 20 份”，实际已有 25 份；强制执行会删旧。 | 创始人批准“安全停止”例外或修订策略。 |
| 日志状态不一致 | 25 条 `BACKUP_PASS`、20 条 prune 日志，最近 5 份无 prune 记录。 | 实施前做只读对账，确认 25 个目录均 PASS 且未被改动。 |
| 容量增长 | 当前空间充足，但不删除会持续增长。 | 监控 I: 可用空间；设定告警阈值；清理另案授权。 |
| 误覆盖 | 时间戳碰撞或错误 final 路径。 | 保留 collision guard；实施前后比对目录清单与 SHA。 |
| 误调用 finalize | `finalize_existing` 会写已有备份目录。 | 非破坏性模式禁用 finalize 作用于历史 ID。 |
| 误恢复 | `restore --dest` 若指向历史备份目录会写文件。 | 恢复目标必须使用独立空目录，且不得指向 `<BACKUP_ROOT>\GCOS_BACKUP_*`。 |
| 非托管文件受损 | `GCOS_产出物分类打包_20261126.zip` 必须保留。 | 实施前后记录其大小与 SHA；任何流程不得以其为写入目标。 |

### 4.2 验证方法

实施任何新方案前后均应执行只读验证：

1. **目录清单对比**：记录 `<BACKUP_ROOT>` 一级目录名、大小、文件数、最后写入时间；实施后逐项比对。
2. **受管备份状态**：读取每个 `manifests/BACKUP_META.json`，确认 `system_id=GCOS_BACKUP_SYSTEM_V1`、`status=PASS`。
3. **禁止删除目标确认**：确认 `GCOS_BACKUP_20261128_004748` 存在，且其文件数 2,539、字节数 178,236,630 与本报告记录一致。
4. **非托管 ZIP 确认**：确认 `GCOS_产出物分类打包_20261126.zip` 仍存在，大小 21,445,988 bytes，SHA 与历史记录一致。
5. **新备份验证**：若新快照发布到任一根目录，使用 `verify --id <new_id>` 做只读完整性验证。
6. **删除日志确认**：确认 `deletion_log.ndjson` 没有新增 `DELETED` 条目；若采用 safe-stop，应新增 `SAFE_STOP_RETENTION_LIMIT_REACHED` 或等价记录。
7. **staging 清理确认**：只允许清理本次新备份自己的 staging；不得清理未知 staging 条目。
8. **容量复核**：复测 I: 盘 free/total，确认新备份大小与可用空间匹配。

---

## 五、是否需要修改脚本

结论分两种：

1. **若目标是继续使用官方 `RUN_BACKUP.cmd` 生成主备份，并且不删除任何历史备份：必须修改脚本或新增受控 wrapper。**  
   因为 `backup()` 在发布成功后无条件调用 `prune()`，而 `prune()` 会对超出 20 份的历史备份执行 `shutil.rmtree()`。只改执行方式、不改脚本，无法消除这一路径。

2. **若目标只是生成一份不触碰 `<BACKUP_ROOT>` 的隔离快照：可以不改主脚本，但需要新增独立配置/根目录，并明确该快照不属于主受管备份序列。**

推荐采用 R1：给官方备份流程增加显式 opt-in 非破坏性模式，默认行为不变，避免隐式改变制度。

---

## 六、后续实施需要的明确授权事项

在任何实施前，需要创始人逐项明确授权：

1. 是否采用 **R1 官方备份非破坏性模式**，还是 R2 独立根目录方案；
2. 是否允许修改 `gcos_backup.py` / 新增 wrapper，以实现 `--no-prune` 或 safe-stop；
3. 是否允许新增或修改备份配置（如 `non_destructive: true` 或独立 `config.nondestructive.json`）；
4. 是否批准对 `GCOS-PERMANENT-BACKUP-POLICY-001` 增加“达到上限时安全停止、不自动删除”的例外或修订；
5. 是否允许创建包含 0014A 重冻结成果的新备份，并指定其备份根目录；
6. 是否批准实施前后的只读验证清单与证据文件命名；
7. 未来任何历史备份清理是否必须走独立授权流程，且不得与备份命令绑定；
8. 是否允许在 I: 盘容量低于预设阈值时暂停新备份并报告，而不是删除旧备份。

以上任何一项授权不得自动推导其他项。特别是：批准新备份不等于批准删除；批准脚本改造不等于批准策略修订；批准隔离快照不等于批准纳入主备份序列。

---

## 七、当前状态与停止条件

本任务已完成：

- 备份数量与容量只读盘点；
- 删除触发逻辑定位；
- 三个非破坏性方案和一个未来独立清理流程设计；
- 静态覆盖/移动/修改风险分析；
- 验证方法、脚本修改判断与授权清单编写。

本任务未执行：

- `RUN_BACKUP.cmd`；
- 任何备份、删除、覆盖、移动历史备份；
- 任何脚本或配置修改；
- PostgreSQL 连接、SQL、Migration；
- G12、T1–T12、CartModule 切换；
- 正式源码、Migration 或冻结账本修改。

最终状态：**REVIEW COMPLETE — AWAITING FOUNDER APPROVAL**

完成后立即停止，等待 GCOS 创始人批准。本报告不构成任何实施授权。
