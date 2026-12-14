# S2-a 安全风险矩阵（Security Risk Matrix）

- 归属任务：`GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-SYNC-S2A-TECHNICAL-VERIFICATION-001`
- 依据：`GCOS_MVP05_S2_S2A_TECHNICAL_VERIFICATION_REPORT.md`、`S2A_COMMAND_FLOW_SPEC.md`
- **状态：`BLOCKED — S2-A NOT SAFE TO AUTHORIZE`**
- 口径：只登记可静态论证的风险；**不得**把"会话级 SET 已设"表述为"风险已消除"。

---

## 1. 暴露物分级

| 级别 | 暴露物 | 含义 |
|---|---|---|
| **P0** | 明文口令 | 秘密本身；泄露即等价于凭证泄露 |
| **V1** | SCRAM 验证器（`SCRAM-SHA-256$4096:<salt>$<StoredKey>:<ServerKey>`） | 非明文，但**可离线字典攻击**；等价于"可被暴力验证的口令指纹" |
| **V2** | MD5 验证器（`md5<32hex>`） | 同上，且盐即用户名，更弱 |
| **N** | 无秘密（角色名、GUC 名、断言码、SQL 结构） | 仅信息暴露 |

> 本方案目标为 **P0 → V1 的降级**，不是 P0 → N。任何"零暴露"表述均不成立。

---

## 2. 捕获面 × 方案对比矩阵

| 通道 | S1（`:'app_password'`） | S2-a（`\password`） | S2-b（受审查生成器） | 证据 / 标注 |
|---|---|---|---|---|
| 线上 SQL 文本 | **P0 明文** | V1 验证器 | V1 验证器 | `command.c:2159`；S1 由 psql 变量替换在客户端完成后再发送 |
| `pg_stat_activity.query`（C1） | P0 | V1 | V1 | 不可按语句关闭 → `STATICALLY_SUPPORTED` |
| `pg_stat_statements`（C2） | P0（若 track_utility） | V1（若未抑制） | V1（若未抑制） | 会话级 `track='none'` 可降；`UNKNOWN` 是否安装 |
| `pgaudit`（C3） | P0 | V1 | V1 | `UNKNOWN` 是否存在 |
| `auto_explain`（C4） | P0（低概率） | V1（低概率） | V1（低概率） | `UNKNOWN` |
| `log_statement` | P0（若 on/ddl） | V1（若 on/ddl） | V1（若 on/ddl） | `SET LOCAL` 可抑制 |
| `log_min_error_statement`（C5） | **P0**（报错必录，与 log_statement 无关） | V1 | V1 | `SET LOCAL` 至 `panic` 可抑制 |
| 采样 GUC（C6） | P0（若触发） | V1 | V1 | 需全覆盖抑制 |
| 服务端日志（C7） | P0 | V1 | V1 | 放大通道 |
| 本机抓包（C8） | **P0**（无 TLS 强套件时） | **V1** | V1 | S2 的核心收益 |
| 审计/APM（C9） | P0 | V1 | V1 | `UNKNOWN` |
| psql argv | N（S1 用 `-v` 时 **P0**！） | **N** | N | S1 缺陷 D-1（`-v app_password="..."`） |
| psql stdout | N | **V1（若误用 `-E`）** | N | `common.c:587-605` |
| psql stderr | N | N | N | 提示仅含角色名 |
| 宿主 shell 环境 | P0（若经 env） | **P0（窗口期）** | **P0（窗口期）** | S2A-R-03 |
| 管道缓冲 | — | P0（内核缓冲） | P0（内核缓冲） | 同机可见性受限 |
| psql 进程内存 | — | P0（`pw1`/`pw2`） | P0（生成器内部） | `free()` 后仍可能有副本 |
| 容器 `/proc/<pid>/environ` | P0（若 `-e`） | **N**（禁止 `-e`） | N | 规则强制 |
| 磁盘临时文件 | P0（若落盘） | **N**（禁止） | N（禁止） | 规则强制 |
| psql 历史文件 | P0（若交互） | **N**（非交互 + `-X`） | N | — |

**关键读数**：
1. S2 相对 S1 的**实质改善**在 **C8（抓包）** 与 **线上 SQL 文本**：P0 → V1。
2. S2 **没有**改善"客户端侧 P0"：shell 环境、管道、进程内存三处仍是 P0。
3. S2-a 相对 S2-b 的**额外**风险：`-E` 误用（stdout 泄露 V1）、EOF 空口令（把系统置为**空口令**，比 V1 更糟）。

---

## 3. 风险登记（含处置建议，最终决定权在创始人）

> 严重度定义：**HIGH** = 可直接获得可用凭证或使系统进入不安全态；**MEDIUM** = 可被离线攻击或需附加条件；**LOW** = 需高权限/窄窗口。

### 3.1 沿用 REVIEW-003 的 R-07 … R-10

| 编号 | 风险 | S2-a 下严重度 | 缓解 | 残余 | 创始人决定 |
|---|---|---|---|---|---|
| **R-07** | 服务器端语句文本捕获 | **MEDIUM**（V1，非明文） | `SET LOCAL` 抑制 log_statement / log_min_error_statement / 采样 GUC；`SET LOCAL` 至 `panic` | 捕获面**无法静态证明为空**；C3/C4/C9 存在性未知 | `[ ] ACCEPT` `[ ] MITIGATE` `[ ] DEFER` |
| **R-08** | `pg_stat_activity` / `pg_stat_statements` | **MEDIUM** | 会话级 `track='none'`；缩短 ALTER 到 COMMIT 的窗口 | 活动视图无法按语句关闭 | `[ ]` `[ ]` `[ ]` |
| **R-09** | `docker exec` 环境可被 `docker inspect` 观察 | **LOW** | 不使用 `-e NAME=value`；明文只走 stdin | 无（本方案不触碰该通道） | `[ ]` `[ ]` `[ ]` |
| **R-10** | 会话 JSONL / 历史归档既有字面量随备份落地 | **MEDIUM（既有）** | 四范围扫描；新引入即 BLOCK；既有项登记不删改 | 既有 126 处命中在另行授权修复前仍在备份源 | `[ ]` `[ ]` `[ ]` |

### 3.2 本轮新增（S2-a 特有）

| 编号 | 风险 | 严重度 | 已证实依据 | 建议处置 | 残余 |
|---|---|---|---|---|---|
| **S2A-R-01** | **语句文本偏离授权契约**（`ALTER USER` / 无 `WITH`） | **HIGH（治理级）** | `command.c:2159` | 创始人以 L1-A 追认文本，或改选 S2-b | 若追认，则风险转 R-07 |
| **S2A-R-02** | **EOF fail-open → 空口令被提交** | **HIGH** | `sprompt.c:145-149`；`command.c:2139-2143` 两空串相等 | 输入守卫 + 探针 + 认证门禁 + 幂等重放（**不可消除**） | 空口令可能已落库，只能新授权重同步 |
| **S2A-R-03** | 明文在宿主 shell 环境存活 | **MEDIUM** | 方案固有 | `unset` 后即清；不用交互 shell | 窗口期 `/proc/environ` 可读 |
| **S2A-R-04** | 明文经 `printf` 若为外部命令进入 argv | **HIGH（可消除）** | shell 语义 | 强制 `type -t printf` = builtin，否则 F-09 | 已消除（规则强制） |
| **S2A-R-05** | `-E` 导致验证器打到 stdout | **MEDIUM（可消除）** | `common.c:587-605` | 白名单禁 `-E`/`-e`/`-b`/`-a`；stdout 非空即 F-13 | 已消除（规则强制） |
| **S2A-R-06** | `/dev/tty` 存在导致提示阻塞或读他处 | **MEDIUM** | `sprompt.c:95-96` | `-i` 禁 `-t` + 探针 P-1 + `timeout` | 需探针（BLK-3） |
| **S2A-R-07** | 客户端加密算法受服务端 `password_encryption` 影响（可能落 md5） | **MEDIUM** | `fe-auth.c:1301-1306` | 前置只读确认 `password_encryption='scram-sha-256'`；非该值则 F-12 类停止 | 需新增前置检查（见实施草案 P0-7） |
| **S2A-R-08** | 明文与验证器在 psql 堆内存中的副本生命周期不受控 | **LOW** | 代码未显式擦除 | 进程短命 + 容器隔离 | 不可消除 |
| **S2A-R-09** | 断言无法识别"口令被置空/置错" | **HIGH** | 属性不变性断言只看属性，**不看验证器** | 唯一检测点是**提交后**的认证门禁 | 不可消除（结构性） |
| **S2A-R-10** | `-1` 与手写 `BEGIN` 并存导致事务语义混乱 | **LOW（可消除）** | `startup.c:363` | 脚本内禁止 `BEGIN`/`COMMIT` | 已消除（规则强制） |
| **S2A-R-11** | `SET LOCAL` 在非事务块中被静默忽略 | **MEDIUM（可消除）** | `SET LOCAL` 语义 | 事务性自检（`current_setting('log_statement')` 回读）+ F-13 | 已消除（规则强制） |
| **S2A-R-12** | 失败被误归因为"数据库角色密码错误" | **MEDIUM（治理级）** | 28P01 多源 | 门禁只报 SQLSTATE 类别；禁止单因归因 | 已消除（规则强制） |

---

## 4. 严重度汇总

| 严重度 | 条目 | 其中**不可消除** |
|---|---|---|
| HIGH | S2A-R-01、S2A-R-02、S2A-R-04、S2A-R-09 | S2A-R-01（需创始人）、S2A-R-02、S2A-R-09 |
| MEDIUM | R-07、R-08、R-10、S2A-R-03、S2A-R-05、S2A-R-06、S2A-R-07、S2A-R-11、S2A-R-12 | R-07、R-08、R-10、S2A-R-03、S2A-R-07 |
| LOW | R-09、S2A-R-08、S2A-R-10 | S2A-R-08 |

**判读**：三条 HIGH 不可消除项（S2A-R-01/02/09）互相叠加——即使 S2A-R-01 被追认，S2A-R-02 与 S2A-R-09 仍使"错误口令静默落库"成为**只能事后检测、不能事前阻止**的路径。这是本轮判 `BLOCKED` 的量化依据。

---

## 5. 与 S2-b 的对比结论

| 风险 | S2-a | S2-b |
|---|---|---|
| S2A-R-01 语句违约 | **存在** | **无**（逐字 `ALTER ROLE ... WITH PASSWORD`） |
| S2A-R-02 EOF 空口令 | **存在** | **无**（生成器可显式判空并 `exit 1`） |
| S2A-R-06 TTY 阻塞 | **存在** | **无**（不交互） |
| S2A-R-07 算法受服务端影响 | 存在 | 存在（可作为参数显式指定 SCRAM） |
| S2A-R-09 断言盲区 | **存在** | **存在**（同样无法在服务端验证口令正确性） |
| 新增攻击面 | 无 | **有**：生成器脚本需独立审查（算法实现错误 → 全体认证失败） |

> **结论**：S2-b 消除 BLK-1/BLK-2，但**不能**消除 S2A-R-09——"口令是否正确只能由认证门禁事后证明"是 S2 类方案的**结构性局限**，与实现形态无关。

---

## 6. 处置矩阵（留空，仅创始人决定）

```
R-07:  [ ] ACCEPT   [ ] MITIGATE   [ ] DEFER     备注:__________
R-08:  [ ] ACCEPT   [ ] MITIGATE   [ ] DEFER     备注:__________
R-09:  [ ] ACCEPT   [ ] MITIGATE   [ ] DEFER     备注:__________
R-10:  [ ] ACCEPT   [ ] MITIGATE   [ ] DEFER     备注:__________
S2A-R-01: [ ] 追认 L1-A   [ ] 改选 L1-B(S2-b)   [ ] REJECT   [ ] DEFER
S2A-R-02: [ ] ACCEPT（含事后门禁）   [ ] DEFER（不改 S2-a）
S2A-R-03: [ ] ACCEPT   [ ] MITIGATE
S2A-R-06: [ ] 待探针 P-1 结果后再定
姓名 / 日期 / 签字: ______________________________
```

> 助手**不勾选、不建议默认值、不代填**。

---

## 7. 声明

本矩阵所有严重度均基于**静态证据**；未运行任何探针，故 C2/C3/C4/C9 的**存在性**与 C1/C5/C6 的**实际取值**仍为 `UNKNOWN`。**不得**将本矩阵读作"风险已受控"。
