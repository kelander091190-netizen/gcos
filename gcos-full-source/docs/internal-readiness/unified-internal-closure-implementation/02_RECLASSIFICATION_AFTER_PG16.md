# 02 — PG16 实测后的分类再审查（SUB / USAGE / OPS）

- 任务：`GCOS-UNIFIED-INTERNAL-CAPABILITY-CLOSURE-IMPLEMENTATION-001`
- 阶段：C 阶段剩余工作 — 分类再审查（任务书执行要求第 2 项）
- 依据：B 阶段 8/8 PG16 集成测试实测 + 源码行号级核对
- 执行时间：2026-12-15 04:13

---

## 0. 结论摘要

此前判据「缺 DB 持久化落地者不得判 A」在本次 PG16 实测后**需要按三层能力拆解**，不能笼统使用：

| 层 | 定义 | 本次实证 |
|---|---|---|
| **L1 Repository 持久化能力** | `PostgresXxxRepository` 存在、SQL 正确、能在真实 PG16 上读写 | **已具备**（8/8 PASS） |
| **L2 运行时接入能力** | 生产/默认运行路径是否实际选用 Postgres 适配器 | **未接入** —— 默认 `memory`，切 `postgres` 需 env 授权，且任务书明令禁止切换 |
| **L3 端到端业务能力** | 产品级入口（API + 前端 + 业务编排）是否完整可用 | **部分具备**，逐项见 §3 |

**关键判断**：L1 已具备不代表 L2/L3 具备；但此前把 L2 缺失写成「DB 持久化未落地」是**表述失真** —— 持久化代码已落地并通过真实 PG 验证，缺的是运行时 cutover 授权，而这属于任务书明令禁止项，不应计为可内部闭合的 B 类缺口。

---

## 1. L1 — Repository 持久化能力（实测证据）

B 阶段 `unified-postgres.integration.test.ts` 8/8 PASS，逐项证明：

| 测试 | 实证的 Repository 能力 | 对应项 |
|---|---|---|
| persists a subscription aggregate and its CREATE audit row | `PostgresSubscriptionRepository.create` 写聚合 + CREATE 审计行 | SUB-001/002 |
| persists a state transition atomically with its audit row | `repository.transition` UPDATE + INSERT 同事务 | SUB-002/003 |
| rejects a stale transition against the stored state | `WHERE state = expected` 乐观并发，陈旧转换 409 | SUB-003 |
| enforces tenant isolation through FORCE RLS on read | FORCE RLS 读隔离，tenantB 读不到 tenantA | SUB-004 |
| rejects a cross-tenant write through the RLS WITH CHECK | RLS `WITH CHECK` 拒绝跨租户写，42501 | SUB-004 |
| keeps usage metering idempotent at the database level | `PostgresUsageRepository.insertOnce` + `ON CONFLICT (tenant_id,event_id) DO NOTHING` | USAGE-001 |
| persists incident state and SLA history across a fresh connection pool | `PostgresIncidentRepository` 跨新连接池持久化 | OPS-003 |
| refuses an illegal incident transition on persisted state | 持久化态下非法跳转 `INCIDENT_STATE_CONFLICT` | OPS-003 |

**结论**：L1 对 SUB-001~004、USAGE-001、OPS-003 **全部具备**，且带 RLS/幂等/事务原子性实证。这不是「源码存在但未验证」，而是**在隔离 PG16 上真实跑通**。

---

## 2. L2 — 运行时接入能力（源码实证）

`unified.module.ts` 的选择逻辑：

```text
:46-52  SUBSCRIPTION_REPOSITORY:
        readUnifiedPersistenceMode() === 'postgres' ? postgres : memory
:55-58  USAGE_REPOSITORY:
        readUnifiedPersistenceMode() === 'postgres' ? postgres : new InMemoryUsageRepository()
:64-70  INCIDENT_REPOSITORY:
        readUnifiedPersistenceMode() === 'postgres' ? postgres : memory
```

`unified-persistence-mode.ts`：

```text
:12   UNIFIED_PERSISTENCE_MODES = ['memory', 'postgres']
:15   UNIFIED_PERSISTENCE_MODE_ENV = 'SUBSCRIPTION_PERSISTENCE_MODE'
:20   const raw = (env[UNIFIED_PERSISTENCE_MODE_ENV] ?? 'memory')...
:25   非法值 fail-closed → throw SUBSCRIPTION_PERSISTENCE_MODE_INVALID
```

**结论**：L2 **未接入**（默认 memory）。切换需设置 `SUBSCRIPTION_PERSISTENCE_MODE=postgres`，属在线 cutover，**任务书明令禁止**。因此 L2 缺失不是「可内部闭合的功能缺口」，而是**授权边界**。

---

## 3. L3 — 端到端业务能力与逐项重判

| 项 | L1 Repository | L2 运行时 | L3 端到端 | 重判 | 理由 |
|---|---|---|---|---|---|
| **SUB-001** 套餐与 entitlement | ✅ PASS | 默认 memory | API 9 路由 + 前端订阅页 + 领域测试 15/15 | **A（内部验收可达）** | L1+L3 齐；L2 受授权冻结，不计功能缺口 |
| **SUB-002** 订阅生命周期与账单 | ✅ PASS | 默认 memory | `transition`/`renew` + controller 路由 + 领域测试 | **A（内部验收可达）** | 同上 |
| **SUB-003** 升级/降级/取消 | ✅ PASS | 默认 memory | `changePlan`/`previewPlanChange` + `POST plan-change`/`plan-preview` | **A（内部验收可达）** | 同上 |
| **SUB-004** 套餐权限执行 | ✅ PASS（跨租户写/读均被 RLS 拒） | 默认 memory | `evaluateEntitlement` + `GET entitlement` + 领域测试 | **A（内部验收可达）** | RLS 隔离实证是最强证据 |
| **USAGE-001** 资源事件计量 | ✅ PASS（数据库级幂等） | 默认 memory | API `POST events` + 前端 `UsageStatementPanel` | **A（内部验收可达）** | 幂等已实证；真实计费仍为 C |
| **USAGE-002** 额度、警告与超额 | ✅ PASS（quota 判定 WARNING） | 默认 memory | API `GET quota` 存在，**前端 0 命中** | **B** | 唯一缺口是前端入口（frontend-lead 实施中） |
| **USAGE-003** 资源费用账单 | ✅ PASS（bill NOT_PRICED / NONE） | 默认 memory | API `GET bill` + `UsageStatementPanel` 显示 NOT_PRICED | **A（内部验收可达）** | 未计价账单已完整；真实计价仍为 C |
| **OPS-003** 事故管理 | ✅ PASS（跨连接池 + 非法跳转拒） | 默认 memory | API `platform/ops/incidents` + 前端 incidents 页 + 13 操作写门 | **A（内部验收可达）** | 三层中 L1/L3 齐，L2 受授权冻结 |

### 3.1 「A（内部验收可达）」的严格定义

此处的 A **不等于**商业发布就绪，也不等于生产可用。它只表示：

1. 源码存在且经行号级实证；
2. HTTP API 端点存在；
3. 前端入口存在（USAGE-003 / OPS-003 / SUB-001~004）；
4. 真实 PG16 集成测试通过；
5. 默认运行路径仍为 memory，跨租户隔离在 PG 模式下经 RLS 实证。

`COMMERCIAL_RELEASE` 仍为 **NOT_READY**；L2 未 cutover 必须在最终矩阵中显式标注，不得省略。

### 3.2 8 项验收清单的对应修正

| 项 | 原分类 | 重判 | 依据 |
|---|---|---|---|
| FEE-007 费率模拟与审计 | B | **B（保持）** | 领域 `fee-simulation.ts` 齐、测试 PASS，但**无 controller**（backend-lead 实施中） |
| NOT-003 通知偏好与退订 | B | **B（保持）** | 领域齐、测试 PASS，但 API 与前端均 0 命中（实施中） |
| OPS-003 事故管理 | B | **A（内部验收可达）** | L1 8/8 PASS + API + 前端 + 写门 13 操作 |
| ORD-007 验收与自动完成 | B | **B（保持）** | 领域 `order-acceptance.ts` 齐，但无 controller、前端仅展示页 |
| TEN-007 租户导出与关闭 | B | **B（保持）** | 领域 `tenant-lifecycle.ts` 齐，但 API 与前端均 0 命中（实施中） |
| USAGE-001 资源事件计量 | B | **A（内部验收可达）** | L1 幂等 PASS + API + 前端面板 |
| USAGE-002 额度、警告与超额 | B | **B（保持）** | L1 PASS，但前端 0 命中（实施中） |
| USAGE-003 资源费用账单 | B | **A（内部验收可达）** | L1 PASS + API + 前端 NOT_PRICED 展示 |

**注意**：以上重判仅为**分类审查结论**，最终状态须在 backend-lead / frontend-lead 实施完成、独立 QA 复验后，写入 136 项追踪矩阵时确定。本报告不提前宣布任何项最终 PASS。

---

## 4. 对 54 项 B 类清单的影响

| 类别 | 数量 | 处置 |
|---|---:|---|
| 因 L1 实证可从 B 提升至 A（内部验收可达） | 7 | SUB-001/002/003/004、USAGE-001/003、OPS-003 |
| 维持 B（真实 API/前端缺口，实施中） | 4 | USAGE-002、FEE-007、NOT-003、TEN-007（ORD-007 另计） |
| 维持 B（其余 43 项） | 43 | 按 54 项清单逐项落实，不因本次重判自动闭合 |
| 维持 C | 2 | FEE-006、PAY-008（真实资金/Provider 阻断） |

**总账**：54 B + 2 C = 56，本轮重判 7 项为 A（内部验收可达），但**不减少 56 项总数**，仅在最终矩阵中改状态列并保留 L2 授权冻结标注。

---

## 5. 不得混淆的边界

| 边界 | 状态 |
|---|---|
| L1 Repository 已在 PG16 跑通 | ✅ 是 |
| 运行时默认已切 postgres | ❌ 否，仍 memory，且任务书禁止切换 |
| Mock / Sandbox / InMemory 被包装成真实能力 | ❌ 否，UI 明确标注 INTERNAL_SIMULATION / NOT_PRICED |
| 真实资金 / Provider / 渠道 | ❌ 未连接 |
| RLS 被绕过 | ❌ 否，实测 WITH CHECK 42501 拒绝 |
| 生产数据库 | ❌ 未连接 |
| `COMMERCIAL_RELEASE` | **NOT_READY**（不变） |
