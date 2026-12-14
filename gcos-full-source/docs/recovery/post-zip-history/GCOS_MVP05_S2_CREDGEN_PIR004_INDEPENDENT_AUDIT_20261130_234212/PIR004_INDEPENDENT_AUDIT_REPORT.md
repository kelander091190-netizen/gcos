# PIR004 独立只读审计报告

任务：`GCOS-MVP05-S2-CREDGEN-PUBLISH-EVIDENCE-RECOVERY-REPAIR-004` 的独立后续审计

性质：独立只读审计。不采信修复报告的 `REPAIR PASS` 结论；所有结论由审计方重新计算 SHA、独立重跑测试、独立构造动态探针得出。

最终结论：

```text
INDEPENDENT AUDIT PARTIAL — W6 HARD-CRASH WINDOW NOT CLOSED
```

## 1. 审计范围与方法

- 审计目录：`docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_PIR004_INDEPENDENT_AUDIT_20261130_234212/`
- 审计起点：独立重算修复报告 `FINAL_SHA256.csv` 全部条目，34/34 MATCH。
- 源码快照：审计开始时把 4 个生产源码与 6 个测试文件复制到 `audit_snapshot/`，共 10 个文件。
- 独立测试：`python -m unittest discover -s tests/credgen -p "test_*.py" -v`，99/99 OK。
- 独立动态探针：使用 Fake Adapter、合成凭证、临时目录，不连接 PostgreSQL、不执行 SQL、不真实认证、不使用真实凭证。

## 2. 已确认关闭项

1. **SHA 与冻结基线**：独立重算 34/34 MATCH；D-21～D-24 主决策包、DL-01、D-21 保护脚本 3/3 MATCH。
2. **回归测试**：原 75 项与新增 24 项在独立环境全部通过。
3. **新增测试真实性**：`test_publish_receipt_repair.py` 有 24 个测试方法、92 个断言、16 处受控故障注入，不是纯 mock 空转。
4. **A-16 / A-21 / SEC-14 无回归**：`test_22`、`test_23` 等独立通过；receipt 不含秘密；输出仅安全 SQLSTATE。
5. **W1–W3、W5 发布崩溃窗口**：独立探针 C1/C2/C3 均 exit 0 且收敛到 `S0.7/PUBLISHED`，无重复 COMMIT、重复发布或重复认证。
6. **历史 P4 Fail-Closed**：C5 探针 exit 6，无副作用，符合"历史 P4 不自动兼容"要求。

## 3. 未关闭项 A-P4-01 / A-P4-02

### 3.1 实测事实

`advance_to_published()` 的执行顺序是：

1. `write_journal(journal_path, published)` 写 `S0.7/PUBLISHED`
2. `rebind_recovery_evidence(...)` 更新 Evidence

`INDEPENDENT_W6_INPLACE_PROBE.py` 在这两步之间用受控异常模拟进程硬崩溃，把当时的磁盘字节原样捕获，**在同一目录原地恢复**（避免绝对路径伪影）后执行 resume。结果：

```text
CAPTURE journal.phase=S0.7 pstate=PUBLISHED
CAPTURE evidence.pstate=PUBLISH_INTENT published=False
CAPTURE evidence.target == journal.target_path: True
RESUME exit=6 err='P0001'
VERDICT=FAILED_CLOSED
```

即：journal 已推进、receipt 有效、target 摘要匹配、op/recovery_id 匹配，但 resume 无法收敛。

### 3.2 根因

双重阻断：

1. `validate_recovery_evidence()` 要求 `evidence.publish_state == journal.publish_state`，硬崩溃现场的 `PUBLISH_INTENT != PUBLISHED`，直接 `fail("P0001")`。因此 `recover_publish_state()` 内第 618 行的"evidence 落后则重绑"分支在真实崩溃路径中不可达。
2. `RecoveryEvidence.from_dict()` 拒绝 `publish_state=="PUBLISHED"` 且 `published==False` 的组合（state.py 第 237–240 行）。而设计文档 `P4_STATE_MACHINE_PROPOSAL.md` §3.3 第 144 行明确要求：

   ```text
   | S0.7/PUBLISHED | Evidence published=false 且 receipt 有效 | 重建 Evidence | S0.7/EVIDENCE_OK |
   ```

   设计要求的中间状态无法被源码数据结构表示。

### 3.3 与修复报告主张的冲突

修复报告 `CRASH_WINDOW_MATRIX.md` W6 行写的是：

```text
| W6 | Journal S0.7 后、Evidence 重绑前 | Journal published、receipt 存在、Evidence 未绑定 | 校验全部绑定并幂等重绑 Evidence | 否 | 否 | 否 |
```

"幂等重绑"在真实进程硬崩溃下不成立。失败是 Fail-Closed 安全的（无重复提交/发布/认证、无秘密泄露），但不可恢复，未达到第四轮任务书"关闭……无法安全恢复的问题"的唯一目标。

## 4. 为什么 24 项测试全部通过仍未发现 A-P4-01

`test_07_journal_published_evidence_rebind_crash_resumes` 通过 mock 让 `rebind_recovery_evidence()` 抛出 `FencingError`。该异常被 `cmd_rotate()` 的 `except` 捕获，调用 `enter_recovery()`，把 journal 写成 `S6/PUBLISHED` 并把 Evidence 写成 `PUBLISHED/true`。随后 resume 成功。

这不是真实进程在两条语句之间被杀的磁盘状态。真实硬崩溃不会执行 `except` 处理器，留下的是 `S0.7/PUBLISHED + Evidence PUBLISH_INTENT`。审计方用 `INDEPENDENT_DIAGNOSE_PROBE.py` 逐字段确认了差异：`evidence.journal_sha256 == journal_binding_digest(journal)` 为 False，`evidence.publish_state == journal.publish_state` 为 False，而 receipt、target 摘要、nonce、recovery_id 全部匹配。

## 5. 严重性与建议

- 严重性：HIGH。不是秘密泄露或重复认证，而是任务书唯一目标场景未关闭。
- 建议由创始人决定是否授权第五轮定向源码修复。修复方向应同时处理：
  1. 允许 `validate_recovery_evidence()` 对 receipt 与 target 摘要均验证通过的 `PUBLISHED + evidence 落后` 现场进入重建分支；
  2. 为 `RecoveryEvidence` 增加可表示的"待重建"状态或放宽 `PUBLISHED + published=False` 的校验但保留内容自校验；
  3. 新增"快照后原地恢复再 resume"的测试，覆盖无异常处理器的硬崩溃。

## 6. 明确的 NOT TESTED

- 真实 PostgreSQL / psycopg2、真实 COMMIT 不确定结果、真实 T-08、真实凭证生成。
- Windows/NTFS 物理断电、进程强杀的磁盘持久化顺序、目录元数据持久化。
- 本审计不修改任何生产源码或测试；所有探针与报告均为新增证据文件。

## 7. 结论

```text
INDEPENDENT AUDIT PARTIAL — W6 HARD-CRASH WINDOW NOT CLOSED
```

原 75 项回归与新增 24 项均真实通过，W1–W3、W5、历史 P4 与冻结边界符合要求；但 W6 硬崩溃窗口在真实进程终止模型下仍 Fail-Closed，与设计 §3.3 及修复报告 W6 声明冲突。不得据此进入真实 PostgreSQL 验证或正式发布。
