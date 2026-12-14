# GCOS-MIGRATION-LEDGER-ROUNDTRIP-PHASE-B-AUTHORIZATION-PACKAGE-001

## 创始人授权材料包 — 主文档

**任务性质：** 只读检查、证据整理、执行计划编制、风险分析  
**本包不构成授权：** `PHASE B REAL DATABASE ROUNDTRIP: NOT AUTHORIZED`  
**编制日期：** 2026-12-02  
**最终状态：** `READY WITH CONDITIONS`

---

## 1. 本轮范围与禁止事项

本包只为后续“隔离数据库 Ledger-driven `UP → DOWN → UP`”提供可执行、可审计的授权依据。编制过程中：

```text
PostgreSQL 连接: NONE
Redis 连接: NONE
SQL / DDL / DML / Migration 执行: NONE
源码 / 控制文件 / 数据库结构修改: NONE
历史记录修改: NONE
生产凭证 / 支付 Provider / 邮件 / 云部署: NONE
备份删除 / 覆盖 / 清理: NONE
S6–S8: NOT STARTED
```

唯一本地执行为离线只读校验 `scripts/verify-migration-ledger-v2.py`，输出 `SUMMARY pass=11 fail=0`；其既有日志 `PHASE_A_VERIFY.log` 回写再次遭遇 `PermissionError`，按既有口径记为 `STATIC VERIFY PASS — EVIDENCE LOG WRITE INCOMPLETE`，未修改既有日志。

---

## 2. 必须回答的七个问题

| # | 问题 | 回答 |
|---|---|---|
| 1 | 是否已经证明隔离数据库身份？ | **文档级 PROVEN；当前实时 UNKNOWN。** 既有证据证明目标容器 `gcos-mvp05-s2-pg16-test`、库 `gcos_mvp05_s2_test` / `gcos_mvp05_rt_test` / `gcos_mvp05_rt_down_test`、端口 `127.0.0.1:55432`、独立卷 `gcos-mvp05-s2-pg16-test-data`、`gcos.ephemeral=true`，且生产/云端/共享连接为无。由于本轮禁止连接，不能证明“此刻仍 running/healthy”。条件 C1 要求在 Phase B 授权后先做实时只读身份预检，失败即 `BLOCKED`。 |
| 2 | 当前数据库是否存在 UNKNOWN 或历史不一致状态？ | **真实 DB 当前行 UNKNOWN（未连接）；既有证据未发现真实 UNKNOWN/ATTEMPTING/FAILED migration attempt 行。历史不一致 PROVEN。** 历史问题包括方向盲主键/断言、注册双源、DOWN 绕过账本、0020 SHA_MISMATCH；均已在 successor V2 源中修复，但尚未在真实 DB 验证。 |
| 3 | 0001–0022 是否具备完整执行条件？ | **源文件具备：48/48 SHA 匹配、24 唯一 id、UP 1..24、DOWN 完全逆序、依赖与冻结边界已梳理。真实执行条件尚未具备：目标库实时身份、V2 表状态、执行前逻辑备份、目标库选择均未满足。** |
| 4 | successor 是否是唯一实际执行入口？ | **是（静态 VERIFIED）。** `migration_ledger_executor_v2.py` 只从 `SUCCESSOR_SQL` 读取 registry，只调用 `_v2` 函数；`EXECUTOR_USES_SUCCESSOR_ONLY` PASS。旧控制文件仅 HISTORICAL。真实运行态尚未验证。 |
| 5 | 是否存在不可逆 Migration 或数据丢失风险？ | **存在。** 0006/0013/0014/0016–0022 的 Down 含 DROP TABLE/FUNCTION/COLUMN SET NOT NULL 或数据丢失声明；0015 Down 设计为 fail-closed no-op；0014a/0022 带前置断言。D-13 禁止交易硬删，REVKED anchor / audit 表必须保留。 |
| 6 | 是否有可执行的失败恢复方案？ | **有，但均为人工恢复。** 覆盖 UP/DOWN 中途失败、连接中断、UNKNOWN、SHA 不匹配、重复执行、结构/账本不一致、roundtrip 后结构校验失败；统一原则是停止、留证、人工决策，不自动重试、不自动 Down、不跳过。 |
| 7 | 是否可以安全提交创始人批准？ | **可以，且仅以 `READY WITH CONDITIONS` 提交。** 条件 C1–C7 必须写入授权边界；本包本身不等于 Phase B 授权。 |

---

## 3. 结论状态

```text
FINAL STATUS: READY WITH CONDITIONS
ISOLATED DATABASE IDENTITY: PROVEN AT DOCUMENT LEVEL / UNKNOWN AT LIVE LEVEL
CURRENT DATABASE UNKNOWN ROWS: NOT FOUND IN EXISTING EVIDENCE / LIVE STATE UNKNOWN
MIGRATION SOURCE FILES: 48/48 SHA MATCH
SUCCESSOR AS SOLE EXECUTION ENTRY: VERIFIED STATICALLY / NOT YET AT RUNTIME
IRREVERSIBLE OPERATIONS: PRESENT — MANUAL RECOVERY REQUIRED
FAILURE RECOVERY PLAN: AVAILABLE
SUBMITTABLE TO FOUNDER: YES — WITH CONDITIONS
PHASE B REAL DATABASE ROUNDTRIP: NOT AUTHORIZED
```

不选择 `READY FOR FOUNDER AUTHORIZATION`，因为实时隔离与目标库选择仍为条件；不选择 `BLOCKED`，因为授权材料本身完整、无阻断性证据缺口。

---

## 4. 授权前必须满足的条件

| 编号 | 条件 | 验证方式 | 失败处理 |
|---|---|---|---|
| C1 | 在 Phase B 明确授权后，实时只读复核隔离容器/库身份：容器 `gcos-mvp05-s2-pg16-test`、host `127.0.0.1:55432`、非生产库名、独立卷、无公网绑定 | Docker/连接只读预检；不得使用生产凭证 | `BLOCKED`，停止并报告 |
| C2 | 创始人明确指定唯一目标库：`gcos_mvp05_s2_test` / `gcos_mvp05_rt_test` / `gcos_mvp05_rt_down_test` 三选一，不得由执行方推定 | 授权文件写明 | 未指定则停止 |
| C3 | 执行前创建逻辑备份并验证可读取；备份不删旧、不 prune | 备份报告 + 恢复抽样 | 备份失败停止 |
| C4 | 执行前只读确认 V2 表状态；若存在旧 APPLIED 行或 V2 表，必须停止并走 `HISTORICAL_STATE_COMPATIBILITY.md` 的显式导入/冲突处置 | 只读预检 | 冲突停止 |
| C5 | 仅使用 `migration_ledger_executor_v2.py`；`GCOS_PHASE_B_AUTHORIZED=1` 仅可在创始人授权后设置；禁用旧 harness 作为执行入口 | 执行日志 + 脚本门禁 | 旧入口出现即停止 |
| C6 | 0015 Down 不得自动执行；0006/0013/0014/0016–0022 的不可逆 Down 必须有单独人工确认点 | 逐步确认记录 | 无确认停止 |
| C7 | 全过程中不得连接生产 DB/Redis、支付 Provider、邮件、云部署；不得进入 S6–S8 | 授权边界 + 日志 | 越界即停止 |

---

## 5. 关键证据摘要

### 5.1 权威控制源

```text
SUCCESSOR_V2_AUTHORITATIVE:
  infrastructure/db/postgres_migration_ledger_control_v2.sql
  SHA-256: a1ee16cadfd03d1cfd5099338fe74d3d961128f5582d92a72a4e0a5df09c62c2

HISTORICAL — NOT AUTHORITATIVE:
  infrastructure/db/postgres_migration_ledger_control.sql
  SHA-256: f2bab4253e85d3d018147bfa5ba44b0bbdc1525bd0a75d938747e64ba3d28621

NO DUAL-AUTHORITY MODE IS PERMITTED.
```

### 5.2 静态/离线验证

```text
REGISTRY_ROWS=48
REGISTRY_IDS=24
DOWN_EXACT_REVERSE=PASS
FILE_SHA_48=48/48
EXECUTOR_USES_SUCCESSOR_ONLY=PASS
SQL_NO_SECURITY_DEFINER=PASS
FROZEN_MIGRATIONS_UNCHANGED=PASS
OFFLINE TESTS=16/16 PASS
SIMULATED_ROUNDTRIP: first_up=24, down=24, second_up=24, history=72, attempts=72, PASS
```

### 5.3 已知不可逆与特殊恢复点

- `0006_orders_delivery.down.sql`：DROP 业务表与 backfill 数据；需逻辑备份。
- `0013_quote_fee.down.sql`：DROP 7 张业务表、9 个函数、`gcos_s1_owner`；须在 0020/0015 Down 之后，且需备份。
- `0014_cart.down.sql`：文件明示 `DATA LOSS WARNING`；cart/cart_item 全部行不可自动重建。
- `0015_security_definer_owner_hardening.down.sql`：fail-closed no-op，禁止自动回滚 ACL/owner。
- `0016–0022`：D-13 禁止交易硬删；审计/anchor/attempt 记录保留；`0022` 在存在 NULL quote_id 行时 Down 拒绝。

---

## 6. 交付物索引

1. `PHASE_B_AUTHORIZATION_PACKAGE.md` — 本主文档
2. `ISOLATED_DATABASE_IDENTITY_REPORT.md` — 隔离身份、非生产证明、配置来源、Redis 依赖
3. `DATABASE_BASELINE_EVIDENCE.md` — 注册/APPLIED/UP-DOWN/UNKNOWN/历史关系/结构版本
4. `MIGRATION_0001_0022_EXECUTION_PLAN.csv` — 24 项 UP/DOWN 文件、SHA、依赖、预期状态
5. `UP_DOWN_ROUNDTRIP_STATE_MATRIX.md` — 状态机与逐阶段矩阵
6. `FAILURE_AND_RECOVERY_PLAN.md` — 8 类故障场景与人工恢复
7. `POST_ROUNDTRIP_ACCEPTANCE_PLAN.md` — 三阶段验收与证据保存
8. `SHA256_MANIFEST.txt` — 交付物 SHA 清单
9. `INDEPENDENT_READONLY_REVIEW.md` — 独立只读复核报告

---

## 7. 授权请求边界（供创始人签署时使用）

若创始人批准 Phase B，授权文本应至少明确：

```text
AUTHORIZED: 在指定隔离库上执行一次 Ledger-driven UP → DOWN → UP
TARGET DATABASE: <创始人指定，三选一>
PRECHECK: 实时只读身份核验、V2 表状态、备份可读取性
EXECUTION ENTRY: scripts/migration_ledger_executor_v2.py only
GATE: GCOS_PHASE_B_AUTHORIZED=1 仅授权后设置
STOP CONDITIONS: C1–C7 任一失败；任何 UNKNOWN/SHA 不匹配/结构账本不一致
NOT AUTHORIZED: 生产 DB/Redis、支付 Provider、真实资金/退款、邮件、云部署、S6–S8、删除备份、0015 自动 Down
```

---

## 8. 最终声明

```text
本包只完成授权材料准备，不代表 Phase B 已获授权。
本包未连接 PostgreSQL/Redis，未执行 SQL/DDL/DML/Migration。
本包未修改源码、控制文件、数据库结构或历史记录。
PHASE B REAL DATABASE ROUNDTRIP: NOT AUTHORIZED
FINAL STATUS: READY WITH CONDITIONS
```
