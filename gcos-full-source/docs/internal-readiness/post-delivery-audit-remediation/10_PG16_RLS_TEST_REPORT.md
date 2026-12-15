# 10_PG16_RLS_TEST_REPORT.md

- 任务：`GCOS-PHASE-E-INTEGRATION-REGRESSION-AND-DELIVERY-001`
- 对应审计项：审计项 2（P1）——"FeeSnapshot PG 测试未证明 `gcos_app` 实际角色下的 RLS 隔离"
- 证据：`evidence/ev_pg16_rls_gate_open.log`、`ev_pg16_catalog.log`、`ev_api_money_and_fees_tests.log`、`ev_cleanup.log`、`ev_chains_result.json`
- 关联：整改实现见 `02_BACKEND_IMPLEMENTATION_REPORT.md` §2 与 `05_FEE_SNAPSHOT_RLS_REPORT.md`

---

## 1. 结论

在隔离 PostgreSQL 16.6 的 scratch 库上，以**真实 `gcos_app` 角色**（`rolbypassrls = f`、`rolsuper = f`）连接**真实 0052 FORCE RLS 策略** `fee_snapshot_scope_isolation`，通过 `PostgresFeeSnapshotAdapter` 真实代码路径（`withTenant()` 参数化 `set_config('app.tenant_id', $1, true)`）运行 12 个集成用例：**12/12 PASS**，退出码 0；psql 目录级复核证实角色属性、FORCE RLS、策略定义与最小权限授权；测试后表中 0 行残留；验证结束后 scratch 库已 drop、两个本次专用容器已删除，其他容器未触碰。

## 2. 运行环境（隔离、非生产、非账本）

| 项目 | 值 | 来源 |
|---|---|---|
| 容器 | `gcos-fee-rls-verify-pg16`（镜像 `postgres:16.6`，仅监听 `127.0.0.1:55434`，管理员 `migadmin`，开发口令；不复用生产凭据） | `01_PRE_EXECUTION_BASELINE.md` §5；`ev_pg16_catalog.log` |
| 服务端版本 | `PostgreSQL 16.6 (Debian 16.6-1.pgdg120+1) on x86_64-pc-linux-gnu` | `ev_pg16_catalog.log` |
| Scratch 库 | `gcos_fee_snapshot_rls_verify_001`；按仓库排序规则应用 57 个 UP 迁移，**57/57 成功、0 失败**；未写权威迁移账本 | `01_PRE_EXECUTION_BASELINE.md` §5；准备脚本 `/e/tmp/fee_rls_scratch_prepare2.sh`（临时脚本，未入库） |
| 应用角色 | `gcos_app`：`rolsuper=f`、`rolbypassrls=f`、`rolcanlogin=t` | `ev_pg16_catalog.log` |
| 管理员角色 | `migadmin`：`rolsuper=t`、`rolbypassrls=t`（仅用于建库/迁移/夹具/目录复核，**不用于 RLS 证明**） | 同上 |
| 其他角色 | `gcos_test_app`：`rolsuper=f`、`rolbypassrls=f`、`rolcanlogin=f` | 同上 |
| 迁移文件 | 未修改任何迁移；`infrastructure/db` 119 个 `.sql` 摘要 `e288d18a…50e` 与基线一致 | `ev_regression_previous_delivery.log` R7d |
| 默认持久化模式 | 未改动，仍为 `memory`；`postgres` 仅在本次测试进程内以环境变量临时 opt-in | `ev_api_money_and_fees_tests.log`（`fee-snapshot-persistence-mode` 5/5） |

## 3. 被测对象与真实调用路径

```
测试 (fee-snapshot-persistence.test.ts)
  └─ new PostgresFeeSnapshotAdapter(new Pool({ user: 'gcos_app', password: APP_DB_PASSWORD, ... }))
        ├─ save(input)             → requireTenantId(input.tenantId) → withTenant(pool, { tenantId }, c => c.query(INSERT ...))
        ├─ getBySnapshotKey(tenantId, key) → requireTenantId → withTenant(...) → SELECT
        └─ listByOrder(tenantId, orderId)  → requireTenantId → withTenant(...) → SELECT
withTenant (apps/api/src/db/database.module.ts，未改动)
  connect() → BEGIN → SELECT set_config('app.tenant_id', $1, true) → fn(client) → COMMIT / ROLLBACK → finally release()
```

- `apps/api/src/fees/postgres-fee-snapshot.adapter.ts`（`02ac7da718917c30`）内**无** `this.pool.query` / `pool.query` 直连（`ev_regression_previous_delivery.log` R4c：0 matches）。
- SQL 文本、表名、列名、幂等键、`owner_scope='TENANT'`、`fact_label=INTERNAL_SIMULATION_OBSERVATION_ONLY` 均未改。
- 适配器单元测试（FakePool 仅暴露 `connect()`，`pool.query` 为抛错哨兵）9/9 PASS：断言 `BEGIN → set_config('app.tenant_id', … , true) → SQL → COMMIT` 顺序、异常 `ROLLBACK`、`release()` 必调、`tenantId` 缺失/非法时不 `connect()`。

## 4. 数据库端真实策略与授权（psql 目录实测）

原始输出：`evidence/ev_pg16_catalog.log`（11:07:19Z–11:07:20Z，EVIDENCE_EXIT=0）。

### 4.1 表级 RLS 标志

| relname | relrowsecurity | relforcerowsecurity | owner |
|---|---|---|---|
| `fee_snapshot` | **t** | **t** | `migadmin` |

`FORCE ROW LEVEL SECURITY` 意味着即使表 owner 也受策略约束；应用角色 `gcos_app` 既非 owner 也无 `BYPASSRLS`。

### 4.2 策略 `fee_snapshot_scope_isolation`（PERMISSIVE, ALL，USING 与 WITH CHECK 同式）

```sql
(owner_scope = 'TENANT' AND tenant_id = public.gcos_tenant_id())
OR
(owner_scope = 'PLATFORM'
 AND current_setting('app.platform_ops_scope', true) = '1'
 AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL)
```

- 适配器只写 `owner_scope='TENANT'`，故读写都只可能命中第一分支（`tenant_id = gcos_tenant_id()`，后者读取事务本地 `app.tenant_id`）。
- `PLATFORM` 分支需同时设置 `app.platform_ops_scope='1'` 与 `app.platform_actor_id`；本适配器不设置，不可能被误用。

### 4.3 授权（最小权限）

| grantee | privilege_type |
|---|---|
| `gcos_app` | `SELECT`、`INSERT`（**仅此两项**） |
| `migadmin` | DELETE/INSERT/REFERENCES/SELECT/TRIGGER/TRUNCATE/UPDATE（owner） |
| `PUBLIC` / `gcos_test_app` | 无（`REVOKE ALL ... FROM PUBLIC, gcos_test_app`，0052 第 110 行） |

### 4.4 直接探针（psql，`gcos_app` 连接，不设租户 GUC）

| 探针 | 结果 |
|---|---|
| `SELECT current_user, current_setting('app.tenant_id', true), count(*) FROM fee_snapshot` | `gcos_app`，GUC 为空，`rows_visible_without_tenant_context = 0`（fail-closed，看不到任何行） |
| `UPDATE public.fee_snapshot SET currency='USD' WHERE true` | `ERROR: permission denied for table fee_snapshot`（42501，`UPDATE_PROBE_RC=1`） |
| `DELETE FROM public.fee_snapshot WHERE true` | `ERROR: permission denied for table fee_snapshot`（42501，`DELETE_PROBE_RC=1`） |

## 5. 集成测试用例与结果（门控开启）

### 5.1 门控与执行

- 双门控：`FEE_SNAPSHOT_PERSISTENCE_MODE=postgres` **且** `FEE_SNAPSHOT_PG_RUNTIME=1`；否则 `describe.skip`（SKIP 不计 PASS）。门控开启但缺少环境变量/表时 setup 抛错 fail-closed，不静默跳过。
- 运行环境变量（值由进程环境注入，日志中口令已脱敏）：`FEE_SNAPSHOT_PG_DATABASE=gcos_fee_snapshot_rls_verify_001`、`FEE_SNAPSHOT_PG_HOST=127.0.0.1`、`FEE_SNAPSHOT_PG_PORT=55434`、`APP_DB_PASSWORD`（gcos_app）、`FEE_SNAPSHOT_PG_ADMIN_USER=migadmin`、`FEE_SNAPSHOT_PG_ADMIN_PASSWORD`。
- 命令（经包装脚本，见 `ev_pg16_rls_gate_open.log` 头）：`pnpm --filter @gcos/api exec vitest run src/fees/fee-snapshot-persistence.test.ts`
- 结果（11:07:16Z–11:07:19Z，**EVIDENCE_EXIT=0**）：

```
 ✓ src/fees/fee-snapshot-persistence.test.ts (12 tests) 136ms
 Test Files  1 passed (1)
      Tests  12 passed (12)
```

### 5.2 逐步断言

| # | 用例标题（原文） | 证明内容 | 结果 |
|---|---|---|---|
| 01 | connects as gcos_app without bypassrls against a FORCE RLS policy | 池中连接 `current_user=gcos_app`、`rolbypassrls=f`、表 `relforcerowsecurity=t` | ✓ |
| 02 | fixture tenants are legal ULIDs and are owned by fixture users | 夹具租户/用户为合法 ULID 且归属正确 | ✓ |
| 03 | saves a snapshot and reads it back with the INTERNAL_SIMULATION fact label | 真实 INSERT + SELECT，`fact_label` 不变 | ✓ |
| 04 | replay of the same snapshotKey is idempotent (still exactly one row) | 幂等键重放不产生第二行 | ✓ |
| 05 | read isolation: tenant A sees only its own rows, tenant B sees only its own | 同库内 A/B 各只读到自己行 | ✓ |
| 06 | tenant B cannot fetch tenant A snapshot by key (RLS, not just a WHERE clause) | 跨租户按 key 取回 `null`（RLS 层隔离） | ✓ |
| 07 | forging another tenant_id on INSERT is rejected by RLS WITH CHECK (42501) | 伪造 `tenant_id` 写入被 WITH CHECK 拒绝 42501 且事务回滚 | ✓ |
| 08 | gcos_app has no UPDATE/DELETE on fee_snapshot (42501 permission denied) | 应用角色无 UPDATE/DELETE 权限 | ✓ |
| 09 | fails closed without a tenant context (adapter rejects; raw read sees nothing) | 无租户上下文：适配器抛 `FEE_SNAPSHOT_TENANT_CONTEXT_REQUIRED`；裸查 0 行 | ✓ |
| 10 | rejects malformed tenant ids before touching the database | 非法租户 ID 在连接数据库前被拒 | ✓ |
| 11 | rolls back the whole transaction when the callback throws (0 rows remain) | 回调抛错整体 ROLLBACK，0 行残留 | ✓ |
| 12 | a max:1 pool reuses one connection without leaking tenant context | `max:1` 连接复用下租户 GUC 不串租户（LOCAL 生效域） | ✓ |

每步的运行标签使用 `RUN_TAG=p1rls-<timestamp>`，夹具租户固定 ULID：`TENANT_A=01J0000000000000000000A001`、`TENANT_B=01J0000000000000000000B002`、`USER_A=01J0000000000000000000C003`、`USER_B=01J0000000000000000000D004`。

## 6. 清理记录

原始输出：`evidence/ev_cleanup.log`（11:18:50Z–11:18:53Z，EVIDENCE_EXIT=0）。

| 步骤 | 实测 |
|---|---|
| 清理前 scratch 库行数（管理员查看） | `tenant=4`、`app_user=4`、`store=2`、`product=2`、`file_object=2`、`product_category_policy=6`、**`fee_snapshot=0`**（12 个 RLS 用例未留任何行；其余行来自链路 A/B 验收中真实 API 的注册/建店/建商品/夹具） |
| 终止会话 | `pg_terminate_backend` 返回 0 行（API 进程已先停止，无残留连接） |
| Drop | `DROP DATABASE IF EXISTS gcos_fee_snapshot_rls_verify_001 WITH (FORCE);` → `DROP DATABASE`，`DROP_RC=0` |
| 复核库已不存在 | `SELECT count(*) FROM pg_database WHERE datname='…'` → `0`；剩余库仅 `postgres`、`template0`、`template1` |
| 删除专用容器 | `docker rm -f gcos-fee-rls-verify-pg16 gcos-phaseE-redis` → 输出两个容器名，`RM_RC=0` |
| 其他容器（未触碰） | `gcos-phase33-migverify-pg16 (Exited 255)`、`gcos-migverify-pg16 (Exited 255)`、`gcos-rt-redis (Up 23h, 127.0.0.1:16379)`、`gcos-mvp05-s2-pg16-test (Up 23h healthy, 127.0.0.1:55432)` 与清理前一致 |
| 端口复核 | 3103 / 3104 / 55434 / 16380 均无监听（`NO_PHASE_E_LISTENERS`） |

未清理项说明：`/e/tmp/` 下与本次验证相关的临时包装脚本（`pg16_gate_run.sh` 等，含本地开发口令）仅存在于工作区外临时目录，不在仓库、不在交付提交中；未修改共享容器 `gcos-mvp05-s2-pg16-test` 与 `gcos-rt-redis`。

## 7. 边界与未覆盖

1. 本报告证明的是**隔离 scratch 库中 0052 迁移后的真实 RLS 行为**；不证明生产库已执行 0052（0052 仍为 FILE_CREATION_ONLY/未注册账本，属授权项，未变）。
2. 测试使用 `describe` 级真实连接，未模拟任何数据库行为；唯一非真实对象是 scratch 库本身（一次性）。
3. `gcos_test_app` 为无登录权限的兼容角色，仅被迁移前置检查引用，不参与本测试。
4. 默认持久化模式仍为 `memory`，未因本测试改变；`postgres` 模式仅测试进程内临时启用。
