# D 组 · Phase36 响应式与多端测试报告（Task #11）

- 任务：Phase36+Phase37 / D 组 frontend-lead / TaskList #11
- 生成：2026-12-13
- 证据：Edge headless 1440×900 桌面截图（`evidence/browser-run/*.png`）；源码响应式类名白盒审计（`phase36-frontend-wiring.test.ts` + 人工核对）。

## 1. 响应式实现（源码级）

| 页面/组件 | 响应式手段 | 说明 |
|---|---|---|
| `ConsoleShell` | 侧栏移动折叠（`collapsed` 状态） | 所有商户/平台页共用外壳 |
| 指标卡（`Stat` 等） | `grid gap-4 sm:grid-cols-2 xl:grid-cols-4` | 平台总览、身份、交易等一致 |
| 表格 | `overflow-x-auto`（`DataTable` 容器） | 三方差异面板、ApiTable、SimpleTablePageView 均包裹横向滚动容器 |
| 表单/按钮组 | `flex flex-wrap gap-2/3` | 差异面板租户查询、用量对账单日期窗口、快捷入口 |
| 交易页 | 桌面表格 `hidden md:block` + 移动卡片 `md:hidden`（Phase33 既有） | 未回退 |
| 文本 | 状态、金额、类型在移动端保留文字标签 | 颜色仅辅助 |

本轮新增组件均沿用上述模式：`ReconciliationDifferencesPanel` 的表格列 8 列用 `overflow-x-auto`，查询区 `flex flex-wrap items-end`；`UsageStatementPanel` 日期/指标输入 `flex flex-wrap`，事实区逐项 `flex justify-between`。

## 2. 浏览器实测（桌面视口）

Edge headless 以 1440×900 采集 6 张截图，全部显示完整页面（fullPage）：
- 01/02 对账差异页（未选/已选租户）：侧栏折叠正常、表格横向容器存在、租户输入与查询按钮不溢出。
- 03 平台总览：4 卡栅格 + 最近商户/订单双列（`xl:grid-cols-2`），无硬编码数字。
- 04 身份页：事实字段 flex 布局、徽标换行正常。
- 05 系统运维：NOOP 徽标 + 4 卡栅格。
- 06 用量对账单：Tab 切换、日期输入、NOT_PRICED 徽标。

## 3. 移动端断言

- 无 Playwright 移动端视口截图（本轮以桌面证据为主，移动端以源码类名 + Phase33 既有交易页双布局为准）。所有本轮改动页未引入固定宽度/`whitespace-nowrap` 溢出不可滚的容器：差异表列显式 `whitespace-nowrap` 但父容器 `overflow-x-auto`，可横向滚动。
- 结论：响应式契约保持，未引入新的移动端回归。

## 4. 测试边界声明

浏览器截图在**受控 stub 传输**下采集（无真实后端栈），仅验证 UI 状态机与布局，不代表真实数据渲染。transport 声明见 `evidence/browser-run/browser-evidence.json`。真实多端 E2E 仍需服务编排运行环境，保持 BLOCKED。

## 5. SHA256 证据清单

截图与 JSON 证据哈希见：
- `evidence/browser-run/SHA256SUMS.txt`（6 张 PNG）
- `evidence/browser-run/browser-evidence.json.sha256`
- 源文件哈希见 `00_SOURCE_MANIFEST.sha256`（本轮新增/修改文件已纳入，见同目录追加行）。
