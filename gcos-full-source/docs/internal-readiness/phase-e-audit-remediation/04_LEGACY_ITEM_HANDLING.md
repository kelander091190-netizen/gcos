# 04 已有审计遗留同步处理

- 任务：`GCOS-PHASE-E-AUDIT-REMEDIATION-AND-CLOSURE`
- 范围：任务书第四部分 ①–⑧
- 原则：能修的真实修改并留证据；不能修/外部服务缺失的如实记录为 SKIP/BLOCKED，**SKIP 不计 PASS，不虚报渗透/扫描**。

## 1. ① 买家 `support/tickets` 静态示例工单

| 项 | 内容 |
|---|---|
| 问题 | `apps/web/src/app/(buyer)/support/tickets/page.tsx` 用硬编码 `TICKETS` 数组渲染 `TK-5521 / TK-5490 / TK-5477` 等示例工单，页面无任何提示，浏览者会误认为真实工单记录 |
| 整改 | 整页重写：删除 `TICKETS` 常量与示例列表；改为 Card + Badge `NOT_IMPLEMENTED` + `EmptyHint`：「工单列表未接入真实数据源（NOT_IMPLEMENTED）· 当前不显示任何工单记录/示例工单」；保留「新建工单」入口 |
| 后端事实 | `POST /buyer/ops/tickets` 为真实接口（`apps/api/src/ops/buyer-ops.controller.ts:206`），工单创建页 `support/new/page.tsx` 已真实调用并改写文案为「已提交到服务端（POST /buyer/ops/tickets）；工单列表页尚未接入查询接口（NOT_IMPLEMENTED）」；查询端 `GET /buyer/ops/tickets` 后端已有（`:244`）但前端未接线——页内注释说明，未在本次范围新增接线 |
| 验证 | `ev_browser_verify.log` B12–B16：`/support/tickets` HTTP 200、含 `NOT_IMPLEMENTED`、含「未接入真实数据源」、无 `TK-\d{3,}` 假工单、无 `ORD-88\d{3,}`；截图 `ev_browser_tickets.png`（109,304 B） |
| 静态回归 | `ev_regression_static.log` d：tickets 页含 NOT_IMPLEMENTED 且无 `TK-\d+` |

## 2. ② 后台 `Studio Koto` 示例身份

| 项 | 内容 |
|---|---|
| 问题 | 旧版双后台 UI 的壳层、设置页、官网页、营销页与 mock 数据里把 `Studio Koto` / `studio-koto.gcos.shop` / `T-1042` / `*@studio.com` / `/s/koto` 当作真实商户/客户身份展示 |
| 整改（展示层去伪装，保留机器标识） | 见下表；最终非测试代码 `Studio Koto\|koto\.gcos\.shop\|T-1042\|TK-5521\|TK-5490\|TK-5477\|/s/koto` **0 命中**；非测试 `koto` 仅 `apps/web/src/lib/w3/demo.ts:17,19` 的机器 id `demo-site-studio-koto` 与 slug `studio-koto`（模板 demo 数据标识，非展示身份，保留并披露） |

| 文件 | 整改 |
|---|---|
| `components/layout/ConsoleShell.tsx` | 商户副标题 `merchant.sub` 改为「商户工作台」；头像区改为 `UserRound` 图标 + `useApiDetail(API_PATHS.auth.auth_me_get)` 返回的 `merchant_name`，下方标注「服务端认证」，加载失败回退「当前会话」——不再显示静态示例名 |
| `app/dashboard/settings/page.tsx` | 改 `"use client"`，接 `useApiDetail<MerchantProfile>(API_PATHS.merchant.merchant_profile_get)`；「当前商户」卡片显示真实 `display_name / contact_email / tenant_id`，三态为「正在加载商户资料… / 未加载商户资料 / —」；子域状态改为「以子页为准」；保留 INTERNAL_SIM / SECURITY 必选 / NOT_LIVE 与 cap 提示；合规待办改机制说明 |
| `app/dashboard/website/page.tsx` | 改 `"use client"`，接 `listSites()`（`lib/w3/api.ts:140`，`GET /website/`）四态；删除「Studio Koto 官方站 / studio-koto.gcos.shop · 已发布」静态项 |
| `lib/admin-pages.ts`、`lib/console-pages.ts`、`lib/merchant-pages.ts`、`lib/mock-data.ts` | 展示文案 `Studio Koto`→「示例商户」；`*.gcos.shop`→`example.invalid`；`T-1042`→「示例租户」；`*@studio.com`→`@example.invalid`；`TK-####`→「示例工单-N」 |
| `lib/w3/demo.ts` | 展示文案「示例品牌视觉模板包」「示例主理人」`hello@example.invalid`、phone `—`；机器 id/slug 保留（见上） |
| `app/(marketing)/page.tsx:72`、`components/marketing/AuthForm.tsx:92`、`components/w3/EditorApp.tsx:362,373` | `studio-koto.gcos.shop`→`your-brand.example`；placeholder→「你的品牌名」；对应示例文案中性化 |
| `app/(buyer)/layout.tsx:18,24`、`app/(buyer)/cart/recover/page.tsx:185`、`app/(buyer)/support/new/page.tsx:66`、`app/dashboard/orders/page.tsx:72`、`app/dashboard/page.tsx:67,72` | 链接 `/s/koto`→`/` 或 `/dashboard/website`；「Koto Studio」→「示例商户」 |

| 验证 | `ev_regression_static.log` 附加 (a)(b) 0 命中（仅测试禁词断言文件除外）；`ev_browser_verify.log` B17/B18 首页无 `studio-koto.gcos.shop / Studio Koto / /s/koto`；`ev_browser_home.png`（1,258,335 B） |
|---|---|
| 范围外残留（如实披露，未改） | `lib/console-pages.ts:25-28,104-107` 仍有 `DSP-2041 / ORD-88213 / $158.00` 等示例行（文件头注释写明「rows 为示例数据，界面已标注」，被 `/dashboard/tickets|disputes|files`、`/platform/(console)/tickets|ledger|reports|roles` 引用）；`lib/mock-data.ts` 的 `orders/products` 仍被部分 dashboard 页引用。属旧版后台整页示例台问题，超出本轮「示例身份冒充」整改范围，未改，建议列入后续「旧后台示例数据下线」专项 |

## 3. ③ `CartItems.tsx` 死代码清理

| 项 | 内容 |
|---|---|
| 结论 | `apps/web/src/components/buyer/CartItems.tsx` 被**0 个文件引用**（全仓 import 与 JSX 标签扫描均无命中），且含 2 处前端 `toFixed(2)` 金额换算（`:39` 小计、`:89` 行小计），属既违背「前端不换算金额」合同又不被加载的死代码 |
| 处理 | 删除该文件（记录于 `06_CHANGED_FILES.md`：1 deleted） |
| 回归 | `ev_regression_static.log` c：非测试代码 `/100\|toFixed(` 当前 5 处逐条均非金额换算；与快照对比删除 2 行（即 CartItems 两处）、新增 0 行；Web typecheck/lint/test/build 全 exit 0 |

## 4. ④ API SKIP 分类与门控恢复

### 4.1 分类（默认门控全关，最终 A5 口径）

默认全量：**195 files（176 passed / 19 skipped）；Tests 1483 = passed 1269 + failed 0 + skipped 214**。
214 条 skipped 分七类（QA `SKIP_CLASSIFICATION.md`，PREP 口径 213 + product reporter 漏枚举 1 条已复现为完整枚举）：

| 类 | 原因 / 门控 | 数量 | 本轮处置 |
|---|---|---:|---|
| C0 | 永久 NOT APPLICABLE（`cart.postgres.integration.test.ts` CART-T8/T9，frozen 0014 无对应 trigger） | 2 | 保持 `it.skip`，不计运行、不计 PASS |
| C1 | `RUN_DB_TESTS=1` + `TEST_DATABASE_URL`（白名单）+ `APP_DB_PASSWORD` | 97 | **全部实际执行** 97/97 PASS（并入 12 文件 107 passed 中） |
| C2 | `RUN_DB_TESTS && RUN_S3_TESTS && RUN_SCAN_TESTS` + REAL MinIO + ClamAV/clamd + BullMQ/Redis（`clamav-timeout` 2、`file.service` 15、`order.service` 32、`platform.service` 31） | 80 | **未执行，保持 SKIP**（本机无 MinIO/clamd，不擅自启用外部服务） |
| C3 | `GCOS_MFA_RUNTIME=1` | 7 | **实际执行** 7/7 PASS（仅测试自身的运行时门控，未改 `MFA_ENFORCEMENT_MODE`，MFA shadow 不变） |
| C4 | `GCOS_RT_INTEGRATION=1 GCOS_BUYER_SESSION_SCHEMA=1` | 8 | **实际执行** 8/8 PASS（其中 4 条 `DIAGNOSTIC_ONLY` 诊断件**不计产品验收覆盖**） |
| C5 | `FEE_SNAPSHOT_PERSISTENCE_MODE=postgres FEE_SNAPSHOT_PG_RUNTIME=1 …` | 12 | **实际执行** 12/12 PASS on `gcos_fee_snapshot_rls_verify_002`（`gcos_app`，FORCE RLS） |
| C6 | `UNIFIED_PG_RUNTIME=1`（`TARGET_DB='gcos_phase8_e2e_pg16_rt_001'` 硬编码） | 8 | **补建同名隔离库 + 57 UP 迁移 + seed 后实际执行** 8/8 PASS |

对账：`132（实际执行并通过：97+7+8+12+8）+ 82（C0 2 + C2 80）= 214` ✔；门控开启口径可实际通过 `1269 + 132 = 1401` 条（`1401 + 2 + 80 = 1483` ✔）。

### 4.2 结论

- 可跑的 132 条**全部实际执行并通过**（门控只是打开隔离环境开关，未改任何测试断言；`ev_api_gated_db.log`、`ev_pg16_rls.log`、`ev_api_unified_pg16.log`）。
- 不可跑的 80 条（C2）原因明确为**外部依赖缺失**（无 MinIO 服务/容器/镜像/二进制，无 clamd），属环境限制，非代码缺陷；SKIP 不计 PASS。
- **不含**任何用 Mock 替代真实 PG16 的做法：C1/C3/C4/C5/C6 全部连 `127.0.0.1:55435` 的隔离 PostgreSQL 16.6 容器，app 角色 `gcos_app`（`rolbypassrls=f`）。

## 5. ⑤ DB 门控测试：环境限制 vs 代码缺陷

| 现象 | 定性 | 证据 |
|---|---|---|
| 默认全量 214 skip | 设计门控（环境变量未开），非缺陷 | 各测试文件头门控常量；`ev_api_test_full.log` |
| C2 80 条无法执行 | **环境限制**：无 MinIO/clamd；测试文件注释「NO mocks」明确要求真实服务 | `DB_GATE_RUNNABILITY.md` / `PREP_REPORT.md` 侦察记录 |
| C6 PREP 阶段 `FAIL_ENV: database "gcos_phase8_e2e_pg16_rt_001" does not exist` | **环境准备缺口**（测试硬编码库名、隔离容器只建了两库），非代码缺陷 | 补建库 + 迁移 + seed 2 行 tenant（含满足 `tenant.owner_user_id` NOT NULL FK 的最小 `app_user` 2 行）后 8/8 PASS（`ev_api_unified_pg16.log`，`/e/tmp/remediation_db_refresh.log`） |
| C1 `platform-owner-bootstrap` 对 `gcos_dev` 哨兵 ECONNREFUSED 容错 | 测试设计内（仅只读哨兵），非缺陷 | 11/11 PASS |
| core dump / 容器残留 | 无 | `ev_cleanup.log` |
| 隔离库四库：`gcos_test`、`gcos_fee_snapshot_rls_verify_002`、`gcos_phase8_e2e_pg16_rt_001`、`gcos_chain_verify_003` | 各 **57/57 UP 迁移、FAIL=0**、137 public 表 | `/e/tmp/remediation_db_refresh.log`、`/e/tmp/remediation_db_refresh.done`（20:36:07） |

## 6. ⑥ MinIO / ClamAV

- 未启用真实 MinIO、未启用 ClamAV/clamd、未安装任何外部扫描服务；C2 80 条保持 SKIP。
- 本条不宣称「真实上传/扫描链路已验收」；阶段 E 原有 `UPLOAD/SCAN NOT_VERIFIED` 结论不变。
- C1 中 `file_object` 的 admin 注入（链路 A04）仅用于隔离 scratch 库的功能夹具，与上传/扫描无关，已在 `ev_chain_A.log` 标注 `TEST FIXTURE via admin`。

## 7. ⑦ 浏览器 E2E

| 项 | 内容 |
|---|---|
| 条件 | 本机有 Edge 159.0.4402.55 + 根依赖 `playwright-core`（免安装），隔离 API（生产构建 `node dist/main.js` :3103）+ Web（`next start` :3104）真实运行于 PG16 库 `gcos_chain_verify_003` |
| 新增脚本 | `scripts/remediation_browser_verify.mjs`（10,451 B，真实浏览器 DOM 断言 + 4 张全页 PNG） |
| 结果 | **18/18 PASS**（`ev_browser_verify.log` exit 0）：店铺页 `/s/phasee-store-mxopg16vdcd2` 显示真实商品名与 `KWD 1.234`、无示例/错位金额；详情页同值；`/support/tickets` 为 NOT_IMPLEMENTED 且无假工单；首页无 Studio Koto 残留 |
| 截图 | `ev_browser_store.png`、`ev_browser_product.png`、`ev_browser_tickets.png`、`ev_browser_home.png` |
| 失败重试如实保留 | attempt1 16 PASS / 2 FAIL（`ev_browser_verify_attempt1_failed.log`）：脚本未剥离页面否定式边界声明（「不展示任何示例商品」）而误判占位；与链路 C 同口径补 `stripNegativeNotices` 后 18/18——属测量脚本缺陷，非实现缺陷 |
| 未验证范围（阻塞/边界） | 仅 Edge/Chromium 桌面 1440×1000；未测移动端 viewport、Firefox/Safari；仅 SSR 可见文本，未验证浏览器端同源 `/api/*` rewrite 的客户端 XHR（见 `07_FINAL_STATUS.md` §2 缺口 G6）；未做登录态下的后台交互流程 E2E（仅在链路 A/B 用 API 层注册商户 + HTTP 验证） |

## 8. ⑧ 漏洞扫描 / 渗透测试

| 项 | 内容 |
|---|---|
| 已执行 | `timeout 60 pnpm audit --json`（根目录，705 依赖），日志 `ev_pnpm_audit.log`（340,588 B，exit 1 = 存在 advisories，非命令失败） |
| 结果 | `low 7 / moderate 30 / high 20 / critical 4`，advisories **60** 条，涉及 **20** 个模块。含 critical 的模块：`cross-spawn`、`tinypool`、`vitest`（多为开发/测试依赖链）；含 high：`body-parser`、`glob`、`js-yaml`、`lodash`、`multer`、`picomatch`、`postcss`、`tmp`、`vite` 等 |
| 是否修复 | **未修复、未升级**。原因：本轮改动范围限定在 P1 币种校验、FeeSnapshot 证据与遗留清理；依赖大版本升级会牵动 `vitest`/`vite`/`@nestjs/*` 测试与构建工具链，须单独授权与全量回归，不在本次授权内 |
| 渗透测试 / DAST / 运行时扫描 | **未执行**；不宣称已做或已通过 |
| 结论 | 依赖漏洞为**已知未关闭缺口**（`07_FINAL_STATUS.md` G3）；上线前须安排依赖升级与安全专项 |

## 9. 汇总

| 遗留项 | 处置 | 状态 |
|---|---|---|
| ① tickets 示例工单 | 去示例 + NOT_IMPLEMENTED 明示 | 已修复并验证 |
| ② Studio Koto 示例身份 | 展示层去伪装 + 接真实接口 | 已修复并验证；旧后台其余示例行仅披露（G5） |
| ③ CartItems 死代码 | 确认 0 引用后删除 | 已完成 |
| ④ 214 SKIP | 分类；132 条实际执行通过；82 条保持 SKIP 不计 PASS | 已完成 |
| ⑤ DB 门控 | 区分环境限制/准备缺口，四库就绪，可跑的已跑 | 已完成；C2 80 条受外部服务限制 |
| ⑥ MinIO/ClamAV | 未启用、不宣称验收 | 已按约束披露（G1） |
| ⑦ 浏览器 E2E | 18/18 PASS + 4 张截图 + 失败重试记录 | 已补关键路径；边界见 G6 |
| ⑧ 漏洞扫描/渗透 | `pnpm audit` 已执行，60 advisories 未修；未做渗透 | 已如实披露（G3） |
