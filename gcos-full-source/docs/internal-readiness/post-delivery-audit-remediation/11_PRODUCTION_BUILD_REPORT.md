# 11_PRODUCTION_BUILD_REPORT.md

- 任务：`GCOS-PHASE-E-INTEGRATION-REGRESSION-AND-DELIVERY-001`
- 对应审计项：审计项 5（P2）——"API/Web 的 typecheck/eslint/build 质量证据不完整（空文件、仅启动日志、丢失退出码）"
- 证据目录：`docs/internal-readiness/post-delivery-audit-remediation/evidence/`

---

## 1. 审计项 5 复核（上一轮证据为何不成立）

执行前抽查（`01_PRE_EXECUTION_BASELINE.md` §4 AUD-05）确认上一轮 `docs/internal-readiness/platform-inventory/` 下：

| 文件 | 大小 | 问题 |
|---|---:|---|
| `API_TSC.log` | 0 字节 | 无命令、无时间、无退出码；空文件不能区分"0 error"与"命令未执行" |
| `API_LINT.log` | 0 字节 | 同上 |
| `WEB_TSC.log` / `WEB_LINT.log` | 0 字节 | 同上 |
| `PRODUCTION_BUILD_FINAL.log` / `PRODUCTION_BUILD_PRELIM.log` | 39 字节 | 仅一行摘要，无原始构建输出、无退出码；且未覆盖 Web `next build`（见 §3.1） |

本轮对审计项 5 的整改：**每条命令独立一份日志**，由统一封装 `/e/tmp/run_evidence.sh` 生成，日志头尾强制包含：`LOG_NAME`、`START_UTC`、`WORKDIR`、`COMMAND`、`REMOTE_BRANCH_HEAD`（说明：本地工作区无 `.git`，Head 以 `01` 基线 + 远端 Git Data API 提交为准）、完整 stdout+stderr 原始输出、`END_UTC`、`EVIDENCE_EXIT=<退出码>`；测试类日志同时给出 total/pass/fail/skip 统计。所有日志均为非空且带退出码，空日志/截断日志不计为通过证据。

## 2. 本轮证据总表（全部真实执行，时间 2026-12-15 UTC）

| # | 项目 | 命令（完整） | UTC 时间 | 退出码 | 结果摘要 | 证据文件 |
|---:|---|---|---|---:|---|---|
| 1 | shared 构建 | `pnpm --filter @gcos/shared build` | 11:04:30–11:04:34 | 0 | tsc 构建 `packages/shared/dist` 成功 | `ev_shared_build.log` |
| 2 | shared 单测 | `pnpm --filter @gcos/shared test` | 11:04:34–11:04:36 | 0 | 5 files / **76 passed** / 0 failed / 0 skipped | `ev_shared_test.log` |
| 3 | API typecheck | `pnpm --filter @gcos/api typecheck`（`tsc --noEmit -p tsconfig.json`） | 11:04:39–11:04:47 | 0 | 0 error（输出为空） | `ev_api_typecheck.log` |
| 4 | API lint | `pnpm --filter @gcos/api lint`（`eslint "src/**/*.ts"`） | 11:04:47–11:04:54 | 0 | 0 error / 0 warning（输出为空） | `ev_api_lint.log` |
| 5 | API 全量测试 | `pnpm --filter @gcos/api test`（`vitest run`） | 11:05:12–11:06:55 | 0 | **175 files passed \| 19 skipped**；**1258 passed \| 213 skipped \| 0 failed** | `ev_api_test.log` |
| 6 | API 金额/费用定向 | `pnpm --filter @gcos/api exec vitest run src/common/money-view.test.ts src/fees/fee-snapshot.adapter.test.ts src/fees/fee-policy.test.ts src/fees/fee-snapshot-persistence-mode.test.ts src/fees/buyer-refund-list.contract.test.ts` | 11:07:10–11:07:14 | 0 | 5 files / **34 passed** / 0 failed / 0 skipped | `ev_api_money_and_fees_tests.log` |
| 7 | PG16 RLS 12 例（门控开启） | 包装脚本 → `pnpm --filter @gcos/api exec vitest run src/fees/fee-snapshot-persistence.test.ts`（见 `10` §5.1） | 11:07:16–11:07:19 | 0 | 1 file / **12 passed** / 0 failed / 0 skipped | `ev_pg16_rls_gate_open.log` |
| 8 | PG16 目录复核 | 包装脚本 → `docker exec … psql -U migadmin …`（catalog SQL、gcos_app 探针） | 11:07:19–11:07:20 | 0 | 角色/FORCE RLS/策略/授权/探针全部符合预期 | `ev_pg16_catalog.log` |
| 9 | API 生产构建 | `pnpm --filter @gcos/api build`（`nest build`） | 11:07:25–11:09:08 | 0 | 生成 `apps/api/dist/main.js`（mtime 19:08 本地，2,884 bytes） | `ev_api_build.log` |
| 10 | Web typecheck | `pnpm --filter @gcos/web typecheck` | 11:11:50–11:11:53 | 0 | 0 error（输出为空） | `ev_web_typecheck.log` |
| 11 | Web lint | `pnpm --filter @gcos/web lint`（`eslint "src/**/*.{ts,tsx}"`） | 11:11:53–11:11:58 | 0 | 0 error / 0 warning（输出为空） | `ev_web_lint.log` |
| 12 | Web 单测 | `pnpm --filter @gcos/web test`（`vitest run`） | 11:11:58–11:12:01 | 0 | 14 files / **181 passed** / 0 failed / 0 skipped | `ev_web_test.log` |
| 13 | Web 生产构建 | `pnpm --filter @gcos/web build`（`next build`） | 11:12:01–11:15:29 | 0 | Next.js 15.5.29 编译+类型检查+静态生成全部成功；`BUILD_ID=uRei24Kjx_G7z8dIaXSVH` | `ev_web_build.log` |
| 14 | 上一轮交付回归 | 包装脚本 `phaseE_regression_check.sh`（只读 grep/sha256/test -f） | 11:19:31–11:19:34 | 0 | `REGRESSION_STATIC_PASS=31 FAIL=0` | `ev_regression_previous_delivery.log` |
| 15 | 清理 | 包装脚本 `phaseE_cleanup.sh` | 11:18:50–11:18:53 | 0 | scratch 库 drop、2 专用容器删除、无监听端口 | `ev_cleanup.log` |

> 注：第 10–13 项为 **修复 robots/sitemap 构建缺陷（§3）之后** 的最终重跑结果，与仓库最终源码一致；修复前的失败日志内容摘录于 `09_WEB_REGRESSION_REPORT.md` §2.1。第 15 项时间早于第 14 项是执行顺序（先清理服务，再做静态回归），互不依赖。

## 3. 生产构建实测

### 3.1 Web 构建首跑失败——真实缺陷被发现

上一轮"生产构建"日志仅 39 字节，未包含 Web `next build` 的真实编译输出。本轮第一次执行 `pnpm --filter @gcos/web build` 得到 `EVIDENCE_EXIT=1`：

```
Failed to compile.
...next-metadata-route-loader.js?filePath=...app%5Crobots.ts&isDynamicRouteExtension=1!?__next_metadata_route__
Module parse failed: Duplicate export 'GET' (17:22)
...next-metadata-route-loader.js?filePath=...app%5Csitemap.ts&isDynamicRouteExtension=1!?__next_metadata_route__
Module parse failed: Duplicate export 'GET' (18:22)
> Build failed because of webpack errors
ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL  @gcos/web@0.1.0 build: `next build`  Exit status 1
```

根因与修复见 `09_WEB_REGRESSION_REPORT.md` §2：`app/robots.ts`、`app/sitemap.ts` 作为 metadata 约定文件被 Next 15 loader 自动注入 `export async function GET()`，与文件内手写 `GET` 重名。修复为 `app/robots.txt/route.ts`、`app/sitemap.xml/route.ts` 标准 Route Handler（`dynamic='force-static'`），删除两个冲突文件，并同步更新 `static-seo.test.ts` 的导入路径与 `static-seo.ts` 的生成注释文本。**未删除任何能力、未放宽任何断言**。

### 3.2 修复后构建结果

- `pnpm --filter @gcos/web build`：`EVIDENCE_EXIT=0`，构建输出含完整路由表（共 93 条路由条目，含 `/_not-found`；Middleware 34.4 kB；First Load JS shared 103 kB），其中：
  - `○ /robots.txt`（Static，141 B）
  - `○ /sitemap.xml`（Static，141 B）
  - `ƒ /s/[slug]`、`ƒ /s/[slug]/products/[id]`（Dynamic，服务端渲染）
- `apps/web/.next/BUILD_ID` = `uRei24Kjx_G7z8dIaXSVH`。
- `apps/web/.next/routes-manifest.json` 中 `/robots.txt`、`/sitemap.xml` 已注册（`ev_regression_previous_delivery.log` R5d）。
- 该构建产物随后被用于真实 `next start -p 3104` 链路 C/D 验证（`08`、`09`）。

### 3.3 API 构建结果

- `pnpm --filter @gcos/api build`（`nest build`）：`EVIDENCE_EXIT=0`，耗时约 103 秒；`apps/api/dist/main.js` 更新为 19:08（本地）产物。
- 该产物随后被用于真实 `node dist/main.js`（端口 3103）链路 A/B 验证：Nest 启动日志显示 37 个模块 `dependencies initialized`、57 个 Controller 路由解析、313 条 `Mapped {…, METHOD} route`、`[Bootstrap] API listening on port 3103 under /api/v1`（原始启动日志 `/e/tmp/phaseE_api.log`，临时文件未入库）。

## 4. 质量门（0 失败、SKIP 透明）

| 维度 | 结果 |
|---|---|
| 失败用例 | 0（shared / api / web / 定向 / PG16 / 链路 A–D 全部 0 FAIL） |
| 跳过的测试 | API 默认运行 213 skipped（19 个整文件 199 + 2 个部分文件 14），原因均为既有运行时/外部依赖门控（`RUN_DB_TESTS`/`UNIFIED_PG_RUNTIME`/`FEE_SNAPSHOT_PG_RUNTIME` 未开、MinIO/ClamAV/BullMQ/MFA 等）；**SKIP 不计 PASS**，本报告所有"passed"数字均不含 skipped |
| 与本轮直接相关的 PG 门控 | 单独开闸并实证：`fee-snapshot-persistence.test.ts` 12/12 PASS；`product.service.test.ts`、`public-website.service.test.ts` DB 门控用例未开闸，不冒称 PASS |
| typecheck / lint | shared build + api typecheck/lint + web typecheck/lint 全部退出 0、0 错误 |
| 生产构建 | API（nest build）与 Web（next build）均退出 0 |

## 5. 边界

1. 本地工作区无 `.git`，证据头部的 `REMOTE_BRANCH_HEAD` 以 `01_PRE_EXECUTION_BASELINE.md` 的远端 HEAD 为准；提交动作经 GitHub REST Git Data API 完成，新 Commit SHA 记录于 `14_FINAL_DELIVERY_REPORT.md`。
2. 构建产物目录（`packages/shared/dist`、`apps/api/dist`、`apps/web/.next`、`*.tsbuildinfo`）为本地生成物，不纳入源码提交（`.gitignore` 未改）。
3. 本轮未运行浏览器端到端或 Lighthouse 等；Web 验证限于生产构建成功 + 真实 `next start` 服务端渲染抓取（链路 C/D）。
4. 证据封装脚本位于 `/e/tmp`（工作区外），其日志格式固定；文档中的 15 项证据文件均在 `docs/internal-readiness/post-delivery-audit-remediation/evidence/` 内随提交交付。
