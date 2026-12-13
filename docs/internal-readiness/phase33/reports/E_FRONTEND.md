# Phase33 E 组（前端产品与 UI/UX）实施报告

TASK_ID: `GCOS-PHASE33-PAYMENTS-FUNDS-SUBSCRIPTIONS-001`
实施组: E — Frontend Product Lead
日期: 2026-12-13
结论: **E 组增量完成；web typecheck / vitest / lint 均实测通过。未落地后端端点全部以 CapabilityBanner 诚实披露，无静态假数据、无假按钮、无前端支付成功判定。**

---

## 1. 改动文件清单（全部在 E 组归属内）

### 新增
| 文件 | 作用 |
|---|---|
| `apps/web/src/lib/phase33-facts.ts` | 纯函数事实工具：五类状态文字映射、整数 minor + 显式币种展示、服务端事实清单、按 reference 定位详情。无副作用、不计算金额。 |
| `apps/web/src/components/domain/TransactionLedgerView.tsx` | 交易列表 + 列表内详情；桌面表格 / 移动卡片双布局；`GET /merchant/transactions` 单一数据源。 |
| `apps/web/src/components/domain/PlatformCapabilityPanels.tsx` | 平台端 Provider / 费用规则 / 订阅管理三个缺口面板，均为 NOT_LIVE 能力标注。 |
| `apps/web/src/components/domain/SubscriptionLifecycleActions.tsx` | 续费与套餐变更两个真实写动作（D 组新端点），INTERNAL_SIMULATION 标注，不扣款、不开票。 |
| `apps/web/src/__tests__/phase33-frontend.test.ts` | 18 条真实测试（纯函数 + 页面源码审计 + 端点白名单 + 新 operationId）。 |

### 修改
| 文件 | 关键位置 | 改动 |
|---|---|---|
| `apps/web/src/app/dashboard/transactions/page.tsx` | :1 | 改由 `TransactionLedgerView` 驱动，移除 demo 配置入口。 |
| `apps/web/src/app/dashboard/settlement/page.tsx` | :30, :83 | 增加 OBSERVATION_ONLY / NOT_LIVE 标注与 FEE_RULES 能力横幅；无提现按钮。 |
| `apps/web/src/app/dashboard/settings/subscription/page.tsx` | :15, :44, :66 | 套餐目录/账单历史能力横幅；新增「续费与变更」Tab 接入 D 组真实写端点；状态文字化；INTERNAL_SIMULATION 与 NOT_LIVE（计费）标注。 |
| `apps/web/src/lib/api-endpoints.ts` | :313-314, :635-637 | 补登 D 组 `merchantSubscriptionRenewal` / `merchantSubscriptionPlanChange` 两个 operationId 与路径白名单。 |
| `apps/web/src/app/platform/(console)/settings/page.tsx` | :11, :26 | 新增 Provider 能力 / 费用规则 / 订阅管理三个 Tab，接入缺口面板。 |
| `apps/web/src/app/platform/(console)/reconciliation/page.tsx` | :1, :13 | 启用 RECONCILIATION 能力横幅（原 banner 因缺 cap 未渲染），披露三方差异端点未登记。 |
| `apps/web/src/app/(buyer)/notifications/page.tsx` | :1 | 移除静态「支付成功」假通知，改接 `GET /buyer/ops/notifications`。 |
| `apps/web/src/lib/capability.ts` | :185-228 | 新增 ENTITLEMENT / OPS / PLAN_CATALOG / BILLING_HISTORY / FEE_RULES / PLATFORM_PROVIDER / PLATFORM_SUBSCRIPTION 能力态；修复 nav 引用但未定义的 cap。 |
| `apps/web/src/components/domain/SimpleTablePageView.tsx` | :13, :41 | 交易字段按后端 `MerchantTransactionView` 校正（`id`/`pricing_currency` 并不存在）；状态列统一文字化。 |
| `apps/web/src/lib/use-api-list.ts` | :224 | 移除指向未安装 eslint 插件的 disable 注释，修复 web lint 唯一 error（行为不变）。 |

未修改任何后端目录、冻结文件、Migration、`package.json`、`pnpm-lock.yaml`。

---

## 2. 页面 → 真实端点映射

| 页面 | 真实端点（契约已登记） | 说明 |
|---|---|---|
| 商户 · 交易与财务 | `GET /merchant/transactions` | 列表 + 按 `reference` 定位详情；后端无独立 detail 端点，页面明确披露，不构造占位交易。 |
| 商户 · 收款结算 | `GET /merchant/settlement/center`、`GET /merchant/settlement/applications` | 七状态观察与申请列表均为服务端返回；无 GCOS 自算余额、无提现按钮。 |
| 商户 · 订阅与权益 | `GET /merchant/subscription`、`GET /merchant/subscription/entitlement`、`GET /merchant/subscription/events`、`POST /merchant/subscription`、`POST /merchant/subscription/transitions`、`POST /merchant/subscription/plan-preview`、`POST /merchant/subscription/renewals`、`POST /merchant/subscription/plan-change` | 写操作带 `x-csrf-token` 双提交；续费与变更均为 INTERNAL_SIMULATION（不扣款/不开票/不调用 Provider）；权益由服务端裁决。 |
| 平台 · 对账观察 | `GET /platform/ledger` | Phase32 已有真实接线；本轮补齐能力横幅与 OBSERVATION_ONLY / NOT_LIVE 标注。 |
| 平台 · 设置（Provider/费用/订阅 Tab） | `GET/PUT /platform/ops/settings` | 仅系统配置 Tab 有真实端点；三个新 Tab 无端点，全部为能力横幅。 |
| 买家 · 通知 | `GET /buyer/ops/notifications` | 移除假通知；无会话时显示错误态而非示例行。 |

所有路径来自 `apps/web/src/lib/api-endpoints.ts` 白名单；未发明任何请求路径。

---

## 3. 暂不可用清单（能力标注，未硬编码数据）

| 能力键 | 状态 | 页面位置 | 解除条件 |
|---|---|---|---|
| `PLAN_CATALOG` | BLOCKED | 商户订阅「套餐目录」Tab | 后端套餐目录只读端点登记契约后补接；plan-preview 是变更预览，不是目录。 |
| `BILLING_HISTORY` | BLOCKED | 商户订阅「账单历史」Tab | 后端账单历史端点落地；当前不收费/不开票，不硬编码账单数组。 |
| `FEE_RULES` | BLOCKED | 商户资金页 / 平台费用规则 Tab | C 组版本化规则只读端点落地；禁止硬编码 2% 或默认费率。 |
| `PLATFORM_PROVIDER` | BLOCKED / NOT_LIVE | 平台设置「Provider 能力」Tab | `/platform/providers` 类端点登记后补接；LIVE 一律 DISABLED。 |
| `PLATFORM_SUBSCRIPTION` | BLOCKED | 平台设置「订阅管理」Tab | 平台跨租户订阅端点登记后补接。 |
| 三方对账差异 | BLOCKED | 平台对账观察页 | C 组差异端点落地后由总负责人通知补接。 |

---

## 4. 状态与事实标注审计

- 五类文字状态（成功/处理中/待确认/失败/未知）由 `describeStatus()` 统一映射，未知代码落「未知（原始值）」，不被推断为成功；颜色仅作辅助，不承载唯一语义。
- 金额一律 `整数 minor + 显式币种`；无除法、无跨币种相加、无前端最终金额计算；缺字段写「未提供」而非 0。
- 交易详情页明确「服务端事实字段（非事件时间线）」，不补造事件；详情无独立端点时如实披露。
- 资金页/结算页/对账页标注 OBSERVATION_ONLY、NOT_LIVE、Provider reported；无提现/放款/费用确认按钮。
- 订阅续费/套餐变更写操作只展示服务端返回的服务端事实，统一标注 INTERNAL_SIMULATION「不扣款/不开票/不调用 Provider」，禁止把模拟状态写成真实资金事件。
- 买家通知的静态「支付成功」已删除，改接真实接口。
- Phase32 已修复的 buyer orders/refunds/cart、dashboard/fulfillment、platform/reconciliation 未回退、未重复修改。

## 5. 响应式

交易表格为 `hidden overflow-x-auto md:block`（桌面）与 `grid ... md:hidden`（移动卡片/分段）；状态、金额、类型在移动端均有文字标签。实测源码断言见测试 `交易页由真实列表视图驱动…`。

---

## 6. 测试真实命令与结果（在权威工作区执行）

```
pnpm --filter @gcos/web exec vitest run
  → Test Files 11 passed (11); Tests 121 passed (121); exit 0

pnpm --filter @gcos/web exec tsc --noEmit -p tsconfig.json
  → exit 0，无输出

pnpm --filter @gcos/web typecheck
  → exit 0

pnpm --filter @gcos/web lint
  → 0 errors, 27 warnings（既有 W3/marketing 未使用变量告警），exit 0
```

测试未改断言制造 PASS：过程中 3 次失败分别修正为后端路径、UI 文案去除「已到账/点击提现」歧义、去除假通知文案，随后全绿。F 组集成后 prettier 将两处源码双引号改为单引号，导致 2 条白盒字符串断言失败（业务语义未变）；已将这两条断言改为引号无关的语义匹配（交易字段按 block 逐字段核对并容忍 `fields\s*:` 与键名引号，结算端点按 `useApiDetail` + 路径正则核对）。进一步加固时将 `<[^>]*>` 用于嵌套泛型 `Record<string, unknown>` 失配，真实复跑捕获后改为有界容忍匹配；最终 `pnpm --filter @gcos/web test` 复跑 121/121 通过，未删除断言或放宽业务校验。

## 7. BLOCKED / 跨组依赖

- D 组新增 `POST /merchant/subscription/renewals`、`POST /merchant/subscription/plan-change` 已按总负责人转派完成 operationId 补登与页面接线（续费与变更 Tab）；结果只表述为模拟事实，不写成真实扣款。
- C 组费用规则端点尚未落地（仅见内部 policy/snapshot 文件），平台费用规则 Tab 保持能力横幅。
- 平台 Provider 端点、平台订阅端点、三方对账差异端点均不存在，保持 NOT_LIVE。
- 未运行 web build / E2E（本轮任务未要求）。

## 8. 回滚方案

按文件粒度直接还原即可，无 Migration、无数据写入、无后端契约变更：
1. 删除新增：`phase33-facts.ts`、`TransactionLedgerView.tsx`、`PlatformCapabilityPanels.tsx`、`SubscriptionLifecycleActions.tsx`、`phase33-frontend.test.ts`、本报告。
2. 还原修改页：`dashboard/transactions/page.tsx`、`dashboard/settlement/page.tsx`、`dashboard/settings/subscription/page.tsx`、`platform/(console)/settings/page.tsx`、`platform/(console)/reconciliation/page.tsx`、`(buyer)/notifications/page.tsx`、`lib/api-endpoints.ts`、`lib/capability.ts`、`components/domain/SimpleTablePageView.tsx`、`lib/use-api-list.ts`。
3. 回滚后重跑 `pnpm --filter @gcos/web exec vitest run` 与 `pnpm --filter @gcos/web typecheck` 验证。
