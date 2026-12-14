# GCOS MVP-05 S2 credgen A-06 独立关闭审计

任务编号：`GCOS-MVP05-S2-CREDGEN-INDEPENDENT-A06-CLOSURE-AUDIT-001`
审计对象：`GCOS-MVP05-S2-CREDGEN-COMMIT-PERSISTENCE-REPAIR-003`
审计性质：`FOUNDER-AUTHORIZED REPAIR FOLLOW-UP — READ-ONLY INDEPENDENT AUDIT`
审计时间：2026-11-30T22:57:18+08:00 起

## 1. 唯一结论

```text
INDEPENDENT AUDIT PARTIAL — A-06 NOT FULLY CLOSED
```

理由：原第三轮修复针对的三个 A-06 缺陷（COMMITTED 未立即落盘、DB 已提交而 Journal 仍为 COMMITTING 时 resume 拒绝、重复 UNKNOWN 丢失语义）在源码、调用链、独立测试与动态探针中均得到关闭验证；未发现重复 COMMIT、重复发布、自动重试或安全校验绕过。

但独立动态探针 P4 证实：在“发布成功、RecoveryEvidence 重绑定前”发生中断时，目标凭证已存在、Evidence 仍记录 `published=false`，第二次 `resume` 被 Fail-Closed 拒绝，DB/Journal/Evidence 无法自动收敛。该窗口保持安全（不重复提交/发布），但属于 A-06 崩溃恢复链路的可用性缺口。此外，本轮 V3 SHA 清单中最终修复报告一行与当前实体不一致，报告文件出现 Markdown 格式化特征，证据清单整体不自洽。因此不能判定 PASS；也未发现可判 FAIL 的回归或安全旁路。

## 2. 审计边界与方法

- 只读审计；未修改任何源码、测试、配置、D21–D24、DL-01 或历史证据。
- 未连接 PostgreSQL，未执行 SQL/Migration/Docker，未安装依赖，未执行真实 T-08，未生成或同步真实凭证。
- 不采信修复报告 PASS 声明；直接读取 `credgen.py`、新增测试、调用链和状态机。
- 独立运行四套离线测试，并构造五个内存补丁/临时目录动态探针，另补做 UNKNOWN + DB 已提交组合探针。
- 所有探针只使用 Fake Adapter、合成凭证与系统临时目录。

## 3. 测试独立复跑

最终日志：`INDEPENDENT_OFFLINE_TEST_RUN.txt`

| 测试文件 | 独立结果 | 退出码 |
|---|---:|---:|
| `test_fencing.py` | 26/26 PASS | 0 |
| `test_lock_semantics.py` | 19/19 PASS | 0 |
| `test_recovery_auth_repair.py` | 21/21 PASS | 0 |
| `test_commit_persistence_repair.py` | 9/9 PASS | 0 |
| 合计 | 75/75 PASS | 0 |

测试真实性评价：新增测试没有仅检查返回值；关键断言检查 `commit_calls`、账本逐行内容、Journal 状态、Evidence digest、目标文件数量和 stderr。Mock 主要用于故障注入或记录写入顺序；写盘失败后恢复仍走真实 `enter_recovery()` 调用链。局限是使用 Fake Adapter，不代表真实 PostgreSQL。

## 4. 动态探针结论

日志：`INDEPENDENT_DYNAMIC_PROBE_OUTPUT.txt`、`INDEPENDENT_DYNAMIC_PROBE_2_OUTPUT.txt`

| 探针 | 结果 |
|---|---|
| P1 COMMITTED 写盘失败后收敛 | exit 6 → 显式 resume exit 0；commit_calls 1→1；Journal 收敛 S0.5/COMMITTED；目标 1 份。 |
| P2 重复 UNKNOWN | 三次均 exit 6；commit_calls=3；Journal 仍 S6/UNKNOWN/COMMIT_RESULT_UNKNOWN；Evidence digest 匹配。 |
| P3 UNKNOWN 证据缺失 | exit 6 P0001；commit_calls=0；无发布。 |
| P4 发布后证据重绑定前崩溃 | target=1、Journal=S0.5/COMMITTED、Evidence `published=false`；第二次 resume exit 6 P0001，无法自动收敛。 |
| P5 Journal 部分写入异常 | 本次异常注入被外层恢复覆盖，未观察到残留损坏 Journal；真实进程强杀下的半写风险未测试。 |
| P6 DB 已提交 + Journal UNKNOWN | resume exit 0；commit_calls 1→1；Journal 仍 UNKNOWN；Evidence digest 匹配；账本 3 行；第二次 resume 拒绝。 |

## 5. A-I 结论摘要

逐项证据见 `A_I_FINDINGS_MATRIX.md`。

- A～H：PASS。COMMITTED 立即写盘、写盘失败停止发布、陈旧 COMMITTING 经五向校验、已提交路径无第二次 COMMIT、无重复发布、UNKNOWN 语义保留、证据不足 Fail-Closed、UNKNOWN+DB 已提交状态可解释。
- I：PARTIAL。P4 证明发布后证据重绑定前存在无法自动收敛窗口。保持 Fail-Closed，无重复提交或发布，但 A-06 的“崩溃后安全收敛”尚未完全闭合。

## 6. 特别审计问题

逐项回答见 `SPECIAL_QUESTIONS.md`。核心结论：

1. 可捕获写盘失败能收敛；真实强杀/半写未测试且 `write_journal()` 非原子。
2. DB 已提交 + Journal COMMITTING 可安全恢复，不重复 COMMIT。
3. DB 已提交 + Journal UNKNOWN 保持 UNKNOWN 是有意保守行为；后续账本三行阻止再次认证/发布。
4. UNKNOWN 无自动转换为 COMMITTED/COMMITTING/FAILED；只有显式 resume 收到新 COMMIT 结果才可能改变。
5. 未发现自动重试或恢复校验绕过；P4 是 Fail-Closed 可用性缺口。
6. A-16/A-21 离线层面完整保持；真实环境仍 NOT TESTED。

## 7. SHA 与冻结边界

证据：`INDEPENDENT_SHA256_CHECK.txt`

- 冻结三项：D21–D24 主决策包、DL-01、D21 保护脚本均 MATCH。
- 上一轮 26 项受控基线：25 项 MATCH，唯一计划内变更 `scripts/credgen/credgen.py`。
- `scripts/credgen/credgen.py` 与 `tests/credgen/test_commit_persistence_repair.py` 哈希与 V3 清单一致。
- 新增测试文件已纳入本轮 V3 清单。
- V3 清单 29 行中 1 行 MISMATCH：最终修复报告。该报告 mtime 为 22:53:56，晚于 V3 清单 22:47:45，且出现表格对齐填充与行尾双空格，符合本项目既往记录的外部 Markdown 改写特征。未修改该报告，也未尝试重定基线。

## 8. 未关闭项与建议裁决点

1. 是否把 P4 “发布后、Evidence 重绑定前崩溃”纳入 A-06 必须关闭范围？若是，需要下一轮创始人授权修复，方向应为发布与证据状态更新的原子化/可恢复协议，而不是简单重试。
2. 是否接受本轮 V3 清单中最终报告 SHA 不一致为“仅报告文件外部格式化、源码证据不受影响”？若不接受，需创始人裁决回滚或重定基线；本审计不自行修复。

## 9. NOT TESTED

完整清单见 `NOT_TESTED.md`。不得将本审计结论描述为真实 PostgreSQL 或生产环境 PASS。

## 10. 证据文件

```text
GCOS_MVP05_S2_CREDGEN_INDEPENDENT_A06_CLOSURE_AUDIT_REPORT.md
A_I_FINDINGS_MATRIX.md
INDEPENDENT_AUDIT_FINDINGS.csv
SPECIAL_QUESTIONS.md
NOT_TESTED.md
INDEPENDENT_OFFLINE_TEST_RUN.txt
INDEPENDENT_DYNAMIC_PROBE.py
INDEPENDENT_DYNAMIC_PROBE_OUTPUT.txt
INDEPENDENT_DYNAMIC_PROBE_2.py
INDEPENDENT_DYNAMIC_PROBE_2_OUTPUT.txt
INDEPENDENT_SHA256_CHECK.txt
```

本审计结束后等待创始人决定下一步；不进入源码修复、环境验证、凭证生成或上线阶段。
