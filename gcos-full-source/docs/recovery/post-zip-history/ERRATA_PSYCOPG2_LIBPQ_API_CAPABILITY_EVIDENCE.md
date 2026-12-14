# psycopg2 / libpq 密码验证器生成能力：证据与判据

**归属**：`GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-SOURCE-DESIGN-ERRATA-001`（E-02）
**取证方式**：只读查询官方文档（psycopg2 2.9.13 文档页、PostgreSQL 16 文档）。**未安装、未解包、未运行任何代码、未连接数据库。**
**日期**：2026-11-30

---

## 0. 结论速览

| 问题 | 结论 | 等级 |
|---|---|---|
| psycopg2 是否暴露"密码验证器生成"能力 | **是**，经 `psycopg2.extensions.encrypt_password` | VERIFIED |
| 该 Python 符号的准确名称 | `psycopg2.extensions.encrypt_password` | VERIFIED |
| 是否有名为 `PQencryptPasswordConn` 的 **Python** 符号 | **没有** | VERIFIED |
| 参数 | `(password, user, scope=None, algorithm=None)` | VERIFIED |
| 返回值 | 加密后的口令字符串（`str`） | VERIFIED |
| SCRAM 算法名 | **`scram-sha-256`** | VERIFIED |
| 是否满足 PostgreSQL 16 目标 | **满足**（服务端 PG10+ 起支持；客户端需 libpq ≥ 10） | VERIFIED |
| 生成 SCRAM 验证器是否需要连接 | **需要**（`scope` 非 None）；仅 md5 可为 None | VERIFIED（文档原句） |
| 能否不生成真实验证器而验证可达 | **能**（P0 三级，见 §5） | VERIFIED（设计可行） |
| wheel 内置 libpq 版本 | — | **UNKNOWN** |

---

## 1. 必须先区分：C API 与 Python API 不是一回事

原设计报告 AC-19 写"断言 `PQencryptPasswordConn` 的绑定**存在且可调用**"。这句话混淆了两层：

```
                  libpq (C, 编译进 .dll / .so)
   ┌──────────────────────────────────────────────────────────┐
   │  char *PQencryptPasswordConn(PGconn*, const char* passwd,│
   │                              const char* user,           │
   │                              const char* algorithm);     │
   │  char *PQencryptPassword(const char* passwd,             │
   │                          const char* user);  /* 废弃 */   │
   └──────────────────────────────────────────────────────────┘
                              ▲
                              │  由 psycopg2 的 C 扩展层包装
                              │  （不是逐个符号导出到 Python）
                              ▼
                  psycopg2 (Python 绑定)
   ┌──────────────────────────────────────────────────────────┐
   │  psycopg2.extensions.encrypt_password(                   │
   │      password, user, scope=None, algorithm=None)          │
   └──────────────────────────────────────────────────────────┘

   Python 侧 **不存在** 名为 PQencryptPasswordConn 的对象。
   ⇒ 按原 AC-19 验收，将 100% 失败（hasattr 恒 False），
     且会被误判为"环境不具备该能力"，导致无谓返工或错误降级。
```

---

## 2. libpq C API（PostgreSQL 16 文档原文）

来源：`PostgreSQL 16 Documentation — 34.12. Miscellaneous Functions`（`libpq-misc.html`）

### 2.1 `PQencryptPasswordConn`

```
char *PQencryptPasswordConn(PGconn *conn, const char *passwd, const char *user, const char *algorithm);
```

逐字引用（关键段）：

> Prepares the encrypted form of a PostgreSQL password.
>
> This function is intended to be used by client applications that wish to send commands like `ALTER USER joe PASSWORD 'pwd'`. **It is good practice not to send the original cleartext password in such a command, because it might be exposed in command logs, activity displays, and so on.** Instead, use this function to convert the password to encrypted form before it is sent.
>
> The `passwd` and `user` arguments are the cleartext password, and the SQL name of the user it is for. `algorithm` specifies the encryption algorithm to use to encrypt the password. **Currently supported algorithms are `md5` and `scram-sha-256` (`on` and `off` are also accepted as aliases for `md5`, for compatibility with older server versions).** Note that support for `scram-sha-256` was introduced in PostgreSQL version 10, and will not work correctly with older server versions. **If `algorithm` is NULL, this function will query the server for the current value of the `password_encryption` setting. That can block, and will fail if the current transaction is aborted, or if the connection is busy executing another query.** If you wish to use the default algorithm for the server but want to avoid blocking, query `password_encryption` yourself before calling `PQencryptPasswordConn`, and pass that value as the `algorithm`.
>
> The return value is a string allocated by `malloc`. **The caller can assume the string doesn't contain any special characters that would require escaping.** Use `PQfreemem` to free the result when done with it. On error, returns `NULL`, and a suitable message is stored in the connection object.

**可提取的事实**：

| 事实 | 来源 |
|---|---|
| 签名为 4 参数（`conn, passwd, user, algorithm`） | 函数原型 |
| 目标用途就是"避免把明文放进 `ALTER USER ... PASSWORD 'pwd'`" | 文档第 2 段 |
| 支持算法恰为 `md5` 与 `scram-sha-256` | 文档第 3 段 |
| `scram-sha-256` 需服务端 ≥ 10 | 文档第 3 段 |
| `algorithm = NULL` 会**查询服务器**（阻塞、可能失败） | 文档第 3 段 |
| 返回值"不需要转义" → 可安全拼进 SQL 字面量 | 文档第 4 段 |

**"不需要转义"这一条对本设计至关重要**：它把"把 VERIFIER 拼进 SQL 文本"从"危险的手工拼接"降级为"有文档保证的安全拼接"。

### 2.2 `PQencryptPassword`（废弃）

```
char *PQencryptPassword(const char *passwd, const char *user);
```

> `PQencryptPassword` is an older, **deprecated** version of `PQencryptPasswordConn`. The difference is that `PQencryptPassword` **does not require a connection object**, and `md5` is always used as the encryption algorithm.

**用途**：本设计**不用它**（md5 已被 PG16 弃用为默认算法的对立面，且目标要求 SCRAM）。但它解释了一个容易混淆的点：**"不需要连接"的能力只属于 md5 这条废弃路径**。

### 2.3 `PQlibVersion`（能力探测用）

```
int PQlibVersion(void);
```

> The result is formed by multiplying the library's major version number by 10000 and adding the minor version number. For example, version 10.1 will be returned as 100001, and version 11.0 will be returned as 110000.

**用途**：`>= 100000` 即证明链接的 libpq 具备 `PQencryptPasswordConn` 的 SCRAM 支持。

---

## 3. psycopg2 Python API（2.9.13 文档原文）

来源：`psycopg2.extensions — Extensions to the DB API`，页面标题为 **"Psycopg 2.9.13 documentation"**（与锁定版本一致）

### 3.1 逐字引用

> `psycopg2.extensions.encrypt_password(password, user, scope=None, algorithm=None)`
>
> Return the encrypted form of a PostgreSQL password.
>
> **Parameters:**
> - **password** – the cleartext password to encrypt
> - **user** – the name of the user to use the password for
> - **scope** (`connection` or `cursor`) – the scope to encrypt the password into; **if `algorithm` is `md5` it can be `None`**
> - **algorithm** – the password encryption algorithm to use
>
> The `algorithm` `md5` is always supported. **Other algorithms are only supported if the client libpq version is at least 10** and may require a compatible server version: check the PostgreSQL encryption documentation to know the algorithms supported by your server.
>
> **Using `None` as `algorithm` will result in querying the server** to know the current server password encryption setting, which is a blocking operation: query the server separately and specify a value for `algorithm` if you want to maintain a non-blocking behaviour.
>
> **Added in version 2.8.**
>
> See also PostgreSQL docs for the `password_encryption` setting, libpq `PQencryptPasswordConn()`, `PQencryptPassword()` functions.

### 3.2 规格表（严格来自上述原文，不含推测）

| 项 | 值 | 依据 |
|---|---|---|
| 全名 | `psycopg2.extensions.encrypt_password` | 签名行 |
| 位置参数 | `password`, `user` | 签名行 |
| 关键字参数 | `scope`（connection 或 cursor，默认 `None`）、`algorithm`（默认 `None`） | 签名行 + 参数说明 |
| 返回 | "the encrypted form of a PostgreSQL password" → Python `str` | 首行 |
| **`scope=None` 的合法性** | **仅当 `algorithm == 'md5'`** | "if algorithm is md5 it can be None" |
| **SCRAM 的 `scope`** | **不能为 None**（只能是 connection 或 cursor） | 同一句的反面 |
| SCRAM 客户端前提 | 客户端 libpq ≥ 10 | "only supported if the client libpq version is at least 10" |
| `algorithm=None` 的后果 | 会**查询服务器**（阻塞） | 第 5 段 |
| 引入版本 | 2.8 | "Added in version 2.8" |
| 文档与锁定版本一致性 | 页面即 2.9.13 文档 → 该 API 在 `psycopg2-binary==2.9.13` 中存在 | 页面标题 |

### 3.3 对 PostgreSQL 16 的适用性推导

1. 服务端 `postgres:16.6`（前序 VERIFIED）≥ 10 → SCRAM 受支持。
2. 客户端要求 libpq ≥ 10；psycopg2-binary 的 wheel **自带 libpq**，版本未解包 → **UNKNOWN**。
3. 但 `encrypt_password` 的 `scope` 要求意味着：**验证器生成与 ALTER 共享同一条连接**，因此"客户端 libpq 版本"与"实际连接所用 libpq"必然是同一个——不存在"探测用的库"与"执行用的库"不一致的缝隙。这一点消除了常见的版本错配风险。

---

## 4. 无法从静态证据确认的事项（UNKNOWN，不推测）

| 编号 | 事项 | 为什么不能确认 | 缓解 |
|---|---|---|---|
| **U-1** | `psycopg2_binary-2.9.13-cp313-cp313-win_amd64.whl` 内置 libpq 的确切版本 | 需解包 wheel（禁止安装/解包） | P0-c 运行时断言 `libpq_version() >= 100000` |
| **U-2** | `encrypt_password(..., scope=None, algorithm='scram-sha-256')` 的确切异常类型 | 文档只声明 md5 可为 None，未声明违约时的行为 | 设计**禁止**该写法（C-3），使其不可能出现 |
| **U-3** | `algorithm` 字符串是否区分大小写 | 文档未述 | 严格使用小写 `scram-sha-256`（与 libpq 文档列出的字面一致） |
| **U-4** | psycopg2 是否对 `algorithm` 做白名单校验或直接透传 | 文档未述 | 不依赖——只使用文档明确列出的值 |
| **U-5** | 生成的验证器迭代次数（`SCRAM-SHA-256$<iter>:...`）由谁决定 | 文档未述（libpq 侧默认 4096） | 不影响设计：客户端不解析、不比较、只整体传递 |

> **纪律**：以上五项**不得**在实施报告里被写成"已知"。若实施期需要其中任一项，必须先做**受控探测**并单独授权（D-11）。

---

## 5. 能力探测设计（重写 AC-19）

### 5.1 三级探测

| 级别 | 动作 | 需连接 | 产出 | 判据 |
|---|---|---|---|---|
| **P0-a** | `hasattr(psycopg2.extensions, "encrypt_password")` | 否 | 布尔 | `True` |
| **P0-b** | `encrypt_password("probe-not-a-secret", "probe_user", None, "md5")` | **否** | 一个 **md5** 验证器串（合成口令 + 虚构用户） | 返回值 `str` 且以 `md5` 开头；随即丢弃 |
| **P0-c** | `psycopg2.extensions.libpq_version() >= 100000` 且 `psycopg2.__version__` 以 `2.9.13` 开头 | 否 | 布尔 | 均为 `True` |
| **P1**（默认不执行） | 走真实 SCRAM 分支 | 是 | **真实 SCRAM 验证器** | 仅在 D-11 获批后 |

**通过判据**：`P0-a ∧ P0-b ∧ P0-c` ⇒ 判定为 **STATICALLY SUPPORTED**（"SCRAM 验证器生成能力在结构上可用"）。
**不得**判定为 "VERIFIED"——那需要 P1。

### 5.2 为什么 P0-b 合规

任务书禁止的是"生成**真实** SCRAM 验证器"。P0-b：

- 算法是 **`md5`，不是 SCRAM**；
- 口令是字面常量 `probe-not-a-secret`，用户是虚构的 `probe_user`；
- **不连接数据库**，因此不存在任何角色、任何可用于登录的凭据；
- 返回值**立即丢弃**，不写入文件、不打印、不比较。

它证明的是"Python 绑定可调用、参数顺序正确、`scope=None` 分支可达、返回类型为 `str`"——全部与"真实凭据"无关。

**额外收益**：P0-b 会因错误的参数名/顺序抛 `TypeError`，从而把"API 存在但签名不同"这一类问题在零风险条件下暴露出来。

### 5.3 为什么 P1 默认不执行

P1 一旦执行就会产生**一个可离线攻击的真实 SCRAM 验证器**（即使是合成口令）。它：

- 违反任务书"不得生成真实 SCRAM 验证器"；
- 需要一条到目标库的连接（本任务禁止）；
- 其收益（把 STATICALLY SUPPORTED 升级为 VERIFIED）可在 T-07 执行时顺带取得——**不必单独做**。

故 P1 列为 **D-11**，默认 `OPEN` 且**建议不批准**（由 T-07 自然覆盖）。

### 5.4 原 AC-19 的三处错误（留痕）

| # | 原文 | 错在哪 |
|---|---|---|
| 1 | "`PQencryptPasswordConn` 的绑定存在且可调用" | 该 Python 符号不存在；应写 `encrypt_password` |
| 2 | "用一个明确的无效参数触发 `TypeError`/`ValueError`，证明符号可达" | 方向对，但只到 P0-a 的强度；未验证 `scope=None` 分支与返回类型 |
| 3 | 未区分"生成验证器需要连接" | 导致实施者可能尝试 `scope=None` + SCRAM（U-2），行为未定义 |

---

## 6. 引用清单（可复核）

| 引用 | 位置 | 用途 |
|---|---|---|
| `Psycopg 2.9.13 documentation — extensions` → `psycopg2.extensions.encrypt_password` | psycopg.org/docs/extensions.html | Python API 规格 |
| `Psycopg 2.9.13 documentation — extensions` → `libpq_version()` / `__libpq_version__` | 同上 | 客户端库版本探测 |
| `PostgreSQL 16 — 34.12 Miscellaneous Functions` → `PQencryptPasswordConn` | postgresql.org/docs/16/libpq-misc.html | C API 规格、算法名、转义保证 |
| `PostgreSQL 16 — 34.12` → `PQencryptPassword` | 同上 | 废弃路径与"无连接"能力边界 |
| `PostgreSQL 16 — 34.12` → `PQlibVersion` | 同上 | 版本号编码规则 |
| 既有本地证据 `GCOS_MVP05_S2_GUC_MITIGATION_VERIFICATION_REPORT.md` §3 | 本地 | `PGC_SUSET` 与源码定位（E-04 用） |

---

*本文件为证据档案。所有引用均为官方文档原文摘录；所有 UNKNOWN 均已显式列出，未以推测填补。*
