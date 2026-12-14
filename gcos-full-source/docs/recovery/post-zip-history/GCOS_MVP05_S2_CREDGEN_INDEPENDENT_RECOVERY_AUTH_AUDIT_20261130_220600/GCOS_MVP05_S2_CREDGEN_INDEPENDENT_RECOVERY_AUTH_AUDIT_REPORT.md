# GCOS MVP-05 S2 credgen 独立恢复认证审计

任务编号：`GCOS-MVP05-S2-CREDGEN-INDEPENDENT-RECOVERY-AUTH-AUDIT-001`  
任务性质：`INDEPENDENT READONLY SOURCE SECURITY AUDIT`  
复审对象：`GCOS-MVP05-S2-CREDGEN-RECOVERY-AUTH-REPAIR-002` 实际源码、测试与调用链  
审计基准：上一轮独立复审未关闭项 A-06、A-16、A-21，以及 Journal 持久化与 RecoveryEvidence 一致性补充缺陷。

## 1. 唯一结论

```text
INDEPENDENT AUDIT PARTIAL
```

理由：A-16 认证账本生命周期、Journal/RecoveryEvidence 写入与单次读取约束在本轮源码级复审中判定关闭；66/66 离线测试经独立复跑通过；冻结文件未变化。但 A-06 仍未完全关闭：`apply_commit_outcome()` 在 COMMIT 成功分支只更新内存中的 Journal，未立即持久化；若进程在 COMMIT 成功后、下一次 `update_ledger_binding()` 之前崩溃，`resume` 拒绝 `COMMITTING` 状态且无法继续。动态探针已复现该有界崩溃窗口。该缺陷保持 fail-closed，未发现重复提交、重复发布或绕过 D-23/D-24 的安全旁路，因此不判定 `FAIL`；但不能判定 `PASS`。

## 2. 审计边界

本轮严格只读：

- 未连接 PostgreSQL，未安装 psycopg2 或任何依赖。
- 未启动、停止或操作 Docker。
- 未执行 SQL、Migration、真实认证、真实凭证生成或凭证同步。
- 未读取、导出或修改真实密码、凭证或验证器。
- 未修改任何业务源码、测试、配置、冻结决策文件、历史报告、历史 findings 或备份仓库源码。
- 仅新建本独立审计目录及其证据文件。
- 动态探针只使用合成字符串、系统临时目录和内存补丁，不落盘修改业务文件。

## 3. 基线核验

### 3.1 修复文件 SHA

以 `GCOS_MVP05_S2_CREDGEN_RECOVERY_AUTH_SHA256.csv` 为期望值，对其中 26 个文件逐项重算：

```text
REPAIR_SHA_ROWS 26 MISMATCH 0
```

结果文件：`GCOS_MVP05_S2_CREDGEN_INDEPENDENT_RECOVERY_AUTH_SHA256_V2.csv`。  
哈希按 32+32 分段记录，避免长十六进制串触发秘密扫描误报。

### 3.2 冻结文件 SHA

| 对象 | 结果 |
|---|---|
| D-21～D-24 主决策包 | MATCH |
| 正式 DL-01 | MATCH |
| D-21 保护脚本 | MATCH |

详见 `FROZEN_BASELINE_CHECK_V2.txt`。未调用会写审计记录的 `preflight`，只做只读重算。

### 3.3 审计过程修正记录

- 首次测试日志 `OFFLINE_TEST_RUN_INDEPENDENT_AUDIT.log` 使用了错误的相对路径，输出文件随后出现句柄占用；该日志保留作过程证据，不用于结论。
- 首次 SHA 脚本版本误将小写实际哈希与大写期望哈希直接比较，产生全量 `MISMATCH`；已修正大小写口径，最终结论采用 `_V2` 文件。两个早期文件保留作过程证据。

## 4. 独立测试复跑

不采信修复报告的 PASS 声明，直接执行三套测试：

| 测试文件 | 独立结果 | 退出码 |
|---|---:|---:|
| `test_fencing.py` | 26/26 PASS | 0 |
| `test_lock_semantics.py` | 19/19 PASS | 0 |
| `test_recovery_auth_repair.py` | 21/21 PASS | 0 |
| 合计 | 66/66 PASS | 0 |

完整输出：`OFFLINE_TEST_RUN_INDEPENDENT_AUDIT_V2.log`。测试使用 Python 3.13.14，Fake Adapter 与合成凭证，不代表真实 PostgreSQL 验证。

## 5. 复审判定摘要

| 项目 | 本轮判定 | 说明 |
|---|---|---|
| A-06：NOT_STARTED 恢复可达性 | PASS | 四向一致性后提交 J+1；负向状态拒绝；测试覆盖。 |
| A-06：UNKNOWN 已提交不重复提交 | PASS | 五向一致性路径保留，不重复调用 commit。 |
| A-06：UNKNOWN 未提交恢复 | PASS | 单一路径下可恢复。 |
| A-06：状态不确定 Fail Closed | PASS | 第三方 op/代次拒绝。 |
| A-06：COMMIT 成功后状态持久化 | FAIL | COMMIT 成功只改内存 Journal，崩溃窗口导致 resume 拒绝。 |
| A-06：已有证据时重复 UNKNOWN | PARTIAL | Journal 回落为 COMMITTING，UNKNOWN 语义未保留。 |
| A-16：op 绑定账本生命周期 | PASS | precheck/attempt/success 按 op 全生命周期约束，替换、缺失、损坏、跨 op、并发均拒绝。 |
| A-16：T08 attempt 后不再重试 | PASS（残差：需人工介入） | 不产生第二次认证，但瞬时失败无法自动恢复。 |
| A-21：66 项测试真实性 | PASS | 独立复跑通过；断言检查 commit_calls、ledger 行、文件副作用，非仅返回码。 |
| A-21：崩溃窗口覆盖 | PARTIAL | 未覆盖 COMMIT 成功到 Journal 持久化之间的崩溃。 |
| Journal 写入失败不吞错 | PASS | 证据写入与 Journal 写入分别可失败，均 fail closed。 |
| RecoveryEvidence 单次读取与绑定 | PASS | op、journal digest、recovery_id、published、target 均校验；自校验边界见第 7 节。 |
| SEC-14 | PASS | 失败输出只含白名单 SQLSTATE；坏 op 探针输出 `P0001`。 |
| 冻结完整性 | PASS | 三项 MATCH。 |

逐项证据见 `GCOS_MVP05_S2_CREDGEN_INDEPENDENT_RECOVERY_AUTH_FINDINGS.csv`。

## 6. A-06 未关闭缺陷详解

### 6.1 COMMIT 成功未立即持久化

源码位置：

- `scripts/credgen/credgen.py:417-445`：`apply_commit_outcome()` 对 `COMMITTED` 仅执行 `replace(journal, phase="S0.5", commit_status="COMMITTED", failed_phase="")` 并返回，不调用 `write_journal()`。
- `scripts/credgen/credgen.py:498-521`：COMMIT 后的首次落盘发生在 `update_ledger_binding()`，而该函数位于 precheck/T08 阶段。
- `scripts/credgen/credgen.py:606-615`：`resume` 仅允许已提交 DB 对应 `COMMITTED/FAILED/UNKNOWN`，拒绝 `COMMITTING`。

调用链：

```text
rotate → commit_generation(DB 已提交 J+1)
       → apply_commit_outcome(内存 Journal=COMMITTED)
       → 崩溃/异常发生在 update_ledger_binding 之前
       → 磁盘 Journal 仍为 COMMITTING
       → resume 读取 COMMITTING + DB 已提交
       → commit_status 不在允许集合 → FencingError(P0001)
```

动态探针 `DYNAMIC_PROBE_OUTPUT_V2.txt` 的 `A06_COMMIT_SUCCESS_PUBLISH_CRASH` 实测：

```text
commit_calls=1
journal_commit_status=COMMITTING
journal_phase=S0.4
first_exit_code=6 / first_stderr=P0001
target_exists=false
tmp_exists=true
second_exit_code=6 / second_stderr=P0001
```

即：数据库已提交一次，Journal 未收敛，目标未发布，后续 resume 仍无法恢复。未观察到第二次 commit，故不构成重复提交风险，但恢复协议未完成。

### 6.2 已有证据时重复 UNKNOWN

动态探针 `A06_REPEAT_UNKNOWN` 实测：第二次 COMMIT 返回 UNKNOWN 后，Journal 变为 `COMMITTING/S0.4`，`failed_phase` 清空，证据仍与 Journal 匹配，但 UNKNOWN 语义未写入最终状态。若此时 DB 实际已提交，下一次 resume 会因 `COMMITTING` 被拒绝；若 DB 未提交，则仍可重试。该路径同样保持 fail-closed，但状态语义与恢复可达性不完整。

## 7. 已确认关闭的重点项

- **A-16**：`AuthLedger` 以 op 为身份，Journal 绑定账本路径、摘要、precheck nonce、T08 nonce；生产 CLI 禁止 `--auth-ledger`；T08 由 target 与 op 推导账本路径。探针显示已 published 的空账本、ATTEMPTED 账本均拒绝再次认证。
- **Journal 写入失败**：`enter_recovery()` 不再吞掉 `write_journal()` 失败；测试验证失败时 Journal 不进入 S6、无发布副作用。
- **RecoveryEvidence**：resume 只读一次；`content_sha256` 自校验、`journal_sha256`、`recovery_id`、op、published、target 均校验。损坏、替换、摘要不一致均被拒绝。
- **D-23 / SEC-14 / T-08 进程边界**：原已关闭项无回归；坏 op 失败输出仅 `P0001`。
- **冻结边界**：未修改任何冻结文件。

RecoveryEvidence 的 `content_sha256` 是内容自校验，可发现损坏与读后变化，但不是密码学签名；具有写权限的攻击者同时改写证据与摘要仍可绕过该层。此边界已在修复报告中披露，本轮不新增扣减。

## 8. 测试真实性评价

- 66 项测试均由本轮独立执行通过。
- 关键断言直接检查 `adapter.commit_calls`、账本逐行内容、目标文件存在性、Journal 状态、退出码与 stderr，非仅检查函数返回值。
- `test_recovery_auth_repair.py` 的 21 项均为行为级测试，覆盖状态迁移、账本生命周期、写入失败与证据一致性。
- 测试使用 Fake Adapter，U-23 与真实 PostgreSQL 行为未验证；`test_lock_semantics.py` 的双进程 L1 测试在 Windows 上真实执行。
- 缺口：未覆盖 COMMIT 成功后、下一次 Journal 落盘前的进程崩溃窗口；该缺口已由本轮动态探针复现。

## 9. 独立列为 NOT TESTED

以下项目保持 `NOT TESTED`，本轮不作 Pass 推断：

- `4d / U-23`：连接池或代理下会话级 advisory lock 语义。
- `7g`：真实 `repr(conn)` 输出。
- R-43：`pg_hba` 允许 credgen 主机登录 ROLE-A/目标库。
- R-44：ROLE-A 连接配额与维护窗口。
- psycopg2 安装、真实 PostgreSQL 连接、真实 SQL/Migration。
- 真实 T-08 独立进程认证、真实凭证生成、发布、同步与崩溃恢复。

## 10. 证据文件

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

早期过程文件：`OFFLINE_TEST_RUN_INDEPENDENT_AUDIT.log`、`DYNAMIC_PROBE_OUTPUT.txt`、`GCOS_MVP05_S2_CREDGEN_INDEPENDENT_RECOVERY_AUTH_SHA256.csv`、`FROZEN_BASELINE_CHECK.txt`，均不作为最终结论依据。

## 11. 备份与停止声明

本任务为独立只读审计，审计动作本身未执行备份。按 GCOS 永久滚动备份制度，收尾备份由 WorkBuddy 在报告与证据固定后执行；备份结果在最终回复中如实报告，不声称 ChatGPT 执行了本地备份。

完成本报告与证据归档后立即停止。不进入源码修复、环境验证、凭证生成、数据库变更、凭证同步或上线阶段。审计中发现的问题只报告，未自行修复。
