# D-21 受控基线转换验收报告

任务编号：GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-D21-BASELINE-TRANSITION-EXTENSION-001

任务性质：LIMITED PROTECTION-SCRIPT MODIFICATION + CONTROLLED BASELINE TRANSITION

## 1. 最终状态

`PASS — CONTROLLED BASELINE TRANSITION ESTABLISHED`

## 2. 授权范围执行结果

| # | 验收项 | 结果 |
|---:|---|---|
| 1 | 实施前旧基线门禁 PASS，主档与正式 DL-01 逐字符一致 | PASS |
| 2 | 修改前脚本 SHA 已登记并保存独立证据副本 | PASS |
| 3 | 新增显式 transition-baseline 子命令，含 --work/--confirm | PASS |
| 4 | 原 preflight/check/publish/restore 保留，普通 check 仍拒绝未知内容变化 | PASS |
| 5 | 旧基线拒绝测试 PASS | PASS |
| 6 | 未授权差异拒绝测试 PASS | PASS |
| 7 | OF-2/OF-3 指定差异接受测试 PASS | PASS |
| 8 | 候选清单仅 DL-01 sha256/bytes 改变，其他行逐格未变 | PASS |
| 9 | 最终候选与正式主档/DL-01 一致 | PASS |
| 10 | 发布与恢复演练 PASS，恢复副本保留 | PASS |
| 11 | 发布后主档只读，DL-01 与主档完全一致 | PASS |
| 12 | 审计记录全部可解析、序号唯一且连续 | PASS |

## 3. 最终文件完整 SHA-256

| 对象 | 字节数 | SHA-256 |
|---|---:|---|
| 主文件 `GCOS_MVP05_S2_CREDENTIAL_FOUNDER_DECISION_PACKAGE_001.md` | 58524 | 5B4F281008B720457B1AC828F0EFFD8BB8CD8E65DF06605340AC44C3C66D9630 |
| 正式清单 `GCOS_MVP05_S2_CREDENTIAL_DECISION_SHA256.csv` | 9096 | 33227F8354891CF6CE31FC03390EB9E123C08A1FD5C184AD702D8D0716A273A7 |
| 保护脚本（修改前） | 17144 | DB6AE88845B310D14CE1F24A2C656BC35EF606C2D4B6F300050D606287F13E58 |
| 保护脚本（修改后） | 32245 | 4F28AA225407010344CAC6DAA2593D5750EEF73CAAA08C4BA60FC2A1179A7369 |
| 扩展测试脚本 | 4818 | 3312B65C11DFA6AA03DC9941E8F9CDC92BB924E5C4C41A759E61989132047C1D |

正式 DL-01（完整值）：`5B4F281008B720457B1AC828F0EFFD8BB8CD8E65DF06605340AC44C3C66D9630`
正式 DL-01 字节数：`58524`
主文件只读属性：`True`

## 4. 正文实际变更

- 仅第 159 行（§2.2.3，OF-2）：风险表加入“休眠文件”。
- 仅第 225 行（§2.5 理由 3，OF-3）：明确静态检查只能约束可观测代码路径，不能消除或控制 OS 层残留。
- 差异行号：[159, 225]
- §2.6 四种裁决选项、§2.7 安全影响、§2.8 依赖条件、§2.9 拒绝后果、§2.10 签署栏逐行未变。
- 风险编号与等级相关行逐行未变。

## 5. 交付物索引

- `TRANSITION_BASELINE_BEFORE.json`
- `SCRIPT_DIFF_REPORT.md`
- `TRANSITION_SCRIPT_SHA256.csv`
- `NEW_FEATURE_TEST_REPORT.md`
- `tests/TRANSITION_TEST_RUN.log`
- `CANDIDATE_MANIFEST_VERIFICATION_REPORT.md`
- `PUBLISH_RESTORE_TEST_REPORT.md`
- `AUDIT_INTEGRITY_REPORT.md`
- `FINAL_PUBLISH_RUN.log`

## 6. 边界与残余风险

- 外部 Markdown 改写根因仍为 `MULTIPLE PLAUSIBLE CAUSES — UNRESOLVED`；本任务只建立门禁、候选、审计和恢复能力，不宣称已消除外部改写来源。
- Windows 只读属性不是安全边界，仅作为提示性防护；真正控制点是正式 DL-01 写前 SHA 门禁、指定差异准入、候选清单与发布后核验。
- D-21 决策状态仍为 PENDING FOUNDER DECISION；本任务不构成创始人签署，也不授予凭证实施权限。
