# GCOS credgen 恢复与认证定向修复测试报告

任务编号：`GCOS-MVP05-S2-CREDGEN-RECOVERY-AUTH-REPAIR-002`  
性质：`FOUNDER-AUTHORIZED TARGETED SOURCE REPAIR`  
范围：源码级修复与离线测试；不代表真实 PostgreSQL 环境验证通过。

## 1. 执行命令

```text
python GCOS_WORKSPACE_20261127/tests/credgen/test_fencing.py -v
python GCOS_WORKSPACE_20261127/tests/credgen/test_lock_semantics.py -v
python GCOS_WORKSPACE_20261127/tests/credgen/test_recovery_auth_repair.py -v
```

完整输出见：

```text
OFFLINE_TEST_RUN_RECOVERY_AUTH_REPAIR.log
```

## 2. 汇总

| 测试文件 | 数量 | 结果 |
|---|---:|---|
| `test_fencing.py` | 26 | 26/26 PASS |
| `test_lock_semantics.py` | 19 | 19/19 PASS |
| `test_recovery_auth_repair.py` | 21 | 21/21 PASS |
| 合计 | 66 | 66/66 PASS |

原 45 项测试全部保留并通过；新增 21 项全部通过。

## 3. A-06 行为覆盖

新增测试直接驱动 `credgen.cmd_resume` / `credgen.main`：

- `test_not_started_with_base_state_resumes`：NOT_STARTED + base_op/J 合法恢复。
- `test_not_started_with_mismatched_state_rejected`：NOT_STARTED + 不匹配 DB 状态拒绝，commit 调用数为 0。
- `test_unknown_with_committed_db_does_not_recommit`：UNKNOWN + DB 已提交，不重复提交。
- `test_unknown_with_uncommitted_db_resumes`：UNKNOWN + DB 未提交，满足条件时恢复。
- `test_unknown_with_indeterminate_state_fails_closed`：状态无法确定，S6/Fail Closed。
- `test_commit_disconnect_after_success_is_recoverable_without_recommit`：COMMIT 后断连按 UNKNOWN 恢复，不重复提交。
- `test_outer_exception_does_not_overwrite_unknown_commit_status`：外层异常不覆盖真实 commit_status。
- `test_committed_journal_with_uncommitted_db_is_rejected`：Journal 与 DB 状态矛盾时拒绝。

## 4. A-16 行为覆盖

- `test_rotate_t08_failure_then_resume_has_no_second_precheck_or_t08`：同一 op 不产生第二次 precheck/T-08。
- `test_replaced_ledger_is_detected`：账本替换被摘要校验发现。
- `test_missing_ledger_is_rejected`：账本缺失拒绝。
- `test_changed_op_identity_is_rejected`：改变 op 身份拒绝。
- `test_corrupted_ledger_is_detected`：账本损坏拒绝。
- `test_duplicate_precheck_record_is_detected`：重复 precheck 记录拒绝。
- `test_concurrent_precheck_is_blocked`：命名互斥体下并发 precheck 被拒绝，账本保持空。

账本格式为：

```text
precheck <op> <nonce>
t08_attempt <op> <nonce>
t08_success <op> <nonce>
```

顺序由 `AuthLedger.assert_exactly()` 强制。

## 5. Journal / RecoveryEvidence 覆盖

- `test_journal_write_failure_during_recovery_is_not_swallowed`：RecoveryEvidence 已写入但 Journal 写失败时，安全失败且无发布副作用。
- `test_evidence_write_failure_leaves_journal_unchanged`：证据写入失败时 Journal 不进入 S6。
- `test_evidence_is_read_exactly_once_and_later_change_is_ignored`：resume 中 RecoveryEvidence 只读一次；第一次读取后改文件不产生第二次读取。
- `test_evidence_content_damage_is_rejected`：内容损坏 Fail Closed。
- `test_evidence_journal_mismatch_is_rejected`：与 Journal 摘要不一致 Fail Closed。
- `test_evidence_operation_mismatch_is_rejected`：op 不一致 Fail Closed。

## 6. 过程证据

原始失败与修复过程日志保存在：

```text
process_evidence/FAILURE_LOG_01_INITIAL_ADAPTATION.log
process_evidence/FAILURE_LOG_02_LEDGER_AND_T08.log
process_evidence/FAILURE_LOG_03_RESUME_HELPERS.log
process_evidence/FAILURE_LOG_04_DISCONNECT_RESUME.log
process_evidence/FIX_PROGRESS_LOG_01_NEW_TESTS_PASS.log
```

这些失败日志为真实执行记录，未被覆盖或重写。

## 7. 未测试项

以下仍为 `NOT TESTED`，本轮测试不提供任何 PASS 推断：

- 4d / U-23：连接池或代理下的会话级 advisory lock 语义。
- 7g：真实 `repr(conn)` 输出。
- R-43 / R-44 真实环境前置条件。
- psycopg2 安装、真实 PostgreSQL 连接、真实 SQL / Migration。
- 真实 T-08、真实凭证生成、发布、同步或恢复。
