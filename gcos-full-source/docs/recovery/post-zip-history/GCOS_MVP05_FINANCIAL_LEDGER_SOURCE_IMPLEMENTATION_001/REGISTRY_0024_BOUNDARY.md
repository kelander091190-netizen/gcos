# FINAL SOURCE GATE — 0024 注册边界核对

## 1. V2 Ledger 的真实追加注册方式

权威注册结构位于：

- `infrastructure/db/postgres_migration_ledger_control_v2.sql`
  - `public.gcos_migration_registry_v2`
  - `gcos_migration_validate_registry_v2(migration_id, direction, file_sha256)`
  - `gcos_migration_assert_allowed_v2(...)`
  - `gcos_migration_registry_seed_v2()`
- `infrastructure/db/postgres_migration_ledger_control_v2_baseline_extension.sql`

追加注册不是修改上述冻结控制文件，而是像 0023 一样另建追加注册 SQL。既有范例：

```text
docs/recovery/post-zip-history/GCOS_MVP05_PAYMENT_EVENT_PERSISTENCE_PG16_RUNTIME_VALIDATION_001/0023_REGISTRY_EXTENSION_V2.sql
```

该范例以独立函数插入两行 registry：

```text
migration_key
migration_id
direction
file_rel
expected_sha256
step_order
enabled
```

并要求 SHA 为 lowercase hex(64)。执行器在实际 UP/DOWN 前调用 `gcos_migration_assert_allowed_v2()` 和 `gcos_migration_validate_registry_v2()`；未注册的 migration 会被 `MIGRATION_NOT_REGISTERED` 拒绝。注册发生在专用数据库执行授权阶段，不属于 SOURCE IMPLEMENTATION ONLY。

## 2. 当前阶段结论

```text
0024 SOURCE: PRESENT
0024 REGISTRY: NOT REGISTERED
0024 EXECUTION: NOT EXECUTED
V2 CONTROL FILE: UNCHANGED
0001–0023: UNCHANGED
```

离线 SHA 对比结果：

```text
FROZEN_SOURCE_SUMMARY_OFFLINE total=9 match=9 mismatch=0 missing=0
REGISTRY_SUMMARY_OFFLINE total=50 match=50 mismatch=0 missing=0
COMBINED_SUMMARY_OFFLINE total=59 match=59 mismatch=0 missing=0
```

本轮 0024 源文件已因安全修复变更，当前 SHA：

```text
infrastructure/db/0024_financial_ledger.sql
7c0a0c071bae503794e42071bae34f058afba8651160a3c6ec56cfc3c9fa8f47

infrastructure/db/0024_financial_ledger.down.sql
57e1f37dbc6ea7330ec63c682fed7f634e213981eadd18a9c32b15ca9ab2c83a
```

## 3. 后续 PG16 E2E 注册步骤（未执行）

获得专用 PostgreSQL 16 E2E 运行态授权后，按以下顺序执行：

1. 在专用隔离 E2E 数据库确认目标身份、V2 registry 当前状态与无 UNKNOWN attempt。
2. 复核当前 0024 Up/Down SHA 与上节一致。
3. 新建独立 `0024_REGISTRY_EXTENSION_V2.sql`，不得修改 V2 控制文件或 baseline extension；追加两行：
   - `0024_financial_ledger:UP`
   - `0024_financial_ledger:DOWN`
   - `step_order=26`（0023 为 25）
   - `file_rel` 指向 `infrastructure/db/0024_financial_ledger[.down].sql`
4. 执行追加注册函数并确认 registry 冲突检查通过。
5. 使用正式 Migration runner / V2 ledger 执行 0024 UP，记录 attempt、current、generation、file SHA 与 evidence。
6. 执行安全与生命周期验证；DOWN 必须保留 fail-closed 语义，仅在有明确授权且账本空时按账本规则验证。
7. 不得伪造 registry、baseline、attempt 或 current 记录；不得在历史 DOWN 测试库上替代专用 E2E 验证。

本轮只完成源码与边界核对，不执行上述任何数据库操作。
