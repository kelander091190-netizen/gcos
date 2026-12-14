# Phase 23 端到端验收报告

## 结果

`E2E_COMMERCIAL_LOOP: PARTIAL`

## E2E-01～E2E-13 判定

| 编号 | 场景 | 结果 | 证据 |
|---|---|---|---|
| E2E-01 | 商户创建店铺并发布 W3 网站 | PASS | 店铺/页面/发布 API 200/201，公开站点 200，浏览器 W3 PASS |
| E2E-02 | 商户创建数字商品并公开展示 | PASS | 商品 API 200，公开列表与详情 200，浏览器 PASS |
| E2E-03 | 买家访问商品并进入 Checkout | PASS | `P23_BROWSER_E2E_FINAL.json` 4/4 pass |
| E2E-04 | 买家创建订单并查询 | PASS | `P23_E2E_15`、`P23_E2E_17`、`P23_E2E_28` |
| E2E-05 | 商户读取订单并执行数字履约 | PASS_WITH_GAPS | 商户订单详情显示 paid/entitlement active；独立商户履约命令未执行，数字权益由 Mock 支付自动生成 |
| E2E-06 | 买家查询权威履约结果 | BLOCKED | B-03 缺 DEFINER 函数，返回 INTERNAL_ERROR |
| E2E-07 | 退款申请与审批 | BLOCKED | B-02 缺 DEFINER 函数，返回 INTERNAL_ERROR |
| E2E-08 | 跨设备恢复购物车 | PARTIAL | Buyer Session 与 recover API PASS；Claim/身份绑定未全链验收 |
| E2E-09 | 团队邀请并持久化 | BLOCKED | 无持久化邀请表，通知 SUPPRESSED |
| E2E-10 | 平台处理工单与争议 | NOT_VERIFIED | 路由/表存在，未执行完整三端处理链 |
| E2E-11 | 财务审批和账期锁定持久化 | BLOCKED | 仅纯领域逻辑，无持久化表与 HTTP 工作流 |
| E2E-12 | W3 模板导入、编辑和发布 | PASS_WITH_GAPS | 模板保存/精选/导入 201，发布页 PASS；未做新站全流程 |
| E2E-13 | ClamAV Worker 实际扫描 | BLOCKED | 无 ClamAV/MinIO/Worker，scan_result=0 |

## 失败原因归类

- 授权阻塞：0043、0028、0042 未获执行授权。
- 环境阻塞：ClamAV/MinIO/Worker 不存在。
- 实现阻塞：邀请持久化、财务审批/期间锁定持久化缺失。
- 证据不足：Ops 工单/争议完整处理、B-05/M-14 身份绑定、高级编辑器交互。

## 浏览器证据

`runtime/browser/P23_BROWSER_E2E_FINAL.json`：W3 站点、公开店铺、商品详情、Checkout 均 `pass=true`，截图和 DOM 文件同目录留存。
