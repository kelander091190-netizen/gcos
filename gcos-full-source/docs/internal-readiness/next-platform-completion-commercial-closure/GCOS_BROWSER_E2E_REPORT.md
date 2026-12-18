> **版本口径（GCOS-PHASE-EVIDENCE-CLOSURE-AND-FINAL-VERIFICATION-001）**：本阶段起始 HEAD = `86b9750189a289ece6a569eb26e77f22946ae837`；本阶段测试 HEAD 与最终 HEAD 见 `FINAL_IMPLEMENTATION_REPORT.md` / `VERSION_CORRESPONDENCE_REPORT.md` 的终态栏。下文出现的 `cc74e17b`/`b162f789`/`98a4e708`/`cb31952` 均为**历史基线或历史证据**，不代表本阶段最终 HEAD；历史记录保留不删。

# GCOS_BROWSER_E2E_REPORT — 真实浏览器验收（独立）

- 本文件只记录**浏览器测试**；商业流程见 `GCOS_COMMERCE_END_TO_END_REPORT.md`，汇总见 `TEST_EXECUTION_SUMMARY.md`。
- 原始证据：`evidence/qa/ev_commerce_am_final_runner.log`、`ev_commerce_am_http_e2e.log`、`runner_stdout.log`、`web_build.log`、`ev_*.png`
- 浏览器：**Microsoft Edge（Chromium）159.0.4402.55 headless=true**；Playwright-core 驱动，真实 DOM/点击/导航。
- Web：`http://127.0.0.1:3104`，`NEXT_DIST_DIR=.next_commerce_e2e`，BUILD_ID `qG31yPq3of7CbSlEeltXg`；API：`http://127.0.0.1:3105`（`API_UPSTREAM` 指向 3105）。
- 账号：随机隔离 `merchant.<ts>@example.test`、`buyer.<ts>@example.test`、`order.<ts>@example.test`，口令 `PhaseE!Str0ngPass2026`（仅测试夹具，不入库）；平台 owner `platform-owner@example.test` 在隔离库引导。
- 运行方式：**单 runner**（`evidence/qa/run_commerce_runner.sh`，一次 Bash 调用内启停服务 + 执行脚本 + trap 清理），解决此前服务随 agent turn 退出导致的 `ERR_CONNECTION_REFUSED`。

## 1. 浏览器场景结果（final run：35 PASS / 0 FAIL）
| 组 | 场景 | 结果 |
|---|---|---|
| E | 买家会话页/DOM 双 cookie | PASS |
| M | 商户注册、建店、数字商品（`$299.00`）、发布闸门、店铺 publish、后台可见 | PASS |
| B | 店铺页真实金额、结算页无前端自算、prepare/checkout 经 Web 3104 同源 rewrite | PASS |
| P | 支付页权威金额、`MOCK_ONLY` 标注、点击模拟支付成功回执、重复支付幂等 | PASS |
| O | 订单页状态、点击下载后 URL 生成与 token 清除 | PASS |
| F | 无 token / 错 token / 跨租户页面 fail-closed | PASS |
| X | XHR 同源 rewrite、404 合同信封、host 核验、X04 manifest 断言 | PASS（X04 见下） |
| MB | 移动端 4 项（MB01–MB04） | PASS |

## 2. Harness 问题与历史记录（不删改）
- **X04 历史 FATAL**：脚本读 `apps/web/.next/routes-manifest.json`，本轮 Web 用独立 distDir `.next_commerce_e2e` → ENOENT。属测试 Harness 路径假设错误，非产品缺陷。已改为按 `NEXT_DIST_DIR` 推导实际路径，断言本轮 upstream 3105 且不含 3102；final run X04 **PASS**（`contains3105=true contains3102=false`）。
- 历史 30 PASS/1 FATAL（`ev_commerce_am_nodev_stdout.log`）与 15 PASS 首跑（`ev_commerce_am_stdout.log`）均保留，不覆盖。

## 3. 截图与 HTTP 证据
- 截图：`evidence/qa/ev_buyer_store.png`、`ev_merchant_products.png`、`ev_buyer_pay_before.png`、`ev_no_token_pay.png`、`ev_no_token_order.png` 等。
- 每个场景的请求/响应、XHR 日志、DB 状态见 `ev_commerce_am_http_e2e.log` 与 `e2e_state.json`。

## 4. 未覆盖（NOT_RUN，不计 PASS）
任务书 §10.2 的 20 项完整场景中，本轮未执行：W1 店铺网站编辑全流程、W3 模板选择/编辑/保存/发布、公开网站访问、平台商户管理/审核/Outbox/Media 的完整浏览器交互、退款/争议页面。相关能力的源码级核验见 `GCOS_W1_W2_W3_IMPLEMENTATION_REPORT.md`、`GCOS_MERCHANT_PLATFORM_ADMIN_REPORT.md`，均标 PARTIAL/NOT_RUN。

结论：浏览器验收 **PARTIAL**（真实通过 35 项，覆盖购买主链与失败态/移动端），不足以宣称全站浏览器完成。
