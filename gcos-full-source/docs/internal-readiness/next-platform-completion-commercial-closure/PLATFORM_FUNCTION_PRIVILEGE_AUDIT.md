# PLATFORM_FUNCTION_PRIVILEGE_AUDIT（平台函数权限审计与 0067 决策材料）

- 任务：`GCOS-NEXT-PLATFORM-COMPLETION-AND-COMMERCIAL-CLOSURE-001`（db-lead 分工：平台函数权限清单 + Ledger 只读核验）
- 基线 HEAD：`cc74e17b`；只读核查（未改任何源码/Migration/Ledger，未做 Git，未写 I 盘，未连生产）
- 实测环境：隔离 PG16 `gcos-phaseE-remediation-pg16`，库 `gcos_lead_0066b`（已应用 0001–0066：`159` public 表、`130` 策略、`gcos_platform_app` 存在、`platform_ops_scope/platform_context` 策略 0、角色判据策略 39），仅做 SELECT 只读查询
- 明细 CSV：`PLATFORM_FUNCTION_PRIVILEGE_AUDIT.csv`（44 行，逐函数：签名/owner/SECDEF/search_path/EXECUTE 授权对象/gcos_app 与 gcos_platform_app 可执行性/调用点 file:line/调用连接池/跨角色风险/是否撤销/是否需新迁移/对应测试）

---

## 1. 结论（先说结论）

1. 共审计 **44 个平台相关函数**，分 6 组：
   | 分组 | 数量 | gcos_app | gcos_platform_app | 0067 候选 |
   |---|---:|---|---|---:|
   | 0066 已回收的平台运维函数 | 11 | false | true | 0 |
   | auth/session/RBAC 辅助（PlatformGuard 依赖） | 6 | true | false | 0 |
   | 策略引用辅助（含 GUC 读取器与角色可见性函数） | 5 | true（其中 3 个 platform=false） | 2 true / 3 false | 0 |
   | **token 自认证平台控制台函数** | **14** | **true** | **false** | **14** |
   | legacy/停用入口（v2 旧栅栏、v1 退款列表、触发器函数） | 6 | false | false | 0 |
   | owner-only bootstrap 函数 | 2 | false | false | 0 |
2. **0067 的明确结论：在"平台控制台/报表全部走 `gcos_platform_app` 平台池"的目标架构下必须出 0067（14 个函数）**；如果后端决定把全部 token 自认证控制台调用永久保留在共享池（gcos_app），则 0067 在权限层面可不做，但**当前代码已经出现混用并会产生真实 42501**（见 §4），因此我判定**必须做 0067 或等价的后端回退改动，二者至少选一**。
3. **本次不写 0067 Migration**（遵守 team-lead"先交分析、待授权"）。§4 给出完整调用链、权限影响、建议的 Up/Down 与测试计划，待 team-lead/ChatGPT 授权后再实现与隔离 PG16 验证。
4. 0066 已完成的 11 个函数回收**没有发现误伤**：这 11 个函数的生产调用点均在 `PLATFORM_DATABASE_POOL` 代码路径（outbox v3 常量表 + worker、file-scan worker、reporting.service），与"gcos_platform_app 才有 EXECUTE"一致。
5. 6 个 auth/session 函数**不得回收 gcos_app**：`platform.guard.ts:77`、`commercial-platform.guard.ts:87`、`platform.service.ts:51/59/79` 用 gcos_app 的共享池做"令牌→平台身份"解析；回收会直接打断平台登录。它们是身份认证函数，不是跨租户数据读取授权（数据访问另由 RLS/表权限决定）。

---

## 2. 关键语义：`session_user` vs `current_user` 在 SECURITY DEFINER 内

| 上下文 | `current_user` | `session_user` |
|---|---|---|
| 普通查询（非 SECDEF） | 当前登录角色（gcos_app / gcos_platform_app） | 登录角色 |
| **SECURITY DEFINER 函数体内** | **函数 owner**（如 migadmin、gcos_platform_definer_rls） | **调用方登录角色**（不被 SET ROLE 到 definer 改变） |
| 是否可被 `SET` 伪造 | `SET ROLE` 仅在有成员关系时改变 current_user | PostgreSQL 不允许会话直接修改 `session_user` |

- 0061 的 `gcos_ops_outbox_replay_v3` 原判据为 GUC（`app.platform_ops_scope='1'` + actor 非空），gcos_app 可自行 `set_config` 伪造；0066 改为 `session_user <> 'gcos_platform_app'::name → 42501`。
- **若 0066 用 `current_user = 'gcos_platform_app'`**：该函数 owner 是 `migadmin`（超级用户），函数体内 `current_user` 恒为 migadmin → 所有调用都会 403（包括平台角色）；因此 0066 使用 `session_user` 是必需而非风格选择。
- RLS 策略则相反：策略表达式在**调用者的查询上下文**求值（非 definer 函数内），所以 0066 的 37 条策略用 `current_user = 'gcos_platform_app'::name` 是正确的；当 definer 函数（BYPASSRLS owner）查询表时不经过 RLS，安全性由函数体校验 + EXECUTE 授权承担。
- 实测：`gcos_app SET ROLE gcos_platform_app` → `permission denied`（两角色无成员关系）；以真实登录角色 `psql -U gcos_platform_app` 调用 `replay_v3`（带 actor GUC）→ `PENDING|0`；gcos_app 调用 → `permission denied for function`。

---

## 3. SECURITY DEFINER / owner 风险（migadmin 持函数）

- 0065 基线：public 下 117 个 SECURITY DEFINER 函数，0 个缺固定 `search_path`，103 个 gcos_app 可执行；按 owner：`migadmin` 16、`gcos_refund_owner` 25、`gcos_platform_definer_rls` 20（BYPASSRLS）、`gcos_financial_owner` 19、`gcos_s1_owner` 15、`gcos_commercial_v1_definer` 7（BYPASSRLS）、`gcos_platform_definer` 6、`gcos_order_binding_owner` 5、`gcos_ops_definer` 2、`gcos_public_index_definer` 2。
- **本任务 44 个函数中 owner=migadmin 的有 14 个**（11 个已回收的运维函数 + `gcos_platform_report_aggregates` + `gcos_identity_platform_review_visible`(非 SECDEF) + `gcos_platform_role_permissions`(非 SECDEF) 等），其中 13 个 SECDEF（含 `gcos_file_scan_claim`、outbox v3 全 family、`gcos_ops_outbox_mark`、`gcos_ops_outbox_claim(_v2)`、`gcos_platform_report_aggregates`）。
- 风险本质：超级用户 owner 的 SECDEF 函数**绕过 RLS**，函数体内的 SQL 不受租户策略约束；唯一边界是 `EXECUTE` 授权 + 函数体参数校验。0066 已把这批函数的 EXECUTE 收敛到 `gcos_platform_app`（gcos_app=false），因此风险从"任何租户会话可调用"降为"仅平台角色可调用"。这**不等于**函数体已完全可信：`gcos_file_scan_claim` 没有调用者身份校验（任何拿到 EXECUTE 的会话都能跨租户领取待扫描文件），`gcos_platform_report_aggregates` 等靠 p_token_hash 自认证；建议后续把这些函数 owner 迁到专用非超级用户 BYPASSRLS definer（如 `gcos_platform_definer_rls`），纳入 0067 或更后续迁移的备选范围（本任务只提证据，不擅自改 owner）。
- 非 migadmin 的 definer 风险较低：`gcos_platform_definer_rls`(BYPASSRLS)、`gcos_commercial_v1_definer`(BYPASSRLS) 为专用 NOLOGIN 角色；`gcos_platform_definer`(非 BYPASSRLS) 的函数查询 RLS 表时会受策略约束。
- 44 个函数的 `search_path` 全部固定（有 `SET search_path=…`），无 `pg_temp` 前置的无固定路径函数（部分历史函数用 `pg_catalog, public, pg_temp`，`pg_temp` 在末尾，符合既有约定）。

---

## 4. 0067 必要性的完整调用链 / 权限影响分析（**未写 Migration**）

### 4.1 事实 A：14 个 token 自认证函数的 EXECUTE 现状与判据
- 函数：`gcos_platform_dashboard`、`gcos_platform_merchants`、`gcos_platform_orders`、`gcos_platform_stores`、`gcos_platform_products`、`gcos_platform_merchant_detail`、`gcos_platform_audit_list`、`gcos_platform_merchant_review_list`、`gcos_platform_merchant_review_decide`、`gcos_platform_set_tenant_status`、`gcos_refund_platform_get_v2`、`gcos_refund_platform_list_v2`、`gcos_financial_platform_list_events`、`gcos_financial_platform_list_journals`（完整签名/owner/授权见 CSV）。
- 实测 EXECUTE：`gcos_app=true`、`gcos_platform_app=false`（14/14）；PUBLIC=false。owner 分别为 `gcos_platform_definer_rls`/`gcos_platform_definer`/`gcos_commercial_v1_definer`。
- 函数体判据（实测 `pg_get_functiondef`）：每个函数在入口 `PERFORM public.gcos_platform_require(p_token_hash, '<permission>')`，例如 dashboard→`platform:dashboard:read`、refund list v2→`platform:refund:read`、financial list events→`platform:ledger:read`；`gcos_platform_require` 从 `platform_session` 查 token_hash 并校验 `gcos_platform_role_permissions(role)`，令牌无效/角色无权限则拒绝。**因此它们不是 GUC 授权，gcos_app 伪造 `platform_ops_scope` 也无法绕过**（0066 之前的真正风险是 GUC 分支的跨租户表读，已由 RLS 改写解决）。
- 内部调用 `gcos_platform_require` 的 EXECUTE 已授予这 14 个函数的 owner（`gcos_platform_definer_rls`、`gcos_platform_definer`、`gcos_commercial_v1_definer`），因此**给 gcos_platform_app 授予这些入口函数后，函数体内调用 require 正常**（DEFiner 身份执行）。

### 4.2 事实 B：后端当前的连接池分布（源码实测，2026-12-17 盘面）
- `apps/api/src/db/platform-database.module.ts`（mtime 2026-12-17 14:25）已改为 D-001/0066 语义：`PLATFORM_DB_ROLE='gcos_platform_app'`，平台池走 `PLATFORM_DATABASE_URL`，注释明确平台 RLS 按 `current_user`，GUC 仅审计。
- `apps/api/src/reporting/reporting.service.ts:166` 注入 `PLATFORM_DATABASE_POOL`；`:277` 与 `:278` 用 `(this.platformPool ?? this.pool).query(PLATFORM_DASHBOARD_SQL/PLATFORM_AGGREGATE_SQL)`：
  - `:277` 的 SQL 定义于 `reporting-sql.ts:148`：`SELECT public.gcos_platform_dashboard($1) AS data` —— **平台角色无 EXECUTE**。
  - `:278` 调 `gcos_platform_report_aggregates`，0066 已授予平台角色 ✓。
  - 结论：只要 `PLATFORM_DATABASE_URL` 配置成功（team-lead 的 E2E 正是这样启动的，`gcos_lead_0066b`），`:277` 会命中 `permission denied for function gcos_platform_dashboard(text)`；未配置时回落共享池（gcos_app）才正常。这是**当前代码的真实跨角色调用风险**。
- `apps/api/src/platform/platform.service.ts`：构造函数只注入共享 `DATABASE_POOL`，`gcos_platform_create_session`(:59)、`role_for_user`(:51)、`revoke_session`(:79)、`dashboard`(:114)、`merchants`(:118)、`merchant_detail`(:122)、`products`(:130)、`orders`(:134)、`audit_list`(:138)、`set_tenant_status`(:158) 全部经 gcos_app；这些 token 函数仍可由 gcos_app 调（0066 未回收），当前可用。
- `apps/api/src/platform/platform-operations.service.ts:103/:117/:125/:139/:143` 同样只注入 `DATABASE_POOL`，调用 `gcos_platform_merchant_review_list/decide`、`gcos_platform_require`、`gcos_financial_platform_list_events/journals`（token 自认证）→ 当前可用（gcos_app 有 EXECUTE）。
- `apps/api/src/reporting/reporting.service.ts` 另有 `gcos_refund_platform_list_v2`（`reporting-sql.ts:135` 的 SQL）在平台路径上被调用，同样平台角色无 EXECUTE；不过 `PLATFORM_SOURCES` 注释说该端点只持有 dashboard:read，调用被业务守卫短路返回 `NOT_AVAILABLE`（仍是潜在 42501 点）。
- 认证/守卫路径必须保留 gcos_app：`platform.guard.ts:77`、`commercial-platform.guard.ts:87`（`gcos_platform_resolve_session`）、`platform.service.ts:51/59/79`（role_for_user/create_session/revoke_session）、`ops/ops.constants.ts:129-131`（role_permissions/require 常量）。它们用令牌解析平台身份，不需平台池、也不读平台业务表。

### 4.3 影响判定与建议（0067 候选方案，待授权后实现）
**结论：0067 必要**（若坚持目标架构 A——平台运维连接统一用 gcos_platform_app）。建议的 0067 内容（**本任务仅提交分析，不写文件**）：
1. `GRANT EXECUTE ON FUNCTION <上述14个完整签名> TO gcos_platform_app;`（必需，修复 reporting 平台池 42501，并使平台控制台可整体迁移）。
2. `REVOKE EXECUTE ON FUNCTION <上述14个> FROM gcos_app;` 的时机需后端同步：先让 `platform.service.ts` / `platform-operations.service.ts` 改用 `PLATFORM_DATABASE_POOL`（同时保留 auth/session 6 函数仍走 gcos_app），再在 0067 中同步回收；否则平台控制台会立即 42501。可拆成"0067a 只 GRANT to platform（零破坏）→ 后端切路由 → 0067b REVOKE from gcos_app"两步，或在同一 Up 中 GRANT + REVOKE 但要求 backend 同批发布。
3. 不动：auth/session 6、策略辅助 5（含 GUC 读取器 `gcos_tenant_id/gcos_user_id`，它们仍由 gcos_app 在租户 SQL 中使用）、legacy 6、owner-only 2。
4. 可选（更大改动，需要单独授权评估）：把 13 个 migadmin-owned SECDEF 的 owner 改为 `gcos_platform_definer_rls`（BYPASSRLS、NOLOGIN）以消除超级用户 owner 风险；这会改变 Down 语义与 ACL 快照，必须单独决策。
5. 0067 Down：`REVOKE EXECUTE … FROM gcos_platform_app`，并按记录恢复 `GRANT EXECUTE … TO gcos_app`（14 个）；Up/Down/ReUp 幂等；ACL 快照 diff=0；隔离 PG16 验证覆盖"平台角色可调 14 个 + gcos_app 不可调（若同批回收）+ auth/session 仍 gcos_app 可调 + reporting 平台池 SQL 成功"。

### 4.4 需要 team-lead / ChatGPT 的决策点
- 选择 (A) 0067 + backend 把控制台/报表路由切到平台池（架构一致，推荐），还是 (B) 保持 14 个 token 函数在 gcos_app 共享池、并让 `reporting.service.ts:277` 强制回落共享池（临时方案，数据库侧无新迁移）。
- 是否把"migadmin-owned SECDEF owner 迁移"并入 0067 还是另起 0068。
- 若选 A：请授权我写 0067 Up/Down 与 `scripts/next_0067_db_verify.sh`，并在 backend 路由切换完成后执行回收段。

---

## 5. 测试对应（现有证据）
- `scripts/next_0066_db_verify.sh`（PASS=108/0）：覆盖 11 个已回收函数的 EXECUTE 收敛、S5 gcos_app 调用 42501、S6 gcos_platform_app 的 outbox v3 全流程、S12 审计追溯。
- 单测：`ops/outbox-worker.service.test.ts`、`ops/outbox/outbox-v3.ts` 相关测试、`platform/*.test.ts`（present in CSV per function），均为 SQL mock，不验证 DB ACL；DB ACL 以上述隔离脚本为准。
- 0067 待授权后需新增测试名（建议）：`next_0067_db_verify.sh` 的 `S-0067-01..14`（平台角色 EXECUTE 14）、`S-0067-15`（gcos_app 被回收）、`S-0067-16`（auth/session 6 对 gcos_app 仍可用）、`S-0067-17`（reporting 平台池 SQL 可执行）。

---

## 6. 纪律与范围
- 本次只读：未改源码、未改 0001–0066、未改权威 Ledger、未写 0067、未做 Git、未写 I 盘、未连生产。CSV/MD 中的风险与建议均为决策材料，不是已授权变更。
