# PHASE33 UI 页面清单

TASK_ID: `GCOS-PHASE33-PAYMENTS-FUNDS-SUBSCRIPTIONS-001`
实读: `apps/web/src/app` 共 86 个 page.tsx；支付商业域 13 个（实施后以 E 组核对为准）。
风格: 新版 ConsoleShell/Tailwind 后台；配置驱动（SimpleTablePageView + use-real-list + api-endpoints），非旧式后台。

## 1. 商户端（Merchant Console）

| 任务书目标页 | 现有页面 | 真实端点 | 状态 |
|---|---|---|---|
| 交易记录 Transactions | `/dashboard/transactions` | `/merchant/transactions` | 现有配置驱动，E 组复核 |
| 交易详情 | 【P33 E 组补】 | `/merchant/transactions` 进入详情 | 待接线 |
| 退款记录 | `/dashboard/refunds` | `/merchant/refunds` | 现有 |
| 退款详情 | 同上（详情交互） | `/merchant/refunds/:refundId` | 现有 |
| 争议记录 | `/dashboard/disputes` | `/merchant/ops/disputes` | 现有 |
| 订阅/当前套餐 | `/dashboard/settings/subscription` | `/merchant/subscription` | 现有 |
| 套餐目录 | 【P33 E 组补】 | plan catalog | 未落地用能力标注 |
| 账单历史 | 【P33 E 组补】 | `/merchant/subscription/bill` | D 组扩展后接 |
| 权益与使用量 | `/dashboard/settings/subscription` 内含 | `/merchant/subscription/entitlement` `/merchant/usage` | 现有 |
| 资金观察中心 | `/dashboard/settlement` | `/merchant/settlement/center` | 现有（观察标注） |
| 费用明细 | 【P33 E 组补】 | 费用快照端点（C 组） | 待接线 |
| Provider 状态 | `/dashboard/settings/provider` | `/merchant/provider-account/*` | 现有（LIVE 未启用标注） |

## 2. 平台端（Platform Admin）

| 任务书目标页 | 现有页面 | 真实端点 | 状态 |
|---|---|---|---|
| 支付运营总览 | 【核对】 | `/platform/financial-observation` | 部分 |
| Provider 管理 | 【P33 E 组补】 | Provider 能力端点 | 待接线 |
| 退款管理 | `/platform/(console)/refunds` | `/platform/refunds/` + decision/review/submit | 现有 |
| 争议管理 | `/platform/(console)/disputes` + `[id]` | `/platform/ops/disputes/*` | 现有 |
| 资金观察 | `/platform/financial-observation`（API） | `/platform/financial-observation` | 现有 |
| 对账管理 | `/platform/(console)/reconciliation` | `/platform/reconciliation`（真实，Phase32 修复） | 现有 |
| 对账差异处理 | 【P33 C 组端点 + E 组接】 | `/platform/reconciliation/differences` | 待接线 |
| 费用规则管理 | 【P33 C 组端点 + E 组接】 | `/platform/fee-policies` | 待接线 |
| 套餐/订阅管理 | 【P33 E 组补】 | subscription 管理端点 | 待接线 |

## 3. 买家端（Buyer，相关）

| 页面 | 端点 | 状态 |
|---|---|---|
| `/(buyer)/pay/[orderNo]` | 订单支付 | 现有 |
| `/(buyer)/pay/[orderNo]/dispute` | 争议申请 | 现有 |
| `/(buyer)/refunds` | 退款查询（凭单号，后端无列表端点——不伪造） | 现有；C 组新增列表端点后可增强 |

## 4. UI 数据真实性纪律（E 组核对项）
- 状态用文字标注（成功/处理中/待确认/失败/未知/取消/过期/需人工/不可用），不只靠颜色。
- 每页区分：真实持久化 / SANDBOX / MOCK / Provider 未接入 / 暂不可用（能力横幅 CapabilityBanner）。
- 金额带币种，不同币种不混加；不显示 GCOS 钱包/提现/未经 Provider 确认的到账。
- 无假按钮：按钮有真实后端动作或明确不可用原因。
- 响应式：移动端交易表格转卡片/分段布局。
- 前端不判支付成功、不算最终金额、不绕过后端权益。

## 5. Phase32 已修复（不重复）
buyer /orders、/order/[orderNo]、/refunds、/cart/[cartId]、dashboard/fulfillment/[orderNo]、platform/reconciliation 六处假数据缺口已闭合。注意：Phase25 截图中的紫色侧栏是旧后台，不能作为新版 UI 证据。
