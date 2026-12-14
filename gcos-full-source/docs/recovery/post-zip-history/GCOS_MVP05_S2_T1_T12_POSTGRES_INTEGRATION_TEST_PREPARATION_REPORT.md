# GCOS MVP-05 S2 — T1–T12 PostgreSQL 集成测试准备审查报告

- 报告文件：`docs/recovery/post-zip-history/GCOS_MVP05_S2_T1_T12_POSTGRES_INTEGRATION_TEST_PREPARATION_REPORT.md`
- 任务编号：`GCOS-MVP05-S2-T1-T12-POSTGRES-INTEGRATION-TEST-PREPARATION-001`
- 任务类型：TEST PREPARATION / STATIC REVIEW / EXECUTION PLAN
- 授权状态：仅授权测试准备与静态审查；**不授权执行 T1–T12**
- 执行日期：2026-11-29
- 最终状态：
  - **STATIC REVIEW PASS**
  - **TEST PLAN READY**
  - **T1–T12 NOT EXECUTED**

> 本报告只完成测试准备、静态审查与执行计划设计。全程未连接 PostgreSQL、未执行任何测试或测试 SQL、未执行 Migration Up/Down、未修改任何源码/测试/配置/角色/权限/数据。准备报告 PASS 不构成测试执行授权；实际执行必须等待创始人另行书面批准。

---

## 一、冻结基线与账本 SHA 实际核对

本轮不依赖历史报告结论，已对磁盘上的实际文件重新计算 SHA-256 并与冻结值比较。

| 对象 | 路径 | 实际 SHA-256 | 冻结/历史预期 | 结果 |
|---|---|---|---|---|
| G12-003 报告 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_G12_POSTGRES_SECURITY_ACCEPTANCE_003_REPORT.md` | `9d03e99b934f67657d08d39b21f172dad79ec9d0c7e6a64a86a85c404dcd085a` | 一致 | PASS |
| 数据库只读基线报告 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_PG16_DATABASE_READONLY_STATE_VERIFICATION_REPORT.md` | `0e6abf49caf2a8fdffe1788a5488bb83281a0cf7f51c1cfae6035db89749b427` | 一致 | PASS |
| G12 验收 SQL | `infrastructure/db/postgres_security_acceptance.sql` | `aed3710037d70d5a4e280c0224512b0f1c45c02264ce16fac046191b4d61e344` | 一致 | PASS |
| Migration 账本控制文件 | `infrastructure/db/postgres_migration_ledger_control.sql` | `c336f18a275dcdd24eac679100c7b2c4a5881f605f08b43ce3efb9f15d066dfa` | 一致 | PASS |
| 0014a | `infrastructure/db/0014a_cart_guard_fix.sql` | `adf51a9315632572a972bc9117f046600fa8ec76905522a17c694d9c597bafed` | 一致 | PASS |
| 0014 | `infrastructure/db/0014_cart.sql` | `5c8291cb0306d136f3ed08c6e4f344edf120cf3309663e13a487b0b4732bcf97` | 一致 | PASS |
| 0015 | `infrastructure/db/0015_security_definer_owner_hardening.sql` | `9ee0c37a776ed9eb1c6dc623adb2ac185cc8f131046d89a57a8574e7d1c1e6e7` | 一致 | PASS |

账本控制文件中的顺序仍为 `… 0013_quote_fee=13、0013_patch=14、0014a=15、0014=16、0015=17`。冻结输入文件均无漂移。

运行时基线（PostgreSQL 16.6、容器 `gcos-mvp05-s2-pg16-test`、库 `gcos_mvp05_s2_test`、G12-003 PASS、前后 Catalog 差异 0 行）来自已批准报告；本准备任务禁止连接数据库/容器，因此**未重新做运行态核验**，不得把文件 SHA 一致表述为运行态已重验。

发现：`scripts/verify-migration-ledger.mjs:14` 默认引用 `docs/MIGRATION_EXECUTION_LEDGER.md`，该文件当前在工作区中不存在；执行 `pnpm verify:migration-ledger` 可能产生误导。执行轮次前须由创始人决定使用哪个权威账本来源或授权修正脚本。

---

## 二、T1–T12 测试资产定位

| 资产 | 路径 / 位置 | 说明 |
|---|---|---|
| 唯一实际测试代码 | `apps/api/src/cart/cart.postgres.integration.test.ts` | 12 个 `it('T…')`：T1 第 38 行、T2 48、T3 56、T4 65、T5 82、T6 99、T7 106、T8 113、T9 126、T10 141、T11 150、T12 162；整组 `describe.skip` 第 37 行 |
| 权威用例方案 | `docs/recovery/post-zip-history/19A_MVP05_S2_CART_POSTGRES_INTEGRATION_TEST_PLAN.md` | §2 逐项对照；明确 WRITTEN / NOT EXECUTED |
| 依赖矩阵 | `docs/recovery/post-zip-history/15B_MVP05_S2_POSTGRES_REPOSITORY_PLAN.md` §6.2 | 原始用例目的与依赖 |
| 覆盖矩阵 | `docs/recovery/post-zip-history/20_MVP05_S2_CART_MIGRATION_0014_IMPLEMENTATION_REPORT.md` §8 | 明确 T8/T9 为 `NOT APPLICABLE (DB)` |
| 顺序门禁 | `docs/recovery/post-zip-history/26I_POSTGRES_STAGED_EXECUTION_READINESS_PLAN.md` §8.1 | 进入条件与通过标准 |
| 测试框架 | `apps/api/package.json` | Vitest `^2.1.8`；`pg ^8.23.1`；`test = vitest run` |
| 并发配置 | `apps/api/vitest.config.ts` | `fileParallelism: false`、`testTimeout/hookTimeout = 30000` |
| 生产 DB helper | `apps/api/src/db/database.module.ts` | `buildConnectionString()` 与 `withTenant()`；存在非测试库默认回退及硬编码凭证回退（本报告不转录敏感值） |
| fail-closed 测试配置 | `apps/api/src/db/test-db.config.ts` | 仅接受 `TEST_DATABASE_URL` + `APP_DB_PASSWORD`，库名严格 `gcos_test`，拒绝 dev/staging/production 标记 |
| Repository / Domain / Service | `apps/api/src/cart/cart.postgres.ts`、`cart.domain.ts`、`cart.service.ts` | T1–T12 直接实例化 `PostgresCartRepository` |
| 当前应用装配 | `apps/api/src/cart/cart.module.ts` | 仍绑定 `InMemoryCartRepository`；未切换 PostgreSQL，符合冻结约束 |
| 0014 约束 | `infrastructure/db/0014_cart.sql` | 复合 FK、CHECK、唯一索引、`cart/cart_item` ENABLE+FORCE RLS；**无 trigger** |

未来执行入口（19A §4）：`cd apps/api && pnpm exec vitest run src/cart/cart.postgres.integration.test.ts`。当前不得执行。

命名冲突提醒：G12-3 安全设计文档中另有 T10/T11/T12 编号，指 JSONB/角色断言，与 Cart T1–T12 无关；证据与日志必须使用 `CART-Tnn` 前缀区分。

---

## 三、T1–T12 测试清单及逐项说明

下表“当前代码”列为静态审查得到的实际断言；“执行计划”列为另行授权后应达到的合格形态。

| 用例 | 业务目的 / 前置 | 当前代码步骤与预期 | 数据库副作用 | 当前静态结论与执行计划 |
|---|---|---|---|---|
| **T1** Tenant 隔离与跨租户读 | 两个租户、目标 cart 已存在；`cart/cart_item` ENABLE+FORCE RLS；`gcos_app` NOBYPASSRLS | `withTenant(TENANT_A)` 执行 `SELECT 1`；`repository.findById(TENANT_B, CART_ID)` 期望 `null` | 只读；`withTenant` 事务提交但无 DML | 当前只证明“跨租户读不到”，未证明同租户能读到，也可能因 fixture 缺失而假 PASS。执行轮次须先断言 `findById(TENANT_A, CART_ID)` 非 null，再断言跨租户为 null；随后才创建 cart+items |
| **T2** Active Cart 唯一性 | 同 tenant/store/buyer 的唯一 active 索引存在；归一化 buyer email | 两次顺序 `findActiveByBuyer` 返回同一 id | 只读 | 名为 concurrent 但无并发。执行轮次须用两个独立 client 并行创建/查询，断言至多 1 个 active cart，且第二个冲突返回 CART_VERSION_CONFLICT 或唯一约束冲突 |
| **T3** CAS 版本冲突 | 预置 cart，version > 0 | 读取 current，调用一次 `compareAndSave(current, current.version - 1)`，期望 `null` | 尝试 UPDATE 旧版本；RLS/version 条件下应 0 行，无持久变化 | 未验证“一个成功、一个失败”。须两 client 同 expectedVersion 并发，断言一个成功、一个 null/error，且最终 version 只递增一次 |
| **T4** 商品跨 store 写入防护 | product A 属 store A，product B 属 store B；复合 FK 已建 | 向 `cart_item` 插入 `PRODUCT_B/STORE_B` 但 cart 属 A，期望抛错 | 尝试 INSERT；应被 FK 拒绝，事务 ROLLBACK | 用 `rejects.toThrow()` 过宽。须断言 SQLSTATE `23503` 且错误来自 store/product 锚定 FK；清理确认无残留 cart_item |
| **T5** 金额越界 CHECK | `unit_amount_minor` CHECK 上界 `9007199254740991` | 插入 `9007199254740992`，期望抛错 | 尝试 INSERT；应被 CHECK 拒绝 | 须断言 `23514`/数值边界错误，并确认无部分写入；补客户端 DTO 400 路径（应用层） |
| **T6** Quote 状态边界 | 需 consumed/expired/cancelled 三类 Quote 与有效 access 快照 | 仅检查 `findActiveByBuyer` 的 quoteId 是否为 `QUOTE_A` 或 `QUOTE_B` | 只读 | 未构造 Quote 状态，未触发 `assertQuoteUsable`。须构造三类 Quote 分别建 cart，断言 QUOTE_ALREADY_CONSUMED / QUOTE_EXPIRED / not found，并验证 Cart 不负责凭证撤销 |
| **T7** Q-A 撤销凭证边界 | 已撤销 access token；最终消费门面可用 | 仅 `findById(CART_ID)` 非 null | 只读 | 未撤销凭证、未调用 finalize。须构造 revoked token，断言 Cart 创建不拦截、Checkout finalize 由 `gcos_quote_order_finalize` 拦截；验证幂等不产生第二订单 |
| **T8** `cancelled → active` 状态守卫 | 当前 0014 **无 trigger**；若未授权新增 trigger，用例应 N/A | 直接 `UPDATE cart SET status='active'`，期望抛错 | 若无 guard，会真实改变状态；高风险 | 静态判定 **NOT APPLICABLE (DB)**。不得解除 skip 执行；不得伪造 trigger PASS。只有创始人另行授权 trigger 后才能改为有效断言 |
| **T9** `updated_at` 服务端写入 | 当前 **无 trigger**；Repository 使用 `now()` | 写入 `2000-01-01…` 后期望被覆盖 | 若无 trigger，会真实写入客户端时间 | 静态判定 **NOT APPLICABLE (DB trigger)**。执行轮次只能验证 Repository 写 `now()` 的应用层行为，不得描述为 DB trigger PASS |
| **T10** checkout-input 只读 | 需可调用 checkout-input 服务路径；订单表初始为空 | `SELECT 1 FROM customer_order LIMIT 1`，期望 `rowCount===0` | 只读 | 未调用 `buildCheckoutInput`，且依赖全局空表。须做调用前后订单数快照对比，断言无 order/payment 行新增，并记录输入只包含只读字段 |
| **T11** RLS FORCE / 跨租户写入 | `cart/cart_item` FORCE RLS；`gcos_app` 非 SUPERUSER/非 BYPASSRLS | 以 `TENANT_B` 更新 `TENANT_A` 的 cart，期望 `rowCount=0` | RLS 正常时 0 行；若角色被提权则会真实改写租户 A 数据 | 未核验连接角色属性、未覆盖 DELETE/cart_item。执行轮次须先只读断言角色属性，再覆盖 UPDATE 与 DELETE；失败即停 |
| **T12** BIGINT > 2^53 边界 | CHECK 上界；port 层 RangeError 单测已存在 | `UPDATE cart_item SET unit_amount_minor='9007199254740992'`，期望抛错 | 尝试 UPDATE；应被 CHECK 拒绝 | 须断言 DB CHECK/SQLSTATE 且确认数据未变；port RangeError 只能引用 Fake Pool 单测，不能替代真实 DB 路径 |

---

## 四、测试依赖关系与执行顺序

采用 26I §8.1 的门禁顺序；T8/T9 在无 trigger 授权时保持 N/A，不进入执行序列。

| 顺序 | 用例 | 进入条件 | 通过标准（执行轮次） |
|---:|---|---|---|
| 0 | 前置门禁 | 冻结 SHA 全匹配；账本来源确定；角色/RLS/权限目录与 G12-003 一致；fail-closed 配置通过；fixture 就绪 | 任一不满足即 BLOCKED，停止 |
| 1 | T1 | 前置门禁 PASS | 同租户读存在、跨租户读 null；RLS 生效 |
| 2 | T2 | T1 PASS | 同 tenant/store/buyer 最多一个 active cart；并发冲突被正确处理 |
| 3 | T3 | T1/T2 PASS | 旧 version 失败；新 version 成功；无双重更新 |
| 4 | T4 | T1 PASS | 跨 store 商品写入被复合 FK 拒绝且无残留 |
| 5 | T5 | T1/T2 PASS | 越界金额被 CHECK 拒绝；DTO 400 路径正确 |
| 6 | T6 | T1 PASS | consumed/expired/cancelled Quote 被正确拒绝 |
| 7 | T7 | T6 PASS | 撤销凭证在 Cart 创建不拦截、finalize 独占拦截；重复请求幂等 |
| 8 | T8 | T1/T2 PASS 且 trigger 已另授权 | 无授权时 **NOT APPLICABLE (DB)**；有授权时 guard trigger 拒绝 `cancelled→active` |
| 9 | T9 | T1/T2 PASS 且 trigger 已另授权 | 无授权时 **NOT APPLICABLE (DB trigger)**；仅验证应用层 `now()` 行为 |
| 10 | T10 | T6/T7 PASS | checkout-input 前后订单/支付行数无变化；输入只读 |
| 11 | T11 | T1/T2 PASS | 角色属性正确；跨租户 UPDATE/DELETE 均 0 行；无数据改写 |
| 12 | T12 | T1/T2/T5 PASS | `>2^53` 在真实 DB 路径被拒绝或精确转换；port 单测另行引用 |

执行约束：严格顺序执行，不跳过前置，不用历史 PASS 替代当前结果，不重试失败用例，不擅自新增 trigger 或改测试使其“通过”。

---

## 五、测试数据与数据库副作用矩阵

| 用例 | 主要表 / 对象 | 写操作 | 预期持久副作用 | 清理要求 |
|---|---|---|---|---|
| T1 | `cart`、`cart_item`、`public.tenant`、`public.store` | 计划中 fixture 创建；当前代码只读 | fixture 数据保留到本用例结束 | 按 run_id 删除 fixture；同租户断言用独立 ID |
| T2 | `cart`、`cart_active_buyer_uq` | 计划中并发创建；当前只读 | 最多一条 active cart | 删除该 buyer 测试 cart；验证 active 计数归零 |
| T3 | `cart.version` | 尝试 CAS UPDATE | 应无旧版本写入；成功版本只递增一次 | 删除测试 cart 及 cart_item；核对 version |
| T4 | `cart_item`、`product`、`store` | INSERT（应被 FK 拒绝） | 0 行新增 | 验证 cart_item 计数无变化；删除预置 cart |
| T5 | `cart_item` | INSERT（应被 CHECK 拒绝） | 0 行新增 | 验证无残留 item |
| T6 | `quote`、`cart` | 计划中 Quote 状态变更 + cart 创建 | 仅合法 fixture 保留；非法 Quote 不建 cart | 按 Quote ID 清理 cart 与 quote fixture |
| T7 | `quote_access`、`customer_order`、`quote` | 计划中 revoke + finalize（可能产生订单，须在一次性库） | 授权执行时才允许订单行；否则 0 | 若产生订单，按 run_id 清理 order/binding/fee_line/quote_access |
| T8 | `cart.status` | 当前代码直接 UPDATE | 无 trigger 时会真实改写状态 | **禁止执行**；N/A 时不产生任何写入 |
| T9 | `cart.updated_at` | 当前代码直接 UPDATE | 无 trigger 时会真实写入客户端时间 | **禁止执行**；N/A 时不产生任何写入 |
| T10 | `customer_order`、checkout-input 路径 | 只读查询 + 服务调用 | 0 行新增 | 前后行数对比；无需清理 |
| T11 | `cart`、`cart_item` | 跨租户 UPDATE（计划含 DELETE） | RLS 正常时 0 行；失败时有数据污染风险 | 失败即停并快照取证；成功后验证两租户数据均未变 |
| T12 | `cart_item.unit_amount_minor` | UPDATE（应被 CHECK 拒绝） | 0 行变化 | 验证金额快照未变 |

全局约束：所有清理只允许针对本轮 run_id / 明确 ID 集合；不得在生产库执行；不得用 `TRUNCATE ... CASCADE` 清理共享库中的公共表，除非创始人另行授权且库为一次性专用。

---

## 六、租户隔离、RLS、权限与安全风险审查

### 6.1 已确认的安全设计

- `0014_cart.sql:125-137` 对 `cart` 与 `cart_item` 均为 `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY`，策略 `cart_isolation` / `cart_item_isolation` 使用 `USING (tenant_id = public.gcos_tenant_id())` 与 `WITH CHECK (...)`。
- `withTenant()`（`database.module.ts:52-75`）通过 `BEGIN` → `set_config(..., true)` → `COMMIT/ROLLBACK` 绑定租户上下文，`SET LOCAL` 事务级生效并自动失效，设计正确。
- G12-003 已通过，确认 `gcos_app` 与 `gcos_test_app` 为 `NOSUPERUSER / NOBYPASSRLS`，`gcos_test_admin` 的 SUPERUSER 仅用于迁移。
- `cart` / `cart_item` 的复合 FK、金额 CHECK、version CHECK 与唯一索引在 0014 中静态存在。

### 6.2 静态审查发现（P0/P1）

| 编号 | 级别 | 发现 | 影响 | 建议修复（仅建议，未修改） |
|---|---|---|---|---|
| F-01 | P0 | 测试文件 `cart.postgres.integration.test.ts:3,29` 使用 `buildConnectionString()`，默认库为 `gcos_dev`，且源码存在非测试库/硬编码凭证回退；未使用 `loadTestDbConfig()` | 解除 skip 后可能误连开发库，违反隔离 | 改为 fail-closed `loadTestDbConfig()`；仅接受 `TEST_DATABASE_URL` + `RUN_DB_TESTS=1`；删除/覆盖回退值 |
| F-02 | P0 | 冻结库名为 `gcos_mvp05_s2_test`，而 `test-db.config.ts:21,149` 严格只允许 `gcos_test` | 测试执行时必然 fail-closed，或诱导绕过配置 | 创始人需书面决定：授权配置变更、建立授权的 `gcos_test` 一次性库别名，或明确另一套执行配置；不得私自改代码 |
| F-03 | P0 | T8/T9 期望 trigger，但 0014 未创建任何 cart trigger；`rejects.toThrow()` 无法防止真实状态改写 | 执行后污染数据，且不能伪造 trigger PASS | 无 trigger 授权时保持 N/A；`describe.skip` 内不执行 T8/T9 测试体；历史报告口径统一为 `NOT APPLICABLE (DB)` |
| F-04 | P1 | 固定重复字符 ID（第 18–26 行、T4/T5 内联 ID）跨用例复用 | 重跑/残留数据导致假 PASS/假 FAIL | 使用 26 字符 ULID 或 run_id 派生的唯一 ID，逐用例生成 |
| F-05 | P1 | 套件无 `beforeEach/afterEach/TRUNCATE/DELETE` 清理；T10 依赖全局订单表为空 | 跨测试污染 | 增加按 run_id 的作用域清理与残留计数断言；不使用全局 TRUNCATE 共享表 |
| F-06 | P1 | T2/T3 名为并发但无 `Promise.all`/独立 client；`fileParallelism:false` 又关闭文件并行 | 并发/CAS 未被真实验证 | 另行授权后改为两个独立 pool client 并发；记录 winner/loser |
| F-07 | P1 | T4/T5/T8/T11/T12 使用泛化 `rejects.toThrow()` | 任意错误都可通过，假 PASS | 断言 SQLSTATE（如 23503/23514）和错误消息关键约束名 |
| F-08 | P1 | T6/T7/T10 未构造 Quote 状态、撤销凭证或调用 finalize/checkout-input | 被测门禁未触发 | 补充 fixture 与服务调用；断言状态机与幂等结果 |
| F-09 | P1 | T11 未断言连接角色 `rolsuper=false/rolbypassrls=false`，未覆盖 DELETE 与 cart_item | 提权连接下 RLS 被绕过仍可能误判 | 执行前只读核验角色属性，补 DELETE 和 cart_item 跨租户断言 |
| F-10 | P2 | `quote.service.ts:464` 注释称 `gcos_quote_access_revoke` 不存在，但 `0013_quote_access_write.patch.sql` 与 G12 已包含该函数 | 文档陈旧，误导 T7 判断 | 后续授权修正注释；本轮仅记录 |
| F-11 | P2 | `scripts/verify-migration-ledger.mjs:14` 默认账本文件缺失 | 账本校验结果可能误导 | 执行轮次前确定权威账本源；必要时授权修正脚本 |
| F-12 | P2 | 同工作区存在 G12-3 的 T10/T11/T12 命名冲突 | 日志/证据误用 | 所有测试日志统一使用 `CART-Tnn` 前缀 |

F-01、F-02、F-03 为执行前必须解决的阻塞项；F-04–F-09 为按现有代码执行前必须修复的测试有效性问题；全部修复均需另行授权。

---

## 七、测试数据创建与清理方案（执行轮次适用）

1. **库与连接**
   - 只使用创始人另行批准的隔离数据库，绝不连接生产或 `gcos_dev`。
   - 测试入口统一走 `loadTestDbConfig()`；`RUN_DB_TESTS=1` 且 `TEST_DATABASE_URL` 严格指向授权库。
   - 当前冻结库名与 fail-closed 配置的冲突须先由创始人裁决（F-02）。

2. **fixture 创建**
   - 预置两个租户 A/B、两个 store A/B、product A/B、`buyer@example.com` 规范化 buyer、3 类 Quote 状态与 access 快照。
   - 为 T1/T3/T6/T7/T8/T9/T11/T12 预置独立 cart/cart_item，ID 按 run_id 生成，禁止重复字符 ID。
   - fixture 创建脚本与数据由执行轮次另行授权；本准备任务未创建任何数据。

3. **清理策略**
   - 主策略：每个用例结束后用 admin pool 按 run_id / ID 清单做作用域 DELETE，顺序遵循外键依赖（cart_item → cart → order/binding/fee_line/quote_access → quote → product → store → tenant）。
   - 清理后执行残留计数断言，期望本轮 ID 集合对应行数为 0。
   - 禁止对共享库执行 `TRUNCATE ... RESTART IDENTITY CASCADE`；仅当库为一次性专用且获得明确授权时才可使用全表清理。
   - 兜底：执行前对一次性库做逻辑备份/快照；清理失败或出现越界写入时按快照恢复，禁止自动重建容器或删除数据卷。

4. **日志脱敏**
   - 日志只记录用例 ID、SQLSTATE、行数、对象名与耗时；禁止输出完整连接串、密码、真实商户数据。

---

## 八、失败停止与回滚策略

出现以下任一情况立即停止，不继续后续用例、不自动重试：

1. 任一冻结 SHA 与本报告不一致；
2. Migration 账本来源不确定或账本校验失败；
3. fail-closed 配置拒绝目标库、库名/角色不符合批准值；
4. fixture 创建失败或前置断言失败；
5. T8/T9 未获 trigger 授权却被要求执行；
6. 任一 T1–T12 用例 FAIL；
7. 清理后残留计数非 0，或发现本轮 ID 之外的写入；
8. 日志中出现凭证或真实敏感数据。

回滚原则：事务内使用 `withTenant` 的 `ROLLBACK`；已提交的作用域数据按第七节作用域 DELETE 清理；无法清理或状态不确定时按执行前快照恢复一次性库并保留失败现场；不得修改生产数据、不得删除/重建容器或数据卷。

---

## 九、测试环境与应用配置依赖

| 依赖 | 当前事实 | 执行前要求 |
|---|---|---|
| PostgreSQL | 16.6；容器 `gcos-mvp05-s2-pg16-test`；库 `gcos_mvp05_s2_test`；端口 `127.0.0.1:55432` | 本轮未重验运行态；执行轮次须重新只读核验身份与 G12-003 冻结状态 |
| Node / pnpm | Node ≥22，pnpm 10.28.2 | 依赖已按锁文件恢复；执行轮次须确保 vitest/pg 可用 |
| Vitest | `^2.1.8`；`fileParallelism:false` | 单文件顺序执行；若需真实并发须在用例内显式开多 client |
| 环境变量 | `RUN_DB_TESTS=1`、`TEST_DATABASE_URL`、`APP_DB_PASSWORD` | 仅使用 fail-closed 配置；禁止 `POSTGRES_DB` 回退；禁止凭证落盘 |
| 库名冲突 | 冻结库 `gcos_mvp05_s2_test` vs 配置严格 `gcos_test` | 必须创始人书面裁决，见 F-02 |
| CartModule | 当前 `InMemoryCartRepository` | T1–T12 直接实例化 `PostgresCartRepository`，无需切换；但运行时适配器切换仍是独立授权事项 |
| Quote/Fee | `gcos_quote_order_finalize` 与 `gcos_quote_access_revoke` 在迁移中存在 | 执行轮次须确认运行态已部署；T7/T10 依赖此门禁 |
| Payment Provider / Mock | 不涉及 | 本任务未修改，执行轮次也不得擅自修改 |

---

## 十、逐项通过标准与最终验收标准

- 逐项通过标准见第三节与第四节；T8/T9 在无 trigger 授权时以 `NOT APPLICABLE (DB)` 记录，不计 FAIL，也不得计为 PASS。
- 最终验收必须同时满足：
  1. 所有冻结 SHA 与本报告一致；
  2. 执行前门禁全部 PASS，库名/角色/权限/账本来源获批准；
  3. 已授权用例按顺序全部 PASS 或显式 N/A；
  4. 无用例外写入；清理后本轮 ID 残留为 0；
  5. 完整保存 stdout/stderr、退出码、时间、SQLSTATE 与脱敏日志；
  6. G12-003 冻结状态未被后续测试改写；
  7. 不执行 CartModule 切换、T1–T12 之外的应用发布或生产操作。

---

## 十一、风险矩阵

| 风险 | 可能性 | 影响 | 缓解措施 |
|---|---|---|---|
| 误连 `gcos_dev`/生产 | 中 | 严重 | fail-closed 配置、库名裁决、执行前身份只读核验 |
| T8/T9 无 trigger 导致真实状态改写 | 高 | 高 | 保持 N/A 且不执行测试体；不伪造 trigger PASS |
| 固定 ID / 清理缺失导致污染 | 高 | 中 | run_id 唯一 ID、作用域 DELETE、残留计数 |
| 泛化 `rejects.toThrow()` 假 PASS | 高 | 中 | 断言 SQLSTATE/约束名 |
| 伪并发未验证真实竞争 | 高 | 中 | 双 client 并发、winner/loser 断言 |
| Quote 状态/凭证未构造 | 高 | 中 | 补充三类 Quote 与 revoked token fixture |
| RLS 被提权连接绕过 | 低 | 严重 | 角色属性只读断言、G12-003 PASS 前置 |
| 账本脚本引用缺失文件 | 中 | 低 | 执行前确定权威账本来源 |
| 命名冲突导致证据误用 | 中 | 低 | 统一 `CART-Tnn` 前缀 |

---

## 十二、实际执行与未执行操作

### 已执行

- 文件系统只读盘点与 SHA-256 重算；
- T1–T12 测试代码、方案、配置、Repository/Domain/Service、0014 约束静态审查；
- 依赖关系、副作用、隔离/清理、失败停止、风险矩阵与执行计划设计；
- 本报告、基线 SHA 证据与 SHA-256 清单生成；
- 永久备份收尾。

### 未执行

- T1–T12 中任何一项测试；
- 数据库连接、测试 SQL、SELECT/INSERT/UPDATE/DELETE/TRUNCATE；
- Migration Up/Down；
- 角色、权限、Owner、配置、数据修改；
- CartModule 切换、应用源码或测试源码修改；
- 应用集成测试启动、支付 Provider/Mock/密钥修改；
- 生产环境连接。

---

## 十三、证据文件与 SHA-256 清单

| 类型 | 路径 |
|---|---|
| 本报告 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_T1_T12_POSTGRES_INTEGRATION_TEST_PREPARATION_REPORT.md` |
| 冻结基线 SHA 证据 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_T1_T12_PREPARATION_FROZEN_BASELINE_SHA256.txt` |
| SHA-256 清单 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_T1_T12_POSTGRES_INTEGRATION_TEST_PREPARATION_SHA256.csv` |

---

最终状态：**STATIC REVIEW PASS / TEST PLAN READY / T1–T12 NOT EXECUTED**

完成后立即停止。不得因为准备报告 PASS 而自动执行测试；实际测试执行必须等待创始人另行书面批准。
