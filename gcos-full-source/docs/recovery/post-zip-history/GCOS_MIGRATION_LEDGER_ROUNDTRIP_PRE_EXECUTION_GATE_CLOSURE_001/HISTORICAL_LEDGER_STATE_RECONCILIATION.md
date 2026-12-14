# Historical Ledger State Reconciliation

**任务：** `GCOS-MIGRATION-LEDGER-ROUNDTRIP-PRE-EXECUTION-GATE-CLOSURE-001`  
**方法：** 仅整理既有报告、日志、冻结控制文件与 successor V2 证据；未连接 PostgreSQL/Redis，未执行 SQL/DDL/DML/Migration  
**核心口径：** 不清空、不覆盖、不静默改写历史；真实库状态仍为 `UNKNOWN`

---

## 1. 证据等级定义

| 等级 | 含义 |
|---|---|
| `VERIFIED` | 既有报告/日志直接支持，且可被复核 |
| `PARTIAL` | 静态、离线或派生证据；不足以证明真实运行态 |
| `UNKNOWN` | 证据不足、未实时检查或本轮明确禁止补查 |

---

## 2. 历史 APPLIED / ATTEMPTING / UNKNOWN / FAILED 状态总表

| 主题 | 既有证据 | 等级 |
|---|---|---|
| 48 行 / 24 id / 34 + 14 双源注册 | Phase B 数据库现状证据、独立审计 | `VERIFIED` |
| 冻结控制 seed 覆盖 0001–0015，共 34 行 | 旧控制文件与审计 CSV | `VERIFIED` |
| harness 注册 0016–0022，共 14 行 | 运行态历史日志 | `VERIFIED` |
| 历史方向盲主键、方向盲断言、DOWN 非逆序、绕过账本 Down PASS | 独立审计 | `VERIFIED` |
| `gcos_mvp05_s2_test` step 1–14 真实提交；step 15 `0014a` 失败回滚；step 16/17 未执行 | `B_FULL_UP_MIGRATION_EXECUTION_REPORT.md` 等 | `VERIFIED` 历史 |
| `gcos_mvp05_rt_down_test` 24 个 id 的 `APPLIED <id>:UP` + `ATTEMPT_SUCCEEDED` | 历史 harness 日志 | `VERIFIED` 历史日志 |
| `gcos_mvp05_rt_test` 0016–0022 账本/结构 83/83 PASS、DEF-30 30/30 | 历史运行态证据 | `VERIFIED` 历史 |
| 0016–0022 的 Down PASS | `RT_DOWN_STRUCTURAL.py` 直接 SQL，绕过账本 | `VERIFIED` 结构 / 不可作为账本 roundtrip |
| 真实库是否仍存在旧 APPLIED 行 | 未连接、未实时穷尽核验 | `UNKNOWN` |
| 真实 attempt 是否含 ATTEMPTING 行 | 既有证据未发现；未实时核验 | `UNKNOWN` |
| 真实 attempt 是否含 UNKNOWN 行 | 既有证据未发现；`LEDGER_NO_UNKNOWN_NEW_ATTEMPTS` 只证明无新增；业务 `checkout_attempt` 的 UNKNOWN/pending 不属账本 | `UNKNOWN` |
| 真实 attempt 是否含 FAILED 行 | 既有证据未发现；未实时核验 | `UNKNOWN` |
| `MIGRATION_DOWN.log:13` 的 SHA_MISMATCH | `attempt_begin` 阶段阻断，未形成 FAILED/UNKNOWN 终态行 | `VERIFIED` |
| V2 表是否在真实库存在 | V2 DDL 执行次数 0；本轮未连接 | `UNKNOWN` |
| V2 状态机、全局 UNKNOWN 阻断、resolve 证据校验 | 静态 SQL + 离线测试 | `PARTIAL` |
| 真实 ledger-driven `UP → DOWN → UP` | 从未执行 | `NOT EXECUTED` |

```text
HISTORICAL INCONSISTENCY: PROVEN
CURRENT REAL DATABASE STATE: UNKNOWN
EXISTING UNKNOWN/ATTEMPTING/FAILED ROWS: NOT FOUND IN EXISTING EVIDENCE / LIVE UNKNOWN
```

---

## 3. 历史缺陷与 successor V2 的对应关系

| 历史缺陷 | 旧行为 | V2 处置 | 证据等级 |
|---|---|---|---|
| 方向盲主键 | `gcos_migration_applied` 主键仅 `migration_id` | `applied_v2` 键 `(migration_id, direction, generation)` | `PARTIAL` 静态/离线 |
| 方向盲断言 | `assert_allowed()` 不区分方向 | `_v2` 断言按方向与 generation | `PARTIAL` |
| DOWN 无法开启 | `attempt_begin()` 查 APPLIED 后阻断 | 合法 `UP → DOWN → UP` 状态机 | `PARTIAL` |
| DOWN 非严格逆序 | harness 使用硬编码 `NEW_DOWN` | registry `step_order`，`down_step = 25 - up_step` | `PARTIAL` |
| UNKNOWN 可二次改写 | `attempt_finish` 接受 UNKNOWN | 只接受 `ATTEMPTING`；UNKNOWN 只能 `attempt_resolve_v2` | `PARTIAL` |
| 局部 UNKNOWN 阻断 | 只按同 id/direction 阻断 | 任意 `attempt_status='UNKNOWN'` 全局阻断 | `PARTIAL` |
| resolve 证据不足 | 非空字符串即可 | 证据引用长度 ≥8、小写 hex(64) SHA、与 APPLIED 历史一致 | `PARTIAL` |
| 注册双源 | 0001–0015 seed + 0016–0022 harness | `gcos_migration_registry_v2` 48 行 / 24 id 唯一权威 | `PARTIAL` 静态 |

V2 静态证据：successor SHA `a1ee16cadfd03d1cfd5099338fe74d3d961128f5582d92a72a4e0a5df09c62c2`；legacy SHA `f2bab4253e85d3d018147bfa5ba44b0bbdc1525bd0a75d938747e64ba3d28621` 未变；离线 16/16、静态 11/11、模拟 `24/24/24, history=72, attempts=72 PASS`。

---

## 4. 旧 APPLIED 与 V2 的冲突处理规则

```text
LEGACY CONTROL: HISTORICAL — NOT AUTHORITATIVE
SUCCESSOR V2: SOLE AUTHORITATIVE CONTROL SOURCE
NO DUAL-AUTHORITY MODE IS PERMITTED
LEGACY ROWS: NOT AUTO-IMPORTED, NOT SILENTLY REWRITTEN
IMPORT FUNCTION EXECUTED: NO
```

唯一允许的历史导入入口：

```sql
SELECT public.gcos_migration_import_legacy_applied_v2('FOUNDER-AUTHORIZED-EVIDENCE-REF');
```

导入规则：

1. 证据引用长度 ≥8，必须可审计。
2. 旧方向含非 UP 立即 STOP。
3. 每条旧 UP 必须在 V2 registry 中存在 `migration_id:UP`。
4. 旧 SHA 必须与 V2 `expected_sha256` 一致。
5. 以 `generation=1` 写入 V2 history/current。
6. 若 V2 当前状态已存在，STOP，不覆盖。
7. 不修改旧表、不删除旧行、不改写历史日志。

STOP 码：

```text
LEGACY_DOWN_STATE_UNEXPECTED
MIGRATION_LEGACY_NOT_REGISTERED
MIGRATION_LEGACY_SHA_CONFLICT
MIGRATION_LEGACY_STATE_CONFLICT
```

任一 STOP 码出现时，执行方不得自行修复；必须保留证据并提交创始人决策。

---

## 5. T0 预检必须关闭的 UNKNOWN

创始人授权后、任何 Migration 执行前，必须在指定目标库只读确认：

| # | 预检项 | 关闭标准 |
|---|---|---|
| 1 | 目标库实时身份与隔离状态 | 与 `TARGET_DATABASE_FINAL_IDENTITY.md` 完全一致 |
| 2 | V2 表/行是否存在 | 无冲突；若存在旧 APPLIED 或 V2 行，STOP 并走显式处置 |
| 3 | attempt 异常行 | `UNKNOWN=0`、`ATTEMPTING=0`、`FAILED=0`；任一非 0 即 STOP |
| 4 | 48 个 Migration 文件 SHA | 与 successor V2 registry 48/48 一致 |
| 5 | successor 唯一入口 | 仅 `migration_ledger_executor_v2.py`，旧 harness 不作为入口 |
| 6 | 逻辑备份 | 指定目标库备份完成、可读取、恢复抽样 PASS |
| 7 | 不可逆 Down 人工确认点 | 风险矩阵中每个高风险点都有确认记录；0015 不自动 Down |

---

## 6. 处理原则与禁止事项

```text
不清空历史账本
不覆盖历史账本
不重写历史账本
不补写 APPLIED/SUCCEEDED
不删除 UNKNOWN 行
不直接 UPDATE 状态绕过 attempt_resolve_v2
不把绕过账本的结构 PASS 写成账本 roundtrip PASS
不把离线模拟写成真实数据库执行
不因超时推断成功或失败
不切换生产库作为恢复 fallback
```

---

## 7. 最终判定

```text
HISTORICAL_STATE_RECONCILIATION: READY WITH CONDITIONS
HISTORICAL INCONSISTENCY: PROVEN
SUCCESSOR V2 STATIC AUTHORITY: VERIFIED
REAL DATABASE STATE: UNKNOWN — MUST BE CLOSED BY AUTHORIZED T0 PRECHECK
LEGACY IMPORT: NOT EXECUTED / NOT AUTHORIZED BY THIS TASK
PHASE B REAL DATABASE ROUNDTRIP: NOT AUTHORIZED
```
