# GCOS MVP-05 S2 credgen COMMIT 持久化修复报告

任务编号：`GCOS-MVP05-S2-CREDGEN-COMMIT-PERSISTENCE-REPAIR-003`  
授权状态：`APPROVED`  
任务性质：`FOUNDER-AUTHORIZED TARGETED SOURCE REPAIR`  
授权日期：2026-11-30  
修复目标：关闭上一轮独立审计遗留的 A-06 COMMIT 持久化与崩溃恢复缺陷。

## 1. 唯一结论

```text
REPAIR PASS — READY FOR INDEPENDENT AUDIT
```

该结论仅表示源码级定向修复与离线行为级测试通过，可以冻结源码并提交独立只读审计；不代表真实 PostgreSQL、psycopg2、真实 T-08 或生产凭证链路已验证通过。

## 2. 执行边界

本轮未连接 PostgreSQL，未执行 SQL、Migration 或 Docker 操作，未安装或变更依赖，未执行真实 T-08，未生成、发布或同步真实凭证，未修改 D-21～D-24、DL-01、历史审计证据或备份仓库业务源码。只修改了 `scripts/credgen/credgen.py`，并新增 `tests/credgen/test_commit_persistence_repair.py`。

## 3. 执行前门禁

- Git HEAD：工作区根目录非 Git 仓库；与上一轮记录一致。
- 身份基线：采用上一轮独立审计 `GCOS_MVP05_S2_CREDGEN_INDEPENDENT_RECOVERY_AUTH_SHA256_V2.csv` 的 26 项受控文件。
- 执行前重算：26/26 MATCH，MISMATCH=0。
- 冻结文件：D-21～D-24 主决策包、DL-01、D-21 保护脚本三项 MATCH。
- 修复前副本：保存于 `baseline_before_commit_persistence_repair/`。
- 详细记录：`PREFLIGHT_SHA_CHECK.txt`。

任何冻结文件不匹配都会 STOP；本轮未触发停止条件。

## 4. 修改清单

| 文件                                                | 类型       | 修改后 SHA-256（32+32 分段）                                                   | 目的                                                  |
| ------------------------------------------------- | -------- | ----------------------------------------------------------------------- | --------------------------------------------------- |
| `scripts/credgen/credgen.py`                      | MODIFIED | `20A9B8212849D98A75BCEAECBE1A8615` + `F09656B5215A0E81B0D8329E3377F1E4` | A-06-1/2/3；COMMIT 立即落盘、陈旧 Journal 安全收敛、UNKNOWN 语义保留 |
| `tests/credgen/test_commit_persistence_repair.py` | ADDED    | `6C79923F381ACE4D4D64319B3A322870` + `6648ABC4CC2413963B9450D5394761B8` | A-06-4；新增 9 项故障注入与不回归测试                             |

完整前后 SHA 见 `MODIFIED_FILES.csv`；完整差异见 `GCOS_MVP05_S2_CREDGEN_COMMIT_PERSISTENCE_REPAIR_DIFF_V2.diff`。原 `_DIFF.diff` 因句柄占用保留作过程证据，不用于结论。

## 5. A-06 关闭情况

### A-06-1 COMMIT 成功立即持久化

`apply_commit_outcome()` 的 COMMITTED 分支现在立即调用 `write_journal()`，将 Journal 写为 `phase=S0.5`、`commit_status=COMMITTED`、`failed_phase=""`。写盘失败不会被吞掉，而是进入外层恢复路径，生成恢复证据并 fail-closed。

### A-06-2 DB 已提交但 Journal 陈旧时安全恢复

`cmd_resume()` 在 committed_db 路径允许“DB 为 `op/J+1` 且 Journal 仍为 `COMMITTING`”的显式恢复，但先通过 `five_way_equal()` 校验，再收敛为 `S0.5/COMMITTED`，并重新绑定 RecoveryEvidence。该路径不调用 `commit_generation()`，不重复发布，不绕过账本校验。`UNKNOWN/FAILED` 且无恢复证据时无条件 `P0001`。

### A-06-3 UNKNOWN 语义保留

已有恢复证据的 `UNKNOWN/FAILED` 在显式 resume 重试时保留原状态、失败阶段和恢复证据；重复 UNKNOWN 不回落 `COMMITTING`，不清除 `failed_phase`，不触发自动循环 COMMIT。DB 已提交且 Journal 为 UNKNOWN 时恢复完成但不把状态改写为 COMMITTED。

### A-06-4 故障注入验证

新增 9 项测试，逐项证据见 `TEST_REPORT.md` 与 `STATE_MACHINE_PROOF.md`。最终 9/9 PASS。

## 6. 测试结果

最终日志：`OFFLINE_TEST_RUN_COMMIT_PERSISTENCE_REPAIR_V2.log`

| 测试文件                                |         结果 |
| ----------------------------------- | ---------: |
| `test_fencing.py`                   | 26/26 PASS |
| `test_lock_semantics.py`            | 19/19 PASS |
| `test_recovery_auth_repair.py`      | 21/21 PASS |
| `test_commit_persistence_repair.py` |   9/9 PASS |
| 合计                                  | 75/75 PASS |

新增测试首轮暴露 1 项真实源码缺口和 4 项测试口径问题，均已处理；过程日志保留，不删除。首版完整日志因句柄占用为 0 字节，不用于结论；最终采用 `_V2` 日志。SHA 清单采用 `GCOS_MVP05_S2_CREDGEN_COMMIT_PERSISTENCE_REPAIR_SHA256_V3.csv`；首版及 V2 清单因句柄占用保留作过程证据，不用于结论。

## 7. 冻结与不回归

- D-21～D-24 主决策包：MATCH。
- DL-01：MATCH。
- D-21 保护脚本：MATCH。
- 上一轮 26 项受控文件：25 项 MATCH，唯一计划内变更为 `credgen.py`。
- A-16 认证账本：原有 21 项恢复认证测试与新增账本断言全部 PASS，未回退。
- A-21 测试真实性：原有 66 项与新增 9 项均真实离线执行，非仅声明 PASS。

详见 `FROZEN_BASELINE_CHECK.txt`、`A06_CLOSURE.csv`、`STATE_MACHINE_PROOF.md`。

## 8. 未关闭边界

以下保持 NOT TESTED，不因本轮 PASS 而关闭：

- 真实 PostgreSQL/psycopg2 下 COMMIT 不确定结果；
- 连接池或代理下的 advisory lock 会话语义（`4d/U-23`）；
- 真实 T-08 独立进程认证；
- R-43/R-44；
- 真实凭证生成、发布、同步与生产崩溃恢复。

## 9. 后续流程

本轮源码与测试已冻结，可提交下一轮独立只读审计。独立审计不得采信本报告 PASS 声明，应直接检查源码、调用链、测试实现、实际测试结果和状态迁移证据。

按 GCOS 永久滚动备份制度，本报告与证据固定后，由 WorkBuddy 执行收尾备份；备份结果在最终回复中如实报告。源码修复结论不依赖备份结论，也不推断真实环境验证通过。
