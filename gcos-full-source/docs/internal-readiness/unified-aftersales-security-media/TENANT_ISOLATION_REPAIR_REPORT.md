# TENANT ISOLATION REPAIR REPORT（DB-ISO-01）

## 1. 缺陷事实（基线）

| 表 | 基线 RLS | `gcos_app` 权限 | 跨租户现象 |
| --- | --- | --- | --- |
| `public.order_access` | `relrowsecurity=f, relforcerowsecurity=f`，0 策略 | SELECT/INSERT/UPDATE/DELETE | 租户 A 上下文可读 2 行（含 B），可 UPDATE 1 行 |
| `public.ops_dispute` | 无 RLS | SELECT/INSERT/UPDATE | 租户 B 行可见 |
| `public.ops_dispute_evidence` | 无 RLS | SELECT/INSERT | 跨租户证据可见 |

调用链：`apps/api/src/order/order.service.ts:586`（旧 SQL `SELECT tenant_id, order_id FROM order_access WHERE order_no=$1 AND token_hash=$2`，无 GUC）→ `resolveAccess`；写入点 `order.service.ts:502`、`buyer-checkout.service.ts:418`、`buyer-order.service.ts:161`（均在已设置 `app.tenant_id` 的事务内）。Ops 侧：`postgres-ops-store.ts`（dispute/evidence 写入）、`postgres-ops-repositories.ts`（`PostgresDisputeRepository`）、`postgres-ops-read.store.ts`（平台读/快照）。

## 2. 修复内容

### 2.1 Migration `0056_phase_unified_tenant_isolation.sql`（SHA256 `e5c5ff62cda9c7666e9aca89dbd1813329e0209e234dd14896a2ab5c72f15f07`）

1. `order_access`：`ENABLE + FORCE ROW LEVEL SECURITY`；策略 `order_access_tenant_isolation`：
   - `tenant_id = public.gcos_tenant_id()`（house 模式，GUC 未设为 NULL → fail-closed）
   - 或 `app.platform_ops_scope='1' AND app.platform_actor_id 非空`（平台双 GUC）
2. `public.gcos_order_access_resolve(p_order_no TEXT, p_token_hash CHAR(64)) RETURNS TABLE(tenant_id_out CHAR(26), order_id_out CHAR(26))`：
   - `SECURITY DEFINER`，owner `gcos_platform_definer_rls`（`NOLOGIN NOSUPERUSER BYPASSRLS`，沿用 0015/0023 规约，FORCE RLS 不作用于 BYPASSRLS 角色）
   - `SET search_path = pg_catalog, public, pg_temp`；入口校验 order_no 长度 1..128、token_hash 必须 `^[0-9a-f]{64}$`
   - 仅返回 `(tenant_id, order_id)`；`REVOKE ALL ... FROM PUBLIC`，仅 `GRANT EXECUTE TO gcos_app`
   - `GRANT SELECT ON public.order_access TO gcos_platform_definer_rls`（实测必需：BYPASSRLS 只绕过 RLS，不绕过表 GRANT；首轮隔离执行暴露并修复）
3. `REVOKE UPDATE, DELETE ON public.order_access FROM gcos_app`（保留 SELECT/INSERT）。
4. `ops_dispute`：`ENABLE + FORCE RLS`，策略 `ops_dispute_tenant_platform_isolation` 三分支：
   - 商户租户行：`tenant_id IS NOT NULL AND tenant_id = gcos_tenant_id()`
   - 买家自有行：`tenant_id IS NULL AND app.tenant_id 为空 AND app.user_id 非空 AND buyer_ref = app.user_id`
   - 平台裁决：双 GUC（可见全部争议，含商户租户争议）
5. `ops_dispute_evidence`：`ENABLE + FORCE RLS`，策略 `ops_dispute_evidence_parent_isolation`：
   - 读：父争议在同等三上下文分支下可见
   - 写（WITH CHECK）：`author_scope IN ('BUYER','MERCHANT')` 要求父子盾为租户/买家自有；`author_scope IN ('PLATFORM','SYSTEM')` 要求平台双 GUC

门禁守卫：`gcos_app` 必须存在且 `NOSUPERUSER NOBYPASSRLS`；`gcos_platform_definer_rls` 必须 `BYPASSRLS`；三表与 `gcos_tenant_id()` 必须存在，否则 `55000` 抛错。

### 2.2 回滚 `0056_phase_unified_tenant_isolation.down.sql`（SHA256 `6077692257cb06695ee8e6f495d16fd85f814ba7d9f664c05ac204166e3081de`）

DROP 策略、`NO FORCE`/`DISABLE RLS`、撤销 resolver 并 DROP 函数、撤销 definer 表授权、恢复 `GRANT UPDATE, DELETE ON order_access TO gcos_app`。

### 2.3 应用代码同步

| 文件 | 变更 |
| --- | --- |
| `apps/api/src/order/order.service.ts` | `resolveAccess` 改调用 `public.gcos_order_access_resolve($1::text, $2::char(64))` 并取 `tenant_id_out/order_id_out`；更新 `:116-128` 信任模型注释与 `:499-505` INSERT 注释 |
| `apps/api/src/ops/persistence/ops-context.ts`（新增） | `applyOpsActorContext(client, actor, tenantId)`：PLATFORM→双 GUC；BUYER→`app.user_id`；MERCHANT→`app.tenant_id + app.user_id`（全部 `set_config(..., true)` 事务本地）；`applyOpsPlatformReadContext()` 平台只读上下文 |
| `apps/api/src/ops/persistence/postgres-ops-store.ts` | 原 `begin(client,false)` 替换为 `beginAs(client, actor, tenantId)`；`createDispute/createTicket/atomicMutation/projectDispute` 走 actor 上下文；`readDispute(id, actor?)` 支持上下文事务 |
| `apps/api/src/ops/persistence/ops-atomic.service.ts` | `readDispute(result.value, input.actor)` |
| `apps/api/src/ops/persistence/postgres-ops-repositories.ts` | `PostgresDisputeRepository` 全方法包事务上下文 `withCtx`：`save(dispute, actor?)`、`findById(id, actor?)`（无 actor 时仅平台读上下文）、`list()` 平台、`listByBuyer`→`app.user_id`、`listByTenant`→`app.tenant_id`、`appendEvidence(..., actor?)` 依 author_scope 派生上下文 |
| `apps/api/src/ops/ops.dispute.service.ts` | `owned/getRaw/get/transition/createBuyer/respondMerchant/linkTenant/resolve` 透传服务端解析的 `actor` |
| `apps/api/src/ops/ops.ports.ts` | `DisputeRepositoryPort` 方法增加可选 `actor` 参数 |
| `apps/api/src/ops/persistence/postgres-ops-read.store.ts` | `withReadCtx` 包装 `listDisputes` / `findDispute(id, filter?)` / `snapshot()` |

## 3. 隔离 PG16 实测矩阵

脚本：`scripts/unified_0056_0057_db_verify.sh`（容器 `gcos-phaseE-remediation-pg16`，scratch 库 `gcos_unified_verify_001`，执行后 DROP，零残留）。
日志：`evidence/db/unified_0056_0057_verify.log`（SHA256 `ac6e06252b2bff8869bff11da9cbd8b265f80fc2f15cd0cda17b97d73ee933eb`），结果 **PASS=86 FAIL=0**（`POSTGRES 16.6`，按 0001..0057 全量顺序 apply）。

关键用例（全部以 `gcos_app` 非 superuser/非 bypassrls 角色执行）：

| 用例 | 期望 | 结果 |
| --- | --- | --- |
| T01-T04 无 GUC：三表 `count=0`；resolver 无 GUC 仍返回 1 行 | 0/0/0/1 | PASS |
| T05-T07 租户 A：order_access 仅 A；争议仅 `disp-A`；证据 `ev-A,ev-PLAT`（本租户 + 平台） | 隔离 | PASS |
| T08 租户 A UPDATE 租户 B 争议 | 影响 0 行且库内不变 | PASS |
| T09-T11 租户 B 对称隔离 | 隔离 | PASS |
| T12 伪造 `tenant_id=B` INSERT | RLS 拒绝 | PASS |
| T13 跨租户向 `disp-B` 写证据 | RLS 拒绝 | PASS |
| T14 租户上下文写 `PLATFORM` 证据 | RLS 拒绝 | PASS |
| T15-T16 本租户 MERCHANT 证据可写，ROLLBACK 无残留 | PASS | PASS |
| T17-T19 `gcos_app` 直接 UPDATE/DELETE order_access、DELETE ops_dispute | permission denied | PASS |
| T20-T25 买家分支：仅见自有 `disp-BUYER`/`ev-BUYER`；他买家 0；可写 BUYER 证据；不可写 PLATFORM 证据；不可见租户争议 | 隔离 | PASS |
| T26-T31 仅 actor 或仅 scope 单 GUC | 三表 0 行 | PASS |
| T32-T35 平台双 GUC：order_access=2 / 争议=3 / 证据=4；可向租户争议写 PLATFORM 证据 | 平台裁决可见 | PASS |
| T36 旧单 GUC `app.platform_context='1'` | 0 行（后门无效） | PASS |
| T37-T40 resolver 错 token / 非 64 hex / 空单号 → 0；正确凭据返回 B 的 tenant/order | 边界正确 | PASS |
| T41-T44 非法 tenant GUC → 0；事务内 GUC 切换只看到切换后的租户；COMMIT 后本地 GUC 失效 → 0 | 事务本地生效 | PASS |

## 4. 残余风险与说明

- 平台双 GUC 是既有 0048/0052/0055 体系接受的信任模型：持有 `gcos_app` DB 凭据者可自行 `set_config('app.platform_ops_scope','1',...)` 并填写任意非空 actor。这与平台分支的防伪造边界一致（actor 由服务端设置，DB 层不验证其真实性）；更严格方案（例如把平台 GUC 校验绑定到会话函数）不在本包范围，记录为后续增强项。
- `PostgresOpsStore`/`PostgresOpsReadStore` 仅当 `OPS_PERSISTENCE_MODE=postgres` 时启用；默认 `memory` 模式不受影响。新增的上下文事务路径由单测（fake pool）覆盖，未在隔离库做端到端 NestJS 启动验证（见 `E2E_TEST_REPORT.md`）。
- 平台 `PostgresDisputeRepository.findById(id)` 无 actor 时默认使用平台只读上下文（`system:ops-platform-read`），调用方均应显式传 actor；服务层 `DisputeService.get()` 使用 `system:platform-dispute-read` 平台上下文，其余读写均透传真实 actor。
