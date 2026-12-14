# FINAL SOURCE GATE — 安全问题核实结果

任务：`GCOS-MVP05-FINANCIAL-LEDGER-SOURCE-IMPLEMENTATION-001 / FINAL SOURCE GATE`  
范围：源码与 Migration 源文件；未连接数据库、未执行 SQL、未执行 Migration、未修改真实 DB 角色/权限/RLS。

## 1. Tenant Context 安全性

### 1.1 实际来源

- `SessionGuard` 从请求 Cookie 中的 session token 计算 token hash，并以该 hash 查询 `app_session`，再以服务端返回的 `tenant_id/user_id` 重新核验 membership。**未**读取请求 header/query/body 中的 tenant_id。该文件是冻结基线，本轮未修改。
- `AuthService.login()` 从服务端 membership 解析 tenant；`AuthService.me()` 接收已由 guard 写入 `req.auth` 的 principal，并通过新增的 `withAuthenticatedTenant()` 进入数据库事务。
- PAY-EI 内部事件入口由 `x-gcos-internal-token` 保护；事件的 tenant_id 进一步通过 `checkout_attempt + customer_order + quote` 的租户内绑定校验。若 tenant 与 payment intent/order reference 不匹配，可信 evidence 查询返回空，链路 REJECTED，不发生履约。

### 1.2 `withTenant()` 行为

修改位置：`apps/api/src/db/database.module.ts`

- `withTenant()` 在连接数据库前校验 tenant/user 必须为 26 位 ULID；非法值直接抛错，不发出任何 SQL。
- GUC 只能通过：
  ```sql
  SELECT set_config($1, $2, true)
  ```
  写入。`true` 表示 `SET LOCAL`，事务 COMMIT/ROLLBACK 后自动失效；源码测试用 Fake Pool 模拟事务本地 GUC，验证池复用后上下文不泄漏。
- 新增 `withAuthenticatedTenant()`：要求显式传入服务端解析的 principal；缺 principal、非法 tenant/user 时 fail-closed。用于 `AuthService.me()`。

### 1.3 剩余边界（如实标记）

`app.tenant_id` 是 PostgreSQL custom GUC。任何持有 `gcos_app` 数据库连接并可直接执行 SQL 的主体都可以 `set_config()` 写入任意字符串。因此 GUC 本身不是密码学凭证；DB 层单独无法证明应用层身份。当前闭环依赖：

1. 应用层服务端身份解析；
2. ULID 形状门禁；
3. `SET LOCAL` 事务边界；
4. 0024 DEFINER 函数的 `gcos_financial_assert_tenant()` 断言 `gcos_tenant_id()` 与输入 tenant 一致；
5. Financial Ledger 写入只读可信 checkout/order/quote 绑定，不信任事件自带金额。

该边界不能冒充 PG16 运行态证明。专用 PG16 E2E 阶段仍需以独立角色执行正向/负向越权验证。

## 2. Platform Reader 门禁

### 2.1 核实结果

- `gcos_app` / `gcos_test_app` 在 0024 源文件中**没有**被授予 `gcos_financial_platform_reader` 成员资格。
- `public.gcos_financial_platform_visible()` 要求同时满足：
  - `app.financial_platform = '1'`；
  - `session_user` 通过 `pg_auth_members` 直接属于 `gcos_financial_platform_reader`。
- 因此普通租户即使自行设置 `app.financial_platform='1'`，只要 `session_user` 不是 reader 成员，仍返回 FALSE；`ownerScope='PLATFORM'` 路径抛 `FINANCIAL_PLATFORM_CONTEXT_REQUIRED`。
- 源码中没有暴露平台级读取/写入入口；平台级能力只存在于 0024 受控 DEFINER 函数中。

### 2.2 本轮修复

修改位置：`infrastructure/db/0024_financial_ledger.sql`

- 新增独立服务端角色源定义：
  ```sql
  CREATE ROLE gcos_financial_platform_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
    NOREPLICATION NOBYPASSRLS NOINHERIT;
  GRANT USAGE ON SCHEMA public TO gcos_financial_platform_app;
  GRANT gcos_financial_platform_reader TO gcos_financial_platform_app;
  ```
- 加入 fail-closed 前置条件：若 `gcos_app` 或 `gcos_test_app` 已是 reader 成员，0024 源文件执行时拒绝继续。
- 所有 DEFINER 函数 `REVOKE ALL ... FROM PUBLIC, gcos_app, gcos_test_app, gcos_financial_platform_app` 后，最小授权给 `gcos_app` 与 `gcos_financial_platform_app`；平台判定所需的 helper 同时保留 bounded EXECUTE。
- 未使用 `BYPASSRLS`；未修改 0001–0023 或 V2 控制文件。

### 2.3 测试

- 正向：SQL 静态测试确认 dedicated platform app、reader grant 与 `session_user` 成员检查存在。
- 负向：SQL 静态测试确认 no `GRANT ... TO gcos_app/gcos_test_app`、GUC 单独不足、`FINANCIAL_PLATFORM_CONTEXT_REQUIRED` 存在。
- 运行态角色/成员关系仍列在 PG16 E2E 清单中，本轮未声称运行态证明。

## 3. ALREADY_PAID 一致性

修改位置：`apps/api/src/financial-ledger/adapters/order-settlement-ledger.adapter.ts`

### 3.1 修复前缺口

`casOrderToPaid()` 返回 `ALREADY_PAID` 时直接返回 `ALREADY_FULFILLED`，未验证 entitlement 与 fulfillment bridge。

### 3.2 修复后行为

- 新增 `checkAlreadyPaidConsistency()`，在同一事务、同一 PoolClient 上检查：
  - order 状态确为 `paid`；
  - `delivery_entitlement` 存在且 `status='active'`；
  - `order_fulfillment_bridge` 存在且 `status='fulfilled'`。
- 全部一致才返回 `ALREADY_FULFILLED`。
- 任一缺失/不一致：写入 `financial_audit_log`，`action=PAYMENT_SETTLEMENT_ALREADY_PAID_INCONSISTENT`，reason 为：
  - `ORDER_STATE_MISMATCH`
  - `ENTITLEMENT_MISSING`
  - `BRIDGE_MISSING`
  - `BRIDGE_STATE_MISMATCH`
  并返回 `REJECTED`（Fail-Closed），不重复履约。
- 首次结算路径中 `advanceBridge()` 现在要求 UPDATE rowCount 为 1，bridge 缺失则抛错并随同事务回滚。

### 3.3 测试

新增/更新 `apps/api/src/financial-ledger/tests/order-settlement-transaction.test.ts`：

- 一致状态：返回 `ALREADY_FULFILLED`，不重复写 financial event，不写 inconsistency audit。
- 四种缺失/不一致状态：返回 `REJECTED`，写 inconsistency audit，不写 financial event。
- 首次结算 bridge 缺失：ORDER CAS 回滚，不写 financial event。

## 4. 本轮源码改动文件

- `apps/api/src/db/database.module.ts`
- `apps/api/src/auth/auth.service.ts`
- `apps/api/src/financial-ledger/adapters/order-settlement-ledger.adapter.ts`
- `apps/api/src/financial-ledger/tests/migration-0024.static.test.ts`
- `apps/api/src/financial-ledger/tests/order-settlement-transaction.test.ts`
- `apps/api/src/db/database.tenant-context.test.ts`（新增）
- `infrastructure/db/0024_financial_ledger.sql`
- `apps/api/tsconfig.final-gate.json`（新增，隔离构建）
- `apps/api/tsconfig.final-gate-2.json`（新增，最终隔离构建）
- `apps/api/src/merchant/merchant.service.test.ts`（测试 ID 修正为合法 ULID）
- `apps/api/src/payment-intake/integration/order-settlement.adapter.test.ts`（测试 ID 修正为合法 ULID）

`apps/api/src/auth/session.guard.ts` 曾在过程中临时修改，发现其属于冻结基线后立即恢复；最终 SHA 与 S1 baseline 一致：`ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de`。
