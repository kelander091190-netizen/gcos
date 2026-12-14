# credgen 独立源码安全审计报告

任务编号：`GCOS-MVP05-S2-CREDGEN-INDEPENDENT-SOURCE-SECURITY-AUDIT-001`

任务性质：INDEPENDENT READ-ONLY SOURCE SECURITY AUDIT

## 1. 唯一结论

`BLOCKED — CRITICAL SOURCE DEFECTS`

独立审查发现 14 项 FAIL、2 项 UNKNOWN、9 项 PASS。其中多项为关键安全缺陷：固定数据库身份未做绝对断言、SEC-14 动态输出通道未闭合、发布后失败未进入人工恢复状态、DB COMMIT 阶段缺失、L1 非跨进程互斥、生产 adapter 路径不存在。此前“离线 30/30 PASS”只能证明 Fake Adapter 下的行为，不足以支撑源码安全通过。

本轮未修改任何源码、测试、配置或冻结文件。

## 2. 审查范围与基线

审查对象：

- `scripts/credgen/credgen.py`、`state.py`、`t08_auth_gate.py`
- `tests/credgen/` 全部测试文件与 Fake Adapter
- `OFFLINE_TEST_RUN.log`、`NEGATIVE_TEST_EVIDENCE.md`
- `GCOS_MVP05_S2_CREDGEN_BLOCKER_CLOSURE.csv`
- `GCOS_MVP05_S2_CREDGEN_SOURCE_DIFF.md`

冻结基线复核：

| 对象 | SHA-256 | 结果 |
|---|---|---|
| D-21～D-24 主决策包 | `5B4F281008B720457B1AC828F0EFFD8BB8CD8E65DF06605340AC44C3C66D9630` | 未修改 |
| 正式 DL-01 | `33227F8354891CF6CE31FC03390EB9E123C08A1FD5C184AD702D8D0716A273A7` | 未修改 |
| D-21 保护脚本 | `4F28AA225407010344CAC6DAA2593D5750EEF73CAAA08C4BA60FC2A1179A7369` | 未修改 |

## 3. 逐项结果概览

完整明细见 `GCOS_MVP05_S2_CREDGEN_SOURCE_AUDIT_FINDINGS.csv`（25 行：9 PASS / 14 FAIL / 2 UNKNOWN）。

| 重点审查项 | 结论 | 关键依据 |
|---|---|---|
| L2 同会话持锁 | UNKNOWN | `assert_held()` 每次重读 pid，未与 acquire 时 pid 全等 |
| 固定数据库身份 | FAIL | `credgen.py:141-160` 只做相对 OID 比较，未断言 `current_database()==GCOS_LOCK_DB` |
| 连接池/事务级池 | FAIL | `credgen.py:103` 仅依赖 `uses_pool` 属性 |
| 取锁/解锁/pg_locks 结构 | PASS | 单次计数与九类 pg_locks 错误注入通过 |
| 有界等待 | PASS | `try_advisory_lock + timeout` |
| S0.5 基线固定 | FAIL | 无 DB 端 generation 写入/COMMIT，仅 journal 记录 |
| 发布失败进入人工恢复 | FAIL | T-08 失败后 journal 仍 S0.5，目标文件已存在 |
| resume 五项一致性 | FAIL | 未校验 `journal.op_db==GCOS_LOCK_DB`；journal 被读取 3 次 |
| 他人 .tmp 删除 | PASS | `safe_delete_tmp` 判断正确，但生产未调用 |
| SEC-14 全局覆盖 | FAIL | 任意 pgcode、子进程 stderr、T-08 usage 均可输出非 pgcode |
| repr/traceback/秘密泄露 | FAIL | 静态零命中，但动态通道未闭合 |
| T-08 独立进程 | PASS | `subprocess.run`，无内部 import |
| 认证计数强制 | FAIL | counter 可选、仅追加、无发布前断言 |
| 测试语义充分性 | FAIL | 存在自证断言与关键状态未覆盖 |
| D-21～D-24 逐项落实 | FAIL | 固定常量/口令参数/人工入口/独立进程已落实；COMMIT、恢复状态、数据库身份未落实 |

## 4. 关键缺陷与攻击/故障路径

### 4.1 固定数据库身份为相对断言（A-02，CRITICAL）

`credgen.py:151` 使用 `self.conn.current_database_oid()` 构造期望值，`pg_locks` 行只要与同一连接的 OID 一致即通过。源码没有调用 `current_database()` 并与 `GCOS_LOCK_DB` 比较。

实测证明 PROOF-4：将连接与 `pg_locks` 行都报告为数据库 OID `999` 时，`assert_held()` 仍 PASS。

攻击路径：adapter 或配置错误连接到任意库，只要 `pg_locks` 行与当前库一致，即绕过“锁所在库固定”的约束。

验收标准：连接后断言 `current_database() == "gcos_mvp05_s2_test"`，并用该库 OID 参与 `pg_locks` 比较；错库负向用例必须 S6。

### 4.2 SEC-14 动态输出通道未闭合（A-11/A-12/A-13，CRITICAL）

- `state.py:38-49` 的 `safe_error_code` / `emit_safe_pgcode` 只要求非空字符串。
  - PROOF-1：异常 `pgcode="LEAK-LIKE-STRING-12345"` 被原样输出。
- `credgen.py:269-272` 将 T-08 子进程 stderr 第一行直接作为 pgcode。
  - PROOF-3：`usage: t08_auth_gate LEAK-LIKE-STRING` 被原样作为 `FencingError.pgcode`。
- `t08_auth_gate.py:85-98` 使用普通 argparse。
  - PROOF-2：参数错误时 argparse 先输出 `usage:` 到 stderr，再进入异常捕获。

攻击路径：任何异常对象或子进程首行携带任意文本，都可通过“pgcode”通道输出，违反 SEC-14。

验收标准：所有 pgcode 必须通过 `^[0-9A-Z]{5}$` 白名单；T-08 使用与 credgen 相同的安全 parser；stderr 不匹配即映射 P0001；新增动态负向测试。

### 4.3 发布后失败未进入人工恢复（A-07，CRITICAL）

`credgen.py:287-323` 在 T-08 失败后仅由 `finally` 释放 L2，journal 仍为 S0.5，目标文件已存在。

PROOF-5：`T-08` 返回 28P01 后，`journal_phase=S0.5`、`target_files=1`。

故障路径：发布成功但发布后认证失败，系统没有 `RECOVERY_REQUIRED` 证据；下一次 resume 可能把已发布状态当作未完成发布处理。

验收标准：任何 tmp/journal 创建后的失败必须写 `RECOVERY_REQUIRED/S6`，保留 op 证据；resume 在发布阶段前检查目标状态；负向测试断言“无自动发布、无覆盖”。

### 4.4 DB COMMIT 阶段缺失（A-06，HIGH）

源码只调用 `read_baseline()` / `read_db_state()`，没有任何 generation 写入、`op_db` 更新或 COMMIT 路径。S0.5 仅是本地 journal 记录。

故障路径：若真实 adapter 未在 L2 内原子提交 `(gen, op)`，并发操作可复用 `J+1`；源码层无法发现。

验收标准：实现 DB 写阶段并在 L2 内提交；journal 与 DB 状态同锁内一致；增加两进程并发负向测试。

### 4.5 L1 非跨进程互斥（A-19，HIGH）

`credgen.py:41` 使用 `threading.Lock()`，仅限制同一 Python 进程内线程。

故障路径：同主机两个 credgen 进程可同时越过 L1，正确性完全依赖 L2；与 Rev5 L1 命名内核互斥要求不符。

验收标准：使用 OS 级命名互斥体或等价跨进程锁；双进程竞争测试必须只有一个进入 L2。

### 4.6 生产 adapter 路径不存在（A-18，HIGH）

`credgen.py:83-88` 在无 `--adapter-path` 时 import psycopg2 后立即 `fail(P0001)`；没有真实 adapter 实现。

同时 `--adapter-path`（`credgen.py:382`、`t08:91`）允许加载任意 Python 模块，攻击者控制 argv 即可注入假 adapter（A-17）。

验收标准：提供真实 adapter 实现；生产构建禁用任意路径加载，测试构建使用白名单或内部依赖注入。

### 4.7 五项一致性与计数边界不足（A-08/A-16，HIGH）

- `five_way_equal()` 未校验 `journal.op_db == GCOS_LOCK_DB`。
- `cmd_resume()` 在 `credgen.py:347/353/361` 三次读取 journal，存在 TOCTOU。
- `record_auth()` 的 counter 可选且仅追加，源码不校验 `precheck=1`、`t08=1`。

验收标准：读取一次 journal 并复用；加入固定库校验；发布前对不可绕过的认证账本做精确计数断言。

## 5. 测试证据审查

`OFFLINE_TEST_RUN.log` 30/30 PASS 成立，但存在以下证据缺口：

- `test_fencing.py:140` 用 `assertIsNot(connect_calls[0], connect_calls[1])` 比较两个字典，恒为真，不能证明独立连接对象。
- 未覆盖：错库绝对断言、L1 跨进程、COMMIT、发布后恢复状态、T-08 argparse usage、任意 pgcode、子进程 stderr 回显、真实池语义。
- K-01～K-12 是离线等价用例，不是原始 Rev4 案例运行验证。
- Fake Adapter 同时提供行为与期望值，存在 Mock 自证风险。

因此 30/30 不能被解释为“源码安全通过”。

## 6. 执行边界声明

本轮仅只读审查。未修改源码、测试、配置或冻结文件；未安装 psycopg2；未连接 PostgreSQL/Docker；未执行 SQL、Migration、ALTER ROLE；未生成或使用真实密码/SCRAM verifier；未执行认证尝试、凭证同步、正式发布或恢复。

动态验证仅使用合成字符串与内存补丁，不写文件、不改源码。

## 7. 停止声明

发现问题只报告文件、函数、行号、故障路径和验收标准，未自行修复。完成本报告后立即停止，不进入环境验证或凭证同步。
