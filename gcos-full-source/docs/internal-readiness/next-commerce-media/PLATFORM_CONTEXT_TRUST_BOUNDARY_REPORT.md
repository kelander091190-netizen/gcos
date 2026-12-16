# PLATFORM_CONTEXT_TRUST_BOUNDARY_REPORT — 平台双 GUC 信任边界（任务书 3.1）

## 1. 结论摘要

- `app.platform_ops_scope = '1'` + `app.platform_actor_id = <非空>` 双 GUC **不是不可伪造认证**：任何持有 `gcos_app` 数据库凭据的主体都可在自己的连接/事务内执行 `set_config('app.platform_ops_scope','1', true)` 与 `set_config('app.platform_actor_id','任意值', true)`，从而通过所有以双 GUC 为平台分支的 RLS 策略。
- 因此当前模型只能提供「应用层正确使用时的租户隔离 + 平台运维通道可达」，**不能**抵御 `gcos_app` 凭据泄露、SQL 注入或应用内任意 SQL 执行。不得对外宣称双 GUC 不可伪造。
- 真正的信任边界在 API 进程：`PlatformGuard` + `gcos_platform_resolve_session`（SECURITY DEFINER）签发平台身份，之后才由服务端代码设置 GUC。前提是应用代码不被攻破且连接池上下文不残留。

## 2. 现状梳理（源码实读）

### 2.1 双 GUC 策略位置

| Migration | 对象 | 策略表达式要点 |
| --- | --- | --- |
| 0048 | `ops_task` | `scope='TENANT' AND tenant_id=gcos_tenant_id()` OR `scope='PLATFORM' AND 双 GUC` |
| 0052 | `fee_snapshot` | 双 GUC 平台分支 |
| 0055 | `account_lifecycle` | 双 GUC 平台分支 |
| 0056 | `order_access`、`ops_dispute`、`ops_dispute_evidence` | 租户/买家分支 OR 双 GUC；证据 WITH CHECK 按 author_scope 区分 |
| 0058（本阶段） | `ops_sla_instance`、`ops_sla_event` | 租户分支 OR 双 GUC；`ops_sla_rule` 写策略仅双 GUC |
| 0060（本阶段，Media） | 14 张租户表 | `tenant_id=gcos_tenant_id()` OR 双 GUC |

### 2.2 GUC 设置入口（应用层）

| 入口 | 位置 | 上下文 | 说明 |
| --- | --- | --- | --- |
| 平台任务中心 | `apps/api/src/ops/ops-task.service.ts` | `set_config(..., true)` 事务本地 | 平台写操作/审计同事务 |
| Feature Flag 仓储 | `apps/api/src/ops/feature-flag/postgres-feature-flag.repository.ts` | 事务本地 | 平台读写 |
| Webhook 审计存储 | `apps/api/src/providers/adapters/postgres-webhook-audit.store.ts` | 事务本地 | 平台读写 |
| Ops RLS 上下文 | `apps/api/src/ops/persistence/ops-context.ts` `applyOpsActorContext` / `applyOpsPlatformReadContext` | `withTenant`/`beginAs` 事务本地 | PLATFORM 设双 GUC；BUYER 设 `app.user_id`；MERCHANT 设 `app.tenant_id`+`app.user_id` |
| Outbox Worker（本阶段） | `apps/api/src/ops/outbox-worker.service.ts` | 每次运行独立查询；依据 0031/0058 定义者函数（SECURITY DEFINER，以迁移 owner 执行） | 不依赖双 GUC 访问 outbox；审计写入 `actor_scope='SYSTEM'` |
| SLA Service/Worker（本阶段） | `apps/api/src/ops/sla.service.ts`、`sla-worker.service.ts` | `withPlatform`：`BEGIN` + 双 `set_config(..., true)` + `COMMIT/ROLLBACK` | 池中连接归还前事务结束，GUC 不残留 |
| 旧 `app.platform_context='1'` | `apps/api/src/account-security` 等（`account-security.service.ts:600` 附近） | 历史路径 | 与双 GUC 并存，属遗留；不在 0056/0057 信任模型内 |

### 2.3 连接池与残留分析

- 所有 GUC 均以 `set_config(key, value, true)`（事务本地）设置；事务结束（COMMIT/ROLLBACK）自动清除；`withTenant`、`withPlatform` 都在 `finally` 中 `release()`，不会把带 GUC 的连接归还给池。
- 风险点：任何直接 `pool.query("... set_config(..., false)")`（会话级）会污染连接；本轮全量检索未发现平台双 GUC 以 `false` 设置的路径。新增代码（SLA、Outbox Worker、Media Worker）统一使用事务本地。
- 残余风险：若同一连接上先执行 `set_config(..., true)` 又未结束事务即复用于其他请求，属代码缺陷；已通过「单事务单请求」封装规避。

### 2.4 普通商户/买家能否影响平台 GUC

- 商户/买家接口的会话上下文仅设置 `app.tenant_id` / `app.user_id`（`withTenant`），无任何 Controller/DTO 接受 GUC 名称或平台作用域参数（全局 `ValidationPipe` 开启 `forbidNonWhitelisted`）。
- 但若存在 SQL 注入或任意 SQL 执行，攻击者以 `gcos_app` 身份可直接设置双 GUC——这正是「不可伪造」不成立的根因。

### 2.5 平台读写仓储事务上下文

- `PostgresOpsStore` 通过 `beginAs(client, actor, tenantId)` 在事务内应用 actor 上下文；`PostgresOpsReadStore` 通过 `withReadCtx`；读写都在单事务内完成，审计与业务写入同事务（任务中心 `transition()` 已内置 `ops_audit_entry` 同 client 写入）。
- 平台读操作（`applyOpsPlatformReadContext`）使用固定 system actor id `system:ops-platform-read`，不携带真实用户的越权能力。

## 3. 更强的平台 DB 身份验证方案（决策候选，未实施）

| 方案 | 机制 | 优点 | 代价/风险 |
| --- | --- | --- | --- |
| A. 独立平台 DB 角色 + 独立连接池 | 新增 `gcos_platform_app`（NOSUPERUSER NOBYPASSRLS），仅对平台表授予必要 DML；平台策略改为 `current_user='gcos_platform_app'`（或 `pg_has_role`）而非 GUC；API 平台请求走独立 pool，普通商户请求走 `gcos_app` | 凭据分离：泄露 `gcos_app` 无法触达平台分支；无需 GUC 伪造假设 | 需新角色 Migration、第二连接池、平台请求全部切换；连接池配置/运维复杂度上升；`gcos_platform_app` 泄露仍是平台面风险（可再叠加 mTLS/独立口令轮换） |
| B. 每请求签名的数据库会话票据 | API 生成短时签名 token 存入 GUC（如 `app.platform_ticket` 为 HMAC JWT 由 SECURITY DEFINER 校验签名与过期），策略校验函数验证票据 | 不新增 DB 角色；票据不可伪造（无密钥） | 密钥在 API 进程内，API 被攻破仍可签发；DB 侧需引入密钥/验证函数；复杂度中等 |
| C. 平台操作全部下沉 SECURITY DEFINER 函数 | 平台读写仅通过定义者函数（校验调用者角色/actor 参数）执行，表本身不对 `gcos_app` 开放平台分支 | 暴露面小；`gcos_app` 无法直接伪造 | 函数数量多、改造面大；定义者函数参数校验仍需可信调用方 |

## 4. 建议

- **短期（本阶段可保持）**：保留双 GUC 作为「应用层正确性」边界，不宣称不可伪造；确保全部 GUC 事务本地、禁止会话级设置、禁止任何动态 SQL 拼接用户输入；在安全报告中明确标注为 PASS_WITH_GAPS。
- **中期（推荐方案 A）**：引入独立平台 DB 角色与连接池，使平台分支不再依赖可伪造 GUC；需要 ChatGPT/架构决策及新 Migration 与连接池改造。
- 已提交决策请求 D-001（见 `CHATGPT_DECISION_REQUESTS.md`）。**决策前不修改冻结 Guard，不宣称双 GUC 不可伪造。**
