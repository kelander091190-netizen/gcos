> **版本口径（GCOS-PHASE-EVIDENCE-CLOSURE-AND-FINAL-VERIFICATION-001）**：本阶段起始 HEAD = `86b9750189a289ece6a569eb26e77f22946ae837`；本阶段测试 HEAD 与最终 HEAD 见 `FINAL_IMPLEMENTATION_REPORT.md` / `VERSION_CORRESPONDENCE_REPORT.md` 的终态栏。下文出现的 `cc74e17b`/`b162f789`/`98a4e708`/`cb31952` 均为**历史基线或历史证据**，不代表本阶段最终 HEAD；历史记录保留不删。

# VERSION_CORRESPONDENCE_REPORT — 最终代码版本对应关系（任务书 §2.2）

- 作者：security-lead｜任务：`GCOS-NEXT-PLATFORM-COMPLETION-AND-COMMERCIAL-CLOSURE-001`（最终版重核）
- 性质：**只读**核验（Git 仓库仅在交付克隆做 `rev-parse/log/status/ls-remote` 等只读查询；无任何 Git 写操作、无源码/Migration/配置改动、未写 I 盘）
- 核验基线：**`b162f789c9c59a6c0962287c8935187f163ddcca`**（team-lead 给定；本地实测一致）
- 仓库：交付克隆 `C:\Users\Administrator\gcos_git_work\gcos_remediation_clone\gcos-full-source`，分支 `delivery/full-source-20261214`；E 工作区 `GCOS_WORKSPACE_20261127`（**无 `.git`**，SHA256/日志均在 E 盘实测）

## 1. Git HEAD 对应关系（测试前 / 测试后）

| 时点 | 命令（只读） | 实测输出 | 结论 |
| --- | --- | --- | --- |
| 本轮核验开始（测试开始前） | `git rev-parse HEAD`（cwd=交付克隆） | **`b162f789c9c59a6c0962287c8935187f163ddcca`** | 与任务书基线一致 |
| 分支 / 工作区 | `git branch --show-current`、`git status --porcelain` | `delivery/full-source-20261214`；工作区**干净**（本轮开始时 `git status --porcelain` 为空；此前由 team-lead 提交的安全审计脚本修正版已入 HEAD） | 未发现未提交业务改动 |
| 最终安全审计脚本重跑完成后 | `git rev-parse HEAD`（同一只读查询） | **`b162f789c9c59a6c0962287c8935187f163ddcca`** | **前后一致**；本轮所有证据均对应此最终 HEAD |
| `main` | 早前 `git ls-remote origin main` | `aeeb3afde795c2aa420bf9b8df99c031f2bffa6c` | 未改动（本轮未碰 main） |

**提交链（只读 `git log --oneline -6`，说明最终 HEAD 如何到达）**：

```
b162f789  commit pending security audit harness fix（直接登录探针版，本轮脚本来源）
8dbf792b  final backup evidence（rolling sync INCREMENTAL_SYNC_PASS 67419 files / 2686246351 bytes）
47e1d586  completion docs + post-0066 security evidence logs
98a4e708  127 files：distribution retry / platform pool / reporting 回归 / media retry(PG16 3/3, HTTP 5/5) / Outbox(28/0 + HTTP) / admin top-3 / money / order fail-closed / 136 矩阵等
c03f803a  reporting dashboard 回归修复 + media retry 测试 + outbox 并发脚本
409d1570  distribution retry bug 修复 + MediaDistributionWorker 切 PLATFORM_DATABASE_POOL
```

### 关于历史日志 `GIT_HEAD=cb31952…`

- 实际历史字符串：`GIT_HEAD: cb31952c24cb1d11064865a30fb5cb539fafd9d5 (baseline; 工作区改动未提交; 无 .git)`，见 `docs/internal-readiness/core-commerce-transaction/evidence/ev_qa_independent_checks.log:3`、`ev_round2_ratelimit429_order-query.log:4`、`ev_browser_e2e_round2_final.log:4` 等；另 `docs/internal-readiness/core-commerce-transaction/FINAL_DELIVERY_REPORT.md:4,124` 把 `cb31952c…` 记为当时任务基线HEAD。
- 这是**上一阶段（core-commerce-transaction）的旧提交**，其后已有 `064c17b1`、上述提交链直至 **`b162f789`**；**`cb31952` 不对应本轮最终交付**。本轮所有重跑（PRD 136 复核、审计脚本、测试日志引用）均以 `b162f789` 为准；历史失败/旧 HEAD 记录**保留不删除**，只标注为历史。
- 更早阶段日志还出现 `GIT_HEAD: 44cbb566…`（`docs/internal-readiness/phase-e-audit-remediation/evidence/*`），同属历史基线，不参与本轮对应。

## 2. 关键源码文件 SHA256（E 工作区，终态实测）

| 文件 | 字节 | mtime（本地） | SHA256 | 本轮相关修复 |
| --- | --- | --- | --- | --- |
| `apps/api/src/media/distribution.worker.ts` | 48,646 | 2026-12-17 19:12:55 +08:00 | `b3245267168d051d1bf7cc87afc08ac631d91f21a15a77a68602f947d54201ee` | `failureFromError()` retry 分类修复 `retryable: !isDefinite`；Worker 改走 `PLATFORM_DATABASE_POOL` |
| `apps/api/src/reporting/reporting.service.ts` | 17,051 | 2026-12-17 19:00:38 +08:00 | `0e2f2acd51c492a7e5a417382c40ee3f2db96a9b9f077e41ed9d7931eb6a4af9` | dashboard 回归修复：保留共享池（14 个 token 自认证函数仍 gcos_app-only），仅 `gcos_platform_report_aggregates` 走平台池，待 0067 授权决策 |
| `apps/web/src/lib/media-format.ts` | 9,100 | 2026-12-17 19:16:44 +08:00 | `f322fd630ab8851d92baba03524816ce7b2d1407db4be037f0aa600f4666526a` | `formatMinorMoney()` 改为委托 `formatMoney → @gcos/shared presentMoney`（ISO-4217 指数表 USD=2/JPY=0/KWD=3），消除固定 `/100` 与写死 `zh-CN`（NEW_GAP-005 闭合） |

## 3. 构建产物与测试运行服务对应

### 3.1 Web 构建（BUILD_ID / dist 目录）

| dist 目录 | BUILD_ID | mtime（本地） | 用途 / 证据 |
| --- | --- | --- | --- |
| `apps/web/.next_commerce_e2e` | `qG31yPq3of7CbSlEeltXg` | 2026-12-17 19:20 | QA 商业 E2E runner 使用（`ev_commerce_am_final_runner.log:48` X04 断言 `distDir=.next_commerce_e2e`，rewrite 指向 3105、不含 3102） |
| `apps/web/.next-admin-fix-final` | `eduWf0vHsTqDvWJdX4KP8` | 2026-12-17 19:19 | 商户/平台后台 Top-3 修复构建（`GCOS_MERCHANT_PLATFORM_ADMIN_REPORT.md §8`，exit 0） |
| `apps/web/.next-admin-fix-b2` | `6-E95sElGdJSKSGlbh4z-` | 2026-12-17 19:16 | 同批次中间构建 |
| `apps/web/.next-sb-final-verify` | `755BVRiJrPwWeUbA963c9` | 2026-12-16 15:56 | 上一轮 SBOM/依赖终态验证构建 |

- 当前 `apps/web/.next/BUILD_ID` **不存在**（本轮构建均显式使用 `NEXT_DIST_DIR=...` 独立目录）；不能用 `.next` 判断最终构建。
- API 产物：`apps/api/dist/main.js`（2,884 B，mtime 2026-12-17 19:29 +08:00），由 `pnpm --filter @gcos/api build`（`nest build`）生成，本轮报告引用其 exit 0。

### 3.2 测试运行日志中的服务启动时间 / 端口 / 进程

| 服务 | 启动时间（日志原文） | 端口 | 进程 PID | 原始日志（文件:行） |
| --- | --- | --- | --- | --- |
| Media DRAFT HTTP 验证 API | `2026/12/17 19:30:43` | **3119** | **15028** | `evidence/db/media_http_server.log:508`：`[Nest] 15028 - 2026/12/17 19:30:43 LOG [Bootstrap] API listening on port 3119 under /api/v1` |
| 商业 E2E 最终 runner API | `2026/12/17 20:19:06` | **3105** | **32616** | `evidence/qa/api_3105_runner.log:508`（同格式）；`ev_commerce_am_final_runner.log:1`：`BROWSER=Edge(Chromium) 159.0.4402.55 headless=true WEB=http://127.0.0.1:3104 API=http://127.0.0.1:3105 DB=gcos_lead_0066b` |
| 商业 E2E 7890 中间运行（历史） | `2026/12/17 18:56:31` / `19:31:23` / `19:18:26` 等 | 3105 | 23500 / 500 / 9940 / 31932 / 9500 | `evidence/qa/api_3105*.log:508`；历史运行日志保留不删 |
| Outbox 并发 + HTTP 权限验证 API | 报告记录 `node apps/api/dist/main.js`（cwd=`apps/api`），`GET /api/v1/health/live` → 200 | **3110** | 报告未记 PID | `OUTBOX_CONCURRENCY_AND_HTTP_PERMISSIONS_REPORT.md` §2（环境：PG16 容器 127.0.0.1:55435 scratch `gcos_b_outbox_2892`，`PLATFORM_DATABASE_URL=gcos_platform_app`） |
| Web | 商业 E2E runner | **3104** | — | `ev_commerce_am_final_runner.log:1`（WEB=http://127.0.0.1:3104） |

> 证据口径：上述 PID/时间/端口均抄自**测试进程自己的日志**，不是本轮凭 HEAD 推断；旧 HEAD（`cb31952…`）时代日志仍在目录中，已标历史。

## 4. 最终 HEAD 上安全审计脚本重跑（任务书 §3）

- 命令：`bash scripts/next_security_audit_guard.sh`（该脚本的直接登录探针修正版即 HEAD `b162f789` 的提交内容）
- 输出：`evidence/db_role_rls_audit_final_head.log`（隔离 PG16 scratch `gcos_sec_audit_1346`，`MIGRATIONS_APPLIED=68 FAIL=0 LAST=0066_phase_platform_security_boundary.sql`，START_UTC `2026-12-17T12:20:53Z` / END `12:22:02Z`，结束 DROP）

| 指标 | BEFORE（0065） | 上一轮 AFTER | **本轮最终 HEAD** | 是否一致 |
| --- | --- | --- | --- | --- |
| 含 `platform_ops_scope` 的 policy | 35 | 0 | **0** | 一致 |
| 含 `platform_context` / `platform_actor_id` 的 policy | 2 / 35 | 0 / 0 | **0 / 0** | 一致 |
| 含 DB 角色判据的 policy | 0 | 39 | **39** | 一致 |
| policy 总数 | 126 | 130 | **130** | 一致 |
| RLS ENABLE+FORCE / 无 RLS | 122 / 36 | 123 / 35 | **123 / 35** | 一致 |
| SECURITY DEFINER 总数 / `gcos_app` 可执行 | 117 / 103 | 117 / 92 | **117 / 92** | 一致（103→92） |
| `gcos_app` DELETE 表 | 31 | 19 | **19** | 一致（31→19） |
| `gcos_platform_app` 角色 | ABSENT | 存在（NOBYPASSRLS LOGIN） | **存在，属性同上** | 一致 |
| P1 仅 scope 读 `ops_sla_rule` | 7（GUC 分支） | 7（read-all 策略） | **7（read-all 策略，非 GUC）** | 一致；例外口径见 NEW_GAP-003 |
| P3 `SET ROLE` | 角色不存在 | `permission denied` | **`permission denied`** | 一致 |
| P5 `gcos_app` 写 PLATFORM 审计 | 成功 1 行 | RLS 拒绝 | **RLS 拒绝** | 一致；MERCHANT 审计仍可写 1 行，读 PLATFORM 0 行 |

**结论**：最终 HEAD 上 DB 信任边界计数与上一轮 AFTER **逐项一致**，无回归；`GIT_HEAD=cb31952…` 的旧日志不参与本轮对应（§1）。仍 OPEN：`migadmin` owner 16、35 无 RLS、19 可 DELETE、`gcos_reconciliation_case_list_v2`、2 条 read-all 策略（历史记录保留）。

## 5. 对应性声明

- 本轮被测代码 = E 工作区终态源码，其关键文件 SHA256 见 §2；Git 交付克隆 HEAD 测试前后均为 `b162f789`（§1）。**未伪造 cb31952 与最终交付的对应关系**。
- Web 构建产物用 `NEXT_DIST_DIR`（`.next_commerce_e2e` / `.next-admin-fix-final`），BUILD_ID 与 QA runner 断言一致（§3.1）；API 用 `dist/main.js`。
- 测试服务端口 3119/3105/3110/3104 均有原始日志；每个端口属不同验证脚本，不互相冒充。
- 本文件只做**版本对应**，不把静态证据写成产品级 PASS；PRD 136 状态重核见 `PRD_136_REAL_COMPLETION_MATRIX.csv` 与 `GCOS_PRD_REAL_COMPLETION_REPORT.md`。
