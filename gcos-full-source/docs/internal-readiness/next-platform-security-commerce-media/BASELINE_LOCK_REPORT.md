# BASELINE_LOCK_REPORT — GCOS-NEXT-PLATFORM-SECURITY-COMMERCE-AND-MEDIA-CLOSURE-001

- 生成时间：2026-12-16 11:4x +08:00（执行开始时实测）
- 权威工作区：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`（无 `.git`；Git 交付在克隆 `C:\Users\Administrator\gcos_git_work\gcos_remediation_clone\gcos-full-source`）
- 唯一交付分支：`delivery/full-source-20261214`；`main` 只读

## 1. Git 基线（实测）

| 项 | 值 | 取得方式 |
| --- | --- | --- |
| 远端 `delivery/full-source-20261214` HEAD | `fc01d96a8b157aebe5655d94815a72484ce337f8` | `git ls-remote origin delivery/full-source-20261214`（11:06 成功复核；对齐任务推送后再次复核一致） |
| 远端 `main` HEAD | `aeeb3afde795c2aa420bf9b8df99c031f2bffa6c` | `git ls-remote origin main`（同上） |
| 本地克隆 HEAD | `fc01d96a8b157aebe5655d94815a72484ce337f8` | `git rev-parse HEAD`，工作区干净（`git status --porcelain` 为空） |
| 任务书给定基线 | `fc01d96a…` / `aeeb3afd…` | 与实测一致，无新增外部提交 |
| 最近提交 | `fc01d96a`（证据对齐）← `b3039c02`（收尾）← `76e5d053` ← `134edf26` ← `40bac04b` ← `3c446c41` ← `90e618b2` ← `54ac768a` ← `65878ac0` ← `80c2d7d2`（上一阶段起点） | `git log --oneline` |

- 网络备注：本次执行开始后 `ls-remote` 出现两次瞬时失败（`Empty reply from server` / `schannel: server closed abruptly`），重试可成功；基线结论以 11:06 与推送后的成功复核为准，未因瞬时失败假设 HEAD 变化。

## 2. 工作区（E）与交付分支（克隆 HEAD）差异

方法：对 `apps/api/src`、`apps/web/src`、`packages`、`infrastructure/db`、`scripts`、`apps/web` 做逐文件 SHA-256 对比（排除 `node_modules`、`.next*`、`dist`、`coverage`、`.venvs`、`__pycache__`）。

| 范围 | E 文件数 | 克隆文件数 | 仅 E | 仅克隆 | 内容不同 | 结论 |
| --- | --- | --- | --- | --- | --- | --- |
| `apps/api/src` | 645 | 645 | 0 | 0 | 0 | **源码完全一致** |
| `apps/web/src` | 223 | 223 | 0 | 0 | 0 | **源码完全一致** |
| `packages` | 38 | 38 | 0 | 0 | 0 | **一致**（含冻结 `payment-state-machine.ts`） |
| `infrastructure/db` | 129 | 129 | 0 | 0 | 0 | **一致**（0001–0060 + 各 Down） |
| `scripts` | 68 | 69 | 0 | 1 | 0 | 克隆多 `scripts/acl_0056_rollback_audit.sh` |
| `apps/web`（非 src） | 251 | 229 | 22 | 0 | 1 | 见下 |

### 2.1 仅存在于交付分支、已回补进工作区的文件（2 个）
- `scripts/acl_0056_rollback_audit.sh`（10,704 B，SHA-256 前缀 `509dc89ea0522c20`）——上一阶段 0056 ACL 回滚审计脚本，证据日志引用它。
- `SOURCE_DELIVERY_README.md`（850 B，SHA-256 前缀 `bcf55496822a30cf`）。
- 处理：从交付分支复制进 E 工作区（**分支为权威**），不反向覆盖分支；记录于本报告。

### 2.2 工作区本地状态与分支不同、**不提交**的项
- `apps/web/tsconfig.json`：E 版本多 4 条历史 `.next-*` 类型目录 include（`.next-79-final/types`、`.next-79-tasks/types`、`.next-79-login-fix/types` 等）；分支版本为权威。**本阶段禁止提交 `apps/web/tsconfig.json` 的改动**（前端改动不得带入该文件）。
- 仅 E 存在（未跟踪、非本阶段交付物）：`apps/api/dist_pre_consolidated_20261205/**`（历史构建产物）、`apps/web/public/**`（官方公共首页 `official/`、`w3-demo/`、favicon、logo 等静态资源）、`apps/web/next-env.d.ts`、`apps/web/postcss.config.mjs`、`docs/internal-readiness/phase36-37/**` 与其它历史阶段文档、`.venvs/**`、`GCOS_PHASE30_*` 工作树、`D21_FILE_PROTECTION_AUDIT/**` 等。
- 说明：`docs/internal-readiness/phase36-37/**`（上一阶段工程门禁/验收/独立审计）只存在于 E 工作区，其 GitHub 同步记录显示当时提交到 `main` 谱系（`8c502ccb…`，父 `9f4213a6…`），不在本交付分支上；本阶段不搬运、不改写。

### 2.3 冻结与保护清单（本阶段不得修改）
- 冻结源码：`apps/api/src/auth/session.guard.ts`、`apps/api/src/platform/platform.guard.ts`、`packages/contracts/src/payment-state-machine.ts`。
- 历史 Migration `0001`–`0060` 及其 Down 文件**一律不改**（本阶段只允许**追加**新编号 Migration）；`docs/MIGRATION_LEDGER_*` 权威账本不得擅自修改。
- 生产数据库、生产 Migration、生产部署、真实资金/真实 Provider/真实社交 OAuth 与发布：未授权。
- 备份：唯一 `I:\GCOS\CURRENT` 滚动增量；本阶段禁止新建备份目录/完整副本/删除目标文件。

## 3. 技术基线（以仓库真实代码为准，实测）

| 项 | 实测值 |
| --- | --- |
| 后端 | NestJS 10 + `pg` + TypeScript（`apps/api`），全局前缀 `/api/v1`；DB 池在 `apps/api/src/db/database.module.ts`（`DATABASE_POOL`），被 auth/buyer/cart/order/media/ops 等广泛注入 |
| 前端 | Next.js App Router（`apps/web`），商户后台 `src/app/dashboard/**`、平台后台 `src/app/platform/(console)/**` |
| 数据库 | PostgreSQL 16.6（隔离容器 `gcos-phaseE-remediation-pg16` 运行中），角色 `gcos_app`（NOSUPERUSER NOBYPASSRLS）、`gcos_platform_definer_rls`（BYPASSRLS NOLOGIN）、`migadmin`（superuser，仅隔离验证用） |
| 平台上下文 | 事务本地双 GUC：`app.platform_ops_scope='1'` + `app.platform_actor_id`（`set_config(..., true)`） |
| 平台权限模型 | `gcos_platform_role_permissions(platform_role_name) RETURNS TEXT[]`（0057 恢复版：OWNER 16 / ADMIN 15 / SUPPORT 10 / VIEWER 7 / SRE 2）；`PlatformGuard` + `@RequirePlatform(...)` 动态读取会话权限 |
| Outbox | `ops_outbox_entry`（0031）+ 0058 的 `gcos_ops_outbox_claim_v2/complete_v2/fail_v2/replay`（SECURITY DEFINER，仅 `gcos_app` EXECUTE）；**complete/fail 仅校验 lease_owner，未校验 generation/lease_until；replay 无平台授权边界** |
| 审计 | `ops_audit_entry`（0032）：`actor_scope/actor_id/actor_role/action/target/reason/result/request_id`；当前 Outbox Worker 失败/死信审计 `result` 固定 `success` |
| SLA | `ops_sla_rule/instance/event`（0058），7 条种子规则全部 `enabled=false`、`duration_seconds NULL`、`decision_status='PENDING_BUSINESS_DECISION'` |
| 文件安全 | `file_object`（0003/0005）+ 0059（`detected_mime/extension/scan_attempts/quarantine_reason`、`file_security_event`、`gcos_file_scan_claim`）；下载入口 `GET /files/:id/download-url`（`@RequireHighRiskStepUp('identity_document_access')`） |
| Media | `0060_phase_media_native_core.sql`：15 表（`media_channel_provider` + 14 租户表，ENABLE+FORCE RLS）；`media_distribution.status` CHECK 为 `DRAFT/QUEUED/PROCESSING/RETRY_WAIT/SUCCEEDED/FAILED/CANCELLED/DEAD_LETTER`，**无 generation 列**；`media_distribution_attempt.status` 为 `PROCESSING/SUCCEEDED/FAILED/TIMEOUT`；`media_tracking_link.slug` 为 `^[0-9a-z]{10}$` 全局唯一，**无过期/停用/点击计数字段**；`media_asset_version.file_id` 与 `media_asset.cover_file_id` 为逻辑引用（0060 头部注明原因：`file_object.purpose` CHECK 仅允许 `product_cover`/`digital_delivery`，Media 导入可能尚无 file_object 行） |
| 依赖 | `pnpm audit`（上一阶段实测）：critical 3 / high 18 / moderate 31 / low 6，未修复 |
| 测试现状 | API 196 files / 1682 passed（215 skipped）；Web 19 files / 248 passed；tsc 0/0；隔离 PG16 断言 30/0、113/0、54/0；**HTTP E2E、浏览器 E2E、交易 A–M 均 NOT_RUN** |

## 4. 本阶段新增 Migration 编号（追加，不改历史）

| 编号 | 目的 | 责任 |
| --- | --- | --- |
| `0061_phase_outbox_fencing_v3` | Outbox generation/lease 完整 fencing（claim/renew/complete/fail/dead-letter/replay v3）+ 投递尝试记录表 + replay 数据库授权边界 + 回收 v2 函数执行权 | db-lead |
| `0062_phase_platform_ops_permissions` | 独立权限位 `platform:ops:outbox:read/manage`、`platform:ops:sla:read/manage`（`CREATE OR REPLACE gcos_platform_role_permissions`） | db-lead |
| `0063_phase_media_distribution_reliability` | `media_distribution` 增 `generation/provider_idempotency_key/external_request_id/external_status/reconciliation_required/published_at` 等列与 `PUBLISHING`/`UNKNOWN_RESULT` 状态；`media_distribution_attempt` 增 generation/idempotency/external/result 列与 `PUBLISHING/UNKNOWN/FENCED` 状态；`media_tracking_link` 增 `expires_at/is_active/click_count/last_click_at`；`media_lead_retention_policy` 表 + `media_lead` 过期/匿名化列；`media_asset_version.file_id` 数据库级完整性守卫（触发器 + 缺失视图） | db-lead |
| `0064_phase_file_download_authorization` | `file_security_event` 拒绝原因/主体/资源列（若缺）+ append-only 守卫；下载授权闭环所需字段 | db-lead |

- 每个 Migration 必须带 `.down.sql`，Up/Down/ReUp 幂等，Down 后 ACL 与 Up 前一致（`aclexplode` 快照 diff=0），并在隔离 PG16 scratch 库验证后 DROP。
- 权威 Ledger 登记：只读分析并提交 D-002 决策包，**不修改权威账本**。

## 5. 已知上一轮审计问题 → 本阶段处置映射

| 问题（任务书） | 处置 |
| --- | --- |
| SLA/Media Worker 使用共享 `DATABASE_POOL`；双 GUC 可被 `gcos_app` 伪造 | D-001 决策包（A/B/C 方案 + 证据）；本阶段完成模块化准备（`PLATFORM_DATABASE_POOL` token + Worker DI + GUC 生命周期/连接池污染/跨租户测试），**不升权 gcos_app**，正式架构待决策 |
| Outbox complete/fail 无 generation 校验；replay 无 DB 授权边界；失败审计写成 success | 0061 + Worker v3 + 真实审计语义 |
| Media 发布在数据库事务内调用外部 Adapter | 0063 + Worker 改造（意图持久化 → 事务外发布 → CAS 收尾 → UNKNOWN_RESULT/对账） |
| 退款决策权限被当作 Outbox/SLA 通用权限 | 0062 + Controller/前端/回归测试切换到独立权限位 |
| 下载授权不完整、拒绝无审计 | 0064 + 下载授权闭环 + `file_security_event` 拒绝原因审计 |
| Media `file_id` 无外键 | 0063 触发器守卫 + 缺失视图 + 技术证据（结构性限制说明） |
| 公开追踪 `/t/:slug`、平台 Media 监控 API、Lead 保留/清理、限流缺失 | media-backend 实现（含 D-005/D-006 决策包） |
| 依赖 Critical 3 / High 18 | security-lead 审计 + 实际修复 + SBOM |
| HTTP E2E / 浏览器 E2E / 交易 A–M 未执行 | qa-lead 独立执行（隔离环境 + 内部 Mock） |

## 6. 纪律声明

- 未改 `main`、未强推、未建 PR、未合并、未重写历史。
- 未执行生产 DB/生产 Migration/部署；未接触真实资金、真实 Provider、真实社交 OAuth、真实身份资料。
- 未执行任何备份写入；`I:\GCOS\CURRENT` 保持只读，直到本阶段出现真实文件变化并按唯一滚动增量规则同步。
