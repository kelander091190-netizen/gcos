# Phase 23 重启与持久化报告

## 结果

`RESTART_PERSISTENCE: PASS_WITH_GAPS`

## 执行链

1. 在隔离 PG16 中通过真实 API 创建店铺、商品、网站、页面、草稿、发布版本、模板和订单。
2. 停止 API 进程，使用最终构建重启 API（新进程 ID，监听 3102）。
3. 重启后执行：
   - `POST /public/orders/GC-20261209-C789E5B5/query` → 201，status `paid`，entitlement `active`。
   - `GET /public/websites/p23-site-1796815495` → 200，仍为 published 且包含真实商品 ID。
   - 模板导入 → 201，证明模板注册表在重启后可读。
4. Web 使用明确 `API_UPSTREAM=http://127.0.0.1:3102` 重新构建并启动；浏览器 4/4 PASS。

## 结论

重启后业务数据、权限上下文与公开状态均未丢失，且重复读取未产生状态变化。该结论只适用于隔离 PG16 与虚构数据，不等于生产 cutover。

## 限制

- 团队邀请、财务审批、期间锁定、Fulfillment 默认模式仍非持久化或未授权 cutover，不能用本次重启证据覆盖。
