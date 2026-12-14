# R3：Windows libpq passfile 技术核验

**归属**：`GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-IMPLEMENTATION-READINESS-REVIEW-001`
**审查对象**：第 3 轮 `ERRATA_ROLE_M_SECRET_TRANSPORT_DESIGN.md`（E-07：`admin.pgpass` 传输路径）与 `ERRATA_SRC5_LIFECYCLE_DESIGN.md` §3（ACL 要求）
**证据来源（精确版本）**：
- PostgreSQL 16 官方文档 §34.16 `The Password File`（`https://www.postgresql.org/docs/16/libpq-pgpass.html`，本次逐字抓取）
- PostgreSQL 16 官方文档 §34.18 `Connection Strings` 之 `passfile` 条目（`libpq-connect.html`，本次逐字抓取）
- 本机 Python 3.13.14 / Windows 11 10.0.26200 的 `icacls` 与文件系统实测（只读）

**结论**：**PASS（有条件）**。`passfile` 作为"秘密不进 argv / 不进 env / 不进 SQL / 不进 Python 堆"的传输机制**技术上成立**；但第 3 轮有 **3 处需要修正**（`0600` 表述、文件不存在不报错未被利用为断言、转义规则未与口令字母表联动），且 **4 项必须标 UNKNOWN**（引入版本、`passfile` 与 `PGPASSFILE` 优先级、密码是否可能进错误消息、ACL 在替换后的实测结果）。

---

## 1. 逐项核实（任务书列的 9 问）

### 1.1 `passfile` 能否指定独立路径？

**能。** 三条路径并存，文档逐字：

> "Alternatively, the password file to use can be specified using the connection parameter **passfile** or the environment variable `PGPASSFILE`."
> —— §34.16

> "**passfile** — Specifies the name of the file used to store passwords (see Section 34.16). Defaults to `~/.pgpass`, or `%APPDATA%\postgresql\pgpass.conf` on Microsoft Windows. **(No error is reported if this file does not exist.)**"
> —— §34.18

| 项 | 结论 | 等级 |
|---|---|---|
| 可指定任意绝对路径 | 是 | VERIFIED（文档） |
| 不进 argv | 是（作为 DSN 字符串的一部分传给 `PQconnectdb`，DSN 不是 argv） | VERIFIED |
| 不进环境变量 | 是（用连接参数而非 `PGPASSFILE`） | VERIFIED |
| 默认值在 `%APPDATA%` | 是 → **必须显式指定**，否则会用 `%APPDATA%\postgresql\pgpass.conf`（该路径当前不存在，见 §1.9） | VERIFIED |

> **实施约束（新增）**：必须**显式**写 `passfile=<绝对路径>`，**不得**依赖默认值。理由：默认值是 `%APPDATA%`，而 `%APPDATA%` 在漫游配置文件场景下可能被同步到域服务器——**一个本地秘密被同步到网络上**，这是最坏的一类泄露，而它只需要"忘了写参数"就会发生。

### 1.2 Windows 下 ACL 实际处理

**文档明说：不检查。** 逐字：

> "On Unix systems, the permissions on a password file must disallow any access to world or group; achieve this by a command such as `chmod 0600 ~/.pgpass`. **If the permissions are less strict than this, the file will be ignored.** On Microsoft Windows, **it is assumed that the file is stored in a directory that is secure, so no special permissions check is made.**"
> —— §34.16

拆成两条**方向相反**的结论，必须同时写进设计：

| 平台 | 行为 | 安全含义 |
|---|---|---|
| Unix | 权限过宽 → **文件被忽略** | 有"安全网"：配置错了会失败（fail-closed） |
| **Windows** | **完全不做检查** | **没有安全网**：ACL 松了照样用，**不会报错、不会告警、不会有任何痕迹** |

**判定**：

| 项 | 结论 |
|---|---|
| 第 3 轮是否已识别此陷阱 | **是**，`ERRATA_ROLE_M:97` 标为"这是陷阱"、`:101` 立了控制项 C-ACL → **PASS** |
| "能连上就说明 ACL 没问题"这一推论是否被明确禁止 | **是**（`:101`） → **PASS** |
| 是否把 Unix `0600` 直接当作 Windows ACL 已合格 | **部分犯了**：`ERRATA_ROLE_M:154` 仍写"写入 `.tmp`（**0600**，同目录）" → **表述缺陷**（见 F-R3-1） |

### 1.3 字段格式与特殊字符转义

**格式（逐字）**：

> "This file should contain lines of the following format:
> `hostname : port : database : username : password`
> (You can add a reminder comment to the file by copying the line above and preceding it with `#`.) Each of the first four fields can be a literal value, or `*`, which matches anything."
> —— §34.16

**转义（逐字）**：

> "If an entry needs to contain `:` or `\`, escape this character with `\`."
> —— §34.16

**匹配规则（逐字）**：

> "The password field from **the first line that matches** the current connection parameters will be used. (Therefore, put more-specific entries first when you are using wildcards.)"
> —— §34.16

**主机名匹配细节（逐字）**：

> "The host name field is matched to the `host` connection parameter if that is specified, otherwise to the `hostaddr` parameter if that is specified; if neither are given then the host name `localhost` is searched for."
> —— §34.16

| 项 | 结论 | 等级 |
|---|---|---|
| 五字段顺序 | `hostname:port:database:username:password` | VERIFIED |
| 前四段支持 `*` | 是 | VERIFIED |
| **第一条匹配生效** | 是 | VERIFIED |
| `:` / `\` 需 `\` 转义 | 是 | VERIFIED |
| 注释行 `#` | 支持 | VERIFIED |
| 未指定 `host` 时按 `localhost` 匹配 | 是 → **设计若用 TCP 连 `127.0.0.1`，建议 hostname 段直接写匹配值而非 `*`** | VERIFIED |

> **设计缺陷（重要）**：第 3 轮**没有规定这五个字段的具体取值**。若实施者写成 `*:*:*:*:<password>`，则**任何主机、任何库、任何用户的连接都会命中这一行** —— 这把"仅 credgen 使用 ROLE-M"的最小权限原则打掉了：同一台机器上任何以该文件为 passfile 的 libpq 连接（哪怕是别的工具）都会拿到 ROLE-M 的口令。
> **必须收紧为**：`127.0.0.1:5432:<目标库>:gcos_test_admin:<password>`（四段全字面量），**禁止 `*`**。这一条比"文件放哪"更容易出错，因为 `*` 看起来"更通用更省事"。

### 1.4 密码含冒号 / 反斜杠时的编码

**答案：技术上可转义，但设计上应当直接避免——让口令字母表不包含这两个字符。**

两种方案对比：

| 方案 | 做法 | 风险 | 判定 |
|---|---|---|---|
| (a) 转义 | 写入前 `\` → `\\`，`:` → `\:`；读取时由 libpq 反转义 | 需自己实现转义/反转义；**转义表错一个字符，口令就悄悄错了**，而错误表现为 `28P01`，与"口令本来就不对"**无法区分** | 可行但不推荐 |
| (b) **字母表排除** | 生成口令时**不使用** `:` 与 `\`（推荐 `A-Za-z0-9` 或 `A-Za-z0-9-_`） | 无转义、无歧义、可人工核对；熵损失可忽略（见下） | **推荐** |

**熵的量化**（这是 (b) 可接受的依据）：

| 字母表 | 每字符熵 | 32 字符总熵 | 是否满足"随机生成、不可猜" |
|---|---:|---:|---|
| 62（`A-Za-z0-9`） | log₂62 ≈ 5.954 | ≈ 190.5 bit | 远超需要 |
| 64（base64url） | 6.0 | 192 bit | 同上 |
| 95（可打印 ASCII） | ≈ 6.57 | ≈ 210 bit | 无必要 |

**结论**：为省 6.6 bit 而引入一层转义，是**用可靠性换熵**，方向错误。第 3 轮没有规定口令字母表 → **缺失项**（F-R3-2）。

> 补充：`admin.pgpass` 的**内容形态**（单行五段）与 SRC-5 的**内容形态**（`APP_DB_PASSWORD=<值>`）不同，因此**不能用同一套"结构校验"函数**。若实施者复用同一个解析器，SRC-5 的值里若含 `:` 会被误当字段分隔符 → 必须**两套独立解析**，且都在字母表层面排除歧义字符。

### 1.5 多条匹配记录的选择规则

**已答，见 §1.3：第一条匹配生效。** 补充三条实施含义：

1. **文件应只有一行**（单行策略）。多行会引入"顺序即语义"的隐式依赖，而顺序在文件被人工编辑后极易改变。
2. 若因运维需要保留多行，**必须**把最具体的放最前（文档明示）。
3. **不得**在文件里留注释以外的任何说明文字——注释虽被支持（`#`），但**注释也是文件内容的一部分**，任何"提醒自己这是 ROLE-M 口令"的注释都会在文件被误传时扩大泄露面。

### 1.6 认证失败是否可能输出文件内容或密码？

**UNKNOWN —— 文档未作任何保证。**

| 检查点 | 文档是否说明 | 结论 |
|---|---|---|
| `PQerrorMessage` / `psycopg2` 异常是否可能含口令 | **未说明** | **UNKNOWN** |
| 认证失败时是否回显 `passfile` 行内容 | **未说明** | **UNKNOWN** |
| `PQconninfo` / `conn.dsn` 是否含口令 | 用 `passfile` 时 dsn 只应含**路径**；但这是行为推断，非文档承诺 | INFERRED |

**必须采取的工程约束（不能等文档）**：

| 约束 | 理由 |
|---|---|
| 捕获异常后**只输出** SQLSTATE 类别 + 固定文案，**禁止**直接打印 `str(exc)` | `OperationalError.__str__` = `PQerrorMessage`，其内容不受我们控制 |
| **禁止**把 `conn.dsn` 写入日志（即使当前只含路径） | 一旦未来改成 `password=` 传入，dsn 就含口令；**同一行日志代码会在改动后变成泄露点** |
| 日志中 `passfile` 路径应做**目录级**脱敏（只留 `.gcos_secrets/<file>` 相对形式） | 路径本身不是秘密，但绝对路径暴露用户名与目录结构 |
| 认证失败的**重试次数为 0** | 重试只会增加日志条数与"口令错"被反复记录的机会 |

> 这一条与 R4 的"没有发现可证明的泄露路径 ≠ 能证明没有泄露"直接相关：**本节给的是"未发现"，不是"已证明没有"**。

### 1.7 `passfile` 与 DSN / 连接对象 / 日志之间的秘密边界

这是本节最有价值的结论：**边界是"三进三不进"**。

| 载体 | 口令是否进入 | 依据 |
|---|---|---|
| 进程 **argv** | **否** | DSN 作为 `connect()` 的参数传入，不是命令行 |
| 进程 **env** | **否**（用 `passfile` 参数而非 `PGPASSFILE`） | 设计选择 |
| **SQL 文本** | **否**（ROLE-M 的口令从不参与 DDL） | E-07 的设计目标 |
| **Python 堆**（`str`/`bytes` 对象） | **否** —— libpq 在 **C 层**读文件、在 C 层使用 | INFERRED（强）：Python 只传路径 |
| **`conn.dsn`** | **否**（只含 `passfile=<path>`） | INFERRED |
| **日志 / 报告 / stdout** | **设计上否**；但见 §1.6 的 UNKNOWN | 部分 UNKNOWN |
| **libpq 的 C 堆内存** | **是** —— 必然进入 | 见 R4 §2 |
| **Windows 页面文件 / 崩溃转储** | **可能** | UNKNOWN（R4） |

> **必须避免的误读**：`passfile` 方案的收益是"**口令不进入 Python 侧的任何可观测对象**"，**不是**"口令不进入进程内存"。libpq 必须把口令读进自己的缓冲区才能做 SCRAM 计算。把前者说成后者，是本设计最容易被写成"PASS"的地方。R4 会单独处理。

### 1.8 文件替换后 ACL 继承与验收方法

| 检查点 | 结论 |
|---|---|
| `admin.pgpass` 创建位置 | 必须与 SRC-5 同目录（`.gcos_secrets`），共享同一套 ACL —— 第 3 轮已如此规定 → **PASS** |
| 创建时的 ACL 来源 | 父目录可继承 ACE（`os.open` 无法指定 DACL，见 R2 §2.1）→ 父目录 ACL 是唯一控制点 |
| 轮换/替换后的 ACL | 与 R2 §2.3 同源问题：`os.replace` 后 ACL 来自 `.tmp` → **必须 `icacls` 复验** → R2 F-R2-2 同样适用于 `admin.pgpass` |
| 验收方法 | `icacls <file>`，断言：**无 `(I)`**、主体集合 ⊆ `{当前用户, NT AUTHORITY\SYSTEM}`、不含 `Everyone` / `Users` / `Authenticated Users` / `NETWORK` |
| 本机当前是否已验收 | **否**（`.gcos_secrets` 与 `admin.pgpass` 均不存在；`%APPDATA%\postgresql` 与 `~/.pgpass` 亦不存在 —— 已实测） | 

> **反向断言同样重要**：`icacls` 输出中**出现 `(I)` 即判 FAIL**。理由：`(I)` 表示该 ACE 自父目录继承，而父目录 `C:\Users\Administrator` 的 ACL 不在本设计的控制范围内 → "有 `(I)`"等价于"ACL 由我们无法控制的对象决定"。本机 `.gcos_pg16_env` 正是这种状态（三项 ACE 全部带 `(I)`），可作为"未加固"的实物对照。

### 1.9 四项必须标 UNKNOWN

| # | 事项 | 为何不能静态证明 | 影响的验收项 |
|---|---|---|---|
| **U-R3-1** | `passfile` 连接参数**从哪个 libpq 版本开始可用** | §34.18 条目未标注 "Added in"；本地 libpq 版本需 `libpq_version()` 才能确认，本轮不连接、不加载驱动 | AC-19 的 P0 三级探测应**增加第 4 项**：`"passfile" in PQconndefaults()` 选项集合 |
| **U-R3-2** | `passfile` 参数与 `PGPASSFILE` 环境变量的**优先级** | 文档只写"可以…或者…"，未写冲突时谁生效 | 设计上用连接参数、且**不设** `PGPASSFILE` → 冲突不可发生（规避而非解决） |
| **U-R3-3** | 密码是否可能出现在**错误消息 / 服务器日志 / 客户端日志**中 | §34.16 与 §34.18 均未作任何保密承诺 | 只能靠"不打印异常原文"的工程约束（§1.6） |
| **U-R3-4** | 替换后 `admin.pgpass` 的**实测 ACL** | 需先建目录、断继承、生成文件 —— 本轮全部禁止 | T-16 + `icacls` 断言 |

> 另有一条**已由文档消解**的疑点，记录以免后人重复怀疑：`password` 参数**优先于** `passfile` —— §34.16 首句"…to be used if the connection requires a password (**and no password has been specified otherwise**)"已隐含此优先级。**因此设计上必须保证 ROLE-M 连接串中不出现 `password=`**，否则 `passfile` 会被静默绕过。这条应写成硬性断言。

---

## 2. 缺陷清单

| 编号 | 缺陷 | 影响 | 替代方案 | 判定 |
|---|---|---|---|---|
| **F-R3-1** | `ERRATA_ROLE_M:154` 写"写入 `admin.pgpass.tmp`（**0600**，同目录）" | `0600` 在 Windows 上不产生 ACL 效果；实施者会以为已加固，而文档已明确 Windows **不做权限检查** → 双重失效且无告警 | 删除 `0600`；改为"由父目录继承 + 创建后 `icacls` 断言" | **FAIL（表述，但直接误导实施）** |
| **F-R3-2** | 未规定口令**字母表**，因而未消除 `:` / `\` 转义需求 | 转义实现出错时表现为 `28P01`，与"口令本就错"不可区分；且 SRC-5 与 pgpass 若共用解析器会误切分 | 字母表限定 `A-Za-z0-9`（或加 `-_`）；**禁止** `:`、`\`、空白、`#`、`=` | **FAIL** |
| **F-R3-3** | 未规定 `admin.pgpass` **五字段取值**，未禁止 `*` | 写成 `*:*:*:*:<pwd>` 会让**任何 libpq 连接**命中该行 → ROLE-M 口令对所有本机 libpq 使用者可用 | 四段全字面量：`127.0.0.1:5432:<db>:gcos_test_admin:<pwd>` | **FAIL** |
| **F-R3-4** | 未利用"**文件不存在不报错**"这一事实做正向断言 | passfile 丢失/改名后 libpq 静默跳过，唯一信号是认证失败；无法区分"口令错"与"文件没了" | `credgen` 连接前**显式 `os.path.exists(passfile)` 断言**，失败即退出码 2 | **FAIL** |
| **F-R3-5** | 未禁止 DSN 中出现 `password=` | 一旦同时出现，`passfile` 被静默绕过（§34.16 首句已隐含优先级） | 构造 DSN 后做**静态自检**：命中 `password=` 即拒绝启动（退出码 78） | **FAIL** |
| **F-R3-6** | 未规定异常处理不得打印 `str(exc)` / `conn.dsn` | `OperationalError` 文本不受控；今日不含口令，明日改动后会含 | 只输出 SQLSTATE 类别 + 固定文案；`dsn` 永不入日志 | FAIL（可文档修正） |

---

## 3. 与第 3 轮结论的差异

| 第 3 轮结论 | 本轮复核 | 差异 |
|---|---|---|
| E-07 判定"不 BLOCKED，用 `passfile` 可行" | **同意** | 无差异（机制成立） |
| C-ACL 控制项："ACL 必须由我们保证并被 `icacls` 验收" | **同意且强化** | 增加"出现 `(I)` 即 FAIL"的反向断言 |
| "Windows 不做权限检查" | **VERIFIED**（逐字原文已取得） | 无差异 |
| 未提 `passfile` 的版本要求 | 本轮新增 U-R3-1 | **新增** |
| 未提五字段写法 | 本轮新增 F-R3-3 | **新增（高危）** |
| 未提"文件不存在不报错" | 本轮新增 F-R3-4 | **新增** |

---

## 4. 本轮 R3 结论

| 项 | 结论 |
|---|---|
| `passfile` 可指定独立路径 | **PASS**（VERIFIED，文档逐字） |
| 秘密不进 argv / env / SQL / Python 堆 | **PASS**（前 3 项 VERIFIED；Python 堆为 INFERRED 强） |
| Windows ACL 无安全网 | **PASS**（已识别且立了控制项） |
| 字段格式 / `*` / 首行匹配 / 转义 | **PASS**（机制）；**FAIL**（设计未收紧字段取值、未约束字母表） |
| 认证失败不泄密 | **UNKNOWN**（文档无承诺；只能靠工程约束） |
| 替换后 ACL | **UNKNOWN**（需实施期 `icacls`） |
| 是否把 Unix `0600` 当作 Windows ACL 已合格 | **部分犯了** → F-R3-1 |
| 本项判定 | **PASS（有条件）** —— 机制可用，6 项须修正后方可实施 |
| 是否阻断实施 | **否**（不构成 BLOCKED），但 F-R3-3 与 F-R3-5 属**高危**，必须在 T-06/T-07 编码前关闭 |

---

*本文件为只读审查产物。所有文档引文为 PostgreSQL 16 官方文档逐字原文；命令与连接串为形状说明，不可执行。*
