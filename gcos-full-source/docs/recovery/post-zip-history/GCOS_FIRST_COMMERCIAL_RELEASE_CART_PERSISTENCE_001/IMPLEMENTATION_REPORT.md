# GCOS 首个商业版本 Cart 持久化实现报告

- 任务：`GCOS-FIRST-COMMERCIAL-RELEASE-CART-PERSISTENCE-001`
- 执行区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
- HEAD：`UNAVAILABLE`（工作区及上级均无 `.git`）；版本标识 `gcos-monorepo@0.1.0-m1a1`
- 结论：`SOURCE IMPLEMENTATION PASS / DB ACCEPTANCE BLOCKED`

## 1. 目标与边界

把生产 `CartModule` 从三个 InMemory provider 切换为 RLS 作用域内的 PostgreSQL provider；内存适配器仅保留给显式构造的单元测试/harness。未修改 Migration、Credgen、D-21～D-24、DL-01、FeeLines、Ledger、Refund、Checkout 业务实现；未连接生产或云端数据库；未接入真实支付 Provider。

## 2. 修改前现状

- `apps/api/src/cart/cart.module.ts` 绑定：
  - `CART_CATALOG -> InMemoryCartCatalog`
  - `CART_QUOTES -> InMemoryCartQuotes`
  - `CART_REPOSITORY -> InMemoryCartRepository`
- `apps/api/src/cart/cart.postgres.ts` 已实现 `PostgresCartRepository`，注释明确 `NOT WIRED INTO CartModule`；没有生产 `PostgresCartCatalog` / `PostgresCartQuotes`。
- 历史 CART-T1～T12 通过 harness 手动构造 DB 适配器并绕开生产 `CartModule`；这些历史 PASS 不能证明生产接线可用。
- 修改前基线 SHA 见 `BASELINE_SOURCE_SHA256.csv`（22 个关键文件）。

## 3. 实际修改

### 3.1 生产接线

`apps/api/src/cart/cart.module.ts`：

```ts
{ provide: CART_CATALOG, useClass: PostgresCartCatalog },
{ provide: CART_QUOTES, useClass: PostgresCartQuotes },
{ provide: CART_REPOSITORY, useClass: PostgresCartRepository },
```

`DATABASE_POOL` 继续由全局 `DatabaseModule` 提供，无需在本模块重复声明。CartController 的 `SessionGuard` 与 CartService 的 `AuthContext.tenantId` 单一租户来源未变。

### 3.2 PostgreSQL 读取适配器

`apps/api/src/cart/cart.postgres.ts` 新增：

- `PostgresCartCatalog implements CartCatalogPort`
  - `findProduct(tenantId, productId)` 查询 `public.product`；
  - 显式 `tenant_id = $2`，并通过 `withTenant()` 设置 `app.tenant_id`；
  - `amountFromDb()` 对 `BIGINT` 做 `Number.MAX_SAFE_INTEGER` 边界检查；
  - 返回行若 `tenant_id` 不等于请求租户则 `RangeError` Fail-Closed。
- `PostgresCartQuotes implements CartQuotePort`
  - `findQuote(tenantId, quoteId)` 查询 `public.quote`；
  - 同样使用事务租户上下文、显式租户谓词、金额安全转换和行级租户断言；
  - 映射价格、币种、产品名/描述快照、过期时间与 `request_hash`。
- `assertRowTenant()`、`mapProductRow()`、`mapQuoteRow()` 为共享 Fail-Closed 映射辅助函数。
- 文件级 import 时仍不执行任何 SQL；本文件不创建、修改或删除 schema。

### 3.3 Repository 稳健性

读取适配器里的空结果判定改为 `result.rows.length === 0`，避免驱动返回 `rowCount=null` 时误判；Repository 的 `save()` / `compareAndSave()` 语义未改：

- `save()` 写入前先校验所有 item 的租户/店铺锚点与金额；
- `compareAndSave()` 使用 `FOR UPDATE` + 版本条件，版本不匹配返回 `null`；
- 所有语句在 `withTenant()` 事务中执行，异常时 `ROLLBACK`。

### 3.4 静态与测试证据

- `apps/api/src/cart/cart.domain.check.mjs` 新增场景 `23_production_cart_module_uses_postgres_adapters`：读取 `cart.module.ts` 的 `providers` 段，断言三个 Postgres provider 均存在且不含 `InMemoryCart`。
- `apps/api/src/cart/cart.postgres.test.ts` 新增 4 个 Fake Pool 单测：产品/Quote 映射、租户参数绑定、空结果、返回行跨租户 Fail-Closed。
- 修改前后 SHA 与完整 diff：`SOURCE_CHANGE_SHA256.csv`、`SOURCE_CHANGE_DIFF.txt`。

## 4. 结果

```text
SOURCE IMPLEMENTATION: PASS
PRODUCTION PATH USES INMEMORY CART ADAPTER: NO
TYPESCRIPT TYPECHECK: PASS
DOMAIN/WIRING CHECK: 23/23 PASS
CART UNIT TESTS: 43/43 PASS
POSTGRES INTEGRATION: NOT RUN — C gate stopped
MIGRATION EXECUTION: NOT RUN — C gate stopped
COMMERCIAL RELEASE READINESS: BLOCKED
```

## 5. 未解决项

- 当前实时库缺少 `gcos_migration_applied` / `gcos_migration_sha_registry` / `gcos_migration_attempt`，无法用实时数据确认 0014/0014a 的 APPLIED 状态与文件 SHA。
- 历史报告称 0014/0014a 已成功执行；这一历史证据与实时控制表缺失并存，触发任务书停止条件。
- 未执行任何真实 PostgreSQL 集成测试，因此服务重启后数据保留、跨租户数据库拒绝、未授权访问拒绝、gcos_app 认证与真实并发 CAS 均为 NOT RUN / UNKNOWN。
