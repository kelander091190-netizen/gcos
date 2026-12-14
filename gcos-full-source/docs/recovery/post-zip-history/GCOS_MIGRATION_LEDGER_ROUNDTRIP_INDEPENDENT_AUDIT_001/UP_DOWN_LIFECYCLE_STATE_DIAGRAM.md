# UP / DOWN 生命周期状态图

**任务：** `GCOS-MIGRATION-LEDGER-ROUNDTRIP-INDEPENDENT-AUDIT-001`  
**性质：** 独立只读审计产物；不表示已实施修复

---

## 1. 当前设计意图（控制文件注释）

```mermaid
stateDiagram-v2
    [*] --> UNREGISTERED
    UNREGISTERED --> ATTEMPTING: attempt_begin
    ATTEMPTING --> APPLIED: mark_applied + COMMIT
    ATTEMPTING --> FAILED: attempt_finish(FAILED)
    ATTEMPTING --> UNKNOWN: attempt_finish(UNKNOWN)
    UNKNOWN --> SUCCEEDED: attempt_resolve(SUCCEEDED)
    UNKNOWN --> FAILED: attempt_resolve(FAILED)
    APPLIED --> [*]
    FAILED --> [*]
    SUCCEEDED --> [*]
```

设计意图来自 `postgres_migration_ledger_control.sql:29-38`：

```text
attempt_begin → assert_allowed → migration SQL → mark_applied → attempt_finish
UNKNOWN → stop → founder-authorized attempt_resolve
```

---

## 2. 当前真实实现（方向盲状态）

```mermaid
stateDiagram-v2
    [*] --> UNREGISTERED
    UNREGISTERED --> ATTEMPTING: attempt_begin(migration_id, direction)
    ATTEMPTING --> APPLIED_UP: mark_applied(UP)
    ATTEMPTING --> FAILED: attempt_finish(FAILED)
    ATTEMPTING --> UNKNOWN: attempt_finish(UNKNOWN)
    UNKNOWN --> SUCCEEDED: attempt_finish(SUCCEEDED) 可绕过 attempt_resolve
    UNKNOWN --> FAILED: attempt_finish(FAILED) 可绕过 attempt_resolve
    UNKNOWN --> SUCCEEDED: attempt_resolve(SUCCEEDED)
    UNKNOWN --> FAILED: attempt_resolve(FAILED)
    APPLIED_UP --> BLOCKED_DOWN: attempt_begin(DOWN) 方向盲查 APPLIED
    BLOCKED_DOWN --> APPLIED_UP: 账本内无合法转换
    APPLIED_UP --> OUT_OF_BAND_DOWN: RT_DOWN_STRUCTURAL.py 直接执行 SQL
    OUT_OF_BAND_DOWN --> APPLIED_UP: 账本仍保留 UP 行，状态不一致
```

关键断裂点：

| 转换 | 当前结果 | 证据 |
|---|---|---|
| `APPLIED_UP → DOWN attempt` | 阻断：`MIGRATION_SHA_MISMATCH` 或 `MIGRATION_ALREADY_APPLIED` | `MIGRATION_DOWN.log:13`；控制 SQL `:189-203,:267-281` |
| `APPLIED_UP → APPLIED_DOWN` | 不支持：PK 只有 `migration_id` | 控制 SQL `:62` |
| `UNKNOWN → SUCCEEDED/FAILED` | `attempt_finish` 可直接改写；`attempt_resolve` 不是唯一路径 | 控制 SQL `:382-386` |
| `DOWN 结构验证` | 绕过账本直接执行 SQL | `RT_DOWN_STRUCTURAL.py:5-8` |

---

## 3. 目标生命周期（修复后应达到）

```mermaid
stateDiagram-v2
    [*] --> UNREGISTERED
    UNREGISTERED --> ATTEMPTING_UP: attempt_begin(id, UP)
    ATTEMPTING_UP --> APPLIED_UP: mark_applied(id, UP) + COMMIT
    ATTEMPTING_UP --> FAILED_UP: attempt_finish(FAILED)
    ATTEMPTING_UP --> UNKNOWN_UP: attempt_finish(UNKNOWN)

    APPLIED_UP --> ATTEMPTING_DOWN: attempt_begin(id, DOWN) 合法
    ATTEMPTING_DOWN --> APPLIED_DOWN: mark_applied(id, DOWN) + COMMIT
    ATTEMPTING_DOWN --> FAILED_DOWN: attempt_finish(FAILED)
    ATTEMPTING_DOWN --> UNKNOWN_DOWN: attempt_finish(UNKNOWN)

    APPLIED_DOWN --> ATTEMPTING_UP: attempt_begin(id, UP) 合法重升
    UNKNOWN_UP --> RESOLVED: attempt_resolve only
    UNKNOWN_DOWN --> RESOLVED: attempt_resolve only
    RESOLVED --> APPLIED_UP: evidence proves COMMITTED
    RESOLVED --> FAILED: evidence proves ROLLED_BACK
```

目标不变式：

1. APPLIED 状态键必须为 `(migration_id, direction)`。
2. 同方向重复执行必须阻断。
3. 反方向执行必须允许，且必须满足依赖顺序。
4. `attempt_finish` 不得把 UNKNOWN 直接改写为终态。
5. 所有 UNKNOWN 终态必须经 `attempt_resolve`，并留存授权证据。
6. DOWN 必须按 UP 序列的完全逆序执行。

---

## 4. 当前是否能达到目标

```text
UP → DOWN：NO
DOWN → UP：NO
UP → DOWN → UP：NO
UNKNOWN → 安全终态：PARTIAL
账本内 DOWN 登记：NO
```

本图依据当前源码与既有日志绘制。修复尚未授权、尚未实施。
