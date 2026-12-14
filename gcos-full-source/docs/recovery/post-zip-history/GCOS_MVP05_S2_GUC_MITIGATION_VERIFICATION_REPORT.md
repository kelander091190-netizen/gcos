# GCOS MVP-05 S2 — GUC Mitigation 静态核验报告

| 项 | 值 |
|---|---|
| 任务编号 | `GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-SYNC-GUC-MITIGATION-VERIFICATION-001` |
| 上游任务 | `GCOS-MVP05-S2-LIBPQ-BINDING-FEASIBILITY-001` |
| 核验对象 | PostgreSQL **16.6**（`REL_16_6` 源码 + 官方文档 16） |
| 任务性质 | **严格静态**：只读源码与文档，不连接、不执行、不安装 |
| 生成日期 | 2026-11-29 |
| 最终状态 | **`PARTIAL — PARTIAL MITIGATION ONLY`** |

> 本报告的 `PARTIAL` **不是**措辞保守，而是核验结论：六类通道中真正被"事务级 GUC"彻底关闭的只有两类；
> 两类只能以**制造审计空白**为代价关闭（须单独授权）；一类完全无法核验；一类在本层不可控。
> 本报告**不**构成安装、连接、SQL 写入、`ALTER ROLE`、Migration 或 CART-T1 的任何授权。

---

## §0 结论摘要

1. **`pg_stat_statements.track_utility` 可以事务内 `SET LOCAL`**，且一旦为 `off`，目标 `ALTER ROLE` 会**完全绕过**统计存储路径——这是 `VERIFIED`，不是推测（机制链见 §6.2）。
2. **但该抑制有三个会静默失效的前置条件**，任一不满足即"看起来成功、实际未抑制"：
   - 不在同一个事务内（`SET LOCAL` 只作用到本事务结束，官方原文 + `AtEOXact_GUC`）；
   - 目标库未预加载 `pg_stat_statements` 时，写入的是一个**占位 GUC**（静默成功、无告警），`current_setting()` 会返回 `off` 造成假阳性；
   - 执行者不是超级用户且未获 `GRANT SET ON PARAMETER`。
   这三条**必须用 `pg_settings` 断言关闭**，不能用 `current_setting()` 自证（§6.4）。
3. **`log_statement` 与 `log_min_error_statement` 也能用 `SET LOCAL` 压到不记录语句文本**，但这等于在事务内**关掉本次特权变更的审计记录**——与"可审计"目标直接冲突，因此列为**需创始人单独授权**的选项，而不是默认动作（§8、§10）。
4. **`pgaudit` 与外部日志采集无法由核心 GUC 控制**：前者是否存在、是否会记录、能否被会话级抑制，本次均为 `UNKNOWN`；后者在 PostgreSQL 之外，`BLOCKED`（本层不可控）。
5. **`pg_stat_activity` 能关，但会留下"可被观察的异常"**：`track_activities=off` 时该会话的 `state` 变为 `disabled`、`query` 被清空（`backend_status.c:534-549`）。这既是"不泄露验证器"，也是"明显有人在关监控"——对安全团队是可告警信号（§7）。
6. **即使全部抑制成功，验证器仍会出现在**：客户端进程内存、网络报文、以及**服务端 WAL 与 `pg_authid`**（那是它本来的存放位置）。这些不是本方案能消除的暴露，属设计使然（§10 R-5）。
7. **推荐执行顺序**分四阶段：静态前置 → **无秘密演练（Phase 0，不产生验证器、不执行 ALTER）** → 实际写入（另行授权）→ 后验。全部门禁 fail-closed，任一断言不通过即 `ROLLBACK` 且不得重试（§9）。

---

## §1 边界声明与执行记录

### §1.1 本次实际执行的只读动作

| 动作 | 说明 | 是否触碰数据库 |
|---|---|---|
| 抓取并阅读 `REL_16_6` 源码 | `guc.c`、`guc_tables.c`、`guc_funcs.c`、`backend_status.c`、`pgstatfuncs.c`、`xact.c`、`utility.c`、`elog.c`、`postgres.c`、`pg_stat_statements.c`、`queryjumblefuncs.c`、`fe-auth.c` | 否 |
| 抓取并阅读官方文档 16 | `sql-set`、`runtime-config-statistics`、`runtime-config-logging`、`pgstatstatements` | 否（HTTP 只读） |
| 复算既有交付物哈希 | S2A / S2B / LIBPQ / REVIEW-002 / REVIEW-003 / PREPARATION-001 / 冻结基线 | 否 |

### §1.2 明确未执行（逐条对照任务书禁令）

| 禁令 | 状态 |
|---|---|
| 安装 `psycopg2`、`psycopg` 或其他依赖 | **未执行** |
| 创建虚拟环境 | **未执行** |
| 连接 PostgreSQL 或 Docker | **未执行**（无 `psql`、无 `docker exec`、无 TCP 探测） |
| 执行 SQL / `ALTER ROLE` / Migration / 任何写操作 | **未执行** |
| 读取、生成、输出、比较明文口令与 SCRAM 验证器 | **未执行** |
| 修改源码、配置、冻结文件、历史报告、审批文件 | **未执行** |
| 执行 CART-T1 / T1–T12 | **未执行** |
| 执行真实凭证同步 | **未执行** |

### §1.3 环境事实（沿用并复核）

| 项 | 值 | 标签 |
|---|---|---|
| 宿主 `psql` | 不存在 | VERIFIED（前序任务实测） |
| 宿主 `libpq.dll` / PostgreSQL 安装目录 | 均不存在 | VERIFIED |
| 目标容器 | `postgres:16.6`，`-p 127.0.0.1:55432:5432` | VERIFIED（前序任务） |
| 目标库 GUC 实际取值 | `log_statement` / `log_min_error_statement` / `pg_stat_statements` 是否加载 | **UNKNOWN**（本次禁止连接） |

---

## §2 判定口径（四态）

| 标签 | 含义 | 证据要求 |
|---|---|---|
| `VERIFIED` | 源码或官方文档直接确证 | `文件:行号` 或文档原文 |
| `STATICALLY_SUPPORTED` | 由已确证事实逻辑闭合推出 | 列出推导链 |
| `UNKNOWN` | 未核验或当前授权下不可核验 | 写明如何转为 `VERIFIED` |
| `BLOCKED` | 已确证不可行 / 本层不可控 | 给出证伪或边界证据 |

**纪律**：`UNKNOWN` 不得在后续章节被当作事实；`STATICALLY_SUPPORTED` 不得表述为 `VERIFIED`。

---

## §3 GUC 基线事实

| GUC | 上下文 | 默认值 | 可否会话级 `SET` | 可否 `SET LOCAL` | 权限要求 | 标签 |
|---|---|---|---|---|---|---|
| `pg_stat_statements.track_utility` | `PGC_SUSET` | `true` | 是 | 是 | 超级用户，或 `GRANT SET ON PARAMETER` | VERIFIED |
| `track_activities` | `PGC_SUSET` | `true` | 是 | 是 | 同上 | VERIFIED |
| `log_statement` | `PGC_SUSET` | `none`（`LOGSTMT_NONE`） | 是 | 是 | 同上 | VERIFIED |
| `log_min_error_statement` | `PGC_SUSET` | `ERROR` | 是 | 是 | 同上 | VERIFIED |
| `log_min_duration_statement` | `PGC_SUSET` | `-1`（关闭） | 是 | 是 | 同上 | VERIFIED |

**源码定位**

- `pg_stat_statements.track_utility`：`pgss.c:420-429` `DefineCustomBoolVariable(..., true, PGC_SUSET, 0, NULL, NULL, NULL)`。
  **无 assign hook**（末三个 `NULL`）→ GUC 机制直接写全局变量 `pgss_track_utility`，`SET` 后**立即生效**，无延迟。
- `track_activities`：`guc_tables.c:1383-1392`，`&pgstat_track_activities`（`:1389`）、默认 `true`（`:1390`）。
- `log_statement`：`guc_tables.c:4712-4721`，默认 `LOGSTMT_NONE`（`:4717`）。
- `log_min_error_statement`：`guc_tables.c:4700-4711`，默认 `ERROR`（`:4707`）。
- `log_min_duration_statement`：`guc_tables.c:2889-2898`，默认 `-1`（`:2896`）。

**权限路径（两条，均 VERIFIED）**

- 超级用户：`guc_funcs.c:64` 以 `superuser() ? PGC_SUSET : PGC_USERSET` 作为上下文传入，超级用户直接放行。
- 非超级用户：同一行使其以上下文 `PGC_USERSET` 提交，从而进入 `guc.c:3502-3519` 的 `pg_parameter_aclcheck(name, srole, ACL_SET)` 判定；未获授权即
  `ERROR: permission denied to set parameter "..."`（`guc.c:3514-3518`）→ **fail-closed**。

**官方文档原文**

> `pg_stat_statements.track_utility` controls whether utility commands are tracked by the module. Utility commands are all those other than SELECT, INSERT, UPDATE, DELETE, and MERGE. The default value is on. Only superusers can change this setting. — `pgstatstatements.html`

> Only superusers and users with the appropriate SET privilege can change this setting. — `runtime-config-statistics.html`（`track_activities`）、`runtime-config-logging.html`（三个日志 GUC）

---

## §4 九问逐条回答

### Q1 `pg_stat_statements.track_utility` 是否允许事务内 `SET LOCAL`？

**`VERIFIED`（允许）**，但需满足两个前提。

- `SET LOCAL` 对任何可通过 `SET` 修改的 GUC 都适用；`ExecSetVariableStmt` 把 `stmt->is_local` 映射为 `GUC_ACTION_LOCAL`（`guc_funcs.c:43-45`）。
- 事务内该动作在 GUC 栈上登记为 `GUC_LOCAL`（`guc.c:2161-2162`），并在事务结束时回退（见 Q5）。
- 该 GUC 为 `PGC_SUSET` 且**无 assign hook**（`pgss.c:420-429`），因此 `SET LOCAL ... = off` 后，后续同事务语句中的 `pgss_ProcessUtility` 读取 `pgss_track_utility` 立即得到 `false`。

**前提 1**：必须在事务块内（否则只是一条 `WARNING`，见 Q3）。
**前提 2**：扩展必须已加载（否则写入的是占位变量，见 Q1 附注与 §6.4）。

**附注（关键陷阱，`VERIFIED`）**：若 `pg_stat_statements` 未在 `shared_preload_libraries` 中，`pg_stat_statements.track_utility` 这个名称**并不存在**；此时 `SET` 不会报错，而是按"自定义变量"规则**静默创建占位变量**：

- `guc.c:1191-1235`：`find_option(name, true, ...)` 发现名称含 `.` 且通过 `valid_custom_variable_name()` 与保留前缀检查后，直接 `add_placeholder_variable()`；
- `guc.c:1127`：占位变量带 `GUC_NO_SHOW_ALL | GUC_NOT_IN_SAMPLE | GUC_CUSTOM_PLACEHOLDER`，且 `context = PGC_USERSET`（`guc.c:1124`）——**任何用户都能"设置成功"**；
- 因此 `current_setting('pg_stat_statements.track_utility')` 会返回 `off`，**制造假阳性**。

**该陷阱的安全后果是有限的**（扩展未加载 ⇒ 统计通道本就不存在），但它会让"断言通过"失去意义，所以探测方式必须改为 `pg_settings`（占位变量被 `GUC_NO_SHOW_ALL` 过滤，见 `guc_funcs.c:486`），不能在设置后自证。

---

### Q2 设置该参数是否需要超级用户或特定角色权限？

**`VERIFIED`（需要，但非只有超级用户）**

- 上下文为 `PGC_SUSET`（`pgss.c:425`）。
- 超级用户直接可设；非超级用户需 `GRANT SET ON PARAMETER pg_stat_statements.track_utility TO <role>`，判定点在 `guc.c:3502-3519`。
- 不满足时返回 `ERROR`（非 `WARNING`）→ 语句失败、事务中止 → **不会"静默不抑制"**。
- 官方文档："Only superusers can change this setting."（未提及 `SET` 授权，属文档表述宽于实现，实测以源码为准）。

**含义**：若执行账号不是超级用户且未获授权，方案在第 3 步即失败，属可接受的 fail-closed；但**不得**因此改用更高权限账号之外的手段绕过。

---

### Q3 `SET LOCAL ... = off` 是否在当前事务内生效？

**`VERIFIED`（生效）**，且**仅在当前事务内**。

- 官方文档原文："The effects of `SET LOCAL` last only till the end of the current transaction, whether committed or not."（`sql-set.html`）
- 机制：`GUC_ACTION_LOCAL` 在栈上登记为 `GUC_LOCAL`（`guc.c:2161-2162`），栈条目挂在 `TopTransactionContext`（`guc.c:2149-2152`）。

**但"不在事务块内"时只是一条 `WARNING`，不报错（`VERIFIED`，最常见的静默失效）**：

- `guc_funcs.c:58-61`：`if (stmt->is_local) WarnNoTransactionBlock(isTopLevel, "SET LOCAL");`
- `xact.c:3588-3592`：
  ```c
  ereport(throwError ? ERROR : WARNING,
          (errcode(ERRCODE_NO_ACTIVE_SQL_TRANSACTION),
           errmsg("%s can only be used in transaction blocks", stmtType)));
  ```
- 随后**仍然继续**调用 `set_config_option(...)`（`guc_funcs.c:62-66`），值只作用于该语句自身的隐式事务，语句一结束即失效。
- 更隐蔽的变体：`SELECT set_config('...','off',true)` 走 `set_config_by_name`（`guc_funcs.c:332-370`），**连这条 `WARNING` 都没有**，且会把 `off` 作为函数返回值回显——看上去"成功了"。

**结论**：`SET LOCAL` 的有效性等价于"`SET LOCAL` 与 `ALTER ROLE` 处于同一事务"。这一条**必须由断言证明**，不能靠代码书写顺序推定。

---

### Q4 目标 `ALTER ROLE` 是否会完全绕过 `pg_stat_statements` 存储路径？

**`VERIFIED`（会完全绕过）**，前置条件是 Q3 的同一事务 + 目标 GUC 真实存在且已为 `off`。

机制链（每条独立可核）：

1. `pgss_ProcessUtility` 的分支条件：`pgss.c:1122-1123`
   ```c
   if (pgss_track_utility && pgss_enabled(exec_nested_level) &&
       PGSS_HANDLED_UTILITY(parsetree))
   ```
   `pgss_track_utility` 为 `false` ⇒ 整个分支不进入。
2. 转而执行 `else` 分支：`pgss.c:1198-1209`——只做 `prev_ProcessUtility` / `standard_ProcessUtility` 转发，**没有任何 `pgss_store` 调用**。
3. 因此既不写统计项，也不写 `qtext_store`，**原始文本与规范化文本都不会入库**。
4. 解析阶段亦不补录：`pgss_post_parse_analyze` 的早记录分支要求 `jstate->clocations_count > 0`（`pgss.c:847`），而 `ALTER ROLE ... PASSWORD` 的口令值是 `DefElem` 内的 `String` 节点、非 `Const`，不产生 clocation → 计数为 0 → 不触发。
5. `ALTER ROLE` 属 utility（官方："Utility commands are all those other than SELECT, INSERT, UPDATE, DELETE, and MERGE."），不存在执行器钩子补记的路径（utility 无 plan）。

**反向对照（不开抑制时确会入库）**：`pgss.c:1087` 在强制置零**之前**捕获 `saved_queryId`，`postgres.c:996` + `queryjumblefuncs.c:124-133` 保证 utility 的 queryId 恒非零，故走 `:1187` 的 `pgss_store(..., saved_queryId, ..., NULL, NULL)`；`jstate` 为 `NULL` ⇒ `:1291-1297` 不做规范化 ⇒ 存**原始文本**。此结论与上游任务一致，本次复核未推翻。

**结论**：抑制有效时，该通道**从"持久落盘"变为"完全不记录"**，不是"记录得更少"。

---

### Q5 事务提交和回滚后，原参数是否恢复？

**`VERIFIED`（两者都恢复）**

- 提交：`xact.c:2362`、`:2648` 调 `AtEOXact_GUC(true, 1)`。
- 回滚：`xact.c:2863` 调 `AtEOXact_GUC(false, 1)`。
- 恢复逻辑：`guc.c:2258-2270`
  ```c
  if (!isCommit)            /* if abort, always restore prior value */
      restorePrior = true;
  ...
  else if (stack->nest_level == 1)   /* transaction commit */
  {
      if (stack->state == GUC_SET_LOCAL) restoreMasked = true;
      else if (stack->state == GUC_SET) { /* keep current */ }
      else            /* must be GUC_LOCAL */
          restorePrior = true;
  }
  ```
- 实际回落动作在 `guc.c:4959-4964`（`case GUC_LOCAL:` → 以 `GUC_ACTION_LOCAL` 重新应用 prior 值）。
- 子事务：`xact.c:5023`、`:5186` 同构处理。
- 文档："whether committed or not"（`sql-set.html`）。

**含义**：抑制**不会**污染该会话或连接池中的后续使用；这对连接池复用场景是必要条件。

---

### Q6 `pg_stat_activity` 是否仍可能暴露完整验证器？

**`VERIFIED`（默认会；可关，但留有可观察痕迹）**

**默认（`track_activities = on`）会暴露：**

- 执行期：`postgres.c:1033` `pgstat_report_activity(STATE_RUNNING, query_string)`；`:1415`、`:1685`、`:2169` 同类上报点，均为**原始语句文本**。
- 长度：`track_activity_query_size` 默认 **1024 字节**（`runtime-config-statistics.html`）。`ALTER ROLE gcos_app WITH PASSWORD '<verifier>'` 约 130 字符，**完整落入**，不截断。
- 可见性：仅超级用户、`pg_read_all_stats` 成员、会话属主（文档同页）。
- **执行后仍保留**：`postgres.c:4628` `pgstat_report_activity(STATE_IDLE, NULL)`；而 `backend_status.c:615-620` 只在 `cmd_str != NULL` 时才覆盖文本 → **idle 状态下保留上一条语句文本**。也就是说，提交完成到断连之间，验证器仍可被读到。

**开启 `SET LOCAL track_activities = off` 后可关（`VERIFIED`）：**

- `backend_status.c:534-549`：当 `!pgstat_track_activities` 时，不但不写入，还会**主动擦除**：`st_state = STATE_DISABLED`、`st_activity_raw[0] = '\0'`、`st_query_id = 0`、`wait_event_info = 0`。
- `backend_status.c:640`：`pgstat_report_query_id()` 同样被 `!pgstat_track_activities` 短路。
- 视图映射：`pgstatfuncs.c:386-387` `STATE_DISABLED` → `"disabled"`；`:394-396` `query` 列直接取 `st_activity_raw`（已空）。

**代价（必须如实声明）**：该会话在 `pg_stat_activity` 中显示为 `state = 'disabled'`、`query` 为空。这本身是**异常信号**，任何具备监控能力的人都能看到"有人在关活动追踪"。也就是说：**用"泄露验证器"换成了"泄露规避意图"**。

---

### Q7 `ALTER ROLE` 失败时 `log_min_error_statement` 是否仍可能记录验证器？

**`VERIFIED`（默认会）**

- `elog.c:2726`：`if (!is_log_level_output(edata->elevel, log_min_error_statement)) return;` —— 是否附加语句文本由该 GUC 在**报错时刻**的取值决定。
- `elog.c:3280-3281`：`appendStringInfoString(&buf, _("STATEMENT:  ")); append_with_tabs(&buf, debug_query_string);` —— 记录的是**完整原始语句**。
- 默认值 `ERROR`（`guc_tables.c:4707`）⇒ 语句触发 `ERROR` 及以上即记录整条语句。
- 文档原文："The default is ERROR... To effectively turn off logging of failing statements, set this parameter to PANIC."（`runtime-config-logging.html`）

**可抑制（`VERIFIED` 语义，代价见 §8）**：`SET LOCAL log_min_error_statement = 'panic'`，使 `is_log_level_output(ERROR, PANIC)` 为假 ⇒ 不附加 `STATEMENT:` 字段。

**必须说清的限制**：
- 只抑制**语句文本**，不抑制错误消息本身（错误消息里通常只有角色名、语法位置，不含验证器）。
- 若失败发生在 `SET LOCAL` **之前**（如 `BEGIN` 失败、连接失败），本抑制无效——但那时也尚未构造验证器，无泄露。
- 若语句在**解析前**就被拒绝（如超出 `max_stack_depth`），同样走该 GUC 判定。

---

### Q8 是否存在任何 GUC 无法控制的 `pgaudit`、外部采集或审计通道？

**`UNKNOWN` / `BLOCKED`（存在，且不可在本层关闭）**

| 通道 | 判断 | 理由 |
|---|---|---|
| `pgaudit` | **UNKNOWN** | 第三方扩展；是否存在、`pgaudit.log` 取值、是否接受会话级抑制，均需连接或读其配置才能确认。核心 GUC 对其**无约束力**。若其记录 DDL/WRITE，则验证器会在**核心日志之外**另存一份。 |
| 外部日志采集（`docker logs`、fluentd/filebeat/syslog 转发、集中平台） | **BLOCKED（本层不可控）** | 采集的是服务端已经写出的日志字节流；即使把 `log_statement`/`log_min_error_statement` 压到最低，采集链路本身的**留存、复制、跨境传输**不受 PostgreSQL 控制。 |
| 审计型 WAL 归档 / 逻辑复制 | **STATICALLY_SUPPORTED（不可消除）** | `ALTER ROLE` 的目录变更必然进 WAL；归档链路会把字节带到别处。属凭据存储的固有属性。 |
| `auto_explain` | **STATICALLY_SUPPORTED（不适用）** | 其钩子在计划执行处；`ALTER ROLE` 无 plan，不会被其捕获。 |
| `log_min_duration_statement = 0` | **VERIFIED（同类风险，需一并处置）** | 为 0 时记录每条语句的文本与耗时（`runtime-config-logging.html`）；默认 `-1` 关闭。若目标库被设为 0，则即使 `log_statement = none` 也会记录。 |

**结论**：**"用 GUC 关掉全部持久暴露"在原理上不成立**。能关的是 PostgreSQL 核心的两张表与两类核心日志；关不掉的是扩展审计、外部采集与 WAL。

---

### Q9 （补充）抑制方案会不会破坏审计本身？

**`VERIFIED`（会，且这是本任务最需要创始人裁决的取舍）**

- 关 `log_statement` ⇒ 成功路径的 `statement:` 记录消失（`postgres.c:1073-1080`，`errhidestmt(true)` 时连 `STATEMENT:` 也省略）。
- 关 `log_min_error_statement` ⇒ 失败路径的语句文本消失（`elog.c:2726`）。
- 两者叠加后，**这次特权凭据变更在服务端日志中几乎不留语句级痕迹**（只剩权限/角色属性层面的可查事实）。

这不是"顺手多做一步"，而是**用一个控制目标（保密）去削弱另一个控制目标（可审计）**。因此本报告把它列为**需单独授权的选项**，并给出补偿控制（§9 Phase 2 与 §10 R-3）。

---

## §5 六类暴露通道核验矩阵

| # | 通道 | 默认是否含验证器 | 是否持久 | 事务内 GUC 能否关闭 | 关闭手段 | 标签 |
|---|---|---|---|---|---|---|
| 1 | `pg_stat_statements`（含其文本文件） | **是**（原始文本） | **是**（落盘、跨重启） | **能，且彻底** | `SET LOCAL pg_stat_statements.track_utility = off` | **VERIFIED** |
| 2 | `pg_stat_activity` | **是**（执行期 + idle 保留） | 否（内存，断连即消失） | **能**（但留 `state='disabled'` 痕迹） | `SET LOCAL track_activities = off` | **VERIFIED** |
| 3 | `log_statement`（成功路径） | 取决于取值（`ddl`/`all` 时**是**） | 是（文件/采集） | 能（代价：审计空白） | `SET LOCAL log_statement = 'none'` | **VERIFIED**（语义）/ **UNKNOWN**（目标库取值） |
| 4 | `log_min_error_statement`（失败路径） | 默认**是** | 是 | 能（代价：审计空白） | `SET LOCAL log_min_error_statement = 'panic'` | **VERIFIED**（语义）/ **UNKNOWN**（目标库取值） |
| 5 | `pgaudit` | 若安装且覆盖 DDL/WRITE 则**是** | 是 | **不能确认** | — | **UNKNOWN** |
| 6 | 外部日志采集 | 随 3/4/5 扩散 | 是（保留期不受控） | **不能** | — | **BLOCKED** |

**补充通道（不在六类之内，但必须一并声明）**

| # | 通道 | 说明 | 标签 |
|---|---|---|---|
| 7 | WAL / 归档 / `pg_authid` | 验证器的**设计存放位置**，必然持久 | STATICALLY_SUPPORTED（不可消除） |
| 8 | 客户端进程内存 / 网络报文 | 生成与传输的必经路径 | STATICALLY_SUPPORTED（不可消除） |
| 9 | `log_min_duration_statement = 0` 时的时长日志 | 同类文本记录 | VERIFIED（需核验取值） |

---

## §6 `SET LOCAL` 对统计通道的实际控制能力

### §6.1 控制点在哪一行

`pgss_ProcessUtility` 的入口判定（`pgss.c:1122-1123`）在**每条 utility 语句执行时**读取全局 `pgss_track_utility`。因为该 GUC 无 assign hook（`pgss.c:420-429` 末三参 `NULL`），`SET` 生效是**同步**的——不存在"要等下一次事务才生效"的窗口。

### §6.2 完整机制链（抑制有效时）

```
BEGIN                                   -- 同一事务开始
SET LOCAL pg_stat_statements.track_utility = off
   └─ ExecSetVariableStmt → GUC_ACTION_LOCAL          guc_funcs.c:43-45
   └─ 栈登记 GUC_LOCAL（TopTransactionContext）        guc.c:2149-2152 / 2161-2162
   └─ 无 assign hook → 全局 pgss_track_utility = false  pgss.c:420-429
ALTER ROLE gcos_app WITH PASSWORD '<verifier>'
   └─ pgss_ProcessUtility 条件为假                      pgss.c:1122
   └─ else 分支仅转发，无 pgss_store                    pgss.c:1198-1209
   └─ 解析期无 clocation（PASSWORD 是 String 非 Const） pgss.c:847
COMMIT
   └─ AtEOXact_GUC(true,1) → GUC_LOCAL 回退            xact.c:2362 + guc.c:2258-2270
```

### §6.3 三个必须验证的前置条件

| 编号 | 条件 | 不满足时的表现 | 探测方法 |
|---|---|---|---|
| P-1 | 处于同一事务 | `SET LOCAL` 只发 `WARNING`，随后失效（`xact.c:3588-3592`） | 在**后续语句**中读回值；若已回退即证明不在同一事务 |
| P-2 | 目标 GUC 真实存在（扩展已 preload） | 写入占位变量，`current_setting` 假阳性（`guc.c:1191-1235`、`:1127`） | `SELECT ... FROM pg_settings WHERE name = '...'`（占位被 `GUC_NO_SHOW_ALL` 过滤，`guc_funcs.c:486`） |
| P-3 | 执行者具权限 | `ERROR`，事务中止（`guc.c:3514-3518`） | 无需额外探测，失败即 fail-closed |

### §6.4 为什么断言必须用 `pg_settings` 而不是 `current_setting`

| 场景 | `current_setting()` | `pg_settings` 是否有行 | 真实状态 | 用 `current_setting` 断言 | 用 `pg_settings` 断言 |
|---|---|---|---|---|---|
| 扩展已加载 + 已 SET | `off` | 有，`setting = off` | 通道已关 | 通过 ✓ | 通过 ✓ |
| 扩展未加载（占位） | `off` | **无行** | 通道本就不存在 | **误判为"已抑制"** ✗ | 识别为"通道不存在" ✓ |
| 不在同一事务 | 旧值 | 有 | 未抑制 | 失败 ✓（但需在后续语句读） | 失败 ✓ |
| 非超级无授权 | 报错 | 有 | 未抑制 | 语句已失败 ✓ | 语句已失败 ✓ |

**结论**：`pg_settings` 的存在性是"扩展已加载"的唯一可靠判据；`current_setting` 只用于读值，不用于判存在。

---

## §7 `pg_stat_activity` 的残余风险

| 风险 | 内容 | 标签 | 处置 |
|---|---|---|---|
| A-1 | 默认配置下，执行期与 idle 期均可读到完整验证器（`postgres.c:1033`、`:4628`；`backend_status.c:615-620`） | VERIFIED | 采纳 `track_activities=off`，或**执行后立即断开连接**缩短窗口 |
| A-2 | 抑制后 `state='disabled'` 是显眼的异常信号（`pgstatfuncs.c:386-387`），可能触发安全告警 | VERIFIED | 需在变更单中**预告**该异常，避免被当成入侵 |
| A-3 | 断连后条目消失，但若使用连接池，会话被复用则会延续 | STATICALLY_SUPPORTED | 要求专用连接、用后即关，不复用 |
| A-4 | `track_activities` 是 `PGC_SUSET`，非超级无授权即报错 | VERIFIED | fail-closed，无需额外处理 |
| A-5 | 文本截断在 `track_activity_query_size`（默认 1024B）；若被调小到 < 130，则只泄露前缀 | VERIFIED | 不能依赖截断作为控制（前缀同样敏感） |

**窗口计算（用于风险评估，非精确承诺）**：未开抑制时，暴露窗口 = `ALTER` 执行时长 + 事务收尾 + 至断连的时长；对端 1 秒轮询的监控，命中概率与该窗口同阶。开抑制后窗口为 0（但留下 A-2 痕迹）。

---

## §8 失败路径与日志残余风险

### §8.1 失败路径分级

| 失败点 | 语句文本是否可能落日志 | 验证器是否已生成 | 处置 |
|---|---|---|---|
| 连接 / 认证失败 | 否（无语句） | 否 | 中止 |
| `BEGIN` 失败 | 否 | 否 | 中止 |
| `SET LOCAL` 失败（权限） | 仅 `SET` 语句文本（无秘密） | 否 | 中止，`ROLLBACK` |
| 断言失败 | 仅断言 `SELECT` 文本 | 否 | 中止，`ROLLBACK` |
| **验证器生成失败** | 否 | 否 | 中止 |
| **`ALTER ROLE` 语法/权限失败** | **是**（`elog.c:2726`、`:3280-3281`） | 是 | 需 `log_min_error_statement='panic'` 才可抑制 |
| `ALTER` 后断言失败 | 是（同上） | 是 | 同上；且必须 `ROLLBACK` |
| `COMMIT` 失败 | 视具体错误 | 是 | 必须确认回滚，不得重试 |
| 提交后独立认证失败 | 否 | 是（已入库） | 不得"重试一次"掩盖；单因排查（不得直接归因为口令错误） |

### §8.2 日志侧残余风险

| 风险 | 内容 | 标签 |
|---|---|---|
| L-1 | `log_statement = ddl/all` 时成功路径记录整条语句（`postgres.c:1073-1080`；文档："may reveal sensitive data and even contain plaintext passwords"） | VERIFIED（语义）/ UNKNOWN（取值） |
| L-2 | `log_min_error_statement` 默认 `ERROR`，失败路径记录整条语句 | VERIFIED（语义）/ UNKNOWN（取值） |
| L-3 | `log_min_duration_statement = 0` 时另有一条时长日志含文本 | VERIFIED（语义）/ UNKNOWN（取值） |
| L-4 | 抑制日志 = 制造审计空白（§4 Q9） | VERIFIED（取舍） |
| L-5 | `pgaudit` 若安装，独立记录，不受上述 GUC 影响 | UNKNOWN |
| L-6 | 外部采集把上述任一文本复制到 GCOS 不可控的存储与保留期 | BLOCKED |

### §8.3 抑制日志的代价（必须在批准单上写明）

| 若采纳 | 得到 | 失去 |
|---|---|---|
| `log_statement = 'none'`（事务内） | 成功路径无语句文本 | 本次变更在服务端日志中**无语句级留痕** |
| `log_min_error_statement = 'panic'`（事务内） | 失败路径无语句文本 | 失败时的**完整语句上下文**（排障困难），且掩盖"每次失败都带验证器"的风险信号 |

**补偿控制（建议与抑制同时成立，否则不应批准）**：
1. 工具自身**结构化审计日志**：记录时间、目标角色、语句模板（不含验证器）、事务 ID、GUC 抑制项、断言结果、退出码；
2. **变更单预登记**（含预期 `state='disabled'` 异常）；
3. **后验**：独立认证门禁 + 角色属性不变式断言；
4. **禁止**以 `pg_stat_statements_reset()` 作为"事后清理"手段——它会清空全库统计，破坏其他监控，且 `BLOCKED` 于"影响面过大"。

---

## §9 推荐的安全执行顺序

> 本节是**设计**，不是执行记录。所有语句均为模板；本任务**未执行任何一条**。

### §9.1 阶段划分

| 阶段 | 目的 | 是否产生验证器 | 是否执行 `ALTER ROLE` | 授权要求 |
|---|---|---|---|---|
| **Phase -1** 静态前置 | 确认扩展/日志参数现状、确认权限、确认版本 | 否 | 否 | 只读查询（需单独授权连接） |
| **Phase 0** 无秘密演练 | 验证"抑制机制真能生效" | **否** | **否** | 只读 + 事务内 `SET LOCAL`（需单独授权） |
| **Phase 1** 实际写入 | 同步验证器 | 是 | 是 | 需创始人逐项批准 |
| **Phase 2** 后验 | 确认无残留、认证可用、属性未变 | 否 | 否 | 只读 |

**Phase 0 是本方案的关键设计**：它用**零秘密、零 `ALTER`**的方式，验证"事务内抑制是否真的生效"，从而把"机制是否可用"与"是否值得冒险写入"解耦。

### §9.2 Phase -1：只读前置（不产生任何写操作）

```
-- P1 版本与扩展存在性（只读）
SELECT version();
SELECT count(*) FROM pg_settings WHERE name = 'pg_stat_statements.track_utility';   -- 0=未加载 1=已加载
SELECT name, setting, source FROM pg_settings
 WHERE name IN ('track_activities','log_statement','log_min_error_statement',
                'log_min_duration_statement');
-- P2 权限（只读）
SELECT rolsuper FROM pg_roles WHERE rolname = current_user;
-- P3 扩展审计（只读；是否存在决定 R-1 是否成立）
SELECT count(*) FROM pg_available_extensions WHERE name = 'pgaudit';
```

**门禁 G0**：若 P1 的扩展计数为 0，则**不得**执行任何 `SET pg_stat_statements.*`（否则写入占位变量、制造假阳性）；在记录中标注"通道 1 不存在"。

### §9.3 Phase 0：无秘密演练（零验证器、零 ALTER）

目的：在同一事务内证明"`SET LOCAL` 生效且能被读回"，随后**必然回滚**。

```
BEGIN;
SET LOCAL track_activities = off;                       -- 仅在获批时
SET LOCAL pg_stat_statements.track_utility = off;       -- 仅在 G0 判定"已加载"时
-- 断言 1：GUC 真实存在（不是占位）
SELECT count(*) FROM pg_settings WHERE name = 'pg_stat_statements.track_utility';
-- 断言 2：值与期望一致
SELECT name, setting FROM pg_settings
 WHERE name IN ('track_activities','pg_stat_statements.track_utility') ORDER BY name;
ROLLBACK;                                                -- 必须回滚；本阶段不提交
```

**门禁 G1**：断言 1 必须为 1（否则中止，不得继续）。
**门禁 G2**：断言 2 中两项 `setting` 必须均为 `off`（否则中止）。
**门禁 G3**：`ROLLBACK` 后重查 `pg_settings`，两项必须回到原值（证明"回退"成立）。

**预期外部观察（由第二个只读会话同时进行）**：目标会话 `state` 应短暂为 `disabled`。若观察不到，说明抑制未生效，**不得**进入 Phase 1。

### §9.4 Phase 1：实际写入（需单独授权，本文不授权）

**事务形状（单一事务、单一连接、禁止 autocommit）**

```
BEGIN;                                                   -- 显式，且驱动必须关闭 autocommit
SET LOCAL track_activities = off;                        -- 可选（见 §7 A-2 取舍）
SET LOCAL pg_stat_statements.track_utility = off;        -- 条件：G0 判定已加载
SET LOCAL log_statement = 'none';                        -- 可选，需 §8.3 单独授权
SET LOCAL log_min_error_statement = 'panic';              -- 可选，需 §8.3 单独授权
SET LOCAL log_min_duration_statement = -1;               -- 若 P1 显示为 0，需一并压掉
-- 断言 G4：抑制项全部到位（同一事务内读回）
SELECT name, setting FROM pg_settings
 WHERE name IN ('track_activities','pg_stat_statements.track_utility',
                'log_statement','log_min_error_statement','log_min_duration_statement');
-- 客户端侧：生成验证器（内存中，不落盘、不进 argv/stdout）
ALTER ROLE gcos_app WITH PASSWORD '<verifier>';           -- 逐字契约；单语句；简单协议
-- 断言 G5：角色属性不变
SELECT rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls
  FROM pg_roles WHERE rolname = 'gcos_app';
-- 断言 G6：口令类型为 SCRAM（只读类型前缀，不读取、不输出密钥本体）
SELECT left(rolpassword, 13) = 'SCRAM-SHA-256' FROM pg_authid WHERE rolname = 'gcos_app';
COMMIT;
-- 立即关闭连接（缩短 pg_stat_activity 窗口；不复用会话）
```

**门禁清单（任一失败即 `ROLLBACK`，不重试）**

| 门禁 | 条件 | 失败动作 |
|---|---|---|
| G0 | 扩展存在性已判定 | 未判定 → 不开始 |
| G4 | 五项 GUC 值符合预期 | `ROLLBACK` |
| G5 | 角色六项属性与变更前完全一致 | `ROLLBACK` |
| G6 | `rolpassword` 前缀为 `SCRAM-SHA-256` | `ROLLBACK` |
| G7 | `COMMIT` 返回成功且无告警升级 | 视为未知状态，进入 Phase 2 只读确认 |
| G8 | 提交后独立认证门禁通过 | 不得直接归因为"口令错误"，单因排查 |

**顺序理由**

1. `track_activities` 先关：使后续 `SET` 与断言都不进入活动视图，减少噪声窗口。
2. `track_utility` 次关：使后续所有 utility（含本事务内的 `SET`、`ALTER`）都不入库。
3. 日志类最后关：使"关日志"这个动作本身仍可按原策略被记录（可审计地"关日志"），而不是悄悄关。
4. 断言在 `ALTER` **之前**：把"机制没生效"与"写入已发生"彻底分离——这是本方案最重要的一条。

### §9.5 Phase 2：后验（只读）

```
-- 只读确认：本次会话未留下统计条目（按 queryId/时间窗筛选，不导出文本）
SELECT queryid, calls, left(query, 20) FROM pg_stat_statements
 WHERE query ILIKE 'ALTER ROLE%' ORDER BY calls DESC;      -- 期望 0 行
-- 只读确认：角色属性、口令类型
SELECT rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls
  FROM pg_roles WHERE rolname = 'gcos_app';
SELECT left(rolpassword, 13) FROM pg_authid WHERE rolname = 'gcos_app';
-- 独立认证门禁（应用侧，使用 APP_DB_PASSWORD）
```

> 注：`SELECT ... left(query,20)` 仅为"是否存在条目"的判据；若存在则**不得**进一步读取或导出该文本，应按事故流程处置。

---

## §10 仍需创始人接受或单独授权的风险

> 授权项**全部留空**，本报告不代勾。

| 编号 | 风险/事项 | 性质 | 处置选项 | 决定 |
|---|---|---|---|---|
| **R-1** | `pgaudit` 若已安装并记录 DDL/WRITE，验证器会在核心日志外另存一份，事务级 GUC 无法关闭 | UNKNOWN | ☐ 接受　☐ 先做只读核验再定　☐ 暂缓 | |
| **R-2** | 外部日志采集的复制与留存不受 GCOS 控制 | BLOCKED（本层） | ☐ 接受　☐ 由运维书面确认链路与保留期 | |
| **R-3** | 抑制 `log_statement`/`log_min_error_statement` 造成**审计空白** | VERIFIED（取舍） | ☐ 批准（含 §8.3 补偿控制）　☐ 不批准（保留日志，承担 L-1/L-2） | |
| **R-4** | 抑制 `track_activities` 使该会话显示 `state='disabled'`，可被观察、可触发告警 | VERIFIED | ☐ 批准（并在变更单预告）　☐ 不批准（承担 A-1 窗口） | |
| **R-5** | 验证器仍存在于 WAL/归档/`pg_authid`/客户端内存/网络 | STATICALLY_SUPPORTED（不可消除） | ☐ 知悉并接受 | |
| **R-6** | 目标库 `log_statement`/`log_min_error_statement`/`log_min_duration_statement` 实际取值 | UNKNOWN | ☐ 批准 Phase -1 只读核验 | |
| **R-7** | 目标库是否预加载 `pg_stat_statements` | UNKNOWN | ☐ 批准 Phase -1 只读核验（否则按"已启用"假设，仍走抑制） | |
| **R-8** | 执行账号是否为超级用户 / 是否需 `GRANT SET ON PARAMETER` | UNKNOWN | ☐ 批准只读核验　☐ 批准授权脚本（另行任务） | |
| **R-9** | 驱动 autocommit / 连接池复用导致 `SET LOCAL` 失效 | STATICALLY_SUPPORTED | ☐ 接受 G1–G4 断言作为唯一防线 | |
| **R-10** | **整体结论**：即使全部抑制成功，也**不构成"零暴露"** | VERIFIED | ☐ 知悉：本方案为**部分缓解** | |

---

## §11 与冻结基线的无回退 SHA-256 核验

本轮**未修改**任何既有交付物、冻结文件或应用源码。以下为逐文件复算结果（只读）。

### §11.1 本轮及相邻任务的清单自校验

| 清单 | 行数 | 结果 |
|---|---|---|
| `GCOS_MVP05_S2_S2A_TECHNICAL_VERIFICATION_001_SHA256.csv` | 7 | **7/7 PASS** |
| `GCOS_MVP05_S2_S2B_TECHNICAL_VERIFICATION_001_SHA256.csv` | 8 | **8/8 PASS** |
| `GCOS_MVP05_S2_LIBPQ_BINDING_FEASIBILITY_001_SHA256.csv` | 6 | **6/6 PASS** |
| `GCOS_MVP05_S2_GUC_MITIGATION_VERIFICATION_SHA256.csv`（本轮） | 4 | **4/4 PASS**（无自引用） |

### §11.2 审批件与准备件

| 清单 | 行数 | 结果 |
|---|---|---|
| `..._AUTHORIZATION_REVIEW_002_SHA256.csv` | 7 | **7/7 PASS** |
| `..._AUTHORIZATION_REVIEW_003_SHA256.csv` | 10 | **10/10 PASS** |
| `..._PREPARATION_001_SHA256.csv` | 25 | **25/25 PASS** |

### §11.3 冻结基线（`..._T1_T12_PREPARATION_FROZEN_BASELINE_SHA256.txt`）

| 文件 | 结果 |
|---|---|
| G12-003 报告 | MATCH |
| DB 只读状态核验报告 | MATCH |
| `postgres_security_acceptance.sql` | MATCH |
| `postgres_migration_ledger_control.sql` | MATCH |
| `0014a_cart_guard_fix.sql` | MATCH |
| `0014_cart.sql` | MATCH |
| `0015_security_definer_owner_hardening.sql` | MATCH |
| `apps/api/package.json` | MATCH |

**`FROZEN_BASELINE_VERIFY = 8/8 PASS`** —— 其中 `apps/api/package.json` 与基线一致，直接证明本轮未触碰生产依赖声明。

### §11.4 结论

- 无回退：S2A / S2B / LIBPQ / REVIEW-002 / REVIEW-003 / PREPARATION-001 全部逐文件一致。
- 未删除、未移动、未改写任何历史归档或审批文件。
- 未在 `apps/api` 下新增或修改任何文件。

---

## §12 停止声明

- 本报告为**静态核验与方案设计**，不是实施记录。
- 未安装任何依赖、未创建虚拟环境、未连接数据库或 Docker、未执行任何 SQL。
- 未读取或生成任何口令/验证器。
- 未修改源码、配置、冻结文件、历史报告、审批文件。
- 未执行 CART-T1 / T1–T12。
- **最终状态：`PARTIAL — PARTIAL MITIGATION ONLY`**。理由再述：六类通道中仅 2 类被事务级 GUC 彻底关闭；2 类需以审计空白为代价（待授权）；1 类不可核验；1 类本层不可控；且验证器在 WAL/`pg_authid`/内存/网络中的存在不可消除。
- **任务在此停止，等待创始人审阅。**
