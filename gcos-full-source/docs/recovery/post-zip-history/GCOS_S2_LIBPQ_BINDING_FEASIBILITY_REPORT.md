# GCOS MVP-05 S2 — libpq 官方绑定能力选型核验报告

| 项 | 值 |
|---|---|
| 任务编号 | `GCOS-MVP05-S2-LIBPQ-BINDING-FEASIBILITY-001` |
| 上游任务 | `GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-SYNC-S2B-TECHNICAL-VERIFICATION-001` |
| 待解除阻塞 | `S2B-BLK-1`（无可用官方 libpq 绑定）、`S2B-BLK-2`（验证器进入 SQL 文本后的日志/统计暴露） |
| 任务性质 | **严格静态**：只读源码、官方文档、现有环境信息 |
| 生成日期 | 2026-11-29 |
| 最终状态 | `PASS — BINDING OPTION SELECTED FOR FOUNDER REVIEW` |

> 本报告只回答"是否存在可调用官方 `PQencryptPasswordConn` 的现成绑定，以及哪一条最适合 GCOS"。
> 本报告**不**构成任何数据库写入授权，**不**构成安装授权，**不**构成 S2-b 实施授权。

---

## §0 结论摘要

1. **存在两个可直接调用官方 `PQencryptPasswordConn` 的现成绑定**（psycopg2 2.9.13、psycopg 3.3.9），二者均在 Windows / CPython 3.13 上有可用二进制 wheel，**均不需要编译器、不需要宿主 libpq**。
2. **第三个方案（自编 C 小程序）在当前宿主不可行**：宿主无 `libpq.dll`、无 PostgreSQL 安装目录、PATH 中无 `gcc`/`cl`/`clang`，实施前必须先做系统级安装，改动面远大于前两者。
3. **推荐唯一方案：P-1 `psycopg2-binary==2.9.13`**（cp313-win_amd64 wheel，SHA-256 已锁定）。理由：单包、零依赖、零编译、单函数调用面、返回值释放已由绑定封装。详见 `GCOS_S2_LIBPQ_IMPLEMENTATION_RECOMMENDATION.md`。
4. **`S2B-BLK-2` 重新复核后结论发生实质性变化，且比原报告更严重**：`ALTER ROLE ... PASSWORD '<验证器>'` 会被 `pg_stat_statements` 以**原始文本（含 PASSWORD 字面量）**记录下来并落盘，**不会**被规范化文本替代。本报告对此给出源码级证据，并**明确更正** S2B 报告中把该通道标为 `UNKNOWN` 的判断。详见 §5、§6。
5. `S2B-BLK-2` 属**契约级暴露**，与选哪个绑定无关：P-1/P-2/P-3 三条路径生成的 SQL 文本完全相同。因此绑定选型可以 `PASS`，但 `S2B-BLK-2` 必须由创始人单独处置（接受残留风险，或批准事务内 GUC 抑制方案）。
6. 仍为 `UNKNOWN` 且不得推断的项目已集中列于 §7，其中最关键的是：推荐 wheel 内置 libpq 的**版本号静态不可知**，必须在安装后读取 `psycopg2.__libpq_version__` 才能转为 `VERIFIED`。

---

## §1 边界声明与执行记录

### §1.1 本次实际执行的只读动作

| 动作 | 说明 | 是否触碰数据库 |
|---|---|---|
| 读取本地源码解压件 | psycopg2 2.9.13 sdist、psycopg_c 3.3.9 sdist、REL_16_6 若干 `.c` | 否 |
| 读取 PyPI JSON 元数据 | 版本、`requires_python`、wheel 文件名/字节数/SHA-256 | 否 |
| 读取宿主环境信息 | `python -V`、`pip -V`、`node -v`、`pg` 包版本、目录存在性、PATH 可执行性 | 否 |
| 读取官方文档原文 | `log_statement`、`log_min_error_statement`、`sql-prepare`、`pg_stat_statements` | 否 |

### §1.2 明确未执行（逐条对照任务书禁令）

| 禁令 | 状态 |
|---|---|
| 安装任何软件或依赖（含 `pip install`、建 venv、下载 wheel 落盘） | **未执行** |
| 修改 `package.json` / `package-lock.json` / 任何锁文件 | **未执行** |
| 修改环境变量、数据库角色、权限 | **未执行** |
| 连接 PostgreSQL 或 Docker（含 `psql`、`docker exec`、TCP 探测） | **未执行** |
| 生成任何真实 SCRAM 验证器（含调用 `PQencryptPasswordConn`） | **未执行** |
| 执行任何 SQL / `ALTER ROLE` / Migration | **未执行** |
| 读取、输出、比较任何明文口令 | **未执行** |
| 修改 REVIEW-002 / REVIEW-003 / 任何冻结文件或历史报告 | **未执行** |
| 执行 CART-T1 / T1–T12 | **未执行** |
| 清理历史归档 | **未执行** |

### §1.3 环境快照（本次实测值）

| 项 | 值 | 标签 |
|---|---|---|
| Python 解释器版本 | `3.13.14 (main, Jun 11 2026) [MSC v.1944 64 bit (AMD64)]` | VERIFIED |
| 解释器路径 | `C:\Users\Administrator\.workbuddy\binaries\python\versions\3.13.12\python.exe`（目录名 3.13.12，实为 3.13.14） | VERIFIED |
| pip | `26.1.2` | VERIFIED |
| `psycopg2` / `psycopg` 已安装 | 均 **MISSING** | VERIFIED |
| 宿主 `libpq.dll` | `C:\Windows\System32\libpq.dll` **不存在** | VERIFIED |
| 宿主 PostgreSQL 安装目录 | `C:\Program Files\PostgreSQL` **不存在** | VERIFIED |
| `PG*` 环境变量 | 无 | VERIFIED |
| C 编译器 | PATH 中 `gcc` / `cl` / `clang` 均**不可用** | VERIFIED |
| Node | `v22.22.2` | VERIFIED |
| 项目 `pg` 包 | `8.23.1`，`lib/crypto/` 仅 `sasl.js`、`cert-signatures.js`、`utils.js`，**无验证器构建 API** | VERIFIED |

---

## §2 判定口径（四态定义）

| 标签 | 含义 | 证据要求 |
|---|---|---|
| `VERIFIED` | 已有直接证据确证 | 源码 `文件:行号` 或官方文档原文 |
| `STATICALLY_SUPPORTED` | 由已确证事实逻辑闭合推出，无单点直接引用 | 需列出推导链 |
| `UNKNOWN` | 未核验，或当前授权下不可核验 | 必须写明"如何转为 VERIFIED" |
| `BLOCKED` | 已确证不可行 | 需给出证伪证据 |

**纪律**：`UNKNOWN` 不得在后续章节被当作事实使用；`STATICALLY_SUPPORTED` 不得被表述为 `VERIFIED`。

---

## §3 十问逐条回答

### Q1 是否真正调用官方 `PQencryptPasswordConn`？

**P-1 psycopg2 2.9.13 — `VERIFIED`**

`psycopg/psycopgmodule.c`（sdist 解压件，SHA-256 `365da9d6…`）：

- `:424-425`：仅当 `algorithm` 显式等于 `"md5"` 时走 `PQencryptPassword(...)`（libpq < 10 的旧 API，无需连接）。
- `:438-443`：**其余全部路径**直接调用
  ```c
  encrypted = PQencryptPasswordConn(conn->pgconn,
      Bytes_AS_STRING(password), Bytes_AS_STRING(user),
      algorithm != Py_None ? Bytes_AS_STRING(algorithm) : NULL);
  ```
- `:966-967` 方法表登记，`lib/extensions.py:56` 公开导出 `encrypt_password`。

即：只要 `algorithm` 不是 `"md5"`（含我们要求的 `"scram-sha-256"`），**必然**走官方 `PQencryptPasswordConn`，无自有 SCRAM 实现。对 2.9.13 sdist 的 `psycopg/` 目录全部 80 个源文件检索 `StoredKey` / `ServerKey` / `pbkdf2` / `Hi(` **零命中**，可佐证其不含自实现 SCRAM。

**P-2 psycopg 3.3.9 — `VERIFIED`**

`psycopg_c/pq.c`（Cython 生成件，SHA-256 `49f40156…`）：

- `:18634`：`_check_supported("PQencryptPasswordConn", 0x186A0)`（100000 = libpq 10.0）。
- `:18698`：`out = PQencryptPasswordConn(self._pgconn_ptr, passwd, user, calgo);`
- `:1290` / `libpq.pxd:342`：旧 libpq 下宏定义为 `NULL`（编译期兜底，不产生隐式替代实现）。
- 生成源注释确认原始 `.pyx` 为 `psycopg_c/pq/pgconn.pyx:748-764`。

**P-3 自编 C 小程序 — `STATICALLY_SUPPORTED`**

不存在"现成对象"可审计；若实施则必然直连该符号（无其他路径）。但在当前宿主**构建不可行**，见 Q7。

---

### Q2 是否支持显式指定 `scram-sha-256`？

**P-1 — `VERIFIED`**：`algorithm` 关键字参数原样透传（`psycopgmodule.c:441-443`，`algorithm != Py_None ? ... : NULL`）。签名 `encrypt_password(password, user, [scope], [algorithm])`。

**P-2 — `VERIFIED`**：`def encrypt_password(self, const char *passwd, const char *user, algorithm=None) -> bytes`；`calgo = NULL; if algorithm: calgo = algorithm`（`pq.c:18641-18651`），作为第 4 实参传入（`:18698`）。

**P-3 — `STATICALLY_SUPPORTED`**：由调用方传字符串字面量。

**为何必须显式传**：`fe-auth.c:1300-1306` 只有在 `algorithm == NULL` 时才 `PQexec(conn, "show password_encryption")`；显式传入则从 `:1349` 直接进入 `pg_fe_scram_build_secret()` 分支，**零额外语句**。同时规避官方注释警告的"`NULL` 时可能阻塞、且事务已中止时会失败"。

---

### Q3 是否支持传入现有连接？

**P-1 — `VERIFIED`**：`scope` 接受 connection 或 cursor 对象（`psycopgmodule.c:400-412`：`cursorType` → `((cursorObject*)scope)->conn`，`connectionType` → 直接使用，其他类型抛 `TypeError`）。而且**非 md5 时连接是强制的**：`:434-437` 在 `!conn` 时抛
`ProgrammingError: password encryption (other than 'md5' algorithm) requires a connection or cursor`。

**P-2 — `VERIFIED`**：方法挂在 `PGconn` 上（`psycopg.pq.PGconn.encrypt_password`），高层连接通过 `conn.pgconn` 取得同一对象，天然复用现有连接。

**P-3 — `STATICALLY_SUPPORTED`**：使用既有 `PGconn *`。

**意义**：三方案都不需要"另开一条连接"，满足 S2-b"必须复用 S2-b 事务所在会话"的要求。

---

### Q4 是否额外执行 SQL 或读取 `password_encryption`？

**加密调用本身：三方案一致 — `VERIFIED`（零额外语句）**

`fe-auth.c:1287-1300` 与 `:1349` 起的控制流表明：
- `algorithm == NULL` → `PQexec(conn, "show password_encryption")`（`:1306`）；
- 显式 `"scram-sha-256"` → 直接调 `pg_fe_scram_build_secret(passwd, conn->scram_sha_256_iterations, &errstr)`（`:1349-1358`），**不产生任何 SQL**。

**推论（重要）**：由 `crypt.c:108-130` 已确证的服务端行为——`encrypt_password()` 对已是验证器的输入 `return pstrdup(password)`，**逐字存储、不二次哈希**——可推出：**服务端 `password_encryption` 取值对 S2-b 无影响**。这条推论在 S2B 报告 §4 已确立，本报告不重复论证，仅确认未被本次核验推翻。

**绑定层差异**：
- P-1 的默认值 `algorithm=None` 会走 NULL 分支 → 触发一次 `show password_encryption`。**必须显式传参**，否则额外语句 + 阻塞风险同时出现。
- P-2 同样以 `algorithm=None` 为默认，行为一致。

**连接的会话初始化语句**：与密码/加密无关，且不影响 `password_encryption` 读取。此点本次**未逐行核验**，标 `UNKNOWN`，但即便存在也不构成秘密暴露路径。

---

### Q5 返回值如何释放？

| 方案 | 释放点 | 标签 |
|---|---|---|
| P-1 | `psycopgmodule.c:462-465`：`if (encrypted) { PQfreemem(encrypted); }`，且返回前已 `Text_FromUTF8(encrypted)` 复制为 Python `str` | VERIFIED |
| P-2 | `pgconn.pyx:762-764`（生成件 `pq.c:18804-18806`）：`rv = bytes(out)` → `libpq.PQfreemem(out)` → `return rv` | VERIFIED |
| P-3 | 需自行 `PQfreemem`，天然易漏 | STATICALLY_SUPPORTED |

**审计价值**：P-1/P-2 把 `malloc`/`PQfreemem` 配对封在库内，我们这侧只持有一个 Python `str`/`bytes`，减少了"忘记释放"这一类缺陷面。

**必须诚实声明的缺陷**：`psycopgmodule.c:455-459` 在失败路径使用 `PQerrorMessage(conn->pgconn)` 取错误串——若 `conn` 为 `NULL`（仅 md5 分支可能）则构成空指针解引用。该缺陷不触及 scram 路径（scram 分支已先强制校验 `conn` 非空），但**说明 P-1 并非零缺陷**，我们的调用不得走 md5 分支。

---

### Q6 能否保持 `ALTER ROLE gcos_app WITH PASSWORD ...` 原始契约？

**三方案一致 — `VERIFIED`（绑定不介入 SQL 文本）**

绑定只负责"明文 → 验证器"这一段，`ALTER` 语句始终由我们自己的代码构造并发送。因此：
- 可以逐字保持 `ALTER ROLE gcos_app WITH PASSWORD '<verifier>'`；
- 不存在"绑定偷偷改写成 `ALTER USER`"的可能（`PQencryptPasswordConn` 只返回字符串，不执行语句——见 `fe-auth.c:1287-1384` 全函数无 `PQexec` 于显式算法分支）。

**约束（沿用 S2B 结论）**：`ALTER ROLE` 属 utility 语句，**不可参数化**（官方 `sql-prepare.html`：可 PREPARE 的只有 `SELECT/INSERT/UPDATE/DELETE/MERGE/VALUES`）。安全性依赖验证器字符集自证 `A-Za-z0-9+/=:$` 加官方保证"返回串不含需转义字符"（`fe-auth.c:1282-1283`）。

**实施建议（否定式）**：不得改用 `cursor.execute(sql, params)` 形式——那会切换到扩展协议并可能让 utility 语句带参数而失败；应构造完整 SQL 文本后以单参数 `execute(text)` 发送，保持简单查询协议与逐字契约。

---

### Q7 需新增哪些软件 / 依赖 / 构建工具？

| 方案 | 新增内容 | 标签 |
|---|---|---|
| P-1 | **1 个 wheel**，`requires_dist = None`（无任何依赖） | VERIFIED |
| P-2 | `psycopg`(纯 py wheel) + `psycopg-binary==3.3.9` + `tzdata`（`sys_platform == "win32"` 时必需） | VERIFIED |
| P-3 | C 编译器（MSVC 或 mingw）+ libpq 头文件与导入库 + PostgreSQL 客户端/服务端安装包 | BLOCKED（现状不可行） |

**P-3 证伪证据**：`C:\Windows\System32\libpq.dll` 不存在；`C:\Program Files\PostgreSQL` 不存在；PATH 中无 `gcc`/`cl`/`clang`。三者缺一即无法构建，现三者全缺。

**P-2 依赖明细（PyPI 元数据原文）**：
`typing-extensions>=4.6; python_version < "3.13"`（3.13 下不装）、`tzdata; sys_platform == "win32"`（Windows 下必需）、`psycopg-binary==3.3.9; extra == "binary"`。

---

### Q8 是否改变 GCOS 现有运行环境或生产依赖？

| 方案 | 对 GCOS 生产依赖树的影响 | 对宿主的影响 |
|---|---|---|
| P-1 | **无**：不改 `package.json`、不改 `package-lock.json`、不进 `node_modules` | 新增一个隔离 venv 目录（约 3 MB wheel 展开） |
| P-2 | **无**（同上） | 新增隔离 venv（3 包） |
| P-3 | **无**（同上） | 需系统级安装 PostgreSQL 客户端库 + 编译器，**改变宿主基线** |

**关键判断**：GCOS 生产运行时是 Node（`apps/api`，`pg@8.23.1`）。凭证同步是**一次性运维工具**，不是生产服务进程。把 Python 工具放进**独立 venv**可使"生产依赖树零变更"，这一点 P-1/P-2 都成立，P-3 因系统级安装而不成立。

**由此产生的边界**：本工具不在 `apps/api` 的进程内、不被 `npm ci` 复现、不由 `package.json` 锁定；其可复现性改由"SHA-256 锁定的 wheel + `requirements.txt` 带 hash"来保证。

---

### Q9 供应链与版本锁定风险？

| 维度 | P-1 | P-2 | P-3 |
|---|---|---|---|
| 包数量 | 1 | 3 | 不适用（自建） |
| 可哈希锁定 | 是（`--require-hashes`） | 是（3 个 hash） | 否（需自建构建产物基线） |
| 可免编译安装 | 是（`--only-binary=:all:`） | 是 | 否 |
| 捆绑 libpq 版本 | **UNKNOWN**（wheel 内静态链接，版本静态不可知） | **UNKNOWN**（同） | 与安装的 libpq 一致（可控） |
| 上游对二进制的立场 | 官方明示"面向开发与测试，生产建议源码构建" | 官方提供 `[binary]` extra，未作同等警告 | 不适用 |
| 许可证 | LGPL-3.0-or-later + OpenSSL 链接例外（`LICENSE` 原文） | LGPL-3.0-or-later | 不适用 |

**P-1 的上游原文（照录）**：
> "You can also obtain a stand-alone package, not requiring a compiler or external libraries, by installing the `psycopg2-binary` package from PyPI... The binary package is a practical choice for development and testing but in production it is advised to use the package built from sources."

**如何诚实处置**：
- 我们不把它当生产运行时依赖，而当作**一次性、可丢弃、哈希锁定的运维工具环境**，因此该警告的适用性被削弱，但**不能被说成"不适用"**。
- 真正需要接受的风险是：wheel 内置 libpq 的安全更新滞后于系统 libpq，且**版本不可静态确认**。这一条必须列为创始人可见的残留风险，并在安装后立即以 `psycopg2.__libpq_version__` 消除。

**P-2 的额外风险**：三包版本必须严格互锁（`psycopg` 3.3.9 ↔ `psycopg-binary` 3.3.9），任一漂移即可能 ABI 不匹配；包数量增加使 hash 清单维护成本上升。

---

### Q10 哪种改动最少、最易审计？

**结论：P-1。**

| 审计维度 | P-1 | P-2 | P-3 |
|---|---|---|---|
| 需审的调用点 | 1 处（`psycopgmodule.c:441`） | 1 处 Cython 生成件 + 1 处 `.pyx` + `_check_supported` 门禁 | 全部自写代码 + 构建脚本 |
| 需审的构建产物 | 1 个 wheel | 3 个包 | 自建二进制（无第三方可比对基线） |
| 需审的依赖树 | 0 | 2 | 不适用 |
| 调用面 API 数量 | 1 个函数、1 个返回值 | 1 个方法 + `pq` 低层对象获取路径 | 自定 |
| 失败模式数量 | 3（无连接 / 加密失败 / md5 走错分支） | 4（含 `_check_supported` 版本门禁失败） | 自定，不可枚举 |

**量化对比见 `LIBPQ_BINDING_COMPARISON.md` §6。**

---

## §4 十问汇总矩阵（速览）

| # | 问题 | P-1 psycopg2-binary | P-2 psycopg3 | P-3 自编 C |
|---|---|---|---|---|
| Q1 | 真调用官方 API | VERIFIED | VERIFIED | STATICALLY_SUPPORTED |
| Q2 | 支持显式 `scram-sha-256` | VERIFIED | VERIFIED | STATICALLY_SUPPORTED |
| Q3 | 支持现有连接 | VERIFIED | VERIFIED | STATICALLY_SUPPORTED |
| Q4 | 加密路径零额外 SQL | VERIFIED | VERIFIED | VERIFIED（直连即如此） |
| Q5 | 返回值释放已封装 | VERIFIED | VERIFIED | STATICALLY_SUPPORTED |
| Q6 | 可保持 `ALTER ROLE` 逐字契约 | VERIFIED | VERIFIED | VERIFIED |
| Q7 | 免编译/免宿主 libpq | VERIFIED | VERIFIED | **BLOCKED** |
| Q8 | 不改变生产依赖树 | VERIFIED | VERIFIED | BLOCKED（需系统级安装） |
| Q9 | 可哈希锁定 | VERIFIED | VERIFIED | 不适用 |
| Q10 | 改动最少、最易审计 | **最优** | 次优 | 最差 |

---

## §5 `S2B-BLK-2` 重新复核（六通道）

### §5.1 复核目标

任务书要求：重新核实 `pg_stat_activity` / `pg_stat_statements` / `pgaudit` / `log_statement` / `log_min_error_statement` / 外部日志采集，**尤其区分 `pg_stat_statements` 的原始查询文本与规范化查询文本，不能把可能性写成已证实事实**。

### §5.2 通道 1：`pg_stat_activity` — `VERIFIED`（原始文本）

- `postgres.c:1033`、`:1415`：`pgstat_report_activity(STATE_RUNNING, query_string);`
  `:1685`：`pgstat_report_activity(STATE_RUNNING, psrc->query_string);`
  `:2169`：`pgstat_report_activity(STATE_RUNNING, sourceText);`
  —— 四处上报的都是**原始语句文本**，无规范化、无脱敏。
- `track_activity_query_size` 默认 **1024 bytes**，且仅服务启动可改。
- 可见性：超级用户、`pg_read_all_stats` 成员、会话属主。
- 结论：`ALTER ROLE gcos_app WITH PASSWORD '<验证器>'` 长度约 130 字符（验证器约 103 字符），**完整落入 1024 字节窗口**，执行期间可被上述角色读到**完整验证器**。

### §5.3 通道 2：`pg_stat_statements` — `VERIFIED`（原始文本入库并落盘）

这一条是本报告**推翻旧判断**的核心，逐步给出源码链：

1. **扩展在加载时强制开启 queryId 计算**：`pgss.c:390` `EnableQueryId();`（注释：`compute_query_id` 为 `auto` 时由本扩展触发）。故默认配置下 queryId 会被计算——**除非**显式设 `compute_query_id = off`（非默认）。
2. **utility 语句的 `PlannedStmt.queryId` 非零**：`postgres.c:979-997` 的 `pg_plan_queries()` 在 `CMD_UTILITY` 分支显式赋值
   `stmt->queryId = query->queryId;`（`:996`）。
   而 `queryjumblefuncs.c:100-134` 的 `JumbleQuery()` 保证非零：哈希为 0 时
   ```c
   if (query->queryId == UINT64CONST(0))
   {
       if (query->utilityStmt) query->queryId = UINT64CONST(2);
       else                    query->queryId = UINT64CONST(1);
   }
   ```
   → **`ALTER ROLE` 的 queryId 一定非零。**
3. **`saved_queryId` 在置零之前捕获**：`pgss.c:1087`
   `uint64 saved_queryId = pstmt->queryId;`
   其后 `:1105-1106` 才 `pstmt->queryId = UINT64CONST(0);`（注释说明这是为了不让执行器钩子重复计量 EXPLAIN/DECLARE CURSOR）。
   → 被置零的是 `pstmt`，**用于统计的 `saved_queryId` 仍是原值**。
4. **`ALTER ROLE` 属 "handled utility"**：`:106-108`
   ```c
   #define PGSS_HANDLED_UTILITY(n) (!IsA(n, ExecuteStmt) && \
                                    !IsA(n, PrepareStmt) && \
                                    !IsA(n, DeallocateStmt))
   ```
   `AlterRoleStmt` 既非前三者 → `PGSS_HANDLED_UTILITY` 为真 → 进入 `:1122-1123` 分支（而非 `:1194` 的直通分支）。
5. **该分支以 `saved_queryId` 调用存储**：`:1187-1196`
   ```c
   pgss_store(queryString, saved_queryId, saved_stmt_location, saved_stmt_len,
              PGSS_EXEC, ..., NULL, NULL);
   ```
   末尾两个 `NULL` 分别是 `jitusage` 与 **`jstate`**。
6. **`jstate == NULL` 决定"不做规范化"**：`:1291-1297`
   ```c
   if (jstate)
   {
       ...
       norm_query = generate_normalized_query(jstate, query, query_location, &query_len);
   }
   stored = qtext_store(norm_query ? norm_query : query, query_len, ...);
   ```
   `jstate` 为 `NULL` → `norm_query` 保持 `NULL` → **`qtext_store(query, ...)` 写入的是原始 `queryString` 切片**。
7. **`pg_stat_statements()` 视图返回的就是这段已存文本**，且该条目 `entry_alloc(..., jstate != NULL)` 记录的 `normalized = false`，展示时不再改写。

**因此，精确的二选一结论是：**

| 文本形态 | 是否入库 | 依据 |
|---|---|---|
| **原始查询文本（raw）** | **是**，含 `PASSWORD 'SCRAM-SHA-256$4096:...'` 全文 | 上述 1–7 步 |
| **规范化查询文本（normalized，常量替换为 `$1`）** | **否**，该路径对 utility 语句根本未进入 | `jstate == NULL`；且 `ALTER ROLE` 的 `PASSWORD` 值在语法树中是 `DefElem` 内的 `String`，非 `Const`，`clocations_count` 为 0，`pgss_post_parse_analyze`（`:847`）的早记录分支亦不触发 |

**并且验证器会落盘**：`qtext_store()` 把文本写入数据目录下的 `pg_stat_statements` 文本文件，**跨重启保留**，直到 `pg_stat_statements_reset()` 或条目被 GC。

**结论标签**：机制 `VERIFIED`；**目标库是否已安装并 `shared_preload_libraries` 加载该扩展 `UNKNOWN`**（当前授权禁止连接，无法读取 `pg_extension` / `pg_settings`）。按 fail-closed 原则，**必须按"已启用"设计**。

### §5.4 通道 3：`pgaudit` — `UNKNOWN`

未安装则不存在该路径；已安装且 `pgaudit.log` 含 `ddl`/`write` 则会记录完整语句。当前无法连接核验扩展是否存在、参数为何值。**不得**据"S2-b 已做 `SET LOCAL`"推断其被消除。

### §5.5 通道 4：`log_statement` — 语义 `VERIFIED`，取值 `UNKNOWN`

官方文档原文：
- 取值 `none`（默认）/ `ddl` / `mod` / `all`；
- "`ddl` logs all data definition statements, such as `CREATE`, `ALTER`, and `DROP`." → **`ALTER ROLE` 被覆盖**；
- 文档另有明示："Logged statements might reveal sensitive data and even contain plaintext passwords."

实际取值需读 `pg_settings`，当前不可连接 → `UNKNOWN`。

### §5.6 通道 5：`log_min_error_statement` — 语义 `VERIFIED`，取值 `UNKNOWN`

- 默认 `ERROR`；语句报错时**整条**语句写入日志；
- 官方文档："To effectively turn off logging of failing statements, set this parameter to `PANIC`."

含义：**失败路径比成功路径更危险**——若 `ALTER` 因语法/权限失败，整条含验证器的语句会被记录。实际取值 `UNKNOWN`。

### §5.7 通道 6：外部日志采集 — `UNKNOWN`

容器 `docker logs`、宿主日志采集器、集中式日志平台是否采集 PostgreSQL 容器 stdout/stderr，均未核验。若采集，则上述日志文本会二次扩散，且**保留期不受 GCOS 控制**。

### §5.8 六通道汇总

| 通道 | 是否含验证器 | 是否持久 | 标签 |
|---|---|---|---|
| `pg_stat_activity` | 是（原始，≤1024B 内完整） | 否（执行期） | VERIFIED |
| `pg_stat_statements` | **是（原始文本，非规范化）** | **是（文本文件落盘）** | VERIFIED（机制）/ UNKNOWN（是否启用） |
| `pgaudit` | 取决于配置 | 是 | UNKNOWN |
| `log_statement=ddl` | 是（完整语句） | 是 | 语义 VERIFIED / 取值 UNKNOWN |
| `log_min_error_statement` | 是（失败时完整语句） | 是 | 语义 VERIFIED / 取值 UNKNOWN |
| 外部采集 | 取决于配置 | 是 | UNKNOWN |

**一句话**：`PQencryptPasswordConn` 保证的是"**明文**不进日志与 `pg_stat` 显示"（`fe-auth.c:1266-1270` 官方注释原文），**不保证验证器不进**。S2-b 的收益是"明文不落地"，不是"秘密不落地"。

---

## §6 与既有结论的差异及更正声明

| 项 | S2B 报告原判断 | 本次判断 | 差异原因 |
|---|---|---|---|
| `pg_stat_statements` 是否记录 `ALTER ROLE` | `UNKNOWN`（偏保守，未下结论） | **VERIFIED：记录原始文本** | 原判断仅看到 `pgss.c:1105-1106` 的 `pstmt->queryId = 0`，未注意 `:1087` 的 `saved_queryId` 在其**之前**捕获，且 `:996` / `queryjumblefuncs.c:124-133` 保证 utility 的 queryId 非零 |
| 规范化文本是否可"稀释"暴露 | 未区分 | **不适用**：utility 路径 `jstate == NULL`，规范化从未发生 | 新增 `:1291-1297` 证据 |
| `S2B-BLK-2` 严重度 | 中（待定） | **上调**：验证器原始文本持久落盘 | 上述机制确证 |

**更正声明**：本报告为**更严格**的一方，且**加重**了原结论。原 S2B 报告与本报告冲突处，**以本报告为准**；但 S2B 报告的其余结论（逐字契约、`ALTER ROLE` 不可参数化、`password_encryption` 无关、服务端逐字存储）经本次复核**未被推翻**。

**自我纠错记录（必须留痕）**：本任务取证过程中，曾一度据 `pgss.c:1105-1106` 与 `:1247` 推出"utility 语句因 queryId 被置零而早退、原始与规范化文本均不入库"。该推论**错误**，原因是漏看 `saved_queryId` 的捕获时序。此错误在被写入任何交付物之前已由源码复核纠正；记录于此以证明"不把可能性写成事实"的纪律确实被执行，而非事后声称。

---

## §7 残留 `UNKNOWN` 清单（不得当作事实使用）

| 编号 | 项 | 转为 `VERIFIED` 的方法 |
|---|---|---|
| U-1 | 推荐 wheel 内置 libpq 的版本号 | 安装后调用 `psycopg2.__libpq_version__` 与 `psycopg2.extensions.libpq_version()` |
| U-2 | 目标库是否安装 `pg_stat_statements` 且已 preload | 只读查询 `pg_extension` / `pg_settings`（需另行授权） |
| U-3 | `log_statement` / `log_min_error_statement` 实际取值 | 只读查询 `pg_settings`（需另行授权） |
| U-4 | `pgaudit` 是否存在及配置 | 只读查询 `pg_available_extensions` / `pg_settings`（需另行授权） |
| U-5 | 外部日志采集链路 | 由运维方书面确认 |
| U-6 | psycopg2 连接建立阶段是否发送会话初始化 `SET` 语句 | 安装后抓 `log_statement=all` 的一次连接样本，或读 `connection_int.c` 逐行核验 |
| U-7 | 目标库 `compute_query_id` 是否被显式设为 `off` | 只读查询 `pg_settings`（若为 `off`，通道 2 自动失效） |

---

## §8 需创始人批准的事项（不代为决定）

1. **是否批准引入隔离 Python 工具环境**并安装 `psycopg2-binary==2.9.13`（hash 锁定）。→ 详见推荐文档 §3。
2. **是否接受 `S2B-BLK-2` 残留风险**，或批准事务内 GUC 抑制方案（属新的 GUC 变更，需单独授权）。→ 详见推荐文档 §7。
3. **是否同意"二进制 wheel"的取舍**（上游建议生产用源码构建，但本宿主无编译器）。
4. 授权项**全部留空**，本报告不代勾。

---

## §9 授权边界（再次声明）

- 本报告 `PASS` 仅指"已选出可提交审阅的绑定方案"，**不等于** S2-b 获准执行。
- 未产生任何数据库写入授权、安装授权、实施授权。
- `ALTER ROLE gcos_app WITH PASSWORD ...` 的逐字契约、`REVIEW-002/003`、冻结文件均未改动。
- 任务完成后**即停止**，等待创始人审阅。

---

## §10 附件

| 文件 | 作用 |
|---|---|
| `LIBPQ_BINDING_COMPARISON.md` | P-1/P-2/P-3 三维对比与打分 |
| `GCOS_S2_LIBPQ_IMPLEMENTATION_RECOMMENDATION.md` | 唯一推荐方案 + 需批准的环境变更 |
| `GCOS_S2_BINDING_SOURCE_EVIDENCE_INDEX.txt` | 源码/文档 `文件:行号` 与 SHA-256 对照 |
| `GCOS_MVP05_S2_LIBPQ_BINDING_FEASIBILITY_001_SHA256.csv` | 交付物 SHA-256 清单（自校验） |
| `S2_LIBPQ_BINDING_SECRET_SCAN.py` / `.txt` | 秘密扫描器与结果（含自测） |

---

## §11 无回退核验记录

本轮**未修改**任何既有交付物；以下为逐项复验结果（全部为只读计算）。

### §11.1 本轮及相邻任务清单自校验

| 清单 | 行数 | 复验结果 |
|---|---|---|
| `GCOS_MVP05_S2_S2A_TECHNICAL_VERIFICATION_001_SHA256.csv` | 7 | **7/7 PASS** |
| `GCOS_MVP05_S2_S2B_TECHNICAL_VERIFICATION_001_SHA256.csv` | 8 | **8/8 PASS** |
| `GCOS_MVP05_S2_LIBPQ_BINDING_FEASIBILITY_001_SHA256.csv`（本轮） | 6 | **6/6 PASS**（无自引用） |

### §11.2 冻结文件与上游审批件

| 清单 | 行数 | 复验结果 |
|---|---|---|
| `GCOS_MVP05_S2_GCOS_APP_CREDENTIAL_SYNC_AUTHORIZATION_REVIEW_002_SHA256.csv` | 7 | **7/7 PASS** |
| `GCOS_MVP05_S2_GCOS_APP_CREDENTIAL_SYNC_AUTHORIZATION_REVIEW_003_SHA256.csv` | 10 | **10/10 PASS** |
| `GCOS_MVP05_S2_GCOS_APP_CREDENTIAL_SYNC_PREPARATION_001_SHA256.csv` | 25 | **25/25 PASS** |

### §11.3 冻结基线（`GCOS_MVP05_S2_T1_T12_PREPARATION_FROZEN_BASELINE_SHA256.txt` 所列关键项）

| 文件 | 结果 |
|---|---|
| G12-003 报告 | MATCH |
| DB 只读状态核验报告 | MATCH |
| `postgres_security_acceptance.sql` | MATCH |
| `postgres_migration_ledger_control.sql` | MATCH |
| `0014a_cart_guard_fix.sql` | MATCH |
| `0014_cart.sql` | MATCH |
| `0015_security_definer_owner_hardening.sql` | MATCH |
| `apps/api/package.json` | MATCH |

**`FROZEN_BASELINE_VERIFY = 8/8 PASS`** —— 其中 `apps/api/package.json` 与冻结基线一致，直接证明本轮**未改动**生产依赖声明。

### §11.4 结论

- 无回退：S2A / S2B / REVIEW-002 / REVIEW-003 / PREPARATION-001 全部逐文件哈希一致。
- 未删除、未移动、未改写任何历史归档。
- 未新增、未修改 `apps/api` 下任何文件（含 `package.json` / 锁文件）。

