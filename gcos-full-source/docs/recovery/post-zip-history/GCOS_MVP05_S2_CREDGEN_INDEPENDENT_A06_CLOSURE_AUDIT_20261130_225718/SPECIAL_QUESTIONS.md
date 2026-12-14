# 特别审计问题逐项回答

## 1. COMMITTED 后 Journal 写入失败，是否存在数据库与本地状态无法收敛的窗口？

对“写盘调用抛出可捕获异常”的口径：**未发现无法收敛窗口**。`apply_commit_outcome()` 在 COMMITTED 分支立即写盘且不吞错；`cmd_rotate()` 外层进入 `enter_recovery()`，形成 S6/COMMITTING + 恢复证据。探针 P1 显示随后显式 `resume` 成功收敛为 S0.5/COMMITTED，`commit_calls` 保持 1，目标只发布一次。

对“进程在写入过程中被强杀或写入半完成”的口径：**保留风险**。`write_journal()` 使用 `Path.write_text()` 直接覆盖，不是临时文件 + `os.replace()` 的原子替换。探针 P5 中抛异常后外层恢复覆盖了半写内容，未观察到残留损坏；但这不能证明真实进程强杀下不会留下半写 Journal。真实文件系统原子性未测试。

## 2. DB 已提交、Journal 为 COMMITTING 时，是否能安全恢复而不重复 COMMIT？

**能，在现有离线口径下成立。** `cmd_resume()` committed_db 分支允许 COMMITTING，但在收敛前调用 `five_way_equal()`，校验 requested_op、tmp 名、tmp op、db_op、db_generation=expected、db_generation=generation+1、role_oid。收敛后不调用 `commit_generation()`。探针 P1/P4 中 commit_calls 始终为 1；独立测试中 `test_committed_db_with_stale_journal_resumes_without_recommit` 也断言提交次数不增加。

## 3. DB 已提交、Journal 为 UNKNOWN 时，为什么恢复后仍保留 UNKNOWN？后续状态机如何处理？

这是保守设计：Journal 的 UNKNOWN 表示“原操作提交结果未知”这一历史事实；当前 DB 的 `op/J+1` 只能由 `five_way_equal()` 证明当前身份一致，代码不把该历史语义改写为 COMMITTED，也不清除 `failed_phase`/恢复证据。探针 P6 显示恢复完成后：journal 仍为 S6/UNKNOWN/COMMIT_RESULT_UNKNOWN，证据 digest 匹配，目标 1 份，账本 3 行，commit_calls 不再增加。后续再次 resume 会在 `ledger.assert_precheck_once()` 处 Fail-Closed，不会重复认证或发布。

需要指出：该状态“可解释但非收敛为 COMMITTED”。如果运维语义要求最终 Journal 必须显示 COMMITTED，本实现不满足；但就防止错误后续操作而言是安全的。

## 4. UNKNOWN 是否可能被错误转换为 COMMITTED、COMMITTING 或 FAILED？

不存在自动转换路径。只有显式 `resume` 且 DB 仍为 base 状态时才会调用一次 `commit_generation()`：返回 UNKNOWN 则保持 UNKNOWN，返回 FAILED 则按失败证据进入 FAILED，返回 COMMITTED 才写 COMMITTED。DB 已提交分支不会把 UNKNOWN 改为 COMMITTED/COMMITTING/FAILED。探针 P2、P6 与源码调用链一致。

## 5. 是否存在任何自动重试或人工恢复校验绕过？

未发现自动重试循环：`commit_generation()` 仅出现在 `cmd_rotate()` 与 `cmd_resume()` 的明确路径；恢复需要显式 `--op`。五向/四向、证据、账本摘要和 L1/L2 门禁均保留。未发现绕过。

但存在一个人工恢复后的可用性窗口：探针 P4 在发布成功、证据重绑定前注入中断，目标已存在而证据仍为 `published=false`，第二次 resume 因证据与目标不一致被拒绝。该窗口不绕过校验，也不重复提交/发布，但使操作无法自动收敛。

## 6. A-16 与 A-21 是否完整保持？

- A-16：保持。账本按 op 绑定、Journal 记录账本路径/摘要/nonce；T-08 由独立子进程执行；本轮独立测试 21 项恢复认证测试及新增账本断言全部 PASS。P1/P6 均显示账本最终 3 行。
- A-21：测试本身在离线层面真实执行，独立复跑 75/75 PASS，断言覆盖 commit_calls、账本行、文件副作用、退出码与 stderr。但全部使用 Fake Adapter，不能 equivalence 到真实 PostgreSQL/psycopg2 或真实 T-08；此边界保持 NOT TESTED。

## SHA 依据补充

- 源码 `credgen.py` 与新增测试文件哈希均与本轮 V3 清单一致。
- 冻结三项与上一轮 26 项受控基线一致；唯一计划内变化为 `credgen.py`。
- 本轮 V3 清单中“最终修复报告”一项哈希与当前实体不一致。报告文件 mtime 晚于 V3 清单，且出现表格对齐填充与行尾双空格，符合同项目既往记录的外部 Markdown 改写特征。该变化不涉及源码、测试或冻结文件，但使本轮证据清单不能整体视为自洽。
