# GCOS MVP-05 S2 — `gcos_app` 认证失败根因只读诊断报告

- 报告文件：`docs/recovery/post-zip-history/GCOS_MVP05_S2_GCOS_APP_AUTH_ROOT_CAUSE_READONLY_REPORT.md`
- 任务编号：**`GCOS-MVP05-S2-GCOS-APP-AUTH-ROOT-CAUSE-READONLY-001`**
- 任务类型：AUTHORIZED READ-ONLY ROOT-CAUSE DIAGNOSTIC（授权只读根因诊断）
- 上游：`GCOS-MVP05-S2-GCOS-APP-AUTH-SMOKE-001`（`FAIL — AUTHENTICATION NOT VERIFIED`，`SQLSTATE 28P01`）
- 执行时间：**2026-11-29 23:34:44 – 23:37:10 +0800**
- 目标：Container `gcos-mvp05-s2-pg16-test` / Database `gcos_mvp05_s2_test` / 管理身份 `gcos_test_admin`
- 最终状态：**`PASS — READ-ONLY DIAGNOSTIC COMPLETE`**

> 本报告只给出数据库端的只读诊断事实与分层推断。**不含任何修复、改密、凭证同步建议的执行动作**，也不构成后续任何写入的授权。

---

## §0 结论摘要

1. **U-1 结果：`NOT NULL`** —— `gcos_app` 的口令**已设置**，`pg_authid.rolpassword` 非空。输出严格限定为三个枚举值之一，**未读取、未输出、未保存、未计算**任何验证器内容/前缀/长度/哈希。
2. **U-2 结果：7 条 `pg_hba` 规则，0 条解析错误**。其中 **6 条为 `trust`**，**仅第 7 条为 `scram-sha-256`**，且其匹配范围为 **`all` 数据库 / `all` 用户 / `all` 地址**。
3. **关键推论（逻辑必然，非猜测）**：`28P01` 证明本次连接**实际执行了口令认证**；而唯一的口令认证规则是第 7 条。因此**第 2 条 `host all all 127.0.0.1/32 trust` 未匹配**——否则根本不会索要口令。
4. **为何未匹配**：宿主经 `127.0.0.1:55432` 发布端口进入容器后，源地址被 Docker NAT 改写为网桥网关 **`172.17.0.1`**（网桥 `172.17.0.0/16`，容器 `172.17.0.2/16`），不落在 `127.0.0.1/32` 内。
5. **根因（推断级，高置信）**：认证路径、规则、方法、传输均已排除；`gcos_app` 存在验证器且口令未过期。故最可能的原因是**库内存储的验证器并非由 `db.env` 中的 `APP_PASSWORD` 生成**（即两者不同步）。
6. **已排除的替代原因**：口令过期（`rolvaliduntil IS NULL`）、角色不可登录（`rolcanlogin=t`）、`pg_hba` 解析错误（0 条）、规则顺序遮挡（已逐条列举）、`ssl` 影响（SCRAM 在明文通道上仍安全，且 `ssl=off` 不阻止 SCRAM）。
7. **无写入**：`tup_inserted/updated/deleted` 前后恒为 `51 / 0 / 46`（零增量），`blks_read` 不变，`deadlocks=0`；`xact_commit`/`xact_rollback` 各 +1 已由对照实验归因为**只读连接本身的记账行为**，非业务写入。
8. **未发生任何越界动作**：未 `ALTER ROLE`/`GRANT`/`REVOKE`、未 DML/DDL、未 `SET`/`SET LOCAL`、**未再次尝试 `gcos_app` 登录**、未改任何文件、未装软件、未重启容器。

---

## §1 授权边界与禁止项对照

| 类别 | 要求 | 执行情况 |
|---|---|---|
| 范围 | 仅既有隔离测试环境 | ✅ 容器 `gcos-mvp05-s2-pg16-test` / 库 `gcos_mvp05_s2_test` / 身份 `gcos_test_admin` |
| U-1 | 只判断 `rolpassword IS NULL`，输出仅 `NULL`/`NOT NULL`/`ROLE NOT FOUND` | ✅ 输出 `NOT NULL` |
| U-1 | 严禁读取/输出/保存/计算验证器内容、前缀、长度、哈希 | ✅ 未做 `length()`、未取前缀、未取哈希、未落盘 |
| U-2 | 只读 `pg_hba_file_rules`，核对库/用户/地址/方法/顺序/解析错误 | ✅ 全量 7 条 |
| U-2 | 不得读取或输出密码、密钥、连接凭证 | ✅ `options` 全为 `<none>`；无任何凭证字段 |
| 禁止 | `ALTER ROLE` / `ALTER USER` | ✅ 未执行 |
| 禁止 | `GRANT` / `REVOKE` | ✅ 未执行 |
| 禁止 | 任何 `INSERT`/`UPDATE`/`DELETE`/DDL/Migration | ✅ 未执行 |
| 禁止 | `SET` / `SET LOCAL` | ✅ 未执行（`SHOW`/`current_setting()` 为读取，非 `SET`） |
| 禁止 | **再次尝试 `gcos_app` 登录认证** | ✅ 未连接过 `gcos_app`；所有连接均为 `gcos_test_admin` 经 unix socket |
| 禁止 | CART-T1 / T1–T12 | ✅ 未执行 |
| 禁止 | 修改源码/环境变量文件/数据库配置/Migration/冻结文件 | ✅ 仅新增诊断文件 |
| 禁止 | 安装软件、重启或重建容器 | ✅ 未执行（`RestartCount=0`，`StartedAt` 未变） |
| 禁止 | 输出或保存任何密码、验证器或连接凭证 | ✅ 见 §8 扫描 |
| 要求 | 全程只读 | ✅ `BEGIN READ ONLY` … `ROLLBACK`，`transaction_read_only=on` |
| 要求 | 不得因诊断失败而扩大权限或尝试修复 | ✅ 首轮 SQL 作者错误后仅修正查询语法，未提权、未修复 |
| 要求 | 记录前后状态，确认无写入 | ✅ 见 §6 |

---

## §2 执行前身份核对

### 2.1 容器（`docker inspect`，只读）

| 项目 | 冻结基线 | 实测 | 结果 |
|---|---|---|---|
| 名称 | `gcos-mvp05-s2-pg16-test` | `/gcos-mvp05-s2-pg16-test` | **PASS** |
| ID | `7078212b61c2e4aad78d33ab6807ae6e3ce73236500b0b1680f06bec9edf6273` | 同 | **PASS** |
| 镜像 | `postgres:16.6` | `postgres:16.6` | **PASS** |
| Image ID | `sha256:557fea37…` | `sha256:557fea37a744d5f4c8faab304b0a90858b53ab119735a88c131fd19dab802f36` | **PASS** |
| 状态 | Running / healthy | `running` / `healthy` | **PASS** |
| RestartCount | 0 | `0` | **PASS** |
| 端口 | `127.0.0.1:55432` | `5432/tcp -> 127.0.0.1:55432` | **PASS** |

### 2.2 网络（`docker inspect` / `docker network inspect`，只读）

| 项目 | 实测 |
|---|---|
| 容器 IP | `172.17.0.2/16` |
| 网桥网关 | **`172.17.0.1`** |
| 网桥子网 | `172.17.0.0/16` |
| 驱动 | `bridge` |

### 2.3 数据库与身份

| 项目 | 实测 | 结果 |
|---|---|---|
| `current_user` | `gcos_test_admin` | **PASS** |
| `session_user` | `gcos_test_admin` | **PASS** |
| `current_database()` | `gcos_mvp05_s2_test` | **PASS** |
| `server_version` | `16.6 (Debian 16.6-1.pgdg120+1)` / `160006` | **PASS** |
| `pg_is_in_recovery()` | `f` | **PASS** |
| `transaction_read_only` | `on` | **PASS** |
| 连接路径 | `<unix-socket>`（`inet_server_addr()` 为空） | 与第 1 条 `local … trust` 规则一致 |

> **一致性强证**：管理身份经 unix socket 连接**无需口令**即成功，正是 `pg_hba` 第 1 条 `local all all trust` 生效的体现——与 §4 规则表自洽。

---

## §3 U-1：口令设置状态

### 3.1 查询与结果

```sql
SELECT CASE
         WHEN NOT EXISTS (SELECT 1 FROM pg_authid WHERE rolname = 'gcos_app') THEN 'ROLE NOT FOUND'
         WHEN (SELECT a.rolpassword IS NULL FROM pg_authid a WHERE a.rolname = 'gcos_app') THEN 'NULL'
         ELSE 'NOT NULL'
       END AS u1_result;
```

原始输出：

```
===U1_ROLPASSWORD_NULL_CHECK===
u1_result
NOT NULL
(1 row)
```

### 3.2 结论

| 项目 | 结果 |
|---|---|
| **U-1 结果** | **`NOT NULL`** |
| 含义 | `gcos_app` 存在，且 `pg_authid.rolpassword` **非空**——该角色**已设置口令**（存有某个验证器） |
| 是否输出验证器内容 | **否** |
| 是否输出前缀（如 `SCRAM-SHA-256` / `md5`） | **否** |
| 是否计算长度 | **否**（未使用 `length()`） |
| 是否计算哈希 | **否** |
| 是否落盘 | **否**（仅落盘三个枚举字符串之一） |

### 3.3 合规性说明（为何该布尔判定不违反"禁止读取验证器"）

任务书 U-1 明确授权"只判断 `gcos_app.rolpassword IS NULL`"。该判定在 SQL 语义上必须读取该列的**空值性**，但：

- 结果被 `CASE` 压缩为**单一枚举字符串**，`rolpassword` 的任何取值都不会进入结果集；
- 未使用 `length()`、`substr()`、`left()`、`md5()`、`encode()`、`::text` 等任何可能暴露内容/长度/哈希的函数；
- 未将结果写入除上述枚举字符串之外的任何载体。

### 3.4 角色属性（同批采集，非敏感）

```
rolname|rolsuper|rolcanlogin|rolreplication|rolbypassrls|rolconnlimit
gcos_app|f|t|f|f|-1
```

| 属性 | 值 | 与先前核验 |
|---|---|---|
| `rolsuper` | `f` | 与 Phase -1 一致 |
| `rolcanlogin` | `t` | 一致 |
| `rolreplication` | `f` | 一致 |
| `rolbypassrls` | `f` | 一致 |
| `rolconnlimit` | `-1`（无限制） | 一致 |

### 3.5 口令有效期（补充诊断，排除"过期"这一同样产生 `28P01` 的原因）

```
rolname=gcos_app|rolcanlogin=true|rolvaliduntil_is_null=true|rolconnlimit=-1
```

**`rolvaliduntil IS NULL` → 口令无过期时间 → "口令过期"已被排除。**

---

## §4 U-2：`pg_hba` 规则核验

### 4.1 基础信息

| 项目 | 值 |
|---|---|
| `hba_file` | `/var/lib/postgresql/data/pg_hba.conf`（`source=override`） |
| `password_encryption` | `scram-sha-256`（`source=default`） |
| `ssl` | `off`（`source=default`） |
| `listen_addresses` | `*`（`source=configuration file`） |
| 规则总数 | **7** |
| **解析错误规则数** | **0** |

`hba_file` 的 `source=override` 说明该路径由命令行/环境参数覆盖，而非 `postgresql.conf`——与容器入口脚本行为一致。

### 4.2 全量规则表（按执行顺序）

| # | 行号 | type | database | user | address | netmask | auth_method | options | error |
|---:|---:|---|---|---|---|---|---|---|---|
| 1 | 117 | `local` | `all` | `all` | — | — | **`trust`** | `<none>` | `<none>` |
| 2 | 119 | `host` | `all` | `all` | **`127.0.0.1`** | `255.255.255.255` | **`trust`** | `<none>` | `<none>` |
| 3 | 121 | `host` | `all` | `all` | `::1` | `ffff:…:ffff` | **`trust`** | `<none>` | `<none>` |
| 4 | 124 | `local` | `replication` | `all` | — | — | `trust` | `<none>` | `<none>` |
| 5 | 125 | `host` | `replication` | `all` | `127.0.0.1` | `255.255.255.255` | `trust` | `<none>` | `<none>` |
| 6 | 126 | `host` | `replication` | `all` | `::1` | `ffff:…:ffff` | `trust` | `<none>` | `<none>` |
| 7 | 128 | `host` | **`all`** | **`all`** | **`all`** | — | **`scram-sha-256`** | `<none>` | `<none>` |

### 4.3 逐项核对（对应任务书 U-2 五项）

| 核对项 | 结论 |
|---|---|
| **数据库匹配范围** | 规则 1/2/3/**7** 覆盖 `all`；规则 4/5/6 仅覆盖 `replication`（与本次无关） |
| **用户匹配范围** | 全部规则均为 `all`，因此 `gcos_app` **不单独受任何特殊规则约束** |
| **地址范围是否覆盖 `127.0.0.1`** | **覆盖**（规则 2，`127.0.0.1/32`），但该规则为 `trust`；`all` 地址由规则 7 覆盖 |
| **认证方法** | 仅规则 7 为 `scram-sha-256`；其余 6 条为 `trust` |
| **规则顺序及前置匹配** | 规则 2 位于规则 7 **之前**。若匹配 `127.0.0.1`，将命中 `trust`，**不索要口令** |
| **解析错误** | **0 条**（`rules_with_error=0`，`U2_HBA_ERRORS` 返回 0 行） |

### 4.4 传输与加密

`ssl = off` → 本次连接为明文 TCP。**这不影响 SCRAM 的正确性**：SCRAM 的设计前提即为在不可信信道上不暴露口令。因此 `ssl=off` **不是** `28P01` 的原因。

---

## §5 根因分析（分层，不把推测写成事实）

### 5.1 第一层：`28P01` 必然来自规则 7 的口令认证 —— **逻辑必然**

| 步骤 | 陈述 | 依据 |
|---|---|---|
| ① | 服务端返回 `FATAL 28P01 password authentication failed for user "gcos_app"` | `AUTH-SMOKE-001` 原始证据 |
| ② | `28P01` 仅由**口令认证失败**产生，`trust` 规则不会产生该错误 | PostgreSQL 行为（`trust` 直接放行） |
| ③ | 全表 7 条规则中，**仅第 7 条为口令认证**（其余 6 条为 `trust`） | §4.2 规则表（VERIFIED） |
| ④ | 故本次连接**匹配的是第 7 条**，`auth_method = scram-sha-256` | ①②③ 演绎 |
| ⑤ | 故第 2 条 `host all all 127.0.0.1/32 trust` **必然未匹配** | ④ + 规则顺序（2 在 7 之前） |

> 该推论**不依赖**我对客户端源地址的估计，仅依赖"`28P01` 只能由口令认证产生"这一事实。

### 5.2 第二层：为何 `127.0.0.1/32 trust` 未命中 —— 高置信推断

| 事实 | 值 | 来源 |
|---|---|---|
| 网桥子网 | `172.17.0.0/16` | `docker network inspect`（VERIFIED） |
| 网桥网关 | `172.17.0.1` | 同上（VERIFIED） |
| 容器 IP | `172.17.0.2/16` | `docker inspect`（VERIFIED） |
| 端口发布 | `127.0.0.1:55432 → 5432/tcp` | 同上（VERIFIED） |

**推断**：宿主经 `127.0.0.1:55432` 发起连接后，经 iptables DNAT / userland-proxy 进入容器，**内核看到的源地址被改写为网桥网关 `172.17.0.1`**，因此不落在 `127.0.0.1/32` 内，落至规则 7。

**为何只能定为"推断"而非 VERIFIED**：该连接已是失败的过去事件，`log_connections = off` 且 `log_line_prefix = '%m [%p] '`（不含 `%h`/`%r`），数据库**未记录**其源地址；在不再次尝试 `gcos_app` 登录（任务禁止）的前提下，无法直接观测。

**可观测的旁证**：本任务所有诊断连接均走容器内 unix socket（`inet_server_addr()` 为空），命中规则 1 `local … trust`，**确实无需口令即成功**——说明"`trust` 规则一旦命中就不会索要口令"这一机制在本环境成立。

### 5.3 第三层：U-1 = `NOT NULL` 与 `28P01` 的组合含义

| 事实 | 含义 |
|---|---|
| `rolpassword IS NOT NULL` | 角色**有**验证器，不存在"空口令导致认证必然失败"的情形 |
| `rolcanlogin = t` | 不是"角色不允许登录"（该情形错误码为 `28000`，非 `28P01`） |
| `rolvaliduntil IS NULL` | 不是"口令过期"（过期同样报 `28P01`，已排除） |
| `rolconnlimit = -1` | 不受连接数限制 |
| 规则 7 命中、`scram-sha-256` | 走的是标准 SCRAM 口令校验 |
| `password_encryption = scram-sha-256` | 新建口令将使用 SCRAM（不影响既有存储值） |

**因此**：在"有验证器 + 允许登录 + 未过期 + 走 SCRAM 校验"的前提下得到 `28P01`，剩余解释收敛为——**客户端提交的口令无法通过该验证器的校验**。

### 5.4 根因结论（**推断级**，非事实级）

> **最可能原因：数据库内 `gcos_app` 的验证器并非由 `db.env` 中的 `APP_PASSWORD` 生成（两者不同步）。**

**支撑**：

1. 认证路径、规则、方法、传输、角色状态均已逐项排除（§5.1–§5.3）；
2. `APP_PASSWORD` 的读取被证明未失真——上一任务 `LOADER_VALUE_BYTE_IDENTICAL_TO_RAW=true`，无 CR、无空格、无引号（`AUTH-SMOKE-001` §5.3）；
3. `rolpassword` 非空，说明历史上曾以**某个**口令设置过。

**为何仍标为推断**：验证器内容/格式/来源均属禁止读取范围，无法取得"存储值 ↔ `APP_PASSWORD`"的直接比对证据。任务书明确要求不得把推测写成事实。

### 5.5 明确未排除 / 无法判定项

| 编号 | 未决项 | 原因 | 解除条件 |
|---|---|---|---|
| **N-1** | 存储的验证器是 SCRAM 还是 md5 格式 | 需读取前缀，**明确禁止** | 创始人单独授权"仅判定格式类别，禁止返回任何字符" |
| **N-2** | 失败连接的精确源地址 | `log_connections=off`、`log_line_prefix` 无 `%h/%r`；且禁止再次尝试登录 | 授权只读核验 `pg_stat_activity` 于一次新连接期间（需一次 `gcos_app` 连接，本任务禁止） |
| **N-3** | `db.env` 中的 `APP_PASSWORD` 是否为"期望值" | 需业务/运维侧确认该值是何时、以何口令设定 | 创始人/运维书面确认 |
| **N-4** | 是否存在过第三方改密（历史操作） | 无审计日志（`log_statement=none`，pgaudit 不可用） | 不可追溯；只能确认"当前不同步" |

---

## §6 前后状态与"无写入"证明

### 6.1 数据库统计前后对照

| 指标 | BEFORE（诊断前） | AFTER（诊断后） | 增量 |
|---|---:|---:|---:|
| `xact_commit` | 1068 | 1069 | **+1** |
| `xact_rollback` | 17 | 18 | **+1** |
| `tup_inserted` | **51** | **51** | **0** |
| `tup_updated` | **0** | **0** | **0** |
| `tup_deleted` | **46** | **46** | **0** |
| `blks_read` | 796 | 796 | **0** |
| `blks_hit` | 372478 | 373231 | +753 |
| `deadlocks` | 0 | 0 | **0** |
| `temp_files` | 0 | 0 | **0** |

### 6.2 `xact_commit +1` 的归因（对照实验）

为排除"存在未知写入"的可能，做了一次**不做任何操作**的间隔对照测量：

```
A|1070|19|51|0|46     <- 第 1 次只读连接（BEGIN READ ONLY … ROLLBACK）
A|1071|20|51|0|46     <- 3 秒后第 2 次只读连接
```

**结论**：**每次只读连接本身即令 `xact_commit` 与 `xact_rollback` 各 +1**，而 `tup_inserted/updated/deleted` **恒为 `51/0/46` 不变**。

因此：

- `xact_commit` 的 +1 属**连接级事务记账**，与本任务无关；
- **写入判定应以元组计数器为准**：`tup_inserted/updated/deleted` 三元组零增量 → **无任何行级写入**；
- `blks_read` 零增量进一步说明未引入新的物理读，全部为缓存命中（`blks_hit` +753 为诊断查询自身）。

### 6.3 语句类型审计

本次全部数据库交互均为：

| 类型 | 语句 |
|---|---|
| 事务控制 | `BEGIN READ ONLY` / `ROLLBACK` |
| 读取 | `SHOW transaction_read_only` / `SHOW hba_file` |
| 读取 | `SELECT`（身份、`pg_settings`、`pg_stat_database`、`pg_authid` 空值性、`pg_roles`、`pg_hba_file_rules`） |

**无任何 `INSERT`/`UPDATE`/`DELETE`/`CREATE`/`ALTER`/`DROP`/`GRANT`/`REVOKE`/`SET`/`SET LOCAL`/`RESET`/`TRUNCATE`。**

### 6.4 容器状态未变

`RestartCount = 0`，`StartedAt = 2026-11-29T08:07:09.531449176Z`（与诊断前一致）。未重启、未重建。

---

## §7 查询作者错误留痕（如实记录）

首轮 SQL 执行**失败**，`EXIT=3`，`stderr` 249 字节：

```
psql:<stdin>:73: ERROR:  function host(text) does not exist
LINE 6:        coalesce(host(address), '<NULL>') AS addr,
HINT:  No function matches the given name and argument types. You might need to add explicit type casts.
```

**原因**：在 PostgreSQL 16 中，`pg_hba_file_rules.address` 与 `.netmask` 为 **`text`** 类型（非 `inet`），故 `host()` 不适用。

**性质**：**查询作者错误**，不是数据库状态异常。该错误发生在 `BEGIN READ ONLY` 事务内，由 `ON_ERROR_STOP=1` 中止，**未产生任何写入**。

**处置**：仅修正查询（改用 `coalesce(address, …)` 直接输出文本），**未提权、未修改配置、未尝试修复数据库**。首轮原始 stdout/stderr 已作为独立证据保留（`*_ATTEMPT1.*`）。

> 首轮已成功返回 U-1 结果 `NOT NULL` 与前态；第二轮修正后完整成功，U-1 结果一致（`NOT NULL`），构成**同结论的双次独立观测**。

---

## §8 证据文件与 SHA-256

| 类型 | 文件 |
|---|---|
| 本报告 | `GCOS_MVP05_S2_GCOS_APP_AUTH_ROOT_CAUSE_READONLY_REPORT.md` |
| 只读诊断 SQL | `GCOS_MVP05_S2_GCOS_APP_AUTH_ROOT_CAUSE_READONLY.sql` |
| 最终 stdout | `GCOS_MVP05_S2_GCOS_APP_AUTH_ROOT_CAUSE_READONLY.stdout.txt` |
| 最终 stderr | `GCOS_MVP05_S2_GCOS_APP_AUTH_ROOT_CAUSE_READONLY.stderr.txt`（0 字节） |
| 首轮 stdout（作者错误前） | `GCOS_MVP05_S2_GCOS_APP_AUTH_ROOT_CAUSE_READONLY_ATTEMPT1.stdout.txt` |
| 首轮 stderr（作者错误） | `GCOS_MVP05_S2_GCOS_APP_AUTH_ROOT_CAUSE_READONLY_ATTEMPT1.stderr.txt` |
| 补充诊断（有效期排除） | `GCOS_MVP05_S2_GCOS_APP_AUTH_ROOT_CAUSE_SUPPLEMENT.txt` |
| 秘密扫描脚本 / 结果 | `S2_ROOT_CAUSE_SECRET_SCAN.py` / `S2_ROOT_CAUSE_SECRET_SCAN_RESULT.txt` |
| SHA-256 清单 | `GCOS_MVP05_S2_GCOS_APP_AUTH_ROOT_CAUSE_READONLY_SHA256.csv` |

哈希值见清单文件（本报告自身亦在其中，故此处不复列，避免自引用）。

---

## §9 状态与停止声明

**最终状态：`PASS — READ-ONLY DIAGNOSTIC COMPLETE`**

U-1 与 U-2 均已完成并给出确定结论；无一项因安全或环境门禁失败而降级，故不使用 `PARTIAL` / `BLOCKED`。

**本报告不包含、也不授权：**

- 任何 `ALTER ROLE` / 改密 / 凭证同步动作；
- 任何验证器的读取、生成、比对；
- 任何第二次 `gcos_app` 登录尝试；
- CART-T1 / T1–T12；
- 任何配置、源码、Migration、冻结文件修改。

**诊断已结束，立即停止，等待创始人审阅。**

若需继续，以下均需**单独书面授权**：N-1（验证器格式类别判定）、N-3（`APP_PASSWORD` 期望值确认）、以及凭证同步本身（仍受 `GUC Mitigation` 报告的 `PARTIAL` 结论与 Phase 0 修订约束）。
