# GCOS Migration Ledger 权威来源状态

**决策依据：** `DR-MLR-ROUNDTRIP-001` Option B  
**正式批准：** 2026-12-02 02:52:14 GMT+8，创始人用户回复“批准”  
**状态：** `SUCCESSOR_V2_AUTHORITATIVE`  

---

## 1. 权威来源

```text
AUTHORITATIVE CONTROL:
infrastructure/db/postgres_migration_ledger_control_v2.sql
SHA-256: a1ee16cadfd03d1cfd5099338fe74d3d961128f5582d92a72a4e0a5df09c62c2

AUTHORITATIVE DERIVED VIEW:
docs/MIGRATION_EXECUTION_LEDGER_V2.md

AUTHORITATIVE REGISTRY VERIFIER / EXECUTOR:
scripts/migration_ledger_executor_v2.py
scripts/migration_ledger_successor.py
```

所有新的 Migration Ledger 注册、执行计划、状态管理、恢复与校验必须以 successor V2 为唯一来源。

---

## 2. 历史来源

```text
HISTORICAL — NOT AUTHORITATIVE:
infrastructure/db/postgres_migration_ledger_control.sql
SHA-256: f2bab4253e85d3d018147bfa5ba44b0bbdc1525bd0a75d938747e64ba3d28621
```

旧文件未被删除、覆盖或改写。它保留为历史证据，仅用于解释既有执行记录，不得作为后续注册、执行、状态转换或恢复的权威来源。

---

## 3. 历史派生视图

```text
HISTORICAL — NOT AUTHORITATIVE:
docs/MIGRATION_EXECUTION_LEDGER.md
SHA-256: 4346854398ad7f4fb0b1bb446ce7a945a29d82924450286eecc1fcf595e86fc6

HISTORICAL VERIFIER:
scripts/verify-migration-ledger.mjs
SHA-256: 474bd0e144b7bb5adab0d37a82f08056f38b76c60d5e675fe23171edf60a1a96
```

旧派生视图仅覆盖 0001–0015，不得作为 0001–0022 完整注册清单。

---

## 4. 不并存声明

```text
LEGACY CONTROL SHALL NOT BE USED AS AUTHORITATIVE.
SUCCESSOR V2 IS THE SOLE AUTHORITATIVE CONTROL SOURCE.
NO DUAL-AUTHORITY MODE IS PERMITTED.
```

执行器 `scripts/migration_ledger_executor_v2.py` 只从 successor V2 读取 registry，并只调用 `_v2` 控制函数。旧 harness `RT_MIGRATION_HARNESS.py` 保留为历史运行态证据，不再作为后续权威执行器。

---

## 5. 兼容边界

- 旧 APPLIED 历史不得静默重写。
- 如需将旧 UP 状态迁移到 V2，只能显式调用 `gcos_migration_import_legacy_applied_v2()`，并带可审计证据引用。
- 如发现旧状态含 DOWN 行、SHA 冲突或未注册 migration，必须停止并提交具体恢复方案。
- 阶段 A 不连接数据库，不执行上述函数。

---

## 6. 阶段状态

```text
PHASE A: SOURCE REPAIR / OFFLINE VERIFICATION / INDEPENDENT REVIEW / RE-FREEZE
PHASE B: NOT AUTHORIZED
```
