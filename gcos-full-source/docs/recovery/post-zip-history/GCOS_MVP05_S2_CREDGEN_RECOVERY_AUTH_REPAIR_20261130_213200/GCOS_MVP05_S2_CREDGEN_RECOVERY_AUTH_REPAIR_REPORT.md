# GCOS credgen 恢复与认证定向修复报告

任务编号：`GCOS-MVP05-S2-CREDGEN-RECOVERY-AUTH-REPAIR-002`  
任务性质：`FOUNDER-AUTHORIZED TARGETED SOURCE REPAIR`  
修复范围：仅修复上一轮独立复审中未关闭的 A-06、A-16、A-21，以及两个补充缺陷。

## 1. 唯一结论

```text
SOURCE REPAIR PASS
```

本结论仅表示：授权范围内的源码级缺陷已修复，离线行为测试全部通过，冻结文件完整性通过，未发现超出授权范围的变更。

本结论**不表示**真实 PostgreSQL 环境验证通过，不表示真实凭证安全、生产发布或上线通过。

## 2. 修复前保护

- `GCOS_WORKSPACE_20261127` 不是 Git 仓库：`git rev-parse --show-toplevel`、`git rev-parse HEAD`、`git status --short` 均返回 `fatal: not a git repository`。身份基线因此采用上一轮修复 SHA 清单与修复前重新计算的 SHA-256。
- 上一轮修复 SHA 清单 15/15 与当前文件一致，发现偏差即停止的门禁未触发。
- 原始独立审计报告、原始 findings、上一轮修复报告、Diff、测试日志均存在。
- 修复前文件与 `BASELINE_SHA256.csv` 已保存于 `baseline_before_recovery_auth_repair/`，未覆盖历史证据。
- 冻结主决策包、DL-01、D-21 保护脚本重算 SHA 均 `MATCH`，详见 `FROZEN_BASELINE_CHECK.txt`。

## 3. 授权边界

实际变更仅包括：

- `scripts/credgen/state.py`
- `scripts/credgen/credgen.py`
- `scripts/credgen/t08_auth_gate.py`
- `tests/credgen/test_fencing.py`
- `tests/credgen/test_lock_semantics.py`
- 新增 `tests/credgen/test_recovery_auth_repair.py`
- 本独立目录下的新证据文件

未修改 D-21～D-24 冻结决策、DL-01、保护脚本、历史审计报告、历史 findings、历史失败日志或备份仓库源码。完整清单见 `MODIFIED_FILES.csv`。

## 4. 修复逐项结论

| 项目 | 结论 | 说明 |
|---|---|---|
| A-06 COMMIT / UNKNOWN / NOT_STARTED | PASS | 引入 COMMITTING 状态；resume 先做四向一致性、读取 DB 实际状态，再判断是否提交；已提交不重复提交，未提交且满足条件才恢复，无法确定即 S6/Fail Closed。UNKNOWN 不再被外层 catch 覆盖。 |
| A-16 认证账本跨恢复 | PASS | 账本按 op 绑定并写入 Journal；生产 CLI 禁止 `--auth-ledger`；同一 op 的 precheck 全生命周期恰好一次，T-08 attempt/success 全生命周期恰好一次；重复、缺失、损坏、替换、乱序和并发访问均 Fail Closed。 |
| A-21 测试覆盖 | PASS | 原 45 项保留；新增 21 项行为级测试，覆盖恢复、认证、Journal/RecoveryEvidence 失败与替换路径。 |
| 补充缺陷：Journal 写入失败 | PASS | `enter_recovery()` 不再静默吞掉 `write_journal()` 失败；证据写入与 Journal 写入结果可区分；任一关键证据无法持久化即安全失败，无发布副作用。 |
| 补充缺陷：RecoveryEvidence TOCTOU | PASS | resume 只读一次证据；`content_sha256` 做内容自校验；`journal_sha256` 与 `recovery_id` 双向绑定；op、目标、发布状态不一致即 Fail Closed。 |

## 5. 状态机与调用链

新增或明确的提交状态：

```text
NOT_STARTED → COMMITTING → COMMITTED
NOT_STARTED / COMMITTING / FAILED / UNKNOWN → COMMITTING → COMMITTED
COMMITTING / UNKNOWN / FAILED → S6 (RECOVERY_REQUIRED)
```

关键调用链：

```text
cmd_rotate
  → L1Guard
  → L2 LockSession.acquire
  → read_baseline_after_lock
  → 写 Journal(NOT_STARTED) + 暂存 tmp
  → Journal(COMMITTING)
  → commit_generation
  → commit outcome 写入 journal / recovery evidence
  → precheck（首次）
  → publish
  → T-08 attempt（独立进程执行 success）
  → ledger assert_exactly
```

```text
cmd_resume
  → 单次读取 Journal
  → 单次读取 RecoveryEvidence
  → 证据 op/摘要/目标/发布状态一致性校验
  → L1Guard + L2 LockSession.acquire
  → 读取 DB 实际状态
  → 四向一致性（未提交）或五向一致性（已提交）
  → 必要时提交 J+1
  → 延续既有 precheck / T-08 账本
  → 必要时首次执行尚未执行的认证
  → 不再重复已完成的 T-08
```

## 6. 测试结果

| 测试文件 | 数量 | 结果 |
|---|---:|---|
| `test_fencing.py` | 26 | 26/26 PASS |
| `test_lock_semantics.py` | 19 | 19/19 PASS |
| `test_recovery_auth_repair.py` | 21 | 21/21 PASS |
| 合计 | 66 | 66/66 PASS |

完整日志见 `OFFLINE_TEST_RUN_RECOVERY_AUTH_REPAIR.log`。原始失败与修复过程日志保存在 `process_evidence/`，未被覆盖。

## 7. 回归与冻结

- 原独立复审 21 项 PASS 对应路径：无回归。
- 原 9 项 PASS 回归测试：通过。
- 原 45 项测试：全部保留并通过。
- 冻结主决策包 / DL-01 / D-21 保护脚本：`MATCH`。
- 超出授权范围变更：无。

## 8. 仍然 NOT TESTED

本项目保持 `NOT TESTED`，本轮不提供 Pass 推断：

- `4d / U-23`：连接池或代理下会话级 advisory lock 语义。
- `7g`：真实 `repr(conn)` 输出。
- R-43：`pg_hba` 允许 credgen 主机登录 ROLE-A/目标库。
- R-44：ROLE-A 连接配额与维护窗口。
- psycopg2 安装、真实 PostgreSQL 连接、真实 SQL / Migration。
- 真实 T-08、真实认证、真实凭证生成、发布、同步或恢复。

## 9. 备份执行情况

本报告生成时尚未执行收尾备份。WorkBuddy 将在报告与 SHA 清单固定后按 GCOS 制度执行 `RUN_BACKUP.cmd`；备份快照、校验结果与任何账本追加失败均在最终回复中如实报告。未声称 ChatGPT 执行本地备份。

## 10. 停止声明

完成源码修复、离线测试、SHA 清单、报告和证据归档后立即停止。未自动进入独立复审、真实环境验证、凭证生成、数据库变更、凭证同步或上线阶段。
