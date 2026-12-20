# 02 平台连接池调用链审计

## 审计范围

本轮从 HTTP Controller 开始逐层追踪，不再只检查仓储类：

- `MerchantOpsController`
- `BuyerOpsController`
- `PlatformOpsController`
- `TicketService`
- `PostgresOpsReadStore`
- `DATABASE_POOL` / `PLATFORM_DATABASE_POOL`
- `Tenant Assertion` / `Buyer Assertion`
- 0076/0077/0078 RLS 策略

## 修复前缺陷

原链路为：

```text
MerchantOpsController
  -> TicketService
  -> PostgresOpsReadStore
  -> PLATFORM_DATABASE_POOL
```

该链路存在两个问题：

1. 普通商户读取实际以 `gcos_platform_app` 连接数据库。
2. `ops_ticket` 系列表没有启用/强制 RLS，隔离只能依赖 SQL `WHERE`。

## 修复后链路

```text
MerchantOpsController
  -> SessionGuard
  -> TicketService
  -> PostgresOpsReadStore
  -> DATABASE_POOL(gcos_app)
  -> applyOpsTenantReadContext
  -> 0078 RLS
```

```text
BuyerOpsController
  -> BuyerSessionGuard / BuyerCsrfGuard
  -> TicketService
  -> PostgresOpsReadStore
  -> DATABASE_POOL(gcos_app)
  -> applyBuyerAssertionContext
  -> 0077/0078 RLS
```

```text
PlatformOpsController
  -> PlatformGuard
  -> RequirePlatform / RequireHighRiskStepUp
  -> TicketService / PlatformAdminService
  -> PostgresOpsReadStore
  -> PLATFORM_DATABASE_POOL(gcos_platform_app)
  -> applyOpsPlatformReadContext
  -> 0078 RLS
```

## ReportingService

`ReportingService` 使用 `OPS_READ_STORE` 的治理快照能力。快照路径显式使用 `withReadCtx({ platform: true })`，因此仍属平台治理读取。商户/买家 scoped filter 不会进入该分支。

## 关键防误用设计

- `poolFor()` 的唯一平台池入口是 `ctx.platform === true`。
- `ctxFromFilter()` 只从服务端构造的 filter 派生上下文。
- 客户端伪造 `tenantId`、`ownerId`、`buyerRef` 不能改变 Guard 已经解析出的主体。
- `findTicket()` / `findTicketView()` / `hydrateTicketViews()` 都复用同一 `ctx`，避免详情/回复查询绕过池选择。

## 证据

见 `evidence/02_p1_02_http_authorization_13_cases.log`：HA-06 证明平台治理读取走平台池；HA-07/HA-09 证明商户/买家合法读取走普通池且平台池连接数为 0。
