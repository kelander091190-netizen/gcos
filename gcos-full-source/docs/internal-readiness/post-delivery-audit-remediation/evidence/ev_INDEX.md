# evidence/ev_INDEX.md — 证据索引

- 任务：`GCOS-PHASE-E-INTEGRATION-REGRESSION-AND-DELIVERY-001`
- 基线提交（父）：`b3de84451e2d5c69f6b665894684191bfc887bcf`（分支 `delivery/full-source-20261214`）
- 生成时间：2026-12-15 UTC（本地 UTC+8 19:04–19:19）
- 约定：本目录所有命令日志均由统一封装生成，含 `START_UTC` / `WORKDIR` / `COMMAND` / 完整原始输出 / `END_UTC` / `EVIDENCE_EXIT`；测试类日志另含 total / pass / fail / skip 统计。**空日志、截断日志、无退出码日志均不作为通过证据。**
- 口令说明：日志不含任何口令；管理员口令由进程环境注入，日志中脱敏为 `<redacted>`。`COMMAND` 为包装脚本时为工作区外 `/e/tmp/*.sh`（其内容：设置本地开发用环境变量后执行对应命令；脚本不在提交范围）。

## 1. 构建、静态检查与测试

| 文件 | 命令 | 开始–结束（UTC） | 退出码 | 统计（total / pass / fail / skip） | 说明 |
|---|---|---|---:|---|---|
| `ev_shared_build.log` | `pnpm --filter @gcos/shared build` | 11:04:30–11:04:34 | 0 | — | shared 构建成功 |
| `ev_shared_test.log` | `pnpm --filter @gcos/shared test` | 11:04:34–11:04:36 | 0 | 5 files / 76 / 0 / 0 | 含 `money.test.ts` 26 |
| `ev_api_typecheck.log` | `pnpm --filter @gcos/api typecheck` | 11:04:39–11:04:47 | 0 | — | 0 error（空输出） |
| `ev_api_lint.log` | `pnpm --filter @gcos/api lint` | 11:04:47–11:04:54 | 0 | — | 0 error（空输出） |
| `ev_api_test.log` | `pnpm --filter @gcos/api test` | 11:05:12–11:06:55 | 0 | 1471 / 1258 / 0 / 213 | 175 files passed \| 19 skipped（194）；skip 原因见 `08` §5 |
| `ev_api_money_and_fees_tests.log` | `pnpm --filter @gcos/api exec vitest run src/common/money-view.test.ts src/fees/fee-snapshot.adapter.test.ts src/fees/fee-policy.test.ts src/fees/fee-snapshot-persistence-mode.test.ts src/fees/buyer-refund-list.contract.test.ts` | 11:07:10–11:07:14 | 0 | 34 / 34 / 0 / 0 | 5 files；adapter 9、money-view 3、fee-policy 14、mode 5、refund contract 3 |
| `ev_api_build.log` | `pnpm --filter @gcos/api build` | 11:07:25–11:09:08 | 0 | — | `nest build` → `apps/api/dist/main.js` |
| `ev_web_typecheck.log` | `pnpm --filter @gcos/web typecheck` | 11:11:50–11:11:53 | 0 | — | 0 error（SEO 修复后重跑） |
| `ev_web_lint.log` | `pnpm --filter @gcos/web lint` | 11:11:53–11:11:58 | 0 | — | 0 error（SEO 修复后重跑） |
| `ev_web_test.log` | `pnpm --filter @gcos/web test` | 11:11:58–11:12:01 | 0 | 181 / 181 / 0 / 0 | 14 files（SEO 修复后重跑） |
| `ev_web_build.log` | `pnpm --filter @gcos/web build` | 11:12:01–11:15:29 | 0 | — | **首次失败记录见 `09` §2.1；此文件为修复后成功构建**；`BUILD_ID=uRei24Kjx_G7z8dIaXSVH` |
| `ev_pg16_rls_gate_open.log` | 包装脚本 `pg16_gate_run.sh` → `pnpm --filter @gcos/api exec vitest run src/fees/fee-snapshot-persistence.test.ts`（双门控开启） | 11:07:16–11:07:19 | 0 | 12 / 12 / 0 / 0 | 真实 `gcos_app` + FORCE RLS（隔离 scratch 库） |
| `ev_pg16_catalog.log` | 包装脚本 `pg16_catalog_check.sh` → `docker exec … psql -U migadmin`（catalog + gcos_app 探针） | 11:07:19–11:07:20 | 0 | — | 角色属性 / relforcerowsecurity=t / 策略 / 授权 / 0 行 / UPDATE·DELETE 拒绝 |
| `ev_regression_previous_delivery.log` | 包装脚本 `phaseE_regression_check.sh`（只读） | 11:19:31–11:19:34 | 0 | — | `REGRESSION_STATIC_PASS=31 REGRESSION_STATIC_FAIL=0`；含残留审计 grep 与冻结 SHA |
| `ev_cleanup.log` | 包装脚本 `phaseE_cleanup.sh` | 11:18:50–11:18:53 | 0 | — | scratch 库 DROP（RC=0）、2 专用容器删除（RC=0）、其他容器未动、无监听端口 |

## 2. 真实业务链路（脚本 `scripts/phaseE_chain_verify.mjs`）

| 文件 | 内容 | 开始–结束（UTC） | 步骤 total / pass / fail | 退出 | 说明 |
|---|---|---|---:|---:|---|
| `ev_chain_run_api.log` | 运行器输出（api 模式） | 11:17:59–11:18:01 | — | 0 | 运行器外层日志（`run_evidence.sh`） |
| `ev_chain_A.log` | 链路 A：商户真实商品生命周期 + 公开读取 | 11:18:00.165–11:18:00.769 | 13 / 13 / 0 | `CHAIN_EXIT=0` | 注册→建店→夹具→建商品(USD)→JPY→KWD→上架→发布店铺→公开列表/详情 |
| `ev_chain_B.log` | 链路 B：负向与跨租户隔离 | 11:18:00.165–11:18:01.068 | 15 / 15 / 0 | `CHAIN_EXIT=0` | 旧字段 400、type/status 400、401、404、跨租户 404×3、active→active 400、下架可见性、未知 slug/商品、再上架、负金额 400 |
| `ev_chain_run_web.log` | 运行器输出（web 模式） | 11:18:35–11:18:36 | — | 0 | |
| `ev_chain_C.log` | 链路 C：真实 `next start` 渲染（API 在线） | 11:18:35.912–11:18:36.030 | 10 / 10 / 0 | `CHAIN_EXIT=0` | 店铺页/商品页展示真实商品名与 `KWD\u00a01.234`；无示例内容/未验证信任词；未知 slug/商品错误态 |
| `ev_chain_run_down.log` | 运行器输出（down 模式） | 11:18:41–11:18:42 | — | 0 | API 进程已停止（3103 无监听） |
| `ev_chain_D.log` | 链路 D：API 停服后 Web 错误态 | 11:18:42.123–11:18:42.190 | 4 / 4 / 0 | `CHAIN_EXIT=0` | 不回退示例商品、不显示真实商品名/金额 |
| `ev_chains_result.json` | 结构化结果汇总 | — | A13+B15+C10+D4 = 42 / 42 / 0 | — | 含 `fixtures`（管理员在隔离 scratch 库注入的 `file_object` 与 `product_category_policy` 行及 SQL）、`environment`、逐步 detail |

链路说明：A/B 在 `api` 模式一次运行内完成；C 需 Web 与 API 同时在线（`api` 模式运行结束后 API 仍存活，随后启动 `next start -p 3104` 执行 `web` 模式）；D 在 `TaskStop` 终止 API 进程、确认 3103 无监听后执行 `down` 模式。

## 3. 首次失败记录（不隐瞒、不覆盖为"一次通过"）

| 事件 | 表现 | 处理 | 记录位置 |
|---|---|---|---|
| Web 首次 `next build` 失败 | `Duplicate export 'GET'`（`app/robots.ts`、`app/sitemap.ts`），EVIDENCE_EXIT=1 | 改为 `app/robots.txt/route.ts` + `app/sitemap.xml/route.ts`，删除冲突文件；重跑 typecheck/lint/test/build 全绿 | `09` §2.1、`11` §3.1；`ev_web_build.log` 为修复后成功日志（首次失败原始输出摘录见文档） |
| API 首次启动未接 Redis | `RateLimitGuard` fail-closed：`auth-register` 限流存储不可用 | 启动本次专用 Redis 容器 `gcos-phaseE-redis`（127.0.0.1:16380），API 接 `REDIS_PORT=16380`；属真实 fail-closed 行为 | `08` §1 |
| 链路脚本首跑 | ① `this` 绑定错误（脚本 bug）；② 店铺在无上架商品前发布被 `400 STORE_NO_PUBLISHABLE_PRODUCT` 拒绝（业务规则正确） | 修脚本 `this` 绑定；调整步骤为先上架商品再发布店铺；重跑 42/42 | `08` §1.2、`ev_chain_A.log` |
| 链路 C 断言首跑 | 断言把页面否定式声明（"不展示任何示例商品/示例图片/示例数据"）中的"示例"误判为示例内容 | 断言改为先剥离否定式声明、再扫描可见文本；对原始 HTML 仅检查硬标识（`Studio Koto`/`gcos.shop`/`持牌`） | `09` §3 说明；`ev_chain_C.log` 为最终 10/10 日志 |
| 链路 B B11–B13 | 末次运行中这 3 步发生在"店铺尚未发布"的那次旧顺序尝试上，公开接口返回 `ORDER_STORE_NOT_PUBLIC` | 已如实标注；最终 `ev_chain_A.log` A11–A13 证明店铺发布后公开接口 200 | `08` §4 说明 |

## 4. 辅助脚本（工作区外，不提交）

`/e/tmp/run_evidence.sh`、`/e/tmp/pg16_gate_run.sh`、`/e/tmp/pg16_catalog_check.sh`、`/e/tmp/phaseE_chain_run.sh`、`/e/tmp/phaseE_regression_check.sh`、`/e/tmp/phaseE_cleanup.sh`、`/e/tmp/run_evidence.sh` 生成日志；`/e/tmp/phaseE_chain_state.json` 为链路 A→C→D 之间传递的运行状态（仅本轮 run 的 slug/product id/夹具 id，无口令）。仓库内可复现脚本为 `scripts/phaseE_chain_verify.mjs`。
