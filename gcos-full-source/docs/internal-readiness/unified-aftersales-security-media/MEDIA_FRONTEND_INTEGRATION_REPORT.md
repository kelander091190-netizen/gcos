# MEDIA FRONTEND INTEGRATION REPORT

状态：**未实施（前端无任何 Media 页面/菜单/契约键新增）**

## 1. 基线（真实读取）

- Web：`apps/web`（Next.js）。已有契约表 `apps/web/src/lib/api-endpoints.ts`（如 `:240-241` `platform_ops_tasks_get` / `platform_ops_tasks_id_get`）。
- 平台后台菜单/商户后台菜单当前仅覆盖既有域（Ops/Commercial/Identity 等），无 Media 入口。
- 本轮未修改 `apps/web` 任何文件，未新增路由、菜单、组件或契约键。

## 2. 计划（待后端 Media 模块落地后实施）

1. **契约层**：在 `api-endpoints.ts` 增加 `merchant_media_channels_get`、`merchant_media_assets_get/post`、`merchant_media_distributions_get/post`、`merchant_media_analytics_traffic_get`、`merchant_media_growth_insights_get`、`merchant_media_leads_get/post`、`merchant_media_attribution_get`、`merchant_media_usage_get`、`platform_media_overview_get` 等，键名与后端 operationId 一一对应并加类型测试。
2. **商户后台菜单**：一级「媒体中心」，子项：渠道中心、内容资产、分发中心、流量分析、增长洞察、线索与受众、归因中心、活动中心、用量与账单。
3. **平台后台**：一级「媒体治理」，子项：总览快照、分发失败排查（只读）、渠道强制禁用（需 `platform:media:manage`，按钮按权限位显隐，且以后端 403 为准）。
4. **页面要求**：
   - 所有分析图表标注数据来源（`source: MOCK/WEBHOOK/IMPORT/MANUAL`）与采集时间，Mock 数据显著水印「MOCK」；
   - 状态机按钮按合法迁移启用/禁用，冲突 409 提示刷新；
   - 分页控件限制 1–200/页，非法输入前端拦截 + 后端 400 双保险；
   - 空态区分「无数据」与「无权访问」。
5. **三端一致**：页面字段/状态枚举与 `MEDIA_API_CONTRACT.md`、OpenAPI 生成类型保持一致；E2E 用 Playwright 覆盖商户创建 Mock 渠道→资产→分发→Mock 发布→分析→归因只读。
6. **测试**：组件单测、契约键静态测试、构建/类型检查（`pnpm --filter web typecheck|build`）与无障碍基础检查。

## 3. 结论

前端集成 **NOT_IMPLEMENTED**；设计已与 API 契约对齐，等待后端模块与权限位实现后按以上清单交付。
