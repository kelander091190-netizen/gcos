# P0_SECURITY_REMEDIATION_REPORT — P0 安全整改汇总（security-lead）

- 任务：GCOS-NEXT-PLATFORM-SECURITY-COMMERCE-AND-MEDIA-CLOSURE-001
- 作者：security-lead｜状态口径：**未实测闭环的一律不写 PASS**（用 CLOSED / CLOSED_ENGINEERING / OPEN / DECISION_REQUIRED / NOT_RUN）。
- 关联交付：`D001_PLATFORM_DB_TRUST_BOUNDARY_DECISION_PACKAGE.md`、`RBAC_PERMISSION_MATRIX.md`、`DEPENDENCY_SECURITY_REPORT.md`、`evidence/security/`、`evidence/db/PLATFORM_TRUST_BOUNDARY_RAW.log`（db-lead）、`evidence/qa/ev_qa_deep_tests.log`（qa-lead）。

## 1. 总览

| 编号 | 事项 | 终态 | 一句话依据 |
| --- | --- | --- | --- |
| P0-1 | 平台数据库信任边界（双 GUC 可伪造） | **OPEN / DECISION_REQUIRED（D-001）** | db-lead 实测 `FORGEABLE_BY_gcos_app`；qa-lead 独立 `D001_BYPASS_CONFIRMED`（仅 scope 即见 `ops_sla_rule` 7 行；replay_v3 带伪造 GUC 进入函数体）。推荐方案 C 已提交决策（§2）。 |
| P0-2 | Outbox 投递一致性/fencing/死信重放授权/审计语义 | **CLOSED_ENGINEERING**（db 侧 0061 已隔离 PG16 实测；残余见 §3） | `0061_phase_outbox_fencing_v3.sql`（v3 claim/renew/complete/fail/dead_letter/replay，固定 `search_path`，仅 `gcos_app` EXECUTE）；replay 的「DB 侧第二授权」**不成立**（可伪造 GUC）→ 并入 P0-1 的 B 最小集。 |
| P0-3 | Media 跨租户分发可靠性 / 发布副作用 | **CLOSED_ENGINEERING**（授权面归 P0-1；商户 dispatch 边界归 RBAC R-4） | `0063_phase_media_distribution_reliability.sql`；`media.repository.ts:73-99`；`distribution.worker.ts`；RBAC 矩阵 R-4。 |
| P0-4 | 文件下载授权 / 扫描状态 / 拒绝审计 | **CLOSED_ENGINEERING**（真实 ClamAV/MinIO 仍 BLOCKED_EXTERNAL） | `0059`/`0064`；`file-scan.worker.ts`；此前 `FILE_SECURITY_REVIEW.md`（aftersales 目录）记录无魔数校验缺口，本阶段 `files/magic.ts` 已有魔数/扩展名/大小分类（`classifyUpload`）；扫描 Worker 仍默认 Mock。 |
| P0-5 | Outbox/SLA 权限独立（不再复用退款裁决位） | **CLOSED_ENGINEERING**（RBAC 全链 PASS；1 个前端页旧占位 R-3′） | 0062/0065；`ops.constants.ts:134-217`；`platform-automation.controller.ts` 路由全切 `platform:ops:*`；`platform-media.controller.ts` 8 路由。 |
| P0-6 | 依赖 Critical 3 / High 18 | **CLOSED（已修复并实测）** | `pnpm audit --json`：critical 0 / high 0 / moderate 4（均非运行路径）/ low 0；api tsc+vitest（201 files/1811 passed/215 skipped）EXIT=0；web tsc+vitest（20/303）EXIT=0；next build（全新 distDir）EXIT=0。残留 4 条 moderate 见 `DEPENDENCY_SECURITY_REPORT.md` §5。 |
| P0-7 | 仓库敏感信息 | **CLEAN（经分诊）** | `secret_scan_result.json`：files_scanned 14,829，hit_count **21**，逐条 `SECRET_SCAN_TRIAGE.md` 判定 **全部 BENIGN**（示例注释/单测夹具/历史副本/扫描器模式），**无真实密钥**。不是 0 命中，是 21 条经分诊为误报。 |

## 2. P0-1 平台数据库信任边界（核心，OPEN）

- **根因**：平台身份=事务本地双 GUC `app.platform_ops_scope='1'` + `app.platform_actor_id`（`ops-task.service.ts:123-124`、`sla-worker.service.ts:68-69`、`media.repository.ts:84-85`、`ops-context.ts:25-26,46-47` 等，全 `is_local=true`）。`gcos_app` 可自行 `SET LOCAL`/会话级 `SET` 这对 GUC。
- **实测（硬事实）**：db-lead —— `gcos_app` 伪造双 GUC 后 `ops_sla_instance` 见 2 租户行（`FORGEABLE_BY_gcos_app`）；仅 scope 无 actor 在该表 0 行；事务本地性成立；**会话级 SET 跨事务存活并打开平台分支**；`replay_v3` 对 `gcos_app` 可 EXECUTE 故函数内读 GUC 只是提高门槛。qa-lead 独立库 —— **仅 scope 即见平台策略表 `ops_sla_rule` 7 行**；`replay_v3(fake,'QA-FORGED')` 带伪造 GUC 未 42501 而进入函数体 → `D001_BYPASS_CONFIRMED`。
- **推荐**：**方案 C = A 骨架（独立平台角色 `gcos_platform_app` NOSUPERUSER NOBYPASSRLS + 独立池强制不回落 + RLS 平台分支判据 `current_user='gcos_platform_app'` + 删 GUC 分支）＋ B 最小集（outbox 全 family、`gcos_file_scan_claim`、`gcos_platform_report_aggregates`：owner 从 `migadmin` 迁出、EXECUTE 仅给平台池角色、函数内改「查表校验 actor」而非读 GUC）**。**A 必须四条同时成立才闭合；缺一即否**（详见 D-001 §11.2）。B 的硬约束：身份来源**不得**是 `gcos_app` 可设置的 GUC（D-001 §11.4/§11.6）。
- **现状澄清**：`PLATFORM_DATABASE_POOL` 已存在（`platform-database.module.ts:21`），但未设 `PLATFORM_DATABASE_URL` 时回落共享池、连接角色仍是 `gcos_app`、策略判据仍是 GUC ⇒ **对 P0 零闭合**，不得表述为「已隔离」。
- **决策项**：D-001 的 6 项（是否批准 C / 过渡窗口 / 平台池凭据 / 遗留 GUC 与无 RLS 面收口范围 / SRE manage 位 / 商户 dispatch 迁移），见 D-001 §8。
- **本轮不改**：不把 `gcos_app` 升权为 superuser/BYPASSRLS；不修改冻结 `session.guard.ts`/`platform.guard.ts`/`payment-state-machine.ts`；不改 Migration 0001–0065。

## 3. P0-2 ~ P0-6 要点与证据

- **Outbox（0061）**：v3 `claim/renew/complete/fail/dead_letter/replay` 固定 `SET search_path = pg_catalog, public`；`REVOKE ALL FROM PUBLIC`、`GRANT EXECUTE TO gcos_app`（`:198-199,239-240,286-287,338-339,385-386,447-448`）；`GRANT/REVOKE` 新表 `ops_outbox_delivery_attempt`（`:102-104`）；`REVOKE EXECUTE` 回收 0058 三个不安全入口（`:457-459`）。**已由 db-lead 隔离 PG16 实测**（`evidence/qa/ev_db_verify_0061_0064_final.log`、`next_0061_0064_db_verify.log` PASS）。残余：v3 全部 owner 为 `migadmin`（超级用户）+ 函数内读 GUC ⇒ 见 P0-1；replay 审计 `actor_role`/`request_id` GUC 在 API 无写入点（D-001-6b）。
- **Media（0063）**：`media_distribution` 增 generation / idempotency / external 字段与 `PUBLISHING`/`UNKNOWN_RESULT` 状态；attempt 增 `PUBLISHING/UNKNOWN/FENCED`；`media_tracking_link` 增 `expires_at/is_active/click_count/last_click_at`；`media_lead_retention_policy`；`media_asset_version.file_id` 触发器守卫；`media_channel_provider` 平台表。Worker 仍走共享池 + `withPlatformContext`（`distribution.worker.ts:306,360`；`media.repository.ts:84-85`）→ 属 P0-1 迁移面。商户路由 `POST /media/distributions/dispatch` 判定见 RBAC 矩阵 R-4（**不泄露他租户数据**，但属权限边界错位）。
- **文件安全**：`0059` 增 `detected_mime/extension/scan_attempts/quarantine_reason`、`file_security_event`、`gcos_file_scan_claim`；`0064` 增下载授权字段/拒绝原因审计；`files/magic.ts`（`sniffMagic`/`classifyUpload`）做魔数+扩展名+大小分类；`file-scan.worker.ts:94` 通过定义者函数 claim（**函数内无 GUC/调用者校验**，见 P0-1 B 最小集），回写走 `withTenant`。真实 MinIO/ClamAV = **BLOCKED_EXTERNAL**，默认 `MockFileScanner`（`file-scan.worker.ts:20-24`）——不得宣称已真实扫描。
- **RBAC**：终态 OWNER 21 / ADMIN 20 / SUPPORT 13 / VIEWER 8 / SRE 7（db-lead PG16 实测 `evidence/db/next_0065_db_verify.log` 24 PASS/0 FAIL）。六处一致性：DB 函数/0062+0065/`ops.constants.ts:134-217`/`platform-permissions.ts:18-22`/Controller（Outbox+SLA 全切新位；Media 8 路由 `platform-media.controller.ts:10,84…`）/前端入口——Outbox/SLA 一致；Media 前端页仍为 11:48 旧占位（R-3′，frontend-lead）；R-1 已闭合（backend-lead 已删旧投影并加漂移断言）。

## 4. 依赖与敏感扫描

- 见 `DEPENDENCY_SECURITY_REPORT.md`（pre 3/18/31/6 → post **0/0/4/0**；残留 4 条 moderate 逐条说明；NestJS 11 因 1 个测试失败已回退；`next build` 默认 distDir 被沙箱护栏拦截、全新 distDir EXIT=0）。
- 见 `evidence/security/SECRET_SCAN_TRIAGE.md`（21 条命中全部 BENIGN，无真实密钥）。

## 5. 仍 OPEN / BLOCKED / NOT_RUN 清单（不得写 PASS）

| 项 | 状态 | 说明 |
| --- | --- | --- |
| 平台双 GUC 可伪造（P0） | **OPEN** | 等 D-001 决策 + 新 Migration（建议 0066/0067）实施 |
| 16 个 superuser(`migadmin`) owner 的 SECURITY DEFINER（含 outbox 全 family、`gcos_file_scan_claim`、`gcos_platform_report_aggregates`） | **OPEN（必须闭合，建议本轮 0067）** | `gcos_file_scan_claim` 函数内无调用者校验，风险最高 |
| 36 个既无 RLS 也无 FORCE 的关系（含 `tenant`/`app_user`/`app_session`/`customer_order`/`platform_*`/`mfa_*`/`*_token`） | **OPEN（建议本轮至少补核心/敏感表，否则记入 D-001-4 已知未闭合）** | db-lead 证据 §4 |
| 12 条旧式单值 GUC 策略（10 财务经 `gcos_financial_platform_visible()` + `mfa_recovery_request`/`reporting_metric_snapshot` 的 `app.platform_context='1'`） | **OPEN** | 与 35 条双 GUC 策略同批在 0066 改写 |
| 31 张 `gcos_app` 可 DELETE 表 | **OPEN（P1）** | 非跨租户越权（RLS 约束本租户行），属过度授权，逐表对账后撤权 |
| 4 条 moderate 依赖（`@nestjs/core`×1、`file-type`×2、`glob`×1） | **OPEN（低风险）** | 见 `DEPENDENCY_SECURITY_REPORT.md` §5 |
| 真实 MinIO/ClamAV 投递与扫描 | **BLOCKED_EXTERNAL** | 本环境不可用，未伪造 `scan_status='clean'` |
| `pnpm -r build`（api/worker/packages）在 glob 14 下的复核、worker/packages vitest | **NOT_RUN** | 见 `DEPENDENCY_SECURITY_REPORT.md` §6 |
| 历史 Git 全对象密钥扫描（gitleaks/trufflehog） | **NOT_RUN** | 环境未安装；`secret_scan` 仅覆盖当前工作树 |
| 生产 DB / 生产 Migration / 部署 / 真实资金与 Provider | 未授权，未执行 | 纪律边界 |
