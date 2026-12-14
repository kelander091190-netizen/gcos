# S2-b 秘密传输规格（Secret Transport Spec）

- 归属任务：`GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-SYNC-S2B-TECHNICAL-VERIFICATION-001`
- 依据：`GCOS_MVP05_S2_S2B_TECHNICAL_VERIFICATION_REPORT.md`、`S2B_LIBPQ_VERIFIER_DESIGN.md`
- **状态：`BLOCKED — S2-B NOT SAFE TO AUTHORIZE`（本规格未执行任何一条）**
- 全文不含真实口令/验证器

---

## 1. A · 输入完整性（fail-closed 规格）

### 1.1 输入通道

**唯一允许**：进程 **stdin**（管道）。
**禁止**：argv、环境变量（除 `db.env` 的最小加载窗口）、文件、终端交互输入。

### 1.2 读取流程（严格顺序，任一步失败即终止）

| 步 | 检查 | 失败码 |
|---|---|---|
| I-1 | `stdin` 必须是**非 TTY**（`isatty(stdin) == false`）。若为终端 → 拒绝执行（防止明文被终端回显/录制） | **19** |
| I-2 | 读第 1 行至 `\n`；若读完仍无 `\n` 且流已 EOF → **截断** | **12** |
| I-3 | 若读取 0 字节（立即 EOF） | **11** |
| I-4 | 行长（不含 `\n`）必须 `1 <= len <= 1024`；`len == 0` → **空输入** | **10**（空）/ **12**（超长） |
| I-5 | 行内**禁止**出现 `\x00` | **12** |
| I-6 | 行内**禁止**出现 `\r`（拒绝 CRLF，强制 LF） | **12** |
| I-7 | 读第 2 行，规则同 I-2 ~ I-6 | 同上 |
| I-8 | 两次输入**常量时间**比较（`hmac.compare_digest`）；不等 → **不一致** | **13** |
| I-9 | 两次输入后必须**立即 EOF**；若仍有剩余字节 → **多余输入/错位** | **12** |
| I-10 | 通过后立即丢弃第 2 份，仅保留 1 份进入生成 | — |

### 1.3 为何这套规则是 fail-closed

| 威胁 | 本规格的处置 |
|---|---|
| 空口令 | I-4 在**生成之前**拦截 → 不会产生"空口令的合法验证器"（否则服务端**无警告**逐字存储，见报告 §4 S-6） |
| EOF / 管道提前关闭 | I-3 / I-9 拦截；**不存在** psql 那种"EOF 返回空串继续"的路径（`sprompt.c:148-149` 的缺陷在此不适用） |
| 截断（写入未完成） | I-2 要求行尾 `\n`；缺失即判定截断 |
| 输入错位（多喂了一行） | I-9 要求两次后 EOF |
| 误把终端当管道 | I-1 拒绝 |
| 两次不一致 | I-8 常量时间比较 |
| 失败后被"继续执行" | 所有校验在**连接之前/事务之前**完成；失败即 `_exit(code)`，**没有任何 SQL 被发送** |

### 1.4 退出码表（必须逐条实现；**0 仅表示成功**）

| 码 | 含义 | 是否已发送任何 SQL |
|---|---|---|
| **0** | 成功（ALTER 已 COMMIT 且断言通过） | 是 |
| 10 | 空输入 | **否** |
| 11 | 输入 EOF | **否** |
| 12 | 截断 / 超长 / 含 NUL / 含 CR / 多余输入 | **否** |
| 13 | 两次输入不一致 | **否** |
| 14 | 验证器生成失败，或格式校验失败 | **否**（生成在 BEGIN 之前） |
| 15 | 事务性自检 / P2a 守卫失败 | 是（已 ROLLBACK） |
| 16 | 事务内 SQL 错误 | 是（已 ROLLBACK） |
| 17 | P2c 断言失败 | 是（已 ROLLBACK） |
| 18 | COMMIT 结果未知（连接中断） | 不确定 |
| 19 | stdin 是终端（拒绝执行） | **否** |
| 20 | 连接/认证失败 | **否** |
| 21 | 依赖缺失（无 libpq 绑定） | **否** |

---

## 2. B · 验证器传输通道矩阵

| 通道 | 明文 | 验证器 | 规则 |
|---|---|---|---|
| stdin 管道 | **允许（唯一）** | — | — |
| 进程内存 | 不可避免 | 不可避免 | 缩短窗口（见 §6） |
| **SQL 文本（线上）** | 不出现 | **必然出现** | **S2B-BLK-2**；接受即 R-07 MEDIUM |
| argv | **禁止** | **禁止** | 不使用任何 `-c`/`-e`/参数传值 |
| stdout | **禁止** | **禁止** | 成功时**只输出一行** `S2B_RESULT=OK`（不含任何标识符） |
| stderr | **禁止** | **禁止** | 只输出错误码与类别（§5） |
| 临时文件 | **禁止** | **禁止** | 不落盘任何中间物 |
| shell history | **禁止** | — | 非交互执行；`unset` |
| 环境变量 | 尽力避免 | **禁止** | 仅 `db.env` 加载窗口；生成后 `unset` |
| 报告/日志/备份 | **禁止** | **禁止** | 证据只含退出码与脱敏片段 |

**验证器暴露的不可消除性（必须写入实施报告）**：`ALTER ROLE ... PASSWORD '<验证器>'` 一旦发出，验证器即存在于：
`pg_stat_activity.query`（C1）、可能存在于 `pg_stat_statements`（C2）、`pgaudit`（C3）、`log_statement`/`log_min_error_statement`/采样 GUC（C5/C6）、本机抓包（C8）。
**不得**以"客户端已加密"认定其无泄露风险。

---

## 3. 事务内日志抑制（`SET LOCAL`）

```sql
SET LOCAL log_statement = 'none';
SET LOCAL log_min_duration_statement = -1;
SET LOCAL log_duration = off;
SET LOCAL log_min_duration_sample = -1;
SET LOCAL log_statement_sample_rate = 0;
SET LOCAL log_transaction_sample_rate = 0;
SET LOCAL log_min_error_statement = 'panic';
-- 条件化（扩展不存在则跳过）
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname='pg_stat_statements') THEN
    PERFORM set_config('pg_stat_statements.track','none',true);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname='pgaudit') THEN
    PERFORM set_config('pgaudit.log','none',true);
  END IF;
END $$;
```

**事务性自检**（证明 `SET LOCAL` 生效且确在事务块内）：

```sql
DO $$ BEGIN
  IF current_setting('log_statement') <> 'none' THEN
    RAISE EXCEPTION 'S2B_GUARD_FAIL_NOT_IN_TRANSACTION';
  END IF;
END $$;
```

> **口径**：以上抑制**只降低** D-2 的捕获概率（log_statement / log_min_error_statement / 采样 GUC），**对 `pg_stat_activity` 与 `pgaudit`（若存在）无效**。不得表述为"已消除"。

---

## 4. C · SQL 构造规格

### 4.1 唯一拼接点

```python
# 设计草图（未执行）——role 为硬编码常量，verifier 来自第 5 步
sql = "ALTER ROLE " + ROLE + " WITH PASSWORD " + quote_literal(verifier)
# quote_literal(x) 仅把 x 包裹为单引号字面量；x 已通过 §4.2 校验，保证不含单引号
```

| 规则 | 内容 |
|---|---|
| R-1 | 角色名**硬编码** `gcos_app`，并要求 `re.fullmatch(r"[a-z_][a-z0-9_]*", ROLE)` —— 满足则该标识符**无需引号** |
| R-2 | **不加引号**：契约文本为 `ALTER ROLE gcos_app WITH PASSWORD ...`；加 `"` 会使文本偏离契约（本任务禁止把等价形式当契约） |
| R-3 | **不加 `WITH` 以外的任何子句**；不加 `;`（单语句无需要；若加，须确认驱动允许） |
| R-4 | 验证器必须在拼接**之前**通过 §4.2 校验 |
| R-5 | 全文只此一处字符串拼接；其余语句均为常量 |

### 4.2 拼接前校验（安全关键）

| 检查 | 判据 |
|---|---|
| 正则 | `^SCRAM-SHA-256\$\d{1,9}:[A-Za-z0-9+/]{22}==\$[A-Za-z0-9+/]{43}=:[A-Za-z0-9+/]{43}=$` |
| 字符集 | 仅 `A-Za-z0-9+/=:$`（由正则保证） |
| 解码长度 | salt→16B（可选）、StoredKey→**32B**、ServerKey→**32B** |
| 危险字符 | 断言不含 `'`、`"`、`\`、`;`、`\n`、`\r`、`\x00` |

> 官方文档已保证返回值"不含需要转义的特殊字符"；本方案**不依赖**该保证单独成立，而是叠加自证（纵深）。

### 4.3 参数化的结论

`ALTER ROLE` **不可**用服务端参数（`PREPARE` 仅支持 `SELECT/INSERT/UPDATE/DELETE/MERGE/VALUES`，官方文档原文）。驱动的 `%s` 占位是**客户端插值**，产出与手工拼接**相同的 SQL 文本**，不构成额外防护。因此安全性完全依赖 §4.2 的字符集自证。

### 4.4 事务控制

| 步 | 语句 | 说明 |
|---|---|---|
| T-1 | `BEGIN` | 显式，避免驱动 autocommit 语义歧义 |
| T-2 | `SET LOCAL ...` + 自检 | §3 |
| T-3 | P2a 守卫（`DO` 块，只读） | 失败 → `S2B_GUARD_FAIL_P2A` |
| T-4 | **ALTER ROLE**（唯一写） | — |
| T-5 | P2c 断言（`DO` 块，只读） | `oid`/`rolinherit`/`rolconnlimit`/`rolvaliduntil` 与 P0 快照一致 |
| T-6 | `COMMIT` | **仅当 T-3~T-5 全部成功** |

**异常路径**：任何异常 → `ROLLBACK` → 关闭连接 → 以对应非 0 码退出。**不存在**"捕获异常后继续 COMMIT"的分支。

---

## 5. 输出脱敏

### 5.1 白名单

| 允许输出 | 内容 |
|---|---|
| stdout | 单行 `S2B_RESULT=OK`（成功时）或 `S2B_RESULT=FAIL code=<n>` |
| stderr | `S2B_ERR=<CODE_NAME>` + SQLSTATE 五字符（如 `28P01`） |
| 证据文件 | 退出码 + 上述符号 + 时间戳 |

### 5.2 禁止

| 禁止 | 原因 |
|---|---|
| 打印异常对象全部字段 | `psycopg2.Error` 可能携带 `query` 属性（含验证器） |
| 打印 `cursor.query` / 已执行 SQL | 含验证器 |
| 打印连接串 / DSN / 环境变量 | 含口令 |
| 打印 `PQerrorMessage` 原文 | 可能回显参数片段 |

### 5.3 强制脱敏（兜底）

落盘前对每条输出施加替换：

```
SCRAM-SHA-256\$[^\s'"]+        → <REDACTED_VERIFIER>
(password|passwd|pwd)\s*=\s*\S+ → \1=<REDACTED>
postgres(ql)?://[^\s]+          → <REDACTED_DSN>
```

若替换后仍检测到 `SCRAM-SHA-256$` 或 `md5[0-9a-f]{32}` → **立即 F-12**，该文件**不得**入备份。

---

## 6. 清理与内存窗口

| 资源 | 处置 | 校验 |
|---|---|---|
| 明文变量 | 生成后立即覆盖/删除引用；`unset` 环境变量 | `[ -z "${APP_PASSWORD:-}" ]` |
| 验证器变量 | `PQfreemem` / 释放引用 | — |
| 连接 | 关闭 | `pg_stat_activity` 无残留 |
| core dump | `ulimit -c 0` | `ulimit -c` 输出 0 |
| 临时文件 | **无**（本方案不创建） | 目录无新增 |

**诚实声明**：libpq 与本方案**均不擦除**内存中的明文/派生密钥（见 `S2B_LIBPQ_VERIFIER_DESIGN.md` §7）。只能缩短窗口。

---

## 7. 探针（实施任务用；本轮未执行）

| 编号 | 探针 | 目的 | 是否写库 |
|---|---|---|---|
| P-1 | 依赖探针：`import <binding>` + `PQlibVersion` 类版本查询 | 证明 S2B-BLK-1 已解除、绑定版本固定 | 否 |
| P-2 | 只读连接探针：`SELECT current_user, current_database(), current_setting('transaction_read_only')` | 证明连接与身份 | 否 |
| P-3 | 生成探针：用**显式哑串**调 `PQencryptPasswordConn`，仅做 §4.2 校验后丢弃，**不执行任何 SQL** | 证明生成路径与格式 | 否 |
| P-4 | 事务探针：`BEGIN; SET LOCAL ...; 自检; ROLLBACK;` | 证明 `SET LOCAL` 与事务自检可用 | 否（仅事务控制） |
| P-5（可选） | **演练**：完整执行 `BEGIN … ALTER ROLE … 断言 → ROLLBACK`（不提交） | 证明全链路可用、断言可通过 | 写 WAL 但**回滚**；须创始人单独批准 |

> P-5 会真实修改 `pg_authid` 后被回滚；**默认不做**，仅在创始人明确批准时执行。

---

## 8. 失败停止条件（F-01 … F-14）

| 编号 | 条件 | 动作 |
|---|---|---|
| F-01 | 依赖缺失（无 libpq 绑定） | 停止（21），**不尝试自行实现** |
| F-02 | stdin 是终端 | 停止（19） |
| F-03 | 空输入 / EOF / 截断 / 多余输入 | 停止（10/11/12） |
| F-04 | 两次不一致 | 停止（13） |
| F-05 | 生成失败或格式校验失败 | 停止（14），不构造 SQL |
| F-06 | 连接/认证失败（含 28P01） | 停止（20），**不重试**，**不单因归因** |
| F-07 | 事务性自检 / P2a 守卫失败 | 停止（15），已回滚 |
| F-08 | ALTER 报错 | 停止（16），已回滚 |
| F-09 | P2c 断言失败 | 停止（17），已回滚 |
| F-10 | COMMIT 结果未知 | 停止（18），只读核验后再定 |
| F-11 | 输出出现 `SCRAM-SHA-256$` 或 `md5+32hex` | 停止（F-12），该证据不入备份 |
| F-12 | 秘密扫描出现**新引入**命中 | BLOCK，脱敏后报 FAIL |
| F-13 | 独立认证门禁 FAIL | **立即停止，不重试，不执行 CART-T1** |
| F-14 | 出现无法解释的现象（如无输出却退出 0） | 停止，按未遂事件登记 |

---

## 9. 未解阻塞的落点

| 阻塞 | 影响的规格条目 |
|---|---|
| S2B-BLK-1 | §1.4 码 21、§7 P-1、§8 F-01 —— **整条流程当前不可执行** |
| S2B-BLK-2 | §2 矩阵（验证器必入 SQL 文本）—— 须创始人 ACCEPT |
| S2B-BLK-3 | §4.2 校验器为唯一事前防线 —— 须作为安全关键代码审查 |
