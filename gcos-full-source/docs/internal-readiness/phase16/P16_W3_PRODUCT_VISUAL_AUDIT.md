# Phase 16 W3 产品完整度与视觉质量独立审计报告

任务：`GCOS-PHASE16-W3-PRODUCT-VISUAL-INDEPENDENT-AUDIT`  
性质：**只读审计 + 证据复核**。未启动/修改服务，未改源码、配置、数据库或截图。  
方法：源码静态核查、注册类型/case 独立计数、PNG SHA-256 复算、Phase 15 证据与报告交叉验证、2 张 PNG 独立目视抽查。  
硬边界：**`COMMERCIAL_RELEASE: NOT_READY`**（`docs/internal-readiness/phase15/PHASE15_GAP_REGISTER.md:22`）。

## 0. 结论摘要

| 项目 | 独立结论 |
| --- | --- |
| 唯一 renderer | **PASS_WITH_GAP**：54 个注册类型全部有 case；case 标签 55 个，含 1 个未注册 dead case。 |
| 产品完整度 | **PARTIAL**：数据绑定、版本/发布/回滚为真实实现；多选、组合/分组、受控自由定位未形成产品级交互。 |
| 视觉质量 | **PASS_WITH_GAPS**：12 张截图存在，SHA-256 全匹配；机器检查 0 横向溢出、0 console error；人工抽查仅 4 张 + 2 张复检，且非像素级 diff。 |
| 响应式 | **PARTIAL**：CSS 网格/断点实现且 3 断点无溢出；但 `props.responsive` 可编辑/可持久化，renderer 未消费。 |
| 键盘 / tab-order | **NOT_PASSED**：无完整审计证据，且源码层面存在不可键盘操作的编辑器路径。 |

## 1. 唯一 renderer 与注册类型覆盖

### 1.1 独立计数

| 来源 | 数量 | 证据 |
| --- | --- | --- |
| 后端注册类型 `schema(...)` | **54** | `apps/api/src/website/block-registry.ts:95-520`；`export const BLOCK_TYPES` 见 `:522` |
| 前端 `BLOCK_SCHEMAS`（16 legacy + 38 W3） | **54** | `apps/web/src/lib/website-blocks.ts:90-435,439-812,822-824` |
| renderer `case '...'` 标签 | **55** | `apps/web/src/components/website-editor/block-renderer.tsx:110-596` |
| 注册类型无 case | **0** | 独立集合比对；与 `apps/web/src/components/website-editor/w3-renderer-coverage.test.ts:16-28` 一致 |
| case 标签不在注册表 | **1：`product_card_w3`** | `apps/web/src/components/website-editor/block-renderer.tsx:452`；对照 `apps/api/src/website/block-registry.ts:95-520` |

Phase 15 声称“注册类型 54，renderer case 55，missing 0”（`docs/internal-readiness/phase15/PHASE15_W3_PRODUCT_COMPLETION_REPORT.md:18-24`）；本次独立复算**数值一致**，但补充发现 1 个 dead case。

### 1.2 覆盖≠视觉等价

- 多个注册类型复用同一 case 分支：`grid`/`columns`（`block-renderer.tsx:345-357`）、`image_gallery`/`portfolio_grid`/`project_showcase`/`artwork_gallery`（`:373-391`）、`product_card_w3`/`product_detail`/`price_display`/`purchase_button`/`product_category`/`checkout_entry`/`order_information`（`:452-469`）、`breadcrumb`/`menu`/`navbar`（`:515-540`）、`testimonials`/`feature_grid`/`statistics`/`pricing_table`（`:541-565`）。
- 未知类型仍落到 `default` 显示“未知区块类型”（`apps/web/src/components/website-editor/block-renderer.tsx:594-596`），但注册类型均被 case 捕获。
- 静态测试只做字符串 unlikely 检查：case 存在、无 `dangerouslySetInnerHTML`/`eval(`/`new Function(`、CSS 类存在（`apps/web/src/components/website-editor/w3-renderer-coverage.test.ts:16-41`），**不验证每个类型的实际视觉输出**。
- 编辑器、预览、公开页共享同一 renderer：`apps/web/src/components/website-editor/preview-consistency.test.ts:15-23`、`apps/web/src/app/w/[slug]/public-website-view.tsx:11-14,85-90`。**未发现第二套渲染路径**。

## 2. 产品完整度

### 2.1 已实现且为真实链路

| 能力 | 实现证据 | 判定 |
| --- | --- | --- |
| 区块库 / 图层树 | `apps/web/src/components/website-editor/block-library.tsx:52-118`；54 类 schema 驱动 | 真实实现 |
| 递归树操作（add/move/duplicate/delete/update） | `apps/web/src/components/website-editor/use-editor.ts:140-230,343-449` | 真实实现，深度上限 4（`:24,159`） |
| 单一 autosave 链 | `apps/web/src/components/website-editor/use-editor.ts:307-323,289-305`；`apps/web/src/lib/autosave-queue.ts` | 真实实现 |
| 数据绑定：商品 | `apps/web/src/components/website-editor/pickers.tsx:60-76,124-152`；价格只读、block 只存 ID | 真实数据，无手输价格 |
| 数据绑定：图片/文件 | `apps/web/src/components/website-editor/pickers.tsx:167-195,278`；仅 `available` + `scan_status='clean'` | 真实数据 |
| 后端绑定复核 | `apps/api/src/website/website.service.ts:845-905,967-1005` | RLS + 发布期复核 |
| 版本/发布/回滚 UI | `apps/web/src/components/website-editor/version-history-dialog.tsx:40-76,114-128`；`apps/web/src/lib/website-api.ts:128-158` | 真实 API；回滚仅上一版 |
| 发布事务 | `apps/api/src/website/website.service.ts:907-1068` | 原子生成 version/release 并切指针 |
| 页面管理/设置/模板导入 | `apps/web/src/components/website-editor/website-editor.tsx:450-479`；`apps/api/src/website/template.service.ts:170-217` | 真实实现 |

### 2.2 未形成产品级交互的缺口

1. **多选块**：编辑器状态只有单个 `selectedId: string | null`（`apps/web/src/components/website-editor/use-editor.ts:252,523`）；图层项用 `aria-selected={b.id === selectedId}`（`apps/web/src/components/website-editor/block-library.tsx:117`），无 `selectedIds` / Shift / Ctrl 多选逻辑。
2. **组合/分组**：存在 container/section/grid/columns 的嵌套与“向容器内添加文本”（`apps/web/src/components/website-editor/block-library.tsx:56-58,135-145`），但**没有把已选多块转换为 group 的动作**；hide/lock/expand 是 ephemeral UI state（`apps/web/src/components/website-editor/use-editor.ts:256-259`），不持久化。
3. **自由定位**：拖拽仅覆盖**顶层**图层项重排，`draggable={topLevel}`（`apps/web/src/components/website-editor/block-library.tsx:72-102`）；测试文件也明确“top-level layer items only”（`apps/web/src/components/website-editor/website-w3-dnd.test.ts:7-10,59-75`）。没有绝对定位、坐标拖拽或画布任意位置放置；CSS 中编辑器区块也无 `position:absolute` 定位数据（相关布局见 `apps/web/src/app/globals.css:1394-1448`）。
4. **响应式 token 未渲染**：属性面板可编辑 `desktop/tablet/mobile` 的 `columns`、`align`（`apps/web/src/components/website-editor/properties-panel.tsx:304-339`），后端允许 `props.responsive`（`apps/api/src/website/block-registry.ts:708-720,864`），但 renderer 全文件不读取 `props.responsive`；因此 token 被保存却不改变输出。
5. **视觉策略限制**：未启用严格像素 diff，仅 DOM 指标 + PNG SHA-256 + 人工评审（`docs/internal-readiness/phase15/runtime/P15_W3_VISUAL_12.evidence.json` 的 `diff_policy`；`docs/internal-readiness/phase15/PHASE15_W3_12_BASELINE_VISUAL_REPORT.md:50-51`）。

上述缺口与 Phase 15 自登记一致：`docs/internal-readiness/phase15/PHASE15_W3_PRODUCT_COMPLETION_REPORT.md:47-51`、`docs/internal-readiness/phase15/PHASE15_GAP_REGISTER.md:8-10`。

## 3. 视觉质量与 12 组基线真实性

### 3.1 证据存在性

- 报告存在：`docs/internal-readiness/phase15/PHASE15_W3_12_BASELINE_VISUAL_REPORT.md:1-59`。
- runtime 证据存在：`docs/internal-readiness/phase15/runtime/P15_W3_VISUAL_12.evidence.json`、`docs/internal-readiness/phase15/runtime/P15_W3_HUMAN_REVIEW.json`、`docs/internal-readiness/phase15/runtime/P15_W3_VISUAL_12.mjs`。
- 12 张 PNG 存在：`docs/internal-readiness/phase15/runtime/w3-12-baseline/{portfolio,digital_store,service_studio,brand_landing}-{desktop,tablet,mobile}.png`。
- 独立复算：12 张 PNG 的 `sha256sum` 与 evidence 中每条 `sha256` **全部一致**；文件大小也与 evidence 的 `bytes` 一致。

### 3.2 机器检查真实性

- evidence 记录 `capture_count:12`、`console_errors: []`、`status: PASS`，每张 `horizontal_overflow:false`（`docs/internal-readiness/phase15/runtime/P15_W3_VISUAL_12.evidence.json:22-23,254,263`）。
- 捕获脚本真实执行 Edge headless CDP、设置 1440/768/390 三种视口、记录 DOM 宽高、`.wb-block` 数、交互元素数与 SHA-256（`docs/internal-readiness/phase15/runtime/P15_W3_VISUAL_12.mjs:87-106,110-128,146`）。
- 独立目视抽查 2 张：`portfolio-desktop.png` 与 `digital_store-mobile.png` 均可见 header、hero、CTA、内容 section、footer；**未出现“未知区块类型”、重叠、裁切或横向溢出**。这与人工复核记录一致（`docs/internal-readiness/phase15/runtime/P15_W3_HUMAN_REVIEW.json:4-24`）。
- 注意口径差异：视觉报告表格写每模板块数 4（`docs/internal-readiness/phase15/PHASE15_W3_12_BASELINE_VISUAL_REPORT.md:10-15`），evidence 实际记录 portfolio/digital_store/service_studio 为 5、brand_landing 为 6（同 JSON `captures[].blocks`）。报告表格数字已过时，不影响“块数 > 0”判定，但属文档不一致。

### 3.3 PASS_WITH_GAPS 的真实性

- “机器 12/12 PASS”属实；“人工复核”仅覆盖 4 张代表性截图（`docs/internal-readiness/phase15/runtime/P15_W3_HUMAN_REVIEW.json:26`），最终重建后复检 2 张（同文件 `:33-47`）；**不是 12/12 人工逐张审阅**。
- 视觉报告明确 gap：tab-order 未审计、无严格像素 diff（`docs/internal-readiness/phase15/PHASE15_W3_12_BASELINE_VISUAL_REPORT.md:48-51`）。
- 判定：`W3_VISUAL_QUALITY: PASS_WITH_GAPS` **可信但范围有限**；不得外推为“全像素回归通过”或“可访问性通过”。

## 4. 响应式体验

- 编辑器设备切换仅改变预览视口宽度：`apps/web/src/components/website-editor/website-editor.tsx:267,367-375`，并明示“切换设备仅改变预览视口，不修改网站数据”（`:371`）。
- W3 布局原语：`apps/web/src/app/globals.css:1473-1484`，包括 `.wb-w3-grid`（`display:grid; min-width:0`）、`.wb-w3-cards`（`repeat(auto-fit, minmax(min(100%, 220px), 1fr))`）、`.wb-w3-logo-wall`（`flex-wrap:wrap`）；`box-sizing:border-box` 由测试断言（`apps/web/src/components/website-editor/w3-renderer-coverage.test.ts:36-41`）。
- 断点/自适应：Web 全局 `@media (max-width:860px)`、`(max-width:480px)` 等见 `apps/web/src/app/globals.css:1581-1586,1639-1644`；公开站点图片限制 `max-width:100%`（`:1614`）。
- 实证：3 个断点 × 4 模板共 12 次捕获，`horizontal_overflow:false`，视口 1440/768/390（`docs/internal-readiness/phase15/runtime/P15_W3_VISUAL_12.evidence.json:5-20,24-252`）。
- 缺口：响应式 token 保存后未参与渲染（见 2.2-4）；公开页导航使用 inline flex 样式（`apps/web/src/app/w/[slug]/public-website-view.tsx:58-83`），未见针对窄屏的专门折叠策略；本阶段仅在 390px 下确认无溢出，未做 320px 等更窄视口验证。

## 5. 可操作性 / 键盘 tab-order 审计

**总判定：未覆盖，不能标 PASS。**

### 5.1 证据层缺口

- Phase 15 明确写“完整键盘 tab-order 审计未执行”（`docs/internal-readiness/phase15/PHASE15_W3_12_BASELINE_VISUAL_REPORT.md:50`；`docs/internal-readiness/phase15/runtime/P15_W3_HUMAN_REVIEW.json:32`；`docs/internal-readiness/phase15/PHASE15_GAP_REGISTER.md:9`）。
- 捕获脚本只统计 `a,button,input,select,textarea` 数量（`docs/internal-readiness/phase15/runtime/P15_W3_VISUAL_12.mjs:115`），没有按 Tab 键遍历、记录焦点顺序或焦点可见性。

### 5.2 源码层未覆盖项（本次独立发现）

| 未覆盖项 | 证据 | 影响 |
| --- | --- | --- |
| 画布区块选择只能鼠标点击：wrapper 是 `div` + `onClick`，无 `tabIndex`/`role`/键盘 handler | `apps/web/src/components/website-editor/block-renderer.tsx:92-103` | 键盘用户无法在画布中选中区块 |
| 插入槽虽是 `role="button" tabIndex={0}`，但 `onKeyDown` 只处理 Escape，不处理 Enter/Space 插入或重排 | `apps/web/src/components/website-editor/canvas-drop-zone.tsx:45-64` | 键盘无法完成拖放等价操作 |
| 图层项支持 Alt+↑/↓ 移动（`apps/web/src/components/website-editor/block-library.tsx:104-118`），但没有 Shift/Ctrl 多选，也没有把焦点顺序与画布顺序一致性做成测试 | 同文件；`apps/web/src/components/website-editor/use-editor.ts:252` | 多选/组合与 tab 顺序均无证据 |
| 公开页 CTA/导航是真实 `<a>`（`apps/web/src/components/website-editor/block-renderer.tsx:136-138,398-400`；`apps/web/src/app/w/[slug]/public-website-view.tsx:64-81`），且有全局 `:focus-visible` 样式（`apps/web/src/app/globals.css:233-240`），但没有实际 Tab 顺序证据 | 上述文件 | 只能证明“可聚焦”，不能证明“顺序正确” |
| 设备切换按钮只有 `title` 与图形符号，无 `aria-label`/`aria-pressed` | `apps/web/src/components/website-editor/editor-toolbar.tsx:86-96` | 辅助技术无法可靠识别当前断点 |
| 通用 Modal 无 `aria-modal`、无焦点捕获、无 Escape 关闭 | `apps/web/src/components/merchant-ui.tsx:231-264` | 焦点可能逸出对话框；版本历史对话框同样只有 `role="dialog"`（`apps/web/src/components/website-editor/version-history-dialog.tsx:79-85`） |

### 5.3 建议但本次未执行

需在隔离环境用真实键盘遍历编辑器三栏（图层树 → 画布 → 属性面板 → 工具栏/弹窗）与公开页（导航 → CTA → footer 链接），记录 DOM 焦点序列、可见焦点环、Esc/Enter/Space 行为，并把结果作为 P16 新证据。本次只读审计不生成运行证据。

## 6. 最终判定

```text
SINGLE_RENDERER_COVERAGE: PASS_WITH_GAP (54/54 registered, 1 dead case)
W3_PRODUCT_COMPLETION: PARTIAL
W3_VISUAL_QUALITY: PASS_WITH_GAPS (12/12 machine PASS, 4+2 human samples)
W3_RESPONSIVE: PARTIAL
W3_KEYBOARD_TAB_ORDER: NOT_AUDITED / NOT_PASSED
COMMERCIAL_RELEASE: NOT_READY
```
