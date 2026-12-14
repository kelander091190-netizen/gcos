# 租户隔离与权限报告

- 任务：`GCOS-FIRST-COMMERCIAL-RELEASE-CART-PERSISTENCE-001`
- 结论：`SOURCE/DOMAIN PASS / DB PERMISSION TEST NOT RUN`

## 1. 生产路径的隔离来源

- `CartController` 全类使用 `@UseGuards(SessionGuard)`；每个处理函数把 `req.auth` 传给 `CartService`。
- `CartService` 只从 `AuthContext.tenantId` 取租户，不信任 DTO 中的 tenant/store/money/currency/order/payment 字段。
- 三个生产 provider 都通过 `withTenant(pool, { tenantId }, ...)`：
  - `SELECT set_config('app.tenant_id', $2, true)`；
  - 显式 SQL 谓词 `tenant_id = $2`；
  - 事务结束 `COMMIT` 或异常 `ROLLBACK`。
- `withTenant()` 的 `SET LOCAL` 是事务作用域，连接归还 pool 后不会残留租户上下文。
- `PostgresCartRepository.itemParams()` 额外断言 item 的 `tenantId` / `storeId` 等于 cart 锚点。
- `PostgresCartCatalog` / `PostgresCartQuotes` 的行映射在返回前断言 DB 行 `tenant_id` 等于请求租户；不一致抛 `RangeError`，事务回滚。

## 2. 离线证据

```text
DOMAIN/WIRING CHECK: 23/23 PASS
CART UNIT TESTS: 43/43 PASS
```

相关覆盖：

- 领域场景 `13_tenant_isolation`：跨租户 `findById()` 返回 null，跨租户创建上下文不共享产品/Quote；
- `PostgresCartRepository` Fake Pool：`findById` 使用显式 `tenant_id = $2`，`findActiveByBuyer` 使用 tenant/store/buyer/active 过滤；
- 新增 Catalog/Quote 测试：SQL 参数绑定请求租户；返回行属于其他租户时 `RangeError` 且 `ROLLBACK`；
- 新增静态断言：生产 `CartModule` 不含任何 `InMemoryCart` provider。

## 3. 未执行的数据库权限测试

```text
gcos_app AUTHENTICATION: NOT ATTEMPTED
CROSS-TENANT CART UPDATE/DELETE DB TEST: NOT RUN
BYPASSRLS DB ASSERTION: NOT RUN
RLS FORCE DB ASSERTION: NOT RUN
UNAUTHORIZED HTTP/REQUEST TEST: NOT RUN
```

原因：实时 Migration 控制表缺失，且历史证据表明 0014/0014a 已执行，触发任务书停止条件。历史 CART-T11 等 PASS 记录不能作为本轮结果。

## 4. UNKNOWN

- 当前 `gcos_app` 口令与认证状态；
- 当前实例上 RLS/FORCE RLS 与 13 张隔离表状态（本轮未重新执行 B 阶段查询）；
- 应用角色对 `cart` / `cart_item` / `product` / `quote` 的真实权限；
- 跨租户 HTTP 访问与 `SessionGuard` 端到端拒绝行为。

这些项均不得写成 PASS，需创始人裁决 Migration gate 后另行授权验证。
