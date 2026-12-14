# P4 崩溃窗口矩阵

任务：`GCOS-MVP05-S2-CREDGEN-PUBLISH-EVIDENCE-RECOVERY-DESIGN-004`

## 1. 现有流程关键写入点

| 点 | 操作 | 持久化对象 | 失败后可见状态 |
|---|---|---|---|
| W0 | `write_journal(S0.4/COMMITTING)` | Journal | 目标未发布，tmp 存在 |
| W1 | `commit_generation()` | DB | DB 可能已 `op/J+1` |
| W2 | `write_journal(S0.5/COMMITTED)` | Journal | COMMIT 结果已落盘 |
| W3 | `auth_precheck()` / 账本记录 | Ledger | 账本有 precheck |
| W4 | `update_ledger_binding()` | Journal | Journal 绑定账本摘要 |
| W5 | `os.replace(tmp,target)` | 目标凭证文件 | 目标存在，tmp 消失 |
| W6 | `rebind_recovery_evidence("resume published")` | Evidence | **P4 窗口** |
| W7 | `ledger.record_t08_attempt_once()` | Ledger | 账本有 t08_attempt |
| W8 | `run_t08()` | Ledger | 账本有 t08_success |
| W9 | final `update_ledger_binding()` | Journal | 账本三行完成 |

P4 发生在 W5 成功、W6 之前。独立探针实测：target=1、Journal=S0.5/COMMITTED、Evidence.published=false、第二次 resume exit 6 P0001、commit_calls=1。

## 2. 当前协议行为

| 窗口 | 当前结果 | 安全性 | 可恢复性 |
|---|---|---|---|
| W1 后 W2 前 | DB 已提交，Journal COMMITTING；resume 可五向收敛 | 安全 | 可恢复（第三轮已修） |
| W2 后 W3 前 | Journal COMMITTED，账本未 precheck | 安全 | 可恢复 |
| W5 后 W6 前 | 目标存在，Evidence 仍 `published=false` | 安全：不重复提交/发布 | **不可恢复，Fail-Closed** |
| W6 后 W7 前 | Evidence `published=true`，账本未 attempt | 安全 | 可恢复 |
| W7 后 W8 前 | 账本 ATTEMPTED | 安全，不再重试 T08 | 需人工处置；A-16 要求 |

## 3. 方案 A：发布后证据协调（PER）

| 窗口 | 检测 | 恢复动作 | 是否重复发布 | 是否重复 COMMIT | 备注 |
|---|---|---|---|---|---|
| W5 后 W6 前 | target 存在、Evidence false、五向一致、文件名 op 匹配、`sha256(target)==sha256(candidate_ref)`、账本非 ATTEMPTED/SUCCEEDED | 原子重绑 Evidence 为 published=true，继续 T08 | 否 | 否 | 不新增持久化字段 |
| 重绑写临时文件崩溃 | 原 Evidence 仍完整 | 下次 resume 重试 | 否 | 否 | 需原子 replace |
| 重绑 replace 后崩溃 | Evidence true | 正常继续 | 否 | 否 | 幂等 |
| 目标被外部替换 | 内容摘要不匹配 | Fail-Closed | 否 | 否 | 同内容替换不可区分 |
| Evidence 损坏/摘要不符 | 自校验或 journal digest 失败 | Fail-Closed | 否 | 否 | 不猜测修复 |

## 4. 方案 B：发布意图 + 发布回执（PIR）

| 窗口 | 可见状态 | 检测 | 恢复动作 | 是否重复发布 | 是否重复 COMMIT |
|---|---|---|---|---|---|
| W2 后 intent 前 | S0.5/COMMITTED、tmp 存在、target 不存在 | target 缺失 | 进入 S0.6，写 intent | 否 | 否 |
| intent 后 replace 前 | S0.6、target 不存在、tmp 存在、tmp 摘要匹配 | Journal.target_sha256 | 从 tmp 发布一次，写 receipt | 否 | 否 |
| replace 后 receipt 前 | S0.6、target 存在、receipt 不存在 | target 摘要 == Journal.target_sha256 | 补写 receipt，推进 S0.7 | 否 | 否 |
| receipt 后 journal 前 | S0.6、receipt 存在 | receipt 自校验 + journal_sha256 + op + target_sha256 | 推进 S0.7 | 否 | 否 |
| journal 后 evidence 前 | S0.7、Evidence published=false | S0.7 + receipt | 重建 Evidence published=true | 否 | 否 |
| Evidence 后 T08 前 | Evidence true、账本按状态 | 账本三态 | 按 A-16 完成或 Fail-Closed | 否 | 否 |
| receipt 损坏/缺失且目标存在 | 无法证明发布身份 | Fail-Closed | 人工处置 | 否 | 否 |
| 目标内容被替换 | target_sha256 不匹配 | Fail-Closed | 人工处置 | 否 | 否 |

## 5. 崩溃窗口对比结论

- 当前协议：W5→W6 是“安全但不可恢复”的硬失败。
- 方案 A：消除 W5→W6 的不可恢复性，但依赖恢复时提供正确 `candidate_ref`，不持久化目标身份。
- 方案 B：把发布拆为 intent、replace、receipt、journal、evidence 五个可验证阶段；任一点崩溃均有明确恢复动作或 Fail-Closed 条件；可持久化证明目标属于当前 op。
- 两方案均不能把 DB、Journal、目标文件、Evidence 做成单一原子事务；物理断电/强杀持久性必须单独测试。
