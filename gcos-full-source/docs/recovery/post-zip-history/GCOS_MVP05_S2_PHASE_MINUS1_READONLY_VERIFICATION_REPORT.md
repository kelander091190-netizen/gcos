# GCOS MVP-05 S2 — Phase -1 只读前置核验报告

- 报告文件：`docs/recovery/post-zip-history/GCOS_MVP05_S2_PHASE_MINUS1_READONLY_VERIFICATION_REPORT.md`
- 任务编号：`GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-SYNC-PHASE-MINUS1-READONLY-001`
- 任务类型：AUTHORIZED READ-ONLY PRECONDITION VERIFICATION（授权只读前置核验）
- 上游依据：`S2-B Technical Verification 001`、`Authorization Review 003`、`GUC Mitigation Static Verification 001`
- 授权依据：创始人于 **2026-11-29 22:56 +0800** 签发本任务书，明确解除 `GUC Mitigation Static Verification 001` §10 的 **R-6 / R-7 / R-8** 三项待批（"批准 Phase -1 只读核验"）
- 执行时间：2026-11-29 22:56:40 – 22:58:30 +0800
- 执行目标：容器 `gcos-mvp05-s2-pg16-test` / 数据库 `gcos_mvp05_s2_test` / 身份 `gcos_test_admin`
- 最终状态：**PASS — PHASE -1 READ-ONLY VERIFICATION COMPLETE (3 PREMISE CORRECTIONS; PHASE 0 SCOPE MUST BE REVISED)**

> **本报告只证明：** 该隔离测试环境的实际版本、身份、扩展加载状态、GUC 实际值与来源、执行账号与 `gcos_app` 的角色属性、以及容器/数据库身份与冻结记录一致。
>
> **本报告不证明：** 业务数据语义正确、生产环境同构、Phase 0 或 Phase 1 已获授权、凭证同步方案整体安全。

---

## §0 结论摘要

1. **八项必核验全部完成，无一项 BLOCKED**；其中 7 项直接得到确定结论，1 项（`gcos_app` 是否已设置口令）因禁止读取 `rolpassword` 而按**设计留为 UNKNOWN**。
2. **重大发现 A — `pg_stat_statements` 在本环境完全不存在**：`shared_preload_libraries` 为空、`pg_extension` 仅 `plpgsql`、`pg_catalog` 下两个视图均 `<absent>`、`pg_settings` 中 `pg_stat_statements%` **0 行**、直接 `SELECT count(*) FROM pg_stat_statements` 报 `relation "pg_stat_statements" does not exist`。**五条独立证据一致。**
3. **重大发现 B — `pg_stat_statements.track_utility` 在 `pg_settings` 中不存在（0 行）**。这意味着 `SET LOCAL pg_stat_statements.track_utility = off` 会**静默成功但完全无效**（落入 `guc.c` 的占位变量路径），是一个**高危险假阳性**。所幸 `GUC Mitigation` 报告 §6.4 要求的 `pg_settings` 存在性断言会正确地以 0 行 **fail-closed**。
4. **重大发现 C — `pgaudit` 在本环境不仅未安装，甚至不在 `pg_available_extensions` 中**（镜像内无该扩展文件）。故 `GUC Mitigation` 报告 §10 的 **R-1（pgaudit 另存验证器）在本环境判定为 NOT APPLICABLE**，但**不得外推**到生产。
5. **日志面实测比静态假设更宽松但也更隐蔽**：`log_statement = none`（默认，DDL 不记录）→ 成功的 `ALTER ROLE` **不会**进日志；但 `log_min_error_statement = error`（默认）→ **失败的 `ALTER ROLE` 仍会记录整条原文**。`logging_collector = off` + `log_destination = stderr` + Docker 日志驱动 **`local`** → 日志落宿主机磁盘**持久留存**，构成真实外泄通道。
6. **`pg_stat_activity` 是本环境唯一"必然暴露且无法关闭后不留痕"的通道**：`track_activities = on`、`track_activity_query_size = 1024 B`，而 SCRAM-SHA-256 验证器典型长度为 **133 字符**（`SCRAM-SHA-256$4096:` 19 + salt 24 + `$` 1 + StoredKey 44 + `:` 1 + ServerKey 44），**完整落入 1024 B 无截断**。
7. **执行账号 `gcos_test_admin` 为 SUPERUSER + BYPASSRLS**，对四项相关参数 `has_parameter_privilege(...,'SET')` 与 `('ALTER SYSTEM')` 均为 `t`，故 `SET LOCAL` 在权限上可行；**但这只是"能设"，不代表"该设"**。
8. **`gcos_app` 属性与冻结基线完全一致**（`rolsuper=f`、`rolcanlogin=t`、`rolbypassrls=f`），且**当前不是**任何 Owner 角色的成员（成员关系仅 3 条 PostgreSQL 内置 `pg_monitor` 授予）。
9. **本次核验推翻了 `GUC Mitigation` 方案的一个隐含前提**：该方案的 Phase 0 无秘密演练原设计包含"验证 `track_utility` 抑制是否生效"。在本环境**该验证不可能成立**——参数不存在，演练要么在 G4 断言处 BLOCK，要么（若断言写错）给出**假通过**。**Phase 0 范围必须在授权前修订。**
10. **未产生任何写入**：全程 `BEGIN READ ONLY`，仅 `SELECT` / `SHOW`；未使用 `SET` / `SET LOCAL` / `RESET`；未读取 `pg_authid.rolpassword` / `pg_shadow`；未输出任何口令、验证器或连接串敏感部分。

---

## §1 授权依据与边界

### 1.1 授权链

| 环节 | 内容 | 状态 |
|---|---|---|
| 上游 1 | `GCOS_MVP05_S2_S2B_TECHNICAL_VERIFICATION_REPORT.md`（BLK-2 契约级暴露） | 已存在 |
| 上游 2 | `GCOS_MVP05_S2_AUTHORIZATION_REVIEW_003`（未批准写入） | 已存在 |
| 上游 3 | `GCOS_MVP05_S2_GUC_MITIGATION_VERIFICATION_REPORT.md` §10 R-6/R-7/R-8 | 待批 |
| 本任务 | 创始人签发任务书，明示"在获得创始人书面批准后…执行只读前置核验" | **已授权** |

**授权范围严格限定为只读**。本任务书即为 R-6（日志参数实际取值）、R-7（`pg_stat_statements` 是否预加载）、R-8（执行账号权限）的解除动作。

### 1.2 允许 / 禁止对照

| 类别 | 内容 | 本报告执行情况 |
|---|---|---|
| 允许 | 只读连接既有隔离测试数据库 | ✅ 经容器内 unix socket，零凭证 |
| 允许 | 查询版本、数据库身份、角色属性 | ✅ S1 / S2 / S7 / S9 |
| 允许 | 查询 `pg_settings` 指定 GUC 值、来源、权限 | ✅ S3 / S4 / S8 |
| 允许 | 查询 `pg_available_extensions`、`pg_extension` 及只读视图 | ✅ S5 / S5B / S5C / S6C |
| 允许 | 形成 VERIFIED / UNKNOWN / BLOCKED 矩阵 | ✅ §4 / §8 |
| 允许 | 记录结果、时间、身份、证据 SHA-256 | ✅ §12 |
| **禁止** | INSERT / UPDATE / DELETE / DDL / `ALTER ROLE` / GRANT / REVOKE | ✅ 未执行 |
| **禁止** | `SET` / `SET LOCAL` / `RESET` | ✅ 未执行（`\pset` 为 psql 客户端格式指令，非 SQL `SET`；`current_setting()` 为读取函数） |
| **禁止** | Migration / Phase 0 / Phase 1 / CART-T1 / T1–T12 | ✅ 未执行 |
| **禁止** | 读取 `pg_authid.rolpassword` / `pg_shadow` / 任何验证器 | ✅ 未读取，且**未做 `rolpassword IS NOT NULL` 布尔探测**（见 §8 U-1） |
| **禁止** | 安装依赖 / 修改配置 / 源码 / 环境变量 / 冻结文件 | ✅ 未执行（未安装任何包，未改任何文件） |
| **禁止** | 修改历史报告与审批档案 | ✅ 未修改 |
| **禁止** | 自动修复 / 自动授权 / 自动重试 | ✅ 未执行；探测失败后未重试、未改正 |

### 1.3 零凭证连接路径（关键设计）

宿主机无 `psql`（`/c/Program Files/PostgreSQL` 不存在）、无 `libpq.dll`、`psycopg2`/`psycopg` 均未安装，且本任务**禁止安装依赖**。故不采用 TCP + 口令方式，而采用：

```
docker exec -i -u postgres <container> psql -X -U gcos_test_admin -d gcos_mvp05_s2_test
```

官方 `postgres` 镜像 `pg_hba.conf` 对 `local` 连接为 `trust`，容器内以 `postgres` OS 用户调用即免口令。**副作用即优点**：全程**无需读取、传递、引用任何口令**，容器环境变量中的 `POSTGRES_PASSWORD` / `APP_PASSWORD` **仅打印键名，值从未被读取或输出**。

**证据**：`server_addr = <unix-socket>`、`server_port = <none>`（见 §4.1），证明未走 `127.0.0.1:55432` TCP 路径。

---

## §2 四态口径

| 标记 | 含义 |
|---|---|
| **VERIFIED** | 已由本次只读查询或只读容器检查直接取得确定结果，有原始输出佐证 |
| **STATICALLY_SUPPORTED** | 未在本环境直接测得，但可由 PostgreSQL 16.6 源码或官方文档确定行为 |
| **UNKNOWN** | 本任务边界内无法确定，需额外授权或额外环境 |
| **BLOCKED** | 因边界、权限、或目标不可达而无法进行，且不应尝试绕过 |

---

## §3 执行记录

| 项目 | 值 |
|---|---|
| 执行开始 | 2026-11-29 22:56:40 +0800 |
| 数据库查询时刻（服务端） | 2026-11-29 14:57:15.446831+00（= 22:57:15 +0800） |
| postmaster 启动时刻 | 2026-11-29 08:07:09.849662+00（= 16:07:09 +0800） |
| 主脚本退出码 | `0` |
| 主脚本 stderr 字节数 | `0` |
| 断言标记 | `PHASE_MINUS1_SELECT_ONLY_COMPLETE` 已返回 |
| 事务边界 | `BEGIN` … `COMMIT`，事务内 `transaction_read_only = on` |
| 客户端 backend 数 | `1`（即本次连接；无其他并发会话） |
| 探测脚本退出码 | `1`（预期内失败，见 §4.2；在 `BEGIN READ ONLY` 内被中止，无写入） |

---

## §4 八项必核验逐项结论

### 4.1 项目一：PostgreSQL 版本及目标数据库身份 — **VERIFIED**

原始输出（`===S1_SERVER_IDENTITY===`）：

```
version|PostgreSQL 16.6 (Debian 16.6-1.pgdg120+1) on x86_64-pc-linux-gnu,
       compiled by gcc (Debian 12.2.0-14) 12.2.0, 64-bit
current_database|gcos_mvp05_s2_test
current_user|gcos_test_admin
session_user|gcos_test_admin
pg_is_in_recovery|f
server_addr|<unix-socket>
server_port|<none>
server_version|16.6 (Debian 16.6-1.pgdg120+1)
server_version_num|160006
```

`===S2_DATABASE_OBJECT===`：

```
datname|gcos_mvp05_s2_test
datallowconn|t
datistemplate|f
datdba|gcos_test_app
```

| 核验点 | 冻结基线 | 实测 | 结果 |
|---|---|---|---|
| 主版本 | 16.6 | `160006` / `16.6 (Debian 16.6-1.pgdg120+1)` | **VERIFIED — PASS** |
| 数据库 | `gcos_mvp05_s2_test` | 同名 | **VERIFIED — PASS** |
| 连接身份 | `gcos_test_admin` | `current_user` = `session_user` = `gcos_test_admin` | **VERIFIED — PASS** |
| 恢复状态 | 非恢复 | `f` | **VERIFIED — PASS** |
| 连接路径 | 本地 | `<unix-socket>`（未走 TCP） | **VERIFIED — 符合零凭证设计** |
| 数据库 Owner | 未在冻结记录中声明 | `gcos_test_app` | **VERIFIED — 新事实，非冲突** |

> **注（新增事实）**：数据库 `gcos_mvp05_s2_test` 的 `datdba` 为 `gcos_test_app`，而非管理员。冻结记录未声明该项，故不构成不一致；但该事实意味着 `gcos_test_app` 对本库具备 Owner 级权限面，建议在后续授权评审中显式记录。

---

### 4.2 项目二：`pg_stat_statements` 是否**实际加载** — **VERIFIED（结论：未加载）**

按要求**不得**仅凭 `pg_available_extensions` 判断，故采用**五条相互独立的证据**：

| # | 证据来源 | 实测值 | 判定 |
|---|---|---|---|
| 1 | `pg_settings` 中 `shared_preload_libraries` | 空串（`source=default`，`boot_val` 空） | 库**未预加载** |
| 2 | `pg_extension` 全量列表 | 仅 `plpgsql 1.0`（owner `gcos_test_admin`, schema `pg_catalog`） | 扩展**未安装** |
| 3 | `to_regclass('pg_catalog.pg_stat_statements')` | `<absent>` | 视图**不存在** |
| 4 | `to_regclass('pg_catalog.pg_stat_statements_info')` | `<absent>` | 视图**不存在** |
| 5 | `SELECT count(*) FROM pg_stat_statements` | `ERROR: relation "pg_stat_statements" does not exist` | **直接查询失败** |

补充对照（**这正是任务书禁止的唯一依据**）：

| 来源 | 值 | 说明 |
|---|---|---|
| `pg_available_extensions` | `pg_stat_statements` / `default_version=1.10` / `installed_version=<not-installed>` | **仅表示"文件可用"，不表示已加载** |

**结论：`pg_stat_statements` 在本环境既未预加载、也未安装、视图不存在、不可查询 —— 完全不产生统计存储。** 若仅看 `pg_available_extensions` 会误判为"可启用"，此即任务书所警示的陷阱。

---

### 4.3 项目三：`pg_stat_statements.track_utility` 是否真实存在于 `pg_settings` — **VERIFIED（结论：不存在）**

```
===S4_PGSS_SETTINGS===
name|setting|context|vartype|source|boot_val|reset_val|pending_restart
(0 rows)

===S4B_PGSS_TRACK_UTILITY_EXISTS===
track_utility_defined_in_pg_settings
0
```

**结论：`pg_stat_statements.track_utility` 在 `pg_settings` 中行数为 `0`，该参数在本环境不存在。**

**必须记录的危险推论**：按 `guc.c:1191-1235`，对**合法命名的自定义参数**（`pg_stat_statements.track_utility` 符合 `prefix.name` 形式）执行 `SET` 时，`find_option(name, true, ...)` 会 **静默创建占位变量**（`add_placeholder_variable()`，`guc.c:1124` 置 `gen->context = PGC_USERSET`，`:1127` 置 `GUC_NO_SHOW_ALL | GUC_NOT_IN_SAMPLE | GUC_CUSTOM_PLACEHOLDER`）。后果：

| 动作 | 实际行为 | 风险 |
|---|---|---|
| `SET LOCAL pg_stat_statements.track_utility = off` | **成功返回，无任何报错** | **假阳性 #1**：操作者会认为抑制已生效 |
| `SHOW pg_stat_statements.track_utility` | 返回 `off` | **假阳性 #2**：值"看起来正确" |
| `current_setting('pg_stat_statements.track_utility')` | 返回 `off` | **假阳性 #3**：函数读数也"正确" |
| `SELECT ... FROM pg_settings WHERE name = '...'` | **0 行** | ✅ **唯一的正确判据**（`guc_funcs.c:486` `GUC_NO_SHOW_ALL` 使其不进 `pg_settings`） |

**因此 `GUC Mitigation` 报告 §6.4 规定的"必须用 `pg_settings` 判存在"不是保守偏好，而是本环境的硬性必要条件。** 若 Phase 1 的 G4 断言改用 `current_setting()`，将**必然给出假通过**。

---

### 4.4 项目四：pgaudit 是否安装、加载；相关配置能否只读确认 — **VERIFIED（结论：完全不存在）**

```
===S5B_EXTENSIONS_AVAILABLE===
name|default_version|installed_version
pg_stat_statements|1.10|<not-installed>
(1 row)          <-- 注意：pgaudit 一行都没有

===S6_PGAUDIT_SETTINGS===
pgaudit_setting_count
0

===S6B_PGAUDIT_SETTING_DETAIL===
name|setting|source|context
(0 rows)

===S6C_PGAUDIT_INSTALLED===
pgaudit_installed
0
```

| 核验点 | 实测 | 判定 |
|---|---|---|
| 是否在 `pg_available_extensions` | **不在**（查询 `IN ('pg_stat_statements','pgaudit')` 仅返回 1 行） | 镜像内**无 pgaudit 扩展文件** |
| 是否在 `pg_extension` | `0` | 未安装 |
| `pg_settings` 中 `pgaudit%` | `0` 行 | 未加载，无任何相关配置项 |
| 能否只读确认其配置 | 参数不存在，**无从确认** | 本环境**不可观测** |

**结论：本环境**不可能**通过 pgaudit 记录任何语句。`GUC Mitigation` 报告 §10 **R-1 在本环境判定 NOT APPLICABLE**。**

> ⚠ **不得外推**：本结论仅对本镜像 `postgres:16.6`（Image ID `sha256:557fea37…`）成立。生产镜像若预装 pgaudit，R-1 立即复活。生产侧必须重复本项核验。

---

### 4.5 项目五：四个日志/统计 GUC 的 setting / source / context — **VERIFIED**

原始输出（`===S3_TARGET_GUC===`，节选目标四项）：

| name | setting | unit | context | vartype | source | boot_val | reset_val | pending_restart |
|---|---|---|---|---|---|---|---|---|
| `log_min_duration_statement` | **`-1`** | ms | `superuser` | integer | `default` | `-1` | `-1` | `f` |
| `log_min_error_statement` | **`error`** | | `superuser` | enum | `default` | `error` | `error` | `f` |
| `log_statement` | **`none`** | | `superuser` | enum | `default` | `none` | `none` | `f` |
| `track_activities` | **`on`** | | `superuser` | bool | `default` | `on` | `on` | `f` |

关联参数（同批采集）：

| name | setting | context | 说明 |
|---|---|---|---|
| `track_activity_query_size` | `1024` B | `postmaster` | 决定 `pg_stat_activity` 文本截断长度 |
| `log_destination` | `stderr` | `sighup` | 日志**不落文件**，写进程 stderr |
| `logging_collector` | `off` | `postmaster` | 未启用内置收集器 |
| `log_directory` | `log` | `sighup` | 因 collector 关闭而**未使用** |
| `log_rotation_age` | `1440` min | `sighup` | 同上，未生效 |
| `shared_preload_libraries` | 空 | `postmaster` | 见 §4.2 |
| `log_min_messages` | `warning` | `superuser` | |
| `log_error_verbosity` | `default` | `superuser` | |
| `log_connections` | `off` | `superuser` | 不记录连接 |
| `log_disconnections` | `off` | `superuser` | 不记录断开 |
| `log_duration` | `off` | `superuser` | 不记录耗时 |
| `log_checkpoints` | `on` | `superuser` | |
| `log_line_prefix` | `%m [%p] ` | `sighup` | 仅时间戳+pid |
| `log_hostname` | `off` | `sighup` | |
| `log_file_mode` | `0600` | `sighup` | |
| `log_statement_stats` | `off` | `superuser` | |
| `syslog_facility` | `local0` | `sighup` | 未启用 syslog 输出 |

**四项目标参数全部 `source = default`**，即**从未被任何配置文件或 `ALTER SYSTEM` 覆盖**，与 `boot_val` 完全一致。`pending_restart` 全库为 `f`（`===S12_PENDING_RESTART===` 返回 0 行），说明无待生效变更。

**context 均为 `superuser`** → 意味着 `SET LOCAL` 在运行期**可改**（无需重启），这一点对 Phase 1 方案的可行性判定是关键：**技术上"能设"，但"能设"不等于"该设"**。

---

### 4.6 项目六：当前执行账号 `rolsuper` 状态及相关参数 SET 权限 — **VERIFIED**

```
===S7_CURRENT_ROLE_ATTRIBUTES===
rolname|rolsuper|rolinherit|rolcreaterole|rolcreatedb|rolcanlogin|rolreplication|rolbypassrls|rolconnlimit|has_validuntil
gcos_test_admin|t|t|t|t|t|t|t|-1|f
```

```
===S8_PARAMETER_SET_PRIVILEGE===
parameter|can_set|can_alter_system
log_min_duration_statement|t|t
log_min_error_statement|t|t
log_statement|t|t
track_activities|t|t
(4 rows)
```

| 核验点 | 实测 | 判定 |
|---|---|---|
| `rolsuper` | **`t`** | 超级用户 |
| `rolbypassrls` | `t` | 绕过 RLS |
| `rolinherit` / `rolcreaterole` / `rolcreatedb` / `rolreplication` / `rolcanlogin` | 全 `t` | 全权限 |
| `has_parameter_privilege(...,'SET')` 四项 | 全 `t` | 可 `SET LOCAL` |
| `has_parameter_privilege(...,'ALTER SYSTEM')` 四项 | 全 `t` | 可持久改参 |
| `pg_stat_statements.track_utility` 的 SET 权限 | **未返回该行** | 参数不存在，函数未被调用（已按 `pg_settings` 存在性过滤，避免 `pg_parameter_aclcheck` 报 `unrecognized configuration parameter`） |

**结论：执行账号具备 `SET LOCAL` 所需的一切权限前提（`PGC_SUSET` 已满足）。** 这也意味着——**权限不构成安全边界**。任何依赖"权限不足阻止误操作"的假设在本环境**不成立**。

---

### 4.7 项目七：`gcos_app` 的角色属性 — **VERIFIED**

```
===S9_GCOS_APP_ATTRIBUTES===
rolname|rolsuper|rolinherit|rolcreaterole|rolcreatedb|rolcanlogin|rolreplication|rolbypassrls|rolconnlimit|has_validuntil
gcos_app|f|t|f|f|t|f|f|-1|f

===S10_GCOS_APP_ABSENT_GUARD===
gcos_app_row_count
1
```

| 属性 | 任务书要求核验 | 实测 | 冻结基线 | 结果 |
|---|---|---|---|---|
| LOGIN | 是 | `rolcanlogin = t` | `t` | **VERIFIED — PASS** |
| SUPERUSER | 是 | `rolsuper = f` | `f` | **VERIFIED — PASS** |
| CREATEDB | 是 | `rolcreatedb = f` | — | **VERIFIED** |
| CREATEROLE | 是 | `rolcreaterole = f` | — | **VERIFIED** |
| REPLICATION | 是 | `rolreplication = f` | — | **VERIFIED** |
| BYPASSRLS | 是 | `rolbypassrls = f` | `f` | **VERIFIED — PASS** |
| INHERIT | 补充 | `rolinherit = t` | `t` | **VERIFIED — PASS** |
| CONNECTION LIMIT | 补充 | `-1`（无限制） | — | **VERIFIED** |
| 口令有效期 | 补充 | `has_validuntil = f`（`rolvaliduntil` 为空） | — | **VERIFIED** |
| 角色是否存在 | 守卫 | `gcos_app_row_count = 1` | 存在 | **VERIFIED — 存在** |

**与 `PG16_DATABASE_READONLY_STATE_VERIFICATION_REPORT` §五 记录的 `gcos_app`（SUPERUSER=f / BYPASSRLS=f / INHERIT=t / LOGIN=t）逐项一致，无回退。**

---

### 4.8 项目八：隔离数据库与容器身份是否与冻结记录一致 — **VERIFIED（全部一致）**

容器侧（`docker inspect`，只读）：

| 项目 | 冻结基线 | 实测 | 结果 |
|---|---|---|---|
| Container 名称 | `gcos-mvp05-s2-pg16-test` | `/gcos-mvp05-s2-pg16-test` | **PASS** |
| Container ID | `7078212b61c2e4aad78d33ab6807ae6e3ce73236500b0b1680f06bec9edf6273` | 同 | **PASS** |
| Image | `postgres:16.6` | `postgres:16.6` | **PASS** |
| Image ID | `sha256:557fea37…` | `sha256:557fea37a744d5f4c8faab304b0a90858b53ab119735a88c131fd19dab802f36` | **PASS** |
| 状态 | Running / healthy | `running` / `healthy` | **PASS** |
| ExitCode | 0 | `0` | **PASS** |
| RestartCount | 0 | `0` | **PASS** |
| Volume | `gcos-mvp05-s2-pg16-test-data` → `/var/lib/postgresql/data` RW | 同 | **PASS** |
| 端口映射 | `127.0.0.1:55432` | `5432/tcp -> 127.0.0.1:55432` | **PASS** |
| bind mount | （冻结记录未记载） | `/docker-entrypoint-initdb.d` RW=**false** | **PASS（只读挂载，无写入面）** |

数据库侧：

| 项目 | 冻结基线 | 实测 | 结果 |
|---|---|---|---|
| 数据库名 | `gcos_mvp05_s2_test` | 同 | **PASS** |
| 管理身份 | `gcos_test_admin` | 同 | **PASS** |
| 应用身份 | `gcos_app` / `gcos_test_app` | 均存在 | **PASS** |
| 成员关系 | 仅 3 条内置 `pg_monitor` 授予，GCOS 显式成员关系 0 | 完全一致（见下） | **PASS** |

`===S11_ROLE_MEMBERSHIPS===`：

```
member|granted_role|admin_option|inherit_option
pg_monitor|pg_read_all_settings|f|t
pg_monitor|pg_read_all_stats|f|t
pg_monitor|pg_stat_scan_tables|f|t
```

**结论：容器、镜像、卷、端口、数据库、身份、成员关系全部与冻结记录一致，无差异、无回退。**

---

## §5 关键前提修正（本报告最重要的部分）

`GUC Mitigation Static Verification 001` 是在**无法连库**的条件下，按"最坏情况"做的保守推演。本次实测证明：**该环境比推演宽松得多，但宽松的方式会误导执行者**。

### 5.1 修正 1：`pg_stat_statements` 通道在本环境**不存在**（原假设：已启用）

| 项目 | 静态报告假设 | 实测事实 | 影响 |
|---|---|---|---|
| 统计库是否加载 | 按"已启用 fail-closed"处理 | **完全未加载** | 该通道暴露 = **0** |
| `track_utility` 参数 | 存在，`PGC_SUSET`，默认 `true` | **参数不存在**（0 行） | 抑制动作**无对象** |
| Phase 0 演练意义 | 验证抑制是否生效 | **无法验证**，且会被占位变量**假通过** | **Phase 0 范围必须修订** |

**必须写明的双面风险**：

- **好消息**：本环境不可能通过统计视图泄露验证器。
- **坏消息**：**Phase 1 方案中"`SET LOCAL pg_stat_statements.track_utility = off`"这一行在本环境是纯粹的空操作，却会给人以"已防护"的错觉**。若依此结果向生产外推，而生产已预加载该库，则防护**完全失效且无人察觉**。

### 5.2 修正 2：`pgaudit` 通道在本环境**不存在**（原标记：UNKNOWN）

- 原状态：`UNKNOWN`（无法核验）
- 实测：**不在 `pg_available_extensions`，未安装，0 个配置项** → 本环境 **NOT APPLICABLE**
- **但**：这是镜像属性，不是架构属性。生产镜像必须单独核验，**不得以本结论豁免**。

### 5.3 修正 3：日志通道比假设**更隐蔽**——成功的 DDL 不记录，但失败会记全

| 场景 | 原假设 | 实测事实 | 残留暴露 |
|---|---|---|---|
| 成功的 `ALTER ROLE ... PASSWORD` | 可能被 `log_statement=ddl` 记录 | `log_statement = none` → **不记录** | **0**（本环境） |
| **失败的** `ALTER ROLE` | 可能被记录 | `log_min_error_statement = error` → **记录整条原文** | **完整验证器** |
| 日志落盘位置 | 未确认 | `logging_collector = off` + `log_destination = stderr` + Docker `local` 驱动 | **落宿主机磁盘，持久留存** |

`===LOGCONFIG===`（`docker inspect`）：

```
TYPE=local
OPTS=map[]
DEFAULT_DRIVER=local
```

**含义**：即使 `logging_collector = off`，PostgreSQL 写 stderr 的内容仍被 Docker 以 `local` 驱动捕获并**持久化到宿主机**（非内存、非丢弃）。因此"宿主机无日志文件 = 无日志"是**错误推断**。

**实测未读取任何日志内容**（避免不必要接触），仅确认配置面。

---

## §6 `SET LOCAL` 实际控制能力复评（对照静态结论）

| 参数 | 静态结论 | 实测补充 | 复评 |
|---|---|---|---|
| `pg_stat_statements.track_utility` | `PGC_SUSET`，可 `SET LOCAL` | **参数不存在** | **抑制动作无效（空操作）**；控制能力 = **N/A** |
| `track_activities` | `superuser` context，可 `SET LOCAL` | `context=superuser`、`setting=on`、`can_set=t` | **可关**，但留 `state='disabled'` 痕迹 |
| `log_statement` | `superuser` context，可 `SET LOCAL` | `context=superuser`、`setting=none` | **已是最严**，无需再设；重设为 `none` 为幂等空操作 |
| `log_min_error_statement` | `superuser` context，可 `SET LOCAL` | `context=superuser`、`setting=error` | **可抬到 `panic`**；代价 = 审计空白 |
| `log_min_duration_statement` | `superuser` context，可 `SET LOCAL` | `setting=-1`（已禁用） | **已禁用**，无需动作 |

**关键结论**：在本环境，Phase 1 五条 `SET LOCAL` 中：

- **1 条无效**（`track_utility`：参数不存在）
- **2 条幂等空操作**（`log_statement` 已是 `none`；`log_min_duration_statement` 已是 `-1`）
- **2 条有效**（`track_activities`→`off`；`log_min_error_statement`→`panic`）
- **且这 2 条有效的都会带来可观测副作用**（`disabled` 状态痕迹、审计空白）

**"五条全设 = 全面防护"的印象是错误的。** 真正改变暴露面的只有 2 条，且都有代价。

---

## §7 暴露通道重估（本环境实测）

| # | 通道 | 本环境实际状态 | 成功的 `ALTER ROLE` 是否暴露 | 等级 |
|---|---|---|---|---|
| 1 | `pg_stat_statements` | **未加载、未安装、视图不存在** | **否** | **无**（VERIFIED） |
| 2 | `pgaudit` | **不可用（不在 available）** | **否** | **无**（VERIFIED） |
| 3 | `pg_stat_activity` | `track_activities=on`，`track_activity_query_size=1024` | **是，完整原文**（验证器 133 字符 < 1024 B） | **高（必然）** |
| 4 | 失败路径日志 | `log_min_error_statement=error` | **失败时是** | **高（条件性）** |
| 5 | 成功路径日志 | `log_statement=none` | **否** | **无**（VERIFIED） |
| 6 | Docker 日志留存（`local` 驱动） | 宿主机持久化 | 仅在 #4 触发时承载 | **中（放大型）** |
| 7 | WAL / 归档 | 正常写入 | **是**（`pg_authid` 页变更） | **不可消除** |
| 8 | 服务端内存 / 客户端内存 / TLS 明文端点 | 无法从本层核验 | **是**（进程内存在） | **不可消除** |
| 9 | 网络（若走 TCP） | 本次走 unix socket；生产可能走 TCP | **是**（无 TLS 时） | **不可消除** |

**与静态报告的差异**：静态报告判定"六类中仅 2 类可彻底关闭"。实测后修正为：

- **3 类天然关闭**（#1 `pg_stat_statements`、#2 `pgaudit`、#5 成功路径日志）
- **2 类必然暴露**（#3 `pg_stat_activity`、#7/#8 不可消除项）
- **1 类条件暴露**（#4 失败路径日志，可通过 `log_min_error_statement=panic` 抑制，代价是审计空白）
- **1 类放大型**（#6 Docker 留存，仅放大 #4）

**因此本环境的真实首要风险不是统计视图，而是 `pg_stat_activity`。** 这与静态报告的注意力分配**相反**。

---

## §8 UNKNOWN 项及其解除条件

| 编号 | UNKNOWN | 为何未解 | 解除条件 |
|---|---|---|---|
| **U-1** | `gcos_app` 是否**已设置**口令（`rolpassword IS NULL` 与否） | §3 禁止读取 `rolpassword`；本报告**同时回避了** `rolpassword IS NOT NULL` 布尔探测——该探测虽不返回验证器，但仍在读取该列，按最严口径不执行 | 创始人**单独书面授权**"仅做 `rolpassword IS NULL` 布尔判定，禁止返回任何前缀/长度/内容" |
| **U-2** | 生产/目标环境的 `pg_stat_statements` 是否预加载 | 本任务仅授权隔离测试库 | 对生产只读执行本项目二（五条独立证据） |
| **U-3** | 生产环境是否存在 pgaudit | 同上；本镜像内无该扩展 | 对生产只读执行本项目四 |
| **U-4** | Docker `local` 驱动的实际留存上限与轮转策略 | `LogConfig.Config` 为空（`map[]`），即使用驱动默认值；默认值属 Docker 引擎行为，未在本任务核验 | 只读检查 `docker info` 全量日志参数，或由运维书面确认 `max-size` / `max-file` |
| **U-5** | 宿主机是否存在日志采集代理（filebeat / fluentd / 云厂商 agent） | 本层不可见；`docker inspect` 不反映宿主进程 | 运维书面确认；或宿主进程只读清单核验（**需单独授权**） |
| **U-6** | 生产执行账号是否为超级用户 | 本任务仅授权测试库；测试库为 `gcos_test_admin`(superuser) | 对生产只读执行 `pg_roles` / `has_parameter_privilege` |
| **U-7** | `gcos_app` 的既有口令是否与 `APP_PASSWORD` 环境变量一致（即是否真的需要同步） | 需要读取容器环境变量值或 `rolpassword`，二者均在禁止范围 | 创始人单独授权"比对存在性/长度，禁止输出内容" |

---

## §9 风险矩阵

### 9.1 按暴露通道

| 风险 | 可能性 | 影响 | 本环境现状 | 处置建议 |
|---|---|---|---|---|
| 验证器经 `pg_stat_activity` 泄露 | **高（必然）** | 高 | 通道开启 | Phase 1 前置 `SET LOCAL track_activities=off`；接受 `disabled` 痕迹 |
| 验证器经失败日志泄露 | 中（仅失败时） | 高 | 通道开启 | `SET LOCAL log_min_error_statement=panic`；**须批准审计空白** |
| 上述日志被 Docker `local` 驱动持久化 | 高（若上一条触发） | 高 | 通道开启 | 与上一条联动；或变更后立即轮转/清理（**需单独授权**） |
| 验证器经 `pg_stat_statements` 泄露 | **无** | — | **通道不存在** | 无需动作；**但禁止外推到生产** |
| 验证器经 pgaudit 泄露 | **无** | — | **通道不存在** | 无需动作；**生产须复核** |
| 验证器存于 WAL / `pg_authid` | 必然 | 中（需磁盘访问） | 不可消除 | 知悉接受 |
| 验证器存于内存 / 网络 | 必然 | 中 | 不可消除 | 知悉接受；生产启用 TLS |

### 9.2 按执行风险

| 风险 | 说明 | 建议 |
|---|---|---|
| **占位变量假阳性**（最高危） | `SET LOCAL pg_stat_statements.track_utility=off` 静默成功；`SHOW`/`current_setting()` 均返回 `off`；仅 `pg_settings` 能揭穿 | G4 断言**必须**用 `pg_settings` 判存在；**明令禁止**用 `current_setting()` 作判据 |
| Phase 0 演练无意义 | 本环境无 `pg_stat_statements`，演练该抑制等于测试空操作 | **修订 Phase 0**：删除该断言，或改为"断言参数不存在 → 记录为通道缺失而非抑制成功" |
| 权限不构成边界 | 执行账号为 superuser，四条参数 `can_set=t`、`can_alter_system=t` | 不得依赖"权限拒绝"作为防误操作机制；须依赖断言与流程 |
| 数据库 Owner 为 `gcos_test_app` | `datdba = gcos_test_app` | 授权评审中显式记录该权限面 |

---

## §10 对 Phase 0 / Phase 1 的影响

### 10.1 Phase 0 必须修订（阻断项）

原 Phase 0 设计包含"零验证器演练，验证五条 `SET LOCAL` 是否生效"。本环境实测后：

| 原断言 | 本环境结果 | 必须的处理 |
|---|---|---|
| G4-a：`pg_stat_statements.track_utility = off` | **参数不存在** | **不得**断言"已关闭"；应断言"参数不存在 → 通道天然关闭"，并**显式记录为 NOT APPLICABLE** |
| G4-b：`track_activities = off` | 可生效 | 保留 |
| G4-c：`log_statement = 'none'` | 已是 `none` | 保留（幂等，断言仍有效） |
| G4-d：`log_min_error_statement = 'panic'` | 可生效 | 保留（**须先批准审计空白**） |
| G4-e：`log_min_duration_statement = -1` | 已是 `-1` | 保留（幂等） |

**若不修订，Phase 0 只有两种结局：在 G4-a 处 BLOCK，或（若断言写错为 `current_setting()`）假通过。**

### 10.2 Phase 1 的实际防护面收缩

| 项目 | 原方案预期 | 本环境实际 |
|---|---|---|
| 有效抑制条数 | 5 | **2**（`track_activities`、`log_min_error_statement`） |
| 无效空操作 | 0 | **1**（`track_utility`） |
| 幂等冗余 | 0 | **2**（`log_statement`、`log_min_duration_statement`） |
| 需要创始人接受的代价 | 审计空白 + `disabled` 痕迹 | **不变**，且因有效条数减少而**边际代价上升**（为 2 条收益付 2 份代价） |

**结论：本环境下的"部分缓解"比静态报告的估计更薄。** 这进一步支持 `GUC Mitigation` 报告的 `PARTIAL` 判定，并建议创始人重新权衡"为 2 条有效抑制承担审计空白"是否值得。

### 10.3 建议的最小动作序列（**仅为建议，不构成授权**）

1. 先解决 **U-1**（`gcos_app` 是否已有口令）——若已有且与期望一致，则**整个同步动作可取消**，全部风险归零。
2. 若必须写入，优先只做 **`track_activities=off`**（唯一"必然暴露"且可抑制的通道），把 `log_min_error_statement` 的取舍留给创始人单独裁决。
3. 任何情况下**不得**把 `SET LOCAL pg_stat_statements.track_utility=off` 当作已生效的防护。

---

## §11 只读边界证明

| 证明项 | 证据 |
|---|---|
| 事务只读 | `===T0_TRANSACTION===` → `transaction_read_only = on`；`SHOW` 在执行 `BEGIN READ ONLY` 后取得 |
| 语句类型 | 主脚本仅含 `SHOW` / `SELECT`；无 `INSERT`/`UPDATE`/`DELETE`/`CREATE`/`ALTER`/`DROP`/`GRANT`/`REVOKE`/`SET`/`SET LOCAL`/`RESET`/`TRUNCATE` |
| 无 `SET` | 脚本内无 `SET` 语句；`\pset` 为 psql 客户端输出格式指令，不改变服务端状态；`current_setting()` / `has_parameter_privilege(...,'SET')` 中 `'SET'` 为**函数参数字符串**，非 SQL 命令 |
| 无权限变更 | 无 `GRANT`/`REVOKE`/`SET ROLE`/`ALTER ROLE` |
| 无验证器读取 | 未查询 `pg_authid`、`pg_shadow`；`pg_roles` 查询仅取布尔属性列与 `rolconnlimit`，**未取 `rolpassword`** |
| 失败探测无写入 | `SELECT count(*) FROM pg_stat_statements` 在 `BEGIN READ ONLY` 内因 `relation does not exist` 中止；解析期失败，无任何页修改 |
| 未改容器 | 未 `restart`/`stop`/`start`/`rm`/`commit`/`cp`；`RestartCount=0`，`StartedAt` 未变（`2026-11-29T08:07:09.531449176Z`） |
| 未安装依赖 | 宿主机未执行任何包管理器；使用容器内既有 `psql` |
| 未改配置/源码/冻结文件 | 仅**新建**本任务证据文件；未编辑任何既有文件 |

---

## §12 证据文件与 SHA-256

| 类型 | 文件 |
|---|---|
| 本报告 | `GCOS_MVP05_S2_PHASE_MINUS1_READONLY_VERIFICATION_REPORT.md` |
| 只读 SQL 脚本 | `GCOS_MVP05_S2_PHASE_MINUS1_READONLY_VERIFICATION.sql` |
| 主查询 stdout | `GCOS_MVP05_S2_PHASE_MINUS1_READONLY_VERIFICATION.stdout.txt` |
| 主查询 stderr | `GCOS_MVP05_S2_PHASE_MINUS1_READONLY_VERIFICATION.stderr.txt`（0 字节） |
| `pg_stat_statements` 存在性探测 | `GCOS_MVP05_S2_PHASE_MINUS1_PROBE_PGSS.txt` |
| 容器身份证据 | `GCOS_MVP05_S2_PHASE_MINUS1_CONTAINER_IDENTITY.txt` |
| 秘密扫描脚本 / 结果 | `S2_PHASE_MINUS1_SECRET_SCAN.py` / `S2_PHASE_MINUS1_SECRET_SCAN_RESULT.txt` |
| SHA-256 清单 | `GCOS_MVP05_S2_PHASE_MINUS1_READONLY_VERIFICATION_SHA256.csv` |

### 12.1 证据哈希

| 类型 | 文件 | SHA-256 | 字节 |
|---|---|---|---|
| 只读 SQL | `..._READONLY_VERIFICATION.sql` | `85badc5af27e630d864be5356fa722c3816fa7843085d4cc8b4628e3b92f8ad2` | 5,145 |
| 主查询 stdout | `..._READONLY_VERIFICATION.stdout.txt` | `9f7ec83426944b95dce3c47a6f2a98ed3ba38e1f465e1565b112dfe156a227bf` | 3,295 |
| 主查询 stderr | `..._READONLY_VERIFICATION.stderr.txt` | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` | 0 |
| PGSS 探测 | `..._PROBE_PGSS.txt` | `7374028519c756d087a415c12659fcbe552fd021c4da8b1d326f0abfb47dc8f6` | 179 |
| 容器身份 | `..._CONTAINER_IDENTITY.txt` | `97354306ca95017fff11daf24025c807e0268be3df4e83f03874b8c5031574df` | 994 |
| 扫描脚本 | `S2_PHASE_MINUS1_SECRET_SCAN.py` | `df70b52ccbdb72ee7bc7742cd95402c0a183ac70e5563326721e9b2c30089f49` | 6,310 |
| 扫描结果 | `S2_PHASE_MINUS1_SECRET_SCAN_RESULT.txt` | `25dca1ba31aec12a78ff5a577b7b3dd7f870107bcc8b7c8d8df52e0a0818ed50` | 1,988 |

> 本报告自身的 SHA-256 见清单文件（不在此表内，避免自引用）。
>
> `stderr` 为空文件（0 字节），其 SHA-256 即空输入标准值 `e3b0c442…b855`。

### 12.2 秘密扫描

| 项目 | 结果 |
|---|---|
| 扫描范围 | 6 个证据文件（报告 / SQL / stdout / stderr / 探测 / 容器身份） |
| 规则数 | 7（SCRAM 验证器、md5 哈希、URL 凭证、KV 口令、SQL 口令字面量、环境变量赋值、conninfo 口令） |
| 自测 | **18/18 PASS**（含 `rolpassword` 只读前缀比较、`SET LOCAL ... = 'none'`、GUC 行、socket 地址等良性样例不误报） |
| 命中 | **`TOTAL_HITS=0`** |
| 状态 | **`STATUS=PASS`** |

扫描器**不放宽阈值**换取通过；两处首轮自测失败均为**期望值写错**（规则顺序、`POSTGRES_PASSWORD` 中 `_password` 无词边界），已修正期望而非削弱规则。自测样例原文**不落盘**，避免把口令形态字符串写入证据文件。

### 12.3 无回退核验

| 项目 | 结果 |
|---|---|
| 既有 25 份 `*_SHA256.csv` 复验 | **全部 `BAD=0`**（可解析项全 PASS；不可解析项为基准目录差异导致的 SKIP，非哈希失配） |
| `S2A` 清单 | 7/7 PASS |
| `S2B` 清单 | 8/8 PASS |
| `LIBPQ_BINDING` 清单 | 6/6 PASS |
| `GUC_MITIGATION` 清单 | 4/4 PASS |
| `PREPARATION_001` 清单 | 19 OK / 0 BAD |
| `AUTHORIZATION_REVIEW_002` / `_003` | 各 1 OK / 0 BAD |
| 冻结基线 `apps/api/package.json` | `62ea5570064a2c70fefffa09b83fdffc40db65ad67b63b96850a29296a075b1e`（**未变**） |
| 冻结基线根 `package.json` | `28e4b09bea2b7e5a84637e0c61c85fc9b4053f7df8e1076eb95d0f2b683651ad` |
| 冻结基线 `pnpm-lock.yaml` | `e0e6ce97c3336be7abf58909c02f5e0a4356a6033d0390e29c6f73beb100b912`（200,119 B，**未变**） |

**本轮仅新增 9 个文件，未编辑、未移动、未删除任何既有文件。**

---

## §13 停止声明

**最终状态：`PASS — PHASE -1 READ-ONLY VERIFICATION COMPLETE (3 PREMISE CORRECTIONS; PHASE 0 SCOPE MUST BE REVISED)`**

本任务已完成八项必核验，全部取得确定结论，未发生任何写入。**任务结束，立即停止，等待创始人审阅。**

**本任务完成不代表 Phase 0 或 Phase 1 获得授权。** 以下事项均需**单独**书面授权：

- Phase 0 无秘密演练（且须先按 §10.1 修订范围）
- Phase 1 实际凭证写入
- 任何 `SET` / `SET LOCAL` / `RESET`
- `ALTER ROLE gcos_app WITH PASSWORD ...`
- U-1 的 `rolpassword IS NULL` 布尔判定
- U-4 / U-5 的宿主日志链路核验
- 任何生产环境连接
- Migration、CART-T1、T1–T12
