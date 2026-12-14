# Phase 25 浏览器验收报告

工具：真实 Edge headless（playwright-core 驱动），桌面 1440×900 + 移动 390×844。
站点：Web `http://127.0.0.1:3000`（`NEXT_DIST_DIR=.next_phase25`，`API_UPSTREAM=http://127.0.0.1:3102`）。
数据：全部为隔离库虚构数据；最终请求日志 33 条，4xx = 0。

## 截图索引（`runtime/browser/`）

| 文件 | 内容 |
| --- | --- |
| `01_desktop_login.png` | 商户登录页 |
| `02_desktop_after_login.png` | 登录后跳转工作台 |
| `03_desktop_dashboard.png` | 经营总览 |
| `03_desktop_website.png` | W3 编辑器 |
| `03_desktop_store.png` | 店铺设置 |
| `03_desktop_products.png`, `03_desktop_product_detail.png` | 商品列表与详情 |
| `03_desktop_orders.png` | 商户订单列表（2 笔真实订单、金额/状态/交付状态） |
| `04_public_storefront.png` | 公开店铺，显示 P25 数字商品 USD 19.99 |
| `04_public_product.png`, `04_public_checkout.png` | 公开商品详情与结算页 |
| `04_public_w3_site.png` | W3 公开站点，显示已发布文本 |
| `05_mobile_storefront.png`, `05_mobile_product.png`, `05_mobile_w3_site.png` | 移动端核心页面 |

结果 JSON：`P25_BROWSER_RESULTS.json`；请求记录：`P25_BROWSER_REQUESTS.json`（仅记录 `/api/v1` 请求的 method/status/path，不记录凭据）。

## 判定

`BROWSER_ACCEPTANCE: PARTIAL`：页面真实加载、商品来自 API、订单来自真实 DB、桌面与移动端均有截图；但未逐项点击 W3 预览/版本历史/回滚、订单筛选/导出、完整买家结算提交流程，不能判 COMPLETE。
