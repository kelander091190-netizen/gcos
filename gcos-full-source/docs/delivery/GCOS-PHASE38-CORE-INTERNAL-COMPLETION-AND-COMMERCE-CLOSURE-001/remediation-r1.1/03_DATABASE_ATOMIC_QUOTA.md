# 03 — 数据库级原子配额

## 1. 结论

**DATABASE_QUOTA_RESERVATION：PASS**  
**MULTI_INSTANCE_CONCURRENCY：PASS**

R1 的 `QuotaReservationLedger` 是单进程 Map/Mutex 实现，只能证明单实例内串行化，不能阻止两个 Pool、两个进程或两个服务实例同时超额。R1.1 用 PostgreSQL 事务级锁和持久化 reservation 表替代该机制。

## 2. 迁移

新增：

- `infrastructure/db/0072_phase38_r1_1_database_quota_reservation.sql`
- `infrastructure/db/0072_phase38_r1_1_database_quota_reservation.down.sql`

新增对象：

- 表：`public.quota_reservation`
- 函数：
  - `public.gcos_quota_reserve(...)`
  - `public.gcos_quota_confirm(...)`
  - `public.gcos_quota_release(...)`
  - `public.gcos_quota_expire_stale(...)`
  - `public.gcos_meter_and_confirm(...)`

Down migration 只删除本轮新增对象，不触碰既有对象。

## 3. reservation 表

核心字段：

```sql
CREATE TABLE IF NOT EXISTS public.quota_reservation (
  id               CHAR(26) PRIMARY KEY,
  tenant_id        CHAR(26) NOT NULL REFERENCES public.tenant(id),
  metric           TEXT NOT NULL CHECK (metric ~ '^[a-z0-9_.:-]{1,64}$'),
  billing_period   TEXT NOT NULL CHECK (length(billing_period) BETWEEN 1 AND 64),
  quantity         INTEGER NOT NULL CHECK (quantity > 0 AND quantity <= 1000000),
  state            TEXT NOT NULL CHECK (
    state IN ('RESERVED','CONFIRMED','RELEASED','EXPIRED')
  ),
  idempotency_key  TEXT NOT NULL CHECK (length(idempotency_key) BETWEEN 1 AND 200),
  quota_limit      INTEGER NOT NULL CHECK (quota_limit >= 0),
  plan_id          TEXT,
  subscription_id  TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at       TIMESTAMPTZ,
  CONSTRAINT quota_reservation_idem_uq UNIQUE (tenant_id, idempotency_key)
);
```

RLS 已启用并强制，policy 使用 `app.tenant_id`。测试角色 `gcos_test_app` 仅被授予测试库所需 SELECT 权限，用于 NOBYPASSRLS 隔离证明。

## 4. 事务级锁与重新读取

`gcos_quota_reserve()` 在同一事务内：

1. 以 `hashtextextended(tenant_id || '|' || metric || '|' || billing_period, 0)` 取得 `pg_advisory_xact_lock`。
2. 重新读取周期内已确认 `usage_event` 用量。
3. 重新读取当前仍为 `RESERVED` 的预留。
4. 重新读取服务端权威 quota limit。
5. 判断 `used + reserved + quantity <= limit`。
6. 成功则插入 `RESERVED` 行；失败返回拒绝结果，不写业务数据。

不使用 NUL 字节构造 lock key；初版 `E'\x00'` 在 PL/pgSQL 中产生非法 UTF8 字节，已改为确定性 `|` 分隔字符串。

## 5. 状态机与 CAS

状态：`RESERVED → CONFIRMED | RELEASED | EXPIRED`

- `confirm` 只对 `RESERVED` 生效，重复确认不会二次改变状态。
- `release` 只对 `RESERVED` 生效，已确认的预留不可释放。
- 重复 `release` 幂等，不会凭空增加容量。
- `expire_stale` 只处理超期仍为 `RESERVED` 的行。

## 6. 同事务计量桥

`public.gcos_meter_and_confirm()` 使用 `SECURITY DEFINER`，在单个事务内：

1. 按稳定幂等键定位 reservation。
2. 从 reservation 读取服务端 metric 与 quantity。
3. 写入 `usage_event`。
4. 确认 reservation。

这解决了 platform worker 无 `app.tenant_id` GUC 时无法直接写 tenant RLS 表的问题。函数不接收客户端 metric 或 quantity。

## 7. 仓储封装无内存 fallback

`apps/api/src/unified/database-quota.repository.ts` 提供：

- `reserveOn(client, input, idempotencyKey?)`
- `findByKeyOn(client, tenantId, idempotencyKey)`
- `confirmOn(client, tenantId, reservationId)`
- `releaseOn(client, tenantId, reservationId)`
- `expireStale(olderThan)`
- `countByState(tenantId, state)`

所有方法直接使用传入的 PG client。DB 失败必须抛出，不返回内存近似结果。

## 8. 并发证据

`apps/api/src/unified/phase38-r1-1-db-quota.integration.test.ts` 在真实 PG16 上使用三个 Pool（admin、instanceA、instanceB）验证 10 项：

1. 多连接争抢最后一个配额，恰好一个赢。
2. 两个独立实例不能同时赢。
3. 同幂等键重放不重复计量。
4. 重复确认 CAS 拒绝。
5. release 后释放容量，重复 release 幂等。
6. confirmed 不可 release。
7. 事务 rollback 不留 reservation。
8. 不同租户不争用。
9. 不同计费周期不争用。
10. live reservation 参与 limit 判断。

首轮因测试间 RESERVED 行污染导致后续用例失败，已加入 `beforeEach` 清理并在格式化后重跑。详见 `evidence/db_quota_concurrency*.log` 与 `07_PG16_CONCURRENCY_EVIDENCE.md`。
