> **UPDATED VERSION — 2026-12-03 — GCOS-MVP05-REFUND-FOUNDER-DECISION-ARCHIVE-001**
> Supersedes: `GCOS_MVP05_REFUND_LIFECYCLE_DESIGN_AND_CHANGE_PROPOSAL_001/MIGRATION_0025_CHANGE_PROPOSAL.md` (SHA-256 `fe04f1be2b3396643d89892b32cf33b02f6a1b7e861a05ba503de83ad32d756e`).
> 原始版本保留于原目录，未覆盖、未删除。本版依据创始人已批准 DR-REF-001…013 更新；批准 ≠ 实施授权。
> 实施授权 PENDING；不授权 SQL/Migration/数据库/Provider/真实资金/生产变更。

# Migration 0025 Change Proposal — GCOS-MVP05-REFUND-LIFECYCLE-DESIGN-AND-CHANGE-PROPOSAL-001

生成时间：2026-12-03
性质：**变更提案（PROPOSAL ONLY），未创建、未执行、未注册**。本文件不生成 `.sql` 文件、不连接数据库、不改 0001–0024、不改冻结控制 SQL/extension。实施需单独授权。

## 0. 提案定位与命名

- 拟新增文件（**仅规划，不在本任务创建**）：
  - `infrastructure/db/0025_refund_lifecycle.sql`（Up）
  - `infrastructure/db/0025_refund_lifecycle.down.sql`（Down）
  - 非权威隔离库注册 extension 草案（不落 `infrastructure/db/`）：`0025_REGISTRY_EXTENSION_V2.sql`，step_order 27，仿 0023/0024 模式（见 `MIGRATION_0023_0024_REGISTRATION_STATUS.md`）。
- step_order 27 延续 0023=25 / 0024=26；Down 顺序为 UP 严格逆序。
- 不修改 0001–0024 任何文件；不修改 `postgres_migration_ledger_control_v2.sql` / baseline extension。

## 1. 新增表（4 张业务表 + 2 张支撑表）

### 1.1 `refund_request`（退款单，核心）

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | CHAR(26) PK | ULID，退款单 ID，与账务 `refundId` 同源 |
| `tenant_id` | CHAR(26) NOT NULL | FK → tenant(id)，RLS 维度 |
| `order_id` | CHAR(26) NOT NULL | FK → customer_order(id)，复合 `(order_id, tenant_id)` |
| `order_item_id` | CHAR(26) NOT NULL | FK → order_item(id)，复合 `(order_item_id, tenant_id)` |
| `product_id` | CHAR(26) NOT NULL | 商品快照 |
| `buyer_ref` | CHAR(26) NOT NULL | 申请人标识（buyer session server-derived） |
| `amount_minor` | BIGINT NOT NULL | `> 0`，`≤ 9007199254740991`，CHECK |
| `refund_increment_minor` | BIGINT NOT NULL | **【DR-013】本次退款增量**（observation 记录用），与累计额分开 |
| `cumulative_audit_minor` | BIGINT NOT NULL | **【DR-011/013】服务端计算的累计额**（独立审计数据），非 caller 传入 |
| `is_full_refund` | BOOLEAN NOT NULL | **【DR-002=C】是否全额退款**（决定 SUCCEEDED 后是否触发 revoke） |
| `currency` | CHAR(3) NOT NULL | `^[A-Z]{3}$`，必须等于订单 pricing_currency |
| `status` | TEXT NOT NULL | CHECK IN 9 状态（见状态机） |
| `generation` | INT NOT NULL DEFAULT 1 | CAS 乐观锁，`>= 1` |
| `reserved_minor` | BIGINT NOT NULL DEFAULT 0 | 预留额度，`>=0` |
| `provider_refund_reference` | TEXT | 权威 Provider 退款号 |
| `is_mock_refund` | BOOLEAN NOT NULL DEFAULT TRUE | Mock 标识，禁止伪装真实资金 |
| `reason_code` | TEXT | 申请/拒绝理由 |
| `expected_evidence_sha256` | CHAR(64) | 权威核验证据摘要 |
| `idempotency_key` | TEXT NOT NULL | 申请幂等键 |
| `created_at` / `updated_at` | TIMESTAMPTZ NOT NULL DEFAULT now() | 时间戳 |

约束：
- `PRIMARY KEY (id)`；`UNIQUE (id, tenant_id)`（RLS 复合身份，仿 0006）。
- **幂等唯一键** `UNIQUE (tenant_id, order_item_id, idempotency_key)`（R-REF-16）。
- `UNIQUE (tenant_id, provider_refund_reference)` WHERE provider_refund_reference IS NOT NULL（重复 Provider 退款号防护）。
- FK：`(order_id,tenant_id)→customer_order(id,tenant_id)`；`(order_item_id,tenant_id)→order_item(id,tenant_id)`。
- CHECK：`status IN ('REQUESTED','UNDER_REVIEW','APPROVED','REJECTED','PROCESSING','SUCCEEDED','FAILED','UNKNOWN','CANCELLED')`；`amount_minor>0`；`reserved_minor>=0`。

### 1.2 `refund_status_transition`（append-only 状态转换）

字段：`transition_id CHAR(26) PK`、`refund_id / tenant_id`、`from_status`（可空，首次）、`to_status`、`actor_type CHECK IN ('BUYER','MERCHANT','PLATFORM','WORKER')`、`actor_id`、`reason_code`、`evidence_sha256 CHAR(64)`、`idempotency_key`、`created_at TIMESTAMPTZ`。
约束：FK → refund_request(id)；immutable guard（禁止 UPDATE/DELETE，仿 0024 `financial_event` 触发器）；`UNIQUE(refund_id, idempotency_key, to_status)` 防重复转换。

### 1.3 `entitlement_revoke_task`（撤销任务，参照 `ledger_recovery_task`）

字段：`task_id CHAR(26) PK`、`refund_id CHAR(26) NOT NULL UNIQUE`、`order_id / entitlement_id / tenant_id`、`state CHECK IN ('PENDING','IN_PROGRESS','DONE','DEAD_LETTER')`、`generation INT DEFAULT 1`、`attempts INT DEFAULT 0`、`next_attempt_at TIMESTAMPTZ`、`last_error_code TEXT`、`created_at / updated_at`。
约束：`UNIQUE(refund_id)`（一退款一任务）；FK → refund_request / delivery_entitlement；RLS 同租户。

### 1.4 `refund_audit_log`（append-only 退款审计，独立于 financial_audit_log）

字段：`audit_id CHAR(26) PK`、`refund_id / tenant_id`、`action TEXT`（REQUEST/DECIDE/APPROVE/REJECT/SUBMIT/CONFIRM/FAIL/UNKNOWN/CANCEL/RESOLVE/REVOKE/RESTORE）、`actor_type / actor_id`、`reason_code`、`evidence_sha256 CHAR(64)`、`request_id`、`created_at`。
约束：immutable guard；禁止硬删除；平台动作写独立记录。

### 1.5~1.6 支撑视图/函数（非表）

- `gcos_refund_get(id, tenant)`：SECURITY DEFINER，内部复核 tenant context，防越权。
- `gcos_refund_transition(...)`：SECURITY DEFINER，CAS generation，写 transition + audit 同事务，锁序固定 `refund_request → transition → audit`（仿 0024 锁序纪律）。

## 2. 主键 / 外键 / 唯一约束 / 索引

- 所有表 `CHAR(26)` ULID 主键；复合 `(id, tenant_id)` UNIQUE 用于 RLS 身份一致性（仿 0006）。
- **索引**：
  - `refund_request(tenant_id, order_id)`、`(tenant_id, status)`、`(tenant_id, created_at DESC)`、`(buyer_ref, created_at DESC)`。
  - `refund_status_transition(refund_id, created_at)`、`(tenant_id, created_at)`。
  - `entitlement_revoke_task(state, next_attempt_at)`（Worker 扫描）、`(tenant_id, refund_id)`。
  - `refund_audit_log(refund_id, created_at)`、`(tenant_id, created_at)`。
- 不建跨租户全局索引导致信息泄露；平台视图单独授权读。

## 3. 幂等键与累计约束 / 并发控制

**【已批准实施约束，同步自 FOUNDER_DECISION_ARCHIVE】**
- **DR-REF-011=A**：累计退款额由服务端基于持久化退款记录（本表 SUCCEEDED/PROCESSING 金额 SUM）计算，**调用方只传 `refundId`，不接受 caller 提供的累计金额**。`refund_request` 不设 caller 可写的累计额字段；`cumulativeRefundMinor` 由服务端在可信事务边界派生并锁定。
- **DR-REF-013=A**：① 幂等键纳入 `evidence_sha256`（digest）——同键不同证据触发 `EVENT_ID_CONFLICT`/`needs_review`，隔离而非 DUPLICATE_NOOP；② 退款 observation 记录**本次退款增量**，`累计金额`作为独立审计数据单独记录（新增字段 `refund_increment_minor` + `cumulative_audit_minor` 区分）；③ 补齐 reversal evidence（`withReversalEvidence` 不得空实现，Provider 资金源/证据进 journal payload/审计）。
- **DR-REF-012=A**：退款强制过 v1 posting policy，schema/流程保留 policy 闸门调用位（禁止绕过 observation-only）。
- **DR-REF-008=A**：0025 保持非权威 extension 注册（step 27），**不修改权威 V2 控制 SQL / 冻结 0001–0024**。

- 申请幂等：`UNIQUE(tenant_id, order_item_id, idempotency_key)`。
- 确认幂等：transition 的 `UNIQUE(refund_id, idempotency_key, to_status)` + Financial Ledger `refund-succeeded` 幂等键（refundId 同源）。
- Provider 重复号：`UNIQUE(tenant_id, provider_refund_reference)`。
- 累计上限：业务层 `reserved_minor` + `SUM(status IN PROCESSING/SUCCEEDED/APPROVED)` ≤ order_item.amount_minor（R-REF-06/R-REF-13），在 `gcos_refund_transition` 中以 `SELECT ... FOR UPDATE` 锁定该 order_item 的退款行集合串行化。
- 账务权威：最终由 `financial_reversal_state.Rcum` + generation fencing（0024）兜底；不一致 fail-closed `REFUND_LEDGER_STATE_MISMATCH`。
- 并发锁序：`refund_request 行锁 → refund_status_transition → refund_audit_log`，禁止反向；避免与 0024 账务锁序（reversal_state→event→journal）交叉持有（跨模块采用 outbox，见权限撤销设计 §4）。

## 4. 租户隔离与 RLS

- 4 张业务表全部 `ALTER TABLE ... ENABLE ROW LEVEL SECURITY; FORCE ROW LEVEL SECURITY;`。
- 策略仿 0006/0024：`USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::character(26))` + `WITH CHECK` 同式。
- 平台读取：独立 platform reader role（仿 0024 `gcos_financial_platform_app`），通过 SECURITY DEFINER 函数显式授权，**不**给平台 session 绕过 RLS。
- 函数 `SECURITY DEFINER` + `SET search_path=public,pg_catalog` + `REVOKE ALL ... FROM PUBLIC`，内部重新校验 tenant context（0024 门禁模式）。
- GRANT：业务函数仅 `gcos_app`；平台函数仅 platform role。

## 5. append-only 审计

- `refund_status_transition` / `refund_audit_log` 建 BEFORE UPDATE/DELETE 触发器 `RAISE EXCEPTION 'REFUND_AUDIT_IMMUTABLE'`（仿 0024 immutable guard）。
- 状态转换与审计同事务写入；账务 posting 通过 outbox 事务后投递。
- 禁止硬删除任何退款/审计记录（R-REF-30）。

## 6. Up / Down 设计

### 6.1 Up
1. CREATE TABLE 4 张（顺序：refund_request → refund_status_transition → entitlement_revoke_task → refund_audit_log，满足 FK 依赖）。
2. 约束/唯一键/CHECK/索引。
3. ENABLE+FORCE RLS + policy + GRANT。
4. SECURITY DEFINER 函数 + REVOKE + immutable triggers。
5. 全部幂等（`IF NOT EXISTS` / `CREATE OR REPLACE`），可安全重放。

### 6.2 Down（非空数据 fail-closed）
- 与 0024 一致：如果任一退款表非空 → `RAISE EXCEPTION 'REFUND_DOWN_REFUSED_NONEMPTY'`（保护审计历史，禁止删除业务记录）。
- 仅空库允许 DROP：顺序为函数 → trigger → policy → 索引 → 表（严格逆序）。
- 不得 DROP 任何 0001–0024 对象；不得删 `financial_reversal_state` / `delivery_entitlement` 数据。
- Down 的 extension/up 需在隔离库通过 lifecycle 测试（Up→Down fail-closed→空库 Down→Up）。

## 7. 与 0001–0024 兼容性

- 新增独立对象，不 ALTER 任何既有表结构（除必要 FK 引用）。
- 复用 tenant / customer_order / order_item / delivery_entitlement / journal / financial_reversal_state，只读引用。
- 不改 PAY-SM / PAY-EI / amount / webhook 冻结语义。
- 不改步骤 1–26 的 registry seed；0025 以 extension 追加注册（step 27），不写入权威控制 SQL。
- 冲突检查：`refund_request` 表名与现有对象无冲突（全仓检索无同名）。

## 8. 专用 PG16 验收测试矩阵（摘要，详见 `REFUND_PG16_TEST_MATRIX.md`）

| 类别 | 用例 | 期望 |
|------|------|------|
| Up/Down | 空库 Up→Down→Up；非空库 Down | Down fail-closed `REFUND_DOWN_REFUSED_NONEMPTY` |
| 结构 | 表/约束/索引/RLS FORCE/函数 owner/REVOKE | 全部存在且正确 |
| 幂等 | 重复申请/重复确认/重复 Provider 号 | DUPLICATE_NOOP / 唯一约束生效 |
| 累计 | 部分+全款累计 = P0；超 1 分 | SUCCEEDED / REVERSAL_LIMIT_EXCEEDED |
| 并发 | 两事务同时 APPROVED 同 item | 一成功一 `REFUND_STATE_CONFLICT`/额度不足 |
| RLS | 跨 tenant 读退款单/transition | 0 行；平台函数按授权返回 |
| 审计 | 尝试 UPDATE/DELETE transition | immutable guard 拒绝 |
| 账务联动 | SUCCEEDED → postRefundSucceeded | journal 或 observation 按 confirmed 生成 |
| revoke | SUCCEEDED → entitlement.status=revoked；重复 revoke | active→revoked；幂等 OK |
| UNKNOWN | 不确认/evidence 冲突 | 无 posting、无 revoke、额度保留 |
| Mock | is_mock_refund=true 端到端 | 明示 Mock，不宣称真实资金 |

## 9. 授权声明

本提案**未执行**：无 SQL 执行、无 Migration 0025 文件创建、无角色/权限/RLS 变更、无冻结文件修改、无真实 Provider/资金操作、无生产改动。所有对象在创建前需创始人实施授权。
