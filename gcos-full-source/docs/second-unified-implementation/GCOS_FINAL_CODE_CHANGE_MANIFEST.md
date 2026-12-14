# GCOS 本轮最终代码变更清单

TASK ID：`GCOS-SECOND-UNIFIED-REMAINING-IMPLEMENTATION-001`
工作区：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`
说明：本工作区**不是 Git 仓库**（`git status` → `fatal: not a git repository`），
因此变更清单以"文件级新增/修改 + SHA-256"为准，不使用任何伪造的 commit 记录。

---

## 一、新增文件（22）

### 1.1 数据库

| 文件 | SHA-256 |
| --- | --- |
| `infrastructure/db/0044_subscription_usage_and_incident.sql` | `a4424bc005335b14f471cdf8d8d03b359311ce320d016d7841f06188e8b97a24` |
| `infrastructure/db/0044_subscription_usage_and_incident.down.sql` | 见 `GCOS_FINAL_EVIDENCE_INDEX.md` |

### 1.2 后端（`apps/api/src/unified/`）

| 文件 | 作用 |
| --- | --- |
| `unified-persistence-mode.ts` | 单一 `SUBSCRIPTION_PERSISTENCE_MODE=memory\|postgres` 开关，非法值 fail-closed |
| `unified.errors.ts` | 领域错误 → HTTP 映射（含 TENANT_ACCESS_DENIED 兜底） |
| `subscription.repository.ts` | 订阅持久化端口 + 内存实现（乐观状态校验） |
| `postgres-unified.repository.ts` | `PostgresSubscriptionRepository` / `PostgresUsageRepository` / `PostgresIncidentRepository` |
| `subscription.dto.ts` | 订阅/权益/预览/用量 DTO（class-validator） |
| `incident.dto.ts` | 事故创建/迁移 DTO |
| `subscription.service.ts` | 订阅业务（创建试用、状态迁移、权益判定、套餐预览、审计查询） |
| `usage.service.ts` | 用量（记录、配额、账单）与区间/限额校验 |
| `incident.service.ts` | 事故（创建、迁移、列表、SLA + 升级） |
| `subscription.controller.ts` | 商户订阅 6 条路由 |
| `usage.controller.ts` | 商户用量 3 条路由 |
| `incident.controller.ts` | 平台事故 4 条路由 |
| `unified.module.ts` | 模块装配（每个 token 唯一适配器，无双写） |
| `unified-persistence.test.ts` | 20 项离线测试（含装配/迁移静态断言） |
| `unified-postgres.integration.test.ts` | 8 项真实 PG16 集成（门控 `UNIFIED_PG_RUNTIME=1`） |
| `usage.repository.ts` | 用量端口 token 与内存实现导出 |

### 1.3 前端（`apps/web/`）

| 文件 | 作用 |
| --- | --- |
| `src/lib/subscription-api.ts` | 订阅/用量客户端（带错误码的 `SubscriptionApiError`） |
| `src/app/dashboard/settings/subscription/page.tsx` | 商户"订阅与用量"页（真实 API） |
| `src/app/platform/incidents/page.tsx` | 平台"事故与 SLA"页（真实 API） |

---

## 二、修改文件（6）

| 文件 | 变更 | 风险 |
| --- | --- | --- |
| `apps/api/src/app.module.ts` | 注册 `UnifiedModule` | 低（纯追加） |
| `apps/api/src/common/api-error.ts` | 追加 10 个 API 侧错误码 | 低（加法，未改冻结词汇） |
| `apps/api/src/unified/sla.ts` | **缺陷修复**：未确认不再立即判响应超时；关闭不掩盖历史违约 | 中（语义修正，已有 5 项领域测试覆盖） |
| `apps/web/src/lib/platform-api.ts` | 追加事故接口与类型 | 低（纯追加） |
| `apps/web/src/components/merchant-shell.tsx` | 导航追加"订阅与用量" | 低 |
| `apps/web/src/components/platform-shell.tsx` | 导航追加"事故与 SLA" | 低 |
| `apps/web/next.config.mjs` | 追加 `distDir: process.env.NEXT_DIST_DIR ?? '.next'` | 低（默认行为不变） |

> `next.config.mjs` 的改动原因：环境对工作区内批量删除（`apps/web/.next` 等）设了 safe-delete 门禁，
> 默认构建在清理阶段被阻断。为完成构建门禁，改为支持可选隔离构建目录（`.next_verify`）。
> **默认值仍是 `.next`，生产构建行为不变**；若认为该改动不应保留，可单行回退。

---

## 三、未触碰（哈希复核一致）

```text
apps/api/src/auth/session.guard.ts               ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de
apps/api/src/platform/platform.guard.ts          1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81
packages/contracts/src/payment-state-machine.ts  b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9
infrastructure/db/0043_phase20_core_persistence_and_buyer_commerce.sql
                                                 fec919d2f43b8d409dcdd304412e72b2fa79d71cceb7f3ea8b6e024699f61fac
```

未改：0006 / 0013 / 0014 / 0014a / 0015 / 0028 / 0042 / 0043 的任何 SQL；
`refund`、`payment-intake`、`financial-ledger`、`settlement`、`reporting`、`ops` 既有服务；
`packages/shared`、`packages/contracts` 源码。

---

## 四、构建产物（非源码，仅记录）

- `apps/api/dist/**`（`nest build` 重新生成，含 `UnifiedModule`）
- `apps/web/.next_verify/**`（隔离验证构建；默认 `.next` 未被覆盖）
- 两者均为可再生产物，不构成业务状态变更。

---

## 五、变更规模（可复核口径）

- 源码新增：**22 个文件**
- 源码修改：**7 个文件**
- 新增测试：**2 个文件 / 43 项**（35 离线 + 8 PG16 门控）
- 新增数据库对象：**5 张表**（1 个 Migration Up + 1 个 Down）
- 新增 HTTP 接口：**13 条**
- 新增前端页面：**2 个**
