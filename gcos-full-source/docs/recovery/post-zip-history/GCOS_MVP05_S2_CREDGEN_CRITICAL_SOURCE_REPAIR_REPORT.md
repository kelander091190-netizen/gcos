# GCOS MVP-05 S2 credgen 关键源码修复报告

任务编号：`GCOS-MVP05-S2-CREDGEN-CRITICAL-SOURCE-REPAIR-001`  
任务性质：`FOUNDER-AUTHORIZED SOURCE REPAIR`  
修复依据：`GCOS_MVP05_S2_CREDGEN_INDEPENDENT_SOURCE_SECURITY_AUDIT_REPORT.md` 与 `GCOS_MVP05_S2_CREDGEN_SOURCE_AUDIT_FINDINGS.csv`  
修复范围：仅源码、测试与离线证据；不含真实 PostgreSQL、psycopg2 安装、SQL 执行、认证或凭证同步。

## 1. 最终结论

```text
REPAIR PASS
```

限定语：这是**源码级修复通过**。U-23（连接池/代理下会话锁语义）、7g（真实 `repr(conn)` 输出）、R-43、R-44、真实 psycopg2/PostgreSQL 环境验证均保持 `NOT TESTED`。本结论不授予凭证生成、数据库变更或上线实施权限。

## 2. 修复前基线保留

修复前源码、测试、失败日志已原样复制到：

```text
tests/credgen/baseline_before_critical_repair/
```

基线清单：`tests/credgen/baseline_before_critical_repair/BASELINE_SHA256.csv`。  
独立审计报告、findings CSV、原始失败日志 `OFFLINE_TEST_RUN_INITIAL_FAIL.log`、`OFFLINE_TEST_RUN_ONE_FAIL.log` 均未删除或重写。  
新增修复后日志 `tests/credgen/OFFLINE_TEST_RUN_REPAIR.log` 单独保存。

## 3. 源码变更摘要

### 3.1 `scripts/credgen/state.py`

- 新增 `SQLSTATE_RE = ^[0-9A-Z]{5}$` 与 `normalize_pgcode()`；非法 pgcode 统一映射 `P0001`。
- `FencingError` 仅携带白名单 SQLSTATE。
- `Journal` 增加 `commit_status`、`failed_phase`。
- 新增 `RecoveryEvidence`、`write_recovery_evidence()`、`read_recovery_evidence()`。
- `five_way_equal()` 增加 `journal.op_db == GCOS_LOCK_DB` 校验。
- `safe_delete_tmp()` 增加固定库校验。
- 新增 `AuthLedger`，支持 `pending_precheck_nonce()`、`record_t08_once()`、`assert_exactly()`，强制两次认证各一次且顺序正确。

### 3.2 `scripts/credgen/credgen.py`

- `connect_direct()` 绝对断言 `current_database() == GCOS_LOCK_DB`、数据库 OID 正数、直连非池、固定四元组。
- `LockSession.acquire()` 固定取锁时 `pid`；`assert_held()` 比较当前 `backend_pid()`、记录 pid 与完整 pg_locks 行（含 `objsubid=1`、库 OID、granted、mode、classid、objid）。
- 取锁继续只允许 `pg_try_advisory_lock` + 截止时间；禁止 `pg_advisory_lock`、代他人解锁、`pg_terminate_backend`。
- 新增 DB 写阶段 `commit_generation()`：在锁内按 `J+1` 写入 `(generation, op_db)`，返回 `COMMITTED` / `FAILED` / `UNKNOWN`。
- 发布前预检、发布后 T-08 子进程均写入认证账本并断言精确次数。
- 发布后 T-08 失败或 COMMIT 异常进入 `S6` + `RecoveryEvidence`，不再停留在 S0.5。
- `resume` 必须显式 `--op`；只读一次 journal；校验证据、目标文件状态与五项一致性；已发布失败场景跳过重复发布。
- 生产 CLI 禁止 `--adapter-path`、`--counter-path`、`--test-adapter` 等覆盖；测试 adapter 仅通过内部依赖注入启用。
- L1 由 `threading.Lock()` 改为 Windows 命名互斥体 `Local\GCOS_credgen_v1`。

### 3.3 `scripts/credgen/t08_auth_gate.py`

- 普通 argparse 改为 `SafeArgumentParser(add_help=False)`，错误只输出 `P0001`，无 usage。
- `GateError`、`safe_error_code()`、`emit()` 统一走 SQLSTATE 白名单。
- 移除可选 counter 文件；改用 `AuthLedger`，T-08 成功后 `record_t08_once()`。
- 生产路径使用固定 `ProductionAdapter`；测试路径仅接受固定白名单 `tests/credgen/fake_adapter.py`。
- 增加直连、固定库身份、数据库 OID 正数断言；输出仅限四个安全字段。

### 3.4 `scripts/credgen/production_adapter.py`

- 新增生产 Adapter 源码，psycopg2 在函数内部导入，本轮未执行。
- `psycopg2.connect(password=...)` 走 D-21 Option A，无临时 pgpass 明文文件。
- 提供 `current_database()`、`database_oid()`、`backend_pid()`、`try_advisory_lock()`、`query_pg_locks()`、`advisory_unlock()`、`lock_count()`、`read_baseline()`、`read_db_state()`、`commit_generation()`、`auth_probe()`。
- `commit_generation()` 在同一 L2 会话内以 `generation = J+1 AND singleton = TRUE` 为条件执行 UPDATE 并 COMMIT。

### 3.5 测试与 Fake Adapter

- `tests/credgen/fake_adapter.py` 适配直连、库身份、OOM、COMMIT、认证与账本新接口。
- `tests/credgen/test_fencing.py` 与 `test_lock_semantics.py` 重写，补齐 14 项 FAIL 的正负向测试、双进程竞争 L1 与恢复路径测试。

## 4. 关闭统计

独立审计共 25 项：9 PASS、14 FAIL、2 UNKNOWN。

| 类别 | 数量 | 本轮结果 |
|---|---:|---|
| 原 FAIL | 14 | 14 项源码关闭 |
| 原 PASS | 9 | 9 项保留并复验 |
| 原 UNKNOWN | 2 | A-01 源码关闭；A-21 覆盖不足在源码层补齐 |
| 任务指定保持 NOT TESTED | 2 | U-23、7g 保持 NOT TESTED |

逐项证据见：

```text
docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_CRITICAL_SOURCE_REPAIR_CLOSURE.csv
docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_CRITICAL_SOURCE_REPAIR_TEST_EVIDENCE.md
```

## 5. 验证结果

- `test_fencing.py`：26/26 PASS。
- `test_lock_semantics.py`：19/19 PASS。
- 合计：45/45 PASS。
- 完整日志：`tests/credgen/OFFLINE_TEST_RUN_REPAIR.log`。
- 差异证据：`docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_CRITICAL_SOURCE_REPAIR_DIFF.diff`。

离线验证覆盖：

- SEC-14 白名单与 usage/stderr 泄露负向测试。
- 错库身份、错 session pid、pg_locks 九类错误注入。
- COMMIT 失败、UNKNOWN、提交后断连。
- 发布后失败进入 S6、恢复证据、显式 resume 跳过重复发布。
- 认证账本精确计数、顺序错误与重复追加拒绝。
- 生产 CLI adapter 注入拒绝、T-08 白名单 adapter。
- 双进程竞争 L1。

## 6. 未关闭的环境项

以下必须由后续独立授权任务处理，本轮不作任何通过判断：

1. 安装 psycopg2 并验证 production adapter 可导入。
2. 真实 PostgreSQL 连接与固定库身份验证。
3. R-43：`pg_hba` 允许 credgen 主机登录 ROLE-A/目标库。
4. R-44：ROLE-A 连接配额与维护窗口。
5. `4d / U-23`：连接池/代理下会话级 advisory lock 语义。
6. `7g / UNK-7g`：真实 `repr(conn)` 输出。
7. 真实并发、崩溃恢复、COMMIT 后断连与 T-08 独立进程认证。
8. 任何凭证生成、同步或上线实施。

## 7. 安全边界声明

- 未安装 psycopg2。
- 未连接真实 PostgreSQL。
- 未执行任何 SQL。
- 未生成、读取或同步真实凭证。
- 未修改冻结决策主文件、DL-01 或保护脚本。
- 未要求创始人再次手写签名或日期。
- 未把源码级通过表述为环境验证通过。
- 未自动进入独立复审或实施阶段。

## 8. 收尾备份

本任务按 GCOS 永久备份制度执行收尾备份。备份是否成功、快照报告、文件清单、ZIP CRC 与恢复抽样结果，以本轮最终回复和备份系统输出为准；若审计日志追加失败，单独如实报告，不声称完整审计成功。
