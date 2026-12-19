# P17 三端核心业务浏览器 E2E 验收报告

真实 Edge（headless CDP）+ Web `127.0.0.1:3000` + API `127.0.0.1:3102` + 隔离 PG16 `gcos_phase8_e2e_pg16_rt_001` + Redis + Provider Mock；账号为 Phase 15 虚构账号与当次生成的 `@example.test` 访客，无真实身份/资金/密钥。证据文件与截图均不记录密码、Cookie、Token。

## 结果总览

| 端 | 状态 | 检查数 | 浏览器 API 调用 | 5xx | console error | 证据 |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| 买家 | PASS | 11 | 18 | 0 | 0 | `P17_BROWSER_buyer.evidence.json` |
| 商户 | PASS | 14 | 38 | 0 | 0 | `P17_BROWSER_merchant.evidence.json` |
| 平台 | PASS | 16 | 48 | 0 | 0 | `P17_BROWSER_platform.evidence.json` |

汇总：`P17_BROWSER_E2E_SUMMARY.json` → `status: PASS`；runner 退出码 0；`rate_limit_buckets_cleared: 21`。

## 覆盖内容

- **买家（BROWSER_UI）**：公开首页 `/zh`、店铺浏览、商品搜索、商品详情、Cart prepare、Quote/Checkout、Mock 支付、订单/数字权益交付、通知、退款入口；另有 1 项 `API_FROM_BROWSER`（`/api/v1/buyer/orders` 200）。
- **商户（BROWSER_UI）**：登录、dashboard、商品、店铺、订单、履约、退款、结算中心、报表、工单、Website、通知；`API_FROM_BROWSER` 验证商品详情 200 与跨租户商品 404 拒绝。
- **平台（BROWSER_UI）**：登录、首页、商户、角色、退款、风险、Ledger、对账、报表、系统、审计、工单、用户、权限闸门、OWNER-only 用户管理拒绝；`API_FROM_BROWSER` 验证 `/api/v1/platform/ops/outbox` 200。

## 本轮修复的 5xx（修复前 → 修复后）

| 现象 | 根因 | 修复 |
| --- | --- | --- |
| `/api/v1/merchant/settlement/center`、`/api/v1/merchant/reports/overview` 500 | `gcos_app` 无 `financial_observation` 基础表权限 | 0042 增加 `gcos_financial_observation_list_by_tenant(TEXT)` DEFINER reader；settlement 与 reporting 改为经该 reader 读取；基础表 SELECT 权限仍为 false |
| `/api/v1/platform/reconciliation` 500 | `gcos_app` 无 `reconciliation_case` 基础表权限 | 0042 增加平台上下文 DEFINER reader `gcos_reconciliation_case_list_v2()`；adapter 改为只读调用 |
| `/api/v1/platform/refunds` 500 | 历史夹具 `quote_snapshot_jsonb` 只有 4 个键，`to_status=NULL` 审计行 | 只读适配器把残缺快照降级为 null（不可授权），跳过无权威转换的历史审计；不补造状态/金额 |
| Buyer Cart “not found” | guest 无 tenant_id，无法确定 cart 所属租户 | 0042 server-written `buyer_cart_access` 锚点；客户端不传 tenant/store/amount |

0042 已在隔离库幂等 Up，DEFINER helper 以 `gcos_app` 角色实测可执行；基础表权限仍关闭，证据 `P17_MIGRATION_0042.evidence.log`。

## 证据分层

- `BROWSER_UI`：真实点击/输入与页面文本断言，截图在 `evidence/P17_{buyer,merchant,platform}_*.png`（共 33 张）。
- `API_FROM_BROWSER`：页面内 fetch 产生的请求与状态码，不等同手工 curl 或 API_SETUP。
- `API_SETUP`：仅为 fixture 准备，不计入业务通过数。
- 本轮**不代表**生产验证或商业运营：仍是隔离 PG16、Mock Provider、虚构账号。

```text
BUYER_E2E: PASS
MERCHANT_E2E: PASS
PLATFORM_ADMIN_E2E: PASS
COMMERCIAL_RELEASE: NOT_READY
```
