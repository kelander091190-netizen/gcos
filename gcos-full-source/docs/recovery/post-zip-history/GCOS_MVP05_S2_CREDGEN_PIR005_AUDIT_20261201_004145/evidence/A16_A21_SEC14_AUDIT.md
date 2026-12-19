# A-16 / A-21 / SEC-14 独立审计

任务：`GCOS-MVP05-S2-CREDGEN-PIR005-INDEPENDENT-AUDIT-001`

审计方式：独立快照源码静态审查 + 独立全量测试重跑 + 独立探针，不采信 REPAIR005 修复报告结论。

## 1. 独立测试证据

独立快照全量测试：`118/118 OK`，见 `../logs/INDEPENDENT_FULL_TEST_RUN.txt`。

与三项约束直接相关的通过用例：

- A-16：
  - `test_recovery_auth_repair.TestA16AuthLedger.*`（7 项）
  - `test_publish_receipt_repair.TestPublishReceiptRepair.test_20_resume_does_not_repeat_precheck`
  - `test_publish_receipt_repair.TestPublishReceiptRepair.test_21_resume_does_not_repeat_t08`
  - `test_publish_receipt_repair.TestPublishReceiptRepair.test_22_a16_attempt_state_fails_closed`
- A-21：
  - `test_fencing.TestRecoveryFlow.test_journal_is_read_exactly_once_during_resume`
  - `test_recovery_auth_repair.TestJournalAndEvidence.test_evidence_is_read_exactly_once_and_later_change_is_ignored`
- SEC-14：
  - `test_fencing.TestSec14.*`（4 项）
  - `test_fencing.TestStaticSecurity.test_no_secret_output_primitives`
  - `test_fencing.TestStaticSecurity.test_only_safe_output_fields`
  - `test_publish_receipt_repair.TestPublishReceiptRepair.test_23_sec14_no_secret_leak_on_receipt_failure`

没有跳过、没有降低断言、没有删除既有测试。

## 2. A-16：认证账本不重复

审计方在独立快照 `scripts/credgen/credgen.py` 中确认：

- `record_precheck_once()` 只在首次 precheck 路径调用；
- 恢复路径在已有 precheck 时调用 `assert_precheck_once()`，不重新执行 precheck；
- T-08 采用 `record_t08_attempt_once()` + `assert_exactly()` 状态机；
- `NO_PRECHECK` / `ATTEMPTED` 在已发布恢复路径被拒绝；
- 账本 digest 与 Journal 绑定，账本损坏或替换在恢复前 Fail-Closed。

独立核心硬崩溃探针的账本计数：

```text
crash      precheck=1 t08=0
resume1    precheck=1 t08=0
resume2    precheck=1 t08=0
```

结论：A-16 PASS，无重复 precheck、无重复 T-08。

## 3. A-21：Journal/Evidence 单次读取

审计方确认 `cmd_resume()` 的入口读取只有一次：

- `journal = read_journal(journal_path)`
- `evidence = read_recovery_evidence(args.recovery_path)`

入口读取后，`recover_publish_state()` 返回的对象被用于最终一致性复核；复核代码明确不再次调用 `read_journal()` 或 `read_recovery_evidence()`，只验证返回对象及磁盘 Target SHA。异常处理器中的 `read_journal()` 属于进入 `enter_recovery()` 前的 Fail-Closed 记录路径，不是正常恢复校验路径。

独立测试 `test_journal_is_read_exactly_once_during_resume` 与 `test_evidence_is_read_exactly_once_and_later_change_is_ignored` 在独立快照通过；后者证明入口读取后磁盘变更被忽略，无 TOCTOU 重读。

结论：A-21 PASS。

## 4. SEC-14：安全输出与秘密泄露

审计方对独立快照 `scripts/credgen/*.py` 执行静态扫描，未发现：

- `str(exc)`
- `repr(exc)`
- `repr(conn)`
- `traceback` / `traceback.`

异常出口统一归一化到安全 SQLSTATE / pgcode；`SafeArgumentParser` 不输出 usage；T-08 stderr 首行进入白名单映射。

独立探针中，核心硬崩溃、两次 resume 与 18 个负向探针的 stdout/stderr 均未出现合成凭证字面量；负向矩阵 `secret_leak=NO` 覆盖全部 18 项。

结论：SEC-14 PASS，无秘密泄露。

## 5. 冻结边界

独立重算冻结基线 `3/3 MATCH`，见 `SHA_SCOPE_SUMMARY.csv` 与 `FROZEN_BASELINE_CHECK_AUDIT.csv`：

- D-21～D-24 主决策包
- 决策 SHA-256 清单 / DL-01
- D-21 保护脚本

源码差异范围审计确认仅 2 个生产源码变化、8 个既有文件未变、2 个测试文件新增，见 `DIFF_SCOPE_SUMMARY.csv`。

结论：冻结边界 PASS。
