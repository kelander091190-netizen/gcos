# GCOS Credgen 离线测试报告

- 任务编号：`GCOS-MVP05-S2-CREDGEN-PYTHON-ENV-PREP-001`
- 测试解释器：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/.venvs/credgen-pg312/Scripts/python.exe`
- 测试工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`

## 1. 测试前静态数据库连接入口审查

| 审查对象 | 结论 |
|---|---|
| `tests/credgen/fake_adapter.py` | 文件头明确声明“只用于 credgen 单元测试：不连接数据库、不安装 psycopg2、不使用真实口令”；`connect()` 只返回内存态 `FakeConnection`。 |
| `tests/credgen/*.py` 当前测试模块 | 只导入 `fake_adapter` / 合成凭证；没有直接 `import psycopg2` 后执行连接。 |
| `scripts/credgen/production_adapter.py` | `Adapter.connect()` 在 `database != GCOS_LOCK_DB` 时先 `raise RuntimeError("fixed database mismatch")`，之后才 `import psycopg2`。测试中唯一对生产 Adapter 的调用使用 `database="other"`，因此在 import 前失败。 |
| `scripts/credgen/t08_auth_gate.py` | 允许通过 `--test-adapter` 加载白名单测试 adapter；测试路径为 `tests/credgen/fake_adapter.py`。 |
| `test_independent_process_hard_crash.py` / `hardcrash_worker.py` | 使用 Fake Adapter、合成凭证、临时目录与独立 OS 进程；文件头明确声明不连接 PostgreSQL、不执行 SQL、不真实认证。 |

结论：以下六个模块具备完全离线证据，允许运行：

```text
test_lock_semantics
test_fencing
test_commit_persistence_repair
test_recovery_auth_repair
test_publish_receipt_repair
test_independent_process_hard_crash
```

未运行 `baseline_before_critical_repair/` 下的历史基线测试，因为本任务只要求确认不会连接数据库的当前 Credgen 离线测试。

## 2. 运行时离线护栏

测试 runner：`artifacts/run_offline_tests.py`

runner 在导入任何测试模块前替换：

```python
socket.socket.connect = blocked_connect
```

任何网络连接企图都会触发：

```text
NETWORK_CONNECTION_ATTEMPT_BLOCKED
```

结果：

```text
socket_connect_guard=ENABLED
network_connection_attempts=0
psycopg2.connect_called=NO
```

## 3. 首次内联 runner 失败与处置

首次通过标准输入内联执行 runner 时，两个使用 `multiprocessing.spawn` 的测试失败：

```text
OSError: [Errno 22] Invalid argument: '<workspace>/<stdin>'
```

原因：Windows 下 `multiprocessing.spawn` 需要可导入的真实脚本路径，无法从 `<stdin>` 重放主模块。该失败不是数据库连接、不是 psycopg2 缺陷、不是 Credgen 源码失败。

处置：保留 `artifacts/logs/offline_tests_INITIAL_STDIN_FAIL.log`，改用真实 runner 文件 `artifacts/run_offline_tests.py` 重跑；未修改 Credgen 源码。

## 4. 最终测试结果

```text
Ran 118 tests in 27.717s
OK
tests_run=118 failures=0 errors=0 skipped=0
```

覆盖内容包括：

- advisory lock 语义、固定库/固定 Key、库级锁与完整 `pg_locks` 断言；
- D-21 Option A 源码门禁与 SEC-14 安全输出；
- COMMIT 持久化与不确定结果恢复；
- A-16 认证账本与跨恢复认证约束；
- PIR005 receipt / journal / evidence 发布恢复协议；
- 真正独立进程硬崩溃与 18 项负向探针。

## 5. 结论

```text
OFFLINE_TESTS: PASS
DATABASE_CONNECTION_PERFORMED: NO
SQL / MIGRATION EXECUTED: NO
REAL T-08 EXECUTED: NO
```

安装 psycopg2 成功未触发任何数据库连接，也未改变测试边界。
