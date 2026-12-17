# FULL_PLATFORM_BASELINE_AUDIT — 全站基线独立核验（GCOS-NEXT-PLATFORM-COMPLETION-AND-COMMERCIAL-CLOSURE-001）

- 作者：security-lead｜性质：**只读**独立核验（未改源码/Migration/配置、未做 Git 写操作、未写 I 盘）
- 核验时间：2026-12-17（UTC 11:xxZ 起的只读扫描；下述 `git ls-remote` 为当时实测）
- 权威工作区：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`（**无 `.git`**，实测 `ls -d .git` → none）
- Git 交付克隆：`C:\Users\Administrator\gcos_git_work\gcos_remediation_clone\gcos-full-source`（只读查询）

## 1. Git 基线（如实记录与 team-lead 给定基线的差异）

| 项 | 实测 | team-lead 给定 | 结论 |
| --- | --- | --- | --- |
| 克隆当前分支 | `delivery/full-source-20261214` | 同名 | 一致 |
| 克隆本地 HEAD | **`c03f803ad8457ad3014c4438e1c6a086a95a3371`** | `cc74e17ba7e124c0246b70b03af86b04ba038a4f` | **不一致**：本地克隆停在 `c03f803a…`，与给定 `cc74e17b…` 差若干提交；本文件按实际磁盘/远端核验，不假称一致 |
| `git ls-remote origin delivery/full-source-20261214` | **`c03f803ad8457ad3014c4438e1c6a086a95a3371 refs/heads/delivery/full-source-20261214`**（本次重试**成功**，非 502） | — | 远端与本地克隆 HEAD 一致；team-lead 提到的 502 是此前瞬时故障，本次未复现 |
| `git ls-remote origin main` | `aeeb3afde795c2aa420bf9b8df99c031f2bffa6c` | `aeeb3afd…` | 一致，**main 未动** |
| 克隆工作区状态 | `git status --porcelain` **4 条**（含 `M scripts/next_security_audit_guard.sh`、未跟踪媒体 PG16 测试/验证脚本等，均为其他任务/本人审计脚本，非本任务改动） | — | 本任务未做 Git 写操作 |
| E 工作区 Git | 无 `.git` 目录 | — | 所有路径/行号证据均来自 E 工作区磁盘，非 Git 快照 |

> 若后续 team-lead 需以 `cc74e17b…` 为提交基线，请先由 team-lead 在交付克隆上同步/确认；本审计**不执行** fetch/pull/merge/reset。

## 2. PRD 与矩阵真实文件（SHA256 / 字节）

| 文件 | 字节 | SHA256 |
| --- | --- | --- |
| `baseline/m0/01_PRD/GCOS_Core_Product_Production_PRD_v2.2.docx` | 183,550 | `771f4cd711d13868645b787e0607fc5b5ad3578b93d7c0a130556557c2c132fd` |
| `baseline/m0/01_PRD/GCOS_Core_Product_Production_PRD_v2.2.md` | 235,536 | `33172ba58312f7763b6bd8a715fe7428d36cb184c3e496699793f49d7c183bfc` |
| `docs/prd-audit/matrix_136.json` | 61,378 | `0a5257998e946a86a915699e7a4ed7c1c3f0ac0fbec9778de28ced2a51c4cd97` |
| `docs/prd-audit/prd_requirements.json` | 15,570 | `3f3e3dbe2ba7e5046f2063651cbab7997f0d8ca4910d91b279dc9fc8f1a603ab` |
| `docs/prd-audit/GCOS-PRD-FULL-COMPLETION-MATRIX.md` | 49,699 | `996e63540681c1ba8777d0f32ef88b19b1e688cf4f16afc7c2b579a0343ecd15` |
| `docs/unified-implementation/final/GCOS_PRD_136_FINAL_TRACEABILITY.csv` | 62,300 | `69cb847827b4549ce7d8d38594c9e5a974d8d0c7975ef56b7c4a5a94d3f912fb` |
| `docs/unified-completion/PRD_REMAINING_MATRIX.csv` | 119,276 | `b54b8a59075c671f3aca0041c7d94fca4e2a96518c5cc65bfe5d2ceef8060ce1` |

- `matrix_136.json` 与 `prd_requirements.json` 均解析出 **136** 个唯一 ID；状态值 A–G（`matrix_136.json`：`A=51,B=27,C=23,D=1,E=23,F=3,G=8`）。
- 本轮 `old_status` 采用 `GCOS_PRD_136_FINAL_TRACEABILITY.csv` 的「最终状态」列（逐行解析：**DONE 51 / PARTIAL 66 / NOT_IMPLEMENTED 2 / BLOCKED_EXTERNAL 8 / BLOCKED_AUTH 9 = 136**），与 team-lead 给定的旧口径一致；**未修改任何旧矩阵文件**。
- 原始 `PRD_REMAINING_MATRIX.csv` 的「当前状态」列为另一口径（DONE 51 / PARTIAL 53 / NOT_IMPLEMENTED 15 / BLOCKED 8+9），仅用作本轮证据路径输入，不作为 old_status。

## 3. 前端路由口径（77 / 115 / 116 的差异）

| 来源 | 数量 | 说明 |
| --- | --- | --- |
| `apps/web/.next.bak.1796645246/app-path-routes-manifest.json` 与 `.next.bak.1796656076/...` | **77** 条 | team-lead 提到的「77 条前端路由清单」即此**历史构建快照**（备份目录 `.next.bak.*`），不是当前源码路由清单 |
| `apps/web/.next-87-media-real/app-path-routes-manifest.json`（较新的历史构建） | **119** 条 | 含 `/_not-found/page`、`/icon.svg/route`、`/robots.txt/route`、`/sitemap.xml/route` 等 **route handler / 系统路由**，与 page.tsx 不是同一计数口径 |
| `apps/web/src/app/**/page.tsx`（当前磁盘 `find`/glob） | **116** 个 | team-lead 口径 115；差 1 来自当前工作区新增/统计时点差异（本轮实际扫得 116，逐一见下方分组）；**不改写为 115** |
| 本轮 `page.tsx` 分组（合计 116） | `(buyer)` 19 / `(marketing)` 7 / `dashboard` 53 / `platform/(console)` 34 / 其它 `platform/*` 1 / `portal` 1 / `t/[slug]` 1 | 由脚本按路径前缀统计；其中 `platform/(console)` 含 13:43 前新增的 media 监控页，属近期增量 |

**结论**：77 是旧构建 manifest 快照、115/116 是当前 `page.tsx` 文件数、119 是较新构建含 route handler 的 manifest 键数——**三个不同维度**，不可直接相减作为缺口；本轮 4 份证据按 116（当前磁盘实测）记录，并如实标注 team-lead 的 115 口径差异。

## 4. Controller / API 合同静态核验

| 项 | 实测 |
| --- | --- |
| `apps/api/src/**/*.controller.ts` 文件数 | **57** |
| HTTP 方法装饰器总数（静态 `@Get/@Post/@Patch/@Put/@Delete`） | **405**（Post 197 / Get 182 / Patch 20 / Delete 5 / Put 1） |
| `apps/web/src/lib/api-endpoints.ts` 声明的端点 | **291**（由 OpenAPI 契约生成的 `API_PATHS`；键名带 `_get/_post/...` 方法后缀） |
| 291 中被 web 正式页面/组件实际调用（排除 `__tests__` 与声明文件） | **145**；其余 146 为 `DECLARED_ONLY`（部分供 RSC/服务端或尚未接线，不等于缺陷） |
| `FRONTEND_BACKEND_API_ALIGNMENT.csv` 行数 | **423**：`OK_STATIC 275`、`BACKEND_UNUSED_BY_WEB 130`、`FRONTEND_ONLY 16`、`ERROR_CODE_REVIEW 2` |
| 匹配方法 | 后端 Controller 前缀 + 方法装饰器路径，规范化 `:param`→`*`、去掉 `/api/v1` 与尾斜杠；仅**静态**匹配，未做运行时 HTTP 验证 |

「前端有后端无」16 条全部为 `API_PATHS` 声明但静态未匹配到同方法+同规范化路径后端路由，且正式页面未调用；「后端有前端未用」130 条可能由非 Web 客户端/内部 Worker 使用，CSV 中明确标注**非缺陷结论**。

## 5. 特别核对（前端传输 / 权威计算 / 假数据 / 空操作）

| 检查项 | 实测结论 | 证据（文件:行号） |
| --- | --- | --- |
| `API_UPSTREAM` | Next.js rewrite：`next.config.mjs:2` `const upstream = process.env.API_UPSTREAM ?? 'http://127.0.0.1:3102'`，`:8` rewrite `/api/:path* → ${upstream}/api/:path*`；服务端 RSC 使用 `api-client.ts:47-55 resolveApiBase()`（无配置时保持相对路径 fail-closed → `NETWORK_ERROR`，不伪造数据）；公开追踪 `app/t/[slug]/page.tsx:27,42` | `next.config.mjs:2,8`；`apps/web/src/lib/api-client.ts:32,47-55`；`apps/web/src/app/t/[slug]/page.tsx:27,42` |
| `/api/v1` | `API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? '/api/v1'`（`api-client.ts:32`） | 同上 |
| `credentials: include` | **有**：`api-client.ts:74` | `apps/web/src/lib/api-client.ts:69-77` |
| `cache: 'no-store'` | **有**：`api-client.ts:75`；公开追踪 `app/t/[slug]/page.tsx:42` 亦为 `no-store` | 同上 |
| `request_id` 可见性 | 前后端合同均有：`ApiOk`/`ApiFail` 含 `request_id`（`api-client.ts:13-27`），统一错误信封 `packages/shared/src/response.ts:77-89`；UI 展示例：`components/buyer/CheckoutForm.tsx:358` 展示 `{err.code} · {err.requestId}`，测试 `phaseE-currency-and-trust.test.ts:71-73,152-156` | 见左列 |
| 客户端计算权威金额（`amountMinor / 100`） | **部分存在（更正）**：主交易页面使用 `lib/utils.ts:16-19 formatMoney → presentMoney`（币种感知），静态测试 `phaseE-currency-and-trust.test.ts:38` 断言 moneyPages 不含固定 `/ 100`；**但 Media 仪表盘共用 `apps/web/src/lib/media-format.ts:4-9 formatMinorMoney()` 固定 `n / 100`（`Intl.NumberFormat` 写死 `zh-CN`，不按币种小数位），消费点含 `app/dashboard/media/analytics/page.tsx:116`、`dashboard/media/attribution/page.tsx:182`、`dashboard/media/attribution/orders/[orderNo]/page.tsx:16`、`dashboard/media/page.tsx:34`** → 属固定 100 进制换算点，标 PARTIAL；`w3/Canvas.tsx:165/754` 的 `/100` 为画布缩放/布局（非金额）。`api-client.ts:9` 声明传输层不含业务规则 | `apps/web/src/lib/media-format.ts:4-9`；`apps/web/src/lib/utils.ts:16-19`；`apps/web/src/__tests__/phaseE-currency-and-trust.test.ts:38` |
| 客户端决定租户身份 | 未发现正式页面从 `localStorage` 恢复租户/订单凭据；`app/(buyer)/order/[orderNo]/page.tsx:93-120` 明确清理旧 `gcos_order_token_*`、仅用 `sessionStorage`、禁止 URL/localStorage | `apps/web/src/app/(buyer)/order/[orderNo]/page.tsx:93-120` |
| 客户端决定买家信任状态 | 未发现伪造信任文案；支付页明示 `MOCK_ONLY`（`components/buyer/PayPanel.tsx:150,199`；`CheckoutForm.tsx:266`）；服务订单 `NOT_IMPLEMENTED`（`app/(buyer)/library/page.tsx:9`） | 见左列 |
| 静态假数据（mock-data） | 正式 dashboard/platform 页面 `from "@/lib/mock-data"` grep=0（测试 `phase36-frontend-wiring.test.ts:98-103`、`phaseG-aftersales-ui.test.ts:109-121`、`phaseJ-admin-completion.test.ts:14,105` 断言）；W3 demo 保留 DEMO 标识；支付/服务订单用 `MOCK_ONLY`/`NOT_IMPLEMENTED` 明示 | 见左列 |
| 无操作按钮（`onClick={() => {}}`） | 排除 `__tests__` 的正式 `.tsx` grep **0 命中** | `grep -rn --include=*.tsx --exclude-dir=__tests__ -E 'onClick=\{\(\)\s*=>\s*\{\}\}' apps/web/src` |

> 上述均为**静态**核验；不把所有"存在代码"解读为产品级 PASS。136 项逐项状态见 `PRD_136_REAL_COMPLETION_MATRIX.csv`。

## 6. 方法与边界

- 136 项 `old_status` 取自权威旧 CSV 的「最终状态」列；`new_status` 由本轮对当前工作区的源码/测试证据解析 + 少量人工复核得出（详见矩阵 `reason` 列），**不照抄旧状态**。
- 矩阵中 4 条 `NEW_GAP`（新发现的跨模块缺口）不进入 136 项统计，单独标注。
- 所有「测试/运行证据」列若仅静态扫到文件而未重跑，均在 CSV 中标注 `STATIC` / `MANUAL_PATH` / `TESTPATH`，不写 PASS。
- 未执行：Git 写操作、生产 DB/部署、HTTP 浏览器 E2E（由 qa-lead 独立日志覆盖）、任何备份 I/O。
