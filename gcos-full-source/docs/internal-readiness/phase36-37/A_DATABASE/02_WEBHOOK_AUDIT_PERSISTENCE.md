# 02 — Webhook 审计 PG 持久化（0054）

TASK_ID: `GCOS-P36P37-A-DB-02`  |  责任: db-lead  |  日期: 2026-12-13

## 1. 结论
已将 Phase33 仅内存的 Webhook 审计 port 落地为**可持久化的 append-only PG 实现**，默认仍 memory（无生产 cutover）。新增 `provider_webhook_audit`（0054），实现 `PostgresWebhookAuditStore`，并用独立 mode 开关注入 DI。全部在隔离 PG16 验证通过（44/44）。

## 2. 源码 / Migration 路径
- Migration: `infrastructure/db/0054_phase36_webhook_audit.sql` + `.down.sql`
- Port（既有，未改）: `apps/api/src/providers/provider-binding.store.ts:17-25`
- 记录类型（既有，未改）: `apps/api/src/providers/provider.types.ts:267-282`
- 写入点（既有，未改）: `apps/api/src/providers/provider-webhook.service.ts:84/114/145`
- 新增 PG adapter: `apps/api/src/providers/adapters/postgres-webhook-audit.store.ts`
- 新增 mode: `apps/api/src/providers/webhook-audit-persistence-mode.ts`（env `WEBHOOK_AUDIT_PERSISTENCE_MODE`，默认 `memory`，未知值 fail-closed）
- DI 接线（最小改动）: `apps/api/src/providers/providers.module.ts` 的 `PROVIDER_WEBHOOK_AUDIT_STORE` factory
- 单测: `webhook-audit-persistence-mode.test.ts`、`adapters/postgres-webhook-audit.store.test.ts`

## 3. 安全不变量（实测）
- ENABLE + FORCE RLS；租户分支 `tenant_id=gcos_tenant_id()`；平台分支 `app.platform_ops_scope='1' AND app.platform_actor_id` 非空（双 GUC fail-closed）。NULL tenant 行（验签失败/租户未解析）**仅**平台双 GUC 可见。
- append-only：0030 `gcos_phase1_append_only_guard` BEFORE UPDATE/DELETE 触发器；gcos_app 仅 SELECT+INSERT，无 UPDATE/DELETE，NOBYPASSRLS。
- **append-only 多记录语义（按 team-lead/backend-lead 更正）**：审计表**无** `UNIQUE(provider_id, provider_event_id)`、**无** ON CONFLICT；每次 ingest 尝试各写一行，各自 ULID PK。同一事件重放产生 2 行（RECORDED_PENDING_REVIEW + DUPLICATE_SUPPRESSED）。事件级去重**只**在 0036 `provider_webhook_event` 业务表完成（其自身 UNIQUE + ON CONFLICT DO NOTHING）。索引 `(provider_id, provider_event_id, created_at)` 为非唯一。
- `authoritative BOOLEAN DEFAULT FALSE CHECK(authoritative=FALSE)`；仅存 payload SHA-256，不存原始 payload / 密钥 / PII。
- 双 GUC 写入：NULL tenant 行的平台 actor 固定为 server-side `PROVIDER_WEBHOOK_INGEST`，从不由未验签 payload 派生。

## 4. 验证证据（`evidence/02_PG16_ISOLATED_VERIFY.log` §4/§6-10）
- 无 GUC / 仅 scope / 仅 actor → 0 行；双 GUC → 可见并可写（NULL tenant 行）。
- 租户 A 见自身 1 行、见租户 B 0 行（跨租户拒绝）。
- 重放产生 2 条审计行（initial+DUPLICATE_SUPPRESSED）；业务事件表 dedupe 后仅 1 行；authoritative=TRUE 被 CHECK 拒绝；UPDATE/DELETE 被守卫拒绝。
- 新会话读回 `evt-A1`（重启读取证明）；Up→Down→ReUp→final Down 通过。

## 5. 边界 / BLOCKED
- **BLOCKED_AUTH**：0054 未注册权威账本 V2（Phase B 未授权），不写 APPLIED；生产执行未授权。
- **BLOCKED_EXTERNAL**：真实 Provider 无凭据/corridor；审计数据来源为 Mock/Sandbox/Synthetic，`authoritative:false`，不驱动资金/订单/订阅终态。
- 默认 `memory`，PG 模式需显式授权切换；不自动 cutover、不 dual-write。
