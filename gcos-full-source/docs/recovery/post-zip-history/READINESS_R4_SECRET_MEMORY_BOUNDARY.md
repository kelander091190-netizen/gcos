# R4：Python、libpq 与操作系统的秘密暴露边界

**归属**：`GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-IMPLEMENTATION-READINESS-REVIEW-001`
**审查对象**：`ERRATA_ROLE_M_SECRET_TRANSPORT_DESIGN.md` §4.2 与 R-21；`ERRATA_PSYCOPG2_LIBPQ_API_CAPABILITY_EVIDENCE.md`（C-3 契约）；`ERRATA_002 §3`（"不进入 Python 堆"的表述）
**证据来源**：psycopg2 2.9.13 官方文档 `psycopg2.extensions`（本次逐字抓取）、PostgreSQL 16 `libpq-misc`（`PQencryptPasswordConn`）、本机 Python 3.13.14 / Windows 11 10.0.26200
**结论**：**FAIL（表述层面）** —— 机制本身可用，但第 3 轮**把"可达性边界"误写成"内存边界"**，并因此低估了 R-21。其中一条是**新发现的、可执行的泄露面**：`conn.info.password`。

---

## 1. 任务要求的核心区分（先立标尺）

> 必须区分"**没有发现可证明的泄露路径**"与"**能够证明没有泄露**"。

本文件对每条结论强制标注三档之一，**不允许含糊**：

| 档位 | 含义 | 允许的措辞 |
|---|---|---|
| **PROVEN-ABSENT** | 有结构性证据表明秘密**不经过**该载体 | "不进 X" |
| **NOT-PROVEN** | 没有发现路径，但**无法排除** | "**未发现**进入 X 的路径" |
| **PROVEN-PRESENT** | 秘密**必然**经过该载体 | "必然进入 X" |

**关键**：第 3 轮的"不进入 Python 堆"属于把 **NOT-PROVEN** 写成了 **PROVEN-ABSENT**。本节给出反例（§3.4），因此它连 NOT-PROVEN 都不成立。

---

## 2. 八个层次逐一分离

| # | 层次 | 口令是否经过 | 档位 | 依据 / 说明 |
|---|---|---|---|---|
| 1 | **Python 堆内存**（`str` / `bytes` 对象） | **视路径而定** | 混合 | 用 `passfile` 时**默认不经过**；但 `encrypt_password(password, …)` 必然把明文作为 `str` 传入 → 该调用路径下**必然经过**；且 `conn.info.password` 可随时**按需物化**（§3.4） |
| 2 | **libpq C 层内存**（`PGconn` 内部缓冲区） | **必然经过** | **PROVEN-PRESENT** | libpq 必须持有口令才能计算 SCRAM 的 `ClientProof`；`PQpass()` 的存在本身即证明其被保存在连接对象中 |
| 3 | **进程地址空间**（整体） | **必然经过** | **PROVEN-PRESENT** | 由 2 推出 |
| 4 | **Windows 页面文件 / 休眠文件 / 内存压缩** | **可能经过** | **NOT-PROVEN** | 换页由内存管理器决定，进程无法控制；Win10+ 内存压缩把页面压入压缩存储而非直接写盘，但**内容仍是秘密** |
| 5 | **崩溃转储**（WER `LocalDumps` / 内核转储） | **可能经过** | **NOT-PROVEN** | 转储是**整个地址空间**的快照；只要 3 成立，转储就含秘密。是否产生转储取决于系统配置，**不由 credgen 决定** |
| 6 | **调试器 / EDR / 系统级进程采集** | **可能经过** | **NOT-PROVEN** | 具备 `SeDebugPrivilege` 的进程可 `PROCESS_VM_READ` 读取任意进程内存；这在管理员机器上是**默认能力**，不是漏洞 |
| 7 | **文件系统临时文件** | **必然经过** | **PROVEN-PRESENT** | `.tmp` 持有明文（R2）；`admin.pgpass` 持有 ROLE-M 明文（常驻） |
| 8 | **操作系统日志与安全审计** | **未发现路径**但不可排除 | **NOT-PROVEN** | 默认无组件记录参数值；但 PowerShell 转录、ETW provider、命令审计若被启用则可能记录。**§1.6（R3）的"不打印 `str(exc)`"约束只覆盖我们自己写的代码**，覆盖不到系统组件 |

> **必须写进设计的推论**：第 1 层可以做到"默认不经过"，第 2/3/7 层**做不到**。因此本设计的正确目标不是"口令不进内存"，而是"**口令只进入必须进入的那几层，并让其余层的驻留时间最短、可观测面最小**"。把目标写成前者，会导致验收时用"没看到"代替"不存在"。

---

## 3. 七项逐条核验

### 3.1 libpq 读 `passfile` 是否意味着密码不进进程内存？

**不是。这是本轮要纠正的第一个误读。**

| 环节 | 事实 |
|---|---|
| libpq 从 `passfile` 读到口令后放在哪 | `PGconn` 结构体内（`PQpass()` 可取出） → **进程内存** |
| 是否进入 Python 堆 | **默认否**（Python 只传路径） |
| 是否进入 `conn.dsn` | 否（dsn 只含 `passfile=<path>`） |
| 是否进入 `conn.info.dsn_parameters` | **文档明示已剔除**：`psycopg2` 文档原句 "The *password* parameter is **removed** from the results." → **VERIFIED（文档）**，这是 psycopg2 做的脱敏 |
| 是否可被 Python 取回 | **可以** —— `conn.info.password`（§3.4） |

**判定**：`passfile` 的收益是"**密码不进入 Python 侧默认可观测对象**"，**不是**"密码不进入进程内存"。第 3 轮 `ERRATA_002 §3` 的"也不进入 Python 堆"在**加上"默认"二字后成立**；按原文表述判定 **FAIL**（F-R4-1）。

### 3.2 `encrypt_password()` 的实际参数与返回值边界

**文档逐字（psycopg2 2.9.13）**：

> `psycopg2.extensions.encrypt_password(password, user, scope=None, algorithm=None)`
> Return the encrypted form of a PostgreSQL password.
> Parameters:
> - **password** – the cleartext password to encrypt
> - **user** – the name of the user to use the password for
> - **scope** (`connection` or `cursor`) – the scope to encrypt the password into; **if *algorithm* is `md5` it can be `None`**
> - **algorithm** – the password encryption algorithm to use
>
> The *algorithm* `md5` is always supported. Other algorithms are only supported if the client libpq version is at least 10 and may require a compatible server version…
> Using `None` as *algorithm* will result in querying the server to know the current server password encryption setting, which is a blocking operation: query the server separately and specify a value for *algorithm* if you want to maintain a non-blocking behaviour.
> Added in version 2.8.
> See also: … libpq `PQencryptPasswordConn()`, `PQencryptPassword()` functions.

**边界逐项**：

| 边界 | 内容 | 档位 |
|---|---|---|
| **入参** | `password` 是 **Python `str`**（明文） | **PROVEN-PRESENT**（第 1 层必然经过） |
| **内部编码** | Python `str` → UTF-8 `bytes` 才能交给 C → **至少产生一份额外副本**（`bytes` 对象 + C 侧缓冲） | **PROVEN-PRESENT**（由 CPython C-API 语义推出） |
| **C 侧** | `PQencryptPasswordConn(conn, passwd, user, algorithm)` 在内部做 SCRAM：生成 salt、算 `StoredKey`/`ServerKey`，输出 base64 字符串 | **PROVEN-PRESENT** |
| **返回值** | **验证器字符串**（`SCRAM-SHA-256$<iter>:<salt>$<StoredKey>:<ServerKey>`），**不是**明文 | VERIFIED（文档："Return the encrypted form"） |
| **明文是否随返回值外泄** | 否 | **PROVEN-ABSENT**（返回值结构固定为 SCRAM 四段） |
| **`algorithm` 缺省** | `None` → 查询服务器（阻塞） → **C-3 契约已禁止**，正确 | 无缺陷 |
| **`scope` 缺省** | `None` → **仅 md5 可用**；SCRAM 必须传连接 → **C-3 契约已要求**，正确 | 无缺陷 |
| **libpq 版本门槛** | 非 md5 算法需 **libpq ≥ 10** | VERIFIED（文档："at least 10"）→ 支持 P0-c |

> **与 E-02 的一致性**：C-3 契约要求"显式 `algorithm='scram-sha-256'` + `scope` 为当前连接"，与文档完全吻合。**这部分第 3 轮是对的，本轮确认 PASS。**

### 3.3 SCRAM 验证器生成期间，秘密驻留在哪里？

**四个位置同时存在，且都在同一时刻**：

```
[1] Python str  password      ← 调用方持有；不可清零
[2] bytes       utf8(password) ← encrypt_password 内部编码产生的副本；不可清零（我们拿不到引用）
[3] C 缓冲区     passwd        ← libpq 收到的指针（指向 [2] 的缓冲）
[4] C 堆        SCRAM 中间量   ← salt / SaltedPassword / ClientKey / StoredKey / ServerKey
                                 以及 base64 输出缓冲
```

| 位置 | 由谁释放 | 释放是否等于清零 |
|---|---|---|
| [1] | GC（引用计数归零即释放） | **否**（§3.5） |
| [2] | 调用返回后立即释放 | **否** |
| [3] | 随 [2] 释放 | **否** |
| [4] | `PQfreemem` / `free` | **否**（§3.6） |

**关键结论**：SCRAM 的中间量（`SaltedPassword`、`ClientKey`）**等价于口令**（可从 `ClientKey` 反推 `SaltedPassword`，进而离线验证猜测）。因此"验证器生成结束"**不等于**"秘密生命周期结束"——中间量残留在已释放的堆块里。

> 这一段第 3 轮**完全没有**。E-02 只核对了"API 能不能用"，没有核对"用完之后的残留"。**E-02 的结论仍然成立（API 可用），但它的证据边界被高估了。**

### 3.4 新发现：`conn.info.password` 是**可执行**的秘密物化路径

**psycopg2 文档逐字**：

> `password` — The password of the connection.
> See also libpq docs for `PQpass()` for details.

**这意味着**：

```
conn = psycopg2.connect(dsn_with_passfile)     # 口令由 libpq 从文件读入 C 层
p = conn.info.password                          # ← 口令被物化为 Python str
```

| 事实 | 后果 |
|---|---|
| 用 `passfile` 时，口令**仍然**在 `PGconn` 内 | 已在第 2 层证明 |
| psycopg2 暴露了一个 getter 把它变成 `str` | 第 1 层的"默认不经过"是**可被一行代码打破的** |
| 该 getter **不做任何脱敏**（对比 `dsn_parameters` 明确剔除 password） | 两处行为不一致，说明这不是"设计保证"，只是"默认不用" |

**因此**：

| 原表述 | 修正后 |
|---|---|
| "口令不进入 Python 堆" | "口令**默认**不进入 Python 堆；**但 `conn.info.password` 可将其物化**，故该性质是**纪律**而非**结构**" |

**必须新增的实施约束**：

1. **静态检查**：源码中禁止出现 `\.info\.password`（正则），命中即 CI 失败。
2. **运行时自检**：`credgen` 启动时对 `psycopg2.extensions.ConnectionInfo` 做属性探测，**仅记录"该属性存在"这一布尔**（不取值），并写入验收记录。
3. **日志审计**：任何把 `conn.info` 整体 `repr()`/`vars()`/`__dict__` 的动作一律禁止——`ConnectionInfo` 的属性枚举会包含 `password`。

> 这条是本轮**唯一的新增可执行泄露面**，且它不在任何既有 R 编号里。**因此新增 R-28。**

### 3.5 Python 字符串不可变性与清零限制

| 事实 | 依据 | 后果 |
|---|---|---|
| `str` 在 CPython 中**不可变** | 语言语义 | 无法原地覆写 → **无法主动清零** |
| `bytes` 同样不可变 | 同上 | 同上 |
| `bytearray` **可变**，可以原地清零 | 语言语义 | 但 `encrypt_password` 只接受 `str` → **拿不到用武之地** |
| `ctypes.memset` 对 `str` 的内部缓冲 | 需要 `id()` + 偏移 hack | **未定义行为**，禁止 |
| 临时副本的来源 | f-string、拼接、`.encode()`、异常消息格式化 | 每多一次字符串操作，就多一份**不可清零**的副本 |

**可做的唯一减损**：

| 措施 | 效果 |
|---|---|
| 明文**只读一次**、只经过**必要的最少操作**（不复用、不拼接、不格式化） | 减少副本份数 |
| 生成明文后**立刻**在同一次调用内转成验证器，不留中间变量 | 缩短驻留窗口 |
| 不使用 f-string 构造含明文的字符串（任何一处都会多一份副本） | 同上 |
| 显式 `del` + 不保留引用 | 让引用计数尽快归零（**不等于清零**，但缩短窗口） |

**判定**：Python 侧"明文可被安全清除"这一命题 **PROVEN-ABSENT（不成立）**。设计不得声称"用完即清"。

### 3.6 C 层缓冲区释放是否等于可靠清零？

**不。** 三个理由，逐条独立成立：

| # | 理由 | 说明 |
|---|---|---|
| 1 | `free()` / `PQfreemem()` 的契约是"归还给分配器"，**不是"清零"** | 标准库语义 |
| 2 | 归还的内存**仍在进程地址空间内**，可被后续分配复用或直接读取 | 这就是 §2 第 5/6 层的实际内容 |
| 3 | Windows 堆（LFH）对小块的复用**不保证立即覆写** | 分配器行为，非契约 |

**因此**：`encrypt_password` 返回后，"明文已消失"是**错误**的。正确表述是"**明文的存活期结束于分配器回收，而非清零操作**"。

> 这也解释了为什么 `os.fsync` 与 `free` 是**两类不同性质**的"保证"：前者有文档承诺（数据到设备），后者**没有**（数据到哪不知道）。第 3 轮把两者都当成"清理动作"，是概念混淆。

### 3.7 错误堆栈 / 异常对象 / 调试日志是否可能保留秘密？

**可能，且有三条具体机制。**

| 机制 | 说明 | 是否已控制 |
|---|---|---|
| **traceback 帧保留局部变量** | 异常抛出时，`tb_frame.f_locals` 持有**当时作用域内的所有变量**（含明文）。只要 `tb` 被引用，明文就**不会**被回收 | **无控制**（除非禁用 `sys.excepthook` 的默认输出并显式 `except ... : pass` 后 `del tb`） |
| **异常对象链** | `__context__` / `__cause__` 会把原始异常（可能含 conninfo 片段）挂在链上 | **无控制** |
| **libpq 错误消息可能回显 conninfo 片段** | `PQconnectdb` 对非法选项会回显选项名/片段；`PQerrorMessage` 的内容**不受我们控制** | **部分控制**（R3 §1.6 已要求不打印 `str(exc)`） |
| **`traceback.print_exc()` / 日志 handler 的 `exc_info=True`** | 一次调用就把整条帧链里的局部变量**全部格式化为文本** | **无控制**（一旦有人图省事加上） |
| **交互式环境的 `sys.last_value` / `_`** | 仅在交互式解释器出现 | 不适用（credgen 非交互） |

**必须的硬约束**：

| 约束 | 可验证性 |
|---|---|
| 全局禁用 `exc_info=True`；日志只记录 `err.__class__.__name__` + `getattr(err,'pgcode',None)` | 静态检查（grep `exc_info`) |
| `except` 分支内**禁止**把异常对象赋给跨函数变量 | 代码评审项 |
| 进程退出前**不**调用 `sys.excepthook` 默认实现（用自定义 hook 只输出错误码） | 代码评审项 |
| 禁止 `print(traceback.format_exc())` | 静态检查 |

**判定**：**NOT-PROVEN**（未发现"设计层面必然泄露"，但存在至少 5 条可触发路径，且当前设计没有任何一条被显式禁止）。

---

## 4. 第 3 轮 R-21 描述的完整性评估

**原文（`ERRATA_ROLE_M:251`）**：

> | **R-21** | `stage-admin` 期间明文驻留进程内存，可能经 core dump / 页面文件残留 | INFERRED / 不可静态排除 |

**判定：描述不完整。** 缺 6 项，其中 2 项会**改变风险等级**：

| # | 缺失内容 | 为何重要 | 影响 |
|---|---|---|---|
| 1 | **范围错**：R-21 只说 `stage-admin` 期间 | 每次 `rotate` 也把**新明文**读/生成进内存，`init` 亦然 → **风险面是每次凭证操作，不是一次性** | 风险等级应上调 |
| 2 | **Python `str` 不可清零**（§3.5） | 决定"驻留时长不可控" | 使"缩短窗口"从措施变成**唯一手段** |
| 3 | **C 层释放 ≠ 清零**（§3.6） | 决定"操作结束后仍有残留" | 使"结束后即安全"的假设失效 |
| 4 | **异常/traceback 延长驻留**（§3.7） | 崩溃路径上驻留时间**远超**正常路径 | 崩溃场景（正是最可能被抓 dump 的场景）风险最高 |
| 5 | **`conn.info.password`**（§3.4） | 唯一的**可执行**物化路径 | 新增 R-28 |
| 6 | **Windows 特有载体**：WER `LocalDumps`、页面文件、休眠文件、内存压缩 | 决定"dump 是否会发生"不由我们控制 | 应显式列入 U 清单 |

**结论**：R-21 的**方向正确、范围偏窄、机制描述缺失**。应改写为 R-21 REV2（见 §6），而不是新增编号——因为它描述的是同一个风险，只是原文不完整。

---

## 5. 缺陷清单

| 编号 | 缺陷 | 影响 | 替代方案 | 判定 |
|---|---|---|---|---|
| **F-R4-1** | `ERRATA_002 §3` 写"不进入 Python 堆"，未加"默认"，也未提 `conn.info.password` | 读者会认为这是**结构性保证**；验收时会用"我们没打印"代替"不可能被取到" | 改为"默认不进入；`conn.info.password` 可物化 → 纪律性约束 + 静态检查" | **FAIL** |
| **F-R4-2** | R-21 范围仅限 `stage-admin` | 低估风险面（每次 rotate/init 都有） | 改 R-21 REV2：范围 = 每次凭证操作 | **FAIL** |
| **F-R4-3** | 未记录"Python `str` 不可清零 / C 释放不等于清零" | 设计会出现"用完即清"的错误承诺 | 写入 §3.5/§3.6 结论，禁止"彻底销毁"类表述 | **FAIL** |
| **F-R4-4** | 未禁止 `exc_info=True` / `traceback.format_exc()` / `conn.info` 整体 `repr` | 三条现成的泄露路径全部敞开 | 静态检查 + 代码评审项 | **FAIL** |
| **F-R4-5** | 未把 Windows 的 dump / 页面文件 / 休眠 / 内存压缩列为独立载体 | 无法向创始人如实说明"残余暴露" | 列 U-20，并在 D-14 的接受范围里显式写入 | **FAIL** |
| **F-R4-6**（表述） | `ERRATA_AC26 §5` 已禁用"彻底销毁"，但 `ERRATA_SRC5 §5.4` 仍用"清理""删除"并暗示已消除 | 两处口径不一致，实施者会取宽的那个 | 统一为"解除目录项引用" | FAIL（表述） |

---

## 6. R-21 REV2（建议替换原文）

| 字段 | 内容 |
|---|---|
| **编号** | R-21（REV2，覆盖原描述，不新增编号） |
| **风险** | 每次凭证操作（`init` / `rotate` / `stage-admin`）期间，明文**必然**驻留于 ①Python `str`（不可清零）②UTF-8 `bytes` 副本 ③libpq C 缓冲 ④SCRAM 中间量（`SaltedPassword`/`ClientKey`，等价于口令）；操作结束后**仍可能**残留于已释放的堆块 |
| **可观测路径** | 崩溃转储、页面文件/休眠文件、内存压缩、EDR/调试器（`SeDebugPrivilege`）、`conn.info.password`、traceback 帧 |
| **等级** | 中 → **中高**（因范围从"一次性"改为"每次"，且崩溃路径驻留时间显著更长） |
| **可否静态排除** | **不能** |
| **可减损项（非消除）** | ①明文只读一次、最少操作 ②禁止 f-string 拼接含明文 ③显式 `del` ④禁用 `exc_info`/`format_exc` ⑤禁止 `conn.info` 整体输出 ⑥静态检查 `\.info\.password` |
| **不可减损项（必须如实告知创始人）** | 上述 4 个驻留位置与 6 条可观测路径中，**没有任何一项**能由 `credgen` 自身消除 |

---

## 7. 本轮 R4 结论

| 项 | 结论 |
|---|---|
| libpq 读 `passfile` ⇒ 密码不进进程内存 | **不成立** → PROVEN-PRESENT（第 2/3 层） |
| `encrypt_password` 参数/返回值边界 | **PASS**（与 C-3 契约一致；返回值不含明文） |
| SCRAM 生成期间秘密位置 | 四个位置**同时**存在；中间量等价于口令 |
| Python `str` 可安全清除 | **不成立**（PROVEN-ABSENT） |
| C 层释放 = 清零 | **不成立**（PROVEN-ABSENT） |
| 异常/堆栈保留秘密 | **NOT-PROVEN 且无任何控制** |
| `conn.info.password` | **PROVEN-PRESENT**（新增 R-28） |
| R-21 描述完整性 | **不完整**（缺 6 项，范围偏窄） |
| "没有发现泄露路径" vs "能证明没有泄露" | 本文件的全部结论落在 **NOT-PROVEN**，**无一条**可标 PROVEN-ABSENT（除返回值不含明文这一项） |
| 本项判定 | **FAIL**（表述与范围） |
| 是否阻断实施 | **否**（机制可用），但 F-R4-1/F-R4-4 必须在编码前关闭（成本极低，收益是避免"以为安全"） |

---

*本文件为只读审查产物。所有 API 与库行为引文来自 psycopg2 2.9.13 与 PostgreSQL 16 官方文档；代码片段为形状说明，不可执行。*
