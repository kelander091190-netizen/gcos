# 原有 75 项回归测试报告

结果：75/75 PASS。完整日志：`REGRESSION_75_TEST_RUN_PIR004.log`。

| 测试文件 | 项数 | 结果 |
|---|---:|---|
| `tests/credgen/test_fencing.py` | 26 | PASS |
| `tests/credgen/test_lock_semantics.py` | 19 | PASS |
| `tests/credgen/test_recovery_auth_repair.py` | 21 | PASS |
| `tests/credgen/test_commit_persistence_repair.py` | 9 | PASS |

协议升级导致的必要测试口径调整（未删除、未跳过、未放宽断言）：

1. `test_full_rotate_writes_db_target_generation_and_ledger`：终点 phase 从 `S0.5` 改为 `S0.7`，并新增 `publish_state=PUBLISHED`、RecoveryEvidence 存在、receipt 文件存在三项断言。
2. `test_committed_db_with_stale_journal_resumes_without_recommit`：恢复终点 phase 从 `S0.5` 改为 `S0.7`，并新增 `publish_state=PUBLISHED`。
3. `prepare_resume(... published=True)` 夹具：补齐合法 intent/receipt/Evidence 绑定；原测试断言完全保留。
4. 其他 72 项测试文件与断言未改动。

全量合计：75 + 24 = 99/99 PASS。
