# GCOS Media Frontend Integration Report

## 范围

仅修改 `apps/web/**` 与本目录两份文档；未修改 API、infrastructure、packages 或冻结文件，未执行 git 命令，未新增依赖。所有业务数据来自真实 API，不使用静态演示行。

## 路由与页面

商户 Media：

- `/dashboard/media`：总览卡片、来源拆分、分发质量、14 天 CSS 趋势、待办、归因金额、用量；全零空态。
- `/dashboard/media/channels`：Provider 能力、绑定、健康检查、暂停/恢复/断开确认、状态/scopes/过期时间、Mock 警示。
- `/dashboard/media/assets`：搜索/状态/标签/分页、导入、扫描与审核状态。
- `/dashboard/media/assets/[id]`：元数据、编辑、归档、软删除、版本、审核通过/拒绝。
- `/dashboard/media/distributions`：仅 CLEAN 资产与 CONNECTED 渠道可选、幂等键、计划时间、状态筛选、重试/取消、内部 Mock Worker。
- `/dashboard/media/distributions/[id]`：状态、错误码/消息、result、attempts/logs JSON、重试/取消。
- `/dashboard/media/analytics`：7/14/30 天、总览、渠道/内容对比、质量、来源、异常、刷新。
- `/dashboard/media/growth`：严重度/状态筛选、证据 JSON、确认/行动/忽略、重算。
- `/dashboard/media/leads`：搜索/状态/分页、脱敏列表、明确同意复选框；未同意不提交邮箱/电话。
- `/dashboard/media/leads/[id]`：脱敏详情、时间线、状态/负责人更新、备注。
- `/dashboard/media/attribution`：活动创建/状态流转、追踪链接、订单金额、重算。
- `/dashboard/media/attribution/campaigns/[id]`：服务端活动表现。
- `/dashboard/media/attribution/orders/[orderNo]`：触点、三种归因模型份额、重算。

平台：

- `/platform/outbox`：状态筛选、详情、Worker health/backlog/metrics、run-once、死信重放确认。
- `/platform/sla` 与 `/platform/sla/automation`：规则版本、创建、启停、概览、实例筛选/详情/事件、暂停/恢复/MET/CANCELLED、Worker 健康与 run-once；明确显示 `PENDING_BUSINESS_DECISION` 和 `duration_seconds=null（禁用）`。
- 未虚构平台跨租户 Media 监控页：现有 API 无对应平台读取端点。

## 组件与辅助

- `src/components/media/MediaKit.tsx`：MediaState、StatusBadge、MediaForm、字段、确认按钮、JSON/详情展示、结果反馈。
- `src/components/platform/SlaAutomation.tsx`：SLA 页面复用实现。
- `src/lib/media-api.ts`：复用 `api-client` 的 cookie/no-store/CSRF/错误信封，提供 typed GET/POST/PATCH/DELETE、request_id 解析、查询串、幂等键。
- `src/lib/media-format.ts`：minor→CNY、状态 tone、日期/day、百分比、来源标签、record/items 归一化。
- `src/__tests__/media-helpers.test.ts`：22 项纯辅助测试。

## 每页 API

- 总览：`GET /media/home/overview`。
- 渠道：`GET /media/channels/providers`、`GET/POST /media/channels`、`POST /media/channels/:id/{health-check,pause,resume,disconnect}`。
- 资产：`GET/POST /media/assets`（创建实际为 `POST /media/assets/import`）、`GET/PATCH/DELETE /media/assets/:id`、`POST /media/assets/:id/{archive,versions,review}`。
- 分发：`GET/POST /media/distributions`、`GET /media/distributions/:id`、`POST /media/distributions/:id/{retry,cancel}`、`POST /media/distributions/dispatch`。
- 分析：`GET /media/analytics/{overview,channels,content,quality,anomalies}?days=`、`POST /media/analytics/refresh`。
- 增长：`GET /media/growth/insights`、`POST /media/growth/insights/recompute`、`POST /media/growth/insights/:id/{acknowledge,action,dismiss}`。
- 线索：`GET/POST /media/leads`、`GET/PATCH /media/leads/:id`、`POST /media/leads/:id/notes`。
- 活动/链接：`GET/POST /media/campaigns`、`GET /media/campaigns/:id/performance`、`POST /media/campaigns/:id/status`、`GET/POST /media/tracking-links`。
- 归因：`GET /media/attribution/orders`、`GET/POST /media/attribution/orders/:orderNo[/compute]`。
- Outbox：`GET /platform/ops/outbox`、`GET /platform/ops/outbox/:id`、`GET /platform/ops/outbox/health`、`POST /platform/ops/outbox/worker/run-once`、`POST /platform/ops/outbox/:id/replay`。
- SLA：`GET/POST /platform/ops/sla/rules`、`POST /platform/ops/sla/rules/:code/:version/enabled`、`GET /platform/ops/sla/{summary,instances}`、`GET /platform/ops/sla/instances/:id`、`POST /platform/ops/sla/instances/:id/{pause,resume,complete}`、`GET/POST /platform/ops/sla/worker/{health,run-once}`。

以上 Media 路径浏览器最终由 `media-api` 加 `/api/v1` base。

## 状态、导航与测试

所有页面实现 loading skeleton、真实空态、错误与 request_id/重试、提交禁用、成功反馈、校验提示、破坏性操作确认、响应式 grid、label/aria-label。平台页沿用 ConsoleShell 与平台 cookie；鉴权由既有 middleware/PlatformGuard 执行。

导航仅新增：商户「内容与流量 Media」8 项；平台「Outbox 自动化」「SLA 自动化」。保留原「SLA 超时」入口，并将该路由也升级为真实自动化页面。

验证：tsc 退出 0；vitest 19 files / 248 tests 全通过（新增 22）。详见 `WEB_TEST_REPORT.md`。未运行 next build。

## 后端端点缺口 / 注意

- 没有可读的跨租户平台 Media channel monitor API，因此未创建该子页。
- 创建追踪链接 DTO 使用 `campaign_id + destination_path`，slug 由服务端生成；前端不伪造 slug 或 tracking_url。
- 增长行动/忽略、归因重算使用浏览器 prompt 收集短文本，仍调用真实 API；后续可替换为内联表单以改善键盘体验。
- 未启动 API 做浏览器 E2E；本报告只声明类型检查与单元/源码测试结果。
