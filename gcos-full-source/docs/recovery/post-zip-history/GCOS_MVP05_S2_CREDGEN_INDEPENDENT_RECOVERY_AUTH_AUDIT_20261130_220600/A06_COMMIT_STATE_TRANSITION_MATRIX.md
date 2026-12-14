# A-06 COMMIT 状态迁移复审矩阵

审计任务：`GCOS-MVP05-S2-CREDGEN-INDEPENDENT-RECOVERY-AUTH-AUDIT-001`

口径：`DB` 表示数据库实际状态；`Journal` 表示磁盘 Journal；`mem` 表示仅存在于内存、未落盘的状态。

| # | 场景 | Journal 初始 | DB 实际 | 预期 | 实际观察 | 判定 | 证据 |
|---:|---|---|---|---|---|---|---|
| 1 | 提交前失败恢复 | NOT_STARTED / S3 | base_op / J | 四向一致后提交 J+1 | 提交 1 次并发布完成 | PASS | `test_not_started_with_base_state_resumes` |
| 2 | NOT_STARTED 状态错配 | NOT_STARTED / S3 | base_op / J+2 | 拒绝，不提交 | exit 6 P0001；commit_calls=[] | PASS | `test_not_started_with_mismatched_state_rejected` |
| 3 | UNKNOWN 且 DB 已提交 | UNKNOWN / S6 + evidence | op / J+1 | 不重复提交 | commit_calls=[]，正常完成 | PASS | `test_unknown_with_committed_db_does_not_recommit` |
| 4 | UNKNOWN 且 DB 未提交 | UNKNOWN / S6 + evidence | base_op / J | 四向一致后提交 | 提交 1 次并发布完成 | PASS | `test_unknown_with_uncommitted_db_resumes` |
| 5 | UNKNOWN 且状态不可判定 | UNKNOWN / S6 + evidence | 第三方 op / J+1 | Fail Closed | exit 6 P0001；commit_calls=[] | PASS | `test_unknown_with_indeterminate_state_fails_closed` |
| 6 | COMMITTED 但 DB 未提交 | COMMITTED / S3 | base_op / J | 拒绝 | exit 6 P0001；commit_calls=[] | PASS | `test_committed_journal_with_uncommitted_db_is_rejected` |
| 7 | COMMIT 后断连（无既有证据） | COMMITTING → UNKNOWN / S6 | op / J+1 | 保留 UNKNOWN，恢复不重提 | rotate exit 6 08006；resume commit_calls 仅原 1 次 | PASS | `test_commit_disconnect_after_success_is_recoverable_without_recommit` |
| 8 | 外层异常不覆盖 UNKNOWN | COMMITTING → UNKNOWN / S6 | 任意 | UNKNOWN 不被外层改为 FAILED | journal=UNKNOWN / COMMIT_RESULT_UNKNOWN / S6 | PASS | `test_outer_exception_does_not_overwrite_unknown_commit_status` |
| 9 | 已有证据时二次 COMMIT 返回 UNKNOWN | COMMITTING / S0.4 + evidence | base_op / J | 持久化 UNKNOWN 或可恢复状态 | journal 回落 COMMITTING/S0.4；failed_phase 清空；exit 6 P0001 | PARTIAL | `DYNAMIC_PROBE_OUTPUT_V2.txt` / `A06_REPEAT_UNKNOWN` |
| 10 | COMMIT 成功后、Journal 落盘前崩溃 | 磁盘 COMMITTING / S0.4；mem COMMITTED / S0.5 | op / J+1 | 可恢复且不重提 | 首次 exit 6 P0001；journal=COMMITTING；target=false；tmp=true；第二次 resume exit 6 P0001 | FAIL | `DYNAMIC_PROBE_OUTPUT_V2.txt` / `A06_COMMIT_SUCCESS_PUBLISH_CRASH` |

## 关键源码依据

```text
credgen.py:428-429  COMMITTED 分支仅 replace(...)，无 write_journal()
credgen.py:448-451  update_ledger_binding() 才写 Journal
credgen.py:510/519/521  update_ledger_binding() 位于 precheck/T08 阶段
credgen.py:606-615  resume 对 committed_db 仅允许 COMMITTED/FAILED/UNKNOWN
```

## 结论

A-06 的显式状态分支基本实现，但“COMMIT 成功 → Journal 持久化”之间缺少原子落盘或可恢复的补偿路径。第 10 行为本轮新发现的关键未关闭项；第 9 行说明 UNKNOWN 语义在已有证据场景下会丢失。两行均保持 fail-closed，未观察到重复提交或发布。
