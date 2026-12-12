# GCOS Phase30 浏览器 E2E 验收报告

- TASK_ID: `GCOS-PHASE30-W3-CREATOR-BUILDER-FULL-PRODUCTIZATION-001`
- Gate: BROWSER_GATE = **PASS**
- 运行时间: 2026-12-11T21:33:53Z ~ 21:38:36Z（runId `20261211213353234`）
- Harness: `scripts/phase30-browser-e2e.mjs`，SHA-256 `4f7469d0a7d55962d00d65a85c956ab5b50f2246f6966502696df58562c4a52a`
- 方式: Microsoft Edge headless + CDP，无新增 playwright 依赖；浏览器请求经 web `/api/v1` rewrite
- 环境: Web `http://127.0.0.1:3000`，API `http://127.0.0.1:3102`（仅用于健康预检）

## 结果汇总

| 项 | 值 |
|---|---|
| 总步骤 | 19 |
| PASS | 19 |
| FAIL | 0 |
| BLOCKED | 0 |
| consoleErrorCount | 0 |
| networkResponseCount | 204 |
| allStepsPassed | true |
| 截图 | 22 张 PNG |

`BLOCKED` 定义：前置条件确实不可用；`SKIP` 从不计入 PASS。本轮无 BLOCKED、无 SKIP。

## 19 步明细

| # | 步骤 | 状态 | 关键证据 |
|---|---|---|---|
| 01 | 公开首页 | PASS | h1「你的创意，值得一套完整的商业系统」，lang=zh-CN，URL=/ |
| 02 | 登录商户后台 | PASS | login API 201，auth/me 200，redirect=/dashboard |
| 03 | 建站中心/网站列表 | PASS | W1/W2/W3 入口齐全，siteId=01M9D8S88NTGS95GS9TQYTAT74 |
| 04 | 进入编辑器（真实 live） | PASS | pages API 200，后端已连接，非 demo |
| 05 | 插入区块 | PASS | block count 2→5 |
| 06 | 就地编辑文本 | PASS | b0/heading，marker=GCOS-E2E-13353234 渲染，dirty=true |
| 07 | 保存草稿 | PASS | PATCH draft 200，回读 hash=19e134569a1df5a0，含 marker |
| 08 | 发布不可变 Release | PASS | publish API 201，currentRelease=01M9KGDWXKQA5Z60DGFRYA5BY6 |
| 09 | 版本历史中心 | PASS | releases 200，11 条，全部 26 字符 ULID |
| 10 | 指定 Release 预览 | PASS | preview 200，immutable=true，pages=1，snapshotHash=f9d86b182b8f898a |
| 11 | 回滚到指定 Release | PASS | rollback 201，current=target=01M9KFKETNCN561CGEBH1QB50M |
| 12 | 公开站快照验证 | PASS | canonical blocks 一致 expectedHash=actualHash=addaf2b2dcc45ae6 |
| 13 | 模板中心 gallery | PASS | gallery 200，apiCount=7 / domCards=7 |
| 14 | 模板详情/预览 | PASS | detailId=selected，validated body，hash=6cc9dba8d3f50e17 |
| 15 | 导入前校验（不写库） | PASS | 9 项检查全通过，no POST /import，preflightOk=1 |
| 16 | 模板导入（仅写草稿） | PASS | import API 201，post-import editor live |
| 17 | 保存自有模板 | PASS | 201，readback count=8，自有 tab DOM 回读 |
| 18 | 三断点视觉检查 | PASS | desktop/tablet/mobile 三断点切换 + 无横向溢出 |
| 19 | 撤销/重做/键盘选择/权限 | PASS | dup 2→3，undo→2，redo→3，登出后 401 AUTH_UNAUTHENTICATED |

## 关键真实缺陷修复（E2E 驱动）

1. **React 无限更新**：`useRealList()` 的 `useEffect([path, map])` 内联 map 导致 `Maximum update depth exceeded` ×23。改用 `useRef` 保存 mapper，依赖数组只保留 `path`。修复后 `consoleErrorCount=0`。
2. **Release Preview id 误解析**：`parseReleasePreview()` 误用 `parseReleaseSummaries()`，将 `pages[0]` 当作 release id（`r1`），导致步骤 11 回滚确认按钮禁用。重写为单对象解析，新增 5 条回归测试。修复后步骤 11 PASS。
3. **Harness 正确性修正**（非产品缺陷）：CDP method 字段由 `p.method` 改为 `p.request.method`；新增 `waitForApiCall()` 等网络事件落地；首页契约 `/` 而非 `/zh`；步骤 06 遍历 inline-edit 候选；步骤 09/10 使用完整 ULID；步骤 12 canonical JSON 比较；screenshot 60s 超时 + 单次重试。

## 证据文件（`evidence/e2e-run/`）

- `E2E_RESULTS.json` — SHA-256 `32f672b8199e06060345800c1078cc3323d195376d7e32bf87405381c4aea334`
- `E2E_CONSOLE.json` — SHA-256 `72c53a07feb4339fb72a2f82aec14933b2550b2025f6e752c2eb95b682a73bbc`
- `E2E_NETWORK.json` — SHA-256 `77d1e064dee87890b8d72e7e948ffdea0d845aed269c0bacb056db55e0bcc4e4`
- `E2E_TRACE.json` — SHA-256 `bb287454149060d7664919b009fc99bfc8e5094ac42c3f6e16bea75040687ca9`（simplified-event-log，非 CDP Tracing 域捕获，已如实声明）
- `MANIFEST.sha256` — 4 份 JSON + 22 张截图的 SHA-256 / 字节数 / 生成时间
- `screenshots/*.png` — 22 张

## 判定

BROWSER_GATE = **PASS**。19/19 真实浏览器步骤通过，无 console error，关键链路（保存/发布/预览/回滚/模板导入/权限）均有真实 2xx 网络证据。所有数据与站点为隔离环境虚构数据，不代表商业发布。
