# 主键、唯一约束与断言逻辑核对结果

**任务：** `GCOS-MIGRATION-LEDGER-ROUNDTRIP-INDEPENDENT-AUDIT-001`  
**结论：** `FAIL — 状态键方向盲；断言逻辑把合法 DOWN 当成重复执行阻断`

---

## 1. 核对对象

| 对象 | 文件 | SHA-256 |
|---|---|---|
| Ledger 控制 SQL | `infrastructure/db/postgres_migration_ledger_control.sql` | `f2bab4253e85d3d018147bfa5ba44b0bbdc1525bd0a75d938747e64ba3d28621` |
| 静态/shell 校验器 | `scripts/verify-migration-ledger.mjs` | `474bd0e144b7bb5adab0d37a82f08056f38b76c60d5e675fe23171edf60a1a96` |
| 导出 ledger 视图 | `docs/MIGRATION_EXECUTION_LEDGER.md` | `4346854398ad7f4fb0b1bb446ce7a945a29d82924450286eecc1fcf595e86fc6` |
| 运行 harness | `RT_MIGRATION_HARNESS.py` | `90a5edb68cfb8b9b293c2eddd00d4f9804a3dfe3123459e986f557f51f00ebf7` |

本轮未连接数据库，所有结构结论来自当前工作区文件静态解析。

---

## 2. `gcos_migration_sha_registry`

### 2.1 定义

`postgres_migration_ledger_control.sql:45-55`：

```sql
CREATE TABLE IF NOT EXISTS public.gcos_migration_sha_registry (
  migration_key   TEXT        PRIMARY KEY,
  migration_id    TEXT        NOT NULL,
  direction       TEXT        NOT NULL CHECK (direction IN ('UP','DOWN')),
  file_rel        TEXT        NOT NULL,
  expected_sha256 CHAR(64)    NOT NULL CHECK (expected_sha256 ~ '^[0-9a-f]{64}$'),
  step_order      INTEGER     NOT NULL,
  enabled         BOOLEAN     NOT NULL DEFAULT TRUE,
  CHECK (migration_key = migration_id || ':' || direction),
  UNIQUE (direction, step_order)
);
```

### 2.2 核对结果

| 检查项 | 结果 | 证据 |
|---|---|---|
| `migration_key` 主键 | PASS | `:46` |
| `migration_key = migration_id || ':' || direction` | PASS | `:53` |
| `UNIQUE(direction, step_order)` | PASS | `:54` |
| 当前 48 行无重复 key | PASS | `AUDIT_VERIFY_FINAL.log` |
| 当前 48 行无 step 冲突 | PASS | `AUDIT_VERIFY_FINAL.log` |
| 历史 step 冲突 | FAIL（P2） | `MIGRATION_0021_UP.log:12-13` |
| seed 覆盖 0001–0022 | FAIL（P1） | control seed `:514-581` 仅到 0015；harness `:160-193` 负责 0016–0022 |

结论：registry 表结构本身可用，但注册来源分裂，且 `step_order` 数值语义错误。

---

## 3. `gcos_migration_applied`

### 3.1 定义

`postgres_migration_ledger_control.sql:61-71`：

```sql
CREATE TABLE IF NOT EXISTS public.gcos_migration_applied (
  migration_id       TEXT        PRIMARY KEY,
  direction          TEXT        NOT NULL CHECK (direction IN ('UP','DOWN')),
  ...
  transaction_result TEXT        NOT NULL DEFAULT 'COMMITTED'
                                 CHECK (transaction_result = 'COMMITTED'),
  ...
);
```

### 3.2 核对结果

| 检查项 | 结果 | 说明 |
|---|---|---|
| `migration_id` 主键 | FAIL（P0） | 方向不参与唯一身份，UP 与 DOWN 不能并存 |
| `(migration_id, direction)` 唯一 | FAIL（P0） | 不存在 |
| `transaction_result = 'COMMITTED'` | PASS | 语义为已提交状态表 |
| `mark_applied` 同事务写入 | PASS（设计层） | `:351-356` 在 Migration 事务内 INSERT |
| 回滚后不留 APPLIED 行 | PASS（设计层） | 与 Migration 同事务，前提是不触发方向盲门禁 |

结论：这是 full roundtrip 的首要结构性阻断。

---

## 4. `gcos_migration_attempt`

### 4.1 定义

`postgres_migration_ledger_control.sql:77-97`：

```sql
attempt_status TEXT NOT NULL DEFAULT 'ATTEMPTING'
  CHECK (attempt_status IN ('ATTEMPTING','SUCCEEDED','FAILED','UNKNOWN')),
transaction_result TEXT NOT NULL DEFAULT 'UNKNOWN'
  CHECK (transaction_result IN ('UNKNOWN','COMMITTED','ROLLED_BACK')),
...
resolved_by TEXT,
resolved_at TIMESTAMPTZ,
resolution_evidence_ref TEXT
```

### 4.2 核对结果

| 检查项 | 结果 | 证据/说明 |
|---|---|---|
| attempt 与 Migration 事务分离 | PASS（设计层） | 外部连接 begin/finish |
| UNKNOWN 是合法状态 | PASS | `:82-84` |
| `attempt_status IN ('ATTEMPTING','UNKNOWN')` 可被 finish | FAIL（P1） | `:385` 允许 UNKNOWN 二次改写 |
| `finished_at` 对 UNKNOWN 为 NULL | PASS | `:429` |
| `attempt_resolve` 限定 UNKNOWN | PASS | `:461-470` |
| resolve SUCCEEDED 必须有 APPLIED 行 | PASS | `:472-482` |
| resolve FAILED 必须无 APPLIED 行 | PASS | `:484-495` |
| resolve 证据仅为非空字符串 | FAIL（P2） | `:456-459` |
| 全局 UNKNOWN 阻断 | FAIL（P1） | `assert_no_unknown_attempt` 仅按 id+direction 过滤 |

---

## 5. `gcos_migration_assert_allowed()`

### 5.1 关键逻辑

`postgres_migration_ledger_control.sql:171-244`，关键片段：

```sql
v_file_rel := public.gcos_migration_validate_registry(...);
PERFORM public.gcos_migration_assert_no_unknown_attempt(...);

SELECT a.file_sha256
  INTO v_applied_sha
  FROM public.gcos_migration_applied a
 WHERE a.migration_id = p_migration_id;          -- 无 direction 条件

IF FOUND THEN
  IF v_applied_sha <> p_file_sha256 THEN
    RAISE EXCEPTION 'MIGRATION_SHA_MISMATCH ...';
  END IF;
  RAISE EXCEPTION 'MIGRATION_ALREADY_APPLIED ...';
END IF;
```

### 5.2 核对结果

| 场景 | 当前行为 | 期望行为 | 结论 |
|---|---|---|---|
| 同 migration_id 同方向重复 UP | BLOCK | BLOCK | PASS |
| 同 migration_id 同 SHA 重放 | BLOCK | BLOCK | PASS |
| 已 UP 后申请 DOWN | BLOCK（方向盲） | ALLOW | FAIL（P0） |
| 已 DOWN 后申请 UP | BLOCK（方向盲） | ALLOW | FAIL（P0） |
| UNKNOWN attempt 存在 | BLOCK 同 id/direction | BLOCK 同 id/direction | PASS |
| 其他 Migration 有 UNKNOWN | 不自动阻断 | 流程应停止 | FAIL（P1，非结构） |
| SHA 不匹配注册表 | BLOCK | BLOCK | PASS |
| 未注册 Migration | BLOCK | BLOCK | PASS |
| 无 open attempt | BLOCK | BLOCK | PASS |

---

## 6. `gcos_migration_attempt_begin()`

`postgres_migration_ledger_control.sql:248-329` 复制了 `assert_allowed` 的 APPLIED 检查，同样没有 direction 条件。

运行态证据：

```text
MIGRATION_DOWN.log:13
MIGRATION_SHA_MISMATCH: 0020_guest_order_trust_anchor already applied with SHA a048..., cannot treat bd520... as executed
```

这说明 DOWN attempt 在事务开始前就被方向盲 APPLIED 行阻断。

---

## 7. `gcos_migration_mark_applied()`

`postgres_migration_ledger_control.sql:331-360` 内部再次 `assert_allowed`，然后 INSERT APPLIED。由于 APPLIED PK 为 `migration_id`，DOWN 无法保留独立行。

---

## 8. 汇总判定

```text
REGISTRY_STRUCTURE: PASS WITH FINDINGS
APPLIED_STRUCTURE: FAIL P0
ATTEMPT_STRUCTURE: PASS WITH FINDINGS
ASSERT_ALLOWED_SEMANTICS: FAIL P0
ATTEMPT_BEGIN_SEMANTICS: FAIL P0
MARK_APPLIED_SEMANTICS: FAIL P0
ATTEMPT_FINISH_SEMANTICS: FAIL P1
ATTEMPT_RESOLVE_SEMANTICS: FAIL P2
DOWN_ORDER_SEMANTICS: FAIL P0
```

修复必须同时覆盖表结构、三个核心函数和排序逻辑；只改其中一处不足以恢复完整 roundtrip。
