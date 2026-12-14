# GCOS-MIGRATION-LEDGER-ROUNDTRIP-REPAIR-001 阶段 A 最终报告

**授权：** `DR-MLR-ROUNDTRIP-001` Option B — SUCCESSOR CONTROL FILE  
**批准时间：** 2026-12-02 02:52:14 GMT+8，创始人用户回复“批准”  
**阶段：** A  
**最终判定：** `PHASE A COMPLETE — PASS WITH NON-BLOCKING FINDINGS`  

---

## 1. 完成状态

```text
SUCCESSOR CONTROL FILE: CREATED
SINGLE AUTHORITATIVE REGISTRY: 0001-0022 / 48 rows
UP/DOWN DIRECTIONAL LIFECYCLE: IMPLEMENTED
DOWN EXACT REVERSE: VERIFIED
REGISTRY-DRIVEN EXECUTOR: IMPLEMENTED
GLOBAL UNKNOWN BLOCK: IMPLEMENTED
CONTROLLED RECOVERY: IMPLEMENTED
OFFLINE TESTS: 16/16 PASS
PHASE A STATIC VERIFY: 11/11 PASS
LEGACY FILE PRESERVED: YES
FROZEN MIGRATIONS UNCHANGED: YES
PHASE B: NOT AUTHORIZED
```

---

## 2. 权威转移

旧控制文件：

```text
infrastructure/db/postgres_migration_ledger_control.sql
SHA-256: f2bab4253e85d3d018147bfa5ba44b0bbdc1525bd0a75d938747e64ba3d28621
STATUS: HISTORICAL — NOT AUTHORITATIVE
```

新权威控制文件：

```text
infrastructure/db/postgres_migration_ledger_control_v2.sql
SHA-256: a1ee16cadfd03d1cfd5099338fe74d3d961128f5582d92a72a4e0a5df09c62c2
STATUS: SUCCESSOR_V2_AUTHORITATIVE
```

权威状态索引：`docs/MIGRATION_LEDGER_AUTHORITY_STATUS.md`。

---

## 3. 核心修复

### 3.1 方向化生命周期

V2 使用当前状态表 `(migration_id)` 与历史表 `(migration_id, direction, generation)`，支持：

```text
NO_STATE -> UP -> DOWN -> UP -> ...
```

同方向重放、无 UP 的 DOWN、过期 generation 均被阻断。

### 3.2 DOWN 完全逆序

DOWN 使用 direction-local `step_order 1..24`，其顺序是 UP 的完全逆序：

```text
0022, 0021, 0020, ..., 0002, 0001
```

执行器从 registry 读取 `step_order` 并排序，不再使用硬编码 `NEW_DOWN` 列表。

### 3.3 UNKNOWN 阻断与恢复

- 任意 UNKNOWN attempt 全局阻断所有新 attempt；
- `attempt_finish_v2` 只接受 `ATTEMPTING`；
- UNKNOWN 只能经 `attempt_resolve_v2` 终态化；
- resolve 必须提供证据引用和证据 SHA-256，并校验 APPLIED 历史。

### 3.4 单一注册来源

`gcos_migration_registry_v2` 一次性注册 0001–0022 共 48 行、24 个 migration_id。派生视图 `docs/MIGRATION_EXECUTION_LEDGER_V2.md` 与磁盘 SHA 48/48 一致。

### 3.5 历史兼容

旧 APPLIED 行不自动改写。显式 `gcos_migration_import_legacy_applied_v2()` 在发现 DOWN 行、SHA 冲突、未注册 migration 或当前状态冲突时停止并报错。

---

## 4. 验证结果

### 4.1 离线测试

`OFFLINE_TESTS.log`：

```text
Ran 16 tests
OK
```

覆盖注册完整性、SHA 完整性、UP/DOWN 顺序、完整 roundtrip 状态机、同方向重放阻断、DOWN 前置阻断、UNKNOWN 二次改写阻断、全局阻断、受控 resolve、证据校验、历史导入、Phase B apply 禁用、旧控制文件未变等。

### 4.2 静态验收

`PHASE_A_VERIFY.log`：

```text
SUMMARY pass=11 fail=0
VERIFY V2 PASS — PHASE A STATIC EVIDENCE COMPLETE; PHASE B STILL NOT AUTHORIZED
```

### 4.3 执行器证据

```text
EXECUTOR_VERIFY.json: authority=SUCCESSOR_V2, rows=48, migration_ids=24
EXECUTOR_PLAN_UP.json: registry-driven UP plan
EXECUTOR_PLAN_DOWN.json: registry-driven DOWN plan
SIMULATED_ROUNDTRIP.json: 24/24/24, history=72, attempts=72, result=PASS
```

---

## 5. 未执行事项

```text
真实 PostgreSQL 连接: NONE
SQL/DDL/DML 执行: NONE
真实 UP/DOWN/UP Roundtrip: NOT EXECUTED
阶段 B: NOT AUTHORIZED
生产数据库/Redis: NOT AUTHORIZED
支付 Provider / 真实资金 / 邮件: NOT AUTHORIZED
云生产部署: NOT AUTHORIZED
删除或清理备份: NOT AUTHORIZED
S6–S8: NOT AUTHORIZED
```

---

## 6. 独立复审

```text
INDEPENDENT REVIEW: PASS WITH NON-BLOCKING FINDINGS
BLOCKING FINDINGS: 0
NON-BLOCKING FINDINGS: 5 (F-01 .. F-05)
OFFLINE COMMANDS: 4/4 PASS
REGISTRY: 48 rows / 24 ids / 48/48 SHA match / DOWN exact reverse
SIMULATION: UP 24, DOWN 24, UP 24, history 72, attempts 72
LEGACY CONTROL SHA: f2bab4253e85d3d018147bfa5ba44b0bbdc1525bd0a75d938747e64ba3d28621 UNCHANGED
```

复审报告：`INDEPENDENT_REVIEW_PHASE_A.md`。  
非阻断发现处置：`REVIEW_FINDINGS_DISPOSITION.md`（F-01 已在状态索引修正；F-02～F-05 保留为非阻断观察项，独立复审后未改动代码）。

---

## 7. 最终边界

阶段 A 完成仅表示 successor 控制源、状态模型、执行器和离线证据已建立并通过静态验证。它不表示真实数据库生命周期已经验收。阶段 B 必须另行取得创始人明确批准。
