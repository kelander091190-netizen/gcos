# Phase B 执行器门禁与 0015 人工路径 — 独立只读复核

**复核对象：** Phase B 源码门禁最小修复、0015 人工路径及相关离线证据  
**复核日期：** 2026-12-02  
**性质：** 独立、只读、源码与测试证据复核  
**最终判定：** `PASS WITH NON-BLOCKING FINDINGS`  
**阻断发现：** 0  
**非阻断发现：** 3

---

## 1. 复核范围

1. `scripts/migration_ledger_executor_v2.py`
2. `scripts/test_migration_ledger_successor.py`
3. `docs/recovery/post-zip-history/GCOS_PHASE_B_FOUNDER_AUTHORIZATION_FINALIZATION_001/FOUNDER_CHAT_APPROVAL_AND_TARGET_SELECTION.md`
4. `docs/recovery/post-zip-history/GCOS_MIGRATION_LEDGER_ROUNDTRIP_PHASE_B_EXECUTION_001/0015_MANUAL_CONFIRMATION.md`
5. `docs/recovery/post-zip-history/GCOS_MIGRATION_LEDGER_ROUNDTRIP_PHASE_B_EXECUTION_001/PHASE_B_PRECHECK_CLOSURE.md`
6. `PHASE_B_SOURCE_REPAIR_TESTS.log`

---

## 2. 边界声明

```text
未连接 PostgreSQL
未连接 Redis
未启动 Docker（Docker 启动被安全策略阻断且未重试）
未执行 SQL / DDL / DML / Migration
未修改冻结 Migration 文件
未修改 successor V2 控制 SQL
未读取或输出任何口令、DSN、密钥值
```

---

## 3. 逐项复核

### A. 授权门禁证据 — PASS

执行器新增 `assert_phase_b_gate()`，要求同时满足：

```text
PHASE_B_AUTHORIZED=true
GCOS_PHASE_B_AUTHORIZED=1
db == gcos_mvp05_rt_down_test
创始人聊天批准登记存在且含指定令牌
Phase B 前置门禁关闭文件存在且含 C1/C3/C4/C5/C7 PASS 令牌
```

当前 `PHASE_B_PRECHECK_CLOSURE.md` 仍为 `BLOCKED`，因此即使设置环境变量，apply 也会返回 `PHASE_B_PRECHECK_CLOSURE_MISSING`。没有出现无条件放行。

### B. 目标库唯一性 — PASS

`SELECTED_TARGET_DB = "gcos_mvp05_rt_down_test"`；其他 allowlist 库会返回 `TARGET_DATABASE_MISMATCH`。未发现默认库轮转或生产库 fallback。

### C. 0015 人工路径 — PASS

`assert_0015_manual_path()` 要求人工确认文件含：

```text
0015 DOWN MANUAL PATH: AUTHORIZED
NO AUTOMATIC DOWN: CONFIRMED
FOUNDER CHAT APPROVAL: PRESENT
```

DOWN 阶段遇到 0015 时不执行 `0015_security_definer_owner_hardening.down.sql`，只走 successor V2 账本函数，并以 `MANUAL-NOOP-CONFIRMED` 作为 evidence_ref，日志记录 `MANUAL_0015_DOWN_NOOP_CONFIRMED`。未发现自动执行 fail-closed SQL。

### D. successor 唯一入口 — PASS

执行器仍只从 `SUCCESSOR_SQL` 读取 registry，只调用 `_v2` 函数。未引用旧控制文件、旧 harness、直接 SQL 改写账本或硬编码 DOWN 列表。

### E. 测试覆盖 — PASS

`PHASE_B_SOURCE_REPAIR_TESTS.log`：

```text
Ran 19 tests
OK
UNIT_EXIT=0
SUMMARY pass=11 fail=0
VERIFY_EXIT=0
EXEC_VERIFY_EXIT=0
```

新增测试覆盖：证据门禁、目标库不匹配、precheck closure 缺失、0015 人工确认文件、0015 显式分支、无 env 时 apply 在 DB 连接前拒绝。

### F. 冻结边界 — PASS

冻结 Migration 文件与 successor V2 控制 SQL 未修改。静态验证仍报告：

```text
PASS FROZEN_MIGRATIONS_UNCHANGED: mismatch=[]
PASS DOWN_EXACT_REVERSE
PASS FILE_SHA_48: 48/48
PASS SQL_NO_SECURITY_DEFINER
```

### G. 当前执行状态 — PASS

源码修复不等于数据库执行授权已完成。当前 C1 仍因 Docker API 不可用及 `wsl.exe` 黑名单阻断而失败；`PHASE_B_PRECHECK_CLOSURE.md` 保持 BLOCKED。执行器 apply 仍拒绝运行。

---

## 4. 阻断发现

**无。**

---

## 5. 非阻断发现

### N1 — `verify-migration-ledger-v2.py` 横幅仍写 “PHASE B STILL NOT AUTHORIZED”

该横幅与当前运行态一致：C1 未通过、precheck closure 未 PASS。源码门禁已修复但未形成真实执行条件。无需修改静态验证脚本。

### N2 — precheck closure 文件依赖人工如实更新

执行器只能检查令牌存在，无法独立证明 C1/C3/C4/C5/C7 真实通过。后续必须由执行者用证据化报告更新该文件；任何无证据改写均视为绕过门禁。

### N3 — 0015 账本转换不执行 down.sql 内容

这是创始人授权的 fail-closed no-op 人工路径，不是缺陷。必须保留 `MANUAL-NOOP-CONFIRMED` evidence 与日志，否则不得视为合法完成。

---

## 6. 最终判定

```text
FINAL VERDICT: PASS WITH NON-BLOCKING FINDINGS
BLOCKING FINDINGS: 0
NON-BLOCKING FINDINGS: 3
SOURCE REPAIR: STATICALLY ACCEPTED
EXECUTOR APPLY: STILL BLOCKED UNTIL PRECHECK CLOSURE PASS
PHASE B REAL DATABASE ROUNDTRIP: STOPPED — BLOCKED
COMMERCIAL RELEASE: NOT READY
```
