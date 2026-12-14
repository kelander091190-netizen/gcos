# UNKNOWN、失败与恢复场景分析

**任务：** `GCOS-MIGRATION-LEDGER-ROUNDTRIP-INDEPENDENT-AUDIT-001`  
**结论：** `PARTIAL — 同 id/direction 能阻断，但 UNKNOWN 可被二次 finish 改写，全局停止依赖流程而非结构`

---

## 1. 分析范围

本分析只基于：

- `infrastructure/db/postgres_migration_ledger_control.sql`
- `RT_MIGRATION_HARNESS.py`
- `postgres_migration_ledger_execution_plan.md`
- 既有隔离环境日志

本轮没有制造新的 UNKNOWN，没有连接数据库，没有执行恢复函数。

---

## 2. 状态定义

控制 SQL `:77-97`：

```text
attempt_status: ATTEMPTING | SUCCEEDED | FAILED | UNKNOWN
transaction_result: UNKNOWN | COMMITTED | ROLLED_BACK
```

`:82-87` 的 DEFAULT 是保守的：

```text
attempt_status 默认 ATTEMPTING
transaction_result 默认 UNKNOWN
```

---

## 3. 正常失败路径

`RT_MIGRATION_HARNESS.py:239-254`：

1. Migration 事务内异常；
2. `conn.rollback()`；
3. 用独立 autocommit 连接调用 `attempt_finish(..., 'FAILED', sqlstate, message, evidence)`；
4. 抛出给调用方，harness 循环停止。

控制 SQL `:407-420`：

```sql
ELSIF p_outcome = 'FAILED' THEN
  IF EXISTS (APPLIED row matching id/direction/sha) THEN
    RAISE EXCEPTION 'MIGRATION_OUTCOME_INCONSISTENT ...';
  END IF;
  v_new_status := 'FAILED';
  v_new_txn_result := 'ROLLED_BACK';
```

结论：明确失败能被识别为 FAILED，且不能与 APPLIED 行共存。PASS。

---

## 4. 明确成功路径

`RT_MIGRATION_HARNESS.py:226-268`：

1. `assert_allowed`；
2. 执行 Migration SQL；
3. `mark_applied`；
4. `COMMIT`；
5. 独立连接 `attempt_finish(..., 'SUCCEEDED', ...)`。

控制 SQL `:393-406`：

```sql
IF p_outcome = 'SUCCEEDED' THEN
  IF NOT EXISTS (APPLIED row matching id/direction/sha) THEN
    RAISE EXCEPTION 'MIGRATION_OUTCOME_INCONSISTENT ...';
  END IF;
  v_new_status := 'SUCCEEDED';
  v_new_txn_result := 'COMMITTED';
```

结论：明确成功必须有 APPLIED 行。PASS。

---

## 5. UNKNOWN 路径

### 5.1 设计规则

`postgres_migration_ledger_control.sql:18-20,37-38`：

```text
Any terminal attempt with status UNKNOWN blocks all further attempts
for that migration id/direction until founder-authorized human resolution.
...
If step C records UNKNOWN, stop. Do not retry. Only a separately
authorized human review may call gcos_migration_attempt_resolve(...).
```

`postgres_migration_ledger_execution_plan.md:173-193` 要求：

- 不得自动重试；
- 不得自动 Down；
- 不得跳过；
- 不得启动后续 Migration；
- 创始人授权人工检查后才能 resolve。

### 5.2 结构强制的部分

`gcos_migration_assert_no_unknown_attempt()`，控制 SQL `:105-125`：

```sql
IF EXISTS (
  SELECT 1 FROM gcos_migration_attempt a
   WHERE a.migration_id = p_migration_id
     AND a.direction = p_direction
     AND a.attempt_status = 'UNKNOWN'
) THEN
  RAISE EXCEPTION 'MIGRATION_OUTCOME_UNKNOWN ...';
END IF;
```

`assert_allowed()` 与 `attempt_begin()` 都会调用它。

结论：同一 `(migration_id, direction)` 的 UNKNOWN 会阻断新 attempt。PASS（局部）。

### 5.3 结构不强制的部分

**问题 1：全局停止未结构实现。**  
该函数只查同一个 `migration_id/direction`。如果调用方在 Migration A 处于 UNKNOWN 后继续处理 Migration B，账本不会自动阻断。停止全部后续 Migration 是流程要求，不是数据库约束。

**问题 2：UNKNOWN 可被 `attempt_finish` 二次改写。**  
控制 SQL `:382-386`：

```sql
SELECT * INTO v_attempt
  FROM public.gcos_migration_attempt
 WHERE attempt_id = p_attempt_id
   AND attempt_status IN ('ATTEMPTING','UNKNOWN')
 FOR UPDATE;
```

后续 `:407-424` 允许 `FAILED`，`:393-406` 允许 `SUCCEEDED`。因此，调用方只需再次调用 `attempt_finish()` 就能把 UNKNOWN 改成 SUCCEEDED/FAILED，不需要 `resolution_evidence_ref`、不需要 `resolved_by`、不需要 `attempt_resolve()`。

这会使：

```text
MIGRATION_OUTCOME_UNKNOWN（阻断） → 二次 attempt_finish → SUCCEEDED/FAILED（解阻）
```

成为绕过创始人授权恢复的通道。

结论：UNKNOWN 不会被自动推断为成功或失败，但可以被人为调用二次 finish 改写。FAIL（P1）。

---

## 6. 人工恢复路径

`gcos_migration_attempt_resolve()`，控制 SQL `:439-509`：

- 只允许从 `UNKNOWN` 解析；
- 只能解析为 `SUCCEEDED` 或 `FAILED`；
- 要求 `p_resolution_evidence` 非空；
- SUCCEEDED 必须有匹配 APPLIED 行；
- FAILED 必须无匹配 APPLIED 行；
- 写入 `resolved_by`、`resolved_at`、`resolution_evidence_ref`。

结构一致性：PASS。  
授权可审计性：PARTIAL。因为数据库只验证“非空字符串”，不验证：

- 证据文件是否真实存在；
- 证据是否由创始人签发；
- 授权范围是否覆盖该 attempt；
- 解析人是否具备独立授权角色。

这些仍依赖流程与外部审计。

---

## 7. 场景矩阵

| 场景 | 当前结构行为 | 是否安全 | 分级 |
|---|---|---|---|
| Connection lost，结果未知，finish(UNKNOWN) | UNKNOWN 写入，`finished_at=NULL` | 部分安全 | — |
| 同 id/direction 再次 attempt_begin | 被 `MIGRATION_OUTCOME_UNKNOWN` 阻断 | 是 | PASS |
| 不同 migration_id 继续 attempt_begin | 不被账本阻断 | 否 | P1 |
| 自动重试同 attempt | 被阻断 | 是 | PASS |
| 自动 Down | 账本无全局阻断；流程要求禁止 | 否 | P1 |
| 二次 `attempt_finish(SUCCEEDED)` | 可把 UNKNOWN 改 SUCCEEDED，无需 resolve 证据 | 否 | P1 |
| `attempt_resolve(SUCCEEDED)` 无 APPLIED 行 | 抛 `MIGRATION_RESOLUTION_INCONSISTENT` | 是 | PASS |
| `attempt_resolve(FAILED)` 有 APPLIED 行 | 抛 `MIGRATION_RESOLUTION_INCONSISTENT` | 是 | PASS |
| resolve 证据为空 | 抛 `MIGRATION_RESOLUTION_EVIDENCE_REQUIRED` | 部分 | P2 |
| resolve 证据为任意非空字符串 | 接受 | 否 | P2 |
| SHA 不匹配注册表 | `MIGRATION_SHA_MISMATCH` | 是 | PASS |
| 重复 Migration（同 id 同方向） | `MIGRATION_ALREADY_APPLIED` | 是 | PASS |
| 非法顺序 0009 after 0010 | `MIGRATION_REPLAY_FORBIDDEN_AFTER_0010` | 是 | PASS |
| 合法 DOWN after UP | 被方向盲 APPLIED 检查阻断 | 否 | P0 |

---

## 8. 最小修复要求

1. `attempt_finish()` 的 SELECT 条件改为只允许 `ATTEMPTING`；UNKNOWN 只能由 `attempt_resolve()` 改终态。
2. 增加全局 UNKNOWN 门禁：存在任何未解析 UNKNOWN 时，所有新 `attempt_begin()` 均阻断，或由执行器层实现同等等价的 fail-closed，并由测试证明。
3. `attempt_resolve()` 增加授权证据文件存在性/签名或至少强制 `resolution_evidence_ref` 指向已归档文件。
4. 修复方向盲 APPLIED 检查，否则 UNKNOWN 解析后的 DOWN 仍无法执行。
5. 在隔离库重跑包括 UNKNOWN、FAILED、重试、恢复、DOWN、重升的完整矩阵，并保留 attempt/APPLIED 原始行证据。

未完成以上修复前，UNKNOWN 只能表述为“局部 fail-closed”，不能表述为“完整安全恢复已验证”。
