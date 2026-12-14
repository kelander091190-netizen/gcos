# 问题清单、分级与最小修复方案

**任务：** `GCOS-MIGRATION-LEDGER-ROUNDTRIP-INDEPENDENT-AUDIT-001`  
**性质：** 独立审计建议，不是实施授权  
**结论：** `FAIL`

---

## 1. 分级定义

| 级别 | 含义 |
|---|---|
| P0 | 阻断 full UP → DOWN → UP 生命周期，或造成真实状态不可信 |
| P1 | 严重安全/一致性缺口，修复前不得作为完整 roundtrip 验收 |
| P2 | 治理、可审计性或历史一致性问题，应修复但不单独定义本轮主阻断 |
| P3 | 文档或表述优化 |

---

## 2. P0 问题

### MLR-P0-01 APPLIED 状态键方向盲

- **文件：** `infrastructure/db/postgres_migration_ledger_control.sql`
- **行号：** `61-71`（核心 `:62`）
- **文件 SHA-256：** `f2bab4253e85d3d018147bfa5ba44b0bbdc1525bd0a75d938747e64ba3d28621`
- **问题：** `migration_id TEXT PRIMARY KEY`，`direction` 不参与唯一身份。
- **影响：** UP 与 DOWN 不能分别登记；DOWN 无法作为独立状态存在。
- **可复现证据：** `AUDIT_VERIFY_FINAL.log` 中 `FAIL APPLIED_PK_DIRECTION_SAFE [P0]`。
- **最小修复：** 将唯一键改为 `(migration_id, direction)`，或采用等价的方向化状态表；迁移既有 APPLIED 行时保持当前 UP 语义不变。

### MLR-P0-02 assert_allowed 把已 UP 的 Migration 永久阻断

- **文件：** `infrastructure/db/postgres_migration_ledger_control.sql`
- **行号：** `189-203`（核心 `:192`）
- **文件 SHA-256：** 同上
- **问题：** `WHERE a.migration_id = p_migration_id` 无 direction 条件。
- **影响：** 合法 DOWN 被判为 `MIGRATION_SHA_MISMATCH` 或 `MIGRATION_ALREADY_APPLIED`。
- **可复现证据：** `MIGRATION_DOWN.log:13`。
- **最小修复：** 所有 APPLIED 查询改为 `(migration_id, direction)`；允许 UP/DOWN 两种方向各自的状态记录，并禁止同方向重放。

### MLR-P0-03 attempt_begin 在事务前阻断 DOWN

- **文件：** `infrastructure/db/postgres_migration_ledger_control.sql`
- **行号：** `267-281`
- **文件 SHA-256：** 同上
- **问题：** 复制了方向盲 APPLIED 检查。
- **影响：** DOWN attempt 无法开启，`MIGRATION_DOWN.log` 的错误正发生在此。
- **最小修复：** 与 `assert_allowed` 同步改为方向化检查；不要在 attempt_begin 中把已 UP 视为已 DOWN。

### MLR-P0-04 DOWN step_order 不是 UP 逆序

- **文件：**
  - `infrastructure/db/postgres_migration_ledger_control.sql`，`:24-27,524-557`
  - `RT_MIGRATION_HARNESS.py`，`:49-67`
- **SHA-256：**
  - 控制 SQL：`f2bab4253e85d3d018147bfa5ba44b0bbdc1525bd0a75d938747e64ba3d28621`
  - harness：`90a5edb68cfb8b9b293c2eddd00d4f9804a3dfe3123459e986f557f51f00ebf7`
- **问题：** DOWN 降序得到 `0001...0015,0020...0016,0021,0022`，不是 UP 逆序。
- **可复现证据：** `AUDIT_VERIFY_FINAL.log`：`DOWN_ORDER_OK=False`，`FAIL DOWN_ORDER_DESCENDING_REVERSE [P0]`。
- **最小修复：** 按 UP 序列完全逆序重算 DOWN `step_order`；新值必须避开冻结段或经批准整体重冻结；不能仅改注释。

### MLR-P0-05 Down PASS 来自绕过账本的直接 SQL

- **文件：**
  - `RT_DOWN_STRUCTURAL.py`，`:5-8,22-34`
  - `STRUCTURE_AND_SECURITY_RERUN.log`，`:22-44`
  - `MIGRATION_DOWN.log`，`:13`
- **SHA-256：**
  - `RT_DOWN_STRUCTURAL.py`：`7363139065c50cab8269154292f93d692d607641bacdf83d5f0a4c8a0c9c5bd1`
  - `STRUCTURE_AND_SECURITY_RERUN.log`：`c64238505bb38c969262ea47108190adbe92fae75eaf0ff16ba740db980f693a`
  - `MIGRATION_DOWN.log`：`9272b0f82611eaee9d9aba659574c16227a22890630970a3d6fc3046a23ac466`
- **问题：** 脚本原文明确“does not use the migration ledger”。
- **影响：** 既有 Down PASS 只能证明 SQL 文件结构可用，不能证明账本生命周期。
- **最小修复：** 修复 P0-01～04 后，在隔离库真实执行 ledger-driven `UP → DOWN → UP`，保留 attempt/APPLIED 原始行证据。

---

## 3. P1 问题

### MLR-P1-01 0016–0022 注册源与冻结 seed 分裂

- **文件：**
  - `infrastructure/db/postgres_migration_ledger_control.sql`，`:514-581`
  - `RT_MIGRATION_HARNESS.py`，`:160-193`
- **问题：** 冻结 seed 只到 0015；0016–0022 由 harness 运行时 INSERT。
- **影响：** 没有单一权威注册清单；seed 文件不能代表实际运行注册表。
- **最小修复：** 经批准后建立新的统一注册来源或显式扩展版本化 seed，保证 0001–0022 可单一溯源。

### MLR-P1-02 执行器按硬编码列表而非 step_order 排序

- **文件：** `RT_MIGRATION_HARNESS.py`
- **行号：** `:59-67,299-300`
- **问题：** `_order` 被忽略，`for mid, rel, _order in NEW_DOWN:` 按字面列表执行。
- **影响：** `step_order` 即使正确也不会被真实使用。
- **最小修复：** 从 registry 读取并按方向排序，UP 升序、DOWN 降序；保留 allowlist 但不得用它替代排序。

### MLR-P1-03 UNKNOWN 可被 attempt_finish 二次改写

- **文件：** `infrastructure/db/postgres_migration_ledger_control.sql`
- **行号：** `:382-386,393-424`
- **问题：** SELECT 条件包含 `attempt_status IN ('ATTEMPTING','UNKNOWN')`。
- **影响：** 可在没有 `attempt_resolve` 证据的情况下把 UNKNOWN 改为 SUCCEEDED/FAILED。
- **最小修复：** `attempt_finish` 只接受 `ATTEMPTING`；UNKNOWN 只能经 `attempt_resolve` 解除。

### MLR-P1-04 最终报告表述边界不足

- **文件：** `RUNTIME_INTEGRATION_FINAL_REPORT.md`
- **行号：** `:20`
- **SHA-256：** `49bd0cb3e807e01a9db22763edbe028be21c81661786a9b72fa9e938d1f8de59`
- **问题：** `DOWN STRUCTURAL VERIFICATION: PASS` 未限定为“直接 SQL 结构验证”。
- **最小修复：** 后续报告必须写为 `DOWN SQL STRUCTURAL VERIFICATION: PASS; LEDGER DOWN LIFECYCLE: NOT PASS / NOT TESTED`，直至真实 roundtrip 通过。

### MLR-P1-05 UNKNOWN 全局停止不是结构约束

- **文件：** `infrastructure/db/postgres_migration_ledger_control.sql`
- **行号：** `:105-125`
- **问题：** `assert_no_unknown_attempt` 只按同 id/direction 过滤。
- **最小修复：** 增加全局 UNKNOWN 门禁，或在执行器中实现同等等价并由测试证明。

---

## 4. P2 问题

### MLR-P2-01 resolve 证据仅做非空检查

- **文件：** `infrastructure/db/postgres_migration_ledger_control.sql`
- **行号：** `:456-459`
- **最小修复：** 要求证据指向已归档文件/授权记录，并校验存在性或签名。

### MLR-P2-02 派生 ledger 只覆盖 0001–0015

- **文件：** `docs/MIGRATION_EXECUTION_LEDGER.md`
- **行号：** `:1-8`
- **SHA-256：** `4346854398ad7f4fb0b1bb446ce7a945a29d82924450286eecc1fcf595e86fc6`
- **最小修复：** 重新生成或新增完整 0001–0022 派生视图，并注明其不是数据库真实注册记录。

### MLR-P2-03 历史 step_order 冲突

- **文件：** `MIGRATION_0021_UP.log`
- **行号：** `:12-13`
- **SHA-256：** `1a43860743a17afec6de7de1034e5f87f043de0b65e29868c36003ea3c40f9df`
- **问题：** `(DOWN,983)` 与冻结 0015 DOWN 冲突。
- **当前状态：** harness 已改 0020=982，静态无冲突；控制文件仍未纳入 0021/0022。
- **最小修复：** 与 P1-01 合并处理。

---

## 5. 修复后必须重跑的验收

不得只做静态检查。至少需要：

1. 冻结/受控扩展后的注册 SHA 与磁盘文件 48/48 一致。
2. `step_order` UP 升序、DOWN 完全逆序，且执行器按 registry 排序。
3. 隔离库真实 ledger-driven `UP → DOWN → UP` 全流程 PASS。
4. APPLIED 行分别存在 UP 和 DOWN 状态，无重复/覆盖。
5. 同方向重复执行被阻断。
6. 不同方向合法执行被允许。
7. `UNKNOWN` 不能被 `attempt_finish` 二次改写。
8. `attempt_resolve` 缺证据/无 APPLIED/有 APPLIED 三类负向测试 PASS。
9. 全局 UNKNOWN 存在时新 attempt 被阻断。
10. 独立复审并生成新的 SHA 清单。

---

## 6. 授权边界

```text
本审计不授权：
- 修改控制 SQL
- 修改执行器
- 修改 0001–0022 Migration
- 执行任何 UP/DOWN/DDL/DML
- 连接生产库或 Redis
- 进入 S6–S8
```

所有修复必须另行取得创始人明确授权。
