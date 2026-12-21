# 07 本轮源码与迁移改动

## 生产源码

### `apps/api/src/ops/sla-worker.service.ts`

- 将 breach/escalate 的 audit INSERT 改为 `aud AS (...)` CTE，最终 SELECT 从 `upd u` 返回，避免 `RETURNING u.id` 非法引用。
- `EVENT_ID` 从 32 字符改为 26 位 hex，匹配 `ops_sla_event.id CHAR(26)`。

### `apps/api/src/files/file-scan.worker.ts`

- 引入 `DATABASE_POOL`。
- constructor 增加可选 `@Inject(DATABASE_POOL) appPool`。
- `runOnce()` 要求 platform pool 与 app pool 同时存在，否则 fail closed。
- `finish()` 使用 `withTenant(appPool, ...)` 写入租户 verdict。
- platform pool 仅用于 `gcos_file_scan_claim`。

## 新增测试

- `apps/api/src/unified/phase38-r1-3-6-worker-runtime-execution.integration.test.ts`（8 cases）
- `apps/api/src/unified/phase38-r1-3-6-cross-tenant-precondition.integration.test.ts`（8 cases）

## 新增迁移源码

- `infrastructure/db/0079_phase38_r1_3_6_tenant_assertion_constant_time_fix.sql`
- `infrastructure/db/0079_phase38_r1_3_6_tenant_assertion_constant_time_fix.down.sql`

## 未改动

- 未改 main。
- 未改 R1.3.3.5 manifest 或证据。
- 未关闭任何 RLS、safe-delete guard 或质量门禁。
- 未执行生产迁移/部署。

证据：`evidence/09_api_typecheck.log`、`evidence/10_api_lint.log`、`evidence/11_api_build.log`。
