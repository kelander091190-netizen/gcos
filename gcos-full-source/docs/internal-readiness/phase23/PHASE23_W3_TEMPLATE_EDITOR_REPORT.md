# Phase 23 W3 模板中心与编辑器报告

## 结果

`W3_TEMPLATE_EDITOR: PASS_WITH_GAPS`

## 真实增量

- `TemplateService.listGallery()` 在租户 RLS 下读取 `website_template`，调用 `evaluateGalleryCandidate()`，只输出 `id/name/slug/schema_version`。
- 新增 `GET /api/v1/website/templates/gallery`。
- 修复 `ImportRegisteredTemplateDto.templateId` 必须为可选的契约缺陷；服务端仍只信任 URL 路径参数。

## 运行态证据

- 模板保存：201，模板 ID `01M9D9HQQD55HMNMX95N8RJ1Y5`，slug `phase23-fictional-template`。
- 精选列表：200，返回 1 条，仅包含公开安全字段，无 `tenant_id`、无 raw body。
- 首次模板导入：400，暴露真实 DTO 缺陷；修复并重建后再次导入：201。
- W3 发布页：浏览器 PASS，显示真实标题与真实商品卡。
- 草稿保存与发布：200/201，发布页公开 API 200。

## 仍缺证据

- 任意嵌套层级拖放、对齐参考线、多选/组合、Tab 顺序在浏览器中未逐项重跑；Phase 17/18 有历史证据，本阶段不重复宣称。
- 模板导入后只验证接口成功，未做完整“导入新站 → 编辑 → 发布 → 公开展示”的独立新站 E2E。

## 判定

模板中心 API 与核心发布链已真实闭环；高级编辑器完整能力仍为历史/源码证据，本阶段不升级为完整产品级验收。
