# GCOS_COMMERCE_END_TO_END_REPORT / BROWSER / SUMMARY（Task #final，qa-lead）

终态：单 runner（`evidence/qa/run_commerce_runner.sh`，一次后台 Bash 调用）启停 API 3105 + Web 3104（health/live 200、首页 200）后重跑 `commerce_am_http_e2e.cjs`：**35 PASS / 0 FAIL / EXIT 0**（`evidence/qa/ev_commerce_am_final_runner.log`、`ev_commerce_am_http_e2e.log`）。历史 30 PASS/1 FATAL 保留（`ev_commerce_am_nodev_stdout.log`），其 FATAL 为 manifest 路径假设错误，已修 harness（改读 `NEXT_DIST_DIR=.next_commerce_e2e`，断言 3105、不含 3102）并本轮 X04 PASS。
本轮订单 `GC-20261217-5645B410`：E01/E02、M01–M06、B01–B05、P01–P04（MOCK_ONLY 支付成功 + 重复支付幂等 provider_inbox 0→2→2/2→4→4、journal 0→0）、O01–O04（真实 download-url 201 + presigned URL + 下载后 token 清除）、F01–F06（fail-closed/跨租户拒绝）、X01–X04、MB01–MB04 全 PASS。截图在 `evidence/qa/ev_*.png`。
**NOT_RUN（不计 PASS）**：I Entitlement/`fact.to` 唯一履约出口、K 退款、L Dispute、M Ledger/对账、20 项完整浏览器 E2E（本轮仅覆盖购买/支付/下载/失败态/移动端页面）。Mock 支付不代表真实资金或履约成功。
纪律：只读+测试，未改源码/Migration/配置/依赖，未做 Git/I 盘/生产。
