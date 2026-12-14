# Phase B Roundtrip STOP Record — 2026-12-02 16:38 GMT+8

**任务：** `GCOS-MIGRATION-LEDGER-ROUNDTRIP-PHASE-B-EXECUTION-001`  
**唯一目标库：** `gcos_mvp05_rt_down_test`  
**结论：**

```text
PHASE B ROUNDTRIP: BLOCKED — STOPPED AT PHASE1_UP / 0010
PHASE1_UP: PARTIAL — 9/24 SUCCEEDED, 1 ATTEMPTING
PHASE2_DOWN: NOT EXECUTED
PHASE3_UP: NOT EXECUTED
RETRY: NOT ATTEMPTED
DIRECT LEDGER SQL: NOT USED
FROZEN MIGRATION FILES: NOT MODIFIED
COMMERCIAL RELEASE: NOT READY
```

---

## 1. 实际发生情况

执行入口：

```bash
GCOS_PHASE_B_AUTHORIZED=1 \
./.venvs/credgen-pg312/Scripts/python.exe \
scripts/migration_ledger_executor_v2.py --apply UP --db gcos_mvp05_rt_down_test
```

执行器门禁通过，successor V2 控制文件安装成功，随后按 registry step_order 依次执行 UP。  
`0001_auth_tenant` 至 `0009_platform_owner_lifecycle` 共 9 项返回 `APPLIED`。  
执行到 `0010_platform_owner_audit_identity` 时失败：

```text
psycopg2.errors.DuplicateFunction:
function "gcos_platform_owner_bootstrap" already exists with same argument types
PHASE1_UP_EXIT=1
```

完整输出已追加到 `PHASE_B_RUNTIME_EXECUTION.log`。

---

## 2. 直接原因

冻结的 `infrastructure/db/0010_platform_owner_audit_identity.sql` 第 58 行只删除旧 4 参数签名：

```sql
DROP FUNCTION IF EXISTS gcos_platform_owner_bootstrap(CHAR(26), TEXT, TEXT, TEXT);
CREATE FUNCTION gcos_platform_owner_bootstrap(
  p_user_id       CHAR(26),
  p_email         TEXT,
  p_password_hash TEXT,
  p_name          TEXT,
  p_operation_ref TEXT DEFAULT NULL
)
```

但目标库在 Phase B 前已由 legacy harness 执行过 `0001–0022`。只读核验发现库内已存在两个签名：

```text
gcos_platform_owner_bootstrap(character,text,text,text)       owner=gcos_test_admin
gcos_platform_owner_bootstrap(character,text,text,text,text) owner=gcos_ops_definer
```

因此第二次从 V2 空账本重放 0010 时，旧签名 DROP 后创建新 5 参数签名与既有 5 参数函数冲突。  
这不是 Docker/身份/备份/T0 门禁失败，而是**目标库已有 legacy schema，V2 从空账本全量重放 UP 的路径在前 9 步后与既有对象冲突**。

---

## 3. 停止时的 V2 账本状态

来源：`PHASE1_UP_FAILURE_STATE_20261202_1638.json`

```text
registry_v2 rows     = 48
current_v2 rows      = 9
applied_v2 rows      = 9
attempt_v2 rows      = 10
legacy_applied rows  = 24

attempt_status:
  SUCCEEDED  = 9
  ATTEMPTING = 1
  UNKNOWN    = 0
  FAILED     = 0
```

`current_v2` / `applied_v2` 中已有的 9 个 migration_id：

```text
0001_auth_tenant
0002_store
0003_file_object
0004_product
0005_file_scan_security
0006_orders_delivery
0007_platform_admin
0008_platform_owner_uniqueness
0009_platform_owner_lifecycle
```

异常 attempt：

```text
attempt_id        = 10
migration_id      = 0010_platform_owner_audit_identity
direction         = UP
generation        = 1
attempt_status    = ATTEMPTING
transaction_result= UNKNOWN
started_at        = 2026-12-02 08:38:23.280932+00:00
finished_at       = NULL
```

`public.gcos_migration_assert_no_unknown_attempt_v2()` 存在；当前没有 UNKNOWN attempt，但 attempt 10 保持 ATTEMPTING。再次对同一 generation 调用 `attempt_begin_v2` 会触发 `MIGRATION_ATTEMPT_ALREADY_OPEN`，不得通过直接 SQL 改写绕过。

---

## 4. 未执行事项

```text
0010_platform_owner_audit_identity: 未完成
0011–0022 UP: 未执行
DOWN: 未执行
第二次 UP: 未执行
执行后结构/约束/索引/RLS/权限验收: 未执行
独立最终复核: 未执行
最终 P0 备份: 未执行
```

---

## 5. 保留现场措施

1. 未重试 `--apply`；
2. 未调用任何非 v2 legacy 账本函数；
3. 未对 `current_v2` / `applied_v2` / `attempt_v2` 做任何直接 SQL 写入；
4. 未修改 `0010_platform_owner_audit_identity.sql` 或任何冻结 Migration；
5. 运行态日志、失败状态 JSON、停止记录均保留在执行目录；
6. 目标库仍保持执行失败瞬间的状态，等待创始人裁决。

关键文件 SHA-256：

```text
1b8a70e1c0361a4c6f07023c5be6b24b0d6e2a53df5c9ff7f1de4b1416232698  scripts/migration_ledger_executor_v2.py
a1ee16cadfd03d1cfd5099338fe74d3d961128f5582d92a72a4e0a5df09c62c2  infrastructure/db/postgres_migration_ledger_control_v2.sql
b6f19c05a0fa9ce7d2dcf0f452ba971945a8499045860fc5d971c617363a4e94  infrastructure/db/0010_platform_owner_audit_identity.sql
6ca53db0e88b6242e630facb8b6e15de2060f60bf77175a2d72d3bdd60b65d90  PHASE1_UP_FAILURE_STATE_20261202_1638.json
```

`0010` 文件 SHA 与 registry 期望值及 legacy 账本记录一致，未被改写。

---

## 6. 恢复决策要求

继续执行必须先获得新的、明确的创始人授权或正式裁决。可选方向仅作决策输入，当前均不执行：

1. **恢复到执行前逻辑备份，改用 legacy→V2 状态导入路径**：避免对已有 schema 重放 UP；需要新的执行方案与授权，且不得把 legacy 行静默改写为 V2 成功历史。
2. **在现行账本内受控关闭 attempt 10 并改走非冻结的兼容执行路径**：必须定义 5 参数函数冲突的合法处理语义、证据与恢复边界。
3. **更换一个真正空白的隔离目标库执行完整 UP→DOWN→UP**：当前唯一目标库已被部分变更，且原任务明确禁止切换数据库，需新授权。
4. **修改冻结的 0010 SQL 使其幂等**：会改变 registry SHA，属于冻结边界变更，需单独创始人决策；本任务禁止。

在本记录完成前，不得继续 Phase B roundtrip。
