# GCOS PIR004 独立审计缺陷定向修复报告（REPAIR005）

任务：`GCOS-MVP05-S2-CREDGEN-PUBLISH-EVIDENCE-RECOVERY-REPAIR-005`

性质：`FOUNDER-AUTHORIZED TARGETED SOURCE REPAIR`

唯一目标：关闭 PIR004 独立审计发现的 A-P4-01 / A-P4-02，使真实独立进程硬崩溃留下的 Journal=PUBLISHED、RecoveryEvidence=PUBLISH_INTENT 状态能够安全恢复。

最终结论：

```text
REPAIR PASS — READY FOR INDEPENDENT AUDIT
```

本结论仅指离线源码级修复、独立进程硬崩溃测试与行为级测试通过，不代表真实 PostgreSQL、真实 Windows/NTFS 断电或生产环境验证通过。

## 1. 执行前门禁

- 工作区非 Git 仓库（`fatal: not a git repository`），沿用既有 SHA 基线身份核验。
- PIR004 独立审计报告 26/26 MATCH，结论 `W6 HARD-CRASH WINDOW NOT CLOSED` 存在。
- 源码/测试身份基线 10/10 MATCH；PIR004 最终清单 34/34 MATCH。
- 冻结基线 D-21～D-24 主决策包、DL-01、D-21 保护脚本 3/3 MATCH。
- 修改前文件清单与 SHA 已保存到 `baseline_before_repair005/` 与 `BASELINE_BEFORE_REPAIR005.csv`。
- 门禁判定：`GATE=PASS`。

## 2. 修改范围

修改 2 个生产源码文件，新增 2 个测试文件：

```text
scripts/credgen/state.py                              (修改)
scripts/credgen/credgen.py                            (修改)
tests/credgen/hardcrash_worker.py                     (新增，独立进程 worker)
tests/credgen/test_independent_process_hard_crash.py  (新增，19 项独立进程测试)
```

未修改 D21–D24、DL-01、D21 保护脚本、t08_auth_gate.py、production_adapter.py、fake_adapter.py、原 75 项与 PIR004 24 项测试、PIR004 独立审计报告或任何历史证据。未连接 PostgreSQL、未执行 SQL/Migration/Docker、未真实认证、未生成或发布真实凭证、未变更依赖。

## 3. A-P4-01 修复：恢复入口校验顺序

### 3.1 根因

PIR004 的 `validate_recovery_evidence()` 要求：

- `evidence.journal_sha256 == journal_binding_digest(journal)`，但硬崩溃现场的 Evidence 绑定的是 intent 前驱 journal（S0.6），Journal 已推进到 S0.7，digest 必然不同；
- `evidence.publish_state == journal.publish_state`，但现场是 `PUBLISH_INTENT != PUBLISHED`。

因此 `recover_publish_state()` 中已有的"evidence 落后则重绑"分支在进入前就被拒绝。

### 3.2 修复要点

在 `credgen.py`：

1. `validate_recovery_evidence()` 新增合法落后态严格判定分支。仅当同时满足以下条件时放行进入重建：
   - `journal.phase == "S0.7"` 且 `journal.publish_state == "PUBLISHED"`；
   - `evidence.publish_state == "PUBLISH_INTENT"` 且 `evidence.published is False`；
   - `receipt_exists and published`（Receipt、Target 均存在）；
   - 调用方传入的 `receipt_match is True`、`target_match is True`（实际读取并验证通过，不是布尔占位）；
   - op、recovery_id、target_sha256、publish_nonce、publish_intent_sha256、target 路径全部一致；
   - `evidence.journal_sha256 == journal_binding_digest(rebuild_intent_journal(journal))`——用确定性重建的 intent 前驱验证绑定，**不放宽为跳过校验**。
2. 任一条件不满足，落到原有严格校验并 Fail-Closed。
3. `cmd_resume()` 入口在调用校验前，实际读取 Receipt 并执行 `validate_publish_receipt_binding()`、实际读取 Target 并比对 SHA-256，得到 `receipt_match`/`target_match`。
4. `recover_publish_state()` 完成既有 receipt 绑定验证、target 摘要验证后幂等重绑 Evidence。
5. 重绑完成后做最终一致性复核，但保持 A-21（Journal/Evidence 只读一次），验证对象是已原子持久化的返回对象，不再次调用读取函数。

### 3.3 未削弱的约束

- 未删除任何一致性检查，只新增一个严格限定的合法落后态分支。
- DB 五向一致性、锁校验、恢复认证、A-16 账本约束全部保留。
- 不重复 COMMIT、不重复 `os.replace()` 发布、不重复 precheck、不重复 T-08。
- 历史 P4 无 intent/receipt 状态仍 Fail-Closed。

## 4. A-P4-02 修复：待重建状态表达

在 `state.py`：

1. `RecoveryEvidence.from_dict()` 允许 `publish_state == "PUBLISHED"` 且 `published == False`，但要求 `publish_intent_sha256` 与 `publish_receipt_sha256` 均存在且格式合法，即必须是"带完整 PIR 绑定证据的待重建态"。缺任一字段仍 Fail-Closed。
2. 内容自校验（`content_sha256`）、op/recovery_id/nonce/摘要格式与身份绑定校验全部保留，未放宽。
3. 新增 `rebuild_intent_journal(journal)`：只允许 `S0.7/PUBLISHED` 且 intent/receipt 摘要完整的 Journal，确定性重建 `S0.6/PUBLISH_INTENT` 前驱，用于验证落后 Evidence 的绑定，而不是放宽校验。
4. 明确合法状态转换见 `STATE_TRANSITION_MATRIX.md`；历史 P4 不兼容状态仍 Fail-Closed；不自动推断缺失的 intent、Receipt 或目标摘要。

## 5. 验证

- 独立进程硬崩溃测试：19/19 PASS（见 `INDEPENDENT_HARDCRASH_TEST_REPORT.md`）。
  - worker 用 `os._exit(77)` 在 `write_journal(S0.7)` 之后、重绑之前真实终止，不执行业务 except/finally/enter_recovery/清理。
  - 恢复在**同一目录、同一文件路径**原地执行，不使用复制目录制造现场。
  - 覆盖正向恢复、二次 resume 幂等、receipt 缺失/自校验失败/绑定不匹配、target 缺失/摘要不匹配、nonce/op/recovery_id 不匹配、evidence 自校验失败、journal 损坏、非法 publish_state、缺少 intent、历史 P4、连续多次 resume、Evidence 持久化失败、持久化后二次崩溃。
- 全量回归：118/118 PASS（原 75 + PIR004 24 + 本轮新增 19）。
- PIR004 原始审计探针复测：W6 现场从 `exit=6 FAILED_CLOSED` 变为 `exit=0 CONVERGED`，`commit_calls=0`。
- A-16 / A-21 / SEC-14：原测试未删除、未跳过、未降低断言，全部通过。

## 6. 明确的 NOT TESTED

- 真实 PostgreSQL / psycopg2、真实 COMMIT 不确定结果、真实 T-08、真实凭证生成或发布。
- Windows/NTFS 物理断电、进程强杀的磁盘持久化语义、目录元数据持久化、跨文件物理持久化顺序。

## 7. 后续流程

本轮完成后冻结源码与测试，保留 PIR004 原始报告及全部历史证据，等待独立只读审计。独立审计通过前不得进入真实 PostgreSQL 验证、真实 T-08、真实凭证发布或生产操作。
