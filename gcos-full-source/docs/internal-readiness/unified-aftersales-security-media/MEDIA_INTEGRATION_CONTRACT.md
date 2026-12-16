# MEDIA INTEGRATION CONTRACT

状态：**设计契约已定义；模块代码 NOT_IMPLEMENTED（本轮未落地可运行 Media 模块）**

## 1. 强制复用契约（不得新造平行体系）

| 契约 | 权威来源 | Media 必须做法 | 禁止 |
| --- | --- | --- | --- |
| 身份与会话 | `0001_auth_tenant.sql`、`0007_platform_admin.sql`、`SessionGuard` / `PlatformGuard`（冻结） | 商户端使用既有商户会话；平台端使用 `@RequirePlatform(bit)` | 新 cookie/新 token 通道；绕过 Guard |
| 租户上下文 | `withTenant(pool,{tenantId,userId},fn)`、`public.gcos_tenant_id()` | 所有租户表 FORCE RLS，策略 `tenant_id = gcos_tenant_id()`；平台表走双 GUC（`app.platform_ops_scope='1'`+`app.platform_actor_id`） | 客户端传入 tenant_id 作为授权依据；`app.platform_context` 单 GUC 后门 |
| 商户-租户绑定 | 既有 merchant/tenant binding 表（0007/0043 等）与 `merchant_id` 映射 | 任何 `merchant_id → tenant_id` 解析必须查绑定表并由服务端完成 | **假定 `merchant_id = tenant_id`** |
| RBAC | `gcos_platform_role_permissions`（0057 终态）与商户角色权限 | 新增 `platform:media:*` / 商户 `media:*` 权限位需追加 Migration 并在角色矩阵断言 | 在控制器硬编码角色字符串 |
| 存储 | `apps/api/src/files/*`、`file_object`/`file_scan`（0003/0005） | 内容资产只引用 file_object（已扫描可用）；不复制字节 | 自建上传通道/绕过扫描状态 |
| 队列 | `ops_outbox_entry`（0031）+ `PostgresOutboxWriter.enqueueInTransaction` | 分发/通知/指标回传先在业务事务写 outbox | 业务写与 outbox 分离事务 |
| 审计 | `ops_audit_entry`（0032）/`ops_task_event`（0048） | 同事务写审计（`target='media:<entity>:<id>'`），append-only | 先审计后提交或内存审计 |
| 订单权威 | `customer_order`/`order_item`/`delivery_entitlement`（0006）、`order.service.ts` | Attribution 只读权威订单与 `order_access` 解析结果 | 新建平行订单/支付/退款表 |
| 订阅用量 | `0052_fee_rules`、`0053_subscription_lifecycle` | Usage & Billing 引用既有订阅/用量表；仅新增 media 用量维度映射 | 新建计费/扣款引擎 |

## 2. 原生媒体范围边界（明确不做）

- 不做内容生产（AIGC 文案/图片/视频生成）、不做剪辑/转码编辑器、不做真实社交平台 OAuth 授权与真实发布（外部渠道仅 Adapter + 内部 Mock）。
- 不接触真实资金（Usage & Billing 仅出用量与账单草稿/事件，支付走既有 Commerce/Refund 体系）。
- 不假定 `merchant_id` 与 `tenant_id` 相等；所有跨域引用存 `tenant_id` 且服务端解析绑定。

## 3. 模块接入契约（未来实现时需全部满足）

1. `MediaModule` 注册进 `AppModule.imports`（当前未注册）；
2. Controller 路由前缀：商户 `/merchant/media/*`（商户会话 + CSRf）、平台 `/platform/media/*`（`PlatformGuard` + 权限位）、买家侧只读经既有公开/买家会话；
3. DTO：class-validator 白名单 + 严格分页（复用 `parseStrictQueryInt` 模式，默认 50，上限 200/offset 100000）；
4. Repository：全部 SQL 事务内带 RLS 上下文（复用 `applyOpsActorContext` 模式）；
5. OpenAPI：operationId 前缀 `media*` / `platformMedia*`；
6. 前端：商户后台菜单 `media.channels/assets/distribution/analytics/growth/leads/attribution/campaigns/usage`；api-endpoints 契约键与控制器 operationId 一一对应；
7. 测试：单测（服务/状态机/DTO/权限元数据）+ 隔离 PG16 迁移 Up/Down/ReUp + RLS 跨租户负例 + Mock 渠道全链路。

## 4. 本轮结论

契约与边界已固化供后续实现与验收；本轮未新增 Media 代码与 Migration，状态 **NOT_IMPLEMENTED**。
