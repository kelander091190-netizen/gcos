# Migration 0024 PostgreSQL 16 运行态证据

## 1. 身份与前提

```text
container=gcos-mvp05-s2-pg16-test
image=postgres:16.6
host=127.0.0.1 port=55432
target_database=gcos_fl_pg16_rt_001
template_source=gcos_mvp05_rt_test
admin_user=gcos_test_admin
server_version=16.6 (Debian 16.6-1.pgdg120+1)
```

`gcos_mvp05_rt_down_test` 仅作只读预检，本轮未修改。

## 2. 文件与 SHA

| 文件 | SHA-256 |
|---|---|
| `infrastructure/db/0024_financial_ledger.sql` | `f7ab0570caf2e3c41ed2d86454ccfe01e9c1c2a1fc103790455ed67135fca80d` |
| `infrastructure/db/0024_financial_ledger.down.sql` | `fe9db5128204e4e94887239e178b23c74a5234a08a8e70bea5886b077c4005d5` |
| `0024_REGISTRY_EXTENSION_V2.sql` | `d17e57ad645e04622b65807458d0b346a82bbf5c6ac858c58e7d3b77fe5b7db9` |
| `DATABASE_SETUP.js` | `018263b049ffb57917c6f77c3a3768c04ab1b61cfb2b02485a6bca027e4fcbaa` |
| `MIGRATION_0024_LIFECYCLE.js` | `5f75f109dd3e873391efe153d4a9f3f58108c862a4d2443d26fe3332228417ed` |

V2 control SQL 与 baseline extension 未改，SHA 分别保持：

```text
a1ee16cadfd03d1cfd5099338fe74d3d961128f5582d92a72a4e0a5df09c62c2
caf9dd9e708a1ebe8cd323d04552f2ad9378e51ee8b01b5d54734097628784b5
```

## 3. 追加注册与 Up

证据：`DATABASE_SETUP.json`。

```json
{
  "status": "PASS",
  "legacy_imported": 24,
  "registry": 52,
  "current_after_0023": 25,
  "current_after_0024": 26,
  "blocking_attempts": 0,
  "up0023": { "attempt_id": 1, "result": "SUCCEEDED" },
  "up0024": { "attempt_id": 2, "result": "SUCCEEDED" }
}
```

0024 current 记录：

```json
{
  "migration_id": "0024_financial_ledger",
  "direction": "UP",
  "generation": 1,
  "file_sha256": "f7ab0570caf2e3c41ed2d86454ccfe01e9c1c2a1fc103790455ed67135fca80d",
  "evidence_ref": "GCOS-FL-PG16-RUNTIME-20261203"
}
```

Up 过程使用正式 V2 函数：

```text
gcos_migration_attempt_begin_v2
gcos_migration_assert_attempt_allowed_v2
gcos_migration_mark_applied_v2
gcos_migration_attempt_finish_v2
```

无手工 ledger 改写、无跳过权限检查、无 RLS 关闭。

## 4. Down fail-closed

证据：`MIGRATION_0024_LIFECYCLE.json`。

非空目标库执行 Down，正式记录失败：

```text
observed_error=FINANCIAL_LEDGER_DOWN_REFUSED_NONEMPTY
attempt=3
status=FAILED
current_after=direction=UP, generation=1, sha=f7ab0570...
ledger_before.blocking=0
ledger_after.blocking=0
```

未删除任何证据；当前库继续处于 UP 状态。

## 5. 空库 Down → Up 生命周期

独立库：`gcos_fl_pg16_lifecycle_001`（由 `gcos_mvp05_rt_test` template 创建，验证后 DROP）。

```json
{
  "status": "PASS",
  "steps": [
    { "attempt": 1, "direction": "UP", "generation": 1 },
    { "attempt": 2, "direction": "UP", "generation": 1 },
    { "attempt": 3, "direction": "DOWN", "generation": 2 },
    { "attempt": 4, "direction": "UP", "generation": 3 }
  ],
  "final_current": {
    "direction": "UP",
    "generation": 3,
    "file_sha256": "f7ab0570caf2e3c41ed2d86454ccfe01e9c1c2a1fc103790455ed67135fca80d"
  },
  "objects_after": {
    "financial_event": true,
    "journal": true,
    "accounts": 15
  },
  "ledger_after": {
    "registry": 52,
    "current": 26,
    "applied": 28,
    "attempts": 4,
    "blocking": 0
  },
  "lifecycle_db_dropped": true
}
```

## 6. 修复历史

| 阶段 | 缺陷 | 修复 |
|---|---|---|
| 首次 Up | `account_mapping_policy_status_check` 拒绝 `OBSERVATION_ONLY` | 扩展 CHECK 取值，重算 Up SHA |
| 首次 Down | helper function 依赖未删除对象，drop 失败 | 将 helper drops 置于 table drops 后，重算 Down SHA |
| 阶段 D | audit/observation 函数 JSONB 表达式缺括号，SQLSTATE 42883 | 表达式加括号，重算 Up SHA 并重建目标库 |

## 7. 最终状态

证据：`FINAL_RUNTIME_STATE.json`。

```json
{
  "registry": 52,
  "current": 26,
  "applied": 26,
  "attempts": 3,
  "blocking": 0,
  "migrations": [
    {
      "migration_id": "0023_payment_event_intake",
      "direction": "UP",
      "generation": 1
    },
    {
      "migration_id": "0024_financial_ledger",
      "direction": "UP",
      "generation": 1,
      "file_sha256": "f7ab0570caf2e3c41ed2d86454ccfe01e9c1c2a1fc103790455ed67135fca80d"
    }
  ]
}
```

判定：Migration 0024 运行态生命周期 PASS。
