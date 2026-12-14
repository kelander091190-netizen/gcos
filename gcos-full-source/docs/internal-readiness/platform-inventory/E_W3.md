# E_W3 — W1/W2/W3 统一建站系统盘点

- 任务：`GCOS-PLATFORM-INTEGRATION-AND-CAPABILITY-CLOSURE-001` 全平台盘点 · W1/W2/W3 统一建站系统板块
- 负责人：w3-lead（Architecture / W3 Product Architect）
- 性质：**只读盘点**，未修改任何源码 / Migration / DB / 配置
- 唯一权威源：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
- 基线 HEAD：`1d5b58cda4935b05a58b68177f8ff899f2429ff7`（team-lead 提供；E 盘工作区非 git 仓库，`git rev-parse` 不可用，按 team-lead 基线口径引用，本轮未做任何提交）
- 状态口径：**已实现**＝源码路径+行为完整；**部分**＝源码存在但有明确缺口/降级/未接线；**缺失**＝全库 0 命中或仅静态占位。SKIP / Mock / InMemory / INTERNAL_SIMULATION / NOT_LIVE 不计"已实现"。

---

## 1. 统一内核现状（`_SINGLE_ENGINE`）

> 结论：**成立**。全工作区 1 套前端 registry、1 套服务端权威 registry、1 个 `SiteRenderer`、1 条保存链、1 套 Version/Release/Publish 模型；未发现第二套独立渲染内核。

| 内核要素 | 状态 | 证据路径:行号 |
|---|---|---|
| Website/Page 单一模型 | 已实现 | `apps/api/src/website/website.controller.ts:63 GET /website`、`:79 PATCH/:id`、`:97 GET/:id/pages`、`:122 GET pages/:id`、`:129 PATCH pages/:id/draft`；前端 `apps/web/src/lib/w3/types.ts`（PageDoc/BlockNode） |
| Block 单一权威 registry | 已实现 | 服务端 `apps/api/src/website/block-registry.ts:126 BLOCK_SCHEMAS`（权威）；前端 `apps/web/src/lib/w3/registry.ts:89`（脚本派生的本地副本，`:5-23` 注释明确来源=server 文件） |
| Renderer 单一 | 已实现 | `apps/web/src/lib/w3/render.tsx:1662 SiteRenderer`、`:1680 data-w3-mode={ctx.mode}`、`:102 RenderContext.mode='edit'\|'preview'\|'public'`；文件头 `:5-7` 明示编辑器/预览/公开站三处复用同一渲染器 |
| Version 单一 | 已实现 | `website_version` 表；`apps/api/src/website/website.service.ts:196-202` 从不可变 version 读 blocks；发布快照来自 version |
| Release 不可变 | 已实现 | `apps/api/src/website/public-website.service.ts:155-166` 只读 `website_release` 快照、`:24-26` 只取 current release；前端 `apps/web/src/lib/w3/release-view.ts:44-47`（`ReleasePreview.immutable`、blocks 来自 website_version 非 draft） |
| Publish 单一 | 已实现 | `website.controller.ts:142 GET/:id/publish`、`:191 releases/:id/preview`、`:200 GET/:id/releases`；`api.ts:332 getPublishState/:339 publishSite/:344 unpublishSite/:349 listReleases/:360 getReleasePreview/:380 rollbackSite` |
| W2 由 W3 模板派生 | 已实现 | `apps/api/src/website/website.service.ts:687-705`（"W2 templates"段，从现有 tenant-scoped client 组装模板视图、theme、pageOrder）；`website-w2.controller.test.ts:9` 注释"every W2 endpoint MUST take tenant/user"；前端共享 `lib/w3/` 一套 renderer |
| 第二套渲染内核 | 缺失（不存在） | 全 `apps/web/src` 仅 `render.tsx` 一处 `export function SiteRenderer`；`PublicSite.tsx:148` 与 `Canvas.tsx:7` 均引用它；无第二 renderer 定义 |

---

## 2. Block Registry 一致性 + 商品数据真实性

| 检查项 | 状态 | 证据路径:行号 / 结论 |
|---|---|---|
| Block 类型数量一致性 | 已实现 | 前端 `registry.ts:89 BLOCK_SCHEMAS`、`type:` 条目计数 **54**；`:1011 BLOCK_TYPES`；`:1093-1095 MAX_BLOCKS=100/MAX_DEPTH=4`；门禁 `apps/web/src/lib/w3/__tests__/phase27-productization.test.ts:25-30`：`expect(BLOCK_SCHEMAS).toHaveLength(54)`且 `RENDERED_BLOCK_TYPES` 无缺失（54=54）。服务端权威 `block-registry.ts:126` 用 `schema('type',…)` 形式，文件头 `:125-130` 声明前端为脚本派生副本 |
| Schema/默认值/字段 | 已实现 | `registry.ts:72-88 BlockSchema/BlockFieldSchema`；`block-registry.ts` `schema(...defaults, fields, dataBindings, opts)` 结构（如 `:134 container`）；服务端权威、前端只读派生 |
| 渲染器注册一致性 | 已实现 | `render.tsx:33 RENDERED_BLOCK_TYPES` 与 `registry.ts` 由 phase27 测试程序化对齐（缺一即失败） |
| 响应式行为注册 | 已实现 | `registry.ts` schema 字段含响应式 token；`responsive.ts:10-20 VIEWPORT_BREAKPOINT`（mobile≤640/tablet≤1024）；render 按 device 解析 token；phase27 测试 `:44-50`（desktop columns=3 / mobile columns=1、align=center、hidden=true） |
| **商品卡片是否读真实商品数据** | 已实现（真实优先，非固定假数据） | `apps/web/src/lib/w3/useProducts.ts:1-60`：`listProducts()` 真实接口 → `toSiteProduct()`；三态 `live/demo/unavailable`，"接口失败不回落演示数据"；`render.tsx:1238` 商品卡片按 `props.productId` 取 `ctx.products[p.productId]`；`:480-589` 渲染 priceLabel/imageUrl/title/status/isDemo；结算 URL `:173-181` 为真实路由 `/checkout/{storeSlug}/{productId}`（不用已废弃 `/checkout`）；商品绑定声明在 registry 的 `dataBindings`（`:1018-1019 BOUND_BLOCK_TYPES`） |
| demo 商品边界 | 部分（明确标注） | 仅 `source==='demo'` 时用 `DEMO_PRODUCTS`（`useProducts.ts:42-44`），`render.tsx:541,589` 出"演示"角标；live 会话不注入假数据 |

---

## 3. W3 编辑器能力逐项盘点

> 说明：能力在 `EditorApp.tsx`（快捷键/会话）、`Canvas.tsx`（画布拖放/定位/辅助线）、`Inspector.tsx`（属性/响应式面板）、`LeftPanels.tsx`（模板/页面/区块）、`TopBar.tsx`（设备预览/保存/发布/版本）分区实现，底层统一在 `lib/w3/{tree,session,responsive,a11y,render}`。

| # | 能力 | 状态 | 证据路径:行号 |
|---|---|---|---|
| 1 | 模板选择 | 已实现 | `LeftPanels.tsx:70 templates tab/:100 TemplatesPanel`；`templates/page.tsx:23 gallery\|own scope` |
| 2 | 模板中心（真实 API） | 已实现 | `templates/page.tsx:37-44`（`api.templateGallery()` + own + sites）、`:69-82` 分类/搜索过滤、`:16-18` 注释 tenant 由后端 RLS 推导 |
| 3 | 模板导入/详情/预检 | 已实现 | `templates/page.tsx:96-107 applyTemplate→api.importTemplate`、`:358 detail`、`:395 Modal`、`:451 confirm-import`；`template-view.ts:139 parseTemplateSummaries/:165 parseTemplateDetail/:210 preflightTemplate`（只读预检，最终服务端裁决） |
| 4 | 模板导出 | 已实现 | `templates/page.tsx:141 exportSiteTemplate/:292 data-template-action=export`；`api.ts:488 exportTemplate`（operationId `exporttemplate_website_websiteid_template_export`，真实 GET /website/:id/template/export） |
| 5 | 页面创建 | 已实现 | `LeftPanels.tsx:145 actions.addPage`；`session.ts:1426 addPage/:1451 api.createPage`、`:1521 另一 createPage 路径` |
| 6 | 区块添加 | 已实现 | `LeftPanels.tsx:32 BLOCK_SCHEMAS/CONTAINER_TYPES`，拖放 MIME `BLOCK_MIME`（`:41`）；`Canvas.tsx:289 handleDrop/:311 onDrop` |
| 7 | 属性配置 | 已实现 | `Inspector.tsx:42/55/78 输入控件`、`:116-127 spacing/width/columns/align 选项`、`:315 visible 隐藏开关` |
| 8 | 嵌套拖拽 + 最大深度 | 已实现 | `tree.ts:191 insertNode/:202 MAX_DEPTH 校验（needed>MAX_DEPTH 拒绝）`、`:230 moveNode`、`:173 canHostChildren`；`registry.ts:1094 MAX_DEPTH=4`；`Canvas.tsx:289 handleDrop` |
| 9 | 多选（Ctrl/Shift/范围） | 已实现 | `EditorApp.tsx:115 Delete 多选整批/:117 removeBlocks(state.selection)`；多选由 Canvas/Chrome 的 `aria-pressed`+selection 维护；phase30 visual-editing 测试覆盖 |
| 10 | 组合 / 取消组合 | 已实现 | `tree.ts:312 groupNodes/:329 深度校验`；`EditorApp.tsx:144-146 Ctrl+G group/Ctrl+Shift+G ungroup` |
| 11 | 受控自由定位 | 已实现 | `tree.ts:133 updatePosition`（白名单 props.position.<device>.{enabled,x,y}）；`EditorApp.tsx:90 注释（Canvas 手柄写入）`；`render.tsx positionSnapshot`；`Canvas.tsx:352-353 position-guide-state/count` |
| 12 | 辅助线吸附 | 已实现 | `Canvas.tsx:149 guides`、`:393-434 AlignGuideOverlay（页面/同级参考线）`、`:441-450 PositionGuideOverlay（定位吸附，data-align-guide=positioning）` |
| 13 | 响应式 Token | 已实现 | `tree.ts:111 updateResponsive`；`Inspector.tsx:116-127`；`responsive.ts:10-20`；`render.tsx` device 解析；phase27 测试 `:44-50` |
| 14 | 设备预览（三档） | 已实现 | `TopBar.tsx:201-216 desktop/tablet/mobile`、`:213 title="…预览（只影响画布宽度）"`；phase27 测试 `:79-83`（390→mobile/768→tablet/1440→desktop） |
| 15 | Tab 顺序 / Accessibility | 已实现 | `a11y.ts:72 auditTabOrder/:82-97 真实 Tab 规则（正 tabindex 升序+DOM 序）/:97-137 findings`；`TabOrderAudit.tsx:77` 离屏同渲染器扫描、`:32 焦点候选选择器`；`Canvas/Chrome/Inspector` 均含 aria-* |
| 16 | 撤销 / 重做 | 已实现 | `EditorApp.tsx:109-113 Ctrl+Z/Ctrl+Shift+Z`、`:136 Ctrl+Y`；`TopBar.tsx:178/188 撤销/重做按钮`；`session.ts history past/future` |
| 17 | 保存状态 | 已实现 | `session.ts:274 SET_AUTOSAVE/:276 SAVE_STATE`、`:807 saving/:813 SAVE_CONFIRMED/:822 SAVE_FAIL/:837 conflict`；`SaveState` 六态 clean/dirty/saving/saved/failed/conflict |
| 18 | 并发冲突 | 已实现 | `session.ts:1242 baseUpdatedAt`、`:1246 缺基线→conflict`、`:1269 带 baseUpdatedAt saveDraft`、`:1255 conflict dispatch`；`api.ts PATCH draft` CAS；`session.ts:1261 inFlight 阻止重叠保存` |
| 19 | 版本管理 | 已实现 | `api.ts:349 listReleases/:360 getReleasePreview`；`editor/[pageId]/versions/page.tsx`；`release-view.ts:146 parseReleaseSummaries` |
| 20 | 不可变 Release | 已实现 | `release-view.ts:44-47 immutable`；`public-website.service.ts:155-166` 只读 release 快照、`:24-26` fail-closed |
| 21 | 发布 / 回滚 | 已实现 | `api.ts:339 publishSite/:380 rollbackSite`；`TopBar.tsx:84-86 publish 状态/:296 发布按钮/:316 版本与发布/:439 actions.publish`；`editor/[pageId]/publish/page.tsx` |
| 22 | SEO / robots / sitemap | **部分（SEO 元数据有；robots/sitemap 缺失）** | SEO 字段 `site-settings.ts:24-47`（seoTitle/ogImage/favicon/socialLinks/themePreset/pageOrder）、`website.controller.ts:264-296`（theme-presets/settings GET/PATCH）、`api.ts:400-422`；**robots/sitemap 全库 0 命中**（见 §6） |
| 23 | Accessibility（无障碍） | 已实现（审计） | `a11y.ts:72 auditTabOrder`；`TabOrderAudit.tsx` 发布对话框内离屏扫描；aria-* 分布于全部 w3 组件 |

---

## 4. 自动保存 / 保存失败恢复 / 预览与发布一致性

| 项 | 状态 | 证据与结论 |
|---|---|---|
| 自动保存 | 已实现 | `EditorApp.tsx:169-180`：`useEffect` 仅对 `source==='live' && dirty` 生效，1800ms 防抖，失败同内容不无限重试（`autoSaveAttempted` ref 记录 key，下次编辑才重试）；`actions.save('auto')` |
| 保存失败恢复 | 已实现 | `session.ts:822 SAVE_FAIL→failed`、`:837 conflict`、`:359 committed=explicit??inFlight`（不可变在途快照）；`SAVE_OK` 只确认在途快照——`phase28-save-reliability.test.ts:58-89`（保存中编辑保持 dirty）、`:111 SAVE_FAIL/CONFLICT 不清 dirty`；`phase29-save-consistency.test.ts:74-83`（失败/冲突不清 dirty/inFlight，冲突 reload 原子恢复 blocks/version/theme/所有 dirty 账本） |
| 保存一致性（CAS） | 已实现 | `session.ts:1242-1269` 每页绑定服务端 updated_at 基线 + CAS 提交；`phase29-save-consistency.test.ts:35/:134/:143`（基线绑定/删页清账本/在途阻止二次保存） |
| 预览与发布一致性 | 已实现 | `render.tsx RenderContext.mode` 三态共用一渲染器；`release-view.ts:44-47` ReleasePreview immutable + blocks 来自 website_version；`public-website.service.ts:155-166,168` 公开站只读 release 快照 settings/theme；`phase30-release-preview.test.ts` + `public-website.service.test.ts`；此前 C 组真实浏览器 E2E 13/13（含"公开站=发布快照且不含草稿 marker"）|
| 尚未验证部分 | 部分 | 8 项 `IMPLEMENTED_NOT_VERIFIED`（FEE-007/NOT-003/OPS-003/ORD-007/TEN-007/USAGE-001~003）产品级 E2E 以 qa-lead 独立回报为准，本盘点不宣称 PASS |

---

## 5. 相关测试文件与真实结论

| 测试文件 | 覆盖 | 结论（源码层；PASS 以实际运行为准） |
|---|---|---|
| `apps/web/src/lib/w3/__tests__/phase27-productization.test.ts` | 54 registry↔renderer 一致、响应式 token、树操作（cycle/容器约束）、viewport→device、release 解析 | 断言齐备（54=54、cycle.ok=false、mobile hidden=true 等）；C 组此前实测全过 |
| `phase28-save-reliability.test.ts` | 页级 dirty 独立、SAVE_OK 只确认在途快照、SAVE_FAIL/CONFLICT 不清 dirty、theme dirty 独立 | 保存可靠性契约完整 |
| `phase29-save-consistency.test.ts` | 服务端版本基线绑定、冲突 reload 原子恢复、在途阻止二次保存 | 保存一致性契约完整 |
| `phase30-block-runtime.test.ts` / `phase30-commerce-integrity.test.ts` | 区块运行时、商业数据完整性 | 存在；商品真实数据/不回落 demo 的边界由 useProducts + commerce-integrity 守护 |
| `phase30-release-preview.test.ts` | release 快照解析（current/previous release、immutable、parseReleasePreview 拒绝缺 id） | release 语义有单测 |
| `phase30-template-center.test.ts` | 模板 gallery/detail/preflight/import、**exportTemplate**（真实 GET /website/:id/template/export + 非法响应 TEMPLATE_EXPORT_INVALID） | 模板中心真实 API 接线有单测（C 组 #10 增补） |
| `phase30-visual-editing.test.ts` | 自由定位/对齐/编组/多选的可视编辑行为 | 存在 |
| `apps/api/src/website/block-registry.test.ts` | 服务端权威 registry schema 合法性 | 存在 |
| `website.service.test.ts` / `website-w2.service.test.ts` / `website-w2.controller.test.ts` | Website/W2 服务与控制器（tenant 派生、模板派生） | 存在；W2 端点强制 tenant/user 由 controller 测试 `:9` 注释保证 |
| `public-website.service.test.ts` / `public-website.controller.test.ts` | 公开站 fail-closed、只读 release 快照 | 存在 |
| `site-settings.test.ts` / `template-gallery.test.ts` / `template.service.test.ts` | SEO 设置、模板精选、模板服务 | 存在 |

> 真实结论口径：以上为源码+断言盘点；最终 PASS 以隔离 PG16/浏览器实测为准。C 组 #10 阶段 82/82 单测与 13/13 E2E 全过（详见 `docs/internal-readiness/phase36-37/C_W3/`）；本轮只读未重跑。

---

## 6. 关键结论汇总

### 6.1 统一内核是否成立
**成立（`_SINGLE_ENGINE`）**：一个 `SiteRenderer`（mode 三态）+ 一个服务端权威 registry + 一个前端派生副本（54 项 parity 门禁）+ 一条保存链（CAS + baseUpdatedAt + 不可变在途快照）+ 一套 Version/Release/Publish（不可变 release、fail-closed 公开站）。W2 由 W3 模板体系派生；无第二套独立渲染内核。

### 6.2 可内部补齐项（不需授权、冻结边界内可做）
1. **robots.txt / sitemap.xml**：新增 Next.js route handler，消费 `public_website_index` 的已发布站点 slug；当前全库 0 命中。验收=HTTP 200 + 只含已发布 slug + 无跨租户泄漏。
2. **Accessibility 审计产品化**：`a11y.ts`+`TabOrderAudit.tsx` 已有，缺正式无障碍 E2E 报告（可内部补测试）。
3. 8 项 IMPLEMENTED_NOT_VERIFIED 中 **USAGE-001/002、FEE-007、ORD-007** 的产品级隔离 E2E（qa-lead 主导）。

### 6.3 需授权项（不可内部补齐）
- 真实资金/计费接线（USAGE-003 计价、FEE-006/PAY-008 退款冲回）——授权+Provider 阻断。
- 自定义域名（STORE-003，PRD 0.3 降级 P0.5）——创始人授权，不得接真实 DNS/证书。
- 真实 Provider/邮件短信渠道/真实 KYB 状态——外部阻断。
- 默认 InMemory→PostgreSQL 持久化切换（若适用）——需书面授权；`fact.to` 唯一履约出口冻结不得新增第二出口。

### 6.4 缺失项
- **robots.txt / sitemap.xml 生成器**：全工作区 0 命中（SEO 元数据字段存在但搜索可见性能力缺失）。
- 产品级 E2E 证据：8 项 IMPLEMENTED_NOT_VERIFIED 的最终 PASS 未由 qa-lead 回报前不算验证完成。

---

## 7. 边界声明
- 只读盘点；本轮唯一写入 `docs/internal-readiness/platform-inventory/E_W3.md`（独占目录）；未修改任何源码/Migration/DB/配置。
- 未连生产、未执行 Migration、未操作真实 Provider/资金/KYC/邮件。
- 基线 HEAD `1d5b58cd…` 为 team-lead 提供口径（E 盘非 git 仓库，无法本地 `rev-parse` 核验）。
- SKIP / Mock / InMemory / INTERNAL_SIMULATION / NOT_LIVE 不计已实现；`COMMERCIAL_RELEASE = NOT_READY` 不变。
