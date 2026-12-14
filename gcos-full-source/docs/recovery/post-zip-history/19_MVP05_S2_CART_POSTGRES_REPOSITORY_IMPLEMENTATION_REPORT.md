# GCOS-MVP05-S2-CART-POSTGRESQL-REPOSITORY-IMPLEMENTATION-001 — EXECUTION REPORT

- 报告编号：19
- 任务：`GCOS-MVP05-S2-CART-POSTGRESQL-REPOSITORY-IMPLEMENTATION-001`
- 执行性质：授权范围内的源码实现与源码级验证
- 证据等级：E4（本轮真实执行的命令、日志、哈希和文件差异）
- 总体状态：**PARTIAL**

## 1. 结论摘要

本轮已完成 PostgreSQL Cart Repository 的**源码实现**、Fake Pool 单元测试、数据库集成测试代码与独立测试方案。所有获授权的代码层工作均已真实执行并通过：

- Repository 单元测试：15/15 PASS。
- Cart Vitest：21/21 PASS。
- Quote Vitest：57/57 PASS。
- API 全量 Vitest：165 passed / 155 skipped，退出码 0；其中本轮新增集成套件 12 项明确 skipped。
- API typecheck：退出码 0。
- API lint：退出码 0。
- shared 测试：53/53 PASS。
- contracts 测试：76/76 PASS。
- Cart 领域检查：22/22 PASS。
- 实施前 425 个文件中，0 个被修改、0 个被删除；仅新增 4 个授权文件。
- 43 项冻结文件 SHA-256 全部 SAME。

总体状态为 **PARTIAL**，不是 PASS：任务明确禁止 Migration 0014、数据库连接、SQL 执行、CartModule 切换及支付/Provider 变更，因此数据库真实运行态验证未执行；当前 Cart 持久化接入点仍是 InMemory 适配器。数据库集成测试代码已写入，但完整 `describe.skip`，不得表述为“数据库测试通过”。

## 2. 授权边界与遵守情况

本轮严格遵守任务边界：

| 边界 | 本轮状态 |
|---|---|
| 实现 PostgreSQL Cart Repository 源码 | 已完成 |
| 编写并运行源码级 Repository 测试 | 已完成 |
| 编写数据库集成测试代码与方案 | 已完成，未执行 |
| Migration 0014 / cart SQL | 未创建、未修改、未执行 |
| 连接 PostgreSQL | 未连接 |
| 执行任何 SQL | 未执行 |
| 切换 `CartModule` 到 PostgreSQL adapter | 未切换 |
| 修改 Payment / Provider / Checkout 主链路 | 未修改 |
| 修改既有冻结文件 | 未修改 |
| 修改 package.json / pnpm-lock.yaml / pnpm-workspace.yaml | 未修改 |

## 3. 实施前基线与变更集合

- 基线文件：`GCOS_BACKUP_SYSTEM/DBIMPL_PRE_SHA256.csv`
- 实施前文件数：425
- Git 状态：`GIT_DIR=False`、`PARENT_GIT=False`；如实确认工作区无 Git 元数据，未伪造 Git 历史。
- 实施后文件数：429
- 差异：新增 4，删除 0，修改 0。

新增文件如下：

| 文件 | SHA-256 | 大小(bytes) | 行数 |
|---|---|---:|---:|
| `apps/api/src/cart/cart.postgres.ts` | `0f411613ad1a6e1fcdaa6a5a524436ec2689998217ee55accd84704fd8cafae6` | 11,430 | 279 |
| `apps/api/src/cart/cart.postgres.test.ts` | `c69d25114fa12fc18d6b68d3dde862f59f4f7b22a972620783a6f7f4418b151b` | 12,784 | 350 |
| `apps/api/src/cart/cart.postgres.integration.test.ts` | `9670db513104ebca757cb11eed13edd7bf5bff963704c7c38f74a604a76770b2` | 7,101 | 177 |
| `docs/recovery/post-zip-history/19A_MVP05_S2_CART_POSTGRES_INTEGRATION_TEST_PLAN.md` | `19e2cbc545a0c3bfaf0f155ca5af5ceeb94b6513583fe8c789cdbe7ab1c0136f` | 3,898 | 54 |

实施后全量清单：`GCOS_BACKUP_SYSTEM/DBIMPL_AFTER_SHA256.csv`。  
完整差异：`GCOS_BACKUP_SYSTEM/DBIMPL_CHANGE_DIFF.txt`。

## 4. 源码实现说明

### 4.1 Repository 契约

新增 `PostgresCartRepository implements CartRepositoryPort`，提供：

- `findById(tenantId, cartId)`：按 tenant + cart id 读取 cart 头与 items。
- `findActiveByBuyer(tenantId, storeId, buyerRef)`：读取同 tenant/store/buyer 的 active cart。
- `save(cart)`：插入 cart 头与全部 cart items。
- `compareAndSave(cart, expectedVersion)`：带 `FOR UPDATE`、version 条件更新与 item upsert 的乐观并发写入。

### 4.2 租户与事务边界

- 所有读写复用 `DATABASE_POOL` 与 `withTenant(...)`。
- 事务内通过 `SET LOCAL app.tenant_id` 绑定租户。
- 所有 SQL 都带显式 `tenant_id` 条件；不依赖仅由 RLS 提供隔离。
- item 写入前通过 `itemParams()` 校验 `item.tenantId === cart.tenantId`、`item.storeId === cart.storeId`，违反则 RangeError，防止跨租户/跨商户锚定污染。

### 4.3 金额与类型安全

- `amountFromDb()` 接受 bigint / number / string，经 `toBigIntAmount()` 转为整数后校验非负且不超过 `Number.MAX_SAFE_INTEGER`；越界 Fail-Closed。
- `amountToDb()` 只接受安全非负整数，并输出十进制字符串供 BIGINT 参数绑定。
- quantity、version、status、时间戳均做显式范围/枚举/日期校验。
- 未使用浮点金额参与计算或持久化。

### 4.4 写入安全

- `save()` 在第一次写 cart 头之前先完成所有 item 参数准备；坏金额或锚定错误不会留下半写入的 cart header。
- `compareAndSave()` 在事务锁内按 version 条件更新；版本不匹配返回 `null`，由上层映射冲突。
- item 使用 `ON CONFLICT (cart_id, product_id, tenant_id) DO UPDATE`，并删除当前 cart 中已不存在的 product item。
- 所有 SQL 参数化，无字符串拼接金额、租户或商品数据。

### 4.5 接入状态

`cart.postgres.ts` 顶部明确标注 `SOURCE-ONLY ... NOT WIRED INTO CartModule`。当前 `CartModule` 仍绑定：

- `InMemoryCartCatalog`
- `InMemoryCartQuotes`
- `InMemoryCartRepository`

本轮未改变生产接入点。

## 5. 测试与验收结果

所有命令由本轮真实执行，日志位于 `GCOS_BACKUP_SYSTEM/`。

| # | 验收项 | 命令/日志 | 结果 |
|---|---|---|---|
| 1 | Repository 单元测试重跑 | `DBIMPL_02_REPO_UNIT.log` | 15/15 PASS，EXIT_CODE=0 |
| 2 | Cart Vitest | `DBIMPL_03_CART_VITEST.log` | 21/21 PASS，EXIT_CODE=0 |
| 3 | Quote Vitest | `DBIMPL_04_QUOTE_VITEST.log` | 57/57 PASS，EXIT_CODE=0 |
| 4 | API 全量 Vitest | `DBIMPL_05_API_ALL_TEST.log` | 14 files passed / 11 skipped；165 tests passed / 155 skipped，EXIT_CODE=0 |
| 5 | API typecheck | `DBIMPL_06_API_TYPECHECK.log` | 0 errors，EXIT_CODE=0 |
| 6 | API lint | `DBIMPL_07_API_LINT.log` | 0 errors，EXIT_CODE=0 |
| 7 | shared 测试 | `DBIMPL_08_SHARED_TEST.log` | 53/53 PASS，EXIT_CODE=0 |
| 8 | contracts 测试 | `DBIMPL_09_CONTRACTS_TEST.log` | 76/76 PASS，EXIT_CODE=0 |
| 9 | Cart 领域检查 | `DBIMPL_10_DOMAIN_CHECK.log` | 22/22 PASS，EXIT_CODE=0 |

API 全量日志明确显示：

- `src/cart/cart.postgres.integration.test.ts (12 tests | 12 skipped)`
- 因此本轮不存在数据库集成 PASS 证据。

## 6. 数据库集成测试代码状态

新增 `cart.postgres.integration.test.ts` 与 `19A_MVP05_S2_CART_POSTGRES_INTEGRATION_TEST_PLAN.md`。

- 测试代码共 12 项：T1–T12。
- 整组 `describe.skip('GCOS S2 Cart PostgreSQL integration (NOT AUTHORIZED / NOT EXECUTED)', ...)`。
- 覆盖：跨租户读取、单 active cart、CAS、复合 FK、BIGINT CHECK、Quote 状态、Q-A 凭证边界、状态守卫、`updated_at`、checkout-input 只读、RLS FORCE、BIGINT 越界。
- 本轮状态：**WRITTEN / NOT EXECUTED / UNAUTHORIZED**。
- 该文件只记录未来执行方案，不证明 PostgreSQL 表、约束、RLS、触发器或权限配置正确。

未来执行前置条件见 19A：需要独立授权 0014 Migration、一次性测试库、fixture、RLS/FORCE 与 trigger 状态确认，以及单独的 CartModule 适配器切换决策。

## 7. 冻结边界核验

冻结核验文件：`GCOS_BACKUP_SYSTEM/DBIMPL_FROZEN_SHA.txt`。  
核验集合：43 项，全部 `SAME`，`FROZEN_DIFF=0`。

关键冻结证据：

| 文件 | SHA-256 | 状态 |
|---|---|---|
| `infrastructure/db/0013_quote_access_write.patch.sql` | `08f2669ee6204d9140942a4bd21c37f898fe8dd089b4ff66d4a0b95c85b8c5e4` | SAME |
| `package.json` | `28e4b09bea2b7e5a84637e0c61c85fc9b4053f7df8e1076eb95d0f2b683651ad` | SAME |
| `pnpm-lock.yaml` | `e0e6ce97c3336be7abf58909c02f5e0a4356a6033d0390e29c6f73beb100b912` | SAME |
| `pnpm-workspace.yaml` | `4fd6f6d5b36b43eacc6d980520aaf3b7a5007f71343c88e649c4961c575740fd` | SAME |
| `packages/contracts/src/payment-state-machine.ts` | `10e832358481bfcc587cc62d8e695a04e817bdcf494f721bb15b8f8352a0f869` | SAME |
| `packages/shared/src/fee-calculator.ts` | `e559a51f1c034d7458cadc1f9f48ca3b1a5016ceecfba674cd10116d155bb784` | SAME |
| `apps/api/src/quote/quote.service.ts` | `4e18e3de5a7ec08e2496987e732236e627f1a6a362b2ee443ea226b5140ff5cc` | SAME |
| `apps/api/src/cart/cart.service.ts` | `2edca953824f981eb64c9bb669e754f307cff6d1dbcc14b040964fce634783f0` | SAME |
| `apps/api/src/cart/cart.module.ts` | `15058bf9df4348334c47bc4c22959cdb27d405196db7c9bfe2294f9cb9152d10` | SAME |
| `apps/api/src/common/api-error.ts` | `e6114ffaeab1ec732278b2057583d05f044562818f740bc188afb0bf6b5bf236` | SAME |
| `docs/07_OPENAPI_P0.yaml` | `21d9365f5ee85f285a77366261ac98309944dfa90ebcdacdb1a96a4201886a36` | SAME |

0013 及 0001–0012 的 SQL 文件全部未变化；未出现 0014 文件。

## 8. 当前产品/运行态状态

- Cart 生产接入点：仍是 InMemory adapters。
- PostgreSQL Repository：源码实现完成，源码级测试通过。
- 数据库 schema：本轮未创建、未执行 Migration。
- Checkout 最终消费门禁：未改动，仍由 `gcos_quote_order_finalize` 独占。
- Q-A 凭证边界：未改动；Cart 创建不是凭证校验层。
- 支付与 Provider：未改动。

## 9. 未完成事项（需后续独立授权）

1. 授权并实现 `0014_cart.sql` / `0014_cart.down.sql`。
2. 在一次性测试库执行 Migration 与 fixture 准备。
3. 解除 `describe.skip` 并真实执行 12 项数据库集成测试。
4. 验证 RLS `ENABLE + FORCE`、复合 FK、唯一索引、CHECK、trigger、`gcos_app` 最小权限。
5. 单独授权 `CartModule` 切换到 `PostgresCartRepository`。
6. 在切换后进行 Checkout / Quote finalize 端到端只读或受控验证。
7. 本轮不得提前执行上述任何步骤。

## 10. 停止点

本报告生成后，本任务停止。未进入 0014、未连接数据库、未执行 SQL、未切换 CartModule、未修改支付/Provider，也未修改任何既有冻结文件。等待创始人验收与后续独立授权。

## 11. 证据索引

- `GCOS_BACKUP_SYSTEM/DBIMPL_PRE_SHA256.csv`
- `GCOS_BACKUP_SYSTEM/DBIMPL_AFTER_SHA256.csv`
- `GCOS_BACKUP_SYSTEM/DBIMPL_CHANGE_DIFF.txt`
- `GCOS_BACKUP_SYSTEM/DBIMPL_FROZEN_SHA.txt`
- `GCOS_BACKUP_SYSTEM/DBIMPL_01_REPO_UNIT.log`
- `GCOS_BACKUP_SYSTEM/DBIMPL_02_REPO_UNIT.log`
- `GCOS_BACKUP_SYSTEM/DBIMPL_03_CART_VITEST.log`
- `GCOS_BACKUP_SYSTEM/DBIMPL_04_QUOTE_VITEST.log`
- `GCOS_BACKUP_SYSTEM/DBIMPL_05_API_ALL_TEST.log`
- `GCOS_BACKUP_SYSTEM/DBIMPL_06_API_TYPECHECK.log`
- `GCOS_BACKUP_SYSTEM/DBIMPL_07_API_LINT.log`
- `GCOS_BACKUP_SYSTEM/DBIMPL_08_SHARED_TEST.log`
- `GCOS_BACKUP_SYSTEM/DBIMPL_09_CONTRACTS_TEST.log`
- `GCOS_BACKUP_SYSTEM/DBIMPL_10_DOMAIN_CHECK.log`
- `GCOS_WORKSPACE_20261127/apps/api/src/cart/cart.postgres.ts`
- `GCOS_WORKSPACE_20261127/apps/api/src/cart/cart.postgres.test.ts`
- `GCOS_WORKSPACE_20261127/apps/api/src/cart/cart.postgres.integration.test.ts`
- `GCOS_WORKSPACE_20261127/docs/recovery/post-zip-history/19A_MVP05_S2_CART_POSTGRES_INTEGRATION_TEST_PLAN.md`
