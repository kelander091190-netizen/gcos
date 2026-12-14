# GCOS MVP-05 S2 — S2-a 原生 `psql \password` 凭证同步 · 技术核验报告

- 任务编号：`GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-SYNC-S2A-TECHNICAL-VERIFICATION-001`
- 文档类型：**技术可行性核验报告（静态核验，无数据库操作）**
- 依据：`GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-SYNC-AUTHORIZATION-REVIEW-003`（`PENDING — AWAITING FOUNDER APPROVAL`）
- **本轮状态：`BLOCKED — S2-A NOT SAFE TO AUTHORIZE`**
- 报告日期：2026-11-29

> 本任务只做**静态技术核验**，不连接数据库与 Docker，不执行 `\password`、SQL、`ALTER ROLE`、Migration，不读取/输出任何明文密码或口令验证器，不修改源码/环境/角色。
>
> **本任务不产生任何数据库实施授权。** 下述所有命令均为**规格**，本轮**一条也未执行**。

---

## 0. 边界与合规声明

| 编号 | 禁止项 | 执行情况 |
|---|---|---|
| C-01 | 连接数据库或 Docker | **未执行**（仅执行 `docker --version` 与源码下载） |
| C-02 | 执行 SQL / `ALTER ROLE` / `\password` / Migration | **未执行** |
| C-03 | 读取或输出明文密码 / 验证器 | **未执行**（全文占位符） |
| C-04 | 修改源码、环境配置、角色权限 | **未执行** |
| C-05 | 执行 CART-T1 / T1–T12 | **未执行** |
| C-06 | 覆盖 REVIEW-002 / REVIEW-003 / 任何冻结文件 | **未执行**（本轮全部新建） |
| C-07 | 删除 / 改写 / 清理历史归档 | **未执行** |

---

## 1. 结论摘要

### 1.1 最终判定

**`BLOCKED — S2-A NOT SAFE TO AUTHORIZE`**

S2-a 的**技术设计已完整、可审查、可实施**（见 §3–§6 与三份配套规格），但**在当前授权文本与当前机制下不允许授权执行**，原因不是"证据不足"，而是**三项已证实的阻塞**：

| 阻塞 | 性质 | 一句话 |
|---|---|---|
| **BLK-1** | **已证实的契约冲突**（静态确证） | `\password` 实际发出的是 `ALTER USER gcos_app PASSWORD '<verifier>'`，而授权文本冻结的唯一写语句是 `ALTER ROLE gcos_app WITH PASSWORD ...`。**关键字 `USER` vs `ROLE`、`WITH` 缺失，逐字不一致**；助手无权修改授权语句，故不得据此执行 |
| **BLK-2** | **已证实的 fail-open 行为**（源码确证） | 输入流提前 EOF 时，`simple_prompt_extended()` 返回**空字符串而非报错**（`sprompt.c:148-149`）；两次空串相等 → psql **照常加密并发出 ALTER**，把 `gcos_app` 口令置为**空口令**。该后果**无法由服务端断言识别**（属性不变性断言看不出验证器内容），只会在**提交之后**由认证门禁发现 |
| **BLK-3** | **运行期未知**（本任务禁止运行） | `/dev/tty` 在 `docker exec -i` 下是否确实不可打开、两行输入是否按序被两次提示各消费一行，均**只能由探针确认**；本任务不可连库，因此为 `UNKNOWN`，不得标 PASS |

### 1.2 七个待解问题的核验结果分布

| 待解问题 | `VERIFIED` | `STATICALLY_SUPPORTED` | `UNKNOWN` | `BLOCKED` |
|---|---|---|---|---|
| A 输入机制 | 4 | 3 | 1 | 0 |
| B 事务机制 | 4 | 2 | 1 | 1（BLK-1 派生） |
| C 日志与捕获风险 | 5 | 2 | 3 | 0 |
| D 实施命令流程 | 6 | 3 | 1 | 1（BLK-2） |
| E R-10 历史命中 | 3 | 1 | 0 | 0 |

### 1.3 关键正面结论（可放心沿用的部分）

1. `\password` **确实在客户端加密**，明文**不以明文离开 psql 进程**——与 REVIEW-003 §3 一致，且本轮取得源码级证据（`command.c:2148`、`fe-auth.c:1288-1306`）。
2. `-1`（`--single-transaction`）**能**为 `\password` 提供事务包裹，且失败时**由 psql 主动发 `ROLLBACK`**（`startup.c:363 / 427-435`）——不必在脚本里手写 `BEGIN`。
3. 存在一种**零写入探针**（不匹配探针）：两次输入不同值 → 只报 `Passwords didn't match.`，**源码保证此时不发出任何 ALTER**，可同时验证输入通道与事务回滚。
4. 严格禁止 `-E`：`PSQLexec()` 在 `ECHO_HIDDEN` 下会把**完整语句（含验证器）打到 stdout**（`common.c:587-605`）。

---

## 2. 取证方法与证据等级

### 2.1 四态定义（本轮强制口径）

| 标注 | 定义 |
|---|---|
| `VERIFIED` | 有**直接证据**（源码原文 / 官方文档原文），且结论**不依赖运行环境** |
| `STATICALLY_SUPPORTED` | 静态证据支持，但结论**依赖运行环境或版本匹配**，未运行验证 |
| `UNKNOWN` | 无法确认（需运行期证据） |
| `BLOCKED` | 存在**未解决阻塞**（含已证实的契约冲突或已验证的危险行为） |

### 2.2 证据来源

| 来源 | 说明 |
|---|---|
| PostgreSQL **`REL_16_6`** tag 源码 | 与容器内 `postgres:16.6` 同版本；**本报告所有行号均取自 `REL_16_6`** |
| 对比环境 | 另取 `REL_16_STABLE` 快照做行数比对：`command.c` 5803 vs 5917、`mainloop.c` 662 vs 665 行 → **行号不可混用**，故全部改用 16_6 |
| 官方文档 | `app-psql.html`（`-c`/`-1`/`ON_ERROR_STOP`/`\password`） |
| 本机事实 | `psql --version` → `command not found`；`pg_config` 不存在；`docker --version` → 29.9.3（**未连接**） |
| 容器事实 | `GCOS_BACKUP_SYSTEM/M24_PROVISION_RETRY2.json`：`docker run -d ... postgres:16.6`，**无 `-t`/`-i`** |

> 说明：宿主无 psql 客户端，**目标客户端只能是容器内 `postgres:16.6` 自带 psql**。因此行号以 16_6 为准。

---

## 3. A · psql 输入机制核验

### 3.1 两次输入的来源（A1–A3）

| 编号 | 核验项 | 结论 | 标注 | 证据 |
|---|---|---|---|---|
| A1 | `\password` 是否两次提示 | 是。首次 `Enter new password for user "%s": `，二次 `Enter it again: `，均 `echo=false` | `VERIFIED` | `command.c:2130`、`2132` |
| A2 | 两次输入是否必须一致 | 是。`strcmp(pw1,pw2) != 0` → `pg_log_error("Passwords didn't match.")`，`success=false`，**不发出任何 SQL** | `VERIFIED` | `command.c:2139-2143` |
| A3 | 输入实际来自哪个流 | `simple_prompt_extended()` 先 `fopen("/dev/tty","r"/"w")`；**两路任一失败**则 `termin=stdin; termout=stderr` | `VERIFIED`（代码路径）；具体落到哪一路 `STATICALLY_SUPPORTED` | `sprompt.c:95-96`、`110-117` |

### 3.2 TTY 有 / 无的差异（A4–A6）

| 编号 | 核验项 | 结论 | 标注 |
|---|---|---|---|
| A4 | 有 TTY（`docker exec -t`） | `/dev/tty` 可开 → 提示读写**均走控制终端**，stdin 管道里的两行**不会被消费**；且 PTY 可被 `script`/终端录制捕获 | `VERIFIED`（代码与机制）；**即禁止 `-t`** |
| A5 | 无 TTY（`docker exec -i`） | 无控制终端 → `fopen("/dev/tty")` 返回 `ENXIO` → 回退 `stdin/stderr`；提示写 **stderr**，输入读 **stdin** | `STATICALLY_SUPPORTED`（POSIX 语义 + 容器无 `-t`；**未经探针验证 → BLK-3**） |
| A6 | 提示会否泄露秘密 | 不会。仅写提示文本；`echo=false` 时非 TTY 下 `tcgetattr/tcsetattr` **失败但被忽略**（无终端可回显），管道输入本身无回显 | `VERIFIED` | `sprompt.c:119-126`、`154-166` |

> **代码质量观察（记录，非缺陷结论）**：无 TTY 时 `tcgetattr()` 返回失败但返回值被忽略，`t` 保持未初始化即参与 `t.c_lflag &= ~ECHO`，随后 `tcsetattr()` 亦失败。实际效果是"无终端可关回显"，但严格说是未检查返回值的未定义读。**不作为阻塞项**，仅记录以说明不得依赖该路径的"关回显"。

### 3.3 `-i` 与 `-t` 的区别及风险（A7）

| 形式 | stdin | PTY | `/dev/tty` | 本方案可用性 |
|---|---|---|---|---|
| `docker exec -i` | 保留（管道可写） | 无 | 打不开 → 回退 stdin | **唯一允许** |
| `docker exec -t` | 保留 | **有** | 可打开 → 抢走输入 | **禁止**（输入被终端吃掉 + 可被录制） |
| `docker exec`（无 `-i`） | 关闭 | 无 | — | **禁止**（提示读不到输入 → 触发 BLK-2 的 EOF 空口令） |

### 3.4 SQL 脚本输入与密码输入是否互相消费（A8）

| 编号 | 核验项 | 结论 | 标注 | 证据 |
|---|---|---|---|---|
| A8 | 脚本/命令与提示是否共用 stdin | **命令源为 `-c` 时：不共用**——官方文档明确「with `-c`/`-f`, psql does not read commands from standard input」；命令源为**重定向 stdin 脚本**时：**共用同一 `FILE *stdin`**，按 `fgets` 顺序消费，**极易错位** | 前者 `VERIFIED`（文档）；后者 `VERIFIED`（`input.c:206` + `pg_get_line.c:149` 同源 `fgets`） |

> **结论**：**禁止**用 `psql ... < script.sql` 这种"stdin 喂脚本"的形态跑 `\password`。只允许 `-c` 或 `-f` 两种命令源。

### 3.5 不回显 / 不进历史 / 不进日志（A9–A10）

| 编号 | 核验项 | 结论 | 标注 | 证据 |
|---|---|---|---|---|
| A9 | 是否写入 psql 历史 | 非交互（`-c`/`-f`）不写历史；`-X` 不读 psqlrc；仍建议 `PSQL_HISTORY=/dev/null` 兜底 | `VERIFIED`（文档 + `mainloop.c:65` 交互判定） |
| A10 | 官方对"不进日志"的表述边界 | 官方称 `\password` "makes sure that the new password does not appear in cleartext in the command history, the server log, or elsewhere"——该保证**仅针对明文**，**不覆盖验证器**，也不覆盖本机抓包与客户端侧捕获 | `VERIFIED`（文档原文；**边界须显式声明**） |

---

## 4. B · 事务机制核验

### 4.1 `\password` 自身的事务行为（B1–B3）

| 编号 | 核验项 | 结论 | 标注 | 证据 |
|---|---|---|---|---|
| B1 | `\password` 是否自带 `BEGIN`/`COMMIT` | **否**。`exec_command_password` 全程无事务控制语句 | `VERIFIED` | `command.c:2096-2180` 全文 |
| B2 | 它如何发出 ALTER | `PSQLexec(buf.data)` → `PQexec(pset.db, query)`（**简单查询协议**），无隐式提交 | `VERIFIED` | `command.c:2163`；`common.c:580`、`611` |
| B3 | 是否会额外发别的语句 | **会一条**：`PQencryptPasswordConn(..., NULL)` 先自问服务端 `show password_encryption` | `VERIFIED` | `fe-auth.c:1301-1306` |

> B3 的含义：**在 `BEGIN` 与 `ALTER` 之间必然插入一条 `show password_encryption`**（不含秘密）。它同时是一个**免费的健康检查**：若事务已处于 aborted 态，该语句失败 → 返回 NULL → psql 报错且**不发 ALTER**（fail-closed）。

### 4.2 `BEGIN; \password; 断言; COMMIT;` 是否成立（B4–B6）

| 编号 | 核验项 | 结论 | 标注 |
|---|---|---|---|
| B4 | 显式 `BEGIN` 后 `\password` 的 ALTER 是否落在该事务 | **是**。`PQexec` 在已有打开事务块的连接上执行，语句必然属于该事务块（PostgreSQL 协议语义：无 `autocommit` 概念，事务块由 `BEGIN` 显式开启） | `STATICALLY_SUPPORTED`（语义确定，仍需运行时确认 `PQTRANS_INTRANS`） |
| B5 | 是否可能意外 `COMMIT` | `\password` 路径**不会**。但 `SendQuery` 在 `AUTOCOMMIT=off` 时有自动 `BEGIN`（`common.c:1094-1108`），**默认 `AUTOCOMMIT=on` 不走该分支**；本方案不关闭 AUTOCOMMIT，避免双重事务 | `VERIFIED` |
| B6 | 断言失败如何可靠回滚 | 依赖 `-1` + `ON_ERROR_STOP`：断言以 `RAISE EXCEPTION` 失败 → `die_on_error` → `process_file` 返回 `EXIT_USER(3)` → **`startup.c:434` 发 `ROLLBACK`** 而非 `COMMIT` | `VERIFIED`（`mainloop.c:588`、`startup.c:427-435`、`settings.h:172`） |

### 4.3 psql 遇错是否继续（B7）

| 编号 | 核验项 | 结论 | 标注 |
|---|---|---|---|
| B7 | 无 `ON_ERROR_STOP` 时 | **继续执行后续语句**；`-1` 结尾仍会发 `COMMIT`（在 aborted 事务上被 PG 转成 `ROLLBACK`，但**退出码语义混乱**）。故 `ON_ERROR_STOP=1` 为**强制**，不是可选项 | `VERIFIED`（`startup.c:423-435`；`mainloop.c:376`） |

> **精确退出码**（实施核对用）：
> - 失败路径经 `-f` 脚本：**3**（`EXIT_USER`，`settings.h:172`）
> - 失败路径经 `-c` 动作：**1**（`EXIT_FAILURE`，`startup.c:404-408`）
> - 两者均非 0 → fail-closed；但**判定脚本必须接受 3 与 1，且不得把 1 当作"轻微错误"忽略**。

### 4.4 BLK-1：语句文本与授权契约不一致（B8）

| 编号 | 核验项 | 结论 | 标注 |
|---|---|---|---|
| B8 | `\password` 发出的**逐字文本** | `printfPQExpBuffer(&buf, "ALTER USER %s PASSWORD ", fmtId(user))` → 实发 `ALTER USER gcos_app PASSWORD '<SCRAM验证器>'`；**无 `WITH`，且是 `USER` 不是 `ROLE`** | `VERIFIED` | `command.c:2159-2161` |

对比冻结契约（REVIEW-003 §4）：

| | 授权文本（冻结） | S2-a 实发 |
|---|---|---|
| 关键字 | `ALTER ROLE` | **`ALTER USER`** |
| `WITH` | 有 | **无** |
| 角色名 | `gcos_app` | `gcos_app`（`fmtId` 对全小写+下划线不加引号） |
| 参数 | PASSWORD 值 | 加密验证器 |

> `ALTER USER` 在 PG 语法中是 `ALTER ROLE` 的同义写法，**语义等价**；但"唯一允许写语句"是**逐字契约**。助手**无权**把"等价"解释为"合规"，也无权改写授权文本。→ **BLK-1**。

---

## 5. C · 日志与捕获风险核验

### 5.1 逐项 GUC / 通道评估（S2-a 语境）

| 编号 | 通道 | S2-a 下暴露内容 | 标注 | 说明 |
|---|---|---|---|---|
| C1 | `pg_stat_activity.query` | **验证器**（ALTER 期间可见） | `STATICALLY_SUPPORTED` | 活动视图无法按语句关闭；需缩短窗口 |
| C2 | `pg_stat_statements` | **验证器**（若 `track_utility=on` 且未被 `SET LOCAL` 覆盖） | `UNKNOWN`（是否安装/取值未知） | 会话级 `pg_stat_statements.track='none'` 可降低 |
| C3 | `pgaudit` | **验证器**（若 `log='ddl'/'all'`） | `UNKNOWN`（是否存在） | 本任务不可查扩展列表 |
| C4 | `auto_explain` | 低（utility 语句通常无计划） | `UNKNOWN` | 不排除版本差异 |
| C5 | `log_min_error_statement` | **验证器**（ALTER 报错时整条录入） | `VERIFIED` 机制 / `UNKNOWN` 取值 | 默认 `error`；**与 `log_statement` 无关**，必须单独抑制 |
| C6 | 采样 GUC（`log_duration` / `log_min_duration_sample` / `log_statement_sample_rate` / `log_transaction_sample_rate`） | 验证器（若触发） | `UNKNOWN` 取值 | 需 `SET LOCAL` 全覆盖 |
| C7 | 外部日志采集（容器 stdout → sidecar） | **仅服务端日志内容**；若 C5 已录则随之流出 | `STATICALLY_SUPPORTED` | 属放大通道，非独立来源 |
| C8 | 本机抓包 | **验证器**（线上非明文）；若强制 TLS，服务器解密后仍可能入日志 | `STATICALLY_SUPPORTED` | S2 的关键收益：抓包**得不到明文** |
| C9 | 审计/可观测代理 | 验证器 | `UNKNOWN` | — |

### 5.2 结论（不得夸大）

- **S2-a 没有消除捕获风险，只是把"明文暴露"降级为"验证器暴露"。**
- 明文暴露面收缩为：**psql 进程内存 + 本机进程间管道 + 宿主 shell 环境变量**。
- 验证器暴露面仍包含 C1/C2/C3/C5/C6/C8/C9。验证器**不是秘密本身**，但在 `SCRAM-SHA-256$4096:<salt>$...` 形式下**可离线字典攻击**，故仍为 **MEDIUM**，不得记为 "none"。
- **严禁**"会话级 SET 已设 → 风险已消除"的表述。本轮明确：**SET 只减少，不消除**。

### 5.3 新发现的硬禁止项（本轮新增）

| 编号 | 发现 | 后果 | 标注 |
|---|---|---|---|
| C-10 | `PSQLexec()` 在 `ECHO_HIDDEN` 开启时把**完整语句打到 stdout**（含验证器） | 使用 `-E` 会**主动泄露验证器**到 stdout/日志文件 | `VERIFIED`（`common.c:587-605`） |
| C-11 | `-b`（`ECHO=errors`）/`-e`（`ECHO=queries`）会回显失败/发送的语句 | 断言失败时回显守卫 SQL（无秘密）；但 `-e` 对 `\password` 内部 ALTER 不生效，仍应禁止以缩小面 | `VERIFIED`（`startup.c:540-544`、`559-565`） |

→ **命令白名单中 `-E`、`-e`、`-b`、`-a` 一律禁止。**

---

## 6. D · 实施命令流程（摘要，完整版见 `S2A_COMMAND_FLOW_SPEC.md`）

### 6.1 推荐形态（在 BLK-1/2/3 解除后方可执行）

```
宿主 shell（已加载 db.env，明文仅在进程环境）
   │  printf 内建，写两行到管道（不经 argv）
   ▼
docker exec -i <CTR> psql -X -q -1 -v ON_ERROR_STOP=1 \
        -U <ADMIN> -d <DB> -f /tmp/s2a_step.sql      # 或 多个 -c
   ▲                              │
   │  stdin：两行口令              ├─ BEGIN（psql 自己发，startup.c:363）
   │  （/dev/tty 打不开才回退）     ├─ 守卫 DO 块（只读断言）
   │                              ├─ \password gcos_app  ← 读 stdin 两行，客户端加密
   │                              ├─ 不变性断言 DO 块（只读断言）
   │                              └─ COMMIT / ROLLBACK（psql 按退出状态决定）
```

### 6.2 关键规则

| 规则 | 内容 |
|---|---|
| R-1 | **必须 `-i`，绝不 `-t`**；`docker exec` 不得省略 `-i` |
| R-2 | **命令源只能 `-c` 或 `-f`**，禁止 `psql < script.sql` |
| R-3 | **必须 `-1`**（单事务）+ **必须 `-v ON_ERROR_STOP=1`** |
| R-4 | **禁止 `-E`/`-e`/`-b`/`-a`**（C-10/C-11） |
| R-5 | 明文只经 **stdin 管道**；禁止 argv、stdout/stderr、临时文件、`script`/`tee`/`set -x` |
| R-6 | 明文**不得**通过 `docker exec -e NAME` 进入容器环境（`/proc/<pid>/environ` 可读） |
| R-7 | 会话级 GUC 抑制以 **`SET LOCAL`** 写在事务内（随事务自动失效），不写入全局配置 |
| R-8 | 必须 `timeout`（防 `/dev/tty` 阻塞） |
| R-9 | 退出码必须**显式判定**（3 或 1 均视为失败；0 才是成功） |
| R-10 | 收尾必须 `unset` 明文变量、删除容器内临时脚本、断连 |

### 6.3 零写入探针（本轮设计，未执行）

**不匹配探针**：管道送入两个**互不相同的非秘密占位串**，命令仅 `-1 -c '\password gcos_app'`：

- 期望：stderr 出现 `Passwords didn't match.`，退出码 1，事务被 `ROLLBACK`。
- **源码保证零 ALTER**：`strcmp` 不等分支在 `PQencryptPasswordConn` **之前**返回（`command.c:2139-2143`），**不会执行任何 ALTER**。
- 一次探针同时证明：`/dev/tty` 不可用、两行被两次提示按序消费、失败即回滚、退出码非 0。
- **禁止**用"空输入探针"验证 EOF 行为——那正是 BLK-2 的危险路径。

---

## 7. E · R-10 历史命中（沿用基线，不新增）

| 编号 | 核验项 | 结论 | 标注 |
|---|---|---|---|
| E1 | 既有命中基线 | **SCOPE-B 会话 JSONL = 126 处**（跨 9 文件），属**既有/前序内容**，非本任务引入 | `VERIFIED`（沿用 003 实测基线） |
| E2 | 本轮新交付物 | SCOPE-A = **0 新命中** | `VERIFIED`（本轮实扫，见 `S2A_SECRET_SCAN_RESULT.txt`） |
| E3 | 历史归档处理 | **不删除、不改写、不清理**；仅登记位置与计数，值 `WITHHELD` | `VERIFIED` |
| E4 | 实施前要求 | 实施任务在备份前门禁须以**同一扫描器、同一判据**对 SCOPE-D（完整备份源）执行全量扫描 | `STATICALLY_SUPPORTED`（规则已定，未执行全量） |

> 分类器局限（同 003，重申）：启发式正则**非精确值比对**；SCOPE-C=0 **不能证明**历史开发字面量不存在。精确认定需读取值，而读取被禁。故该字面量依既有证据（26A/0001）**仍作为已知 R-10 项声明**。

---

## 8. 三项阻塞的解除条件

### BLK-1（语句文本）

解除需**创始人**二选一（助手不代选）：

| 选项 | 内容 | 影响 |
|---|---|---|
| L1-A | 授权文本明确增补 S2-a 形态：`ALTER USER gcos_app PASSWORD '<加密验证器>'`（声明 `ALTER USER ≡ ALTER ROLE`） | 保留 S2-a，新增一条被授权文本 |
| L1-B | 改选 **S2-b**（受审查的客户端验证器生成器 + 显式 `ALTER ROLE gcos_app WITH PASSWORD '<验证器>'`） | 语句**逐字**符合契约，无文本偏离 |

### BLK-2（EOF fail-open 空口令）

静态**无法**在服务端识别"输入来自 EOF"。可行的**纵深**（组合，缺一不可）：

| 层 | 措施 | 残余 |
|---|---|---|
| L2-1 | 管道前置守卫：`[ -n "${APP_PASSWORD:-}" ]`，空则**不进管道直接中止** | 不能防"非空但错值" |
| L2-2 | `set -o pipefail` + `timeout` | — |
| L2-3 | 运行**不匹配探针**先证明两行被按序消费 | 探针与实跑不在同一进程 |
| L2-4 | 实跑后**强制**独立认证门禁；失败即 STOP（**已提交则不可回滚**） | 空口令会**已落库**，只能新授权重同步 |
| L2-5 | 优先改选 S2-b（无提示、无 EOF 语义） | 需新脚本审查 |

> **诚实结论**：BLK-2 **不能**被完全消除，只能被"探测 + 门禁 + 可恢复重放"约束。这是 S2-a 的**结构性代价**，也是本轮判 BLOCKED 的主要技术理由。

### BLK-3（运行期未知）

解除需**实施任务**执行 §6.3 探针；探针未通过 → 直接 `BLOCKED`，**不得凭推断执行**。

---

## 9. S2-a 与 S2-b 的技术取舍（供创始人决策，不代选）

| 维度 | S2-a（原生 `\password`） | S2-b（受审查生成器） |
|---|---|---|
| 语句文本合规 | **不合规**（`ALTER USER`，无 `WITH`）→ BLK-1 | **逐字合规** |
| 输入通道复杂度 | 高（`/dev/tty`、EOF fail-open、`-i` 强制） | 低（只读 stdin，自建 EOF 检查） |
| 事务包裹 | 依赖 `-1`；已验证可回滚 | 显式 `BEGIN/COMMIT`，最直观 |
| 明文暴露面 | psql 内存 + 管道 + shell 环境 | **同** + 生成器内存 |
| 新增可审查代码 | 0（用官方 psql） | 有（需独立审查，属新攻击面） |
| 冒烟风险 | 空口令可被提交 | 生成器算法错误 → 验证器不匹配 → 门禁 FAIL（**不产生"空口令"这种静默态**） |
| 结论 | 需 L1-A 才可授权 | 需新增脚本审查，但**消除 BLK-1 与 BLK-2** |

---

## 10. 对 REVIEW-003 的更正与补充

| # | REVIEW-003 表述 | 本轮核验结果 |
|---|---|---|
| M-1 | §3.3「必须先在**同一会话**打开 `BEGIN;`」 | 成立，但**手写 `BEGIN` 非必需**：`-1` 由 psql 自动 `BEGIN` 并在失败时自动 `ROLLBACK`（`startup.c:363/434`），**且手写 `BEGIN` 与 `-1` 并存会产生重复 BEGIN 警告** |
| M-2 | §4「S2 形态：`ALTER ROLE gcos_app PASSWORD '<加密验证器>'`」 | **与实际不符**：S2-a 实发 `ALTER USER ...`（`command.c:2159`）→ BLK-1 |
| M-3 | §3.3「`docker exec -i`（无 `-t`）下 `/dev/tty` 通常不可用」 | 方向正确，但**不得以"通常"作为执行依据**；须探针确认（BLK-3） |
| M-4 | §3.3 未提 EOF 语义 | **新增**：EOF 返回空串（`sprompt.c:148-149`）→ 空口令 ALTER（BLK-2） |
| M-5 | 未提 `-E` | **新增**：`-E` 会把验证器打到 stdout（`common.c:587-605`），硬禁止 |
| M-6 | 未提 `PQencryptPasswordConn` 额外 `show password_encryption` | **新增**：事务内必有一条 `show password_encryption`（`fe-auth.c:1306`），无害但须登记 |

---

## 11. 保留不变的契约（未因本报告而改变）

1. 唯一目标：`gcos_app` 验证器 ↔ `APP_DB_PASSWORD` 同源于 `SRC-2`。
2. 唯一写操作：`ALTER ROLE gcos_app ... PASSWORD ...`（**S2-a 的偏离正是 BLK-1，未被本报告"追认"**）。
3. 事务回滚 + P2a 角色守卫 + P2c 属性不变性断言。
4. `pg_dump -Fc` 前置门禁；**dump 不能回滚口令**；`pg_dumpall --globals-only` 仍禁。
5. G12-003 只读后验 + 515 行 Catalog diff = 0。
6. 独立认证门禁（28P01 → STOP，不重试）。
7. CART-T1 / T1–T12 须**单独书面授权**（S-24）。

---

## 12. 静态验收

| 项 | 结果 |
|---|---|
| 七个待解问题是否逐条回答 | **7/7** |
| 每项是否四态标注 | **100%（无未标注结论）** |
| 是否出现明文/验证器字面量 | **0**（全占位符） |
| 是否声称"SET 消除全部风险" | **否**（§5.2 明确只减少） |
| 是否把未实测行为标 PASS | **否**（BLK-3 明确 UNKNOWN） |
| 是否修改 002/003 或冻结文件 | **否** |
| 是否连库/执行 SQL | **否** |

---

## 13. 交付清单

| 文件 | 作用 |
|---|---|
| `GCOS_MVP05_S2_S2A_TECHNICAL_VERIFICATION_REPORT.md` | 本报告 |
| `S2A_COMMAND_FLOW_SPEC.md` | 可审查命令流程（输入通道/事务/错误/脱敏/清理/F-01..F-20） |
| `S2A_SECURITY_RISK_MATRIX.md` | 捕获面 × 方案对比 + 风险登记 |
| `GCOS_APP_CREDENTIAL_SYNC_IMPLEMENTATION_DRAFT.md` | 实施草案（阶段/门禁/断言/回滚/门禁） |
| `GCOS_MVP05_S2_S2A_TECHNICAL_VERIFICATION_001_SHA256.csv` | SHA-256 清单（含自校验） |

---

## 14. 最终状态与停止声明

### 最终状态

**`BLOCKED — S2-A NOT SAFE TO AUTHORIZE`**

- 阻塞：**BLK-1**（语句文本违约，已证实）、**BLK-2**（EOF 空口令 fail-open，已证实）、**BLK-3**（输入通道未探针确认）。
- 设计本身**已完成且可审查**；判 BLOCKED 指"**当前形态不得授权执行**"，非"分析未完成"。

### 授权状态

**`PENDING — AWAITING FOUNDER APPROVAL`**

- 本任务**不产生**任何数据库实施授权。
- 解除 BLK-1 需创始人选择 L1-A / L1-B；解除 BLK-3 需实施任务跑探针；BLK-2 只能纵深约束。

### 停止声明

本任务到此**立即停止**。未连接 PostgreSQL/Docker，未执行 `\password`/SQL/`ALTER ROLE`/Migration，未读取或输出任何密码或验证器，未修改源码/环境/角色，未执行 CART-T1/T1–T12，未覆盖任何既有报告或冻结文件，未删除/改写/清理历史归档。
