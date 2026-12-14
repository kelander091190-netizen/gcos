# 01 — PG16 测试安全检查与运行结果

- 任务：`GCOS-UNIFIED-INTERNAL-CAPABILITY-CLOSURE-IMPLEMENTATION-001`
- 阶段：**A（安全检查）+ B（测试运行）**
- 授权：创始人已明确批准本任务实施
- 执行时间：2026-12-15 02:10–02:12（本地）
- 目标库：`gcos_phase8_e2e_pg16_rt_001` @ `gcos-mvp05-s2-pg16-test`（`127.0.0.1:55432`）

---

## 0. 结论

| 项 | 结果 |
|---|---|
| A. 安全检查 | **通过** — 两个选定租户均满足前置条件，无需改选 |
| B. 集成测试 | **8/8 PASS，exit code 0** |
| 清理验证 | **精确清理，零残留** — 测试前后 5 张表逐项一致 |
| 可重复性 | **两次独立运行均 8/8 PASS**，两次后均零残留 |
| 租户/用户/历史记录 | **未修改** — tenant 有效行测试前后均为 352 |
| 容器/密码/pg_hba/认证/RLS | **均未改动** |

**重要纠正**：此前记录为「8 项产品级 E2E 因 PG 28P01 环境阻断为 SKIP」。本次实际运行结果为 **8/8 PASS**。阻断已解除，且实测证明环境本身完全可用。

---

## A. PG16 测试安全检查

### A.1 测试选定租户（只读查询）

`beforeAll`（`:97-103`）执行：

```sql
SELECT id FROM public.tenant WHERE deleted_at IS NULL ORDER BY created_at ASC LIMIT 2
```

实测结果：

| 角色 | tenant_id | 现有订阅数 | 现有 usage_event 数 |
|---|---|---|---|
| **tenantA** | `TJGWRCDMMR2TVNS1EQX21MG0WB` | **0** | **0** |
| **tenantB** | `M4G8FWG49BJ45R4TA57M0MSMWV` | **0** | **0** |

### A.2 ChatGPT 指出的两个风险 —— 实测均不存在

| ChatGPT 指出的风险 | 实测 | 结论 |
|---|---|---|
| tenantA 若已有订阅，测试 1 创建会失败、测试 2 仍可能修改原有订阅 | tenantA 订阅数 **0** | **风险不存在** |
| tenantB 若已有订阅，测试 4 的空结果断言会失败 | tenantB 订阅数 **0** | **风险不存在** |

**无需从现有租户中改选**，`beforeAll` 的自然选择已满足全部前置条件。

### A.3 结构性保障（即使假设有订阅也不会污染历史数据）

即使不看当前数据，以下三项结构性约束也使污染不可能发生：

| 约束 | 实测 | 作用 |
|---|---|---|
| `merchant_subscription_tenant_uq UNIQUE (tenant_id)` | 存在 | 每租户**最多一条**订阅，测试 2 的 `repository.get(tenantA)` 只可能命中测试 1 创建的行 |
| `createTrial` 前置检查 `subscription.service.ts:98-104` | `if (await this.repository.get(tenantId)) throw SUBSCRIPTION_STATE_CONFLICT` | 已有订阅时**直接 409 拒绝**，不会写入 |
| `transition` 前置检查 `subscription.service.ts:137-144` | `const current = await this.repository.get(tenantId); if (!current) throw SUBSCRIPTION_NOT_FOUND` | 按 tenantId 精确取当前订阅 |

### A.4 逐测试写入与清理核对

| # | 测试 | 写入操作 | 目标表 | 清理方式 | 风险判定 |
|---|---|---|---|---|---|
| 1 | persists a subscription aggregate and its CREATE audit row | INSERT ×2 | `merchant_subscription`、`merchant_subscription_event` | `created.subscriptionIds.push`（`:150`） | **安全** |
| 2 | persists a state transition atomically with its audit row | UPDATE ×1、INSERT ×1 | `merchant_subscription`、`merchant_subscription_event` | 同一 `subscription_id`，已被测试 1 记录 | **安全** |
| 3 | rejects a stale transition against the stored state | **无写入** | — | — | **安全**（见 A.5） |
| 4 | enforces tenant isolation through FORCE RLS on read | **无写入**（纯读） | — | — | **安全** |
| 5 | rejects a cross-tenant write through the RLS WITH CHECK | 尝试 INSERT → **被拒绝** | `merchant_subscription`（未写入） | — | **安全**（见 A.6） |
| 6 | keeps usage metering idempotent at the database level | INSERT ×1（重放被 `ON CONFLICT DO NOTHING` 吞掉） | `usage_event` | `created.usageEventIds.push`（`:290`） | **安全** |
| 7 | persists incident state and SLA history across a fresh connection pool | INSERT ×1、UPDATE ×1、INSERT 事件 ×2 | `ops_incident`、`ops_incident_event` | `created.incidentIds.push`（`:317`） | **安全** |
| 8 | refuses an illegal incident transition on persisted state | INSERT ×1、INSERT 事件 ×1（非法 transition 无写入） | `ops_incident`、`ops_incident_event` | `created.incidentIds.push`（`:343`） | **安全** |

### A.5 测试 3 零写入证明

`repository.transition`（`postgres-unified.repository.ts:182-226`）实现顺序：

```text
:191  UPDATE public.merchant_subscription
        SET ... 
        WHERE tenant_id = $1 AND id = $2 AND state = $13
        RETURNING *
:215  if (!updated.rows[0]) {
:216    throw new UnifiedDomainError('SUBSCRIPTION_STATE_CONFLICT', 'Subscription state changed since it was read', 409)
:221  }
:222  await this.insertEvent(client, next.tenantId, next.id, record)   ← 仅在 UPDATE 成功后执行
```

测试 3（`:196-224`）传入 `id: 'stale'`（**数据库中不存在的 ID**），`UPDATE` 匹配 0 行 → `updated.rows[0]` 为空 → **在 `insertEvent` 之前抛错**。事务由 `withTenant` 的 `catch` 分支 `ROLLBACK`（`database.module.ts:79-81`）。

**结论：测试 3 零写入，不留任何痕迹。**

### A.6 测试 5 双重保护证明

**第一重 — RLS WITH CHECK**：

```text
表状态：merchant_subscription  relrowsecurity=t  relforcerowsecurity=t
策略：merchant_subscription_isolation  polcmd=*  polpermissive=t
  USING      : (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26))
  WITH CHECK : (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::character(26))
```

`withTenant`（`database.module.ts:69-75`）以事务级 `set_config('app.tenant_id', tenantId, true)` 绑定上下文。测试 5（`:242-249`）绑定 **tenantB** 却插入 `tenant_id = tenantA` 的行 → WITH CHECK 谓词失败 → PG 抛 `42501`。

**第二重 — 事务回滚**：`withTenant` 的 `catch` 分支执行 `ROLLBACK`，即使有任何部分写入也被撤销。

测试 5 结束后（`:255-259`）用 admin 复查 `plan_id = 'u-pg-cross'` 行数为 0，实测通过。

### A.7 权限结构（清理只能由 admin 执行）

| 表 | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|
| `merchant_subscription` | t | t | t | **f** |
| `merchant_subscription_event` | t | t | f | **f** |
| `usage_event` | t | t | f | **f** |
| `ops_incident` | t | t | t | **f** |
| `ops_incident_event` | t | t | f | **f** |

**应用角色 `gcos_app` 对全部 5 张表均无 DELETE 权限**。清理由 `afterAll` 通过 `admin` pool（`gcos_test_admin` 超级用户）执行。这是良好的权限最小化设计 —— 应用代码路径在物理上无法删除业务记录。

### A.8 清理逻辑精确性核对

`afterAll`（`:106-133`）按 ID 精确删除，**不含任何范围/条件删除**：

```sql
DELETE FROM public.merchant_subscription_event WHERE subscription_id = ANY($1::char(26)[])
DELETE FROM public.merchant_subscription       WHERE id             = ANY($1::char(26)[])
DELETE FROM public.usage_event                 WHERE id             = ANY($1::char(26)[])
DELETE FROM public.ops_incident_event          WHERE incident_id    = ANY($1::char(26)[])
DELETE FROM public.ops_incident                WHERE id             = ANY($1::char(26)[])
```

5 条 DELETE 全部以**本次创建的 ULID 数组**为条件（`created.subscriptionIds` / `created.usageEventIds` / `created.incidentIds`），无 `WHERE tenant_id`、无 `TRUNCATE`、无无界删除。

**清理覆盖完整性**：
- 测试 1/2 的 subscription 与其 event → 由 `subscriptionIds` 覆盖（测试 2 的 event 的 `subscription_id` 即测试 1 记录的 ID）
- 测试 6 的 usage_event → 由 `usageEventIds` 覆盖
- 测试 7/8 的 incident 与其 event → 由 `incidentIds` 覆盖

### A.9 异常退出残留识别方案

若测试进程被 SIGKILL / 断电 / OOM 导致 `afterAll` 未执行，可通过以下**唯一特征标记**精确识别本次残留（这些标记值在业务数据中不存在）：

| 表 | 识别条件 |
|---|---|
| `merchant_subscription` | `plan_id IN ('u-pg-suite', 'u-pg-cross')` |
| `usage_event` | `event_id LIKE 'unified-pg-%'` |
| `ops_incident` | `title IN ('PG16 incident persistence probe', 'PG16 illegal jump')` |
| `merchant_subscription_event` | 经 `subscription_id` 关联上述订阅 |
| `ops_incident_event` | 经 `incident_id` 关联上述事故 |

本次运行**未发生异常退出**，测试前后基线完全一致（见 B.3），无需使用该方案。

### A.10 未执行的操作（严格遵守创始人约束）

| 禁止项 | 状态 |
|---|---|
| 修改现有租户 | **未执行** |
| 修改现有用户 | **未执行** |
| 修改历史业务记录 | **未执行** |
| 重建容器 | **未执行** |
| 重置密码 | **未执行** |
| 修改 `pg_hba.conf` | **未执行** |
| 关闭认证 | **未执行** |
| 绕过 RLS | **未执行** |
| 执行 Migration Up/Down | **未执行** |
| 切换默认 InMemory | **未执行** |
| 连接生产 DB / 真实 Provider / 真实资金 | **未执行** |
| 生产部署 / MFA enforce | **未执行** |
| 修改冻结文件 | **未执行**（三哈希仍 MATCH） |
| 改变 `fact.to` 唯一履约成功出口 | **未执行** |

全部数据库操作为 `SELECT` 只读查询；全部写入由测试代码自身在隔离库内完成并自行清理。

---

## B. PG16 测试运行结果

### B.1 凭据注入方式

按创始人决定，四个变量**仅在测试进程内临时设置**，从本机受控环境只读获取：

| 变量 | 值来源 | 是否打印 | 是否落盘 | 是否提交 GitHub |
|---|---|---|---|---|
| `UNIFIED_PG_RUNTIME` | 字面量 `1` | — | — | — |
| `UNIFIED_PG_HOST` | 字面量 `127.0.0.1` | — | — | — |
| `UNIFIED_PG_PORT` | 字面量 `55432` | — | — | — |
| `UNIFIED_PG_ADMIN_USER` | 字面量 `gcos_test_admin` | — | — | — |
| `UNIFIED_PG_ADMIN_PASSWORD` | 容器环境变量 `POSTGRES_PASSWORD`（`docker inspect` 只读） | **否** | **否** | **否** |
| `APP_DB_PASSWORD` | 容器环境变量 `APP_PASSWORD`（`docker inspect` 只读） | **否** | **否** | **否** |

凭据仅作为进程环境变量传入 `npx vitest run`，未写入任何文件。日志已做敏感扫描，**0 命中**。

### B.2 测试结果

**第一次运行**（默认 reporter）：

```text
 RUN  v2.1.9 E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/apps/api

 ✓ src/unified/unified-postgres.integration.test.ts (8 tests) 132ms

 Test Files  1 passed (1)
      Tests  8 passed (8)
   Start at  02:11:33
   Duration  902ms
```

`EXIT_CODE = 0`

**第二次运行**（verbose reporter，逐项明细）：

```text
 ✓ ... > persists a subscription aggregate and its CREATE audit row
 ✓ ... > persists a state transition atomically with its audit row
 ✓ ... > rejects a stale transition against the stored state
 ✓ ... > enforces tenant isolation through FORCE RLS on read
 ✓ ... > rejects a cross-tenant write through the RLS WITH CHECK predicate
 ✓ ... > keeps usage metering idempotent at the database level
 ✓ ... > persists incident state and SLA history across a fresh connection pool
 ✓ ... > refuses an illegal incident transition on persisted state

 Test Files  1 passed (1)
      Tests  8 passed (8)
   Start at  02:11:46
   Duration  920ms
```

`EXIT_CODE = 0`

### B.3 清理验证（测试前 / 测试后逐项比对）

| 表 | 测试前 | 第一次运行后 | 第二次运行后 |
|---|---|---|---|
| `merchant_subscription` | 0 | 0 | 0 |
| `merchant_subscription_event` | 0 | 0 | 0 |
| `usage_event` | 0 | 0 | 0 |
| `ops_incident` | 0 | 0 | 0 |
| `ops_incident_event` | 0 | 0 | 0 |
| `tenant`（有效行） | 352 | 352 | 352 |

`diff` 比对结果：**IDENTICAL**（两次运行后均与测试前基线逐字节一致）。

**结论：本次创建的订阅、计量、事故记录均已精确清理，零残留。租户与历史业务记录未被修改。**

### B.4 8 项测试实际验证的内容

| # | 测试 | 实证的 PRD 能力 |
|---|---|---|
| 1 | persists a subscription aggregate and its CREATE audit row | 订阅聚合 PG 持久化 + CREATE 审计行同事务落库 |
| 2 | persists a state transition atomically with its audit row | 状态转换与审计行**原子性**（TRIALING→ACTIVE） |
| 3 | rejects a stale transition against the stored state | 乐观并发控制（`WHERE state = expected`）拒绝陈旧转换 |
| 4 | enforces tenant isolation through FORCE RLS on read | **FORCE RLS 读隔离**：tenantA 可读自身、tenantB 读不到 |
| 5 | rejects a cross-tenant write through the RLS WITH CHECK | **RLS WITH CHECK 写隔离**：跨租户 INSERT 被 42501 拒绝且零残留 |
| 6 | keeps usage metering idempotent at the database level | **数据库级幂等**：`ON CONFLICT (tenant_id,event_id) DO NOTHING`，重放返回 DUPLICATE_IGNORED；quota 判定 WARNING；bill 为 NOT_PRICED / monetaryEffect NONE |
| 7 | persists incident state and SLA history across a fresh connection pool | 事故状态与 SLA 历史**跨新连接池持久化**（非内存态） |
| 8 | refuses an illegal incident transition on persisted state | 非法状态跳转在持久化态下被 `INCIDENT_STATE_CONFLICT` 拒绝 |

第 4、5、7 项尤其关键：它们证明**数据真实落在 PostgreSQL 且 RLS 隔离生效**，而非 InMemory 模拟。

### B.5 证据文件

| 文件 | 大小 | SHA-256 |
|---|---|---|
| `evidence/PG16_PRE_TEST_BASELINE.txt` | 122 B | `7f099698fae9ee2f7cb0a484fced0eacf5160ff92d118d4e0f9d930bde9432f2` |
| `evidence/PG16_INTEGRATION_RUN.log` | 693 B | `96fafc3e0896100051ac79f3bf87a3142c697489b17e8ea7885cbf56f0d5a5f3` |
| `evidence/PG16_INTEGRATION_RUN.exitcode.txt` | 2 B | `9a271f2a916b0b6ee6cecb2426f0b3206ef074578be55d9bc94f6f3fe3ab86aa` |
| `evidence/PG16_POST_TEST_BASELINE.txt` | 122 B | `7f099698fae9ee2f7cb0a484fced0eacf5160ff92d118d4e0f9d930bde9432f2` |
| `evidence/PG16_INTEGRATION_RUN_VERBOSE.log` | 1,154 B | `f9088e3af0c745fc14ba61c7e5dc3318dc234ed16a09444186a0786ea0a0ea1c` |
| `evidence/PG16_INTEGRATION_RUN_VERBOSE.exitcode.txt` | 2 B | `9a271f2a916b0b6ee6cecb2426f0b3206ef074578be55d9bc94f6f3fe3ab86aa` |
| `evidence/PG16_POST_TEST_RUN2_BASELINE.txt` | 122 B | `7f099698fae9ee2f7cb0a484fced0eacf5160ff92d118d4e0f9d930bde9432f2` |

测试前/后基线 SHA-256 **完全相同**（`7f099698…`），构成零残留的密码学证明。

---

## C. 对既有记录的纠正

| 既有记录 | 本次实测 | 处置 |
|---|---|---|
| 「8 项产品级 E2E 因 PG 28P01 环境阻断为 SKIP」 | **8/8 PASS** | 阻断已解除；根因为 `APP_DB_PASSWORD` 值错误（见 `00_PRE_IMPLEMENTATION_READONLY_VERIFICATION.md` §5.4） |
| 「PG 28P01 根因为凭据不匹配、原因未定」 | 根因确定：`gcos_app` 正确密码 = 容器 `APP_PASSWORD`（= `db.env` 中同值，43 字符） | 已定位到具体值与来源 |
| 8 项验收分类「全部判 B」 | **需重新评估** —— 第 4/5/7 项已实证 PG 持久化与 RLS 隔离 | 在集中实施阶段按实测证据重新分类 |

**注意**：`UNIFIED_PG_RUNTIME` 未设 `'1'` 时 `describePg` 走 `describe.skip`（`:26`）。此前 8/8 SKIP 的直接原因是该变量未设置，而非仅凭据问题 —— 但即使凭据正确，不设此变量仍会 SKIP。本次已同时满足两者。

---

## D. 状态声明

- 本阶段未修改任何业务源码、配置、数据库结构或 Migration
- 冻结三哈希 **MATCH**（`ae4ce7cd…` / `1f2cf6c2…` / `b2eb4b06…`）
- 默认持久化仍为 **memory / InMemory**，未 cutover
- `MFA_ENFORCEMENT_MODE` 仍为 **shadow**
- `COMMERCIAL_RELEASE` 仍为 **NOT_READY**
- 9 项 `BLOCKED_AUTH` 仍为未获授权；10 项 `BLOCKED_EXTERNAL` 仍为外部依赖阻断
- 本报告不构成任务完成认定，不替代独立审计
