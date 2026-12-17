# D001_ARCHITECTURE_DECISION — 平台数据库信任边界：已确定架构的决策记录

- 任务：GCOS-NEXT-SECURITY-BOUNDARY-AND-COMMERCE-FINAL-CLOSURE-001
- 作者：security-lead（Security & Reliability Architect）
- 状态：**DECIDED（已确定架构，进入实施验收）**
- 基线：远端 `delivery/full-source-20261214` = `867b755c`，`main` = `aeeb3afd`（team-lead 给定）
- 依据：上一轮 `docs/internal-readiness/next-platform-security-commerce-media/D001_PLATFORM_DB_TRUST_BOUNDARY_DECISION_PACKAGE.md`（证据 E1–E12 + §11 重估 + qa 独立实测 `D001_BYPASS_CONFIRMED`）；本文件把已选方案收敛为**决策记录**，不再列举否决备选。实施证据与逐项实测见 `D001_IMPLEMENTATION_REPORT.md`，独立 DB 盘点见 `DB_ROLE_AND_RLS_AUDIT.md`。

---

## 1. 决策

**采用「方案 C = 方案 A 骨架 + 方案 B 最小集」，作为 GCOS 平台数据库信任边界的最终架构。**

| 组成 | 决策内容 |
| --- | --- |
| **A：独立平台登录角色 + 独立平台连接池（骨架）** | 新建 PostgreSQL 登录角色 `gcos_platform_app`（`LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS`，口令仅经运维密钥 `PLATFORM_DATABASE_URL` 注入，不入 SQL/不入库/不入仓）；新增平台专用 `pg.Pool`（`PLATFORM_DATABASE_POOL`，`apps/api/src/db/platform-database.module.ts`），所有平台 API、平台 Worker、平台审计写入只从该池取连接；**RLS 平台分支判据从可伪造 GUC 改为数据库当前角色**（`gcos_is_platform_db_role()` 等价 `current_user = 'gcos_platform_app'`）；`gcos_app` 与 `gcos_platform_app` **互不为成员**；删除/停用 GUC 授权分支；平台池**不得回落共享池**（缺 `PLATFORM_DATABASE_URL` 即 fail-closed）。 |
| **B：SECURITY DEFINER 高敏入口最小集** | 对已存在的定义者入口中**高敏写/跨租户**的一小集合——Outbox v3 全 family（`claim_v3` / `renew_v3` / `complete_v3` / `fail_v3` / `dead_letter_v3` / `replay_v3`）、`gcos_file_scan_claim`、`gcos_platform_report_aggregates`——把授权来源从「`gcos_app` 可自设的 GUC」改为**不可由 `gcos_app` 自设的来源**：`current_user = 'gcos_platform_app'`（或等价 DB 角色判定）+ 仅平台池角色可 `EXECUTE`（`REVOKE … FROM PUBLIC`、`REVOKE EXECUTE … FROM gcos_app`、`GRANT EXECUTE … TO gcos_platform_app`）；owner 不再使用超级用户 `migadmin`（迁至专用 NOLOGIN NOSUPERUSER 角色，若不在 0066 则列为紧随的硬化项，未闭合不写 PASS）；函数内以表查询校验 actor/权限位，**不再以 `app.platform_ops_scope` / `app.platform_actor_id` / `app.platform_context` 作授权判据**。 |
| **审计归因（B 的配套）** | `app.platform_actor_id` / 角色 / request_id 仅作**审计归因**（不再作授权）；`ops_audit_entry` 的 `actor_scope='PLATFORM'` 写入只允许平台池角色或 SECURITY DEFINER 路径，`gcos_app` 不得写（`REVOKE INSERT/UPDATE/DELETE … FROM gcos_app`），并保持 append-only。 |
| **不在本决策内（明确不做）** | 不把 `gcos_app` 升权为 superuser/BYPASSRLS；不把 `gcos_platform_app` 设为 BYPASSRLS；不采用「只改 GUC 名 / 函数内继续读 GUC」的伪修复；不将平台面全部查询下沉为函数（方案 B 全量，已否决：周期长、回归面大）。 |

## 2. 四条闭合判据（**全部同时成立才算闭合，缺一即否**）

| # | 判据 | 判定方法（可复核） | 不满足时 |
| --- | --- | --- | --- |
| ① | **策略判据改为 DB 角色**（`current_user = 'gcos_platform_app'` / `gcos_is_platform_db_role()`） | `pg_policies` 中平台分支表达式为 DB 角色判据；含 `app.platform_ops_scope` / `app.platform_actor_id` / `app.platform_context` 作**授权**的 policy 条数为 0（或按 0066 明确保留的非授权用途逐条列出） | `gcos_app` 伪造 GUC 仍命中平台分支 |
| ② | **两角色互不成员** | `pg_auth_members` 无 `gcos_app → gcos_platform_app`（及反向）；`gcos_app` 会话执行 `SET ROLE gcos_platform_app` 失败（`permission denied` / `42501`） | `SET ROLE` 即升格，A 失去意义 |
| ③ | **删/停用 GUC 授权分支** | 平台分支不再用 GUC 作授权；`gcos_app` 自设双 GUC 对平台表**不可见**（探针 0 行） | 即使角色隔离，GUC 分支仍在 ⇒ 可绕过 |
| ④ | **不回落共享池** | `PLATFORM_DATABASE_URL` 缺失时平台端/Worker **fail-closed**（503 / 拒绝启动），不落到 `DATABASE_POOL`；平台池连接自检 `current_user='gcos_platform_app'` | 平台请求仍以 `gcos_app` 身份执行 ⇒ 平台分支对它关闭（功能坏）或被逼回 GUC 分支（P0 复活） |

> 注：现有 `PLATFORM_DATABASE_POOL` token 在上一轮只是「连接池的壳」（连接角色仍是 `gcos_app`、缺 env 回落共享池、策略判据仍是 GUC）→ 对 P0 **零闭合**。本轮必须同时满足 ①–④ 才可写「P0 已闭合」。

## 3. 威胁模型边界（**必须准确表述，不得夸大**）

| 场景 | 本架构是否防御 | 说明 |
| --- | --- | --- |
| **T1 普通 `gcos_app` 凭据失陷**（连接串泄露、SQL 注入、任意 SQL 执行、只读分析账号误用） | **防御** | `gcos_app` 不能 `SET ROLE`；RLS 平台分支按 `current_user` 判定 ⇒ 自设任何 GUC 均不得跨租户；平台高敏函数 EXECUTE 已从 `gcos_app` 收回；平台审计 `PLATFORM` 行不可伪造。这是本架构的**核心目标**。 |
| **T2 平台专用凭据 `gcos_platform_app` 自身失陷**（`PLATFORM_DATABASE_URL` 泄露） | **不防御（不在本架构范围）** | 平台池凭据按其设计本就拥有跨租户平台面权限。**不得声称本架构能抵御平台专用凭据失陷**。缓解在其外围：独立口令、`pg_hba` 限源、TLS、轮换（决策项 D-001-3）、最小授权（只授平台面所需表/函数）、审计。 |
| **T3 租户上下文 `app.tenant_id` 伪造** | **不防御（另案）** | `app.tenant_id` 仍是 `gcos_app` 可设的 GUC，租户分支隔离仍依赖应用层正确设置。属第二阶段（租户 GUC 绑定到角色/签名），不在本决策范围。 |
| **T4 平台角色超范围访问** | **部分防御** | `gcos_platform_app` 仍 `NOBYPASSRLS`（RLS 生效），且只授平台面最小表/函数（超出授权范围 → 权限拒绝/0 行）；其"授权范围"由 0066 的 GRANT 清单定义，清单本身需评审。 |
| **T5 连接池上下文串用/残留** | **防御（结构性）+ 纵深** | 双池物理隔离；GUC 仍保持事务本地（`set_config(..., true)`）并在 `release` 前结束事务；所有 GUC 不再作授权判据 ⇒ 残留不产生越权。 |
| **T6 超级用户 owner 的定义者函数滥用** | **视 0066/后续硬化而定** | 上轮基线：16 个 `migadmin`-owned SECURITY DEFINER（含 outbox 全 family、`gcos_file_scan_claim`、`gcos_platform_report_aggregates`）。若本轮未迁出 owner，任何取得 EXECUTE 的主体仍借超级用户权限操作表 → **不得写"已全部闭合"**，须在实施报告中逐函数标注状态。 |
| **T7 审计伪造 / 篡改** | **防御（须实测）** | 平台 `ops_audit_entry` 写入收归平台池/定义者；`gcos_app` INSERT `actor_scope='PLATFORM'` 必须失败（上轮基线探针 P5 为成功 ROWS=1 → 该点为 0066 必修项）；append-only 触发器防 UPDATE/DELETE。 |

**一句话边界**：独立角色用于**阻断"普通 `gcos_app` 凭据失陷后的平台权限提升"**；**不声称**能抵御平台专用凭据自身失陷，也不声称解决租户 GUC 可伪造或未知的表级过度授权。

## 4. 迁移（0066）与回滚

### 4.1 迁移（append-only，不改 0001–0065；属 db-lead）

预期 `infrastructure/db/0066_*.sql`（+ `.down.sql`）包含（实际以 db-lead 落盘文件为准，逐条回填于 `D001_IMPLEMENTATION_REPORT.md` §1）：

1. 角色：`CREATE ROLE gcos_platform_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS`（口令不由 SQL 设置）；**显式不** `GRANT gcos_platform_app TO gcos_app`。
2. 判据函数：`gcos_is_platform_db_role()`（`LANGUAGE sql STABLE`，`current_user = 'gcos_platform_app'`），`REVOKE ALL … FROM PUBLIC`，`GRANT EXECUTE … TO gcos_app, gcos_platform_app`。
3. RLS：`CREATE OR REPLACE`/重建平台面表的平台分支策略，把 GUC 条件替换为 `public.gcos_is_platform_db_role()`；覆盖基线 35 条含 `platform_ops_scope` 的策略 + 2 条 `platform_context` 旧式策略（逐表清单见 `DB_ROLE_AND_RLS_AUDIT.md` §5；0066 实际覆盖范围以 before/after 实测为准，未覆盖者如实列出）。
4. 表权限：`REVOKE ALL … FROM gcos_platform_app` 起步，再按最小集 `GRANT SELECT/INSERT/UPDATE(/EXECUTE)` 给 `gcos_platform_app`；`REVOKE INSERT/UPDATE/DELETE ON ops_audit_entry FROM gcos_app`（平台审计防伪）；按评审收口 `ops_outbox_entry` / `ops_outbox_delivery_attempt` 写入权。
5. 函数 EXECUTE：B 最小集 `REVOKE EXECUTE … FROM gcos_app`（`PUBLIC` 保持无）、`GRANT EXECUTE … TO gcos_platform_app`；函数体校验改为 `current_user`/表驱动 actor（不再读 GUC 作授权）。
6. 审计 / 守卫：`ops_audit_entry` append-only（BEFORE UPDATE OR DELETE 触发器）；平台操作审计写入含真实 `actor_id`、`request_id`。
7. 顺带（若本轮范围）：16 个 `migadmin`-owned 定义者函数 owner 迁移；36 个无 RLS 关系、31 张 `gcos_app` 可 DELETE 表的收口——**未做的逐项列为 OPEN**。

### 4.2 回滚方式

- 数据库：执行 `0066_*.down.sql`（恢复 GUC 版策略、恢复 `gcos_app` 对平台函数/表的原授权、删除 append-only/守卫触发器、`DROP OWNED BY gcos_platform_app` 后 `DROP ROLE gcos_platform_app`）；以 `aclexplode` ACL 快照 + `pg_policies` + `pg_proc` 快照 diff 校验 Down 后与 Up 前一致（db-lead 的 Up/Down/ReUp 幂等与 ACL diff=0 证据为验收项 1）。
- 应用：回退至上一版镜像并移除 `PLATFORM_DATABASE_URL` 环境变量；**应用层不做「平台池失败自动回落共享池」**（那会静默恢复 P0）。
- 顺序：先回滚应用（或同时）再 Down 数据库，避免「旧策略 + 新应用」窗口。

## 5. 影响

| 面 | 影响 |
| --- | --- |
| 商户端/买家端 API | **无合同变化**；仍走 `DATABASE_POOL`（`gcos_app`）+ `withTenant`（`app.tenant_id`/`app.user_id`）；无需修改。若 0066 的策略改写误伤租户分支，会在验收场景 8/9 与回归中暴露。 |
| 平台 API | **无合同变化**（路由/响应/权限位不变）；内部改走 `PLATFORM_DATABASE_POOL`（角色 `gcos_platform_app`）；未配置 `PLATFORM_DATABASE_URL` → 平台端显式 fail-closed（503/拒绝启动），不静默降级。 |
| Worker | Outbox / SLA / File scan / Media Distribution 四个 Worker 全部走平台池；不再依赖 `gcos_app` 身份与双 GUC 授权。 |
| 运维 | 新增一个登录角色与一个密钥（`PLATFORM_DATABASE_URL`），平台池连接上限小（计划 max 5 / idle 30s）；需 `pg_hba` 限源与口令轮换（D-001-3）。 |
| 性能 | 平台分支判据由 `current_setting()` 变为 `current_user` 比较（更便宜）；双池多占至多 5 条连接。 |
| 测试 | 依赖双 GUC 文本的静态/单元测试 mock 需同步（属各 owner）；新增 12 个验收场景（见 `D001_IMPLEMENTATION_REPORT.md` §5）。 |

## 6. 已确定架构下的后续硬化项（不在"已闭合"口径内，直到实测）

| 项 | 状态口径 |
| --- | --- |
| 16 个 `migadmin`-owned 定义者函数 owner 迁移 + 函数内改表驱动 actor 校验 | 0066/后续 Migration 实测前 **OPEN** |
| `ops_audit_entry` 平台审计伪造（上轮基线 P5 成功） | 0066 实测 `gcos_app` INSERT 失败前 **OPEN** |
| `gcos_app` 31 张可 DELETE 表 | 逐表收口前 **OPEN（P1，非跨租户越权）** |
| 36 个无 RLS 关系（含 `tenant`/`app_user`/`app_session`/`customer_order`/`platform_*`/`mfa_*`/`*_token`） | 补 RLS 前 **OPEN** |
| 2 条旧式 `platform_context` 策略 + 财务 `gcos_financial_platform_visible()` | 0066 改写前 **OPEN** |
| 租户 GUC（`app.tenant_id`）绑定 | 第二阶段，**OUT OF SCOPE（本决策不声称解决）** |
| 平台专用凭据自身失陷 | **OUT OF SCOPE（本架构不防御）** |

---

**结论**：本文件记录的是已确定架构（A 骨架 + B 最小集 + 四条闭合判据）及其威胁模型边界。**是否"已闭合"只看 `D001_IMPLEMENTATION_REPORT.md` 中 0066 落盘后的 12 项实测与 `DB_ROLE_AND_RLS_AUDIT.md` 的 before/after 数字；未实测项一律不写 PASS。**
