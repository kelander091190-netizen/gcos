# GCOS MVP-05 S2 — Fixture 故障修复与残留调查报告

- 报告文件：`docs/recovery/post-zip-history/GCOS_MVP05_S2_T1_T12_FIXTURE_REPAIR_REPORT.md`
- 任务编号：`GCOS-MVP05-S2-T1-T12-FIXTURE-REPAIR-002`
- 任务类型：AUTHORIZED TEST FIXTURE SOURCE REPAIR + READ-ONLY RESIDUAL INVESTIGATION
- 授权状态：APPROVED（创始人任务书明确授权源码修复 + 只读残留调查）
- 执行日期：2026-11-29（17:48 – 18:00 +0800）
- 最终状态：**HARNESS REPAIR PASS / STATIC VALIDATION PASS / USD RESIDUAL INVESTIGATION PASS / USD RESIDUAL CLEANUP NOT EXECUTED / T1–T12 NOT EXECUTED**

> 本任务只修复测试 Fixture 源码并对既有 USD 残留做只读调查。未执行任何 T1–T12、未清理 USD 残留、未执行 Migration、未修改冻结 DB 约束/G12/权限/RLS/Policy/Trigger、未切换 CartModule、未连接生产或支付 Provider。静态 PASS 不代表 PostgreSQL 集成测试通过。

---

## 一、背景与故障根因（来自已-approved 执行任务 GCOS-MVP05-S2-T1-T12-POSTGRES-INTEGRATION-EXECUTION-001）

- CART-T1 在 `seedFixtures()` 的 `INSERT INTO store` 阶段失败：SQLSTATE `23505`，约束 `store_tenant_active_uq`，detail `Key (tenant_id)=(…) already exists.`。
- 冻结定义（`infrastructure/db/0002_store.sql:29`）：`CREATE UNIQUE INDEX store_tenant_active_uq ON store (tenant_id) WHERE deleted_at IS NULL;` —— 即 **每租户仅一个 ACTIVE store**，而非每租户仅一个 store。
- 旧 Fixture 在同一 tenantA 下插入两个 `deleted_at IS NULL` 的 store（storeA + storeOther），违反该索引。
- 旧 `ensureApprovedCurrency()` 在 BEGIN 之前用 pool 直接插入 USD 并自动提交；种子事务随后 ROLLBACK，USD 行残留，且 `currencyInserted` 因异常未回传导致清理未删除它。
- 本任务在不削弱任何冻结约束的前提下修复上述缺陷。

---

## 二、允许的源码修复 — 实施明细

修改文件（仅两个测试源码文件）：

| 文件 | 修改前 SHA-256 | 修改后 SHA-256 | 字节/行（前→后） |
|---|---|---|---|
| `apps/api/src/cart/cart.postgres.integration.harness.ts` | `64486c22383c64d4f90512c986fb33c0cfe245c26a351766e1cd6ad520d9285e` | `083873ff800745f44aa349b35d7590b6292607ef5cd1aa1fe0340e1360fcada0` | 14,047/412 → 18,490/516 |
| `apps/api/src/cart/cart.postgres.integration.test.ts` | `6aa96708bb4275d8433611b99f9b6b81df0b85abf90f8b555cfe1c23f8dbf071` | `ded1ac760d399b3f6748c28a3dead01db159fb09bf21a56f24c4a27fcf54945d` | 13,448/370 → 15,312/408 |

修改前文件取自收尾备份 `GCOS_BACKUP_20261129_174421`（执行 T1–T12 前创建），已验证 SHA 与冻结值逐字一致；备份内副本已复制为 `GCOS_MVP05_S2_T1_T12_FIXTURE_REPAIR_EVIDENCE/BEFORE/...` 作为 diff 基线。

### 2.1 同一租户不再创建两个 active store

- `seedFixtures()` 的 store 插入改为显式 `deleted_at` 列：
  - storeA → tenantA，`deleted_at NULL`（active）
  - storeOther → tenantA，`deleted_at now()`（archived）
  - storeB → tenantB，`deleted_at NULL`（active）
- 依据冻结的部分唯一索引，archived store 不占用 active 名额；**未修改 `store_tenant_active_uq` 或任何约束**。

### 2.2 重新设计 CART-T4 跨 Store/Tenant 约束场景

- 新增前置断言：tenantA 的 active store 数 `= 1`（证明冻结约束未被削弱）；storeOther 存在且 `deleted_at IS NOT NULL`（证明是合法 archived store）。
- 保留原精确断言：向 cartA（anchored to storeA）插入引用 storeOther 产品的 cart_item，期望 `23503 / cart_item_cart_store_tenant_fk`。冻结外键链 `cart_item_cart_store_tenant_fk(cart_id,store_id,tenant_id)→cart(id,store_id,tenant_id)` 未改动。
- name_snapshot 由 `other-store-product` 改为 `archived-store-product`（语义精确化）。

### 2.3 ensureApprovedCurrency 纳入主事务

- 函数签名改为接受事务 client（`{ query }`），在 `seedFixtures` 的 `BEGIN` 之后、同一 PoolClient 上调用；删除 pool 层 `ensureApprovedCurrency(admin, …)` 调用。
- 因此 USD INSERT 与其余 Fixture 在同一原子事务内，失败时随 ROLLBACK 一并撤销，不再产生事务外残留。

### 2.4 异常路径与清理状态回传

- `seedFixtures` catch 中确定性地 `ROLLBACK`（连接池丢失时吞掉二次错误以保留原始错误），随后 `throw error` 原样上抛，调用方可精确判定失败。
- `beforeEach` 中 `currencyInserted` 先置 false，再接收返回值；失败时不会沿用上一用例的陈旧标志。

### 2.5 播种失败后的残留检测

- 新增导出 `detectFixtureResidual(admin, ids)`：只读、按本轮精确 ID（app_user/tenant/store/product/quote/cart/cart_item）与 `created_by=ids.userA` 的 USD 行统计残留。
- `beforeEach` 捕获播种异常后调用该函数，打印 `FIXTURE_SEED_FAILURE residual …` 与 `nonzero=[…]` 证据，再上抛原错误。原子回滚成功时所有计数应为 0。

### 2.6 cleanupFixtures 精确 ID 隔离强化

- 新增 `assertFixtureIds(ids)`：所有 ID 必须为 26 位 Crockford ULID 且互不重复；在 `seedFixtures`、`detectFixtureResidual`、`cleanupFixtures` 三处调用，畸形/部分构造的 ID 集在写入或清理前 fail-closed。
- USD 清理从 `DELETE FROM approved_currency WHERE code='USD'` 收紧为 `… AND created_by=$1`（仅本轮 userA 创建的行），避免误删非本轮数据。
- `session_replication_role='replica'` 仍仅在清理事务中以 `SET LOCAL` 使用一处，不进入断言或业务操作。
- T8/T9 保持 `it.skip` N/A；RUN_DB_TESTS=1 门控、fail-closed `loadTestDbConfig()` 均未改动。

---

## 三、静态验收（全部 PASS）

| 项目 | 结果 | 证据 |
|---|---|---|
| 修改前/后 SHA-256 | 已记录并核对 | 第二节表格 |
| 完整 Diff | 264 行 unified diff，SHA `c3a950c9…` | `FIXTURE_REPAIR.diff` |
| TypeScript 类型检查 | EXIT 0，stdout/stderr 空 | `TYPECHECK.*` |
| 无数据库单元测试 | 4 files / 91 tests PASS，EXIT 0（显式 unset DB 环境变量） | `UNITTESTS.*` |
| Fixture 事务原子性审查 | PASS（20/20 静态检查） | `STATIC_REVIEW.txt` |
| 异常路径回滚审查 | PASS（ROLLBACK + 原样上抛 + 残留检测） | `STATIC_REVIEW.txt` |
| T1/T4 Fixture 场景审查 | PASS（同租户 1 active store；T4  FK 断言与冻结约束不变） | `STATIC_REVIEW.txt` |
| USD 残留只读调查证据 | PASS（见第四节） | `USD_*` 证据 |

静态检查 20 项全部 PASS（`STATIC_REVIEW.txt`，SHA `05bed632…`）。首轮两项假阴性已复核更正：`assertFixtureIds(ids)` 实际为 3 处调用（seed/detect/cleanup，符合预期）；`TRUNCATE/CASCADE` 仅出现在注释中，剥离注释后无可执行语句。未因假阴性修改源码。

---

## 四、USD 残留只读调查（PASS）

严格只读（全程 `BEGIN READ ONLY` / `pg_restore -l` / `pg_restore -f -`，无 DELETE/UPDATE/INSERT）：

### 4.1 行状态

| 字段 | 实测 |
|---|---|
| code | `USD` |
| created_at | `2026-11-29 09:42:11.7088+00`（= 17:42:11.7088 +0800） |
| created_by | `01M8KAXYZATZKY25RVVVQJRM26`（CHAR(26)、长度 26、ULID 正则匹配） |
| revoked_at | 空 |
| xid | 774 |
| approved_currency 总行数 | 1 |

### 4.2 引用关系

`quote.pricing/display/transaction/settlement_currency='USD'`、`product.pricing_currency='USD'`、`cart_item.pricing_currency='USD'`、`fee_line.currency='USD'` **全部为 0**。`quote_pricing_approved_fk` 等以 approved_currency 为目标的 FK 无任何行引用该行。

### 4.3 ULID 与实际记录核对

`created_by` ULID 解码时间 `2026-11-29T09:42:11.690Z`（17:42:11.690 +0800），与 DB `created_at`（09:42:11.7088Z）相差约 19ms，与失败用例 tenant_id `01M8KAXYZAV8S02P8SF2XZ1TJP` 解码时间完全一致（同一毫秒生成的 run fixture）。确认该行由失败的 CART-T1 播种创建。

### 4.4 备份中记录状态

执行前一次性逻辑备份 `pre_T1T12_20261129_174032.dump`（20:32 前、测试运行前生成）中 `approved_currency` 的 `TABLE DATA` 段为**空**（`COPY … FROM stdin;` 后立即 `\.`），证明测试执行前该表无任何行，USD 行是执行期间新增的残留。

### 4.5 安全清理条件结论

具备安全清理条件：
1. 该行非冻结基线数据（备份证实执行前不存在）；
2. 无任何表引用它（引用计数全 0）；
3. 创建者为本轮 run 的 ULID，时间戳与失败用例精确对应；
4. 执行前备份可用于恢复核验；
5. 本轮其他 Fixture（user/tenant/store/quote/cart）残留均为 0，仅此 1 行。

**但本任务明确禁止清理，故未执行 DELETE。** 建议创始人后续授权中以 `DELETE FROM approved_currency WHERE code='USD' AND created_by='01M8KAXYZATZKY25RVVVQJRM26'` 精确清理，并在清理前后留存只读快照。

### 4.6 只读调查中的作者错误

首次调查 SQL 误用不存在的 `quote_fee.currency_code`；`ON_ERROR_STOP` 在只读事务中于 COMMIT 前中止，未产生任何写入，原始 stderr 保存为 `USD_INVESTIGATION_AUTHOR_ERROR.txt`。改用正确的 `fee_line.currency` 后调查 EXIT 0、stderr 空。该错误为查询作者错误，不是数据异常。

### 4.7 数据库状态完整性（本轮只读调查期间）

停止点 Catalog 快照 515 行，对执行前快照 `diff -u` EXIT 0、0 行差异；容器 `7078212b…` 仍 running/healthy/ExitCode 0。本任务未改变任何数据库结构或状态。

---

## 五、最终状态（按任务书第六节逐项区分）

| 状态项 | 结论 |
|---|---|
| HARNESS REPAIR | **PASS** — 两项源码修复完成，冻结约束未削弱 |
| STATIC VALIDATION | **PASS** — typecheck EXIT 0；4 files/91 tests PASS；20/20 静态审查 |
| USD RESIDUAL INVESTIGATION | **PASS** — 行状态/引用/ULID/备份四方面证据齐全，具备安全清理条件 |
| USD RESIDUAL CLEANUP | **NOT EXECUTED** — 任务明确禁止，未清理 |
| T1–T12 | **NOT EXECUTED** — 本任务禁止执行测试 |
| DATABASE STATE | 未变化（结构 diff 0；USD 1 行残留保持原样） |

**完成后立即停止，等待创始人下一阶段授权。**

---

## 六、证据文件清单

| 类型 | 路径（相对 `docs/recovery/post-zip-history/`） |
|---|---|
| 本报告 | `GCOS_MVP05_S2_T1_T12_FIXTURE_REPAIR_REPORT.md` |
| 修改前快照 | `GCOS_MVP05_S2_T1_T12_FIXTURE_REPAIR_EVIDENCE/BEFORE/apps/api/src/cart/*.ts` |
| 完整 diff | `GCOS_MVP05_S2_T1_T12_FIXTURE_REPAIR_EVIDENCE/FIXTURE_REPAIR.diff` |
| 静态审查 | `GCOS_MVP05_S2_T1_T12_FIXTURE_REPAIR_EVIDENCE/STATIC_REVIEW.txt` |
| typecheck | `GCOS_MVP05_S2_T1_T12_FIXTURE_REPAIR_EVIDENCE/TYPECHECK.stdout.txt` / `.stderr.txt` |
| 单元测试 | `GCOS_MVP05_S2_T1_T12_FIXTURE_REPAIR_EVIDENCE/UNITTESTS.stdout.txt` / `.stderr.txt` |
| USD 只读调查 | `GCOS_MVP05_S2_T1_T12_FIXTURE_REPAIR_EVIDENCE/USD_INVESTIGATION.stdout.txt` / `.stderr.txt` / `_AUTHOR_ERROR.txt` |
| USD 备份核对 | `GCOS_MVP05_S2_T1_T12_FIXTURE_REPAIR_EVIDENCE/USD_BACKUP_TOC.txt` / `USD_BACKUP_DATA.sql` / `.stderr.txt` |
| USD ULID 解码 | `GCOS_MVP05_S2_T1_T12_FIXTURE_REPAIR_EVIDENCE/USD_ULID_DECODE.txt` |
| 数据库状态对照 | `GCOS_MVP05_S2_T1_T12_FIXTURE_REPAIR_EVIDENCE/STOP_POST_SNAPSHOT.stdout.txt` / `.diff.txt` |
| SHA-256 清单 | `GCOS_MVP05_S2_T1_T12_FIXTURE_REPAIR_EVIDENCE/SHA256_MANIFEST.txt` |

---

## 七、收尾永久备份

按 `GCOS-PERMANENT-BACKUP-POLICY-001` 执行非破坏性全量备份：

| 项目 | 结果 |
|---|---|
| Backup ID | `GCOS_BACKUP_20261129_175659` |
| 路径 | `<BACKUP_ROOT>\GCOS_BACKUP_20261129_175659` |
| 文件数 / 字节 / ZIP | 3,832 / 265,629,539 / 13 |
| CRC | PASS |
| 恢复抽样 | 12/12 验证通过，mismatches 0 |
| 缺失文件 | 0 |
| Prune | SKIPPED / NON_DESTRUCTIVE，deleted 0，managed_count 52 |
| 备份后 verify | PASS — checked 3,832，mismatches 0，generated 7/7，关键文件全部存在 |

未删除任何历史备份；`<BACKUP_ROOT>` 中非本备份系统创建的文件未改动。证据见 `BACKUP.stdout.txt` / `BACKUP_VERIFY.stdout.txt`。
