# 14_FINAL_DELIVERY_REPORT.md

- 任务：`GCOS-PHASE-E-INTEGRATION-REGRESSION-AND-DELIVERY-001`（承接 `GCOS-POST-DELIVERY-INDEPENDENT-AUDIT-REMEDIATION-001`）
- 仓库：`kelander091190-netizen/gcos`，分支 `delivery/full-source-20261214`
- 父提交（基线 HEAD）：`b3de84451e2d5c69f6b665894684191bfc887bcf`
- 工作区：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`（无 `.git`；本轮以 `git` 命令行浅克隆远端分支至工作区外临时目录，将工作区文件复制入 `gcos-full-source/` 后提交并 `git push`，路径前缀 `gcos-full-source/`）
- 证据索引：`evidence/ev_INDEX.md`

---

## 1. 最终状态

**PASS_WITH_GAPS**

判定说明：

- 审计项 1–6 全部完成整改并有可复核证据：P1 三项（FeeSnapshot 真实 `gcos_app` + RLS 12/12、前后端货币合同统一并清除全部 `/100`、买家店铺/商品/支付页清除假数据与未验证信任信息）、P1 商品链路合同（前后端 DTO 对齐且真实 HTTP 全链 42/42 通过）、P2 质量证据（每条命令完整日志 + 退出码 + 真实生产构建，过程中发现并修复 Web 生产构建失败缺陷）、上一轮交付无回归（全量测试 API 1258/1258、Web 181/181、静态回归 31/31、冻结边界全 MATCH）。
- 仍存在**如实保留的缺口**（见 §5）：无图形浏览器 E2E；真实文件上传+扫描入库运行态缺失（发布闸门夹具由管理员在隔离库注入并已披露）；买家 `support/tickets` 仍为自标"示例工单"的静态页；后台示例商户身份未清；部分 DB 门控用例未开闸；`COMMERCIAL_RELEASE=NOT_READY`。
- 因此不选 `PASS`（那会暗示无缺口），也不是 `BLOCKED_AUTH`/`BLOCKED_EXTERNAL`（本轮授权范围内事项均已完成），更非 `FAIL`（0 失败用例、0 未修复缺陷）。

`COMMERCIAL_RELEASE = NOT_READY`（未变；理由见 `13_PRD_TRACEABILITY_UPDATE.md` §4）。

## 2. 交付物清单（提交内容，路径相对 `gcos-full-source/`）

| 类别 | 数量 | 明细 |
|---|---:|---|
| 共享包源码/测试（修改） | 2 | `packages/shared/src/money.ts`、`money.test.ts` |
| API 源码/测试（新增 2、修改 12） | 14 | 新增：`apps/api/src/common/money-view.ts`、`apps/api/src/common/money-view.test.ts`；修改：`apps/api/src/fees/postgres-fee-snapshot.adapter.ts`、`fees/fee-snapshot.adapter.test.ts`、`fees/fee-snapshot-persistence.test.ts`、`order/order.dto.ts`、`order/order.service.ts`、`website/public-website.dto.ts`、`website/public-website.service.ts`、`website/public-website.service.test.ts`、`product/product.dto.ts`、`product/product.service.ts`、`product/product.service.test.ts`、`unified/unified-impl.controller.test.ts`（基线对齐补遗①，见下） |
| Web 源码/测试（新增 4、修改 22，另删除 2） | 28（含删除 2） | 新增：`__tests__/phaseE-currency-and-trust.test.ts`、`app/robots.txt/route.ts`、`app/sitemap.xml/route.ts`、`app/icon.svg`（基线对齐补遗②）；修改 22 个：`03_FRONTEND_IMPLEMENTATION_REPORT.md` §1 的 20 个存量文件 + `lib/seo/static-seo.ts`、`lib/seo/__tests__/static-seo.test.ts`；删除：`app/robots.ts`、`app/sitemap.ts` |
| 可复现链路脚本（新增） | 1 | `scripts/phaseE_chain_verify.mjs` |
| 交付文档（新增） | 14 | `docs/internal-readiness/post-delivery-audit-remediation/01_PRE_EXECUTION_BASELINE.md` … `14_FINAL_DELIVERY_REPORT.md` |
| 证据（新增） | 24 | `docs/internal-readiness/post-delivery-audit-remediation/evidence/ev_*`（23 个日志/JSON + `ev_INDEX.md`） |
| **合计** | **新增/修改 81、删除 2（变更条目共 83）** | 以最后一次提交后 GitHub 返回的文件统计为准（见 §6） |

**基线对齐补遗（2 项，仅披露差异来源，不计入 Phase E 审计项）**：在克隆远端父提交 `b3de8445` 后逐文件对比工作区（`diff -rq`，排除构建产物/缓存）发现父提交与工作区在 2 个源文件上不一致，二者均早于本轮 Phase E 改动（工作区文件时间戳与上一轮 `ev_api_test.log` 175 files 的运行对象一致）。本轮以**工作区**为准随交付一并对齐，不使用旧版覆盖：

- ① `apps/api/src/unified/unified-impl.controller.test.ts`：远端父提交内为 Phase C 整改**之前**的旧版（138 行，断言 `evaluateAutoAcceptance` 的旧决策语义）；工作区为 Phase C 整改后的版本（162 行，断言 TEN-007 fail-closed 语义）。若不同步，远端审计将看到旧断言与已整改源码并存。本轮提交工作区版本。
- ② `apps/web/src/app/icon.svg`（1,944 bytes）：远端父提交缺失，工作区存在（Next.js App Router 约定图标文件）。本轮提交补齐。

其余目录级差异（工作区含而远端父提交不含者）均为构建产物/本地工具配置/历史归档/缓存（如 `dist_pre_*`、`.next*`、`__pycache__`、`.github`、`.prettierrc*`、`apps/api/scripts`、`apps/api/vitest.config.ts`、`tsconfig.*.json`、`docs/` 下历史归档等），不属于源码交付范围，本轮不提交、未改动。

不提交（构建产物/生成物）：`packages/shared/dist`、`apps/api/dist`、`apps/web/.next`、`*.tsbuildinfo`、`apps/web/next-env.d.ts`（`next build` 生成的引用文件，远端基线本就不含）。不提交（工作区外）：`/e/tmp/*`。备份目录、`.workbuddy` 不在提交范围。

## 3. 审计项闭环对照

| 审计项 | 级别 | 整改 | 关键证据 | 状态 |
|---|---|---|---|---|
| 1 FeeSnapshot PG adapter 未走统一租户事务 | P1 | 3 个方法全部改走 `withTenant()`（`set_config('app.tenant_id',$1,true)`）；`requireTenantId` fail-closed；无 `pool.query` 直连；原 SQL 不变 | `02` §2；`ev_api_money_and_fees_tests.log`（adapter 9/9）；`ev_regression_previous_delivery.log` R4b/R4c | 已闭环 |
| 2 PG 测试未证 `gcos_app` 真实 RLS 隔离 | P1 | 重写为 12 例真实角色 + 真实 FORCE RLS 集成测试；隔离 PG16 scratch 库 57/57 UP；目录级复核角色/策略/授权；门控开 12/12 | `10` 全文；`ev_pg16_rls_gate_open.log`；`ev_pg16_catalog.log`；`ev_cleanup.log` | 已闭环 |
| 3 前端固定 `/100` 与币种精度错误 | P1 | `@gcos/shared` 唯一货币合同（164 条 ISO 表、BigInt 无浮点除法、fail-closed）；API 三处视图下发 `display_amount/currency_exponent/amount_status`；Web 全部金额点改共享合同/服务端权威字段；17+ 文件去 `/100` | `04` 全文；`ev_shared_test.log`（76/76）；`ev_chains_result.json`（USD `$299.00`→JPY `¥299`→KWD `KWD\u00a01.234`）；`ev_chain_C.log` | 已闭环（残留 `CartItems.tsx` 为不可达死代码，已披露） |
| 4 买家店铺未验证信任信息 + 假数据 | P1 | 店铺页/商品详情页/支付面板去虚构域名、持牌、时效、承诺、`ITEMS` mock 表、`Studio Koto`、硬编码 299.00；商品详情页整页改真实公开接口；中性边界说明 | `07` 全文；`ev_chain_C.log` C01–C10；`ev_chain_D.log`；`ev_regression_previous_delivery.log` R6 | 已闭环（买家可见；后台示例身份未在范围，已披露） |
| 5 质量证据不完整（空日志/无退出码） | P2 | 统一证据封装；15 类命令全部真实重跑并保存完整输出与退出码；真实生产构建（发现并修复 Web `next build` 失败） | `11` 全文；`ev_*.log` 23 份；`ev_web_build.log` EXIT=0 `BUILD_ID=uRei24Kjx_G7z8dIaXSVH` | 已闭环 |
| 6 回归 | — | 全量 API 1258/1258（跳过 213 透明列出）、Web 181/181、shared 76/76、定向 34/34、PG16 12/12、链路 42/42、静态回归 31/31、冻结边界全 MATCH | `08`、`09`、`10`、`11`、`12` | 已闭环 |

## 4. 关键数字一页汇总

| 指标 | 结果 |
|---|---|
| 自动化测试（默认门控） | shared 76 passed；API **1258 passed / 213 skipped / 0 failed**（194 files：175 pass / 19 skip）；Web **181 passed / 0 failed**（14 files） |
| 定向 + 门控开启 | 金额/费用定向 34/34；PG16 RLS 门控开启 **12/12** |
| 真实业务链路 A/B/C/D | 13/13、15/15、10/10、4/4 = **42/42** |
| typecheck / lint | API、Web 均 0 error |
| 生产构建 | API `nest build` EXIT 0；Web `next build` EXIT 0（修复 SEO 路由缺陷后），BUILD_ID `uRei24Kjx_G7z8dIaXSVH` |
| 冻结边界 | 3 冻结源码 + 119 Migration 摘要 + 5 关键配置：全部 MATCH |
| 新发现并修复的缺陷 | ① Web 生产构建 `Duplicate export 'GET'`（robots.ts/sitemap.ts）；② 链路脚本 2 处自身问题（不计产品缺陷）；产品代码缺陷 1 项已修 |
| PRD 136 项 | **52 / 8 / 56 / 1 / 10 / 9**（权威口径，`UNIFIED_136_BASELINE.md`；合计 136）。旧口径 52 / 12 / 52 / 1 / 10 / 9 为历史版本，差异仅第 2/3 位互补（8+56=12+52=64），根因是 SUB-001~004/FIN-005/OPS-006 六项经源码实证由 NOT_IMPLEMENTED 提升为 PARTIAL 导致分类边界变化，ID 总数不变；本表按权威口径统一，不提升完成度、不改 PRD 矩阵。 |
| 商业发布 | `NOT_READY` |

## 5. 未解决 / 边界（必须让审计方看到）

| # | 项 | 类型 | 说明 | 后续所需 |
|---:|---|---|---|---|
| 1 | 无图形浏览器 E2E | 测试缺口 | 本机未运行 Playwright/Chromium；Web 仅以生产构建 + `next start` 服务端渲染 HTML 抓取验证（链路 C/D） | 引入/授权浏览器驱动后补交互 E2E |
| 2 | 真实文件上传+扫描入库未启用 | 外部依赖 | 发布闸门要求 `file_object(status=available, scan_status=clean, purpose=digital_delivery)`；运行态 MinIO/ClamAV 未启用，链路 A/B 由管理员在隔离 scratch 库注入夹具（`08` §1.1 已披露） | 启用 MinIO/ClamAV 后走真实上传→扫描→上架 |
| 3 | 店铺发布的前置条件 | 业务规则 | `POST /store/:id/publish` 要求至少一个已上架且带 clean 文件的数字商品（`STORE_NO_PUBLISHABLE_PRODUCT`）；脚本已按真实顺序执行 | 无需修改；文档已说明 |
| 4 | `support/tickets` 静态示例 | 遗留 | 页面底部自标"示例工单 · UNVERIFIED"；未接真实工单列表接口，未删除 | 需确认真实工单列表能力后接入 |
| 5 | 后台/编辑器示例商户身份 | 遗留 | `Studio Koto`、`koto.gcos.shop`、`T-1042` 等仍在非买家可见区域；本轮未擅改 | 接入权威租户资料后替换 |
| 6 | `CartItems.tsx` 死代码 | 遗留 | 含旧 `toFixed(2)`/`$`/`/s/koto`，全仓 0 引用 | 后续删除清理 |
| 7 | DB 门控用例未开闸 | 测试口径 | `product.service.test.ts`、`public-website.service.test.ts` 等 DB 门控用例在本轮默认运行中 skip；新增货币字段断言未取得运行时 PASS | 需在隔离库开闸运行 |
| 8 | 写入侧 `assertMoney` 仍仅校验 `^[A-Z]{3}$` | 合同边界 | 展示/解析侧对非 ISO 代码 fail-closed；写入侧未收紧（未在本轮授权变更合同） | 如需收紧走合同变更 |
| 9 | `CreateProductDto.type` 无 `service`；`UpdateProductDto` 无 `type/status` | 服务端能力边界 | 前端已禁用 `service` 并提示；编辑不含类型/状态 | 属产品能力决策 |
| 10 | 0052–0055 账本/生产、默认 memory→postgres、MFA enforce、真实 Provider | 授权/冻结 | 本轮未改变任何授权状态 | 创始人专项授权 |
| 11 | 未做依赖漏洞扫描/渗透测试 | 范围 | 仅针对变更面安全语义复核 + 密钥扫描（0 命中） | 如需另立任务 |

## 6. Commit 记录

- 父提交（基线）：`b3de84451e2d5c69f6b665894684191bfc887bcf`
- 提交方式：本机 `git` 命令行（`git clone --branch delivery/full-source-20261214 --single-branch --depth 1` → 写入工作区文件/删除冲突文件 → `git commit` → `git push origin delivery/full-source-20261214`，HTTPS 凭据由本机 Git Credential Manager 提供，不在任何文件中记录），仅作用于 `delivery/full-source-20261214`，未建 PR、未合并 `main`、未强推。
- 提交序列：先删除 2 个冲突的 metadata 文件（各 1 个删除提交），随后 1 个交付主体提交包含全部新增/修改文件；最后以 1 个文档回填提交把上述提交 SHA 写入本节。
- 说明：此前曾尝试经 GitHub MCP 集成写入，被 GitHub 以 `403 Resource not accessible by integration` 拒绝（集成 token 无写权限，远端未产生任何部分写入）；改用本机 git HTTPS 凭据后完成全部提交。回填提交因 SHA 无法写入自身内容，其 SHA 通过推送后 `git log` 读取（交付消息中一并给出），其父提交即下表第 3 行主体提交；`git log --oneline b3de8445..delivery/full-source-20261214` 可完整复核 4 个提交。
- 推送结果（本机实际输出）：`To https://github.com/kelander091190-netizen/gcos.git` / `b3de844..c71b4b9  delivery/full-source-20261214 -> delivery/full-source-20261214`（fast-forward，非强推；`PUSH_RC=0`）。
- 远端独立校验（推送后另做全新 `--depth 1 --single-branch` 克隆并 `--deepen 5` 取回父链）：HEAD = `c71b4b9985fefb29edcc48c21c6387170c0360e9`；树内文件 3265（基线 3222 − 删除 2 + 新增 45）；81 个交付文件逐一比对 blob（远端树 `ls-tree` 对象哈希 = 工作区文件 sha1(`blob <len>\0`+内容)）= **81/81 MATCH，0 mismatch**；`apps/web/src/app/robots.ts`、`apps/web/src/app/sitemap.ts` 在远端树中不存在；父链实测 `c71b4b9 ← 21d7272 ← c96dc0c ← b3de8445 ← 1d5b58c ← 7592098`。
- 证据日志强制纳入说明：`.gitignore` 第 24 行 `*.log` 使 22 个 `ev_*.log` 处于忽略状态；为让审计方可直接读取原始日志，使用 `git add -f` 强制加入，`.gitignore` 本身未修改（冻结边界 MATCH 不变）。

| 序 | 目的 | Commit SHA | 文件数 |
|---|---|---|---:|
| 1 | 删除 `apps/web/src/app/robots.ts`（构建冲突） | `c96dc0c7b3e71afe84e1a6fec364e96486594ccb` | 1 |
| 2 | 删除 `apps/web/src/app/sitemap.ts`（构建冲突） | `21d7272b91009e6c88f04e40b821f1903fc6ee9c` | 1 |
| 3 | **交付主体提交**：共享货币合同、API 整改、Web 整改、SEO 修复、链路脚本、14 份交付文档 + 24 份证据（含 2 项基线对齐补遗） | `c71b4b9985fefb29edcc48c21c6387170c0360e9` | 81（新增 45、修改 36；`+5548 −469`） |
| 4 | 回填提交：在本报告 §6 记录上述 SHA 与远端 blob 校验结果（自身 SHA 由 `git log` 读取；父提交为第 3 行） | 见上说明 | 1 |

## 7. 给独立审计方（ChatGPT）的复核入口

1. 取分支 `delivery/full-source-20261214` 最新提交，确认父链包含 `b3de84451e2d5c69f6b665894684191bfc887bcf` 且未改 `main`。
2. 阅读本目录 `01`→`14`（建议顺序：`14` 概览 → `01` 基线 → `04`/`05`/`06` 合同与 P1 → `10`/`11` 真实库与构建 → `08`/`09` 链路与回归 → `12`/`13` 冻结与 PRD）。
3. 对照 `evidence/ev_INDEX.md` 抽查任意 `ev_*.log`：必须含 `START_UTC/COMMAND/EVIDENCE_EXIT`，测试日志含 pass/fail/skip 统计；`ev_chains_result.json` 的 `fixtures` 与 `ev_cleanup.log` 可交叉验证夹具披露与清理。
4. 可独立复跑：`scripts/phaseE_chain_verify.mjs`（需按 `08` §1 启动隔离 API/Web 与 PG16 scratch 库；脚本不含任何口令）；静态回归可直接重跑 `/e/tmp/phaseE_regression_check.sh` 中的等价命令（`ev_regression_previous_delivery.log` 保留了完整命令与输出）。
5. 重点质疑点已主动列于 §5（11 项），欢迎逐项核验是否与仓库事实一致。
---

# 阶段 E 审计遗留整改（GCOS-PHASE-E-AUDIT-REMEDIATION-AND-CLOSURE）

> 本章节为上一轮独立审计后追加的集中整改记录，不新增 Phase；上文 §1–§7 描述的是上一轮交付（HEAD `44cbb566f8ed6ceab5faa504637c022e5deb584e` 之前的状态），未被删除或改写。本任务详情文档在 `docs/internal-readiness/phase-e-audit-remediation/`（`01`–`07` + `evidence/`）。

## 8. 本轮整改基线、提交与状态

| 项 | 值 |
|---|---|
| 基线 | `delivery/full-source-20261214` 远端 HEAD `44cbb566f8ed6ceab5faa504637c022e5deb584e`（上一轮文档回填提交） |
| 本轮新提交 | 代码 `84dd459fc8c02ee16531fc6bb1973ab96bc84dbf` → 文档证据 `2260c8e87c0771605a1d0b66ac1550a7ffc81e2a` → 日志字节精确 `bc8060a9fa157b26450c0eda890081e6e3a0fb05` → 回填提交 `9fe8c8451edee29e0a6559cc011b18ada9ea26fd`（父 `bc8060a9`；随后仅文本勘误提交，最终 HEAD 以 `git ls-remote` 与交付消息为准；`git log --oneline 44cbb566..delivery/full-source-20261214`，详见 `07_FINAL_STATUS.md` §4.1） |
| 分支边界 | 仅追加至 `delivery/full-source-20261214`；`main` 仍为 `aeeb3afde795c2aa420bf9b8df99c031f2bffa6c`；未强推、未建 PR |
| 建议状态 | **PASS_WITH_GAPS**（待 ChatGPT 独立复核确定）；`ENGINEERING_GATE`（本轮改动面）PASS；**`COMMERCIAL_RELEASE=NOT_READY`** |
| PRD 矩阵 | **未因本次整改升级**；仍为 136 项六状态（DONE 52 / PARTIAL 8 / NOT_IMPLEMENTED 56 / VERIFIED 1 / BLOCKED_EXTERNAL 10 / BLOCKED_AUTH 9 口径以上一轮为准，本轮未重算） |

## 9. 实际源码修改（28 个路径 = 修改 24 + 删除 1 + 新增 3；另有 `phase-e-audit-remediation/` 7 份文档 + `evidence/` 41 个文件（37 QA 证据 + 3 备份日志 + `ev_INDEX.md`）与本节）

| 面 | 文件 | 改动 |
|---|---|---|
| 共享合同 | `packages/shared/src/money.ts`、`money.test.ts` | 新增 `isSupportedCurrency()`（`^[A-Z]{3}$` + `hasOwnProperty(ISO_4217_EXPONENTS)`）；`currencyExponent` 复用；`assertMoney` 追加受支持币种校验；测试 26→31。`ISO_4217_EXPONENTS` 164 条、`presentMoney`/进制换算/`amountMinor` 合同未动 |
| API 校验 | `apps/api/src/common/validators/is-supported-currency.validator.ts`（新） | class-validator `@IsSupportedCurrency()` 装饰器，唯一校验入口 |
| API DTO | `apps/api/src/product/product.dto.ts` | 创建 `pricingCurrency` 改 `@IsString() @IsSupportedCurrency()`；更新改 `@ValidateIf(v!==undefined)` + `@IsString() @IsSupportedCurrency()`（显式 `null` 亦拒），删除裸正则 `CURRENCY_RE` |
| API 服务 | `apps/api/src/product/product.service.ts` | `assertMoney` 币种分支改用 `isSupportedCurrency()` → `PRODUCT_INVALID_MONEY` 400（create/update/assertPublishable 三调用点） |
| API 旁路 | `apps/api/src/refund/refund.dto.ts`、`apps/api/src/unified/fee-simulation.controller.ts` | 退款 `MoneyDto.currency`、费用模拟 `SimulateFeeDto.currency` 改 `@IsSupportedCurrency()`；全仓复核无商品复制/导入/批量写入端点，`INSERT INTO product` 仅 `product.service.ts:145`，`UPDATE … pricing_currency` 仅 `:196` |
| API 测试 | `product-currency.dto.test.ts`（新，11 用例）、`product.service.test.ts`（新增 1 门控集成用例） | 合法 USD/EUR/JPY(0)/KWD(3)；ABC/XXX/BTC/XTS/小写/空/null/缺失/数字拒绝；创建/更新/退款/模拟路径；写侧 400 且未 UPDATE、已 ROLLBACK+release |
| 前端 | 17 改 + 删 `components/buyer/CartItems.tsx` | 买家 `support/tickets` 去静态示例工单改 `NOT_IMPLEMENTED` 明示；`Studio Koto`/`studio-koto.gcos.shop`/`T-1042`/`/s/koto` 展示身份清除（仅保留 `lib/w3/demo.ts:17,19` 机器 id/slug）；`ConsoleShell`/`dashboard/settings`/`dashboard/website` 接真实 API；CartItems 0 引用死代码删除（含 2 处前端 `toFixed(2)` 金额换算） |
| 脚本 | `scripts/remediation_browser_verify.mjs`（新） | Edge headless 真实浏览器 E2E，18 断言 + 4 张全页 PNG |

未改：`infrastructure/db/**`（57 UP 迁移，digest `e288d18a…54f16` MATCH）、`session.guard.ts`（`ae4ce7cd…`）、`platform.guard.ts`（`1f2cf6c2…`）、`payment-state-machine.ts`（`b2eb4b06…`）、`apps/api/src/fees/**`、MFA 配置、RLS 策略。

## 10. P1-1 币种整改前后（摘要，详见 `phase-e-audit-remediation/02`）

| 入口 | 整改前 | 整改后 |
|---|---|---|
| 共享合同 | 仅 `ISO_4217_EXPONENTS` + `^[A-Z]{3}$` 格式判断，`ABC`/`BTC` 可通过格式检查；`assertMoney` 只校验三位字母 | `isSupportedCurrency()` 唯一判断（格式 + 现行表成员）；`assertMoney`/`addMinor` 对非受支持代码抛错 |
| `CreateProductDto.pricingCurrency` | `@Matches(/^[A-Z]{3}$/)` → `ABC`/`XXX`/`BTC` 放行到服务层 | `@IsSupportedCurrency()` → 400 `VALIDATION_ERROR`（HTTP 实测 ABC/XXX/usd/BTC/XTS/null/"" 全 400） |
| `UpdateProductDto.pricingCurrency` | `@IsOptional() @Matches(...)` → `ABC` 放行、显式 `null` 放行 | `@ValidateIf(v!==undefined) @IsSupportedCurrency()` → ABC/XXX/usd/null 全 400 |
| `ProductService.assertMoney` | 裸正则 `^[A-Z]{3}$` | `isSupportedCurrency()` → `PRODUCT_INVALID_MONEY` 400；update 路径读旧行后拒绝、不执行 UPDATE |
| 退款 `MoneyDto.currency` / 费用模拟 `SimulateFeeDto.currency` | 裸正则 | `@IsSupportedCurrency()`（嵌套 `amount.currency:'ABC'` 亦拒） |
| 精度/展示 | `JPY 299 → ¥299`（exp0）、`KWD 1234 → KWD 1.234`（exp3）、`USD 29900 → $299.00`（exp2） | **不变**；`/100`、`toFixed` 金额换算未重新引入（较删除快照 −2 行、新增 0） |

## 11. P1-2 FeeSnapshot 租户身份来源（摘要，详见 `phase-e-audit-remediation/03`）

- **追踪结论：无缺陷、未改源码。** Controller 0 引用（全仓 `*.controller.ts` 命中 0 文件；运行中 API 的 fee 路由仅 `POST /api/v1/merchant/fees/simulate`；5 个未认证 HTTP 探针全部 404 `NOT_SUPPORTED`）→ `FeesModule` providers（`fee-snapshot.service.ts:37`）→ `FeeSnapshotService.computeAndRecord(policy, input, tenantId: string|null)` / `getBySnapshotKey(snapshotKey, tenantId)` / `list`（租户均为显式入参）→ `PostgresFeeSnapshotAdapter`：`requireTenantId()` 校验 ULID 并抛 `FEE_SNAPSHOT_TENANT_CONTEXT_REQUIRED`，**在取连接之前**失败；`save` 走 `withTenant(pool,{tenantId}, … INSERT … 'TENANT' … ON CONFLICT DO NOTHING)`；`getBySnapshotKey` 带 `tenant_id IS NOT DISTINCT FROM $2`；从不 `pool.query()`、不写 GUC、不 UPDATE/DELETE。
- `withTenant`（`database.module.ts:56-85`）：`isUlid` 校验 → `pool.connect` → `BEGIN` → `set_config('app.tenant_id',$2,true)` / `app.user_id`（事务级 `SET LOCAL`）→ `fn` → `COMMIT` / `catch ROLLBACK` / `finally release()`。
- 攻击面：tenantId 不是 DTO 字段、不读请求体/Query/Header；即使将来新加 HTTP 入口，只要 tenantId 取自 `SessionGuard`（冻结 `ae4ce7cd…`）写入的 `req.auth.tenantId`（其注释明确「tenant_id DERIVED from session's membership, never read from client header/query/body (PRD TEN-002)」）即无法跨租户。无任何可影响租户身份的输入需要修复。
- 真实 PG16 证据：`gcos-phaseE-remediation-pg16`（PG 16.6，127.0.0.1:55435，库 `gcos_fee_snapshot_rls_verify_002`，app 角色 `gcos_app`：`rolsuper=f`、`rolbypassrls=f`；表 owner `migadmin`、`relrowsecurity=t`、`relforcerowsecurity=t`；策略 `fee_snapshot_scope_isolation`；`gcos_app` 仅 SELECT/INSERT；无 GUC 读 0 行；UPDATE/DELETE 探针 `42501`；测试后 0 行）。
- **保留的原有 12 项 PG16 RLS 测试原样 12/12 PASS**（未用 Mock 替代）：含租户 A/B 读隔离、伪造 tenant_id INSERT 被 WITH CHECK 拒、无租户上下文 fail-closed、回调抛错整事务回滚、`max:1` 连接池不复用泄漏租户上下文。

## 12. 遗留处理与回归结果（摘要，详见 `04`/`05`）

- tickets 示例工单 → `NOT_IMPLEMENTED` 明示并保留真实 `POST /buyer/ops/tickets` 入口；Studio Koto 示例身份清零；CartItems 死代码删除；API 214 skip 分类：**132 条门控恢复全部实际执行并通过**（C1 97 + MFA 7 + 买家 8 含 4 条 DIAGNOSTIC_ONLY + FeeSnapshot 12 + Unified 8），**82 条保持 SKIP 不计 PASS**（C0 永久不适用 2 + C2 需 MinIO/ClamAV 80）。
- 关键数字：shared **81 passed**；API 全量 **195 files / 1483 = 1269 passed + 0 failed + 214 skipped**；DB 门控 **122 passed + 2 skipped + 0 failed**；FeeSnapshot PG16 **12/12**；Unified PG16 **8/8**（隔离容器补建硬编码库 `gcos_phase8_e2e_pg16_rt_001` 后）；Web **14 files / 181 passed**；typecheck/lint/build 全 exit 0（Web BUILD_ID `YjtybxmTOFcJH_anbx-R7`）；静态回归 **31 PASS / 0 FAIL**；真实链路 A/B/C/D **42/42 PASS**（生产构建 API :3103 + `next start` :3104 + PG16 `gcos_chain_verify_003`）；HTTP 币种负向 **18/18 PASS**；浏览器 E2E **18/18 PASS**；冻结三哈希与迁移 digest MATCH；密钥扫描 0 新增。
- 依赖漏洞扫描：`pnpm audit` 已执行但**未修复**（low 7 / moderate 30 / high 20 / critical 4，60 advisories，20 模块）；**未做渗透/DAST**。

## 13. 本轮缺口（仍为 PASS_WITH_GAPS 的原因）

G1 C2 80 条多服务测试未执行（无 MinIO/clamd，SKIP 不计 PASS，上传/扫描仍未验收）；G2 C0 2 条永久不适用；G3 依赖漏洞未修 + 无渗透测试；G4 HTTP 400 响应 `message` 为通用 `"Bad Request Exception"`（`code=VALIDATION_ERROR` 正确，字段级未暴露）；G5 旧后台其余示例行（`console-pages.ts` `ORD-88213/$158.00` 等、`mock-data.ts`）与 `lib/w3/demo.ts` 机器 id/slug 保留仅披露；G6 Web 构建 rewrite 固化 3102（运行时 SSR 走 3103 已实测；客户端 XHR rewrite 未验证）且浏览器 E2E 仅 Edge 桌面；G7 shared 无 ESLint 配置、prettier 既有格式 warn；G8 已闭合：全量备份 `GCOS_BACKUP_20261215_212340`（106,174 文件 / 27,146,882,962 B / CRC PASS / 恢复样本 12/12 PASS / `--no-prune` 保留 3 份历史备份；前两次尝试因复制竞态失败已如实留存日志；备份晚于全部源码改动与提交 1–3，整改前状态以定向快照与基线 commit 为准）；G9 授权/冻结边界未动，默认仍 `memory`、MFA enforce 未授权；G10 链路脚本 `chain_state.json` fixture.note 旧库名文案未改（实际运行库 `gcos_chain_verify_003`）。

## 14. 复核入口（本轮）

1. `delivery/full-source-20261214` 最新提交的父链应包含 `44cbb566f8ed6ceab5faa504637c022e5deb584e` → `c71b4b99…` → …；`main` 未动。
2. 读 `docs/internal-readiness/phase-e-audit-remediation/`：`07_FINAL_STATUS.md`（状态/缺口/交付①–⑩/commit）→ `06_CHANGED_FILES.md`（28 路径）→ `02`（币种前后对比）→ `03`（FeeSnapshot 调用链）→ `04`（遗留）→ `05`（证据总表）→ `01`（基线/备份/冻结）。
3. 抽查 `evidence/ev_INDEX.md` 中任意日志的 SHA-256 与头部字段；`ev_pg16_rls.log` + `ev_pg16_catalog.log` 交叉验证 RLS 角色/策略；`ev_chains_result.json` 与 `ev_chain_A/B/C/D.log`、`ev_runtime_*.log` 交叉验证链路；4 张 PNG 可目检。
4. 可独立复跑：`05_TEST_AND_BUILD_EVIDENCE.md` §6 等价命令；隔离容器 `gcos-phaseE-remediation-pg16`/`gcos-phaseE-remediation-redis` 保留未删（API/Web 进程已停，3103/3104 无监听）。
