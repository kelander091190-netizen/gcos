# A-06 COMMIT 持久化与崩溃恢复状态机证明

任务：`GCOS-MVP05-S2-CREDGEN-COMMIT-PERSISTENCE-REPAIR-003`
范围：源码级离线证明；未连接 PostgreSQL，未执行 SQL/Migration，未执行真实 T-08 或真实凭证操作。

## 1. 修复点

| 编号 | 代码锚点 | 修复内容 |
|---|---|---|
| A-06-1 | `credgen.py::apply_commit_outcome()` COMMITTED 分支 | COMMIT 成功返回后，立即把 Journal 写为 `phase=S0.5, commit_status=COMMITTED, failed_phase=""`；写盘失败由外层恢复路径 fail-closed。 |
| A-06-2 | `credgen.py::cmd_resume()` committed_db 分支 | DB 已达 `op/J+1` 且磁盘 Journal 仍为 `COMMITTING` 时，先执行五向一致性校验，再收敛为 `S0.5/COMMITTED`，并重新绑定 RecoveryEvidence；不调用第二次 COMMIT。 |
| A-06-3 | `credgen.py::apply_commit_outcome()` UNKNOWN/FAILED 分支 + `cmd_resume()` uncommitted_db 分支 | 已有恢复证据的 `UNKNOWN/FAILED` 在显式 resume 重试时保留原状态、失败阶段与恢复证据；重复 UNKNOWN 不回落 `COMMITTING`。 |
| A-06-4 | `tests/credgen/test_commit_persistence_repair.py` | 新增 9 项行为级故障注入测试，覆盖落盘、写盘失败、崩溃后恢复、重复 UNKNOWN、证据不足与不重复发布。 |

## 2. 关键状态迁移

| 场景 | 修复前 | 修复后 | 安全结果 |
|---|---|---|---|
| COMMIT 返回 COMMITTED | 只改内存 Journal；首次落盘推迟到 precheck 后 | 立即 `write_journal(S0.5/COMMITTED)` | 消除“DB 已提交、Journal 仍 COMMITTING”的无证据窗口 |
| COMMITTED 后 Journal 写盘失败 | 外层以陈旧 `COMMITTING` 进入恢复，resume 拒绝 | 外层进入 S6 并写 RecoveryEvidence；resume 允许从 `COMMITTING` 安全收敛 | 不重复提交；不发布；不绕过五向校验 |
| DB 已提交 + Journal `COMMITTING` | resume 拒绝 `P0001` | 五向一致后收敛为 `S0.5/COMMITTED`，证据重新绑定 | 不增加 `commit_calls`；不重复发布 |
| DB 已提交 + Journal `UNKNOWN` | 可恢复但不收敛，且证据绑定需一致 | 保留 UNKNOWN 语义与证据；跳过 COMMIT；完成允许的后续认证 | 不重试 COMMIT；UNKNOWN 不被降级 |
| DB 未提交 + Journal `UNKNOWN` 且有证据 | resume 先回落 `COMMITTING`，重复 UNKNOWN 可丢失语义 | 保留 UNKNOWN/S6/失败阶段；每次显式 resume 最多一次 COMMIT | 重复 UNKNOWN 后状态仍为 UNKNOWN/S6，证据摘要匹配 |
| `UNKNOWN/FAILED` 但无恢复证据 | 仅按 phase 判断，可能继续 | 无条件 `P0001` | Fail Closed |
| 成功恢复后再次 resume | 原协议拒绝 | 仍拒绝且不产生副作用 | 不重复发布、不重复认证、不增加提交 |

## 3. 不变量

1. **五向一致性**：已提交路径必须通过 `five_way_equal(op, journal, tmp, db_op, db_generation, db_role_oid)`。
2. **四向一致性**：未提交路径必须通过 `four_way_equal(op, journal, tmp, db_op, db_generation, db_role_oid)`。
3. **提交次数约束**：DB 已提交路径不调用 `commit_generation()`；未提交路径每次显式 resume 最多调用一次。
4. **发布次数约束**：目标文件存在时不再次 `os.replace`；测试中目标文件数恒为 1。
5. **认证次数约束**：账本仍为 `precheck` 一次、`t08_attempt` 一次、`t08_success` 一次；A-16 未回退。
6. **输出安全**：失败输出仍只含白名单 SQLSTATE；本轮新增测试断言 stderr 为 `P0001` 或 `08006`。
7. **冻结边界**：D-21～D-24、DL-01、D-21 保护脚本及历史审计证据未修改。

## 4. 行为证据

| 测试 | 证明内容 |
|---|---|
| `test_committed_outcome_is_persisted_immediately` | write_journal 快照中存在 `S0.5/COMMITTED/""`，且早于后续账本绑定写入。 |
| `test_committed_journal_write_failure_fails_closed` | 写盘失败后 exit 6、Journal 为 S6/COMMITTING、证据存在、目标无 `*.cred`。 |
| `test_committed_db_with_stale_journal_resumes_without_recommit` | 第二次运行 resume 成功；`commit_calls` 保持 1；Journal 收敛为 S0.5/COMMITTED；目标恰好 1 份；账本 3 行。 |
| `test_resume_after_successful_recovery_fails_closed_without_side_effects` | 成功恢复后再次 resume 为 exit 6；提交、发布、账本均无变化。 |
| `test_uncommitted_db_with_committed_journal_is_rejected` | DB 未提交但 Journal 为 COMMITTED 时拒绝，且不调用 COMMIT。 |
| `test_repeated_unknown_preserves_state_and_evidence` | 首次 rotate 失败后连续两次 resume，Journal 仍 UNKNOWN/S6/COMMIT_RESULT_UNKNOWN，证据摘要匹配。 |
| `test_unknown_with_committed_db_does_not_retry_commit` | DB 已提交 + UNKNOWN 时恢复成功但 `commit_calls` 不变，UNKNOWN 语义保留。 |
| `test_insufficient_evidence_fails_closed` | UNKNOWN 无证据时 exit 6，无提交、无发布。 |
| `test_stale_journal_resume_does_not_repeat_publish_or_auth` | 陈旧 Journal 恢复后目标 1 份、账本 3 行、父进程认证探针 1 次（T-08 子进程不计入父 Adapter）。 |

## 5. 边界

本证明只覆盖源码与 Fake Adapter 行为。以下仍为 NOT TESTED，不因本轮 PASS 而关闭：

- 真实 PostgreSQL/psycopg2 下的 COMMIT 不确定结果；
- 连接池或代理下的 advisory lock 会话语义（`4d/U-23`）；
- 真实 T-08 独立进程认证；
- R-43/R-44、真实凭证生成、发布、同步与生产崩溃恢复。
