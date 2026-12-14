# 故障与恢复方案

**任务：** `GCOS-MIGRATION-LEDGER-ROUNDTRIP-PHASE-B-AUTHORIZATION-PACKAGE-001`  
**适用前提：** 仅在创始人明确授权 Phase B 且 C1–C7 全部满足后执行  
**总原则：**

```text
STOP FIRST — 不自动重试
NEVER AUTO-DOWN — 不自动反向 Migration
NEVER SKIP — 不跳过失败步骤
NEVER FABRICATE — 不伪造 APPLIED / SUCCEEDED / 证据
NEVER PRODUCTION FALLBACK — 不切换生产库
MANUAL RECOVERY ONLY — 所有恢复需人工决策并留证
```

---

## 0. 执行前必备证据

任一缺失即 `STOP — BLOCKED`：

| 项 | 证据 |
|---|---|
| 隔离身份 | 容器 `gcos-mvp05-s2-pg16-test`、`127.0.0.1:55432`、非生产库名、独立卷、无公网 |
| 目标库 | 创始人明确指定的单一库名 |
| 备份 | 执行前逻辑备份完成、可读取、恢复抽样 PASS |
| V2 表状态 | 只读确认无冲突；旧 APPLIED 冲突已按显式规则处理 |
| 执行入口 | 仅 `scripts/migration_ledger_executor_v2.py` |
| 门禁 | `GCOS_PHASE_B_AUTHORIZED=1` 仅在授权后设置 |
| 冻结 SHA | successor V2 `a1ee16ca...09c62c2`、legacy `f2bab425...28621` 未变 |

---

## 1. UP 中途失败

**触发：** 任一 UP step 返回非零退出、SQLSTATE 异常、结构断言失败。

**停止条件：**
```text
STEP_FAILED: <migration_id>:UP
后续所有 step 不执行
不得自动 Down 已成功步骤
不得跳过失败步骤继续
```

**证据要求：**
- 完整执行日志（step、migration_id、direction、attempt_id、时间、退出码）。
- 失败 SQL 片段与 SQLSTATE；不得包含秘密。
- 当前 `gcos_migration_current_v2` / `applied_v2` / `attempt_v2` 只读快照。
- 结构只读快照（表/函数/约束/RLS/ACL）。
- 执行前备份引用。

**人工恢复：**
1. 判定失败发生在账本写入前还是结构执行中。
2. 若账本为 `ATTEMPTING` 且结构无变更：经人工确认后按 V2 受控规则终态化为 FAILED，不伪造 APPLIED。
3. 若结构部分变更：停止，使用执行前备份恢复到隔离测试库；不得在原库盲目补跑。
4. 修复必须在新授权/新决策记录下进行，且重新计算文件 SHA。
5. 若涉及冻结 Migration，提交 Decision Request，不自行改文件。

---

## 2. DOWN 中途失败

**触发：** 任一 DOWN step 返回非零退出或 fail-closed 断言，例如：
- `0014a` 先决条件不满足；
- `0022` `BRIDGE_QUOTE_NULL_ROWS_PRESENT`；
- `0013_patch` 顺序错位；
- `0015` `SECURITY_DOWN_AUTOMATIC_ROLLBACK_FORBIDDEN`。

**停止条件：**
```text
DOWN_STEP_FAILED: <migration_id>:DOWN
剩余 DOWN step 不执行
禁止跳过 0015 Down
禁止手工 DROP 绕过 D-13
```

**证据要求：**
- 失败步骤前置断言原文与 SQLSTATE。
- 当前 live 行计数证据（quote/anchor/attempt/bridge/cart 等），只读。
- 账本状态快照与 attempt_id。
- owner/ACL/RLS 前后快照。

**人工恢复：**
1. `0015` 失败属于设计预期：保持其 UP 状态，不自动回滚；只在创始人单独授权下由 DBA 人工执行受控恢复并重跑 G12。
2. `0022` NULL quote_id 行存在：停止，禁止删行或伪造 binding；提交数据处置决策。
3. `0014a/0014` 顺序错误：按备份恢复后从 T0 重来，不得原地补跑。
4. `0013_patch` 顺序错误：恢复后按正确 DOWN 逆序重跑。
5. 任何 DROP TABLE 类失败：优先逻辑备份恢复，不手工删残留对象。

---

## 3. 数据库连接中断

**触发：** 连接断开、事务中止、执行器失去响应。

**停止条件：**
```text
CONNECTION_LOST: STOP
不得重连后续写
不得推断前一步成功或失败
```

**证据要求：**
- 客户端日志时间戳与最后成功 step。
- 服务端日志（如可获得）与连接终止原因，不含秘密。
- 重新连接后只读查询账本与结构状态。

**人工恢复：**
1. 将中断时的 attempt 视为潜在 `UNKNOWN`，不得自动 finish。
2. 只读重建已完成 step 清单：以账本 APPLIED 行 + 结构证据为准。
3. 若证据一致且无 UNKNOWN，按受控流程从下一 step 继续需新授权确认。
4. 若账本与结构不一致，停止并按场景 7 处理。
5. 不因超时推断成功或失败（D-4 等价原则）。

---

## 4. UNKNOWN

**触发：** 任一 `attempt_status='UNKNOWN'` 出现，或连接中断状态无法判定。

**停止条件：**
```text
MIGRATION_UNKNOWN_GLOBAL_BLOCK
所有新 attempt 被阻断
attempt_finish_v2 不得改写 UNKNOWN
```

**证据要求：**
- attempt_id、migration_id、direction、begin/finish 时间。
- 可验证的外部证据引用，长度 ≥8。
- 证据 SHA-256，小写 hex(64)。
- 与 APPLIED 历史一致的解析结果。

**人工恢复：**
1. 只读收集结构证据与账本证据。
2. 由授权人员判定实际结果：APPLIED / NOT APPLIED / PARTIAL。
3. 调用 `public.gcos_migration_attempt_resolve_v2(...)`，提供证据引用与证据 SHA。
4. 若无法判定，保持 UNKNOWN，禁止继续；必要时用执行前备份恢复整个隔离库。
5. 禁止删除 UNKNOWN 行、禁止直接 UPDATE 状态。

---

## 5. SHA 不匹配

**触发：** 任一 UP/DOWN 文件实算 SHA 与 V2 registry `expected_sha256` 不一致。

**停止条件：**
```text
MIGRATION_SHA_MISMATCH: <file>
所有 Migration 执行停止
```

**证据要求：**
- 文件路径、expected_sha256、actual_sha256。
- 期望来源：successor V2 registry。
- 磁盘文件读时快照；不修改文件。

**人工恢复：**
1. 不执行该 Migration。
2. 核对是否引用旧 SHA 口径（例如 `0014a` 历史 `d5300855...` 已被 `adf51a93...` 替代）。
3. 若文件确被改动，提交 Decision Request；不得自行恢复或重冻结。
4. 若属工具/路径错误，修正后重新跑 `verify-migration-ledger-v2.py`，必须 11/11 PASS 再继续。

---

## 6. 重复执行

**触发：** 同一 `(migration_id, direction)` 再次 attempt；或 DOWN 在无 UP 时被请求；或 0010 后重放 0009。

**停止条件：**
```text
MIGRATION_SAME_DIRECTION_REPLAY
MIGRATION_DOWN_PRECONDITION_FAILED
MIGRATION_REPLAY_FORBIDDEN_AFTER_0010
```

**证据要求：**
- 请求 step、当前 `gcos_migration_current_v2`、generation。
- 既有 APPLIED 历史行。

**人工恢复：**
1. 不重复执行、不改 generation。
2. 若重复请求来自脚本错误，修正调用顺序后从检查点继续。
3. 若状态已异常，停止并按场景 7 处理。
4. 0009/0010 的顺序异常必须按 V2 防重放规则处理，不手工 DROP/重建函数签名。

---

## 7. 结构与账本不一致

**触发：** APPLIED 声称成功但结构对象缺失；或结构存在但账本无 APPLIED；或 generation 与方向不匹配。

**停止条件：**
```text
STRUCTURE_LEDGER_DIVERGENCE: STOP
不得补账本、不得删结构、不得推断
```

**证据要求：**
- 账本只读快照（current/applied/attempt）。
- 结构只读快照（对象清单、owner/ACL/RLS、约束）。
- 两者逐项差异表。
- 执行前备份引用。

**人工恢复：**
1. 判定 divergence 范围：单步或多步。
2. 不补写账本行；不手工删除结构对象。
3. 优先用执行前备份恢复隔离库到 T0，再重新执行完整 roundtrip。
4. 若恢复不可行，提交创始人决策，不自行修复。
5. 旧 APPLIED 行只允许通过 `gcos_migration_import_legacy_applied_v2()` 显式导入，且遇冲突 STOP。

---

## 8. Roundtrip 后结构校验失败

**触发：** T3（再次 UP 后）结构/安全验收未通过，例如对象数、DEF-30/ACL、G12、RLS、finalize 签名或 intent 白名单异常。

**停止条件：**
```text
POST_ROUNDTRIP_STRUCTURE_VERIFY_FAILED
不得宣称 roundtrip PASS
不得进入生产或商业发布
```

**证据要求：**
- T1/T2/T3 三阶段结构快照与差异。
- 账本三阶段快照（24/48/72）。
- 安全验收日志（DEF-30 / G12 / RLS / ACL）。
- 执行入口与 registry 来源证明。

**人工恢复：**
1. 标记为 `ROUNDTRIP FAILED`，保留全部日志与快照。
2. 判定是结构回滚缺陷、账本缺陷还是验收脚本缺陷。
3. 若为 Migration 文件缺陷：提交 Decision Request；冻结文件不得自行改。
4. 若为目标库污染：使用执行前备份恢复，重跑需新授权。
5. 若为验收脚本缺陷：修正脚本后重新验收，但不得修改历史日志。

---

## 9. 收尾规则

```text
任何停止事件都必须生成 STOP_RECORD.md 或同等日志条目。
STOP_RECORD 至少包含：时间、step、migration_id、direction、attempt_id、停止码、证据路径、人工决策栏。
未获新授权不得从 STOP_RECORD 自动恢复。
真实 roundtrip 成功前，COMMERCIAL RELEASE: NOT READY。
PHASE B REAL DATABASE ROUNDTRIP: NOT AUTHORIZED
```
