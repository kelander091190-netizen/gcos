# Phase32 只读调查：数据层 / 前端映射 / Phase31 遗留

> 性质：**只读调查事实基线**。未修改任何源码、Migration、配置、账本；未执行任何 UP/DOWN；未连接任何生产/隔离数据库。所有引用均为本地工作区静态源码。查不到的事实明确标注 `NOT_FOUND`。
> 工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
> 日期：2026-12-13

---

## 第一块：数据库表与迁移账本

### 1.1 迁移文件清单（0006–0049）

`infrastructure/db/` 下 Up 迁移（均成对存在 `.down.sql`）：

| 编号 | 文件 | 与本任务相关性 |
|---|---|---|
| 0006 | `0006_orders_delivery.sql` | **订单/交付核心表** |
| 0007–0012 | platform_admin / owner / website | 弱相关 |
| 0013 | quote_fee + quote_access_write.patch | 报价 |
| 0014 / 0014a | cart / cart_guard_fix | 购物车 |
| 0016–0018 | buyer_session / buyer_identity / quote_line | 买家/报价 |
| 0019 | `0019_checkout_attempt.sql` | checkout 状态机 |
| 0020 | `0020_guest_order_trust_anchor.sql` | 匿名订单信任锚 |
| 0021 | `0021_order_fulfillment_bridge.sql` | 订单↔履约桥 |
| 0022 | bridge_quote_optional | 桥表 quote 可选 |
| 0023 | `0023_payment_event_intake.sql` | **支付事件持久化表族** |
| 0024 | `0024_financial_ledger.sql` | 财务账本表族 |
| 0025 | `0025_refund_lifecycle.sql` | **退款生命周期表族** |
| 0026–0027 | commercial_ops / `0027_mock_order_binding.sql` | 结算证据绑定 |
| 0028–0030 | identity / buyer_order_list / onboarding_security | 身份/订单列表 |
| 0031–0035 | ops_outbox / ops_lifecycle / legal_hold / mfa / ops_idempotency | Ops 持久化 |
| 0036–0041 | provider / rbac / reporting / w3 / ops_mutation / mfa_recovery | 平台能力 |
| 0042 | `0042_phase17_buyer_cart_access.sql` | **买家购物车访问锚** |
| 0043 | `0043_phase20_core_persistence_and_buyer_commerce.sql` | **服务履约 + 商户实体绑定** |
| 0044 | `0044_subscription_usage_and_incident.sql` | 订阅/用量/事故 |
| 0045 | `0045_platform_owner_revoke_session_privilege.sql` | owner 会话撤销 |
| 0046 | `0046_phase31_merchant_invitation.sql` | **商户邀请** |
| 0047 | `0047_phase31_merchant_rbac.sql` | **商户 RBAC** |
| 0048 | `0048_phase31_ops_task.sql` | **Ops 任务** |
| 0049 | `0049_phase31_merchant_operating_config.sql` | **商户运营配置** |

### 1.2 真实业务表名 / 字段 / 约束（重点）

**名称澄清（重要，勿用别名虚构表）**：不存在名为 `order` 或 `payment` 或 `entitlement` 的单一表。真实表为：
- 订单 = `customer_order`，订单项 = `order_item`，交付权益 = `delivery_entitlement`
- 支付 = 0023 的 `payment_state` / `payment_operation` / `payment_operation` 等表族（无 `payment` 单表）
- 退款 = `refund_request` 等 6 表族
- 履约 = `delivery_entitlement`(0006) + `order_fulfillment_bridge`(0021) + `service_order`/`service_profile`/`service_order_event`(0043)

**0006_orders_delivery.sql**（`infrastructure/db/0006_orders_delivery.sql`）
- `customer_order` (:85-109)：`id CHAR(26) PK`、`tenant_id`、`order_no TEXT UNIQUE CHECK '^GC-[0-9]{8}-[A-Z0-9]{8}$'`、`store_id`、`product_id`、**`status TEXT NOT NULL DEFAULT 'pending_payment' CHECK (status IN ('pending_payment','paid','cancelled','payment_failed'))`**（:92-93）、`buyer_email`、`amount_minor BIGINT CHECK 0..9007199254740991`、`pricing_currency CHAR(3)`、`product_name_snapshot`、`is_mock_payment BOOLEAN DEFAULT TRUE`、`paid_at`。FK：(store_id,tenant_id)→store、(product_id,tenant_id)→product。RLS `ENABLE`+`FORCE` (:110-111)，policy `customer_order_isolation`（`tenant_id = current_setting('app.tenant_id')`）(:112-119)。
- `order_item` (:129-148)：每单一项，`order_id UNIQUE`，FK→customer_order / file_object。RLS ENABLE+FORCE + `order_item_isolation`。
- `delivery_entitlement` (:166-183)：**`status CHECK ('active','revoked')`**，`order_id UNIQUE`（幂等），FK→customer_order/order_item/file_object。RLS ENABLE+FORCE + `entitlement_isolation`。
- `order_access` (:205-211)：买家凭证索引（仅 token_hash，非租户 RLS）；`public_store_index` (:37-43) 公开店铺索引。
- 三张业务表全部 `ENABLE + FORCE ROW LEVEL SECURITY`，`gcos_app` NOSUPERUSER NOBYPASSRLS（源自 0001 约定，见 :12-26 注释）。

**0023_payment_event_intake.sql**（`infrastructure/db/0023_payment_event_intake.sql`）：10 表全部 `ENABLE+FORCE RLS`（:305-373），policy 用 `public.gcos_tenant_id()`：
- `provider_event_inbox`（L1=(provider,external_event_id)，first_digest 不可变）
- `event_conflict_record`
- `payment_state`：`state CHECK ('requires_payment','processing','succeeded','failed','cancelled','unknown_review','needs_review')`（:113-118）
- `payment_operation`：`status CHECK ('IN_PROGRESS','CONFIRMED_COMMITTED','CONFIRMED_ROLLED_BACK','UNKNOWN')`；`side_effect_status CHECK ('NONE','FULFILLED','ALREADY_FULFILLED','REJECTED','DEFERRED')`
- `operation_control`、`operation_attempt`（`state CHECK PENDING/IN_PROGRESS/DONE/FAILED`）
- `payment_state_transition_audit`、`alert_outbox`、`worker_task`、`recovery_audit`
- 头部声明：此迁移**未登记**到冻结 48 行 registry，登记需单独执行授权（:11-13）。

**0025_refund_lifecycle.sql**（`infrastructure/db/0025_refund_lifecycle.sql`）：6 表全部 ENABLE+FORCE RLS（:363-405），tenant predicate 额外允许 `gcos_refund_platform_visible()`：
- `refund_request`（:206-264）：**`status CHECK ('REQUESTED','UNDER_REVIEW','APPROVED','REJECTED','PROCESSING','SUCCEEDED','FAILED','UNKNOWN','CANCELLED')`** 9 态；`provider_status`、`provider_fund_source`、`ledger_status` 各有 CHECK；FK→customer_order/order_item；`CHECK is_mock_refund = TRUE`。
- `refund_status_transition`、`refund_evidence_identity`、`entitlement_revoke_task`、`refund_audit_log`、`refund_allowed_transition`（状态白名单表，14 行 seed 与 R1 一致，:181-203）。
- 明确：不使用 V2 账本，采用独立隔离 extension registry（:10）。

**0021 / 0042 / 0043 / 0046-0049**：
- `order_fulfillment_bridge`(0021:16) ENABLE+FORCE RLS+policy(:57-60)。
- `buyer_cart_access`(0042:17) 无 RLS，仅 `cart_id→tenant_id/buyer_session_id` 锚 + 2 个 DEFINER 只读函数（:35,56）。
- `service_profile`/`service_order`/`service_order_event`/`merchant_entity_binding`(0043) 全部 ENABLE+FORCE RLS，`service_order.state CHECK ('NOT_STARTED','IN_PROGRESS','DELIVERED','COMPLETED','BLOCKED','EXCEPTION','CANCELLED')`；2 个 DEFINER 函数 `gcos_buyer_order_resolve_internal`/`gcos_buyer_fulfillment_view`。
- `merchant_invitation`+`_event`(0046)、`merchant_role`/`merchant_permission`/`merchant_role_permission`(0047)、`ops_task`+`_event`(0048)、`merchant_operating_config`(0049) 均 ENABLE+FORCE RLS + tenant isolation policy。
- 0029_buyer_order_list.sql 与 0024 内聚财务表族详见各自文件；本块不展开（查细项见 `infrastructure/db/0024_financial_ledger.sql:155-500`、`0029_buyer_order_list.sql`）。

> 注：`customer_order.status` CHECK 集合在 0006 之后**未见任何迁移 ALTER 扩展**（grep 全 db 目录唯一定义为 0006:93）。任何 Phase32 若需新增订单状态，需要新 Migration + 账本授权，不可原地改冻结文件。

### 1.3 权威账本登记状态

**权威控制源**：`infrastructure/db/postgres_migration_ledger_control_v2.sql`
- 明确定性为 SUCCESSOR / AUTHORITATIVE（:1-9）；legacy `postgres_migration_ledger_control.sql` 为 HISTORICAL NOT AUTHORITATIVE。
- registry seed 仅 **0001–0022**，即 **24 个 migration ID / 48 行（UP+DOWN）**（:653-738，`gcos_migration_registry_seed_v2()`）。step_order UP 1..24、DOWN 1..24 精确逆序。
- 因此：**当前权威账本编号到 0022**。

**baseline extension**：`postgres_migration_ledger_control_v2_baseline_extension.sql`
- 硬编码「24 个 ID」「48 registry 行」「JSON 数组必须 24 项」（:229,242,247-271）；只服务 0001–0022 基线恢复。

**0043/0044/0046-0049 是否登记：全部未登记（NO）**。
- `GCOS_LEDGER_COVERAGE_0027_0044.csv` 逐行 `registered_v2=NO`、`audit_state=PRESENT_UNREGISTERED`（CSV 尾部覆盖到 0044；0045-0049 生成晚于该报告，**权威 registry 中同样查无**）。
- `docs/internal-readiness/phase31/decision-review/01_MIGRATION_0044_LEDGER_REVIEW.md` 结论：权威 registry 不含 0043–0046；实测隔离库 `gcos_phase8_e2e_pg16_rt_001` registry 为 56 行/28 ID（最大 0026），即"部分库执行到 0026 但权威控制文件只到 0022"；0044 在 registry/current/applied/attempt/baseline 全为 0 行。
- 直接向现有 V2 追加 0027+ 会被解析器拒绝（48/24 硬约束），须先新增控制文件版本/扩展并同步改验证器与 baseline 断言。

### 1.4 账本验证机制现状（Phase31 硬编码 True 已修复）

- `scripts/verify-migration-ledger-v2.py`：历史 `FILE_SHA_48` 占位符已移除（:6-7）；rows/ID 数从结构派生而非硬编码 48（:57-76，"structure-derived, not hardcoded 48"）；**真实 per-file SHA-256 审计** `audit_registry_file_sha()`（:84-92）；并新增 `EXECUTOR_NO_FAKE_SHA` 检查 executor 不得硬编码 `True`（:121-127）。
- `scripts/migration_ledger_executor_v2.py`：`:97-111` 注释 "Real per-file audit — never a hardcoded True"，`file_sha_all_match` 取自真实 `audit_registry_file_sha()`，不再是常量。
- `scripts/migration_ledger_successor.py`：离线状态模型/registry reader，`Registry.from_successor_sql()` 解析 seed（48 行/24 ID），提供 `audit_registry_file_sha()`。
- `scripts/audit_migration_ledger_coverage_v1.py`：只读覆盖审计器，报告 `PRESENT_UNREGISTERED`（:146-186），从不把磁盘存在当作 APPLIED。
- 结论：**Phase31 已修复硬编码 True** 属实；但修复只保证「已登记 0001–0022 文件的哈希真实校验」，**不覆盖 0023+（含 0043/0044/0046-0049）**，这些文件仍游离于权威账本之外。

---

## 第二块：前端页面 → API 映射

反查来源：`apps/web/src/lib/api-endpoints.ts`（`API_PATHS` 白名单 + `API_OPERATIONS`）、`apps/web/src/lib/api-client.ts`（`apiGet/apiPost/apiPut`、`DEMO_MODE = env === 'true'`、`resolveApiBase()`）、`SimpleTablePageView.REAL_ENDPOINTS`（按 cfg.title 映射真实端点）。

**关键机制**：`DEMO_MODE` 默认关闭（生产走真实 API）；`SimpleTablePageView` 仅在 `cfg.title` 命中 `REAL_ENDPOINTS` 时走真实端点，否则回退静态 `cfg.rows` 并标注"尚无经核实的真实后端接口"（`SimpleTablePageView.tsx:65-95`）。

### 2.1 买家端 `(buyer)/`

| 页面 | 调用 API | 真实数据? | 假数据/静态/假按钮 | 四态/权限 |
|---|---|---|---|---|
| `/orders` | 无 | ✗ | **静态 `ORDERS[3]` 硬编码**（page.tsx:5-9,33），筛选 tab 为 `<span>` 假控件（:20-30），页脚"示例订单·未连接运行态接口"（:60-62） | 无 loading/empty/error；无权限态 |
| `/order/[orderNo]` | 无 | ✗ | **静态硬编码**商品/金额/文件/时间（:25,37,44,58-61,95-100）；下载按钮 `disabled`（:68）；仅 `if(!orderNo) notFound()`（:16）；页脚"示例订单"（:131-133） | 无四态；申请退款/争议为静态 `<Link>` |
| `/pay/[orderNo]` | 经 `PayPanel`：`POST /public/orders/:orderNo/pay` | 部分 | page.tsx 传入**静态** `amount="299.00"`/`productName`；PayPanel 用真实 API 但为 MOCK_ONLY，明确标注"模拟支付非真实"（PayPanel.tsx:13,60,86） | `state` idle/paying/error/mock_done；DEMO 提示 |
| `/pay/[orderNo]/dispute` | `POST /buyer/ops/disputes`（DisputeForm.tsx:31） | ✓（写） | 无静态 MAP；description≥10 才启用（:126） | sending/error 态；DEMO 提示 |
| `/refunds` | 无 | ✗ | **静态 2 条**（page.tsx 内联数组）+ 明确 BLOCKED 文案 `422 REFUND_AUTHORITATIVE_EVIDENCE_MISSING`；"申请人工复核"链到 support | 无四态；无假退款成功 |
| `/cart/[cartId]` | 无 | ✗ | **静态 `ITEMS[2]`**（page.tsx:3-6）传入 `CartItems`；qty 为本地 React state 交互，非服务端；契约注释声明 GET/PATCH/DELETE/POST 但**未接线** | 无四态 |
| `/cart/recover` | `GET /buyer/carts/recover`、`POST /buyer/carts/recover/:cartId/claim`（:33-34,51-52） | ✓ | 无静态数据 | 有 loading/error/结果态；DEMO 分支(:188) |
| `/checkout/[slug]/[productId]` | `getPublicProduct(slug,id)` → `GET /public/stores/:slug/products/:id`；CheckoutForm → `POST /buyer/carts/prepare` + `POST /buyer/checkout` | ✓ | **无静态商品 MAP（Phase30 删除现状确认）**；page.tsx:12-15 注释明确"不允许任何本地商品表或兜底数据"；取不到显示真实 code+request_id（:25-47）。CheckoutForm `:11` 的 `REGIONS` 是地区下拉常量（非商品）；金额仅展示服务端 prepare 返回值（:110-116） | error 态含 code/message/requestId（:289-296）；支付 MOCK 提示(:197-205) |

### 2.2 商户端 `dashboard/`

| 页面 | 调用 API | 真实数据? | 假数据/静态/假按钮 | 四态/权限 |
|---|---|---|---|---|
| `/dashboard/orders` | `useApiList /orders`（:30-32） | ✓（DEMO 时静态兜底） | `orders` 来自 `lib/mock-data` 仅 DEMO_MODE 使用（:12,48）；列表标注"示例数据/真实后端数据"（:178） | ResourceState + empty(:137-138) |
| `/dashboard/orders/[orderNo]` | `useApiDetail GET /orders/:orderNo`（:24-26） | ✓ | LABELS 仅为字段标签；履约卡 `BLOCKED_MIGRATION_0043`（:59） | ResourceState + empty + retry(:32) |
| `/dashboard/fulfillment` | `ApiTable path=/merchant/fulfillment/orders` | ✓ | `serviceStates` mock 仅示意；banner BLOCKED_0043 写操作不可用（:29） | ApiTable 四态 + CapabilityBanner |
| `/dashboard/fulfillment/[orderNo]` | 无 | ✗ | **静态 `serviceStates` 状态机示意**（导入 :6，`currentIdx=2` 写死 :26）；所有推进/验收/交付按钮 disabled（:18-20,42,152），BLOCKED_0043 | CapabilityBanner + EmptyHint；无假成功 |
| `/dashboard/refunds` | `ApiTable /merchant/refunds` | ✓ | 写操作 BLOCKED（Modal 说明）；无假退款成功 | ApiTable + Modal |
| `/dashboard/transactions` | `SimpleTablePageView` → `/merchant/transactions`（cfg.title="交易与财务" 命中） | ✓ | cfg.rows 静态不被使用（realMode=true） | SimpleTablePageView 四态 |

### 2.3 平台端 `platform/(console)/`

| 页面 | 调用 API | 真实数据? | 假数据/静态/假按钮 | 四态/权限 |
|---|---|---|---|---|
| `/platform/orders` | `SimpleTablePageView transactionsPage`（title"交易管理" → `/platform/orders`） | ✓ | 静态 stats/rows 不被使用 | 四态 + cap PAYMENT_MOCK |
| `/platform/orders/[orderNo]` | `useApiDetail platform_orders_orderNo_detail_get`（:13） | ✓ | 平台不代改单 | ResourceState + retry(:22) |
| `/platform/refunds` | `ApiTable /platform/refunds/`；写 `POST .../review|decision|resolve-unknown`（:40-42） | ✓ | 无"提交 Provider"模拟资金按钮（:44）；需 confirmPassword/evidenceSha256 | ApiTable + AsyncButton |
| `/platform/reconciliation` | `SimpleTablePageView financePage`（title **"财务与对账"**） | ✗ | **title 未命中 REAL_ENDPOINTS**（该表仅有"对账观察"→`/platform/reconciliation`、"财务账本"→`/platform/ledger`），故 `realMode=false` → 显示**静态 `financePage.rows`**（GMV/对账批次写死，`admin-pages.ts:123-140`）；页面标注"尚无经核实的真实后端列表接口" | SimpleTablePageView 四态（但数据为静态兜底） |
| `/platform/ops/tasks` | 报告23:60-61/73 标注 BLOCKED（后端无 tasks 路由），仅展示 `GET /platform/ops/outbox` | 部分 | 无静态假任务 | ApiTable(outbox) |

> 结论：商户端/平台端主链已真实接线（报告23 属实），但**买家端 orders / order/[orderNo] / refunds / cart/[cartId] 仍是纯静态假数据**；`/dashboard/fulfillment/[orderNo]` 为静态状态机示意；`/platform/reconciliation` 因 cfg.title 与 endpoint map 不匹配回退静态。这些是 Phase32 前端闭环的待办面。

---

## 第三块：Phase31 遗留

### 3.1 ops 六 Port 的 InMemory 现状（报告22 Fix#8）

`apps/api/src/ops/ops.module.ts:64-76` providers 绑定（源码实测确认）：
- `OPS_DISPUTE_REPOSITORY` → `InMemoryDisputeRepository`
- `OPS_TICKET_REPOSITORY` → `InMemoryTicketRepository`
- `OPS_NOTIFICATION_REPOSITORY` → `InMemoryNotificationRepository`
- `OPS_OUTBOX_REPOSITORY` → `InMemoryOutboxRepository`
- `OPS_ADMIN_REPOSITORY` → `InMemoryPlatformAdminRepository`
- `OPS_AUDIT_REPOSITORY` → `InMemoryOpsAuditRepository`

`apps/api/src/ops/adapters/in-memory-ops.repository.ts` 中六个类（:85,125,161,197,240,278）是**唯一** `implements *RepositoryPort` 的实现（全仓 grep 确认，无 Postgres 版本）。

已有但不等价的 PG partial path（报告22:118）：`PostgresOpsStore`（atomic partial，postgres-ops-store.ts:106+）、`OpsAtomicService`、`PostgresOutboxWriter`、`PostgresOpsReadStore`、`TrustAnchorOrderBinding`（实现 `DisputeOrderBindingPort`，基于信任锚的真实订单绑定）。`OPS_PERSISTENCE_MODE` 默认 `memory`（ops-persistence-mode.ts:15），`postgres` 需 fail-closed 全量 adapter 才可启用。

**结论：六 Port 无任何一个有 PG repository adapter；全部仍 InMemory。** 报告22 状态 `BLOCKED/PARTIAL` 属实，不可宣称已接 PG，禁止非原子双写冒充。

### 3.2 ADM-006 feature flag 的 BLOCKED 项（报告22 Fix#9）

已实现（领域/服务/HTTP/单测）：五维 scope types、可注入 `FeatureFlagRepositoryPort`(`feature-flag.port.ts`)、`InMemoryFeatureFlagRepository`（仅测试，:17）、`FeatureFlagService`（fail-closed、OWNER/SRE gate、maker-checker、乐观锁、evaluation）、`FeatureFlagController`、`OPS_FEATURE_FLAG_REPOSITORY` 故意不绑定（ops.module.ts:96-97）。

BLOCKED（报告22:158-164,267-272）：
1. 三张候选表 `platform_feature_flag`/`platform_feature_flag_scope`/`platform_feature_flag_event` **不存在**（infrastructure/db 无对应 migration）。
2. 生产 durable adapter 不存在 → 生产读写 fail-closed；测试内存仓储不自动绑定。
3. DB 无 `PLATFORM_SRE` 角色/权限位；服务层允许字符串但 `PlatformGuard` 无法产生；禁止用 `PLATFORM_SUPPORT` 代替。
4. 运行时消费点（checkout/provider/fee）未改读 evaluation；当前只有验证端点，非全量 kill switch。
5. `FEATURE_FLAG_CHANGE` 幂等 operation 未建（ops_idempotency_request CHECK 未扩展 / 未建专用表）。
6. 需新增 **0050+ migration** + RLS/DEFINER + 账本登记 + 隔离 PG16 up/down 验证（报告22:268）。

### 3.3 权威账本补登的授权边界（决策审查 01/05）

- `docs/internal-readiness/phase31/decision-review/01_MIGRATION_0044_LEDGER_REVIEW.md`：0044 结论 **`REGISTER_REQUIRED_AFTER_EXECUTION_VERIFICATION`**——文件/哈希/Up-Down 静态审查可，但"DB 已执行但 Ledger 缺失 + 跨库状态分叉"，不能简单补登一笔 UP 抹平；需 7 项登记前清单（目标库裁决、逐库结构核验、哈希以新控制文件固化、账本版本/验证器/baseline 断言同步、UP/DOWN 成对、UNKNOWN/ATTEMPTING 清零、独立审批）。
- `05_MIGRATION_0043_0044_0046_EXECUTION_REVIEW.md`：五态分层 L1–L4；0043=`BLOCKED`（未在任何隔离库真实执行、未登记、模式默认 memory、cutover 未授权）；0044=`NOT_READY`。生产执行 L4 **未授权/未执行/无证据**。
- **边界**：账本语义变更/控制文件版本升级/历史 DB 状态处理需创始人或变更委员会**独立书面授权**；本次调查及 Phase31 报告均**不构成授权**。
- 本地独有性提示：phase31 系列文档不在 `git ls-tree HEAD`（HEAD=`2c65f7bc...`），GitHub main 无这些文件，不得当作远端已交付证据。

---

## 附：Phase32 实施可直接引用的事实锚点

1. 订单状态机合法集合（DB CHECK）：`pending_payment | paid | cancelled | payment_failed`（`0006:93`）。扩状态需新 Migration+授权。
2. 退款 9 态集合：`REQUESTED/UNDER_REVIEW/APPROVED/REJECTED/PROCESSING/SUCCEEDED/FAILED/UNKNOWN/CANCELLED`（`0025:218-220`）；occupancy = APPROVED/PROCESSING/UNKNOWN/SUCCEEDED（`0025:441-451`）；manual-only 转移需 platform（`0025:742-744`）。
3. 履约写操作在多个页面因 `BLOCKED_MIGRATION_0043` 被禁用（0043 从未真实执行/登记）。
4. 权威账本到 0022；0043/0044/0046-0049 全部未登记；验证器硬编码已修复但仅覆盖已登记文件。
5. Ops 六 Port 全 InMemory；ADM-006 生产路径 fail-closed；账本补登需独立授权。
