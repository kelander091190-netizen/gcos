# ROLE-M 管理员凭据传输设计（REV3）

**归属**：`GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-LIFECYCLE-ERRATA-002`（E-07）
**状态**：`DESIGN ONLY — NOT AUTHORIZED FOR EXECUTION`
**结论先行**：存在**可证明安全**的运行时路径（libpq `passfile`），**不判 BLOCKED**；但存在一个**残余的 staging 暴露**，必须由 D-14 单独授权，且不得被描述为"已消除"。

---

## 0. 为什么这件事比 SRC-5 更难

SRC-5 是"我们要创建的新秘密"，可以从产生那一刻起就按规矩来。
ROLE-M 的凭据（`db.env:POSTGRES_PASSWORD`）是**已经存在**的：它已经以明文躺在 `db.env` 里，**已经在 `I:\GCOS` 的历史备份里**（R-18）。所以 E-07 要解决的不是"如何安全地产生它"，而是"如何让 `credgen` 使用它，而不新增任何一条泄露通道"。

这两件事的难度不同：前者可以设计，后者只能"不再扩大"。

---

## 1. 信任边界

```
┌──────────────────────────── 宿主（Administrator / 专用服务账户）─────────────┐
│                                                                             │
│  ┌─────────────┐   ① 读（文件 I/O，无 argv / 无 env）                       │
│  │ db.env      │──────────┐                                                 │
│  │ (SRC-1，已存)│          │                                                 │
│  └─────────────┘          v                                                 │
│                    ┌──────────────┐  ② 派生（一次性）                       │
│                    │ stage 步骤   │────────> admin.pgpass (0600, 非备份域)   │
│                    └──────────────┘                                         │
│                                              │ ③ 运行时由 **libpq 自己** 读   │
│                                              v                              │
│  ┌──────────────────────┐   ④ DSN 只含 passfile=<路径>                      │
│  │ credgen（rotate/init）│──────────────> 连接                                │
│  │ Python 堆内 **无明文** │                                                 │
│  └──────────────────────┘                                                   │
└───────────────────────────────────┼─────────────────────────────────────────┘
                                    │ TCP 127.0.0.1:55432（SCRAM 认证）
                                    v
┌──────────────────── 容器 postgres:16.6（信任边界外）───────────────────────┐
│  · docker inspect 可读：容器 env、Cmd、Env  ← 秘密绝不可进入此处            │
│  · 容器内任意进程可读 /proc/*/cmdline        ← 秘密绝不可进入 argv          │
│  · 服务端日志 / pg_stat_activity / WAL       ← 只允许出现 VERIFIER          │
└─────────────────────────────────────────────────────────────────────────────┘
```

**边界的三条推论**：

1. **宿主的文件系统是唯一可信的秘密载体**（在 ACL 生效的前提下）。
2. **容器侧的一切都是"可被第三方读取的"**：`docker inspect`、`docker top`、`docker exec`、镜像层。任何"把秘密送进容器"的方案都等于公开。
3. 因此：ROLE-M 凭据**必须留在宿主**，由宿主的 libpq 在本地读取。容器只承担"被认证"的角色，永不承担"持有认证材料"的角色。

---

## 2. 六条硬性禁止，逐条给出"为什么必然失败"

任务书列了六条禁止。逐条说明它们不是"不推荐"，而是**在机制上必然泄露**。

| # | 禁止项 | 为什么必然泄露（机制层面） |
|---|---|---|
| 1 | 命令行参数携带秘密 | argv 是进程的**公开属性**：`/proc/<pid>/cmdline`（`0444`）、`ps auxww`、`docker top` 均可读，且**在整个进程生命周期内持续可读**，不是瞬时窗口 |
| 2 | 容器环境变量携带秘密 | 容器 env 被持久化进容器配置：`docker inspect` 的 `Config.Env` **原样打印**；不随进程退出消失；常被贴进工单/截图/CI 日志 |
| 3 | `docker inspect` 可读的注入方式 | 同上——任何写进容器配置的 `-e` / `--env-file` / `environment:` 都落在 `Config.Env` |
| 4 | 明文进入 SQL | psql/驱动在客户端替换变量后，明文**作为语句文本上行** → 进入 `pg_stat_activity`、`log_statement`、`log_min_error_statement` 三条通道；且 WAL 会记录 |
| 5 | 明文进入日志/报告/stdout/stderr/备份 | 一旦进入，**副本数与留存期都不可控**；备份侧还有 `managed_count=80 > retention=20` 的历史副本无法清理 |
| 6 | 未经审查的临时文件方案 | 临时文件默认落在 `%TEMP%`（多进程可枚举）或 `E:/tmp`（**是备份源**）→ 静默进入 ZIP |

**共同点**：这六条都试图"把秘密搬运到使用点"。而正确的思路是**不搬运**——让秘密留在原地，让读取发生在原地的同一个进程里。

---

## 3. 采用的机制：libpq 密码文件（`passfile`）

### 3.1 官方机制原文（VERIFIED）

来源：`PostgreSQL 16 — 34.16 The Password File`（`libpq-pgpass.html`）

> The file `.pgpass` in a user's home directory can contain passwords to be used if the connection requires a password (and no password has been specified otherwise). On Microsoft Windows the file is named `%APPDATA%\postgresql\pgpass.conf` ... **Alternatively, the password file to use can be specified using the connection parameter `passfile`** or the environment variable `PGPASSFILE`.
>
> This file should contain lines of the following format:
> ```
> hostname:port:database:username:password
> ```
> Each of the first four fields can be a literal value, or `*`, which matches anything. **The password field from the first line that matches the current connection parameters will be used.** ... If an entry needs to contain `:` or `\`, escape this character with `\`.
>
> **On Unix systems, the permissions on a password file must disallow any access to world or group**; achieve this by a command such as `chmod 0600 ~/.pgpass`. If the permissions are less strict than this, the file will be ignored. **On Microsoft Windows, it is assumed that the file is stored in a directory that is secure, so no special permissions check is made.**

### 3.2 为什么这是"可证明"而不是"看起来可以"

| 性质 | 说明 | 等级 |
|---|---|---|
| 秘密**不进入 argv** | `passfile` 是**连接参数的值是一个路径**，不是秘密 | VERIFIED |
| 秘密**不进入环境变量** | 走 DSN 参数而非 `PGPASSFILE`；即使走 `PGPASSFILE`，env 里也只有路径 | VERIFIED |
| 秘密**不进入 SQL** | 该机制只影响认证握手（SCRAM），与语句无关 | VERIFIED |
| 秘密**不进入 Python 堆** | libpq 在 C 层解析文件并直接用于 SCRAM 计算；psycopg2 只传路径 | STATICALLY SUPPORTED |
| 秘密**不进入 `conn.dsn`** | DSN 里只有 `passfile=`，故 `conn.dsn` 不含口令 | STATICALLY SUPPORTED |
| 秘密**不进入日志** | libpq 不打印密码；认证失败只回 `fe_sendauth` / SQLSTATE 类 | VERIFIED（文档未提供任何打印密码的路径） |
| **Windows 不做权限检查** | **这是陷阱**：ACL 松了 libpq 也照用，不会报错 | VERIFIED（文档原句） |

**最后一条是本设计最容易被忽略的地方**：在 Unix 上把 `.pgpass` 权限设成 `0644`，libpq 会**拒绝使用**并报错——这是一个天然的"安全网"。**Windows 上没有这个网**。所以：

> **控制 C-ACL（强制）**：`admin.pgpass` 的 ACL 必须由我们保证（见 `ERRATA_SRC5_LIFECYCLE_DESIGN.md` §3）。**不得**依赖 libpq 的权限检查，因为在 Windows 上它不存在。验收时必须用 `icacls` 显式断言，而不是"能连上就说明没问题"。

### 3.3 文件内容（形状说明，不含任何真实值）

```
127.0.0.1:55432:gcos_dev:<ROLE-M>:<POSTGRES_PASSWORD>
```

设计要点：

| 要求 | 理由 |
|---|---|
| 四段全为字面值，**不用 `*`** | `*` 会匹配任何 host/db/user，等于把该口令扩大适用到所有连接 |
| 只放**一行** | 多行会引入"第一条匹配优先"的顺序依赖，容易被后来的行悄悄影响 |
| host 用 `127.0.0.1` 而非 `localhost` | 避免解析顺序变化导致匹配失败；也与连接串一致 |
| 保留 `\` 与 `:` 转义 | 若口令含这两个字符，未转义会导致字段错位（**静默匹配失败**，表现为"口令错"而非"格式错"） |
| 端口写死为容器的发布端口 | 防止误连到 dev 实例（`docker-compose.dev.yml` 的 5432） |

### 3.4 连接串（DSN）形状

```
DESIGN-PSEUDOCODE
─────────────────────────────────────────────
dsn = "host=127.0.0.1 port=55432 dbname=gcos_dev user=<ROLE-M> "
      "passfile=C:/Users/Administrator/.gcos_secrets/admin.pgpass "
      "connect_timeout=5 application_name=credgen"
conn = psycopg2.connect(dsn)      # ← DSN 中无口令
─────────────────────────────────────────────
```

**判据（可静态检查）**：`credgen` 源码中不得出现 `password=` 形式的连接参数，也不得出现 `os.environ["PGPASSWORD"]`。

**失败模式**：若 `admin.pgpass` 缺失或无法匹配，libpq 在非交互场景下**不会弹提示**，而是返回 `fe_sendauth: no password supplied` → `credgen` 以退出码 `4` 终止。这是 **fail-closed**，符合预期。

---

## 4. staging：本设计唯一的残余暴露（必须如实登记）

### 4.1 问题

`admin.pgpass` 不会凭空出现。它必须从 `db.env`（SRC-1，明文 `POSTGRES_PASSWORD`）派生一次。**这一次派生过程中，明文必然在某个进程的内存里出现过。**

如果不承认这一点，就等于把"我在内存里处理过明文"说成"明文从未被处理"——那是虚假陈述。

### 4.2 设计：把暴露压缩到"一次、可审计、不落日志"

```
DESIGN-PSEUDOCODE  ——  credgen stage-admin（一次性，不是每次轮换都跑）
─────────────────────────────────────────────────────────────
1. 以只读方式打开 db.env，**单遍流式解析**：
   只保留键名恰为 POSTGRES_PASSWORD 的那一行的值；
   其余行的值不进入任何具名变量（读完即丢）。
2. 组装 pgpass 行：<host>:<port>:<db>:<ROLE-M>:<value>（按需转义 : 与 \）
3. 写入 .gcos_secrets/admin.pgpass.tmp（0600，同目录）
4. os.replace -> admin.pgpass（同卷原子替换）
5. 清零 value（bytearray 尽力而为）；不打印、不记录
6. stdout 只输出：STAGED ok entries=1（无值、无长度、无哈希）
7. 退出码 0
─────────────────────────────────────────────────────────────
```

| 属性 | 值 |
|---|---|
| 频率 | **一次**（首次部署）；口令轮换后重跑一次 |
| 输入 | `db.env`（已存在的文件） |
| 输出 | `admin.pgpass`（0600，非备份域） |
| stdout | 仅布尔/计数 |
| argv | 无秘密（最多一个 `--from <path>`，路径不是秘密） |
| 内存 | 明文短暂存在；尽力清零；**不承诺零残留** |
| 残留风险 | 进程崩溃时的 core dump / 页面文件可能含明文 → **INFERRED**，无法静态排除 |

### 4.3 为什么不用"人工用记事本粘贴"

看似更"干净"（不经过程序），实际更差：

- 剪贴板可被任意同会话进程读取，且剪贴板历史（Win+V）会留存；
- 编辑器可能生成 `.bak`、临时文件、最近文件记录；
- **无审计**：没有任何记录证明"人粘贴的是哪个值、粘对没有"；
- 无法重复（口令轮换后要再做一次，每次都是手工风险）。

程序化 staging 至少满足：**可重复、有退出码、有审计行、无剪贴板**。

### 4.4 staging 之后，运行时不再触碰明文

这是本设计的核心分层：

| 阶段 | Python 堆内是否有明文 | 频率 |
|---|---|---|
| `stage-admin` | **有**（短暂） | 一次 |
| `init` / `rotate` | **无**（libpq 内部处理） | 每次 |
| `probe` | 无（只用合成串 + md5） | 每次 |

**结论**：长期运行路径（init/rotate）是可证明的；一次性 staging 是已登记、已最小化、需单独授权的残余暴露。

---

## 5. 凭据生命周期

| 阶段 | 动作 | 载体 | 留存 |
|---|---|---|---|
| 产生 | 既有事实（`db.env` 已有） | `db.env` | 已存在，不在本轮改变 |
| 派生 | `credgen stage-admin` | `admin.pgpass` | 常驻（0600，非备份域） |
| 使用 | libpq 读取 → SCRAM 握手 | 仅进程内存 | 单次连接内 |
| 轮换 | 管理员口令变更时**必须同步重跑 staging** | — | 旧 `admin.pgpass` 被原子覆盖 |
| 销毁 | `os.remove(admin.pgpass)`；不保证 SSD 物理擦除 | — | 见下 |

**销毁的诚实声明**：

- `os.remove` 只解除目录项，**不覆写扇区**；SSD 的 wear-leveling 与 TRIM 使"覆写"本身也不可靠。
- Windows 上真正的残留可能存在于：卷影副本（VSS）、页面文件、休眠文件、NTFS 日志（`$LogFile`）、USN 日志。
- 因此：**"删除"不等于"销毁"**。合规表述只能是"该文件在文件系统层面已不可访问"，不得写成"秘密已彻底销毁"。

---

## 6. 权限最小化

### 6.1 数据库侧

| 项 | 要求 |
|---|---|
| ROLE-M 的权限 | 不得不为 `rolsuper`（四项 GUC 是 `PGC_SUSET`，见第 2 轮 E-04） |
| 缓解 | `credgen` 只执行三类语句：`SET LOCAL`、`SELECT`（断言）、单条 `ALTER/CREATE ROLE ... PASSWORD`。**不执行 DDL/DML/GRANT** |
| 审计 | 运行前后 catalog 快照 diff（CA-2..CA-5）；`pg_auth_members` diff=0 |

### 6.2 操作系统侧

| 项 | 现状 | 建议 |
|---|---|---|
| 运行账户 | `Administrator`（全域权限） | **建议**改用专用本地账户 `gcos_credgen`（非管理员），仅授予 `.gcos_secrets` 读权限 + venv 执行权限 |
| 网络 | 需连 127.0.0.1:55432 | 仅需回环；无外网需求 → 可由防火墙规则限制 |
| 文件写权限 | 需写 `.gcos_secrets`（.tmp / journal / rotate 后的 SRC-5） | 仅该目录 + venv 目录 |

> **为什么专用账户是"建议"而不是"必须"**：即使换成非管理员账户，`credgen` 仍然在数据库侧是超级用户——**权限集中不会被消除，只会从"OS+DB 双高"降到"DB 单高"**。这是净改善，但不是根治。是否值得引入一个新账户（及其口令/生命周期管理），属于 D-15 的取舍。

---

## 7. 结论与判定

| 问题 | 结论 |
|---|---|
| 是否存在可证明安全的运行时传输路径 | **存在**：libpq `passfile`，秘密不进入 argv/env/SQL/日志/Python 堆/`conn.dsn` |
| 是否判 BLOCKED | **不判**。运行时路径可证明；唯一不能证明的是"一次性 staging 期间的内存驻留" |
| 该残余暴露是否已登记 | 是（§4.2、R-21），并绑定 D-14 授权 |
| 是否设计了不安全降级 | **否**。未采用 `PGPASSWORD`、DSN 内 `password=`、`docker exec`、trust 认证等任何降级 |
| 最容易被忽略的陷阱 | **Windows 上 libpq 不检查 `passfile` 权限** → ACL 必须由我们保证并被验收 |

**残余风险**

| 编号 | 风险 | 等级 |
|---|---|---|
| **R-21** | `stage-admin` 期间明文驻留进程内存，可能经 core dump / 页面文件残留 | INFERRED / 不可静态排除 |
| **R-22** | `admin.pgpass` 与 `db.env` 双副本，轮换时可能不同步 → 一侧陈旧导致认证失败 | 可检测（fail-closed），不可自动修复 |
| **R-23** | 专用 OS 账户若被采用，其自身凭据又成为新的生命周期问题 | 由 D-15 裁决 |

---

*本文件为设计产物。DSN 与文件内容均为形状说明；"可证明"仅指"不经由已列举的通道"，不代表"零暴露"。*
