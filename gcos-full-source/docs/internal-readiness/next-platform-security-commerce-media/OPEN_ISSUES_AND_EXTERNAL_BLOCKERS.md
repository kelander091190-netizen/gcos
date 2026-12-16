# OPEN_ISSUES_AND_EXTERNAL_BLOCKERS — 未闭合项、阻塞与外部边界

- 任务书：`GCOS-NEXT-PLATFORM-SECURITY-COMMERCE-AND-MEDIA-CLOSURE-001` §13 / §18
- 本文件只记录**未闭合**与**外部阻塞**；已闭合项见 `FINAL_ACCEPTANCE_MATRIX.md`。

## 1. P0 未闭合（必须优先处理）

| # | 问题 | 证据 | 现状 | 需要 |
|---|---|---|---|---|
| P0-1 | 平台 DB 信任边界可被 `gcos_app` 伪造 GUC 绕过 | `evidence/db/PLATFORM_TRUST_BOUNDARY_RAW.log`（`VERDICT=FORGEABLE_BY_gcos_app`、`SESSION_LEVEL_GUC_SURVIVES`）、`evidence/qa/ev_qa_deep_tests.log`（`VERDICT=D001_BYPASS_CONFIRMED`，仅 scope 即见 `ops_sla_rule` 7 行；replay_v3 带伪造 GUC 进入函数体） | 架构已分析、独立池模块已准备（`PLATFORM_DATABASE_POOL` 但默认回落共享池），**边界未闭合** | D-001 决策（推荐 C）→ 新迁移（建议 0066）改 RLS 判据为 `current_user`、独立角色授权、删 GUC 分支、禁回落 |
| P0-2 | 16 个 SECURITY DEFINER 函数 owner 为超级用户 `migadmin` | `PLATFORM_DB_TRUST_BOUNDARY_EVIDENCE.md` | 已登记，未改 owner | D-001 决策后随迁移处理；至少 outbox 全 family、`gcos_file_scan_claim`、`gcos_platform_report_aggregates` |
| P0-3 | 31 张表对 `gcos_app` 开放 DELETE；36 个关系既无 RLS 也无 FORCE；旧式平台 GUC 12 条策略 | 同上 | 已登记 | 属最小权限收敛，需评估是否纳入 0066 或后续迁移 |
| P0-4 | `POST /media/distributions/dispatch` 权限边界错位（商户 owner 可触发跨租户 `withPlatformContext` 领取，响应仅聚合计数） | `RBAC_PERMISSION_MATRIX.md` R-4；`apps/api/src/media/distribution-dispatch.scope.test.ts` | backend-lead 已按"改为租户作用域 / 限平台能力"修正并补测试（以最终回报为准） | 若最终回报仍为"已改"，则本项降级为已闭合；否则保留 |

## 2. 依赖漏洞（§9）

- 升级前（qa 实测 `evidence/qa/ev_pnpm_audit.json`）：**critical 3 / high 18 / moderate 31 / low 6**。
- 升级后（security-lead 与 qa 双方独立 `pnpm audit --json`，`evidence/security/pnpm_audit_post_upgrade.json`、`evidence/qa/ev_pnpm_audit_post_upgrade_independent.json`）：**critical 0 / high 1 / moderate 8 / low 1**。
- 残留唯一 high：`vite` advisory 1242658（launch-editor Windows `fs.existsSync()` 绕过，patched ≥6.4.4），路径 `apps__api>vitest>vite` 仍解析到 `5.4.21`。security-lead 已被告知用能命中该路径的 override 修掉并重跑全量验证。
- 未通过的判定：**只要 high 仍为 1，§9 的"Critical 3 / High 18 全部修复"就不能判 PASS**；终态以最终 audit JSON 为准。
- 手段限制：全程未删除依赖、未关闭/绕过扫描（仅升级版本 + `pnpm.overrides` + 更新 `pnpm-lock.yaml`）。

## 3. 未执行的测试（§12，NOT_RUN，不计 PASS）

| 项 | 状态 | 原因/前置 |
|---|---|---|
| HTTP E2E：五角色 Outbox/SLA 权限矩阵、平台 Media 只读 API、匿名 `/t/:slug`、文件下载 9 类拒绝 | **NOT_RUN** | qa-lead 本轮未重建 `dist`、未启动 API 与 Web（如实记为"未实际启动"，无启动报错原文）。已列出单测等价证据并标注"单测不等于 HTTP E2E" |
| 浏览器 E2E（`/platform/outbox` 拒绝态、`/platform/media`、`/t/[slug]` 200/404、商户 Media 页面截图） | **NOT_RUN** | 同上 |
| 交易闭环 A–M 真实验证 | **NOT_RUN** | 同上 |
| Outbox v3 8 场景（独立执行）、Media 9 Mock 场景（独立执行）、下载 9 类拒绝（独立执行） | **NOT_RUN**（qa 独立层） | 实现层已有单测覆盖：`outbox-worker.service.test.ts` 重写为 v3（33 用例）、`distribution.worker.test.ts` 41 用例、`file-authorization.test.ts` 18 用例；db 验证脚本覆盖 0061 函数族 |
| 0056–0060 逐对象 ACL 明细表 | **NOT_RUN** | qa 做了 RLS/策略/DEFINER 目录查询与 2 个 PUBLIC definer 列名；逐对象 ACL 明细未出 |

> 说明：上述未执行项**不改变**"已执行的 DB 层与单测层结论"，但在验收矩阵中必须计为未通过/未执行，不得计入 PASS。

## 4. 设计层已知缺口（记录，不阻塞本轮验收）

| # | 缺口 | 来源 |
|---|---|---|
| G-1 | `attribution_rule_version` 常量已定义但未落库（建议 0066 加列） | media-backend |
| G-2 | `media_traffic_event` 无专用幂等键列/唯一索引；Analytics 去重靠 `metadata->>'event_idempotency_key'` 查询（无 DB 级唯一约束，并发下存在重复计数风险） | media-backend |
| G-3 | 匿名 `/t/:slug` 的 slug 跨租户查找走平台双 GUC（FORCE RLS 下定位全局 slug 的路径）；限流/去重为进程内实现（多实例需网关/Redis；响应头 `X-RateLimit-Scope: in-process`） | media-backend |
| G-4 | Lead 自动过期作业未接线（`enabled=false` 默认禁用；无清理函数） | media-backend / qa |
| G-5 | 0064 未为 `reason_code` 加强制 CHECK（5 个新列由后端写入，但不强制非空） | db-lead |
| G-6 | 0063 Down 恢复 0060 的 `destination_path` 约束用 `NOT VALID` 安装（该 0060 原定义含坏正则 `{0,298}`，真实回滚目标不应重新启用它） | db-lead / qa 复现 |
| G-7 | 2 个历史触发器 definer 函数仍 `PUBLIC EXECUTE` 且 `search_path=public` 未固定 `pg_catalog`：`gcos_sync_public_store_index()`（0006 起）、`gcos_sync_public_website_index()`（0011 起），`RETURNS trigger` 不可直接 SQL 调用 → 低风险加固建议，不计 PASS | qa |
| G-8 | 敏感扫描结果 **hit_count=21**（`evidence/security/secret_scan_result.json`），为历史 docs/示例 URL 类命中，分诊见 `evidence/security/SECRET_SCAN_TRIAGE.md`；**不是 0 命中** | security-lead |
| G-9 | `media_distribution_attempt.status` 6 值（`PROCESSING/SUCCEEDED/FAILED/TIMEOUT/UNKNOWN/FENCED`）与 `ops_outbox_delivery_attempt.status` 5 值（`IN_PROGRESS/SUCCEEDED/FAILED/UNKNOWN/FENCED`）是两套枚举，不得混用 | db-lead |
| G-10 | `media_distribution.status` 沿用既有 8 值 + 新增 2 值（`PUBLISHING`、`UNKNOWN_RESULT`），未引入 `CLAIMED-PROCESSING`/`PUBLISHED` 命名 | db-lead |

## 5. 外部阻塞（环境/授权边界，本阶段不解除）

- **真实 MinIO / ClamAV**：未提供可用镜像，文件扫描与对象存储的真实集成测试保持 BLOCKED_EXTERNAL（`file.service.test.ts` 门控跳过）。Mock 与隔离 PG16 不等于真实环境验证。
- **真实 Provider / 真实资金 / 生产数据库 / 生产邮件**：本阶段未触碰，属既有任务书冻结边界（§13）。
- **Phase B 迁移执行**：`PHASE B: NOT AUTHORIZED`；本轮未向权威 Ledger 写入任何执行记录，也未在生产/共享库执行 0061–0065（仅隔离 scratch 库验证）。
- **商业发布**：仍为 NOT READY；本轮所有结论限于内部工程与内部验收范围。
- **E 盘 `node_modules` 文件锁**：`pnpm install` 曾因 `ERR_PNPM_EBUSY`（symlink 被占用）失败一次，重试成功；属环境问题，已记录。

## 6. 跨组未决事项（提交前需确认）

- `apps/web/src/app/platform/(console)/media/page.tsx`：frontend-lead 已按真实后端路由改接（13:43 落盘，旧占位文案 grep 命中 0），需以其最终复跑（tsc/vitest/next build）确认为准。
- `apps/web/tsconfig.json`：E 盘因并行 `next build` 自动追加 `.next-*` include 条目，**与分支基线不同**，提交时**必须排除**（恢复为分支版本）。
- `scripts/__pycache__/**`、`scripts/credgen/__pycache__/**`：E 盘未跟踪的 .pyc 产物，**不得提交**。
