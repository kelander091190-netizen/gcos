# Phase 23 商户经营闭环报告

## 结果

`MERCHANT_COMMERCE: PASS_WITH_GAPS`

## PASS 证据

- 虚构商户登录：201，`demo-merchant@example.test`，role `MERCHANT_OWNER`。
- 店铺：`gcos-demo-store` 创建/读取 200，公开索引 `is_public=true`。
- 商品创建：201，商品 ID `01M9D8RAXA9B1KEBK1RAHC8ZB2`，active，USD 1999 minor。
- 商品更新：通过商户 API 正规设置白名单类别与 clean 交付文件，均 200。
- W3：网站/页面创建、草稿保存、发布、公开读取全链路 PASS；标题字段按渲染契约修正后发布页显示真实标题。
- 订单：`GET /orders?limit=20` 200，包含虚构订单；`GET /orders/{orderNo}` 200，status `paid`，entitlement active。
- 数字履约：Mock 支付后 `delivery_entitlement` 生效，商户订单详情显示 `has_entitlement=true`、`delivery_filename`。

## 已知限制

- `GET /merchant/orders` 是不存在的路由，实际权威路由为 `GET /orders`；首轮 404 `NOT_SUPPORTED` 已作为路径探测失败记录，不是业务失败。
- `GET /merchant/fulfillment/orders` 只处理 Service Order，数字商品订单走 `customer_order + delivery_entitlement` 既有链；用数字订单查询 service fulfillment 返回 404 是设计边界。
- 商户团队邀请仍为进程内 `Map`，无真实持久化邀请表；`deliverOneTimeToken` 默认 SUPPRESSED/NOOP，不能描述为真实邮件送达。
- 客户分析、团队角色变更、成员移除的完整运行态证据未在本阶段闭合。

## 判定

商户可以完成单店数字商品的建店、发布、收款（Mock）与订单读取，但队伍协作和客户经营尚未达到商业闭环完成口径。
