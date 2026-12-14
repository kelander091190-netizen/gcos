# Phase 10 Ops 请求幂等设计

## 1. 问题基线

Phase 9 故障注入 `G-F-06` 实测：三次完全相同的 `POST /buyer/ops/tickets` 产生三条 ticket、三条 outbox、三个 dedupe key，结论为 `DOCUMENTED_LIMITATION`。Phase 10 的目标是把该已验证的非幂等行为改为数据库级幂等，并保持业务行、审计、Outbox 与幂等声明同事务。

## 2. 数据库设计

新增 `infrastructure/db/0035_ops_idempotency.sql`：

```sql
CREATE TABLE public.ops_idempotency_request (
  id               CHAR(26)     PRIMARY KEY,
  scope            TEXT         NOT NULL CHECK (scope IN ('BUYER','MERCHANT','PLATFORM','SYSTEM')),
  principal_id     TEXT         NOT NULL,
  tenant_id        CHAR(26),
  tenant_key       TEXT         NOT NULL,
  operation        TEXT         NOT NULL CHECK (operation IN ('DISPUTE_CREATE','TICKET_CREATE')),
  idempotency_key  VARCHAR(128) NOT NULL,
  request_hash     CHAR(64)     NOT NULL CHECK (request_hash ~ '^[0-9a-f]{64}$'),
  result_ref       TEXT         NOT NULL,
  created_at       TIMESTAMPTZ  NOT NULL DEFAULT now(),
  CONSTRAINT ops_idempotency_request_uq
    UNIQUE (scope, principal_id, tenant_key, operation, idempotency_key)
);
```

设计要点：

- 并发保护完全依赖数据库唯一约束与 `INSERT ... ON CONFLICT DO NOTHING RETURNING id`，不是应用层 SELECT-then-INSERT。
- `request_hash` 是 canonical request body 的 SHA-256；只存摘要，不存明文正文。
- 幂等键作用域为 `(scope, principal_id, tenant_key, operation, idempotency_key)`：
  - 不同租户、不同操作、不同身份的同名 key 互不影响。
  - 商户身份由 SessionGuard 派生：`actor.id = tenantId`，`actor.role = userId`，因此 principal 是实际操作人员，tenant_key 是商户租户。
- `gcos_app` / `gcos_test_app` 仅 `SELECT, INSERT`；无 `UPDATE` / `DELETE` / `TRUNCATE`。
- 未启用 RLS：buyer 行没有 `tenant_id`，且该表不提供列表/读取 API；隔离由服务端 actor/tenant scope 与复合唯一键保证。

## 3. 应用设计

核心修改位于 `apps/api/src/ops/persistence/postgres-ops-store.ts`：

1. `claimIdempotency()` 在每个写事务开始时执行：
   - 计算 canonical SHA-256。
   - `INSERT ... ON CONFLICT DO NOTHING RETURNING id`。
   - 插入成功 → 继续业务写入。
   - 冲突且摘要相同 → `ROLLBACK` 并返回原 `result_ref`，标记 `replayed=true`，不写业务行/审计/Outbox。
   - 冲突但摘要不同 → `OpsDomainError('OPS_IDEMPOTENCY_CONFLICT')` 并回滚。
2. `createDispute()` / `createTicket()` 的 claim、业务行、`ops_audit_entry`、`ops_outbox_entry` 全部在同一个 `PoolClient` 事务中。
3. `GCOS_P9_API_FAULT_HOOK=PRE_COMMIT` 在 COMMIT 前；`POST_COMMIT` 在 COMMIT 后、响应返回前。两者都不改变事务语义。
4. `OpsAtomicService` 仅在 `!replayed` 时增加 committedWrites，避免把 replay 误计为新写入。

## 4. 真实调用点覆盖

| 调用点 | 路径 | Phase 10 状态 |
|---|---|---|
| 买家争议 | `POST /buyer/ops/disputes` | 接入 `OpsAtomicService.createDispute()` 与 `idempotencyKey` |
| 买家工单 | `POST /buyer/ops/tickets` | 接入 `OpsAtomicService.createTicket()` 与 `idempotencyKey` |
| 商户工单 | `POST /merchant/ops/tickets` | Phase 10 追加接入同一原子幂等路径；`ownerScope='MERCHANT'`，`tenantId=actor.id` |

DTO `CreateDisputeDto` / `CreateTicketDto` 均新增可选 `idempotencyKey?: string`，格式 `^[A-Za-z0-9._:-]{1,128}$`。未提供时由服务端使用请求摘要生成 `auto:<sha256>`，仍具备默认幂等性。

## 5. 不覆盖的范围

- Ops 的追加证据、回复、重开、通知已读等 append/status 操作未纳入本轮 create-request 幂等表；它们已有 append-only 或状态机语义，但不能宣称本轮对其做了数据库级幂等改造。
- 内存模式 / shadow 模式默认值未改变；幂等原子路径在 `postgres` 模式下才是权威写入。
- 未触碰 PAY-SM、支付、退款、Checkout、D-7、FeeLine 或冻结守卫。
- 商业发布仍 `NOT_READY`。
