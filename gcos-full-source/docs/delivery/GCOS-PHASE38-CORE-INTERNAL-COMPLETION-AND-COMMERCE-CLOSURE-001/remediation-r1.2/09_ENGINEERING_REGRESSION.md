# 09 — 工程回归与原始证据

本轮所有回归在本机隔离环境执行，原始 stdout/stderr 保存在 `evidence/`。`SKIP` 不计入 `PASS`。退出码按真实结果记录，未通过保护机制粉饰。

## 1. Typecheck（Root / API / Web / Worker）

| 项目 | 命令 | 结果 | 证据 |
|---|---|---|---|
| Root | `pnpm typecheck` | PASS (0) | `evidence/typecheck.log` |
| API | `pnpm --filter @gcos/api typecheck` | PASS (0) | `evidence/api_typecheck_final.log` |
| Web | `pnpm --filter @gcos/web typecheck` | PASS (0) | `evidence/web_typecheck.log` |
| Worker | `pnpm --filter @gcos/worker typecheck` | PASS (0) | `evidence/worker_typecheck.log` |

## 2. Build（API / Worker / Web / Root）

| 项目 | 结果 | 证据 | 说明 |
|---|---|---|---|
| API build | PASS (0) | `evidence/api_build.log` | `nest build` 成功无输出 |
| Worker build | PASS (0) | `evidence/worker_build.log` | — |
| Web build（隔离 dist） | PASS (0) | `evidence/web_build_final.log` | 使用全新 `.next-r12-final-20261219D`，92/92 静态页生成成功 |
| Web build（脚本默认 dist） | FAIL (1) | `evidence/web_build.log` | safe-delete 批量删除保护触发，非代码缺陷；见第 6 节 |
| Root build | FAIL (1) | `evidence/root_build.log` | web 子任务同样触发 safe-delete；非代码缺陷；见第 6 节 |

Web build 的 `tsconfig.json` 临时改动在构建后已从克隆基线逐字恢复，`diff -q` 校验一致。

## 3. Lint

| 项目 | 命令 | 结果 | 证据 |
|---|---|---|---|
| Root | `pnpm lint` | PASS (0) | `evidence/root_lint.log` |
| API | `pnpm --filter @gcos/api lint` | PASS (0) | `evidence/api_lint.log` |

## 4. 基线 / 迁移账本 / Prettier

| 项目 | 结果 | 证据 |
|---|---|---|
| `pnpm verify:baseline` | PASS (0) | `evidence/verify_baseline.log` |
| `pnpm verify:migration-ledger` | PASS (0) | `evidence/verify_migration_ledger.log` |
| R1.2 改动 TS 文件 Prettier | PASS (0)，"All matched files use Prettier code style!" | `evidence/prettier_check_r12_ts.log` |
| 全仓 Prettier | FAIL (1) | `evidence/format_check_all.log` — 历史 `.next-*` 构建产物与历史文件漂移，非 R1.2 改动引入；不伪装 PASS |

## 5. PG16 隔离迁移与集成测试

PG16 容器 `gcos-r1-pg16`，库 `gcos_r1_pg16_test`，TCP 127.0.0.1:55434。

| 项目 | 结果 | 证据 |
|---|---|---|
| PG16 setup（DROP/CREATE + 应用 74 迁移含 0013 patch） | PASS (0) | `evidence/pg16_setup.log` |
| 同幂等键并发（2 独立 Pool / 24 并发同键 / 23505 安全恢复） | PASS 6/6 | `evidence/quota_idempotency_pg16.log` |
| 媒体计量 Bridge 生命周期 | PASS 14/14 | `evidence/media_metering_pg16.log` |
| 真实 NestJS FileService 计量（预留/成功/确定失败释放/fail closed） | PASS 8/8 | `evidence/file_metering_nestjs.log` |
| R1.1 PG16 回归（5 文件） | PASS 45/45 | `evidence/r11_pg16_regression.log` |
| Phase38 R1 E2E 回归 | PASS 20/20 | `evidence/phase38_r1_e2e_regression.log` |
| RLS 跨租户读写 | PASS (`RLS_ALL_CHECKS_PASS cross_insert_rejected_exit=3`) | `evidence/rls_pg16.log` |
| Root `pnpm test` | PASS：258 文件通过 / 22 跳过；2197 测试通过 / 220 跳过 | `evidence/root_test.log` |

## 6. 环境限制（非代码缺陷，如实记录）

- **safe-delete 批量删除保护**：Web/Root build 在清理历史 `.next` 构建产物时触发 `SAFE_DELETE_BULK_CONFIRM_REQUIRED`（阈值 50）。这是运行环境的安全护栏，不是应用代码缺陷。本轮未关闭该保护、未强制删除。使用全新隔离 dist 目录后 Web build 以 PASS (0) 完成，证明应用源码可正常构建。
- **全仓 format 漂移**：`format_check_all` 扫描到历史 `.next-*` 构建产物与既有历史文件，退出码 1。R1.2 改动文件单独的 Prettier 校验为 PASS。

## 7. 关键排障：显式 DI token（fail-open 修复）

在真实 NestJS 装配下发现 `FileService` 的 `scanQueue` / `quota` / `metering` 与 `DbQuotaEnforcementService` 的 `subscriptions` / `dbQuota` 均为按类型注入无 `@Inject()` token。vitest 的 esbuild 转译器不生成 `design:paramtypes`，导致这些依赖为 `undefined`；计量桥静默失效是 fail-open。已为上述参数加显式 `@Inject()` token，生产 tsc 构建行为不变，esbuild 下也确定性解析。修复后 FileService 集成测试由 8/8 失败变为 8/8 通过。

## 8. 汇总

- 所有 20 项验收相关测试中，PG16 迁移、配额并发、同键幂等、媒体/文件业务计量、真实模块集成、RLS、R1 E2E、Root test 均 PASS。
- 工程类失败项为两个环境护栏（safe-delete、全仓历史 format 漂移），已在第 6 节如实记录，并有隔离 dist 的 Web build PASS 证据抵消其代码相关性。
