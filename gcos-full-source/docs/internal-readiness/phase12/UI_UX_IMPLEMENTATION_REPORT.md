# GCOS Phase 12 · UI/UX 实际改版报告

## 1. 判定

`UI_UX: PASS_WITH_GAPS`

## 2. 设计系统落地

`apps/web/src/app/globals.css` 已按 Phase 11 蓝图扩展并规范化：

- 品牌色阶、语义色（blue/mint/amber/red）、中性色、ink-0…ink-5；
- 12–56px 字号、4px 基准间距、sm/md/lg/xl 圆角、card/lift/platform 阴影；
- 120/200/250ms 动效与 `--focus-ring`；
- xs480 / sm640 / md860 / lg1024 / xl1280 断点别名，旧断点全部保留；
- 统一 `:focus-visible`、reduced-motion、empty/loading/error 与 skeleton 基元。

## 3. 三套 Shell

- 官网/买家端：品牌优先、公开店铺卡片网格、新增搜索筛选、退款与通知入口、`.buyer-mobile-nav` 移动端底部导航。
- 商户后台：浅色工作台、紫色主视觉、Provider 状态只读页、统一表单/卡片/表格语言。
- 平台后台：深色侧栏、冷蓝焦点、紧凑数据视图、系统状态只读页，保留信息密度与证据导向。

## 4. 组件与状态

- 新增 `.store-filter` / `.store-filter-row`、`.notification-list` / `.notification-item`，均使用既有 token。
- 空状态明确“未启用 / 无数据 / 需权限 / 暂无消息”，不填演示数字。
- 错误状态使用既有 `AsyncError`，加载状态使用 `AsyncLoading` 与 spinner/skeleton。
- 表单错误靠近字段；状态徽标带文字，不只靠颜色。

## 5. 未达成项

- 结算中心七状态分栏尚未完整落地。
- 三套 Shell 尚未做像素级截图与可访问性自动化（键盘路径、屏幕阅读器、减弱动画）全量验收。
- 商户/平台后台部分旧页面仍保留历史布局，尚未全面迁移到新组件基元。

## 6. 证据

- `apps/web/src/app/globals.css`
- `apps/web/src/components/buyer-shell.tsx`
- `apps/web/src/app/s/[slug]/page.tsx`
- `apps/web/src/app/refunds/page.tsx`
- `apps/web/src/app/notifications/page.tsx`
- `apps/web/src/app/dashboard/settings/provider/page.tsx`
- `apps/web/src/app/platform/system/page.tsx`
- `runtime/P12_WEB_BUILD.log`
