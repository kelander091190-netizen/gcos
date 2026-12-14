# 官网 / Buyer / 公开店铺 / W3 回归

## 变更范围

本轮替换 `apps/web/src` 为新 UI 源码；官网、Buyer Shell、公开店铺与 W3 公开渲染对应的页面文件来自新版 UI ZIP（不是旧项目原样拷贝），因此不能沿用旧哈希宣称零影响。

## 浏览器实测

- `/s/{p25-store}` 公开店铺：200，显示真实商品 P25 数字商品（截图 `06_new_public_store.png`、移动 `07_new_mobile_store.png`）。
- `/w/{p25-site}` W3 公开站：200，显示 Phase25 已发布内容（截图 `06_new_public_w3.png`、移动 `07_new_mobile_w3.png`）。
- `/login`、`/platform/login`：200/201，认证链路可用。
- 官网首页 `/`：构建通过且服务 200，本轮未逐锚点截图复核原版复刻细节。

## 判定

`OFFICIAL_SITE_REGRESSION: PARTIAL`（服务与构建通过，视觉逐像素未重跑）。
`BUYER_REGRESSION: PARTIAL`（公开店铺/商品与购物车链路可用，Buyer Shell 全量页面未逐页截图）。
`W3_REGRESSION: PARTIAL`（公开渲染与 Phase25 发布版本一致，编辑器 D2 全矩阵未重跑）。

未发现 4xx/5xx 浏览器请求，未发现明显回归。
