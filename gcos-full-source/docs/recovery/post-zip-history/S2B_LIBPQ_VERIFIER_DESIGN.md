# S2-b · libpq 验证器生成设计（API 级）

- 归属任务：`GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-SYNC-S2B-TECHNICAL-VERIFICATION-001`
- 依据：`GCOS_MVP05_S2_S2B_TECHNICAL_VERIFICATION_REPORT.md`
- **状态：`BLOCKED — S2-B NOT SAFE TO AUTHORIZE`（设计完成，执行受 S2B-BLK-1 阻断）**
- 行号一律取自 PostgreSQL **`REL_16_6`**
- 本文件**不含**任何真实口令或验证器；所有示例均为占位符

---

## 1. 设计目标

在不自行实现密码学的前提下，用 libpq 官方接口 `PQencryptPasswordConn()` 生成 SCRAM-SHA-256 验证器，并**逐字**发出契约语句：

```sql
ALTER ROLE gcos_app WITH PASSWORD '<验证器>';
```

三条硬约束：
1. **不得**自行实现 SCRAM / SASLprep / Base64；
2. **不得**把 `ALTER USER` 当作契约等价形式；
3. 生成与执行**同一进程、同一连接、同一事务**，且生成失败时**从未开启事务**。

---

## 2. 权威接口定义（C ABI）

```c
char *PQencryptPasswordConn(PGconn *conn,
                            const char *passwd,
                            const char *user,
                            const char *algorithm);
```

| 项 | 规范 | 证据 |
|---|---|---|
| `conn` | **必须非空**；SCRAM 分支会读 `conn->scram_sha_256_iterations` | `fe-auth.c:1297-1298`、`1355` |
| `passwd` | 明文；函数内部做 SASLprep | `fe-auth-scram.c:906-916` |
| `user` | **SCRAM 分支不使用**（仅 md5 用作盐）；仍需传 `"gcos_app"` 以防误配 md5 | `fe-auth.c:1365-1372` |
| `algorithm` | 传 **`"scram-sha-256"`**（显式）；`NULL` 会额外发 `show password_encryption` | `fe-auth.c:1301-1306`、`1349` |
| 返回 | `malloc` 字符串，**不含需转义字符**；失败 `NULL` + `PQerrorMessage(conn)` | 文档；`fe-auth.c:1357-1358` |
| 释放 | **`PQfreemem`** | 文档 |

### 2.1 为什么必须显式传 `"scram-sha-256"`

| 传 `NULL` | 传 `"scram-sha-256"` |
|---|---|
| 多一条 `SELECT`-类语句（`show password_encryption`） | **零额外语句** |
| 若事务已 aborted → 直接失败 | 不受事务状态影响 |
| 结果依赖服务端 GUC（可能是 `md5`） | **确定是 SCRAM** |
| 官方警告 "can block" | 无阻塞风险 |

> 副作用：显式传参后**不再读取 GUC**，故 `password_encryption` 取值**不影响**验证器类型。服务端存储阶段也不受影响（`crypt.c:123-130` 早返回）。这与 S2-a 的 S2A-R-07（可能落 md5）相比是**实质改善**。

### 2.2 迭代数从哪来

`conn->scram_sha_256_iterations`，在 `fe-connect.c:612` 与 `4330` 均初始化为 `SCRAM_SHA_256_DEFAULT_ITERATIONS`（`scram-common.h:50` = **4096**），运行期**不再更新**。

→ 结论：**验证器迭代数恒为 4096**，与 PostgreSQL 服务端 `pg_be_scram_build_secret()` 的默认值（`auth-scram.c:197`、`725`）**一致**。这是"客户端生成的验证器能被服务端认证接受"的关键一致性点。

---

## 3. 生成算法（由 libpq 内部完成，本方案不重写）

```
passwd
  │  pg_saslprep()                     fe-auth-scram.c:906-916
  ▼
prepared_password（SASLprep 失败则退回原串）
  │  pg_strong_random(salt, 16)        fe-auth-scram.c:919-925
  ▼
salt(16B) ──┐
            ├─ Hi(pwd, salt, 4096) ──► SaltedPassword(32B)      scram-common.c:38-70
            │                             │
            │                             ├─ HMAC(·,"Client Key") ─► ClientKey(32B)
            │                             │        └─ H(·) ─────────► StoredKey(32B)
            │                             └─ HMAC(·,"Server Key") ─► ServerKey(32B)
            ▼
"SCRAM-SHA-256$%d:%s$%s:%s"  (iterations : b64(salt) $ b64(StoredKey) : b64(ServerKey))
                                                scram-common.c:255-262
```

**关键不变量**：每次调用盐都是新的（`pg_strong_random`）；同一明文两次调用必得不同验证器，且**两者都能通过认证**（服务端只依赖存储的 salt/iterations 重算比对，见 `auth-scram.c:596-664`）。

---

## 4. 客户端格式校验器（安全关键代码）

### 4.1 为何必须校验

服务端**不报错**地接受非法验证器：`get_password_type()` 判定失败 → 视为 PLAINTEXT → 把验证器字符串**当明文再哈希**（`crypt.c:123-130` 的反面）。结果是"库里有验证器、认证却失败"，且**无任何 SQL 错误**。因此客户端校验是**唯一的**事前防线。

### 4.2 规则（对偶于 `parse_scram_secret`，`auth-scram.c:596-664`）

| # | 规则 | 服务端对应 |
|---|---|---|
| V-1 | 前缀必须为 `SCRAM-SHA-256$` | `strcmp(scheme_str,"SCRAM-SHA-256")` |
| V-2 | 迭代数字段为纯十进制、无尾随字符、**`1 <= i <= 999999999`** | `strtol` + `*p` 检查；`scram_build_secret` `Assert(iterations>0)` |
| V-3 | 盐为合法 Base64（标准字母表 + `=` 补位），解码成功 | `pg_b64_decode(...) >= 0` |
| V-4 | StoredKey 解码后**恰为 32 字节** | `decoded_len != key_length → invalid` |
| V-5 | ServerKey 解码后**恰为 32 字节** | 同上 |
| V-6 | 总长度上界（防异常输入） | 无（客户端自加） |
| V-7 | **拒绝空串 / 拒绝仅空白** | 服务端会 `clearing password`（`user.c:436-441`） |

**建议正则**（同时满足 V-1~V-6，且天然排除引号/分号/反斜杠/换行）：

```
^SCRAM-SHA-256\$[1-9][0-9]{0,8}:[A-Za-z0-9+/]{22}==\$[A-Za-z0-9+/]{43}=:[A-Za-z0-9+/]{43}=$
```

> 正规输出为：盐 `b64(16B)` = 22 字符 + `==`；两键 `b64(32B)` = 43 字符 + `=`。
> **不得**仅依赖正则：必须再做 `b64decode(validate=True)` 并断言 `len == 32`（V-4/V-5），因为正则无法证明解码长度。

### 4.3 校验失败的处理

| 情形 | 动作 | 退出码 |
|---|---|---|
| 前缀不符 | 立即终止，**不构造 SQL** | 14 |
| 迭代数非法/为 0 | 同上 | 14 |
| 盐/键 Base64 非法 | 同上 | 14 |
| 键解码长度 ≠ 32 | 同上 | 14 |
| 空串 | 同上 | 14 |

**绝不**"尽力修正后继续"。

---

## 5. 调用序列（设计，未执行）

```
 1  stdin 读取两行明文（严格校验，见 TRANSPORT SPEC §1）
 2  连接（host=127.0.0.1 port=55432 user=<ADMIN> dbname=<DB>）
 3  v = PQencryptPasswordConn(conn, passwd, "gcos_app", "scram-sha-256")
 4  if v == NULL: 记录 PQerrorMessage 的**类别**（不记录内容中的敏感片段）→ exit 14
 5  校验 v（§4）→ 失败 exit 14
 6  sql = "ALTER ROLE gcos_app WITH PASSWORD " + quote_literal(v)   ← 唯一拼接点
 7  BEGIN
 8  SET LOCAL（日志抑制，见 TRANSPORT SPEC §3）
 9  事务性自检（证明 SET LOCAL 生效）
10  P2a 守卫（只读断言）
11  EXECUTE sql                                  ← 唯一写操作
12  P2c 断言（只读）
13  COMMIT
14  PQfreemem(v); 擦除本地变量（尽力）; 断开
```

**为何第 3 步在 BEGIN 之前**：生成不依赖事务；放在前面可使"生成失败"时**事务从未开启**，天然满足"ALTER 前失败即停止"。

---

## 6. 错误映射

| libpq 失败原因（`PQerrorMessage` 类别） | 判定 | 退出码 | 是否可重试 |
|---|---|---|---|
| `could not generate random salt` | 随机源不可用 | 14 | **否**（安全事件） |
| `could not encrypt password: out of memory` | 内存 | 14 | 否 |
| `unrecognized password encryption algorithm` | 参数错误（不应发生） | 14 | 否 |
| 连接失败（28P01 等） | 认证/连接 | 20 | **否** |
| BEGIN/ALTER/断言 SQL 失败 | 事务内错误 | 16 | **否** |
| COMMIT 结果未知 | 不确定 | 18 | **否**（须只读核验） |

> 任何分支**不得**输出连接串、口令或验证器；错误输出见 TRANSPORT SPEC §5。

---

## 7. 内存生命周期（诚实清单）

| 对象 | 存放 | 释放 | 是否擦除 | 备注 |
|---|---|---|---|---|
| 明文（第 1 次读入） | 进程堆（bytes/str） | 变量置空 | **否**（语言运行时不可控） | 窗口 = 从读入到生成完成 |
| 明文（第 2 次读入，用于一致性比较） | 同上 | 同上 | **否** | 可用常量时间比较后立即丢弃 |
| SASLprep 结果 | libpq 堆 | `free()`（`fe-auth-scram.c:934`） | **否** | 明文等价物 |
| `salted_password` / `stored_key` / `server_key` | **栈数组** | 函数返回即出栈 | **否** | 栈内容可能残留 |
| 验证器字符串 | `malloc` | `PQfreemem` | **否** | 释放后分配器可能复用 |
| SQL 文本（含验证器） | 进程堆 + libpq 发送缓冲 | 作用域结束 | **否** | — |

**结论**：libpq **没有任何 zeroization**；本方案也**不能**保证擦除。可做的只有缩短窗口：
- `ulimit -c 0`（禁 core dump，避免崩溃时落盘）；
- 进程短命、只做一件事；
- 不写日志/临时文件；
- 结束后 `unset` 相关环境变量。

**不得**声称"内存已安全擦除"。

---

## 8. 与服务端认证机制的兼容性论证

| 环节 | 客户端 | 服务端 | 一致性 |
|---|---|---|---|
| 格式 | `SCRAM-SHA-256$i:salt$sk:sv` | `parse_scram_secret` 同格式 | ✔ |
| 迭代数 | 4096（常量） | 默认 4096 | ✔ |
| 盐长度 | 16 | 默认 16 | ✔ |
| 键长度 | 32（SHA-256） | `SCRAM_SHA_256_KEY_LEN` = 32 | ✔ |
| 归一化 | `pg_saslprep` | `pg_saslprep`（认证时对候选口令做同样处理） | ✔（**同源代码**，这是必须用 libpq 的核心理由） |
| 存储 | — | 已加密输入**逐字存储**（`crypt.c:123-130`） | ✔ |

**唯一无法静态证明的一点**：真实握手能否通过。需在实施任务中以独立认证门禁验证（`STATICALLY_SUPPORTED` → 待实测）。

---

## 9. 备选绑定的映射要求（供创始人选择实现载体）

| 载体 | 映射 | 状态 |
|---|---|---|
| `psycopg2.extensions.encrypt_password(password, user, scope=None, algorithm=None)` | 文档称其调用 `PQencryptPasswordConn` | **UNKNOWN**（本环境未安装，无法核验签名/语义） |
| 自编 C 程序 `#include <libpq-fe.h>` | 直接调用 | **UNKNOWN**（宿主无 libpq/头文件/工具链） |
| Node `pg` | **无对应 API**（`ENV-7`） | 不可用 |
| Node 自行拼装 | 禁止（§12.2 of 报告） | 禁止 |

**要求**：无论选哪个载体，实施前必须证明"它确实转发到 `PQencryptPasswordConn`"，而非自带实现。证明方式：绑定源码/文档 + 生成的验证器能被服务端认证（门禁）。

---

## 10. 设计局限（必须随实施报告一并声明）

1. **无法证明口令正确性**：验证器一旦生成并提交，正确性只能由认证门禁事后判定。
2. **无法擦除内存**（§7）。
3. **验证器必入 SQL 文本**（S2B-BLK-2）。
4. **非法验证器被静默二次哈希**（§4 的校验器是唯一事前防线）。
5. **依赖外部绑定**（S2B-BLK-1），其语义本环境不可核验。
