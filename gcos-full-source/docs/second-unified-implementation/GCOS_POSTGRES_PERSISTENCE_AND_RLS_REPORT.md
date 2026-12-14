# GCOS 本轮 PostgreSQL 持久化与 RLS 报告

隔离环境：容器 `gcos-mvp05-s2-pg16-test`（`127.0.0.1:55432`，PostgreSQL 16.6）
数据库：`gcos_phase8_e2e_pg16_rt_001`
连接角色：DDL 用 `gcos_test_admin`；应用路径用 `gcos_app`（`APP_DB_PASSWORD` 注入，非 superuser）

---

## 一、Migration 0044 结构

文件与哈希：

```text
infrastructure/db/0044_subscription_usage_and_incident.sql
  a4424bc005335b14f471cdf8d8d03b359311ce320d016d7841f06188e8b97a24
infrastructure/db/0044_subscription_usage_and_incident.down.sql
  见 GCOS_FINAL_EVIDENCE_INDEX.md
```

### 1.1 表与约束

| 表 | 关键约束 | 语义 |
| --- | --- | --- |
| `merchant_subscription` | PK `id`；`UNIQUE(tenant_id)`；`UNIQUE(tenant_id,id)`；`CHECK state IN (5 态)`；`expires_at > effective_from` | 每租户唯一订阅 |
| `merchant_subscription_event` | `FK(tenant_id, subscription_id)`；`event IN (CREATE,ACTIVATE,PAUSE,RESUME,CANCEL,EXPIRE)`；`from_state` 可空（CREATE） | 只追加审计 |
| `usage_event` | `UNIQUE(tenant_id, event_id)`；`quantity 1..1_000_000`；`metric ~ ^[a-z0-9_.:-]{1,64}$` | 幂等计量 |
| `ops_incident` | `CHECK severity IN (SEV1..4)`；`CHECK state IN (7 态)` | 平台事故 |
| `ops_incident_event` | `FK(incident_id)`；`reason 1..200` | 只追加 SLA 源数据 |

索引：`merchant_subscription_event(tenant_id, occurred_at DESC)`、
`usage_event(tenant_id, metric, occurred_at DESC)`、
`ops_incident(state, created_at DESC)`、`ops_incident_event(incident_id, occurred_at)`。

### 1.2 RLS

```sql
ALTER TABLE public.merchant_subscription        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.merchant_subscription        FORCE ROW LEVEL SECURITY;
ALTER TABLE public.merchant_subscription_event  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.merchant_subscription_event  FORCE ROW LEVEL SECURITY;
ALTER TABLE public.usage_event                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usage_event                  FORCE ROW LEVEL SECURITY;
```

策略谓词（与 0043 完全一致，便于统一审计）：

```sql
USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::CHARACTER(26))
WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::CHARACTER(26))
```

`ops_incident` / `ops_incident_event` 为平台级对象（无 tenant 列），**不启用 RLS**，
依靠 `PlatformGuard` + `revoke all from PUBLIC, gcos_test_app` + 仅授予 `gcos_app` 来限定访问面。

### 1.3 最小权限

```text
merchant_subscription        SELECT, INSERT, UPDATE
merchant_subscription_event  SELECT, INSERT          （无 UPDATE/DELETE）
usage_event                  SELECT, INSERT          （无 UPDATE/DELETE）
ops_incident                 SELECT, INSERT, UPDATE
ops_incident_event           SELECT, INSERT          （无 UPDATE/DELETE）
```

执行后核验（`information_schema.role_table_grants`，grantee=`gcos_app`）：共 **12** 条授权，无越权项。

---

## 二、执行与结构验证

```text
$ psql -U gcos_test_admin -d gcos_phase8_e2e_pg16_rt_001 -v ON_ERROR_STOP=1 -f 0044_up.sql
BEGIN … CREATE TABLE ×5 … ALTER TABLE ×6 … DROP/CREATE POLICY ×3 … REVOKE … GRANT ×5 … COMMIT
```

结构核验：

```text
merchant_subscription        rls=t force_rls=t
merchant_subscription_event  rls=t force_rls=t
usage_event                  rls=t force_rls=t
ops_incident                 rls=f force_rls=f   （平台级，设计如此）
ops_incident_event           rls=f force_rls=f
```

该库当前 `public` 表总数 **114**（本轮精确新增 5 张）。

---

## 三、运行态隔离证据（最有价值的两条）

### 3.1 跨租户写入被 RLS 拒绝（SQLSTATE 42501）

测试 `unified-postgres.integration.test.ts` 内显式以 tenant B 绑定上下文，再插入 tenant A 的行：

```text
withTenant(pool, { tenantId: tenantB }, INSERT ... tenant_id = tenantA)
→ SQLSTATE 42501（RLS WITH CHECK 违规）
→ 复核该行未落库（rowCount = 0）
```

这不是"用另一个仓库方法查不到"的弱证明，而是数据库层真实拒绝写入。

### 3.2 跨租户读取不可见

```text
repositoryA.get(tenantA) → 返回本租户订阅
repositoryB.get(tenantB)  → null（FORCE RLS 过滤，非应用层过滤）
```

### 3.3 幂等由数据库约束担保

```text
INSERT ... ON CONFLICT (tenant_id, event_id) DO NOTHING RETURNING id
→ 首次 rowCount=1（RECORDED），重放 rowCount=0（DUPLICATE_IGNORED）
数据库内 usage_event 仅 1 行，quantity=9 未被放大
```

### 3.4 并发写落后状态被拒

```text
UPDATE ... WHERE tenant_id=$1 AND id=$2 AND state=$expected RETURNING *
→ 期望 TRIALING 而库里已是 ACTIVE 时 rowCount=0 → SUBSCRIPTION_STATE_CONFLICT
```

更新与审计行插入在同一事务内；任一失败整体回滚。

### 3.5 进程重启后状态可重建

API 进程 `83256` 被终止后以同配置重启为 `82544`；
`GET /platform/ops/incidents/:id` 与 `GET /merchant/subscription` 均返回终止前状态与完整事件历史。
→ `RESTART_PERSISTENCE_PASS`（限本轮三域）。

---

## 四、清理与残留

运行态夹具按精确 ID 删除后复核：

```text
merchant_subscription = 0
merchant_subscription_event = 0
usage_event = 0
ops_incident = 0
ops_incident_event = 0
```

未做 `TRUNCATE`、未重置共享表、未影响其他租户数据。
**0044 结构保留在隔离库**；Down 未执行（回滚属另一授权动作，本轮不做）。

---

## 五、治理缺口（必须保留）

1. **0044 未登记 V2 迁移账本**：`gcos_migration_registry_v2` 只覆盖 `0001`–`0026`；
   0027 及之后一直不在账本内，本轮沿用既成做法直接对隔离库执行，**未伪造账本行**。
2. **0043 仍未执行**：`service_profile`/`service_order`/`merchant_entity_binding` 等表不存在，
   服务履约真实路径仍 `BLOCKED_MIGRATION_0043`。
3. **默认模式仍是 memory**：`SUBSCRIPTION_PERSISTENCE_MODE` 未在部署配置中打开，未做在线 cutover；
   内存与 PG 两套实现并存但**不同时写**（每个 token 只有一个 provider）。
4. **未做生产库任何操作**：无生产连接、无生产 DDL、无生产数据变更。
