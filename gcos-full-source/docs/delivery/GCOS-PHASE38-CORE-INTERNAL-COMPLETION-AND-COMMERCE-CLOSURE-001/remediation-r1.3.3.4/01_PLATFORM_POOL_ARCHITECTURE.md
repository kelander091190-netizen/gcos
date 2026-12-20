# 01 平台连接池隔离架构

## 目标边界

本轮将“连接角色”与“业务身份”拆开，明确三类主体：

| 主体 | 数据库角色/连接池 | 身份来源 | 可访问范围 |
|---|---|---|---|
| 普通商户 | `gcos_app` / `DATABASE_POOL` | `SessionGuard` 从服务端会话解析 tenant/user | 仅本租户；签名 Tenant Assertion + RLS |
| 买家 | `gcos_app` / `DATABASE_POOL` | `BuyerSessionGuard` 从服务端会话解析 buyerRef | 仅本人买家资源；Buyer Assertion + RLS |
| 平台治理 | `gcos_platform_app` / `PLATFORM_DATABASE_POOL` | `PlatformGuard` + 平台角色 + 高风险 MFA step-up | 平台治理读取；`gcos_trusted_platform_actor_id()` + RLS |

## 关键改动

`PostgresOpsReadStore` 原先固定注入 `PLATFORM_DATABASE_POOL`，导致商户/买家工单读取误用平台角色。本轮改为双池注入：

- `appPool`：`DATABASE_POOL`，普通商户/买家读取。
- `platformPool`：`PLATFORM_DATABASE_POOL`，仅平台治理读取。

池选择由 `poolFor(ctx)` 完成，而 `ctx` 从服务端构造的 filter 派生（`ctxFromFilter`），不接受客户端传入的 `tenantId`、`ownerId`、`buyerRef` 直接改变信任边界。

## SQL 层隔离

新增隔离迁移 `0078_phase38_r1_3_4_ops_ticket_trusted_rls.sql`，为 `ops_ticket`、`ops_ticket_reply`、`ops_notification` 启用并强制 RLS。此前这三张表未启用 RLS，若不新增迁移，则“迁回普通池”只能依赖 SQL `WHERE`，不符合任务书要求。

0078 的策略只接受：

- 平台角色：`gcos_trusted_platform_actor_id() IS NOT NULL`；
- 商户：`owner_scope='MERCHANT'`、tenant 一致、owner 与 tenant 一致，且 `gcos_trusted_tenant_id()` 有效；
- 买家：`owner_scope='BUYER'`、tenant 为空、owner 与 `gcos_trusted_buyer_id()` 一致。

`ops_ticket_reply` 不独立扩大范围，必须通过父 ticket 的可见性判断。

## 身份上下文

- 商户：`applyOpsTenantReadContext()` 写入 `app.tenant_id` 和签名 `app.tenant_assertion`，不写用户身份，不冒充 merchant user。
- 买家：`applyBuyerAssertionContext()` 写入签名 Buyer Assertion。
- 平台：`applyOpsPlatformReadContext()` 只供平台治理路径使用。

所有上下文写入均在事务内通过 `set_config(..., true)` 完成，事务结束即释放，避免连接池上下文泄漏。

## 结论

普通商户/买家读取已不再使用平台池。平台池只保留给真实平台治理路径，且仍需通过 Guard、RBAC、MFA 和 RLS 多重检查。
