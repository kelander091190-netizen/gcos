# 数据库现状证据（仅既有证据，不连接数据库）

**任务：** `GCOS-MIGRATION-LEDGER-ROUNDTRIP-PHASE-B-AUTHORIZATION-PACKAGE-001`  
**证据等级：** `VERIFIED`（既有报告/日志直接支持）、`PARTIAL`（静态/离线/派生）、`UNKNOWN`（证据不足或未检查）

---

## 1. 当前 Migration 注册状态

### 1.1 核心数字

```text
REGISTRY_ROWS=48
MIGRATION_IDS=24
CONTROL_SEED_ROWS=34
RUNTIME_HARNESS_ROWS=14
```

- 48 行 = 24 个 migration_id × 2 个 direction（UP/DOWN），**不是 48 个 migration**。
- 唯一 migration_id 为 24：`0001`–`0015` 段因别名/补丁拆分为 17 个 id，`0016`–`0022` 为 7 个 id。

### 1.2 历史注册来源分裂（旧控制文件视角）

| 来源 | 范围 | 行数 | 等级 |
|---|---|---:|---|
| 冻结控制 seed `gcos_migration_registry_seed()` | 0001–0015 | 34 | VERIFIED |
| 运行时 harness `register_new()` | 0016–0022 | 14 | VERIFIED |

关键原文：

```text
0001–0022 的注册证据分为“冻结控制文件 seed（0001–0015）”和“运行时 harness 注册（0016–0022）”两个来源，不是单一完整注册表。
```

逐行证据：`GCOS_MIGRATION_LEDGER_ROUNDTRIP_INDEPENDENT_AUDIT_001/REGISTRATION_COMPLETENESS_0001_0022_FINAL.csv` 48 行 `sha_match=PASS`。

### 1.3 V2 successor 单一注册（权威视角）

```text
SINGLE AUTHORITATIVE REGISTRY: 0001-0022 / 48 rows / 24 ids
EXECUTOR_VERIFY.json: authority=SUCCESSOR_V2, rows=48, migration_ids=24
REGISTRY: 48/48 SHA match, DOWN exact reverse
```

- 权威表：`gcos_migration_registry_v2`。
- 派生只读视图：`docs/MIGRATION_EXECUTION_LEDGER_V2.md`（24 行 UP + 24 行 DOWN）。
- 该视图明确声明不是数据库查询，不证明 Phase B 运行态。

---

## 2. 已应用 Migration 清单与结构版本

### 2.1 历史真实 UP 执行

| 数据库 | 日期 | 执行结果 | 等级 |
|---|---|---|---|
| `gcos_mvp05_s2_test` | 2026-11-28 | step 1–14 真实提交；step 15 `0014a_cart_guard_fix` 失败回滚；step 16 `0014_cart`、step 17 `0015_security_definer_owner_hardening` 未执行 | VERIFIED |
| `gcos_mvp05_rt_down_test` | 2026-12-02 | harness 24 个 id 全部 `APPLIED <id>:UP` + `ATTEMPT_SUCCEEDED <id>:UP` | VERIFIED（历史日志） |
| `gcos_mvp05_rt_test` | 2026-12-02 | 0016–0022 账本/结构 83/83 PASS；DEF-30 definer 30→30 | VERIFIED（历史证据） |

`B_FULL_UP_MIGRATION_EXECUTION_REPORT.md` 关键原文：

```text
最终状态：FAIL — MIGRATION EXECUTION STOPPED AT STEP 15
未执行 postgres_migration_ledger_control.sql 以创建数据库内账本表；数据库侧 gcos_migration% 表数保持 0。
```

### 2.2 Down 证据边界

- `MIGRATION_DOWN_STRUCTURAL.log` 与 `STRUCTURE_AND_SECURITY_RERUN.log` 中 0016–0022 的 Down PASS 来自 `RT_DOWN_STRUCTURAL.py` 直接执行 SQL，在可弃库重建后验证结构。
- 独立审计明确：这些 PASS **绕过账本**，只证明 SQL 结构 Down，不证明 Ledger 生命周期 Down。
- `RUNTIME_INTEGRATION_FINAL_REPORT.md` 的 `DOWN STRUCTURAL VERIFICATION: PASS` 不得表述为账本 roundtrip PASS。

### 2.3 当前数据库结构版本

不存在单一权威“当前结构版本”结论。既有证据为分库快照：

| 库 | 结论 |
|---|---|
| `gcos_mvp05_s2_test` | 基础库到 step 14；表 31 / 索引 92 / 约束 168 / 函数 33 / 触发器 9 / RLS 19 / Policy 19；cart 与库内账本表 ABSENT |
| `gcos_mvp05_rt_test` | 0016–0022 结构/账本 83/83 PASS；DEF-30 30→30 |
| `gcos_mvp05_rt_down_test` | 可弃库 24 UP 全 APPLIED；随后 0016–0022 Down 结构验证 definer 30→27 |

```text
真实数据库 V2 表状态: UNKNOWN
V2 DDL 执行次数: 0（Phase A 全程无数据库连接）
```

---

## 3. 各 Migration 的 UP/DOWN 状态

### 3.1 历史控制文件方向盲缺陷（VERIFIED）

| 编号 | 缺陷 | 证据 |
|---|---|---|
| MLR-P0-01 | `gcos_migration_applied` 主键只有 `migration_id` | 独立审计第 52–68 行 |
| MLR-P0-02 | `assert_allowed()` 方向盲查 APPLIED | 同上 |
| MLR-P0-03 | `attempt_begin()` 方向盲查，DOWN 无法开启 | 同上 |
| MLR-P0-04 | DOWN `step_order` 非 UP 逆序；harness 用硬编码 `NEW_DOWN` | 同上 |
| MLR-P0-05 | 既有 ledger 驱动 DOWN 真实失败；PASS 来自绕过账本 | `MIGRATION_DOWN.log:13` |

真实异常短句：

```text
MIGRATION_SHA_MISMATCH: 0020_guest_order_trust_anchor already applied with SHA ...
cannot treat ... as executed
```

### 3.2 V2 状态机预期（PARTIAL — 离线/静态）

```text
NO_STATE --UP(gen=1)--> UP
UP      --DOWN(gen=2)--> DOWN
DOWN    --UP(gen=3)--> UP
```

- 当前表 `gcos_migration_current_v2`，键 `migration_id`。
- 历史表 `gcos_migration_applied_v2`，键 `(migration_id, direction, generation)`。
- 禁止同方向重放、无 UP 的 DOWN、陈旧 generation。
- DOWN 使用 direction-local `step_order 1..24`，为 UP 完全逆序。
- 证据：离线 16/16 PASS、静态 11/11 PASS、模拟 `24/24/24, history=72, attempts=72 PASS`。

**边界：** V2 生命周期仅存在于文件与离线模拟中；真实数据库尚未建立 V2 表、未执行 ledger-driven roundtrip。

---

## 4. UNKNOWN / ATTEMPTING / FAILED 状态

### 4.1 既有审计发现（VERIFIED — 静态）

| 项 | 历史行为 | 等级 |
|---|---|---|
| 同 id/direction UNKNOWN 阻断 | `assert_no_unknown_attempt()` 局部结构强制 | VERIFIED |
| 全局 UNKNOWN 阻断 | 只按同 id/direction 过滤，非结构约束 | MLR-P1-05 |
| UNKNOWN 被 `attempt_finish` 二次改写 | SELECT 含 `('ATTEMPTING','UNKNOWN')` | MLR-P1-03 |
| resolve 证据仅非空字符串 | 不验证存在性/授权/SHA | MLR-P2-01 |
| 正常 FAILED 路径 | `attempt_finish(...,'FAILED')` → `ROLLED_BACK`，不与 APPLIED 共存 | VERIFIED 静态分析 |

### 4.2 真实 DB 中是否存在这些行？

```text
既有证据中未发现真实 UNKNOWN / ATTEMPTING / FAILED migration attempt 行。
PASS LEDGER_NO_UNKNOWN_NEW_ATTEMPTS 只证明“没有新的 UNKNOWN attempt”。
RUNTIME_INTEGRATION_TEST.log 中的 UNKNOWN/pending 属于 checkout_attempt 业务状态，与 migration ledger 无关。
MIGRATION_DOWN.log:13 是 attempt_begin 阶段 SHA_MISMATCH 阻断，未形成 FAILED/UNKNOWN 终态行。
当前真实库 attempt 表状态: UNKNOWN（本轮未连接）
```

### 4.3 V2 修复与未验证边界（PARTIAL）

- 任意 `attempt_status='UNKNOWN'` 全局阻断所有新 attempt。
- `attempt_finish_v2` 只接受 `ATTEMPTING`；UNKNOWN 只能经 `attempt_resolve_v2()` 终态化。
- resolve 必须提供证据引用（长度 ≥8）、小写 hex(64) 证据 SHA-256、与 APPLIED 历史一致的解析结果。
- 上述语义已在离线测试与静态 SQL 中验证，真实运行态尚未验证。

---

## 5. 历史控制文件与 successor 的关系

| 项 | 值 | 等级 |
|---|---|---|
| 旧控制文件 | `infrastructure/db/postgres_migration_ledger_control.sql` | VERIFIED |
| 旧 SHA | `f2bab4253e85d3d018147bfa5ba44b0bbdc1525bd0a75d938747e64ba3d28621` | VERIFIED |
| 旧状态 | `HISTORICAL — NOT AUTHORITATIVE` | VERIFIED |
| 新权威 | `infrastructure/db/postgres_migration_ledger_control_v2.sql` | VERIFIED |
| 新 SHA | `a1ee16cadfd03d1cfd5099338fe74d3d961128f5582d92a72a4e0a5df09c62c2` | VERIFIED |
| 新状态 | `SUCCESSOR_V2_AUTHORITATIVE` | VERIFIED |
| 权威索引 | `docs/MIGRATION_LEDGER_AUTHORITY_STATUS.md` | VERIFIED |
| 派生账本 | `docs/MIGRATION_EXECUTION_LEDGER_V2.md` | VERIFIED 派生 |
| 旧派生账本 | `docs/MIGRATION_EXECUTION_LEDGER.md`（仅 0001–0015，HISTORICAL） | VERIFIED |

权威索引原文：

```text
LEGACY CONTROL SHALL NOT BE USED AS AUTHORITATIVE.
SUCCESSOR V2 IS THE SOLE AUTHORITATIVE CONTROL SOURCE.
NO DUAL-AUTHORITY MODE IS PERMITTED.
```

旧 APPLIED 行不自动导入、不静默改写；只能显式调用：

```sql
SELECT public.gcos_migration_import_legacy_applied_v2('FOUNDER-AUTHORIZED-EVIDENCE-REF');
```

遇 DOWN 行、SHA 冲突、未注册 migration 或当前状态冲突时 STOP。证据：`IMPORT FUNCTION EXECUTED: NO`。

---

## 6. 证据等级汇总与缺口

| 主题 | 等级 |
|---|---|
| 48 行 / 24 id / 34+14 来源分裂 | VERIFIED |
| V2 权威 48/24、DOWN 逆序、SHA 48/48 | VERIFIED（静态/离线） |
| 0001–0014 UP 真实提交、0014a 失败、0015 未执行 | VERIFIED |
| 0016–0022 UP + Down 结构验证（历史隔离库） | VERIFIED（历史） |
| 方向盲 APPLIED / assert / attempt_begin | VERIFIED |
| Down PASS 来自绕过账本的直接 SQL | VERIFIED |
| UNKNOWN 局部阻断 / 全局非结构 / 二次改写缺口 | VERIFIED 静态 |
| 真实 DB 中 UNKNOWN/FAILED 行 | UNKNOWN（未发现；未实时穷尽核验） |
| V2 状态机与 UNKNOWN 恢复 | PARTIAL（离线/静态） |
| 真实数据库当前结构版本 | PARTIAL（分库快照） |
| 真实数据库 V2 表状态 | UNKNOWN |
| 控制文件权威切换 | VERIFIED 静态 |
| PHASE B 授权状态 | VERIFIED — NOT AUTHORIZED |

### 待 Phase B 预检关闭的 UNKNOWN

1. 目标库实时身份与隔离状态。
2. 目标库是否已有 V2 表或旧 APPLIED 行。
3. 目标库 attempt 表是否存在 UNKNOWN/ATTEMPTING/FAILED 行。
4. 0014a/0014/0015 的真实 DOWN 从未验证。
5. 真实 ledger-driven `UP → DOWN → UP` 从未执行。

---

## 7. 关键证据文件

- `.../GCOS_MIGRATION_LEDGER_ROUNDTRIP_INDEPENDENT_AUDIT_001/MIGRATION_LEDGER_ROUNDTRIP_INDEPENDENT_AUDIT.md`
- `.../GCOS_MIGRATION_LEDGER_ROUNDTRIP_INDEPENDENT_AUDIT_001/FINDINGS_AND_MINIMAL_FIX_PLAN.md`
- `.../GCOS_MIGRATION_LEDGER_ROUNDTRIP_INDEPENDENT_AUDIT_001/UNKNOWN_FAILURE_RECOVERY_ANALYSIS.md`
- `.../GCOS_MIGRATION_LEDGER_ROUNDTRIP_INDEPENDENT_AUDIT_001/REGISTRATION_COMPLETENESS_0001_0022_FINAL.csv`
- `.../GCOS_MIGRATION_LEDGER_ROUNDTRIP_REPAIR_001/PHASE_A_FINAL_REPORT.md`
- `.../GCOS_MIGRATION_LEDGER_ROUNDTRIP_REPAIR_001/MIGRATION_LEDGER_V2_STATE_MODEL.md`
- `.../GCOS_MIGRATION_LEDGER_ROUNDTRIP_REPAIR_001/HISTORICAL_STATE_COMPATIBILITY.md`
- `docs/MIGRATION_LEDGER_AUTHORITY_STATUS.md`
- `docs/MIGRATION_EXECUTION_LEDGER_V2.md`
- `.../B_FULL_UP_MIGRATION_EXECUTION_REPORT.md`
- `.../GCOS_MVP05_BUYER_CHECKOUT_RUNTIME_INTEGRATION_001/RUNTIME_INTEGRATION_FINAL_REPORT.md`
- `.../GCOS_MVP05_BUYER_CHECKOUT_RUNTIME_INTEGRATION_001/MIGRATION_DOWN_UP.log`
- `.../GCOS_MVP05_BUYER_CHECKOUT_RUNTIME_INTEGRATION_001/MIGRATION_DOWN.log`
- `.../GCOS_MVP05_BUYER_CHECKOUT_RUNTIME_INTEGRATION_001/MIGRATION_DOWN_STRUCTURAL.log`
