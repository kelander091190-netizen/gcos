# Phase 15 W3 产品级编辑器完善报告

工作包：`P0-C`  
结论：`PASS_WITH_GAPS`

## 1. 架构边界

W3 继续沿用与 Phase 13 一致的统一建站内核：

- Website / Page / Block / Version / Release / Publish 单一模型。
- 一个 Block Registry、一个 Renderer、一个 AutosaveQueue、一个 Version/Release/Publish 链路。
- 未建立第二套建站引擎，未为模板或可视化编辑引入独立渲染路径。

## 2. 本阶段实际修复

### 2.1 注册类型渲染覆盖

问题：后端注册 54 类块，但共享 renderer 只覆盖 legacy 16 类，W3 模板出现“未知区块类型”。

修复：

- 在 `apps/web/src/components/website-editor/block-renderer.tsx` 的同一 renderer 内补齐 W3 类型 case。
- 覆盖 section、grid、columns、spacer、heading、rich_text、image_gallery、portfolio_grid、project_showcase、artwork_gallery、video、icon、badge、quote、accordion、tabs、product_grid、service_card、service_package、creator_profile、testimonials、feature_grid、statistics、pricing_table、call_to_action、announcement_banner、logo_wall 等类型。
- 当前静态统计：注册类型 54，renderer case 55，missing 0。

### 2.2 布局原语样式

在 `apps/web/src/app/globals.css` 新增 `.wb-w3-section`、`.wb-w3-grid`、`.wb-w3-spacer`、`.wb-w3-cards`、`.wb-w3-card` 等布局原语，使用 `box-sizing: border-box` 与自适应网格，避免 390px 下横向溢出。

### 2.3 回归测试

新增 `apps/web/src/components/website-editor/w3-renderer-coverage.test.ts`：

1. 所有注册块类型必须有 renderer case。
2. renderer 不得包含 `dangerouslySetInnerHTML`、`eval(`、`new Function(`。
3. W3 布局原语 CSS 必须存在且不引入横向溢出。

该测试 3/3 PASS，并纳入全量 Gate。

## 3. 已支持能力

- 统一块 Schema 与前后端注册表一致。
- Grid / Flex / Container / 嵌套区块与响应式 token 由统一 renderer 处理。
- 发布站点可通过既有 Version/Release/Publish 链路生成公开页面。
- 四类模板在 3 种断点下均完成视觉验收，0 横向溢出、0 console error。

## 4. 未关闭缺口

- 多选块、块组合/分组、受控自由定位尚未形成完整产品级交互验收。
- 完整键盘 tab-order 与可访问性审计尚未执行。
- 视觉回归未使用严格像素 diff，以 DOM 指标 + PNG SHA-256 + 人工评审作为本阶段证据。

## 5. 判定

```text
W3_PRODUCT_COMPLETION: PASS_WITH_GAPS
SINGLE_ENGINE_INVARIANT: PASS
INJECTION_SINK_SCAN: PASS
```

证据：`apps/web/src/components/website-editor/block-renderer.tsx`、`apps/web/src/components/website-editor/w3-renderer-coverage.test.ts`、`apps/web/src/app/globals.css`、`runtime/P15_W3_VISUAL_12.evidence.json`、`runtime/P15_W3_HUMAN_REVIEW.json`。
