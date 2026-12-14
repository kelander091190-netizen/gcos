# 第三轮 COMMIT 持久化修复测试报告

任务：`GCOS-MVP05-S2-CREDGEN-COMMIT-PERSISTENCE-REPAIR-003`
执行性质：创始人授权定向源码修复后的离线验证。

## 1. 最终测试结果

最终证据文件：`OFFLINE_TEST_RUN_COMMIT_PERSISTENCE_REPAIR_V2.log`

| 测试文件 | 结果 | 退出码 |
|---|---:|---:|
| `tests/credgen/test_fencing.py` | 26/26 PASS | 0 |
| `tests/credgen/test_lock_semantics.py` | 19/19 PASS | 0 |
| `tests/credgen/test_recovery_auth_repair.py` | 21/21 PASS | 0 |
| `tests/credgen/test_commit_persistence_repair.py` | 9/9 PASS | 0 |
| 合计 | 75/75 PASS | 0 |

测试使用 Python 3.13.12、Fake Adapter、合成凭证与临时目录。未连接 PostgreSQL，未安装依赖，未执行 SQL/Migration，未启动 Docker，未执行真实 T-08 或真实凭证操作。

## 2. 新增故障注入覆盖

新增文件：`tests/credgen/test_commit_persistence_repair.py`

1. `test_committed_outcome_is_persisted_immediately`：COMMIT 成功后立即写入 `S0.5/COMMITTED` Journal，且早于后续账本绑定。
2. `test_committed_journal_write_failure_fails_closed`：Journal 写盘失败时 exit 6、进入 S6、证据存在、无目标发布。
3. `test_committed_db_with_stale_journal_resumes_without_recommit`：DB 已提交、Journal 陈旧的崩溃窗口后 resume；提交次数不增加，Journal 收敛，目标仅一份。
4. `test_resume_after_successful_recovery_fails_closed_without_side_effects`：成功恢复后再次 resume 被拒绝且无副作用。
5. `test_uncommitted_db_with_committed_journal_is_rejected`：DB 未提交但 Journal 已提交时拒绝。
6. `test_repeated_unknown_preserves_state_and_evidence`：重复 UNKNOWN 后仍为 UNKNOWN/S6，失败阶段与证据摘要保持。
7. `test_unknown_with_committed_db_does_not_retry_commit`：DB 已提交 + UNKNOWN 恢复不增加提交次数，UNKNOWN 语义保留。
8. `test_insufficient_evidence_fails_closed`：UNKNOWN 无恢复证据时拒绝。
9. `test_stale_journal_resume_does_not_repeat_publish_or_auth`：陈旧 Journal 恢复后不重复发布或重复认证。

## 3. 过程证据与修正记录

- `REGRESSION_01_TEST_FENCING.log`：源码修复后原有 26 项回归 PASS。
- `REGRESSION_02_TEST_LOCK.log`：原有 19 项锁语义回归 PASS。
- `REGRESSION_03_TEST_RECOVERY_AUTH.log`：原有 21 项恢复认证回归 PASS。
- `NEW_TESTS_01_INITIAL.log`：新增测试首轮 9 项中 4 PASS / 5 FAIL。
  - 其中 1 项暴露真实源码缺口：`UNKNOWN/FAILED` 无恢复证据时仍可能继续。已在 `cmd_resume()` 增加无条件 `P0001` 门禁。
  - 4 项为测试场景口径问题：把 rotate 当作重复 UNKNOWN、把 UNKNOWN 错误期望收敛为 COMMITTED、Fake Adapter 初始代次设置错误、以及 T-08 子进程探针不在父 Adapter 计数内。
- `NEW_TESTS_02_ADAPTED.log`：适配后 7 PASS / 2 FAIL；剩余两项为上述代次与幂等期望问题。
- `NEW_TESTS_03_FINAL.log`：最终 9/9 PASS。
- `OFFLINE_TEST_RUN_COMMIT_PERSISTENCE_REPAIR.log`：首版完整日志因句柄占用为 0 字节，保留作过程证据，不用于结论。
- `OFFLINE_TEST_RUN_COMMIT_PERSISTENCE_REPAIR_V2.log`：最终完整测试日志，75/75 PASS。

## 4. 未测试事项

以下保持 NOT TESTED，本轮 PASS 不作生产推断：

- 真实 PostgreSQL/psycopg2 下 COMMIT 不确定结果；
- 连接池或代理下 advisory lock 会话语义（`4d/U-23`）；
- 真实 T-08 独立进程认证；
- R-43/R-44、真实凭证生成、发布、同步与生产崩溃恢复。
