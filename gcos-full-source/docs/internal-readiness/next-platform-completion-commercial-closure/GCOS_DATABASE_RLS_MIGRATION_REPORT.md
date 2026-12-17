# GCOS 全站数据库 / RLS / Migration 完整性审计报告

> 任务：`GCOS-NEXT-PLATFORM-COMPLETION-AND-COMMERCIAL-CLOSURE-001` §9
> 性质：**READ_ONLY**。未修改任何业务源码/Migration/配置（本报告为唯一新增交付物）；未做 Git、未写 I 盘、未连生产、未执行任何写操作；仅对隔离 PG16  scratch 库做 `SELECT` 只读查询。
> 权威源：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`。
> 隔离验证环境：容器 `gcos-phaseE-remediation-pg16`（postgres:16.6，Up 47h）、库 `gcos_lead_0066b`、`psql -U migadmin` trust。所有 DB 计数为本次对该库的**实时只读查询**结果（查询时间：本轮执行时点）。
> 状态分类：`IMPLEMENTED_AND_VERIFIED`（源码/DDL/隔离库实证）/ `IMPLEMENTED_NOT_VERIFIED`（源码存在但隔离库或生产未逐项实证）/ `PARTIAL` / `NOT_IMPLEMENTED` / `BLOCKED_EXTERNAL` / `BLOCKED_AUTH` / `UNKNOWN`（生产态/未连项）。
> 口径纪律：**表存在 ≠ DONE**；新增/未验证缺口一律降为 `PARTIAL`/`NOT_IMPLEMENTED`，不因 DDL 存在就标完成。权威 Ledger 检查由 db-lead 另做，本文只作只读交叉提示。

---

## 1) 全局基线（隔离库 `gcos_lead_0066b` 实时只读查询）

| 指标 | 实测值 | 来源 |
|---|---|---|
| public schema 业务表数 | **159** | `information_schema.tables` |
| 表名模式/schema | 单 `public`（无自定义 schema） | 全文无 `CREATE SCHEMA` |
| ENABLE+FORCE RLS 表 | **123** | `pg_class.relrowsecurity=t AND relforcerowsecurity=t` |
| ENABLE 但非 FORCE | **0** | 同上分组：只有 `t\|t=123`、`f\|f=35` 两组 |
| 无 RLS 表 | **35** | 见 §2 清单 |
| RLS 策略总数 | **130** | `pg_policy` join public |
| 基于 `current_user='gcos_platform_app'` 的策略 | **39**（含 WITH_CHECK 去重） | `pg_get_expr(polqual/polwithcheck) LIKE '%gcos_platform_app%'` |
| 仍引用可伪造平台 GUC（`platform_ops_scope`/`platform_context`）的策略 | **0** | 同上四列 LIKE 统计 = 0 |
| 主键 / 唯一约束 / 外键 / CHECK | **156 / 122 / 174 / 452** | `pg_constraint` by contype |
| 索引总数 | **469** | `pg_indexes` |
| 引用 `tenant(id)` 的外键 | **61** | `pg_constraint.confrelid='public.tenant'` |
| SECURITY DEFINER 函数 | **117**，其中 `proconfig IS NULL`（无显式 search_path）= **0** | `pg_proc.prosecdef/proconfig` |
| 仍保留 PUBLIC EXECUTE 的 public 函数 | **40**，其中 SECURITY DEFINER = **0**（均为 pgcrypto 扩展函数 + `gcos_tenant_id`/`gcos_user_id`/2 个 website immutable guard） | `has_function_privilege('public',oid,'EXECUTE')` |

**结论**：0066 宣称的数据库层安全边界在隔离库中**实测成立**——0 条 GUC 平台策略、39 条 role-based 策略、117 个 DEFINER 函数 100% 显式 search_path、0 个 PUBLIC EXECUTE 的 DEFINER 函数。此项 `IMPLEMENTED_AND_VERIFIED`（隔离库范围）；生产态 `UNKNOWN`（未连生产）。

---

## 2) 35 张无 RLS 表清单与定性

```
account_mapping_policy, app_session, app_user, approved_currency, auth_security_event,
buyer_audit_log, buyer_cart_access, buyer_claim_rate, buyer_identity_link, buyer_session,
claim_token, email_verification_token, fee_policy_global, fee_policy_region, financial_account,
guest_order_trust_anchor, mfa_enrollment, mfa_recovery_code, ops_idempotency_request,
ops_incident, ops_incident_event, ops_notification, ops_outbox_delivery_attempt, ops_outbox_entry,
ops_ticket, ops_ticket_reply, password_reset_token, platform_audit_log, platform_role,
platform_session, product_category_policy, public_store_index, public_website_index,
quote_access, settlement_report_batch
```

定性（依据源码注释与策略模型）：
- **全局/身份根类**（app_user/app_session/platform_*/mfa_*/token/*_policy/approved_currency）：设计上无 tenant_id、按精确键可达，非租户数据表——`0001_auth_tenant.sql:21-30`（"Global identity tables NO tenant_id → NO RLS"）。合理，但需靠应用层/GUC 边界（`RISK`）。
- **内部 outbox/审计类**（ops_outbox_entry、ops_outbox_delivery_attempt）：`0031:46` 明示 "Internal-only … NO real external send"，靠 SECURITY DEFINER 函数 + 最小权限隔离（claim/mark 由 DEFINER 执行，`gcos_app` 仅 SELECT/INSERT）——`PARTIAL`（非 RLS 隔离，靠权限边界）。
- **公开索引类**（public_store_index、public_website_index）：公开可读是设计意图——需确认无 tenant 私有字段泄漏（`UNKNOWN`，本次未逐字段审）。
- **跨租户裸表风险类**（ops_incident/ops_incident_event/ops_notification/ops_ticket/ops_ticket_reply/ops_idempotency_request/financial_account/settlement_report_batch/guest_order_trust_anchor/quote_access/buyer_audit_log/buyer_session 等）：无 RLS 意味着**若含 tenant_id，则完全依赖应用层过滤**——这是任务书要求重点核查的"是否仅靠应用层过滤"风险。见 §7 P0/P1。

> 注意：0066 报告 §5 曾称 `distribution.worker.ts` 仍注入 `DATABASE_POOL` 是缺口；本次源码（`apps/api/src/media/distribution.worker.ts:4,72,320`）已改为 `@Inject(PLATFORM_DATABASE_POOL)`、注释声明 "Every transaction runs on the DEDICATED PLATFORM_DATABASE_POOL (0066 platform"——该缺口**当前源码已修复**，状态从 OPEN 更新为 `IMPLEMENTED_NOT_VERIFIED`（源码已改，未实跑 0066 下的发布链）。这是与上一轮报告的差异点。

---

## 3) 逐模块核查（15 模块）

每模块给：持久化表（RLS 状态）、唯一约束/外键/索引、事务边界与并发控制、角色与跨租户风险、状态。表存在性/RLS 来自隔离库实时查询；DDL/策略来源见 §8 证据索引。

| # | 模块 | 核心表（隔离库 RLS=FORCE） | 约束/并发 | 事务边界 | 状态 | 限制/缺口 |
|---|---|---|---|---|---|---|
| 1 | Orders | customer_order / order_item / order_access / quote_order_binding / order_fulfillment_bridge / order_settlement_evidence_binding（均 t/t） | customer_order 1PK/2UQ/3FK/4CHK；fulfillment_bridge 1PK/3UQ/5FK/2CHK；`order_access` 由 0056 加 RLS + `gcos_order_access_resolve` DEFINER（owner BYPASSRLS） | `withTenant` 事务 GUC（`database.module.ts:56-105`） | IMPLEMENTED_AND_VERIFIED | `guest_order_trust_anchor` 无 RLS（单据信任锚，无 tenant_id 设计）；跨租户读靠 DEFINER，需确认鉴权 |
| 2 | Payments | payment_state / payment_operation / payment_state_transition_audit（t/t） | payment_state 1PK/1CHK；状态机 `payment-state-machine`（冻结文件哈希 b2eb4b06…不变）；transition audit append-only 触发器 | API 域事务 + `gcos_platform_app` 侧平台路径 | IMPLEMENTED_AND_VERIFIED | 生产资金流未连；`IM`：金额 BIGINT 无 IEEE-754 |
| 3 | Refunds | refund_request(1PK/3UQ/3FK/12CHK) / refund_status_transition / refund_audit_log / refund_allowed_transition / refund_evidence_identity（t/t） | 12 个 CHECK 为状态机强约束；audit append-only 触发器实测=1 | 商户事务 + 平台 DEFINER 只读（`gcos_commercial_v1_definer` 主） | IMPLEMENTED_AND_VERIFIED（DDL/隔离库） | 真实 Provider/资金 `BLOCKED_EXTERNAL` |
| 4 | Entitlements | delivery_entitlement(1PK/2UQ/4FK/1CHK) / entitlement_revoke_task（t/t） | 复合外键绑定订单；撤销任务状态机 | `withTenant` + outbox 异步撤销 | IMPLEMENTED_AND_VERIFIED | — |
| 5 | Ledger | journal / journal_line / financial_event / financial_operation / financial_idempotency / financial_observation / financial_reversal_state / financial_audit_log（均 t/t） | financial_event 幂等键；audit append-only 实测=1；金额整数 | 双账记录 + DEFINER owner `gcos_financial_owner`（NOBYPASSRLS） | IMPLEMENTED_AND_VERIFIED（结构/隔离库） | `financial_account` 无 RLS（§2）；真实账簿生产态 UNKNOWN |
| 6 | Reconciliation | reconciliation_case(1PK/2FK/6CHK) / reconciliation 相关（t/t） | 6 CHECK 状态约束 | 平台侧读 + 商户写 | IMPLEMENTED_AND_VERIFIED | 自动对账 worker 生产态 UNKNOWN |
| 7 | Outbox | ops_outbox_entry(**无 RLS**,1PK/1UQ/4CHK) / ops_outbox_delivery_attempt(**无 RLS**) / alert_outbox(t/t) | 0061 v3：generation fencing + lease_until + SKIP LOCKED；`gcos_ops_outbox_replay_v3` 用 `session_user='gcos_platform_app'` 判权（0066:215） | SECURITY DEFINER claim/complete/fail/replay；0066 后 replay 仅平台角色 | IMPLEMENTED_AND_VERIFIED（隔离库实证 S1–S11/108 PASS） | 无 RLS 靠 DEFINER + 权限；`ops_outbox_entry` 跨租户可见性仅靠应用层/函数（§2） |
| 8 | Disputes | ops_dispute(1PK/3CHK) / ops_dispute_evidence（t/t，0056） | 0056 三分支：商户 tenant / 买家 own（app.user_id=buyer_ref）/ 平台 dual-GUC→0066 改 role-based | 事务内写证据 + 平台裁决 DEFINER | IMPLEMENTED_AND_VERIFIED | 买家分支"tenant 未激活"判据需实跑复核 |
| 9 | Risk | ops_incident / ops_incident_event / ops_notification / ops_ticket / ops_ticket_reply（**均 35 无 RLS 名单内**） | 无 RLS；只靠应用层过滤 | 应用层 `withTenant` | **PARTIAL** | 任务书"是否仅靠应用层过滤"命中：**是**——无 DB 层隔离，见 P1 |
| 10 | SLA | ops_sla_rule(1PK/1UQ/1FK/2CHK,2策略) / ops_sla_instance(1PK/1UQ/1FK/2CHK) / ops_sla_event（t/t） | 0058/0061；`ops_sla_rule_read USING(true)` 设计上任意角色可读（0066 报告 §4 已更正）；write 由平台角色 | SLA worker 平台池 | IMPLEMENTED_AND_VERIFIED | "读全可见"非越权（口径已更正）；生产 SLA 时钟 UNKNOWN |
| 11 | Fulfillment | order_fulfillment_bridge(1PK/3UQ/5FK/2CHK) / delivery_entitlement（t/t） | 复合外键强绑定；状态机 | `withTenant` | IMPLEMENTED_AND_VERIFIED | — |
| 12 | Merchant Entity Binding | merchant_entity_binding(1PK/2UQ/2FK/2CHK)（t/t，0043） | 唯一 `(tenant_id)` + FK→identity_entity(tenant_id,id) | 默认 memory（`InMemoryMerchantEntityBinding`），postgres 依赖 0043（未执行/BLOCKED_AUTH） | **PARTIAL** | 生产持久化 `UNKNOWN`；`merchant_id` 无权威源（不得假设=tenant_id） |
| 13 | Identity | identity_case(1PK/1UQ/3CHK) / identity_entity / identity_person / identity_encrypted_object 等 9 张（均 t/t） | 密文 AES-256-GCM（0028）；`gcos_identity_append_only_guard` 实测=1；0066 后 DELETE 收紧 | 事务 GUC + step-up | IMPLEMENTED_AND_VERIFIED（结构） | 身份文件与媒体物理隔离；生产 0028 未注册账本/BLOCKED_AUTH |
| 14 | Media Distribution | media_distribution(1PK/1UQ/4FK/4CHK) / media_distribution_attempt / media_asset* / media_traffic_event 等 15 张（0060/0063 均 t/t） | 0063 加 generation fencing + 幂等键 + `media_asset_version.file_id` 完整性 guard；`0066` 增平台只读权限位 `platform:ops:media:read` | `distribution.worker.ts:320` 现用 PLATFORM_DATABASE_POOL（已修复） | IMPLEMENTED_NOT_VERIFIED | 源码已改未实跑；真实 Provider MOCK（`_channel_provider` 3 mock）；生产分发 UNKNOWN |
| 15 | Website Release | website / website_page / website_publish / website_release(1PK/1UQ/2FK/4CHK) / website_template / website_theme / website_version（均 t/t） | `gcos_website_immutable_guard`/`gcos_website_template_immutable_guard`（PUBLIC EXECUTE 但非 DEFINER）；public_website_index 无 RLS | 发布事务 + 公开索引投影 | IMPLEMENTED_AND_VERIFIED | 公开索引无 RLS 需确认无私有字段泄漏（UNKNOWN） |

---

## 4) 0066 平台安全边界最终版（重点核查）

**目标与威胁模型**（`0066_...sql:4-18`、`MIGRATION_0066_REPORT.md:11-18`）：新增 LOGIN 角色 `gcos_platform_app`（NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION），与 `gcos_app` 互不成员、不可 SET ROLE；平台分支由可伪造 GUC 改为 `current_user='gcos_platform_app'::name`。**明确不声称**抵御平台凭据自身失陷，也不解决租户级 GUC 隔离或 superuser 属主函数问题。

**隔离库实测（本次只读查询 + 历史 PASS 日志）**：
| 断言 | 实测 | 证据 |
|---|---|---|
| 平台 GUC 策略残留 | **0** | pg_policy 四列 LIKE = 0 |
| role-based 策略 | **39**（37 平台分支 + ops_audit_entry 2） | 同上 = 39 |
| 两角色属性 | gcos_app & gcos_platform_app 均 `rolsuper=f, rolbypassrls=f, rolcanlogin=t` | `pg_roles` 查询 |
| gcos_app 伪造 GUC 越权 | 0 行（S2/S3） | `next_0066_db_verify.log` |
| SET ROLE 互切 | permission denied（S4） | 同上 |
| replay_v3 EXECUTE | gcos_app=false / platform=true（S5/S6） | 同上 + 0066:262-315 |
| replay_v3 判据 | `session_user <> 'gcos_platform_app' → 42501`（因 SECURITY DEFINER 内 current_user 恒为 owner migadmin） | `0066:199,215,259` |
| 11 个函数 EXECUTE 收敛 | REVOKE from gcos_app + PUBLIC → GRANT to platform（0066:262-315） | 源码 + ACL 快照 |
| ops_audit_entry | ENABLE+FORCE；4 策略（insert_scope/select_scope/no_update/no_delete）；gcos_app S/I only、U/D=false；append-only 由策略强制（无触发器，因平台角色无 U/D 权限亦拒绝） | 隔离库 pg_policy/pg_trigger/has_table_privilege 查询 |
| Down/ReUp | ACL diff=0、策略文本 diff=0、Up×3 幂等 | `next_0066_db_verify.log` |
| 回归 0056–0060 / 0061–0064 / 0065 | PASS=**65/0**、**192/0**、**24/0**；0066 自身 **108/0**（exit 0） | `MIGRATION_0056_0066_REPORT.md:116-120` + 四份日志 SUMMARY 行 |

**日志日期**：四份最终日志 `END_UTC=2026-12-17T06:38~06:42Z`（同日）。RUN1 `PASS=99/FAIL=8` 为脚本断言缺陷（已归档 `..._RUN1_HARNESS_ASSERT_DEFECTS.log`，见报告 §5），最终以 RUN2 108/0 为准。

**已知非阻断事项**：
- 共享集群 Down 后 `gcos_platform_app` 角色对象因其他库仍持有授权而保留（PostgreSQL 限制），但本库 0 权限/0 成员（日志 NOTICE `NEXT_0066_DOWN_ROLE_RETAINED`）。
- 0056/0057/0058/0059 单独 ReUp 会把各自 GUC 分支策略写回（冻结文件不改），**必须随后重跑 0066 Up** 恢复 0 GUC（已验证幂等）。`MIGRATION_0056_0066_REPORT.md:169`。

---

## 5) 角色 / BYPASSRLS / DEFINER 深度核查

| 角色 | rolsuper | rolbypassrls | login | 定性 |
|---|---|---|---|---|
| gcos_app | f | f | t | 商户/买家业务连接，RLS 受约束 |
| gcos_platform_app | f | f | t | 平台运维连接（0066 新增） |
| gcos_commercial_v1_definer | f | **t** | f | SECURITY DEFINER owner（7 函数：财务列表/退款平台读/商户审核） |
| gcos_platform_definer_rls | f | **t** | f | SECURITY DEFINER owner（20 函数：平台 dashboard/merchants/orders/pay-ei claim 等） |
| migadmin | t | t | t | 迁移/管理角色（本次只读查询使用者） |

**跨租户风险判定（关键）**：
- 27 个 BYPASSRLS owner 的 DEFINER 函数中，20 个 `gcos_platform_definer_rls` 函数**对 gcos_app 开放 EXECUTE**（隔离库实测全 t），但源码显示它们内部**先鉴权再读数据**：`gcos_platform_dashboard`→`gcos_platform_require(p_token_hash,'platform:dashboard:read')`（`0007:169-175`）、`gcos_platform_merchants`→`require(...,'platform:merchant:read')`（:202-209）、orders/products/stores/set_tenant_status 同理（:229-350）。SESSION token hash 由服务端解析，攻击者无平台会话无法越权 → 属"受控 DEFINER 边界"，**非直接越权**，但账面 `gcos_app 可执行 + owner BYPASSRLS` 仍需纳入持续审计。
- 7 个 `gcos_commercial_v1_definer` 函数（财务/退款/审核）同为 BYPASSRLS owner，需确认同样有 token 鉴权 → 本次未逐一展开函数体（`UNKNOWN`）。
- 117 个 SECURITY DEFINER 函数 **100% 带显式 `SET search_path`**（`proconfig IS NULL` 计数=0），无 search_path 劫持风险。
- PUBLIC EXECUTE 40 个全部为 pgcrypto 扩展 + GUC helper + immutable guard，**0 个 DEFINER**，无公开提权面。

---

## 6) 事务边界与并发控制

- 事务 GUC：`withTenant`/`withAuthenticatedTenant` 用 `BEGIN → set_config(app.tenant_id,app.user_id,true) → COMMIT/ROLLBACK`，SET LOCAL 事务级不泄漏（`database.module.ts:56-105`）；0066 verify S11 实测"新事务 0 行、连接复用无残留"。
- Outbox fencing v3：generation 单调 + lease_until + `SKIP LOCKED`（`0058:17-19`、`0061` + `apps/api/src/ops/outbox/outbox-v3.ts:166-191`），late worker CAS 带 owner+generation（`outbox-worker.service.test.ts:171,314`）。
- 乐观锁：`postgres-feature-flag.repository.ts:202-206`（`WHERE key=$1 AND version=$2 FOR UPDATE`）；`ops-task.service.ts:198,218`（`FOR UPDATE` + 并发变更守卫）。
- 幂等：financial_idempotency、usage_event UNIQUE(tenant_id,event_id)、refund/fee 幂等键；`ON CONFLICT DO NOTHING`（多处）。
- 结论：交易核心链的事务/并发控制 `IMPLEMENTED_AND_VERIFIED`（源码 + 隔离库约束 + 测试文件存在）；**未实跑全量测试**，测试存在 ≠ 通过 ≠ 生产就绪。

---

## 7) 最严重 5 个 P0/P1 风险与建议（只登记，不修复）

| # | 级别 | 风险 | 证据 | 建议 |
|---|---|---|---|---|
| R1 | **P1** | 35 张无 RLS 表中含多张疑似租户数据（ops_incident/ops_ticket*/ops_notification/financial_account/settlement_report_batch/guest_order_trust_anchor/buyer_session 等）——**完全依赖应用层过滤**，一旦某路径漏加 tenant 条件即跨租户泄漏 | §2 清单 + 35 表 `relrowsecurity=f`；P0 任务书"是否仅靠应用层过滤" | 逐表确认是否含 tenant_id；含者补 ENABLE+FORCE RLS + 谓词；无 tenant_id 者文档化为全局/内部表并锁定 gcos_app 最小权限 |
| R2 | **P1** | 20+7 个 BYPASSRLS owner 的 DEFINER 函数对 gcos_app 开放 EXECUTE——虽内部 token 鉴权（20 个已核），但 BYPASSRLS+宽 EXECUTE 是提权面；7 个 commercial 函数未逐一核函数体 | §5 表；`0007:169-350`；隔离库 EXECUTE 查询 | 逐函数核验 token/role 鉴权；对无鉴权者收紧 EXECUTE；把 owner BYPASSRLS 收敛为 NOBYPASSRLS + 仅必要跨租户视图 |
| R3 | **P1** | 权威迁移账本 V2 仅登记至 0022（上游 D 盘点已核），而磁盘到 0066；0056–0066 全部 "NOT registered / Phase B NOT AUTHORIZED"，生产执行无权威锚点 | `postgres_migration_ledger_control_v2.sql:665-712`、`0056-0066` 各文件头；db-lead 另做权威 Ledger 检查 | 由 db-lead 在 Phase B 授权闭合账本；未闭合前 0056–0066 不得上生产；Social/新项目用独立编号空间 |
| R4 | **P2→P1** | 0066 的 replay_v3 用 `session_user` 判权、平台分支用 `current_user`——两者在 SECURITY DEFINER 内语义不同（current_user=owner、session_user=login）；若未来某函数误用 current_user 做平台判据会恒真/恒假 | `0066:183,199,213-215,259`；`MIGRATION_0056_0066_REPORT.md:20`（旧草稿缺陷） | 制定统一判据规范：DEFINER 内一律 session_user；普通策略用 current_user；加静态检查 |
| R5 | **P2** | 0056/0058/0059 单独 Down/ReUp 会回写 GUC 策略，须重跑 0066；多项目并发迁移时易遗漏致平台 GUC 越权面复现 | `MIGRATION_0056_0066_REPORT.md:169`；verify 脚本 0056-DOWN 段 | 把"Repair 0066 Up"写入运维 Runbook/CI 门禁；禁止单跑 0056–0059 ReUp 后直接放行 |

> 正面确认（非风险）：117 个 DEFINER 全带 search_path、0 个 PUBLIC EXECUTE 的 DEFINER、0 条 GUC 平台策略、39 条 role-based 策略、ops_audit_entry append-only——0066 核心目标在隔离库**达标**。

---

## 8) 证据索引

- 隔离库实时查询：`gcos-phaseE-remediation-pg16` / `gcos_lead_0066b`，`psql -U migadmin` 只读 SELECT（roles/pg_class/pg_policy/pg_constraint/pg_indexes/pg_proc/has_*_privilege）。
- 迁移 DDL：`infrastructure/db/0001_auth_tenant.sql:11-19,21-30,54-119`；`0006:110-213`；`0028:215-443`；`0031:21-57`；`0036:148-228`；`0043`；`0054:44-113`；`0056`（order_access/dispute 三分支）；`0058:17-19,171-260`；`0059:18-86`；`0060:11-29`；`0061:5-27,394-450`；`0063`；`0064:42-108`；`0065`；`0066:4-18,62-80,199-259,262-315,367-427`。
- 应用源码：`apps/api/src/db/{database.module.ts:56-105,platform-database.module.ts}`、`ops/{ops-task.service.ts:198-218,outbox/outbox-v3.ts:166-191,feature-flag/postgres-feature-flag.repository.ts:202-206,ops.constants.ts}`、`media/distribution.worker.ts:4,72,320`。
- 历史验证证据（引用并注明日期 2026-12-17）：`docs/internal-readiness/next-security-boundary-commerce-final/MIGRATION_0066_REPORT.md`、`MIGRATION_0056_0066_REPORT.md`、`evidence/db/next_0066_db_verify.log`（PASS=108/FAIL=0）、`next_0066_db_verify_RUN1_HARNESS_ASSERT_DEFECTS.log`、`ACL_SNAPSHOT_AFTER_0066{,_DOWN}.txt`、四份回归日志 SUMMARY 行（65/0、192/0、24/0、108/0）。
- 权威 Ledger（只读交叉提示，db-lead 另做）：`postgres_migration_ledger_control_v2.sql:665-712`、`docs/MIGRATION_LEDGER_AUTHORITY_STATUS.md`。

## 9) UNKNOWN / 局限清单

1. **生产库**实际角色/RLS/策略/数据分布：全程未连生产，所有结论仅隔离 scratch 库 + 源码层——生产态一律 `UNKNOWN`。
2. `gcos_commercial_v1_definer` 7 个 BYPASSRLS DEFINER 函数是否逐一内部鉴权：未展开函数体——R2 待核。
3. 35 张无 RLS 表逐字段是否含 tenant_id（尤其 ops_* / financial_account / settlement_report_batch / public_*）：仅定性未逐字段——R1 待核。
4. 权威 Ledger 精确登记范围与 Phase B 授权时序：db-lead 另做，本文引用上游数字（止于 0022）未重复核验。
5. 真实 Provider/资金/外部 SLA 时钟/MinIO/ClamAV：未连，`BLOCKED_EXTERNAL`。
6. 全量测试实跑结果：未跑；测试文件存在 ≠ 通过。
7. 0066 后 `distribution.worker.ts` 改用平台池的端到端发布链：源码已改，未实跑——`IMPLEMENTED_NOT_VERIFIED`。
8. 8 份回归 verify 日志为 2026-12-17 归档，本轮仅复核 SUMMARY 行与隔离库当前态，未重跑脚本。

---

**一句话结论**：0066 平台安全边界在隔离库实测达标（0 GUC 策略 / 39 role-based / 117 DEFINER 全带 search_path / 0 PUBLIC-EXECUTE DEFINER / ops_audit_entry append-only / 回归 65-192-24-108 全 0 FAIL），15 模块核心表普遍 ENABLE+FORCE RLS 且约束/并发控制完备；但 35 张无 RLS 表的租户数据暴露面、27 个 BYPASSRLS DEFINER 函数的宽 EXECUTE、以及 0056–0066 未进权威账本仍是 P0/P1 未闭合风险，生产态因未连库一律 UNKNOWN。
