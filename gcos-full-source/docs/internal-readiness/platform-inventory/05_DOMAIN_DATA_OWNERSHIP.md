# 05_DOMAIN_DATA_OWNERSHIP.md

- 任务：GCOS-PLATFORM-INTEGRATION-AND-CAPABILITY-CLOSURE-001
- 基线 HEAD：1d5b58cda493
- 依据：D_DATABASE.md（b21406bf…）/ B_API.md（71e53fe2…）/ E_W3.md（a6ec205e…）/ G_SOCIAL.md（1980855c…）

---

## 1. 原则

每个领域指定唯一权威数据所有者；其他模块只能通过正式接口或事件读取，不得直接修改别的领域内部数据。禁止在多个模块维护相互冲突的同一业务状态。

---

## 2. 领域数据所有权表

| 领域 | 唯一所有者 | 权威表/Repository | 默认运行 | 其他模块访问方式 |
|---|---|---|---|---|
| User/Session | Identity | gcos_session + SessionGuard | PG（已启用） | SessionGuard 注入 req.auth，禁止前端传 tenantId |
| Tenant/MerchantEntity | Identity | tenant + merchant_entity_binding | PG | withTenant 双 GUC |
| Role/Permission | Access Control | membership.role + MerchantRoleGuard/PlatformGuard | PG | Guard 声明式 |
| 商品 | Commerce | product + ProductRepository | PG | 公开站经 public-order 只读 |
| 店铺 | Commerce | store + StoreRepository | PG | public/stores/:slug |
| 订单 | Commerce | order + OrderRepository | PG | buyer/public controller |
| 支付状态 | Commerce | 冻结 payment-state-machine.ts | — | `fact.to` 唯一履约出口 |
| 退款/争议 | Commerce | refund_* + RefundRepository | PG（MOCK_ONLY 标记真实 Provider 未接） | refund-buyer controller |
| 履约 | Commerce | fulfillment_* + FulfillmentRepository | 默认 memory（mode 可切） | fact.to 出口 |
| 身份 KYB | Identity | merchant_review（摘要，非真实身份文件） | 可切 | platform identity controller |
| 网站/页面/区块 | Website Kernel | SiteRenderer + block-registry + Release | 单引擎 | render.tsx:1662 |
| 订阅/用量 | Billing/Usage | 0044 subscription/usage + unified Repository | 默认 memory（单 fail-closed 开关） | merchant/subscription、merchant/usage |
| 费用快照 | Billing | postgres-fee-snapshot.adapter | 默认 memory（本轮加 mode） | fee 服务 |
| 文件资产 | 统一文件服务 | file_object + MinIO + ClamAV | 内部接口完备，真服务未接 | presign/confirm |
| 通知 | 统一通知服务 | ops.notification + outbox | NOOP sink | enqueue（NOT-003 偏好未接入） |
| 审计 | Ops | 0037 + ops.audit | PG | 各服务写 |
| Traffic | Traffic（待建） | 无 | NOT_IMPLEMENTED | 复用 file 基础设施 |
| Social | Social（SOC-1 未授权） | 无 | 纯文档 | 必须复用 Core 身份/租户/RBAC |

---

## 3. 持久化模式统一（关键）

| 模式源 | env | 默认 | 控制领域 |
|---|---|---|---|
| unified-persistence-mode.ts | SUBSCRIPTION_PERSISTENCE_MODE | memory | SUB/USAGE/INCIDENT 三仓储 |
| fulfillment persistence mode | FULFILLMENT_PERSISTENCE_MODE | memory | 履约 |
| account-lifecycle mode | ACCOUNT_LIFECYCLE_PERSISTENCE_MODE | memory | 账户生命周期 |
| ops persistence / outbox mode | OPS_PERSISTENCE_MODE / OPS_OUTBOX_MODE | memory | Ops/Outbox |
| provider-binding mode | PROVIDER_ACCOUNT_PERSISTENCE_MODE（硬编码 env） | memory | Provider 绑定 |
| fee-snapshot mode（本轮新增） | FEE_SNAPSHOT_PERSISTENCE_MODE | memory | 费用快照 |

**统一规则**：所有 mode 默认 memory；非法值 fail-closed 抛错；禁止双写、禁止静默 fallback；切 postgres 需创始人在隔离 PG16 环境授权，不切生产。

---

## 4. 数据库 RLS 与 GUC 现状

| 项 | 现状 |
|---|---|
| FORCE RLS | 35 个主线迁移含 ENABLE/FORCE RLS |
| 无 RLS 例外表 | app_session/app_user/buyer_identity_link(0017:12)、product_category_policy(0030:220)、ops_outbox_entry(0031:21 平台 intents 例外) |
| 双 GUC 命名 | 租户侧统一 `app.tenant_id` + `app.user_id`；平台侧三套并存（0032/0038/0041/0042 旧单值 `app.platform_context`；0024 `app.financial_platform`；0028/0048/0050/0052/0055 新式 `app.platform_ops_scope`+`platform_actor_id`）— 技术债 |
| 0055 | 已收敛 AccountLifecycle 双 GUC，但未注册权威账本 |
| gcos_app | 50+ 迁移 GRANT、26+ SECURITY DEFINER、15 个 ON CONFLICT 幂等迁移 |

---

## 5. 账本状态（禁止操作）

| 迁移 | 状态 |
|---|---|
| 0052/0053/0054/0055 | FILE_CREATION_ONLY；隔离 PG16 UP ok；权威账本 V2 未注册、生产未执行 |
| 0054 | 实测无 UNIQUE/ON CONFLICT（append-only，:27-30） |
| 0043/0044/0046 | 未授权执行 |

**本轮遵守**：不执行任何 Migration Up/Down，不注册账本，不改汇总哈希 `e288d18a…`。

---

## 6. Traffic / Social 数据所有权边界

- **Traffic**：无表、无 Repository、无 Controller（758 文件 traffic=0）。MVP 复用 file_object 做"外部成品导入→资产入库"。多平台发布回执/UTM 归因需新建领域，但真平台授权属 BLOCKED_EXTERNAL。
- **Social**：91 文件全文档/契约，无业务数据表。必须复用 Core 的 User/Session/MerchantEntity/Tenant/RBAC/文件/订阅/审计/错误码，不建第二套。SOC-1 未授权。
- **职责划分**：Traffic=流量入口+分发+归因+广告预留；Social=社交业务管理+互动+运营排期；共享 file 基础设施与幂等模式，避免重复实现发布适配器。

---

## 7. 边界声明

- 本轮只实施 FeeSnapshot fail-closed mode（默认 memory），不改任何默认持久化策略。
- 未注册账本、未执行 Migration、未连生产 DB。
- 未把"代码已实现未启用"误标为"生产已启用"。
