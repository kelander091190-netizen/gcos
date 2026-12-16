# BASELINE AND REUSE MATRIX

工作包：`GCOS-NEXT-UNIFIED-AFTERSALES-SECURITY-AND-MEDIA-NATIVE-INTEGRATION-001`
基线采集时间：2026-12-16（Asia/Shanghai）

## 1. 代码基线（真实读取）

| 项 | 值 |
| --- | --- |
| 仓库 | `https://github.com/kelander091190-netizen/gcos` |
| 目标分支 | `delivery/full-source-20261214` |
| 本地/远端起始 HEAD | `6c6c8d3e23f4c7099ced9cf78a5ae48a60e7d2c7` |
| `main`（未改动） | `aeeb3afde795c2aa420bf9b8df99c031f2bffa6c` |
| 历史核验提交（仅历史） | `e66b531e13974f7ac88c7fb7e36dc86f598f5e2b` |
| 起始工作区状态 | `git status --porcelain` 为空（干净） |
| 代码根 | `gcos-full-source/`（克隆 `C:\Users\Administrator\gcos_git_work\gcos_remediation_clone`） |
| 权威工作区 | `E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127` |
| Migration 文件基线 | `infrastructure/db/` 原 119 个 SQL（含 ledger/security 非编号文件），冻结聚合 `e288d18af1e249502d86df1dbb426d1ff1d5f0075905e1135fa224e20e754f16` |

环境：Docker `gcos-phaseE-remediation-pg16`（PostgreSQL 16.6，127.0.0.1:55435）、`gcos-phaseE-remediation-redis`（16381）运行中；API 3103 / Web 3104 起始为停止状态。

## 2. 已有能力（直接复用，不重写）

| 能力 | 权威位置 | 复用方式 |
| --- | --- | --- |
| 身份/会话 | `infrastructure/db/0001_auth_tenant.sql`、`0007_platform_admin.sql`、`apps/api/src/auth/`、`apps/api/src/platform/platform.guard.ts`（冻结 `1f2cf6c2…`） | Media/Ops 只使用 `SessionGuard`/`PlatformGuard` 与 `@RequirePlatform(bit)`，不新增鉴权通道 |
| 租户上下文 | `apps/api/src/db/database.module.ts:56 withTenant(pool,{tenantId,userId})`；`public.gcos_tenant_id()` | 原语复用；禁止 `merchant_id = tenant_id` 假定，商户绑定走既有 merchant binding 表 |
| RBAC 权限位 | `public.gcos_platform_role_permissions(platform_role_name)`（0007→0026→0033→0050，本包 0057 恢复完整矩阵） | 任务中心/Media 权限只引用权限位字符串 |
| 存储 | `apps/api/src/files/`（S3/MinIO presign + `file_object`/`file_scan`） | Media 资产引用既有文件对象模型 |
| 队列/Outbox | `0031` `ops_outbox_entry`、`apps/api/src/ops/adapters/postgres-outbox-writer.ts`、`PostgresOutboxRepository` | Media 分发/Worker 复用 outbox 语义（本包未实现 Media Worker） |
| 审计 | `public.ops_audit_entry`（0032）、`public.ops_task_event`（0048） | 任务中心审计改为同事务 SQL；Media 审计拟复用同一表 |
| 订单权威数据 | `customer_order`/`order_item`/`delivery_entitlement`（0006）、`apps/api/src/order/order.service.ts` | Attribution 只读订单权威数据，不建平行订单表 |
| 订阅/用量 | `0052_phase33_fee_rules.sql`、`0053_phase33_subscription_lifecycle.sql` | Media Usage & Billing 复用订阅/用量，不新建计费引擎 |

## 3. 基线缺陷与处置状态

| 编号 | 缺陷（基线事实） | 本包处置 | 状态 |
| --- | --- | --- | --- |
| DB-ISO-01 | `order_access`/`ops_dispute`/`ops_dispute_evidence` 无 RLS（`relrowsecurity=f, relforcerowsecurity=f`），`gcos_app` 跨租户可读、可 UPDATE | `0056_phase_unified_tenant_isolation.sql` + `.down.sql`；`order.service.ts` 解析入口改 definer 函数；Ops 持久化适配器补 actor 上下文 | PASS（隔离实测 86/86） |
| DR-MIG-06 | `0050` 重定义 `gcos_platform_role_permissions` 丢失 0026 的 6 位与 0033 的 2 位 | `0057_phase_unified_platform_permission_restore.sql` + `.down.sql`（不改 0007/0026/0033/0050） | PASS |
| OPS-TASK-01 | `OpsTaskListQueryDto` 仅 `@IsString @MaxLength(10)`，Service `Math.trunc` 静默截断，非法输入被当 0 | 严格 `@Transform` 纯数字 + `@IsInt @Min @Max`，非法 400；Service 二次校验 | PASS |
| OPS-AUDIT-01 | `OpsTaskService.transition()` 在 COMMIT 前调用内存/异步 `OpsAuditService.record()`，失败回滚仍留"成功"审计 | 审计写入 `public.ops_audit_entry` 与 `ops_task`/`ops_task_event` 同一 `PoolClient` 事务；UPDATE 增加 `rowCount===1` 守卫 | PASS（20 项单测） |
| OPS-WORKER-01 | Outbox 只有手动 `platform/ops/outbox/relay`，无自动调度 Worker | 未实现（见 `OPS_OUTBOX_WORKER_REPORT.md`） | NOT_IMPLEMENTED |
| SLA-01 | 仅 `due_at` 派生的 `slaOverdue` 与 `support.sla_hours` 设置，无 SLA 引擎 | 未实现（见 `SLA_IMPLEMENTATION_REPORT.md`） | NOT_IMPLEMENTED |
| DEP-01 | `pnpm audit`：705 依赖，3 critical / 18 high / 31 moderate / 6 low | 仅重算并留证，未升级修复 | OPEN |
| FILE-01 | 上传无魔数检测（无 `file-type` 依赖）；MinIO/ClamAV 为外部依赖 | 仅核查留证，未修复 | OPEN |
| MEDIA-01 | GCOS Media 原生模块不存在 | 仅交付架构/数据/契约/RLS/前端设计文档 | NOT_IMPLEMENTED |

## 4. 复用的既有接口/文件清单（Media 设计依据）

- `apps/api/src/ops/platform-ops.controller.ts`（任务中心路由 `:731-822`）
- `apps/api/src/ops/ops-task.service.ts`、`apps/api/src/ops/ops-task.service.test.ts`、`apps/api/src/ops/ops-task.permissions.test.ts`
- `apps/api/src/ops/persistence/postgres-ops-store.ts`、`postgres-ops-read.store.ts`、`postgres-ops-repositories.ts`、`ops-context.ts`
- `apps/api/src/ops/ops.dispute.service.ts`、`ops.ports.ts`
- `apps/api/src/order/order.service.ts`（:116-128 信任模型注释、:499-505 INSERT、:575-603 `resolveAccess`）
- `apps/web/src/lib/api-endpoints.ts:240-241`（`platform_ops_tasks_get` / `platform_ops_tasks_id_get`）
- `scripts/phase36-db-verify.sh`（隔离验证脚本范式；本包新增 `scripts/unified_0056_0057_db_verify.sh`）

## 5. 结论

基线明确、工作区干净、可复现；安全底座两项缺陷（DB-ISO-01、DR-MIG-06）与任务中心两项缺陷（OPS-TASK-01、OPS-AUDIT-01）已完成真实修复并通过隔离/单测验证；Worker/SLA/依赖/文件安全/Media 原生模块未在本轮完成，状态如实记录于 `FINAL_DELIVERY_REPORT.md`。
