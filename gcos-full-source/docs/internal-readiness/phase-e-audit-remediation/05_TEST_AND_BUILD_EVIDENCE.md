# 05 测试、构建与回归证据

- 任务：`GCOS-PHASE-E-AUDIT-REMEDIATION-AND-CLOSURE`
- 全部原始日志在 `docs/internal-readiness/phase-e-audit-remediation/evidence/`（共 41 个文件 = 37 个 QA 证据文件 + 3 个备份日志 `ev_backup*.log` + `ev_INDEX.md`；SHA-256 清单见 `evidence/ev_INDEX.md`）
- 执行人：qa-lead（独立验证）+ backend-lead / frontend-lead / db-lead（自测）；team-lead 复核关键日志原文
- 环境：Windows 11 / Node（工作区 pnpm workspace）/ 隔离容器 `gcos-phaseE-remediation-pg16`（postgres:16.6，127.0.0.1:55435）、`gcos-phaseE-remediation-redis`（16381）/ Edge 159.0.4402.55 headless
- 口径：默认门控全关的 API 全量与门控开启的 DB 组分开记；**SKIP 不计 PASS**；所有日志头部 `GIT_HEAD` 标注基线 `44cbb566f8ed6ceab5faa504637c022e5deb584e` + 工作区改动未提交（工作区无 `.git`）

## 1. 结果总表（A1–A10 / B1–B6）

| 编号 | 项 | 证据文件 | EXIT | 结果（PASS/FAIL/SKIP/BLOCKED） |
|---|---|---|---:|---|
| A1 | shared build（`tsc -p tsconfig.json`） | `ev_shared_build.log` | 0 | **PASS** |
| A2 | shared test | `ev_shared_test.log` | 0 | **PASS**：5 files / **81 passed**（ulid 2、error-codes 11、quote-types 12、fee-calculator 25、**money 31**） |
| A3 | API typecheck（`tsc --noEmit`） | `ev_api_typecheck.log` | 0 | **PASS**（0 错误） |
| A4 | API lint（7 个改动文件 eslint） | `ev_api_lint.log` | 0 | **PASS** 7/7 clean；shared 无 ESLint 配置 → NOT_APPLICABLE；prettier 对 money.ts/money.test.ts 为**既有格式基线** warn（快照原件复测一致，非本轮引入） |
| A5 | API 全量（默认门控全关） | `ev_api_test_full.log` + `/e/tmp/remediation_qa/final_api_full.json` | 0 | **195 files（176 passed / 19 skipped）；1483 = 1269 passed + 0 failed + 214 skipped**；`success=true`；186.94s |
| A6a | Web typecheck | `ev_web_typecheck.log` | 0 | **PASS** |
| A6b | Web lint | `ev_web_lint.log` | 0 | **PASS** |
| A6c | Web test（vitest） | `ev_web_test.log` | 0 | **PASS**：14 files / **181 passed** / 0 failed / 0 skipped |
| A6d | Web production build（`next build`） | `ev_web_build.log`（成功）+ `ev_web_build_attempt1_failed.log`（保留失败） | 0 | **PASS**：BUILD_ID `YjtybxmTOFcJH_anbx-R7`。attempt1 因旧 `.next` 触发 sandbox 批量删除阈值卡死（exit 127），清空 `.next` 后重跑成功——工具链问题，非代码缺陷 |
| A7 | API production build（`nest build`） | `ev_api_build.log` | 0 | **PASS**：`apps/api/dist/main.js` 2,884 B（20:50:04），生产构建被实际用于链路 A–D 运行 |
| A8 | 静态回归脚本 | `ev_regression_static.log` | 0 | **PASS=31 / FAIL=0**（R1a–R7d）+ 附加 a–d |
| A9 | 依赖漏洞扫描 `pnpm audit --json` | `ev_pnpm_audit.log` | 1 | **已扫描，发现未修**：low 7 / moderate 30 / high 20 / critical 4，advisories 60，20 模块（缺口 G3）；**未做渗透/DAST** |
| A10 | 冻结/迁移/密钥复核 | `ev_freeze_recheck.log` | 0 | **PASS**：3 冻结文件 MATCH；migrations digest `e288d18a…54f16` MATCH；119 sql = 57 编号 UP + 5 控制 + 57 down；0 新增密钥 |
| B1 | DB 门控组（RUN_DB_TESTS 12 + MFA 1 + 买家 2 文件） | `ev_api_gated_db.log` | 0 | **122 passed + 2 skipped + 0 failed**（S1 107p+2s；S2 7p；S3 8p，其中 4 条 DIAGNOSTIC_ONLY 不计覆盖）；product **7/7** |
| B2 | FeeSnapshot PG16 RLS（gcos_app，FORCE RLS） | `ev_pg16_rls.log` + `ev_pg16_catalog.log` | 0 | **12/12 PASS**（保留原有 12 项，未用 Mock 替代）；catalog：`relrowsecurity=t`、`relforcerowsecurity=t`、策略 `fee_snapshot_scope_isolation`、gcos_app 仅 SELECT/INSERT、UPDATE/DELETE 42501、无 GUC 0 行、test 后 0 行、PG 16.6 |
| B3 | Unified PG16（补建硬编码目标库后） | `ev_api_unified_pg16.log` | 0 | **8/8 PASS** on `gcos_phase8_e2e_pg16_rt_001` |
| B4 | 真实链路 A/B/C/D（生产构建 API :3103 + Web :3104 + PG16 `gcos_chain_verify_003`） | `ev_chain_A.log`(13/13)、`ev_chain_B.log`(15/15)、`ev_chain_C.log`(10/10)、`ev_chain_D.log`(4/4)、`ev_chains_result.json`、`ev_chain_run_{api,web,down}.log`、`ev_runtime_api_3103.log`、`ev_runtime_web_3104.log` | 0 | **42/42 PASS**（A 注册→建店→USD 29900→`$299.00`→JPY 299→`¥299`→KWD 1234→`KWD 1.234`→发布→匿名公开读同值；B 跨租户/状态机/负向；C SSR 真实数据；D API 停服后真实错误态不回落示例） |
| B4b | HTTP 币种负向 18 项（真实 API） | `ev_http_currency_negative.log` | 0 | **18/18 PASS**：未认证 POST 401；已认证创建 ABC/XXX/usd/BTC/XTS/null/"" 全 400 `VALIDATION_ERROR`；PATCH ABC/XXX/usd/null 全 400；USD 1000→`$10.00`、JPY 500→`¥500`、KWD 250→`KWD 0.250`；负向请求后回读存储值不被污染 |
| B4c | FeeSnapshot HTTP 面探针 | `ev_http_fee_snapshot_surface.log` | 0 | **5/5 探针 404 `NOT_SUPPORTED`**；`*.controller.ts` 命中 0 文件 → 无 HTTP 面 |
| B5 | 浏览器 E2E（Edge headless） | `ev_browser_verify.log` + 4 PNG（`ev_browser_store/product/tickets/home.png`）+ `ev_browser_verify_attempt1_failed.log` | 0 | **18/18 PASS**（真实商品名与 `KWD 1.234`；tickets 为 NOT_IMPLEMENTED 无假工单；首页无残留） |
| B6 | 清理 | `ev_cleanup.log` | 0 | **PASS**：API pid 9848、Web pid 22736 已停，3103/3104 无监听；PG/Redis 容器保留 |

## 2. 门控恢复对账

| 口径 | files | total | passed | failed | skipped |
|---|---:|---:|---:|---:|---:|
| 默认全量（A5） | 195 | 1483 | **1269** | **0** | **214** |
| 门控开启实测（B1 15 + B2 1 + B3 1 = 17 文件，同一隔离 PG16） | 17 | 144 | **142**（门控恢复 132 + 非门控顺带 10） | **0** | 2（C0） |

- 门控恢复 132 = C1 97 + C3 MFA 7 + C4 买家 8 + C5 Fee 12 + C6 Unified 8。
- 剩余未执行 82 = C0 2（永久 NOT APPLICABLE）+ C2 80（缺 MinIO/clamd）。
- 对账：`132 + 82 = 214` ✔；`1269 + 132 = 1401` 条可实际通过；`1401 + 2 + 80 = 1483` ✔。
- 与 PREP 快照（194 files / 1471 / 1258 / 0 / 213）差异：本轮新增测试 + product skipped describe 枚举恢复（PREP 显示 6、完整为 7）。

## 3. 新增 / 修改的测试用例（交付④）

### 3.1 `packages/shared/src/money.test.ts`（26 → 31 用例）

| 新增用例 | 覆盖 |
|---|---|
| `describe isSupportedCurrency` → `accepts explicitly listed ISO-4217 codes` | USD、EUR、JPY、KWD 等现行表成员返回 true |
| `rejects non-ISO, malformed and non-string values` | `ABC`、`BTC`、`XTS`、小写 `usd`、空串、`null`、`undefined`、数字、4 位/2 位乱码 → false |
| `assertMoney and addMinor reject non-ISO currencies` | `assertMoney`/`addMinor` 对 `ABC`/`BTC` 抛错（与共享合同一致） |
| `presentMoney round-trip — extended active currencies` → `renders TWD / NZD / THB / INR / AED / SEK / BRL / ZAR with exponent 2` | 现行表扩展币种 2 位精度往返 |
| `keeps BTC as CURRENCY_UNSUPPORTED (never a fake display amount)` | 非 ISO 资产不伪造展示金额 |

### 3.2 `apps/api/src/product/product-currency.dto.test.ts`（新文件，209 行，11 用例，class-validator 真实执行）

| describe | 用例 | 覆盖 |
|---|---|---|
| `CreateProductDto.pricingCurrency — explicit ISO-4217 allowance` | `accepts supported ISO currencies` | USD/EUR/JPY/KWD 合法 |
| | `rejects non-ISO and malformed currency codes with the shared message` | ABC/BTC/XTS/小写/空串等 → 报错含 `pricingCurrency must be a supported ISO-4217 currency code` |
| | `rejects lowercase, empty, null, missing and numeric pricingCurrency` | 小写、空、null、缺失、数字 |
| `UpdateProductDto.pricingCurrency — explicit ISO-4217 allowance` | `accepts an update without pricingCurrency (amount-only edit)` | 仅改金额不带币种合法 |
| | `accepts supported ISO currencies` | USD/JPY/KWD 合法 |
| | `rejects non-ISO and malformed currency codes` | ABC/BTC/小写/空/**显式 null**（`@ValidateIf(v!==undefined)` 拒绝） |
| `ProductService.assertMoney — write-side guard matches the shared table` | `rejects ABC / BTC before any DB access (PRODUCT_INVALID_MONEY, 400)` | create 写入路径：取连接前即拒 |
| | `rejects update with ABC after the tenant-scoped read (PRODUCT_INVALID_MONEY, 400)` | update 写入路径：读旧行后拒绝，未执行 UPDATE，已 ROLLBACK + release |
| `Refund MoneyDto.currency — explicit ISO-4217 allowance` | 3 例（合法 / 非 ISO / 嵌套 `amount.currency:'ABC'`） | 其他可写币种入口（退款）无旁路 |

### 3.3 `apps/api/src/product/product.service.test.ts`（6 → 7 用例；修改增补）

| 用例 | 性质 | 覆盖 |
|---|---|---|
| `P1: rejects non-ISO currencies on create/update and keeps the stored money intact` | **新增**（:132-204，门控组，已在 B1 实跑 7/7 之一） | ABC/XXX 创建拒绝；USD 1999→`$19.99` exp2；update→ABC 拒绝且读回不变；JPY 500→`¥500` exp0；KWD 1234→`KWD\u00a01.234` exp3；update→JPY+500 成功 |
| 既有 6 条 | 未改语义 | 门控 `RUN_DB_TESTS=1` 下 7/7 PASS |

### 3.4 前端既有测试

未新增前端测试文件（`apps/web` 仍 14 files / 181 passed）；前端改动通过 typecheck/lint/build + `ev_regression_static.log` 静态回归 + `ev_browser_verify.log` 真实浏览器断言覆盖。

## 4. 静态回归脚本 `ev_regression_static.log`（31 PASS / 0 FAIL）

覆盖：R1 金额展示无 `/100` 与金额 `toFixed`、R2 共享合同单一事实源、R3 价格/精度规则、R4 商品 DTO 不使用裸正则、R5 前端不使用 mock 商品工单、R6 冻结文件未改、R7 冻结 3 文件哈希 + migrations digest。附加 a–d 见 `04_LEGACY_ITEM_HANDLING.md`（禁词 0 命中；`koto` 仅 demo 机器标识 2 处；`/100|toFixed(` 5 处均非金额换算且较快照删除 2 行新增 0；tickets 页合规）。

## 5. 构建产物说明

| 项 | 结果 | 备注 |
|---|---|---|
| `@gcos/shared` dist | 成功 | 供 API/Web 引用 |
| `apps/api/dist` | 成功 | `dist/main.js` 2,884 B；链路 A–D 以 `node dist/main.js` 实际运行 |
| `apps/web/.next` | 成功 | BUILD_ID `YjtybxmTOFcJH_anbx-R7`；**注**：build 未设 `API_UPSTREAM`，`routes-manifest.json` 的 `/api/:path*` rewrite 固化为 `http://127.0.0.1:3102`；运行时 `next start` 带 `API_UPSTREAM=http://127.0.0.1:3103`，SSR/RSC 正常，浏览器端同源 rewrite 未在本次验证覆盖（缺口 G6） |

## 6. 未执行项

- 渗透测试 / DAST / 运行时安全扫描（未执行，不宣称）。
- 依赖漏洞修复（`pnpm audit` 60 advisories 未修，缺口 G3）。
- C2 80 条多服务测试（缺 MinIO/clamd，SKIP 不计 PASS，缺口 G1）。
- 浏览器移动端 viewport、非 Chromium 内核、后台登录态交互 E2E（未验证范围，缺口 G6）。
