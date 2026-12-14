# C组 W3 现状调查 · 产品架构与实现基线

> 任务：Phase36-37 统一实施 · Task #4「C组W3现状调查」
> 负责人：w3-lead（W3 Product Architect）
> 工作区（唯一来源）：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
> 生成时间：2026-12-13 · 状态：**调查完成（DISCOVERY COMPLETE）**；未进入实施（#10 由 #1 阻塞，待放行）
> 口径：本报告区分「源码已实现」「单元/静态已验证」「真实浏览器已验证」与「未运行/外部阻塞」，不把静态设计或源码搜索冒充完成。

---

## 1. 结论摘要

W3 采用**单一引擎**架构，源码已就位且内部一致：

- 全工作区仅 **1 份前端 Block Registry**、**1 份服务端权威 Registry**、**1 个 Renderer（`SiteRenderer`）**、1 条保存链、1 个 Page Schema（`draft_blocks`）。未发现第二套 Website/Page/Renderer 引擎。
- **54 个 block type** 在「前端 registry / 服务端 registry / 渲染器可渲染集」三处逐项一致（54 = 54 = 54，程序化比对无差异）。
- 编辑器交互（任意深度嵌套、DnD、多选/连续选择、编组、自由定位、对齐辅助线、撤销重做、键盘、Tab 顺序）、响应式 token、模板中心、保存可靠性、预览/发布一致性、版本回滚均有**真实代码路径**，非静态占位。
- **单元/静态证据**：W3 8 个测试文件共 **80 项全部通过**（vitest run）。
- **真实浏览器证据**：Edge headless 对单一公开站渲染器在 desktop/tablet/mobile 三档视口实测，`mode="public"` 与 9 类 block 标记真实出现，无横向溢出；截图 + SHA256 已归档。
- **限制 / 未验证**：本机无 API(`:3102`) 与 PG 服务监听，编辑器保存、发布、模板导入等**写链路无法连真后端做端到端浏览器实测**；本次浏览器验证使用演示站点的本地 demo 投影（页面已标注「演示站点」），属渲染器视角而非真后端数据视角。写链路端到端实测列为 Phase36 收敛（#10）在 API/DB 放行后的必做项。

---

## 2. 单一引擎（_SINGLE_ENGINE）核查

| 维度 | 权威位置 | 数量 | 证据 |
|---|---|---|---|
| 前端 Block Registry | `apps/web/src/lib/w3/registry.ts:89` `BLOCK_SCHEMAS` | 1 | 全 `apps/web/src` 中 `export const BLOCK_SCHEMAS` 仅此 1 处 |
| 服务端权威 Registry | `apps/api/src/website/block-registry.ts:128` `BLOCK_SCHEMAS` | 1 | 全 `apps/api/src` 中仅此 1 处；注释明确 "exactly ONE registry, ONE Page Schema, ONE renderer and ONE save chain" |
| Renderer | `apps/web/src/lib/w3/render.tsx` `SiteRenderer` | 1 | 名含 render/engine 的源文件仅 `render.tsx` 一份；编辑/预览/公开站三场景共用 |
| Page Schema | 一页一棵 `BlockNode` 树（`draft_blocks`） | 1 | `apps/web/src/lib/w3/types.ts:4` |
| 保存链 | `PATCH /website/pages/:pageId/draft` | 1 | `apps/web/src/lib/w3/api.ts:278` `saveDraft()` |

- **W2/W1 由 W3 派生，不另建引擎**：快速建站入口 `apps/web/src/app/dashboard/website/quick/page.tsx` 仅加载真实 `templateGallery()` 并跳转统一 W3 模板/编辑内核；源码注释明确"不自建第二套引擎"。服务端 `WebsiteModule`（`apps/api/src/website/website.module.ts`）只有一个 `WebsiteController`；`website-w2.*.test.ts` 只是对同一控制器的 W2 端点做 tenant 隔离单测，无独立 W2 controller/service 源码文件。
- `docs/internal-readiness/new-ui-backend-integration/retired-old-ui-src/` 是归档文档副本，不在 `apps/web/src` 编译范围，不构成第二引擎。

---

## 3. 组件注册表与渲染器一致性

三处类型集合程序化比对（Python 正则提取）：

```
FE registry: 54   SERVER registry: 54   RENDERED_BLOCK_TYPES: 54（另有 8 个为 rel token 常量，非 block）
FE only: []   SERVER only: []   registry 未被渲染: []
```

- 前端 `registry.ts` 头部注释声明与服务端逐字对齐（54 类型、46 prop key、MAX_DEPTH=4、MAX_BLOCKS=100、7 个 theme token、6 个响应式 token）。
- 门禁测试 `phase27-productization.test.ts:20` 断言 `BLOCK_SCHEMAS.length===54` 且每个类型都在 `RENDERED_BLOCK_TYPES` 中。
- **`BLOCK_SCHEMAS` 与 Renderer 注册一致**：✅ 已验证（静态+单测）。
- 注意：服务端注释仍提到 `apps/web/src/lib/website-blocks.ts` 作为镜像文件，该文件**已不存在**（现为 `lib/w3/registry.ts`），属陈旧注释，不影响运行时，但建议实施阶段清理（跨文件，非本组所有权，已记录）。

---

## 4. 组件真实保存 / 渲染

- 组件属性表单由 `SCHEMA_BY_TYPE` 生成（`Inspector.tsx`），提交走 `updateProps()`（`tree.ts:103`），保存经 `saveDraft(pageId, blocks, themeTokens, baseUpdatedAt)` 提交真实 `{blocks, themeTokens, baseUpdatedAt}`（`api.ts:278`），带服务端版本基线（CAS，缺 `baseUpdatedAt` 会被后端 400）。
- 渲染器 `SiteRenderer` 对未知类型 fail-closed 显示「不支持的区块」（`render.tsx:323`）；非容器不渲染 children；商业组件只读取外部注入的真实商品投影，缺数据显示缺失态，不造假商品/假价格（`render.tsx:692` 起）。
- 组件类型与字段见 `registry.ts`；`dataBindings` 仅限真实 `productId/productIds/fileId/fileIds`；`price/amount/currency` 为客户端禁提交键（`FORBIDDEN_PRICE_KEY_RE`）。
- 单元证据：`phase30-block-runtime.test.ts`（6）、`phase30-commerce-integrity.test.ts`（38）覆盖运行时渲染与商业完整性。

---

## 5. 编辑器交互现状（源码已实现）

| 能力 | 实现位置 | 机制 |
|---|---|---|
| 任意深度嵌套 | `tree.ts:191` `insertNode` / `:230` `moveNode` | 容器判定 + `MAX_DEPTH=4` 深度检查 + 环检测 |
| 插入提示 / 拖放 | `Canvas.tsx:301-311` `onDragOver/onDrop`、`:380` `AlignGuideOverlay` | 落点高亮 + 对齐叠加层 |
| 多选 / 连续选择 | `Canvas.tsx:832`（shift 连续、meta/ctrl 累加）、`tree.ts:435` `rangeSelectionIds` | 可见先序区间，隐藏分支不选 |
| 编组 / 解组 | `tree.ts:312` `groupNodes` / `:367` `ungroupNode` | 同父级编组、深度校验 |
| 自由定位 | `tree.ts:133` `updatePosition`、`render.tsx:283` `positionStyle`、`Canvas.tsx:939` 8px 网格吸附 | 有界 x/y（-100..100）、按设备、渲染器共用 |
| 对齐辅助线 | `Canvas.tsx:149,380,441` `AlignGuideOverlay` / `PositionGuideOverlay` | 实测布局参考线 + 定位吸附线 |
| 撤销/重做 | `session.ts:758-798` UNDO/REDO、`history.past/future` 各上限 60 | 一次不可变树更新=一条历史 |
| 键盘操作 | `EditorApp.tsx:79-155` | Alt+↑↓ 移位、Ctrl/Cmd+Z / Shift+Z、Delete/Backspace 删、Ctrl+D 复制、Ctrl+G 编组、Shift+G 解组、Esc |
| Tab 顺序 | `a11y.ts:66` `auditTabOrder`、`TabOrderAudit.tsx` | 离屏用同一渲染器渲染预览 DOM 后按真实聚焦规则扫描 |

- 单元证据：`phase30-visual-editing.test.ts`（5）覆盖视觉编辑；键盘/交互端到端实测见第 8、9 节限制说明。

---

## 6. 响应式 Tokens 真实参与 Renderer

- `render.tsx:251` `effectiveProps(block, device)` 合并 `align/columns/width/spacing/order`，`visible===false` 隐藏；`columns` 在 mobile 收敛到 1、tablet 到 2（`:262-268`）。
- 安全 token 白名单 `RESPONSIVE_TOKEN_KEYS`（`registry.ts:1121`）与样式 token `STYLE_TOKEN_KEYS`（`:1108`）受服务端校验。
- 视口→设备映射 `responsive.ts` `deviceFromViewportWidth`；公开站 `PublicSiteResponsive.tsx` 监听 `window.innerWidth` 切换 device。
- 单元证据：`phase27-productization.test.ts:31` 验证 responsive 覆盖与 hidden；`phase27` 测试验证 390px→mobile。

---

## 7. 模板中心真实 API

前端 `apps/web/src/app/dashboard/website/templates/page.tsx` 全程调用 `api.*`，无硬编码示例：

| 需求 | 前端调用 | 后端端点 |
|---|---|---|
| 列表（精选/自有） | `templateGallery()` / `listTemplates()` (`api.ts:427,434`) | `GET /website/templates/gallery`、`GET /website/templates` |
| 详情 | `getTemplate(id)` (`api.ts:441`) | `GET /website/templates/:templateId` |
| 预览/导入前校验 | `preflightTemplate()` (`template-view.ts`) | 基于真实详情的本地预检（不改数据） |
| 分类/搜索 | 前端对真实返回按 `category`/关键字过滤（`:68-82`） | —（数据来自真实 API） |
| 应用/导入 | `importTemplate(id, websiteId)` (`api.ts:475`) | `POST /website/templates/:templateId/import`，body 仅 `websiteId` |
| 复制（存为自有） | `saveTemplate({websiteId,name,slug})` (`api.ts:460`) | `POST /website/templates` |
| 版本 | 详情展示 `schema_version`/`version`（`:371`） | `website_template` 行版本字段 |
| 导出 | ⚠️ 端点已在 `api-endpoints.ts:351` 定义（`GET /website/:id/template/export`），但**前端模板中心未接线导出按钮** | `GET /website/:websiteId/template/export` |
| 回滚 | `rollbackSite()` (`api.ts:380`) | `POST /website/:id/rollback` |

- 单元证据：`phase30-template-center.test.ts`（4）覆盖模板中心解析。
- 缺口：模板「导出」前端 UI 未接线（后端端点存在）。列为 Phase36 收敛候选。

---

## 8. 保存可靠性 / 预览与发布一致 / 版本回滚

- 自动保存：`EditorApp.tsx:171-184` 基于 dirty 快照 debounce 触发 `actions.save("auto")`；`session.ts` 保存状态机 `clean/dirty/saving/saved/failed/conflict`，仅 2xx 进入 saved（`:58-59`）。
- 保存失败恢复：`SAVE_FAIL` 保留不可变 inFlight 快照，`SAVE_CONFIRMED` 只确认被服务端接受的快照（`:350-408`）；`baseUpdatedAt` 版本基线防覆盖（P29-FR-001）。
- 单元证据：`phase28-save-reliability.test.ts`（6）、`phase29-save-consistency.test.ts`（9）。
- 预览/发布一致：编辑/预览/公开站共用 `SiteRenderer`（`render.tsx:1-15`）；发布生成不可变 Release 快照，`getReleasePreview()` 只读快照失败即报错不回退 draft（`api.ts:359`）；单元 `phase30-release-preview.test.ts`（5）。
- 版本回滚：`versions/page.tsx` 回滚后复查 `getPublishState` 与 `getPublicWebsite`，比对区块快照一致才提示成功（`:123-175`）；`publish/page.tsx` 提供 publish/unpublish/rollback。
- ⚠️ 上述写链路的**真实浏览器端到端实测未完成**（无 API/DB，见第 9 节）；源码与单测已就位，需 #10 放行后连真后端验证。

---

## 9. 证据与验证方法

### 9.1 单元测试（真实执行）
```
cd apps/web && npx vitest run src/lib/w3/__tests__
Test Files 8 passed (8) · Tests 80 passed (80) · Duration 2.20s
```
覆盖：productization(7)、save-reliability(6)、save-consistency(9)、block-runtime(6)、commerce-integrity(38)、release-preview(5)、template-center(4)、visual-editing(5)。

### 9.2 真实浏览器（Edge headless + playwright-core）
- 脚本：`evidence/w3-investigate-browser.mjs`；报告：`evidence/report.json`
- 目标：`/w/studio-koto`（公开站单一渲染器，演示站点本地投影，页面标注「演示站点」）
- 三档视口：`data-w3-mode="public"` 真实出现；block 标记 `announcement_banner, navbar, hero, feature_grid, product_grid, testimonials, call_to_action, footer`；`h1="为独立创作者打造的品牌视觉系统"`；desktop/tablet/mobile 均 `horizontalOverflow=false`；HTTP 200。
- 截图 + SHA256：
  - `studio-koto-desktop.png` `faade3fde9ec55bb644483c636f14a2580cfe677144240685b279b0d6f36368f`
  - `studio-koto-tablet.png` `24c2abba2200548effd06f00f1436ba8f3708342daddcdbf4290f52627acc427`
  - `studio-koto-mobile.png` `868cf3c9de481839441cbfd11052cab760cd22b9c886eedab012df754cb11f0f`
- 观察：desktop 出现 1 条 404 资源 console error（疑为演示图片/favicon），非渲染器功能错误，实施阶段核实。

### 9.3 关键源码 SHA256
```
08fe7f0e...257d6  apps/web/src/lib/w3/registry.ts
8d243bbb...7ca9d  apps/web/src/lib/w3/render.tsx
ee1c0052...42ce1  apps/web/src/lib/w3/tree.ts
d052fe69...769c5  apps/web/src/lib/w3/session.ts
9a95519c...94d2e  apps/web/src/lib/w3/api.ts
c29f2e49...bb370  apps/web/src/lib/w3/types.ts
06147b39...3851  apps/web/src/components/w3/EditorApp.tsx
18404b01...9bb7  apps/web/src/components/w3/Canvas.tsx
72260929...dfae4  apps/web/src/app/dashboard/website/templates/page.tsx
615dc652...56564  apps/api/src/website/block-registry.ts
b3b20ee1...8895c  apps/api/src/website/website.controller.ts
c894e580...76a6  apps/api/src/website/template.service.ts
```
（完整 64 位哈希见第 9.3 节执行输出；如需逐字节复核可重跑 sha256sum。）

---

## 10. 缺口清单与 Phase36 收敛输入（待 #10 放行）

| # | 缺口 | 类型 | 建议 |
|---|---|---|---|
| G1 | 无 API/PG 服务，保存/发布/模板导入写链路无法端到端浏览器实测 | BLOCKED_EXTERNAL | #1 基线放行后启隔离服务，补真实 tenant 数据流 E2E |
| G2 | 模板中心「导出」UI 未接线（后端端点已存在） | 实现缺口 | 接 `GET /website/:id/template/export` 按钮与下载 |
| G3 | 服务端注释引用已不存在的 `lib/website-blocks.ts` | 陈旧注释 | 更新为 `lib/w3/registry.ts`（跨文件，非本组所有权需协调） |
| G4 | 演示站 1 条 404 资源 console error | 待核实 | 定位并修正演示资源路径 |
| G5 | 编辑器 DnD/键盘/Tab 的真实浏览器交互走查未做（仅源码+单测） | 验证缺口 | #10 阶段用真实浏览器逐项操作取证 |

**本任务边界**：Task #4 为现状调查，已完成；未修改任何 W3 源码，未进入 Task #10 实施（team-lead 指示 #10 由 #1 阻塞，待全项目基线完成后放行）。
