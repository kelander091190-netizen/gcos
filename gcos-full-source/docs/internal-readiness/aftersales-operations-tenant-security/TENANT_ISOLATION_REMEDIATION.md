# TENANT_ISOLATION_REMEDIATION — DB-ISO-01 租户隔离安全整改设计
## GCOS-AFTERSALES-OPERATIONS-AND-TENANT-SECURITY-CLOSURE-001（P0）

- 角色：db-lead；性质：**只读核查 + 设计**。本文件不改任何源码/Migration/DB/配置，未执行任何 Migration Up/Down/ReUp。
- 权威源：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`。基线 HEAD `1ca62e7a…21251`（task-lead 已确认；本地无 .git）。
- 目标表：`order_access`、`ops_dispute`、`ops_dispute_evidence`。
- 证据：隔离 PG16 `gcos-phaseE-remediation-pg16:55435 / gcos_test`（57/57 UP），以 **gcos_app 非 superuser** 实测，原始输出在 `evidence/db/probe_00_catalog.out`、`probe_01_tenant_isolation.out`、`PROBE_RESULTS_SUMMARY.txt`。
- 判定：三表现存**跨租户读写泄漏已实测确认**；修复需新 Migration，**BLOCKED_AUTH / PENDING**，未授权前不得实施。

---

## 1. 现状实证（L1 隔离库 + L2 源码）

| 表 | RLS/FORCE | gcos_app 权限 (S/I/U/D) | 策略 | 跨租户实测 | 结论 |
|---|---|---|---|---|---|
| `order_access` | f/f | t/t/t/**t** | 0 | Tenant A 可见 B 的 2 行；A 可 UPDATE B 行（UPDATE 1） | **泄漏确认** |
| `ops_dispute` | f/f | t/t/t/f | 0 | Tenant A 可见 B 的 1 行争议 HEAD | **泄漏确认** |
| `ops_dispute_evidence` | f/f | t/t/f/f | 0 | Tenant A 经 dispute_id 可见 B 的 1 行证据 | **泄漏确认** |

> 运行角色实测 `current_user=gcos_app, session_user=gcos_app`（非 superuser，rolbypassrls=false，见 02 文档 L1），故 0 行期望才是 RLS 生效的判据；当前 >0 = 数据库层无隔离。

### 1.1 表结构 / 索引 / 外键 / 约束（L2 冻结迁移）

- `order_access`（`0006_orders_delivery.sql:205-213`）：
  - `token_hash CHAR(64) PRIMARY KEY`、`order_no TEXT NOT NULL UNIQUE`、`order_id CHAR(26) NOT NULL`、`tenant_id CHAR(26) NOT NULL`、`created_at TIMESTAMPTZ DEFAULT now()`；索引 `order_access_order_idx(order_no)`；`GRANT SELECT,INSERT,UPDATE,DELETE ON order_access TO gcos_app`（`:213`）。
  - 哈希存储：只存 token_hash（SHA/ULID token 的哈希），无明文凭据/金额/邮箱/文件 id（`:203` 注释）。
- `ops_dispute`（`0032_phase7_ops_lifecycle_persistence.sql:16-35`）：
  - `id TEXT PK`、`order_no TEXT`、`tenant_id TEXT NULL`、`buyer_ref TEXT`、`status CHECK(8 态)`、`resolution_reason`/`resolved_by`、`created_at/updated_at`；约束 `ops_dispute_tenant_buyer_chk`（tenant_id NULL 或非空）、`ops_dispute_resolution_chk`（RESOLVED_* ⇔ resolution_reason 非空）；索引 `buyer_idx(buyer_ref,created_at DESC)`、`tenant_idx(tenant_id,created_at DESC)`。
  - COMMENT（`:182`）：**"buyer rows have NULL tenant_id, merchant rows carry tenant_id"** → 混合归属。
- `ops_dispute_evidence`（`0032:37-46`）：
  - `id TEXT PK`、`dispute_id TEXT NOT NULL REFERENCES ops_dispute(id)`、`author_scope CHECK(BUYER/MERCHANT/PLATFORM/SYSTEM)`、`author_id TEXT`、`content`、`sha256`、`created_at`；索引 `dispute_idx(dispute_id,created_at)`。**无 tenant_id 列**。
- 三表在 pg_constraint 实测：order_access 2（p+u）、ops_dispute 4（p+3c）、evidence 3（p+c+f），无 RLS policy。

### 1.2 Repository SQL / 调用链（L2）

- **order_access**：
  - `order.service.ts:118-124`：信任模型明写"buyers: UNauthenticated…token is hashed and resolved via the **non-RLS** `order_access` index…ALL subsequent business reads run under withTenant (RLS FORCE)"。
  - `order.service.ts:586`：`this.pool.query('SELECT tenant_id, order_id FROM order_access WHERE order_no=$1 AND token_hash=$2')` —— **无 tenant GUC**，用 token_hash 精确定位。
  - `order.service.ts:499-503` / `buyer-checkout.service.ts:418`：插入 order_access（同 withTenant 连接，tenant 已设）。
  - `buyer-order.service.ts:161`、`mock-payment-bridge.service.ts:95`（`FROM public.order_access oa JOIN customer_order o … WHERE oa.tenant_id=$1 …`）：买家/支付桥查询路径。
  - 无 SECURITY DEFINER 函数直接包裹 order_access（grep 无命中）。
- **ops_dispute / evidence**：
  - `postgres-ops-repositories.ts:179-239`：`save`(INSERT…ON CONFLICT)、`findById`/`list`/`listByBuyer`/`listByTenant`（均 `this.pool.query`，应用层 WHERE）、`appendEvidence`（BEGIN/INSERT evidence + UPDATE dispute/COMMIT）。
  - `postgres-ops-read.store.ts:190-220`：listDisputes 按 platform/ownerId/tenantId/buyerRef 组装 WHERE；`:314` snapshot 聚合全表。
  - `postgres-ops-store.ts:229/425/437/452/551/611`：atomic dispute 路径（业务+evidence+audit+outbox 同事务，`FOR UPDATE` 行锁）。
  - `settlement-center.service.ts:253`：`WHERE tenant_id=$1`（应用层租户过滤）。
  - 无 SECURITY DEFINER 函数包裹 dispute 表（grep 无命中）。
  - Controller：`buyer-ops.controller.ts:45-160`（buyer  disputes create/list/get/evidence/cancel，actor 由 BuyerSessionGuard 派生，`:53-58`）；平台侧 `platform-ops.controller.ts`（审查/裁决）。

---

## 2. 归属判定（租户数据 vs 平台管理数据）

| 表 | 归属判定 | 依据 |
|---|---|---|
| `order_access` | **租户数据 + 无状态买家凭据索引** | tenant_id NOT NULL；但买家未认证，查询靠 token_hash PK，无法先设 tenant GUC。属"租户所有、预鉴权解析入口"。 |
| `ops_dispute` | **混合**：merchant 行=租户数据（tenant_id 非空）；buyer 行=平台管理数据（tenant_id NULL，buyer_ref 定位）；平台裁决为平台作用域 | 0032:182 COMMENT、CHECK 约束、buyer/tenant 双索引、buyer vs platform controller 双入口。 |
| `ops_dispute_evidence` | **随父争议归属**；无自身 tenant_id，author_scope 可为 PLATFORM/SYSTEM（平台证据不应被商户租户策略隐藏） | 表结构（0032:37-46）+ author_scope CHECK。 |

> 结论：不能对三表一律套同一租户策略。`order_access` 需保留"预鉴权按 token_hash 解析"通道；`ops_dispute` 需 tenant 分支 + platform 分支 + buyer 分支；`ops_dispute_evidence` 需经父争议或新增列实现隔离。

---

## 3. RLS + FORCE RLS + 双 GUC 策略设计（**仅设计，BLOCKED_AUTH 未执行**）

> 统一口径：租户侧 `app.tenant_id`（`gcos_tenant_id()`）+ `app.user_id`（`gcos_user_id()`）；平台侧 `app.platform_ops_scope='1'` AND 非空 `app.platform_actor_id`（与 0052/0055 同款，fail-closed）。参照 0055（`0055_phase36_account_lifecycle_dual_guc.sql:36-55`）的 `USING`/`WITH CHECK` 双分支写法。

### 3.1 order_access（推荐方案 A-2：definer 解析 + FORCE RLS）

- 目标：FORCE RLS 阻止跨租户直接读写；同时不破坏买家 `SELECT … WHERE token_hash=$2` 预鉴权路径。
- 策略（新增 0056+，不在本轮执行）：
  - `ENABLE + FORCE ROW LEVEL SECURITY`。
  - 租户策略：`tenant_id = gcos_tenant_id()`（USING + WITH CHECK）。
  - 平台/解析分支：普通 gcos_app **不得**用单 GUC 越过；买家凭据解析改走新增 `SECURITY DEFINER` 函数 `gcos_order_access_resolve(p_order_no, p_token_hash)`，内部按 token_hash 精确定位一行并返回 tenant_id/order_id（函数 owner=gcos_s1_owner，NOLOGIN/NOSUPERUSER，SET search_path=pg_catalog,public,pg_temp），**仅返回 tenant_id/order_id，不返回全行、不开放 UPDATE/DELETE**。
  - 权限收敛：撤销 gcos_app 对 order_access 的 UPDATE/DELETE（当前 t/t 是泄漏放大器，实测 NEG-01b UPDATE 1 行），仅保留 SELECT/INSERT（且 SELECT 受 FORCE RLS 约束）。
- 兼容：需同步改 `order.service.ts:586`（`:118-124` 信任模型注释同步更新）与 `buyer-order.service.ts`/`mock-payment-bridge.service.ts` 解析入口为调用 definer 函数；token_hash 哈希存储与 PK 不变，明文仍不落库。
- FORCE 影响：owner=migadmin 亦受 RLS（迁移以 migadmin 执行时需注意 SET LOCAL 或用 definer owner）；gcos_app 直连无 GUC → 0 行（fail-closed）。

### 3.2 ops_dispute（方案 B-1：三段分支）

- `ENABLE + FORCE ROW LEVEL SECURITY`。
- 策略（USING + WITH CHECK 三分支）：
  1. 商户租户行：`tenant_id IS NOT NULL AND tenant_id = gcos_tenant_id()`；
  2. 平台管理/买家行：`tenant_id IS NULL AND app.platform_ops_scope='1' AND 非空 app.platform_actor_id`（平台读；buyer 行由 buyer controller 经 buyer_ref + BuyerSessionGuard 在应用层定位，函数/查询须带 platform GUC 或专用 buyer 分支）；
  3. 明确 deny：无 GUC 且非平台 → 0 行。
- 权限：保留 gcos_app SELECT/INSERT/UPDATE（受 RLS 约束），无 DELETE（现状符合）。
- 兼容：`postgres-ops-repositories.ts:213/221`（listByTenant/listByBuyer）与 `postgres-ops-read.store.ts:190`（filter.tenantId）需确保 withTenant 上下文；`settlement-center.service.ts:253` 已带 tenant_id 过滤，FORCE RLS 后等价；平台快照 `postgres-ops-read.store.ts:314` 需平台 GUC 否则 0 行（可接受 fail-closed）。

### 3.3 ops_dispute_evidence（方案 C-1：父争议关联 + 显式 scope）

- 优先方案（需迁移加列）：新增 `tenant_id TEXT`（可 NULL），回填 `UPDATE ... FROM ops_dispute d SET tenant_id=d.tenant_id WHERE dispute_id=d.id`；ENABLE+FORCE RLS，策略：
  - `tenant_id = gcos_tenant_id()`（MERCHANT 证据）；或
  - `author_scope IN ('PLATFORM','SYSTEM') AND app.platform_ops_scope='1' AND 非空 app.platform_actor_id`（平台证据）；或
  - BUYER 证据：经 `EXISTS (SELECT 1 FROM ops_dispute d WHERE d.id=dispute_id AND d.buyer_ref=<buyer>)` —— 需 buyer principal GUC（建议新增 `app.buyer_ref`，属新设计，需 DR）。
- 保守方案（不新增列）：用 `EXISTS (SELECT 1 FROM ops_dispute d WHERE d.id=dispute_id AND (d.tenant_id=gcos_tenant_id() OR 平台分支))` 作策略；跨表策略在 RLS 中可写但需注意递归/性能与 SECURITY DEFINER 权限。
- 权限：保留 SELECT/INSERT，无 UPDATE/DELETE（append-only evidence，符合现状）。
- 兼容：`postgres-ops-repositories.ts:163` hydrate 查询 `WHERE dispute_id IN (...)` 需确保父争议集合已通过租户校验；`postgres-ops-store.ts:437` appendEvidence 同事务插入需 WITH CHECK 通过。

---

## 4. 新 Migration 编号与账本状态（必须先裁决，不得按文件名推定）

- 权威：`docs/MIGRATION_LEDGER_AUTHORITY_STATUS.md:5/12-14/81` → `SUCCESSOR_V2_AUTHORITATIVE`、控制源 `postgres_migration_ledger_control_v2.sql` SHA `a1ee16ca…09c62c2`、`PHASE B: NOT AUTHORIZED`。
- `docs/MIGRATION_EXECUTION_LEDGER_V2.md`：seed 仅 0001–0022。本轮 grep `005[4-9]` 的唯一命中是 SHA 串内的数字（`...0054...`），非 migration_id → **0054/0055 未注册**。
- 物理文件 `0054_phase36_webhook_audit.sql`、`0055_phase36_account_lifecycle_dual_guc.sql` 存在但 FILE_CREATION_ONLY。
- **结论**：本次 RLS 修复的新 Migration 不得沿用"0056=下一个可用"的推定；编号、expected_sha256、账本注册、Phase B 启用均需先由 `MIGRATION_DECISION_REQUESTS.md` 裁决并获授权。本文件不指定具体编号，仅称"0056+ 候选（未授权）"。

---

## 5. Up/Down / 兼容性 / FORCE 影响 / 回滚 / 测试计划

- Up（候选，未执行）：`ALTER TABLE … ENABLE/FORCE ROW LEVEL SECURITY` + `CREATE POLICY`（三分支/dual-GUC）+ `REVOKE UPDATE,DELETE ON order_access FROM gcos_app` + 新增 definer 解析函数 + `op_dispute_evidence.tenant_id` 加列回填（若采用 C-1）+ 应用源码切换解析入口。
- Down（候选）：`DROP POLICY` → `DISABLE ROW LEVEL SECURITY` → 恢复 gcos_app UPDATE/DELETE → `DROP FUNCTION` → `DROP COLUMN tenant_id`（C-1）。**Down 只在隔离 scratch DB 验证，不用于生产**。
- 兼容性：order_access 买家解析路径必须改为 definer 函数（否则 FORCE RLS 下无 GUC → 0 行，买家订单访问失效）；token_hash 哈希与 PK 不变。
- FORCE 影响：owner 与 superuser 之外的所有角色受策略；migadmin 迁移期写入 synthetic 需 SET LOCAL GUC 或走 definer owner。
- 回滚：迁移文件配 `.down.sql`；隔离库 Up/Down/ReUp 验证；生产回滚窗口需授权。
- 隔离 PG16 测试计划（**本轮未执行修复后测试，仅列计划**）：
  - Up/Down/ReUp 三表 57→58 迁移链（隔离库）。
  - NEG-01/01b：Tenant A 上下文读/写 Tenant B order_access → 0 行/0 affected；definer 解析函数仍可按 token_hash 解析自身订单。
  - NEG-02：ops_dispute 三分支（merchant tenant / platform NULL / no-GUC fail-closed）；跨租户 0 行。
  - NEG-03：evidence 经父争议隔离；platform/system 证据平台可见、商户不可见。
  - 幂等/回滚：appendEvidence 同事务 UPDATE 失败回滚无残留；gcos_app UPDATE/DELETE 越权被拒。
  - 买家端到端：未认证持 token 查询自身订单成功、他人 token 失败。

---

## 6. 授权请求与纪律

- **BLOCKED_AUTH**：三表的 RLS 修复、新 Migration 编号/注册/Phase B、权限 REVOKE、definer 函数新增、应用解析入口改造均需创始人/team-lead 显式授权；本轮只交付设计与已执行的现状探针。
- 未执行任何 Migration；未修改三表结构/权限；未连生产；未关/绕 RLS；未改 SessionGuard/PlatformGuard。
- 原始探针证据在 `evidence/db/`，以 gcos_app 非 superuser 运行；NEG 结果真实、未伪造 PASS。
