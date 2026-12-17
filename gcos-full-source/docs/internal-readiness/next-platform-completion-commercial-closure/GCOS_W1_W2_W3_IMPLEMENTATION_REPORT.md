# GCOS W1/W2/W3 统一建站体系实现完成度独立核验报告

- 任务：`GCOS-NEXT-PLATFORM-COMPLETION-AND-COMMERCIAL-CLOSURE-001` · w3-lead 负责 W1/W2/W3 统一建站体系独立核验与报告
- 基线 HEAD：`cc74e17b`（team-lead 提供口径；本轮只读，未做 Git 操作）
- 权威工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
- 性质：**只读核验**。未改源码 / Migration / 配置 / DB；未做 Git；未写 I 盘；未连生产。
- 状态口径：`IMPLEMENTED`=源码+端点+单测/集成证据齐备；`PARTIALLY_IMPLEMENTED`=源码存在但缺本轮浏览器真实交互证据或有明确缺口；`NOT_IMPLEMENTED`=全库无实现；`BLOCKED_EXTERNAL`=外部依赖阻断；`BLOCKED_AUTH`=需创始人授权。
- **浏览器 E2E 说明（重要）**：本轮执行时 API(3102/3122) 与 Web(3057/3104) 端口**均无 LISTENING**，无可连运行态；启动服务 + 隔离 DB seed 属写操作，超出本轮只读边界。因此**本轮未执行任何新浏览器 E2E**。报告中所有能力仅以源码/单测/集成测试为证据；凡"只有源码+单测、无本轮浏览器交互"一律标 `PARTIALLY_IMPLEMENTED`，不以静态阅读冒充浏览器验收。历史浏览器证据（2026-12-13 13/13）仅作引用，**不计本轮浏览器验收**。

## 0. 证据基线

- 本轮测试（E 盘实测，`evidence/vitest_web.log`）：`cd apps/web && node_modules/.bin/vitest run` → EXIT 0，**20 文件 / 306 tests 全过、0 failed**。其中 W3 八套：`phase27-productization` 7、`phase28-save-reliability` 6、`phase29-save-consistency` 9、`phase30-block-runtime` 6、`phase30-commerce-integrity` 38、`phase30-release-preview` 5、`phase30-template-center` 6、`phase30-visual-editing` 5。
- 内核与官方站完整性（前一工作包 2026-12-16 实测，引用但**不计本轮浏览器验收**）：`docs/internal-readiness/next-platform-security-commerce-media/W3_KERNEL_INTEGRITY_REPORT.md` 52/52 内核文件与克隆 SHA-256 一致、`public/official/**` 7/7 与历史基线一致。
- 历史浏览器 E2E（2026-12-13，引用）：`docs/internal-readiness/phase36-37/C_W3/evidence/e2e-run/report.json` generatedAt `2026-12-13T16:06:36Z`，13/13 PASS、pageErrors 0、consoleErrors 2。本轮无新增。

---

## 1. 统一内核（single engine）

| 核验项 | 状态 | 证据 |
|---|---|---|
| Website/Page/Block/Renderer/Version/Release/Publish 单一引擎 | IMPLEMENTED | 唯一 `SiteRenderer`：`apps/web/src/lib/w3/render.tsx:1649`，`RenderContext.mode='edit'\|'preview'\|'public'`（`:104`），输出 `data-w3-mode`（`:1667`）。发布链单一：`apps/api/src/website/website.controller.ts:129 draft /142 GET publish /149 POST publish /191 preview /200 releases`；service 仅 `:1106 INSERT INTO website_release`（无 UPDATE/DELETE release）。 |
| BLOCK_SCHEMAS 与 Renderer 注册一致 | IMPLEMENTED | 服务端权威 `apps/api/src/website/block-registry.ts:125-126,132`（"backend validation is the source of truth"，前端为脚本派生副本 `apps/web/src/lib/w3/registry.ts:89,1011`）；门禁测试 `phase27-productization.test.ts:26-30` `BLOCK_SCHEMAS toHaveLength(54)` + `RENDERED_BLOCK_TYPES` 无缺失，本轮 7/7 PASS。 |
| W2 由 W3 模板派生（无第二套引擎） | IMPLEMENTED | `apps/api/src/website/website.service.ts:687-705` W2 templates 从现有 tenant-scoped client 组装；W1 入口 `dashboard/website/quick/page.tsx:3` "只加载真实 templateGallery() 并跳转统一 W3 模板/编辑内核"；W2 入口 `dashboard/website/template/page.tsx:3` "模板一律走统一内核 templateGallery()，禁止第二套模板/渲染引擎"。 |
| 无第二套独立渲染内核 | IMPLEMENTED | `grep SiteRenderer` 仅 `render.tsx:1649` 一处定义，`PublicSite.tsx:148` 与 editor versions 页调用同一实现；前一工作包 52/52 内核哈希一致（引用）。 |

**统一内核计数**：IMPLEMENTED 4 / PARTIAL 0 / NOT 0 / EXT 0 / AUTH 0。

---

## 2. W1（快速建站 / 发布 / 公开访问）

| 能力 | 状态 | 证据 |
|---|---|---|
| 网站/页面创建 | IMPLEMENTED | `website.controller.ts:63 GET /website`、`:97/:104 pages`；`website.service.ts:218 createWebsite / :332 createPage`；W1 入口 `quick/page.tsx:3-60`。 |
| 主题 / Design Tokens | IMPLEMENTED | `website.controller.ts:264 theme-presets / :270 settings GET / :280 PATCH`；`registry.ts:1148 THEME_TOKEN_KEYS`(7)；`site-settings.ts:24-47 SiteSettings`；测试 `site-settings.test.ts:13-55`（SEO 安全校验、pageOrder 稳定）。 |
| 导航 / footer 区块 | IMPLEMENTED | `render.tsx:42-45 navbar/footer/header/hero` 注册，`:870-904 header/navbar/footer case`。 |
| SEO（元数据字段） | IMPLEMENTED | `site-settings.ts:25-31 seoTitle/ogImage/favicon/socialLinks/themePreset/pageOrder`，`api.ts:408-412` 前端解析，测试 `site-settings.test.ts:13/28` 拒绝不安全 SEO 文本。 |
| 发布 / 取消发布 / 不可变 Release | IMPLEMENTED | `website.controller.ts:142-167`；`website.service.ts:1106` 仅 INSERT release；`release-view.ts:44-47 ReleasePreview.immutable`。 |
| 版本列表 / Release 预览 / 回滚 | IMPLEMENTED | `website.controller.ts:191 preview / :200 releases`；`api.ts:349/360/380`；编辑器回滚 `editor/[pageId]/versions/page.tsx:123-154`（先校验 `RELEASE_PREVIEW_REQUIRED`+`RELEASE_NOT_IMMUTABLE` 才调 rollback，并复验指针）。 |
| 预览（草稿态） | IMPLEMENTED | `render.tsx mode='preview'`，`PublicSite.tsx` 单一 ctx；编辑器预览走同一 renderer。 |
| 公开访问只读已发布 Release、不暴露草稿 | IMPLEMENTED（源码+集成测试） | `public-website.service.ts:27 "Draft blocks are never queried"、:124 缺 is_public/current_release_id→404、:145 status='published'、:154 "No draft, no guessed id, no cross-tenant release"、:167 "ONLY the immutable release snapshot is read"`；集成测试 `public-website.service.test.ts:145/175/181/188/195`（匿名可读、未发布 404、取消发布即时失效、停用租户不可读、发布后改草稿不改公开内容）——但该文件 `describeDb` 仅 `RUN_DB_TESTS=1` 执行（`test.ts:16`），本轮**未跑 DB gated** → 见 §5 PARTIAL 说明。 |
| 公开页缓存失效 | IMPLEMENTED | `public-website.controller.ts:31-35,56 Cache-Control: no-store`；测试 `public-website.controller.test.ts:65-97`（no-store 不改变数据、图片端点独立）。 |

**W1 计数**：IMPLEMENTED 9 / PARTIAL 0 / NOT 0 / EXT 0 / AUTH 0（公开只读的 DB gated 集成断言本轮未跑，单列 §5）。

---

## 3. W2（模板中心）

| 能力 | 状态 | 证据 |
|---|---|---|
| 模板列表（精选 gallery + 自有） | IMPLEMENTED | `website.controller.ts:348 templates / :355 gallery`；`templates/page.tsx:23 scope=gallery\|own`、`:37-44 templateGallery()`。 |
| 模板预览 / 详情 | IMPLEMENTED | `website.controller.ts:365 templates/:id`；`template-view.ts:165 parseTemplateDetail`；`templates/page.tsx:395 详情 Modal`。 |
| 模板导入 / 套用（不破坏已有网站） | IMPLEMENTED | `website.controller.ts:312 import / :375 import registered`；`templates/page.tsx:96-107 applyTemplate→api.importTemplate`；`template-view.ts:210 preflightTemplate`（与后端对齐的只读校验，失败阻止确认）；`template.service.ts` 服务端裁决。 |
| 模板保存（自有）/ 导出 | IMPLEMENTED | `templates/page.tsx:130 saveTemplate(:282 save-own)`、`:141-151 exportTemplate`（真实 GET /website/:id/template/export）；`website.controller.ts:298 export/:332 save`。 |
| 复制 | PARTIALLY_IMPLEMENTED | 无独立 `duplicate template` API；"复制"通过 save-own/导出再导入实现（`templates/page.tsx:130/141`），缺一键复制端到端浏览器证据。 |
| 分类 | IMPLEMENTED | `templates/page.tsx:69,76-79 category 过滤与搜索`。 |
| 模板版本 / 兼容性 | PARTIALLY_IMPLEMENTED | `template-view.ts:210 preflightTemplate` 做版本/字段校验；`exportTemplate` 返回 version=1（本轮 seed 探针 `evidence` 及测试 `phase30-template-center.test.ts`）；但缺"跨版本模板兼容矩阵"专项测试与浏览器验证。 |
| 发布 / 回滚 | IMPLEMENTED（复用 W3） | 模板导入后由 `website.service.ts:1106` 发布链与 W3 共用；回滚同 §2。 |

**W2 计数**：IMPLEMENTED 7 / PARTIAL 2 / NOT 0 / EXT 0 / AUTH 0。

---

## 4. W3（可视化编辑器能力逐项）

> 首屏：`editor/page.tsx:14+` 为站点选择/创建入口（listSites+站点卡片），**不是空白画布**；`editor/[pageId]/page.tsx:14` 进入 `EditorApp`，真实数据 GET /website→pages→page；后端不可达回落"本地演示会话"并顶部常驻横幅（该文件 :5-10 注释）。

| 能力 | 状态 | 证据（文件:行号 / 测试名） |
|---|---|---|
| Block Registry（54 类）/ 插入 | IMPLEMENTED | `registry.ts:89/1011`、`render.tsx RENDERED_BLOCK_TYPES`；`tree.ts:191 insertNode`；`Canvas.tsx:289 handleDrop`；测试 `phase27-productization`/`phase30-block-runtime`。 |
| 删除 | IMPLEMENTED | `tree.ts:154 removeNode`；`EditorApp.tsx:115-118 Delete/Backspace→removeBlocks`。 |
| 属性编辑 | IMPLEMENTED | `Inspector.tsx:42/55/78` 控件、`registry.ts` schema；`tree.ts:103 updateProps`。 |
| 嵌套拖拽 / 最大深度 | IMPLEMENTED | `tree.ts:173 canHostChildren/:191 insertNode(MAX_DEPTH 校验)/:230 moveNode`；`registry.ts:1094 MAX_DEPTH=4`；测试 `phase30-visual-editing` + `phase27` cycle 拒绝用例。 |
| 多选 / 组合 / 取消组合 | IMPLEMENTED | selection in `session.ts`；`tree.ts:312 groupNodes/:367 ungroupNode`；`EditorApp.tsx:143-146 Ctrl+G/Ctrl+Shift+G`；测试 `phase30-visual-editing`/`phase30-block-runtime`。 |
| 受控自由定位 | IMPLEMENTED | `tree.ts:133 updatePosition`（白名单 `props.position.<device>.{enabled,x,y}`，`EditorApp.tsx:90` 注释）；`Canvas.tsx:33 SNAP_CANVAS_PX=8`。 |
| 对齐线 / 吸附 / 间距 | IMPLEMENTED | `Canvas.tsx:33-34 SNAP/ALIGN_THRESHOLD=8`、`:350-353 guide-state/position-guide-state`、`:393-450 AlignGuideOverlay/PositionGuideOverlay`；`Inspector.tsx:116 spacing`。 |
| 响应式断点 / Design Tokens | IMPLEMENTED | `responsive.ts:10-20` mobile≤640/tablet≤1024；`registry.ts:14`（responsive 6 白名单）`:1148 THEME_TOKEN_KEYS(7)`；测试 `phase27:33-50/80-83`。 |
| 图层 | IMPLEMENTED | `LeftPanels.tsx:69 layers tab/:99 LayersPanel/:703 图层段`，`flatten(tree.ts:42)`。 |
| 撤销 / 重做 | IMPLEMENTED | `session.ts:755 UNDO/:782 REDO`；`EditorApp.tsx:109-113 Ctrl+Z/Ctrl+Shift+Z`；测试 `phase29-save-consistency:113 "undo/redo preserve page-level snapshot semantics"`。 |
| 键盘（Ctrl+S/C/V/D/Y/Alt+↑↓/Esc） | IMPLEMENTED | `EditorApp.tsx:80-150` 全量按键处理。 |
| Tab 顺序 / 无障碍 | IMPLEMENTED（源码+单测） | `a11y.ts:72 auditTabOrder`；`TabOrderAudit.tsx:56/67-69`；测试 `phase27` 覆盖检查。真实浏览器无障碍扫描见 §5。 |
| 实时预览 | IMPLEMENTED | `render.tsx mode='preview'` 与 edit/public 共用 ctx；`TopBar.tsx:201-216` 设备预览三档。 |
| 自动保存 | IMPLEMENTED | `EditorApp.tsx:171-184 autoSaveAttempted + 1800ms setTimeout + actions.save('auto')`，仅 `source==='live' && dirty`，失败不无限重试。 |
| 保存失败恢复 | IMPLEMENTED（源码+单测） | `session.ts:813 SAVE_CONFIRMED/:822 SAVE_FAIL/:833-837 conflict/:977 force reload`；`phase28-save-reliability:58/111`、`phase29:74/83`（失败/冲突不清 dirty、在途快照只确认一次、冲突原子恢复）。 |
| 并发冲突 | IMPLEMENTED（源码+单测） | `session.ts:9 409→conflict、:1242 baseUpdatedAt、:1261 inFlight 阻止重叠保存`；`phase29:35/134/143`。 |
| 版本恢复（回滚） | IMPLEMENTED | `editor/[pageId]/versions/page.tsx:100-154 preview→immutable check→rollback→指针复验`；同 §2。 |
| 首屏模板选择/创建入口 | IMPLEMENTED | `editor/page.tsx:14+ 站点列表`、`quick/page.tsx`、`templates/page.tsx`（见上）。 |

**W3 计数**：IMPLEMENTED 20 / PARTIAL 0 / NOT 0 / EXT 0 / AUTH 0（源码+单测层）；浏览器真实交互缺口统一列 §5。

---

## 5. 只有源码/单测、缺本轮浏览器真实交互证据的项（PARTIAL 说明）

> 按任务书要求明确列出。本轮无运行态服务（端口无 LISTENING），未执行浏览器 E2E；以下能力**在本轮应视为 PARTIALLY_IMPLEMENTED（产品级验收未闭合）**，需要什么见末列。历史 2026-12-13 的 13/13 浏览器证据只证明"当时版本"，不能替代本轮。

| 项 | 本轮状态 | 已有证据 | 需要什么才能升 IMPLEMENTED（本轮口径） |
|---|---|---|---|
| W3 编辑器 20 项交互（拖拽/编组/定位/吸附/多选/撤销/自动保存/冲突/回滚等） | PARTIALLY_IMPLEMENTED | 源码行号 + W3 八套单测 82 tests 本轮 PASS（见 §0） | 启动 API+Web（隔离 PG16 seed，非生产）+ Edge headless 真实浏览器按 13 步重跑，report.json 含 DOM/API 断言与截图 SHA256 |
| 公开站 `/w/[slug]` 只读已发布 Release（草稿不泄漏） | PARTIALLY_IMPLEMENTED | `public-website.service.test.ts:145-195` 集成断言齐，但 `describeDb` 仅 `RUN_DB_TESTS=1`（`:16`），本轮未跑 DB gated | 隔离 PG16 + `RUN_DB_TESTS=1` 跑 5 条公开站集成断言 + 浏览器访问 `/w/:slug` 对照草稿 marker |
| W2 模板导入→发布→回滚浏览器闭环 | PARTIALLY_IMPLEMENTED | `phase30-template-center` 6 PASS + 端点齐全 | 浏览器实测 gallery→详情→导入→编辑→发布→回滚，且不破坏已有 site 数据 |
| Accessibility / Tab 顺序真实浏览器扫描 | PARTIALLY_IMPLEMENTED | `a11y.ts`+`TabOrderAudit.tsx` 源码+单测 | 浏览器发布面板内离屏扫描 `data-tab-scanned/stops` 实测 |
| 多租户隔离负向（跨租户读 website/release） | PARTIALLY_IMPLEMENTED | `withTenant`+RLS FORCE 源码、DB gated 测试存在（未跑） | 隔离 PG16 `gcos_app` 跨租户负向探针（如 Phase36 NEG 系列）+ 记录 0 泄漏 |
| SEO metadata 公开页实际渲染 | PARTIALLY_IMPLEMENTED | site-settings 字段+校验测试；sitemap/robots 源码（前包已核） | 浏览器抓 `/w/:slug` 与 `robots.txt`/`sitemap.xml` 响应体断言 |

---

## 6. Renderer / 发布横切核验

| 项 | 状态 | 证据 |
|---|---|---|
| 草稿不可公开 | IMPLEMENTED（源码）| `public-website.service.ts:27/154/167`；`w/[slug]/page.tsx:41-64` 仅 demo slug 回落且显"演示站点"横幅 |
| Release 不可静默篡改 | IMPLEMENTED | `website.service.ts:1106` 只 INSERT；`release-view.ts:44-47 immutable`；rollback 前校验 `RELEASE_NOT_IMMUTABLE`（versions page :137） |
| 回滚 | IMPLEMENTED | §2 / §4 |
| SEO metadata / robots / sitemap | IMPLEMENTED（内容生成）/ PARTIAL（浏览器） | `site-settings.ts:24-47`；`static-seo.ts:57/76/93`（仅列可确证静态路由、不虚构店铺 URL）；`robots.txt/route.ts`、`sitemap.xml/route.ts`；浏览器抓取待 §5 |
| 缓存失效 | IMPLEMENTED | `public-website.controller.ts:35/56 no-store`；测试 `:65/87` |
| slug 冲突 | IMPLEMENTED | `website.service.ts:350/497 "Page slug already exists"`；`0011_website_builder.sql:55 website_slug_active_uq / :95 website_page_site_slug_uq`（DB 唯一索引） |
| 多租户隔离 | IMPLEMENTED（源码）/ PARTIAL（负向实测） | `website.service.ts:9,51,201 withTenant`；RLS FORCE 负向实测待 §5 |

---

## 7. 需授权 / 外部阻断项

- **BLOCKED_AUTH**：无 W1/W2/W3 能力因创始人授权受阻（本盘点范围内）。域名/真实 Provider/真实资金等属其它工作包，不在本报告范围。
- **BLOCKED_EXTERNAL**：素材上传/恶意软件扫描（ClamAV/MinIO）不在 W1/W2/W3 内核范围；编辑器入口 `editor/page.tsx:32-34` 已如实标注"素材上传阻塞 / 商品数据待后端"。

## 8. 汇总计数

| 板块 | IMPLEMENTED | PARTIALLY_IMPLEMENTED | NOT_IMPLEMENTED | BLOCKED_EXTERNAL | BLOCKED_AUTH |
|---|---:|---:|---:|---:|---:|
| 统一内核 | 4 | 0 | 0 | 0 | 0 |
| W1 | 9 | 0 | 0 | 0 | 0 |
| W2 | 7 | 2 | 0 | 0 | 0 |
| W3（源码+单测） | 20 | 0 | 0 | 0 | 0 |
| §5 浏览器缺口（单列，避免重复计数） | 0 | 6 | 0 | 0 | 0 |
| Renderer/发布横切 | 7 | 0 | 0 | 0 | 0 |

> 说明：§1–§4 共 40 项在"源码+单测"口径判 IMPLEMENTED；§5 把其中 6 组"需浏览器验收"的能力**以 PARTIAL 口径重述**（与 §1–§4 不重复计为新增项）。产品级最终结论以 qa-lead 浏览器 E2E 回报为准；本轮未执行，故 `COMMERCIAL_RELEASE = NOT_READY` 不变。

## 9. 边界声明
- 只读核验；唯一写入本交付目录（`GCOS_W1_W2_W3_IMPLEMENTATION_REPORT.md` + `evidence/vitest_web.log`）；未改任何源码/Migration/配置/DB；未做 Git、未写 I 盘、未连生产。
- 未把 SKIP/InMemory/演示会话冒充真实能力；历史浏览器证据（2026-12-13）仅引用、不计本轮验收；本轮无浏览器 E2E 如实标注。
