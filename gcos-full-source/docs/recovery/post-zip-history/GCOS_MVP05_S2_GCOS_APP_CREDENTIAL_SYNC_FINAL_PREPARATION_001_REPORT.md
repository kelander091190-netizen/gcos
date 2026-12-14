# GCOS MVP-05 S2 — `gcos_app` 凭证同步最终实施前安全审查

- 报告文件：`docs/recovery/post-zip-history/GCOS_MVP05_S2_GCOS_APP_CREDENTIAL_SYNC_FINAL_PREPARATION_001_REPORT.md`
- 任务编号：**`GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-SYNC-FINAL-PREPARATION-001`**
- 任务类型：STATIC PRE-EXECUTION SECURITY REVIEW（静态实施前安全审查）
- 执行时间：2026-11-29 23:42:05 – 23:52 +0800
- **最终状态：`PARTIAL — PLAN COMPLETE, EXECUTION GATES UNRESOLVED`**

> **本审查未连接数据库、未执行任何 SQL、未生成任何验证器、未安装任何依赖、未修改任何文件（除新增本任务文件）。本报告不授予任何写入、改密、配置修改或认证尝试权限。**

---

## §0 结论摘要

| # | 问题 | 结论 |
|---|---|---|
| Q1 | `APP_PASSWORD` 是否为 `gcos_app` 的正式目标凭证？ | **是"目标值"，不是"现值"** —— 设计上为唯一权威来源（SRC-2），但库内当前验证器来自另一条硬编码字面量（SRC-3），这正是 `28P01` 的静态解释 |
| Q2 | `PQencryptPasswordConn` 是否有可用、安全的调用路径？ | **有**（psycopg2 2.9.13 直调，源码级已证），但**本机不可执行**（无驱动、无 `libpq.dll`、无编译器）→ 需授权安装。**且优于"服务端派生"路径**（见 §3.3） |
| Q3 | 如何避免空密码/错格式/EOF/异常退出导致错误凭证写入？ | **九道 fail-closed 门 + 单事务原子性 + 幂等重放**（见 §4） |
| Q4 | 如何处理 `pg_stat_activity`、错误日志、Docker stderr 的暴露风险？ | 三条通道**均可压制但均不可零化**；`SET LOCAL` 可覆盖前两条，Docker 留存为放大层（见 §5） |
| Q5 | Phase 0 应执行哪些无秘密、可回滚验证？ | **9 项零秘密演练**，**明确不含任何 `ALTER ROLE`**（见 §6） |
| Q6 | Phase 1 唯一允许的写入语句？ | `ALTER ROLE gcos_app WITH PASSWORD <SCRAM verifier>` —— **且仅此一条**（见 §7） |
| Q7 | 如何在不读取验证器内容的前提下验证结果？ | **独立认证门**，且**必须走 TCP 127.0.0.1:55432**；走 unix socket 会因 `local trust` 产生**假通过**（见 §8） |
| Q8 | 门禁失败时如何确保不重试、不继续、不扩大授权？ | 单一入口 + 无重试原语 + 一次性令牌 + `UNKNOWN` 态禁止自动重放（见 §9） |

**四项必须由创始人先行裁决的问题（未裁决则不得进入 Phase 1）：**

- **D-1**：源码内存在 `gcos_app` 的硬编码口令字面量（`0001_auth_tenant.sql:14`，SRC-3）。任何具备仓库读权限者均可登录当前测试库。同步完成后该字面量**自动失效**，但源码本身仍需清理（需单独授权改源码）。
- **D-2**：SRC-2（`APP_PASSWORD`）**同时**是 `gcos_test_app` 的口令与 `gcos_app` 的目标口令 —— **一个口令解锁两个角色**。是否接受该单源设计？
- **D-3**：`GUC MITIGATION` 为 `PARTIAL`，抑制日志将造成**审计空白**；是否批准？
- **D-4**：是否批准安装 `psycopg2-binary==2.9.13`（独立 venv，哈希锁定）？若不批准，只能走"服务端派生"降级路径，其暴露面更大（§3.3）。

---

## §1 授权边界与证据基线

### 1.1 边界对照

| 允许 | 执行情况 |
|---|---|
| 核对 `APP_PASSWORD` 的历史用途与目标凭证归属 | ✅ §2（源码/脚本/证据档案静态追踪） |
| 静态验证 libpq 绑定可行性 | ✅ §3（复用已落源码级证据，未安装） |
| 修订 Phase 0 安全检查方案 | ✅ §6（含 3 处对既有规格的修订） |
| 形成完整执行计划 | ✅ §7、§11 |
| 失败路径 / 秘密暴露路径 / 回滚审查 | ✅ §4、§5、§9、§10 |

| 禁止 | 执行情况 |
|---|---|
| 连接 PostgreSQL | ✅ 未连接 |
| 执行 SQL / `ALTER ROLE` / Migration | ✅ 未执行 |
| 生成真实 SCRAM 验证器 | ✅ 未生成 |
| 读取或输出明文密码、验证器 | ⚠ **见 §12.1 取证事件披露**（非主动读取值，系宽泛检索所致，且未写入任何交付文件） |
| 修改 `db.env` / 源码 / 数据库配置 / 冻结文件 | ✅ 未修改（仅新增本任务文件） |
| 安装依赖 / 软件 / 工具 | ✅ 未安装（`pip` 未调用；仅做存在性探测） |
| 执行 Phase 0 / Phase 1 / 认证 Smoke | ✅ 未执行 |
| 执行 CART-T1 / T1–T12 | ✅ 未执行 |
| 修改角色 / 权限 / GUC / 日志配置 | ✅ 未修改 |

### 1.2 证据基线（输入）

| 证据 | 关键结论 | SHA-256（前 8） |
|---|---|---|
| `S2B_TECHNICAL_VERIFICATION` | **BLOCKED** —— 契约级暴露（`ALTER ROLE` 不可参数化） | `6dd8610e` |
| `GUC_MITIGATION_VERIFICATION` | **PARTIAL** —— 六通道中仅 2 类可彻底关闭 | `e13ba376` |
| `PHASE_MINUS1_READONLY` | **PASS** —— `pg_stat_statements` 不存在、pgaudit 不存在、`log_statement=none`、`log_min_error_statement=error`、`track_activities=on`、`track_activity_query_size=1024` | `97ef28f0` |
| `LIBPQ_BINDING_FEASIBILITY` | **PASS** —— 推荐 P-1 `psycopg2-binary==2.9.13` | `a36f1ed7` |
| `AUTH_SMOKE_001` | **FAIL** —— 单次尝试 `SQLSTATE 28P01`，`CONNECT_CALLS=1`、`RETRY_COUNT=0` | `e20c60ae` |
| `AUTH_ROOT_CAUSE_READONLY` | **PASS** —— U-1 `NOT NULL`；U-2 7 条规则、仅第 7 条为 `scram-sha-256` | `9116fb65` |
| `CREDENTIAL_SOURCE_SYNC_MAP` | SRC-1..SRC-4 归属映射 | `2d31fda9` |
| `AUTH_GATE_SPEC` / `SQL_SCOPE_SPEC` / `ROLE_INVARIANCE_SPEC` | 门禁、SQL 范围、属性不变式 | `c96bb150` / `08b6e728` / `12f3d226` |
| `0001_auth_tenant.sql` | 含 `gcos_app` 硬编码口令字面量（SRC-3） | `fd4dbfb2` |
| `01-create-test-role-db.sh` | **仅**将 `APP_PASSWORD` 绑定到 `gcos_test_app`，**未提及 `gcos_app`** | `152bfd5e` |
| `test-db.config.ts` | `APP_PASSWORD → APP_DB_PASSWORD` 别名；`APP_DB_USER='gcos_app'` | `49128b3d` |

---

## §2 Q1：`APP_PASSWORD` 是否确认为 `gcos_app` 的正式目标凭证？

### 2.1 结论

> **必须分两层回答，混同即为本次事故的根因。**
>
> - **作为"目标/权威来源"（designated authority）：是。** `APP_PASSWORD` 被明确指定为 `gcos_app` 口令的唯一权威来源（SRC-2），应用侧经 `APP_PASSWORD → APP_DB_PASSWORD` 别名派生。
> - **作为"当前库内生效值"（current in-force credential）：否，且已被证据否定。** `gcos_app` 的**当前验证器**来源于另一条硬编码字面量（SRC-3），与 `APP_PASSWORD` 不可能相等（除非极端巧合）。

### 2.2 证据链（静态，可复核）

| 环节 | 证据 | 结论 |
|---|---|---|
| ① `gcos_app` 的创建路径 | `infrastructure/db/0001_auth_tenant.sql:11-17`：`DO $$ IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='gcos_app') THEN CREATE ROLE gcos_app LOGIN PASSWORD '<字面量>' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE; END IF; $$;` | 角色**若由该守卫创建**，其验证器即由该字面量派生 |
| ② 该守卫是否轮换口令 | 守卫为 `IF NOT EXISTS` —— 已存在则**整段跳过** | **永不轮换**；`26A:106` 亦记载"static, never rotated by the guard" |
| ③ 角色属性是否吻合 | 实测 `rolcanlogin=t`、`rolsuper=f`、`rolbypassrls=f`、`rolcreatedb=f`、`rolcreaterole=f`（ROOT-CAUSE U1B） | 与守卫的 `LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE` **逐项吻合** → 高度支持"由该守卫创建" |
| ④ `APP_PASSWORD` 实际绑给谁 | `01-create-test-role-db.sh:4-5`：`-v app_password="$APP_PASSWORD"` → `CREATE ROLE gcos_test_app LOGIN PASSWORD :'<psql变量>'`（psql 变量引用，非字面量） | **绑给 `gcos_test_app`**，脚本全文**不含 `gcos_app`** |
| ⑤ 设计文档如何登记 | `CREDENTIAL_SOURCE_SYNC_MAP` §A：SRC-2 = "BOUND_TO gcos_test_app (init time only)"、"AUTHORITATIVE SOURCE for the future gcos_app password"；SRC-3 = "BOUND_TO gcos_app, ONLY when the DO guard first creates the role"、`SRC-2 <-> gcos_app verifier = NOT PROVEN` | 既有档案**已明确**"未证明相等" |

### 2.3 由此得到的因果结论

```
现值链路：  0001 硬编码字面量(SRC-3) ──> gcos_app 验证器（从不轮换）
目标链路：  db.env APP_PASSWORD(SRC-2) ──> APP_DB_PASSWORD ──> appPool ──> 以 gcos_app 登录
                                                 ↑
                                    两者从未被对齐 => 28P01
```

这使上一任务 `AUTH-ROOT-CAUSE` 的**推断级**结论（"验证器非由 `APP_PASSWORD` 生成"）获得**静态证据升级**为 `STATICALLY_SUPPORTED`：

- 机制存在（①）；
- 从不轮换（②）；
- 属性吻合（③）；
- `APP_PASSWORD` 从未被写给 `gcos_app`（④）；
- 既有档案已登记"未证明相等"（⑤）。

**仍不能升为 `VERIFIED`**：无法在不读取 `rolpassword` 的前提下证明"库内验证器确实派生自 SRC-3"（可能曾被人为改过）。故准确表述为：**"现值与目标值不同源"已由静态证据支撑；"现值恰为 SRC-3"仍属未证**。

### 2.4 对方案命名的影响

因此本动作的正确名称是 **"凭证同步（sync）"而非"密码重置（reset）"** —— 角色、属性、ACL、RLS 均已正确，仅需把验证器对齐到既有权威来源。这一点与 `CREDENTIAL_SOURCE_SYNC_MAP` §E 一致。

### 2.5 副作用（必须由创始人裁决，见 D-2）

`SRC-2` 同时是 `gcos_test_app` 的**现有生效口令**。同步后：

| 角色 | 同步前 | 同步后 |
|---|---|---|
| `gcos_test_app` | = SRC-2 | = SRC-2（不变） |
| `gcos_app` | = SRC-3 派生（当前） | = SRC-2（目标） |

→ **同步后一个口令解锁两个角色**。这提升了可用性，但把"单点泄露"的影响面从 1 个角色扩大到 2 个。是否接受需明确裁决。

---

## §3 Q2：`PQencryptPasswordConn` 的可用与安全调用路径

### 3.1 绑定存在性 —— 源码级已证（复用 `LIBPQ_BINDING` 证据，未重复安装）

| 绑定 | 调用点 | 是否自实现 SCRAM |
|---|---|---|
| psycopg2 **2.9.13** | `psycopg/psycopgmodule.c:441-443` → `PQencryptPasswordConn(conn->pgconn, pwd, user, algorithm)` | **否**（80 个源文件检索 `StoredKey`/`ServerKey`/`pbkdf2`/`Hi(` **零命中**） |
| psycopg **3.3.9** | `psycopg_c/pq.c:18634` `_check_supported(...,0x186A0)` → `:18698` 直调 | **否** |

关键语义（`fe-auth.c`）：

- 显式传入 `"scram-sha-256"` → **零额外语句**，直接 `pg_fe_scram_build_secret(...)`（`:1349-1358`）；
- 仅当 `algorithm = NULL` 才发 `PQexec(conn, "show password_encryption")`（`:1300-1306`）——**这会多一次往返，且把口令暴露面扩大一次，故必须显式传参**；
- 返回 `malloc` 串、官方保证不含需转义字符（`:1282-1283`）、须 `PQfreemem`。

### 3.2 本机可执行性 —— **当前 BLOCKED**

| 依赖 | 状态 |
|---|---|
| Python | `3.13.14`（可用） |
| pip | `26.1.2`（可用） |
| `psycopg2` | **MISSING** |
| `psycopg` | **MISSING** |
| `pg8000` | **MISSING** |
| `C:\Windows\System32\libpq.dll` | **不存在** |
| `C:\Program Files\PostgreSQL` | **不存在** |
| 编译器（`gcc`/`cl`/`clang`） | **不存在** |
| `pg` (node) | **8.23.1 已就绪** |

→ **验证器生成路径当前不可执行**；须按 `C-1..C-3` 授权安装（独立 venv + `--only-binary=:all: --require-hashes --no-deps` + 工具自有锁文件）。
→ **认证门禁路径无需安装**（`pg@8.23.1` 已就绪）——这是重要的**能力拆分**：门禁可先于验证器生成而独立就绪。

### 3.3 关键判断：客户端生成 vs 服务端派生（**本审查新增结论**）

存在两条技术路径，其**泄露后果截然不同**：

| 方案 | 传输物（进入 SQL 文本） | 若泄露，攻击者可获得 | 额外依赖 |
|---|---|---|---|
| **(a) 服务端派生**（`ALTER ROLE ... PASSWORD <明文>`） | **明文口令** | ① 立即登录 `gcos_app`；② **立即登录 `gcos_test_app`**（同一 SRC-2）；③ 若该值与他处共用，影响外溢 | 无 |
| **(b) 客户端生成**（`PQencryptPasswordConn` → 传服务端验证器） | **SCRAM 验证器**（单角色、带盐、不可反推明文） | 仅能冒充 `gcos_app`；**不能**用于 `gcos_test_app`（盐不同、验证器不同）；**不能**反推明文 | psycopg2（需授权） |

> **结论：(b) 严格优于 (a)。** 理由是**爆炸半径（blast radius）**：SRC-2 是**共享口令**，明文一旦进入 `pg_stat_activity` 或失败日志，泄露的是"两个角色 + 可能的跨系统口令"；而 (b) 只泄露"一个角色的一次性验证器"，且该验证器不暴露明文。
>
> **因此：即使需要一次依赖安装，也应用 (b)。** 若创始人拒绝安装（D-4 否决），(a) 仅可作为**降级方案**，且必须附加：强制 `SET LOCAL track_activities=off` + `log_min_error_statement='panic'`、事后**立即轮换 `gcos_test_app`**、并接受审计空白。

### 3.4 安全调用约束（延续 R-1..R-4）

| 编号 | 约束 |
|---|---|
| R-1 | **必须**显式传 `"scram-sha-256"`，禁止传 `NULL`（避免 `show password_encryption` 往返与口令二次暴露） |
| R-2 | 永不用 md5（`algorithm = "on"/"off"` 会被归一为 md5） |
| R-3 | `PGconn` 作用域必须与业务连接同一连接；本方案使用**独立的、仅用于本次生成的短连接**，用完即断 |
| R-4 | SQL 侧通过**单参 `execute(text)`** 传递整条 `ALTER ROLE`（`ALTER` 不可参数化，故必须整串传递，且串内只含验证器、不含明文） |
| R-5 | 生成的验证器**在内存中完成格式自检后立即使用，不落盘**；`PQfreemem` 后不再引用 |

---

## §4 Q3：如何避免空密码 / 错误格式 / EOF / 异常退出造成错误凭证写入

### 4.1 威胁模型

| 威胁 | 后果 | 严重度 |
|---|---|---|
| 空口令写入 | `ALTER ROLE ... PASSWORD ''` 会设置**空字符串口令**（注意：这不是 `PASSWORD NULL`，空口令**可登录**） | **致命** |
| 读取到半截值（EOF/截断） | 验证器由残缺明文派生 → 写入后**任何客户端都无法登录** | **致命** |
| 值含 CR / 首尾空格 | 派生出的验证器对应"带 CR 的口令"，与期望不一致 | 高 |
| 生成了非 SCRAM 形态（如 md5、或空串） | 写入后认证方法降级或失败 | 高 |
| 脚本异常退出于 `ALTER` 之后、`COMMIT` 之前 | 若在事务内 → 自动回滚（安全）；若 autocommit → **已提交** | 高 |
| 并发/重复执行 | 重复写入（幂等性尚可接受，但违反"单次"授权） | 中 |

### 4.2 九道 fail-closed 门

| 门 | 检查 | 失败动作 |
|---|---|---|
| **G-0 输入存在性** | `APP_PASSWORD` 必须存在且为 `string` 且 `length > 0` | 立即中止，**不发起任何连接** |
| **G-1 输入洁净性** | 不含 `\r`、`\n`、`\0`；首尾无空白；不含引号类字符（与 `parseTestDbEnvFile` 的"字节原样"口径一致） | 立即中止 |
| **G-2 单源强制** | 值只能来自 `loadTestDbEnvFile(db.env, 专用对象)`；**禁止**任何回退（禁止 `POSTGRES_PASSWORD`、禁止 SRC-3 字面量、禁止手输） | 立即中止 |
| **G-3 最小长度** | `length >= 12`（低于此值属配置错误） | 立即中止 |
| **G-4 验证器形态自检** | 生成结果必须匹配 `^SCRAM-SHA-256\$\d+:[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$`；**只做正则布尔判定，不打印、不落盘、不比较内容** | 立即中止 |
| **G-5 事务原子性** | `BEGIN; DO 守卫; ALTER ROLE; 断言; COMMIT;` —— 任一步失败 → `ROLLBACK`，旧验证器**不变** | 自动回滚，输出 `ROLLED_BACK` |
| **G-6 传输完整性** | psql `-v ON_ERROR_STOP=1`；SQL 经 **stdin 一次性**送入（不用 `-c` 拼接，避免截断）；heredoc 定界符**加引号** `<<'SQL'` 防 shell 展开 | 非零退出即视为"未执行" |
| **G-7 异常退出语义** | 脚本顶层 `set -eu`（或 Python `sys.exit(非零)`）；**任何非零退出码一律按"失败"处理**，禁止解释为"可能成功" | 进入 `UNKNOWN` 态，需人工判定 |
| **G-8 单次执行闸** | 一次性确认令牌（`GCOS_SYNC_CONFIRM` 必须等于本次 task-id 且未过期）；令牌用后写入 `.consumed` 标记 | 无令牌或已消费 → 拒跑 |

### 4.3 为什么"事务原子性"是主要恢复机制（而非"恢复旧口令"）

PostgreSQL 的 `ALTER ROLE` 是**事务性**的。把守卫、写入、断言放在**同一 `BEGIN/COMMIT`** 内，则：

- 任何断言失败 → 整个变更 `ROLLBACK` → **旧验证器分毫未动**；
- 因此**无需**"读旧验证器 → 回写"的路径 —— 而该路径在本项目的禁令下**根本不可行**（禁止读取验证器）。

`COMMIT` **之后**才失败的场景，恢复手段只有一条：**用同一 SRC-2 值重放**（认证语义幂等，尽管 SCRAM 盐每次不同）。**重放必须是一次新的授权任务，绝不能是自动重试。**

### 4.4 空口令的三重拦截

| 层 | 拦截 |
|---|---|
| 客户端 | G-0 + G-3（`length > 0` 且 `>= 12`） |
| 生成后 | G-4（验证器正则；空口令生成的验证器不符合 `SCRAM-SHA-256$` 结构 → 必被拒） |
| 服务端 | `SQL_SCOPE_SPEC` §C 明令禁止 `ALTER ROLE ... PASSWORD NULL`；Phase 1 脚本**不含**该分支 |

> **注意一个反直觉点**：`PASSWORD ''`（空串）与 `PASSWORD NULL`（禁用口令登录）是**两种不同**的危险。前者"空口令可登录"，后者"该角色不能再以口令登录"。两者都被本方案在客户端与服务端双重排除。

---

## §5 Q4：三通道验证器暴露风险的处理

### 5.1 通道一：`pg_stat_activity`

| 事实（`PHASE-MINUS1` 实测） | 值 |
|---|---|
| `track_activities` | `on`（`context=superuser`，`can_set=t`） |
| `track_activity_query_size` | `1024 B` |
| SCRAM 验证器长度 | **133 字符**（`SCRAM-SHA-256$4096:` 19 + salt 24 + `$` 1 + StoredKey 44 + `:` 1 + ServerKey 44） |
| 结论 | **完整无截断落入** |

**压制**：`SET LOCAL track_activities = off;`（`PGC_SUSET`，事务内立即生效，`guc_funcs.c:43-45`）

**机制**：关闭时 `backend_status.c:534-549` 主动擦除 `st_activity_raw[0]='\0'`、`st_query_id=0`、`wait_event_info=0`、`st_state=STATE_DISABLED`。**因此其后提交的 `ALTER ROLE` 文本不会被记录。**

**残余**：
1. 其他会话可见该后端 `state='disabled'`（`pgstatfuncs.c:386-387`）——**可被观察、可触发告警**；
2. 设置动作本身（`SET LOCAL track_activities=off`）在其前仍是被记录的，但它不含秘密；
3. 若 Phase 1 因故在**另一会话**执行验证查询，该会话不受影响。

**必须接受**：`disabled` 痕迹不可消除。

### 5.2 通道二：PostgreSQL 错误日志

| 事实 | 值 |
|---|---|
| `log_statement` | `none` → **成功的 `ALTER ROLE` 不记录** |
| `log_min_error_statement` | `error`（默认）→ **失败的 `ALTER ROLE` 记录整条原文**（`elog.c:2726`、`:3280-3281`） |
| `log_min_duration_statement` | `-1`（已禁用） |
| `log_destination` / `logging_collector` | `stderr` / `off` |

**压制**：`SET LOCAL log_min_error_statement = 'panic';`

**代价（必须由创始人批准，D-3）**：该事务内**任何 ERROR 都不再记录语句文本** → **审计空白**。这既是安全收益，也是运维损失：一旦 `ALTER` 因语法/权限失败，事后**无法**从日志还原语句。

**补偿控制**（不可省略）：
- 带外审计：执行前记录变更单号、执行人、时间窗、SRC-2 来源校验结果；
- 双人复核：第二人在独立会话观察 `pg_stat_activity` 中该后端的 `state` 与 `query` 变化（但 `disabled` 后看不到文本）；
- 保留**客户端侧**完整脱敏日志（含每道门的布尔结果）。

### 5.3 通道三：Docker stderr → `local` 日志驱动

| 事实 | 值 |
|---|---|
| 容器 `LogConfig.Type` | **`local`** |
| Docker 守护进程默认驱动 | `local` |
| 含义 | PostgreSQL 写 stderr 的内容被 Docker 捕获并**持久化到宿主机磁盘**（非内存、非丢弃） |

**关键推论**：`logging_collector=off` **不等于**"没有日志"。PG 的 stderr 会被 Docker 接管并落盘。因此 §5.2 的压制**必须在 PG 侧完成**（`log_min_error_statement='panic'`），仅靠"关掉 collector"无效。

**残余**：只要 PG 侧仍有任何 ERROR 输出（例如连接被强制中断产生的 `FATAL` 消息，虽不含语句文本），仍会落盘并可能被外部采集。**本层不可控**（`ENV_DIR_METADATA` 未覆盖宿主采集代理）。

### 5.4 通道四（补充）：不可消除项

| 通道 | 是否可消除 | 说明 |
|---|---|---|
| WAL | **否** | `ALTER ROLE` 修改 `pg_authid` 页 → 验证器进 WAL → 亦进备份 |
| `pg_authid` 磁盘页 | **否** | 验证器的持久归宿 |
| 服务端内存 / 客户端内存 | **否** | 派生与传输的必然载体 |
| 网络 | 部分 | 走 unix socket 可完全避免网络；`ssl=off` 时 TCP 为明文（但 SCRAM 设计上不暴露明文） |
| 备份包 | **否** | 备份含 `pg_authid` 与 WAL → 备份介质须按同等敏感度管理 |

### 5.5 通道风险矩阵（对应 §10 总表）

| 通道 | 压制手段 | 压制后残余 | 可接受性 |
|---|---|---|---|
| `pg_stat_activity` | `SET LOCAL track_activities=off` | `state='disabled'` 痕迹 | 可接受（需预告，D-3） |
| PG 错误日志 | `SET LOCAL log_min_error_statement='panic'` | **审计空白** | 需批准（D-3） |
| Docker `local` 驱动 | 由上一行间接压制 | 仍可能落非语句类错误 | 需知悉 |
| WAL / 磁盘 / 备份 | **无** | 验证器持久存在 | 知悉接受 |
| 内存 / 网络 | 无 | 必然 | 知悉接受 |

---

## §6 Q5：Phase 0 应执行的无秘密、可回滚验证

### 6.1 铁律

> **Phase 0 不执行任何 `ALTER ROLE`，不生成任何验证器，不接触任何真实口令。**
>
> 原因：即使 `ALTER ROLE` 后立刻 `ROLLBACK`，**验证器仍会写入 WAL**。因此"演练写入"本身就会造成不可撤销的残留。Phase 0 必须把"机制是否生效"与"是否值得写入"完全解耦。

### 6.2 九项演练

| 编号 | 演练内容 | 可回滚性 | 产出 |
|---|---|---|---|
| **P0-1** | 环境身份核对：容器 ID/镜像/卷/端口、`current_database()`、`current_user`、`version()` | 只读 | 身份证据 |
| **P0-2** | GUC 存在性与取值断言：**用 `pg_settings` 判存在**（禁止用 `current_setting()`） | 只读 | GUC 快照 |
| **P0-3** | `pg_stat_statements.track_utility` 存在性：预期 **0 行** → 记为 `NOT APPLICABLE`（**不是**"已抑制"） | 只读 | 通道缺失结论 |
| **P0-4** | 抑制项可设性演练：在**只读事务**内 `SET LOCAL track_activities=off` / `log_statement='none'` / `log_min_error_statement='panic'` / `log_min_duration_statement=-1`，读回验证后 `ROLLBACK` | 事务回滚 | 4 项读回值 |
| **P0-5** | 事务性证明：`BEGIN; DO $$ RAISE EXCEPTION ...$$;` → 必须 `ROLLBACK` 且 `xact_rollback` +1 | 强制回滚 | 回滚证据 |
| **P0-6** | 角色前置快照：`oid` + 全属性（不含 `rolpassword`）+ 其他在册角色快照 | 只读 | pre 快照 |
| **P0-7** | 失败注入：伪造空值 / 含 `\r` 值 / 非 SCRAM 形态，验证 G-0/G-1/G-4 **必须拒绝**（**纯客户端，不连接**） | 无副作用 | 门禁拒绝证据 |
| **P0-8** | 脱敏与扫描演练：用**假口令字符串**验证 `redact()` + 扫描器生效 | 无副作用 | 扫描 PASS |
| **P0-9** | 无写入证明：前后 `tup_inserted/updated/deleted` 零增量（**以元组计数器为准**，`xact_commit` 会因连接计数而变化） | 只读 | 前后对照 |

### 6.3 对既有规格的三处修订（本审查新增）

| 修订 | 原规格 | 问题 | 修订 |
|---|---|---|---|
| **R-A** | `SQL_SCOPE_SPEC` §B P0：`SET pg_stat_statements.track = 'none'`（条件性） | 本环境该扩展**不存在**，`SET` 会**静默成功但无效**（占位变量），给出假通过 | **删除该行**；改为 P0-3 断言"参数不存在 → 通道天然关闭" |
| **R-B** | `AUTH_GATE_SPEC` G-3：`BEGIN READ ONLY` + 三条查询 | **未约束连接路径**。若经 unix socket，会命中 `pg_hba` 规则 1 `local all all trust` → **不校验口令即成功** → **假 PASS** | **新增 G-3a**：必须 `host=127.0.0.1, port=55432`（TCP），并断言 `inet_server_addr() IS NOT NULL`（证明非 unix socket） |
| **R-C** | `AUTH_GATE_SPEC` G-6 输出项 | 未要求输出"是否 TCP"与"命中规则"的判据 | 增加 `TRANSPORT=tcp|unix`、`SERVER_ADDR=<ip>` 两项 |

> **R-B 是本审查最重要的修订。** 若不修，门禁可以在"口令完全错误"的情况下给出 PASS —— 因为它根本没走口令校验路径。

### 6.4 Phase 0 退出条件

全部满足方可进入 Phase 1 授权申请：

- P0-1..P0-9 全 PASS（任何一项 FAIL → `STOP`，不提权、不修复）；
- 元组计数器零增量；
- 前置快照与执行后快照一致；
- 秘密扫描 `TOTAL_HITS=0`；
- 创始人就 D-1..D-4 作出书面裁决。

---

## §7 Q6：Phase 1 唯一允许的数据库写入语句

### 7.1 唯一写语句

```sql
ALTER ROLE gcos_app WITH PASSWORD <SCRAM-SHA-256 验证器字面量>;
```

- `<SCRAM-SHA-256 验证器字面量>` 由 `PQencryptPasswordConn(conn, pwd, "gcos_app", "scram-sha-256")` 在**内存中**生成；
- 该字面量**只**出现在送往服务端的这一条 SQL 文本中；
- 括号内**不得**为：明文口令、`NULL`、空串、md5 值、任何由 SRC-3 派生的值。

### 7.2 明确排除的"近似语句"

| 语句 | 为何禁止 |
|---|---|
| `ALTER ROLE gcos_app PASSWORD NULL` | 会**禁用**该角色口令登录 |
| `ALTER ROLE gcos_app PASSWORD ''` | 空口令**可登录** |
| `ALTER ROLE gcos_app WITH SUPERUSER/BYPASSRLS/...` | 任何非 `PASSWORD` 属性均禁止 |
| `ALTER ROLE gcos_test_app ...` / `... gcos_test_admin ...` | 超范围 |
| `CREATE ROLE` / `DROP ROLE` / `RENAME` | 禁止 |
| `GRANT gcos_app TO gcos_test_app` | `26A R1` 明令禁止 |
| `ALTER SYSTEM` / 改 `pg_hba.conf` / 改 `postgresql.conf` | 禁止 |

### 7.3 完整事务形状（模板，未执行）

```sql
BEGIN;
  SET LOCAL track_activities = off;
  SET LOCAL log_statement = 'none';
  SET LOCAL log_min_error_statement = 'panic';
  SET LOCAL log_min_duration_statement = -1;

  -- G5-a 前置守卫（fail-closed）
  DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='gcos_app') THEN
      RAISE EXCEPTION 'SYNC_PRECONDITION_FAILED: missing' USING ERRCODE='55000';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='gcos_app' AND rolsuper IS TRUE) THEN
      RAISE EXCEPTION 'SYNC_PRECONDITION_FAILED: must stay NOSUPERUSER' USING ERRCODE='55000';
    END IF;
  END $$;

  -- G4 GUC 到位断言（必须用 pg_settings，禁止 current_setting）
  -- 期望：track_activities=off / log_statement=none /
  --       log_min_error_statement=panic / log_min_duration_statement=-1
  SELECT name, setting FROM pg_settings WHERE name IN (...);

  -- == 唯一写语句 ==
  ALTER ROLE gcos_app WITH PASSWORD <verifier>;

  -- G5-c 属性不变式（含 oid 不变 => 未 drop/recreate）
  -- 任何不匹配 => RAISE EXCEPTION => 隐式 ROLLBACK
  DO $$ BEGIN
    IF NOT EXISTS (
      SELECT 1 FROM pg_roles r
       WHERE r.rolname='gcos_app'
         AND r.rolcanlogin IS TRUE AND r.rolsuper IS FALSE
         AND r.rolbypassrls IS FALSE AND r.rolcreatedb IS FALSE
         AND r.rolcreaterole IS FALSE AND r.rolreplication IS FALSE
         AND r.oid = <pre_oid>
         AND r.rolinherit    IS NOT DISTINCT FROM <pre_inherit>
         AND r.rolconnlimit  IS NOT DISTINCT FROM <pre_connlimit>
         AND r.rolvaliduntil IS NOT DISTINCT FROM <pre_validuntil>
    ) THEN
      RAISE EXCEPTION 'SYNC_ATTRIBUTE_INVARIANCE_FAILED' USING ERRCODE='55000';
    END IF;
  END $$;
COMMIT;
```

**为什么 `SET LOCAL` 必须在 `ALTER` 之前**：断言读回、以及 `ALTER` 的文本记录，都发生在语句提交给统计/日志系统之时；顺序颠倒则抑制无效。

**为什么断言也在事务内**：使"写入 + 校验"原子化 —— 不匹配则回滚，**无需读取旧验证器即可恢复**。

---

## §8 Q7：如何在不读取验证器内容的前提下验证同步结果

### 8.1 唯一可靠手段：独立认证门

**原理**：不比较验证器，而是**用目标凭据实际登录一次**。这是唯一既"不读验证器"又"能证明等价"的方法。

| 步骤 | 要求 |
|---|---|
| G-0 | 复用 Harness 同一条凭证链：`loadTestDbEnvFile` → `loadTestDbConfig()` → `appConnectionString`（**不得自造新链**） |
| G-1 | 断言 `config.database === 'gcos_mvp05_s2_test'` |
| **G-3a（新增）** | **必须 TCP**：`host=127.0.0.1`、`port=55432`；并断言 `inet_server_addr() IS NOT NULL` |
| G-3b | `BEGIN READ ONLY`；仅 `current_user` / `current_database()` / `transaction_read_only` / `inet_server_addr()` |
| G-4 | 断言 `current_user='gcos_app'`、`current_database()='gcos_mvp05_s2_test'`、`transaction_read_only='on'` |
| G-5 | 关闭连接（单连接，无池，无重试） |
| G-6 | 仅输出 `GATE_RESULT`、退出码、SQLSTATE 类别、脱敏布尔；**永不**输出连接串/口令/驱动原始错误 |

### 8.2 为什么"必须 TCP"——一个会导致假通过的陷阱

`PHASE-MINUS1` / `ROOT-CAUSE` 已实测 `pg_hba` 共 7 条，其中：

| # | 规则 | 方法 |
|---|---|---|
| 1 | `local all all` | **`trust`** |
| 2 | `host all all 127.0.0.1/32` | `trust` |
| 7 | `host all all all` | `scram-sha-256` |

- 若门禁经 **unix socket**（如 `docker exec psql`）→ 命中规则 1 `trust` → **完全不校验口令即连接成功** → 门禁给出 **PASS**，而实际口令可能是错的。
- 若门禁经**容器内** `127.0.0.1` → 命中规则 2 `trust` → 同样**假通过**。
- 只有经**宿主** `127.0.0.1:55432`（Docker NAT 后源地址为 `172.17.0.1`）→ 落到规则 7 → **真正执行 SCRAM 校验**。

> **因此 `R-B` 修订不是锦上添花，而是门禁有效性的前提。** `AUTH_SMOKE_001` 之所以得到真实的 `28P01`，正因为它走的是 TCP；这一点必须在门禁规格中**固化**，不能依赖实现者的偶然选择。

### 8.3 辅助但**不充分**的手段

| 手段 | 能证明 | 不能证明 |
|---|---|---|
| `rolpassword IS NULL` 布尔判定（U-1 口径） | "有/无验证器" | **不能**证明"与 SRC-2 匹配" |
| `password_encryption` 取值 | 新建口令的默认算法 | 不反映既有存储值 |
| 属性/oid 前后一致 | 未误改属性、未 drop/recreate | 不涉及口令正确性 |

**明确禁止**：读取 `rolpassword` 前缀 / 长度 / 哈希 / 任何片段，或与本地派生值比对。

---

## §9 Q8：任一门禁失败时如何确保不重试、不继续、不扩大授权

### 9.1 结构性保障（不依赖人的自觉）

| 机制 | 实现 |
|---|---|
| **单一入口** | 仅一个可执行入口；无"另一个脚本可以接着跑" |
| **无重试原语** | `pg.Client` / `psycopg2` 均**不内置**重试；代码中**显式禁止** `for`/`while` 重连、禁止 `Pool` 自动重连、禁止 `backoff` |
| **计数断言** | 输出并断言 `CONNECT_CALLS == 1`、`RETRY_COUNT == 0`；非此即 FAIL |
| **非零即失败** | `set -eu` + Python 非零退出；**禁止**把非零解释为"可能成功" |
| **一次性令牌** | `GCOS_SYNC_CONFIRM == <task-id>` 且未过期；执行后写 `.consumed`，二次运行直接拒跑 |
| **状态机** | `PREPARED → EXECUTING → {COMMITTED │ ROLLED_BACK │ UNKNOWN}`；`UNKNOWN` 时**禁止**自动重放 |
| **失败只落证据** | 失败分支**不含**任何"修复"调用（无改密、无改配置、无 GRANT、无重连） |

### 9.2 明确禁止的"补救"清单（写进脚本注释与报告）

- ❌ 回退到 `0001` 的硬编码字面量
- ❌ 改为 `PASSWORD NULL`（会禁用登录）
- ❌ `GRANT gcos_app TO gcos_test_app` 绕过
- ❌ 修改 `pg_hba.conf` 让 `127.0.0.1` 变 `trust`
- ❌ 以 `gcos_test_admin` 提高权限后重试
- ❌ 自动第二次认证尝试
- ❌ 自动重放 `ALTER ROLE`

### 9.3 升级路径

任一门禁 FAIL → 报告 `STOP_REASON` + 证据 → **等待创始人新的书面授权**。授权必须**重新指定**：目标、范围、单次性、令牌。**不得**沿用上一次授权的令牌。

---

## §10 风险与控制矩阵

| # | 风险 | 通道/来源 | 可能性 | 影响 | 控制 | 残余 |
|---|---|---|---|---|---|---|
| R-01 | **空口令写入** | 客户端缺陷 | 低 | **致命**（空口令可登录） | G-0/G-3/G-4 三重拦截 + 服务端禁止 `PASSWORD NULL` | 无（可拦截） |
| R-02 | 验证器由**截断/含 CR** 的值派生 | EOF / CRLF | 中 | 高（无法登录） | G-1 洁净性 + `parseTestDbEnvFile` 字节原样口径 + 已证 `LOADER_VALUE_BYTE_IDENTICAL_TO_RAW` | 低 |
| R-03 | 验证器形态非 SCRAM | 生成缺陷 | 低 | 高 | G-4 正则自检；显式传 `"scram-sha-256"` | 低 |
| R-04 | 写入后**属性被误改** | `ALTER` 拼写错误 | 低 | 高 | 事务内 `ROLE_INVARIANCE` 断言（含 `oid` 不变） | 无（可回滚） |
| R-05 | **验证器入 `pg_stat_activity`** | 统计视图 | **高** | 高 | `SET LOCAL track_activities=off`（已验证可设） | `state='disabled'` 痕迹 |
| R-06 | **验证器入 PG 错误日志**（写入失败时） | `elog` | 中 | 高 | `SET LOCAL log_min_error_statement='panic'` | **审计空白**（需批准） |
| R-07 | 日志经 **Docker `local` 驱动**落宿主机 | 容器运行时 | 中 | 高 | 由 R-06 间接压制 | 非语句类 FATAL 仍可能落盘 |
| R-08 | 验证器入 **WAL / 磁盘 / 备份** | 存储层 | 必然 | 中 | 无 | **不可消除**；备份须同级保密 |
| R-09 | 明文口令入 **SQL 文本**（若选方案 (a)） | `ALTER ... PASSWORD <明文>` | 中 | **致命**（解锁 2 角色） | **选方案 (b)**：只传验证器 | 验证器泄露仅限单角色 |
| R-10 | **门禁假通过**（走 unix socket / `127.0.0.1` trust） | `pg_hba` 规则 1/2 | **高**（若未修订） | **致命**（误判成功） | **R-B/G-3a**：强制 TCP + `inet_server_addr() IS NOT NULL` | 无（可拦截） |
| R-11 | 自动重试导致重复写入 | 代码逻辑 | 中 | 中 | 无重试原语 + 计数断言 + 一次性令牌 | 低 |
| R-12 | 抑制 GUC **静默无效**（占位变量） | `pg_stat_statements` 不存在 | **高** | 中（假通过） | **R-A**：删除该断言；一律用 `pg_settings` 判存在 | 无（可拦截） |
| R-13 | **SRC-3 字面量长期驻留源码** | `0001_auth_tenant.sql:14` | 已发生 | **高** | 同步后自动失效；源码清理需单独授权 | 仓库读者在同步前均可登录 |
| R-14 | **单源口令解锁双角色**（`gcos_app` + `gcos_test_app`） | 设计选择 | 必然 | 中 | 需创始人裁决（D-2） | 影响面扩大 |
| R-15 | 依赖安装引入供应链风险 | `psycopg2-binary` | 中 | 中 | 独立 venv + `--require-hashes` + `--no-deps` + `--only-binary` + 固定 SHA | 低 |

---

## §11 Phase 0 / Phase 1 分离执行计划

### 11.1 阶段总览

| 阶段 | 是否触碰秘密 | 是否写入 | 前置授权 | 可回滚性 |
|---|---|---|---|---|
| **Phase -1**（已完成） | 否 | 否 | 已授权 | 只读 |
| **Phase 0**（待授权） | 否（仅用假值演练） | **否** | 需新授权（含 D-1..D-4 裁决） | 事务回滚 / 无副作用 |
| **Phase 1**（待授权） | **是**（内存中） | **是**（1 条） | 需独立新授权 + 一次性令牌 | 事务回滚（COMMIT 前）|
| **AUTH GATE**（待授权） | 是（复用 SRC-2） | 否 | 需独立新授权 | 只读 |
| CART-T1 / T1–T12 | — | — | **另需独立授权** | — |

### 11.2 Phase 0 详细（9 项，见 §6.2）

- 时长：单次会话即可
- 产出：`PHASE0.stdout/stderr`、GUC 快照、pre 角色快照、门禁拒绝证据、扫描结果、前后元组计数器
- 退出条件：§6.4 全满足 + D-1..D-4 已裁决

### 11.3 Phase 1 详细

| 步 | 动作 | 失败语义 |
|---|---|---|
| 1 | 一次性令牌校验（`GCOS_SYNC_CONFIRM`） | 无/已用 → 拒跑，退出码 2 |
| 2 | `loadTestDbEnvFile(db.env, 专用对象)` + G-0/G-1/G-3 校验 | 任一失败 → 中止（**不连接**） |
| 3 | 以管理凭据建**短连接**（仅用于生成验证器） | 失败 → 中止，`RETRY=0` |
| 4 | `PQencryptPasswordConn(conn, pwd, 'gcos_app', 'scram-sha-256')` + G-4 正则自检 | 失败 → 中止，验证器丢弃 |
| 5 | 断开生成连接，**清除明文引用** | — |
| 6 | 以管理凭据建**执行连接**，跑 §7.3 事务 | 任一断言失败 → `ROLLBACK` |
| 7 | 断言 `COMMITTED` + 输出属性快照 | — |
| 8 | 写 `.consumed` 令牌标记 | — |
| 9 | 脱敏 + 扫描 + 落证据 | — |

> **注意步骤 3/6 是两条连接**：一条只用于生成（不执行 SQL），一条只用于执行（不接触明文）。这样"明文"与"SQL 执行"在进程内也是分离的，减小误打印面。

### 11.4 明确不做

- 不做自动重试（任何阶段）
- 不做失败后自动重放
- 不做 CART-T1（需另一授权）
- 不改任何配置 / `pg_hba` / 日志设置（`SET LOCAL` 除外，且自动随事务消失）
- 不清理 SRC-3 源码（需另一授权）

---

## §12 新增发现与取证事件披露

### 12.1 取证事件（必须披露）

**事件**：本审查在执行"检索 `gcos_app` 角色创建位置"的宽泛 `grep` 时，匹配到 `infrastructure/db/0001_auth_tenant.sql:14`，该行**原样包含** `gcos_app` 的硬编码口令字面量，因此该字面量**被打印到本次会话记录中**。

| 项目 | 说明 |
|---|---|
| 性质 | **取证操作失误**（未预先限定输出范围），非任务授权的"读取明文" |
| 是否写入交付文件 | **否**。本报告及所有证据文件仅以 `SRC-3` / `<REDACTED>` 指代，未复现该值 |
| 该值的属性 | **仓库内静态字面量**（`0001_auth_tenant.sql` 已入库），非仅存于受保护 env 目录 |
| 处置建议 | ① 视为**已泄露**（仓库读者本即可见）；② 本次同步完成即令其**失效**（验证器被替换）；③ 源码清理需**单独授权**（本任务禁止改源码）；④ 该会话记录不应外发 |

**该事件的正面价值**：它把 `AUTH-ROOT-CAUSE` 的推断（"验证器非由 `APP_PASSWORD` 生成"）升级为有静态机制支撑的结论，并暴露了一个独立的**P0 级配置缺陷**。

### 12.2 新增发现

| 编号 | 发现 | 等级 | 建议 |
|---|---|---|---|
| **F-1** | `gcos_app` 硬编码口令驻留源码（`0001_auth_tenant.sql:14`），且守卫 `IF NOT EXISTS` **永不轮换** | **P0** | 同步后失效；源码清理单独授权（改为 `PASSWORD NULL` + 强制首次设置，或改为无口令由外部注入） |
| **F-2** | `APP_PASSWORD` 同时是 `gcos_test_app` 与目标 `gcos_app` 的口令 → **单口令双角色** | P1 | 创始人裁决（D-2）；若不接受，需引入 SRC-5 独立来源（会破坏 I-1 单源不变式，须重设计） |
| **F-3** | 认证门若走 unix socket / 容器内 `127.0.0.1`，会命中 `trust` 规则**假通过** | **P0**（若未修订） | 采纳 **R-B/G-3a** |
| **F-4** | `pg_stat_statements` 在本环境不存在，其抑制语句为**空操作且静默成功** | P1 | 采纳 **R-A** |
| **F-5** | Docker 日志驱动为 `local`，日志落宿主机持久化；`logging_collector=off` 不等于无日志 | P1 | PG 侧压制（`log_min_error_statement='panic'`）；宿主采集链路待核验 |
| **F-6** | 验证器必然进 WAL 与备份包 | P2 | 备份介质按同等敏感度管理；备份保留策略需评审 |

---

## §13 未解决问题

| 编号 | 未解问题 | 为何未解 | 解除条件 |
|---|---|---|---|
| N-1 | 库内验证器是否**确实**派生自 SRC-3 | 需读 `rolpassword`（禁止） | 创始人授权"仅判定格式类别"或"仅与本地派生值做布尔比对" |
| N-2 | `APP_PASSWORD` 是否为运维期望值（而非历史遗留） | 需运维/业务确认 | 书面确认 |
| N-3 | `gcos_test_app` 是否必须与 `gcos_app` 共用同一口令 | 设计选择（D-2） | 创始人裁决 |
| N-4 | 宿主是否存在日志采集代理 | 本层不可见 | 运维书面确认 / 宿主进程只读核验 |
| N-5 | Docker `local` 驱动的 `max-size`/`max-file` 实际值 | `LogConfig.Config` 为空（用默认值） | 只读检查 `docker info` 全量日志参数 |
| N-6 | 生产环境是否预加载 `pg_stat_statements` / 是否有 pgaudit | 仅测试库已核验 | 对生产执行 Phase -1 同口径核验 |
| N-7 | 备份包中是否含 `pg_authid` 与 WAL（含验证器） | 未检查备份内容构成 | 只读检查备份包文件清单 |
| N-8 | `psycopg2-binary` 安装是否获准（D-4） | 需授权 | 创始人裁决 |

---

## §14 输入与交付文件 SHA-256

完整清单见 `GCOS_MVP05_S2_CREDENTIAL_SYNC_FINAL_PREPARATION_SHA256.csv`，含 `ROLE=input|deliverable` 两列。

### 14.1 输入（静态审查依据）

| 文件 | SHA-256 |
|---|---|
| `GCOS_MVP05_S2_S2B_TECHNICAL_VERIFICATION_REPORT.md` | `6dd8610ec237d847c660bf6d5e3d47af56ee664d79d43f5912d092adc7ca1b42` |
| `GCOS_MVP05_S2_GUC_MITIGATION_VERIFICATION_REPORT.md` | `e13ba3765df6c9a444dc08e169825bbf43de8a7a0a543b18a5dcc46a6cbd3b07` |
| `GCOS_MVP05_S2_PHASE_MINUS1_READONLY_VERIFICATION_REPORT.md` | `97ef28f03b663df9d4f307738c08e7dffe1f88a77b4e915bb146fe36d7d36cbe` |
| `GCOS_S2_LIBPQ_BINDING_FEASIBILITY_REPORT.md` | `a36f1ed715137b6b0b43d10781b0eac2380c2c2b9758006f9c2bde3382911841` |
| `GCOS_S2_LIBPQ_IMPLEMENTATION_RECOMMENDATION.md` | `021fadfcf4ec2e8a4c58eef3e81659072cb98098d9641d55ce534d3bf101f0ba` |
| `GCOS_MVP05_S2_GCOS_APP_AUTH_SMOKE_001_REPORT.md` | `e20c60ae9e871437c0f8785cc2ba703891214dd6f5eb9bb531dac0c3795e52e8` |
| `GCOS_MVP05_S2_GCOS_APP_AUTH_ROOT_CAUSE_READONLY_REPORT.md` | `9116fb65bd9ad3992ce7f18a5e67741c1a3436bbaf4b45e528a398cc1396bb00` |
| `CREDENTIAL_SOURCE_SYNC_MAP.txt` | `2d31fda92e8f6d95e4a039aaf3927ce10b0350e4e738dbb52658ffc66929715c` |
| `AUTH_GATE_SPEC.txt` | `c96bb1505ccf6edc8e4974ccc56ac46f3474fedd7c3f1ee59968849a986d4566` |
| `SQL_SCOPE_SPEC.txt` | `08b6e728772b769712c5c7cc2f2b38a64ce651fe2f0006fed3dc213c8a8ba3ce` |
| `ROLE_INVARIANCE_SPEC.txt` | `12f3d226da0e70c43b697c5e4efb1f07f2346e49767ee58e2267625e5e0f7599` |
| `infrastructure/db/0001_auth_tenant.sql` | `fd4dbfb266618d08f238768fd93e2a5a3085a9daccd44870766d54763ddaa87d` |
| `01-create-test-role-db.sh` | `152bfd5e8bcbb6cfe8a61a62e7a7cb57efe05e617966cb18098fa90f193403fc` |
| `apps/api/src/db/test-db.config.ts` | `49128b3db2674c3a2afcf7e5e26f94603c82c0ab562e3e74d934a29aaac50fcd` |

> `db.env` **有意不纳入**哈希清单：其内容为秘密载体，对其求哈希虽不泄露明文，但会把"秘密文件指纹"写入交付物，且该清单可能进入备份与分享链路。以"路径 + 键名 + 长度"（已由 `ENV_DIR_METADATA` 记录）代替。

### 14.2 交付

见同名 CSV 的 `deliverable` 行（本报告自身亦在其中，故此处不复列，避免自引用）。

---

## §15 状态与停止声明

**最终状态：`PARTIAL — PLAN COMPLETE, EXECUTION GATES UNRESOLVED`**

**为何是 `PARTIAL` 而非 `PASS`**：审查本身已完整覆盖全部八个必答问题，计划、矩阵、回滚与暴露路径均已成形；但下列**执行门禁仍未闭合**，使该计划**不具备直接批准执行的条件**：

1. **D-1** SRC-3 源码硬编码字面量仍在（P0 发现 F-1）；
2. **D-2** 单口令解锁双角色（F-2）需裁决；
3. **D-3** 审计空白需批准；
4. **D-4** `psycopg2` 安装需批准（否则只能走暴露更大的降级路径）；
5. **N-1** 库内验证器来源仍不可证（禁止读取）；
6. `GUC MITIGATION` 仍为 `PARTIAL`，`S2-B` 仍为 `BLOCKED` —— 本方案是**在其约束下的最优可行路径**，不是"零暴露"方案。

**为何不是 `BLOCKED`**：审查未因安全或环境门禁失败而中断；全部必答问题均已给出结论与可执行计划，仅执行侧待授权。

**本报告不授予**：数据库写入、密码同步、配置修改、认证尝试、依赖安装、源码清理。

**审查结束，立即停止，等待创始人就 D-1..D-4 作出裁决。** 未经新的书面授权，不得进入 Phase 0、Phase 1、AUTH GATE、CART-T1 或 T1–T12。
