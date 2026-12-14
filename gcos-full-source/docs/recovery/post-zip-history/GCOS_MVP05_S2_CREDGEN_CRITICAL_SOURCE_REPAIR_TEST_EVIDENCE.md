# GCOS MVP-05 S2 credgen 关键源码修复测试证据

任务编号：`GCOS-MVP05-S2-CREDGEN-CRITICAL-SOURCE-REPAIR-001`  
证据性质：离线静态检查、Fake Adapter 单元测试、负向注入测试、Windows 跨进程 L1 测试。  
本证据**不**代表真实 PostgreSQL 环境验证，不代表 psycopg2 安装完成，不代表 R-43/R-44 已验证。

## 1. 修复前证据保留

修复前源码、测试、失败日志与基线 SHA 已完整保留于：

```text
tests/credgen/baseline_before_critical_repair/
```

包含：

- `credgen.py`
- `state.py`
- `t08_auth_gate.py`
- `fake_adapter.py`
- `test_fencing.py`
- `test_lock_semantics.py`
- `OFFLINE_TEST_RUN.log`
- `OFFLINE_TEST_RUN_INITIAL_FAIL.log`
- `OFFLINE_TEST_RUN_ONE_FAIL.log`
- `NEGATIVE_TEST_EVIDENCE.md`
- `BASELINE_SHA256.csv`

独立审计原始失败证据仍保留：

- `docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_INDEPENDENT_SOURCE_SECURITY_AUDIT_REPORT.md`
- `docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_SOURCE_AUDIT_FINDINGS.csv`

未覆盖、删除或重写任何原始失败日志。

## 2. 测试执行与结果

执行命令：

```text
python GCOS_WORKSPACE_20261127/tests/credgen/test_fencing.py -v
python GCOS_WORKSPACE_20261127/tests/credgen/test_lock_semantics.py -v
```

完整日志：

```text
tests/credgen/OFFLINE_TEST_RUN_REPAIR.log
```

结果：

| 测试文件 | 数量 | 结果 |
|---|---:|---|
| `tests/credgen/test_fencing.py` | 26 | 26 PASS / 0 FAIL |
| `tests/credgen/test_lock_semantics.py` | 19 | 19 PASS / 0 FAIL |
| 合计 | 45 | 45 PASS / 0 FAIL |

Python 版本：`3.13.12`。  
未连接数据库、未安装依赖、未执行 Migration、未同步凭证。

## 3. 14 项 FAIL 的关闭证据

| finding | 修复点 | 关键测试 | 结果 |
|---|---|---|---|
| A-02 | `connect_direct()` 与 `assert_held()` 绝对断言 `current_database()==GCOS_LOCK_DB`；pg_locks database 用当前库 OID | `test_wrong_current_database_rejected` | PASS |
| A-03 | `is_direct()` 必须为真、`uses_pool` 必须为假、数据库 OID 必须正数 | `test_pooled_connection_rejected`、`test_not_direct_connection_rejected` | PASS |
| A-06 | DB 写阶段按锁内 `J+1` 原子 UPDATE 并 COMMIT；journal 记录 `commit_status` | `test_full_rotate_writes_db_target_generation_and_ledger`、`test_commit_failures_map_to_recovery_state` | PASS |
| A-07 | 发布后/T-08 失败写 `RecoveryEvidence`，journal 置 `S6` 并记 `failed_phase` | `test_t08_failure_enters_manual_recovery_after_publish`、`test_resume_after_published_failure_skips_republish` | PASS |
| A-08 | `five_way_equal()` 校验 `journal.op_db`；resume 只读一次 journal | `test_five_way_equal_wrong_journal_db`、`test_journal_is_read_exactly_once_during_resume` | PASS |
| A-10 | 异常清理路径显式调用 `safe_delete_tmp()`；源码无直接 unlink 调用 | `test_tmp_ownership_rules` | PASS |
| A-11 | `FencingError` / `emit_safe_pgcode()` 统一 SQLSTATE 白名单，非法值映射 `P0001` | `test_pgcode_whitelist_maps_arbitrary_text` | PASS |
| A-12 | `run_t08()` 将子进程 stderr 首行归一化，禁止任意文本回显 | `test_subprocess_stderr_arbitrary_text_mapped_to_p0001` | PASS |
| A-13 | T-08 使用 `SafeArgumentParser(add_help=False)`，错误仅输出 `P0001` | `test_t08_argparse_failure_has_no_usage_output` | PASS |
| A-16 | `AuthLedger` 强制 precheck/t08 各一次且顺序正确；T-08 用 `record_t08_once()` | `test_auth_ledger_exact_counts_and_order`、`test_full_rotate_writes_db_target_generation_and_ledger` | PASS |
| A-17 | 生产 CLI 禁止 adapter/counter/test 覆盖；T-08 仅接受固定白名单测试 adapter | `test_cli_adapter_injection_rejected`、`test_t08_rejects_non_whitelisted_adapter_path` | PASS |
| A-18 | 新增 `production_adapter.py` 源码，含 `psycopg2.connect(password=...)` 与 COMMIT SQL | `test_production_adapter_source_and_wrong_db_fail_before_import` | PASS（源码级） |
| A-19 | L1 使用 Windows 命名互斥体 `Local\GCOS_credgen_v1` | `test_two_processes_cannot_both_enter_l1` | PASS |
| A-20 | 用真实连接对象 identity 断言替代字典对象自证断言 | `test_precheck_connection_objects_are_independent` | PASS |

## 4. 原审计动态证明的修复后复验

独立审计阶段留下五条动态反例，本轮逐条复验：

| 原证明 | 原现象 | 修复后行为 | 证据测试 |
|---|---|---|---|
| PROOF-1 | `LEAK-LIKE-STRING-12345` 被原样作为 pgcode 输出 | 映射为 `P0001` | `test_pgcode_whitelist_maps_arbitrary_text` |
| PROOF-2 | T-08 argparse 输出 usage | 仅输出 `P0001\n` | `test_t08_argparse_failure_has_no_usage_output` |
| PROOF-3 | 子进程 stderr 首行被credgen 回显 | 映射为 `P0001`，不回显原文 | `test_subprocess_stderr_arbitrary_text_mapped_to_p0001` |
| PROOF-4 | 错库但 OID 一致仍能通过 | `current_database()` 绝对断言拒绝 | `test_wrong_current_database_rejected` |
| PROOF-5 | T-08 失败后 journal 仍 S0.5、target 已存在 | journal 置 S6，写 RecoveryEvidence，resume 必须显式校验 | `test_t08_failure_enters_manual_recovery_after_publish` |

另补三项原审计要求的负向场景：

- COMMIT 前失败、COMMIT 返回 UNKNOWN、COMMIT 后连接中断：`test_commit_failures_map_to_recovery_state`。
- 双进程竞争 L1：`test_two_processes_cannot_both_enter_l1`。
- 认证次数 0/1/2 与顺序错误：`test_auth_ledger_exact_counts_and_order`。

## 5. 仍为 NOT TESTED 的项目

以下项目保持 `NOT TESTED`，本轮未以 Fake Adapter 或静态检查冒充环境验证：

- `4d / U-23`：连接池或代理下的会话级 advisory lock 语义。
- `7g / UNK-7g`：真实 `repr(conn)` 输出内容。
- R-43：`pg_hba` 对 credgen 主机登录 ROLE-A/目标库的许可。
- R-44：ROLE-A 连接配额与维护窗口条件。
- psycopg2 安装、真实 PostgreSQL 连接、真实 SQL 执行、真实 T-08 进程认证。
- 真实崩溃、真实并发写入、真实 `pg_authid`/`pg_roles` 变更。

## 6. 边界声明

- 本轮只做源码修复与离线验证。
- T-08 子进程在测试中以固定白名单路径加载 Fake Adapter；生产路径使用 `production_adapter.py`，但本轮未执行。
- 没有安装 psycopg2，没有连接数据库，没有执行 SQL，没有生成或同步真实凭证。
- 没有修改冻结主文件、DL-01 或保护脚本。
- 没有把离线 45/45 PASS 表述为真实环境安全通过。

## 7. 结论

源码层面 14 项 FAIL 已全部关闭，2 项 UNKNOWN 中 A-01 已通过源码与测试关闭，A-21 测试覆盖不足已在源码层补齐；U-23 与 7g 按任务要求保持 `NOT TESTED`。修复结论为：

```text
REPAIR PASS（源码级；环境项仍 NOT TESTED）
```
