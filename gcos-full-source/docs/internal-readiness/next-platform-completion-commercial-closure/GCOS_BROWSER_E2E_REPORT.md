# GCOS_BROWSER_E2E_REPORT — 真实浏览器验收结果

- 任务书：`GCOS-NEXT-PLATFORM-COMPLETION-AND-COMMERCE-FINAL-CLOSURE-001` §10.2
- 浏览器：Microsoft Edge（Chromium）**159.0.4402.55 headless=true**
- Web：`http://127.0.0.1:3104`（`NEXT_DIST_DIR=.next_commerce_e2e` 构建，BUILD_ID `qG31yPq3of7CbSlEeltXg`），`API_UPSTREAM=http://127.0.0.1:3105`
- API：3105，隔离 PG16 `gcos_lead_0066b`，完整 env 含 `NODE_ENV=development` + `MOCK_PAYMENT_ENABLED=true`
- 原始证据：`evidence/qa/ev_commerce_am_nodev_stdout.log`、`ev_commerce_am_http_e2e.log`、`web_build.log`、`ev_buyer_store.png`、`ev_merchant_products.png`、`ev_buyer_pay_before.png`、`ev_no_token_pay.png`、`ev_no_token_order.png`

## 1. 已真实执行的浏览器场景（30 PASS 的子集）
| # | 场景 | 证据 |
|---|---|---|
| 1 | 商户注册 → 建店 → 数字商品创建/发布 → 店铺 publish；商户后台商品页可见 | M01–M06；`ev_merchant_products.png` |
| 2 | 买家会话（GET/POST）Cookie 与 CSRF 落地 | E01/E02 |
| 3 | 店铺页显示真实商品名 + 服务端权威金额 `$299.00` | B01；`ev_buyer_store.png` |
| 4 | 结算页不前端自算总额；prepare/checkout 经 Web 3104 同源 rewrite 到 API 3105，带 Bearer/Idempotency/CSRF | B02–B04 |
| 5 | Checkout 后跳 `/pay/{orderNo}`，支付页凭 token 显示权威金额、标注 MOCK_ONLY | P01/P02；`ev_buyer_pay_before.png` |
| 6 | 点击「模拟支付」得到成功回执（MOCK_ONLY），重复支付幂等 | P03/P04 |
| 7 | 订单页已支付状态；下载 URL 201 + 本地 MinIO presigned URL/签名/版本/sha256；下载后 token 清除 | O01–O04 |
| 8 | 无 token / 错 token / 跨租户的支付页、订单页、download-url 失败闭合 | F01–F06；`ev_no_token_pay.png`、`ev_no_token_order.png` |
| 9 | 同源 XHR 上游 200 JSON；不存在端点返回 404 合同信封；D-7 两步 host 均为 Web | X01–X03 |

## 2. 失败 / 未完成
| # | 结果 | 说明 |
|---|---|---|
| X04 | **FATAL（脚本）** | 脚本读 `apps/web/.next/routes-manifest.json`，本轮独立 distDir 为 `.next_commerce_e2e`，路径假设错误（ENOENT）。非产品缺陷，不影响 X01–X03 的浏览器实测。 |
| P03 首次 | FAIL（已修复环境） | 首次因 API 启动缺 `NODE_ENV=development` → 403 `ORDER_PAYMENT_DISABLED`；按完整 env 重启后 PASS。历史失败保留，不覆盖。 |
| 20 场景完整清单 | 部分 NOT_RUN | 任务书 §10.2 的 20 场景中，W1 店铺网站编辑、W3 模板选择/编辑/保存/发布、公开网站访问、平台商户管理/审核/Outbox/Media、退款等尚未在本轮浏览器执行；相关能力见 `GCOS_W1_W2_W3_IMPLEMENTATION_REPORT.md`、`GCOS_MERCHANT_PLATFORM_ADMIN_REPORT.md`，均标 PARTIAL/NOT_RUN。 |

## 3. 结论
本轮真实浏览器验收覆盖了商业前半段与主失败路径（30 PASS，5 张截图），但**未完成**任务书要求的 20 场景全集与 W1/W2/W3 浏览器交互；浏览器验收整体 **PARTIAL**，商业发布 **NOT_READY**。未经独立审计不得宣称全站完成。
