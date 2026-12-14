# Phase 24 W3 建站产品化报告

任务：`GCOS-PHASE24-COMMERCIAL-CLOSURE-AND-PERSISTENCE-001` · 工作流 D

## 结果

`W3_PRODUCTIZATION: PASS_WITH_GAPS`

## 模板中心

- `apps/api/src/website/template.service.ts` 新增 `get(userId, tenantId, templateId)`：校验 ULID、在 tenant RLS 下读取 `website_template`、验证模板 hash，返回带 body 的安全模板视图。
- `apps/api/src/website/website.controller.ts` 新增 `GET /website/templates/:templateId`，放在 import 路由之前避免路径冲突。
- `listGallery()` 与 `GET /website/templates/gallery` 继承 Phase23 的公开安全投影，不返回内部 tenant/store ID。
- 修复 `ImportRegisteredTemplateDto.templateId` 被错误标为必填的问题（Phase23 继承，`import-registered-template.dto.test.ts` 回归覆盖）。

运行证据：

```text
E2E_15_template_gallery  200
E2E_15_template_detail   200
E2E_15_w3_public         200
```

## 编辑器内核

- 复用现有唯一 Website / Page / Block / Renderer / Version / Release / Publish 内核，未建立第二套运行时，未引入 React 18 / Vite 作为正式运行时。
- Phase23 真实浏览器证据：W3 发布站、公开店铺、商品详情、Checkout 4/4 PASS。
- 保存草稿、发布、公开访问在 Phase23 已完成；模板保存/精选/导入 PASS。

## 本阶段缺口

- 任意嵌套层级拖放、对齐参考线、响应式 Token 实际参与渲染、键盘 Tab 顺序没有在 Phase24 重新执行完整浏览器矩阵；沿用 Phase17/18 单元测试与静态证据，不升级为新的 `BROWSER_E2E_PASS`。
- 模板导入 → 编辑 → 发布的全链在 Phase24 只验证了 gallery/detail/public page 三段，导入与编辑来自 Phase23 继承证据。
- 模板版本与元数据已有结构，但未做跨版本回滚的新 E2E。

## 证据

- `runtime/P24_E2E_RESULTS.json`
- `docs/internal-readiness/phase23/runtime/P23_BROWSER_E2E_FINAL.json`
- `docs/internal-readiness/phase23/PHASE23_W3_TEMPLATE_EDITOR_REPORT.md`
