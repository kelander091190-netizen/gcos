# 03 — ADM-006 持久化决策（只读证据审查）

任务：`GCOS-PHASE31-PRESTART-FIVE-DECISIONS-READONLY-001`
范围：`apps/api/src`、`infrastructure/db`、`docs/prd-audit`、`docs/unified-completion`。
边界：**严格只读**。未修改业务源码、Migration、配置；未执行任何 Migration、未切换运行模式、未写数据库、未更新 `<BACKUP_ROOT>\CURRENT`、未 commit/push。

> 证据口径：本报告只使用工作区可核验的文件。
> `docs/internal-readiness/phase31/00_PHASE31_AUDIT_SYNTHESIS.md:49` 明确 ADM-006 是待裁决项；
> `docs/internal-readiness/phase31/01_PHASE31_STATUS.md:24-25` 明确新 Migration 0046+ 未创建/未执行。
> 任务书给出的选项列为五个（`PG_TABLE_REQUIRED / EXISTING_TABLE_REUSABLE / MEMORY_ACCEPTABLE_WITH_LIMITS / REDESIGN_REQUIRED / BLOCKED`），文字却写“四选一”，此处按列出的五项择一，并在文末说明口径差异。

---

## 1. ADM-006 的 PRD 原始定义

**原始位置**：`docs/prd-audit/PRD_V22_SOURCE.md:3155`（`docs/prd-audit/prd_requirements.json:675-679` 交叉确认）

> **ADM-006｜功能开关与紧急关闭 [P0]**
> 适用角色：Platform Owner、SRE
> 需求：按环境、国家、Tenant、Provider 和模块控制 feature flag。
> 业务规则与校验：
> - 开关变更 RBAC + MFA + reason + audit；高风险开关双人批准。
> - Kill switch 可停止新结账／某 Provider／某国家／某费用，但不删除既有交易记录。
> - flag 默认关闭，生产不可使用无审批默认开启策略。
> 验收标准：紧急关闭在目标时间内生效并可验证。

补充来源：`docs/prd-audit/PRD_V22_SOURCE.md:4009` 要求 `feature_flag.changed` 审计事件具备 maker-checker、证据与版本记录。

### 追踪材料中的既有判定（均未升级为 PASS）

| 材料 | 判定 |
|---|---|
| `docs/prd-audit/matrix_136.json:1347-1357` | status `C`；code=`deployment-environment gate；平台设置 platform-ops PUT settings/:key`；reason=`功能开关与紧急关闭部分实现；无统一开关中心`；next=`补统一 feature flag 中心` |
| `docs/prd-audit/GCOS-PRD-FULL-COMPLETION-MATRIX.md:127` | 同上，`C PARTIALLY_IMPLEMENTED` |
| `docs/prd-audit/evidence_map.json:2142-2151` | 唯一源码证据 `apps/api/src/ops/ops.admin.service.ts`；唯一测试证据 `apps/api/src/ops/tests/platform-admin.test.ts` |
| `docs/unified-implementation/GCOS_UNIFIED_IMPLEMENTATION_MATRIX.csv:114` | `PARTIALLY_IMPLEMENTED` / `SOURCE_PARTIAL_OR_NONE` |
| `docs/audit/full-platform-function-asset-audit/data/function_status.json:2561-2574` | `PARTIAL`；`postgres: "NO"`；`mode: "MEMORY_DEFAULT / PG_AVAILABLE"`；missing=`无统一开关中心` |

结论：**既有审计链条已认定 ADM-006 没有持久化层，且没有统一 flag 中心。**

---

## 2. 真实调用链（Controller → Service → Port → Adapter → 审计）

| 环节 | 实现 | 精确位置 |
|---|---|---|
| Controller 类 | `@Controller('platform/ops')` + `@UseGuards(PlatformGuard)` | `apps/api/src/ops/platform-ops.controller.ts:46-48` |
| **读接口** | `GET /platform/ops/settings`，`@RequirePlatform(OPS_PERMISSIONS.SETTINGS_READ)` → `admin.listSettings()` | `platform-ops.controller.ts:654-666` |
| **写接口** | `PUT /platform/ops/settings/:key`，`@Body() PlatformSettingDto`，`@RequirePlatform(OPS_PERMISSIONS.ADMIN_MUTATE)` → `admin.setSetting(...)` | `platform-ops.controller.ts:668-690` |
| 权限位 | `ADMIN_MUTATE='platform:role:manage'`；`SETTINGS_READ='platform:dashboard:read'` | `apps/api/src/ops/ops.constants.ts:23-24` |
| Guard | `PlatformGuard` 从 `gcos_platform_resolve_session($1)` 取 DB 角色权限；**未声明权限的 handler 直接放行** | `apps/api/src/platform/platform.guard.ts:63-109`（放行点 `:91-98`） |
| DTO | `PlatformSettingDto { value:string(≤4000), reason:string(3..500) }`；`key` 来自路径参数，**无格式校验、无 flag 语义字段** | `apps/api/src/ops/dto/ops.dto.ts:127-136` |
| Service | `PlatformAdminService.setSetting()`：env 门禁 → OWNER 断言 → 敏感 key 正则 → `repo.saveSetting()` → `audit.record()` | `apps/api/src/ops/ops.admin.service.ts:131-155` |
| env 门禁 | `INTERNAL_OPS_MUTATIONS_ENABLED=true` 才允许写；缺失即拒绝（fail-closed） | `ops.admin.service.ts:47-60`；`ops.constants.ts:162-166` |
| OWNER 断言 | `actor.scope==='PLATFORM' && actor.role==='PLATFORM_OWNER'`（来自 DB 解析，非客户端声明） | `ops.admin.service.ts:56-60` |
| 敏感键拒绝 | `/password\|secret\|token\|credential\|api[_-]?key/i` | `ops.constants.ts:162`；`ops.admin.service.ts:141-146` |
| **Step-up** | **无** `@RequireHighRiskStepUp`。`putSetting` 只有全局 `MfaEnforcementInterceptor` 的 mode 相关 enrollment 门禁，`MFA_SAFE_HANDLERS` 不含 `putSetting` | `platform-ops.controller.ts:668-674`；`apps/api/src/auth/mfa-enforcement.interceptor.ts:37-56, 196-209` |
| Repository Port | `PlatformAdminRepositoryPort.listSettings/findSetting/saveSetting` | `apps/api/src/ops/ops.ports.ts:63-70` |
| DI Token | `OPS_ADMIN_REPOSITORY` | `apps/api/src/ops/ops.tokens.ts:7` |
| **实际绑定** | **`useExisting: InMemoryPlatformAdminRepository`**；同批还有 5 个内存仓储 | `apps/api/src/ops/ops.module.ts:63-70` |
| 内存存储 | `OpsMemoryStore.settings = new Map<string, SystemSetting>()`；构造时 seed 一条 `support.sla_hours = '48'` | `apps/api/src/ops/adapters/in-memory-ops.repository.ts:29-37, 74-80` |
| Adapter 写入 | `saveSetting` 只做对象复制后 `Map.set(key, copy)`；无版本、无并发控制、无持久化 | `in-memory-ops.repository.ts:270-273` |
| 数据形状 | `SystemSetting { key:string, value:string, updatedAt:string, updatedBy:string }` — **无 tenant、无 scope、无 enabled/state、无 version、无 approval** | `apps/api/src/ops/ops.types.ts:188-193` |
| 审计事件 | `action='PLATFORM_SETTING_UPDATED'`，`target='platform-setting:<key>'`，含 reason/requestId | `ops.admin.service.ts:148-154` |
| 审计落点 | `OpsAuditService.record()` → `OpsAuditRepositoryPort` → **`InMemoryOpsAuditRepository.auditEntries.push()`** | `apps/api/src/ops/ops.audit.ts:12-25`；`ops.module.ts:69`；`in-memory-ops.repository.ts:278-290` |

### 旁路实现（真实存在的“开关”，但不经过上述链路）

- `MOCK_PAYMENT_ENABLED` + `NODE_ENV`：仅 development 且显式 `true` 才允许 Mock 支付；`apps/api/src/common/deployment-environment.ts:24-37, 80-84`。
- `AUTH_TOKEN_SIMULATION_DELIVERY`：仅 development 且显式 `true` 才回显一次性 token；`deployment-environment.ts:97-102`。
- `RESTRICTED_KILL_SWITCH` / `RESTRICTED_REVIEW_BY`：`apps/api/src/product/category-policy.service.ts:34-47`，是**进程环境变量**级 kill switch，作用于 `restricted` 类目准入，**不受 platform settings API 控制**。
- `MFA_ENFORCEMENT_MODE`、`OPS_PERSISTENCE_MODE`、`OPS_OUTBOX_MODE` 等：均为进程启动期环境变量（详见 04 号文档）。

即：**PRD 要求的按环境/国家/Tenant/Provider/模块的统一 flag 中心不存在；现有的是若干彼此独立、不可通过 API 改变的进程级 env gate 加一个内存 key/value 表。**

---

## 3. PostgreSQL 表核查结论：**没有建立 ADM-006 对应的表**

检索范围：`infrastructure/db/*.sql`（0001–0045 + ledger 控制文件）。

- 未发现 `system_setting`、`platform_setting`、`ops_setting`、`feature_flag`、`flag`、`kill_switch` 任何 DDL。
- 全库表名清单中唯一近似项是 `product_category_policy`（`infrastructure/db/0026_commercial_v1_operations.sql`，类目准入策略）、`fee_policy_global` / `fee_policy_region`（费用策略）、`operation_control` / `operation_attempt`（支付 generation/lease 控制，见 `infrastructure/db/0023_payment_event_intake.sql:151-179`）——**语义均不是功能开关**。
- `docs/audit/full-platform-function-asset-audit/data/function_status.json:2570` 的 `postgres: "NO"` 与源码一致。

### 现有表能否复用（逐项否定）

| 候选表 | 位置 | 否定理由 |
|---|---|---|
| `ops_idempotency_request` | `infrastructure/db/0035_ops_idempotency.sql:11-33` | append-only、唯一键 `(scope,principal_id,tenant_key,operation,idempotency_key)`，`operation` CHECK 仅 `DISPUTE_CREATE/TICKET_CREATE`（团队邀请已越界借用它，`merchant-team.service.ts:157-174`，属于既有问题，不应再扩大）；无 UPDATE/DELETE grant，不适合可变 flag；无 enabled/scope 字段。 |
| `ops_audit_entry` | `infrastructure/db/0032_phase7_ops_lifecycle_persistence.sql:89-101` | 纯审计 append-only，是 flag 变更后**应写入**的目标，不是 flag 状态存储。 |
| `platform_audit_log` | `infrastructure/db/0007_platform_admin.sql:69-86` | 同上；且只允许 DEFINER 函数写入。 |
| `operation_control` / `operation_attempt` | `infrastructure/db/0023_payment_event_intake.sql:151-179` | 支付 attempt 租约与 generation 控制，`operation_id` 为 payment operation id；复用会污染支付域语义。 |
| `product_category_policy` | `0026`，`apps/api/src/product/category-policy.service.ts` | 只描述类目准入（allowed/restricted/review_required），不支持 env/country/tenant/provider/module 五维 scope，也无审批流。 |
| `fee_policy_global` / `fee_policy_region` | 0024/0026 相关 | 费用规则，非开关；PRD 明确 kill switch 可“停某费用”，但费用策略表不是 flag 状态机。 |
| 进程 env | `deployment-environment.ts`、`category-policy.service.ts` | 不持久、不可 API 变更、无 reason/审计、多实例需重启，不满足“目标时间内生效并可验证”。 |

**不存在“仅需换一个 DI 绑定即可复用现有 PG 表”的路径。**

---

## 4. 数据生命周期与风险画像（现状）

| 维度 | 结论 |
|---|---|
| 进程内共享 | `OpsMemoryStore` 是 `@Injectable()` 单例，由 Nest 每进程实例化一次（`ops.module.ts:56`；`in-memory-ops.repository.ts:29`）；同进程内各 Controller/Service 可见。 |
| 跨进程/实例 | **不共享**。两个 API 实例各持一份 Map，`PUT /platform/ops/settings/:key` 只改其中一个实例。 |
| 重启 | **全部丢失**，回落到构造 seed（`support.sla_hours=48`，`in-memory-ops.repository.ts:74-80`）。 |
| 并发 | `Map.set` 无锁、无版本、无 CAS；并发写后写覆盖，且 `updatedBy/updatedAt` 取服务层时间戳，可倒序。 |
| 租户数据 | `SystemSetting` **无 tenant_id**（`ops.types.ts:188-193`）。当前是平台全局配置，不含商户租户数据。 |
| 敏感信息 | `value` 是任意 ≤4000 字符串；仅有 key 名正则黑名单（`/password\|secret\|token\|credential\|api[_-]?key/i`），**value 本身无脱敏/加密/分类**。若未来承载 PRD 的 provider/费用开关，可能含凭据式引用，需要显式分类。 |
| 审计 | `PLATFORM_SETTING_UPDATED` 写入**同一进程的内存数组**（`ops.audit.ts:12-25`）；重启即失，且不 append-only 持久化，`requestId` 来自客户端可控的 `x-request-id`（`common/request-id.middleware.ts:18-19`）。 |
| 业务影响面 | 当前 settings 表**没有连接到任何运行时开关消费点**：`deployment-environment.ts` 与 `category-policy.service.ts:34-47` 只读 env。因此即便写入 `kill_checkout=1` 也不会停止结账。 |

---

## 5. 决策

### 选定：`REDESIGN_REQUIRED`（**不是** `PG_TABLE_REQUIRED`）

**理由**：ADM-006 的缺口不是“内存仓储没有 PG 备份”，而是**领域模型与执行链缺失**：

1. 无 flag 粒度模型：没有 enabled/disabled/rollout/scope 维度（env/country/tenant/provider/module）；
2. 无 maker-checker / 双人批准、无 MFA ticket（高风险操作注册表 `apps/api/src/auth/high-risk-operation.registry.ts:31-198` 中无 `feature_flag` 类操作）；
3. 无 kill switch 语义、无目标生效时间与验证手段；
4. 无运行时消费点：flag 写入后不影响 env gate 与类目 kill switch；
5. 无默认关闭策略的强制校验与生产防误开策略；
6. 审计与配置本身都只在内存。

**因此仅建一张 `platform_setting(key,value)` 表并替换 DI 绑定，只能解决“重启丢失”，仍不满足 ADM-006 任何一条业务规则。不得仅为让 `InMemoryPlatformAdminRepository` 消失而建表。**

若范围被另行收窄为“平台设置 key/value 的持久化”（不等于 ADM-006 验收），结论会变成 `PG_TABLE_REQUIRED`；这会是**另一个需求**，需单独裁决，不能记在 ADM-006 名下。

### 明确不选择的选项

| 选项 | 不选原因 |
|---|---|
| `PG_TABLE_REQUIRED` | 见上：建表不足以补齐 flag 中心、审批、MFA、kill switch 与生效验证；单独建表会形成“有表但 ADM-006 仍 PARTIAL”的假完成。 |
| `EXISTING_TABLE_REUSABLE` | §3 逐表否定；唯一可用的既有表是审计表（`ops_audit_entry` / `platform_audit_log`），只能承载审计侧，不能承载 flag 状态。 |
| `MEMORY_ACCEPTABLE_WITH_LIMITS` | 不可接受：跨实例不一致 + 重启丢失 + 无审计留存 + 无运行时生效，与 ADM-006 P0 验收直接冲突。 |
| `BLOCKED` | 有明确可实施的重设计路径，不是外部依赖阻断；但**实施与 Migration 执行均需单独授权**，本任务不执行。 |

> 口径提示：任务书写“四选一”却列出五个选项。本报告从列出的五项中选 `REDESIGN_REQUIRED`；若任务书原文实际只含四项，请 team-lead 以原文为准重新映射，但结论语义不变（需重设计，非仅建表）。

---

## 6. 重设计后的候选 PG 设计（**仅候选，未创建、未执行**）

前提：仅在 ADM-006 重设计获批、且 Migration 账本先解决 0023–0045 未登记问题后推进（`00_PHASE31_AUDIT_SYNTHESIS.md:34`）。

### 6.1 `public.platform_feature_flag`（flag 定义，全局）

| 字段 | 类型 | 约束 |
|---|---|---|
| `id` | `CHAR(26)` | `PRIMARY KEY`，ULID |
| `key` | `TEXT` | `NOT NULL UNIQUE`，`CHECK (key ~ '^[a-z0-9_.:-]{1,128}$')` |
| `description` | `TEXT` | `NOT NULL`，`length 1..500` |
| `module` | `TEXT` | `NOT NULL`，`CHECK (module IN ('CHECKOUT','PAYMENT','PROVIDER','FEE','WEBSITE','ONBOARDING','OPS'))` |
| `kind` | `TEXT` | `NOT NULL`，`CHECK (kind IN ('BOOLEAN','ROLLOUT_PERCENT','KILL_SWITCH'))` |
| `default_enabled` | `BOOLEAN` | `NOT NULL DEFAULT FALSE`（PRD：flag 默认关闭） |
| `state` | `TEXT` | `NOT NULL`，`CHECK (state IN ('DRAFT','PENDING_APPROVAL','ENABLED','DISABLED','ARCHIVED'))` |
| `version` | `INTEGER` | `NOT NULL DEFAULT 1`，`CHECK (version >= 1)`；每次变更 +1 |
| `effective_from` | `TIMESTAMPTZ` | `NULL` 表示待生效 |
| `expires_at` | `TIMESTAMPTZ` | `CHECK (expires_at IS NULL OR expires_at > effective_from)` |
| `created_at` / `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()`，`updated_at` 由触发器维护 |
| `created_by` / `updated_by` | `CHAR(26)` | `NOT NULL`，引用平台用户（见 6.4 FK 说明） |

索引：`(module, state)`、`(key) UNIQUE`、`(effective_from) WHERE state='ENABLED'`。

### 6.2 `public.platform_feature_flag_scope`（五维覆盖，可选 tenant）

| 字段 | 类型 | 约束 |
|---|---|---|
| `id` | `CHAR(26)` | `PRIMARY KEY` |
| `flag_id` | `CHAR(26)` | `NOT NULL REFERENCES platform_feature_flag(id)`，`ON DELETE CASCADE` 禁止（只允许 ARCHIVED） |
| `flag_version` | `INTEGER` | `NOT NULL`，与 flag.version 组成复合 FK |
| `environment` | `TEXT` | `NULL`，`CHECK IN ('development','preproduction','production')` |
| `country_code` | `CHAR(2)` | `NULL` |
| `tenant_id` | `CHAR(26)` | `NULL`，`REFERENCES public.tenant(id)` |
| `provider_code` | `TEXT` | `NULL` |
| `enabled` | `BOOLEAN` | `NOT NULL` |
| `rollout_percent` | `SMALLINT` | `NULL`，`CHECK (0..100)` |
| `reason` | `TEXT` | `NOT NULL`，`length 3..500` |
| `request_id` | `TEXT` | `NOT NULL`，**服务端生成** |
| `created_at` / `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` |

约束：`UNIQUE (flag_id, flag_version, COALESCE(environment,''), COALESCE(country_code,''), COALESCE(tenant_id,''::char(26)), COALESCE(provider_code,''))`——用表达式唯一键避免 NULL 重复。
索引：`(tenant_id, flag_id)`、`(provider_code, flag_id)`、`(flag_id, created_at DESC)`。
**租户隔离字段**：`tenant_id`；非 tenant 维度为平台全局行（`tenant_id IS NULL`）。

**RLS 处理（需 db-auditor 复核）**：
- 关闭 flag 定义表与审计表不启用 RLS，沿用 `platform_audit_log` 模式：仅经 `SECURITY DEFINER` 函数访问，函数内校验平台权限位。
- 覆盖表建议 **ENABLE ROW LEVEL SECURITY（不 FORCE）**，策略：
  `USING (tenant_id IS NULL OR tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::CHARACTER(26))`，
  `WITH CHECK` 同式。不用 FORCE 的原因：平台跨租户治理需由表 owner 的 DEFINER 函数绕过；若 FORCE，owner 也受约束，会导致平台角色无法读全局行。
- 商户侧只允许读自己 tenant 的解析结果（通过 DEFINER 函数返回，不直连表）。

### 6.3 `public.platform_feature_flag_event`（append-only 变更/审批事件）

| 字段 | 类型 | 约束 |
|---|---|---|
| `id` | `CHAR(26)` | `PRIMARY KEY` |
| `flag_id` | `CHAR(26)` | `NOT NULL` |
| `flag_version` | `INTEGER` | `NOT NULL` |
| `event` | `TEXT` | `NOT NULL`，`CHECK IN ('CREATE','SUBMIT','APPROVE','REJECT','ENABLE','DISABLE','ROLLBACK','ARCHIVE','EVALUATE')` |
| `from_state` / `to_state` | `TEXT` | 状态枚举同 6.1 |
| `actor_id` / `actor_role` | `TEXT` | `NOT NULL` |
| `approver_id` / `approver_role` | `TEXT` | `NULL`（双人批准时第二个 OWNER/SRE） |
| `reason` / `evidence_ref` | `TEXT` | `NOT NULL` / `NULL` |
| `request_id` | `TEXT` | `NOT NULL`，服务端生成 |
| `occurred_at` / `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` |

索引：`(flag_id, occurred_at DESC)`、`(actor_id, occurred_at DESC)`。
授权：`GRANT SELECT, INSERT TO gcos_app`；**不授予 UPDATE/DELETE**（append-only）。

### 6.4 审批、并发、幂等、保留与角色

- **maker-checker**：`SUBMIT` 与 `APPROVE` 必须由不同 `actor_id`；`state=PENDING_APPROVAL` 时禁止直接 `ENABLE`；两条不同 OWNER/SRE 记录方可生效。
- **MFA**：新增高危操作 `feature_flag_change` 到 `high-risk-operation.registry.ts`，两条 write 路径均加 `@RequireHighRiskStepUp('feature_flag_change')`，票据绑定 scope=PLATFORM、role、sessionKey。
- **并发控制**：`UPDATE ... WHERE id=$1 AND version=$2 RETURNING`，`rowCount=0` → 409 `FLAG_VERSION_CONFLICT`；不得 last-write-wins。
- **幂等**：客户端 `Idempotency-Key` 头（独立于 `x-request-id`），落 `ops_idempotency_request` 需先扩展 `operation` CHECK 增加 `FEATURE_FLAG_CHANGE`，或新建专用 flag 幂等表；同键不同 payload → 409。
- **时间字段**：`effective_from` / `expires_at` / `occurred_at` / `created_at` / `updated_at` 全部 `TIMESTAMPTZ`；服务层统一 UTC ISO-8601。
- **保留/归档**：事件表永久保留（append-only）；定义表 `state=ARCHIVED` 软删除，不做物理 DELETE；超过保留期的**非敏感**事件可归档到冷表，但需先经独立授权与审计。
- **审计关系**：每次 flag 写事务内同时写 `platform_feature_flag_event` 与 `public.ops_audit_entry`（`action='FEATURE_FLAG_CHANGED'`，`target='feature-flag:<key>'`，`request_id` 服务端生成）；两者与业务 UPDATE **同一事务**，审计失败即回滚业务。
- **访问角色**：读 `platform:dashboard:read`（或新增 `platform:feature:read`，需 DB 权限位迁移）；写 `platform:role:manage`（OWNER）+ MFA + reason；平台配置/紧急关闭由 `Platform Owner、SRE` 承担（PRD 指定角色），SRE 角色需新增 DB 权限位，**不得用现有 SUPPORT 代替**。
- **生效验证**：写入后必须提供 `GET /platform/ops/feature-flags/:key/evaluation?env=&country=&tenant=&provider=` 返回解析结果与版本，作为“目标时间内生效并可验证”的验收证据；运行时消费点（checkout/provider/fee gates）需读取该解析结果而非 env。

---

## 7. 结论与授权要求

1. **ADM-006 未建立任何 PostgreSQL 表**；现有实现是进程 env gate + `InMemoryPlatformAdminRepository` 的内存 key/value + 内存审计。
2. 现状不可跨实例/重启共享，且**写入不影响任何运行时开关**，不满足 PRD 验收。
3. 决策：**`REDESIGN_REQUIRED`**。候选表设计仅为重设计的持久层组成部分，**不得在重设计获批前单独建表并宣称 ADM-006 完成**。
4. 后续需独立授权：重设计范围、新增权限位/SRE 角色、新 Migration 与账本登记、隔离 PG16 执行验证、运行时 gate 改造、双人批准与 MFA 接线。
5. 本文件为只读决策证据，**未执行任何变更**。

（相关证据：`docs/internal-readiness/phase31/00_PHASE31_AUDIT_SYNTHESIS.md:49`、`docs/internal-readiness/phase31/01_PHASE31_STATUS.md:24-25, 50`。）
