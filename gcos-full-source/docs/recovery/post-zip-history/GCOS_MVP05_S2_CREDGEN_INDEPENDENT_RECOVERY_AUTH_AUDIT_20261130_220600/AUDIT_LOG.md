# 独立审计执行日志

审计任务：`GCOS-MVP05-S2-CREDGEN-INDEPENDENT-RECOVERY-AUTH-AUDIT-001`

## 1. 审计目录

```text
GCOS_WORKSPACE_20261127/docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_INDEPENDENT_RECOVERY_AUTH_AUDIT_20261130_220600
```

## 2. 基线核验

```text
输入清单：GCOS_MVP05_S2_CREDGEN_RECOVERY_AUTH_SHA256.csv
初次重算（任务 #427）：REPAIR_SHA_ROWS 26 MISMATCH 0
独立重算脚本首版：因小写实际哈希与大写期望哈希直接比较，输出 26/26 MISMATCH（过程错误）
修正口径：实际值转大写后比较
最终结果：REPAIR_SHA_ROWS 26 MISMATCH 0
最终文件：GCOS_MVP05_S2_CREDGEN_INDEPENDENT_RECOVERY_AUTH_SHA256_V2.csv
```

冻结文件：

```text
D-21~D-24 主决策包：MATCH
DL-01：MATCH
D-21 保护脚本：MATCH
最终文件：FROZEN_BASELINE_CHECK_V2.txt
```

## 3. 源码审计

逐行读取并审计：

```text
scripts/credgen/state.py
scripts/credgen/credgen.py
scripts/credgen/t08_auth_gate.py
scripts/credgen/production_adapter.py
tests/credgen/fake_adapter.py
tests/credgen/test_fencing.py
tests/credgen/test_lock_semantics.py
tests/credgen/test_recovery_auth_repair.py
```

重点调用链：

```text
cmd_rotate → commit_generation → apply_commit_outcome → auth_precheck → publish_candidate → run_t08
cmd_resume → read_journal → read_recovery_evidence → L1/L2 → DB 状态判定 → 四向/五向一致性 → 必要提交 → 账本续做 → publish → T08
```

## 4. 独立测试执行

首次执行日志 `OFFLINE_TEST_RUN_INDEPENDENT_AUDIT.log` 使用错误相对路径，未用于结论。最终执行日志：

```text
OFFLINE_TEST_RUN_INDEPENDENT_AUDIT_V2.log
Python 3.13.14
test_fencing.py：Ran 26 tests / OK / exit 0
test_lock_semantics.py：Ran 19 tests / OK / exit 0
test_recovery_auth_repair.py：Ran 21 tests / OK / exit 0
合计：66/66 PASS
```

## 5. 动态探针执行

```text
脚本：DYNAMIC_PROBE_SCRIPT.py
首次输出：DYNAMIC_PROBE_OUTPUT.txt（A16 计数属性误用，中断；仅过程证据）
最终输出：DYNAMIC_PROBE_OUTPUT_V2.txt（5 个探针全部完成）
```

最终探针：

```text
A06_REPEAT_UNKNOWN：exit 6 P0001；journal=COMMITTING/S0.4
A06_COMMIT_SUCCESS_PUBLISH_CRASH：commit_calls=1；两次 resume 均 exit 6 P0001
A16_ATTEMPTED_NO_RETRY：账本不变；auth_probe_calls=0；exit 6 P0001
A16_EMPTY_LEDGER_PUBLISHED：账本仍空；auth_probe_calls=0；exit 6 P0001
SEC14_RESUME_BAD_OP：stdout 空；stderr P0001；exit 6
```

## 6. 交付物

```text
GCOS_MVP05_S2_CREDGEN_INDEPENDENT_RECOVERY_AUTH_AUDIT_REPORT.md
GCOS_MVP05_S2_CREDGEN_INDEPENDENT_RECOVERY_AUTH_FINDINGS.csv
A06_COMMIT_STATE_TRANSITION_MATRIX.md
A16_AUTH_LEDGER_LIFECYCLE_MATRIX.md
A21_TEST_COVERAGE_AUTHENTICITY_MATRIX.md
DYNAMIC_PROBE_EVIDENCE.md
DYNAMIC_PROBE_SCRIPT.py
DYNAMIC_PROBE_OUTPUT_V2.txt
OFFLINE_TEST_RUN_INDEPENDENT_AUDIT_V2.log
GCOS_MVP05_S2_CREDGEN_INDEPENDENT_RECOVERY_AUTH_SHA256_V2.csv
FROZEN_BASELINE_CHECK_V2.txt
AUDIT_SCOPE_AND_NOT_TESTED.md
AUDIT_LOG.md
```

## 7. 结论

```text
INDEPENDENT AUDIT PARTIAL
```

审计动作本身未执行备份。未修改任何业务源码、测试或冻结文件。发现的问题只报告，未自行修复。
