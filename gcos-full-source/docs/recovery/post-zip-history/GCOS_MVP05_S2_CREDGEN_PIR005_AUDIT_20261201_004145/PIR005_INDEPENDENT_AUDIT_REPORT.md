# PIR005 独立只读审计报告

任务：`GCOS-MVP05-S2-CREDGEN-PIR005-INDEPENDENT-AUDIT-001`

审计对象：`GCOS-MVP05-S2-CREDGEN-PUBLISH-EVIDENCE-RECOVERY-REPAIR-005`

性质：`FOUNDER-AUTHORIZED INDEPENDENT READ-ONLY AUDIT`

最终结论：

```text
INDEPENDENT AUDIT PASS
```

本结论回答唯一问题：**REPAIR005 真正关闭了 PIR004 的硬崩溃恢复缺陷。** 结论只覆盖离线源码、Fake Adapter、合成凭证和独立进程模型；不表示真实 PostgreSQL、真实 T-08、真实凭证或生产环境已验证。

## 1. 审计范围及方法

- 审计目录：
  `docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_PIR005_AUDIT_20261201_004145/`
- 不采信 REPAIR005 报告的 `REPAIR PASS`；所有 SHA、测试、探针、状态判定均由审计方独立执行。
- 审计前把生产 `scripts/credgen` 与 `tests/credgen` 复制到 `audit_snapshot/`，后续测试与探针只针对快照执行。
- 未修改生产源码、生产测试、Migration、SQL、数据库、D21–D24、DL-01、D21 保护脚本、备份脚本或历史证据。
- 未连接 PostgreSQL，未执行 Docker/Compose，未执行真实 T-08，未使用真实凭证，未发布或轮换凭证。

审计方法包括：

1. 独立重算修复清单、修改前基线、修改前后差异清单、PIR004 审计清单与冻结基线 SHA。
2. 以修改前文件副本为基线独立重建 diff，确认授权范围。
3. 在独立快照全量重跑离线测试。
4. 用 Fake Adapter 与合成凭证构造真实独立进程硬崩溃现场。
5. 读取并保存崩溃现场原始磁盘字节、SHA-256、副作用计数。
6. 在原目录用全新进程执行显式 resume，再执行第二次 resume。
7. 独立构造 18 项负向探针，验证 Fail-Closed、无重复副作用、无秘密泄露。
8. 静态与动态复核 A-16、A-21、SEC-14。

## 2. SHA-256 独立核验表

结果汇总见 `evidence/SHA_SCOPE_SUMMARY.csv`：

| 清单 | 独立核验 | 结果 |
|---|---:|---|
| REPAIR005 `FINAL_SHA256.csv` | 21/21 | PASS |
| `BASELINE_BEFORE_REPAIR005.csv` | 10/10 | PASS |
| `BEFORE_AFTER_SHA256.csv` | 6/6 | PASS |
| PIR004 `INDEPENDENT_AUDIT_SHA256.csv` | 26/26 | PASS |
| `FROZEN_BASELINE_CHECK.txt` | 3/3 | PASS |

明细：

- `evidence/FINAL_SHA256_CHECK.csv`
- `evidence/BASELINE_BEFORE_REPAIR005_CHECK.csv`
- `evidence/BEFORE_AFTER_SHA256_CHECK.csv`
- `evidence/PIR004_INDEPENDENT_AUDIT_SHA256_CHECK.csv`
- `evidence/FROZEN_BASELINE_CHECK_AUDIT.csv`

所有哈希在证据文件中按 32+32 字符分段书写，避免完整 64 位十六进制被误识别为秘密材料。没有发现清单与实体不符。

## 3. 源码差异审计

工作区不是 Git 仓库（`fatal: not a git repository`），因此以 REPAIR005 修改前文件副本与独立重算 SHA 作为身份基线。

独立 diff 结果见 `evidence/DIFF_SCOPE_SUMMARY.csv` 与 `evidence/AUDIT_DIFF_current_vs_before.diff`：

- 修改：`scripts/credgen/state.py`、`scripts/credgen/credgen.py`
- 未修改：8 个既有源码/测试文件
- 新增：`tests/credgen/hardcrash_worker.py`、`tests/credgen/test_independent_process_hard_crash.py`

授权范围判定：PASS。没有发现授权范围外的源码变化。

核心代码语义复核：

1. `RecoveryEvidence.from_dict()` 允许 `PUBLISHED + published=false` 的合法待重建态，但要求 `publish_intent_sha256` 与 `publish_receipt_sha256` 完整；内容自校验和身份绑定未删除。
2. 新增 `rebuild_intent_journal()`，仅从 `S0.7/PUBLISHED` Journal 确定性重建 intent 前驱，用于验证落后 Evidence 的 `journal_sha256`，没有跳过校验。
3. `validate_recovery_evidence()` 只有在 receipt、target、Journal、Evidence 全部绑定通过时才进入合法落后态重建分支；其余状态继续 Fail-Closed。
4. `cmd_resume()` 在校验前实际读取并验证 receipt 与 target，不是布尔占位。
5. 最终一致性复核使用 `recover_publish_state()` 返回的对象，不再重读磁盘，保持 A-21。

## 4. 测试独立执行报告

命令：

```text
python -m unittest discover -s tests/credgen -p "test_*.py" -v
```

执行位置：独立审计快照 `audit_snapshot/`。

结果：

```text
Ran 118 tests in 71.104s
OK
```

日志：`logs/INDEPENDENT_FULL_TEST_RUN.txt`。

构成：

- 原有 75 项
- PIR004 24 项
- REPAIR005 新增 19 项真正独立进程硬崩溃测试

没有跳过测试，没有降低断言，没有依赖修复报告中的预记录结果。

## 5. 独立进程硬崩溃原始现场证据

核心探针脚本：`probes/AUDIT_CORE_HARDCRASH_PROBE.py`

核心证据目录：`evidence/CORE_FINAL/`（原 `CORE_20261130_164758`，重命名映射见 `evidence/NEG_PATH_RENAMES.csv`）

关键证据：

- `ROTATE_CRASH_COMMAND.json` / `ROTATE_CRASH_STDOUT.txt` / `ROTATE_CRASH_STDERR.txt`
- `RESUME_1_COMMAND.json` / `RESUME_1_STDOUT.txt` / `RESUME_1_STDERR.txt`
- `RESUME_2_COMMAND.json` / `RESUME_2_STDOUT.txt` / `RESUME_2_STDERR.txt`
- `RAW_MANIFEST_crash.csv` / `RAW_MANIFEST_resume1.csv` / `RAW_MANIFEST_resume2.csv`
- `raw/crash/`、`raw/resume1/`、`raw/resume2/`
- `effects/rotate.json`、`effects/resume1.json`、`effects/resume2.json`
- `CORE_PROBE_SUMMARY.json`

实测：

```text
CRASH_EXIT 77
CRASH_SCENE S0.7 PUBLISHED PUBLISH_INTENT False
RECEIPT_TARGET_MATCH True True
BINDING_MATCH True
RESUME1_EXIT 0
RESUME1_EVIDENCE PUBLISHED True
RESUME2_EXIT 6
RESUME2_EVIDENCE PUBLISHED True
COMMIT_CALLS 1 0 0
PRECHECK_COUNTS 1 1 1
T08_COUNTS 0 0 0
SECRET_LEAK True（即未泄露）
VERDICT PASS
```

说明：

- 崩溃进程用 `os._exit(77)` 在 `write_journal(S0.7/PUBLISHED)` 之后、`rebind_recovery_evidence()` 之前终止，不执行业务 `except`、`finally`、`enter_recovery()` 或清理逻辑。
- 崩溃现场由审计方独立读取磁盘文件并保存原始字节，不是从修复报告复制。
- 恢复在原临时目录、原文件路径启动全新进程完成，没有复制到不同目录制造现场。
- 第二次 resume 返回 `6 / P0001`，是已收敛现场的 Fail-Closed 幂等行为；Evidence 仍为 `PUBLISHED/true`，没有额外副作用。

## 6. 恢复前后文件及摘要对照

审计方对 `raw/crash`、`raw/resume1`、`raw/resume2` 逐文件计算 SHA-256，分段写入三个 `RAW_MANIFEST_*.csv`。

结论：

- Journal：从崩溃现场 `S0.7/PUBLISHED` 保持为已发布状态；第二次 resume 的安全证据记录不改变发布结论。
- Evidence：从 `PUBLISH_INTENT/false` 变为 `PUBLISHED/true`，且绑定 digest 与当前 Journal 一致。
- Target：崩溃前、第一次恢复后、第二次恢复后 SHA-256 相同，未重复发布。
- Receipt：三个阶段 SHA-256 相同，未被非必要覆盖。
- Auth Ledger：precheck 始终 1 次，T-08 始终 0 次（本探针在 T-08 前崩溃），无重复认证。

## 7. 第二次 resume 幂等性证据

- 第二次进程退出码：`6`
- 输出：`P0001` 安全码，无秘密、无异常文本
- Evidence：`PUBLISHED/true`，与第一次恢复后一致
- commit_calls：`0`
- commit_events：`0`
- target SHA：与崩溃前一致
- receipt SHA：与崩溃前一致
- precheck 计数：`1`
- T-08 计数：`0`

判定：第二次 resume 无额外副作用，幂等性 PASS。

## 8. 负向探针矩阵

脚本：`probes/AUDIT_NEGATIVE_PROBES.py`

最终矩阵：`evidence/NEG_FINAL/NEGATIVE_PROBE_MATRIX.csv`

原始短路径证据根目录：

```text
C:\Users\ADMINI~1\AppData\Local\Temp\pir005neg_20261130_165344
```

该目录未删除，并位于备份配置已纳入的 `E:/tmp` 临时中间产物范围内。使用短路径的原因是避免 Windows `MAX_PATH=260` 导致证据文件无法写入。

结果：

```text
CASES 18 PASS 18 FAIL 0 VERDICT PASS
```

覆盖：

| 类别 | 结果 |
|---|---|
| Receipt 缺失 | exit 6，Fail-Closed |
| Receipt 自校验失败 | exit 6，Fail-Closed |
| Receipt 与 Journal 不匹配 | exit 6，Fail-Closed |
| Target 缺失 | exit 6，Fail-Closed |
| Target SHA-256 不匹配 / 被替换 | exit 6，Fail-Closed |
| publish_nonce 不匹配 | exit 6，Fail-Closed |
| op 不匹配 | exit 6，Fail-Closed |
| recovery_id 不匹配 | exit 6，Fail-Closed |
| Evidence 内容自校验失败 | exit 6，Fail-Closed |
| Journal 损坏 | exit 6，Fail-Closed |
| 缺少 intent | exit 6，Fail-Closed |
| 非法 publish_state | exit 6，Fail-Closed |
| 历史 P4 现场 | exit 6，Fail-Closed |
| 恢复认证失败 | exit 6，Fail-Closed |
| Evidence 持久化失败 | exit 6，Fail-Closed |
| Evidence 持久化后二次硬崩溃 | 77 -> 0，只补做未完成流程 |
| 锁校验失败 | 直接调用 `55P03` Fail-Closed |
| 五向一致性失败 | 直接调用 `P0001` Fail-Closed |

全部 18 项均验证：

- 无重复 COMMIT
- 无重复发布
- 无重复 precheck
- 无重复 T-08
- 无秘密泄露
- 原始崩溃字节在独立证据目录保存，未被审计动作破坏

## 9. COMMIT、发布、precheck、T-08 副作用计数

核心正向探针：

| 阶段 | commit_calls | commit_events | precheck | T-08 | target | receipt |
|---|---:|---:|---:|---:|---|---|
| 崩溃进程 | 1 | 1 | 1 | 0 | 原始 | 原始 |
| 第一次 resume | 0 | 0 | 1 | 0 | 未变 | 未变 |
| 第二次 resume | 0 | 0 | 1 | 0 | 未变 | 未变 |

崩溃进程的 1 次 COMMIT 是原始发布操作，不是恢复重复提交；两次 resume 均为 0。

## 10. A-16 / A-21 / SEC-14 审计

详见 `evidence/A16_A21_SEC14_AUDIT.md`。

- A-16 PASS：认证账本按 op 绑定，precheck/T-08 计数精确，账本 digest 与 Journal 绑定；独立探针确认无重复。
- A-21 PASS：Journal 与 Evidence 在 resume 入口只读一次，校验后磁盘变更被忽略；最终一致性复核不重读。
- SEC-14 PASS：生产源码无 `str(exc)`、`repr(exc)`、`repr(conn)`、`traceback`；所有探针输出仅安全码，无合成凭证泄露。

## 11. D21–D24、DL-01 冻结核验

独立重算：

```text
FROZEN 3/3 MATCH
```

对象：

- D-21～D-24 主决策包
- 决策 SHA-256 清单（DL-01）
- D-21 保护脚本

明细见 `evidence/FROZEN_BASELINE_CHECK_AUDIT.csv`。

## 12. 审计过程中的失败与处置（留痕）

审计并非一次成功，以下失败均已诊断、留痕，且最终结论只采用修正后的独立结果：

1. 核心探针第一次把现场目录放在长审计路径下，rotate 进程返回 `P0001` 且未命中崩溃点；原因是 Windows 路径长度超过 `MAX_PATH=260`。处置：改用短临时目录创建现场，恢复仍在原目录原路径执行。
2. 核心探针首版把 receipt 文件 SHA 与 Journal 中的 receipt binding digest 混为一谈，导致 `receipt_match=False`；审计断言有误，文档与源码无误。处置：改为比较 `PublishReceipt.content_sha256` 与 `journal.publish_receipt_sha256`。
3. 核心探针首版把原始 rotate 的 1 次 COMMIT 误判为重复；审计断言有误。处置：区分原始发布 COMMIT 与恢复阶段 COMMIT。
4. 负向探针首版在故意篡改 receipt/target 后仍用篡改前基线比较，导致 6 项假 FAIL；审计断言有误。处置：改为使用篡改后、resume 前的基线。
5. 负向探针首版 `LockSession` 构造参数错误导致 `TypeError`；审计探针有误。处置：改为无连接未持锁对象，得到 `55P03`。
6. 负向探针把“二次硬崩溃进程的 77”误作为恢复结果；审计断言有误。处置：改用后续 resume 的退出码判定恢复。

所有失败均为审计脚本/路径问题，未修改生产源码或生产测试。

## 13. NOT TESTED

本轮明确未测试：

- 真实 PostgreSQL
- psycopg2
- 真实 COMMIT 不确定结果
- 真实 T-08
- 真实凭证生成与发布
- Windows/NTFS 物理断电
- 进程强杀后的物理磁盘持久化顺序
- 目录元数据持久化
- 生产环境

## 14. 最终结论

核心验收 10 项全部成立：

1. 合法 `Journal=S0.7/PUBLISHED`、`Evidence=PUBLISH_INTENT/false` 现场可被解析：PASS
2. 非法状态组合仍拒绝：PASS
3. 恢复前完整验证 Receipt、Target、Journal、Evidence 绑定：PASS
4. 真正独立进程硬崩溃后可在原目录恢复：PASS
5. Evidence 完成幂等重绑定：PASS
6. 第二次 resume 无额外副作用：PASS
7. 18 项负向现场全部 Fail-Closed：PASS
8. A-16、A-21、SEC-14 无回归：PASS
9. D21–D24、DL-01 冻结文件无变化：PASS
10. 118 项离线回归全部通过：PASS

```text
INDEPENDENT AUDIT PASS
```

REPAIR005 已关闭 PIR004 独立审计发现的 A-P4-01 / A-P4-02 硬崩溃恢复缺陷。可以进入创始人下一步裁决；本审计本身不授权真实 PostgreSQL、真实 T-08、真实凭证发布或生产操作。
