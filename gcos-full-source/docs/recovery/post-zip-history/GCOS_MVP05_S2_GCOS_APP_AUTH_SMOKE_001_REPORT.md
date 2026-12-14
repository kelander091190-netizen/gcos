# GCOS MVP-05 S2 — `gcos_app` 认证探测报告

- 报告文件：`docs/recovery/post-zip-history/GCOS_MVP05_S2_GCOS_APP_AUTH_SMOKE_001_REPORT.md`
- 任务编号：**`GCOS-MVP05-S2-GCOS-APP-AUTH-SMOKE-001`**
- 任务类型：AUTHORIZED SINGLE-ATTEMPT AUTHENTICATION SMOKE TEST（授权单次认证探测）
- 授权依据：创始人书面批准，授权范围限定为"仅使用既有 `db.env` 中的 `APP_PASSWORD`，对隔离测试数据库 `gcos_mvp05_s2_test` 执行一次 `gcos_app` 认证探测"
- 任务日期：2026-11-29
- 执行时间：**2026-11-29 23:19:33 – 23:21:19 +0800**（认证尝试发生于 **23:20:40 +0800**）
- 目标：容器 `gcos-mvp05-s2-pg16-test` / 数据库 `gcos_mvp05_s2_test` / 身份 `gcos_app`
- 最终状态：**`FAIL — AUTHENTICATION NOT VERIFIED`**

> **本报告只陈述一次认证尝试的客观结果。** 它不证明、也不推断数据库内存储的验证器与 `APP_PASSWORD` 是否一致，不证明 `gcos_app` 是否设有口令，不构成任何修复、改密或同步授权。

---

## §0 结论摘要

1. **唯一一次认证尝试失败**：`SQLSTATE = 28P01`、`SEVERITY = FATAL`、`ERROR_MESSAGE = password authentication failed for user "gcos_app"`。
2. **`CONNECT_CALLS = 1`、`RETRY_COUNT = 0`**。全部执行过程中 `client.connect()` 只被调用一次，无自动重试、无连接池重试、失败后未再次连接。
3. **数据库写入 = 0**。认证在会话建立之前即被拒绝，`BEGIN READ ONLY` 及其后的三条查询**均未执行**，`ROLLBACK` 亦未到达，因此不存在任何事务、任何语句、任何页修改。
4. **源码 / 配置 / Migration 变更 = 0**。未修改 `db.env`、未修改 `test-db.config.ts`、未修改 `package.json` / `pnpm-lock.yaml` / 任何冻结文件、未执行任何 Migration。
5. **口令未泄露到任何可核查载体**：未出现在命令行参数、未写入 `process.env`、未出现在 stdout / stderr / 日志 / 本报告 / 任何证据文件。证据侧扫描 `TOTAL_HITS = 0`。
6. **已排除"读取环节损坏口令"**：既有解析逻辑 `loadTestDbEnvFile()` 的返回值与 `db.env` 中 `APP_PASSWORD=` 之后**原始字节完全一致**（无 CR、无首尾空格、无引号）。
7. **`28P01` 的证明力被严格限定**：它只说明本次认证被拒绝。按任务书要求，**不得**据此单独断言"数据库中存储的验证器与 `APP_PASSWORD` 不一致"。
8. **未执行任何修复动作**：未改密、未 `ALTER ROLE`、未 `GRANT`/`REVOKE`、未 `SET`/`SET LOCAL`/`RESET`、未连库做第二次探测、未进入凭证同步、未执行 CART-T1 / T1–T12。

---

## §1 授权范围与执行边界

### 1.1 允许项对照

| 要求 | 执行情况 |
|---|---|
| 仅使用既有 `db.env` 中的 `APP_PASSWORD` | ✅ 唯一口令来源为 `C:\Users\Administrator\.gcos_pg16_env\db.env` |
| 对 `gcos_mvp05_s2_test` 执行**一次** `gcos_app` 认证探测 | ✅ 一次，失败，未重试 |
| 核对目标容器、数据库、端口和冻结身份 | ✅ 见 §2 |
| 用既有 `test-db.config.ts` 的解析逻辑读取，**不得 shell source** | ✅ 调用其导出的 `loadTestDbEnvFile()`；未使用 `source`/`. ` 等 shell 内建 |
| 用既有 `pg@8.23.1` 创建**单独的** `pg.Client` | ✅ `new Client(...)` 1 个；版本 `8.23.1` |
| 不得创建 admin pool 或执行其他认证探测 | ✅ 未创建任何 Pool；未对任何其他身份发起连接 |
| 用户名/库/主机/端口固定 | ✅ `gcos_app` / `gcos_mvp05_s2_test` / `127.0.0.1` / `55432` |
| 口令只在进程内存中使用 | ✅ 仅存于模块级 `SECRET` 变量与传给 `Client` 的配置对象 |
| 禁止出现在命令行参数 | ✅ 命令行仅有脚本名与 `--execute`，无口令 |
| 禁止环境变量明文赋值 | ✅ 未使用 `APP_PASSWORD=... node ...` 形式；且**未写入 `process.env`** |
| 禁止出现在 stdout/stderr/日志/报告/证据 | ✅ 见 §7 扫描结果 |
| 最多调用一次 `client.connect()` | ✅ `CONNECT_CALLS = 1` |
| 禁止自动重试 / 池重试 / 失败后再连接 | ✅ `RETRY_COUNT = 0`，失败后仅 `client.end()` 收尾 |

### 1.2 严格禁止项对照

| 禁止项 | 执行情况 |
|---|---|
| `ALTER ROLE` / `GRANT` / `REVOKE` | 未执行 |
| `SET` / `SET LOCAL` / `RESET` | 未执行 |
| Migration / DDL / DML | 未执行（认证失败，未建立会话） |
| 读取 `pg_authid` / `pg_shadow` / `rolpassword` | 未执行（**连 `rolpassword IS NULL` 布尔判定也未做**） |
| 修改 `db.env` / 源码 / 配置 / 冻结文件 | 未执行 |
| 执行 CART-T1 / T1–T12 | 未执行 |
| 修改历史报告 | 未执行（仅**新增**本任务文件） |

---

## §2 目标与冻结身份核对

### 2.1 容器（`docker inspect`，只读）

| 项目 | 冻结基线 | 实测 | 结果 |
|---|---|---|---|
| Container 名称 | `gcos-mvp05-s2-pg16-test` | `/gcos-mvp05-s2-pg16-test` | **PASS** |
| Container ID | `7078212b61c2e4aad78d33ab6807ae6e3ce73236500b0b1680f06bec9edf6273` | 同 | **PASS** |
| Image | `postgres:16.6` | `postgres:16.6` | **PASS** |
| Image ID | `sha256:557fea37…` | `sha256:557fea37a744d5f4c8faab304b0a90858b53ab119735a88c131fd19dab802f36` | **PASS** |
| 状态 | Running / healthy | `running` / `healthy` | **PASS** |
| RestartCount | 0 | `0` | **PASS** |
| 端口映射 | `127.0.0.1:55432` | `5432/tcp -> 127.0.0.1:55432` | **PASS** |

### 2.2 连接目标（任务书固定项）

| 项 | 值 | 是否被代码写死 |
|---|---|---|
| `host` | `127.0.0.1` | 是（`FIXED` 常量，无回退、无默认值） |
| `port` | `55432` | 是 |
| `user` | `gcos_app` | 是 |
| `database` | `gcos_mvp05_s2_test` | 是 |
| `password` | 由 `db.env` 的 `APP_PASSWORD` 提供 | 是（唯一来源） |

> **说明**：任务书未授权使用 `TEST_DATABASE_URL`，故本任务**未**调用 `loadTestDbConfig()`（该校验要求 `TEST_DATABASE_URL` 且会派生 admin 连接串）。只调用了纯解析函数 `loadTestDbEnvFile()`，其导出契约即为"仅读取 `TEST_DATABASE_URL` / `APP_DB_PASSWORD`，错误信息不含文件内容"。`db.env` 实际仅含 `APP_PASSWORD`（经别名映射为 `APP_DB_PASSWORD`）。

### 2.3 口令加载与隔离

| 项目 | 结果 |
|---|---|
| 加载函数 | `loadTestDbEnvFile(ENV_FILE, isolatedEnv)`（来自 `apps/api/src/db/test-db.config.ts`） |
| 载入的键 | `ENV_FILE_KEYS_LOADED=APP_DB_PASSWORD` |
| 目标对象 | 专用对象 `isolatedEnv = {}`，**非** `process.env` |
| `process.env` 是否被写入 | **否**（`ENV_WRITTEN_TO_PROCESS_ENV=no`） |
| 是否 shell `source` | **否** |
| 是否打印长度/前缀/哈希 | **否** |

---

## §3 执行设计（口令零暴露）

### 3.1 两阶段执行

| 阶段 | 作用 | 是否建立网络连接 | 次数 |
|---|---|---|---|
| `--preflight` | 校验 `test-db.config.ts` 可导入、`db.env` 可解析、`pg` 可解析、`Client` 可构造 | **否**（`CONNECT_CALLS=0`） | 2 次（见 §3.2） |
| `--execute` | 执行唯一一次 `connect()` 与后续只读断言 | 是 | **1 次** |

**设计意图**：把"配置链路是否可用"与"认证是否成功"解耦，避免因代码缺陷（导入失败、路径错、模块解析失败）**浪费掉唯一一次认证尝试**。

### 3.2 时间序（如实记录）

| 时刻 (+0800) | 事件 | `CONNECT_CALLS` |
|---|---|---|
| 23:19:33 | 任务开始；前置身份核验 | 0 |
| ~23:19:5x | PREFLIGHT 首次执行（输出至控制台，未落盘）→ `RESULT=PREFLIGHT_OK` | 0 |
| **23:20:40** | **EXECUTE 唯一一次执行 → 认证失败** | **1** |
| 23:21:00 | PREFLIGHT 再次执行并落盘为证据（仍为本地校验，不连接） | 0（累计仍为 1 次 connect） |
| 23:21:19 | 取证完成 | — |

> **透明声明**：PREFLIGHT 共执行 2 次，**均未建立任何 socket、未执行任何认证**。`client.connect()` 在整个任务中**只被调用 1 次**（23:20:40），失败后未再调用。PREFLIGHT 的第二次执行不构成认证重试。

### 3.3 脱敏机制

所有输出经 `redact()` 处理：

1. 若内存口令出现在任何字符串中 → 替换为 `<REDACTED>`（含 URI 编码形式）；
2. 兜底：`postgres://…@` 的凭证段 → `<REDACTED>@`。

错误对象仅取 `code`（SQLSTATE）、`severity`、`message`；**未输出 `stack`**（避免路径与内部状态）、**未输出连接配置对象**、**未输出认证报文**。

---

## §4 唯一一次认证尝试的结果

原始输出（`GCOS_MVP05_S2_GCOS_APP_AUTH_SMOKE_001_EXECUTE.stdout.txt`，逐字照录）：

```
=== CONFIG ===
MODE=EXECUTE
ENV_FILE_KEYS_LOADED=APP_DB_PASSWORD
APP_DB_PASSWORD_PRESENT=yes
ENV_WRITTEN_TO_PROCESS_ENV=no
HOST=127.0.0.1
PORT=55432
USER=gcos_app
DATABASE=gcos_mvp05_s2_test
PG_VERSION=8.23.1
PG_CLIENT_INSTANCES=1
PG_POOL_CREATED=no

=== AUTH ATTEMPT (SINGLE) ===
CONNECT_CALLS=1
RETRY_COUNT=0
ELAPSED_MS=15
AUTH_RESULT=FAILED
SQLSTATE=28P01
SEVERITY=FATAL
ERROR_MESSAGE=password authentication failed for user "gcos_app"
RESULT=FAIL
NOTE=28P01 only indicates this authentication attempt failed; it does not by itself prove the stored verifier differs from APP_PASSWORD.
```

| 项目 | 值 |
|---|---|
| 认证结果 | **FAILED** |
| **SQLSTATE** | **`28P01`**（`invalid_password`） |
| SEVERITY | `FATAL` |
| 脱敏错误信息 | `password authentication failed for user "gcos_app"` |
| 连接耗时 | 15 ms |
| 进程退出码 | `1` |
| stderr | 空（0 字节） |
| `CONNECT_CALLS` | **1** |
| `RETRY_COUNT` | **0** |

### 4.1 认证成功后的三项只读查询 —— **未执行**

按任务书 §3，仅在认证成功后才执行 `BEGIN READ ONLY` / `current_user` / `current_database()` / `transaction_read_only` / `ROLLBACK`。本次认证在会话建立前即被拒绝，**该分支未进入**，三项查询**无结果**，`ROLLBACK` **未到达**。

| 断言 | 结果 |
|---|---|
| `current_user = gcos_app` | **N/A（未取得会话）** |
| `current_database() = gcos_mvp05_s2_test` | **N/A（未取得会话）** |
| `transaction_read_only = on` | **N/A（未取得会话）** |

> 上一次只读核验（`GCOS-MVP05-S2-...-PHASE-MINUS1-READONLY-001`）已用管理身份证明本库 `transaction_read_only` 在只读事务内为 `on`，但**该结论不能替代 `gcos_app` 身份的验证**——本次未取得 `gcos_app` 会话，故 `gcos_app` 的只读身份**仍未验证**。

---

## §5 失败分析（严格限定 `28P01` 的证明力）

### 5.1 可以确定的

- 服务端**接受了连接**（能返回 `FATAL` 级别的认证错误，说明 TCP 可达、`pg_hba.conf` 对本连接允许口令类认证、后端进程正常响应）。
- 服务端**拒绝了本次提供的口令**。

### 5.2 不能由 `28P01` 单独确定的

| 假设 | 是否可由此断言 | 说明 |
|---|---|---|
| 数据库中 `gcos_app` 的验证器与 `APP_PASSWORD` 不一致 | **否** | 任务书明确要求不得单独据此断言 |
| `gcos_app` 从未设置口令（`rolpassword IS NULL`） | **否** | 需读取 `rolpassword`，本任务**禁止** |
| `db.env` 中的 `APP_PASSWORD` 已过期 / 与库内不同步 | **否**（属同义反复，未证） | 无法区分"值不同步"与"角色无口令" |
| `pg_hba.conf` 对 `gcos_app` 使用了非口令类认证 | **否** | `28P01` 本身表明已进入口令校验路径 |
| 解析器损坏了口令值 | **已排除** | 见 §5.3 |
| 口令含 CR / 空格 / 引号导致比对失败 | **已排除** | 见 §5.3 |

### 5.3 已排除的读取侧扰动（本地取证，不连库）

以独立代码路径（直接按行切分原始文件）与 `loadTestDbEnvFile()` 返回值比对：

| 检查项 | 结果 |
|---|---|
| `RAW_LINE_FOUND`（存在 `APP_PASSWORD=` 行） | `true` |
| `LOADER_VALUE_PRESENT` | `true` |
| `LOADER_LENGTH_EQUALS_RAW_LENGTH` | `true` |
| **`LOADER_VALUE_BYTE_IDENTICAL_TO_RAW`** | **`true`** |
| `RAW_HAS_TRAILING_CR` | `false` |
| `RAW_HAS_LEADING_OR_TRAILING_SPACE` | `false` |
| `RAW_HAS_QUOTE_CHARS` | `false` |

**结论：传给 `pg.Client` 的口令与 `db.env` 中的字节完全一致。** 失败原因不在读取/解析环节。

### 5.4 区分上述假设所需的最小授权（均**未**执行）

| 待区分项 | 所需动作 | 当前状态 |
|---|---|---|
| `gcos_app` 是否设有口令 | 以管理身份做 `rolpassword IS NULL` **布尔判定**（不返回值） | **未授权** |
| 验证器是否与 `APP_PASSWORD` 匹配 | 属凭证同步问题，需 `ALTER ROLE` + 验证器生成，**须单独授权** | **未授权** |
| `pg_hba` 具体规则 | 只读 `pg_hba_file_rules` 视图 | **未授权**（本任务未允许） |

---

## §6 未发生的动作（全部为 0，逐项自证）

| 项目 | 要求 | 实测 |
|---|---|---|
| 认证重试 | 0 | **0**（`RETRY_COUNT=0`；失败后未再调用 `connect()`） |
| `client.connect()` 调用次数 | ≤ 1 | **1** |
| 连接池创建 | 0 | **0**（`PG_POOL_CREATED=no`；未 `require('pg').Pool`） |
| 其他身份认证探测 | 0 | **0**（未对 `gcos_test_admin`/`gcos_test_app`/`postgres` 发起连接） |
| **数据库写入** | 0 | **0**（未建立会话 → 无事务、无语句、无页修改） |
| DDL / DML | 0 | **0**（未执行；`BEGIN READ ONLY` 分支未进入） |
| `ALTER ROLE` / `GRANT` / `REVOKE` | 0 | **0** |
| `SET` / `SET LOCAL` / `RESET` | 0 | **0** |
| Migration | 0 | **0** |
| 源码变更 | 0 | **0** |
| 配置变更（含 `db.env`、`test-db.config.ts`） | 0 | **0** |
| 冻结文件变更（`package.json`、`pnpm-lock.yaml`） | 0 | **0**（见 §8.3 哈希） |
| 历史报告修改 | 0 | **0**（仅新增本任务文件） |
| 自动修复 / 改密 | 0 | **0** |
| CART-T1 / T1–T12 | 0 | **0** |

---

## §7 口令暴露面核查

### 7.1 载体逐项核查

| 载体 | 是否含口令 | 依据 |
|---|---|---|
| 命令行参数（argv） | **否** | 命令为 `node --no-warnings GCOS_..._RUNNER.mjs --execute`，无口令 |
| shell 环境变量赋值 | **否** | 未使用 `VAR=value cmd` 形式 |
| `process.env` | **否** | `ENV_WRITTEN_TO_PROCESS_ENV=no`；写入专用对象 |
| stdout | **否** | 见 §7.2 扫描 |
| stderr | **否** | 0 字节 |
| 日志文件 | **否** | 未创建日志文件；`redact()` 覆盖所有输出 |
| 本报告 | **否** | 见 §7.2 扫描 |
| 证据文件 | **否** | 见 §7.2 扫描 |
| 数据库日志 | **否** | 认证阶段失败，未执行任何语句；且未产生可记录的 SQL 文本 |

### 7.2 证据扫描

| 项目 | 结果 |
|---|---|
| 扫描器 | `S2_AUTH_SMOKE_SECRET_SCAN.py` |
| 规则数 | 7（SCRAM 验证器 / md5 哈希 / URL 凭证 / KV 口令 / SQL 口令字面量 / 环境变量赋值 / conninfo 口令） |
| 自测 | **24/24 PASS** |
| 扫描文件数 | 5 |
| **命中** | **`TOTAL_HITS = 0`** |
| 状态 | **`STATUS = PASS`** |

**首轮误报及处置（如实留痕）**：首轮扫描 5 个文件得 4 处命中，**经逐行核对全部为误报**，无一是真实口令：

| 命中位置 | 命中规则 | 实际内容 | 性质 |
|---|---|---|---|
| `RUNNER.mjs:95` | `KV_PASSWORD_LITERAL` | `const secret = isolatedEnv.APP_DB_PASSWORD;` | 源码**标识符赋值**，非字面量 |
| `REPORT.md:23` | `ENV_PASSWORD_ASSIGN` | 文档引用 `APP_PASSWORD=` 之后原始字节 | 文档**键名引用**，值为空 |
| `REPORT.md:44` | `ENV_PASSWORD_ASSIGN` | 文档引用 `APP_PASSWORD=... node ...` 禁用形态 | 文档**形态示例**，值为占位符 |
| `REPORT.md:216` | `ENV_PASSWORD_ASSIGN` | 表格中 `APP_PASSWORD=` 行 | 文档**键名引用**，值为空 |

处置方式为**修正规则判据**而非放宽阈值整体豁免：

1. 未加引号的值仅当**同时含数字与字母、长度 ≥ 6** 时计为命中——排除标识符引用与形态示例，同时保留对真实随机口令（字母数字混合串）的检出。本项目环境实际凭证为 **43 位字母数字混合串**（见既有 env 元数据 `LEN=43`），故仍在该规则覆盖内。
2. 环境变量赋值仅当**赋值右侧形如真实口令**时计为泄露。
3. 针对上述 4 类形态新增 4 条良性自测（总计 **24 条**），确保修正可回归。

**已知规则局限（不隐瞒）**：若某真实口令为**纯字母的长串**且以未加引号形式出现，`KV` / `ENV` 两条规则不会命中；此类情形仍由 SCRAM 验证器、md5 哈希、URL 凭证、SQL 字面量四条规则及 `redact()` 运行时脱敏兜底。本报告不以扫描通过替代运行时脱敏。

---

## §8 证据文件与 SHA-256

### 8.1 证据清单

| 类型 | 文件 |
|---|---|
| 本报告 | `GCOS_MVP05_S2_GCOS_APP_AUTH_SMOKE_001_REPORT.md` |
| 执行器 | `GCOS_MVP05_S2_GCOS_APP_AUTH_SMOKE_001_RUNNER.mjs` |
| 唯一认证尝试 stdout | `GCOS_MVP05_S2_GCOS_APP_AUTH_SMOKE_001_EXECUTE.stdout.txt` |
| 唯一认证尝试 stderr | `GCOS_MVP05_S2_GCOS_APP_AUTH_SMOKE_001_EXECUTE.stderr.txt`（0 字节） |
| PREFLIGHT 证据 | `GCOS_MVP05_S2_GCOS_APP_AUTH_SMOKE_001_PREFLIGHT.stdout.txt` |
| 扫描脚本 / 结果 | `S2_AUTH_SMOKE_SECRET_SCAN.py` / `S2_AUTH_SMOKE_SECRET_SCAN_RESULT.txt` |
| SHA-256 清单 | `GCOS_MVP05_S2_GCOS_APP_AUTH_SMOKE_001_SHA256.csv` |

### 8.2 证据哈希

见清单文件 `GCOS_MVP05_S2_GCOS_APP_AUTH_SMOKE_001_SHA256.csv`（本报告自身哈希亦在其中，故此处不复列，避免自引用）。

### 8.3 冻结基线未变（无回退）

| 文件 | SHA-256 |
|---|---|
| `apps/api/package.json` | `62ea5570064a2c70fefffa09b83fdffc40db65ad67b63b96850a29296a075b1e` |
| 根 `package.json` | `28e4b09bea2b7e5a84637e0c61c85fc9b4053f7df8e1076eb95d0f2b683651ad` |
| `pnpm-lock.yaml` | `e0e6ce97c3336be7abf58909c02f5e0a4356a6033d0390e29c6f73beb100b912`（200,119 B） |

`db.env` 未被修改（未写入、未重写、未追加）。

---

## §9 结论与停止声明

**最终状态：`FAIL — AUTHENTICATION NOT VERIFIED`**

原因：唯一一次 `gcos_app` → `gcos_mvp05_s2_test` 认证尝试被服务端拒绝（`SQLSTATE 28P01`，`FATAL`），因此**未取得 `gcos_app` 会话**，三项只读身份断言（`current_user` / `current_database()` / `transaction_read_only`）**全部无法验证**。

**本报告不主张：**

- 不主张 `gcos_app` 的口令应当是什么；
- 不主张数据库内验证器与 `APP_PASSWORD` 不一致（`28P01` 证明力不足）；
- 不主张 `gcos_app` 未设口令（未读取 `rolpassword`，无权判定）；
- 不主张认证链路存在缺陷（`pg` 驱动、`db.env` 解析均已取证为正常）。

**任务结束，立即停止，等待创始人审阅。** 未自动进入凭证同步，未执行 CART-T1 / T1–T12，未做任何修复或改密。

后续任何一项均需**单独书面授权**：

- U-1：以管理身份判定 `gcos_app` 的 `rolpassword IS NULL`（布尔，不返回值）
- U-2：只读核验 `pg_hba_file_rules`
- U-3：凭证同步（生成 SCRAM 验证器 + `ALTER ROLE`）——仍受 `GUC Mitigation` 报告的 `PARTIAL` 结论与 Phase 0 修订约束
- U-4：第二次认证尝试（本任务明确限定为一次，未获授权不得重试）
