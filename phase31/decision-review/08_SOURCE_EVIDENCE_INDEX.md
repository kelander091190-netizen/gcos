# 08 五项决策源码证据索引（只读核验）

任务：`GCOS-PHASE31-PRESTART-FIVE-DECISIONS-READONLY-001`
审计员：`p30-auditor`
核验日期：2026-12-13
性质：**只读索引**。本文件不表示任何 Phase31 功能已实施、已测试或已交付。

---

## 0. Git 基线归属（全局适用，后文不再逐条重复）

| 项目 | 实测值 | 证据来源 |
|---|---|---|
| 权威工作区 | `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127` | 任务书指定 |
| 工作区根目录 Git 状态 | **不是 Git 仓库**：`fatal: not a git repository (or any of the parent directories): .git` | `git rev-parse HEAD`（工作区根） |
| 唯一 Git 交付副本 | `GCOS_PHASE30_REMEDIATION_GIT` | `find . -maxdepth 4 -name .git -type d` |
| 交付副本 HEAD | `2c65f7bc41d21551c1d9fe04b79ce10f044dd532`（分支 `main`） | `git rev-parse HEAD` / `git branch --show-current` |
| 交付副本 remote | `https://github.com/kelander091190-netizen/gcos.git` | `git remote -v` |
| 工作区干净度 | `git status --short` 输出 0 行 | `git status --short \| wc -l` = 0 |
| `git ls-remote origin HEAD refs/heads/main` | `2c65f7b… HEAD` / `2c65f7b… refs/heads/main` | 实跑 |
| GitHub `get_commit("main")` | `2c65f7bc…`，message `GCOS Phase30 delivery gate final wording`，2026-12-12T21:45:49Z | GitHub MCP |
| GitHub `get_commit(2c65f7b…)` | 同上，一致 | GitHub MCP |

**关键披露（必须随索引一并阅读）**

1. GitHub main 仓库根目录**只含审计交付物**：`00_AUDIT_README.md` … `06_INTEGRITY_MANIFEST.txt`、`evidence/`、`phase29/`、`phase30/`。
2. GitHub main 上 `infrastructure/db` → **NOT_FOUND**（`get_file_contents` 返回 path does not exist）。
3. GitHub main 上 `docs/internal-readiness/phase31` → **NOT_FOUND**。
4. 本地 `docs/internal-readiness/phase31/00_PHASE31_AUDIT_SYNTHESIS.md`、`01_PHASE31_STATUS.md` **真实存在**，但在交付副本中为 `NOT_TRACKED`，且 GitHub main 不存在。二者 SHA256 见 §6。
5. 因此：**下文所有业务源码 / Migration 文件在 GitHub main 的所属 commit 均为 `NOT_TRACKED_ON_GITHUB_MAIN`**（仅在本地工作区存在）。唯一可归属 commit 的交付文档是 `phase30/final-entry-closure/*`，由 commit `b9a9e19d8f43ee17af3e8eb2e231d90b659bc2e4`（`GCOS Phase30 final entry integrity closure`）引入，并存在于 HEAD `2c65f7b…` 树中。
6. 所有行号均为本地工作区文件实测（`cat -n` / `grep -n`），未从报告转抄。

---

## 1. 决策 1 — Migration 0044 是否登记账本

| 路径 | 行号 | GitHub commit | SHA256 / 证据说明 |
|---|---|---|---|
| `infrastructure/db/0044_subscription_usage_and_incident.sql` | `:4-6` 语义声明；`:23` `CREATE TABLE public.merchant_subscription`；`:43` `merchant_subscription_event`；`:63` `usage_event`；`:78` `ops_incident`；`:90` `ops_incident_event`；`:107-112` 五表 ENABLE+FORCE RLS；`:114+` isolation policy | NOT_TRACKED_ON_GITHUB_MAIN | `a4424bc005335b14f471cdf8d8d03b359311ce320d016d7841f06188e8b97a24` — 0044 已写好真实表与 RLS，但"写好"≠"已登记/已执行" |
| `infrastructure/db/0044_subscription_usage_and_incident.down.sql` | 全文存在（Down 需独立验证，见 §9） | NOT_TRACKED_ON_GITHUB_MAIN | `cf4d70c76ec854dea9a83db00afc891e2eb78994d97faf7be6bd8f04cf46e3eb` |
| `infrastructure/db/postgres_migration_ledger_control_v2.sql` | `:15` 注释 `UP is 1..24; DOWN is 1..24`；`:653` `0001-0022, 48 rows`；`:665-712` 唯一权威 registry seed | NOT_TRACKED_ON_GITHUB_MAIN | 账本注册上限止于 0022；0044 不在 seed 内 |
| `infrastructure/db/postgres_migration_ledger_control_v2_baseline_extension.sql` | `:21` `all 24 registered migration IDs`；`:115` `gcos_migration_baseline_state_v2`；`:134-156` lifecycle 断言 | NOT_TRACKED_ON_GITHUB_MAIN | 基线模型仍为 24 个迁移 ID |
| `scripts/migration_ledger_roundtrip_final_verifier.py` | `:131` `REGISTRY_ROWS == 48`；`:137` `REGISTRY_IDS == 24`；`:151` `FROZEN_FILE_SHA_48` | NOT_TRACKED_ON_GITHUB_MAIN | 冻结断言覆盖 0001-0022 的 48 行，不含 0044 |
| `scripts/audit_migration_ledger_coverage_v1.py` | 存在（只读检查范围） | NOT_TRACKED_ON_GITHUB_MAIN | 账本覆盖审计脚本 |
| `scripts/migration_ledger_historical_baseline_freeze.py` | 存在；`:81` default `HISTORICAL_BASELINE_PRE_FREEZE_STATE`；`:197` `FREEZE_STATE_PASS` | NOT_TRACKED_ON_GITHUB_MAIN | 历史基线冻结脚本 |

**结论**：0044 的 Up/Down SQL 真实存在且哈希固定，但**账本控制文件与验证脚本的登记上限仍为 24/48（0001-0022）**，0044 未登记；隔离 PG16 中亦未见账本表（见文件 09）。是否纳入 Phase31 属待裁决，不得默认纳入。

---

## 2. 决策 2 — Subscription/Incident 前端架构（恢复旧归档 vs 新 UI 重写）

| 路径 | 行号 | GitHub commit | 证据说明 |
|---|---|---|---|
| `apps/api/src/unified/subscription.controller.ts` | `:30` `@Controller('merchant/subscription')`；`:31` `@UseGuards(SessionGuard)`；`:35` GET；`:51` POST；`:54` CsrfGuard+MerchantRoleGuard；`:70` transitions；`:89` entitlement；`:107` plan-preview；`:122` events。共 136 行 | NOT_TRACKED_ON_GITHUB_MAIN | 后端能力**已存在**，非空壳 |
| `apps/api/src/unified/usage.controller.ts` | `:18` `@Controller('merchant/usage')`；`:19` SessionGuard；`:23` POST events；`:38` GET quota；`:58` GET bill。共 72 行 | NOT_TRACKED_ON_GITHUB_MAIN | 用量后端已存在 |
| `apps/api/src/unified/incident.controller.ts` | `:36` `@Controller('platform/ops/incidents')`；`:37` `@UseGuards(PlatformGuard)`；`:42` GET；`:52` GET :id；`:62` POST；`:73` transitions。共 90 行 | NOT_TRACKED_ON_GITHUB_MAIN | 平台事故后端已存在；注释 `:29` 声明 frozen PlatformGuard 未改 |
| `docs/internal-readiness/new-ui-backend-integration/retired-old-ui-src/app/dashboard/settings/subscription/page.tsx` | 393 行 | NOT_TRACKED_ON_GITHUB_MAIN | **旧 UI 归档页面存在**，可直接评估恢复 |
| `docs/internal-readiness/new-ui-backend-integration/retired-old-ui-src/app/platform/incidents/page.tsx` | 228 行 | NOT_TRACKED_ON_GITHUB_MAIN | 旧事故页存在 |
| `docs/internal-readiness/new-ui-backend-integration/retired-old-ui-src/lib/subscription-api.ts` | 199 行 | NOT_TRACKED_ON_GITHUB_MAIN | 旧订阅 API 封装存在 |
| `apps/web/src/app/**` 中 subscription / incident / usage 路由 | **NOT_FOUND**（`find apps/web/src/app -type f -ipath '*subscription*' -o -ipath '*incident*' -o -ipath '*usage*'` 无输出） | — | 当前新 UI **无对应页面** |

**结论**：后端三套接口齐备、旧归档页面齐备、当前前端路由缺失。两种方案均有真实素材，选择需裁决，不得假设。

---

## 3. 决策 3 — ADM-006 是否新建 PostgreSQL 表替换 InMemory 仓储

| 路径 | 行号 | GitHub commit | 证据说明 |
|---|---|---|---|
| `apps/api/src/ops/adapters/in-memory-ops.repository.ts` | `:85` `InMemoryDisputeRepository`；`:125` `InMemoryTicketRepository`；`:161` `InMemoryNotificationRepository`；`:197` `InMemoryOutboxRepository`；`:240` `InMemoryPlatformAdminRepository`；`:278` `InMemoryOpsAuditRepository` | NOT_TRACKED_ON_GITHUB_MAIN | 六个内存仓储真实存在 |
| `apps/api/src/ops/ops.module.ts` | `:55-62` 六个 InMemory 提供者；`:63-68` `useExisting: InMemory*`；`:71-80` `OPS_READ_STORE` useFactory 按 mode 选 memory/postgres | NOT_TRACKED_ON_GITHUB_MAIN | **默认绑定内存实现** |
| `apps/api/src/website/site-settings.ts` | `:203` `new Map(pageOrder)`；设置存于 `website_theme` JSONB，无独立 platform settings 表 | NOT_TRACKED_ON_GITHUB_MAIN | 站点设置非 platform settings |
| `apps/api/src/platform/*setting*` / `*config*` | **NOT_FOUND**（`find apps/api/src/platform -type f \| grep -i setting\|config` 无输出） | — | 无独立平台设置仓储文件 |
| `infrastructure/db/0031_ops_outbox_persistence.sql` | `:21` `ops_outbox_entry` | NOT_TRACKED_ON_GITHUB_MAIN | 已有部分 ops 持久化表，可作范式 |
| `infrastructure/db/0035_ops_idempotency.sql` | `:11` `ops_idempotency_request` | NOT_TRACKED_ON_GITHUB_MAIN | 同上 |

**结论**：ADM-006 若建 PG 表属于**新增**，现有持久化只覆盖 outbox/idempotency；六个 ops 仓储仍默认内存。

---

## 4. 决策 4 — memory → PostgreSQL Cutover 是否具备条件

| 路径 | 行号 | GitHub commit | 证据说明 |
|---|---|---|---|
| `apps/api/src/ops/persistence/ops-persistence-mode.ts` | `:4-10` 三种模式语义（memory 默认 / shadow 事务回滚 / postgres 单一权威）；`:12` `OPS_PERSISTENCE_MODES`；`:14` `OPS_PERSISTENCE_MODE_ENV`；`:17` `(env[…] ?? 'memory')`；`:21` invalid 抛错；`:24-25` `isPersistentOpsMode` | NOT_TRACKED_ON_GITHUB_MAIN | **默认 `memory`，且配置非法时 fail-closed** |
| `apps/api/src/ops/persistence/ops-atomic.service.ts` | `:39` `readOpsPersistenceMode()`；`:43` getter；`:51` postgres 判定；`:56` shadow 投影；`:75`/`:85`/`:107` postgres-only 门禁 | NOT_TRACKED_ON_GITHUB_MAIN | 原子写路径已实现但需显式切模式 |
| `apps/api/src/ops/persistence/postgres-ops-read.store.ts`、`postgres-ops-store.ts` | 存在（非 test） | NOT_TRACKED_ON_GITHUB_MAIN | PG 读/写仓储实现存在 |
| `apps/api/src/unified/unified-persistence-mode.ts` | `:8` 注释：per-slice switch，**不改变 `OPS_PERSISTENCE_MODE`** | NOT_TRACKED_ON_GITHUB_MAIN | 两套开关互相独立，不可混同 |
| `apps/api/src/reporting/reporting.service.ts` | `:385` 注释：`只影响只读视图的读取来源；写路径保持现有实现，未做内存/PG 原子混写` | NOT_TRACKED_ON_GITHUB_MAIN | 报表侧 mode 不覆盖写路径 |
| `.env.example` | `:17-21` POSTGRES_HOST/PORT/USER/PASSWORD/DB；`:80` `RUN_DB_TESTS`；`:84-89` `TEST_DATABASE_URL` 说明 | NOT_TRACKED_ON_GITHUB_MAIN | 测试库需显式开启，无自动 fallback |

**结论**：代码层具备 memory/shadow/postgres 三态与 fail-closed 校验，但**默认仍为 memory**；商业 enforce 未授权，切模式属在线变更，本次未执行。

---

## 5. 决策 5 — 0043/0044/0046 是否具备执行条件

| 路径 | 行号 | GitHub commit | SHA256 / 证据说明 |
|---|---|---|---|
| `infrastructure/db/0043_phase20_core_persistence_and_buyer_commerce.sql` | `:9` `service_profile`；`:20` `service_order`；`:37` `service_order_event`；`:61` ENABLE RLS | NOT_TRACKED_ON_GITHUB_MAIN | `fec919d2f43b8d409dcdd304412e72b2fa79d71cceb7f3ea8b6e024699f61fac` — **冻结四哈希之一，实测未变** |
| `infrastructure/db/0043_phase20_core_persistence_and_buyer_commerce.down.sql` | 全文存在 | NOT_TRACKED_ON_GITHUB_MAIN | `65df65ef76e4b7871b5887f484d58158679efb39a5ba1ea8e7b4b603d8c8c53d` |
| `infrastructure/db/0044_subscription_usage_and_incident.sql` / `.down.sql` | 见 §1 | NOT_TRACKED_ON_GITHUB_MAIN | `a4424bc0…` / `cf4d70c7…` |
| `infrastructure/db/0046*` | **NOT_FOUND**（`ls infrastructure/db/0046*` → No such file or directory） | — | 0046 **尚未创建**，何谈执行 |
| `docs/internal-readiness/phase24/PHASE24_FROZEN_HASH_REPORT.md` | 表中 `0043` 行标注 `未改、未执行` | NOT_TRACKED_ON_GITHUB_MAIN | 报告声称；本次独立哈希核验见 §6，隔离库状态见文件 09 |
| `docs/internal-readiness/phase20/evidence/P20_FROZEN_HASHES.txt` | 3 个冻结文件哈希，结果 `3/3 unchanged` | NOT_TRACKED_ON_GITHUB_MAIN | 报告声称；本次独立核验见 §6 |

**结论**：0043/0044 文件齐备且哈希固定，0046 不存在；隔离 PG16 中账本表与 0044 目标表均不存在（见 09）。三个迁移均**不具备"已执行"事实**，是否授权执行需裁决。

---

## 6. 冻结四哈希独立核验（本次实跑 sha256sum）

| 文件 | 实测 SHA256 | 与报告声称一致 |
|---|---|---|
| `apps/api/src/auth/session.guard.ts` | `ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de` | 是 |
| `apps/api/src/platform/platform.guard.ts` | `1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81` | 是 |
| `packages/contracts/src/payment-state-machine.ts` | `b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9` | 是 |
| `infrastructure/db/0043_phase20_core_persistence_and_buyer_commerce.sql` | `fec919d2f43b8d409dcdd304412e72b2fa79d71cceb7f3ea8b6e024699f61fac` | 是 |

## 7. 本地仅存 / GitHub 缺失文档哈希

| 文件 | SHA256 | GitHub main |
|---|---|---|
| `docs/internal-readiness/phase31/00_PHASE31_AUDIT_SYNTHESIS.md` | `5fd3343aa0c413f0e883e6580b27c487318f5b27f84264a44d401287a62bb111` | **NOT_FOUND / NOT_TRACKED** |
| `docs/internal-readiness/phase31/01_PHASE31_STATUS.md` | `af8225ee21e8f71686c99a1f6b5771c68647312ce1732e38ecc89cf2031fedc5` | **NOT_FOUND / NOT_TRACKED** |
| `docs/internal-readiness/phase30/final-entry-closure/00_PHASE30_FINAL_CLOSURE_REPORT.md` | `3962506eead8bfece615b5696847295d5d5798e2826581d8e41a9062614e88ce` | TRACKED（commit `b9a9e19d…`） |

本地 Phase30 最终交付目录 `docs/internal-readiness/phase30/final-entry-closure/` 实存文件：`00_PHASE30_FINAL_CLOSURE_REPORT.md`、`01_SOURCE_CHANGE_MANIFEST.md`、`02_EVIDENCE_INDEX.md`、`03_INTERACTION_INTEGRITY.md`、`04_GATES.md`、`evidence/`；GitHub main 同目录由 commit `b9a9e19d…` 引入并在 HEAD `2c65f7b…` 可见。

## 8. 相关商户/平台安全路径（审计综合中列为阻断项，供五项决策交叉引用）

| 路径 | 关键行 | 说明 |
|---|---|---|
| `apps/api/src/merchant/merchant-team.service.ts` | `:178` `loadInvitationEvents(tenantId?)`；`:193` `pool.query`；`:236`/`:249` **无参调用**；`:654-656` 恒写 `actor_role=MERCHANT_ROLE.OWNER` | 跨租户读取与角色伪造风险点 |
| `apps/api/src/merchant/merchant-team.controller.ts` | `:5` SessionGuard；`:18-19` 身份仅来自 guard、管理需 MEMBER_MANAGE | guard 存在但 service 侧有裸查询 |
| `apps/api/src/merchant/onboarding.service.ts` | `:346-361` appeal；`:351-352` `reviewerId`/`originalReviewerId` 入参；`:357` 仅做相等校验；`:376-395` 状态写入 | SoD 由客户端提供 |
| `apps/api/src/merchant/onboarding.controller.ts` | `:33-34` DTO 接受两个 reviewer id；`:109-117` appeal 路由 | 同上 |
| `apps/api/src/identity/account-lifecycle.controller.ts` | `:28-29` SessionGuard；`:70`/`:124` `RequireHighRiskStepUp('account_closure')`；`:143-144` PlatformGuard | 注销缺 Owner 保护（见审计综合 §2.2） |

## 9. NOT_FOUND 汇总（不得臆造）

- `infrastructure/db/0046*` — 不存在。
- `apps/web/src/app/**` 的 subscription / incident / usage 路由 — 不存在。
- `apps/api/src/platform/*setting*` / `*config*` — 不存在。
- GitHub main 的 `infrastructure/db`、`docs/internal-readiness/phase31` — 不存在。
- 工作区根目录 `.git` — 不存在（Git 信息全部来自 `GCOS_PHASE30_REMEDIATION_GIT`）。

## 10. 边界声明

本次仅做读取、哈希计算与 `SELECT` 查询。未修改源码/Migration/配置/数据库；未执行 Migration；未切换 `OPS_PERSISTENCE_MODE`；未更新 `I:\GCOS\CURRENT`；未 git commit/push。报告中的 `PASS` 均为他人声称，本索引只记录**本次实测**值。
