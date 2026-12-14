# 阶段 A 源码修复清单

**授权：** `DR-MLR-ROUNDTRIP-001` Option B  
**阶段：** A — successor control file / offline verification / re-freeze  

---

## 1. 新建权威控制源

| 文件 | 状态 | 作用 |
|---|---|---|
| `infrastructure/db/postgres_migration_ledger_control_v2.sql` | NEW / AUTHORITATIVE | V2 控制表、方向化生命周期、全局 UNKNOWN、受控 resolve、0001–0022 单一 registry |

---

## 2. 新建生成器与校验器

| 文件 | 状态 | 作用 |
|---|---|---|
| `scripts/generate_migration_ledger_successor.py` | NEW | 从审计 CSV 与磁盘 SHA 生成 V2 控制 SQL |
| `scripts/generate_migration_ledger_docs_v2.py` | NEW | 从 V2 registry 生成派生账本 |
| `scripts/migration_ledger_successor.py` | NEW | 离线 registry reader 与状态机 |
| `scripts/migration_ledger_executor_v2.py` | NEW | registry 驱动执行器；Phase A 只允许 verify/plan/simulate |
| `scripts/verify-migration-ledger-v2.py` | NEW | 只读静态验收 |
| `scripts/test_migration_ledger_successor.py` | NEW | 16 项离线测试 |

---

## 3. 新建/更新权威文档

| 文件 | 状态 | 作用 |
|---|---|---|
| `docs/MIGRATION_LEDGER_AUTHORITY_STATUS.md` | NEW | 旧源历史化、V2 唯一权威声明 |
| `docs/MIGRATION_EXECUTION_LEDGER_V2.md` | NEW | 0001–0022 派生只读账本 |
| 本目录 `AUTHORITATIVE_REGISTRATION_0001_0022.md` | NEW | 权威注册核对表副本 |
| 本目录 `MIGRATION_LEDGER_V2_STATE_MODEL.md` | NEW | 状态模型 |
| 本目录 `UP_DOWN_LIFECYCLE_STATE_DIAGRAM.md` | NEW | 生命周期图 |
| 本目录 `DOWN_ORDER_VERIFICATION_REPAIR.md` | NEW | DOWN 逆序证明 |
| 本目录 `UNKNOWN_BLOCKING_AND_RECOVERY_REPAIR.md` | NEW | UNKNOWN 阻断/恢复证明 |
| 本目录 `HISTORICAL_STATE_COMPATIBILITY.md` | NEW | 历史兼容方案 |
| 本目录 `SOURCE_REPAIR_LIST.md` | NEW | 本清单 |

---

## 4. 明确未修改文件

```text
infrastructure/db/postgres_migration_ledger_control.sql
docs/MIGRATION_EXECUTION_LEDGER.md
scripts/verify-migration-ledger.mjs
docs/recovery/post-zip-history/GCOS_MVP05_BUYER_CHECKOUT_RUNTIME_INTEGRATION_001/RT_MIGRATION_HARNESS.py
0006_orders_delivery*.sql
0013_quote_*.sql
0014_cart*.sql
0014a_cart_guard_fix*.sql
0015_security_definer_owner_hardening*.sql
```

旧冻结文件、旧执行器、旧派生账本和冻结 Migration 均保留原字节、原 SHA 与历史证据。

---

## 5. 阶段边界

```text
PHASE A SOURCE REPAIR: COMPLETE
PHASE A OFFLINE VERIFICATION: COMPLETE
PHASE A INDEPENDENT REVIEW: SEE INDEPENDENT_REVIEW_PHASE_A.md
PHASE B DB ROUNDTRIP: NOT AUTHORIZED
```
