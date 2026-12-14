# R2：NTFS 文件原子替换与崩溃恢复

**归属**：`GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-IMPLEMENTATION-READINESS-REVIEW-001`
**审查对象**：第 3 轮 `ERRATA_SRC5_LIFECYCLE_DESIGN.md` §5（临时文件与崩溃残留）、`ERRATA_CREDGEN_CRASH_RECOVERY_MATRIX.csv` CR-04/CR-06/CR-07/CR-12/CR-14、`ERRATA_ROLE_M_SECRET_TRANSPORT_DESIGN.md` §（写入 admin.pgpass 的步骤 3–4）
**结论**：**FAIL**。核心问题不是"原子替换不行"，而是**第 3 轮把"目录项原子替换"当成了"数据已落盘"，并让文件侧规则与数据库侧状态各自独立判定——两者之间存在两条互相矛盾的指令**。

---

## 1. 被审对象（原文位置）

| 位置 | 原文要点 | 本轮判定 |
|---|---|---|
| `ERRATA_SRC5_LIFECYCLE_DESIGN.md:201` | "`tmp` 必须与 `app-db.env` **同目录**——因为 Windows 的 `os.replace()` 只在同一卷内保证原子性；跨卷退化为'复制 + 删除'" | 方向正确，但**只说了名称层**，未涉及数据层 |
| `ERRATA_SRC5_LIFECYCLE_DESIGN.md:219-221`（§5.3） | "写入 `.tmp` 时崩溃 → 无条件删除"；"**rename 前崩溃** → 同样删除后重新生成新值；**不复用** `.tmp` 内容" | **与 CR-04/CR-06 直接冲突**（见 §5） |
| `ERRATA_SRC5_LIFECYCLE_DESIGN.md:225` | 不复用的理由："判断完整性要么需要校验和（= 确认 oracle），要么需要重新解析" | **理由成立且是本轮最重要的正确判断之一**；但结论被 CR-04/CR-06 推翻 |
| `ERRATA_CREDGEN_CRASH_RECOVERY_MATRIX.csv:5`（CR-04） | DB 已提交、SRC-5 未写 → `auto_retry = 是（rename tmp 到 SRC-5）` | **要求复用 `.tmp`** |
| `ERRATA_CREDGEN_CRASH_RECOVERY_MATRIX.csv:7`（CR-06） | rename 前一刻崩溃 → `auto_retry = 是（直接 rename）` | **要求复用 `.tmp`** |
| `ERRATA_ROLE_M_SECRET_TRANSPORT_DESIGN.md:154-155` | "写入 `.gcos_secrets/admin.pgpass.tmp`（**0600**，同目录）" → `os.replace` | **"0600" 在 Windows 上不产生任何 ACL 效果**（见 §2.1） |
| 全库检索（`fsync` / `flush` / `FlushFileBuffers` / `落盘`） | **0 命中** | 第 3 轮**完全没有**涉及持久化屏障 |

> 检索命令与结果：对 `ERRATA_SRC5_LIFECYCLE_DESIGN.md`、`ERRATA_CREDGEN_CRASH_RECOVERY_MATRIX.csv`、`ERRATA_ROLE_M_SECRET_TRANSPORT_DESIGN.md` 三份文件做 `grep -i -E "fsync|flush|落盘"` → **无任何匹配**。这不是"我漏看了"，是原文确实没有。

---

## 2. 逐项核实（任务书列的 9 问）

### 2.1 `.tmp` 创建时是否已经处于正确 ACL 保护下？

**答案：取决于"在哪里创建"，而第 3 轮只规定了目录、没有规定创建动作本身。**

关键事实（官方文档 + 本机实测）：

| 事实 | 来源 | 等级 |
|---|---|---|
| 在 NTFS 上，新建文件**没有显式安全描述符时，DACL 由父目录的可继承 ACE 决定** | 本机实测：`.gcos_pg16_env` 目录下所有 ACE 均带 `(I)` 继承标记 | VERIFIED（本机） |
| **Python 标准库无法在创建文件时指定 DACL** —— `os.open()` / `open()` 不接受 `SECURITY_ATTRIBUTES`，全库无此参数 | 本机 Python 3.13.14 `os.open` 文档串与签名（无该参数） | VERIFIED（本机） |
| 因此**唯一控制点是父目录的 ACL**，文件自身无法在创建瞬间加固 | 由上两条推出 | INFERRED（强） |
| 若在 `%TEMP%` 创建后再移动到目标目录，且**两者同卷**（均为 `C:`），则移动**携带源文件自己的安全描述符** | `MoveFileExW` 文档："If a file is moved across volumes, MoveFileEx does not move the security descriptor with the file. The file is assigned the default security descriptor in the destination directory." → 反推同卷移动**不替换** SD | VERIFIED（文档反证） |

**因此**：`%TEMP%` 与 `C:\Users\Administrator\.gcos_secrets` **同在 `C:` 卷** → 从 `%TEMP%` 移入会**静默带入 `%TEMP%` 的宽松 ACL**，而 `errata §5.2` 禁止 `%TEMP%` 的理由写的是"多进程可枚举、清理工具会扫"，**没有写出这条更致命的技术原因**。禁对了，理由不全。

**判定**：

| 项 | 结论 |
|---|---|
| "必须在目标目录内创建 `.tmp`" 这一要求 | 第 3 轮**隐含但未明写**（§5.1 只写路径，没写"必须在该目录内创建"） |
| 若确实在目标目录内创建 | 继承 ACL **在设计上成立**（前提：目录 ACL 已断继承并加固） |
| 目录 ACL 是否已加固 | **本机未验证**（`.gcos_secrets` 尚不存在）→ UNKNOWN |
| `.tmp` 的 ACL 是否有独立验收 | **第 3 轮无此步骤** → FAIL（见 F-R2-1） |

### 2.2 `.tmp` 写完如何验证完整性而不输出秘密？

**答案：结构校验必要但不充分；本地无法完成完整性验证——这是本轮第二个重要结论。**

第 3 轮把"完整性"押在"删除重建、不复用"上（§5.3），这个选择**方向正确**；但它同时也提出了 CR-04/CR-06 的"直接 rename 复用 `.tmp`"，而**一旦要复用，就必须判断 `.tmp` 是否完整**。此时：

| 校验手段 | 可行性 | 问题 |
|---|---|---|
| 对内容做 SHA-256 与期望值比对 | **禁止** | 形成 S4 确认 oracle（`ERRATA_AC26 §…` 已定性） |
| 与数据库验证器比对 | **禁止** | 违反 I-E5（不读 `rolpassword` 字节） |
| 与进程内存中的明文比对 | **技术上可行** | 但只在**同一进程内**有效；崩溃重启后内存已无明文 → 对 CR-04/CR-06 **无效** |
| 结构校验（单行、键名恰为 `APP_DB_PASSWORD`、字符集、长度） | 可行 | **只能排除一部分截断**，见下 |

**结构校验为什么不够**：`.tmp` 内容形如 `APP_DB_PASSWORD=<32 字符>`。

| 损坏形态 | 结构校验能否发现 | 后果 |
|---|---|---|
| 截断在键名或 `=` 处 | 能（键名不符） | 安全失败 ✓ |
| 截断在值中部 | 能（长度不符，若长度固定） | 安全失败 ✓ |
| 值被**零填充**（NTFS 对未落盘区域可能返回零） | **不能**（长度正确、字符集若不校验则通过） | **静默写入错误口令** ✗ |
| 值被旧数据填充 | **不能** | 同上 ✗ |
| 值完整但写入的是**上一代**明文 | **不能**（结构完全正确） | 反例 B（R1）✗ |

> 结论：**"完整性"不能被本地静态验证**，只能靠 ①写路径的持久化屏障（§2.7）②数据库侧代次（R1 F-R1-2）③事后认证（T-08）。第 3 轮把"结构校验"当成有效性判据，是把必要条件当成了充分条件。**R1 §2.7 的前提 P4 需同步修正：结构校验必要不充分。**

### 2.3 `os.replace()` 后目标文件 ACL 是否仍满足预期？

**答案：不能假设"保留目标 ACL"，实际行为取决于用的是哪个 API——而第 3 轮没有区分。**

官方文档给出的三种行为**互不相同**：

| API | 替换后文件的 ACL 来自 | 文档原句 |
|---|---|---|
| `MoveFileEx(MOVEFILE_REPLACE_EXISTING)`（`os.replace` 的底层） | **被移动文件（`.tmp`）自己的 SD**；跨卷时改为目标目录默认 | "If a file is moved across volumes, MoveFileEx does not move the security descriptor with the file. The file is assigned the default security descriptor in the destination directory." |
| `ReplaceFileW` | **被替换文件（旧 SRC-5）的 DACL**，由函数合并过来 | "**ReplaceFile** not only copies the new file data, but also preserves the following attributes of the original file: … **DACLs** …" |
| `REPLACEFILE_IGNORE_ACL_ERRORS` 存在时的 `ReplaceFileW` | **不保留**（静默成功） | "if you specify this flag and do not have **WRITE_DAC** access, the function succeeds but the ACLs are not preserved." |

**对本设计的影响**：

- 用 `os.replace`（第 3 轮的选择）：替换后 SRC-5 的 ACL = `.tmp` 的 ACL。若 `.tmp` 在加固目录内创建 → 结果正确；若目录 ACL 未加固 → 结果错误。**并且旧 SRC-5 上任何显式 ACE 会被静默丢弃**（本设计不使用显式 ACE，故无实际损失，但这是"设计依赖"，必须写明）。
- 用 `ReplaceFileW`：结果等于"沿用旧文件 ACL"，对**首次创建**（无旧文件）无优势，对**后续轮换**更稳。
- **两个 API 都没有"替换后自动验证 ACL"的能力。**

**判定**：

| 项 | 结论 |
|---|---|
| `os.replace` 后 ACL 仍正确 | **设计上成立**（前提：`.tmp` 在加固目录内 + 目录 ACL 为最终态） |
| 是否已在本机验证 | **否**（`.gcos_secrets` 不存在，本轮禁止创建）→ **UNKNOWN** |
| 第 3 轮是否规定了替换后 `icacls` 复验 | **无** → FAIL（F-R2-2） |
| 是否把"同目录 ⇒ ACL 自动正确"当成了结论 | **是**（§5.1 判据只讲原子性，未讲 ACL 来源） → 表述缺陷 |

### 2.4 journal 写入中断时如何识别损坏状态？

**答案：第 3 轮没有给出可判定的格式，因此"损坏"目前只能靠"解析失败"识别——不足以覆盖截断。**

第 3 轮相位定义（`ERRATA_002 §4.2`）：

```
P0 IDLE → P1 PREPARED（写 journal：gen, verb, 目标）
        → （写 .tmp）→ P2 STAGED
        → 连接 + BEGIN + SET LOCAL ×4 + 前置守卫 + DDL + 断言 + COMMIT
        → P4 COMMITTED（写 journal）
        → os.replace → P5 REPLACED（写 journal）
        → 清 .tmp / 清 journal → P0
```

| 缺失项 | 后果 |
|---|---|
| 无**终止标记**（如末行 `END`） | 截断在合法字段边界时，**看起来是一个合法的、更早相位**的 journal → 相位误判为"比实际更早"，从而触发**错误的重放/删除** |
| 无**长度/校验字段** | 同上，且无法区分"截断"与"字段缺失" |
| 无**原子写**要求（先写 `.tmp` 再 replace，或写临时名再换名） | 写到一半断电 → 半文件 |
| journal 是**明文非秘密**（只含 gen/verb/target） | **加校验和没有任何 oracle 风险** → 加 CRC 的成本为零，不做的唯一原因是没写 |

**判定**：journal 损坏识别 **FAIL**（F-R2-3）。这不是"难"，是"没写"。

> 注意区分：journal **不含秘密**（`§5.1` 明示"非秘密"），所以"给 journal 加 SHA-256"与"给秘密加哈希"是**完全不同**的两件事，前者不构成 S4 oracle。这一点必须在实施任务书里写清楚，否则实施者会因为"禁止哈希"的全局记忆而不敢给 journal 加校验。

### 2.5 文件替换成功但 journal 更新失败时如何恢复？

**答案：这是 P4→P5 之间的窗口，第 3 轮 CR-07 把它归为"仅清 journal"，方向正确；但漏了"P5 本身未持久化"这一层。**

三种子情形必须分开：

| 子情形 | DB | 文件 | journal 落地相位 | 正确动作 |
|---|---|---|---|---|
| (a) replace 成功，P5 写入过程崩溃（文件半截） | 新 | 新 | 读出来是 P4 或不可解析 | **判定为 P4**：按 P4 分支"直接 rename" → 但 `.tmp` 已不存在 → rename 失败 → **必须能识别"目标已是新值"** |
| (b) replace 成功，P5 写入成功但**未落盘**，随后断电 | 新 | 新或旧（见 §2.7） | **丢失，回到 P4** | 同 (a) |
| (c) replace **失败**（目标被占用），P4 已落地 | 新 | 旧 | P4 | 见 §2.8 |

**(a)/(b) 的真实风险**：按 P4 分支执行"直接 rename(`.tmp` → SRC-5)"时，`.tmp` 已经不存在（被 replace 消耗掉了）。**第 3 轮的 CR-06 前提"tmp 完整"在 (a)/(b) 下不成立**，实施者会撞上"文件不存在"异常，然后大概率写成"忽略该异常"或"重新生成"——**前者把 P4 误当成功，后者引发第二次轮换**。

**必须补的判据**：P4 分支的动作不能是"rename `.tmp`"（不该假设 `.tmp` 存在），而应是：

```
IF .tmp 存在 AND 结构校验通过:
      rename(.tmp → SRC-5)          # CR-06 原义
ELIF .tmp 不存在 AND SRC-5 存在:
      视为"replace 已完成但 P5 未落地" → 只补写 P5，不动文件   # (a)/(b)
ELSE:
      → CR-12（DB 与文件不一致，无法判定期望值）→ 停止等授权
```

**判定**：FAIL（F-R2-4）。CR-06/CR-07 的分支条件不完备，缺"`.tmp` 不存在但文件已换"这一格。

### 2.6 原子 rename 是否能够保证断电后的持久性？

**答案：不能。这是本轮最明确的 FAIL。**

依据链（全部为官方文档逐字）：

| # | 事实 | 来源 |
|---|---|---|
| 1 | `os.replace` 的签名只有 `src`/`dst`/`src_dir_fd`/`dst_dir_fd`，**没有任何 flags 参数** → 无法请求写入穿透 | 本机 Python 3.13.14 `os.replace.__doc__`：`"Rename a file or directory, overwriting the destination."`（**全文无 atomicity / durability 字样**） |
| 2 | 底层 `MoveFileExW` 的持久化只能靠 `MOVEFILE_WRITE_THROUGH` | "**MOVEFILE_WRITE_THROUGH** … The function does not return until the file is actually moved on the disk. Setting this value guarantees that a move performed as a copy and delete operation is flushed to disk before the function returns." |
| 3 | 即使用 `ReplaceFileW`，也没有写入穿透 | "**REPLACEFILE_WRITE_THROUGH** 0x00000001 — **This value is not supported.**" |
| 4 | Python 在 Windows 上无 `os.sync` | 本机 `hasattr(os,'sync') == False` → 无法"刷整个卷" |
| 5 | `os.fsync(fd)` 在 Windows 上走 `_commit()`，只对**文件句柄**有效；Windows 没有"目录 fd"这一概念 | `os.fsync` 文档："Force write of file with filedescriptor fd to disk. On Unix, this calls the native `fsync()` function; on Windows, the MS `_commit()` function." |

**推论（必须写进设计，不能含糊）**：

- **名称层的原子性**：`os.replace` 在同一卷内是**单一目录项替换**，崩溃后名称要么指向旧文件、要么指向新文件，**不会出现"半个文件名"**。这一层成立。
- **数据层的持久性**：只有当 `.tmp` 的**数据已被 `fsync` 落盘**时，"新名称 → 新数据"才成立。否则断电后可能出现 **"名称已换、内容仍是零/旧数据/截断"**。
- **重命名元数据本身的持久性**：**无法从 Python 强制**。`MOVEFILE_WRITE_THROUGH` 不可达，`REPLACEFILE_WRITE_THROUGH` 不受支持，`os.sync` 不存在。→ **UNKNOWN（不可静态证明，也不可由 Python 消除）**。
- 残余风险因此是：**DB 已提交（P4）+ 文件仍是旧值（重命名丢失）→ CR-12 类不一致**。这**不可能**通过本地机制消除，只能靠 journal + 人工判定收敛。

> **禁止的推论**：不得由"同卷原子替换"推出"数据库与文件系统之间存在原子事务"。第 3 轮 §4.1 已经明说"两者之间没有跨资源事务，journal 只是意图日志"，这条**本轮确认正确、必须保留**。R2 的结论是：**连"文件侧自身"的持久性都没有被保证，更谈不上跨资源**。

**判定**：FAIL（F-R2-5）。

### 2.7 是否需要显式 flush / fsync / Windows 对应机制？

**答案：需要，且是强制的。当前设计完全没有——这是可直接修复的技术缺陷。**

必需序列（每一步都有不可省略的理由）：

```
f = open(tmp_path, "w", encoding="utf-8", newline="\n")
f.write("APP_DB_PASSWORD=" + secret)
f.flush()                 # ① 把 Python 缓冲交给 OS
os.fsync(f.fileno())      # ② 把 OS 缓存刷到设备（Windows = _commit → FlushFileBuffers）
f.close()
os.replace(tmp_path, src5_path)   # ③ 只有 ② 返回后，rename 才有意义
```

| 步骤 | 省略后的后果 | 依据 |
|---|---|---|
| ① `flush` | Python 缓冲未交给 OS，`fsync` 刷的是空内容 → 文件可能为 0 字节 | `os.fsync` 文档："If you're starting with a buffered Python file object f, first do `f.flush()`, and then do `os.fsync(f.fileno())`" |
| ② `fsync` | **"新名指向未落盘数据"** —— 断电后 SRC-5 可能是零填充或截断 | `FlushFileBuffers` 文档："writes all the buffered information for a specified file to the device" |
| ③ 顺序 | 若先 rename 后 fsync，rename 已把 `.tmp` 名消耗掉，**再也没有句柄可 fsync** → 数据持久性彻底失去控制手段 | 由 ①② 推出 |

**同一条规则必须同样施加于 journal**：`P1` 必须在 `BEGIN` 之前**已落盘**，否则断电后可能出现"`.tmp` 存在、journal 丢失"——而这正好命中 R1 §2.8 的"必须转 UNKNOWN"格，等于**设计自己制造停机**。

**判定**：FAIL（F-R2-6）。这是本轮**最容易修**的一项（三行代码），但也是**后果最严重**的一项（静默错误口令）。

### 2.8 如何避免把不完整文件误认为有效 SRC-5？

**答案：本地做不到；只能"写路径保证 + 事后认证"两条腿。第 3 轮给的是"结构校验 + 删除重建"，不够。**

对齐 §2.2 的结论，唯一自洽的判据是**三元组**，缺一不可：

| 判据 | 覆盖什么 | 不覆盖什么 |
|---|---|---|
| ① journal 相位 = P5 **且 journal 自身已 fsync** | "这个文件是本次操作写出来的" | journal 丢失的场景 |
| ② `.tmp`/SRC-5 结构校验通过（单行、键名精确、字符集、**长度固定**） | 键名/`=`/长度级截断 | 零填充、旧值、同长度替换 |
| ③ **T-08 以 ROLE-A 认证成功** | 内容真的能登录 | 需要连库（属实施期） |

**并且**：`credgen` **不得**把"结构校验通过"当成"可用"，也不得因为"结构校验通过"就跳过 T-08。第 3 轮 §6.3 已把 T-08 定为唯一合法验证方式——**这一条正确，应保留**；但 §5.3 的"结构/复用"讨论没有引用 §6.3，导致两节各说各话。

**另一必须补的判据**：`credgen` 读取 SRC-5 时**必须整体读取后一次性解析**，且**拒绝**任何"部分读取 + 拼接"的实现路径（否则半文件会以"值较短"的形式被接受）。这是实现约束，不是设计约束，但必须在任务书里写死。

**判定**：**UNKNOWN**（本地不可判定）——但**必须阻断**把结构校验当充分判据的实现（F-R2-7）。

---

## 3. 故障时间线（三条，均为新发现，不与 R1 重复）

### 时间线 A：fsync 缺失 → 静默错误口令（无任何一方报错）

```
t0  credgen rotate：连接成功，BEGIN，SET LOCAL ×4，ALTER ROLE … PASSWORD(V)
t1  COMMIT 成功（应答到达）→ P4
t2  open(".tmp","w") → 写入 32 字符 → **未 fsync** → close()
      （OS 缓存中；NTFS 延迟写）
t3  os.replace(".tmp" → "app-db.env")   成功（名称层原子）
t4  journal 写 P5                        成功（同样未 fsync）
t5  **断电**
t6  重启后：
      - DB：新验证器（已提交）
      - 文件：名称指向新 inode，但**数据块未落盘**
        → 实际内容可能为 空 / 零填充 / 旧数据残留
      - journal：P4 或 P5（取决于元数据是否落盘）
    T-08 认证 → 失败 → 按 §6.2 表判定"文件在，DB 口令不同" → 需创始人授权再轮换
```
**后果**：应用停机 + 一次需要授权的额外轮换。**没有任何进程报错**——`os.replace` 返回成功，`credgen` 退出码 0。
**根因**：F-R2-6。**修复成本：2 行（flush + fsync）。**

### 时间线 B：`.tmp` 复用与"无条件删除"互相覆盖（规则冲突）

```
t0  rotate：P1 写 journal(gen=7)，写 .tmp(明文 A)，P2
t1  连接 + ALTER + COMMIT 成功 → P4 写 journal
t2  os.replace 时目标被占用（见时间线 C）→ 失败
t3  进程退出（退出码 4）
t4  运维按 SRC5 §5.3 启动 credgen：
      "rename 前崩溃 → 无条件删除 .tmp，重新生成新值"
      → 删除 .tmp(A) → 生成明文 B → rotate → DB 再次变更
   按 CR-06 启动 credgen：
      "tmp 完整 → 直接 rename"
      → 文件 = A，DB = B（第二次）或 DB = A（若未再轮换）
```
**两条指令都"有出处"，但结论相反。** 实施者必然二选一：选 §5.3 会多做一次 DB 变更（方向安全，但代价是"一次本可避免的轮换"）；选 CR-06 会在"其实还没提交"的场景下用未提交的明文覆盖文件 → **文件与 DB 不一致**。
**根因**：F-R2-8（跨文件规则冲突）。**这条必须在实施前消解，不能留给实施者"按情况判断"**——因为判断依据（DB 是否已提交）恰恰是设计里没有的东西（R1 F-R1-2 无代次）。

### 时间线 C：目标文件被占用 → DB 已提交、文件未换

```
t0  P4 已落地（DB 新值）
t1  os.replace 抛 PermissionError / OSError(winerror=5 或 32)
      成因：杀毒实时扫描、Windows Search 索引、备份程序、
            或应用进程仍持有 SRC-5 句柄且未共享删除
t2  重试 N 次仍失败
t3  此时：DB 新，文件旧 → 应用下次启动认证失败（28P01）
```
**第 3 轮的 14 个场景里没有这一格**（CR-04 假设 replace 会成功）。必须新增：**CR-15「P4 后替换持续失败」→ 不得回滚 DB（不可回滚）→ 有界重试后停止并等授权**。
**依据**：`MoveFileExW` 的 `MOVEFILE_REPLACE_EXISTING` 原文要求 "provided that security requirements regarding access control lists (ACLs) are met"，且删除/改名需要目标文件的 delete 权限或父目录的 delete-child；被他人以不共享删除的方式打开时必然失败。

---

## 4. 缺陷清单

| 编号 | 缺陷 | 影响 | 替代方案 | 判定 |
|---|---|---|---|---|
| **F-R2-1** | 未要求"`.tmp` 必须在目标目录内**创建**"，只规定了路径 | 若从 `%TEMP%` 移入且同卷，**携带 `%TEMP%` 的 SD**（文档已证同卷不替换 SD） | 明写"创建点必须在 `.gcos_secrets` 内"；创建后立即 `icacls` 断言 | **FAIL** |
| **F-R2-2** | `os.replace` 之后**没有 ACL 复验**；且隐含假设"同目录 ⇒ ACL 自动正确" | 替换后 ACL 来自 `.tmp`（`os.replace`）或旧文件（`ReplaceFileW`），两种语义未区分；目录 ACL 若未最终化则静默错误 | 每次替换后 `icacls` 断言（无 `(I)`、主体 ⊆ {当前用户, SYSTEM}）；不符即 BL-4 | **FAIL** |
| **F-R2-3** | journal 无终止标记、无校验字段、无原子写要求 | 截断后表现为"更早的合法相位"→ 相位误判 → 错误重放或错误删除 | journal 用 `tmp + fsync + replace` 写入；末行固定 `END`；附 CRC32（journal 非秘密，无 oracle 风险） | **FAIL** |
| **F-R2-4** | CR-06/CR-07 分支未覆盖"`.tmp` 已不存在但文件已替换" | 实施者撞 `FileNotFoundError` 后随手忽略或重新生成 → 误判 P4 成功 / 多余轮换 | 按 §2.5 的三分支判据重写 CR-06/CR-07 | **FAIL** |
| **F-R2-5** | 把"同卷原子替换"等同于"已持久化" | 断电后"名称已换、数据未落盘"；且重命名元数据持久性**无法从 Python 强制** | 明写：名称层原子 ✓ / 数据层靠 fsync / 元数据层 **UNKNOWN**；三者在文档中分开陈述 | **FAIL** |
| **F-R2-6** | 全链路**无 flush/fsync**（三份设计文件 0 命中） | 时间线 A：静默错误口令，无任何报错 | `flush → fsync → replace`；journal 同样处理 | **FAIL** |
| **F-R2-7** | 把"结构校验"当成有效性判据（等价于充分条件） | 零填充/旧值/同长度替换全部漏过 | 结构校验降为"必要条件"；有效性 = P5 + fsync + T-08 | **FAIL** |
| **F-R2-8** | `ERRATA_SRC5 §5.3`"无条件删除、不复用" 与 `CR-04/CR-06`"直接 rename 复用"**互相矛盾** | 实施者二选一必错一个；且选 CR-06 时可能用未提交明文覆盖文件 | 以"DB 侧代次 + 是否已提交"为唯一裁决依据；`.tmp` 的存在与否**不得**单独作为判据 | **FAIL（阻断）** |
| **F-R2-9** | `ERRATA_ROLE_M §…` 步骤 3 写"写入 `.tmp`（**0600**，同目录）" | **0600 在 Windows 上不产生 ACL 效果**；实施者会以为已加固 | 删除 `0600` 表述；改为"由父目录继承 + `icacls` 验收" | FAIL（表述，但会误导实施） |

---

## 5. 与 R1 的交叉影响

| 项 | R1 结论 | R2 补充 |
|---|---|---|
| 自动重放前提 P4（`.tmp` 结构校验） | 作为充分判据之一 | **必须降级为必要条件**（§2.2）：结构校验挡不住零填充与同长度替换 |
| `.tmp` 的代次归属 | R1 要求"属于当前代" | R2 指出：**代次无法从文件本身读出**，只能由 journal 记录；journal 若被截断则代次亦丢失 → 两条要求必须由同一份**已 fsync 的 journal** 同时满足 |
| `COMMENT ON ROLE` 代次（D-16） | 唯一能阻止反例 B | R2 补充：代次写入是 DB 侧，`fsync` 管不到；但 DB 有 WAL，**代次与 ALTER 同事务 ⇒ 受 WAL 保护**，比文件侧更强。因此**代次必须放在 DB 侧，不能放 journal**——这独立地支持了 D-16 |

---

## 6. 本轮 R2 结论

| 项 | 结论 |
|---|---|
| 同卷 `os.replace` 的名称层原子性 | 成立（INFERRED，基于 CPython 使用 `MoveFileEx(REPLACE_EXISTING)`；`os.replace` 文档串本身不含 atomicity 声明） |
| 数据层持久性 | **未保证** → FAIL（F-R2-6） |
| 重命名元数据持久性 | **UNKNOWN**（`MOVEFILE_WRITE_THROUGH` 不可达；`REPLACEFILE_WRITE_THROUGH` 不受支持；无 `os.sync`） |
| `.tmp` 创建时 ACL | 设计上成立（须在目标目录内创建）；**本机未验证** → UNKNOWN |
| 替换后 ACL | 设计上成立；**无复验步骤** → FAIL（F-R2-2） |
| journal 损坏识别 | FAIL（F-R2-3） |
| 替换成功但 journal 失败 | FAIL（F-R2-4，分支不完备） |
| 不完整文件误判为有效 SRC-5 | **本地不可判定** → UNKNOWN；须以 T-08 收口 |
| 是否把原子替换扩大为跨资源事务 | **没有**（第 3 轮 §4.1 明确否认，本轮确认正确） |
| 本项判定 | **FAIL** |
| 是否阻断实施 | **是**（F-R2-6/F-R2-8 关闭前，T-06/T-07/T-19 不得启动） |

---

*本文件为只读审查产物。所有 API 行为引文均来自官方文档，命令与代码为形状说明，不可执行。*
