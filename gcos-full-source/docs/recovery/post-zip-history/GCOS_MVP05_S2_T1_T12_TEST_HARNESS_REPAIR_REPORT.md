# GCOS MVP-05 S2 — T1–T12 PostgreSQL 集成测试框架修复报告

- 报告文件：`docs/recovery/post-zip-history/GCOS_MVP05_S2_T1_T12_TEST_HARNESS_REPAIR_REPORT.md`
- 任务编号：`GCOS-MVP05-S2-T1-T12-TEST-HARNESS-REPAIR-001`
- 任务类型：AUTHORIZED TEST HARNESS REPAIR + STATIC VALIDATION
- 授权状态：已授权受控源码/测试/配置修复；**未授权执行 T1–T12**
- 执行日期：2026-11-29
- 最终状态：
  - **HARNESS REPAIR COMPLETE**
  - **STATIC VALIDATION PASS**
  - **T1–T12 NOT EXECUTED**

> 本任务只修复测试框架与静态验证。全程未连接 PostgreSQL、未执行任何 T1–T12 测试、未执行任何 SQL/Migration、未创建/删除数据库或容器、未修改 Migration 文件、未切换 CartModule、未修改支付配置。静态验证 PASS 不构成测试执行授权。

---

## 一、修复范围与总体结论

依据 `GCOS_MVP05_S2_T1_T12_POSTGRES_INTEGRATION_TEST_PREPARATION_REPORT.md` 的 F-01–F-12，完成：

- F-01：测试连接改为 fail-closed `loadTestDbConfig()`，测试代码与 harness 均不再使用 `buildConnectionString()`，不再存在 `gcos_dev` / `POSTGRES_DB` 回退。
- F-02：在 `test-db.config.ts` 中建立明确数据库名白名单，保留并限定 `gcos_mvp05_s2_test` 身份；测试 `beforeAll` 断言实际配置库名必须等于冻结库。未重命名、重建或绕过校验。
- F-03：T8/T9 保持 `it.skip` + `NOT APPLICABLE (DB)`，无 trigger 创建、无直接 SQL 写入。
- F-04：每次运行/每个用例生成新的 ULID/run_id，删除固定重复字符 ID。
- F-05：按用例建立 Fixture 与精确 ID 清理，禁止 TRUNCATE CASCADE，不触碰白名单 ID 之外的既有业务数据。
- F-06：T2/T3 使用两个独立 `Pool` 模拟两个数据库客户端，实现真实竞争路径。
- F-07：SQLSTATE 与约束名断言替代宽泛 `toThrow()`。
- F-08：T6/T7/T10 改走 `CartService` / `QuoteService` 真实业务方法。
- F-09：T11 补齐角色属性、cart/cart_item 的 UPDATE 与 DELETE 跨租户覆盖。
- F-10：修正 `quote.service.ts` 中 `gcos_quote_access_revoke` 的陈旧注释，行为不变。
- F-11：从冻结 SQL 账本派生 `docs/MIGRATION_EXECUTION_LEDGER.md` 只读视图，脚本与账本语义不变，账本校验 34/34 PASS。
- F-12：所有 Cart 用例统一 `CART-Tnn` 前缀，消除与 G12-3 文档 T10/T11/T12 的命名混淆。

---

## 二、修改前后文件清单与 SHA-256

工作区无 `.git` 元数据，因此完整差异使用冻结的 BEFORE 快照目录与当前文件生成统一 diff，格式包含 `diff --git` 头。

| 文件 | 修改前 SHA-256 | 修改后 SHA-256 | 结果 |
|---|---|---|---|
| `apps/api/src/cart/cart.postgres.integration.test.ts` | `9670db513104ebca757cb11eed13edd7bf5bff963704c7c38f74a604a76770b2` | `6aa96708bb4275d8433611b99f9b6b81df0b85abf90f8b555cfe1c23f8dbf071` | 修改 |
| `apps/api/src/cart/cart.postgres.integration.harness.ts` | NEW | `64486c22383c64d4f90512c986fb33c0cfe245c26a351766e1cd6ad520d9285e` | 新增 |
| `apps/api/src/db/test-db.config.ts` | `3deee1602124593b95d93fa38ec8f26fcbb7a7b4340fb660beb396bd8f662e08` | `b7951a319facbad52d8ea472ab2927f3aeff3b388ef77be373f2886c49bde42c` | 修改 |
| `apps/api/src/db/test-db.config.test.ts` | `67ebb51c019261834fa3312429a3449eca34c76ee5a71bdd191287a445606563` | `02bc72e6064900cba30d5667b11f559e92bd34393d28e3825744efa0854f91ac` | 修改 |
| `apps/api/src/quote/quote.service.ts` | `4e18e3de5a7ec08e2496987e732236e627f1a6a362b2ee443ea226b5140ff5cc` | `6f053d422fd6dbe56b60f21b968ce973c6f298b2fec875434e49e2ce151477f0` | 仅注释 |
| `docs/MIGRATION_EXECUTION_LEDGER.md` | MISSING | `4346854398ad7f4fb0b1bb446ce7a945a29d82924450286eecc1fcf595e86fc6` | 新增派生视图 |

以下冻结文件保持不变，SHA 与 BEFORE 快照一致：

- `apps/api/src/db/database.module.ts` — `06c53d6e5d42f67ea1910caac73e42eba55172baad9ad1fd53db7cbc557d4bbd`
- `apps/api/src/cart/cart.postgres.ts` — `0f411613ad1a6e1fcdaa6a5a524436ec2689998217ee55accd84704fd8cafae6`
- `apps/api/src/cart/cart.service.ts` — `2edca953824f981eb64c9bb669e754f307cff6d1dbcc14b040964fce634783f0`
- `apps/api/src/cart/cart.domain.ts` — `6a7616fc402e184aae788fe3ef43cad0637c201f9c768f603036b36d34983ff6`
- `apps/api/vitest.config.ts` — `1a7e89591106da5804cd8e2db4951583a71594d9fe1676db141135b48541ef83`
- `scripts/verify-migration-ledger.mjs` — `474bd0e144b7bb5adab0d37a82f08056f38b76c60d5e675fe23171edf60a1a96`

Migration 文件与冻结账本 SQL 控制文件均未修改。

---

## 三、关键代码修复说明

### 3.1 Fail-Closed 连接与库名白名单

`test-db.config.ts` 现在导出：

- `TEST_DB_NAME = 'gcos_test'`
- `FROZEN_TEST_DB_NAME = 'gcos_mvp05_s2_test'`
- `ALLOWED_TEST_DB_NAMES = new Set([TEST_DB_NAME, FROZEN_TEST_DB_NAME])`

`loadTestDbConfig()` 仍只读取 `TEST_DATABASE_URL` 与 `APP_DB_PASSWORD`；`gcos_dev` / `staging` / `production` 危险标记检查保持；不在白名单内的库名一律 `TEST_DB_NAME_NOT_ALLOWED`。App/Admin 连接串从已验证 URL 派生，路径不再被改写成另一个库名。

集成测试使用 `RUN_DB_TESTS === '1'` 门控，`beforeAll` 调用 `createHarnessPools()` 并断言 `pools.config.database === FROZEN_TEST_DB_NAME`。未开闸时不创建 Pool、不连接数据库。

### 3.2 按用例隔离的 Fixture 与清理

新增 `cart.postgres.integration.harness.ts`：

- `newFixtureIds()` 用 `newUlid()` 生成 run_id 与全部对象 ID；
- `seedFixtures()` 以 admin Pool 在单个事务中创建两个租户、三个 store、三个 product、五个 Quote 状态快照、两个 access token、一个 cart 与一个 cart_item；
- `cleanupFixtures()` 按精确 ID 集合逆序删除 order/binding/fee_line/quote_access/quote/cart_item/cart/product/store/tenant/app_user，只对本次新增的 `approved_currency` 行做条件删除；
- 无 `TRUNCATE`、无 CASCADE、无全表重置；
- 清理事务使用 `SET LOCAL session_replication_role = 'replica'` 仅绕过 quote/fee_line 的不可变触发器，事务提交后自动失效，且不用于任何测试断言。

### 3.3 真实业务路径与强断言

- T1：`CartService.create` + Repository 跨租户读。
- T2：两个独立 `Pool` 并发 create；一个成功、一个 `23505 / cart_active_buyer_uq`；最终 active cart 计数为 1。
- T3：两个独立 Repository 以同一 `expectedVersion` 并发 CAS；一个成功、一个 `null`，版本只递增一次。
- T4：`23503 / cart_item_cart_store_tenant_fk`。
- T5：`23514 / cart_item_unit_amount_minor_check`。
- T6：consumed/expired/cancelled Quote 通过 `CartService.create` 被拒绝，并断言未生成购物车。
- T7：先 Cart 创建成功，再 `QuoteService.revokeAccess`，最后 `QuoteService.consumeQuote` 被拒且订单数不变。
- T10：`CartService.checkoutInput` 真实调用，断言无订单新增、输出不含 orderId/payment 字段。
- T11：admin catalog 断言 `gcos_app.rolsuper=false` 与 `rolbypassrls=false`；跨租户 UPDATE/DELETE 对 cart 与 cart_item 均 0 行。

### 3.4 T8/T9 N/A 依据

冻结 `infrastructure/db/0014_cart.sql` 只创建 `cart` / `cart_item` 表、复合 FK、CHECK、唯一索引、ENABLE+FORCE RLS 与 policy；全文没有 `CREATE TRIGGER`。历史报告 `20_..._REPORT.md` §8、`24_..._REPORT.md` 与 `26I_..._PLAN.md` §8.1 均要求 T8/T9 标记 `NOT APPLICABLE (DB)`，不得伪造 trigger PASS。

因此本修复将两用例改为 `it.skip`，标题显式写明 N/A 原因，测试体为空。不得在后续执行轮次中解除这两项，除非创始人另行授权新增 trigger 并重新冻结 Migration。

---

## 四、静态验收结果

| 验收项 | 命令 / 方法 | 结果 |
|---|---|---|
| 修改前后 SHA | 从 BEFORE 快照与当前文件重算 SHA-256 | PASS，见第二节 |
| 完整差异 | 从 BEFORE 快照生成 `diff --git` 格式 unified diff | PASS，1,146 行 |
| TypeScript 类型检查 | `pnpm --filter @gcos/api typecheck` | EXIT 0，无错误 |
| 无 DB 单元测试 | vitest 运行 4 个测试文件，显式 unset `RUN_DB_TESTS`/`TEST_DATABASE_URL`/`APP_DB_PASSWORD` | 4 files / 91 tests PASS，EXIT 0 |
| Migration 账本校验 | `node scripts/verify-migration-ledger.mjs` | EXIT 0，34 migration files verified OK |
| Fail-Closed 静态审查 | 注释剥离后模式扫描 | 12/12 PASS |
| 未执行数据库操作 | 命令清单与门控检查 | PASS，无 psql/docker exec/Migration/T1–T12 |

无 DB 单元测试明细：

- `src/quote/quote.service.test.ts` — 26 PASS
- `src/cart/cart.service.test.ts` — 21 PASS
- `src/cart/cart.postgres.test.ts` — 15 PASS
- `src/db/test-db.config.test.ts` — 29 PASS（含新增冻结库名白名单正向用例）

单元测试 stderr 仅有一条 Vite CJS Node API 弃用提示，不影响退出码或测试结果。

---

## 五、T1–T12 修复覆盖矩阵

完整 CSV：`docs/recovery/post-zip-history/GCOS_MVP05_S2_T1_T12_HARNESS_REPAIR_COVERAGE_MATRIX.csv`。

| 用例 | 修复后形态 | 状态 |
|---|---|---|
| CART-T1 | 经 CartService 创建并验证同租户可见、跨租户 null | PLANNED |
| CART-T2 | 两独立客户端并发，唯一 active cart，23505/cart_active_buyer_uq | PLANNED |
| CART-T3 | 两独立客户端同 expectedVersion CAS，一胜一空 | PLANNED |
| CART-T4 | 23503/cart_item_cart_store_tenant_fk | PLANNED |
| CART-T5 | 23514/cart_item_unit_amount_minor_check | PLANNED |
| CART-T6 | consumed/expired/cancelled Quote 经业务服务拒绝 | PLANNED |
| CART-T7 | revokeAccess 后 finalize 被拒且订单数不变 | PLANNED |
| CART-T8 | `NOT APPLICABLE (DB)`，`it.skip`，无 DB 写入 | N/A |
| CART-T9 | `NOT APPLICABLE (DB trigger)`，`it.skip`，无 DB 写入 | N/A |
| CART-T10 | checkoutInput 只读服务路径，订单数不变 | PLANNED |
| CART-T11 | 角色属性 + cart/cart_item UPDATE/DELETE RLS | PLANNED |
| CART-T12 | 23514 约束断言 + 金额未变化 | PLANNED |

`PLANNED` 表示测试代码与计划已就绪，**不表示已执行或已 PASS**。

---

## 六、未解决问题与风险

1. 本轮没有连接真实数据库，所有 SQLSTATE、约束名、fixture 顺序、订单副作用与清理结果尚未实证；执行轮次必须记录真实结果，不得把静态 PASS 当作运行态 PASS。
2. `database.module.ts` 的生产连接 helper 仍保留原有默认回退；本任务范围仅限测试连接路径，未改动该生产 helper。后续如要移除，应另行授权。
3. T8/T9 继续 N/A；任何 trigger PASS 都需要新 Migration 与重新冻结。
4. 清理使用 `SET LOCAL session_replication_role='replica'` 绕过 quote/fee_line 不可变触发器，仅用于删除本轮 fixture；执行轮次须确认 admin 角色具备该权限并保留清理日志。
5. F-11 的 Markdown 账本是 SQL 冻结控制文件的派生只读视图；若 SQL 控制文件变化，必须重新派生，不得手工改哈希。
6. `RUN_DB_TESTS` 与数据库环境变量在本次验收中显式 unset，未开闸。

---

## 七、T1–T12 后续执行前置条件清单

实际执行必须等待创始人另行书面批准，且至少满足：

1. 冻结文件 SHA 与本报告一致；Migration 0014a/0014/0015 未漂移。
2. 容器 `gcos-mvp05-s2-pg16-test`、库 `gcos_mvp05_s2_test`、PG 16.6 身份重新只读核验通过；G12-003 冻结状态未被改写。
3. 显式设置 `RUN_DB_TESTS=1`、`TEST_DATABASE_URL`（库名必须为 `gcos_mvp05_s2_test`）、`APP_DB_PASSWORD`；fail-closed 配置必须通过。
4. 测试期间独占该一次性库，不并发运行其他会重置共享表的测试套件。
5. 执行前对一次性库做逻辑备份或快照；失败时按快照恢复，不自动重建容器/卷。
6. 按 `CART-T1` 至 `CART-T12` 顺序执行；T8/T9 保持 N/A；不跳过前置、不重试失败用例。
7. 每个用例后执行精确清理与残留计数；发现白名单外写入立即停止。
8. 完整保存 stdout/stderr、退出码、时间、SQLSTATE、约束名和脱敏日志。
9. 不切换 CartModule、不修改支付 Provider/Mock/Live 配置、不连接生产环境。

---

## 八、证据文件

| 类型 | 路径 |
|---|---|
| 本报告 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_T1_T12_TEST_HARNESS_REPAIR_REPORT.md` |
| 修改前 SHA | `docs/recovery/post-zip-history/GCOS_MVP05_S2_T1_T12_HARNESS_REPAIR_BEFORE_SHA256.csv` |
| 修改后 SHA | `docs/recovery/post-zip-history/GCOS_MVP05_S2_T1_T12_HARNESS_REPAIR_AFTER_SHA256.csv` |
| 完整差异 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_T1_T12_HARNESS_REPAIR.diff` |
| Fail-Closed 审查 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_T1_T12_HARNESS_REPAIR_FAIL_CLOSED_REVIEW.txt` |
| 覆盖矩阵 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_T1_T12_HARNESS_REPAIR_COVERAGE_MATRIX.csv` |
| 类型检查 stdout/stderr | `docs/recovery/post-zip-history/GCOS_MVP05_S2_T1_T12_HARNESS_REPAIR_TYPECHECK.stdout.txt` / `.stderr.txt` |
| 单元测试 stdout/stderr | `docs/recovery/post-zip-history/GCOS_MVP05_S2_T1_T12_HARNESS_REPAIR_UNITTESTS.stdout.txt` / `.stderr.txt` |
| 账本校验 stdout/stderr | `docs/recovery/post-zip-history/GCOS_MVP05_S2_T1_T12_HARNESS_REPAIR_LEDGER_VERIFY.stdout.txt` / `.stderr.txt` |
| 无 DB 执行声明 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_T1_T12_HARNESS_REPAIR_NO_DB_EXECUTION.txt` |
| 派生账本视图 | `docs/MIGRATION_EXECUTION_LEDGER.md` |
| SHA-256 清单 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_T1_T12_TEST_HARNESS_REPAIR_SHA256.csv` |

---

最终状态：**HARNESS REPAIR COMPLETE / STATIC VALIDATION PASS / T1–T12 NOT EXECUTED**

完成后立即停止，等待创始人下一阶段授权。
