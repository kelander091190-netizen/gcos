# 19A — MVP-05 S2 Cart PostgreSQL 集成测试方案（WRITTEN / NOT EXECUTED）

- 任务：`GCOS-MVP05-S2-CART-POSTGRESQL-REPOSITORY-IMPLEMENTATION-001`
- 性质：数据库集成测试**代码与执行方案**
- 状态：**未连接任何数据库、未执行任何 SQL、未执行本套件**
- 测试代码：`apps/api/src/cart/cart.postgres.integration.test.ts`（整组 `describe.skip`）
- 设计依据：15A §3/§4/§7、15B §6、16A（Q-A / Q-03）

## 0. 为什么未执行

本任务明确禁止数据库连接、SQL 执行与 Migration 0014。当前工作区不存在 `public.cart` / `public.cart_item` 运行态表，因此该套件**不能**在本轮运行。文件中存在测试代码**不等于**数据库集成测试通过。

## 1. 未来执行前置条件（全部需独立授权）

1. 创始人授权 `0014_cart.sql` / `0014_cart.down.sql`，并在**一次性测试库**执行（不得在生产库执行）。
2. 确认 15A §3 的 `cart` / `cart_item` 表、唯一索引、复合 FK、`ENABLE + FORCE` RLS、策略、`gcos_app` 最小 DML 权限均已生效。
3. 确认 15A §7 建议的 `cancelled → active` guard trigger 与 `updated_at` 服务端 trigger 的授权状态；未授权时 T8/T9 应标记为 NOT APPLICABLE，而非 FAIL。
4. 准备 fixture：两个租户、两个 store、有效 product/quote 快照、buyer email 规范化值。
5. 显式决定何时把 `CartModule` 从 `InMemoryCartRepository` 切到 `PostgresCartRepository`；本轮**不切换**。

## 2. 用例对照（15B §6.2 → 测试代码）

| # | 用例 | 代码位置 | 期望 | 本轮状态 |
|---|---|---|---|---|
| T1 | 创建 cart+items、跨租户读不到 | `describe.skip` 第 1 项 | `findById(otherTenant, id) === null` | NOT RUN |
| T2 | 同 tenant/store/buyer 单一 active cart | 第 2 项 | 两次查询返回同一 cart | NOT RUN |
| T3 | 同 expectedVersion 并发 CAS | 第 3 项 | 旧版本 `compareAndSave` 返回 null | NOT RUN |
| T4 | 跨商户商品写入 | 第 4 项 | 复合 FK 拒绝写入 | NOT RUN |
| T5 | 金额越界 | 第 5 项 | DB CHECK 拒绝 | NOT RUN |
| T6 | consumed/expired/cancelled Quote | 第 6 项 | 应用层拒绝；Cart 不校验凭证 | NOT RUN |
| T7 | Q-A 撤销凭证边界 | 第 7 项 | Cart 创建不拦截；最终消费由 `gcos_quote_order_finalize` 拦截 | NOT RUN |
| T8 | `cancelled → active` | 第 8 项 | guard trigger 拒绝（需授权） | NOT RUN |
| T9 | `updated_at` 服务端写入 | 第 9 项 | 客户端时间被覆盖 | NOT RUN |
| T10 | checkout-input 只读 | 第 10 项 | 不产生 order/payment 行 | NOT RUN |
| T11 | RLS FORCE | 第 11 项 | 跨租户 UPDATE 0 行 | NOT RUN |
| T12 | BIGINT > 2^53 | 第 12 项 | DB CHECK 拒绝；port 边界 RangeError 由单元测试覆盖 | NOT RUN |

## 3. 与已执行测试的边界

- 已执行并通过：`cart.postgres.test.ts` 15 项 Fake Pool 源码级测试（SQL 构造、参数绑定、行映射、CAS、事务回滚、BIGINT Fail-Closed、租户/store 锚定）。
- 未执行：本文件全部 12 项数据库集成测试。
- Fake Pool 测试验证的是 Repository 源码行为，**不证明** PostgreSQL 表、约束、RLS、触发器或权限配置正确。

## 4. 未来运行方式（本轮禁止执行）

1. 在授权的测试库中完成 0014 与 fixture 准备。
2. 审核并按需解除 `describe.skip`；不要使用生产连接串。
3. 使用独立测试数据库环境变量，禁止写入生产数据。
4. 执行 `cd apps/api && pnpm exec vitest run src/cart/cart.postgres.integration.test.ts`，记录退出码、用例数与失败详情。
5. 之后再单独授权 `CartModule` 适配器切换与运行时验证。

## 5. 当前结论

数据库集成验证：**未完成（NOT RUN / UNAUTHORIZED）**。当前 Cart 持久化真实状态仍是 InMemory 适配器，PostgreSQL Repository 仅为源码实现与源码级验证通过。
