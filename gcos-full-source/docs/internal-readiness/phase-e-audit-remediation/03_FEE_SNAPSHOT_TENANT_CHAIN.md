# 03 P1 核实：FeeSnapshot 租户身份来源完整调用链

- 任务：`GCOS-PHASE-E-AUDIT-REMEDIATION-AND-CLOSURE` §三
- 方式：只读代码追踪（lead + backend-lead）；真实 PG16 运行证据由 qa-lead 复核（`evidence/ev_pg16_rls.log`、`ev_pg16_catalog.log`、`ev_http_fee_snapshot_surface.log`）
- 结论：**FeeSnapshot 当前不存在 HTTP 入口**（全仓 0 个 controller 引用它），唯一可达路径是进程内 `FeeSnapshotService` → `PostgresFeeSnapshotAdapter` → `withTenant()`；`tenantId` 是显式必填参数、由可信服务端调用方传入，不来自任何请求体/Query/Header；Adapter 在任何取连接动作之前 fail-closed 拒绝缺失/非法租户；事务内 `SET LOCAL` 绑定并在 COMMIT/ROLLBACK 自动失效，池复用不残留。**未发现需要修复的租户身份来源缺陷，本轮未改 `apps/api/src/fees/*` 生产代码**（12 项 PG16 RLS 测试原样保留）。

## 1. 追踪范围与方法

1. `grep -rln "FeeSnapshot\|fee-snapshot\|fee_snapshot\|FEE_SNAPSHOT_REPOSITORY_PORT" apps/api/src --include="*.controller.ts"` → **0 个文件**（无任何 NestJS 控制器暴露 FeeSnapshot）。
2. `grep -rln "FEE_SNAPSHOT_REPOSITORY_PORT" apps/api/src --include="*.ts"`（非测试）→ 仅 `fees/fee-snapshot.port.ts`、`fees/fee-snapshot.service.ts`、`fees/fees.module.ts`。
3. `grep -rln "FeeSnapshotService" apps/api/src --include="*.ts"`（非测试）→ 仅 `fees/fee-snapshot.service.ts`、`fees/fees.module.ts`（`FeesModule.providers/exports`）。其余引用全部在 `fees/fee-snapshot.adapter.test.ts` 等测试中。
4. 路由清单（`product.controller.ts` 等控制器 `@Controller/@Get/@Post` 清单、`apps/web/src/lib/api-endpoints.ts`）中不存在 `fee-snapshot(s)` 相关 operation；HTTP 层面实测探针见 §6（`ev_http_fee_snapshot_surface.log`）。

## 2. 完整调用链（代码证据）

### 2.1 最上游：模块导出（无控制器）

`apps/api/src/fees/fees.module.ts`
- `FEE_SNAPSHOT_REPOSITORY_PORT` 绑定到 `PostgresFeeSnapshotAdapter`（`FEE_SNAPSHOT_PERSISTENCE_MODE=postgres` 时）或 `InMemoryFeeSnapshotAdapter`（默认 `memory`，Observation-only）；
- `providers`（:26-38）含 `FeeSnapshotService`（:37）与 `{ provide: FEE_SNAPSHOT_REPOSITORY_PORT, useFactory: (memory, postgres) => readFeeSnapshotPersistenceMode() === 'postgres' ? postgres : memory }`；`exports: [FeeSnapshotService, FEE_SNAPSHOT_REPOSITORY_PORT]`（:39）。
- 即：**最上游调用入口就是 Nest 注入的 `FeeSnapshotService` 方法**，没有 `@Controller`、没有 `@Body()/@Query()/@Headers()` 参数。

### 2.2 Service：`tenantId` 是显式参数，不是请求对象字段

`apps/api/src/fees/fee-snapshot.service.ts`
- `@Injectable() export class FeeSnapshotService`（:17），构造注入 `FEE_SNAPSHOT_REPOSITORY_PORT`。
- `computeAndRecord(policy, input, tenantId: string | null)`（:23）：`computeFee` 成功后 `await this.repository.save({ tenantId, snapshot: outcome.snapshot })`；失败不落库。
- `getBySnapshotKey(snapshotKey, tenantId: string | null)`（:34）→ `repository.getBySnapshotKey(snapshotKey, tenantId)`。
- `list(query: FeeSnapshotQuery)`（:41）→ `repository.list(query)`；`FeeSnapshotQuery = { tenantId: string | null; orderId; currency; limit }`。
- 所有方法签名只接收 `tenantId: string | null` 这一个租户来源，**不存在从 `req.body / req.query / req.headers` 取值的分支**（无 `@Req()`、无 Express 类型引用）。

### 2.3 Port：契约明确「服务器提供的租户范围」

`apps/api/src/fees/fee-snapshot.port.ts`
- `FeeSnapshotSaveInput.tenantId` 注释：*"Must equal snapshot.snapshotKey; callers cannot forge another tenant."*（注：现行实现以 `requireTenantId` + RLS WITH CHECK 保证，见 §2.4）
- `FeeSnapshotQuery.tenantId`：*"Read-only list with server-supplied tenant scoping."*

### 2.4 Adapter：`requireTenantId` 先于取连接 fail-closed；所有 SQL 走 `withTenant`

`apps/api/src/fees/postgres-fee-snapshot.adapter.ts`
- `requireTenantId(tenantId: string | null): string`（:76-81）：`typeof tenantId !== 'string' || !isUlid(tenantId)` → `throw new Error('FEE_SNAPSHOT_TENANT_CONTEXT_REQUIRED')`。**在 `withTenant()` / `pool.connect()` 之前执行**，缺失/非 26 位 ULID 的租户不存在任何降级或默认值。
- `save`（:83）：`const tenantId = this.requireTenantId(input.tenantId)`（:86）→ `withTenant(this.pool, { tenantId }, client => INSERT INTO public.fee_snapshot (... owner_scope ...) VALUES ($1..$17, 'TENANT', ...) ON CONFLICT (snapshot_key) DO NOTHING RETURNING snapshot_key)`（:88-114）；`tenant_id` 列绑定的是经校验的 `tenantId`，`owner_scope` 硬编码 `'TENANT'`。
- `getBySnapshotKey`（:119）：`requireTenantId(tenantId)`（:123）→ `withTenant(..., { tenantId: tenant }, client => SELECT ... WHERE snapshot_key = $1 AND tenant_id IS NOT DISTINCT FROM $2)`（:124-129）。
- `list`（:135）：`requireTenantId(query.tenantId)`（:136）→ `withTenant(..., { tenantId }, client => SELECT ... WHERE tenant_id IS NOT DISTINCT FROM $1 AND ($2::text IS NULL OR order_id=$2) AND ($3::text IS NULL OR currency=$3) ORDER BY ... LIMIT $4)`（:138-148）。
- 适配器**从不使用池级 `pool.query()`、从不在 SQL 文本里写 GUC**；UPDATE/DELETE 从不发出（append-only）。
- `toView` 仅返回白名单字段（不含 `tenant_id` 之外的内部列；返回值 `mode: 'INTERNAL_SIMULATION'`、`factLabel: 'INTERNAL_SIMULATION_OBSERVATION_ONLY'`）。

### 2.5 事务与 GUC：`withTenant()`

`apps/api/src/db/database.module.ts`
```ts
export async function withTenant<T>(pool, params: { tenantId?: string; userId?: string }, fn) {
  if (params.tenantId !== undefined && !isUlid(params.tenantId)) throw new Error('DB_TENANT_CONTEXT_INVALID');
  if (params.userId  !== undefined && !isUlid(params.userId))  throw new Error('DB_USER_CONTEXT_INVALID');
  const client = await pool.connect();                 // :67
  try {
    await client.query('BEGIN');                       // :69
    if (params.tenantId) await client.query('SELECT set_config($1, $2, true)', ['app.tenant_id', params.tenantId]); // :71  ← is_local = true
    if (params.userId)   await client.query('SELECT set_config($1, $2, true)', ['app.user_id', params.userId]);     // :74
    const result = await fn(client);
    await client.query('COMMIT');                      // :77
    return result;
  } catch (error) {
    await client.query('ROLLBACK');                    // :80
    throw error;
  } finally {
    client.release();                                  // :83
  }
}
```
- `set_config('app.tenant_id', $1, true)` 第三参数 `is_local=true` 等价 `SET LOCAL`：只在**当前事务**内有效，`COMMIT` 或 `ROLLBACK` 后自动恢复为会话初始值；不存在跨事务会话级 GUC。
- 租户上下文由同样的 `isUlid` 再做一次入口校验（`DB_TENANT_CONTEXT_INVALID`）。

### 2.6 对照：HTTP 认证入口如何产生可信 `tenantId`（说明「若未来接入 HTTP 应取何处」）

`apps/api/src/auth/session.guard.ts`（冻结文件 `ae4ce7cd…`，本轮未改）
- `SessionGuard.canActivate`（:50）：仅从 HttpOnly Cookie `gcos_session` 取 token → `hashToken(token)` → `SELECT id,user_id,tenant_id,expires_at,revoked_at FROM app_session WHERE token_hash=$1`（:62-63）；撤销/过期即 401 并清 Cookie。
- 再以 `withTenant(pool,{tenantId: row.tenant_id, userId: row.user_id})` 复核 `membership JOIN tenant` 存在且 `tenant.status='active'`（:79-107），通过后 `req.auth = { userId, tenantId, role, sessionId }`（:110）——**注释明确：tenant_id 由会话成员关系派生，绝不读客户端 header/query/body（PRD TEN-002）**。
- 其它商户控制器即此模式：例如 `product.controller.ts:41` `this.products.list(req.auth!.userId, req.auth!.tenantId, ...)`。
- 现状：FeeSnapshot 没有控制器，因此不存在「HTTP → SessionGuard → FeeSnapshotService」这一跳；当前调用方只能是持有可信租户标识的进程内代码。**若未来为 FeeSnapshot 增加 HTTP 查询端点，必须沿用 `req.auth!.tenantId`（SessionGuard 派生）传入，禁止从 `@Body/@Query/@Headers` 取 tenantId**——该约束写入本报告作为后续接入准则，本轮不新增未授权的新 HTTP 能力。

## 3. 请求输入能否影响租户身份？

| 攻击面 | 实测结论 | 依据 |
|---|---|---|
| 请求体 `tenantId` | 不可能到达：无 HTTP 路由，Service 方法不接受 DTO/对象 body 作为租户来源 | §1 路由扫描 0 controller；`fee-snapshot.service.ts` 方法签名 |
| Query `?tenantId=` | 同上 | 同上；`list(query)` 的 `query` 由进程内调用方构造，不来自 Express `req.query` |
| Header `X-Tenant-Id` 等 | 全仓无任何代码读取租户 Header；`SessionGuard` 注释与实现只认 Cookie 会话行 | `session.guard.ts:43-46` |
| 伪造其他租户的 `tenantId` 参数直调 Service（进程内） | Adapter 仅校验 ULID 形状；跨租户读被 RLS `USING`（`tenant_id = current_tenant`）挡住返 0 行（`getBySnapshotKey` 返 `null`）；跨租户写被 `WITH CHECK` 以 `42501` 拒绝 | 测试 06、07（§5）；0052 策略 `fee_snapshot_scope_isolation` |
| 缺失 / 非 ULID 租户 | Service 层把 `null` 传给 Adapter → `FEE_SNAPSHOT_TENANT_CONTEXT_REQUIRED`，**取连接前**抛出；绕过 Adapter 直接 SQL 时无 GUC → RLS 下可见 0 行 / 写入被拒 | 测试 09、10 |

## 4. 异常、回滚与连接池复用是否残留租户上下文？

| 场景 | 机制 | 证据 |
|---|---|---|
| 正常提交 | `SET LOCAL` 随 `COMMIT` 结束自动失效 | `withTenant:69-78`；测试 12（max:1 池复用同一连接，后续无 GUC 读取不越权） |
| 回调抛错（业务异常/DB 错误） | `catch` 内 `ROLLBACK` → 事务回滚，`SET LOCAL` 随之失效 → 原错误原样抛出 → `finally release()` | `withTenant:79-84`；测试 11（回调抛错后 0 行残留） |
| 连接归还池后复用 | 每笔操作独立 `BEGIN → set_config(local) → … → COMMIT/ROLLBACK`；不写会话级 GUC；Adapter 从不用池级 `query()` | 测试 12；适配器注释 :58-66 |
| `ROLLBACK` 自身失败（连接已断） | 异常向上抛出；该连接上事务已随连接终止，`SET LOCAL` 无法存活到新事务；`finally` 仍 `release()`（pg-pool 对被破坏连接按 error 处理移除） | 代码审阅结论（`withTenant:79-84`）；本轮无改动 |
| 并发两租户共用池 | 每请求各自 `pool.connect()` 拿到独立连接，GUC 是连接/事务级，不共享 | 测试 05、12；PG 语义 |

## 5. 测试要求对照（`apps/api/src/fees/fee-snapshot-persistence.test.ts`，双门控 `FEE_SNAPSHOT_PERSISTENCE_MODE=postgres` + `FEE_SNAPSHOT_PG_RUNTIME=1`，原 12 项未删未改）

| 审计测试要求 | 对应用例（原样保留） |
|---|---|
| 正常租户访问自己的 FeeSnapshot | `03 saves a snapshot and reads it back with the INTERNAL_SIMULATION fact label`；`05 read isolation: tenant A sees only its own rows, tenant B sees only its own` |
| 未认证请求不能访问 | 该能力无 HTTP 端点（HTTP 探针 404，见 §6）；服务/适配器边界：`09 fails closed without a tenant context (adapter rejects; raw read sees nothing)`、`10 rejects malformed tenant ids before touching the database`（无/非法租户上下文一律拒绝）；`01 connects as gcos_app without bypassrls against a FORCE RLS policy`（gcos_app 无 GUC 时 raw SELECT 0 行） |
| 伪造其他 tenantId 被拒绝或始终用认证上下文 | `06 tenant B cannot fetch tenant A snapshot by key (RLS, not just a WHERE clause)`（读→null）；`07 forging another tenant_id on INSERT is rejected by RLS WITH CHECK (42501)`（写→42501） |
| 租户 A 不得读/改租户 B 数据 | `05`、`06`、`07`；另 `08 gcos_app has no UPDATE/DELETE on fee_snapshot (42501 permission denied)`（append-only：A/B 均不可改任何行） |
| 真实 PG16、`gcos_app`、`bypassrls=false`、FORCE RLS | `01`；目录证据 `ev_pg16_catalog.log`（`gcos_app.rolbypassrls=f`、`fee_snapshot.relrowsecurity=t`、`relforcerowsecurity=t`、策略 `fee_snapshot_scope_isolation`、`gcos_app` 仅 SELECT/INSERT、UPDATE/DELETE 探针 42501） |
| 保留原有 12 项 PG16 RLS 测试、不用 Mock 替代 | 文件为真 PG 连接（`pg.Pool` 连隔离库 `gcos_fee_snapshot_rls_verify_002`，用户 `gcos_app`），**12/12 passed**（`evidence/ev_pg16_rls.log`）；`fee-snapshot.adapter.test.ts` 的 9 项内存/Mock 合同测试仍保留但不计入 RLS 证据 |
| 额外：回滚与池复用 | `11 rolls back the whole transaction when the callback throws (0 rows remain)`；`12 a max:1 pool reuses one connection without leaking tenant context` |

## 6. HTTP 面探针（说明「未认证请求不能访问」）

在隔离 API（3103）运行期间对可能的 FeeSnapshot 路径发探针（原始输出 `evidence/ev_http_fee_snapshot_surface.log`，由 qa-lead 在链路验证阶段执行）：
- 未认证 `GET /api/v1/merchant/fees/snapshots`、`GET /api/v1/merchant/fees/snapshot`、`GET /api/v1/fee-snapshots`、`POST /api/v1/merchant/fees/snapshots` 等 → 期望 `404`（路由不存在；不是 401 而是根本没有该路由）；
- 结论：不存在任何未认证可触达的 FeeSnapshot HTTP 端点；该能力仅进程内可用（`FeesModule` 导出）。
- 已有的 `POST /api/v1/merchant/fees/simulate` 是费用**模拟**（`INTERNAL_SIMULATION`，不落 `fee_snapshot` 表、`monetaryEffect NONE`），与 FeeSnapshot 持久化不是同一路径；其 DTO 币种已在本轮 `02` 中收紧为受支持 ISO-4217。

## 7. 结论与边界

- 租户身份来源：`FeeSnapshotService` 的 `tenantId` 参数只可能来自可信进程内调用方；不存在请求体/Query/Header 选择其他租户的代码路径；Adapter 在任何 DB 动作前 fail-closed；事务内 `SET LOCAL` + FORCE RLS 双重隔离；异常/回滚/池复用不残留租户上下文（测试 11、12）。
- 未发现需修复缺陷 → 本轮**未改** `apps/api/src/fees/*`、`apps/api/src/db/database.module.ts`、`apps/api/src/auth/session.guard.ts`。
- 保留边界（如实披露）：FeeSnapshot 目前没有对外 HTTP 查询端点，因此「正常认证租户通过 HTTP 访问自己的 FeeSnapshot」在本轮**不存在可验证的 HTTP 能力**（也不在本轮授权范围内新增）；本轮验证的是服务/适配器/数据库层的租户隔离与 fail-closed。若后续需要 HTTP 暴露，应按 §2.6 准则接入 `SessionGuard` 的 `req.auth!.tenantId` 并补 HTTP 层越权/未认证回归。
