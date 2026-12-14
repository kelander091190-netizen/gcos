# GCOS Phase B 最终创始人授权文件（待签署）

**任务编号：** `GCOS-PHASE-B-FOUNDER-AUTHORIZATION-FINALIZATION-001`  
**文件性质：** 最终授权文件补齐与签署准备  
**前置状态：** `Founder Conditional Approval Received — Execution Not Yet Authorized`  
**本文件状态：** `READY FOR FOUNDER SIGNATURE`  
**执行状态：** `PHASE B REAL DATABASE ROUNDTRIP: NOT AUTHORIZED`  
**签署状态：** `PENDING FOUNDER SIGNATURE`  
**编制日期：** 2026-12-02

---

## 0. 签署准备边界声明

本文件仅根据创始人已作出的附条件批准状态，补齐 Phase B 最终签署所需的形式内容。本轮未重新执行已通过的静态审计，未连接 PostgreSQL 或 Redis，未执行 SQL、DDL、DML、Migration UP/DOWN，未修改源码、Migration、冻结控制文件或历史账本，未擅自选择目标数据库，未代签。

创始人附条件批准状态由本任务书声明。本轮没有取得新的创始人签署元数据、目标库指定或额外条件原文，因此不得把该状态解释为实际数据库执行授权。

```text
FOUNDER CONDITIONAL APPROVAL STATUS: RECEIVED PER TASK DECLARATION
FOUNDER FINAL SIGNATURE: NOT PROVIDED
UNIQUE TARGET DATABASE: NOT SELECTED
EXECUTION AUTHORITY: NOT EFFECTIVE
PHASE B REAL DATABASE ROUNDTRIP: NOT AUTHORIZED
```

---

## 1. 创始人必须作出的最终决定

### 1.1 唯一目标数据库（三选一，必须且只能勾选一项）

```text
[ ] gcos_mvp05_s2_test
[ ] gcos_mvp05_rt_test
[ ] gcos_mvp05_rt_down_test
```

判定规则：

```text
未勾选：未指定目标库，不得执行。
勾选多个：未指定唯一目标库，不得执行。
填写三库之外名称：越界，不得执行。
执行方不得推定默认库、不得轮换、不得 fallback。
```

### 1.2 授权决定

```text
[ ] 授权执行一次 Ledger-driven UP → DOWN → UP
    范围仅限上节勾选的唯一隔离数据库。

[ ] 不授权
    继续保持 PHASE B REAL DATABASE ROUNDTRIP: NOT AUTHORIZED。
```

### 1.3 条款确认

创始人需确认以下条款为授权生效前置条件和强制停止条件，而不是可选项：

```text
[ ] 确认 C1–C7 为授权后必须逐项关闭的前置门禁。
[ ] 确认实时隔离身份预检失败即 STOP — BLOCKED。
[ ] 确认目标库逻辑备份或恢复验证失败即 STOP。
[ ] 确认存在未解决的 UNKNOWN、ATTEMPTING 或 FAILED 时不得执行。
[ ] 确认 Migration SHA 或执行顺序不匹配时不得执行。
[ ] 确认 Ledger 状态与实际数据库结构不一致时不得执行。
[ ] 确认执行器试图绕过唯一 successor 入口时不得执行。
[ ] 确认任意一步无法按预案安全恢复时 STOP 并保留证据。
[ ] 确认 V2 表状态或旧 APPLIED 冲突必须由创始人另行处置；执行方不得自动导入、覆盖或改写。
[ ] 确认 0015 Down 不得自动执行。
[ ] 确认 0006/0013/0014/0016–0022 的不可逆或 D-13 敏感 Down 必须逐项人工确认。
[ ] 确认生产 DB/Redis、真实支付 Provider、真实资金/退款、邮件、云部署、S6–S8 均不在授权范围内。
```

---

## 2. 授权范围

仅在创始人完成正式签署并明确勾选唯一目标数据库后，授权范围才可能被限定为：

```text
AUTHORIZED SCOPE:
  在唯一指定的隔离数据库上执行一次 Ledger-driven UP → DOWN → UP；
  包含该执行必需的身份预检、目标库逻辑备份、恢复验证、执行日志和执行后验收；
  不包含任何生产、支付、真实资金、邮件、云部署或 S6–S8 操作。
```

固定执行边界：

```text
TARGET INSTANCE: gcos-mvp05-s2-pg16-test
TARGET HOST: 127.0.0.1:55432
TARGET VOLUME: gcos-mvp05-s2-pg16-test-data
TARGET DATABASE: <创始人勾选的唯一库名，不得由执行方填写>
EXECUTION ENTRY: scripts/migration_ledger_executor_v2.py only
REGISTRY: gcos_migration_registry_v2 / successor V2 only
LEDGER FUNCTIONS: only _v2 functions
GATE: GCOS_PHASE_B_AUTHORIZED=1 only after founder final signature and prechecks pass
UP ORDER: registry step_order 1..24
DOWN ORDER: registry step_order 24..1, exact reverse of UP
```

授权生效必须同时满足：

1. 创始人签署栏填写完整。
2. 三选一目标库只勾选一项。
3. 创始人确认第 1.3 节全部条款。
4. C1–C7 在授权后的前置动作中全部关闭。
5. 未出现任何强制停止条件。

任一条件未满足，执行方必须停止，并保持 `PHASE B REAL DATABASE ROUNDTRIP: NOT AUTHORIZED`。

---

## 3. 授权后必须先完成的预检

| 序号 | 预检项 | 关闭标准 | 失败动作 |
|---|---|---|---|
| P1 | 实时隔离身份 | 容器、host、端口、卷、目标库名、非生产绑定、隔离凭证全部一致 | `STOP — BLOCKED` |
| P2 | 目标库逻辑备份 | 备份完成、SHA 记录、可读取、恢复抽样 PASS；旧备份未删 | `STOP` |
| P3 | V2 表状态与旧 APPLIED | 无冲突；attempt 中 UNKNOWN/ATTEMPTING/FAILED 全部为 0 | `STOP` 并提交创始人处置 |
| P4 | Migration 文件 | 48/48 UP/DOWN 文件 SHA 与 successor V2 registry 一致 | `STOP` |
| P5 | 控制源 | successor V2 为唯一权威；legacy 仅历史；无双权威 | `STOP` |
| P6 | 执行入口 | 仅 `migration_ledger_executor_v2.py`，旧 harness、直接 SQL、硬编码 DOWN 均未使用 | `STOP` |
| P7 | 静态验证 | `verify-migration-ledger-v2.py` 既有 11/11 PASS 结论未被改写；本轮不重跑 | `STOP` |
| P8 | DOWN 人工确认 | 高风险 DOWN 与 0015 特殊路径逐项确认 | `STOP` |

---

## 4. 强制停止条件

出现下列任一情形，必须立即停止、保留全部证据、生成 `STOP_RECORD`，不得自动重试、不得自动 Down、不得跳过步骤、不得补写账本：

```text
1. 数据库身份或环境不匹配。
2. 目标库不是创始人勾选的唯一库。
3. 逻辑备份或恢复验证失败。
4. 存在任意未解决的 UNKNOWN、ATTEMPTING 或 FAILED。
5. Migration SHA、step_order 或 UP/DOWN 顺序不匹配。
6. Ledger 状态与实际数据库结构不一致。
7. 执行器试图绕过 successor V2 唯一入口。
8. 出现旧 harness、旧控制文件、直接 SQL 或硬编码 DOWN 列表。
9. 不可逆 Down 无逐项人工确认。
10. 0015 被自动 Down。
11. D-13 审计表、REVOKED anchor 或 attempt 记录被交易硬删。
12. 0022 存在 NULL quote_id 行。
13. 任意一步发生无法按预案安全恢复的异常。
14. 任何越界连接、越界服务或 S6–S8 启动尝试。
```

停止后只允许人工恢复路径。未获得新的创始人书面决策，不得从停止点继续执行。

---

## 5. 明确禁止事项

```text
生产数据库：禁止
生产 Redis：禁止
真实支付 Provider：禁止
真实资金 / 退款：禁止
生产凭证：禁止
邮件 / 用户通知：禁止
云部署：禁止
历史冻结 Migration 修改：禁止
冻结控制文件改写：禁止
备份删除 / 覆盖 / 清理 / prune：禁止
旧控制文件作为权威来源：禁止
双权威并存：禁止
0015 自动 Down：禁止
S6–S8：禁止
商业发布：未授权
```

即使 Roundtrip 验收通过，也不改变以下状态：

```text
COMMERCIAL RELEASE: NOT READY
PRODUCTION DATABASE / REDIS: NOT AUTHORIZED
REAL PAYMENT PROVIDER: NOT AUTHORIZED
REAL FUNDS / REFUNDS: NOT AUTHORIZED
EMAIL: NOT AUTHORIZED
CLOUD DEPLOYMENT: NOT AUTHORIZED
S6–S8: NOT AUTHORIZED
```

---

## 6. 验收要求

若且仅若创始人正式签署并完成全部前置门禁，执行后验收必须证明：

```text
T1: current_v2 24 rows UP/gen1；applied_v2 24 rows；attempt_v2 24 SUCCEEDED
T2: current_v2 24 rows DOWN/gen2；applied_v2 48 rows；attempt_v2 48 SUCCEEDED
T3: current_v2 24 rows UP/gen3；applied_v2 72 rows；attempt_v2 72 SUCCEEDED
UNKNOWN / ATTEMPTING / FAILED: 0
DOWN: exact reverse of UP
EXECUTION ENTRY: successor V2 only
EVIDENCE: identity precheck, logical backup, recovery sample, per-step logs,
          T0–T3 ledger and structure snapshots, 48 file SHA, STOP_RECORD if any,
          irreversible DOWN confirmations, independent readonly review
```

---

## 7. 创始人签署栏（未填写；不得代签）

```text
创始人选择：
  [ ] AUTHORIZE Phase B with the single selected target database above
  [ ] DO NOT AUTHORIZE

创始人签署：______________________________
签署日期：______________________________

目标库确认（若授权，必须只填写一项并与上节勾选一致）：
______________________________

附加条件（如有；如附加条件改变门禁、目标库、执行顺序或禁止事项，须重新审查）：
______________________________
```

本文件在签署栏为空、目标库未勾选或勾选多个时，仅为签署准备文件，不构成执行授权。

---

## 8. 最终声明

```text
FINALIZATION VERDICT: READY FOR FOUNDER SIGNATURE
FOUNDER FINAL SIGNATURE: PENDING
UNIQUE TARGET DATABASE: PENDING FOUNDER SELECTION
FULLY CLOSED CONDITIONS: 0
OVERALL GATE: NOT CLOSED FOR EXECUTION
PHASE B REAL DATABASE ROUNDTRIP: NOT AUTHORIZED
COMMERCIAL RELEASE: NOT READY
```
