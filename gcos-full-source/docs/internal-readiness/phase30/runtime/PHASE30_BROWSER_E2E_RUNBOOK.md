# Phase30 浏览器 E2E 运行说明（仅工具准备，未执行）

状态：`scripts/phase30-browser-e2e.mjs` 已就绪；本轮只准备工具与说明，**未启动服务、未运行完整 E2E、未生成任何结果文件**。业务代码仍在修改中。

## 边界

- 仅允许在隔离本地环境运行：本地 Web/API、隔离 DB、测试商户账号。
- 禁止生产、真实 Provider、真实资金、未授权 Migration。
- 第 8/11/16/17/19 步会真实写入草稿、发布、回滚、模板导入/保存并退出会话；不得对非隔离数据运行。
- 没有真实后端、登录账号、Release、模板时，脚本返回 `BLOCKED`，不写伪造的 PASS。

## 已核实隔离运行参数（隔离虚构数据，非生产）

以下全部是本地隔离/虚构验收数据，**不是生产配置、不是真实 Provider、不是真实资金**，不得复用或外泄：

| 项 | 隔离值 | 说明 |
|----|--------|------|
| API | `127.0.0.1:3102` | harness 的 `--api-base`；前缀 `/api/v1` |
| PostgreSQL | 容器 `gcos-mvp05-s2-pg16-test`，`127.0.0.1:55432`，DB `gcos_phase8_e2e_pg16_rt_001` | 隔离 PG16 测试库 |
| DB 管理员 | `gcos_test_admin` | 仅用于隔离库管理；API 运行仍应使用既有 RLS 应用角色映射，不要把管理员当应用角色 |
| Redis | 容器 `gcos-rt-redis`，`127.0.0.1:16379` | 隔离 Redis |
| 商户账号 | `demo-merchant@example.test` | harness 登录用隔离虚构商户 |
| 平台账号 | `demo-platform@example.test` | 隔离虚构平台账号（本 harness 不使用） |
| 演示密码 | `Gcos@2026` | 仅上述隔离虚构账号；通过 `--password`/`GCOS_E2E_PASSWORD` 传入，不写入结果文件 |
| Web 预览开关 | `NEXT_PUBLIC_PREVIEW_MODE=true` | 开启后才显示演示快捷入口 |
| 已有表 | `website_template`、`website_release`、`website_version`、`website_publish` | 四表已在该隔离库存在；本 harness 不执行 Migration，也不得因缺表擅自建表 |

## 前置条件

1. Node >= 22（当前 `v22.23.4`；使用内置 `WebSocket`/`fetch`，不安装 playwright）。
2. Microsoft Edge：`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`（可用 `--edge-path` 或 `GCOS_EDGE_PATH` 覆盖）。
3. 已启动隔离 API（默认 `127.0.0.1:3102`，前缀 `/api/v1`，`GET /health/live` 返回 `ok:true`）。
4. 已启动隔离 Web（默认 `127.0.0.1:3000`），且 `API_UPSTREAM=http://127.0.0.1:3102`（`apps/web/next.config.mjs:2` 的 `/api/:path*` rewrite）、`NEXT_PUBLIC_PREVIEW_MODE=true`。
5. 隔离商户账号 `demo-merchant@example.test` 已在 API 注册，且名下已有真实网站、页面、至少两条 Release、至少一条 gallery 模板。

## 启动命令（由操作者执行，三条独立终端）

```bash
# terminal 1: API（使用隔离 PG16/Redis；变量按现有 .env 映射，不写生产值）
cd E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127
API_PORT=3102 \
POSTGRES_HOST=127.0.0.1 POSTGRES_PORT=55432 \
POSTGRES_DB=gcos_phase8_e2e_pg16_rt_001 \
REDIS_HOST=127.0.0.1 REDIS_PORT=16379 \
pnpm --filter @gcos/api dev

# terminal 2: Web，/api/v1 代理指向隔离 API，并开启演示快捷入口
API_UPSTREAM=http://127.0.0.1:3102 WEB_PORT=3000 \
NEXT_PUBLIC_PREVIEW_MODE=true \
pnpm --filter @gcos/web dev

# terminal 3: E2E harness（以下为隔离虚构账号，非生产）
node scripts/phase30-browser-e2e.mjs \
  --web-base http://127.0.0.1:3000 \
  --api-base http://127.0.0.1:3102 \
  --out docs/internal-readiness/phase30/runtime/e2e-run \
  --email 'demo-merchant@example.test' \
  --password 'Gcos@2026'
```

等价环境变量：`GCOS_WEB_BASE_URL`、`GCOS_API_BASE_URL`、`GCOS_E2E_OUT_DIR`、`GCOS_E2E_EMAIL`、`GCOS_E2E_PASSWORD`、`GCOS_EDGE_DEBUG_PORT`、`GCOS_E2E_STEP_TIMEOUT_MS`、`GCOS_E2E_TEMPLATE_ID`，以及模板选择器覆盖口 `GCOS_E2E_SEL_TEMPLATE_CARD`、`GCOS_E2E_SEL_TEMPLATE_DETAIL`、`GCOS_E2E_SEL_IMPORT_PRECHECK`、`GCOS_E2E_SEL_EDITOR_TEMPLATE_PRECHECK`、`GCOS_E2E_SEL_SAVE_TEMPLATE`、`GCOS_E2E_CONSOLE_IGNORE_REGEX`。
`--help` 只打印用法，不启动浏览器。

## 19 个确定性步骤

| # | 步骤 | 主要 DOM / API 断言 |
|---|------|--------------------|
| 01 | 公开首页 | 新前端契约首页为 `/`（`/zh` 已 404，preflight 也探测 `/`）；`<h1>` 非空、`<title>` 含 `GCOS`、`document.documentElement.lang==='zh-CN'`、URL pathname 为 `/`；新版无 `.locale-switcher select`，仅作为可选 evidence 记录，不作为 PASS 硬断言 |
| 02 | 登录商户后台 | `#email`/`#password`/`form button[type=submit]`；`POST /auth/login` 2xx；`GET /auth/me` ok |
| 03 | 建站中心/网站列表 | 标题「建站中心」+ W1/W2/W3 链接；`GET /website/` ok 且有真实 site id，空则 BLOCKED |
| 04 | 进入编辑器 | `[data-w3-canvas="1"]`；状态栏「后端已连接」且无「本地演示/演示会话」；`GET /website/:id/pages` 与 `GET /website/pages/:id` 2xx |
| 05 | 插入区块 | 点击 `[data-preset-id]`/`[data-fav-type]`/`[data-insert-type]`；`[data-w3-block]` 数量增加；先关闭自动保存保证确定性 |
| 06 | 就地编辑 | 双击区块打开 `textarea[data-inline-editor]`；写入唯一 marker；Enter 提交后画布出现 marker 且状态 dirty |
| 07 | 保存草稿 | 「保存」按钮点击；状态「已保存」；`PATCH /website/pages/:id/draft` 2xx；回读草稿含 marker |
| 08 | 发布 | 发布对话框四项前置检查；`POST /website/:id/publish` 2xx；`GET /publish` 返回 currentReleaseId |
| 09 | 版本历史中心 | 页面标题、`GET /website/:id/releases` 2xx、release 列表非空；解析上一版本作为回滚候选 |
| 10 | 指定 Release 预览 | 点击目标 Release 的「预览」；`GET /website/releases/:id/preview` 2xx、`immutable=true`、pages>0 |
| 11 | 回滚 | 点击「回滚到此版」→「确认回滚」；`POST /website/:id/rollback` 2xx；公开指针等于目标 release；页面显示「回滚验证通过」 |
| 12 | 公开站快照验证 | `GET /public/websites/:slug` 的 blocks 与步骤 10 不可变快照逐字节一致；`/w/:slug` 渲染且非演示站点 |
| 13 | 模板中心列表 | `/dashboard/website/templates` 标题、`[data-template-scope-tab="gallery"]` 选中、`[data-template-card][data-template-scope="gallery"]` 与 `template_id=` 文本；gallery API 2xx 且非空，空则 BLOCKED |
| 14 | 模板详情/预览 | 点击卡片 `[data-template-action="detail"]` 打开弹层 `[data-template-dialog="template-detail"]`；详情 id 与所选 id 一致；`GET /website/templates/:id` 返回 pages/64 位 immutable_hash |
| 15 | 导入前校验 | 模板中心弹层 `[data-template-dialog="template-detail"]` 内 `[data-template-detail][data-preflight-ok="1"]`、`[data-preflight][data-status]` 九项 key 齐全且无 fail、确认按钮可用；编辑器侧 `[data-w3-left-tab="templates"]` → `[data-w3-template-panel]` → `[data-w3-template-action="preview"]` 后 `[data-w3-template-preflight]` 可见且 `data-preflight-ok="1"`；hash 校验；两侧预检期间均无 `POST /website/templates/:id/import`，最后回到详情弹层供第 16 步确认 |
| 16 | 模板导入 | 复用已打开详情弹层；选择真实目标 site；点击 `[data-template-action="confirm-import"]`（卡片「套用」只打开详情，不直接导入）；`POST /website/templates/:id/import` 2xx；跳转编辑器且仍为 live |
| 17 | 保存自有模板 | 在模板中心填 `[data-template-form="name"]`/`[data-template-form="slug"]`，选中目标 site 后点 `[data-template-action="save-own"]`；`POST /website/templates` 2xx；API + `[data-template-scope="own"]` 卡片回读 |
| 18 | 三断点视觉检查 | 编辑器「桌面/平板/手机」按钮 `aria-pressed=true`；公开站 1440/768/390 三种视口无横向溢出且渲染器正常，分别截图 |
| 19 | 撤销/重做/键盘选择与权限 | 键盘聚焦+Enter 选中；Ctrl+D → Ctrl+Z → Ctrl+Y 的区块数断言；`POST /auth/logout` 2xx；随后 `/auth/me` 与 `/website/` 均 401 |

没有 SKIP 状态；前提是硬失败就写 `BLOCKED` 并给出原因，断言不成立写 `FAIL`。

## 判定

- `PASS`：19 步全部 PASS，且无未忽略的 console error/exception。
- `BLOCKED`：没有断言失败，但至少一步因前置条件缺失被阻断（登录不可用、API 不可达、无网站/页面、无 Release、回滚目标缺失、模板 gallery 空、Phase30 新 UI 选择器未找到等）。
- `FAIL`：任一断言失败、截图失败或出现 console error；进程退出码 1。
- `E2E_RESULTS.json` 的 `summary` 列出 PASS/FAIL/BLOCKED 计数；不要把 BLOCKED 当作 PASS。

## 输出（仅实际运行时生成）

输出目录默认 `docs/internal-readiness/phase30/runtime/e2e-run`：

- `E2E_RESULTS.json`：19 步状态、断言、evidence、配置（不含密码）。
- `E2E_CONSOLE.json`：console error/exception 与全部 console 条目。
- `E2E_NETWORK.json`：请求/响应摘要（method、path、status、mime、bytes、step、时间；不记录请求体）。
- `E2E_TRACE.json`：如实命名 `simplified-event-log`（CDP/DOM/API/截图事件时间线；**不是** CDP Tracing 域捕获）。
- `screenshots/*.png`：每步截图 + 第 18 步三断点截图。
- `MANIFEST.sha256`：每个日志/截图的 SHA256、字节数、ISO 生成时间。

脚本每次运行只清理并重建成 `screenshots/` 与上述固定文件名；Edge 使用临时 profile，结束时关闭页面、`taskkill /T /F`（Windows）并删除 profile，不留后台进程。

## 真实选择器/路由依据

- 公开首页：路由为 `/`（`apps/web/src/app/(marketing)/page.tsx`；旧 `/zh` 已 404，不要再作为 preflight 或步骤 01 入口）。`h1` 文案为「你的创意，值得一套完整的商业系统」（:34-37），不含 `GCOS`；`GCOS` 在 `<title>`（`apps/web/src/app/layout.tsx:5`，`GCOS · 全球创作者商业操作系统`）；`html lang="zh-CN"`（`layout.tsx:14`）。全仓无 `.locale-switcher`，语言切换器已不存在，harness 只记录 evidence 不硬断言。
- 登录 `#email`/`#password`/`form button[type=submit]`：`apps/web/src/components/marketing/AuthForm.tsx:65-150`，提交后 `router.push('/dashboard')`（:48）；路由 `/login` 仍有效，步骤 02 保持不变。
- 建站中心 W1/W2/W3 链接：`apps/web/src/app/dashboard/website/page.tsx:19-64`。
- 编辑器 live/demo 判定与状态栏文案：`apps/web/src/components/w3/Chrome.tsx:83-102`，演示横幅 `TopBar.tsx:377-385`。
- 插入区块按钮：`apps/web/src/components/w3/LeftPanels.tsx:511-572`（`data-fav-type`/`data-preset-id`）与 :622-638（`data-insert-type`）。
- 就地编辑：`apps/web/src/components/w3/Canvas.tsx:447-557`（`data-w3-block`、`role=button`、`textarea[data-inline-editor]`）。
- 保存/发布/历史入口：`TopBar.tsx:247-321`（保存、发布、更多操作菜单）。
- 发布前置检查与确认：`TopBar.tsx:495-600`。
- 版本历史/预览/回滚：`apps/web/src/app/dashboard/website/editor/[pageId]/versions/page.tsx:58-175`、`230-294`。
- 模板中心范围 tab/卡片/详情/预检/确认导入/保存自有模板：`apps/web/src/app/dashboard/website/templates/page.tsx:23-33`、`84-138`、`166-263`、`296-346`、`357-438`、`444-462`。具体为 `[data-template-scope-tab]`（:168-184）、`[data-template-card]`（:299）、`[data-template-action="detail"]`（:319-326）/ `[data-template-action="apply"]`（:327-336，仅打开详情，不导入）、弹层 `[data-template-dialog="template-detail"]` / `[data-template-detail]`（:357-362）、`[data-preflight][data-status]`（:382-398）、`[data-template-action="confirm-import"]`（:411-421）、保存表单 `[data-template-form="name"]`/`[data-template-form="slug"]`/`[data-template-action="save-own"]`（:237-262）。
- 导入前校验 key 与 pass/warn/fail 判定：`apps/web/src/lib/w3/template-view.ts:210-304`。
- 编辑器模板面板（harness 第 15 步依赖其做编辑器侧预检断言）：`apps/web/src/components/w3/LeftPanels.tsx` 的 `[data-w3-left-tab="templates"]`（:70-91）、`[data-w3-template-panel]`（:942）、`[data-w3-template-card]`/`[data-w3-template-action]`（:987-1044）、`[data-w3-template-preflight]`（:959-975）。点击 `preview` 只读取详情，导入仍需第 16 步在模板中心弹层显式确认。
- 公开站渲染：`apps/web/src/app/(buyer)/w/[slug]/page.tsx:17-59`、`apps/web/src/components/w3/PublicSite.tsx:66-92`。
- API 路径：`apps/web/src/lib/api-endpoints.ts:303-333`；浏览器 API 前缀 `/api/v1`（`apps/web/src/lib/api-client.ts:29`、`apps/web/next.config.mjs:2-8`）；API 全局前缀 `apps/api/src/config` 的 `API_PREFIX=api/v1`。
- 模板详情/校验后端：`apps/api/src/website/website.controller.ts:301-357`、`apps/api/src/website/template-gallery.ts:50-97`。

## 已与 Phase30 实现对齐的选择器 / 剩余说明

模板中心已由 visual-editor 补齐稳定 `data-*` 属性，harness 已采用「卡片详情 → 前置校验 → 弹层确认套用」两步流程；以下 env 仅作为后续改名的覆盖口，默认值缺失时仍 BLOCKED，不会误判 PASS：

- `GCOS_E2E_SEL_TEMPLATE_CARD`（默认 `[data-template-card], [data-template-id]`；旧 `data-template-id` 仅作兼容回退，主路径仍以 `[data-template-card]` 命中）
- `GCOS_E2E_SEL_TEMPLATE_DETAIL`（默认 `[data-template-dialog="template-detail"] [data-template-detail], [data-template-detail], ...`；**必须嵌套命中详情本体**，否则 `querySelector` 会先命中 dialog 导致 `data-template-detail` 为空而误判 BLOCKED）
- `GCOS_E2E_SEL_IMPORT_PRECHECK`（默认 `[data-template-detail][data-preflight-ok="1"], [data-import-precheck], [data-template-precheck]`；实际九项断言由 `[data-preflight][data-status]` 完成）
- `GCOS_E2E_SEL_EDITOR_TEMPLATE_PRECHECK`（默认 `[data-w3-template-preflight], [data-template-preflight]`）
- `GCOS_E2E_SEL_SAVE_TEMPLATE`（默认 `[data-template-action="save-own"]`）
- 固定稳定选择器（来自 visual-editor，无覆盖口）：`[data-template-scope-tab="gallery"|"own"]`、`[data-template-action="detail"]`、`[data-template-action="confirm-import"]`、`[data-template-form="name"]`、`[data-template-form="slug"]`、`[data-w3-left-tab="templates"]`、`[data-w3-template-panel]`、`[data-w3-template-action]`。
- `GCOS_E2E_TEMPLATE_DETAIL_PATH` 已移除：详情为弹层、不再走独立路由；harness 不再依赖该路径。
- 步骤 19 采用 API `POST /auth/logout` 做真实退出，再做 401 权限检查；当前前端未发现独立「退出登录」按钮。若 Phase30 新增该按钮，可替换实现。
- 演示快捷入口依赖 `NEXT_PUBLIC_PREVIEW_MODE=true`；本 harness 仍走真实 `/auth/login`，不依赖快捷入口，缺少该开关只影响人工排查不影响断言。
- `dashboard/website/template`（单数）是本地演示模板页，本 harness 只用 `templates`（复数）真实 gallery；不要把演示页当后端成功。
