# Phase 13 Migration Evidence

## 1. 新增迁移

- `0037_phase13_merchant_rbac_settlement.sql` / `.down.sql`：商户权限审计与结算申请，append-only、RLS、幂等。
- `0038_phase13_reporting_governance.sql` / `.down.sql`：报表快照与治理数据，RLS、防重复、无 DELETE 授权。
- `0039_phase13_w3_template_registry.sql` / `.down.sql`：W3 模板注册表，RLS、不可变版本、无 UPDATE/DELETE 授权。

## 2. 权威账本

- 可变派生账本：`docs/MIGRATION_EXECUTION_LEDGER.md` 登记 0037–0039。
- V2 权威 registry `infrastructure/db/postgres_migration_ledger_control_v2.sql` 未修改。
- `pnpm verify:migration-ledger` 结果见 `runtime/P13_LEDGER.log`。

## 3. 隔离 PG16 Up→Down→Up

脚本：`runtime/P13_MIGRATION_37_38_39_SAFETY.py`  
证据：`runtime/P13_MIGRATION_37_38_39_SAFETY.evidence.json`  
源库只读 dump；scratch 库 `gcos_phase13_migration_safety_001` 执行 Up→Down→Up；验证存在性、RLS/FORCE、grants、无关表计数不变。

## 4. 结果

`runtime/P13_MIGRATION_37_38_39_SAFETY.evidence.json`：`result=PASS`，14/14 步 PASS。scratch 库 `gcos_phase13_migration_safety_001` 从源库只读恢复后执行 Up→Down→Up：四张新表 UP 后 `RLS=true`、`FORCE=true`、`gcos_app SELECT/INSERT=true`、`UPDATE/DELETE=false`，`gcos_app` 非 superuser/非 BYPASSRLS；Down 后对象不存在；再 Up 后断言一致；无关表计数 `53:58:66:0:126` 全程不变。

`runtime/P13_RUNTIME_MIGRATION_APPLY.evidence.json`：`result=PASS`，0037/0038/0039 运行库应用 3 步 PASS；最终 `verify:migration-ledger` 48 files PASS（含 0037–0039 UP/DOWN SHA-256）。商业 E2E 前另在隔离运行库补齐 0027/0029/0036 历史对象，执行前逻辑备份见 `runtime/P13_RUNTIME_PRE_MIGRATION_GAP_FILL.dump`，日志见 `runtime/P13_APPLY_*.log`；此操作仅限隔离库，未写生产。运行库 V2 控制表未完整回填这些历史编号，属保留缺口，不以对象存在冒充账本登记。
