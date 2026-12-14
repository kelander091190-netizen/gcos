# GCOS MVP-05 S2 — `gcos_app` 凭证同步 · 创始人授权确认稿（Authorization Review 002）

- 任务编号：`GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-SYNC-AUTHORIZATION-REVIEW-002`
- 文档类型：**授权确认稿**（AUTHORIZATION CONFIRMATION DRAFT）
- **本轮状态：`PASS — AUTHORIZATION PACKAGE READY FOR FOUNDER REVIEW`**
- **授权状态：`PENDING — AWAITING FOUNDER APPROVAL`**
- 依据：
  - `GCOS-MVP05-S2-APP-DB-CREDENTIAL-CHAIN-DIAGNOSTIC-001`（最终状态 `PARTIAL — ROOT CAUSE NOT FULLY DETERMINED`）
  - `GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-SYNC-PREPARATION-001`（最终状态 `PASS — PREPARATION COMPLETE`）
- 报告日期：2026-11-29

> 本文件只做**授权文件整理**，不执行任何数据库操作。本文件不授权任何实施动作。文中所有密码值均为 `<REDACTED>`；不读取、不打印、不复制、不比较、不写入任何明文密码，不访问任何口令验证器。
>
> **本文件第 9 节的逐项授权清单由创始人本人决定，助手不得代替创始人勾选或批准。**

---

## 0. 合规声明与授权边界判定

### 0.1 任务性质判定

本任务书明确「**只做授权文件整理，不执行数据库操作**」，且「禁止」清单全部针对数据库/秘密/源码写操作，交付物要求「明确标注 `PENDING — AWAITING FOUNDER APPROVAL`」。因此本轮是可执行的**静态授权整理**任务（与 PREPARATION-001、26A/26I 纯设计任务同构），**不构成**任何实施动作的授权。

### 0.2 本轮严格遵守的禁止事项

| 编号 | 禁止项 | 本轮执行情况 |
|---|---|---|
| C-01 | 连接数据库或 Docker | 未执行 |
| C-02 | 执行 SQL / `ALTER ROLE` / Migration | 未执行 |
| C-03 | 读取、打印、复制或写入任何明文密码 | 未执行 |
| C-04 | 修改源码、环境配置或角色权限 | 未执行 |
| C-05 | 执行 CART-T1、T1–T12 | 未执行 |
| C-06 | 覆盖既有报告或冻结文件 | 未执行（仅新建本任务报告、证据目录、SHA 清单） |
| C-07 | 读取/导出 `pg_authid` 验证器 | 未执行 |
| C-08 | 连接生产或云端数据库 | 未执行 |

### 0.3 证据卫生说明

本轮所有新建交付物不含明文密码，已通过结构化秘密扫描（见 §11 与 `SECRET_LEAK_CHECK.txt`，0 真实命中）。历史归档中已存在的开发口令字面量属**既有事实**（诊断 R-10 / 授权 A-09），本任务不修改、不引用、不复现，按残余风险交由创始人确认。

---

## 1. 唯一目标（对应任务「必须完成」第 1 项）

**将隔离测试数据库中的 `gcos_app` 密码验证器与应用侧 `APP_DB_PASSWORD` 同步到同一个权威来源 `SRC-2 = db.env:APP_PASSWORD`。**

- 这是**同步（sync）**，不是重置密码、不是重建角色、不是变更权限。
- `gcos_app` 角色已存在，属性与 ACL/RLS 授权均正确。
- 26A §D 的 `ALTER ROLE gcos_app ... PASSWORD` 是历史设计但从未执行的缺失环节（诊断-001 与准备-001 已确证）。
- 定义「同一权威来源」的不变量：
  - **I-1** 唯一真源：仅 SRC-2，不发明第二个口令。
  - **I-2** DB 侧验证器与应用侧 `APP_DB_PASSWORD` 由同一值派生。
  - **I-3** 相等性由「单源派生 + 独立认证门禁」证明，**绝不由明文比较**证明。
  - **I-4** 明文不进入 argv / stdout / stderr / 日志 / 报告 / 证据 / 备份包。

**范围外**：SRC-1（`gcos_test_admin` 管理凭证，不得改动/读取/重注入）、SRC-3（0001 开发字面量，被取代、不读取）、`gcos_test_app`（初始化时已绑 SRC-2，保持不动）。

---

## 2. 唯一允许的数据库写语句（对应第 2 项）

**全库级唯一允许的 WRITE 语句：**

```sql
ALTER ROLE gcos_app WITH PASSWORD :'app_password';
```

- 由 `gcos_test_admin` 执行。
- 与 P2a 精确角色守卫（存在性 + `rolsuper IS NOT TRUE`）和 P2c 属性不变性断言**同处一个 `BEGIN/COMMIT` 事务**。
- `:'app_password'` 为 psql 引用变量，明文不出现在 argv / SQL 文本 / 日志 / stdout / stderr。
- 会话内其余语句**全部只读**（`SELECT` / `SHOW` / G12-003）。

**明确禁止（非穷举，详见 `SQL_SCOPE_SPEC.txt`）**：`CREATE/DROP/ALTER ... RENAME ROLE`；除 `PASSWORD` 外的任何属性（SUPERUSER/BYPASSRLS/CREATEDB/CREATEROLE/LOGIN/CONNECTION LIMIT/VALID UNTIL）；`ALTER ROLE gcos_test_app`/`gcos_test_admin`；任何 `GRANT`/`REVOKE`（含 `GRANT gcos_app TO gcos_test_app`，26A R1 禁止）；`PASSWORD NULL`；任何从 `pg_authid`/`pg_shadow`/`rolpassword` 的 `SELECT`；任何 DML/DDL/Migration；`ALTER SYSTEM`/`pg_hba.conf`/`postgresql.conf`/容器重启或重建；`pg_dumpall --globals-only/--roles-only`；任何其他库或生产/云库。

---

## 3. 角色属性 / 权限 / Owner / RLS / Policy 保持不变（对应第 3 项）

同步后 `gcos_app` 必须仍满足（fail-closed；NULL/缺行即 FAIL）：

| 属性 | 要求值 |
|---|---|
| `rolcanlogin` | `true` |
| `rolsuper` | `false` |
| `rolbypassrls` | `false` |
| `rolcreatedb` | `false` |
| `rolcreaterole` | `false` |
| `rolreplication` | `false` |

且必须与 pre-snapshot 一致：`rolname='gcos_app'`（不改名）、`oid`（未 drop/recreate）、`rolinherit`、`rolconnlimit`（预期 `-1`）、`rolvaliduntil`（预期 `NULL`）。

**必须保持冻结 G12-003 状态的安全边界**：

- 租户表上的 RLS `ENABLE + FORCE`；
- 所有 policy 及其表达式；
- 所有表/列/函数 ACL（`gcos_app` GRANT 目标）；
- 所有触发器（含 `trg_store_public_index`）；
- 所有 SECURITY DEFINER 函数 Owner（5 角色权威名单）；
- PUBLIC 撤销；
- `gcos_test_app`/`gcos_test_admin` 属性行不变；
- `pg_auth_members` 不变（无 `GRANT gcos_app TO gcos_test_app`）。

> `ALTER ROLE ... WITH PASSWORD` 按 PostgreSQL 语义只改认证验证器；但实施任务仍须在运行时用 post-commit G12-003 + 515 行 Catalog diff **证明**该边界（见 §6），不得假设。

---

## 4. S1 秘密传递方案及 R-07 / R-08 / R-09 风险缓解（对应第 4 项）

### 4.1 方案 S1（默认；已修正 26A §D 的 `-v app_password=...` 缺陷）

| 步骤 | 动作 |
|---|---|
| Step 1 READ | 受控读取器从 `db.env` 仅读 SRC-2（CRLF/LF 归一、不 trim、不回显、仅存于当前进程内存）；禁止 `set -x`/`source db.env`/`echo`/`tee` |
| Step 2 INJECT | `docker exec -e GCOS_SYNC_APP_PASSWORD <container> ...`（`-e NAME` 无 `=value`，值由环境继承，绝不进 argv）；禁止 `-e NAME=value`/`--env-file` 新文件/`docker inspect` 捕获 |
| Step 3 BIND | psql `\getenv app_password GCOS_SYNC_APP_PASSWORD`，仅以 `:'app_password'` 引用；`-X -q -v ON_ERROR_STOP=1 PSQL_HISTORY=/dev/null`；禁 `-a/-e/-E/ECHO all` |
| Step 4 SUPPRESS | 会话级 `SET log_statement='none'`、`SET log_min_duration_statement=-1`、（条件）`SET pg_stat_statements.track='none'`；禁 `ALTER SYSTEM`/改配置/重启 |
| Step 5 EXECUTE | 单一 `ALTER ROLE` 包在 `BEGIN/COMMIT`（含守卫与断言），失败即 `ROLLBACK` |
| Step 6 OUTPUT HYGIENE | 仅留存命令名（参数脱敏）、退出码、布尔检查、行数、SQLSTATE 类别；结构化脱敏器；收尾备份前全目录秘密扫描（0 真实命中） |
| Step 7 CLEANUP | `unset` 环境变量、结束 exec 会话、不创建任何秘密文件 |

### 4.2 R-07 / R-08 / R-09 缓解（残余须创始人处置）

| 风险 | 缓解 | 残余（须创始人处置） |
|---|---|---|
| **R-07** 服务器日志以明文记录 DDL | Step 4 会话级 `log_statement='none'` + `log_min_duration_statement=-1`，以 pre-`SHOW` 输出为证 | 超级用户级审计触发器或外部捕获无法静态排除 → **须创始人 ACCEPT R-07 或改选 S2** |
| **R-08** `pg_stat_activity.query` / `pg_stat_statements` | Step 4 条件 `pg_stat_statements.track='none'` + pre-check | 同 R-07 → **须创始人 ACCEPT R-08 或改选 S2** |
| **R-09** 容器 exec 环境可经 `docker inspect` 观察 | `-e NAME` 不改容器 `Config.Env`；exec 短期存活；用后 `unset` | 短暂可见窗口 → **须创始人 ACCEPT R-09** |

**备选 S2（更保险，须显式选择）**：`psql \password gcos_app` 客户端 `PQencryptPasswordConn`，经 stdin 管道输入，无 argv/文件/回显；生成新验证器而非读取/导出既有验证器。若创始人拒绝 R-07/R-08 残余，S2 为推荐替代，须在本授权中选定。

### 4.3 完整风险处置矩阵

见证据文件 `RISK_DISPOSITION_MATRIX.txt`：15 项风险中 11 项设计消除（R-01..R-06、R-11..R-15），4 项残余（R-07/R-08/R-09/R-10）须创始人处置。

---

## 5. R-10 历史归档敏感信息风险及备份前扫描要求（对应第 5 项）

- **风险 R-10**：WorkBuddy 会话 jsonl 是备份源；若把历史归档中**已存在**的开发字面量回显进会话流，会随备份包落地。
- 该字面量是**既有事实**（26A / 0001 迁移），**不是**本授权任务或未来实施任务创建、修改、引用或复现的。
- **强制缓解（继承到实施任务）**：
  1. 实施任务不在自身输出中产生任何明文；
  2. **收尾备份前**对报告 + 证据 + SHA 清单执行**结构化秘密扫描**，必须 `REAL_SUSPECTED_SECRET_HITS=0`；
  3. 创始人显式 **ACCEPT 或 MITIGATE R-10**（授权项 A-09）。
- 本任务自身交付物不含明文，已扫描至 0 命中。

---

## 6. 备份 / 事务回滚 / G12 只读后验 / Catalog 515 行差异 / 独立认证门禁（对应第 6 项）

### 6.1 执行前备份门禁（任一 FAIL → STOP，不执行 ALTER ROLE）

| 门禁 | 内容 |
|---|---|
| G-B1 | 容器身份（名/ID/镜像 digest/端口/卷/running\|healthy/16.6） |
| G-B2 | 数据库身份（`gcos_mvp05_s2_test`，owner `gcos_test_app`） |
| G-B3 | 冻结 SHA 不变（G12 SQL / 迁移账本 / 12 检查文件） |
| G-B4 | G12-003 只读验收 pre = PASS |
| G-B5 | 515 行 Catalog 快照已记录（须恰为 515 行） |
| G-B6 | Fixture residual = 0 且 `public_store_index` = 0（pre） |
| G-B7 | `pg_dump -Fc` EXIT 0 且 `pg_restore -l` EXIT 0 |
| G-B8 | dump SHA-256 已记录；dump 存于 `.gcos_pg16_env`（**在备份包之外**） |

> **关键不对称**：`pg_dump -Fc` 覆盖 schema/数据/ACL/RLS/触发器/Owner 名，但**不能回滚口令**（`pg_authid` 验证器为集簇级、不导出；`pg_dumpall --globals-only` 被禁）。

### 6.2 事务回滚（主恢复机制）

- 单一 `ALTER ROLE` 与 P2a 守卫、P2c 断言同处 `BEGIN/COMMIT`。
- 任一断言失败 → `ROLLBACK` → 旧验证器原样保留，且**从不读取**旧验证器。
- 「恢复旧开发口令」**不是**恢复机制；COMMIT 后的恢复是**同一 SRC-2 值的幂等重放**（须新授权，非自动重试）。

### 6.3 执行后验证门禁

| 门禁 | 内容 |
|---|---|
| G-A1 | `gcos_app` 属性快照与 pre 完全一致（验证器从不读取） |
| G-A2 | G12-003 只读验收 post = PASS |
| G-A3 | 515 行 Catalog 快照差异 = 0 |
| G-A4 | Fixture residual = 0，`public_store_index` = 0 |
| G-A5 | 秘密泄漏扫描 = PASS（0 真实命中） |
| G-A6 | 无其他角色（`gcos_test_app`/`gcos_test_admin`/definer owners）变化 |

任一 FAIL → STOP，报 FAIL/BLOCKED，COMMIT 后**无自动回滚**。

### 6.4 独立认证门禁（一次性、独立、COMMIT 之后）

- 复用**与 Harness 完全相同**的凭证链（003 loader + `loadTestDbConfig` + `new Pool({connectionString: config.appConnectionString})`）。
- 强制只读，仅执行：
  ```sql
  SELECT current_user, current_database(), current_setting('transaction_read_only');
  ```
- PASS 当且仅当：连接成功 **且** `current_user='gcos_app'` **且** `transaction_read_only='on'`。
- 仅输出 `GATE_RESULT`、退出码、SQLSTATE 类别、脱敏布尔值。
- **不是**业务测试；不跑 CART-T1、不跑 Fixture Seed、不做 DML。

---

## 7. 认证门禁失败立即停止、不重试、不执行 CART-T1（对应第 7 项）

任一认证门禁 FAIL（含 SQLSTATE `28P01` / `28000` / `42501` / `3D000` / `08xxx`，或 `current_user != gcos_app`，或 `read_only != on`，或 loader/config 抛错，或任何超时/异常）：

- **立即 STOP**；
- **不重试**；
- **不重新同步密码**；
- **不执行 CART-T1**；
- 不回退到硬编码开发口令、不检查 `pg_authid`、不打印明文；
- 保存脱敏 stderr + 退出码 + 状态证据；
- 报 BLOCKED/FAIL，等待创始人**新授权**。

> 门禁 PASS **不是** CART-T1 的授权（见 §8）。

---

## 8. CART-T1 与 T1–T12 均不在本次授权范围内（对应第 8 项）

- 本授权、以及其可能开启的未来 S1/S2 实施，**均不包含** CART-T1 或 T1–T12 执行。
- 即使认证门禁完全 PASS，**也不授权** CART-T1/T1–T12。
- CART-T1 / T1–T12 重跑须**进一步、单独**的创始人书面授权（依据 CART-T1 003 任务书的停止声明与停止条件 S-24）。

---

## 9. 逐项授权清单（交由创始人决定，不得代替勾选）（对应第 9 项）

> **本节故意留空。** 助手**不**勾选、不签字、不批准任何项。每一项仅由创始人本人决定并勾选。
> 每项需显式书面决定：`[ ] APPROVE` `[ ] REJECT` `[ ] DEFER`。任一前置项 REJECT/DEFER 即阻断启动。

| # | 授权项 | 创始人决定（留空） |
|---|---|---|
| A-01 | 批准独立实施任务书 `GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-SYNC-001`（建议编号，尚未创建）作为**新**书面授权，区别于 PREPARATION-001 | `[ ] APPROVE` `[ ] REJECT` `[ ] DEFER` |
| A-02 | 批准唯一一条写语句 `ALTER ROLE gcos_app WITH PASSWORD :'app_password';`，在单一 `BEGIN/COMMIT` 内由 `gcos_test_admin` 执行 | `[ ]` `[ ]` `[ ]` |
| A-03 | 批准以 `db.env:APP_PASSWORD`（SRC-2）为唯一权威源并采用方案 S1 —— 或 —— 显式改选 S2 | `[ ]` `[ ]` `[ ]` |
| A-04 | 批准会话级日志抑制（`log_statement='none'`、`log_min_duration_statement=-1`、条件 `pg_stat_statements.track='none'`）；确认无全局配置变更、无 `ALTER SYSTEM`、无容器重启 | `[ ]` `[ ]` `[ ]` |
| A-05 | 批准执行前 `pg_dump -Fc` + `pg_restore -l` 门禁；确认 dump **不能**回滚口令变更 | `[ ]` `[ ]` `[ ]` |
| A-06 | 批准恢复边界：COMMIT 前 `ROLLBACK` 为主、COMMIT 后**幂等重放**（新授权）；确认**不提供**「恢复旧开发口令」 | `[ ]` `[ ]` `[ ]` |
| A-07 | 批准角色属性不变性断言 + 完整 G12-003 后验 + 515 行 Catalog 差异要求 | `[ ]` `[ ]` `[ ]` |
| A-08 | 批准独立认证门禁为**独立**步骤；确认其 PASS **不是** CART-T1 授权 | `[ ]` `[ ]` `[ ]` |
| A-09 | 显式 **ACCEPT 或 MITIGATE** 残余风险 R-07 / R-08 / R-09 / R-10，或改选 S2 以解除 R-07/R-08 | `[ ]` `[ ]` `[ ]` |
| A-10 | 批准完整停止条件清单 S-01..S-24（fail-closed，不重试） | `[ ]` `[ ]` `[ ]` |
| A-11 | 批准秘密泄漏扫描门禁（0 真实命中）与实施后收尾非破坏性备份（`--no-prune`） | `[ ]` `[ ]` `[ ]` |
| A-12 | 确认 CART-T1 / T1–T12 重跑须**进一步**单独书面授权 | `[ ]` `[ ]` `[ ]` |
| A-13 | 确认不改 `gcos_test_app`/`gcos_test_admin`/definer owners，且无 `GRANT gcos_app TO gcos_test_app`（26A R1 决议维持） | `[ ]` `[ ]` `[ ]` |

**创始人签署栏（由创始人本人填写，助手不得代填）**：

```
决定：            ______________________________   (APPROVE / REJECT / DEFER)
方案选择：        ______________________________   (S1 / S2)
R-07/R-08/R-09/R-10 处置：_____________________
姓名 / 日期：     ______________________________
签字：            ______________________________
```

---

## 10. 停止条件清单（S-01..S-24，供 A-10 参考）

完整定义见 `STOP_CONDITIONS_AND_AUTHORIZATION.txt` §A。摘要：

- **S-01..S-03** 容器/数据库身份不符、冻结 SHA 不符；
- **S-04** `db.env` 元数据异常（缺 APP_PASSWORD / 空 / 值内含 CR/LF / 多余键 / 长度变化）；
- **S-05** 备份 dump / `pg_restore -l` 失败；
- **S-06..S-08** pre G12 非 PASS、Fixture/索引残留非 0、515 行 Catalog 未采集或非 515；
- **S-09** `SHOW` 显示不可抑制的语句捕获配置；
- **S-10..S-13** `\getenv` 变量缺失/空、精确角色守卫失败、`ALTER ROLE` 报错（含 42501/28P01/25006）、事务内属性断言失败→ROLLBACK；
- **S-14..S-17** post `pg_roles` 任一字段变化、post G12/515 diff 失败、其他角色变化、检测到任何 GRANT/REVOKE/DML/DDL/Migration/配置变更；
- **S-18..S-19** 扫描命中明文/验证器、明文出现在 argv/stdout/stderr/日志/报告/证据/备份；
- **S-20** 认证门禁 FAIL（含 28P01）；
- **S-21..S-24** 连接生产/云/其他库、捕获命令轨迹出现多余语句、临时秘密文件未清理/环境变量未 unset、门禁 PASS 但未单独授权 CART-T1。

任一触发 → 立即停止、保留证据、报 FAIL/BLOCKED，不自行修复、不重试、不扩大范围。

---

## 11. 文件 SHA-256 清单与秘密扫描（对应交付「文件 SHA-256 清单」）

- 清单文件：`GCOS_MVP05_S2_GCOS_APP_CREDENTIAL_SYNC_AUTHORIZATION_REVIEW_002_SHA256.csv`
- 组成：本报告本体 + 3 份证据文件（`AUTHORIZATION_CONFIRMATION_DRAFT.txt`、`RISK_DISPOSITION_MATRIX.txt`、`BASELINE_VERIFICATION.txt`）+ 扫描脚本与结果 —— 逐行 `path,sha256,bytes`，附自校验结果。
- 秘密扫描：`SECRET_LEAK_CHECK.txt`，要求 `LEAKING_FILES=0`、`REAL_SUSPECTED_SECRET_HITS=0`、`STATUS=PASS`。

---

## 12. 最终状态与停止声明

### 最终状态

**`PASS — AUTHORIZATION PACKAGE READY FOR FOUNDER REVIEW`**

### 授权状态

**`PENDING — AWAITING FOUNDER APPROVAL`**

- 本文件仅为授权确认稿；**实施任务 `GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-SYNC-001` 未创建、未批准、未执行任何步骤**。
- 创始人须按 §9 的 A-01..A-13 逐项书面批准（并处置 R-07/R-08/R-09/R-10），方可由独立任务执行。
- CART-T1 / T1–T12 的重跑须等待创始人**下一阶段**单独授权，认证门禁 PASS 不推导测试授权。

### 停止声明

本任务到此**立即停止**，等待创始人审批 §9 授权清单。本轮**未**连接 PostgreSQL / Docker，**未**执行 SQL / `ALTER ROLE` / Migration，**未**读取、打印、复制或写入任何明文密码，**未**修改源码 / 环境配置 / 角色权限，**未**执行 CART-T1 或 T1–T12，**未**覆盖任何既有报告或冻结文件。
