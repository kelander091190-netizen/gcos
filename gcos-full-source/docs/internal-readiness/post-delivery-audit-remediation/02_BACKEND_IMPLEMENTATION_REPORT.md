# 02_BACKEND_IMPLEMENTATION_REPORT.md

- 任务：`GCOS-PHASE-E-INTEGRATION-REGRESSION-AND-DELIVERY-001`
- 基线 HEAD：`b3de84451e2d5c69f6b665894684191bfc887bcf`（`delivery/full-source-20261214`）
- 工作目录：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`
- 范围：`packages/shared`（货币合同）、`apps/api`（FeeSnapshot 租户事务、金额视图字段、测试）
- 约束遵守：未新增 Phase；未改 `session.guard.ts` / `platform.guard.ts` / `payment-state-machine.ts` / 任何 Migration；未放宽 `ValidationPipe` 与任何 DTO；未改生产配置默认值；未提交任何 `.env` 或密钥。

---

## 1. 改动文件清单（后端 + 共享包，共 15 个）

| # | 文件 | SHA-256 前 16 | 行数 | 角色 |
|---|---|---|---|---|
| 1 | `packages/shared/src/money.ts` | `af09cd61321775e1` | 435 | 唯一货币合同（ISO-4217 显式表 + 展示/解析/往返换算） |
| 2 | `packages/shared/src/money.test.ts` | `780da6e3b892be69` | 299 | 合同单测 26 例 |
| 3 | `apps/api/src/fees/postgres-fee-snapshot.adapter.ts` | `02ac7da718917c30` | 151 | 3 个方法全部改走 `withTenant`（PG 事务内 `set_config` 租户上下文） |
| 4 | `apps/api/src/fees/fee-snapshot.adapter.test.ts` | `d1c23e94efa7675e` | 280 | FakePool 事务序列断言（BEGIN→set_config→…→COMMIT/ROLLBACK→release；禁用 `pool.query`）9 例 |
| 5 | `apps/api/src/fees/fee-snapshot-persistence.test.ts` | `92f4286166a40ad6` | 416 | 真实 `gcos_app` + 真实 FORCE RLS 集成测试 12 例（双门控） |
| 6 | `apps/api/src/common/money-view.ts` | `d7a48b17b42d32c8` | 28 | `moneyViewFields(amountMinor, currency)` |
| 7 | `apps/api/src/common/money-view.test.ts` | `1dae2ce7b7e51cd9` | 60 | 视图字段派生单测 3 例 |
| 8 | `apps/api/src/order/order.dto.ts` | `e8acf71b2187c0f3` | 207 | `PublicProductView` 新增 3 个金额字段 |
| 9 | `apps/api/src/order/order.service.ts` | `66277a13e872e357` | 1061 | 抽出 `toPublicProductView`，列表/详情共用，附 `moneyViewFields` |
| 10 | `apps/api/src/website/public-website.dto.ts` | `50a69b682424d1af` | 54 | 公开网站 `products[]` 视图新增 3 字段 |
| 11 | `apps/api/src/website/public-website.service.ts` | `dae06e1babd0766f` | 347 | 同上映射 |
| 12 | `apps/api/src/product/product.dto.ts` | `b4393593136ab139` | 136 | `ProductView` 新增 3 字段 |
| 13 | `apps/api/src/product/product.service.ts` | `f7570321d46d00ab` | 301 | `toView` 附 `moneyViewFields` |
| 14 | `apps/api/src/product/product.service.test.ts` | `24057cd4e8ee4bfc` | 204 | 补货币字段断言（gated `RUN_DB_TESTS`） |
| 15 | `apps/api/src/website/public-website.service.test.ts` | `f0a7a68c105c0ae4` | 418 | 补货币字段断言（gated `RUN_DB_TESTS`） |

未改动但被复核的冻结/敏感文件（SHA 与基线一致）：`apps/api/src/auth/session.guard.ts`（`ae4ce7cd4bcafe66`）、`apps/api/src/platform/platform.guard.ts`（`1f2cf6c27ef6fe05`）、`packages/contracts/src/payment-state-machine.ts`（`b2eb4b063146dd3f`）；Migration 119 文件汇总哈希 `e288d18af1e249502d86df1dbb426d1ff1d5f0075905e1135fa224e20e754f16` 未变（命令：`sha256sum *.sql | sha256sum`，见 `12_SECURITY_AND_FREEZE_RECHECK.md`）。

## 2. 审计项 1：FeeSnapshot 未在租户事务上下文执行（P1）

### 2.1 根因

整改前 `PostgresFeeSnapshotAdapter` 的 `save / getBySnapshotKey / listByOrder` 直接 `this.pool.query(...)`，不经过 `withTenant()`，因此连接会话变量 `app.tenant_id` / `app.user_id` 未设置。在 0052 迁移的 FORCE RLS 策略 `fee_snapshot_scope_isolation` 下，这类查询要么因 `gcos_tenant_id()` 为 NULL 读不到任何行，要么依赖 owner 角色绕过 RLS（`gcos_app` 无 `BYPASSRLS`），不能证明租户隔离成立。

### 2.2 修复

`apps/api/src/fees/postgres-fee-snapshot.adapter.ts`：

```ts
import { DATABASE_POOL, withTenant } from '../db/database.module';
import { isUlid } from '@gcos/shared';

private requireTenantId(tenantId: string | null): string {
  // 非字符串或 !isUlid(tenantId) → throw new Error('FEE_SNAPSHOT_TENANT_CONTEXT_REQUIRED')
}
const tenantId = this.requireTenantId(input.tenantId);
await withTenant(this.pool, { tenantId }, async (client) =>
  client.query(/* 原 SQL 不变 */),
);
```

- 3 个读写入口（`save`、`getBySnapshotKey`、`listByOrder`）全部走 `withTenant`，文件内已无 `pool.query` 直连。
- 复用既有统一事务封装 `apps/api/src/db/database.module.ts` 的 `withTenant(pool, { tenantId, userId? }, fn)`：`BEGIN` → `set_config('app.tenant_id', $1, true)`（LOCAL、参数化，不做字符串拼接）→ `fn(client)` → `COMMIT`，异常 `ROLLBACK`，`finally release()`。未新造第二套事务封装，未改 `database.module.ts`。
- 业务语义：`owner_scope` 仍恒为 `'TENANT'`，不写也不接受 `PLATFORM` 行；`tenantId` 缺失/非法时 fail-closed 抛 `FEE_SNAPSHOT_TENANT_CONTEXT_REQUIRED`，不回落默认租户、不以 owner 连接绕过。
- 原 SQL、表名、列名、幂等键语义均未改。

### 2.3 测试

- 单测 `fee-snapshot.adapter.test.ts`：FakePool 仅提供 `connect()`，`pool.query` 被设置为抛错哨兵；断言每次都按 `BEGIN → set_config('app.tenant_id', …, true) → SQL → COMMIT` 顺序执行，异常路径 `ROLLBACK` 且 `release()` 必被调用；`tenantId` 缺失/非法时不 `connect()`。**9/9 PASS**。
- 集成测 `fee-snapshot-persistence.test.ts`：双门控 `FEE_SNAPSHOT_PERSISTENCE_MODE=postgres` 且 `FEE_SNAPSHOT_PG_RUNTIME=1`，否则 `describe.skip`（SKIP 不计 PASS）。12 个用例覆盖真实 `gcos_app` 连接身份、夹具租户、save+read、幂等、读隔离、跨租户取回 null、伪造 `tenant_id` 写 42501 回滚、UPDATE/DELETE 42501、无上下文 fail-closed、非法租户、异常回滚、`max:1` 池复用并发不串租户。**门控开启 12/12 PASS**，细节见 `05_FEE_SNAPSHOT_RLS_REPORT.md` 与 `10_PG16_RLS_TEST_REPORT.md`。

## 3. 后端权威金额字段（配合审计项 3：前端 `/100` 与币种精度）

- 新增 `apps/api/src/common/money-view.ts`：`moneyViewFields(amountMinor: number, currency: string)` 返回 `{ currency_exponent, display_amount, amount_status }`，内部只调 `@gcos/shared` 的 `presentMoney`；`display_amount` 成功时为格式化字符串，失败时为 `null`，`amount_status` 为 `'OK'` 或 `MoneyIssue`。绝不返回 0 或默认币种兜底。
- 三处视图（公开商品 `PublicProductView`、公开网站商品数组、商户 `ProductView`）统一追加上述 3 个字段，字段始终存在；原 `amount_minor` / `pricing_currency` 保留兼容，不改列名、不改写入侧 `assertMoney`。
- `order.service.ts` 将重复的映射逻辑抽为 `toPublicProductView`，`listPublicProducts` 与 `getPublicProduct` 共用，避免两处漂移。
- `money-view.test.ts` 3/3 PASS（USD `$299.00`/2、JPY `¥299`/0、KWD `KWD\u00a01.234`/3、非法金额 `null` + issue、键集合）。
- 范围说明：仅新增只读展示字段，不改变任何金额计算、结算、退款、费用规则；无数据库结构变更。

## 4. 共享货币合同（`packages/shared/src/money.ts`）

详见 `04_CURRENCY_CONTRACT_REPORT.md`。要点：

- `ISO_4217_EXPONENTS` 显式 164 条活跃 ISO-4217 表（0 位 17 / 2 位 138 / 3 位 7 / 4 位 2），不依赖 ICU 推断；不在表内一律 `CURRENCY_UNSUPPORTED`。
- 新增导出 `currencyExponent`、`presentMoney`、`minorToDecimalString`、`decimalStringToMinor` 及类型 `MoneyIssue`、`MoneyPresentation`；原导出 `Money`、`isSafeMinor`、`assertMoney`、`addMinor` 语义未变。
- `presentMoney` 用 BigInt + 字符串切片构造展示金额，无浮点除法；校验顺序固定；异常兜底也 fail-closed。
- `decimalStringToMinor` 纯字符串/BigInt 解析，拒绝负号、千分位、科学计数法、超精度（`TOO_MANY_DECIMALS`）、溢出（`OVERFLOW`）。
- 扩充 ISO 表的起因：backend-lead 实测发现初版白名单未含 TWD/THB/NZD，真实币种会被判 `CURRENCY_UNSUPPORTED`；按"不伪造、不放宽为猜测"的原则改为完整现行表并补断言（TWD→`NT$299.00`、THB→`THB\u00a0299.00`、NZD→`NZ$299.00`），反向断言 `ABC`/`XYZ` 仍 unsupported。未改写入侧校验。

## 5. 后端测试与构建结果（本轮，命令日志见 `evidence/`）

| 项目 | 命令 | 结果 | 证据 |
|---|---|---|---|
| shared 构建 | `pnpm --filter @gcos/shared build` | 见 `evidence/ev_shared_build.log`（EVIDENCE_EXIT=0） | `ev_shared_build.log` |
| shared 单测 | `pnpm --filter @gcos/shared test` | 5 files / 76 passed | `ev_shared_test.log` |
| api typecheck | `pnpm --filter @gcos/api typecheck` | 0 error | `ev_api_typecheck.log` |
| api lint | `pnpm --filter @gcos/api lint` | 0 error | `ev_api_lint.log` |
| api 全量测试（默认门控） | `pnpm --filter @gcos/api test` | 1258 passed / 213 skipped（19 个 skip 文件；PG/DB 门控未开） | `ev_api_test.log` |
| api 金额与费用定向 | money-view + fee-snapshot.adapter + shared 调用方 | 见日志 | `ev_api_money_and_fees_tests.log` |
| PG16 门控开启 RLS 12 例 | `FEE_SNAPSHOT_PERSISTENCE_MODE=postgres FEE_SNAPSHOT_PG_RUNTIME=1 … fee-snapshot-persistence.test.ts` | **12/12 PASS** | `ev_pg16_rls_gate_open.log` |
| api 生产构建 | `pnpm --filter @gcos/api build` | 见日志（`dist/main.js` 产出） | `ev_api_build.log` |

说明：默认门控下的 213 个 skipped 用例属既有的 DB/PG 运行时门控（需要显式注入数据库环境），不计入 PASS；其中与本轮直接相关的 PG 门控用例如实单列并单独开启门控运行（12/12）。`product.service.test.ts`、`public-website.service.test.ts` 的 DB 门控用例本轮未开启（新增的货币字段断言在代码层与类型检查层已通过，但不冒称运行时 PASS）。

## 6. 已知边界（如实保留，未用放宽/伪造掩盖）

1. `CreateProductDto.type` 仅 `digital | physical`，无 `service`；`UpdateProductDto` 无 `type` / `status`（上下架走独立端点）。属服务端既有能力边界，本轮未扩展枚举，前端已禁用并提示。
2. `apps/api` 写入侧 `assertMoney` 仍只校验 `^[A-Z]{3}$`，允许写入非 ISO 代码（展示侧 fail-closed 为 `CURRENCY_UNSUPPORTED`）。收紧属合同变更，超出本轮"展示/解析合同统一"范围，已在该文档标注为未采纳项。
3. 商品发布闸门要求 `digitalFileId` 对应 `file_object` 为 `available / clean / digital_delivery` 且类目在 `product_category_policy` 为 `allowed`。链路验收中为触发真实上架成功，使用数据库管理员在 scratch 库注入了两类夹具行（`file_object` 与 `product_category_policy`），属测试夹具，已在 `08_API_REGRESSION_REPORT.md` 与 `evidence/ev_chains_result.json` 的 `fixtures` 字段披露，不在生产代码中绕过闸门。
4. 未做浏览器级 E2E（本机无图形浏览器驱动/未接入），Web 侧以真实 `next start` 服务端渲染 + HTTP 抓取验证链路 C/D，见 `09_WEB_REGRESSION_REPORT.md`。
