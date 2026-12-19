# transition-baseline 新增功能测试报告

任务编号：GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-D21-BASELINE-TRANSITION-EXTENSION-001

## 1. 测试范围与结果

| 项 | 判据 | 结果 |
|---|---|---|
| 旧基线拒绝测试 | 主档/清单 DL-01 不一致时 `preflight` 必须返回 STOP | PASS（test_04） |
| 未授权差异拒绝测试 A | 修改 §2.6 决策选项行必须拒绝 | PASS（test_02） |
| 未授权差异拒绝测试 B | 篡改 OF-2 授权行内容必须拒绝 | PASS（test_03） |
| OF-2/OF-3 指定差异接受测试 | 仅第 159、225 行变化且等于批准草案 | PASS（test_01） |
| 普通结构检查不削弱 | 严格模式必须拒绝内容变化，受控模式才允许 | PASS（test_05） |
| 候选清单范围测试 | 非 DL-01 行逐格不变，DL-01 仅 sha256/bytes 改变 | PASS（test_06） |
| 显式确认参数存在 | 无 `--confirm` 不发布 | PASS（test_07） |
| CLI 无确认演练 | 生成候选但主档 SHA 不变、退出码 2 | PASS |
| 全部单元测试 | `python tests/test_transition_baseline.py` | PASS |

测试日志：`<AUTHORITY_WORKSPACE>\D21_FILE_PROTECTION_AUDIT\tests\TRANSITION_TEST_RUN.log`

## 2. 测试命令

```text
python -m py_compile gcos_d21_integrity.py tests/test_transition_baseline.py
python tests/test_transition_baseline.py
python gcos_d21_integrity.py transition-baseline
python gcos_d21_integrity.py transition-baseline --confirm
```

## 3. 测试输出摘录

```text
test_01_approved_diff_accepted (__main__.TransitionBaselineTests.test_01_approved_diff_accepted) ... ok
test_02_unauthorized_outside_change_rejected (__main__.TransitionBaselineTests.test_02_unauthorized_outside_change_rejected) ... ok
test_03_unauthorized_allowed_line_change_rejected (__main__.TransitionBaselineTests.test_03_unauthorized_allowed_line_change_rejected) ... ok
test_04_old_baseline_preflight_rejection (__main__.TransitionBaselineTests.test_04_old_baseline_preflight_rejection) ... ok
test_05_transition_structure_check (__main__.TransitionBaselineTests.test_05_transition_structure_check) ... ok
test_06_candidate_manifest_scope (__main__.TransitionBaselineTests.test_06_candidate_manifest_scope) ... ok
test_07_explicit_confirm_flag_present (__main__.TransitionBaselineTests.test_07_explicit_confirm_flag_present) ... ok

----------------------------------------------------------------------
Ran 7 tests in 0.115s

OK
PREFLIGHT FAIL sha=5B4F281008B72045... DL-01=0000000000000000...

```

## 4. 演练中的已修复缺陷

首次无确认演练在打印候选验证明细时触发 `ValueError: not enough values to unpack`，原因是将二元明细按三元解包；当时主档仍为旧基线 `F6967638E7899C9C17547C5E77F997AC14862190F384C6D743DA704603D05D7D`，未发布。修复后重跑，候选验证 4/4 PASS、主档 SHA 不变。该缺陷仅影响报告打印，不影响门禁判据或写入路径。
