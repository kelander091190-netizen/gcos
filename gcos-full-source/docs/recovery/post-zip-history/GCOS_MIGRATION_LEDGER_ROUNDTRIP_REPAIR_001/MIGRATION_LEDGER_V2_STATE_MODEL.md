# Successor Migration Ledger V2 状态模型

**权威文件：** `infrastructure/db/postgres_migration_ledger_control_v2.sql`  
**状态：** `SUCCESSOR_V2_AUTHORITATIVE`  

---

## 1. 身份模型

V2 同时区分“当前状态”和“历史事实”：

| 对象 | 键 | 作用 |
|---|---|---|
| `gcos_migration_current_v2` | `migration_id` | 每个 Migration 当前只处于一个方向 |
| `gcos_migration_applied_v2` | `(migration_id, direction, generation)` | 每次成功方向转换的不可变历史 |
| `gcos_migration_attempt_v2` | `attempt_id` | 每次尝试、失败、UNKNOWN 与受控恢复的审计记录 |
| `gcos_migration_registry_v2` | `migration_key = migration_id:direction` | 0001–0022 唯一权威注册 |

`generation` 是生命周期代次：首次 UP 为 1，DOWN 为 2，再次 UP 为 3，依此类推。

---

## 2. 合法状态转换

```text
NO_STATE --UP(gen=1)--> UP
UP      --DOWN(gen=2)--> DOWN
DOWN    --UP(gen=3)--> UP
...
```

禁止：

```text
UP --UP--> UP        同方向重放
DOWN --DOWN--> DOWN  同方向重放
NO_STATE --DOWN--> DOWN  无 UP 当前状态不得 DOWN
```

---

## 3. 执行顺序

- `step_order` 为 direction-local 执行序号，数值越小越先执行。
- UP：`1..24`，按升序。
- DOWN：`1..24`，按升序；映射为 UP 序列的完全逆序。
- `UNIQUE(direction, step_order)` 禁止同方向序号冲突。

因此 DOWN 的 `step_order=1` 是 `0022_bridge_quote_optional`，`step_order=24` 是 `0001_auth_tenant`。

---

## 4. UNKNOWN 与恢复

- 任意 `attempt_status = 'UNKNOWN'` 存在时，所有新 attempt 被全局阻断。
- `attempt_finish()` 只接受 `ATTEMPTING`。
- UNKNOWN 不能通过再次 `attempt_finish()` 改成 SUCCEEDED/FAILED。
- UNKNOWN 只能通过 `attempt_resolve_v2()` 终态化，并必须提供：
  - 非空证据引用，长度至少 8；
  - 小写 hex(64) 的证据 SHA-256；
  - 与 APPLIED 历史一致的解析结果。

---

## 5. 历史兼容

旧账本中的 APPLIED 行只能作为历史证据。V2 不自动导入、不静默改写。若确有需要，必须显式调用：

```sql
SELECT public.gcos_migration_import_legacy_applied_v2('FOUNDER-AUTHORIZED-EVIDENCE-REF');
```

该函数：

- 只接受旧方向为 UP 的行；
- 校验 SHA 与 V2 registry 一致；
- 以 generation=1 写入 V2 当前状态和历史；
- 遇到 DOWN 行、SHA 冲突或未注册 migration 时停止并报错。

---

## 6. 权限边界

所有 V2 函数为 `INVOKER`，无 `SECURITY DEFINER`，并对 `PUBLIC` 撤销 EXECUTE。V2 不改变 27-function owner matrix，也不修改冻结的 0006/0013/0014/0015 Migration 文件。
