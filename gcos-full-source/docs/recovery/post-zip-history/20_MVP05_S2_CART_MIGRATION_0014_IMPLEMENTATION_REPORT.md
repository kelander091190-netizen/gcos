# GCOS-MVP05-S2-CART-MIGRATION-0014-IMPLEMENTATION-001 — EXECUTION REPORT

- 报告编号：20
- 任务：`GCOS-MVP05-S2-CART-MIGRATION-0014-IMPLEMENTATION-001`
- 执行性质：FOUNDER AUTHORIZED SQL FILE IMPLEMENTATION AND STATIC REVIEW
- 日期：2026-11-28
- 证据等级：E4（本轮实际创建文件、静态检查日志、SHA-256 与逐文件差异）
- 最终状态：**PASS（SQL 文件实施与静态审查阶段）**
- 数据库运行态：**NOT RUN / UNAUTHORIZED**

## 1. 结论

本轮已完成并静态验证：

- `infrastructure/db/0014_cart.sql`
- `infrastructure/db/0014_cart.down.sql`

两份 SQL 已按 15A、15B、16A、19A 与 19 号 `cart.postgres.ts` 实现字段、约束、唯一索引、复合外键、RLS、权限和回滚顺序。与 19 号 Repository 的字段映射、UPSERT 冲突目标、CAS 语句、BIGINT 安全边界和状态枚举逐项核对通过。19A T1–T12 均给出明确覆盖映射或未覆盖原因。

本轮**未执行** Migration 0014，未连接 PostgreSQL，未执行任何 SQL，未修改任何数据库对象，未切换 `CartModule`，未修改支付、Provider、Fee 或既有冻结文件。因此本报告的 PASS 仅代表“SQL 文件实施和静态审查阶段”完成，**不代表数据库运行态已验证，也不代表生产持久化已启用**。

## 2. 授权边界遵守情况

| 禁止事项 | 本轮状态 |
|---|---|
| 执行 Migration 0014 | 未执行 |
| 执行任何 SQL | 未执行 |
| 连接 PostgreSQL / 其他数据库 | 未连接 |
| 创建/删除/修改数据库对象或数据 | 未发生（仅创建 SQL 文件） |
| 切换 CartModule 到 PostgreSQL Repository | 未切换 |
| 修改运行时适配器选择 | 未修改 |
| 修改 0001–0013 Migration | 未修改，SHA 全部 SAME |
| 修改 Payment / Provider / Checkout / Fee | 未修改 |
| 启用真实支付 / Provider / 平台资金 | 未启用 |
| 修改冻结 PRD / ADR / 既有决策 / 无关源码 | 未修改 |
| 因冻结冲突自行扩大授权 | 未发生；无需 Decision Request |

## 3. 实施前基线

- 基线清单：`GCOS_BACKUP_SYSTEM/M14_PRE_SHA256.csv`
- SQL 基线：`GCOS_BACKUP_SYSTEM/M14_SQL_PRE_SHA256.csv`
- 实施前文件数：430
- 实施后文件数：432
- 差异：新增 2，修改 0，删除 0
- SQL 目录文件数：28 → 30
- Git：`GIT_DIR=False`、`PARENT_GIT=False`；如实确认无 Git 元数据，未伪造历史。

实施前无 `0014_*` 文件；当前 SQL 目录仍按 `infrastructure/db/` 单一体系，未创建第二套 Migration 路径。

## 4. 新增文件与 SHA-256

| 文件 | SHA-256 | 大小(bytes) | 行数 |
|---|---|---:|---:|
| `infrastructure/db/0014_cart.sql` | `5c8291cb0306d136f3ed08c6e4f344edf120cf3309663e13a487b0b4732bcf97` | 7,602 | 151 |
| `infrastructure/db/0014_cart.down.sql` | `16265935cceb37adb82d094e03623a95bd8c01ba8a5ba09f5ff39b518871f6e4` | 1,473 | 41 |

证据：`GCOS_BACKUP_SYSTEM/M14_NEW_FILE_SHA.csv`、`M14_06_FILE_SHA.log`。

## 5. 表结构、索引、约束、RLS 与权限

### 5.1 `public.cart`

字段：`id`、`tenant_id`、`store_id`、`buyer_ref`、`quote_id`、`status`、`version`、`created_at`、`updated_at`。

- 主键：`id`
- 唯一约束：`cart_id_tenant_uq (id, tenant_id)`、`cart_id_store_tenant_uq (id, store_id, tenant_id)`
- 部分唯一索引：`cart_active_buyer_uq (tenant_id, store_id, buyer_ref) WHERE status='active'`
- 普通索引：`cart_lookup_idx (tenant_id, id)`
- 复合 FK：
  - `cart_store_tenant_fk (store_id, tenant_id) → public.store(id, tenant_id)`
  - `cart_quote_tenant_fk (quote_id, tenant_id) → public.quote(id, tenant_id)`
- CHECK：
  - `status IN ('active','checked_out','cancelled')`
  - `version > 0 AND version <= 9007199254740991`
- 默认值：`status='active'`、`version=1`、`created_at/updated_at=now()`
- 软删除/归档：**无**。领域模型无 `deleted_at` / `archived_at`，`cancelled` 与 `checked_out` 是业务终态，不是物理删除标志。

`quote_id` 刻意不在 `cart_active_buyer_uq` 中：Q-03 要求应用层在命中同 tenant/store/buyer 的 active Cart 时校验 Quote 锚点，不同 Quote 返回 409，而不是创建第二个 active Cart。

### 5.2 `public.cart_item`

字段：`id`、`tenant_id`、`cart_id`、`product_id`、`store_id`、`quantity`、`unit_amount_minor`、`pricing_currency`、`name_snapshot`、`description_snapshot`、`version`、`created_at`、`updated_at`。

- 主键：`id`
- 唯一约束：`cart_item_id_tenant_uq`、`cart_item_cart_product_uq`、`cart_item_cart_product_tenant_uq`
- 普通索引：`cart_item_cart_idx (tenant_id, cart_id)`
- 复合 FK：
  - `cart_item_cart_tenant_fk (cart_id, tenant_id) → public.cart(id, tenant_id)`
  - `cart_item_cart_store_tenant_fk (cart_id, store_id, tenant_id) → public.cart(id, store_id, tenant_id)`
  - `cart_item_product_tenant_fk (product_id, tenant_id) → public.product(id, tenant_id)`
  - `cart_item_product_store_tenant_fk (product_id, store_id, tenant_id) → public.product(id, store_id, tenant_id)`
  - `cart_item_store_tenant_fk (store_id, tenant_id) → public.store(id, tenant_id)`
- CHECK：
  - `quantity BETWEEN 1 AND 99`
  - `unit_amount_minor >= 0 AND <= 9007199254740991`
  - `pricing_currency ~ '^[A-Z]{3}$'`
  - `version > 0 AND <= 9007199254740991`

`cart_item_cart_product_tenant_uq` 是 19 号 Repository `ON CONFLICT (cart_id, product_id, tenant_id)` 的真实冲突目标。

### 5.3 0014 新增支持性结构

为使 15A §4 “商品不得跨商户混入”的意图真正成为数据库约束，而不仅是分别检查 `product_id` 与 `store_id` 是否存在，0014 增加了两项支持唯一键与两项锚定 FK：

1. 在既有 `public.product` 上**增量添加** `product_id_store_tenant_uq UNIQUE (id, store_id, tenant_id)`。该键由既有 `product_id_tenant_uq` 逻辑蕴含，不阻断合法历史数据；**不修改 0004 文件**。
2. 在新表 `public.cart` 上添加 `cart_id_store_tenant_uq UNIQUE (id, store_id, tenant_id)`。
3. 用 `cart_item_cart_store_tenant_fk` 保证 item 的 store 与 cart 头一致。
4. 用 `cart_item_product_store_tenant_fk` 保证 item 的 product 确实属于该 store。

这是对 15A 最终设计的技术补强，不改变单商户、Quote 引用、金额服务端快照或状态机业务语义；已在本报告显式披露，未静默修改冻结设计文件。

### 5.4 RLS 与权限

- `public.cart` / `public.cart_item`：`ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY`。
- 策略：`cart_isolation`、`cart_item_isolation`，`USING/WITH CHECK tenant_id = public.gcos_tenant_id()`。
- `public.gcos_tenant_id()` 读取 `withTenant()` 通过 `set_config('app.tenant_id', value, true)` 绑定事务局部变量；与 Repository 的显式 `tenant_id = $n` 条件一致。
- 权限：`GRANT SELECT, INSERT, UPDATE, DELETE ON public.cart, public.cart_item TO gcos_app`。
- `gcos_app` 在 0001 中为 `NOSUPERUSER NOBYPASSRLS`；`gcos_s1_owner` 在 0013 中亦为 `NOBYPASSRLS`。0014 未授予 BYPASSRLS、SUPERUSER、PUBLIC 权限或新门面 EXECUTE。
- 静态限制：owner / superuser / BYPASSRLS 角色仍可绕过 RLS，这是 PostgreSQL 固有行为；本轮只能静态确认未新增绕过角色，运行态尚未验证。

### 5.5 更新时间与并发

- 未创建 `updated_at` trigger，未创建 `cancelled → active` guard trigger。
- 理由：19 号 Repository 在 `compareAndSave()` 中显式 `updated_at = now()`，新增 trigger 会与源码重复或冲突；状态转换由 `cart.domain.ts` 的 `TRANSITIONS` 与 `CartService` 控制。15A §7 的 trigger 属于“建议需授权”，本轮未授权，不为通过测试而增加。
- 并发由 `cart.version`、Repository `SELECT ... FOR UPDATE`、version 条件 UPDATE 与 `cart_active_buyer_uq` 共同承担；数据库本身不自动执行业务 CAS。

## 6. Up / Down 对应性

静态检查结果（`M14_02_UPDOWN_OBJECTS.log`，EXIT_CODE=0）：

- Up 表 `{cart, cart_item}` ↔ Down 表 `{cart, cart_item}`：MATCH
- Up policies `cart_isolation`、`cart_item_isolation` ↔ Down 同名 DROP：MATCH
- Up 新增约束 `product_id_store_tenant_uq` ↔ Down 同名 DROP：MATCH
- 新表内联约束与索引随 `DROP TABLE` 一并移除：已确认
- Down 明确写明执行会删除两张表全部数据，数据丢失风险已披露；本轮未执行。

## 7. 与 19 号 Repository 一致性

静态检查结果（`M14_03_REPO_COLUMN_MAP.log`，EXIT_CODE=0）：

- `CART_COLUMNS` 9 列全部存在于 SQL `public.cart`，完全一致。
- `ITEM_COLUMNS` 13 列全部存在于 SQL `public.cart_item`，完全一致。
- `save()` 的 cart INSERT 9 列、item INSERT 13 列均为 SQL 列子集。
- `ON CONFLICT (cart_id, product_id, tenant_id)` 对应真实约束 `cart_item_cart_product_tenant_uq`。
- `SELECT ... FOR UPDATE` + `version = $3` + `version = $4` 与 `cart.version BIGINT` 一致。
- `amountFromDb()` / `amountToDb()` 的 `MAX_SAFE_INTEGER` Fail-Closed 与 `unit_amount_minor`、`version` 的 BIGINT CHECK 上限一致。
- `quantity BETWEEN 1 AND 99` 与 `CART_MIN_QUANTITY/CART_MAX_QUANTITY` 一致。
- `status IN ('active','checked_out','cancelled')` 与 `CartStatus` 一致。
- `created_at/updated_at TIMESTAMPTZ` 与 Repository `isoFromDb()` 一致。
- 所有 SQL 参数由 Repository 绑定；本文件不执行 SQL。

## 8. 19A T1–T12 覆盖矩阵

完整 CSV：`GCOS_BACKUP_SYSTEM/M14_T1_T12_MATRIX.csv`。

| # | 用例 | 覆盖对象 | 强制层 | 本轮状态 |
|---|---|---|---|---|
| T1 | 跨租户读取 | RLS ENABLE+FORCE、两策略、Repository 显式 tenant | DB+APP | NOT RUN |
| T2 | 单一 active cart | `cart_active_buyer_uq` | DB | NOT RUN |
| T3 | CAS | `cart.version` + Repository `FOR UPDATE`/version WHERE | APP+SCHEMA | NOT RUN |
| T4 | 跨商户商品写入 | 三项 store/product 锚定复合 FK | DB | NOT RUN |
| T5 | 金额越界 | `unit_amount_minor` CHECK + 金额转换 Fail-Closed | DB+APP | NOT RUN |
| T6 | Quote 状态 | FK 仅保证引用存在；`assertQuoteUsable` 保证状态 | APP | NOT RUN |
| T7 | Q-A 撤销凭证 | 0014 无 token 门面；`gcos_quote_order_finalize` 独占 | APP/FINALIZE | NOT RUN |
| T8 | `cancelled → active` | 无 trigger；domain `TRANSITIONS` | APP | NOT APPLICABLE (DB) |
| T9 | `updated_at` 服务端写入 | 无 trigger；Repository `updated_at=now()` | APP | NOT APPLICABLE (DB trigger) |
| T10 | checkout-input 只读 | 0014 不建 order/payment；`buildCheckoutInput` 无写 | APP | NOT RUN |
| T11 | RLS FORCE | ENABLE+FORCE + policy + 0001 `NOBYPASSRLS` | DB | NOT RUN |
| T12 | BIGINT > 2^53 | CHECK 上限 + `amountFromDb` RangeError | DB+APP | NOT RUN |

说明：T6/T7/T8/T9/T10 中由应用层实现的规则未被误报为数据库约束已经保证；T8/T9 未覆盖原因是 15A §7 trigger 未授权，且本轮不得为测试增加触发器。

## 9. 静态验收日志与退出码

| 日志 | 内容 | 退出码 |
|---|---|---:|
| `M14_01_STATIC_STRUCTURE.log` | 结构、BEGIN/COMMIT、括号、终止符、无连接关键字 | 0 |
| `M14_02_UPDOWN_OBJECTS.log` | Up/Down 对象对应、RLS、GRANT、数据丢失警告 | 0 |
| `M14_03_REPO_COLUMN_MAP.log` | Repository 字段/INSERT/UPSERT/CAS/BIGINT/状态映射 | 0 |
| `M14_04_T1_T12_COVERAGE.log` | 12 项覆盖矩阵 | 0 |
| `M14_05_FROZEN_SHA.log` | 文件增删变更、冻结文件 SHA | 0 |
| `M14_06_FILE_SHA.log` | 新增 SQL SHA-256 | 0 |

SQL 语法静态解析：**NOT RUN**。原因：当前环境无 `sqlparse`、无 `pglast`、无 `psql` / `pg_format`，且任务禁止数据库连接；未使用任何需要连接数据库的工具。已用环境内可执行的括号配平、语句结构、对象对应与字段映射检查替代，并在日志中记录。

## 10. 冻结边界核验

- 核验文件：`GCOS_BACKUP_SYSTEM/M14_FROZEN_SHA.txt`
- 核验集合：42 项，全部 `SAME`，`FROZEN_DIFF=0`
- 包含：0001–0013 全部 28 个 SQL 文件、`package.json`、`pnpm-lock.yaml`、`pnpm-workspace.yaml`、Payment State Machine、FeeCalculator、shared/contracts 响应与错误码测试、Quote Service、`cart.postgres.ts`、`cart.postgres.test.ts`、CartService、CartModule、ApiErrorCode 契约、`docs/07_OPENAPI_P0.yaml`。
- 关键 SHA：
  - `0013_quote_fee.sql`：`a7ef1228d135921c3e29a0c80943c4cccb227e9e21471b978cef46f87adcc0bb`
  - `0013_quote_access_write.patch.sql`：`08f2669ee6204d9140942a4bd21c37f898fe8dd089b4ff66d4a0b95c85b8c5e4`
  - `0004_product.sql`：`2596fa964faf4b0fb5edcd04f336cf8ed51b5c6371d9c956343032578e4f88b9`
  - `package.json`：`28e4b09bea2b7e5a84637e0c61c85fc9b4053f7df8e1076eb95d0f2b683651ad`
  - `pnpm-lock.yaml`：`e0e6ce97c3336be7abf58909c02f5e0a4356a6033d0390e29c6f73beb100b912`
  - `cart.postgres.ts`：`0f411613ad1a6e1fcdaa6a5a524436ec2689998217ee55accd84704fd8cafae6`

## 11. 未执行事项与原因

1. Migration 0014 执行：明确禁止。
2. 任何 SQL 执行 / 数据库连接：明确禁止。
3. 表、索引、策略、触发器、权限的运行态验证：无数据库运行态授权。
4. T1–T12 数据库集成测试：19A 整组 `describe.skip`，本轮未解除。
5. `cancelled → active` trigger 与 `updated_at` trigger：15A §7 未授权；不因测试增加。
6. `CartModule` 切换到 PostgreSQL adapter：明确禁止。
7. Checkout / finalize 端到端门禁验证：需独立 Checkout 授权。

## 12. 未来数据库集成验证前置条件

1. 创始人独立授权在**一次性测试库**执行 0014 Up/Down。
2. 准备 fixture：两个 tenant、两个 store、active Quote、有效 product 快照、buyer email 规范化值。
3. 验证 `cart` / `cart_item` 全部约束、索引、复合 FK、`ENABLE + FORCE` RLS、策略与 `gcos_app` 最小 DML 权限。
4. 明确触发器的授权状态：T8/T9 未授权则标记 NOT APPLICABLE。
5. 解除 `cart.postgres.integration.test.ts` 的 `describe.skip`，执行 T1–T12，记录退出码与失败详情。
6. 单独授权 `CartModule` 切换 PostgreSQL adapter 与运行时验收。

## 13. 停止点

本报告完成后立即停止。当前交付仅为 Migration SQL 文件与静态审查结果。未执行 Migration，未连接数据库，未切换 CartModule，未修改支付、Provider、Fee 或其他冻结业务。等待创始人验收与后续独立授权。

## 14. 证据索引

- `GCOS_BACKUP_SYSTEM/M14_PRE_SHA256.csv`
- `GCOS_BACKUP_SYSTEM/M14_SQL_PRE_SHA256.csv`
- `GCOS_BACKUP_SYSTEM/M14_AFTER_SHA256.csv`（如后续生成）
- `GCOS_BACKUP_SYSTEM/M14_NEW_FILE_SHA.csv`
- `GCOS_BACKUP_SYSTEM/M14_FROZEN_SHA.txt`
- `GCOS_BACKUP_SYSTEM/M14_T1_T12_MATRIX.csv`
- `GCOS_BACKUP_SYSTEM/M14_01_STATIC_STRUCTURE.log`
- `GCOS_BACKUP_SYSTEM/M14_02_UPDOWN_OBJECTS.log`
- `GCOS_BACKUP_SYSTEM/M14_03_REPO_COLUMN_MAP.log`
- `GCOS_BACKUP_SYSTEM/M14_04_T1_T12_COVERAGE.log`
- `GCOS_BACKUP_SYSTEM/M14_05_FROZEN_SHA.log`
- `GCOS_BACKUP_SYSTEM/M14_06_FILE_SHA.log`
- `GCOS_WORKSPACE_20261127/infrastructure/db/0014_cart.sql`
- `GCOS_WORKSPACE_20261127/infrastructure/db/0014_cart.down.sql`
