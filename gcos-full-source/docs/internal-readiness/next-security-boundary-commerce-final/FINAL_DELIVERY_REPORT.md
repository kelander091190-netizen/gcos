# FINAL_DELIVERY_REPORT — GCOS-NEXT-SECURITY-BOUNDARY-AND-COMMERCE-FINAL-CLOSURE-001

- 日期：2026-12-17（+08）
- 基线：`delivery/full-source-20261214` 起点 `867b755c4a76f3457416b7932d009c49e75fa76f`；`main` `aeeb3afde795c2aa420bf9b8df99c031f2bffa6c`（未修改）
- 总判定：**PASS_WITH_GAPS**（多项 P0/P1 未闭合，逐项如实标注；**不得**视为商业发布就绪）

## 1. 本轮实际完成了什么

### D-001 平台数据库信任边界（P0）—— 核心路径已实现并实测
1. **Migration 0066**（`infrastructure/db/0066_phase_platform_security_boundary.sql` + `.down.sql`，db-lead 最终版 22,097 B / 12,861 B）：
   - 新登录角色 `gcos_platform_app`（NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE，密码不入 SQL）；与 `gcos_app` 互不成员，`SET ROLE` 被拒；
   - **37 条** RLS 策略（35 `app.platform_ops_scope` + 2 `app.platform_context`）平台分支改写为 `current_user = 'gcos_platform_app'::name`，残留 0；
   - `gcos_identity_platform_review_visible()` 同步改为按角色判据；
   - `gcos_ops_outbox_replay_v3` 判据改为 **`session_user`**（SECURITY DEFINER 内 `current_user` 恒为 owner，必须用 `session_user` 才代表调用者）；
   - **11 个** 平台敏感函数 EXECUTE 从 `gcos_app`/PUBLIC 回收并改授 `gcos_platform_app`（outbox v3 family + `claim`/`claim_v2`/`mark`、`gcos_file_scan_claim`、`gcos_platform_report_aggregates`）；保留认证/会话函数与策略引用函数；
   - `ops_audit_entry`：ENABLE+FORCE RLS，`actor_scope='PLATFORM'` 仅 `gcos_platform_app` 可写/可读，gcos_app 可写 BUYER/MERCHANT/SYSTEM 但不可改删（append-only）；
   - 表权限：48 张平台表授予 `gcos_platform_app` S/I/U（永不 DELETE）；`gcos_app` DELETE 表 31→19（12 张明显不该删的已收回）；`ops_outbox_delivery_attempt` 写权限从 `gcos_app` 收回；
   - Down 完整逆序（含 ACL/策略快照还原；跨库有授权时角色保留并给出 `NEXT_0066_DOWN_ROLE_RETAINED` 提示）。
2. **验证（隔离 PG16）**：`scripts/next_0066_db_verify.sh` 真实运行 **PASS=108 / FAIL=0**（`evidence/db/next_0066_db_verify.log`）。关键断言：gcos_app 直读平台表 0 行；伪造 scope/actor/context GUC 后仍 0 行；`SET ROLE` denied；平台敏感函数 EXECUTE=false；`gcos_platform_app` 授权内成功、超界拒绝；伪造 PLATFORM 审计被 RLS 拒；Down/ReUp 后策略/ACL 一致。
3. **应用层**：`platform-database.module.ts` **fail-closed**（`PLATFORM_DATABASE_URL` 缺失 → `PLATFORM_DATABASE_URL_REQUIRED`，无共享池回退；要求连接用户名必须是 `gcos_platform_app`，拒绝 postgres/superuser/bypassrls）；平台作用域持久化/任务/feature-flag/outbox-writer/webhook 审计平台路径/媒体平台与公开 slug 查找已切 `PLATFORM_DATABASE_POOL`；`distribution.worker.ts` **尚未切**（见缺口）。
4. **HTTP 实测（真实进程）**：见 `HTTP_E2E_REPORT.md` —— 13 条断言通过：health 200；无会话平台路由 401 `PLATFORM_UNAUTHENTICATED`；`/t/:slug` 404/200/410/429 全链路；缺 `PLATFORM_DATABASE_URL` 启动即失败；平台登录 200 → `/platform/auth/me` 200 → `/platform/media/overview` 200、`/platform/ops/outbox` 200（在 0066 库 + 平台池下）。

### 其他
- 修复真实缺陷：`platform-media.controller.ts:118` 列名 `last_health_check_at` → `last_health_at AS last_health_check_at`（原 SQL 在真实 PG 会 42703）；`media-public.controller.ts` 注释错误码统一。
- 测试（真实退出码）：`apps/api` tsc 0、全量 vitest **201 passed files / 1813 passed / 215 skipped，EXIT=0**（backend-lead 报）；`apps/web` tsc 0、vitest **20 files / 306 passed**、`next build` EXIT=0（frontend-lead 报）；api `nest build` EXIT=0、`build:packages`/`worker build` EXIT=0。
- 依赖：以本轮 lockfile `21fe3d13…` 复验 `pnpm audit` 仍 **critical 0 / high 0 / moderate 4 / low 0**；SBOM 667 组件；许可证无 GPL/AGPL/SSPL（14 个 `@img/sharp*` LGPL-3.0 仅 Next 可选依赖）。
- 文档（本目录）：`D001_ARCHITECTURE_DECISION.md`、`D001_IMPLEMENTATION_REPORT.md`（骨架，部分待回填）、`DB_ROLE_AND_RLS_AUDIT.md`（0065 基线 + 0066 后数据见 `MIGRATION_0066_REPORT.md`）、`RBAC_API_CONTRACT_REPORT.md`、`DEPENDENCY_SECURITY_REPORT.md`、`FRONTEND_READINESS_REPORT.md`、`MEDIA_FRONTEND_READINESS.md`、`MIGRATION_0066_REPORT.md`、`HTTP_E2E_REPORT.md`、本文件、`SHA256SUMS.txt`、`evidence/**`。

## 2. 未完成 / 未执行（必须保留，不计 PASS）

| 项 | 状态 | 说明 |
|---|---|---|
| D-001 状态 9（商户 API 调平台操作 403） | **部分**：仅 401（无会话）+ DB 角色拒绝证据 | 未创建商户会话做 403 实测 |
| D-001 状态 8/12 的平台写操作（replay 等）HTTP | **部分**：平台读/登录/outbox 列表已 200 | 未造 DEAD_LETTER 夹具走 replay HTTP；审计行 actor_id/request_id 仅在 DB 脚本验证 |
| `media/distribution.worker.ts` 平台池 | **未切**（仍 `DATABASE_POOL`） | 0066 生效后其平台分支/attempt 写会失败；需下一轮改注入 `PLATFORM_DATABASE_POOL` |
| 平台控制台 token 认证函数与部分平台数据函数 | 仍 `gcos_app` 可执行（函数体自校验 token） | db-lead 建议后续 0067 全量切平台池（本轮未做） |
| Outbox v3 真 PG16 并发 8 场景 | **NOT_RUN** | 脚本未产出 |
| Media 故障注入真 PG16 3 场景 | **NOT_RUN** | 未执行（Fake pool 单测覆盖） |
| 文件下载 9 类拒绝 HTTP/DB | **NOT_RUN** | 未造夹具/上传链路 |
| 浏览器 E2E | **NOT_RUN** | Web 未启动 |
| Commerce A–M | **NOT_RUN** | 依赖商户/买家会话与商品订单夹具 |
| 0056–0066 独立验证（qa） | 仅 0066 由 db-lead 脚本 108/0；qa 独立复验未做 | 0056 Down ACL 恢复已在 0066 脚本中包含检查；0057 矩阵一致性未独立重验 |
| Migration Ledger 差异 | 未变（未修改权威 Ledger） | 0066 未注册账本；是否登记需 ChatGPT 决策（见 D-002） |

## 3. 仍需 ChatGPT 决策（不阻塞已完成的工程）
- D-002 Ledger 权威登记方式（0066 是否入账、以何结构）；
- D-003 SLA 7 条规则业务时限（仍 disabled）；
- D-005 Lead 保留期（仍默认禁用，建议 365 天 + MARK_EXPIRED）；
- D-004 真实扫描引擎生产选型（MinIO/ClamAV 仍 BLOCKED_EXTERNAL）；
- D-006 真实渠道发布协议（仅 Mock Adapter）。

## 4. 完成度
| 维度 | 状态 |
|---|---|
| 内部工程完成度 | PARTIAL：D-001 DB/池闭环与关键缺陷修复已落地；Outbox 并发/Media 故障/文件安全 HTTP 证据缺失 |
| 核心业务闭环完成度 | NOT_RUN（Commerce A–M 未执行） |
| 安全完成度 | PARTIAL-：D-001 数据库边界通过（108/0 断言）+ 缺商户会话 HTTP 与平台写路径验证；gcos_app 审计伪造已堵；distribution.worker 切池未完成 |
| 前后端真实可用性 | PARTIAL：API 真实启动、13 条 HTTP 通过；Web 仅构建通过，未起服务/未浏览器验证 |
| 外部依赖完成度 | BLOCKED_EXTERNAL（MinIO/ClamAV/真实 Provider/生产库未授权） |
| 商业发布准备状态 | **NOT READY** |
