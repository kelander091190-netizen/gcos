# GCOS MVP-05 S2 — S2-b 客户端 SCRAM 验证器生成方案 · 技术核验报告

- 任务编号：`GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-SYNC-S2B-TECHNICAL-VERIFICATION-001`
- 文档类型：**技术可行性核验报告（静态核验，零数据库操作）**
- 前置：`...-S2A-TECHNICAL-VERIFICATION-001`（S2-a 判定 `BLOCKED`，本任务**终止 S2-a 执行路线**）
- **本轮状态：`BLOCKED — S2-B NOT SAFE TO AUTHORIZE`**
- 报告日期：2026-11-29

> 本轮仅做静态核验、官方文档与源码研究、方案设计。**未**连接 PostgreSQL/Docker，**未**执行 SQL/`ALTER ROLE`/Migration，**未**生成任何真实验证器，**未**读取/输出/比较明文口令，**未**修改源码/环境/角色，**未**执行 CART-T1/T1–T12。
>
> **本任务不产生任何数据库写入授权。**

---

## 0. 边界与合规声明

| 编号 | 禁止项 | 执行情况 |
|---|---|---|
| C-01 | 连接 PostgreSQL 或 Docker | **未执行**（仅 `docker --version` 与本地文件/包检查） |
| C-02 | 执行 SQL / `ALTER ROLE` / Migration | **未执行** |
| C-03 | 生成真实验证器 | **未执行**（未调用任何 SCRAM 构建函数） |
| C-04 | 读取/输出/比较明文口令 | **未执行** |
| C-05 | 修改源码/环境变量/角色/权限 | **未执行**（未 `pip install`、未改 `package.json`） |
| C-06 | CART-T1 / T1–T12 | **未执行** |
| C-07 | 修改 REVIEW-002/003 或冻结文件 | **未执行**（本轮全部新建） |
| C-08 | 清理历史归档 | **未执行** |

---

## 1. 结论摘要

### 1.1 最终判定

**`BLOCKED — S2-B NOT SAFE TO AUTHORIZE`**

与 S2-a 的关键区别：**S2-b 在契约层面是完全合规的**——它可以逐字发出 `ALTER ROLE gcos_app WITH PASSWORD '<验证器>'`，不存在 S2-a 的 `ALTER USER` 违约问题，也不存在 psql 提示的 EOF fail-open。判 `BLOCKED` 的原因是**能力与验收**，不是设计缺陷：

| 阻塞 | 性质 | 一句话 |
|---|---|---|
| **S2B-BLK-1** | **能力缺失（已实测）** | 本环境**没有任何可调用 `PQencryptPasswordConn` 的绑定**：Python 3.13 无 `psycopg2`/`psycopg`，宿主无 libpq（无安装目录、无 `libpq.dll`），Node 侧 `pg@8.23.1` **不含验证器构建能力**。唯一被批准的生成路径**当前不可执行**；补装软件属环境变更，本轮禁止且其语义无法静态核验 |
| **S2B-BLK-2** | **结构性暴露** | 验证器**必然进入线上 SQL 文本**，并可能进入 `pg_stat_activity`/`pg_stat_statements`/`pgaudit`/服务端日志。这是方案的结构性代价（R-07 **MEDIUM**，非明文），须创始人显式 ACCEPT；**不得**以"客户端已加密"认定无风险 |
| **S2B-BLK-3** | **服务端静默 fail-open（已证实）** | 服务端对"已加密输入"**静默原样存储、无任何提示**（`crypt.c:123-130`）。若验证器格式非法 → 被当作**明文二次加密**；若输入口令为空 → 生成"空口令的合法验证器"并被**逐字存储**，**连警告都没有**。两类失败均只能由提交后的认证门禁发现 |

### 1.2 五个待解方向的结论分布

| 方向 | `VERIFIED` | `STATICALLY_SUPPORTED` | `UNKNOWN` | `BLOCKED` |
|---|---|---|---|---|
| 优先方向：`PQencryptPasswordConn` 接口行为 | 9 | 2 | 1 | 0 |
| A 输入完整性 | 2 | 4 | 0 | 0 |
| B 验证器传输 | 3 | 3 | 1 | 1（S2B-BLK-2） |
| C SQL 与事务 | 5 | 2 | 0 | 0 |
| D 日志与审计 | 4 | 2 | 3 | 0 |
| E 失败恢复 | 4 | 2 | 0 | 0 |

### 1.3 关键正面结论（本轮的实质收获）

1. **`PQencryptPasswordConn` 满足需求，无需自行实现 SCRAM。** 它在客户端完成 SASLprep → 随机盐（16 字节）→ PBKDF2/HMAC → 生成 `SCRAM-SHA-256$4096:<salt>$<StoredKey>:<ServerKey>`（`fe-auth.c:1349-1358`、`fe-auth-scram.c:898-936`、`scram-common.c:210-265`）。
2. **服务端会把验证器逐字存库，不二次哈希**（`crypt.c:116-130`）。这是 S2-b 成立的**决定性前提**，本轮取得源码级证据。
3. **`ALTER ROLE ... PASSWORD` 无法参数化**（官方文档：可 `PREPARE` 的只有 `SELECT/INSERT/UPDATE/DELETE/MERGE/VALUES`），因此必须构造 SQL 字面量；而官方明确保证该函数返回值"**不含需要转义的任何特殊字符**"，加上本方案自建的字符集断言，**注入风险可判定为不存在**。
4. **S2-b 使 `password_encryption` GUC 变得无关**——因为已加密输入走 `get_password_type() != PLAINTEXT` 的短路分支，与目标类型无关。这**消除了 S2-a 的 S2A-R-07**（算法可能落入 md5）风险。
5. **验证器可校验**：服务端解析器 `parse_scram_secret()` 的规则可完整复刻为客户端预校验（前缀、迭代数、Base64 盐、32 字节 StoredKey/ServerKey），从而把 S2B-BLK-3 的静默失败压到"可判定"。

---

## 2. 取证方法与证据等级

### 2.1 四态定义（沿用 S2-a 口径）

| 标注 | 定义 |
|---|---|
| `VERIFIED` | 有直接证据（源码原文/官方文档原文），且结论不依赖运行环境 |
| `STATICALLY_SUPPORTED` | 静态证据支持，但依赖运行环境或版本匹配，未运行验证 |
| `UNKNOWN` | 无法确认（需运行期证据，或本环境无该组件） |
| `BLOCKED` | 存在未解决阻塞 |

### 2.2 证据来源

| 来源 | 说明 |
|---|---|
| PostgreSQL **`REL_16_6`** 源码 | 与容器 `postgres:16.6` 同版本；行号一律取自该 tag |
| 取回通道 | `raw.githubusercontent.com`（部分文件 TLS 抖动，改用 `cdn.jsdelivr.net/gh/postgres/postgres@REL_16_6` 镜像取同一 tag） |
| 官方文档 16 | `libpq-misc.html`（`PQencryptPasswordConn`）、`sql-prepare.html` |
| 本机实测 | Python 3.13.14；`psycopg2` **MISSING**、`psycopg` **MISSING**、`requests` MISSING；Node v22.22.2；`pg@8.23.1` 存在于 `apps/api/node_modules`；宿主无 PostgreSQL 安装目录、无 `libpq.dll` |
| 容器事实 | `-p 127.0.0.1:55432:5432`（仅回环发布）→ 宿主**可**经 TCP 访问；`docker run -d` 无 `-t` |

> 说明：`REL_16_STABLE` 与 `REL_16_6` 在 `command.c`/`mainloop.c` 行号不同（S2-a 已证），本轮继续只用 16_6。

---

## 3. 优先研究方向：`PQencryptPasswordConn` 全面核验

### 3.1 接口与语义

| 编号 | 核验项 | 结论 | 标注 | 证据 |
|---|---|---|---|---|
| L-1 | 签名 | `char *PQencryptPasswordConn(PGconn *conn, const char *passwd, const char *user, const char *algorithm)` | `VERIFIED` | 官方 `libpq-misc.html`；`fe-auth.c:1288-1291` |
| L-2 | 是否必须有连接 | **必须**。`if (!conn) return NULL;`；且 SCRAM 分支要用 `conn->scram_sha_256_iterations` | `VERIFIED` | `fe-auth.c:1297-1298`、`1355` |
| L-3 | `algorithm=NULL` 时行为 | 执行 `PQexec(conn,"show password_encryption")`；官方警告"**can block, and will fail if the current transaction is aborted, or if the connection is busy**" | `VERIFIED` | `fe-auth.c:1301-1306`；文档原文 |
| L-4 | 显式传 `"scram-sha-256"` | **不查询服务端**，直接走 SCRAM 分支 → 事务内**零额外语句**，且不受 aborted 事务影响 | `VERIFIED` | `fe-auth.c:1349-1358` |
| L-5 | `"on"`/`"off"` 别名 | 被当作 `md5`（历史兼容）；**明确拒绝以明文发送** | `VERIFIED` | `fe-auth.c:1338-1343` 注释与分支 |
| L-6 | 不支持的算法 | 返回 NULL + `unrecognized password encryption algorithm` | `VERIFIED` | `fe-auth.c:1382-1387` |

### 3.2 SCRAM 验证器如何生成

| 编号 | 核验项 | 结论 | 标注 | 证据 |
|---|---|---|---|---|
| L-7 | 归一化 | 先做 **SASLprep**（`pg_saslprep`）；失败（非 UTF-8/含禁止字符）时**退回原串**继续 | `VERIFIED` | `fe-auth-scram.c:906-916` |
| L-8 | 盐 | `pg_strong_random(saltbuf, 16)` → **每次调用都是全新 16 字节随机盐**；随机源失败即返回 NULL | `VERIFIED` | `fe-auth-scram.c:919-925`；`SCRAM_DEFAULT_SALT_LEN=16`（`scram-common.h:44`） |
| L-9 | 迭代数 | 取 `conn->scram_sha_256_iterations`；该字段在两条连接路径均初始化为 `SCRAM_SHA_256_DEFAULT_ITERATIONS = 4096`，**运行期不再从服务端更新** | `VERIFIED` | `fe-connect.c:612`、`4330`；`scram-common.h:50` |
| L-10 | 密钥派生 | `SaltedPassword = Hi(pwd, salt, i)`；`ClientKey = HMAC(SaltedPassword,"Client Key")`；`StoredKey = H(ClientKey)`；`ServerKey = HMAC(SaltedPassword,"Server Key")`；密钥长度 32 | `VERIFIED` | `scram-common.c:38-70`、`210-240`；`SCRAM_SHA_256_KEY_LEN`（`scram-common.h:24`） |
| L-11 | 输出格式 | `SCRAM-SHA-256$<iteration count>:<salt>$<StoredKey>:<ServerKey>`，盐与两键均为 **Base64** | `VERIFIED` | `scram-common.c:255-262`（注释与拼接逻辑） |

### 3.3 返回值、错误与内存

| 编号 | 核验项 | 结论 | 标注 | 证据 |
|---|---|---|---|---|
| L-12 | 成功返回 | `malloc` 分配的字符串；官方保证"**doesn't contain any special characters that would require escaping**" | `VERIFIED` | 文档原文；`fe-auth.c:1349-1390` |
| L-13 | 释放方式 | 必须 **`PQfreemem`**（文档明示；Windows 上不可用 `free`） | `VERIFIED` | 文档原文 |
| L-14 | 失败返回 | `NULL` + 错误写入连接对象（`libpq_append_conn_error`），可 `PQerrorMessage(conn)` 读取 | `VERIFIED` | `fe-auth.c:1357-1358`、文档 |
| L-15 | 明文内存生命周期 | `pw1/pw2` 仅 `free()`（`command.c:2190-2192` 同构）；`prep_password` `free()`；`salted_password/stored_key/server_key` 为**栈数组**。**无任何显式擦除（zeroization）** | `VERIFIED`（无擦除代码） | `fe-auth-scram.c:906-936`、`scram-common.c:210-240` |
| L-16 | 验证器内存生命周期 | 调用方持有；`PQfreemem` 后不擦除；调用方进程内可能残留副本（分配器复用） | `STATICALLY_SUPPORTED` | 同上 |
| L-17 | 与服务端认证的兼容性 | 服务端 `parse_scram_secret()` 按同一格式解析；认证时用存储的 salt/iterations 重算 StoredKey 比对 | `VERIFIED` | `auth-scram.c:596-664`、`479-500` |

> **结论（L）**：`PQencryptPasswordConn` **完全满足**"客户端生成 SCRAM 验证器"的需求，无需自行实现算法；且它是唯一同时满足 **SASLprep + 随机盐 + 标准格式 + 官方保证无需转义** 的官方路径。

---

## 4. 服务端接收验证器时的行为（决定性）

| 编号 | 核验项 | 结论 | 标注 | 证据 |
|---|---|---|---|---|
| S-1 | 已是验证器时是否二次哈希 | **否，逐字存储**。`encrypt_password()`：`if (guessed_type != PASSWORD_TYPE_PLAINTEXT) return pstrdup(password);`，注释"we cannot reverse the hash, so it is stored as it is **regardless of the requested type**" | `VERIFIED` | `crypt.c:108-130` |
| S-2 | 类型判定 | `get_password_type()`：`md5`+长度+字符集 → MD5；`parse_scram_secret()` 成功 → SCRAM；否则 **PLAINTEXT** | `VERIFIED` | `crypt.c:98-105` |
| S-3 | 目标类型来源 | `encrypt_password(Password_encryption, ...)`，`Password_encryption` 初值 `PASSWORD_TYPE_SCRAM_SHA_256` | `VERIFIED` | `user.c:86`、`446`、`931` |
| S-4 | 存入时是否有提示 | **无**。S-1 为早返回，不产生任何 `ereport`/WARNING | `VERIFIED`（无提示代码） | `crypt.c:123-130` |
| S-5 | 空**字面量**口令 | `password[0]=='\0'` 或"对空串认证成功" → `WARNING: empty string is not a valid password, clearing password`，并把 `rolpassword` 置 **NULL**，**命令仍成功** | `VERIFIED` | `user.c:436-441` |
| S-6 | **空明文**生成的验证器 | 验证器本身是合法字符串 → 走 S-1 **逐字存储**，**无任何警告** | `VERIFIED`（由 S-1/S-5 组合推出） | `crypt.c:123-130`；`fe-auth-scram.c:898`（空串可正常派生） |

> **S-5/S-6 是 S2-b 最危险的静默路径**：口令被**清空**或变成"空口令的合法验证器"，服务端**不报错**、psql/驱动**返回成功**，唯一检测点是**提交之后**的独立认证门禁。这与 S2-a 的 BLK-2 同源，但**区别在于可控**——输入由我方代码读取，可做到严格 fail-closed（见 `S2B_SECRET_TRANSPORT_SPEC.md` §1）。

---

## 5. A · 输入完整性（设计结论）

| 编号 | 要求 | 设计结论 | 标注 |
|---|---|---|---|
| A-1 | 空输入立即终止 | 读入后 `len==0` → 退出码 **10**，**不进入生成阶段** | `STATICALLY_SUPPORTED`（设计） |
| A-2 | EOF 立即终止 | 未读到完整一行即 EOF → 退出码 **11** | `STATICALLY_SUPPORTED` |
| A-3 | 截断立即终止 | 行尾**必须**有 `\n`；缺失即视为截断 → 退出码 **12** | `STATICALLY_SUPPORTED` |
| A-4 | 两次不一致立即终止 | 读取两次，**常量时间**比较；不等 → 退出码 **13** | `STATICALLY_SUPPORTED` |
| A-5 | 禁止空口令进入生成 | A-1 在生成前拦截；生成函数永不接收空串 | `VERIFIED`（控制流设计） |
| A-6 | 失败后不得继续 ALTER | 所有输入校验在**建立事务之前**完成；失败即 `_exit(nonzero)` | `VERIFIED`（控制流设计） |
| A-7 | 不得以退出码 0 掩盖 | 退出码表见 SPEC §1.4；**成功仅 0**，其余全部非 0 | `VERIFIED`（设计约束） |

> 与 S2-a 的本质差异：S2-a 的 EOF 语义在 **psql 内部**（`sprompt.c:148-149` 返回空串），无法修改；S2-b 的输入读取在**我方代码**，可强制 fail-closed。

---

## 6. B · 验证器传输（结论摘要，详见 `S2B_SECRET_TRANSPORT_SPEC.md`）

| 通道 | 明文 | 验证器 | 判定 |
|---|---|---|---|
| stdin（管道） | **允许且唯一** | — | 设计 |
| argv | **禁止** | **禁止** | 规则 |
| stdout / stderr | **禁止** | **禁止** | 规则 |
| 普通临时文件 | **禁止** | **禁止** | 规则 |
| shell history | **禁止**（非交互 + `unset`） | — | 规则 |
| 环境变量 | **尽力避免**（仅 `db.env` 加载的最小窗口） | **禁止** | 规则 |
| SQL 文本（线上） | 不出现 | **必然出现** | **S2B-BLK-2** |
| 报告/日志/备份 | **禁止** | **禁止** | 规则 |

**验证器暴露的不可消除性**：`ALTER ROLE ... PASSWORD '<验证器>'` 的语句文本必然包含验证器，故 `pg_stat_activity.query`、`pg_stat_statements`、`pgaudit`、`log_statement`/`log_min_error_statement` 均可能取得它。**不得**以"客户端已加密"为由认定无风险（任务明确要求）。

---

## 7. C · SQL 与事务

### 7.1 能否参数化

| 编号 | 核验项 | 结论 | 标注 | 证据 |
|---|---|---|---|---|
| Q-1 | PG 原生参数化 | **不能**。`PREPARE` 的 `statement` 仅允许 `SELECT/INSERT/UPDATE/DELETE/MERGE/VALUES` | `VERIFIED` | 官方 `sql-prepare.html` 原文 |
| Q-2 | psycopg2 的 `%s` | 是**客户端插值**（生成字面量后整条发送），对 utility 语句无服务端参数语义 → 与手工拼接**等价**，不增加安全性 | `STATICALLY_SUPPORTED` | psycopg2 行为约定（本环境未安装，**未实测**） |

### 7.2 注入风险判定

| 编号 | 核验项 | 结论 | 标注 |
|---|---|---|---|
| Q-3 | 官方保证 | 返回值"不含需要转义的特殊字符" | `VERIFIED`（文档） |
| Q-4 | 字符集自证 | 输出字符集 ∈ `A-Za-z0-9+/=:$`，**不含单引号/反斜杠/分号/换行** → 无法闭合字面量 | `VERIFIED`（格式定义，`scram-common.c:255-262`） |
| Q-5 | 纵深 | **不依赖** Q-3：拼接前用严格正则 + Base64 解码长度（32/32）双校验，任一不符即 `exit 14`，**不构造 SQL** | 设计（`STATICALLY_SUPPORTED`） |
| Q-6 | 角色名注入 | 角色名**硬编码**为 `gcos_app`，并要求匹配 `^[a-z_][a-z0-9_]*$`；**不加引号**（保持与契约逐字一致），不加引号的安全性由该正则保证 | 设计 |

### 7.3 事务

| 编号 | 核验项 | 结论 | 标注 |
|---|---|---|---|
| T-1 | `ALTER ROLE` 与断言同事务 | 同一 `PGconn`、显式 `BEGIN` → 断言 → `COMMIT`；驱动层 `autocommit=False` 时由驱动隐式开事务（须显式 `BEGIN` 以避免歧义） | `STATICALLY_SUPPORTED` |
| T-2 | 任何失败不得意外 COMMIT | 仅在**全部断言通过**后发 `COMMIT`；任何异常路径一律 `ROLLBACK` 后非 0 退出 | 设计（`VERIFIED` 控制流） |
| T-3 | 生成失败是否影响事务 | 生成在 `BEGIN`**之前**完成 → 生成失败时**从未开启事务** | 设计 |
| T-4 | 事务内是否有额外语句 | 显式 `algorithm="scram-sha-256"` → **无** `show password_encryption`（对比 S2-a 必有一条） | `VERIFIED`（`fe-auth.c:1349`） |

**推荐编排**：`生成验证器 → BEGIN → SET LOCAL 抑制 → P2a 守卫 → ALTER ROLE → P2c 断言 → COMMIT`。

---

## 8. D · 日志与审计（三类暴露必须分开）

| 编号 | 暴露类别 | 内容 | 可能通道 | 严重度 |
|---|---|---|---|---|
| D-1 | **明文口令** | 秘密本身 | 宿主 shell 环境窗口、生成器进程内存、stdin 管道缓冲 | **P0 / HIGH**（窗口短、仅同用户/root） |
| D-2 | **SCRAM 验证器** | 可离线字典攻击的指纹 | **线上 SQL 文本**、`pg_stat_activity.query`、`pg_stat_statements`、`pgaudit`、服务端日志、本机抓包 | **MEDIUM** |
| D-3 | **仅观察到 `ALTER ROLE` 操作** | 操作事实（角色名、时间），不含参数 | 审计/APM 的语句类别统计、`pg_stat_activity` 的 `query` 截断前段 | **LOW / N** |

### 8.1 R-07 / R-08 / R-09 重评（S2-b 语境）

| 风险 | S2-a 判定 | **S2-b 判定** | 理由 |
|---|---|---|---|
| **R-07**（服务端语句文本捕获） | MEDIUM（验证器） | **MEDIUM（验证器）——不变** | 验证器仍必入 SQL 文本；唯一改善是 S2-b **不再受 `password_encryption` 影响**，消除 md5 降级风险 |
| **R-08**（`pg_stat_activity`/`pg_stat_statements`） | MEDIUM | **MEDIUM——不变** | 活动视图无法按语句关闭；`track=none` 仅降低 C2 |
| **R-09**（`docker exec` 环境可观察） | LOW | **降低为 N** | S2-b **不使用 `docker exec` 传秘密**：验证器由宿主进程直接经 TCP 发送；明文不经容器环境 |

> **不得**声称 `SET LOCAL` 能消除 D-2。它只能降低 `log_statement`/`log_min_error_statement`/采样 GUC 三类；对 `pg_stat_activity` 与 `pgaudit`（若存在）无效。

---

## 9. E · 失败恢复

| 编号 | 场景 | 结论 | 标注 |
|---|---|---|---|
| E-1 | ALTER 前失败（生成/校验/守卫） | 事务未开启或已 `ROLLBACK` → 数据库**零变更**；退出码非 0；**不重试** | `VERIFIED`（控制流） |
| E-2 | ALTER 后断言失败 | 捕获异常 → `ROLLBACK` → 旧验证器原样保留（**从不读取**）；退出码非 0 | `STATICALLY_SUPPORTED` |
| E-3 | COMMIT 成功但认证门禁失败 | **无回滚手段**。必须**重新授权**后以同一 `SRC-2` 值幂等重放；**不得**自动重试 | `VERIFIED`（机制） |
| E-4 | COMMIT 结果未知（连接中断） | 视为**不确定**：先只读核验（G12-003 + 认证门禁），成功则记录为已提交；失败则**按未提交处理并停止**，等待新授权 | 设计 |
| E-5 | `pg_dump` 能否回滚口令 | **不能**。`pg_dump -Fc` 不含 `pg_authid` 验证器；`pg_dumpall --globals-only` 仍禁 | `VERIFIED`（沿用 003/实施草案） |
| E-6 | 「恢复旧开发口令」 | **不是**恢复机制 | 规则 |

---

## 10. 环境能力核验（S2B-BLK-1 的直接来源）

| 编号 | 检查 | 结果 | 标注 |
|---|---|---|---|
| ENV-1 | Python 版本 | 3.13.14 | `VERIFIED` |
| ENV-2 | `psycopg2` | **MISSING** | `VERIFIED` |
| ENV-3 | `psycopg`（v3） | **MISSING** | `VERIFIED` |
| ENV-4 | 宿主 libpq | **无**：无 `C:\Program Files\PostgreSQL`、无 `libpq.dll` in System32 | `VERIFIED` |
| ENV-5 | Node | v22.22.2 | `VERIFIED` |
| ENV-6 | `pg` 版本 | 8.23.1（`apps/api/node_modules`） | `VERIFIED` |
| ENV-7 | `pg` 是否含验证器构建 | **不含**。`lib/crypto/sasl.js` 仅有 `saslprep/startSession/continueSession/finalizeSession`；`crypto/utils.js` 仅有 `sha256/hmacSha256/deriveKey/randomBytes/postgresMd5PasswordHash`；全包**无** `StoredKey`/`ServerKey` 构造 | `VERIFIED` |
| ENV-8 | 容器端口 | `-p 127.0.0.1:55432:5432` → 宿主可经回环 TCP 访问 | `VERIFIED`（命令记录） |

> **ENV-7 的含义**：Node 侧要生成验证器，只能用 `deriveKey` + `hmacSha256` + `sha256` **自行拼装 SCRAM**（4~6 行），或使用 `pg` 的**私有内部模块**。两者都属于"自行实现/拼装密码学"，且依赖非公开 API，**默认禁止**（理由见 §12.2）。

---

## 11. 三项阻塞与解除条件

### S2B-BLK-1 · 无可调用的 libpq 绑定（**决定性**）

| 路径 | 可行性 | 代价 / 风险 |
|---|---|---|
| P-1 安装 `psycopg2-binary`（自带 libpq） | 可行 | **环境变更**，需授权；供应链引入；其 `extensions.encrypt_password` **签名与语义本环境无法核验**（UNKNOWN） |
| P-2 编译 C 小程序链接容器/宿主 libpq | 理论上可行 | 宿主无 libpq/头文件/工具链；容器是否有 `gcc`/`libpq-dev` **无法在禁止 Docker 的前提下属实**（UNKNOWN） |
| P-3 Node 自行拼装 SCRAM | **禁止** | 见 §12.2 |
| P-4 回到 S2-a（`psql \password`） | **已终止**（本任务明令） | 且违约 `ALTER USER` |

**解除条件**：创始人就 P-1 或 P-2 **明确授权并指定版本**；且实施任务须先核验该绑定确实调用 `PQencryptPasswordConn`（而非自实现）。

### S2B-BLK-2 · 验证器必入线上 SQL 文本

**解除条件**：创始人**显式 ACCEPT** R-07（S2-b 形态，MEDIUM），并接受 `SET LOCAL` 只降低不消除。

### S2B-BLK-3 · 服务端静默 fail-open

**解除条件**：把"客户端验证器校验器"列为**安全关键代码**单独审查（正则 + Base64 长度 + 拒绝空串），并保留提交后认证门禁为**唯一事实判定**。

---

## 12. 方案比较

### 12.1 与 S2-a、S1 对比

| 维度 | S1（`:'app_password'`） | S2-a（`\password`） | **S2-b（本方案）** |
|---|---|---|---|
| 线上 SQL 文本 | **明文** | 验证器 | **验证器** |
| 语句逐字合规 | 合规 | **不合规**（`ALTER USER`） | **合规**（可逐字 `ALTER ROLE ... WITH PASSWORD`） |
| EOF fail-open | 无（无提示） | **有**（空口令可提交） | **可消除**（自建输入校验） |
| 事务可控性 | 高 | 中（依赖 `-1`） | **高**（显式 BEGIN/COMMIT） |
| 额外语句 | 无 | 1 条 `show password_encryption` | **0 条** |
| 受 `password_encryption` 影响 | 是 | 是（可能 md5） | **否** |
| 依赖 | psql | psql（已在容器） | **libpq 绑定（当前缺失）** |
| 当前可执行 | 否（未授权） | 否（BLOCKED） | **否（BLK-1）** |

### 12.2 为何不采用"Node 自行拼装 SCRAM"（P-3）

| 理由 | 说明 |
|---|---|
| R-1 | 任务明令：**不得未经评估就自行实现**；评估结果是官方接口存在且满足需求 → 自实现**无正当性** |
| R-2 | 需自行保证 **SASLprep**；`pg` 的 `saslprep()` 是 JS 实现，与 PostgreSQL `pg_saslprep()` 的 stringprep 表**一致性未经验证** → 非 ASCII 口令可能生成**错误但合法**的验证器 |
| R-3 | 需自行保证 Base64 变体（PG 用标准 Base64 + 补 `=`），任一偏差 → 服务端 `parse_scram_secret` 失败 → **静默二次哈希**（S2B-BLK-3） |
| R-4 | 依赖 `pg/lib/crypto/*` **私有模块**（非公开 API），升级即破 |
| R-5 | 自行拼装的代码将成为新的**安全关键代码**，审查成本高于引入一个官方绑定 |

---

## 13. 静态验收

| 项 | 结果 |
|---|---|
| 五个方向是否逐条回答 | **5/5**（A/B/C/D/E 全部落地） |
| 每项是否四态标注 | **100%** |
| 是否评估 libpq 官方接口 | **是**（§3，9 项 VERIFIED） |
| 是否出现明文/真实验证器 | **0**（全占位符，未调用任何构建函数） |
| 是否声称 `SET LOCAL` 消除全部风险 | **否**（§8.1 明确只降低） |
| 是否以"已加密"淡化验证器暴露 | **否**（S2B-BLK-2 单列） |
| 是否修改 002/003 或冻结文件 | **否** |
| 是否连库/执行 SQL/生成验证器 | **否** |

---

## 14. 最终状态与停止声明

### 最终状态

**`BLOCKED — S2-B NOT SAFE TO AUTHORIZE`**

- **设计层面**：S2-b 契约完全合规、机制成立、优于 S2-a（无 `ALTER USER` 违约、无 EOF fail-open、无额外语句、不受 `password_encryption` 影响）。
- **执行层面**：受 **S2B-BLK-1**（无可用 libpq 绑定，已实测）阻断；**S2B-BLK-2**（验证器必入 SQL 文本）与 **S2B-BLK-3**（服务端静默 fail-open）须创始人处置。

### 授权状态

**`PENDING — AWAITING FOUNDER APPROVAL`**

### 停止声明

本任务到此**立即停止**，等待创始人审阅。未连接 PostgreSQL/Docker，未执行任何 SQL/`ALTER ROLE`/Migration，未生成任何真实验证器，未读取或输出任何口令，未修改源码/环境/角色，未执行 CART-T1/T1–T12，未覆盖任何既有报告或冻结文件，未清理历史归档。
