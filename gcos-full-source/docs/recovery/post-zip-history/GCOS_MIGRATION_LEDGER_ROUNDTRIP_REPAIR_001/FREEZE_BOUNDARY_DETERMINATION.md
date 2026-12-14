# Migration Ledger Roundtrip Repair — 冻结边界正式判定

**任务编号：** `GCOS-MIGRATION-LEDGER-ROUNDTRIP-REPAIR-001`  
**判定对象：** 阶段 A 是否可在不触碰冻结控制文件的前提下实施  
**判定日期：** 2026-12-02  
**判定结论：** `STOP — DECISION REQUIRED`  
**源码修改：** 无  
**数据库操作：** 无  
**UP/DOWN/Migration 执行：** 无  

---

## 1. 用户硬约束

本轮任务书给出的停止条件原文为：

```text
如果必须改变冻结控制文件，停止并提交 Decision Request，不得自行修改。
```

同时明确：

```text
阶段 B 不属于阶段 A 默认授权；
阶段 A 不连接数据库，不执行 SQL/DDL/DML 或 Migration。
```

因此本判定只回答一个问题：阶段 A 的根因修复是否必然涉及冻结控制文件或冻结权威清单的变更。

---

## 2. 冻结身份证据

### 2.1 `postgres_migration_ledger_control.sql` 是冻结账本控制文件

证据一，历史缺陷分析文件直接标注：

```text
0014A_OIDVECTOR_DEFECT_ANALYSIS_REPORT.md:42
| infrastructure/db/postgres_migration_ledger_control.sql | ... | 冻结账本；本任务未更新 |
```

证据二，0014a 补丁任务以“冻结账本重新冻结”作为独立授权事项，说明该文件任何内容变更都必须经过受控重冻结：

```text
0014A_PATCH_IMPLEMENTATION_AND_LEDGER_REFREEZE_REPORT.md:1
# 0014A 正式补丁实施与冻结账本重新冻结报告
...
:22 | 修改冻结账本目标记录 SHA | 已执行，仅 1 个字段 |
```

证据三，运行态集成最终 SHA 清单纳入了该控制文件：

```text
GCOS_MVP05_BUYER_CHECKOUT_RUNTIME_INTEGRATION_001/FINAL_SHA256.txt:24
f2bab4253e85d3d018147bfa5ba44b0bbdc1525bd0a75d938747e64ba3d28621 *infrastructure/db/postgres_migration_ledger_control.sql
```

当前磁盘 SHA 与冻结值一致：

```text
f2bab4253e85d3d018147bfa5ba44b0bbdc1525bd0a75d938747e64ba3d28621
```

因此，本轮不得在未获明确 thaw/refreeze 授权的情况下修改该文件。

### 2.2 相关执行器与派生账本同样处于冻结 SHA 清单

`FINAL_SHA256.txt` 同时冻结：

```text
:36 90a5edb68cfb8b9b293c2eddd00d4f9804a3dfe3123459e986f557f51f00ebf7 *RT_MIGRATION_HARNESS.py
:39 7363139065c50cab8269154292f93d692d607641bacdf83d5f0a4c8a0c9c5bd1 *RT_DOWN_STRUCTURAL.py
```

`docs/MIGRATION_EXECUTION_LEDGER.md` 与 `scripts/verify-migration-ledger.mjs` 也是 0001–0015 派生视图/校验器，二者 SHA 在独立审计中被登记为基线：

```text
4346854398ad7f4fb0b1bb446ce7a945a29d82924450286eecc1fcf595e86fc6  docs/MIGRATION_EXECUTION_LEDGER.md
474bd0e144b7bb5adab0d37a82f08056f38b76c60d5e675fe23171edf60a1a96  scripts/verify-migration-ledger.mjs
```

---

## 3. 修复目标与冻结文件依赖关系

| 修复目标 | 根因所在文件 | 必须改动 | 冻结状态 |
|---|---|---|---|
| UP/DOWN 生命周期 | `infrastructure/db/postgres_migration_ledger_control.sql:61-71` | APPLIED 唯一键由 `migration_id` 改为方向化键或方向化状态表 | 冻结控制文件 |
| `assert_allowed` 方向化 | 同上 `:189-203` | APPLIED 查询必须加 `direction` | 冻结控制文件 |
| `attempt_begin` 方向化 | 同上 `:267-281` | APPLIED 查询必须加 `direction` | 冻结控制文件 |
| DOWN 严格逆序 | 同上 `:24-27,524-557` 与 `RT_MIGRATION_HARNESS.py` | 重算 DOWN `step_order`，并让执行器按 registry 排序 | 冻结控制文件 + 冻结执行器 |
| UNKNOWN 二次改写阻断 | 控制 SQL `:382-386` | `attempt_finish` 只接受 `ATTEMPTING`；UNKNOWN 仅经 `attempt_resolve` | 冻结控制文件 |
| UNKNOWN 全局停止 | 控制 SQL `:105-125` | 全局 UNKNOWN 门禁或等价结构约束 | 冻结控制文件 |
| 0001–0022 单一权威注册源 | 控制 SQL seed `:514-581`、harness 注册 `:160-193` | 扩展 seed 或显式建立新的权威 successor registry | 冻结控制文件 + 冻结执行器 |
| 可审计、可复现执行/恢复记录 | 控制 SQL 与 harness、派生 ledger、校验器 | 统一 attempt/APPLIED 证据模型与校验器 | 多项冻结/派生基线 |

---

## 4. 关键源码证据

### 4.1 APPLIED 主键方向盲

```sql
-- postgres_migration_ledger_control.sql:61-63
CREATE TABLE IF NOT EXISTS public.gcos_migration_applied (
  migration_id       TEXT        PRIMARY KEY,
  direction          TEXT        NOT NULL CHECK (direction IN ('UP','DOWN')),
```

`direction` 不参与唯一身份，UP 与 DOWN 不能分别登记。

### 4.2 `assert_allowed()` 方向盲

```sql
-- postgres_migration_ledger_control.sql:189-193
SELECT a.file_sha256
  INTO v_applied_sha
  FROM public.gcos_migration_applied a
 WHERE a.migration_id = p_migration_id;
```

已 UP 的 migration 在申请 DOWN 时被当作已执行或 SHA 不匹配。

### 4.3 `attempt_begin()` 方向盲

```sql
-- postgres_migration_ledger_control.sql:267-271
SELECT a.file_sha256
  INTO v_applied_sha
  FROM public.gcos_migration_applied a
 WHERE a.migration_id = p_migration_id;
```

DOWN attempt 在迁移事务开始前即被拒绝。

### 4.4 DOWN 顺序声明与实现不一致

控制文件声明：

```text
-- postgres_migration_ledger_control.sql:24-27
Execution order is defined solely by step_order: UP ascending, DOWN
descending. step_order is unique per direction. ... DOWN is the exact reverse.
```

但 harness 忽略 `_order`：

```python
# RT_MIGRATION_HARNESS.py:299-300
for mid, rel, _order in NEW_DOWN:
    apply_one(args.db, mid, rel, "DOWN", log_path)
```

### 4.5 UNKNOWN 可被二次 finish 改写

```sql
-- postgres_migration_ledger_control.sql:382-386
SELECT * INTO v_attempt
  FROM public.gcos_migration_attempt
 WHERE attempt_id = p_attempt_id
   AND attempt_status IN ('ATTEMPTING','UNKNOWN')
 FOR UPDATE;
```

### 4.6 注册源分裂

```text
控制 seed：0001–0015，共 34 行
harness 注册：0016–0022，共 14 行
完整注册行：48 行 / 24 个 migration_id
```

审计结论明确：冻结 seed 不代表 0001–0022 完整运行注册表。

---

## 5. 为什么不能只在非冻结文件中修复

1. 数据库函数 `assert_allowed()` / `attempt_begin()` 是生命周期门禁本身。  
   只改 harness 无法改变数据库层拒绝 DOWN 的行为。

2. `gcos_migration_applied` 主键结构在控制 SQL 内。  
   只改 harness 无法让同一 migration 的 UP 与 DOWN 同时留下合法 APPLIED 行。

3. `attempt_finish()` 的 UNKNOWN 二次改写漏洞在控制 SQL 内。  
   只改 harness 只能靠调用约定规避，不能形成结构约束，违反“UNKNOWN 安全阻断和受控恢复”的目标。

4. 建立 successor registry 虽然可避免“原地修改”冻结控制文件，但会改变权威来源，必须同步声明旧文件为历史快照、更新派生 ledger/校验器/SHA 清单并重新冻结。  
   这属于治理变更，不属于阶段 A 的静默源码修复。

5. 任务明确禁止以绕过 Ledger 的直接 SQL 结构验证替代真实生命周期验收。  
   任何 harness 层绕过方案都不满足验收目标。

---

## 6. 正式判定

```text
FREEZE BOUNDARY: CROSSED — MANDATORY
PHASE A IMPLEMENTATION: STOPPED
SOURCE MODIFICATIONS: NONE
FROZEN CONTROL FILE CHANGE: NOT PERMITTED WITHOUT DECISION
DECISION REQUEST: REQUIRED
PHASE B: NOT AUTHORIZED
```

结论：阶段 A 无法在保持冻结控制文件、冻结执行器与冻结权威清单完全不变的前提下修复审计发现的 P0/P1 根因。已按任务书停止，不实施任何源码修改，转交创始人决策。

---

## 7. 本轮未执行事项

```text
修改 infrastructure/db/postgres_migration_ledger_control.sql：未执行
修改 RT_MIGRATION_HARNESS.py：未执行
修改 0001–0022 Migration：未执行
执行 SQL/DDL/DML：未执行
连接 PostgreSQL/Redis/生产库：未执行
执行 UP/DOWN/Migration：未执行
运行阶段 A 测试：未执行（门禁停止，尚无修复对象）
执行阶段 B roundtrip：未执行
修改既有冻结报告或 SHA 清单：未执行
```
