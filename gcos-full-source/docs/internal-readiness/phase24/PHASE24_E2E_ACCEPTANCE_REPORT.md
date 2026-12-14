# Phase 24 跨模块 E2E 验收报告

任务：`GCOS-PHASE24-COMMERCIAL-CLOSURE-AND-PERSISTENCE-001` · 第九节

## 结果

`E2E_COMMERCIAL_LOOP: PARTIAL`

## 环境与数据

- API：`http://127.0.0.1:3102`，隔离 PG16 `gcos_phase8_e2e_pg16_rt_001`
- Web：`http://127.0.0.1:3000`，构建期 `API_UPSTREAM=http://127.0.0.1:3102`
- 虚构商户：`demo-merchant@example.test`
- 虚构买家：`phase23-buyer-1796815265@example.test`
- 虚构店铺：`gcos-demo-store`
- 虚构商品：`01M9D8RAXA9B1KEBK1RAHC8ZB2`
- 财务期间：`2027-03`
- 脚本：`runtime/P24_E2E.py`
- 明细：`runtime/P24_E2E_RESULTS.json`
- 摘要：`runtime/P24_E2E_SUMMARY.json`

## 16 项场景判定

| 编号 | 场景 | 判定 | 关键证据 |
| --- | --- | --- | --- |
| E2E-01 | 商户创建和发布 W3 店铺 | `PASS`（继承 + 本阶段读取 200） | `E2E_01_w3_site=200`；Phase23 浏览器 4/4 PASS |
| E2E-02 | 商户发布数字商品 | `PASS`（继承） | `E2E_02_products=200`、`E2E_03_product_detail=200` |
| E2E-03 | 买家公开浏览商品 | `PASS` | `E2E_02_products`、`E2E_03_product_detail` 均 200 |
| E2E-04 | 买家 Checkout 并创建订单 | `PASS` | `E2E_04_order_create=201`、`E2E_04_mock_pay=201`、`E2E_04_order_query=201` |
| E2E-05 | 商户读取订单 | `PASS` | `E2E_05_merchant_order=200` |
| E2E-06 | 商户完成数字履约 | `PARTIAL` | 权益与履约事实可读；未在本阶段重跑显式商户履约完成动作 |
| E2E-07 | 买家查询权威履约 | `PASS` | `E2E_07_fulfillment=200`；服务端实表事实，服务履约仍 BLOCKED |
| E2E-08 | 买家退款申请与审批 | `BLOCKED` | `E2E_08_refund_request=422 REFUND_AUTHORITATIVE_EVIDENCE_MISSING` |
| E2E-09 | 跨设备购物车与身份绑定 | `PARTIAL` | `E2E_09_cart_recovery=200`；`E2E_09_identity_links=401` |
| E2E-10 | 团队邀请持久化及接受 | `PASS` | create/list/accept/member 均 200/201；重启后 invitations/members 200 |
| E2E-11 | Ops Ticket 完整工作流 | `PARTIAL` | create=201、list=200；状态流转与逐字段重启证据缺失 |
| E2E-12 | Dispute 完整工作流 | `PARTIAL` | create=201、list=200；证据关联/决策/审计未执行 |
| E2E-13 | 财务审批持久化 | `PASS` | create=201、decide=200、read=200；重启后 approval=200 |
| E2E-14 | Period Lock 持久化 | `PASS` | lock=200、read=200；重启后 `state=LOCKED` |
| E2E-15 | W3 模板导入、编辑和发布 | `PARTIAL` | gallery/detail/public page 200；导入与编辑为 Phase23 继承 |
| E2E-16 | ClamAV 实际扫描 | `BLOCKED` | 无 ClamAV/MinIO/Worker；`E2E_16_clamav=0`（未发起） |

## 其他已修复的运行问题

- Mock 支付/查询字段 `accessToken` 纠正。
- Buyer surface 订单创建 `/buyer/orders` 作为 B-02/B-03 夹具，避免公开订单无信任锚点绑定。
- B-03 改用 `gcos_refund_list_by_tenant`，修复 500 `Buyer identity request failed`。
- Dispute POST 补 `x-csrf-token`。
- 重启验证复用隔离 Cookie，避免登录限流 429。
- Cookie 移除 `#HttpOnly_` 前缀并将 secure 设为 FALSE，适配本地 HTTP 隔离环境。

## 证据等级说明

- `ISOLATED_RUNTIME_PASS`：隔离 API + PG16 真实请求/响应。
- `RESTART_PERSISTENCE_PASS`：API 重启后重新读取同一事实。
- `BROWSER_E2E_PASS`：Phase23 真实浏览器证据，仅用于明确继承项。
- `BLOCKED`：环境或冻结语义原因导致不能执行，不用 Mock 替代。

## 结论

16 项中 9 项 PASS、5 项 PARTIAL、2 项 BLOCKED。核心购买链和新增持久化链可运行；退款、身份、Ops/Dispute 完整工作流、ClamAV 未闭合，不能判定商业闭环完成。
