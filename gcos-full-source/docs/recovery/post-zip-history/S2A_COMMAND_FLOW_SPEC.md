# S2-a 命令流程规格（Command Flow Spec）

- 归属任务：`GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-SYNC-S2A-TECHNICAL-VERIFICATION-001`
- 依据：`GCOS_MVP05_S2_S2A_TECHNICAL_VERIFICATION_REPORT.md`
- **状态：`BLOCKED — S2-A NOT SAFE TO AUTHORIZE`（本规格为"若阻塞解除后如何执行"的完整定义，本轮未执行任何一条）**
- 秘密口径：全文不含任何真实口令/验证器；`<REDACTED>` 与 `<...>` 均为占位符。

---

## 0. 本规格的定位

本文件回答任务四项要求中的 **D（实施命令流程）**：逐条说明

1. 命令输入通道；
2. 密码输入通道；
3. TTY 要求；
4. 事务控制；
5. 错误处理；
6. 输出脱敏；
7. 环境变量与临时资源清理。

并给出 **F-01 … F-21 失败停止条件**。

> **前置声明**：本规格**只有在** BLK-1 由创始人以 L1-A 解除（或改选 S2-b）、BLK-3 由探针确认之后，才可被实施任务引用。当前直接执行即违反授权契约。

---

## 1. 通道总览（三个通道必须彼此不交叉）

| 通道 | 承载内容 | 实现手段 | 禁止手段 |
|---|---|---|---|
| **CH-1 命令通道** | SQL 与反斜杠命令（**不含秘密**） | `-c`（单条动作）或 `-f <file>`（脚本文件，`docker cp` 投放） | `psql ... < script.sql`（与 CH-2 抢 stdin） |
| **CH-2 密码通道** | 明文口令（**仅此一处**） | 宿主 shell → `printf` 内建 → 管道 → `docker exec -i` → psql stdin | argv、`-e NAME=value`、临时文件、heredoc 落盘、`tee`/`script`、`set -x` |
| **CH-3 输出通道** | 提示语、错误、退出码 | stderr（提示与错误）+ 退出码；逐行白名单过滤后落证据 | 直接重定向全量 stdout/stderr 到证据文件而不脱敏 |

**铁律**：CH-1 与 CH-2 **不得共用 stdin**。这是 A8 的直接推论（`input.c:206` 与 `pg_get_line.c:149` 同源 `fgets`）。

---

## 2. 命令模板（白名单）

### 2.1 允许的完整命令形态

```bash
# 形态 A（推荐）：脚本文件 + 单事务
docker exec -i "$CTR" \
  psql -X -q -1 -v ON_ERROR_STOP=1 \
       -U "$ADMIN_USER" -d "$DBNAME" \
       -f /tmp/gcos_s2a_step.sql
```

```bash
# 形态 B（等价）：多个 -c 动作，同一 -1 事务
docker exec -i "$CTR" \
  psql -X -q -1 -v ON_ERROR_STOP=1 \
       -U "$ADMIN_USER" -d "$DBNAME" \
       -c "DO \$g\$ ... \$g\$" \
       -c '\password gcos_app' \
       -c "DO \$a\$ ... \$a\$"
```

### 2.2 参数逐项理由

| 参数 | 是否必需 | 理由（含证据） |
|---|---|---|
| `-i`（exec） | **必需** | 保留 stdin 供 CH-2；无 `-i` 则提示读不到输入 → EOF → 空口令（BLK-2） |
| `-t`（exec） | **禁止** | 分配 PTY → `/dev/tty` 可打开（`sprompt.c:95-96`）→ 输入被终端吞掉；且 PTY 可被录制 |
| `-X` | **必需** | 不读 `~/.psqlrc`，消除未知 `\set`/`SET` 干扰 |
| `-q` | **必需** | 静默启动信息，减少输出面 |
| `-1` | **必需** | psql 自行 `BEGIN`（`startup.c:363`），失败自行 `ROLLBACK`（`startup.c:434`）；**`-1` 仅在 actions(-c/-f) 模式生效**（`startup.c:219`、`352`） |
| `-v ON_ERROR_STOP=1` | **必需** | 无它则 psql 继续执行并在结尾发 `COMMIT`（`startup.c:423-435`） |
| `-f` / `-c` | **必需** | 官方文档：使用 `-c`/`-f` 时 psql **不从 stdin 读命令** |
| `-E` | **禁止** | `PSQLexec()` 在 `ECHO_HIDDEN` 下打印完整语句（含验证器）到 stdout（`common.c:587-605`） |
| `-e` / `-b` / `-a` | **禁止** | 回显查询/失败语句（`startup.c:540-544`、`559-565`），扩大输出面 |
| `-W` / `PGPASSWORD` | **禁止** | `-W` 会再引入一次交互提示；`PGPASSWORD` 属环境传密且会随连接串传播 |
| `--csv` / `-A -F` 等 | 不需要 | 本流程无结果集输出需求 |

### 2.3 连接凭证

- 复用既有权威链：`.gcos_pg16_env/db.env`（`ENV_DIR_IN_BACKUP_SOURCES=False`，**不在备份包内**）。
- 只有 `ADMIN_USER`（`gcos_test_admin`）与 `DBNAME` 进入 psql argv；**`APP_PASSWORD` 永不进入 argv**。
- **禁止** `docker exec -e APP_PASSWORD`：值会出现在容器内 `/proc/<pid>/environ`。

---

## 3. 步骤 SQL 文件（CH-1 内容，不含秘密）

文件：`/tmp/gcos_s2a_step.sql`（由 `docker cp` 投放，运行后删除）。

```sql
-- ============ S2-a 步骤脚本（无秘密） ============
-- 前置：由 psql -1 已自动 BEGIN；本文件不写 BEGIN/COMMIT

-- 1) 会话级日志抑制（全部 SET LOCAL，随事务自动失效）
SET LOCAL log_statement = 'none';
SET LOCAL log_min_duration_statement = -1;
SET LOCAL log_duration = off;
SET LOCAL log_min_duration_sample = -1;
SET LOCAL log_statement_sample_rate = 0;
SET LOCAL log_transaction_sample_rate = 0;
SET LOCAL log_min_error_statement = 'panic';   -- 仅 panic 级才记录语句文本

-- 2) 条件化抑制（扩展不存在则跳过，避免 SET 失败误杀）
DO $s$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_stat_statements') THEN
    PERFORM set_config('pg_stat_statements.track', 'none', true);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pgaudit') THEN
    PERFORM set_config('pgaudit.log', 'none', true);
  END IF;
END
$s$;

-- 3) 事务性自检：SET LOCAL 生效 ⇔ 确实处于事务块
DO $v$
BEGIN
  IF current_setting('log_statement') <> 'none' THEN
    RAISE EXCEPTION 'S2A_GUARD_FAIL_NOT_IN_TRANSACTION';
  END IF;
END
$v$;

-- 4) P2a 角色守卫（只读）
DO $g$
DECLARE v_ok boolean;
BEGIN
  SELECT (rolname = 'gcos_app'
          AND rolcanlogin IS TRUE
          AND rolsuper     IS FALSE
          AND rolbypassrls IS FALSE
          AND rolcreatedb  IS FALSE
          AND rolcreaterole IS FALSE
          AND rolreplication IS FALSE)
    INTO v_ok
    FROM pg_roles WHERE rolname = 'gcos_app';
  IF v_ok IS NOT TRUE THEN
    RAISE EXCEPTION 'S2A_GUARD_FAIL_P2A';
  END IF;
END
$g$;

-- 5) 唯一写操作（由 psql 客户端加密后发出）
\password gcos_app

-- 6) P2c 属性不变性断言（只读；<PRE_*> 由 P0 快照填入）
DO $a$
DECLARE v_oid oid; v_inherit boolean; v_connlimit int4; v_validuntil timestamptz;
BEGIN
  SELECT oid, rolinherit, rolconnlimit, rolvaliduntil
    INTO v_oid, v_inherit, v_connlimit, v_validuntil
    FROM pg_roles WHERE rolname = 'gcos_app';
  IF v_oid        IS DISTINCT FROM '<PRE_OID>'::oid           THEN RAISE EXCEPTION 'S2A_ASSERT_FAIL_OID'; END IF;
  IF v_inherit    IS DISTINCT FROM <PRE_ROLINHERIT>           THEN RAISE EXCEPTION 'S2A_ASSERT_FAIL_ROLINHERIT'; END IF;
  IF v_connlimit  IS DISTINCT FROM <PRE_ROLCONNLIMIT>         THEN RAISE EXCEPTION 'S2A_ASSERT_FAIL_ROLCONNLIMIT'; END IF;
  IF v_validuntil IS DISTINCT FROM <PRE_ROLVALIDUNTIL>        THEN RAISE EXCEPTION 'S2A_ASSERT_FAIL_ROLVALIDUNTIL'; END IF;
END
$a$;
```

### 3.1 该脚本的合规性

| 项 | 说明 |
|---|---|
| 是否含秘密 | **否**。`<PRE_*>` 是角色属性，非秘密 |
| 是否含 DDL/DML | **否**（除 `\password` 的唯一 ALTER） |
| `SET LOCAL` 是否写库 | 否，会话级 |
| `DO` 块是否写库 | 否，仅 `RAISE` |
| 是否依赖 `AUTOCOMMIT` | 否（不关闭 AUTOCOMMIT，避免 `common.c:1094-1108` 的自动 BEGIN 叠加） |

### 3.2 关于 `rolpassword` 断言（须创始人裁定）

可选的**仅布尔**检查：

```sql
SELECT (left(rolpassword, 14) = 'SCRAM-SHA-256$') AS fmt_ok
  FROM pg_authid WHERE rolname = 'gcos_app';
```

- 只返回布尔，不返回验证器内容；
- 但严格意义上**对验证器列施加了谓词**。若创始人认为亦属"读取验证器"，则**删除该断言**，仅依赖独立认证门禁。
- **默认建议：删除**（fail-closed 取更严口径）。

---

## 4. CH-2：明文如何到达 psql stdin

### 4.1 唯一允许的写法

```bash
# 前置守卫：空值直接中止，绝不进入管道
if [ -z "${APP_PASSWORD:-}" ]; then echo "F-08_EMPTY_SECRET"; exit 1; fi

# printf 必须是 shell 内建（否则 argv 会暴露明文）
case "$(type -t printf)" in builtin) : ;; *) echo "F-09_PRINTF_NOT_BUILTIN"; exit 1 ;; esac

set -o pipefail
printf '%s\n%s\n' "$APP_PASSWORD" "$APP_PASSWORD" \
  | timeout 120 docker exec -i "$CTR" psql -X -q -1 -v ON_ERROR_STOP=1 \
        -U "$ADMIN_USER" -d "$DBNAME" -f /tmp/gcos_s2a_step.sql
RC=$?
```

### 4.2 逐项说明

| 项 | 说明 |
|---|---|
| 为何两次 | `\password` 要求两次输入一致（`command.c:2130/2132`） |
| 为何 `printf` 必须内建 | 外部 `printf` 会 fork，明文进入该进程 argv（可被 `ps` 观察）；bash/dash 内建无 argv 暴露 |
| 为何 `timeout` | `/dev/tty` 若意外可打开，提示会**阻塞**等待终端；超时即中止（fail-closed） |
| 为何 `pipefail` | 任一段失败即整体非 0，避免 `docker exec` 失败被管道掩盖 |
| 是否写入磁盘 | **否**。全程内存 + 管道 |
| 明文存活窗口 | 宿主 shell 进程环境 + `printf` 栈 + 管道缓冲 + psql 堆内存（`pw1`/`pw2` 在 `command.c:2156-2157` 被 `free`，但 `PQencryptPasswordConn` 内部副本的生命周期由 libpq 决定，**未知**） |

> **残余（S2A-R-03）**：明文在宿主 shell 环境中的存活窗口**无法消除**（S1 亦有此问题）。同用户/root 可读 `/proc/<pid>/environ`。缓解：脚本用后立即 `unset APP_PASSWORD`；不在交互式 shell 中执行。

### 4.3 明文路径的显式否定清单

| 路径 | 是否出现明文 |
|---|---|
| psql argv | **否**（`-f`/`-c` 只含命令与 SQL） |
| `docker exec -e` | **否**（不使用） |
| stdout / stderr | **否**（提示只含角色名） |
| 容器文件系统 | **否**（脚本文件不含秘密） |
| 宿主临时文件 | **否** |
| shell history | **否**（非交互执行；且 `unset`） |
| psql 历史文件 | **否**（非交互 + `-X`；另设 `PSQL_HISTORY=/dev/null` 兜底） |

---

## 5. 事务控制（精确语义）

```
startup.c:363   PSQLexec("BEGIN")            ← -1 开启事务
   │
   ├─ 脚本 §1 SET LOCAL（随事务失效）
   ├─ 脚本 §3 事务性自检
   ├─ 脚本 §4 P2a 守卫
   ├─ \password → fe-auth.c:1306  show password_encryption   （事务内）
   │            → command.c:2159  ALTER USER gcos_app PASSWORD '<verifier>'（事务内）
   ├─ 脚本 §6 P2c 断言
   │
   └─ startup.c:434  (失败 && ON_ERROR_STOP) ? "ROLLBACK" : "COMMIT"
```

| 断言 | 依据 | 标注 |
|---|---|---|
| `\password` 的 ALTER 与守卫/断言同处一个事务块 | `PQexec` 在已开事务块上执行（`common.c:611`） | `STATICALLY_SUPPORTED` |
| 任一 `RAISE EXCEPTION` 都导致 `ROLLBACK` 而非 `COMMIT` | `mainloop.c:588` → `startup.c:434` | `VERIFIED` |
| `\password` 自身不会 `COMMIT` | `command.c:2096-2180` 无事务控制 | `VERIFIED` |
| 脚本内**不得**再写 `BEGIN`/`COMMIT` | 与 `-1` 重复 → 警告/破坏语义 | 规则 |

**关键不对称**：`ROLLBACK` 只回滚**本次事务**。若已 `COMMIT` 后才发现问题（例如认证门禁 FAIL），**没有**口令回滚手段（`pg_dump` 不含 `pg_authid`），只能以同一 `SRC-2` 值**幂等重放**（须新授权）。

---

## 6. 输出脱敏

| 输出项 | 内容 | 处理 |
|---|---|---|
| stderr 提示 | `Enter new password for user "gcos_app": ` / `Enter it again: ` | 可原样保留（**不含秘密**） |
| stderr 错误 | `Passwords didn't match.`、SQLSTATE 文本 | 保留类别，**不保留**任何可能回显值的片段 |
| stdout | 断言脚本无结果集；`\password` 无结果输出 | 期望**为空**；非空即异常（可能是 `-E` 误用）→ F-13 |
| 退出码 | 0 / 1 / 3 / 124（timeout） | 必须显式判定 |

**脱敏规则**：
1. 证据文件**不得**直接 `2>` 落原始输出后未经检查入备份；须过白名单过滤器。
2. 白名单只允许：固定提示语、`Passwords didn't match.`、`S2A_*` 断言码、SQLSTATE 五字符码。
3. 任何含 `SCRAM-SHA-256$`、`md5` + 32 hex 的行 → **立即 F-21**，该文件**不得**入备份包。

---

## 7. 环境变量与临时资源清理

| 资源 | 创建 | 清理 | 校验 |
|---|---|---|---|
| `APP_PASSWORD`（宿主 shell） | `set -a; . .gcos_pg16_env/db.env; set +a` | `unset APP_PASSWORD`；结束进程 | `[ -z "${APP_PASSWORD:-}" ]` |
| `/tmp/gcos_s2a_step.sql`（容器内） | `docker cp` | `docker exec "$CTR" rm -f /tmp/gcos_s2a_step.sql` | `docker exec "$CTR" test ! -e /tmp/...` |
| `/tmp/s2a_probe.sql`（若用文件形态探针） | 同上 | 同上 | 同上 |
| 宿主临时脚本 | 建议**不创建**（用 `-c` 或现成文件） | — | — |
| `PSQL_HISTORY` | 环境变量 | `unset` | — |
| psql 连接 | 进程退出即断 | — | `pg_stat_activity` 残留 0（见 F-20） |

---

## 8. 探针规格（BLK-3 的解除手段，本轮未执行）

### 8.1 探针 P-1：`/dev/tty` 可用性（零 SQL、零连接）

```bash
docker exec -i "$CTR" sh -c \
  'if (: </dev/tty) 2>/dev/null; then echo TTY_OPENABLE; else echo TTY_UNAVAILABLE; fi'
```

| 结果 | 判定 |
|---|---|
| `TTY_UNAVAILABLE` | 通过（提示将回退 stdin） |
| `TTY_OPENABLE` | **F-03 停止**（不得执行；说明 exec 带上了 PTY 或存在控制终端） |
| 其他/超时 | **F-03 停止** |

### 8.2 探针 P-2：不匹配探针（**零 ALTER**，唯一允许的"接触数据库"探针）

```bash
printf '%s\n%s\n' '__S2A_PROBE_A__' '__S2A_PROBE_B__' \
  | timeout 120 docker exec -i "$CTR" psql -X -q -1 -v ON_ERROR_STOP=1 \
        -U "$ADMIN_USER" -d "$DBNAME" -c '\password gcos_app'
```

**为何零写入（源码保证）**：`strcmp(pw1, pw2) != 0` 分支在 `PQencryptPasswordConn` **之前**返回（`command.c:2139-2143`），**不会调用 `PSQLexec`，不会发出任何 ALTER**。

| 期望 | 判定 |
|---|---|
| stderr 含 `Passwords didn't match.` | 必要 |
| 退出码 **1**（`-c` 动作路径，`startup.c:404-408`） | 必要 |
| 无 `ALTER` / 无 `S2A_*` 错误 | 必要 |
| 耗时 < timeout | 必要 |

通过即同时证明：`/dev/tty` 不可用、两行被两次提示**按序各消费一行**、失败即回滚、退出码非 0。

| 异常 | 停止 |
|---|---|
| 无 `Passwords didn't match.` | **F-04** |
| 退出码 0 | **F-05** |
| 出现任何 `ALTER` 相关错误或 `S2A_` 断言码 | **F-06** |
| 超时（124） | **F-07** |

### 8.3 明确禁止的探针

| 禁止 | 原因 |
|---|---|
| 空 stdin 探针（EOF 探针） | **正是 BLK-2 的危险路径**：两次空串相等 → 照常发出 ALTER → 空口令 |
| 用真实口令做"试跑" | 会在 `COMMIT` 前就完成实际口令变更，等同实施 |
| 对 `gcos_app` 以外的角色演练 | 会改动其他角色，越界 |

---

## 9. 失败停止条件 F-01 … F-21

| 编号 | 触发条件 | 立即动作 |
|---|---|---|
| F-01 | 容器未运行 / 容器名不匹配 | 停止，不重试 |
| F-02 | 连接身份不符（`current_user`/`current_database`/库 OID 与 P0 快照不一致） | 停止 |
| F-03 | 探针 P-1 返回 `TTY_OPENABLE` 或异常 | 停止，**不得**执行 psql |
| F-04 | 探针 P-2 未出现 `Passwords didn't match.` | 停止 |
| F-05 | 探针 P-2 退出码为 0 | 停止（说明未按预期失败） |
| F-06 | 探针 P-2 出现 ALTER 相关输出/错误 | 停止，转事故判定 |
| F-07 | 探针 P-2 超时（124） | 停止，检查 TTY |
| F-08 | `APP_PASSWORD` 为空或未设置 | 停止（**不得**进管道） |
| F-09 | `printf` 非内建 / `pipefail` 未生效 | 停止 |
| F-10 | 前置门禁 G-B1..G-B8 任一 FAIL（含 `pg_dump -Fc` 或 `pg_restore -l` 非 0） | 停止 |
| F-11 | pre G12-003 非 PASS | 停止 |
| F-12 | 515 行 Catalog 快照不成立 | 停止 |
| F-13 | 步骤脚本自检失败（`S2A_GUARD_FAIL_NOT_IN_TRANSACTION`）或 stdout 非空 | 停止 |
| F-14 | P2a 守卫失败（`S2A_GUARD_FAIL_P2A`） | 停止，事务已回滚 |
| F-15 | 实跑阶段出现 `Passwords didn't match.` | 停止，事务回滚 |
| F-16 | `\password` 报其他错误（权限/连接/编码） | 停止，**不得**归因为"数据库角色密码错误" |
| F-17 | P2c 断言失败（`S2A_ASSERT_FAIL_*`） | 停止，事务已回滚 |
| F-18 | 退出码非 0，或未观察到 `COMMIT` | 停止 |
| F-19 | 独立认证门禁 FAIL（含 SQLSTATE **28P01**） | **立即停止，不重试，不执行 CART-T1** |
| F-20 | post G12-003 非 PASS / Catalog 515 行 diff ≠ 0 / Fixture 残留 ≠ 0 / 会话残留 ≠ 0 | 停止，报告已提交状态 |
| F-21 | 秘密扫描出现 **新引入** 命中（SCOPE-A > 0） | 停止，该证据不入备份，脱敏后报 FAIL |

**通用规则**：
- 任何 F 触发 → **不重试**、不改参数重跑、不回退到 S1、不执行 CART-T1/T1–T12。
- 28P01 **不得**直接归因为"`gcos_app` 角色密码错误"；可能来源包括凭证链、`db.env` 解析、连接串、门禁自身的只读设置等，须另行诊断。

---

## 10. 未解阻塞对本规格的影响

| 阻塞 | 受影响章节 | 影响 |
|---|---|---|
| BLK-1 | §3 步骤 5（`\password` 实发 `ALTER USER`） | 本规格**不能**作为合规实施依据，直至创始人以 L1-A 追认文本，或改 S2-b |
| BLK-2 | §4、§9 F-08 | 空口令风险只能靠守卫 + 探针 + 门禁纵深，**不能消除** |
| BLK-3 | §8 | 探针未通过前，§3 的整条流程**不得执行** |

---

## 11. 结论

本规格已把 S2-a 的输入通道、TTY 要求、事务控制、错误处理、脱敏与清理**逐项定义到可审查粒度**，并给出 21 条失败停止条件。

但按当前授权文本与技术事实，S2-a **不可授权执行**（`BLOCKED — S2-A NOT SAFE TO AUTHORIZE`）。本轮**未执行**本规格中任何命令。
