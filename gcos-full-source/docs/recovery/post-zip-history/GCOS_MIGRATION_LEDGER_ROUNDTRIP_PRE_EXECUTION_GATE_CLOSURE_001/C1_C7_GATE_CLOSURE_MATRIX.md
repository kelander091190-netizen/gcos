# C1–C7 Gate Closure Matrix

**任务：** `GCOS-MIGRATION-LEDGER-ROUNDTRIP-PRE-EXECUTION-GATE-CLOSURE-001`  
**依据：** `GCOS_MIGRATION_LEDGER_ROUNDTRIP_PHASE_B_AUTHORIZATION_PACKAGE_001/PHASE_B_AUTHORIZATION_PACKAGE.md`  
**任务性质：** 执行前 Gate Closure 证据整理；不是 Phase B 执行授权  
**编制日期：** 2026-12-02  
**最终状态：** `READY WITH CONDITIONS`  
**执行状态：** `PHASE B REAL DATABASE ROUNDTRIP: NOT AUTHORIZED`

---

## 1. 本轮边界与判定口径

本轮只使用既有文档、日志、SQL 文件和源码证据。未连接 PostgreSQL 或 Redis，未执行 SQL、DDL、DML、UP、DOWN 或任何 Migration，未修改源码、控制文件、数据库结构或历史账本，未删除、覆盖、清理任何备份，未连接生产环境，未启动 S6–S8。

条件状态使用以下四类：

```text
STATIC-CLOSED:       静态/文档级证据已充分，不依赖实时数据库连接
PARTIAL-STATIC:      静态子证据已关闭，但运行态或创始人决策子项仍开放
OPEN-BLOCKED:        本轮无法关闭；未关闭前不得进入 Phase B 执行
CLOSED:              全部关闭，可进入执行
```

重要结论：**C1–C7 中没有一条在本轮达到完整 `CLOSED`。** 原因不是授权包证据不足，而是这些条件本身要求创始人最终授权、唯一目标库选择或授权后实时预检。本轮能关闭的是不依赖数据库的静态子证据。

---

## 2. C1–C7 原文与逐项 Gate 判定

### C1 — 实时隔离身份预检

**授权包原文：**

```text
在 Phase B 明确授权后，实时只读复核隔离容器/库身份：容器 `gcos-mvp05-s2-pg16-test`、host `127.0.0.1:55432`、非生产库名、独立卷、无公网绑定；Docker/连接只读预检；不得使用生产凭证；失败处理：`BLOCKED`，停止并报告。
```

| 项目 | 内容 |
|---|---|
| 风险 | 文档级隔离身份不能证明“此刻仍运行、仍隔离”；容器 `RestartPolicy=no`，重启后不自动恢复。 |
| 所需证据 | 容器 running/healthy、`127.0.0.1:55432`、独立卷 `gcos-mvp05-s2-pg16-test-data`、非生产库名、无 `0.0.0.0`/公网绑定、仅隔离测试凭证。 |
| 当前证据 | 文档级 `VERIFIED`；实时 `UNKNOWN`。见 `ISOLATED_DATABASE_IDENTITY_REPORT.md`。 |
| 当前状态 | `PARTIAL-STATIC` |
| 关闭标准 | 创始人授权后执行实时只读预检，全部字段一致且无生产凭证。 |
| 未关闭原因 | 本任务明确禁止连接 PostgreSQL/Redis/Docker 运行态补证。 |
| 失败处理 | `STOP — BLOCKED`，不得继续，不得改用生产或其他测试库。 |

---

### C2 — 创始人明确指定唯一目标库

**授权包原文：**

```text
创始人明确指定唯一目标库：`gcos_mvp05_s2_test` / `gcos_mvp05_rt_test` / `gcos_mvp05_rt_down_test` 三选一，不得由执行方推定；授权文件写明；未指定则停止。
```

| 项目 | 内容 |
|---|---|
| 风险 | 执行方若自行推定目标库，可能污染已有隔离库、运行态库或 Down 一次性库。 |
| 所需证据 | 创始人签署的最终授权文件中明确写入三选一库名。 |
| 当前证据 | 三库 allowlist 与用途已静态存在；唯一目标库未指定。 |
| 当前状态 | `OPEN-BLOCKED` |
| 关闭标准 | 授权文件中出现唯一库名，且不在执行时切换。 |
| 未关闭原因 | 创始人在本任务中未指定目标库；此前 Option B 批准的是源修复，不是 Phase B 目标库选择。 |
| 失败处理 | 未指定即停止；不得把 `gcos_mvp05_rt_down_test` 或任一库作为默认。 |

---

### C3 — 执行前逻辑备份并验证可读取

**授权包原文：**

```text
执行前创建逻辑备份并验证可读取；备份不删旧、不 prune；备份报告 + 恢复抽样；备份失败停止。
```

| 项目 | 内容 |
|---|---|
| 风险 | DOWN 含 DROP TABLE 与不可逆数据丢失；没有目标库逻辑备份时无法恢复到 T0。 |
| 所需证据 | 目标库执行前逻辑备份路径、SHA、可读取性、恢复抽样 PASS。 |
| 当前证据 | 已有文件系统级 P0 备份 `GCOS_BACKUP_20261202_045037`（10,471/10,471 verify、CRC 22/22、restore 12/12），但它不是“目标库逻辑备份”。 |
| 当前状态 | `PARTIAL-STATIC` |
| 关闭标准 | 对创始人指定目标库创建独立逻辑备份，验证可读取并做恢复抽样；不删旧、不覆盖、不 prune。 |
| 未关闭原因 | 本任务禁止连接数据库且禁止删除/覆盖备份；目标库尚未指定。 |
| 失败处理 | 备份失败停止；不得用 P0 文件备份替代数据库逻辑备份。 |

---

### C4 — 执行前 V2 表状态与旧 APPLIED 冲突处置

**授权包原文：**

```text
执行前只读确认 V2 表状态；若存在旧 APPLIED 行或 V2 表，必须停止并走 `HISTORICAL_STATE_COMPATIBILITY.md` 的显式导入/冲突处置；只读预检；冲突停止。
```

| 项目 | 内容 |
|---|---|
| 风险 | 真实库 V2 状态未知；旧 APPLIED 若被静默导入或覆盖，会污染不可变历史与 generation。 |
| 所需证据 | T0 只读快照：`gcos_migration_current_v2`、`applied_v2`、`attempt_v2`、`registry_v2`；旧 APPLIED 行与 SHA 一致性；attempt 是否含 UNKNOWN/ATTEMPTING/FAILED。 |
| 当前证据 | 权威切换静态 `VERIFIED`；`IMPORT FUNCTION EXECUTED: NO`；真实 DB V2 表状态 `UNKNOWN`；既有证据未发现真实 UNKNOWN/ATTEMPTING/FAILED 行，但未实时穷尽核验。 |
| 当前状态 | `PARTIAL-STATIC` |
| 关闭标准 | 在指定目标库上只读预检：若无冲突且无异常 attempt 方可进入 T1；若存在旧 APPLIED 或 V2 行，停止并按显式导入/冲突处置走新决策。 |
| 未关闭原因 | 本任务禁止连接数据库；不能静态升级真实库状态。 |
| 失败处理 | 遇 `LEGACY_DOWN_STATE_UNEXPECTED`、`MIGRATION_LEGACY_NOT_REGISTERED`、`MIGRATION_LEGACY_SHA_CONFLICT`、`MIGRATION_LEGACY_STATE_CONFLICT` 或全局 UNKNOWN 均停止。 |

---

### C5 — 仅使用 successor V2 执行入口

**授权包原文：**

```text
仅使用 `migration_ledger_executor_v2.py`；`GCOS_PHASE_B_AUTHORIZED=1` 仅可在创始人授权后设置；禁用旧 harness 作为执行入口；执行日志 + 脚本门禁；旧入口出现即停止。
```

| 项目 | 内容 |
|---|---|
| 风险 | 旧 harness、旧 control 文件、直接 SQL 或硬编码 `NEW_DOWN` 会绕过 V2 生命周期与逆序保证。 |
| 所需证据 | 执行日志仅出现 `scripts/migration_ledger_executor_v2.py`；`authority=SUCCESSOR_V2`；仅调用 `_v2` 函数；顺序来源 `registry:step_order`；`GCOS_PHASE_B_AUTHORIZED=1` 仅在授权后设置。 |
| 当前证据 | 静态 `VERIFIED`：执行器从 `SUCCESSOR_SQL` 读取 registry，使用 `_v2` 函数，`PHASE_B_AUTHORIZED=False`，旧控制文件 `HISTORICAL — NOT AUTHORITATIVE`。 |
| 当前状态 | `PARTIAL-STATIC` |
| 关闭标准 | 授权后执行时以日志证明唯一入口和门禁；运行态不得出现旧入口。 |
| 未关闭原因 | 尚未授权，尚未执行，无法形成运行态日志。 |
| 失败处理 | 旧 harness、旧 control、直接 SQL 或硬编码 DOWN 任一出现即 `STOP`。 |

---

### C6 — 不可逆 Down 与 0015 单独确认

**授权包原文：**

```text
0015 Down 不得自动执行；0006/0013/0014/0016–0022 的不可逆 Down 必须有单独人工确认点；逐步确认记录；无确认停止。
```

| 项目 | 内容 |
|---|---|
| 风险 | 部分 DOWN 会 DROP 业务表、审计表、角色或触发不可逆状态降级；0015 是 fail-closed no-op，自动执行必然失败。 |
| 所需证据 | 每项高风险 DOWN 的人工确认记录；逻辑备份引用；`0015` 不自动 Down 的明确记录；D-13 审计/anchor/attempt 保留确认。 |
| 当前证据 | 24 个 DOWN 文件已逐项静态审查：`DESTRUCTIVE_DOWN_IMPACT_MATRIX.csv`；高风险 10 项、中风险 14 项、低风险 0 项；0015 强制 fail-closed no-op。 |
| 当前状态 | `PARTIAL-STATIC` |
| 关闭标准 | 授权后每个不可逆转义点在执行前逐项人工确认并记录；0015 不自动执行。 |
| 未关闭原因 | 人工确认是执行期动作；本轮不执行 DOWN。 |
| 失败处理 | 无确认停止；不得跳过 0015；不得手工 DROP 绕过 D-13。 |

---

### C7 — 生产与商业链路边界

**授权包原文：**

```text
全过程中不得连接生产 DB/Redis、支付 Provider、邮件、云部署；不得进入 S6–S8；授权边界 + 日志；越界即停止。
```

| 项目 | 内容 |
|---|---|
| 风险 | 把 Migration 验证越界成真实资金、真实通知、生产部署或 S6–S8 运行态。 |
| 所需证据 | 授权文本禁止清单；执行日志无生产连接、无 Provider/邮件/云部署、无 S6–S8 启动。 |
| 当前证据 | 授权包、恢复计划、验收计划的禁止条款静态 `VERIFIED`；本轮实际未连接任何服务。 |
| 当前状态 | `PARTIAL-STATIC` |
| 关闭标准 | 执行全程日志与身份预检证明边界未越界。 |
| 未关闭原因 | 尚无 Phase B 执行日志。 |
| 失败处理 | 任一越界立即停止，保留证据，提交创始人决策。 |

---

## 3. Gate 汇总

| 条件 | 静态子证据 | 运行态/决策子项 | 完整状态 |
|---|---|---|---|
| C1 | CLOSED | OPEN | `PARTIAL-STATIC` |
| C2 | CLOSED | OPEN — 创始人未指定 | `OPEN-BLOCKED` |
| C3 | CLOSED | OPEN — 目标库逻辑备份未做 | `PARTIAL-STATIC` |
| C4 | CLOSED | OPEN — 真实 V2/旧状态未查 | `PARTIAL-STATIC` |
| C5 | CLOSED | OPEN — 无执行日志 | `PARTIAL-STATIC` |
| C6 | CLOSED | OPEN — 执行期人工确认未发生 | `PARTIAL-STATIC` |
| C7 | CLOSED | OPEN — 无执行日志 | `PARTIAL-STATIC` |

```text
FULLY CLOSED CONDITIONS: 0
PARTIAL-STATIC CONDITIONS: 6
OPEN-BLOCKED CONDITIONS: 1
OVERALL GATE: NOT CLOSED FOR EXECUTION
FINAL AUTHORIZATION STATE: READY WITH CONDITIONS
PHASE B REAL DATABASE ROUNDTRIP: NOT AUTHORIZED
```

本结论不是 `BLOCKED`：授权材料与静态证据完整，可提交创始人最终判断。本结论也不是 `READY FOR FOUNDER AUTHORIZATION`：C1–C7 的运行态和创始人决策子项尚未关闭。创始人若签署 Phase B，授权文件必须把 C1–C7 写成生效前置门禁与停止条件。
