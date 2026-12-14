# 执行后验收计划

**任务：** `GCOS-MIGRATION-LEDGER-ROUNDTRIP-PHASE-B-AUTHORIZATION-PACKAGE-001`  
**原则：** 三阶段验收（T1 首次 UP、T2 DOWN、T3 再次 UP）；任何阶段失败即停止，不把静态/离线证据写成真实 roundtrip PASS。

---

## 1. T1 — 首次 UP 后验收

### 1.1 结构验收

```text
对象清单: 表/视图/索引/约束/函数/触发器/RLS/Policy/owner/ACL
冻结对象: 0006/0013/0014/0014a/0015 文件 SHA 未变
finalize 10 参签名: 未变
CONSUME / HISTORY_READ intent 白名单: 未变
```

核对方式：只读结构快照与执行前快照、既有结构基线逐项比对；不修改数据库。

### 1.2 账本验收

```text
gcos_migration_registry_v2: 48 rows / 24 ids
gcos_migration_current_v2: 24 rows, direction=UP, generation=1
gcos_migration_applied_v2: 24 rows (migration_id, UP, 1)
gcos_migration_attempt_v2: 24 rows, status=SUCCEEDED
UNKNOWN rows: 0
FAILED rows: 0
ATTEMPTING rows: 0
```

逐 step 核对 `EXECUTOR_PLAN_UP.json` 与实际 attempt 顺序一致。

---

## 2. T2 — DOWN 后验收

### 2.1 结构验收

```text
DOWN 顺序: 0022 → 0021 → ... → 0002 → 0001
结构结果: 与 T1 相比，按 24 个 Down 文件语义逐项回退
D-13: 审计表 / REVOKED anchor / attempt 记录未被交易硬删
0015: 不得自动 Down；若授权例外，需单独 G12 复验
0006/0013/0014/0016–0022: 数据丢失类 Down 仅在备份存在且人工确认后执行
```

不得用 `RT_DOWN_STRUCTURAL.py` 的旧结构 PASS 替代本阶段验收。

### 2.2 账本验收

```text
gcos_migration_current_v2: 24 rows, direction=DOWN, generation=2
gcos_migration_applied_v2: 48 rows (24 UP/gen1 + 24 DOWN/gen2)
gcos_migration_attempt_v2: 48 rows, status=SUCCEEDED
UNKNOWN rows: 0
attempt_finish_v2 未改写任何非 ATTEMPTING 行
```

---

## 3. T3 — 再次 UP 后验收

### 3.1 结构验收

```text
全部 24 个对象按 UP step 1→24 重建
结构与 T1 基线一致（允许账本 generation 不同）
DEF-30 / G12 / RLS / ACL 验收通过
buyer/trust anchor/finalize 相关对象签名与 intent 白名单未变
```

### 3.2 账本验收

```text
gcos_migration_current_v2: 24 rows, direction=UP, generation=3
gcos_migration_applied_v2: 72 rows (UP/gen1 + DOWN/gen2 + UP/gen3)
gcos_migration_attempt_v2: 72 rows, status=SUCCEEDED
UNKNOWN / FAILED / ATTEMPTING rows: 0
```

---

## 4. 如何证明由 successor Ledger 驱动

必须同时满足：

| 证据 | 要求 |
|---|---|
| 执行入口 | 日志仅出现 `scripts/migration_ledger_executor_v2.py` |
| 权威来源 | 日志声明 `authority=SUCCESSOR_V2` |
| registry | 48 行 / 24 id，来自 `gcos_migration_registry_v2` seed |
| 函数版本 | 仅调用 `_v2` 账本函数；无旧 `gcos_migration_*` 无版本函数 |
| 旧控制文件 | 不作为执行入口；SHA 仍为 `f2bab425...28621` |
| 顺序来源 | `EXECUTOR_PLAN_UP.json` / `EXECUTOR_PLAN_DOWN.json` 来自 registry `step_order` |
| 硬编码 | 旧 `NEW_DOWN` 列表未出现 |
| Phase B 门禁 | `GCOS_PHASE_B_AUTHORIZED=1` 仅在授权后设置，并有时间戳 |
| attempt 完整性 | 每个 step 有 attempt_id、begin/finish、结果、SHA 校验记录 |

静态对照命令：

```text
python scripts/verify-migration-ledger-v2.py
EXPECTED: SUMMARY pass=11 fail=0
EXPECTED: VERIFY V2 PASS — PHASE A STATIC EVIDENCE COMPLETE; PHASE B STILL NOT AUTHORIZED
```

本次授权包编制时已只读重跑：11/11 PASS；既有 `PHASE_A_VERIFY.log` 回写 `PermissionError`，按 `STATIC VERIFY PASS — EVIDENCE LOG WRITE INCOMPLETE` 记录，未修改既有日志。

---

## 5. 证据保存清单

| 类别 | 内容 |
|---|---|
| 身份 | 实时只读预检输出、容器/端口/卷/库名证据、非生产确认 |
| 备份 | 执行前逻辑备份路径、SHA、可读取性、恢复抽样 |
| 执行日志 | 每个 step 的 attempt_id、方向、时间、退出码、SQLSTATE（不含秘密） |
| 账本快照 | T0/T1/T2/T3 的 current/applied/attempt 只读导出 |
| 结构快照 | T0/T1/T2/T3 的对象数、owner/ACL/RLS、关键函数签名 |
| SHA | 48 个 Migration 文件、successor V2、legacy、冻结文件 |
| 测试 | 离线 16/16、静态 11/11、结构/安全验收脚本输出 |
| 停止记录 | 任一失败场景的 STOP_RECORD 与人工决策栏 |
| 独立复审 | 独立只读复核报告、发现处置、最终判定 |

证据目录建议：

```text
docs/recovery/post-zip-history/GCOS_MIGRATION_LEDGER_ROUNDTRIP_PHASE_B_EXECUTION_001/
```

---

## 6. 验收判定口径

```text
ROUNDTRIP PASS:
  T1/T2/T3 结构验收全部通过
  且账本计数 24/48/72 全部匹配
  且 attempt 全部 SUCCEEDED、UNKNOWN/FAILED/ATTEMPTING=0
  且执行入口为 successor V2
  且独立只读复审无阻断发现

ROUNDTRIP FAIL:
  任一阶段结构或账本不一致
  或出现 UNKNOWN/SHA 不匹配/重复执行/结构账本背离
  或无法证明 successor 驱动
  或存在阻断性复审发现
```

即使 `ROUNDTRIP PASS`：

```text
COMMERCIAL RELEASE: NOT READY
生产 DB / Redis / 支付 Provider / 邮件 / 云部署: NOT AUTHORIZED
S6–S8: NOT AUTHORIZED
```

---

## 7. 独立复审

执行后必须另起独立只读复审，至少复核：

1. 三阶段账本计数与 generation。
2. DOWN 顺序完全逆序。
3. 48 文件 SHA 与 registry 一致。
4. 旧控制文件 SHA 未变且未作为入口。
5. 真实结构与账本一致。
6. 不可逆 Down 的人工确认点存在。
7. 停止事件均有 STOP_RECORD。
8. 没有把离线模拟写成真实执行。

---

## 8. 边界声明

```text
本计划为授权材料，不代表 Phase B 已获授权。
本计划未连接 PostgreSQL/Redis，未执行 SQL/DDL/DML/Migration。
PHASE B REAL DATABASE ROUNDTRIP: NOT AUTHORIZED
```
