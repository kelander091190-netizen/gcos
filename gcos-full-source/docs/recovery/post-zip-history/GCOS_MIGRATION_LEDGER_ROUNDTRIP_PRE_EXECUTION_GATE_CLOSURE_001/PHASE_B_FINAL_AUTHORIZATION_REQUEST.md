# Phase B Final Authorization Request

**任务编号：** `GCOS-MIGRATION-LEDGER-ROUNDTRIP-PRE-EXECUTION-GATE-CLOSURE-001`  
**请求对象：** GCOS 创始人  
**请求事项：** 是否授权在唯一指定隔离数据库执行一次 Ledger-driven `UP → DOWN → UP`  
**材料状态：** `READY WITH CONDITIONS`  
**当前授权状态：** `PHASE B REAL DATABASE ROUNDTRIP: NOT AUTHORIZED`  
**签署状态：** `PENDING FOUNDER SIGNATURE`

---

## 1. 创始人在本请求中必须作出的决定

### 1.1 唯一目标库（必须三选一）

```text
[ ] gcos_mvp05_s2_test
[ ] gcos_mvp05_rt_test
[ ] gcos_mvp05_rt_down_test
```

未勾选、勾选多个或填写三库之外的库名，均视为未指定，Phase B 不得执行。执行方不得推定默认库。

### 1.2 授权范围

```text
[ ] 授权执行一次 Ledger-driven UP → DOWN → UP
    范围仅限上述已勾选的唯一目标库。
[ ] 不授权；继续保持 PHASE B REAL DATABASE ROUNDTRIP: NOT AUTHORIZED。
```

### 1.3 条件确认

创始人需确认以下条款为授权生效前置条件和停止条件，而不是可选项：

```text
[ ] 确认 C1–C7 为授权后必须逐项关闭的前置门禁。
[ ] 确认实时隔离身份预检失败即 STOP — BLOCKED。
[ ] 确认目标库逻辑备份失败即 STOP。
[ ] 确认 V2 表状态或旧 APPLIED 冲突必须由创始人另行处置，执行方不得自动导入、覆盖或改写。
[ ] 确认 0015 Down 不得自动执行。
[ ] 确认 0006/0013/0014/0016–0022 的不可逆或 D-13 敏感 Down 必须逐项人工确认。
[ ] 确认生产 DB/Redis、支付 Provider、真实资金/退款、邮件、云部署、S6–S8 均不在授权范围内。
```

---

## 2. Gate Closure 结论摘要

| 条件 | 当前结论 | 是否可在本轮关闭 |
|---|---|---|
| C1 实时隔离身份 | 文档级 PROVEN / 实时 UNKNOWN | 否，授权后实时预检关闭 |
| C2 唯一目标库 | PENDING FOUNDER SELECTION | 否，创始人签署关闭 |
| C3 逻辑备份 | P0 文件备份存在，但目标库逻辑备份未做 | 否，授权后执行并验证 |
| C4 V2 表状态 | 静态证据完整，真实库 UNKNOWN | 否，授权后 T0 只读预检关闭 |
| C5 唯一执行入口 | 静态 VERIFIED，运行态未验证 | 否，执行日志关闭 |
| C6 不可逆 Down | 风险矩阵已完成，执行期确认未发生 | 否，授权后逐步确认 |
| C7 边界 | 禁止条款完整，执行日志未产生 | 否，授权后日志关闭 |

```text
FULLY CLOSED CONDITIONS: 0
OVERALL GATE: NOT CLOSED FOR EXECUTION
SUBMITTABLE TO FOUNDER: YES — READY WITH CONDITIONS
```

---

## 3. 建议授权文本（待创始人确认/修改后签署）

```text
AUTHORIZED: 在创始人明确勾选的唯一隔离库上执行一次 Ledger-driven UP → DOWN → UP，仅一次。

TARGET DATABASE: <创始人勾选的唯一库名；不得由执行方推定或变更>

授权生效前置动作（PRECHECK，任一失败即 STOP / BLOCKED）：
1. 实时只读身份核验：容器 gcos-mvp05-s2-pg16-test、host 127.0.0.1:55432、
   非生产库名、独立卷 gcos-mvp05-s2-pg16-test-data、无 0.0.0.0/公网绑定、
   仅隔离测试凭证；不得使用生产凭证；不得连接生产 DB/Redis。
2. 对指定目标库创建执行前逻辑备份，验证可读取并做恢复抽样 PASS；不得删除、
   覆盖、移动或 prune 任何旧备份；已有文件系统级 P0 备份不替代目标库逻辑备份。
3. 目标库 T0 只读确认 V2 表状态、旧 APPLIED 行和 attempt 异常行：
   若存在旧 APPLIED 或 V2 冲突，STOP 并按 HISTORICAL_STATE_COMPATIBILITY.md
   走显式导入/冲突处置；不得自动导入、不得静默改写历史。
   若存在任意 UNKNOWN / ATTEMPTING / FAILED，STOP。
4. 48/48 Migration 文件 SHA、successor V2 SHA 与 legacy SHA 复核一致。
5. verify-migration-ledger-v2.py 静态验收 11/11 PASS。

EXECUTION ENTRY:
  仅 scripts/migration_ledger_executor_v2.py；
  registry 仅来自 gcos_migration_registry_v2；
  仅调用 _v2 账本函数；
  禁用 RT_MIGRATION_HARNESS.py、旧 control 文件、直接 SQL 或硬编码 DOWN 列表作为执行入口。

GATE:
  GCOS_PHASE_B_AUTHORIZED=1 仅在本授权生效后设置，须带时间戳；缺失即 STOP。

STOP CONDITIONS:
  C1–C7 任一失败；任意 UNKNOWN、SHA 不匹配、重复执行、DOWN 非完全逆序、
  结构账本不一致、不可逆 Down 无人工确认、越界连接均 STOP。
  不得自动重试、不得自动 Down、不得跳过步骤、不得伪造 APPLIED/SUCCEEDED/证据。

IRREVERSIBLE DOWN:
  0015 Down 不得自动执行。
  0006/0013/0014/0016–0022 的不可逆或 D-13 敏感 Down 必须逐项人工确认点。
  D-13 审计表、REVOKED anchor、attempt 记录不得交易硬删。
  0022 存在 NULL quote_id 行时 Down 拒绝，不得删行或伪造 Quote binding。

ACCEPTANCE:
  T1/T2/T3 结构与账本验收；账本计数 24/48/72；generation 1/2/3；
  attempt 全部 SUCCEEDED，UNKNOWN/FAILED/ATTEMPTING=0；
  DOWN 完全逆序；48/48 文件 SHA 与 registry 一致；
  执行后另起独立只读复审；任一失败标记 ROUNDTRIP FAILED 并保留全部证据。

EVIDENCE:
  保存身份预检、备份路径/SHA/恢复抽样、逐 step attempt_id 与日志、
  T0–T3 账本与结构快照、48 文件 SHA、STOP_RECORD、
  不可逆 Down 人工确认记录和独立只读复审报告。

NOT AUTHORIZED:
  生产 DB/Redis、支付 Provider、真实资金/退款、邮件、云部署、
  S6–S8、删除备份、0015 自动 Down、旧控制文件作为权威来源、
  双权威并存、静默改写历史。

POST-ROUNDTRIP:
  即使 ROUNDTRIP PASS，COMMERCIAL RELEASE: NOT READY；
  生产、商业发布、真实资金和 S6–S8 仍需另行授权。
```

---

## 4. 风险与收益陈述

**本轮收益：** 首次在真实隔离 PostgreSQL 中验证 V2 successor Ledger 的 `UP → DOWN → UP` 生命周期、严格逆序 DOWN、全局 UNKNOWN 阻断和 generation 演进；关闭长期存在的“只有静态/离线证据”缺口。

**主要风险：**

```text
不可逆数据丢失：0006/0014/0013 等 DROP TABLE 带业务数据
安全回滚风险：0015 自动 Down 被设计禁止
D-13 风险：审计、REVOKED anchor、attempt 记录不得硬删
目标库污染风险：已有历史快照的隔离库可能含旧 APPLIED/V2 状态
越界风险：生产 DB/Redis、支付、邮件、云部署、S6–S8 均不得触碰
```

**风险缓解：** 创始人指定唯一目标库；授权后实时身份预检；目标库逻辑备份与恢复抽样；T0 状态只读预检；执行器唯一入口；per-step 日志与账本快照；每类冲突 STOP；人工恢复；独立只读复审。

---

## 5. 签署栏（未填写；不得代签）

```text
创始人选择：
  [ ] AUTHORIZE Phase B with selected target database above
  [ ] DO NOT AUTHORIZE

创始人签署：______________________________
签署日期：______________________________
目标库确认（若授权）：______________________________
附加条件（如有）：______________________________
```

本文件在签署栏为空时仅为授权请求，不构成授权。任何执行不得在签署完成前启动。

---

## 6. 最终声明

```text
GATE CLOSURE REPORT: READY WITH CONDITIONS
FULLY CLOSED CONDITIONS: 0
PHASE B EXECUTION: BLOCKED PENDING FOUNDER SIGNATURE AND PRECHECKS
PHASE B REAL DATABASE ROUNDTRIP: NOT AUTHORIZED
COMMERCIAL RELEASE: NOT READY
```
