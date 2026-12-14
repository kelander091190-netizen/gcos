# GCOS P4 发布后 Evidence 恢复协议设计

任务编号：`GCOS-MVP05-S2-CREDGEN-PUBLISH-EVIDENCE-RECOVERY-DESIGN-004`
任务性质：`FOUNDER-AUTHORIZED DESIGN ANALYSIS ONLY（待创始人批准后执行）`
设计对象：`GCOS-MVP05-S2-CREDGEN-COMMIT-PERSISTENCE-REPAIR-003` 独立审计发现的 P4 窗口
最终结论：

```text
DESIGN COMPLETE — READY FOR FOUNDER REVIEW
```

本任务只做只读设计分析。未修改源码、测试、配置、D21–D24、DL-01 或历史证据；未执行恢复、认证、SQL、Migration、Docker；未生成或发布真实凭证。

## 1. 问题定义

P4 窗口：

1. 目标凭证文件 `src5_<op>.cred` 已由 `os.replace()` 成功发布；
2. 进程在 `rebind_recovery_evidence(..., "resume published")` 前崩溃；
3. Journal 为 `S0.5/COMMITTED`；
4. RecoveryEvidence 仍记录 `published=false`；
5. 再次 `resume` 在 `validate_recovery_evidence()` 的 `evidence.published is not published` 处 Fail-Closed。

独立探针证据：`INDEPENDENT_DYNAMIC_PROBE_OUTPUT.txt` 的 P4 段显示 `target_count=1`、`evidence_published=false`、`second_resume_exit=6 P0001`、`commit_calls_after=1`。

目标：在不重复发布、不重复 COMMIT、不绕过认证和恢复校验的前提下，使该状态可验证、可恢复、可收敛。

## 2. 现有发布调用链与写入顺序

### 2.1 `cmd_rotate()` 正常路径

1. `write_journal(S0.3, NOT_STARTED)`：写 Journal。
2. `stage_candidate()`：写临时候选文件 `gcos_credgen_<op>.tmp`。
3. `write_journal(S0.4, COMMITTING)`：写 Journal。
4. `commit_generation()`：数据库提交到 `J+1`。
5. `apply_commit_outcome()`：COMMITTED 分支立即 `write_journal(S0.5, COMMITTED)`。
6. `auth_precheck()`：独立连接认证；`ledger.record_precheck_once()` 写账本。
7. `update_ledger_binding()`：把账本摘要写回 Journal。
8. `publish_candidate()`：`os.replace(tmp, src5_<op>.cred)`；目标出现，tmp 消失。
9. `session.assert_held()`。
10. `ledger.record_t08_attempt_once()` 写账本。
11. `update_ledger_binding()` 写 Journal。
12. `run_t08()`：独立子进程读取目标、校验账本、写 `t08_success`。
13. `update_ledger_binding()` 写 Journal。
14. `ledger.assert_exactly()`。

### 2.2 `cmd_resume()` 恢复路径

1. 读 Journal；若 Evidence 存在则读取一次。
2. `published = target.exists()`。
3. `validate_recovery_evidence()` 检查 Evidence 与 `published` 一致。
4. 读取/校验账本路径和摘要。
5. L1 互斥体、L2 advisory lock、DB state。
6. `committed_db` 分支执行五向一致性；若为 `COMMITTING` 则收敛 Journal 并重绑 Evidence。
7. 必要时执行 precheck。
8. 若 `not published`，执行 `publish_candidate()` 并以 `"resume published"` 重绑 Evidence。P4 断点就在这一步的发布之后、重绑之前。
9. 记录 T08 attempt、运行 T08、记录 T08 success，并在各阶段重绑 Evidence。
10. 成功后账本为 3 行；再次 resume 在 `assert_precheck_once()` 处拒绝。

## 3. 目标文件身份现状

| 属性 | 当前状态 | 证据 |
|---|---|---|
| 操作 ID | 文件名 `src5_<op>.cred` 可由 `parse_op_from_name()` 提取 | `publish_candidate()`、`state.py::parse_op_from_name()` |
| 内容哈希 | **未持久化**。Journal/Evidence 均不记录目标内容摘要 | `state.py::Journal`、`RecoveryEvidence` 字段；Grep 未发现 `target_sha256` |
| 发布身份 | **无独立 receipt/nonce**。只有 Evidence 的 `published` 布尔和 `target` 路径 | `rebind_recovery_evidence()` |
| Evidence `content_sha256` | 是 Evidence 自身 JSON 的自校验摘要，不是目标凭证内容摘要 | `evidence_binding_digest()` |

因此，当前协议仅能靠“文件名含 op”和“目标是否存在”区分文件，无法证明目标内容确实由当前操作发布，也无法发现同路径外部替换。

## 4. 当前 Issue 的结构性原因

`published` 是由 `target.exists()` 直接推导的本地事实；Evidence 是另一个文件。两者不是原子更新：

```text
os.replace(tmp,target)  成功
        ↓ 崩溃
Evidence.published 仍为 false
        ↓
validate_recovery_evidence 发现 boolean 不一致 → Fail-Closed
```

`enter_recovery()` 本身也要求 `existing.published is bool(published)`，因此异常路径无法把“已发布但证据未更新”的状态写入 Evidence。这正是 Fail-Closed 与可恢复性之间的冲突。

## 5. 设计原则

1. **显式恢复**：只允许 `resume --op=<32hex>`，不允许自动续做。
2. **五向一致性先行**：DB 已提交路径必须通过 `five_way_equal()`。
3. **不重复发布**：只要目标存在且身份校验通过，不得再次 `os.replace`。
4. **不重复提交**：committed_db 路径不调用 `commit_generation()`。
5. **不重复认证**：账本仍按 op 全生命周期约束 precheck/t08_attempt/t08_success 各一次。
6. **Evidence 重绑定幂等**：通过“目标状态比较 + 原子替换”实现。
7. **Fail-Closed 优先**：任何身份、内容、摘要、账本不一致均拒绝，不做猜测修复。
8. **不输出敏感值**：目标内容摘要可在内存中计算，但不得日志输出或回显。

## 6. 方案概览

| 方案 | 名称 | 核心思想 | 复杂度 |
|---|---|---|---|
| A | 发布后证据协调（PER） | 不新增状态；resume 时用五向一致性 + 文件名 op + `sha256(candidate_ref)==sha256(target)` 补齐 Evidence | 低-中 |
| B | 发布意图 + 发布回执（PIR） | 新增 `PUBLISH_INTENT/PUBLISHED` 状态、`target_sha256`、`publish_nonce` 与 receipt 文件，恢复时按 receipt 收敛 | 中-高 |

两方案都必须把 Evidence 重绑定写成幂等操作；差异在于“目标文件身份”是临时验证还是持久绑定。

## 7. 方案 A：发布后证据协调（PER）

### 7.1 状态机与转换条件

状态不变：Journal 仍为 `S0.5/COMMITTED`，Evidence 仍为 `published=false/true`。

新增恢复转换 `RECONCILE_PUBLISH`：

```text
S0.5/COMMITTED + evidence.published=false + target.exists()
  ── 显式 resume AND 五向一致 AND Evidence 自校验通过
     AND target 文件名 op 匹配
     AND sha256(target bytes) == sha256(candidate_ref)
     AND ledger.t08_state() ∈ {NO_PRECHECK, NOT_ATTEMPTED}
  → 原子重绑 Evidence: published=true, target=<path>
  → 继续 T08 阶段
```

若 `evidence.published=true` 且 target/path 匹配，视为已协调，直接进入后续阶段。若任一条件不满足，保持 Fail-Closed。

### 7.2 文件与 Evidence 持久化顺序

1. 现有发布顺序不变。
2. 在 resume 中先完成所有门禁。
3. 计算目标摘要与 `candidate_ref` 摘要。
4. 构造 desired Evidence（`published=true`、`target` 路径、同一 `recovery_id`、同一 `journal_sha256`）。
5. 若当前 Evidence 等于 desired：不写。
6. 若当前 Evidence 严格等于 pre-publish 形态：写临时文件 + `os.replace` 原子替换。
7. 继续 T08。

### 7.3 崩溃窗口分析

- 重绑前崩溃：下次 resume 重复校验并重绑；目标已存在，不再次发布。
- 重绑写临时文件时崩溃：原 Evidence 完整，下次 resume 重试。
- `os.replace` 后崩溃：Evidence 已是 desired，下次 resume 正常识别。
- 发布前崩溃：target 不存在，走现有发布路径。
- 外部替换目标：内容摘要不匹配，拒绝。

### 7.4 重复执行分析

- COMMIT：committed_db 分支不调用 `commit_generation()`。
- 发布：`target.exists()` 为真时不调用 `publish_candidate()`。
- 认证：账本三行后 `assert_precheck_once()` 拒绝；`t08_attempt` 后不再重试 T08。

### 7.5 安全风险

- 恢复时必须提供与发布时相同的 `candidate_ref`；若运维无法提供，则无法协调。
- `candidate_ref` 是敏感值；摘要计算必须在内存完成，不写盘、不输出。
- 同内容外部替换无法与合法发布区分。
- 旧 Evidence 的 `journal_sha256` 必须与当前 Journal 一致，否则拒绝。

### 7.6 可用性影响

修复 P4 后，发布后证据重绑前崩溃可通过显式 resume 完成，不再永久 Fail-Closed。对旧 P4 现场仍可恢复，因为无需新增字段。

### 7.7 测试方案

覆盖：P4 崩溃点、连续两次 resume、错误 candidate_ref、目标内容被替换、Evidence 损坏、Evidence 摘要不匹配、账本已有 t08_attempt、无重复 commit/publish/auth、SEC-14 输出仅安全 SQLSTATE。

### 7.8 实施复杂度

低-中。不新增持久化字段，不迁移历史 Journal；但需新增摘要比较、目标内容读取和幂等重绑定逻辑。

## 8. 方案 B：发布意图 + 发布回执（PIR）

### 8.1 状态机与转换条件

新增阶段：

- `S0.6`：PUBLISH_INTENT。
- `S0.7`：PUBLISHED。

新增 Journal 字段：`target_name`、`target_sha256`、`publish_nonce`、`publish_receipt_path`、`publish_receipt_sha256`。

新增 receipt 文件：`gcos_publish_<op>.receipt`，内容包括 op、target、target_sha256、publish_nonce、journal_sha256、recovery_id 和自校验摘要。

关键转换：

```text
S0.5/COMMITTED → S0.6/PUBLISH_INTENT
  条件：COMMIT 成功，tmp 内容摘要已计算，Journal 与 Evidence 已写入 intent

S0.6 + target absent + tmp present → publish + receipt → S0.7
  条件：tmp 摘要 == journal.target_sha256，文件名 op 匹配

S0.6 + target present + receipt absent → 写 receipt → S0.7
  条件：target 摘要 == journal.target_sha256，不重新发布

S0.6 + target present + receipt present → 校验 receipt → S0.7
  条件：receipt 自校验、journal_sha256、op、target_sha256 全部一致

S0.7 + evidence.published=false → 用 receipt 重建 Evidence → 后续 T08
```

### 8.2 文件与 Evidence 持久化顺序

1. 计算 tmp 内容摘要，写入 Journal `S0.6/PUBLISH_INTENT` 并重绑 Evidence。
2. `os.replace(tmp,target)`。
3. 原子写 receipt（临时文件 + replace）。
4. Journal 写 `S0.7/PUBLISHED`，Evidence 重绑 `published=true`。
5. T08 账本与现有流程。

### 8.3 崩溃窗口分析

- intent 前：未发布，resume 可重新走 intent。
- intent 后、replace 前：target 缺失、tmp 存在，可从 tmp 发布一次。
- replace 后、receipt 前：用持久化 `target_sha256` 验证目标，补写 receipt，不重发布。
- receipt 后、journal 前：用 receipt 证明发布完成，推进 S0.7。
- journal 后、evidence 前：用 journal + receipt 重建 Evidence。
- evidence 后、T08 前：账本状态决定 precheck/T08，不重复认证。

### 8.4 重复执行分析

所有转换都以 receipt 和 desired Evidence 为幂等键；重复 resume 只会识别已完成状态并推进，不会重复发布/提交/认证。完成后账本三行仍阻止再次认证。

### 8.5 安全风险

- 新增字段和 receipt 扩大了自校验边界；有写权限的攻击者同时改写目标、Journal、receipt 仍可伪造，这与既有 `content_sha256` 边界一致，不是密码学签名。
- 需要决定旧 Journal 的兼容策略：拒绝或提供方案 A 的兼容路径。
- 新阶段必须加入 `PHASES`、所有状态检查、测试与冻结 SHA 清单。

### 8.6 可用性影响

恢复不依赖 `candidate_ref`，只依赖持久化 receipt 与目标摘要，运维可用性优于方案 A；但需要处理历史状态迁移。

### 8.7 测试方案

覆盖每个崩溃点、目标内容替换、receipt 缺失/损坏/摘要不一致、Journal/Evidence 不匹配、旧 Journal 兼容策略、重复 resume、A-16 账本不变、T08 子进程边界、SEC-14。

### 8.8 实施复杂度

中-高。需要新增状态、字段、文件、校验函数和大量回归测试；但能从根本上回答“目标文件属于当前操作吗”。

## 9. 是否影响 D21–D24 / DL-01 / A-16 / A-21

- D21–D24：不改决策条款、选项、风险接受或签署内容。
- DL-01：不新增/修改决策链接或签署证据。
- A-16：账本路径、op 绑定、precheck/T-08 各一次约束保持不变；方案 B 的 receipt 不替代账本。
- A-21：原有 75 项测试不得削弱；须新增 P4 崩溃点、幂等与内容替换测试。
- D-23 锁协议：不变。
- D-24 两次认证：precheck 与独立 T-08 仍保留，不内部替代。

## 10. 本地文件协议无法彻底解决的原子性问题

两个方案都不能在普通文件系统上把“目标文件、Journal、Evidence、DB”做成单一事务。方案 B 用 intent + receipt 把逻辑窗口缩小并可验证，但仍依赖：

- `os.replace()` 的目录级原子性；
- 文件内容和目录元数据刷新到磁盘的顺序（需要 fsync/FlushFileBuffers，Windows 目录 fsync 需专项验证）；
- 进程强杀/断电时不会留下半写 JSON。

因此，方案 B 可降低风险但无法宣称物理崩溃原子性；真实 NTFS/断电测试保持 NOT TESTED。

## 11. 未解决问题

1. 创始人是否接受新增 `S0.6/S0.7` 持久化状态与 receipt 文件。
2. 历史 P4 现场是否用方案 A 兼容恢复，还是直接 Fail-Closed 并人工处置。
3. `candidate_ref` 摘要在方案 A 中是否允许在内存中计算（D-21 已接受进程内存副本，但需明确）。
4. Windows 下目录 fsync / 持久化顺序的实现和验证方式。
5. receipt 是否纳入 D21 保护脚本或仅纳入 credgen SHA 清单。
6. V3 修复报告中已发现的外部 Markdown 格式化 SHA 不一致，是否先由创始人裁决重定基线。

## 12. NOT TESTED

- 真实 PostgreSQL/psycopg2、真实 COMMIT 不确定结果。
- 真实 T-08 独立进程与真实凭证。
- 真实 Windows/NTFS 断电、进程强杀、磁盘写满。
- 目录 fsync 语义与跨文件持久化顺序。
- 生产环境人工恢复 SOP 与权限边界。
- 外部替换目标文件的攻击者模型边界。

## 13. 推荐方案

推荐 **方案 B（发布意图 + 发布回执）**，理由：

1. 它把“当前操作发布的文件”从文件名推断升级为持久化内容摘要与 receipt 证明，能发现同路径外部替换。
2. 恢复不依赖运维重新提供 `candidate_ref`，可用性更好。
3. 每个崩溃点都有明确的可验证前置状态，重绑定天然幂等。
4. 不改变 D21–D24/DL-01，不削弱 A-16/A-21/D-23/D-24。

建议实施时把方案 A 作为“历史 P4 现场兼容路径”单独评估；若创始人选择最小变更，也可先实施方案 A 作为过渡，但不得声称已获得方案 B 的强文件身份保证。

设计完成，等待创始人决定是否授权第四轮源码修复；不得自行开始实现。
