# A-I 独立审计矩阵

审计对象：`GCOS-MVP05-S2-CREDGEN-COMMIT-PERSISTENCE-REPAIR-003`
审计性质：只读独立源码与行为审计；不采信修复报告 PASS 声明。

| 项 | 验证要求 | 判定 | 源码位置 / 调用链 | 独立证据 |
|---|---|---|---|---|
| A | COMMITTED 分支是否立即持久化 Journal | PASS | `credgen.py::apply_commit_outcome()` COMMITTED 分支：`write_journal()` 在返回前执行；`cmd_rotate()` 中位于 `auth_precheck()` 与 `publish_candidate()` 之前 | `test_committed_outcome_is_persisted_immediately`；动态探针 P1；独立测试日志 26+19+21+9 全 PASS |
| B | Journal 写入失败是否真正停止后续发布与状态推进 | PASS（注入写盘异常口径） | `apply_commit_outcome()` COMMITTED 分支未吞错；`cmd_rotate()` 外层 catch 进入 `enter_recovery()`；`publish_candidate()` 未被调用 | 探针 P1：exit 6、commit_calls=1、journal=S6/COMMITTING、evidence 存在、target_count=0 |
| C | DB 已提交、Journal 仍 COMMITTING 时是否经过全部既有相等性检查 | PASS | `cmd_resume()` committed_db 分支：允许 COMMITTING 后先调用 `five_way_equal()`；`state.py::five_way_equal()` 校验 requested_op、tmp 名、tmp op、db_op、db_generation=expected、db_generation=generation+1、role_oid | 探针 P1 resume 成功；P4 同路径进入发布；独立测试 `test_committed_db_with_stale_journal_resumes_without_recommit` |
| D | 恢复路径是否可能再次调用 `commit_generation()` | PASS | committed_db 分支不调用 `commit_generation()`；仅 uncommitted_db 分支在四向一致后调用一次 | P1 commit_calls 1→1；P6 DB 已提交+UNKNOWN 时 commit_calls 1→1 |
| E | 是否可能重复发布 | PASS | `published = target.exists()`；`if not published:` 才调用 `publish_candidate()`；成功恢复后账本三行，第二次 resume 在 `assert_precheck_once()` 处拒绝 | P1/P6 target_count 始终 1；P6 第二次 resume exit 6 且 commit_calls/target 不变 |
| F | UNKNOWN 重复时是否保留状态、失败阶段和恢复证据 | PASS | `apply_commit_outcome()` UNKNOWN 分支保留 `commit_status=UNKNOWN`、`failed_phase=COMMIT_RESULT_UNKNOWN`、`phase=S6`；`rebind_recovery_evidence()` 保留 recovery_id 并重算 digest | 探针 P2：三次退出均 6，journal=S6/UNKNOWN/COMMIT_RESULT_UNKNOWN，evidence.failed_phase 一致且 digest 匹配 |
| G | DB 已提交、Journal UNKNOWN 时恢复后状态是否一致、可解释且无错误后续操作 | PASS | committed_db 分支允许 UNKNOWN 但不收敛；`five_way_equal()` 证明当前 DB/local 身份；后续仅按账本状态完成 precheck/T08/发布 | 探针 P6：resume exit 0、commit_calls 1→1、journal 仍 UNKNOWN、evidence digest 匹配、target 1、账本 3 行；第二次 resume 拒绝 |
| H | 恢复证据缺失、损坏或不匹配是否 Fail-Closed | PASS | `cmd_resume()`：S6 无证据拒绝；UNKNOWN/FAILED 无证据拒绝；`validate_recovery_evidence()` 校验 op/digest/recovery_id/published/target；`RecoveryEvidence.from_dict()` 自校验 content_sha256 | 探针 P3：exit 6、commit_calls=0、无发布；独立测试覆盖损坏、摘要不一致、op 不一致、单次读取 |
| I | 是否存在异常处理、文件写入失败或进程崩溃导致的状态丢失窗口 | PARTIAL | `write_journal()` 使用非原子 `write_text()`；`cmd_resume()` 发布后先 `published=True`，随后才 `rebind_recovery_evidence()` | 探针 P4：发布成功但证据重绑定中断后，target=1、journal=S0.5/COMMITTED、evidence.published=false、第二次 resume exit 6；保持 Fail-Closed，但无法自动收敛。探针 P5 的异常注入被外层恢复覆盖，未观察到残留损坏 Journal |

## 汇总

- A～H：未发现会导致重复提交、重复发布、自动重试或 UNKNOWN 语义丢失的缺陷。
- I：发现一个发布后证据重绑定前的崩溃/写入失败窗口。该窗口不产生不安全操作，但会使本地证据与目标状态不一致并使后续人工 resume 被拒绝，因此 A-06 的“崩溃后安全收敛”尚未完全闭合。
