# Migration Registry Governance — GCOS-MVP05-REFUND-LIFECYCLE-R2-PG16-PERSISTENCE-AND-RUNTIME-001

生成时间：2026-12-03  
性质：**只读核对 + 治理方案**。本文件未修改权威控制 SQL，未执行 SQL，未连接数据库。

---

## 0. 结论摘要

```text
0001–0022: 权威 V2 控制源注册，48 行（UP/DOWN 各 24 ID）
0023–0024: 源码存在；隔离 PG16 经非权威 extension 注册；权威控制源未注册；生产执行无证据
0025: 本轮仅设计；未创建、未执行、未注册
DR-REF-008: A — 维持现有权威 V2 Migration 控制源，不修改冻结控制 SQL
```

隔离库运行态注册不等于权威注册。任何报告都必须保留这一区分。

---

## 1. 权威源核对

### 1.1 权威控制 SQL

```text
infrastructure/db/postgres_migration_ledger_control_v2.sql
SHA-256: a1ee16cadfd03d1cfd5099338fe74d3d961128f5582d92a72a4e0a5df09c62c2
```

文件头：

```text
FILE CREATION ONLY. NOT EXECUTED. NO DATABASE CONNECTION.
AUTHORITATIVE CONTROL SOURCE UNDER DR-MLR-ROUNDTRIP-001 OPTION B.
```

关键原文：

```text
-- Single authoritative registry for 0001-0022.
-- Single authoritative registry seed: 0001-0022, 48 rows.
```

seed 最大项为：

```text
0022_bridge_quote_optional:UP   step_order 24
0022_bridge_quote_optional:DOWN step_order 24
```

全文检索：

```text
0023 occurrences = 0
0024 occurrences = 0
```

### 1.2 baseline extension

```text
infrastructure/db/postgres_migration_ledger_control_v2_baseline_extension.sql
SHA-256: caf9dd9e708a1ebe8cd323d04552f2ad9378e51ee8b01b5d54734097628784b5
```

性质：

```text
EXTENSION ONLY. NOT A FROZEN MIGRATION. NOT EXECUTED BY THIS FILE.
```

它定义状态模型与恢复函数，不定义 0023/0024 注册数据。硬校验要求 24 IDs / 48 rows，结构上不容纳 0023/0024。

### 1.3 旧控制源

```text
infrastructure/db/postgres_migration_ledger_control.sql
```

标注为 `HISTORICAL — NOT AUTHORITATIVE`，不作为 R2 依据。

---

## 2. 隔离 PG16 历史状态

### 2.1 0023

| 项 | 内容 |
|---|---|
| 源码 | `infrastructure/db/0023_payment_event_intake.sql` / `.down.sql` |
| 隔离注册文件 | `docs/recovery/post-zip-history/GCOS_MVP05_PAYMENT_EVENT_PERSISTENCE_PG16_RUNTIME_VALIDATION_001/0023_REGISTRY_EXTENSION_V2.sql` |
| step_order | 25 |
| 性质 | 非权威 extension；隔离测试库运行态 |
| 权威控制源 | 未注册 |

文件头明确：

```text
This file does NOT modify the frozen successor control SQL or baseline extension.
It only adds the two 0023 registry rows required by the formal V2 ledger functions.
```

### 2.2 0024

| 项 | 内容 |
|---|---|
| 源码 | `infrastructure/db/0024_financial_ledger.sql` / `.down.sql` |
| 隔离注册文件 | `docs/recovery/post-zip-history/GCOS_MVP05_FINANCIAL_LEDGER_PG16_RUNTIME_VALIDATION_001/0024_REGISTRY_EXTENSION_V2.sql` |
| step_order | 26 |
| 性质 | 非权威 extension；隔离测试库运行态 |
| 权威控制源 | 未注册 |

0024 PG16 验收报告记录隔离库状态：

```text
registry=52, current=26, applied=26, attempts=3, blocking=0
```

即 48 权威 seed + 0023/0024 各 2 行 = 52 行。

### 2.3 生产状态

本轮未接触生产。现有证据范围内：

```text
PRODUCTION EXECUTION OF 0023 / 0024 / 0025: NO EVIDENCE
```

不得把隔离库通过解释为生产可用。

---

## 3. 0025 注册治理方案

### 3.1 保持冻结边界

DR-REF-008=A 已批准“维持现有权威 V2 Migration 控制源；不修改冻结控制 SQL”。因此 R2 不提出把 0023/0024/0025 写入权威 seed。

禁止：

- 在 `postgres_migration_ledger_control_v2.sql` 增加 0023/0024/0025 行。
- 修改 baseline extension 的 48 行硬校验。
- 修改旧控制 SQL 冒充权威。
- 把隔离 extension 文件路径改写到 `infrastructure/db/`。

### 3.2 延续 extension 模式

0025 实施时生成隔离注册 extension：

```text
docs/recovery/post-zip-history/GCOS_MVP05_REFUND_LIFECYCLE_R2_PG16_PERSISTENCE_AND_RUNTIME_001/0025_REGISTRY_EXTENSION_V2.sql
```

内容约束：

- 仅通过 V2 正式 ledger 函数追加两行：
  - `0025_refund_lifecycle:UP`，step_order 27。
  - `0025_refund_lifecycle:DOWN`，step_order 27。
- 文件头声明不修改冻结控制 SQL / baseline extension。
- 仅用于隔离 PG16 测试库。
- 执行日志与 registry 快照随 R2 证据归档。

### 3.3 执行器约束

现有 `scripts/migration_ledger_executor_v2.py` 以冻结控制 SQL 为注册源，无 extension 感知。已验证的历史做法是：

```text
先单独执行 registry extension（经 V2 正式函数）
再按 ledger executor 执行目标 Migration
```

若 R2 实施需要工程化 extension loader，必须：

- 作为新增文件/参数实现，不改变冻结控制 SQL。
- 在授权清单中单独列明。
- 保持库级 advisory lock、dbname 断言、编译期 Key。
- 禁止循环解锁、`pg_terminate_backend`、代他人解锁、无界锁。

### 3.4 状态标签

所有报告必须使用统一标签：

| 状态 | 含义 |
|---|---|
| `AUTHORITATIVE_V2_REGISTERED` | 在冻结 V2 控制 SQL seed 中，0001–0022 |
| `ISOLATED_EXTENSION_REGISTERED` | 隔离库经非权威 extension 注册，0023/0024/0025 |
| `SOURCE_ONLY` | 源码存在但无运行态注册 |
| `NOT_REGISTERED` | 未在任何注册源中出现 |
| `PRODUCTION_APPLIED` | 生产执行；当前无证据且未授权 |

禁止把 `ISOLATED_EXTENSION_REGISTERED` 简写为“已注册”而不加限定。

---

## 4. 0025 生命周期治理

| 阶段 | 操作 | 允许条件 |
|---|---|---|
| 设计 | 编写本文档与 SQL 设计 | 本轮允许 |
| 源码 | 创建 0025 Up/Down `.sql` | R2 实施授权后 |
| 注册 | 隔离库执行 `0025_REGISTRY_EXTENSION_V2.sql` | R2 实施授权 + 目标库明确 |
| Up | 通过 ledger executor 执行 UP | 备份完成、身份断言通过 |
| 结构验收 | 表/RLS/函数/权限断言 | 隔离库 |
| Down | fail-closed 验证 + 空库生命周期 | 隔离库 |
| 备份恢复 | 逻辑备份 + restore sample | 隔离库 |
| 归档 | 日志、SHA、registry 快照、报告 | 每轮收尾 |

任何阶段都不得：

- 修改 0001–0024。
- 修改权威控制 SQL / baseline extension。
- 连接生产。
- 执行真实资金相关操作。

---

## 5. 权威升版路径（不在 R2 范围）

若将来要把 0023–0025 纳入权威 V2 控制源，必须先取得新的创始人决策，至少明确：

1. 新权威控制源文件版本与旧文件保留方式。
2. seed 从 48 行扩展到 54 行的迁移方式。
3. 既有隔离库 registry 与未来权威库 registry 的对账规则。
4. 历史报告中的“未权威注册”表述如何追加勘误，而不是静默重写。
5. 是否需要独立审计确认。

该路径不得由 R2 自行决定或执行。

---

## 6. 报告披露模板

R2 实施报告中 0023–0025 状态建议写为：

```text
Migration 0023/0024: SOURCE EXISTS; ISOLATED PG16 RUNTIME REGISTERED VIA NON-AUTHORITATIVE EXTENSION; NOT REGISTERED IN FROZEN V2 CONTROL SQL; PRODUCTION EXECUTION: NO EVIDENCE.
Migration 0025: SOURCE CREATED ONLY UNDER R2 AUTHORIZATION; ISOLATED PG16 LIFECYCLE VALIDATED VIA NON-AUTHORITATIVE EXTENSION (step_order 27); AUTHORITATIVE V2 REGISTRATION: NOT PERFORMED; PRODUCTION: NOT AUTHORIZED.
```

---

## 7. 治理结论

```text
MIGRATION REGISTRY GOVERNANCE: DESIGN COMPLETE
FROZEN V2 CONTROL SQL: UNCHANGED
AUTHORITATIVE REGISTRY SCOPE: 0001–0022 ONLY
0023/0024 ISOLATED EXTENSION: HISTORICAL EVIDENCE, NOT AUTHORITATIVE
0025 REGISTRATION PLAN: ISOLATED EXTENSION step_order 27
AUTHORITATIVE UPGRADE: REQUIRES SEPARATE FOUNDER DECISION
SQL / REGISTRY EXECUTION IN DESIGN PHASE: NONE
```
