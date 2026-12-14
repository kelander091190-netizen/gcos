# D 组 · Phase36 设计系统与组件契约（Task #11）

- 任务：Phase36+Phase37 / D 组 frontend-lead / TaskList #11
- 生成：2026-12-13
- 范围：非 W3 编辑器（C 组）的商户端/平台端普通页面。技术栈 Next.js 15 App Router + Tailwind，主体布局 `ConsoleShell`。

## 1. 统一组件（复用，不重写）

| 组件 | 路径 | 职责 |
|---|---|---|
| `ResourceState` | `components/ui/ResourceState.tsx` | loading / error / empty / permission-denied 四态统一；错误带 request_id + 重试；禁止空数据冒充。含 `PermissionDeniedState` |
| `AsyncButton` | `components/ui/AsyncButton.tsx` | 写操作 pending 防重复 / 成功反馈 / 失败呈现；写操作不自动重放 |
| `DataTable` / `TableRow` | `components/ui/DataTable.tsx` | 表格与 `overflow-x-auto` 响应式容器 |
| `ApiTable` | `components/domain/ApiTable.tsx` | 纯只读真实 API 表格（useApiList），零示例数据 |
| `SimpleTablePageView` | `components/domain/SimpleTablePageView.tsx` | 配置驱动列表；`REAL_ENDPOINTS` title→路径映射，服务端字段渲染；状态文字化 |
| `CapabilityBadge` / `CapabilityBanner` | `components/ui/Capability.tsx` | 能力状态标识与解除条件；唯一来源 `lib/capability.ts` |
| `PageHeader` / `Card` / `Badge` / `Stat` | `components/ui/primitives.tsx` | 页面标题、卡片、徽标、指标卡 |
| `Tabs` | `components/ui/Tabs.tsx` | 轻量受控/非受控 Tab |

## 2. 能力状态色板（`lib/capability.ts:230-261`）

LIVE / SOURCE_EXTRACTED / DEMO / MOCK_ONLY / NOOP / BLOCKED / UNVERIFIED 七态，各含 dot/text/bg/border Tailwind 类。**当前无任何能力为 LIVE**（COMMERCIAL_RELEASE: NOT_READY）。这次改造涉及的能力口径更新：
- `RECONCILIATION`：账本只读 + 三方差异只读（OBSERVATION_ONLY），差异须显式 tenantId；需人工处置 E2E 后才可升级。
- `BILLING_HISTORY`：仍 BLOCKED（无计费/发票端点），但注明 Phase36 接为未计价用量对账单（NOT_PRICED / monetaryEffect NONE），不命名为账单/支付历史。

## 3. 状态文字化与金额纪律

- `describeStatus()`（`lib/phase33-facts.ts:101`）：五类（成功/处理中/待确认/失败/未知），未登记码落「未知（原始值）」，颜色仅辅助。
- 金额：`displayMinorAmount()` 整数 minor + 显式币种；不同币种不混加；前端不计算最终金额、不推断扣费。三方差异面板中金额列标「期望/实际/差额(minor+币种)」原样展示（`ReconciliationDifferencesPanel.minor()`）。
- 事实标注：身份页 `INTERNAL_SIMULATION / NOT_PERFORMED / NOT_LIVE`；系统运维逐项 NOOP；用量对账单 `NOT_PRICED / monetaryEffect NONE`。

## 4. 响应式

- 侧栏 `ConsoleShell` 移动折叠；指标卡 `sm:grid-cols-2 xl:grid-cols-4`；表格统一 `overflow-x-auto`；余额/币种在移动端保留文字标签。
- 交易页桌面表格 / 移动卡片双布局（Phase33 既有，未回退）。本轮新增的差异面板、用量对账单均含 `overflow-x-auto` 与 flex-wrap。

## 5. 本轮新增/改动组件

| 文件 | 类型 | 说明 |
|---|---|---|
| `components/domain/ReconciliationDifferencesPanel.tsx` | 新增 | 三方差异只读面板；显式租户作用域、四态、OBSERVATION_ONLY |
| `components/domain/UsageStatementPanel.tsx` | 新增 | 未计价用量对账单；NOT_PRICED 标注、查询窗口参数 |
| `app/platform/(console)/page.tsx` | 改 | 平台总览去 mock-data/硬编码/死链，接真实 dashboard |
| `app/platform/(console)/reconciliation/page.tsx` | 改 | 接入差异面板 |
| `app/platform/(console)/settings/feature-flags/page.tsx` | 改 | 仅布尔键可切换 + 理由校验 |
| `app/platform/(console)/system/page.tsx` | 改 | NOOP 逐项标注 |
| `app/dashboard/settings/identity/page.tsx` | 改 | CR-18 事实标注 |
| `app/dashboard/settings/subscription/page.tsx` | 改 | 账单历史→用量对账单 |
| `app/dashboard/page.tsx` | 改 | D-06 欢迎语来自 /auth/me |
| `lib/api-endpoints.ts` / `lib/capability.ts` | 改 | 端点白名单 + 能力口径 |

未编辑任何 C 组 W3 builder/editor 文件，未编辑后端/迁移/测试断言。
