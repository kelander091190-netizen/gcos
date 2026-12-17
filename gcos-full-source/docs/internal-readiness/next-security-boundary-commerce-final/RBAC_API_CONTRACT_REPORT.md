# RBAC_API_CONTRACT_REPORT — 权限矩阵与 API 合同一致性核对

- 任务：GCOS-NEXT-SECURITY-BOUNDARY-AND-COMMERCE-FINAL-CLOSURE-001
- 作者：security-lead
- 实测时间：源码行号核对 2026-12-16T08:0xZ（当前磁盘）；DB 权限矩阵取自 security-lead 独立 PG16 实测 `evidence/db_role_rls_audit_pre0066.log` §10（0065 状态；0066 为信任边界 Migration，**不改变** `gcos_platform_role_permissions` 权限位矩阵——若 0066 落盘后实测有变，在本文件顶部追加更新）。
- 权限事实源：`public.gcos_platform_role_permissions(public.platform_role_name) RETURNS TEXT[]`
  - `infrastructure/db/0057_phase_unified_platform_permission_restore.sql:44-67`（基线）
  - `infrastructure/db/0062_phase_platform_ops_permissions.sql:45-83`（+ outbox/sla 4 位）
  - `infrastructure/db/0065_phase_platform_media_read_permission.sql:47-90`（+ media:read）

## 1. 本轮关注的 5 个权限位

| # | 权限位 | 引入 | 语义 |
| --- | --- | --- | --- |
| 1 | `platform:ops:outbox:read` | 0062 | Outbox 健康/积压/条目详情只读 |
| 2 | `platform:ops:outbox:manage` | 0062 | Outbox 手动触发扫描、死信重放 |
| 3 | `platform:ops:sla:read` | 0062 | SLA 规则/汇总/Worker 健康/实例只读 |
| 4 | `platform:ops:sla:manage` | 0062 | SLA 规则版本创建/启停、Worker 触发、实例创建/暂停/恢复/完成 |
| 5 | `platform:ops:media:read` | 0065 | 平台跨租户 Media 只读监控（只读；无 media 写位） |

## 2. 五角色 × 五权限位矩阵（DB 实测）

| 权限位 | PLATFORM_OWNER | PLATFORM_ADMIN | PLATFORM_SUPPORT | PLATFORM_VIEWER | PLATFORM_SRE |
| --- | --- | --- | --- | --- | --- |
| `platform:ops:outbox:read` | ✔ | ✔ | ✔ | ✘ | ✔ |
| `platform:ops:outbox:manage` | ✔ | ✔ | ✘ | ✘ | ✔ |
| `platform:ops:sla:read` | ✔ | ✔ | ✔ | ✘ | ✔ |
| `platform:ops:sla:manage` | ✔ | ✔ | ✘ | ✘ | ✔ |
| `platform:ops:media:read` | ✔ | ✔ | ✔ | ✔ | ✔ |

角色权限总数（实测 `array_length`）：**PLATFORM_OWNER 21 / PLATFORM_ADMIN 20 / PLATFORM_SUPPORT 13 / PLATFORM_VIEWER 8 / PLATFORM_SRE 7**；未知/NULL → 空数组 `ELSE ARRAY[]::TEXT[]`（0065:88，fail-closed）。与上一轮 db-lead PG16 实测（`evidence/qa/ev_db_verify_0065.log`）一致。

## 3. 六处一致性核对（逐处文件:行号，2026-12-16T08:0xZ 磁盘）

| # | 位置 | 核对内容 | 证据（文件:行号） | 结论 |
| --- | --- | --- | --- | --- |
| 1 | DB 函数 `gcos_platform_role_permissions` | 5 位×5 角色、总数 21/20/13/8/7、ELSE 空数组 | 0057:44-67；0062:45-83；0065:47-90；独立实测 `evidence/db_role_rls_audit_pre0066.log` §10 | **一致** |
| 2 | Migration 0062 / 0065（及 0066） | 只追加、不改历史；0062 不加 media 位、0065 追加 media:read 五角色全有；0066 不改变权限矩阵【待 0066 落盘后确认】 | 0062:12-22,45-83；0065:10-25,47-90；Down 文件存在 | **一致** |
| 3 | `apps/api/src/ops/ops.constants.ts` | 常量值 = DB 位；TS 侧角色投影与 DB 不漂移 | `OPS_PERMISSIONS` `:14-43`：`OUTBOX_READ :22 'platform:ops:outbox:read'`、`OUTBOX_MUTATE :23 'platform:ops:outbox:manage'`、`SLA_READ :24 'platform:ops:sla:read'`、`SLA_MUTATE :25 'platform:ops:sla:manage'`、`MEDIA_READ :31 'platform:ops:media:read'`；`LEGACY_OUTBOX_READ :37`（`platform:dashboard:read`）与 `LEGACY_OUTBOX_MUTATE :39`（`platform:refund:decide`）标 `@deprecated`；只读展示投影 `PLATFORM_ROLE_PERMISSIONS :134-206`（OWNER 21 / ADMIN 20 / SUPPORT 13 / VIEWER 8）+ `PLATFORM_SRE_PERMISSIONS :209-217`（7 位）；防漂移测试 `ops-automation.permissions.test.ts:104-107` | **一致** |
| 4 | `apps/web/src/lib/platform-permissions.ts` | 前端只读镜像 5 位 | `:18 OUTBOX_READ`、`:19 OUTBOX_MANAGE`、`:20 SLA_READ`、`:21 SLA_MANAGE`、`:22 MEDIA_READ`；`:4-8` 注明权威在服务端；`:56-61` `hasPermission` fail-closed | **一致** |
| 5a | Controller `@RequirePlatform` — Outbox | 读=OUTBOX_READ，写=OUTBOX_MUTATE | `ops/platform-automation.controller.ts:40-41`(GET outbox/health,READ)、`:50-51`(POST outbox/worker/run-once,MUTATE)、`:64-65`(GET outbox/:id,READ)、`:84-85`(POST outbox/:id/replay,MUTATE)；`ops/platform-ops.controller.ts:541`(OUTBOX_READ)、`:555,577`(OUTBOX_MUTATE) | **一致** |
| 5b | Controller `@RequirePlatform` — SLA | 读=SLA_READ，写=SLA_MUTATE | `platform-automation.controller.ts:114-115`(GET sla/rules,READ)、`:125-126`(POST sla/rules,MUTATE)、`:150-151`(POST sla/rules/:code/:version/enabled,MUTATE)、`:166-167`(GET sla/summary,READ)、`:177-178`(GET sla/worker/health,READ)、`:184-185`(POST sla/worker/run-once,MUTATE)、`:195-196`(GET sla/instances,READ)、`:212-213`(POST sla/instances,MUTATE)、`:231-232`(GET sla/instances/:id,READ)、`:242-243`(POST …/pause,MUTATE)、`:253-254`(POST …/resume,MUTATE)、`:264-265`(POST …/complete,MUTATE) | **一致** |
| 5c | Controller `@RequirePlatform` — Media | 8 条只读路由均 `platform:ops:media:read` | `media/platform-media.controller.ts:10`（`const PLATFORM_MEDIA_PERMISSION = 'platform:ops:media:read'`）；`:69-70 @Controller('platform/media') + @UseGuards(PlatformGuard)`；`:83-84`(overview)、`:111-112`(channels)、`:131-132`(assets)、`:150-151`(distributions)、`:170-171`(analytics)、`:199-200`(growth)、`:223-224`(leads)、`:248-249`(attribution)；注册 `media.module.ts:6,34` | **一致** |
| 5d | Controller 级 Guard | 平台路由必须挂平台守卫（DB 角色边界改造不改 HTTP 守卫） | `platform-automation.controller.ts:27 @UseGuards(PlatformGuard)`（类级，见 `:27` 在 `@Controller('platform/ops')` 下方）；`platform-ops.controller.ts:49-50`；`platform-media.controller.ts:69-70`；`feature-flag.controller.ts:23`；`platform.controller.ts:20`；`unified/incident.controller.ts:38`；`platform-refund.controller.ts:27 @UseGuards(PlatformGuard, CommercialPlatformGuard)`；`platform-operations.controller.ts:25 @UseGuards(CommercialPlatformGuard)` | **一致** |
| 6 | 前端入口（真实消费 5 位） | 只在显示层预禁用/说明缺位，服务端为最终裁决 | Outbox：`apps/web/src/app/platform/(console)/outbox/page.tsx:28-29`（READ_BITS/MANAGE_BITS）、`:33`（canManage）；SLA：`apps/web/src/components/platform/SlaAutomation.tsx:11-12,15`；Media：`apps/web/src/lib/platform-media.ts:21`（`PLATFORM_MEDIA_PERMISSION`）、`apps/web/src/app/platform/(console)/media/page.tsx:33,133,151`（13:43 版已接到 8 条只读端点，**上一轮的旧占位文案 R-3′ 已消除**：`grep "无平台侧只读监控端点\|不存在任何平台侧"` = 0）；前端位常量测试 `apps/web/src/__tests__/phaseI-platform-security-media.test.ts:37-41` | **一致** |

**六处结论**：DB 函数 / Migration / `ops.constants.ts` / `platform-permissions.ts` / Controller `@RequirePlatform`（Outbox、SLA、Media 全部）/ 前端入口 **六处一致**。上一轮遗留的 R-1（TS 第二套角色矩阵）、R-3（media 位无 API 消费）、R-3′（前端旧占位）均已闭合。本结论只针对 **RBAC 配置面**；平台数据库信任边界（P0）另见 `D001_ARCHITECTURE_DECISION.md` / `D001_IMPLEMENTATION_REPORT.md`。

## 4. Outbox / SLA 不再复用退款权限

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| Outbox/SLA 路由是否仍用 `platform:refund:decide` / `platform:dashboard:read` 等复用位 | **否**：`platform-automation.controller.ts` 全 16 条 outbox/sla 路由只用 `OPS_PERMISSIONS.OUTBOX_READ/OUTBOX_MUTATE/SLA_READ/SLA_MUTATE`；`platform-ops.controller.ts:541,555,577` 同样为 OUTBOX_* | 见 §3 5a/5b |
| `LEGACY_OUTBOX_READ/MUTATE`（旧复用位别名）是否仍被路由使用 | **否**：仅定义于 `ops.constants.ts:37-39`（`@deprecated`），在 `apps/api/src` 中除 `ops-task.permissions.test.ts:86-87` 的断言外零引用 | grep |
| `platform-ops.controller.ts` 中仍出现的 `PLATFORM_REVIEW`(`platform:refund:decide`) / `PLATFORM_DECIDE`(`platform:refund:resolve`) | 仅用于退款/争议/任务复核等**业务**路由（`:100,123,145,167,215,292,309,323,369,391,413,799`），不用于 Outbox/SLA | `platform-ops.controller.ts` |
| 权限位语义分离 | 0062 头注 `:5-9,11-15` 明确 Outbox/SLA 为基础设施运维、不复用退款裁决位 | 0062:5-15 |

## 5. API 合同一致性（请求 / 响应 / 错误码）

| 维度 | 约定 | 实现位置 | 本轮复核 |
| --- | --- | --- | --- |
| 成功信封 | `{ ok: true, data, request_id }` | `packages/shared/src/response.ts:77-79`（`ok()`） | 不变 |
| 失败信封 | `{ ok: false, error: { code, message, request_id, retryable, details? } }` | `packages/shared/src/response.ts:81-89`（`err()`）；details 白名单来自 `common/all-exceptions.filter.ts`（上一轮） | 不变 |
| 平台认证失败码 | 无/过期平台会话 → `PLATFORM_UNAUTHENTICATED`（401）；权限不足 → `PLATFORM_FORBIDDEN`（403） | `apps/api/src/platform/platform.guard.ts:69,84`（UNAUTHENTICATED）、`:95`（FORBIDDEN） | 未改冻结 Guard |
| Ops 错误码域 | `OPS_*`（含 `OPS_NOT_FOUND`、`OPS_FORBIDDEN`、`OPS_STATE_CONFLICT`、`OPS_INVALID_INPUT`、`OPS_IDEMPOTENCY_CONFLICT` 等） | `apps/api/src/ops/ops.errors.ts:2-34`（`OPS_ERROR_CODES`） | 不变 |
| Ops 异常映射 | `opsHttpException(error, requestId)` → HTTP 状态 + 统一 error 信封；`opsRequestId(req)` 取请求级 request_id | `apps/api/src/ops/ops.http.ts:37,50` | 不变 |
| Outbox replay 请求 | `POST /api/v1/platform/ops/outbox/:id/replay`，body `OpsReasonDto`（`reason` 必填、长度受限），**actor 只取自 `req.platform`（会话）**，不取自 body | `platform-automation.controller.ts:84-95`（`:90` 注释「Actor identity comes from the platform session only — never from the body」；`:91-92 actorId/actorRole`；`:97` `replay(id, dto.reason, actorId, requestId, actorRole)`） | 已更新（上轮为 1 参数调用缺陷，本轮已修为 5 参数并带 actorRole/requestId） |
| Outbox replay 错误映射 | `OPS_OUTBOX_NOT_FOUND`→404；`OPS_OUTBOX_REPLAY_FORBIDDEN`→403（`opsForbidden`，DB 侧授权未通过）；`OPS_OUTBOX_REPLAY_INVALID`→400；`OPS_OUTBOX_REPLAY_NOT_DEAD_LETTER`→409 `NOT_DEAD_LETTER` | `platform-automation.controller.ts:100-110` | 一致 |
| Outbox replay 响应 | `200 { ok, data: { ...entry, audit }, request_id }`（含 audit 行） | 同上 `:98` | 一致 |
| 平台自动化错误包装 | 触发 Worker 等失败包为 `opsInvalidInput` 等受控错误，不透传内部异常文本 | `platform-automation.controller.ts:52-58`（run-once catch） | 一致 |
| 平台 Media | `GET /api/v1/platform/media/{overview,channels,assets,distributions,analytics,growth,leads,attribution}`，全部只读、全部 `@RequirePlatform('platform:ops:media:read')`；类级 `PlatformGuard` | `platform-media.controller.ts:10,69-70,83-…,248-249` | 一致 |
| 错误信封回归 | `AllExceptionsFilter` 字段级 details 白名单（20 条上限、不回显 value/DB/堆栈） | `apps/api/src/common/all-exceptions.filter.ts` + `all-exceptions.filter.test.ts`（上一轮 3 用例） | 本轮 api vitest 通过（`evidence/security/logs/api_vitest_final.log`） |

> HTTP 侧的端到端验证（平台 API 成功 / 商户 API 被拒）由 backend-lead / qa-lead 的独立日志给出；本文件只做静态合同核对 + 本轮 `api vitest`（201 files / 1811 passed / 215 skipped，EXIT=0）与 `web vitest`（20 files / 306 passed，EXIT=0）的回归证据引用。

## 6. 尚未闭合 / 需注意

| 项 | 状态 | 说明 |
| --- | --- | --- |
| 0066 是否改动权限位矩阵 | 【待 0066 实测】 | 预期不改（0066 是角色/RLS/授权边界）；若 0066 实际触碰 `gcos_platform_role_permissions`，以 `DB_ROLE_AND_RLS_AUDIT.md` AFTER §10 实测为准并回填本节 |
| SRE 是否保留 `platform:ops:*:manage`（D-001-5） | 未决（沿用 0062/0065） | 属产品/安全决策项，本轮未改 |
| 商户路由 `POST /media/distributions/dispatch` 边界（R-4） | 未决（如已改则更新） | 属 backend-lead / team-lead 决策项；本轮未在源码中核实改动（若 0066 周期内 backend-lead 已迁移，请提供文件:行号，我更新） |
| 平台写路由 CSRF 深度防御（O-1） | 未变（依赖 SameSite=lax） | 上一轮观察项，非本轮必做 |
