# GCOS 三端业务闭环真实浏览器验收报告

- 任务：`GCOS-FULL-PLATFORM-FRONTEND-REDESIGN-AND-BUSINESS-INTEGRATION-001`
- 交付物：8 / 13
- 运行方式：Microsoft Edge headless via CDP，真实页面导航、真实点击与输入
- 环境：桌面预览 Web `127.0.0.1:3000`、API `127.0.0.1:3102`、隔离 PG16 `gcos_phase8_e2e_pg16_rt_001`
- 资金：全部 Mock Payment，**无真实扣款、无真实 Provider、无真实身份资料**

---

## 1. 结果总览

| 端 | 证据文件 | checks | console error | 结果 |
|---|---|---:|---:|---|
| 买家 | `evidence/FR_DEMO_buyer.evidence.json` | 11 | 0 | PASS |
| 商户 | `evidence/FR_DEMO_merchant.evidence.json` | 14 | 0 | PASS |
| 平台 | `evidence/FR_DEMO_platform.evidence.json` | 16 | 0 | PASS |
| **合计** | — | **41** | **0** | **PASS** |

额外买方重跑证据：`FR_DEMO_buyer_run2.evidence.json`、`FR_DEMO_buyer_run3.evidence.json`，均 11/11 PASS。

---

## 2. 买家链实测（11 项）

覆盖：公开首页 → 店铺浏览 → 商品搜索 → 商品详情 → 加入购物车 → Quote 准备 → Checkout → Mock 支付 → 订单查询 → 跨租户负向 → 买家订单列表 API。

关键真实结果：
- 3 笔订单真实产生，全部为 `paid`：
  - `GC-20261207-91AE7A5F`
  - `GC-20261207-FF0CDAC0`
  - `GC-20261207-D6DD6AB2`
- 3 条 `delivery_entitlement` 与订单一一对应。
- 跨租户商品访问返回服务端拒绝，未越权。
- 0 console error。

**过程中发现并修复的真实问题**（这不是测试放宽，而是环境配置修复）：

1. 演示商品 `category=NULL`，被公开类别政策 fail-closed 隐藏。这是正确安全行为；通过 `CONFIGURE_DEMO_PRODUCT.py` 将**仅该虚构商品**的类别设为既有 `phase3-allowed`，政策表本身未改。
2. 演示商品无交付文件，前端正确显示"暂不可购买"。通过 `CONFIGURE_DEMO_DELIVERY.py` 创建明确标记 `demo/gcos-design-pack-preview.txt` 的虚构 text/plain 文件对象，附真实 SHA-256、版本与大小。安全校验要求 `final_object_key/final_version_id/final_sha256/final_size_bytes` 全部存在，已按校验要求补齐，**未绕过任何检查**。
3. 桌面预览 API 源码与产物落后于权威工作区 7 个文件（含 `buyer-csrf.guard.ts` 的 loopback proxy 修复），导致浏览器代理下 CSRF 失败。已按用户要求同步源码、重建 API dist、以相同环境重启服务。修复后 E2E 全 PASS。

---

## 3. 商户链实测（14 项）

真实登录后访问：仪表板、商品、订单、履约、客户、交易、结算、退款、争议、报表、店铺、建站、通知、工单等；覆盖 14 项检查，全部 PASS。

与本轮数据补齐直接相关的可见变化：
- 仪表板：订单总数 0 → 3，已支付订单 0 → 3，近 7 日趋势出现 `USD 297.00` 柱。
- 订单列表：由"暂无订单"变为 3 行真实记录，含订单号、买家邮箱、商品、金额、支付状态、订单状态、履约状态与创建时间。
- 履约、交易、报表等模块从本租户真实订单派生数据，不再依赖伪造 UI。

---

## 4. 平台链实测（16 项）

真实登录后访问：运营仪表板、商户管理、店铺、商品、订单、退款、争议、Ledger、对账、报表、风险、身份复核、审计、工单、通知、系统状态等；16 项检查全部 PASS。

**权限拒绝是正确行为**：`/platform/users`、`/platform/roles`、`/platform/settings` 对当前演示账号显示"无权限访问"。未绕过 RBAC，也未为此授予额外权限。

---

## 5. 与冻结语义的一致性

| 检查 | 结果 |
|---|---|
| 支付状态由服务端订单状态派生 | 是；未另建独立支付状态列 |
| 资金事实来自 Mock adapter | 是；未接真实 Provider |
| 结算资格与 Provider 权威事实未混淆 | 是 |
| 订单履约仅走 `fact.to` 单一出口 | 是；未新增履约写入路径 |
| 退款未在本轮执行真实审批 | 是 |
| 商户本金 / 钱包 / 二次清算 | 未涉及 |
| 页面是否明示 Mock | 是；商户仪表板、结算、平台仪表板均有黄色警示条 |

`BUYER_E2E: PASS`
`MERCHANT_E2E: PASS`
`PLATFORM_E2E: PASS`
`REAL_FUNDS: NOT_TESTED_NOT_AUTHORIZED`
`COMMERCIAL_RELEASE: NOT_READY`
