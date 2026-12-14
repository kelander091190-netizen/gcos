# R2 Baseline Audit — GCOS-MVP05-REFUND-LIFECYCLE-R2-PG16-PERSISTENCE-AND-RUNTIME-001

生成时间：2026-12-03  
任务性质：**R2 只读基线核验、数据库实施设计与授权准备**。  
本文件结论只代表设计准备状态；**不代表 R2 实施授权，不代表已连接数据库或已执行 SQL**。

---

## 0. 任务边界声明

本轮严格限定为只读核验与设计：

- 只读检查 R1 最终源码与测试。
- 只读检查 Migration 0001–0024。
- 只读检查权威 V2 Migration 控制源与 baseline extension。
- 只读检查隔离 PG16 历史注册证据。
- 设计 Migration 0025、PostgreSQL Refund Repository、RLS/角色/权限/受控函数、事务一致性与 PG16 测试矩阵。
- 编制实施任务书与精确授权清单。

本轮未执行且仍禁止：

- 创建或执行 `infrastructure/db/0025_refund_lifecycle.sql` / `.down.sql`。
- 连接任何数据库、执行任何 SQL、修改数据库角色、RLS 或权限。
- 修改 `postgres_migration_ledger_control_v2.sql` 或 baseline extension。
- 修改 0001–0024、PAY-SM / PAY-EI 冻结语义或 R1 已验收源码。
- 接入真实 Provider、真实资金、退款、结算、Payout 或生产环境。

---

## 1. 核验输入与证据来源

### 1.1 冻结与决策基线

| 基线 | 证据 | 状态 |
|---|---|---|
| R1 最终源码 | `GCOS_MVP05_REFUND_LIFECYCLE_IMPLEMENTATION_ROADMAP_001_R1/SOURCE_SHA256_R1.txt` | 27/27 MATCH |
| G0 签署归档 | `GCOS_MVP05_REFUND_LIFECYCLE_IMPLEMENTATION_ROADMAP_001_G0/SHA256_MANIFEST.txt` | 9/9 MATCH |
| 创始人决策归档 | `GCOS_MVP05_REFUND_FOUNDER_DECISION_ARCHIVE_001/SHA256_MANIFEST.txt` | 12/12 MATCH |
| 退款设计提案 | `GCOS_MVP05_REFUND_LIFECYCLE_DESIGN_AND_CHANGE_PROPOSAL_001/SHA256_MANIFEST.txt` | 10/10 MATCH |
| 冻结文件 59 项 | `FROZEN_SHA_COMPARE_FINAL_GATE.log` 等历史冻结清单 | 59/59 MATCH |
| Migration 0025 文件 | `infrastructure/db/` 全量扫描 | count=0（未创建） |

核验脚本与日志：

- `GCOS_BACKUP_SYSTEM/R2_BASELINE_SHA_VERIFY.js`
- `GCOS_BACKUP_SYSTEM/R2_BASELINE_SHA_VERIFY.log`

日志结论：

```text
[R1_SOURCE_SUMMARY] total=27 match=27
[G0_SIGNED_DOCS_SUMMARY] total=9 match=9
[FOUNDER_DECISION_ARCHIVE_SUMMARY] total=12 match=12
[REFUND_DESIGN_PROPOSAL_SUMMARY] total=10 match=10
[FROZEN_59_SUMMARY] total=59 match=59
[MIGRATION_0025_FILE_ABSENCE] count=0
[R2_BASELINE_SUMMARY] manifest_entries=58 frozen_entries=59 failures=0
EXIT=0
```

### 1.2 决策依据

- `FOUNDER_DECISION_ARCHIVE.md`：DR-REF-001…013 全部 APPROVED。
- `ADR_REF_010_PAY008_M1A2_CONFLICT_SIGNED.md`：ADR-REF-010 为 `SIGNED`。
- `REFUND_DECISION_IMPLEMENTATION_BASELINE_G0.md`：14 项实施规格基线。

关键决策约束：

| 决策 | R2 必须落实 |
|---|---|
| DR-REF-001 | 仅平台审批；商户无审批端点 |
| DR-REF-002 | 仅全额退款成功后撤销全部 entitlement |
| DR-REF-003 | 独立退款业务通道；PAY-SM 不改 |
| DR-REF-004 | v1 仅 Mock；真实 Provider 未授权 |
| DR-REF-005 | DR-M1A2-002 保持 OPEN，费用政策不启用 |
| DR-REF-006 | UNKNOWN 平台人工恢复；证据 + SHA-256；24h 为目标，不自动改状态 |
| DR-REF-007 | 不承诺收回已下载文件或使 presigned URL 立即失效 |
| DR-REF-008 | 维持权威 V2 控制源；不修改冻结控制 SQL |
| DR-REF-009 | entitlement 恢复与账务反向冲回分开处理 |
| DR-REF-010 | PAY-008 契约分层；M1-A.2 不解冻 |
| DR-REF-011 | 服务端基于持久化退款记录计算累计额；调用方只传 refundId |
| DR-REF-012 | 退款强制 v1 posting policy |
| DR-REF-013 | evidence digest 冲突隔离；observation 记增量；reversal evidence 不空 |

---

## 2. R1 源码基线核验

### 2.1 已验收能力

R1 最终验收报告结论：

```text
REFUND SOURCE IMPLEMENTATION: PASS
R1 NESTJS BUILD: PASS
R1 API REGRESSION: PASS
R1 FROZEN BOUNDARY: PASS
R2 MIGRATION 0025 / PG16 RUNTIME: NOT AUTHORIZED / NOT STARTED
COMMERCIAL RELEASE STATUS: NOT READY
```

R1 定点测试 52/52 PASS，API 回归 482 passed / 159 skipped，冻结 SHA 59/59 PASS，R1 源码 SHA 27/27 MATCH。

### 2.2 与 R2 直接相关的源码事实

R1 已实现但尚未接入 PostgreSQL 的关键点：

1. 9 状态退款业务状态机，`REQUESTED → UNDER_REVIEW → APPROVED` 无直接快路径。
2. `OCCUPYING_REFUND_STATES = ['APPROVED','PROCESSING','UNKNOWN','SUCCEEDED']`。
3. `RefundRepositoryPort` 已定义 14 个持久化操作，包括：
   - `withOrderItemLock(tenantId, orderItemId, work)`
   - `findByRequestIdempotency(key)`
   - `findByEvidenceIdempotency(key)`
   - `indexEvidenceIdempotency(key, refundId)`
   - `getFirstEvidence(refundId, providerRefundReference)`
   - `setFirstEvidence(refundId, providerRefundReference, digest)`
   - `update(record)` 与 `updateMetadata(record)` 分离。
4. `RefundLedgerIntegrationService` 仅接受 `tenantId + refundId`，服务端计算累计额。
5. evidence 幂等键字面值不含 digest；冲突由 `firstDigest` / `requestHash` 承载。
6. `finalizeSuccess()` 中账务结果映射 `needs_review`，并在全额成功后调用 entitlement revoke。
7. R1 使用 in-memory repository 与 in-memory entitlement adapter；没有真实持久化。

### 2.3 R2 必须补足的落差

| R1 状态 | R2 必须实现 |
|---|---|
| in-memory repository | `PostgresRefundRepository` 实现全部端口 |
| 内存 generation 比较 | DB CAS + generation 乐观锁 |
| 内存 order lock | `SELECT ... FOR UPDATE` 锁定同一 order item |
| 内存 evidence map | 持久化 evidence identity 表，首摘要不可变 |
| 内存 entitlement revoke | DB task + `delivery_entitlement.status` 更新 |
| 单进程测试 | 真实 PG16 Up/Down、RLS、并发、备份恢复 |

---

## 3. Migration 源与注册状态核验

### 3.1 文件存在性

`infrastructure/db/` 已存在 0001–0024 的 Up/Down 源文件，以及冻结 V2 控制源和 baseline extension。本轮未修改任何一项；冻结 SHA 59/59 MATCH。

0025 文件计数为 0：

```text
[MIGRATION_0025_FILE_ABSENCE] count=0
```

### 3.2 权威注册状态

权威控制源：

```text
infrastructure/db/postgres_migration_ledger_control_v2.sql
```

文件头声明：

```text
FILE CREATION ONLY. NOT EXECUTED. NO DATABASE CONNECTION.
AUTHORITATIVE CONTROL SOURCE UNDER DR-MLR-ROUNDTRIP-001 OPTION B.
```

权威 seed 仅注册 0001–0022，共 48 行；0023/0024 在权威控制 SQL 与 baseline extension 中出现次数均为 0。

隔离 PG16 历史证据：

| Migration | 隔离注册文件 | step_order | 性质 |
|---|---|---:|---|
| 0023 | `0023_REGISTRY_EXTENSION_V2.sql` | 25 | 非权威 extension，隔离库运行态 |
| 0024 | `0024_REGISTRY_EXTENSION_V2.sql` | 26 | 非权威 extension，隔离库运行态 |
| 0025 | 待设计 | 27 | 仅规划；本轮未创建 |

结论：

```text
0001–0022: AUTHORITATIVE V2 REGISTRY
0023–0024: SOURCE EXISTS; ISOLATED RUNTIME REGISTERED VIA NON-AUTHORITATIVE EXTENSION; NOT IN AUTHORITATIVE V2 CONTROL SQL
0025: NOT CREATED; NOT REGISTERED; DESIGN ONLY
PRODUCTION EXECUTION: NO EVIDENCE
```

隔离库运行态注册不得描述为权威注册。DR-REF-008=A 要求维持现有权威控制源，因此本设计不提出修改冻结控制 SQL。

### 3.3 表与角色兼容性核对

Migration 0025 设计将新增对象，不 ALTER 0001–0024 既有表结构。需复用但不修改：

- `tenant`
- `customer_order`
- `order_item`
- `delivery_entitlement`
- `gcos_tenant_id()`
- `journal` / `financial_reversal_state`（只读引用或通过 0024 受控函数访问）
- 既有 `gcos_app`、`gcos_test_app` 角色（仅授权调用，不改成员关系）

关键字段事实：

- `customer_order.status IN ('pending_payment','paid','cancelled','payment_failed')`
- `order_item` 每订单唯一：`UNIQUE(order_id)`
- `delivery_entitlement.status IN ('active','revoked')`，`UNIQUE(order_id)`
- `financial_reversal_state` 主键 `(original_journal_id, currency, fee_type)`，`Rcum BIGINT >= 0`，`generation >= 1`

---

## 4. 十项技术问题的设计结论索引

| # | 技术问题 | R2 设计答案 | 详细文档 |
|---:|---|---|---|
| 1 | PROCESSING / UNKNOWN 额度占用 | 与 APPROVED、SUCCEEDED 一起计入占用；无自动释放 | `REFUND_TRANSACTION_CONSISTENCY_DESIGN.md` §1 |
| 2 | 并发不得超过原支付金额 | 同 order item 行锁 + 服务端累计 + 上限检查 + DB CAS | 同 §2 |
| 3 | 累计额取自可信持久化记录 | `refund_request` 占用状态 SUM；调用方只传 refundId | 同 §3 |
| 4 | 同幂等键不同 digest 冲突隔离 | 键不含 digest；首摘要不可变；冲突转 UNKNOWN / needs_review | 同 §4 |
| 5 | Ledger posting 与业务状态一致 | 同一事务内核对累计、posting、状态转换、审计；失败即整体回滚 | 同 §5 |
| 6 | 全额成功后 revoke 可靠 | 同事务创建 revoke task；`UPDATE ... WHERE status='active'` 幂等 | 同 §6 |
| 7 | 重复事件不重复记账/撤销 | 申请、确认、Provider 号、revoke task 四层唯一约束 | 同 §7 |
| 8 | UNKNOWN 恢复保留证据与审计 | 平台专属、evidence SHA-256、append-only transition + audit | 同 §8 |
| 9 | RLS 与最小权限覆盖边界 | 4 表 ENABLE+FORCE RLS；专用 owner；平台 session_user 成员 + GUC | `REFUND_RLS_AND_PERMISSION_DESIGN.md` |
| 10 | Migration Up/Down 安全 | Up 幂等；Down 非空 fail-closed；严格逆序；不碰冻结对象 | `MIGRATION_0025_FINAL_DESIGN.md` |

---

## 5. 风险与未决项

| 风险 | 当前处理 |
|---|---|
| R2 实施尚未授权 | 本轮只交设计与授权请求；收到书面授权前不得启动 |
| 0023–0025 权威注册缺口 | 延用非权威 extension 模式；权威升版需另行创始人决策 |
| 真实 Provider 未授权 | 测试仅 Mock；`is_mock_refund=true` 必须持续明示 |
| 费用政策未闭合 | DR-M1A2-002 保持 OPEN；v1 强制 observation-only |
| presigned URL 无法即时撤销 | 接受 900s TTL 限制，不虚假承诺 |
| 隔离库目标名未定 | 授权书必须明确数据库名；本设计不预设或连接 |

---

## 6. 本轮结论

```text
R2 READ-ONLY BASELINE AUDIT: PASS
R1_SOURCE_SHA: 27/27 MATCH
G0_DOCUMENTS: 9/9 MATCH
FOUNDER_DECISION_ARCHIVE: 12/12 MATCH
REFUND_DESIGN_PROPOSAL: 10/10 MATCH
FROZEN_FILES: 59/59 MATCH
MIGRATION_0025_FILES_CREATED: 0
DATABASE_CONNECTION: NONE
SQL_EXECUTION: NONE
FROZEN_FILES_MODIFIED: NONE
R2_IMPLEMENTATION_AUTHORIZATION: PENDING
```

本核验通过仅说明设计输入完整、冻结边界未被触碰；不得解释为 R2 实施授权。
