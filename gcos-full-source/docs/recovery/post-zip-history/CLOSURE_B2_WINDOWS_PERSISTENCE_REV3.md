# CLOSURE_B2｜文件与 journal 持久化（REV3）

**归属**：`GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-DESIGN-CLOSURE-001`
**关闭对象**：`F-R2-5`、`F-R2-6`、`F-R2-7`、`R-25`、`R-26`、`R-27`、`D-17` 的技术依据
**结论**：**PASS（设计成立）+ 2 项如实保留 UNKNOWN**。核心是把"持久化"拆成**四层**分别给保证与不保证，并明确 **`.tmp` 的存亡由数据库代次决定，不由文件状态决定**（这一条同时关闭了 `R-26` 的跨文件矛盾）。

---

## 1. 四层必须分开讨论（第 3 轮把它们混成了一句"同卷原子替换"）

| 层 | 内容 | 保证来源 | 能否做到 | 判定 |
|---|---|---|---|---|
| **D-1 数据持久化** | `.tmp` 的字节真正写到设备 | `os.fsync(fd)` → Windows `_commit()` → `FlushFileBuffers` | **能** | **PASS** |
| **D-2 名称层原子性** | 目录项替换是"全有或全无"，不出现半个文件名 | `MoveFileEx(REPLACE_EXISTING)` 的目录项替换 | **能** | **PASS** |
| **D-3 重命名元数据的持久性** | 断电后"新名字"是否仍然指向新内容 | 仅 NTFS 元数据日志（`$LogFile`）+ 写入穿透 | **不能从 Python 强制** | **UNKNOWN** |
| **D-4 journal 持久化** | 相位记录不丢失、不截断、可校验 | 同 D-1 + 原子写 + 结束标记 + CRC32 | **能** | **PASS** |

**第 3 轮的错**：把 D-2 当成了 D-1；且从未提及 D-3。

---

## 2. 逐个 API 的真实保证范围

### 2.1 `flush()` + `os.fsync(fd)`（Python 标准库）

**文档逐字（Python 3.13 `os.fsync`）**：

> Force write of file with filedescriptor *fd* to disk. On Unix, this calls the native `fsync()` function; **on Windows, the MS `_commit()` function**.
> If you're starting with a buffered Python file object *f*, first do `f.flush()`, and then do `os.fsync(f.fileno())`, to ensure that all internal buffers associated with *f* are written to disk.

**`FlushFileBuffers` 文档逐字**：

> Flushes the buffers of a specified file and causes all buffered data to be written to a file.
> … The **FlushFileBuffers** function writes **all the buffered information for a specified file** to the device or pipe.

| 项 | 结论 |
|---|---|
| **保证** | 该文件句柄的**数据 + 该文件的缓冲信息**到达设备 |
| **不保证** | ①目录项（文件名→inode）的持久化；②其他文件；③父目录的元数据 |
| **前置条件** | 句柄需 `GENERIC_WRITE`（文档："The file handle must have the **GENERIC_WRITE** access right"）→ 必须用 `"wb"`/`"w"` 打开，**不能用只读句柄刷** |
| **必须的调用顺序** | `f.flush()` → `os.fsync(f.fileno())` → `f.close()` → 然后才 `os.replace` |
| 判定 | **D-1 达成** |

**为什么顺序不能颠倒**：一旦 `os.replace` 成功，`.tmp` 这个**名字**就不存在了，我们手里也没有其它句柄 → **再也没有任何对象可以 fsync**。数据持久性从此失去全部控制手段。这是"三行代码"里最容易写反的一行。

### 2.2 `MoveFileExW`（`os.replace` 的底层）

**文档逐字**：

> **MOVEFILE_REPLACE_EXISTING** (1) — If a file named *lpNewFileName* exists, the function replaces its contents with the contents of the *lpExistingFileName* file, **provided that security requirements regarding access control lists (ACLs) are met**.
> **MOVEFILE_WRITE_THROUGH** (8) — **The function does not return until the file is actually moved on the disk.** Setting this value guarantees that **a move performed as a copy and delete operation** is flushed to disk before the function returns. The flush occurs at the end of the copy operation.
> If a file is moved across volumes, **MoveFileEx does not move the security descriptor** with the file. The file is assigned the default security descriptor in the destination directory.

| 项 | 结论 |
|---|---|
| **保证（同卷、带 REPLACE_EXISTING）** | 名称层替换；旧目标被新内容取代；**不产生"半个文件名"** |
| **`WRITE_THROUGH` 的保证范围** | 只对"**copy and delete**"形态给出"flushed to disk"的明确承诺；对**同卷纯重命名**只写"does not return until the file is actually moved on the disk" |
| **不保证** | ①同卷重命名在断电后的持久性（措辞是"moved on the disk"，不是"persisted through power loss"）；②被替换文件的数据是否已落盘（那是 D-1 的事，与本 API 无关）；③跨卷时的 ACL（会换成目标目录默认 SD——**这是"必须同目录创建 `.tmp`"的文档级理由**） |
| **失败条件** | 目标文件被占用且未共享删除；对目标缺少 delete 权限或父目录缺 delete-child；跨卷未加 `MOVEFILE_COPY_ALLOWED` |
| 判定 | **D-2 达成；D-3 UNKNOWN** |

**Python 侧的硬约束（本机实测）**：`os.replace` 的签名是 `os.replace(src, dst, *, src_dir_fd=None, dst_dir_fd=None)`，**没有任何 flags 参数**，文档串全文为 "Rename a file or directory, overwriting the destination."——**既无 atomicity 也无 durability 字样**。因此**从 Python 无法请求 `MOVEFILE_WRITE_THROUGH`**。

### 2.3 `ReplaceFileW`

**文档逐字**：

> Replaces one file with another file, with the option of creating a backup copy of the original file. The replacement file assumes the name of the replaced file and its identity.
> **REPLACEFILE_WRITE_THROUGH** 0x00000001 — **This value is not supported.**
> … **ReplaceFile** not only copies the new file data, but also **preserves the following attributes of the original file**: Creation time / Short file name / Object identifier / **DACLs** / Security resource attributes / Encryption / Compression / Named streams not already in the replacement file
> The backup file, replaced file, and replacement file must all reside on the same volume.
> `lpReplacedFileName` — This file is opened with the **GENERIC_READ**, **DELETE**, and **SYNCHRONIZE** access rights. The sharing mode is **FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE**.

| 项 | 结论 |
|---|---|
| **保证** | 保留被替换文件的 DACL/创建时间/短名/对象 ID/命名流；内部是**多步合并的单一函数** |
| **不保证** | **写入穿透被明确拒绝**（`REPLACEFILE_WRITE_THROUGH` = "not supported"）→ D-3 同样无解，甚至比 `MoveFileEx` 更差（后者至少有个标志可用） |
| **真实优势 1** | 以 `FILE_SHARE_DELETE` 打开被替换文件 → **对"只读打开该文件的读者"更宽容**，能减少 CR-15（文件被占用）的触发率 |
| **真实优势 2** | 合并 DACL：轮换后 ACL 沿用**旧文件**的，而不是 `.tmp` 的 |
| **真实代价 1** | 需要目标**已存在**。首次 `init`（无 SRC-5）**无法使用**，必须另走 `MoveFileEx`/`os.replace` → **两条代码路径** |
| **真实代价 2** | 三个失败码必须分别处理（见 §5） |
| **真实代价 3** | `lpBackupFileName` 若给值，会留下**第二份明文**副本 → 必须传 `NULL`；否则违背"不存在文件级恢复副本"的既有设计 |
| 判定 | 可用但不解决 D-3；**引入两条路径与三类失败码** |

### 2.4 `MOVEFILE_WRITE_THROUGH` 单独评估

若 D-17 批准走 `ctypes` 直调 `MoveFileExW`，可获得该标志：

| 能得到 | 不能得到 |
|---|---|
| "函数在文件真正移动后才返回" | 对**同卷重命名**的"断电后仍生效"承诺（文档的 flushed 承诺限定在 copy-and-delete 形态） |
| 消除"函数提前返回"这一类竞态 | 目录项写入磁盘的强保证；`$LogFile` 之外的一致性 |

**因此**：即使采用 `MOVEFILE_WRITE_THROUGH`，**D-3 仍然是 UNKNOWN**，只是把"未验证的窗口"缩窄。这一点必须在 D-17 的材料里写明，否则创始人会以为"用了 Win32 就持久了"。

### 2.5 对照表

| API | D-1 数据 | D-2 名称原子 | D-3 断电持久 | ACL 结果 | 可用性约束 |
|---|---|---|---|---|---|
| `flush`+`os.fsync` | **保证** | — | — | — | 需写句柄 |
| `os.replace` | — | **保证** | **UNKNOWN** | 取 `.tmp` 的 SD（同卷） | **无法请求穿透** |
| `MoveFileExW` + `WRITE_THROUGH` | — | 保证 | **仍 UNKNOWN**（窗口缩窄） | 同上 | 需自写 FFI |
| `ReplaceFileW` | — | 保证 | **UNKNOWN**（穿透标志不受支持） | 沿用旧 DACL | 目标须已存在；三失败码；备份参数须 NULL |
| 卷级 `FlushFileBuffers` | 全部打开文件 | — | — | — | **需管理员**，刷全卷，不可接受 |

---

## 3. journal 持久化（D-4）

### 3.1 为什么 journal 必须比 `.tmp` 更早落盘

顺序是 `P1 写 journal → 写 .tmp → P2 → BEGIN …`。若 journal 未 fsync 就进入数据库事务，崩溃后可能出现 **DB 已提交（`G=J+1`）而 journal 不存在** → 只剩"DB 变了、文件没变"这一格，且**没有相位可依据** → 直接落进 CR-16（无法判定）。所以：

> **`P1` 的 journal 必须在 `BEGIN` 之前完成 `flush + fsync`。** 这一条把"最坏情况"从"不可判定"降级为"可判定且可自动修复"。

### 3.2 格式（B-8 的落地形态）

```
DESIGN-FORMAT（v1，ASCII，行分隔）
gcos-credgen-journal v=1
gen=7
role_oid=16384
verb=rotate
phase=P1
tmp=app-db.env.tmp
ts=2026-11-30T01:00:00Z
END crc32=A1B2C3D4
```

| 字段 | 作用 | 缺失后果 |
|---|---|---|
| `v=1` | 格式版本 | 无法识别未来格式 |
| `gen` | 本地代次（与 DB 比较） | 无法判定新旧 |
| `role_oid` | 防角色重建误判（B-1 §5.5） | 可能用旧 journal 恢复已重建的角色 |
| `verb` | `init` / `rotate` | 无法决定 DDL 动词 |
| `phase` | `P1`/`P2`/`P4`/`P5` | 无法定位崩溃点 |
| `tmp` | 明文暂存文件名 | 找不到明文副本 |
| `ts` | 仅诊断用，**不参与判定** | 无影响（时钟不可信，禁止用于裁决） |
| `END crc32=…` | 结束标记 + 校验 | 无法区分"截断"与"合法短文件" |

**CRC 的定义**：`crc32` 覆盖 **`END` 之前的全部字节**（含换行）。读取时：文件必须以 `END crc32=XXXXXXXX` + 换行**结尾**，否则判为截断。

### 3.3 原子写

journal 自身的写入必须：

```
open(tmp_journal, "w") → write(body) → flush → fsync → close
os.replace(tmp_journal, journal)
```

即 **journal 也走"tmp + fsync + replace"**，否则"写相位"这个动作本身会成为新的半文件来源。

**注意**：`tmp_journal` 必须与 journal 同目录（同名规则 `credgen.journal.tmp`），且**与 `.tmp` 一样受 ACL 保护**。它不含秘密，但仍需在 `.gcos_secrets` 内——否则会污染"临时文件白名单"。

### 3.4 CRC32 的能力边界（任务书强制要求写明）

| 能检测 | 不能检测 |
|---|---|
| 截断（配合 `END` 标记） | **恶意篡改**（CRC32 无密钥，可被任意重算） |
| 位翻转、磁盘坏块 | 有意的语义修改（改 `gen` 后重算 CRC） |
| 写入中断造成的半文件 | 重放攻击（旧 journal 冒充新 journal——由 §5.3 的代次判定负责，不由 CRC 负责） |

> **禁止**在验收文档中把 CRC32 描述为"完整性保护"或"防篡改"。它的定位是**意外损坏检测**。真正的防篡改靠"`gen` 与 DB 交叉核验"。

---

## 4. 崩溃后的恢复状态（与 B-3 矩阵的分工）

本节只给**判据**，场景编号与逐格答案见 `CLOSURE_B3_CRASH_RECOVERY_MATRIX_REV3.csv`。

| 观察到的组合 | 判据 | 归属 |
|---|---|---|
| journal 有 `END` 且 CRC 通过，`phase=P1/P2` | 未提交（`G` 应等于 `J`） | CR-02..CR-06 |
| journal 有 `END` 且 CRC 通过，`phase=P4` | 已提交（`G` 应为 `J+1`） | CR-07..CR-11 |
| journal 有 `END` 且 CRC 通过，`phase=P5` | 文件侧已完成，仅清残留 | CR-12 |
| journal 存在但**无 `END`** 或 CRC 不符 | 写 journal 时中断 → 相位不可信 | **CR-18（新增）** |
| journal 不存在，但 `.tmp` 存在 | 意图不明 | **CR-19（新增）** |
| journal 不存在，`.tmp` 不存在，`G=J+1`（相对上次记录） | 无法定位 → 两侧可能不一致 | **CR-16** |
| `.tmp` 不存在，`SRC-5` 存在，`phase=P4` | 替换已完成、P5 未落 | **CR-20（新增）** |
| `os.replace` 抛 `PermissionError`/`WinError 5/32` | 文件被占用 | **CR-15 / CR-21** |

### 4.1 `.tmp` 的存亡规则（**这一条关闭 R-26**）

第 4 轮发现 `ERRATA_SRC5 §5.3`"无条件删除"与 `CR-04/CR-06`"直接 rename"互相矛盾。**裁决依据是数据库代次，不是文件状态**：

| DB 侧 | `.tmp` 的地位 | 动作 |
|---|---|---|
| `G = J`（未提交） | 明文**未生效**，删掉只损失一次随机数生成 | **可删除**（`§5.3` 的"删除重建"在此成立） |
| `G = J + 1`（**已提交**） | `.tmp` 是**唯一**的明文副本（DB 里只有验证器，不可逆） | **必须保留**，且**禁止**任何"启动即清理"逻辑触碰它 |
| `G > J+1` 或不可读 | 判定不了 | **保留不动**，转人工（CR-16） |

**这就是矛盾的解法**：`§5.3` 的"无条件删除"错在"无条件"三个字。正确的规则是 **"仅在代次证明未提交时删除"**。而"证明"的能力来自 D-16 批准后的代次机制——所以 **B-2 的这条结论依赖 B-1**。

### 4.2 fsync 失败时的停止策略

| 相位 | `fsync` 失败 | 动作 |
|---|---|---|
| 写 `.tmp` 时 | 数据可能未落盘 | **不 replace**；若 `G=J` → 删 `.tmp`，重试整轮；若 `G=J+1` → 保留 `.tmp`，转 **CR-15** 等授权 |
| 写 journal P1/P4/P5 时 | 相位不可信 | 立即 `exit 5`（后置断言/持久化失败），**不继续任何文件动作**；保留现场 |

**禁止**：fsync 失败后"反正试一次 rename 看看"。那会把"确定失败"变成"状态未知"。

---

## 5. `ReplaceFileW` 三个失败码的处理要求（D-17 材料）

| 失败码 | 文档描述 | 之后的真实状态 | 必须的处理 |
|---|---|---|---|
| **1176** `ERROR_UNABLE_TO_MOVE_REPLACEMENT` | "The replacement file could not be renamed. If *lpBackupFileName* was specified, the replaced and replacement files retain their original file names. **Otherwise, the replaced file no longer exists and the replacement file exists under its original name.**" | **目标名消失、`.tmp` 仍在原名** → 若此时误判"已替换"，应用会读不到 SRC-5 | 必须显式检测"目标不存在"→ 走 CR-16 停机，**不得**重试 rename 覆盖判断 |
| **1177** `ERROR_UNABLE_TO_MOVE_REPLACEMENT_2` | "The replacement file could not be moved. The replacement file still exists under its original name; however, it has inherited the file streams and attributes from the file it is replacing. **The file to be replaced still exists with a different name.**" | **同时存在两份**：`.tmp` + 一个被改名保留的旧文件 → **明文副本翻倍** | 必须能枚举出那个"不同名"的残留并删除；否则违背"不留副本"原则。**这是 ReplaceFileW 最难处理的一格** |
| **1175** `ERROR_UNABLE_TO_REMOVE_REPLACED` | "The replaced file could not be deleted. The replaced and replacement files retain their original file names." | 两条都在、名字都正常 → 未生效 | 可安全重试（有界）或转 CR-15 |

**结论**：若 D-17 批准 `ReplaceFileW`，**1177 必须有一条专门的清理路径**（枚举目录 → 找出非 `app-db.env`/非 `.tmp` 的同 ACL 文件 → 删除）。而这条路径本身就是一个"删除未知文件"的高危操作。

> 这也是本报告**推荐 `os.replace`** 的主要理由之一：`os.replace` 只有成功/失败两种结果，**不存在"两份都在"的中间态**。

---

## 6. 推荐方案（供 D-17 参考，最终由创始人裁决）

| 项 | 推荐 | 理由 |
|---|---|---|
| 替换 API | **`os.replace`** | 单一代码路径（init/rotate 相同）；无 flags 但也不需要；**无"两份都在"的中间态**；不引入自写 FFI |
| 数据持久化 | **`flush` + `os.fsync(fd)`** | 文档明确、标准库、可测 |
| journal 持久化 | **同上 + `END`/CRC32 + 原子写** | 见 §3 |
| 写入穿透 | **不追求** | 三条 API 路径要么不可达、要么被明确标为 "not supported" |
| D-3（重命名断电持久性） | **如实保留 UNKNOWN** | 见 §7 的停止策略 |
| ACL | 每次替换后 `icacls` 断言（B-7） | `os.replace` 后 ACL 来自 `.tmp` → 需实测确认 |

---

## 7. UNKNOWN 的停止策略（任务书要求）

**D-3 无法证明，因此不能靠"证明"来保证，只能靠"检测 + 停机"来兜底**：

| 措施 | 作用 | 不能做什么 |
|---|---|---|
| `os.fsync` 返回成功 | 数据已在设备上 | 不证明目录项已持久 |
| 替换后**回读比对**（进程内明文仍在） | 检测截断/零填充/写错文件 | **不能**证明断电后仍如此（读的是页缓存） |
| 回读成功后才丢弃明文 | 保证"文件内容 = 我们写的内容" | 同上 |
| journal 记 `P5` 且 fsync | 记录"文件侧已完成" | 若这一条本身丢失，则回到 P4 分支 |
| **`credgen` 退出前执行一次 T-08 认证** | **唯一能证明"文件可用"的手段** | 需要连库（属实施期） |
| 若 T-08 失败 | 说明文件内容不正确 → **转 CR-16，停机要授权** | 不得自动重生成（会二次变更 DB） |

**明确写出**：断电发生在 `P4 已落盘` 与 `P5 已落盘` 之间时，可能表现为 **DB 已提交、文件仍旧值**，而 `credgen` 当时已返回 0。**这不是可以通过本地机制消除的**——它是"两个资源没有共同事务"的直接后果。第 3 轮 §4.1 已正确否认跨资源原子性；本设计只是把这句话落到文件侧。

---

## 8. 结论

| 核验项 | 判定 | 说明 |
|---|---|---|
| 是否把 `os.replace` 成功等同于断电后数据完整 | **已纠正** | §1 四层拆分；§2.2 明确 flags 不可达 |
| D-1 数据持久化 | **PASS** | `flush`+`os.fsync`，文档逐字 |
| D-2 名称层原子性 | **PASS** | `MoveFileEx(REPLACE_EXISTING)` 目录项替换 |
| D-3 重命名断电持久性 | **UNKNOWN（如实保留）** | 三条路径均无法强制；配 §7 停止策略 |
| D-4 journal 持久化 | **PASS** | 原子写 + fsync + `END` + CRC32 |
| `.tmp` 存亡规则 | **PASS** | §4.1 由 DB 代次决定 → **关闭 R-26** |
| CRC32 能力边界 | **PASS** | §3.4 明确"仅检测意外损坏" |
| fsync 失败停止策略 | **PASS** | §4.2 |
| 三个 ReplaceFileW 失败码 | **PASS（若采用）** | §5 逐码给处理要求 |
| 是否引入"两份明文"风险 | 仅在采用 `ReplaceFileW` 且 1177 时 | 故推荐 `os.replace` |
| 本项判定 | **PASS** | 2 项 UNKNOWN 已如实保留并配停止策略 |

---

*本文件为 Rev3 静态设计修订。所有 API 行为引文来自 Python 3.13 与 Windows SDK 官方文档；代码为形状说明，未调用任何 Win32 写入 API、未创建任何文件。*
