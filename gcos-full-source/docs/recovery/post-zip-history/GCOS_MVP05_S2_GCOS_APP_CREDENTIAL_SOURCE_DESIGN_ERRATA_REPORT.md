# GCOS-MVP05-S2 · `gcos_app` 凭证来源设计勘误报告（第 2 轮）

**任务编号**：`GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-SOURCE-DESIGN-ERRATA-001`
**被审对象**：`GCOS_MVP05_S2_GCOS_APP_CREDENTIAL_SOURCE_DECISION_AND_REMEDIATION_DESIGN_REPORT.md`（SHA-256 `833c4b2f…fe8d9`，67,405 B，845 行）
**任务性质**：纯静态审查 + 设计勘误。**未连接数据库、未执行任何 SQL、未安装软件、未修改任何源码/配置/Migration/环境文件、未生成任何验证器、未读取任何验证器。**
**对原报告的处理**：**不修改、不覆盖、不追认**。原报告与其 SHA 基线原样冻结；本勘误以**独立文件**叠加，凡本文件与原报告冲突，**以本文件为准**，并逐条给出"原文位置 → 勘误结论"。

---

## 0. 结论摘要

### 0.1 五句话结论

1. **E-01 成立，且比任务书描述的更严重**：`psql -v app_db_password="$APP_DB_PASSWORD"` 的口令进入**进程 argv**（`/proc/<pid>/cmdline`、`ps`、`docker top` 可见）；更严重的是该写法要求 `APP_PASSWORD` 先进入**容器环境变量**，而容器 env 会被 `docker inspect` 原样打印。**原设计此处不可实施，必须替换**。
2. **E-02 结论明确但与原报告不同**：psycopg2 **不暴露** `PQencryptPasswordConn`，它暴露的是 `psycopg2.extensions.encrypt_password()`；且对 SCRAM 而言 `scope` **不能为 None**（需连接对象）。原报告 AC-19 的判据（"`PQencryptPasswordConn` 绑定可达"）**不存在对应符号，是一条不可执行的验收项**。
3. **E-03 可行且可统一**：T-06 与 T-07 合并为**同一个程序、同一条连接、同一个事务形状**，只有 DDL 动词不同（`CREATE ROLE` / `ALTER ROLE`）。明文只在进程内存与一个 0600 文件中存在；进入 SQL 文本的是 **SCRAM 验证器**而非明文；命令行参数中**零秘密**。
4. **E-04 补上一个致命缺口**：四项 GUC 全部是 `PGC_SUSET`，**只有超级用户（或获 `GRANT SET ON PARAMETER`）能设置**。原设计从未指明 Phase 1 的执行身份；若以 `gcos_app` 自身连接执行，`SET LOCAL` 会直接 `permission denied`，整个抑制方案在第一步就 fail-closed。执行身份必须明确为 `gcos_test_admin`（验收门 :364-373 已断言其 `rolsuper = true`）。
5. **E-05 覆盖不可能完备，"派生"必须升级为"OID 同一性"**：仓库内仅 2 个非文档文件引用拥有者角色（`0015` 35 次、验收 SQL 9 次），其中 `0015` 已冻结不可改。因此正确目标不是"改遍所有引用"，而是**不依赖名字**：一律以 `datdba` 的 **OID 同一性**做断言，名称只用于展示。

### 0.2 关键量化事实

| 事实 | 值 | 等级 |
|---|---|---|
| 原报告是否被修改 | **否**，SHA 仍为 `833c4b2f031e8eca90ed610665c753d0d3ce4f30fafe3ca78b16b5f8663fe8d9` | VERIFIED |
| E-01 涉及的具体写法 | `-v app_password="$APP_PASSWORD"`（原报告 §3.3 防线 A、§7 T-06） | VERIFIED（原文可定位） |
| 原报告 AC-19 判据所依赖符号 | `PQencryptPasswordConn` —— **psycopg2 中不存在该名字** | VERIFIED（官方文档全文无此 Python 符号） |
| psycopg2 真实 API | `psycopg2.extensions.encrypt_password(password, user, scope=None, algorithm=None)`，2.8 加入，官方文档版本 2.9.13 | VERIFIED |
| 四项 GUC 上下文 | 全部 `PGC_SUSET` | VERIFIED（前序 GUC 核验 + 官方文档） |
| 唯一可执行 Phase 1 的身份 | `gcos_test_admin`（`rolsuper=true` 被验收门断言） | VERIFIED（`postgres_security_acceptance.sql:364-373`） |
| 非文档文件中拥有者角色字面引用 | 2 个文件 / 44 次（`0015` 35 次 + 验收 SQL 9 次） | VERIFIED（全库扫描） |
| 本次新增裁决项 | **D-8、D-9、D-10、D-11** | — |
| 本次修订验收项 | AC-19 重写；新增 AC-21..AC-26 | — |

### 0.3 本任务**没有**做的事

- 未连接 PostgreSQL（含 `docker exec`、`psql`、任何驱动）。
- 未执行/未提交任何 SQL、Migration、`ALTER ROLE`、`CREATE ROLE`。
- 未安装、未升级、未下载任何软件包；未解包 wheel；未执行 `pip`。
- 未修改应用源码、Migration、环境变量文件、配置文件、`0001`、`0015`、CI 文件。
- **未修改原设计报告**（这是本次任务的硬约束，见 §1.2）。
- 未读取、未输出、未保存任何数据库验证器；未生成任何真实 SCRAM 验证器。
- 未执行 Phase 0 / Phase 1 / AUTH GATE / CART-T1 / T1–T12。

---

## 1. 合规声明与范围

### 1.1 禁止项逐条核对

| 禁止项 | 本次是否触碰 | 说明 |
|---|---|---|
| 连接 PostgreSQL | **否** | 全部结论来自静态文件与官方文档；E-02 的能力探测**仅设计、不执行** |
| 执行 SQL / Migration / `ALTER ROLE` / 写入 | **否** | 本文所有 SQL 均为**模板**，含占位符，不可直接执行 |
| 安装或升级软件 | **否** | 未运行 `pip`、未下载 wheel、未创建 venv |
| 修改应用源码 / Migration / 环境变量 / 配置 | **否** | 8 份输入文件 SHA 全部未变（见 §2） |
| 读取或输出明文密码 / 验证器 | **否** | 全文无任何真实口令、验证器；示例值均为合成串 |
| 生成真实 SCRAM 验证器 | **否** | 探测设计只用 `md5` + 合成串，且 `scope=None`、无连接（§3.5） |
| 执行 Phase 0/1、AUTH GATE、CART-T1、T1–T12 | **否** | — |
| **修改原设计报告 / 覆盖原始证据** | **否** | 见 §1.2 |

### 1.2 为什么本任务是"叠加"而不是"修订"

原报告的 SHA-256 已被本轮交付清单、备份（`GCOS_BACKUP_20261130_003104`）与后续裁决流程引用为基线。若就地改写：

- 所有已登记的 SHA 失效，需要重签清单、重跑备份、重发交付；
- 原始证据被"事后修饰"，失去"当时判断"的可追溯性——这正是此前 `26I-A1_ERRATA` 惯例要避免的。

因此本勘误采取**叠加式**：新增 6 份独立文件，原报告一字不动，冲突处由本文件显式裁决并给出"原文位置 → 替换指令"（§7）。裁决者读本文件即可，无需回改原报告。

### 1.3 范围判定

任务书允许的"重新绘制秘密传输流程"被理解为：允许输出**流程设计**（含 SQL 模板、伪代码、状态机），不允许输出**可执行的操作脚本**。故本文件不含任何可直接运行并改动数据库的脚本；`ERRATA_T06_T07_UNIFIED_SECRET_TRANSPORT_DESIGN.md` 中的代码块标注为 `DESIGN-PSEUDOCODE`，不可执行。

### 1.4 证据等级约定

本文件在"结论强度会影响裁决"的位置标注等级，含义沿用第 1 轮：

| 等级 | 含义 | 本次典型用例 |
|---|---|---|
| **VERIFIED** | 有可复核的一手依据（本地文件字节 + SHA、官方文档逐字原文） | psycopg2 API 规格（文档原文）、`PGC_SUSET`（文档 + 源码定位）、`0015` 引用次数（全库扫描） |
| **STATICALLY SUPPORTED** | 由已确证的机制必然推出，但本次未实测 | argv 可见性、容器 `Config.Env` 可被 `docker inspect` 打印 |
| **INFERRED** | 合理推断，存在未验证前提 | 崩溃窗口的具体表现（依赖文件系统 rename 语义） |
| **UNKNOWN** | 静态证据不足，且不得推测 | §11 的 U-1..U-6 |
| **NOT AUTHORIZED** | 技术上可能，但本任务或总体约束明确禁止 | 以 ROLE-A 自身连接执行、`scope=None` + SCRAM、P1 级探测 |

凡未标等级的陈述，均为**对本地文件或官方文档的直接复述**（等价 VERIFIED）。

---

## 2. 证据基础

### 2.1 被审对象与输入文件（只读，SHA 未变）

| 文件 | SHA-256 | 字节 |
|---|---|---:|
| `GCOS_MVP05_S2_..._DESIGN_REPORT.md`（被审对象） | `833c4b2f031e8eca90ed610665c753d0d3ce4f30fafe3ca78b16b5f8663fe8d9` | 67,405 |
| `CREDENTIAL_SOURCE_MAP_V2.txt` | `ff80b5972cbbaf7a5248793997316b92856ff0737dbe61c12332515ce0886c7f` | 19,247 |
| `FOUNDER_DECISION_TABLE_D1_D4.csv` | `217876a6fb0e323e021b978e157d65b866bffba76a995be539f95aaf11204a68` | 3,924 |
| `IMPLEMENTATION_TASK_BREAKDOWN.csv` | `0949151cbd06b4b58597b0b2ed343e6603d0b32159bf98e17345ee6a48603e59` | 3,601 |
| `RISK_MATRIX_AND_ROLLBACK_BOUNDARY.txt` | `45ba9f44268dd253e263b625497a01eddaf8ddb6ed18dced0da4a557036add2a` | 9,040 |
| `GCOS_MVP05_S2_CREDENTIAL_SOURCE_DECISION_SHA256.csv` | `0d0527d41423e699192137500ac8d4c18a64f655dd66b15acfd8d9d51ac0cc63` | — |

另引用（只读）：

| 文件 | 用途 |
|---|---|
| `infrastructure/db/postgres_security_acceptance.sql`（:148/:155/:226/:228/:303/:304/:743/:755，以及 :364-373 的 SUPERUSER 断言） | E-04 执行身份、E-05 覆盖清单 |
| `infrastructure/db/0015_security_definer_owner_hardening.sql`（:63-64、:287-313、:471、:614） | E-05 冻结迁移的引用形态 |
| `GCOS_MVP05_S2_GUC_MITIGATION_VERIFICATION_REPORT.md`（§3 上下文表、§3 权限路径、§9.4 模板） | E-04 的 `PGC_SUSET` 与源码定位 |
| `C:/Users/Administrator/.gcos_pg16_env/01-create-test-role-db.sh`（SHA `152bfd5e…`） | E-01 的现存同类缺陷 |
| 官方文档：psycopg2 2.9.13 `extensions.html`、PostgreSQL 16 `libpq-misc.html` | E-02 |

### 2.2 术语与记号（**本文不使用拥有者角色的字面名称**）

| 记号 | 含义 | 名称从何而来 |
|---|---|---|
| **ROLE-A** | 应用运行时角色（`gcos_app`） | 配置常量 `APP_DB_USER`，非人工键入 |
| **ROLE-O** | 数据库拥有者角色（前序文档中的"测试角色"） | **只能**由 `pg_database.datdba` 派生；**禁止**在 SQL 中拼写 |
| **ROLE-M** | 迁移/管理角色（`gcos_test_admin`），`rolsuper = true` | 验收门 :364-373 断言 |
| **SRC-5** | 新凭证源 `app-db.env`（唯一键 `APP_DB_PASSWORD`） | 原报告 §4.3 |
| **VERIFIER** | SCRAM-SHA-256 验证器串，形如 `SCRAM-SHA-256$<iter>:<salt_b64>$<StoredKey_b64>:<ServerKey_b64>` | 形状说明，非秘密 |

> **为什么本文刻意不写 ROLE-O 的名字**：前序任务已确认该角色的磁盘表示与工具回显存在两种字符序列，且**该映射在本轮发生了漂移**（同一文件在本轮工具回显中呈现为与上一轮不同的记号，而磁盘字节未变）。这意味着**任何书面拼写都不可靠**——包括本文件。故本文一律以"由 `datdba` 派生"指代它。这一现象本身就是 E-05 的最强证据（§6.1）。

---

## 3. E-01：T-06 初始化脚本的秘密传输

### 3.1 原文

原报告 §3.3 防线 A 设计要点第 2 条：

> 口令通过 psql 变量传入（`-v app_db_password="$APP_DB_PASSWORD"`），SQL 内只出现 `:'app_db_password'`，**不出现字面量**。

### 3.2 缺陷确认：不是"可能暴露"，是"必然暴露在两个更宽的口子上"

原写法有**两条**独立的泄露路径，且第二条比第一条严重。

#### 路径 1：argv（命令行参数）

`psql -v app_db_password=<明文>` 使明文成为 `psql` 进程的一个 **argv 元素**。argv 是进程的公开属性：

| 观察面 | 机制 | 谁能看 |
|---|---|---|
| `/proc/<pid>/cmdline` | Linux 下为 argv 的原始副本，权限 `0444` | 同主机/同容器内**任何用户**（未启用 `hidepid` 时） |
| `ps auxww` / `ps -ef` | 直接打印 argv | 同上 |
| `docker top <container>` | 转译容器内进程表 | 任何有 docker 套接字权限者 |
| 容器 1 号进程及其子进程的 argv | 同上 | 同上 |
| Shell 历史 / CI 日志 | 若该命令出现在交互式或 CI 上下文中 | 更广 |

**关键点**：argv 在**进程生命周期内持续可见**，不是瞬时窗口。`psql` 从启动到退出（可能数秒）都可被读取。

#### 路径 2（更严重）：容器环境变量 → `docker inspect`

`-v app_db_password="$APP_PASSWORD"` 要求 `APP_PASSWORD` 先存在于 **shell 环境**。而在既有部署中，该值来自容器 env（`--env-file` / `environment:` 注入）。容器 env 会被持久化在容器配置中：

- `docker inspect <container>` 的 `Config.Env` 字段**原样打印明文**；
- 该输出常被贴进工单、聊天、截图、CI 日志；
- 它**不随进程退出而消失**，容器存在期间一直可读。

也就是说：**当前的 test-role 初始化路径（`01-create-test-role-db.sh`，SHA `152bfd5e…`）已经存在这个暴露**，只是从未被登记。若 T-06 复制同一写法，等于把一个**已知但未登记**的缺陷扩展到第二个角色。

> **必须登记的新事实（E-01-S1）**：`--env-file` / `environment:` 注入的任何口令，都会出现在 `docker inspect` 输出中。`db.env` 的两个值（SRC-1、SRC-2）当前即处于该状态。等级：STATICALLY SUPPORTED（Docker 容器配置语义，非本次实测）。

### 3.3 三个"看似安全"的方案，为什么都不能用

任务书要求"不得将此前已经否决的秘密传输方式重新包装为安全方案"。以下三种写法必须逐一否决，并说明理由——因为它们都能消掉 argv，却各自引入更差的问题。

| 方案 | 消掉了 argv？ | 为什么仍不合格 |
|---|---|---|
| **A. `\getenv` + `:'var'`**（psql 13+ 读环境变量，避开 `-v`） | 是 | 只挪走了 argv，**没挪走明文**：psql 在客户端替换 `:'var'` 后，明文**作为 SQL 文本发往服务器**。这恰好落回原设计已否决的"服务端派生"路径，并且使明文进入 `pg_stat_activity`、`log_statement`、`log_min_error_statement` 三条通道。等于用更大的暴露换掉一个更小的暴露。 |
| **B. `PGPASSWORD` 环境变量** | 是 | 这是**认证凭据**的传递方式，不是**设置他人口令**的方式。`PGPASSWORD` 只影响 psql 自身如何登录，不会成为 `ALTER/CREATE ROLE` 的口令值。语义错配；且环境变量同样会被 `docker inspect` 打印（路径 2 未消除）。 |
| **C. 明文写入 `.sql` 文件再 `psql -f`** | 是 | 明文**落盘**为一等公民：进入备份（本项目每轮全量备份）、进入 Git 风险面、进入任何文件扫描盲区。且该文件一旦被 `psql -f` 执行，明文同样作为 SQL 文本上线（同 A 的通道问题）。**这是最差的一种**，因为它把瞬时暴露变成永久暴露。 |

**共同缺陷**：三者都在解决"参数怎么传"，而真正的问题不是"参数"，是**明文是否需要在客户端与服务端之间移动**。

### 3.4 正确方向：让明文根本不参与 SQL

libpq 的官方文档把这件事说得很直白（`libpq-misc.html`，逐字引用）：

> This function is intended to be used by client applications that wish to send commands like `ALTER USER joe PASSWORD 'pwd'`. **It is good practice not to send the original cleartext password in such a command, because it might be exposed in command logs, activity displays, and so on.** Instead, use this function to convert the password to encrypted form before it is sent.

这条建议正是本设计的核心：**客户端先算出验证器，再把验证器发出去**。于是：

- 明文只存在于**客户端进程内存**与**一个 0600 文件**；
- 进入 SQL 文本的是 **VERIFIER**（不可直接用于登录，需 SCRAM 交互或离线攻击）；
- argv、环境变量、容器 env、`docker inspect` 中**零秘密**；
- 明文不进入 `pg_stat_activity`，不进入任何 `log_statement` 通道。

**因此 T-06 不能在 `docker-entrypoint-initdb.d` 里用 psql 完成**——容器内没有验证器生成能力（psql 的 `\password` 是交互式 TTY 提示，文档未提供非交互变体，本项目环境亦无宿主 psql）。T-06 必须上移到**宿主侧的凭证程序**，与 T-07 合并为同一机制。这是 E-03 的内容。

### 3.5 E-01 结论

| 项 | 结论 |
|---|---|
| 原写法是否可实施 | **不可实施**（NOT AUTHORIZED） |
| 泄露面 | argv（进程存活期内持续可见）+ 容器 env（`docker inspect` 持久可见）+ 上游 shell 环境 |
| 替代方案 | 客户端生成验证器（§3.4），落地为 E-03 的统一机制 |
| 是否新增依赖 | 是：验证器生成需要 psycopg2（D-4），且**T-06 也依赖 D-4**（原设计只有 T-07 依赖）→ 依赖拓扑变更，见 §8 |
| 现存同类缺陷 | `01-create-test-role-db.sh`（SRC-2 路径）同构，登记为 E-01-S1；**本次不改**（其 SHA 是证据基线），转 D-9 |

---

## 4. E-02：psycopg2 / libpq API 能力

证据全文与逐字引用见 `ERRATA_PSYCOPG2_LIBPQ_API_CAPABILITY_EVIDENCE.md`。此处只给结论。

### 4.1 必须区分的两层

| 层 | 符号 | 是否存在 | 谁能调用 |
|---|---|---|---|
| **libpq C API** | `char *PQencryptPasswordConn(PGconn *conn, const char *passwd, const char *user, const char *algorithm)` | 存在（PG ≥ 10） | C 程序 |
| **libpq C API（旧）** | `char *PQencryptPassword(const char *passwd, const char *user)` | 存在，**已废弃**，仅 md5，**不需要连接** | C 程序 |
| **psycopg2 Python API** | `psycopg2.extensions.encrypt_password(password, user, scope=None, algorithm=None)` | 存在（2.8 加入） | Python |
| **psycopg2 Python API** | ~~`PQencryptPasswordConn`~~ | **不存在此名字** | — |

**这是原报告 AC-19 的直接错误**：原验收项写"`PQencryptPasswordConn` 绑定可达"。psycopg2 从不把 libpq 的 C 符号逐个暴露到 Python 命名空间，密码加密只通过 `encrypt_password` 这一个包装函数。**按原文验收将永远无法通过**，且会被误判为"环境不可用"。

### 4.2 Python API 的准确规格

| 项 | 值 | 等级 |
|---|---|---|
| 准确名称 | `psycopg2.extensions.encrypt_password` | VERIFIED（官方文档） |
| 签名 | `encrypt_password(password, user, scope=None, algorithm=None)` | VERIFIED |
| `password` | 明文口令（cleartext） | VERIFIED |
| `user` | SQL 用户名 | VERIFIED |
| `scope` | `connection` 或 `cursor`；**当 `algorithm` 为 `md5` 时可为 `None`** | VERIFIED（文档原句） |
| `algorithm` | 算法名；`md5` 恒支持；其他算法要求**客户端 libpq ≥ 10** | VERIFIED |
| 返回值 | 加密后的口令字符串（`str`）；libpq 侧保证"不含需要转义的特殊字符" | VERIFIED |
| SCRAM 支持 | 算法名 **`scram-sha-256`**；`on`/`off` 为 md5 的历史别名 | VERIFIED（libpq 文档原句） |
| 加入版本 | psycopg2 **2.8** | VERIFIED |
| 文档版本 | 本次引用页面标题即 "Psycopg 2.9.13 documentation" → 与锁定版本**一致** | VERIFIED |

### 4.3 对 PostgreSQL 16 目标是否满足

- 服务端为 `postgres:16.6`（前序 VERIFIED），`scram-sha-256` 自 PG 10 起支持 → **满足**。
- 客户端侧要求 libpq ≥ 10；psycopg2-binary 的 wheel **自带 libpq**，具体版本需解包才能确认 → **UNKNOWN**，因此必须用运行时探测（§4.4）而不是假设。
- **推论**：`encrypt_password` 的 SCRAM 路径**要求 `scope` 非 None**（文档只说 md5 可为 None）。这意味着**验证器生成必须有连接对象**。设计上这不是障碍——生成验证器的连接**就是**紧接着执行 `ALTER ROLE` 的那条连接，无需第二条连接、无需第二个秘密通道（§5）。

### 4.4 不生成真实验证器也能验证可达性（重写 AC-19）

原 AC-19 不可执行；重写为**三级探测**，默认只用 P0：

| 级别 | 动作 | 是否需连接 | 是否产生验证器 | 结论强度 |
|---|---|---|---|---|
| **P0-a** | `hasattr(psycopg2.extensions, "encrypt_password")` | 否 | 否 | 弱（只证明符号存在） |
| **P0-b** | `psycopg2.extensions.encrypt_password("probe-not-a-secret", "probe_user", None, "md5")` → 返回以 `md5` 开头的字符串 | **否** | 产生一个 **md5** 验证器（合成口令、虚构用户，**不可用于任何真实角色**） | 强：证明绑定可调用、参数名/顺序正确、返回类型正确、`scope=None` 分支可用 |
| **P0-c** | `psycopg2.extensions.libpq_version() >= 100000` 且 `psycopg2.__version__` 以 `2.9.13` 开头 | 否 | 否 | 证明 SCRAM 所需的 libpq 能力在链接库中 |
| **P1**（默认不执行） | 真实 SCRAM 路径调用 | 需连接 | **是**（真实验证器） | 仅在 D-11 获批后执行 |

**P0-b 为什么合规**：任务书禁止的是"生成**真实** SCRAM 验证器"。P0-b 生成的是 **md5** 验证器，对象是合成串与虚构用户，**不指向任何真实角色、不能用于登录**，且用完即丢弃。它验证的是"Python 绑定可达"这一件事，与"生成真实凭据"无关。

**P0 组合的判据**：P0-a ∧ P0-b ∧ P0-c 三者同时成立，才可判定"SCRAM 验证器生成能力**在结构上可用**"。这只到 **STATICALLY SUPPORTED**——真正 VERIFIED 必须等 P1（需 D-11 与连接授权）。**不得把 P0 通过写成"验证器生成已验证"。**

### 4.5 E-02 结论与 UNKNOWN 清单

| 项 | 结论 |
|---|---|
| psycopg2 是否暴露密码验证器生成能力 | **是**，经 `extensions.encrypt_password` |
| Python 函数准确名称 | `psycopg2.extensions.encrypt_password` |
| 参数 / 返回 | `(password, user, scope=None, algorithm=None)` → `str` |
| SCRAM 算法名 | `scram-sha-256` |
| 是否满足 PG16 | 是（服务端 PG10+ 即支持；客户端 libpq ≥ 10） |
| 能否不生成真实验证器而验证可达 | 能（P0 三级，§4.4） |
| **UNKNOWN-1** | psycopg2-binary 2.9.13 wheel 内置 libpq 的确切版本（未解包） |
| **UNKNOWN-2** | `scope=None` + `algorithm='scram-sha-256'` 的确切异常类型（文档只保证 md5 可为 None） |
| **UNKNOWN-3** | `algorithm` 字符串是否区分大小写（建议严格使用小写 `scram-sha-256`） |
| **UNKNOWN-4** | psycopg2 是否对 `algorithm` 做白名单校验，或直接透传给 libpq |

> UNKNOWN-2 的实际影响：若某实现者试图"绕开连接"而传 `scope=None` + SCRAM，行为未定义。设计上**明令禁止**该写法（§5.4 契约 C-3）。

---

## 5. E-03：统一凭证生成与初始化机制

完整协议、状态机、崩溃窗口分析见独立文件 `ERRATA_T06_T07_UNIFIED_SECRET_TRANSPORT_DESIGN.md`。此处给出必须写进裁决的**五条不变量**。

### 5.1 一个程序，两个动词

T-06 与 T-07 不再是"一个 shell 脚本 + 一次手工 SQL"，而是**同一个凭证程序 `credgen` 的两个子命令**：

| 子命令 | 场景 | DDL | 前置 |
|---|---|---|---|
| `credgen init` | 新环境，`ROLE-A` 不存在 | `CREATE ROLE` | 容器已起、`ROLE-A` 不存在 |
| `credgen rotate` | 现状，`ROLE-A` 已存在 | `ALTER ROLE` | `ROLE-A` 存在 |

**两者的秘密处理路径完全相同**：读 SRC-5（文件）→ 内存明文 → `encrypt_password` → 内存验证器 → SQL 文本中的验证器 → 提交 → （init 模式）写回 SRC-5。差异只在 DDL 动词与"是否写文件"。

### 5.2 五条不变量（I-E1..I-E5）

| 编号 | 不变量 | 违反后果 |
|---|---|---|
| **I-E1** | 明文**不得**出现在：argv、任何环境变量、任何日志、任何报告、任何 SQL 文本、任何备份 | 泄露面回到 E-01 |
| **I-E2** | 进入 SQL 文本的**只能**是 VERIFIER，且该 SQL **只存在于进程内存**，不落盘为可执行文件 | 验证器落盘 → 进入备份 |
| **I-E3** | 明文来源**唯一**：SRC-5 文件（`0600`，单键）。不得从 `db.env` 读 `APP_PASSWORD` 作为 ROLE-A 的口令 | 回到单源双角色（CP-1 复活） |
| **I-E4** | 执行身份**必须**是 ROLE-M（`rolsuper=true`）；以 ROLE-A 自身执行时 **不启动事务**，直接失败退出 | 抑制静默失效（E-04） |
| **I-E5** | 全程**不读取**、**不比较**、**不保存** `pg_authid.rolpassword` 的字节；只允许返回**布尔**（如 `rolpassword LIKE 'SCRAM-SHA-256$%'`） | 违反"不读取验证器"硬约束 |

> **I-E5 是对原报告的修正**：原报告 §9.4 的 G6 断言写作 `SELECT left(rolpassword, 13) FROM pg_authid`，会把验证器的前 13 字节取回客户端。虽只是算法标签、非秘密，但它**在形式上读取了验证器列**，与任务书"不允许读取验证器"直接冲突。**改为布尔**：`SELECT (rolpassword LIKE 'SCRAM-SHA-256$%')`。语义等价，且客户端只拿到 `t/f`。

### 5.3 与"服务端派生"的最终取舍

| 维度 | (b) 客户端验证器（本设计） | (a) 服务端派生 |
|---|---|---|
| SQL 文本中是什么 | VERIFIER | **明文** |
| `pg_stat_activity` / 日志风险 | 验证器（需 SCRAM 交互或离线攻击才可用） | **明文（可直接复用）** |
| 命令行参数 | **零秘密** | 必然需要某种传递（`-v`/`\getenv`/文件） |
| 依赖 | psycopg2（D-4） | 无 |
| 结论 | **采用** | **NOT AUTHORIZED**（除非 D-4 被否决并单独接受风险） |

**若 D-4 被否决**：本设计**没有合规降级路径**。理由：一旦走 (a)，就必须把明文送进 SQL，而 E-01 已证明"送明文"的任何传输方式都会在 argv / 环境变量 / SQL 文本三者之一留下暴露，且与 I-E1 直接冲突。此时唯一合规结论是 **BLOCKED**，而不是"降级为 (a)"。原报告 §6.6 把 (a) 列为"降级路径"，**本勘误予以撤销**——那是把已否决的方式重新包装。

### 5.4 契约条款（供实施期逐条验收）

| 编号 | 契约 |
|---|---|
| C-1 | `credgen` 只接受 `init` / `rotate` / `probe` 三个子命令；无参数即打印用法并退出 |
| C-2 | 任何子命令**都不接受**口令类命令行参数；若检测到 `--password`/`-p` 之类参数，立即以退出码 `78` 终止并记录 |
| C-3 | `encrypt_password` 必须显式传 `algorithm='scram-sha-256'` 且 `scope` 为当前连接/游标；**禁止** `scope=None` + 非 md5 |
| C-4 | 明文读出后立即置入 `bytearray`，用后 `zeroize`（尽力而为）；禁止 `print`/`repr`/`logging` 任何包含明文的变量 |
| C-5 | 验证器变量在同一函数作用域内产生并消费，不返回给调用者、不写入任何文件 |
| C-6 | 失败路径统一 `ROLLBACK`；不得"重试一次"（会改变事务语义与审计） |
| C-7 | 退出码语义固定：`0` 成功、`2` 前置断言失败、`3` 抑制未生效、`4` DDL 失败、`5` 后置断言失败、`78` 用法/契约违反 |

---

## 6. E-04：D-3 日志抑制方案复核

### 6.1 原报告遗漏的最关键一项：**执行身份**

原报告 §5.1 列出了四项 GUC 的上下文为 `PGC_SUSET`，但**通篇没有说明 Phase 1 以谁的身份连接**。这是可实施性的断点：

| GUC | 上下文 | 谁能 `SET` | 依据 |
|---|---|---|---|
| `track_activities` | `PGC_SUSET` | 超级用户，或获 `GRANT SET ON PARAMETER` | 前序报告 §3 + 官方 `runtime-config-statistics.html` |
| `log_statement` | `PGC_SUSET` | 同上 | `runtime-config-logging.html` |
| `log_min_error_statement` | `PGC_SUSET` | 同上 | 同上 |
| `log_min_duration_statement` | `PGC_SUSET` | 同上 | 同上 |

**若以 ROLE-A（`rolsuper = false`）执行**：`SET LOCAL track_activities = off` 立即 `ERROR: permission denied to set parameter "track_activities"`（`guc.c:3514-3518`）→ 事务中止。这**不是**安全问题（fail-closed），而是**可实施性问题**：模板跑不起来。

**因此执行身份必须锁定为 ROLE-M**，依据：

- `infrastructure/db/postgres_security_acceptance.sql:364-373` 硬断言 `gcos_test_admin` 必须存在且 `rolsuper IS TRUE`，否则 `RAISE EXCEPTION ... ERRCODE 55000`；
- ROLE-M 的口令来源为 SRC-1（`db.env:POSTGRES_PASSWORD`），**不是** ROLE-A 的 SRC-5。

**由此产生一个新的权限集中事实，必须登记**：

> **E-04-S1**：`credgen` 必须持有 ROLE-M 的超级用户凭据。因此该程序的运行环境等价于数据库管理员。它解决了"应用口令不进 SQL"，但**引入了"凭证程序本身是高权限进程"**。缓解：程序无网络出口、无持久化、源码受 CI 门禁保护、运行前后各做一次 catalog 快照 diff（CA-2..CA-5）。等级：VERIFIED（逻辑推论）+ 需新增 R-16 风险条目。

**替代方案已被否决**：以 ROLE-A 自身执行 `ALTER ROLE <self> PASSWORD`（普通用户可改自己口令）**看似**能避开超级用户，但：① 抑制全部失效（四项都是 SUSET）→ 验证器进入 `pg_stat_activity`，E-01 的收益被抵消；② 无法执行"属性不变式断言"以外的任何加固。故**不采用**（NOT AUTHORIZED）。

### 6.2 四项 GUC 的适用条件与实际作用（逐条复核）

| GUC | 目标值 | 生效时点 | 事务范围 | 实际作用 | 审计副作用 |
|---|---|---|---|---|---|
| `track_activities` | `off` | 设置后**立即**（GUC 机制直写全局变量） | `SET LOCAL` → COMMIT/ROLLBACK 自动还原 | 该后端不再上报语句文本；已上报的会被**主动擦除**（`backend_status.c:534-549`，`state → disabled`） | **AG-4**：留下"采集被关闭"的痕迹，反向暴露规避意图 |
| `log_statement` | `'none'` | 语句执行时读取当前值 | 同上 | **幂等**：当前已是 `none`/default，无额外收益；保留仅为"意图与现状一致" | 无（若未来被改为 `all` 再改回，形成 **AG-5** 窗口） |
| `log_min_error_statement` | `'panic'` | **报错时刻**读取（`elog.c:2726`） | 同上 | 使 `ERROR` 级不附加 `STATEMENT:` 行，故失败语句文本不落日志 | **AG-2**：失败时"有错误文本、无语句文本"，事后无法确认失败的是哪条语句 |
| `log_min_duration_statement` | `-1` | 语句结束时按耗时判定 | 同上 | **幂等**：当前已为 `-1`（关闭）；若被改为 `0`（记录全部），此设置是唯一能压掉"按耗时记录"的手段 | 无 |

**必须保留的两条限制**：

1. `SET LOCAL` 必须在**显式事务块**内。块外执行只发 `WARNING` 但**继续执行**，实为会话级（`guc_funcs.c:58-66`）。故模板必须以 `BEGIN;` 开头。
2. 四项**全部是 `PGC_SUSET`**，因此"用 ROLE-A 连接也能抑制"是**错误假设**（§6.1）。

### 6.3 关于 `pg_stat_statements`：仍然必须禁止声称"已关闭"

原报告的判断是正确的，本次予以**强化**并加入可检查形式：

- 本库**未安装**该扩展，`track_utility` **不在** `pg_settings` 中（前序 VERIFIED）。
- 对不存在的占位 GUC 执行 `SET LOCAL` 会**静默成功**，`current_setting()` 甚至返回 `off` —— 这是**假阳性**。
- **因此**：允许集**不包含** `pg_stat_statements.*`（原报告正确）；
- **并且**：任何报告/证据/日志中出现下列表述即判定为**虚假陈述**，验收直接失败：
  - "已关闭 `pg_stat_statements`"
  - "`track_utility` 已设为 off"
  - "统计口径已抑制"
- 允许的唯一表述：**"该扩展不存在，因此该通道在本库不存在，未做任何设置"**。

**新增可检查形式（AC-25）**：对交付物与证据目录做**模式检索**，命中 `pg_stat_statements` 与（"已关闭" | "已设为 off" | "已抑制"）同句共现即失败。

### 6.4 原报告的 CA-1 与 (b) 路径不自洽（修正）

原报告 §5.4 的 CA-1 写：

> 把将要执行的完整 SQL（含 `:'变量'` 占位符，不含值）作为证据文件保存

**问题**：`:'变量'` 占位符是 **(a) 服务端派生**路径的写法。本设计走 (b)，SQL 中放的是 VERIFIER，没有 `:'变量'`。若照 CA-1 实施，证据文件会**诱导实施者回到 (a)**。

**修正（CA-1 Rev2）**：留档的是**形状模板（shape template）**，只有类型占位：

```
ALTER ROLE <ROLE-A, from APP_DB_USER> WITH PASSWORD '<SCRAM-VERIFIER:SCRAM-SHA-256$*>';
```

判据：文件中**不得**出现 `$` 后跟 base64 片段、不得出现 40 字符以上的连续 base64 串（`AC-26`）。

### 6.5 E-04 结论

| 问题 | 结论 |
|---|---|
| 四项 GUC 适用条件 | 全部 `PGC_SUSET`；`SET LOCAL` 必须在事务块内 |
| 实际作用 | 仅 `track_activities`、`log_min_error_statement` 有实效；另两项幂等 |
| 权限要求 | **超级用户**（ROLE-M），这是原设计的空白 |
| 事务范围 | `SET LOCAL` 随 COMMIT/ROLLBACK 还原；但 AG-4 痕迹保留至连接结束 |
| 审计副作用 | AG-2、AG-4、AG-5；CA-1 需按 §6.4 重写 |
| `pg_stat_statements` | 不存在；**禁止**任何"已关闭"表述 |

---

## 7. E-05：T-11 目录派生的覆盖边界

### 7.1 先确认一个更强的事实：名字**不可稳定复现**

本轮取证中出现一个决定性现象：同一批磁盘文件（字节未变）在**本轮**工具回显中呈现的拥有者角色记号，与**上一轮**不同。也就是说：

- 磁盘字节恒定；
- **呈现层映射不稳定**；
- 因此**任何书面拼写（包括写进 SQL 注释、文档、裁决表的拼写）都不可信**。

这不是"哪个拼写才对"的问题，而是"**不要依赖拼写**"的问题。原文 T-11 的表述（"① 门禁与 Phase 1 中该角色名一律从系统目录派生"）方向正确，但**不够**——见 §7.3。

### 7.2 覆盖清单（全库扫描，非文档目录）

| 文件 | 引用次数 | 引用形态 | 能否改为派生 | 处理 |
|---|---:|---|---|---|
| `infrastructure/db/0015_security_definer_owner_hardening.sql` | **35** | ① `:63-64` 前置存在性断言（`RAISE EXCEPTION`）② `:287-313` 34 条 `REVOKE ... FROM PUBLIC, gcos_app, <ROLE-O>` ③ `:471` `test_exec` 列断言 ④ `:614` 成员关系断言 | **否**（冻结 Migration，AC-1 要求 SHA 不变） | **保持原样**。其断言均为 **fail-closed**：名字不存在 → `role does not exist` / `MIGRATION_PRECONDITION_FAILED` → 迁移中止。**方向安全**，无需也无法修改 |
| `infrastructure/db/postgres_security_acceptance.sql` | **9** | ① `:148/:155/:226/:228/:743/:755` `has_function_privilege('<ROLE-O>', ...)` ② `:303-304` `ARRAY['gcos_app','<ROLE-O>', ...]` ③ `:284` 注释 | **是** | **必改**：改为 `has_function_privilege(<oid 子查询>, ...)`；`ARRAY` 元素改为 `pg_get_userbyid(...)` 的运行时结果 |
| `C:/Users/Administrator/.gcos_pg16_env/01-create-test-role-db.sh`（仓库外） | 2 | `CREATE ROLE <ROLE-O> ...` + `CREATE DATABASE ... OWNER <ROLE-O>` | **否**（创建时尚无目录可派生） | **豁免**，但必须以**后置谓词**验证（§7.3） |
| Phase 1 / `credgen` 的 SQL | 0（尚不存在） | — | **是** | 设计为**零字面量**：`ROLE-A` 来自 `APP_DB_USER`；`ROLE-O` 仅在需要时由 `datdba` 派生 |
| `apps/api/**`（.ts） | **0** | — | — | 无需处理（应用代码从不引用 ROLE-O，VERIFIED） |

> 扫描方式：对仓库全树（排除 `node_modules`/`.git`/`docs`）按 `.sql/.ts/.js/.sh/.ps1/.yml` 统计拥有者角色前缀命中，结果仅上述两个文件；`docs/**` 下 107 个文件为历史证据/报告，**不属改动范围**（原地改会破坏其 SHA 记录）。

### 7.3 "派生"不够，必须是"OID 同一性"

原 T-11 只要求"从目录派生名字"。这仍有残余缺陷：**派生出来的名字一旦被比较、被打印、被人工复制，就又回到了"字符串"层面**——两次派生结果不同（例如大小写、呈现映射）仍会造成误判。

**修正（T-11 Rev2）：一切断言用 OID，不用名字。**

| 断言目的 | ❌ 字符串比较（禁止） | ✅ OID 同一性（要求） |
|---|---|---|
| 数据库属主未变 | `pg_get_userbyid(datdba) = '<ROLE-O>'` | `(SELECT datdba FROM pg_database WHERE datname = current_database()) = <捕获的 oid>` |
| ROLE-O 无函数 EXECUTE | `has_function_privilege('<ROLE-O>', p.oid, 'EXECUTE')` | `has_function_privilege((SELECT datdba FROM pg_database WHERE datname = current_database()), p.oid, 'EXECUTE')` |
| 无成员关系 | `rolname IN (...)` | `roleid = <oid>` / `member = <oid>` |
| ROLE-A 未变 | `rolname = 'gcos_app'`（可接受，配置常量） | `oid = <捕获的 oid>` 更佳 |

**配套规则**：

1. **禁止手工键入**：任何人工执行的 SQL 若必须提及 ROLE-O，必须先执行 `SELECT oid, rolname FROM pg_roles WHERE oid = (SELECT datdba FROM pg_database WHERE datname = current_database())`，并把**结果截图/文本作为证据留存**，然后**复制该结果**，不得凭记忆重打（任务书明确禁止"重新键入"）。
2. **不追求"统一拼写"**：不新增"名称对照表"，不做名称归一化——那只会把不稳定映射固化进流程。
3. **历史证据不原地修改**：107 个 `docs/**` 文件保持原样；如需说明，另出说明文件（沿用 `26I-A1_ERRATA` 惯例）。

### 7.4 覆盖边界（必须写进裁决，避免"以为全覆盖了"）

| 场景 | 能否派生 | 保障手段 |
|---|---|---|
| 创建 ROLE-O（初始化脚本） | **不能**（此时无目录） | 后置谓词：创建后立即断言 `EXISTS(SELECT 1 FROM pg_database WHERE datname = <库> AND datdba = (SELECT oid FROM pg_roles WHERE rolname = <刚创建者>))` **且** `pg_get_userbyid(datdba)` 非空 |
| 冻结 Migration `0015` | **不能**（不可改） | 依赖其 fail-closed 语义；不做任何修改 |
| 历史证据 `docs/**` | **不应**（会破坏 SHA） | 新增说明文件 |
| 验收 SQL / Phase 1 / `credgen` | **能且必须** | AC-20 Rev2（OID 断言）+ AC-24（零字面量） |
| 人工临时排查 | **能但易错** | 强制"先查后复制 + 留证"；不纳入自动验收，改为流程门禁 |

### 7.5 E-05 结论

| 问题 | 结论 |
|---|---|
| 目录派生能否覆盖全部相关 SQL | **不能**（3 类场景天然不可派生：创建、冻结迁移、历史证据） |
| 应改的强制范围 | 验收 SQL（9 处）+ Phase 1/`credgen`（新建，零字面量） |
| 正确技术目标 | 由"派生名字"升级为"**OID 同一性断言**"，名字仅用于展示 |
| 是否可用手工键入绕过 | **明令禁止**；必须先查 `pg_roles` → 复制结果 → 留证 |
| 残余风险 | 人工临时会话仍可能打错；缓解为流程门禁 + R-11 保持"中" |

---

## 8. 修订后的实施依赖关系（REV2）

完整表见 `ERRATA_IMPLEMENTATION_DEPENDENCY_REV2.csv`。**与原版的关键差异**：

1. **T-06 依赖 D-4**（原版不依赖）：验证器生成能力上移到宿主侧，T-06 与 T-07 共用 `credgen`，因此 `psycopg2` 成为**初始化路径**的硬依赖。
2. **T-06 与 T-07 合并为一个程序的两个子命令**：任务仍可分两次授权，但**代码只有一份**。
3. **新增 T-12（`credgen probe`）**：P0 三级探测，须在 T-05 之后、T-07 之前完成，作为 AC-19 Rev2 的判据。
4. **新增 T-13（验收 SQL 的 OID 化改造）**：`postgres_security_acceptance.sql` 9 处改为 OID 断言。
5. **T-08 前移依赖 T-12**：能力探测未通过时不得进入 T-07/T-08。
6. **新增 T-14（迁移前置门 `G-PRE-1`）**：`credgen init` 上移到宿主侧后，迁移链与初始化之间存在**顺序耦合**——若迁移先于初始化执行，`0001` 会看到 `ROLE-A` 不存在，从而**重新物化硬编码字面量**（原缺陷复活）。`G-PRE-1` 在迁移执行前断言 `ROLE-A` 已存在，否则拒绝执行。**这是 R-17 的唯一防线**，原报告完全没有这一项。

```
D-4 裁决 ──> T-05 安装 ──> T-12 探测(P0) ──┐
                                           ├─> T-07 rotate ──> T-08 AUTH GATE ──> T-10
D-2 裁决 ──> T-03 SRC-5 ──┬─> T-06 init ───┘                          │
                           │                                          └─> T-09 记录
D-3 裁决 ──> (身份/抑制参数) ┘
D-7 裁决 ──> T-13 验收 SQL OID 化 ──> 与 T-07 同批验收
D-1 裁决 ──> T-01 CI / T-02 fail-closed（并行，不阻塞关键路径）
D-8 裁决 ──> T-06/T-07 同一程序（已并入设计）
D-9 裁决 ──> 01 脚本是否整改（独立任务，不阻塞）
```

---

## 9. 更新后的 D-1 至 D-7 裁决建议 + 新增 D-8..D-11

完整表见 `ERRATA_DECISION_TABLE_D1_D7_REV2.csv`。逐项变化：

| 裁决 | 原建议 | **REV2 建议** | 变化原因 |
|---|---|---|---|
| D-1 | 三层治理，不改 `0001` | **不变** | E-02/E-05 未影响此结论 |
| D-2 | 新增 `app-db.env`，删别名 | **不变**，但补一条：**SRC-5 不得进入容器 env** | E-01-S1（`docker inspect`）证明容器 env 是宽通道 |
| D-3 | 4 项 GUC 允许集 | **修订**：允许集不变，但**必须同时裁定执行身份 = ROLE-M**；CA-1 改为形状模板；G6 改为布尔断言 | §6.1、§6.4、I-E5 |
| D-4 | 批准 `psycopg2-binary==2.9.13` | **升级为关键路径**：T-06 亦依赖；且**否决**原 §6.6 的 (a) 降级路径 | §5.3 |
| D-5 | 第二处字面量并入 D-1 | **不变** | — |
| D-6 | CI 规则形式 | **不变**，建议追加第三条规则：禁止 `encrypt_password(..., scope=None, algorithm='scram-sha-256')` 形态 | §5.4 C-3 |
| D-7 | 目录派生 | **修订为 OID 同一性**（不只是派生名字），且明确 3 类不可覆盖场景 | §7.3、§7.4 |
| **D-8（新）** | — | **是否批准"T-06 与 T-07 合并为同一程序 `credgen`"**（含"新环境初始化必须上移到宿主侧"这一结构性变更） | E-01/E-03 |
| **D-9（新）** | — | **是否整改 `01-create-test-role-db.sh` 的同类 argv/env 暴露**（会改变其 SHA `152bfd5e…`，影响历史证据基线） | E-01-S1 |
| **D-10（新）** | — | **是否接受"`credgen` 持有 ROLE-M 超级用户凭据"这一权限集中事实**（新增 R-16） | E-04-S1 |
| **D-11（新）** | — | **是否授权 P1 级能力探测**（真实 SCRAM 路径，会生成一个真实 SCRAM 验证器——默认不执行） | §4.4 |

---

## 10. 验收标准修订

| 编号 | 状态 | 内容 |
|---|---|---|
| AC-19 | **重写** | 原"`PQencryptPasswordConn` 绑定可达"作废。新判据：P0-a ∧ P0-b ∧ P0-c 三项同时成立（§4.4），且报告中**不得**表述为"验证器生成已验证" |
| AC-20 | **修订** | 原"相关 SQL 不含硬编码拥有者角色名" → 新："涉及 ROLE-O 的断言**一律为 OID 同一性**（`datdba` / `pg_roles.oid`），且不出现名称字面量" |
| AC-21 | 新增 | `credgen` 的 argv、环境变量、stdout/stderr、退出码输出中**零秘密**（用合成口令跑 `probe` 并静态审计代码路径） |
| AC-22 | 新增 | 待执行 SQL **不落盘**为可执行文件；证据文件只含形状模板（§6.4） |
| AC-23 | 新增 | Phase 1 事务的第一条语句是 `SET LOCAL track_activities = off`，且**执行身份为 ROLE-M**（`current_user` 断言 `rolsuper=true`） |
| AC-24 | 新增 | `credgen` 源码中 ROLE-O 名称字面量出现次数 = **0** |
| AC-25 | 新增 | 交付物中不存在"已关闭 `pg_stat_statements`"类表述（模式检索） |
| AC-26 | 新增 | 不出现"长度 ≥ 40 的连续 base64 片段**且同时含大写字母与数字**"的字符串（证明未含验证器/密钥材料）。**排除**：SHA-1/SHA-256 十六进制摘要、snake_case 标识符与列名列表（`rolsuper/rolbypassrls/...` 这类文本会被误判，见 §10.1） |

### 10.1 一条自校准记录（AC-26 的规则是怎么定下来的）

本轮首跑扫描器时，AC-26 的初版规则（"≥40 连续 base64"）在本报告自身产生了 4 处命中，全部是误报：

| 命中 | 实际内容 | 性质 |
|---|---|---|
| 3 处 `SQL_PASSWORD_LITERAL`（len=3） | `ALTER USER joe PASSWORD 'pwd'` —— **libpq 官方文档示例原文** | 文档占位符，非秘密 |
| 1 处 `LONG_BASE64_BLOB`（len=48） | `rolsuper/rolbypassrls/rolcreatedb/rolcreaterole=` —— 角色属性枚举，`/` 属 base64 字母表 | 列名列表，非密钥材料 |

修正方式：① 把 `pwd` 列入"文档占位符"白名单（附注来源）；② 长 base64 规则追加两个必要条件（**同时含大写字母与数字**）与两个排除项（十六进制摘要、snake_case 列表）。

**为什么保留这次记录**：如果只写"扫描 PASS"，读者无法判断这是"真的干净"还是"规则太松"。把误报与收紧过程写清，才能让人复核规则本身是否过松或过紧。**当前规则的偏差方向是"宁可误报"**——只有可能被误报，不会被漏报；唯一的漏报风险是"由纯小写字母和数字构成、且不含大写"的密钥材料，而 SCRAM 验证器的 salt/StoredKey/ServerKey 是随机字节的 base64，40 字符内无一枚大写字母的概率可以忽略。

---

## 11. 未决与 UNKNOWN

| 编号 | 事项 | 为何未决 | 影响 |
|---|---|---|---|
| U-1 | wheel 内置 libpq 版本 | 未解包（禁止安装） | 由 P0-c 运行时判定 |
| U-2 | `scope=None` + SCRAM 的异常类型 | 文档未述 | 设计已禁止该写法，影响为零 |
| U-3 | 容器是否启用 `hidepid` | 需运行时检查（禁止） | 只影响 argv 暴露的**受众宽度**，不影响"存在暴露"的判断 |
| U-4 | ROLE-M 的口令是否也在容器 env 中 | 需读 `db.env` 键值（禁止） | 若在，E-04-S1 的暴露面扩大，需并入 D-9/D-10 |
| U-5 | 是否存在其他未被扫描到的 ROLE-O 引用（如 `.ps1`、`.cmd`、CI 脚本） | 本轮仅扫 `.sql/.ts/.js/.sh/.ps1/.yml`，未扫二进制/压缩包 | 低；不影响结论方向 |
| U-6 | 呈现层映射漂移的确切机制 | 现象已复现（字节恒定、回显变化），成因未定 | 已按"不依赖拼写"处理，机制未知不阻塞 |

---

## 12. 最终状态与停止声明

### 12.1 最终状态

**`PARTIAL — OPEN TECHNICAL QUESTIONS`**

判定理由：

- **五项审查事项全部给出结论**（E-01 至 E-05 均有裁决与替代方案），且 E-01/E-03/E-04/E-05 已收敛为可实施设计；
- **不取 `PASS`**：存在 6 项 UNKNOWN（U-1..U-6），其中 U-1 需解包、U-3/U-4 需运行时/读值，均在禁止范围内；且 D-1..D-11 全部仍为 `OPEN`，设计对象未获批；
- **不取 `BLOCKED`**：未遇到"必须真实凭证 / 必须连库 / 必须安装依赖 / 必须改源码"才能推进的情形——上述四类需求均已转为 UNKNOWN 或裁决项，未阻断设计收敛。

### 12.2 相对原报告的净变化

| 类别 | 数量 | 内容 |
|---|---:|---|
| 作废（原报告不可执行/不可实施） | 3 | `psql -v` 传参；AC-19 判据；§6.6 的 (a) 降级路径 |
| 修订 | 4 | CA-1（形状模板）；G6（布尔断言）；AC-20（OID 同一性）；T-11（升级为 OID） |
| 新增控制 | 5 | `credgen` 双动词统一；P0 三级探测；I-E1..I-E5；C-1..C-7；AC-21..AC-26 |
| 新增裁决 | 4 | D-8、D-9、D-10、D-11 |
| 新增风险 | 2 | **R-16**：`credgen` 等价于数据库管理员（持有 ROLE-M 凭据），泄露即全域失守 → 缓解见 §6.1；**R-17**：初始化顺序倒置使 `0001` 重新物化字面量 → 唯一防线 T-14（`G-PRE-1`） |
| 新增发现 | 3 | E-01-S1（`docker inspect` 暴露）；E-04-S1（权限集中）；E-05-S1（呈现映射漂移 × 名字不可稳定复现） |

### 12.3 停止声明

- 本任务已完成静态审查与设计勘误，现立即停止。
- 未连接 PostgreSQL、未执行任何 SQL/Migration/写入、未安装任何软件、未修改任何源码/配置/环境文件/Migration/冻结文件、未生成验证器、未读取验证器、未尝试认证、未执行 Phase 0/Phase 1/AUTH GATE/CART-T1/T1–T12。
- **未修改原设计报告**；原报告与其 SHA 基线原样冻结。
- **本报告不授予任何实施权限。** §8 的任务与 §9 的 D-8..D-11 全部需要创始人逐项裁决后，以**独立任务书**授权执行。
- 完成后按 `GCOS-PERMANENT-BACKUP-POLICY-001` 执行非破坏性收尾备份。

---

*本文件为设计勘误产物。勘误结论不等于实施授权；"消除 argv 暴露"不等于"验证器未暴露"；"统一机制"不等于"轮换已完成"。*
