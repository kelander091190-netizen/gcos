# GCOS Phase38 R1.3.1 — 商户配额授权与模块闭环最终报告

任务标识：`GCOS-PHASE38-R1.3.1-MERCHANT-QUOTA-AUTH-AND-MODULE-CLOSURE-001`

## 1. 基线与边界

- 交付基线：`0010c3360a209f67d15235a690c42ea3238e70f4`（delivery 分支 HEAD，R1.3 交付提交）。
- 目标分支：`delivery/internal-closure-full-source-20261219`。
- 仓库：`https://github.com/kelander091190-netizen/gcos.git`，源码前缀 `gcos-full-source/`。
- 未修改 `main`，未强推，未重写历史，未合并 PR，未部署生产，未执行生产迁移。
- 未修改冻结的 0072 与已交付的 0073；新增独立 0074 上/下迁移。
- 未关闭 safe-delete guard；未批量删除历史备份或历史 Web 构建目录。

## 2. 安全门

源码修改前完成独立安全备份并独立 verify PASS：

- bootstrap：34,650 文件 / 2,415,807,720 字节，key 44/44，restore sample 35/35，post-publish verify PASS。
- 独立 verify：manifestRows 34,650，badManifestRows 0，duplicateRows 0，actualFiles 34,650，actualBytes 2,415,807,720，key 44/44，restoreSample 35/35，single-backup audit PASS。

证据：`evidence/backup_bootstrap_r1_3_1.log`、`evidence/backup_verify_r1_3_1.log`。

## 3. 本轮实际修复

| 编号 | 修复 | 关键结果 |
|---|---|---|
| P0-01 | 新增 0074，将 0072 的 confirm/release 从 `SECURITY INVOKER` 改为租户绑定 `SECURITY DEFINER` | 商户确认/释放 15/15 PASS；`gcos_app` 仍无 `quota_reservation` 表级 UPDATE |
| P0-02 | 真实 NestJS Module 媒体 Worker 集成 | 12/12 PASS，使用真实 `MediaModule`/`UnifiedModule`/`PLATFORM_DATABASE_POOL` 容器装配 |
| P0-03 | 0073 + 0074 真实 PG16 Up/Down/Re-Up | 9 步全部 exit_code=0，最终状态 PASS（PG16.6） |
| P1 | 权限攻击、R1.1/R1.2/R1.3 保护回归、QuotaExpiryWorker 十项 | 13/13 + 84/84 + 10/10 PASS，无 SKIP |
| P1 | 全工程回归 | typecheck / lint / Prettier / API+Worker+Web build / migration ledger / baseline / 全仓测试 PASS |

关键修复细节：真实 NestJS 模块测试暴露 vitest/esbuild 下按类型注入 metadata 丢失，导致容器创建的 Worker 中 `ChannelAdapterRegistry.mock`、Bridge/Worker 的可选依赖为 undefined。已在 `channel-adapter.registry.ts`、`business-metering.bridge.ts`、`distribution.worker.ts` 增加显式 `@Inject(...)` token，未改变任何业务逻辑。

对账终态期望曾与数据库 CHECK 约束冲突（测试希望 DB 写 `RECONCILED`，但 `media_distribution_status_check` 不含该值）；已回滚该临时改动，生产 Worker 保持 `decision.status` 持久化，返回 `RECONCILED` 仅作为 Worker 结果。

## 4. 23 项最终状态

| 状态字段 | 结论 | 依据 |
|---|---|---|
| MERCHANT_QUOTA_CONFIRM | PASS | 商户配额 15/15，含成功确认、幂等、跨租户拒绝、缺 context 拒绝 |
| MERCHANT_QUOTA_RELEASE | PASS | 失败释放、幂等、已确认不得释放、缺 reservation fail-closed |
| DATABASE_LEAST_PRIVILEGE | PASS | 0074 断言 `gcos_app` 无 `quota_reservation` UPDATE，PUBLIC 无 EXECUTE |
| SECURITY_DEFINER | PASS | confirm/release owner = `gcos_quota_definer_owner`，`prosecdef=true`，固定 `search_path=pg_catalog, public` |
| TENANT_ISOLATION | PASS | 0074 强制 `app.tenant_id` GUC 等于 `p_tenant_id`，跨租户 CASE 拒绝 |
| CROSS_TENANT_ATTACK_RESISTANCE | PASS | 13/13 真实 PG16 角色攻击测试（含跨租户、GUC forging、SET ROLE） |
| MEDIA_NESTJS_MODULE | PASS | 真实 `MediaModule`/`UnifiedModule`/TestingModule 容器解析 Worker/Bridge/Repository 12/12 |
| MEDIA_WORKER_E2E | PASS | R1.3 保护回归 16/16，真实 PG16 |
| MEDIA_SUCCESS_METERING | PASS | 发布成功确认一次，重复 finalize 不重复计量 |
| MEDIA_FAILURE_RELEASE | PASS | 终态失败释放，可重试失败保留 reservation，无结果 UNKNOWN 保留 |
| UNKNOWN_RESULT_RECOVERY | PASS | 对账确认、重复对账、重启模块恢复过期 in-flight |
| FILE_METERING | PASS | R1.2 文件计量 8/8，保护性回归 84/84 |
| QUOTA_EXPIRY_WORKER | PASS | 十项回归 10/10 + R1.3 保护回归 5/5，真实 NestJS 生命周期 |
| MIGRATION_UP | PASS | 0073 Up、0074 Up exit_code=0，隔离 PG16 |
| MIGRATION_DOWN | PASS | 0073 Down、0074 Down exit_code=0；Down 有意恢复不安全 invoker 状态，仅用于隔离演练 |
| MIGRATION_REUP | PASS | 0073 Re-Up、0074 Re-Up exit_code=0，最终状态与首次 Up 一致 |
| PG16 | PASS | 独立容器 `gcos-r1-3-1-pg16`，PostgreSQL 16.6，原始 SQL 日志与退出码归档 |
| RLS | PASS | `gcos_app` NOSUPERUSER NOBYPASSRLS，`current_user` RLS 分支生效，跨租户隔离 |
| ENGINEERING | PASS | typecheck/lint/Prettier/build/ledger/baseline/full test PASS；9 个既有 Web unused-vars warning，0 error |
| BACKUP_INTEGRITY | PASS | 34,650 文件哈希一致，key 44/44，manifest SHA PASS |
| RESTORE_DRILL | PASS | restore sample 35/35 |
| COMMERCIAL_READINESS | PASS（内部闭环） | 商户侧配额确认/释放、媒体计量、过期清理闭环完成；真实支付与生产发布不在范围 |
| DEPLOYMENT_READINESS | NOT CLAIMED | 未部署、未执行生产迁移 |

## 5. 交付物

- 文档与证据：`docs/delivery/GCOS-PHASE38-CORE-INTERNAL-COMPLETION-AND-COMMERCE-CLOSURE-001/remediation-r1.3.1/`
- 源码变更清单：`12_SOURCE_CHANGE_MANIFEST.csv`
- Git 交付核对：`13_GIT_DELIVERY.md`

完成后停止执行，等待 ChatGPT 通过 GitHub 独立审计。
