# GCOS MVP-05 S2 — GCOS_APP Credential Sync Preparation 001 报告

- 任务编号：`GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-SYNC-PREPARATION-001`
- 前置任务：`GCOS-MVP05-S2-APP-DB-CREDENTIAL-CHAIN-DIAGNOSTIC-001`（最终状态 `PARTIAL — ROOT CAUSE NOT FULLY DETERMINED`）
- 任务类型：**静态准备 / 实施任务书设计**（可审查、可授权、可安全执行的实施任务书草案）
- 目标：为隔离 PostgreSQL 16.6 数据库中的 `gcos_app` 凭证同步，准备一份**待创始人书面批准后**方可执行的最小、可审计、fail-closed 实施任务书
- 报告时间：2026-11-29 20:09:40 +0800
- 工作区：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`
- 本轮最终状态：**PASS — PREPARATION COMPLETE**
- **实施状态：PENDING — 等待创始人书面批准。本轮不构成任何实施动作授权。**

> 本轮为**纯静态设计**。未连接 PostgreSQL / Docker、未执行任何 SQL / `ALTER ROLE` / Migration、未读取或修改任何角色口令 / 验证器、未修改任何源码 / 环境文件 / 配置、未执行 CART-T1 或 T1–T12、未连接生产或云端数据库、未覆盖任何历史报告或冻结文件。所有口令值一律 `<REDACTED>`，报告中不含任何明文口令、验证器或哈希。

---

## 0. 合规声明与授权边界判定

### 0.1 授权状态判定

任务书未标注 `PENDING` / "等待批准"，`允许工作`全部为静态审查与设计，`严格禁止`全部针对数据库写操作；末尾"完成后停止，等待创始人审批"指的是**后续实施任务书**的审批。因此本轮是可执行的准备/设计任务（与历史 26A / 26I 纯设计任务同构）。

**关键边界**：本轮仅产出设计方案与实施任务书草案（§11）。**实施任务书草案本身标注 PENDING，不构成执行授权**。创始人须按 §10 的 A-01..A-13 清单逐项书面批准后，方可由独立任务执行。

### 0.2 逐条合规核对

| 任务书禁止项 | 本轮状态 |
|---|---|
| 连接 PostgreSQL / Docker | 未执行 |
| 执行 SQL / `ALTER ROLE` / Migration | 未执行 |
| 修改角色、密码、环境文件或源码 | 未执行 |
| 执行 CART-T1 或 T1–T12 | 未执行 |
| 读取或导出数据库密码验证器（`pg_authid` 等） | 未执行 |
| 连接生产或云端数据库 | 未执行 |
| 覆盖历史报告或冻结文件 | 未执行（仅新增报告 / 证据目录 / SHA 清单） |
| 输出、复制、记录或比较明文密码 | 未执行 |
| 将明文写入 argv / stdout / stderr / 日志 / 报告 / 备份总包 | 未执行 |

**证据卫生说明**：历史归档 `0001_auth_tenant.sql`、`26A` 中既有的开发默认口令字面量属于既有文件，本轮**不修改、不覆盖、不引用其值**；本轮新建的全部交付物（报告 / 证据 / 清单）一律以 `<REDACTED>` 表述，全目录结构化秘密扫描结果为 `LEAKING_FILES=0 / REAL_SUSPECTED_SECRET_HITS=0 / STATUS=PASS`。

如实补充：本轮**只读**核验 `0001_auth_tenant.sql` 角色定义时，命令标准输出曾回显该既有归档字面量（工具输出，非本轮主动打印或复制）。该回显只存在于会话流水，未被写入任何新建交付物；由于会话流水是备份源之一，此事项在 §4 风险登记中作为 `R-10` 明确列为残余风险并列入创始人授权确认项（A-09）。对历史归档做脱敏属修改冻结 / 历史文件，须创始人另行单独授权，本轮未执行。该事项为**既有归档卫生问题**，不属于本轮实施任务书的设计缺陷。

### 0.3 静态基线复核

前置诊断报告 `#342` 基线的 12 份检查文件（6 源码 + 6 `.gcos_pg16_env` 文件）在本轮重算 SHA-256 后 **12/12 全部一致（`ALL_UNCHANGED=True`）**；前置诊断报告本体 SHA-256 亦与其清单一致。证明本轮未修改任何被检查对象。详见 `BASELINE_SHA_VERIFICATION.txt`。

另静态核实备份系统 `GCOS_BACKUP_SYSTEM/config.json`：27 个 source 中**不含** `.gcos_pg16_env`（`ENV_DIR_IN_BACKUP_SOURCES=False`），因此 `db.env` 不会进入 GCOS 备份总包；但 `conversation_current`（本会话逐字 jsonl）在备份源内，故本轮所有输出必须严格脱敏，且收尾备份前必须执行全目录秘密扫描。

---

## 1. 交付物与证据目录

- 正式报告：`docs/recovery/post-zip-history/GCOS_MVP05_S2_GCOS_APP_CREDENTIAL_SYNC_PREPARATION_001_REPORT.md`（本文件）
- SHA-256 清单：`docs/recovery/post-zip-history/GCOS_MVP05_S2_GCOS_APP_CREDENTIAL_SYNC_PREPARATION_001_SHA256.csv`
- 证据目录：`docs/recovery/post-zip-history/GCOS_MVP05_S2_GCOS_APP_CREDENTIAL_SYNC_PREPARATION_001_EVIDENCE/`

| 证据文件 | 内容 |
|---|---|
| `BASELINE_SHA_VERIFICATION.txt` | 12 份检查文件 + 前置诊断报告 SHA 复核；env 非秘密元数据；备份源边界 |
| `ROLE_RESPONSIBILITY_MATRIX.txt` | 三角色职责矩阵、创建来源、属性、ACL/RLS 边界、历史命名漂移 |
| `CREDENTIAL_SOURCE_SYNC_MAP.txt` | 凭证来源（SRC-1..SRC-4）、当前断点、目标同步链、不变量 I-1..I-4 |
| `SECRET_TRANSFER_DESIGN.txt` | 秘密传递方案 S1/S2、否决方案、15 项风险登记、扫描判据 |
| `SQL_SCOPE_SPEC.txt` | 精确 SQL 操作范围、唯一写语句、事务边界、禁止语句清单 |
| `BACKUP_RECOVERY_BOUNDARY.txt` | 执行前备份覆盖范围、恢复机制 M1..M4、前置/后置门禁 |
| `ROLE_INVARIANCE_SPEC.txt` | 角色属性不变性断言、fail-closed 语义、安全边界不变性 |
| `AUTH_GATE_SPEC.txt` | 独立认证门禁设计、PASS/FAIL 矩阵、门禁与 CART-T1 的授权隔离 |
| `STOP_CONDITIONS_AND_AUTHORIZATION.txt` | 停止条件 S-01..S-24、禁止事项、创始人授权清单 A-01..A-13 |
| `STATIC_ACCEPTANCE.txt` | 10/10 章节、13/13 合规、15/15 设计自检 |
| `SANITIZE_AND_SCAN.py` | 结构化秘密扫描脚本（脚本内不含任何明文） |
| `SECRET_LEAK_CHECK.txt` | 全目录扫描结果 |

---

## 2. 角色职责矩阵

依据：`23号环境准备报告:79,82-83,111,144`、`26A §C 矩阵:85-92`、`0001_auth_tenant.sql:13-14`、`01-create-test-role-db.sh:5-6`、`0015_security_definer_owner_hardening.sql:63-64`、`test-db.config.ts:32`、`postgres_security_acceptance.sql`（G12-003 `gcos_test_admin` SUPERUSER 断言）。

| 角色 | 创建来源 | 关键属性 | 凭证来源 | 职责 | 本同步任务中的定位 |
|---|---|---|---|---|---|
| `gcos_test_admin` | 23 号一次性环境（`POSTGRES_USER`，`--env-file`） | LOGIN / **SUPERUSER**（仅隔离库） | `db.env:POSTGRES_PASSWORD` | 执行 0001–0015 Migration；G12-003 只读验收；515 行 Catalog 快照；Fixture Seed / 精确清理（`adminPool`）；**执行**本次 `ALTER ROLE` | **执行者**；其自身口令不变；不作为应用连接身份 |
| `gcos_test_app` | `01-create-test-role-db.sh:5` | LOGIN / NOSUPERUSER / NOBYPASSRLS / NOCREATEDB / NOCREATEROLE（实查 `t\|f\|f\|f\|f`） | `db.env:APP_PASSWORD`（**仅初始化时绑定**） | `gcos_mvp05_s2_test` 的 Owner；一次性建库 / 冒烟账户；0015 的存在性前置条件 | **不是目标**；不得修改、不得删除、不得授予、不得重设口令、不得读取其验证器；26A R1 已决定其**不再作为应用连接账户** |
| `gcos_app` | `0001_auth_tenant.sql:13-14` DO guard | LOGIN / NOSUPERUSER / NOBYPASSRLS / NOCREATEDB / NOCREATEROLE | 0001 硬编码开发口令 `<REDACTED>`，**仅首次创建时设置，已存在则不轮换** | 正式运行时应用账户；集成测试 `appPool` 身份；0001–0015 全部冻结 GRANT 的唯一目标；RLS 租户边界；DEFINER 门面 EXECUTE 授权对象 | **唯一目标**：仅其口令验证器可被同步，其余全部属性必须不变 |

**范围外角色（严禁触碰）**：`gcos_platform_definer_rls`、`gcos_platform_definer`、`gcos_ops_definer`、`gcos_public_index_definer`、`gcos_s1_owner`（G12-003 权威 Owner 名单）、`postgres`、PUBLIC、任何生产/云端角色。

**历史命名漂移（结构性根因）**：23 号报告 §D 曾把"应用测试账户"标为 `gcos_test_app`；26A R1（后续权威决策）改为直接使用 `gcos_app`，且明确**不执行** `GRANT gcos_app TO gcos_test_app`。但 `db.env`、初始化脚本与 0001 从未随该决策更新，形成"初始化绑定到 `gcos_test_app`、应用连接固定用 `gcos_app`"的身份错位。实施任务书必须写入此事实，避免重演。

---

## 3. 凭证来源及同步关系

### 3.1 四个凭证来源（仅键名与元数据，值 `<REDACTED>`）

| ID | 来源 | 绑定到 | 状态 | 本任务定位 |
|---|---|---|---|---|
| SRC-1 | `db.env:POSTGRES_PASSWORD`（LEN=43，无 CR） | 容器 `POSTGRES_USER=gcos_test_admin` → `TEST_DATABASE_URL` userinfo → `adminPool` | 正常（003 中 Fixture Seed / 清理 / G12 / Catalog 全部成功） | **范围外**，不改、不读明文、不重新注入 |
| SRC-2 | `db.env:APP_PASSWORD`（LEN=43，无 CR） | 初始化脚本绑定至 **`gcos_test_app`** | 绑定到了相对应用链**错误的角色** | **唯一权威源**：DB 侧 `ALTER ROLE` 与应用侧 `APP_DB_PASSWORD` 必须同源派生 |
| SRC-3 | `0001` 硬编码开发口令 `<REDACTED>` | `gcos_app`（DO guard 首次创建时） | 静态，从未轮换（26A:106） | 由 SRC-2 经唯一 `ALTER ROLE` 取代；本任务不读取、不打印、不比较 |
| SRC-4 | `TEST_DB_ENV_FILE` 临时 env 的 `APP_DB_PASSWORD` | `loadTestDbConfig()` → `appUrl.password` → `appPool` | 诊断 §5 第 7 项：其具体来源 **UNKNOWN**（临时文件已清理） | 未来运行**必须从 SRC-2 派生**，不得手工抄写、不得进入命令行、不得落盘到备份源内 |

### 3.2 当前断链与目标同步链

```
当前（断裂）：
  db.env:APP_PASSWORD ──> [INIT]  gcos_test_app verifier   （有效但应用不用）
  db.env:APP_PASSWORD ──> [TEMP]  APP_DB_PASSWORD ─> appPool ─> gcos_app  ✗ 28P01
  0001 开发口令        ──> [MIGR]  gcos_app verifier        （从未轮换）

目标（设计，本轮未执行）：
                    ┌──────────────────────────────┐
                    │ SRC-2 db.env:APP_PASSWORD     │  ← 唯一权威源
                    └────────┬─────────────┬───────┘
                  非 argv 通道│             │非 argv 通道
                             v             v
        [gcos_test_admin 执行]            [TEST_DB_ENV_FILE]
        ALTER ROLE gcos_app              APP_DB_PASSWORD = 同一 SRC-2 值
          WITH PASSWORD :'app_password';  （003 loader 支持 APP_PASSWORD 别名）
                    │                             │
                    v                             v
        gcos_app verifier == SRC-2        loadTestDbConfig():
                    │                       username = gcos_app（固定）
                    │                       password = APP_DB_PASSWORD
                    └──────────────┬──────────────┘
                                   v
                    pool.connect() as gcos_app  ⇒ 28P01 消除
```

**不变量**：
- **I-1** 单一真值源：仅 SRC-2，不新造第二个口令。
- **I-2** DB 侧验证器与应用侧 `APP_DB_PASSWORD` 由**同一个值**派生。
- **I-3** 一致性**绝不**通过打印/比较明文来"证明"；由「同源派生」+「独立认证门禁」证明。
- **I-4** 明文不出现在 argv、stdout、stderr、日志、报告、证据或备份总包。

### 3.3 同步关系矩阵

| 关系 | 同步前 | 同步后（设计） |
|---|---|---|
| SRC-2 ↔ `gcos_test_app` 验证器 | 相等（初始化） | **保持不变**（不触碰） |
| SRC-2 ↔ `gcos_app` 验证器 | 未证明 | 由唯一 `ALTER ROLE` 设定 |
| SRC-2 ↔ `APP_DB_PASSWORD` | UNKNOWN（003） | 由 SRC-2 派生 |
| `APP_DB_PASSWORD` ↔ `gcos_app` 验证器 | 未证明 | 仅由认证门禁证明 |
| 0001 开发口令 ↔ `gcos_app` | 仅首次创建时 | 被取代（废弃） |
| SRC-1 ↔ `gcos_test_admin` 验证器 | 正常 | 保持不变 |

> 这是一次**凭证同步**而非「口令重置」：`gcos_app` 角色已存在，属性与 ACL/RLS 均正确，无需 `CREATE/DROP ROLE`、`GRANT/REVOKE` 或任何 Migration；仅把口令验证器对齐到既有权威源。26A §D 正是历史上已设计好、但从未执行的缺失环节。

---

## 4. 安全秘密传递方案及其风险分析

### 4.1 发现的历史设计缺陷（必须在实施前修正）

26A §D（第 109 行）给出的写法为：

```
psql -v ON_ERROR_STOP=1 -v app_password="$APP_PASSWORD" ...
ALTER ROLE gcos_app WITH PASSWORD :'app_password';
```

| 编号 | 缺陷 | 影响 |
|---|---|---|
| **D-1** | `-v app_password="$APP_PASSWORD"` 把明文展开进 **psql argv** | 直接违反任务书"不暴露于命令行参数"；进程列表 / 审计 / xtrace / exec inspect 均可见 |
| **D-2** | 未处理 PostgreSQL 服务端语句日志 | `log_statement=ddl\|all` 会把含明文口令的 DDL 原样写入服务端日志 |
| **D-3** | 未处理 `pg_stat_activity.query` / `pg_stat_statements` | 查询文本可能捕获明文 |
| **D-4** | 未处理 `~/.psql_history` | 交互输入可能落盘 |

本准备任务以方案 S1 修正 D-1..D-4，并提供更高保证的备选 S2；四项均已"设计关闭"，不属于遗留设计问题。

### 4.2 推荐方案 S1：继承式环境变量 + psql `\getenv` + 引用变量

| 步骤 | 做法 | 禁止 |
|---|---|---|
| 1 读取 | 受控 reader 仅读 `db.env` 的 `APP_PASSWORD` 行；CRLF/LF 规范化、**不 trim 内部字符**（沿用 003 loader 规则）；值只存于当前进程 shell 变量 | `set -x`、xtrace、`source db.env`（002 CRLF 缺陷）、`echo`、`tee`、`script`、heredoc 落盘、历史展开 |
| 2 注入容器 | `docker exec -e GCOS_SYNC_APP_PASSWORD <container> ...`（`-e NAME` **不带 `=value`**，值从调用进程环境继承，不进入 docker CLI argv） | `docker exec -e NAME=value`、新建 `--env-file`、重建容器、`docker inspect` 输出采集 |
| 3 psql 内绑定 | `\getenv app_password GCOS_SYNC_APP_PASSWORD`；SQL 中**仅**以 `:'app_password'` 引用（psql 自动加引号，同时消除特殊字符/注入）；启动参数 `-X -q -v ON_ERROR_STOP=1`，`PSQL_HISTORY=/dev/null` | `\set app_password '<字面量>'`、`-v app_password=<值>`、`\echo :app_password`、`\set ECHO all`、`-a/-e/-E` |
| 4 抑制服务端捕获 | 先只读 `SHOW log_statement; SHOW log_min_duration_statement; SHOW password_encryption;`；随后**仅会话级** `SET log_statement='none'; SET log_min_duration_statement=-1;`（若扩展存在且允许，条件性 `SET pg_stat_statements.track='none';`） | `ALTER SYSTEM`、改配置文件、重启容器；事后采集/打印服务端日志（可能读到明文） |
| 5 执行 | 单事务内执行唯一写语句（见 §5） | 事务外裸执行、自动重试 |
| 6 输出卫生 | 仅持久化：命令名（参数脱敏）、退出码、布尔检查、行数、SQLSTATE 类别；原始 stdout/stderr 须先经结构化脱敏器 | 直接落盘原始 stdout/stderr |
| 7 清理 | `unset` 变量、结束 exec 会话；**不创建任何秘密文件** | 任何明文临时文件 |

**管理凭证（SRC-1）**沿用容器既有环境 / 既有管理连接，不重新提供，避免引入第二条秘密传递路径。

### 4.3 备选方案 S2（更高保证，需创始人显式选择）

`psql` 元命令 `\password gcos_app` 通过 libpq `PQencryptPasswordConn` 在**客户端**生成已加密验证器再发送，故可能进入服务端日志 / `pg_stat_statements` 的 SQL 文本中**不含明文**；两次输入经 stdin 管道提供（不进 argv、不落盘、不回显）。该方案是**生成**新验证器而非**读取/导出**既有验证器，不违反任务书禁止项；但改变了 SQL 形态、需验证 psql 非交互 stdin 行为，必须由创始人显式选择并单独授权。

### 4.4 明确否决的方案

| 方案 | 否决理由 |
|---|---|
| `-v app_password="$APP_PASSWORD"`（26A 原文） | D-1，明文进 argv |
| `source db.env` / 命令行里 `export NAME="value"` | argv + 002 的 CRLF 缺陷 |
| 写含明文的 SQL 文件再 `psql -f` | 明文落盘 |
| `echo/printf` 值进 heredoc 并被日志捕获 | 明文进日志 / 备份 |
| `pg_dumpall --globals-only / --roles-only` 作前置备份 | **导出角色验证器**，任务书明令禁止 |

### 4.5 风险登记（15 项，摘要）

| ID | 风险 | 处置 |
|---|---|---|
| R-01 / R-02 | argv、xtrace、history 泄露 | S1 `-e NAME` + `\getenv`；`set +x`、无历史 shell → 消除 |
| R-03 | CRLF 尾随 `\r`（002 缺陷） | 受控 reader 规范化、不 trim → 消除 |
| R-04 / R-05 / R-06 | psql 回显、历史文件、stdout/stderr 落证据 | `-X -q`、`PSQL_HISTORY=/dev/null`、输出卫生 + 脱敏器 + 扫描 → 消除 |
| **R-07** | 服务端日志记录含明文 DDL | 会话级 `SET log_statement='none'` + 前置 SHOW 证据。**残余**：无法静态排除超级用户级审计触发器或外部捕获；需创始人接受，或改用 S2 |
| **R-08** | `pg_stat_activity` / `pg_stat_statements` 捕获 | 会话级 `track='none'` + 前置检查；残余同 R-07 |
| **R-09** | 短生命周期 exec 环境变量可见 | `-e NAME` 不改容器 `Config.Env`；用完即 unset；声明为残余 |
| **R-10** | 历史归档既有开发口令字面量 / 会话 jsonl 进入备份总包 | 本轮全部输出脱敏，不引用其值；既有归档不修改不覆盖；声明为残余并列入 A-09 |
| R-11 | 备份包含 `db.env` | **已静态核实为否**（`ENV_DIR_IN_BACKUP_SOURCES=False`） |
| R-12 / R-13 | 特殊字符注入 / 目标角色写错 | `:'app_password'` 自动加引号；精确名单 + 前后 `pg_roles` 快照 → 消除 |
| R-14 / R-15 | 秘密文件落盘 / 口令进入 dump | S1 不创建秘密文件；`pg_dump -Fc` 仅库级，角色为集群级不含口令；`pg_dumpall` 禁止 |

**需创始人明确接受或缓解的残余风险**：`R-07`、`R-08`、`R-09`、`R-10`。接受记录或选择 S2 必须写入实施授权（A-09）。

**扫描判据**：收尾备份前对报告 + 全部证据 + SHA 清单执行全目录结构化扫描，要求 `FILES_SCANNED=N`、`LEAKING_FILES=0`、`REAL_SUSPECTED_SECRET_HITS=0`、`STATUS=PASS`；任何真实命中即 `BLOCKED`，停止且不把该文件提升进备份。

---

## 5. 精确 SQL 操作范围

**原则**：全任务仅 **1 条集群级写语句**，其余全部为只读校验。

```sql
-- P0 会话级安全设置（不 ALTER SYSTEM、不改配置、不重启）
SET log_statement = 'none';
SET log_min_duration_statement = -1;

-- P1 身份与只读前置
SELECT current_user, current_database(), version();
SHOW password_encryption;
SHOW log_statement;
SHOW log_min_duration_statement;
SELECT rolname, rolcanlogin, rolsuper, rolbypassrls, rolcreatedb, rolcreaterole,
       rolreplication, rolinherit, rolconnlimit, rolvaliduntil
  FROM pg_roles WHERE rolname IN ('gcos_app','gcos_test_app','gcos_test_admin');
SELECT datname, pg_get_userbyid(datdba) FROM pg_database
 WHERE datname = 'gcos_mvp05_s2_test';

-- P2 显式事务：ALTER ROLE 在 PostgreSQL 中是事务性的
BEGIN;
  -- P2a 精确角色名 + NOSUPERUSER 前置守卫（失败即 ROLLBACK）
  -- P2b 唯一写语句：
  ALTER ROLE gcos_app WITH PASSWORD :'app_password';
  -- P2c 事务内属性不变性断言（见 §7），任一不符 => RAISE EXCEPTION => 隐式 ROLLBACK
COMMIT;

-- P3 COMMIT 后只读复核：pg_roles 快照对比 / G12-003 完整只读验收 /
--    515 行 Catalog 快照 diff=0 / Fixture 残留与 public_store_index = 0
```

**明确禁止**：`CREATE/DROP ROLE`、`ALTER ROLE ... RENAME`、除 `PASSWORD` 外任何 `ALTER ROLE` 属性（SUPERUSER / BYPASSRLS / LOGIN / CREATEDB / CONNECTION LIMIT / VALID UNTIL 等）、对 `gcos_test_app` / `gcos_test_admin` / 5 个 Owner 角色的任何修改、任何 `GRANT` / `REVOKE`（含 26A R1 禁止的 `GRANT gcos_app TO gcos_test_app`）、`PASSWORD NULL`、任何 `pg_authid` / `pg_shadow` / `rolpassword` 查询、任何业务表 DML/DDL、任何 Migration 或账本变更、`ALTER SYSTEM` / `pg_hba.conf` / 配置文件修改、容器重启或重建、`pg_dumpall --globals-only`、对非 `gcos_mvp05_s2_test` / `postgres` 库的语句、任何生产或云端连接。

**事务即主要恢复机制**：把写语句与守卫、属性断言包进同一 `BEGIN/COMMIT`，任何断言失败即 `ROLLBACK`，原验证器保持不变且全程**无需读取验证器**。这规避了任务书禁止的"读取/比较明文或验证器来恢复"。

**幂等性**：以同一 SRC-2 值重放写语句在认证意义上幂等（SCRAM salt 可能不同但认证同一凭证），因此「重放」是合法恢复动作；但重放必须是**新授权的新任务**，绝不是自动重试。

---

## 6. 执行前备份及恢复边界

### 6.1 前置备份（实施任务执行）

沿用 002 / CART-T1 003 口径：`pg_dump -Fc` → `C:/Users/Administrator/.gcos_pg16_env/pre_gcos_app_sync_<时间戳>.dump`，`pg_restore -l` 验证 TOC 可读性（EXIT 0）。已知两个历史坑：Git Bash 路径转换需 `export MSYS_NO_PATHCONV=1`；`pg_restore -l -` 不接受 stdin、`/dev/stdin` 不可定位，须把 dump 复制回容器文件路径后再执行。

**备份覆盖范围（必须如实声明的不对称）**：

| 覆盖 | 不覆盖 |
|---|---|
| 全部 schema / 表 / 数据 / 序列 / 约束 / 索引 | `pg_authid` / 角色定义 / **口令验证器** |
| 表与列 ACL、RLS policies、触发器、函数、DEFINER owner（以**角色名**形式输出） | ⇒ **该逻辑备份无法回滚 `ALTER ROLE ... PASSWORD`** |

`pg_dumpall --globals-only / --roles-only` 虽可覆盖角色，但会导出验证器，**任务书明令禁止**，故不得作为前置备份手段。此不对称是本设计的一等事实，不是疏漏。

### 6.2 恢复机制（优先级顺序）

| 机制 | 适用时点 | 说明 |
|---|---|---|
| **M1 事务内 ROLLBACK** | COMMIT 之前 | 主要机制。任何守卫/断言失败即回滚，原验证器不变，全程不读验证器 |
| **M2 幂等重放** | COMMIT 之后，须**新授权** | 以同一 SRC-2 值重执行唯一写语句，恢复到已知良好态；**不是**恢复旧开发口令 |
| **M3 逻辑恢复** | 仅业务数据/结构受损时 | `pg_restore`（要求角色已存在，不改变任何口令），须独立授权 |
| **M4 GCOS 非破坏性项目备份** | 本准备任务收尾 | `python gcos_backup.py backup --config config.json --no-prune`；不含验证器、不含 `db.env` |

**不是恢复机制 / 禁止**：恢复旧开发口令（需读取验证器或复现归档明文，既禁止又不可取）、`28P01` 自动重试、删除并重建容器/卷/库、重跑 0001–0015、`pg_dumpall` globals 恢复。

### 6.3 前置门禁 G-B1..G-B8 / 后置门禁 G-A1..G-A6

前置：容器身份（名称 `gcos-mvp05-s2-pg16-test`、ID `7078212b…f6273`、镜像 digest `postgres@sha256:557fea37…f36`、端口 `127.0.0.1:55432`、卷、`running|healthy`、16.6）、库身份（库名 / Owner）、冻结 SHA、G12-003 前置 PASS、515 行 Catalog 前置快照、Fixture 残留与 `public_store_index` 为 0、`pg_dump -Fc` + `pg_restore -l` EXIT 0、dump SHA 记录。任一失败 ⇒ 停止，不执行 `ALTER ROLE`。

后置：`pg_roles` 属性快照一致、G12-003 PASS、Catalog diff 0、残留 0、秘密扫描 PASS、其他角色未变。任一失败 ⇒ 停止（COMMIT 后不自动回滚），保留证据，等待新授权。

**恢复测试边界**：`pg_restore -l` TOC 可读性检查是必须的；**实际 `pg_restore` 落库不在同步任务内**（属破坏性恢复，须单独授权）。本准备任务不执行任何备份或恢复，仅定义它们。

---

## 7. 角色属性不变性检查

**任务书最低要求**：`rolcanlogin=true`、`rolsuper=false`、`rolbypassrls=false`、`rolcreatedb=false`、`rolcreaterole=false`。

**扩展不变字段**：`rolname='gcos_app'`、`rolreplication=false`、`rolinherit`、`rolconnlimit`（预期 -1）、`rolvaliduntil`（预期 NULL）、`oid`（证明未 drop/recreate）。`rolpassword` / 任何验证器 **绝不 SELECT、绝不比较、绝不导出**。

**Fail-Closed 语义**（继承 G12-3 R1-C 的严格判断纪律）：

- 布尔字段使用 `IS TRUE` / `IS FALSE` 而非 `= true` / `= false`，使 NULL 无法静默通过；
- 可空字段使用 `IS NOT DISTINCT FROM` 显式处理 NULL；
- 前置快照必须恰好 1 行；0 行或 >1 行 ⇒ FAIL / 停止；
- 字段缺失、JSON null、非布尔、断言未执行 ⇒ 一律 FAIL，绝不 PASS。

**运行时证明的安全边界不变性**：RLS `ENABLE + FORCE`、全部 policies 及表达式、表/列/函数 ACL、`gcos_app` GRANT 目标、全部触发器（含 `trg_store_public_index`）、5 个 DEFINER 函数 Owner、PUBLIC 撤销、`pg_auth_members` 成员关系 diff 0。`ALTER ROLE ... WITH PASSWORD` 按 PostgreSQL 语义只改验证器、不触碰上述对象，但实施任务必须**在运行时证明**（G12-003 完整只读验收 + 515 行 Catalog diff 0），不得仅凭语义假设。

失败语义：事务内不符 ⇒ ROLLBACK；COMMIT 后不符 ⇒ 停止，不自动修复、不擅自重放。

---

## 8. 独立认证门禁

**目的**：在凭证同步成功 COMMIT 之后、任何 CART-T1 重跑之前，一次性验证 `gcos_app` 能否通过**当前应用凭证链**认证。**不是业务测试**：不执行 CART-T1、不建 Fixture、不跑任何业务 DML、不执行 T1–T12。

**为何必须独立**：003 的失败点精确位于 `withTenant() → pool.connect()`（SQLSTATE `28P01`）；而 G12-003 PASS 只证明**管理连接**有效，对 `gcos_app` 连接毫无说明。若不做独立门禁，直接重跑集成测试会再次以 28P01 触发停止条件。

**设计要点**：门禁**复用与 Harness 完全相同的凭证链**——`loadTestDbEnvFile(TEST_DB_ENV_FILE)`（003 CRLF/LF 安全 loader）→ `loadTestDbConfig()`（fail-closed，无回退）→ `new Pool({ connectionString: config.appConnectionString })`，以确保门禁测试的就是 CART-T1 会用的那个连接串，绝不另造凭证链。随后：单次 `pool.connect()`；强制只读（`PGOPTIONS="-c default_transaction_read_only=on"` 或 `BEGIN READ ONLY`）；仅执行 `SELECT current_user, current_database(), current_setting('transaction_read_only');`；断言 `current_user='gcos_app'`、`read_only='on'`、库名在冻结白名单；`release()` + `end()`。

**输出**：仅 `GATE_RESULT=PASS|FAIL`、退出码、SQLSTATE 类别、脱敏布尔值。**绝不打印连接串、URL userinfo、`APP_DB_PASSWORD` 或任何含口令的驱动原始错误。**

| 条件 | 结果 |
|---|---|
| 连接成功 + `current_user=gcos_app` + 只读 | PASS |
| SQLSTATE `28P01` / `28000` / `42501` / `3D000` / `08xxx` | FAIL — 停止 |
| `current_user` 不符 / 只读未生效 / loader 抛错 / 超时 | FAIL — 停止 |

**Fail-Closed**：任何 FAIL ⇒ 立即停止，不重试、不重新同步口令、不重跑 CART-T1、不回退到硬编码开发口令、不查 `pg_authid`、不打印明文；保留脱敏证据并等待新授权。**门禁 PASS 不是 CART-T1 的授权**；CART-T1 / T1–T12 需创始人另行书面批准（沿用 003 任务书的停止声明）。

---

## 9. 失败停止条件

实施任务必须 fail-closed：任一条件命中即**立即停止**、保留证据、报告 FAIL/BLOCKED，**不自行修复、不重试、不扩大范围**。完整清单 `S-01..S-24` 见 `STOP_CONDITIONS_AND_AUTHORIZATION.txt`，摘要：

- **身份 / 基线类**：容器身份、镜像 digest、端口 / 卷、库名与 Owner、冻结 SHA、`db.env` 元数据异常（缺键 / 空值 / 值内 CR / 长度变化）不符；
- **备份 / 前置类**：`pg_dump -Fc` 或 `pg_restore -l` 非零退出、G12-003 前置非 PASS、Fixture 残留或 `public_store_index` 非 0、515 行 Catalog 前置快照未取得；
- **日志 / 秘密类**：`SHOW` 显示存在不可抑制的语句捕获配置、`\getenv` 变量缺失或空、任何明文或验证器被扫描命中、明文出现在 argv / stdout / stderr / 日志 / 报告 / 备份、临时秘密文件未清理、环境变量未 unset；
- **执行类**：精确角色名守卫失败、`ALTER ROLE` 任何错误或非零退出（`42501` / `25006` / 管理连接 `28P01` 等）、事务内属性断言失败 ⇒ ROLLBACK；
- **后置类**：`pg_roles` 任何不变字段变化、G12-003 后置非 PASS、Catalog diff ≠ 0、其他角色变化、检测到任何额外 `GRANT/REVOKE` / DML / DDL / Migration / 配置变更；
- **门禁 / 越权类**：独立认证门禁 FAIL、任何生产或云端连接、捕获到未授权 SQL、门禁 PASS 但创始人未另行授权 CART-T1（范围守卫）。

**沿用任务书禁止项**：不执行 CART-T1 / T1–T12 / Fixture Seed / 业务 SQL；不修改 `gcos_test_app`、`gcos_test_admin`、Owner 角色；不改变 RLS / ACL / Trigger / Policy / DEFINER Owner；不修改源码、环境文件、Migration、账本；不读取或导出验证器；不打印/复制/记录/比较明文；不覆盖历史报告或冻结文件；COMMIT 后不自动重试。

---

## 10. 所需创始人授权清单

以下 **A-01..A-13 全部必需**，且必须是**独立于本准备任务的新书面批准**：

| 编号 | 需批准事项 |
|---|---|
| A-01 | 批准独立实施任务书（建议编号 `GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-SYNC-001`，尚未创建），确认与本准备任务授权分离 |
| A-02 | 批准**唯一**数据库写语句 `ALTER ROLE gcos_app WITH PASSWORD :'app_password';`，单 `BEGIN/COMMIT` 事务内由 `gcos_test_admin` 执行 |
| A-03 | 批准以 `db.env:APP_PASSWORD` 为**单一权威源**，采用 S1 秘密传递方案（或显式选择 S2） |
| A-04 | 批准会话级日志抑制（`SET log_statement='none'` 等），确认**无**全局配置变更 / `ALTER SYSTEM` / 容器重启 |
| A-05 | 批准前置 `pg_dump -Fc` + `pg_restore -l` 门禁，并确认理解**该 dump 无法回滚口令变更** |
| A-06 | 批准恢复边界：COMMIT 前 ROLLBACK 为主、COMMIT 后幂等重放（须新授权），明确**不提供**"恢复旧开发口令" |
| A-07 | 批准角色属性不变性断言与完整 G12-003 后置验收 + 515 行 Catalog diff 要求 |
| A-08 | 批准独立认证门禁作为独立步骤，并确认其 PASS **不是** CART-T1 授权 |
| A-09 | 明确接受或缓解残余风险 `R-07` / `R-08` / `R-09` / `R-10`，或选择 S2 |
| A-10 | 批准完整停止条件 S-01..S-24（fail-closed，不重试） |
| A-11 | 批准秘密扫描门禁（0 真实命中）与实施后的非破坏性收尾备份（`--no-prune`） |
| A-12 | 确认 CART-T1 / T1–T12 重跑需**进一步**单独书面授权 |
| A-13 | 确认不修改 `gcos_test_app` / `gcos_test_admin` / Owner 角色，不执行 `GRANT gcos_app TO gcos_test_app`（26A R1 决策继续有效） |

---

## 11. 待批准实施任务书草案（PENDING — 尚未授权、不得执行）

> 以下为供创始人审查与批准的**草案**。其状态为 `PENDING / 等待创始人书面批准`。在本报告完成时，该任务**未创建、未批准、未执行任何步骤**。

```
任务编号（建议）：GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-SYNC-001
任务类型：ISOLATED POSTGRES SINGLE-ROLE CREDENTIAL SYNC + INDEPENDENT AUTH GATE
前置条件：
  - 本报告 (PREPARATION-001) 状态 PASS — PREPARATION COMPLETE
  - 创始人书面批准 A-01..A-13 全部条目
  - GCOS-MVP05-S2-APP-DB-CREDENTIAL-CHAIN-DIAGNOSTIC-001 (PARTIAL) 已归档
授权状态：PENDING — 等待创始人书面批准

目标：把隔离库 gcos_app 的口令验证器与 db.env:APP_PASSWORD 对齐，
      并单独验证 gcos_app 可经当前应用凭证链认证；不执行任何业务测试。

执行顺序（严格 fail-closed，任一步失败立即停止）：
  1. 身份与冻结基线核验（G-B1..G-B3）
  2. 执行前逻辑备份 pg_dump -Fc + pg_restore -l + dump SHA（G-B7..G-B8）
  3. G12-003 只读前置验收 + 515 行 Catalog 快照 + 残留检查（G-B4..G-B6）
  4. 会话级日志抑制 + SHOW 证据（A-04）
  5. 单一事务：精确角色守卫 → ALTER ROLE gcos_app WITH PASSWORD :'app_password'
     → 属性不变性断言 → COMMIT（S1 秘密传递；唯一写语句）
  6. 后置只读复核（G-A1..G-A6）：pg_roles / G12-003 / Catalog diff=0 /
     其他角色未变 / 秘密扫描 PASS
  7. 独立认证门禁（单独步骤、只读、不跑业务测试）
  8. 生成实施报告、原始脱敏证据、SHA-256 清单
  9. 非破坏性收尾备份（--no-prune）
 10. 立即停止，等待创始人对 CART-T1 / T1-T12 的下一阶段授权

严格禁止：CART-T1、T1-T12、Fixture Seed、业务 SQL、Migration、GRANT/REVOKE、
         任何角色属性变更、验证器读取/导出、明文输出、生产/云端连接、
         自动重试、旧开发口令恢复、覆盖历史报告或冻结文件。
最终状态三选一：PASS / FAIL / BLOCKED（授权不代表通过，不得提前报告 PASS）。
```

---

## 12. 检查文件 SHA-256 与交付清单

本轮重算的 12 份检查文件 SHA-256 与 `#342` 基线 **12/12 一致**（完整值见 `BASELINE_SHA_VERIFICATION.txt` 及 §7 前置诊断报告）：

| 文件 | SHA-256 |
|---|---|
| `apps/api/src/db/test-db.config.ts` | `49128b3db2674c3a2afcf7e5e26f94603c82c0ab562e3e74d934a29aaac50fcd` |
| `apps/api/src/db/test-db.config.test.ts` | `903e4c9efbc4ef4a38d99b5bada0c4b2e47f5f8b1d662bee26a0deff70498d01` |
| `apps/api/src/cart/cart.postgres.integration.harness.ts` | `6d191d3f30f2813920a33d2d4cdee1b18aded31c63d96c19a83c11d0f714fb71` |
| `apps/api/src/cart/cart.postgres.integration.test.ts` | `242f56d8db21af855fd7205714eb2df19fcb5c07dfe51b4f6424289cb0328877` |
| `apps/api/src/db/database.module.ts` | `06c53d6e5d42f67ea1910caac73e42eba55172baad9ad1fd53db7cbc557d4bbd` |
| `apps/api/src/cart/cart.service.ts` | `2edca953824f981eb64c9bb669e754f307cff6d1dbcc14b040964fce634783f0` |
| `.gcos_pg16_env/01-create-test-role-db.sh` | `152bfd5e8bcbb6cfe8a61a62e7a7cb57efe05e617966cb18098fa90f193403fc` |
| `.gcos_pg16_env/db.env` | `cb0f1c563039fb832af3f36f15d6e54f4e9a202f1c54fde2943dc801ab81dbc5` |
| `.gcos_pg16_env/pre_T1T12_002_20261129_182033.dump` | `86a0f4d0ecb144356484c1d2fc12758d3938c6721387b530e099a2d72ddb09a2` |
| `.gcos_pg16_env/pre_T1T12_20261129_174032.dump` | `35fde6832ed96f3ab3e04ca033070e3530679e9e6ca4569be463c93ca749ec5f` |
| `.gcos_pg16_env/pre_cart_t1_003_20261129_185308.dump` | `4d85e775f83d841d4d63051dd22b2d097ccd51f0bedb972d45485cf0408ffb18` |
| `.gcos_pg16_env/pre_public_store_index_recovery_20261129_182940.dump` | `d6c0f020786c48eab2bc3d6b769497f2c25a41a48768f5bdd9be982dac5608aa` |

前置诊断报告本体：`91d076a29e4a0c0de2dc1b86aeefe6f8eda69d51ec93dcccab73a663516da4d7`。

**本轮交付物的最终 SHA-256 清单**：`docs/recovery/post-zip-history/GCOS_MVP05_S2_GCOS_APP_CREDENTIAL_SYNC_PREPARATION_001_SHA256.csv`（在报告落盘后生成，含 12 检查文件 + 全部证据文件 + 报告本体；清单自身不自引用，避免循环哈希）。

---

## 13. 最终状态与停止声明

### 最终状态

**PASS — PREPARATION COMPLETE**

判定依据：

- 任务书要求的 10 个章节 **10/10 完成**（§2–§12），每一章均有独立证据文件支撑；
- 13 项合规核对 **13/13 PASS**、15 项设计自检 **15/15 PASS**（`STATIC_ACCEPTANCE.txt`）；
- 静态基线 12/12 文件 SHA 一致，前置诊断报告 SHA 一致，未修改任何源码 / 配置 / 环境 / 角色 / 数据库；
- 识别并修正了历史 26A §D 的 argv 明文泄露缺陷 D-1 及未处理的 D-2..D-4，给出 S1 主方案与 S2 备选、15 项风险登记；
- 如实声明了两项关键不对称并给出可行处置：`pg_dump` 无法回滚口令变更（→ 事务 ROLLBACK + 幂等重放），以及逻辑备份不能替代角色级恢复（→ 禁止 `pg_dumpall` globals）；
- 独立认证门禁与 CART-T1 授权严格隔离，实施任务书草案明确标注 `PENDING`；
- 所有残余风险（`R-07`..`R-10`）均已显式登记并列入创始人授权清单 A-09，**无遗留设计问题、无阻断项**，故不是 `PARTIAL` 也不是 `BLOCKED`。

> 本状态仅表示**准备 / 设计完成**，不表示凭证已同步、不表示 `gcos_app` 已可认证、不表示 CART-T1 或 T1–T12 已通过。

### 停止声明

- 本任务到此**立即停止**，等待创始人按 §10 的 A-01..A-13 逐项书面批准 §11 的实施任务书草案。
- 未连接任何数据库 / Docker，未执行任何 SQL、`ALTER ROLE`、Migration 或认证尝试，未读取或导出任何验证器，未修改任何角色口令、环境文件、源码或配置，未执行 CART-T1 / T1–T12，未覆盖历史报告或冻结文件。
- 收尾按 `GCOS-PERMANENT-BACKUP-POLICY-001` 执行**非破坏性**全量备份（`--no-prune`），备份前完成全目录秘密扫描。
- CART-T1 / T1–T12 的重跑须等待创始人**下一阶段**单独授权。

---

*本报告为静态准备 / 设计产物；是待批准实施任务书的载体，不是实施授权，也不代表任何数据库状态已被验证或变更。*
