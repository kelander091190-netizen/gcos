# 05_FEE_SNAPSHOT_RLS_REPORT.md

- 任务：`GCOS-PHASE-E-INTEGRATION-REGRESSION-AND-DELIVERY-001`
- 审计项：FeeSnapshot PostgreSQL Adapter 直接 `pool.query()` 绕过租户事务 / RLS 上下文（P1）
- 涉及文件：
  - `apps/api/src/fees/postgres-fee-snapshot.adapter.ts`（`02ac7da718917c30`）
  - `apps/api/src/fees/fee-snapshot.adapter.test.ts`（`d1c23e94efa7675e`）
  - `apps/api/src/fees/fee-snapshot-persistence.test.ts`（`92f4286166a40ad6`）

---

## 1. 缺陷与根因

整改前，`PostgresFeeSnapshotAdapter` 的 `save()` / `getBySnapshotKey()` / `list()` 三处直接调用 `this.pool.query(...)`（原文件 L71/L103/L114），**没有进入任何租户事务**，也没有写入 `app.tenant_id`。在 0052 的 FORCE RLS 策略下：

- 租户行（`owner_scope='TENANT' AND tenant_id = public.gcos_tenant_id()`）因 `public.gcos_tenant_id()` 为 NULL 时所有写入被 RLS 拒绝（或读返回 0 行）；
- 适配器无法证明"当前操作属于哪个租户"，实际是否可见/可写完全取决于连接池里上一条语句遗留的会话状态——这正是审计要求的"所有数据库操作必须通过统一租户事务机制"所禁止的；
- 旧持久化测试用 `admin` 连接做跨租户验证，admin 具有 BYPASSRLS，**不能**证明 `gcos_app` 应用角色下的 RLS 隔离。

## 2. 修复方案（已实施）

1. `import { DATABASE_POOL, withTenant } from '../db/database.module'` 与 `import { isUlid } from '@gcos/shared'`。
2. 新增私有 `requireTenantId(tenantId: string | null): string`：
   - 非字符串或 `!isUlid(tenantId)` → `throw new Error('FEE_SNAPSHOT_TENANT_CONTEXT_REQUIRED')`；
   - 不提供平台范围分支、不复用管理员连接、不接受 `null`；失败发生在获取连接之前（未执行任何 SQL）。
3. `save()` / `getBySnapshotKey()` / `list()` 三个方法全部改为：

```ts
const tenantId = this.requireTenantId(...);
return withTenant(this.pool, { tenantId }, async (client) => { ... client.query(...) ... });
```

`withTenant()`（`apps/api/src/db/database.module.ts`）在**单个连接的事务内**执行 `BEGIN` + `SELECT set_config('app.tenant_id', $1, true)`（`is_local=true`，参数化，值不拼入 SQL 字符串）；`COMMIT`/`ROLLBACK` 后 GUC 自动失效，`finally` 中 `release()`，因此连接归还池后不会遗留上一个租户的上下文。用户上下文 `app.user_id` 仅在 `withAuthenticatedTenant` 写入，本适配器只绑定租户。

4. 保留原始 SQL 语义：`INSERT ... ON CONFLICT (snapshot_key) DO NOTHING RETURNING ...`（append-only 幂等）、`SELECT ... WHERE ... AND tenant_id IS NOT DISTINCT FROM $2`、`list` 原有过滤/排序/limit；`owner_scope` 恒为 `'TENANT'`。
5. 适配器内已无任何 `pool.query` 直连（grep 复核为 0 处）；无 UPDATE/DELETE 语句（append-only，由数据库权限进一步强制）。
6. 默认持久化模式不变：`fees.module.ts` 未改，默认仍为 `InMemoryFeeSnapshotAdapter`，仅在显式 `FEE_SNAPSHOT_PERSISTENCE_MODE=postgres` 时装配 PostgreSQL 适配器；未双写。

## 3. 单元测试（FakePool，不依赖数据库）

`fee-snapshot.adapter.test.ts` 重写 FakePool：提供 `connect()` 返回 FakeClient（拒绝直接 `pool.query`），记录 `BEGIN` / `set_config` / 业务 SQL / `COMMIT` / `ROLLBACK` / `release()`。断言覆盖：

- 走事务：BEGIN → `set_config('app.tenant_id', <ULID>, true)` 参数化 → INSERT → COMMIT → release；
- `ROLLBACK` 发生在业务查询异常时且连接仍 release；
- `tenantId=null`、`'not-a-ulid'` 直接 reject `FEE_SNAPSHOT_TENANT_CONTEXT_REQUIRED` 且未 connect；
- append-only SQL 不含 UPDATE/DELETE；大整数金额保持字符串读取；
- 9 个用例全部 PASS（详见 `evidence/ev_api_money_and_fees_tests.log`）。

## 4. 真实 gcos_app + 真实 RLS 集成套件（12 用例）

`fee-snapshot-persistence.test.ts` 重写要点：

- 双门控：仅当 `FEE_SNAPSHOT_PERSISTENCE_MODE=postgres` **且** `FEE_SNAPSHOT_PG_RUNTIME=1` 时 `describe`，否则 `describe.skip` 并在标题写明原因（SKIP 不计 PASS）；门控打开但缺少 env 时 setup 直接抛错 fail-closed。
- 被测对象是**真实 `PostgresFeeSnapshotAdapter` 实例**，业务连接使用真实应用角色 `gcos_app`（`appPool`），管理员连接（`migadmin`）仅作为夹具 seed/cleanup 断言旁证；不再使用 `SET ROLE`、不关闭 RLS、不修改 FORCE RLS/权限。
- 隔离环境：专用容器 `gcos-fee-rls-verify-pg16`（`postgres:16.6`，仅 `127.0.0.1:55434`），scratch 库 `gcos_fee_snapshot_rls_verify_001`（基线阶段按既有隔离契约应用 57/57 UP 迁移；`fee_snapshot` 存在、FORCE RLS=t、`gcos_app` bypassrls=f）。本轮未再执行任何 Migration SQL。

### 用例与结果（实测 12/12 PASS，原始输出：`evidence/ev_pg16_rls_gate_open.log`）

| # | 用例 | 验证点 | 结果 |
|---|---|---|---|
| 01 | 连接身份 | `current_user=gcos_app`、`gcos_app.rolbypassrls=f`、`fee_snapshot.relforcerowsecurity=t`、策略 `fee_snapshot_scope_isolation` 存在 | PASS |
| 02 | 夹具租户 | 2 个固定 ULID 租户/用户合法且归属正确（`isUlid` 断言） | PASS |
| 03 | 正常写入+读取 | 租户 A 经 Adapter `save` 后 `getBySnapshotKey` 读回，`factLabel='INTERNAL_SIMULATION_OBSERVATION_ONLY'` | PASS |
| 04 | 幂等与唯一约束 | 同 `snapshotKey` 重放 `duplicate=true`，表内仍仅 1 行 | PASS |
| 05 | 读隔离 | A 列表只见 A 的行；B 列表看不到 A 的行（全程 `gcos_app` + 真实 Adapter） | PASS |
| 06 | 跨租户按键读取 | B 下 `getBySnapshotKey(A 的 key)` → null；admin 旁证该行真实存在（确认是 RLS 而非 WHERE 过滤） | PASS |
| 07 | 跨租户伪造插入 | `withTenant(app,{tenantId:B})` 内 INSERT `tenant_id=A` → PostgreSQL 42501 row-level security 拒绝；事务回滚无残留、连接仍可用 | PASS |
| 08 | 跨租户/任意 UPDATE、DELETE | `gcos_app` 对 `fee_snapshot` 执行 UPDATE / DELETE 均 42501 permission denied，数据未变 | PASS |
| 09 | 无租户上下文 fail-closed | `save/list` 以 `tenantId=null` 调用 → reject `FEE_SNAPSHOT_TENANT_CONTEXT_REQUIRED` 且不落库；`gcos_app` 池事务外裸查 `count(*)=0` | PASS |
| 10 | 非法租户 ID | `''`、`not-a-ulid`、25 位/27 位/`T-1` 全部 reject 且未获取连接/未落库 | PASS |
| 11 | 事务回滚 | `withTenant(A)` 内 INSERT 后抛错 → 事务整体回滚，admin 查该 key 行数为 0 | PASS |
| 12 | 连接池复用与并发不串租户 | `max:1` 的 app 池：`withTenant(A)` 成功后事务外裸查 `count=0`（SET LOCAL 已随 COMMIT 失效），再 `withTenant(B)` list=0；A/B 并发交错执行后各自只见自己的行，两行均已落库 | PASS |

跑后该库 `fee_snapshot`、夹具租户/用户行数均为 0（零残留）；库与容器保留供 QA 独立复核，最终在交付前按隔离契约清理（见 `10_PG16_RLS_TEST_REPORT.md`）。

## 5. 与验收清单逐项对照

| 任务书要求 | 证据 |
|---|---|
| 不使用 `pool.query()` 绕过租户事务 | 适配器 grep 0 处；FakePool 禁用 `pool.query`；PG16 实跑 |
| 使用统一租户事务 `withTenant()` | 3 处 `withTenant(this.pool, { tenantId }, …)` |
| tenantId 来自可信上下文、不接受任意指定 | `requireTenantId`：仅合法 ULID 通过；null/畸形/平台范围全部 fail-closed |
| 查询/插入/更新/删除都在租户事务内 | 适配器仅 SELECT/INSERT（append-only，无 UPDATE/DELETE 方法）；数据库层 UPDATE/DELETE 对 `gcos_app` 拒绝（用例 08） |
| 不用管理员角色/关闭 RLS 规避测试 | 业务路径全用 `gcos_app`；admin 仅夹具与旁证；FORCE RLS 与权限未改 |
| 正常 CRUD / 跨租户读 / 更新 / 删除 / 伪造归属 | 用例 03、04、05、06、07、08 |
| 无上下文 fail-closed / 事务回滚 / 并发与池复用 / 幂等 / 异常恢复 | 用例 09、10、11、12、04、07（异常后连接仍可用） |
| 真实 Adapter + `gcos_app` | 全部 12 用例均走真实 Adapter + 真实角色 + 真实策略 |

## 6. 边界声明

- `fee_snapshot` 仍为 INTERNAL_SIMULATION / OBSERVATION_ONLY，不触达真实资金；本轮未改 0052 迁移及其策略。
- 默认 memory 模式未变；PostgreSQL 模式仅在显式门控开启时使用。
