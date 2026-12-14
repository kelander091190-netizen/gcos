# GCOS MVP-05 S2 — `gcos_app` 凭证同步 · 创始人授权确认稿（Authorization Review 003）

- 任务编号：`GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-SYNC-AUTHORIZATION-REVIEW-003`
- 文档类型：**授权确认稿修订版（Authorization Review 003）**
- 修订对象：`GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-SYNC-AUTHORIZATION-REVIEW-002`（**原文件不被覆盖、不被修改**）
- **本轮状态：`PASS — AUTHORIZATION PACKAGE REVISED FOR FOUNDER REVIEW`**
- **授权状态：`PENDING — AWAITING FOUNDER APPROVAL`**
- 报告日期：2026-11-29

> 本文件只做**静态授权文件整理与安全标准修订**，不执行任何数据库操作。文中所有密码值均为 `<REDACTED>`；不读取、不打印、不复制、不比较、不写入任何明文密码，不访问任何口令验证器。
>
> **第 9/10 节的逐项授权由创始人本人决定，助手不得代替创始人勾选、选择或批准。**

---

## 0. 合规声明与本次修订范围

### 0.1 任务性质

本任务是对 Review 002 的**安全标准修订**：仅允许修改本任务新建的授权稿与配套证据，**不覆盖 Review 002 原文件**。仍为静态文档任务，不连库、不执行 SQL、不读写明文、不改源码/环境/角色、不跑测试。

### 0.2 Review 002 需要修正的三处（本次 003 的核心）

| # | 002 的问题 | 003 的修正 |
|---|---|---|
| M-1 | 002 未明说「`:'app_password'` 变量替换发生在**客户端、明文进入发往 PG 的 SQL 文本**」；且以会话级日志抑制作为主要缓解，容易被理解为"消除捕获风险" | §2 明确：S1 的线上 SQL 文本含**明文**；会话级 SET **只减少、不消除**；逐条列出无法排除的捕获路径 C1–C9 作为**残余风险** |
| M-2 | 002 把 S2 描述为可"解除 R-07/R-08"，近似"选 S2 即安全" | §3 重设计 S2：说明 psql `\password` 的**实际输入方式**、**客户端加密位置**、**DB 收到的是加密验证器**；并明确 S2 仍留下**验证器捕获**残余（降级为 MEDIUM，不是零）；给出可审查命令流程与失败停止条件 |
| M-3 | 002 的 A-03 是"S1 或改选 S2"二元；A-09 是 R-07~R-10 合并一项；R-10 扫描范围仅覆盖本任务交付物 | §8 A-03 改为 **S1 / S2 / REJECT / DEFER 四选**；§9 A-09 改为 **R-07、R-08、R-09、R-10 逐项 ACCEPT/MITIGATE/DEFER**；§7 R-10 明确扫描范围覆盖**会话 JSONL、报告、证据、SHA 清单、完整备份源**并定义命中后的**停止与隔离规则**（不得删改清理历史归档） |

### 0.3 本轮严格遵守的禁止事项

| 编号 | 禁止项 | 执行情况 |
|---|---|---|
| C-01 | 连接数据库或 Docker | 未执行 |
| C-02 | 执行 SQL / `ALTER ROLE` / Migration | 未执行 |
| C-03 | 读取或输出密码（明文/验证器） | 未执行 |
| C-04 | 修改源码、环境配置、角色权限 | 未执行 |
| C-05 | 执行 CART-T1 / T1–T12 | 未执行 |
| C-06 | 覆盖 Review 002 原文件或任何冻结文件 | 未执行（002 报告/清单 SHA 已复核未变） |
| C-07 | 删除/改写/清理历史归档 | 未执行（R-10 规则明确禁止） |

---

## 1. 唯一目标（保留，不变）

**将隔离测试库 `gcos_app` 的密码验证器与应用侧 `APP_DB_PASSWORD` 同步到同一权威来源 `SRC-2 = db.env:APP_PASSWORD`。** 这是**同步**，不是重置、不是重建、不是改权限。不变量 I-1..I-4 同 002：
- I-1 唯一真源 SRC-2；I-2 DB 验证器与 app 侧由同一值派生；I-3 相等性由「单源派生 + 独立认证门禁」证明，绝不由明文比较；I-4 明文不进入 argv/stdout/stderr/日志/报告/证据/备份。

---

## 2. S1 重新审查（对应任务「必须完成 · 重新审查 S1」）

### 2.1 关键技术事实（002 未明说，003 明确）

S1 使用 `ALTER ROLE gcos_app WITH PASSWORD :'app_password';`。

- `:'app_password'` 的变量替换发生在 **psql 客户端、语句发送之前**。
- 因此**到达 PostgreSQL 的 SQL 文本是**：

```sql
ALTER ROLE gcos_app WITH PASSWORD 'PLAINTEXT_VALUE';
```

- **→ 明文确实存在于发往服务器的 SQL 文本中。** 这不是 S1 内可避免的：`:'var'` 只把明文从 argv/脚本里移除，**没有**把它从线上文本中移除。

### 2.2 会话级日志抑制：只减少，不消除

S1 的会话级 SET（`log_statement='none'`、`log_min_duration_statement=-1`、条件 `pg_stat_statements.track='none'`）是**必要但非充分**的。**不得声称它能消除所有 SQL 捕获风险。** 无法排除的捕获路径（明确残余）：

| 编号 | 捕获路径 | 说明 |
|---|---|---|
| C1 | `pg_stat_activity.query` | 运行期实时语句文本，超级用户/同后端可见，外部采样可读 |
| C2 | `pg_stat_statements`（utility） | 若 `track_utility=on` 或会话 SET 未生效/在 commit 时被采集 |
| C3 | `pgaudit` 扩展 | 若安装且 `log='ddl'/'all'`，整条语句（含明文）入日志 |
| C4 | `auto_explain` | 若启用；utility 语句较少被计划，但不能排除 |
| C5 | `log_min_error_statement` | **默认 `error`**：ALTER ROLE **一旦报错**，整条语句（含明文）被记录，**与 `log_statement` 无关**（002 未处理） |
| C6 | 其他采样 GUC | `log_duration`、`log_min_duration_sample`、`log_statement_sample_rate`、`log_transaction_sample_rate`（002 的 SET 未全覆盖） |
| C7 | 外部日志采集 | PG 若输出到容器 stdout，sidecar/filebeat 可捕获 |
| C8 | 本机抓包 | 线上文本为明文（除非强制 TLS 强套件；即便 TLS，服务器解密后仍可能落日志） |
| C9 | 审计/可观测代理 | 任何超级用户级查询审计或 APM |

> 由于本任务不可连接数据库，C3/C4/C9 的**是否存在**、C2/C5/C6 的**实际取值**均**静态未知**，**无法证明其不存在**。
> **结论：S1 的捕获风险是"降低"，不是"消除"，R-07 为高影响残余风险，不能标为 eliminated。**

### 2.3 S1 结论

S1 在"明文不进入 argv / 不写入临时文件"意义上仍是有效的**传输**方案；但它把**明文**放进了线上 SQL 文本，因此任何语句文本捕获都可能得到明文。**是否接受该残余，须由创始人决定（A-09 R-07/R-08）。**

---

## 3. S2 重设计（对应任务「必须完成 · 重新设计 S2」）

### 3.1 psql `\password` 的实际机制

1. **输入（PROMPT）**：psql 用 `simple_prompt()` 两次提示 `Enter new password:` / `Enter it again:`，**不回显**；输入来自终端或 stdin 流（TTY 细节见 3.3）。
2. **协商算法**：psql 执行 `SHOW password_encryption`，确定 SCRAM-SHA-256 或 md5。
3. **客户端加密（关键）**：psql 调用 `PQencryptPasswordConn(conn, plaintext, "gcos_app", NULL)`，**在 psql/libpq 客户端进程内**计算验证器；SCRAM 会生成**新的随机 salt**，得到 `SCRAM-SHA-256$4096:<salt>$<StoredKey>:<ServerKey>`（或 md5 验证器）。**明文在客户端就被加密，绝不以明文离开客户端。**
4. **发送**：psql 发送单条 `ALTER ROLE gcos_app PASSWORD '<加密验证器>';`。

### 3.2 数据库收到的内容

- **数据库收到的是加密验证器字符串，不含明文。**
- 该验证器即 `pg_authid.rolpassword` 的正常存储形式。

| | S1 | S2 |
|---|---|---|
| 线上 SQL 文本含 | **明文** | **加密验证器** |
| 捕获得到 | 明文 | 验证器（非明文） |

### 3.3 输入方式与残余（必须验证，不得按名称假定安全）

- **TTY 注意事项**：`simple_prompt` 优先用 `/dev/tty`。`docker exec -i`（stdin 管道、无 `-t`）下 `/dev/tty` 通常不可用，输入从 stdin 读取；`docker exec -t` 有 PTY，可被 `script`/终端录制捕获——**禁止**。确切行为随 psql/libpq 版本与容器 TTY 状态而异，**必须在实施任务中用安全探针验证**（见 `S2_COMMAND_FLOW_AND_FAILSTOP.txt`）；若无法在不产生写的情况下验证，则 **S2 视为 BLOCKED，不得凭猜测执行**。
- **历史文件**：`-X`（无 psqlrc）+ `PSQL_HISTORY=/dev/null` + 非交互 stdin。
- **事务包裹**：`\password` 会自行发出 ALTER；为保留事务回滚，必须先在**同一会话**打开 `BEGIN;`，使 `\password` 的 ALTER 落在该事务内，再执行不变性断言、最后 `COMMIT;`；任一断言报错则事务中止回滚。**该编排必须验证，不得假定。**
- **S2 不消除的残余**：验证器仍可能被 C1/C2/C3/C5/C7/C8 等捕获 → R-07/R-08 在 S2 下**降级为"验证器捕获"（MEDIUM）**，**不是零**。002 关于"S2 解除 R-07/R-08"的表述在此**更正为"降级"**。

### 3.4 允许的 S2 实现形态（两者都是"客户端加密"，由创始人选择 S2 后由实施任务择一验证）

- **S2-a** 原生 `psql \password gcos_app`（需 TTY/管道验证）。
- **S2-b** 受审查的客户端验证器生成器：用审计脚本计算同一 SCRAM 验证器，再在正常 `BEGIN/COMMIT` 内发单条 `ALTER ROLE gcos_app PASSWORD '<验证器>'`。S2-b 规避 psql 提示/TTY 问题并保持事务干净，需单独审查该脚本。

### 3.5 禁止的明文传递方式（S1、S2 通用）

**禁止**通过 argv（`-v ...=value`、`-e NAME=value`）、stdout、stderr、普通临时文件、明文 SQL 文件、写盘 heredoc、`script`/`tee`/`set -x` 传递明文。**唯一允许**的明文传输通道是 psql 进程的 **stdin 管道/终端输入**（S2），或 S1 的继承式环境变量 + `\getenv`（但 S1 仍使明文进入线上文本）。

---

## 4. 唯一允许的数据库写语句（保留，不变）

**全库级唯一 WRITE 语句仍为一条：**

```sql
ALTER ROLE gcos_app WITH PASSWORD ... ;
```

- S1 形态：`ALTER ROLE gcos_app WITH PASSWORD :'app_password';`（psql 替换后线上为明文）
- S2 形态：`ALTER ROLE gcos_app PASSWORD '<加密验证器>';`（线上为验证器）
- 两种形态都是**同一条语句**的不同参数化；均由 `gcos_test_admin` 执行，均包在单一 `BEGIN/COMMIT`（含 P2a 精确角色守卫 + P2c 属性不变性断言）。
- 其余全部只读；禁止清单同 002（`C:\...` 不重复，见 `SQL_SCOPE_SPEC.txt`），并新增：**禁止 `PASSWORD NULL`、禁止任何非 PASSWORD 属性、禁止 `pgaudit`/`auto_explain` 等被用于规避而非抑制**。

---

## 5. 角色属性 / 权限 / Owner / RLS / Policy 保持不变（保留，不变）

同步后 `gcos_app` 必须仍满足（fail-closed）：`rolcanlogin=true`、`rolsuper=false`、`rolbypassrls=false`、`rolcreatedb=false`、`rolcreaterole=false`、`rolreplication=false`；且 `rolname`/`oid`/`rolinherit`/`rolconnlimit`/`rolvaliduntil` 与 pre 一致（`oid` 不变即未 drop/recreate）。安全边界（RLS ENABLE+FORCE、policy、ACL、trigger、5 个 DEFINER Owner、PUBLIC 撤销、`pg_auth_members`）保持冻结 G12-003 状态，并由 post G12-003 + 515 行 Catalog diff **证明**，不得假设。

---

## 6. 备份 / 事务回滚 / G12 只读后验 / Catalog 515 行差异 / 独立认证门禁（保留，不变）

- **前置门禁 G-B1..G-B8**：容器/库身份、冻结 SHA、pre G12-003 PASS、515 行 Catalog 快照、Fixture/索引残留 0、`pg_dump -Fc` + `pg_restore -l` EXIT 0、dump SHA 记录（dump 存于 `.gcos_pg16_env`，**在备份包之外**）。任一 FAIL → STOP，不执行 ALTER。
- **关键不对称**：`pg_dump -Fc` 覆盖 schema/数据/ACL/RLS/trigger/Owner 名，但**不能回滚口令**（`pg_authid` 验证器为集簇级、不导出；`pg_dumpall --globals-only` 被禁）。
- **事务回滚（主恢复）**：单一 ALTER 与守卫/断言同处 `BEGIN/COMMIT`；断言失败 → ROLLBACK → 旧验证器原样保留、**从不读取**。COMMIT 后恢复为**同一 SRC-2 值的幂等重放**（须新授权，非自动重试）。「恢复旧开发口令」**不是**恢复机制。
- **后验门禁 G-A1..G-A6**：`gcos_app` 属性快照与 pre 一致、post G12-003 PASS、515 行 Catalog diff=0、残留 0、秘密扫描 0 命中、无其他角色变化。任一 FAIL → STOP，COMMIT 后无自动回滚。
- **独立认证门禁**：复用与 Harness 相同的凭证链（003 loader + `loadTestDbConfig` + `new Pool({config.appConnectionString})`），强制只读，仅 `SELECT current_user, current_database(), current_setting('transaction_read_only')`；PASS 当且仅当连接成功且 `current_user='gcos_app'` 且 `transaction_read_only='on'`；仅输出 `GATE_RESULT`/退出码/SQLSTATE 类别/脱敏布尔。**门禁失败（含 28P01）立即停止、不重试、不跑 CART-T1。**

---

## 7. R-10 历史归档敏感信息风险及扫描范围与隔离规则（对应任务「修订 R-10」）

### 7.1 检查范围（必须覆盖五类）

R-10 的扫描范围**必须**覆盖：
1. **本任务新建交付物**：003 报告 + 003 证据 + 003 SHA 清单；
2. **会话 JSONL**：当前项目 WorkBuddy 会话逐字记录（`*.jsonl` 及 tool-results/回滚记录）；
3. **历史报告/证据/冻结文件**：`docs/recovery/post-zip-history/**` 与 `infrastructure/db/0001_*.sql` 等；
4. **完整备份源**：`GCOS_BACKUP_SYSTEM/config.json` 中 `sources` 的全部路径（workspace/recovery/archives/conversations 等）；因体量大，全量 SCOPE-D 扫描在实施/备份前门禁用**同一扫描器与同一判据**执行，本授权任务记录规则并对 A+B+C 代表性子集实扫。

### 7.2 命中分类与隔离规则（强制）

- **（N）新引入**：由本任务/实施任务在**新**产物中引入 → **BLOCK**（fail-closed）：不得把该产物推入备份、在新产物中脱敏为 `<REDACTED>`、报 FAIL/BLOCKED。
- **（P）既有**：历史归档中**已存在**、非本任务引入（如 26A/0001 开发字面量）→ **不得删除、改写或清理历史归档**；只记录 `路径 + 行 + 模式类别 + 分类`，**值一律 `WITHHELD`**，登记待创始人处置；改写历史只能通过**另行授权的独立修复任务**。
- **（U）未知**：无法静态判定来源 → 按（N）从严处理（BLOCK），直至证实为（P）。

### 7.3 本任务对 R-10 的处置

- 本任务**不创建、不引用、不复现**任何历史字面量；新建交付物扫描要求 **0 新命中**。
- 历史归档中的既有命中（若有）仅**记录位置与计数、值不落盘**，并作为 R-10 已知项交创始人（A-09 R-10）。**不删除、不改写、不清理。**

> 实测结果见 `R10_SCOPE_SCAN_RESULT.txt`（SCOPE-A 新交付物；SCOPE-B 会话 JSONL；SCOPE-C 历史报告/冻结文件；SCOPE-D 定义为主备份前门禁全量执行）。
>
> 本轮实测：**SCOPE-A 新交付物 = 0 新命中（PASS）**；SCOPE-B 会话 JSONL = 126 处**既有**命中（跨 9 个文件，值不落盘，属既有历史/前序内容，非本任务引入）；SCOPE-C 历史报告/冻结文件 = 启发式 0 命中。**分类器局限**：该扫描为启发式正则，非精确值比对；历史开发字面量若词形近似描述词可能被判良性，故 SCOPE-C=0 **不能证明**该字面量不存在——精确认定需读取值，而本任务**禁止**读取。故该历史字面量依据既有证据（26A/0001）**仍作为已知 R-10 项声明**，与启发式计数无关。本任务**不删除、不改写、不清理**任何历史归档或会话日志。

---

## 8. 修订 A-03：S1 / S2 / REJECT / DEFER 四选（不得代替创始人选择）

> **本节留空，仅由创始人本人选择。助手不选、不勾、不批准。**

| 选项 | 含义 | 创始人选择（留空） |
|---|---|---|
| **S1** | 采用 psql 变量方案；**明确接受**「明文进入线上 SQL 文本」模型及 C1–C9 捕获残余（R-07/R-08 为 HIGH） | `[ ] S1` |
| **S2** | 采用**客户端加密**方案（`\password` 或受审查的验证器生成器）；明文只经 stdin 管道；捕获得到的是**验证器**而非明文（R-07/R-08 降为 MEDIUM，仍需处置） | `[ ] S2` |
| **REJECT** | 不实施凭证同步（保持现状，`gcos_app` 认证仍可能 28P01；CART-T1 等不得因此重跑） | `[ ] REJECT` |
| **DEFER** | 暂缓，等待更多信息（例如先完成 C3/C4/C9 捕获面只读排查） | `[ ] DEFER` |

> 选择 S2 时须进一步在实施任务中确定 S2-a 或 S2-b，并完成 TTY/管道与事务包裹验证；验证不通过则 BLOCKED。

---

## 9. 修订 A-09：R-07 / R-08 / R-09 / R-10 逐项 ACCEPT / MITIGATE / DEFER

> **每项均留空，仅由创始人本人决定。** 每项含：风险、缓解、残余、创始人决定。

| 风险 | 风险 | 缓解 | 残余 | 创始人决定（留空） |
|---|---|---|---|---|
| **R-07** | 服务器端语句文本捕获（S1=明文；S2=验证器）；含 `log_min_error_statement` 报错必录、pgaudit/auto_explain/审计/外部采集/抓包 | 会话级 `log_statement='none'`、`log_min_duration_statement=-1`，**并新增** `log_min_error_statement` 与采样 GUC 抑制；优先 S2 | 捕获面无法静态证明为空；S1 为明文 HIGH，S2 为验证器 MEDIUM | `[ ] ACCEPT` `[ ] MITIGATE` `[ ] DEFER` |
| **R-08** | `pg_stat_activity.query` / `pg_stat_statements` 捕获 | 会话级 `pg_stat_statements.track='none'`、缩短窗口；优先 S2 | 活动视图无法按语句关闭；并发采样可读；S1 明文 HIGH / S2 验证器 MEDIUM | `[ ] ACCEPT` `[ ] MITIGATE` `[ ] DEFER` |
| **R-09** | `docker exec` 环境可经 `docker inspect` 观察 | `-e NAME`（无 `=value`）不改容器 Config.Env；exec 短期；用后 `unset`；优先 S2 stdin 管道 | 短暂可见窗口，LOW/MEDIUM | `[ ] ACCEPT` `[ ] MITIGATE` `[ ] DEFER` |
| **R-10** | 会话 JSONL/历史归档中的既有敏感字面量随备份落地 | 四范围扫描（见 §7）；新引入即 BLOCK；既有项登记不删改 | 既有字面量在另行授权修复前仍留在备份包 | `[ ] ACCEPT` `[ ] MITIGATE` `[ ] DEFER` |

> 若 R-07 与 R-08 均被 REJECT 且 A-03 未选 S2，授权无法完成、实施不得启动。

---

## 10. 其余授权项（A-01、A-02、A-04~A-08、A-10~A-13，保留；A-03/A-09 见 §8/§9）

> **全部留空，仅由创始人本人决定。**

| # | 授权项 | 决定（留空） |
|---|---|---|
| A-01 | 批准独立实施任务书 `GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-SYNC-001` 作为新书面授权 | `[ ] APPROVE` `[ ] REJECT` `[ ] DEFER` |
| A-02 | 批准唯一一条写语句（S1 或 S2 形态，同一语句）在单一 `BEGIN/COMMIT` 内由 `gcos_test_admin` 执行 | `[ ]` `[ ]` `[ ]` |
| A-04 | 批准会话级日志抑制（含 003 新增的 `log_min_error_statement` 与采样 GUC）；确认无全局配置/`ALTER SYSTEM`/重启 | `[ ]` `[ ]` `[ ]` |
| A-05 | 批准执行前 `pg_dump -Fc` + `pg_restore -l` 门禁；确认 dump **不能**回滚口令 | `[ ]` `[ ]` `[ ]` |
| A-06 | 批准恢复边界：COMMIT 前 ROLLBACK 为主、COMMIT 后幂等重放（新授权）；不提供「恢复旧开发口令」 | `[ ]` `[ ]` `[ ]` |
| A-07 | 批准角色属性不变性断言 + 完整 G12-003 后验 + 515 行 Catalog 差异 | `[ ]` `[ ]` `[ ]` |
| A-08 | 批准独立认证门禁为独立步骤；其 PASS **不是** CART-T1 授权 | `[ ]` `[ ]` `[ ]` |
| A-10 | 批准完整停止条件 S-01..S-24（fail-closed，不重试） | `[ ]` `[ ]` `[ ]` |
| A-11 | 批准秘密扫描门禁（0 新命中）与实施后收尾非破坏性备份（`--no-prune`） | `[ ]` `[ ]` `[ ]` |
| A-12 | 确认 CART-T1 / T1–T12 重跑须进一步单独书面授权 | `[ ]` `[ ]` `[ ]` |
| A-13 | 确认不改 `gcos_test_app`/`gcos_test_admin`/definer owners，且无 `GRANT gcos_app TO gcos_test_app` | `[ ]` `[ ]` `[ ]` |

**创始人签署栏（由创始人本人填写，助手不得代填）**：

```
A-03 方案选择：    ______________________________   (S1 / S2 / REJECT / DEFER)
                     若选 S2，实现形态：__________   (S2-a / S2-b，待实施任务验证)
A-09 逐项决定：    R-07:________ R-08:________
                   R-09:________ R-10:________
决定：             ______________________________   (APPROVE / REJECT / DEFER)
姓名 / 日期：      ______________________________
签字：             ______________________________
```

---

## 11. 停止条件（S-01..S-24，保留；S2 另有 F-01..F-15）

- S-01..S-24 同 002（`STOP_CONDITIONS_AND_AUTHORIZATION.txt`），并新增触发情形：**R-10 扫描出现"新引入"命中**（→ BLOCK）；**S2 输入方式/事务包裹无法验证**（→ BLOCKED）。
- S2 专项失败停止 F-01..F-15 见 `S2_COMMAND_FLOW_AND_FAILSTOP.txt`。

---

## 12. 文件 SHA-256 清单与秘密扫描

- 清单：`GCOS_MVP05_S2_GCOS_APP_CREDENTIAL_SYNC_AUTHORIZATION_REVIEW_003_SHA256.csv`（报告 + 证据 + 扫描脚本/结果，逐行 `category,path,sha256,bytes`，附自校验）。
- 交付物秘密扫描：`SECRET_LEAK_CHECK.txt`，要求 `LEAKING_FILES=0`、`REAL_SUSPECTED_SECRET_HITS=0`、`STATUS=PASS`。
- R-10 扩展范围扫描：`R10_SCOPE_SCAN_RESULT.txt`（SCOPE-A/B/C 计数，值不落盘；SCOPE-D 定义为主备份前门禁）。

---

## 13. 最终状态与停止声明

### 最终状态

**`PASS — AUTHORIZATION PACKAGE REVISED FOR FOUNDER REVIEW`**

### 授权状态

**`PENDING — AWAITING FOUNDER APPROVAL`**

- 本文件为 Review 002 的**修订版**，**未覆盖、未修改** Review 002 原文件。
- 实施任务 `GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-SYNC-001`：**未创建 / 未批准 / 未执行**。
- 创始人须按 §8（A-03 四选）、§9（A-09 逐项）及 §10（其余项）逐项书面批准，方可由独立任务实施。
- CART-T1 / T1–T12 重跑须**下一阶段单独授权**；认证门禁 PASS 不推导测试授权。

### 停止声明

本任务到此**立即停止**。本轮**未**连接 PostgreSQL/Docker，**未**执行 SQL/`ALTER ROLE`/Migration，**未**读取或输出任何密码，**未**修改源码/环境配置/角色权限，**未**执行 CART-T1/T1–T12，**未**覆盖 Review 002 原文件或任何历史/冻结文件，**未**删除/改写/清理历史归档。
