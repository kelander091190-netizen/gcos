# Phase 11 · 源码规模与架构健康度审计

- 审计对象：`GCOS_WORKSPACE_20261127` 当前工作区。
- 审计时间：2026-12-07。
- 工作流：E（源码规模与架构健康度审计）。
- 性质：**只读审计 + 缺口登记**。未修改源码、配置、Migration、数据库或生产环境；未运行测试/生产服务；未创建备份；唯一写入文件为本报告。
- 边界：不重复 Phase 8–10 已通过的验收结论，只登记当前工作区可见事实与待确认缺口。

## 1. 结论摘要

1. **源码边界总体清晰**：API 以 NestJS Module 装配，Web 通过薄 HTTP client 调用单一 API，无直接 DB 访问；Worker 负责文件扫描与内部通知 outbox relay；Shared Packages 被 API/Web/Worker 复用。
2. **静态依赖图无环**：在 609 个 TS/JS 源文件、1801 条可见 import 边上未发现强连通环。该结论仅覆盖静态相对导入与 `@gcos/*` 导入，不等同于运行时 DI/路由完整验证。
3. **Outbox 真路径已在代码中接通**：`OPS_OUTBOX_PERSISTENCE=postgres` 时 Worker 使用带 lease/fencing 的 `PostgresOutboxRelay`，API 侧业务行、审计行、幂等声明与 outbox INSERT 在同一事务提交；但默认运行态仍为 memory / opt-in，且 `.env.example` 未列出这些开关。
4. **已知例外与冻结边界保持**：0035 无 RLS 是 buyer 无 `tenant_id` 的有意设计；Ops/Lifecycle 默认 memory 是授权边界；PAY-SM 冻结语义不得修改。本报告不重开这些决定。
5. **主要缺口集中在治理与运行态可见性**：生成产物重复量极高、运行态开关未在样例环境显式化、Worker 类注释与真实 relay 路径存在滞后、Migration 编号/控制脚本存在多版本并列、语义重复（response/money）需授权收敛。
6. **不得按 LOC 或文件哈希删文件**：行数不能代表质量；哈希重复项多为构建快照、证据日志或冻结材料，删除需独立保留期与授权流程。

## 2. 统计方法说明

- 使用一次性只读 Python 统计，排除 `node_modules`、`.venvs`、`__pycache__`、`.git`。
- 分类口径：
  - API 生产：`apps/api/src/**` 且非 `*.test.*` / `*.spec.*` / `tests|__tests__|e2e` 路径。
  - API 测试：`apps/api/**` 中上述测试文件。
  - Web 生产/测试：`apps/web/src/**` 按同样规则拆分。
  - Worker：`apps/worker/**` 非 `dist*`；其中含 5 个测试文件、6 个源码 TS 文件及工程配置。
  - Shared Packages：`packages/*/src/**`，`dist/**` 归入生成文件。
  - Migration：`infrastructure/db/**` 下 SQL（含 up/down/ledger control）。
  - Infrastructure：`infrastructure/**` 非 db、` .github/**`。
  - Scripts：`scripts/**`、`tests/**`、`apps/api/scripts/**`。
  - Docs：`.md` 文档与仓库根 `.txt` 清单；`docs/**` 下日志/stdout/stderr/exit/tmp/cred 等非文档产物归入“配置与生成文件”。
  - 配置与生成文件：其余配置、lockfile、`dist*`、` .next*`、证据/日志/临时产物、归档 zip。
- 行统计：去掉 BOM 后按 `splitlines()`；空白行单独计；以 `//`、`#`、`--`、`/*`、`*`、`<!--` 起始或 `-->` 结束的行计为注释；其余非空行计为“代码/正文行”。文档与 SQL 的“代码/正文行”是非空非注释文本行，不等于可执行代码量。
- 测试比例：文件比例 = 测试文件数 /（生产文件数 + 测试文件数）；代码行比例 = 测试代码/正文行 /（生产代码/正文行 + 测试代码/正文行）。
- 重复口径：对文件字节做 SHA-256，完全相同的文件计入同一重复组；“冗余副本”= 组内文件数 − 组数。重复仅登记，不删除、不合并。
- 90 个二进制文件仅计入文件数与哈希，不参与行统计。

## 3. 规模统计表

| 类别 | 文件数 | 代码/正文行 | 注释行 | 空行 | 重复组 | 重复组内文件 | 冗余副本 | 测试比例 |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| API 生产代码 | 268 | 32,500 | 2,978 | 2,839 | 0 | 0 | 0 | — |
| API 测试代码 | 131 | 18,862 | 580 | 1,900 | 0 | 0 | 0 | 文件 32.8% / 行 36.7% |
| Web 生产代码 | 134 | 18,714 | 828 | 1,325 | 0 | 0 | 0 | — |
| Web 测试代码 | 37 | 2,700 | 66 | 291 | 0 | 0 | 0 | 文件 21.6% / 行 12.6% |
| Worker | 15 | 755 | 83 | 84 | 0 | 0 | 0 | 见说明（5/11 TS 文件为测试） |
| Shared Packages | 38 | 2,966 | 519 | 310 | 1 | 3 | 2 | — |
| Migration | 79 | 11,896 | 2,076 | 1,203 | 0 | 0 | 0 | — |
| Infrastructure | 5 | 182 | 63 | 19 | 0 | 0 | 0 | — |
| Scripts | 49 | 11,618 | 277 | 1,441 | 4 | 8 | 4 | — |
| Docs | 823 | 95,903 | 17,009 | 37,654 | 5 | 17 | 12 | — |
| 配置与生成文件 | 11,446 | 523,469 | 42,911 | 20,807 | 1,809 | 8,683 | 6,874 | — |
| **合计** | **13,025** | **717,565** | **69,270** | **69,873** | **1,831** | **8,753** | **6,922** | — |

补充说明：

- 配置与生成文件中，构建产物 `dist*` / `.next*` 约 9,292 个文件，证据/日志/临时产物约 2,548 个文件；这是重复统计的主要来源，不代表生产源码膨胀。
- Migration 中编号迁移为 37 个 up + 37 个 down，另有 ledger control / security acceptance SQL 5 个；编号 up 中按文本检测 20 个含 RLS/FORCE 语句，17 个未出现（多数为 patch/函数/无表变更，需按策略语义而非文本判定）。
- 源码目录精确哈希重复几乎为零：仅 Shared Packages 1 组（3 个文件、2 个冗余副本）。语义重复见 §5。

## 4. 架构健康度审查

### 4.1 API 模块边界

- 28 个 `*.module.ts`，由 `apps/api/src/app.module.ts:33-62` 集中装配；可见 36 个 controller、44 个 service。模块按 auth / buyer / cart / ops / payment-intake / financial-ledger / refund / identity / website 等 bounded context 划分。
- `fulfillment` 未直接出现在 `AppModule`，但是内部模块：`apps/api/src/fulfillment/fulfillment.module.ts:1-3` 声明由 IdentityModule 导入，`apps/api/src/identity/identity.module.ts` 确认该注册路径。不应视为漏装配。
- 静态 import 图（相对路径 + `@gcos/*`）609 文件 / 1801 边 / 0 个 SCC 环。Nest 运行时动态 DI 与字符串 token 未执行验证。
- 测试集中在源码同目录，API 文件比例 32.8%，未发现测试文件与生产文件精确哈希重复。

### 4.2 Web 与 API 职责划分

- `apps/web/src/lib/api-client.ts:4-7` 明确“只调用单一 NestJS 业务 API，不实现业务规则、不直连 DB”。静态扫描 `apps/web/src/**` 未发现 `pg` / `Pool` / `DATABASE_URL` / Prisma / Drizzle 引用。
- Web 仅从 `@gcos/shared` 复用错误信封等通用类型，未直接消费 `@gcos/contracts` / `@gcos/scan-core` 的业务契约或扫描实现。
- 观察点：`apps/web/src/app/` 下约 68 个 `page.tsx`，存在无 locale 与 `[locale]` 并行路由（如 `contact`、`help`、`legal`）。需确认是 i18n 镜像还是历史冗余，不据此删除。

### 4.3 Shared Packages 复用

- `@gcos/shared` 被 API 各模块（ULID、错误信封、金额/quote 类型、文件扫描队列类型）、Web API client、Worker 文件扫描任务复用。
- `@gcos/scan-core` 被 Worker 生产路径与 API 文件扫描测试复用；`@gcos/contracts` 被 payment-intake、health 等 API 代码消费。
- 角色边界：`packages/contracts` 承载冻结 PAY-SM / DTO 契约；Provider/IO 类集成不应写入该包。`packages/contracts/src/payment-state-machine.test.ts:2,75` 为 PAY-SM 测试矩阵。

### 4.4 Worker 职责

- `apps/worker/src/worker.ts:36-45` 描述三类队列：M1-A health、文件扫描、内部通知 relay。
- `apps/worker/src/worker.ts:71-90` 在 `OPS_OUTBOX_PERSISTENCE=postgres` 时切换 `PostgresOutboxSource` / `PostgresOutboxRelay`；`runNotificationRelayOnce` 在 `worker.ts:139-168` 走真实 fenced claim → NOOP deliver → mark 路径。
- `apps/worker/src/postgres-outbox-source.ts:62-89` 使用 0031 的 SECURITY DEFINER claim/mark 函数，`gcos_app` 无直接 UPDATE 授权。
- `apps/worker/src/main.ts:8-15` 仅当 `NOTIFICATION_RELAY_ENABLED=true` 才注册周期任务。代码路径已接通，但默认不调度。

### 4.5 RLS 与租户隔离

- 租户表主模式：`tenant_id = public.gcos_tenant_id()` / `app.tenant_id`，例见 `infrastructure/db/0001_auth_tenant.sql:95-119`、`0002_store.sql:37-43`、`0004_product.sql:57-65`。
- 跨租户平台路径：`infrastructure/db/0032_phase7_ops_lifecycle_persistence.sql:152-179` 使用 FORCE RLS + server-side-only `app.platform_context`；API 侧只在平台上下文设置该 GUC（`apps/api/src/ops/persistence/postgres-ops-store.ts:71-77`）。
- **已知有意例外**：`infrastructure/db/0035_ops_idempotency.sql:35-36` 明确不启用 RLS，原因是 buyer 行无 `tenant_id`，且表不通过 list/read API 暴露；隔离依赖复合唯一键、服务端派生 scope 与受限 GRANT。
- 观察点：0016 buyer session / 0017 buyer identity / 0029 buyer order list 等 buyer 相关迁移未按文本出现 RLS 语句；0031 outbox 也通过 DEFINER + 受限 GRANT 而非表级 RLS 控制（`0031_ops_outbox_persistence.sql:48-50,57,98`）。这些不等同于已发现问题，但应形成“无 RLS 表 → 替代隔离机制 → 测试证据”的矩阵。

### 4.6 Outbox 原子性

- `apps/api/src/ops/persistence/postgres-ops-store.ts:56-62,166-216` 使用单个 `PoolClient` + `BEGIN`，依次写幂等声明、业务行、审计行、outbox 行，再 `COMMIT`；异常 `ROLLBACK`。幂等声明用 `INSERT ... ON CONFLICT DO NOTHING`（同文件 121-164），避免 SELECT-then-INSERT 竞态。
- `apps/api/src/ops/adapters/postgres-outbox-writer.ts:44-81` 明确只 INSERT，不自行 commit/rollback；dedupe 冲突时读取既有行。
- Worker 真路径已接：`apps/worker/src/worker.ts:79-90,139-168`。但“真路径”需要显式环境启用；默认 memory 路径不构成生产提交证据。

### 4.7 Migration 治理

- 37 up / 37 down 成对存在；另有 `postgres_migration_ledger_control.sql`、`..._v2.sql`、`..._v2_baseline_extension.sql`、`postgres_security_acceptance.sql`、`..._def30.sql` 并列。
- 编号存在补丁式分叉：`0013_quote_fee.sql` 与 `0013_quote_access_write.patch.sql`、`0014_cart.sql` 与 `0014a_cart_guard_fix.sql`。这些可能是有意的冻结补丁，但 `infrastructure/db/` 目录内没有单一 apply-order/ledger 索引文件，依赖 `scripts/` 与文档侧脚本解释。
- 冻结 SQL（如 0006/0013/0014/0015）有静态守卫测试，例如 `apps/api/src/quote/quote-v2-migrations.static.test.ts:49-68`；本报告不重开其结论。

### 4.8 重复实现、无引用模块与测试跳过

- 精确重复：源码生产目录 0 组；生成/证据区 1831 组、6922 个冗余副本，其中大量为 `apps/api/dist_pre_*`、`apps/web/.next_pre_final_*` 与 `docs/recovery/post-zip-history/**` 的空 stdout/stderr/exit 文件。
- 语义重复：
  - `packages/shared/src/response.ts:13-34,50-68` 与 `packages/contracts/src/response.ts:26-47,54-67` 镜像 ERROR_CODES 与 HTTP status 绑定；同步由 `packages/contracts/src/open3-contract-sync.test.ts:22-39` 守卫。
  - `packages/shared/src/money.ts:7-35`（number safe-integer）与 `apps/api/src/financial-ledger/domain/money.ts:1-38`（bigint 精确账本）是两种金额抽象，边界需文档化，不能混用。
- 静态无入边文件：除框架入口（`main.ts`、Next `page.tsx` / `layout.tsx` / `route.ts`）外，仅 `apps/api/src/cart/cart.domain.check.mjs`、`apps/api/src/financial-ledger/index.ts`、`apps/api/src/payment-intake/index.ts`。它们可能是静态检查脚本/barrel，不应自动判为无用。
- 测试跳过：16 个文件受 `RUN_DB_TESTS` / `RUN_S3_TESTS` / `RUN_SCAN_TESTS` / `GCOS_RT_INTEGRATION` / `GCOS_MFA_RUNTIME` 门控；15 个文件出现 skip 字面。两处显式 `it.skip` 有明确理由：`apps/api/src/cart/cart.postgres.integration.test.ts:338,342` 标注 frozen 0014 无 cancelled→active guard/updated_at trigger，NOT APPLICABLE。其余多为缺少真实 PG/MinIO/ClamAV 或 runtime opt-in gate（同文件 39；`buyer-checkout.runtime.integration.test.ts:26,61`；`mfa-real-flow.runtime.integration.test.ts:11,17`；`.env.example:61-71`）。这是“默认本地运行不覆盖真实集成”的覆盖缺口，不是隐藏失败。

### 4.9 Mock 与真实运行态边界

- Mock payment fail-closed：`apps/api/src/common/deployment-environment.ts:65-77` 要求 development-like 且 `MOCK_PAYMENT_ENABLED=true`；`.env.example:8-10` 默认 false。
- 身份/KYC/KYB、Ops、通知投递大量带 `INTERNAL_SIMULATION` / `LOCAL_ONLY` 标记，例：`apps/api/src/identity/identity-provider.mock.ts:36-39`、`apps/api/src/ops/ops.constants.ts:4-10`、`apps/worker/src/postgres-outbox-source.ts:17-19`。
- 真实运行态开关默认值：`ACCOUNT_LIFECYCLE_PERSISTENCE_MODE=memory`（`apps/api/src/identity/lifecycle-persistence-mode.ts:13-20`）、`OPS_PERSISTENCE_MODE=memory`（`apps/api/src/ops/persistence/ops-persistence-mode.ts:19`）、`OPS_OUTBOX_MODE=memory`（`apps/api/src/ops/outbox-mode.ts:13`）、Worker relay 默认不调度。`.env.example:36-40,71` 未列出这些键。
- 结论：代码具备真实 PG 路径与 fenced outbox lifecycle，但“默认运行态”仍是有意隔离的模拟态；交付或上线材料必须显式列出启用组合与授权，不能把测试注入模式当作生产默认。

## 5. 具体风险与证据登记

| ID | 级别 | 风险/缺口 | 证据（文件:行 / 路径） | 建议（不擅自执行） |
|---|---|---|---|---|
| R-01 | 中 | 真路径需显式 opt-in，样例环境未列出关键开关；默认 memory 易被误读为已持久化 | `.env.example:36-40,61-71`；`lifecycle-persistence-mode.ts:16`；`ops-persistence-mode.ts:19`；`outbox-mode.ts:13`；`apps/worker/src/main.ts:8-15` | 增补独立的运行态配置清单与部署核对表；不改变默认权限边界 |
| R-02 | 中 | Worker 类注释仍写“NOOP sink only”且称无业务工作流，与已接的 fenced PG relay 矛盾 | `apps/worker/src/worker.ts:36-45` vs `worker.ts:79-90,139-168` | 仅更新注释/文档，不改行为；同步 NOOP delivery 的真实含义 |
| R-03 | 中 | 无 RLS 表（buyer、ops idempotency、outbox 等）的替代隔离机制分散在唯一键、GRANT、DEFINER、服务端 GUC 中 | `0035_ops_idempotency.sql:35-36`；`0031_ops_outbox_persistence.sql:48-50,57,98`；`postgres-outbox-source.ts:42-49`；`0032_phase7_ops_lifecycle_persistence.sql:152-179` | 建立“无 RLS 表 → 替代隔离 → 读/写边界 → 测试证据”矩阵；不修改 SQL/策略 |
| R-04 | 中 | Migration 编号补丁与多个 ledger control 版本并列，目录内无单一 apply-order 索引 | `infrastructure/db/0013_quote_fee.sql`、`0013_quote_access_write.patch.sql`、`0014_cart.sql`、`0014a_cart_guard_fix.sql`、`postgres_migration_ledger_control*.sql` | 增加治理索引/决策出处链接；不重排编号、不改冻结脚本 |
| R-05 | 中 | response/money 两套语义重复，未来存在漂移或混用风险；response 已有同步测试但 money 无同等级守卫 | `packages/shared/src/response.ts:13-34`；`packages/contracts/src/response.ts:26-47`；`open3-contract-sync.test.ts:22-39`；`packages/shared/src/money.ts:7-35`；`apps/api/src/financial-ledger/domain/money.ts:1-38` | 在授权设计中明确是否可以收敛；在此之前保持边界说明与同步测试 |
| R-06 | 中 | 生成/证据文件重复量巨大，可能干扰审计、检索与归档判断 | 统计：1831 组 / 8753 文件 / 6922 冗余副本；`apps/api/dist_pre_*`、`apps/web/.next_pre_final_*`、`docs/recovery/post-zip-history/**` | 按保留期与合规要求制定归档方案；本次不删除 |
| R-07 | 中 | 真实集成测试默认门控，默认本地通过不等于真实 PG/MinIO/ClamAV/runtime 通过 | `cart.postgres.integration.test.ts:39,338,342`；`buyer-checkout.runtime.integration.test.ts:26,61`；`mfa-real-flow.runtime.integration.test.ts:11,17`；`.env.example:61-71` | CI 区分“默认单测”与“真实集成 gate”报告；不移除 gate |
| R-08 | 低 | Web 并行路由（无 locale 与 `[locale]`）意图需确认 | `apps/web/src/app/contact/page.tsx` 与 `apps/web/src/app/[locale]/contact/page.tsx` 等同名路径族 | 记录 i18n/兼容策略；不删除页面 |
| R-09 | 低 | 静态 import 分析不能覆盖 Nest DI、事件总线、HTTP 动态调用 | `apps/api/src/app.module.ts:33-62`；分析方法 §2 | 如需运行时拓扑，另立只读 tracing/DI 审计任务 |
| R-10 | 低 | 源码存在零入边脚本/barrel，语义用途需确认 | `apps/api/src/cart/cart.domain.check.mjs`；`apps/api/src/financial-ledger/index.ts`；`apps/api/src/payment-intake/index.ts` | 标注用途或纳入静态检查契约；不删除 |

## 6. 不得删除 / 不得仅凭 LOC 判断质量的声明

1. **不得删除**：本报告所有“重复”“零入边”“生成产物”仅作登记。冻结守卫、PAY-SM 契约 `packages/contracts/src/payment.ts` / `payment-state-machine.ts` / `amount.ts` / `webhook.ts`、冻结 SQL 0006/0013/0014/0015、0035 有意无 RLS 设计、memory 默认运行态、Ops/Lifecycle 授权边界均不得因本审计改动。
2. **不得仅凭 LOC 判断质量**：代码/正文行、注释行、空行只是规模画像。冻结 reducer、安全守卫、Migration 可能行数少但风险高；生成快照可能行数多但无业务权威；测试行数也不能单独代表覆盖质量。
3. **不得按哈希清理**：重复哈希中的空 stdout/stderr、dist 快照、cred/tmp 证据可能承担审计可追溯性；删除需独立保留期、合规与负责人批准。
4. 本报告未运行生产、未连接生产数据库、未触发 Provider/真实支付/真实投递，不产出新的运行态验收结论。

## 7. 建议但不擅自修复的清单

1. 增补 `docs/internal-readiness/phase11/` 或运维文档中的运行态开关矩阵，显式列出 memory/shadow/postgres 组合与授权来源；保持默认值不变。
2. 更新 `apps/worker/src/worker.ts:36-45` 的类注释，使“NOOP delivery”与“真实 PG claim/mark”边界不再歧义；不改行为。
3. 建立无 RLS 表隔离矩阵（0035、0031、buyer 相关表），把服务端派生 scope、GRANT、FORCE RLS、DEFINER 函数与测试证据逐项对应。
4. 为 `infrastructure/db/` 增加只读的 apply-order / ledger 索引或链接到既有权威文档；不改 SQL 与编号。
5. 在授权设计文档中明确 `response.ts` 与 `money.ts` 的收敛路线；在收敛前保持现有同步测试与边界注释。
6. 按保留期策略评估 `dist_pre_*`、` .next_pre_final_*`、`docs/recovery/post-zip-history/**` 的归档方式；本次不删除。
7. CI/验收报告拆分“默认测试通过”与“真实集成 gate 通过”，记录被 gate 的具体原因；不移除 `describe.skip` 保护。
8. 确认 Web `[locale]` 与非 locale 路由的 i18n/兼容意图并形成说明；不删除页面。
9. 将 Provider/真实资金扩展继续放在独立 bounded context，`packages/contracts` 的 PAY-SM 冻结语义保持不变。

---

**审计声明**：本次仅完成当前工作区只读审计与缺口登记；未对任何源码、配置、Migration、数据库或生产环境做出修改。唯一新增/写入文件：`docs/internal-readiness/phase11/SOURCE_SCALE_AND_ARCHITECTURE_AUDIT.md`。
