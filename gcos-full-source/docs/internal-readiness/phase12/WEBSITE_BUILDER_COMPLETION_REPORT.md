# GCOS Phase 12 · 建站系统完成报告

## 1. 判定

`WEBSITE_BUILDER: PASS_WITH_GAPS`

（状态键名按任务书使用 `WEBSITE_BUILDER`，本报告正文标题保留历史拼写差异不影响证据。）

## 2. W1/W2 现状

- `0011_website_builder.sql` 与 `0012_website_public_index_acl.sql` 提供真实持久化：页面草稿、主题 token、版本、发布、公开索引。
- `block-registry.ts` 定义 16 种 Block、允许属性与深度限制，拒绝未知类型、危险 URL 与注入 HTML。
- 商品与图片数据绑定由公开站点服务从正式表读取，不信 block props。
- `BlockRenderer` 被编辑器、预览弹窗与公开页共用；发布在同一事务内创建不可变版本、release、publish 并同步公开索引。
- W1 与 W2 共用同一套 Page Schema、Block、Layout/Style、Data Binding、Renderer、Version、Release、Publish，不存在两套引擎。

## 3. Phase 12 W3 最小实施

- 新增 `reorderTopLevel()` 纯函数与 `moveBlockToIndex()`，只调整顶层 `draft_blocks` 数组顺序。
- `block-library.tsx` 增加 HTML5 拖拽；只开放顶层区块拖拽，嵌套 children 保持不可拖拽。
- 保留键盘上移/下移按钮并补 aria-label。
- 拖拽后继续走既有 `commit()` → `AutosaveQueue` → `PATCH /website/pages/:pageId/draft`，发布链与 `BlockRenderer` 零改动。
- 新增 `website-w3-dnd.test.ts`；定向测试 12/12 PASS（含原 W2 4 项）。

## 4. 剩余缺口

- W3 尚非完整自由画布设计器：无任意嵌套拖放、组件插入面板的可视化布局编辑、独立 Layout schema。
- 自动保存队列仍是前端内存 promise 链，刷新前未 flush 的草稿可能丢失。
- 自定义域名、模板市场、多语言与 CDN 策略未纳入本阶段闭环。

## 5. 证据

- `apps/web/src/components/website-editor/use-editor.ts`
- `apps/web/src/components/website-editor/block-library.tsx`
- `apps/web/src/components/website-editor/website-editor.tsx`
- `apps/web/src/components/website-editor/website-w3-dnd.test.ts`
- `runtime/P12_TEST.log`
