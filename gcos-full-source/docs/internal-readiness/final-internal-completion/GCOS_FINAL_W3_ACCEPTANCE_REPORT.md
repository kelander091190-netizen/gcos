# GCOS FINAL W3 ACCEPTANCE REPORT — W1/W2/W3 最终产品化只读核验与缺口定位

- 任务：新总任务工作流 3 · w3-lead（W3 Product Architect）
- 性质：**只读核验**。未改源码 / DB / 配置；未做 Git；未写 I 盘；未连生产。
- 权威工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
- 输入：`docs/internal-readiness/next-platform-completion-commercial-closure/GCOS_W1_W2_W3_IMPLEMENTATION_REPORT.md`（内核 4/4、W1 9/9、W2 7 IMPL+2 PARTIAL、W3 20/20、横切 7）+ 当前源码。
- 本轮测试证据：`evidence/web_full_suite.log` — `cd apps/web && node_modules/.bin/vitest run` → EXIT 0，**21 文件 / 323 tests 全过、0 failed**（W2 一键复制模板新增 1 项前端测试后由 322→323；历史快照 `evidence/vitest_web.log` 的 322 保留不删；首次运行 1 例文件系统扫描超时单独重跑 17/17 通过 `evidence/vitest_phaseG_retry.log`，全量重跑恢复全绿，判定为 flaky 超时非断言失败）。
- 文档收口说明（REMEDIATION-002，2026-12-18）：本轮仅更新本报告与证据口径，不改源码；§1.1/§1.2 的"PARTIAL / 无一键 API"结论系只读核验时点快照，后续由工作流 3 授权实现，证据见 `evidence/W2_TEMPLATE_DUPLICATE_IMPLEMENTATION.md`。旧版保留于 `history/20261218_before_REMEDIATION_002/`。
- 状态口径：`DONE`=源码+端点+测试齐备且已实证；`IMPLEMENTED_UNVERIFIED`=源码/单测齐备但缺真实浏览器交互证据；`PARTIAL`=源码存在但有功能缺口/仅替代路径；`NOT_IMPLEMENTED`=全库无实现；`BLOCKED`=本轮工具/环境阻断。

## 0. 浏览器 E2E 可用性（先声明）

- 本轮核验时 API（3102/3122）与 Web（3057/3104）端口**均无 LISTENING**（`netstat` 实测 0 命中）；E 盘工作区无 `.git`。
- 启动服务 + 隔离 PG16 seed 属写操作，超出本轮只读边界 → **本轮未执行任何新浏览器 E2E**。
- 因此凡涉及"真实浏览器交互（13 步 / DOM / 截图）"的能力一律 `IMPLEMENTED_UNVERIFIED` 或 `BLOCKED`，不以静态源码/单测冒充浏览器验收。历史证据（2026-12-13 13/13，`phase36-37/C_W3/evidence/e2e-run/report.json`）仅引用，**不计本轮浏览器验收**。

---

## 1. 此前 PARTIAL 项逐项复核

### 1.1 W2 模板一键复制 — **DONE（源码+端点+前端+测试齐备，已实证）**

> 旧结论（已废弃，仅存历史）：只读核验快照曾记"W2 模板复制无 API（grep `duplicateTemplate|copyTemplate|cloneTemplate` 0 命中）"、判 `PARTIAL`。该结论系当时（工作流 3 实现之前）的时点快照；后续授权实现已落地，故本节改写为 DONE。旧版原文见 `history/20261218_before_REMEDIATION_002/GCOS_FINAL_W3_ACCEPTANCE_REPORT.md`。

- 后端端点：`apps/api/src/website/website.controller.ts:383 duplicateTemplate`（`POST /website/templates/:templateId/duplicate`，`@ApiOperation operationId=websiteDuplicateTemplate`，`@RequireMerchantPermission(CREATE)`）；`apps/api/src/website/template.service.ts:254 duplicateTemplate`（ULID 校验→租户 RLS 读源行→hash 校验 fail-closed→`validateTemplate`→新 id/slug/name 写入→`ops_audit_entry` 追加 `TEMPLATE_DUPLICATE`→23505 映射 409）。DTO `website.dto.ts:281 DuplicateTemplateDto`。
- 前端接线：`apps/web/src/app/dashboard/website/templates/page.tsx:143-165,388-397,424-463`（每卡"复制"按钮 + 副本 Modal + 成功后 `load()` 刷新，无假按钮）；`apps/web/src/lib/w3/api.ts:479 duplicateTemplate`、`api-endpoints.ts:398,2274-2277`、`w3/api-endpoints.ts:14-16`。
- 测试：`apps/api/src/website/template.service.test.ts`（复制 4 项：新行写入/参数服务端推导/审计、非法 id/slug 零 DB 调用、hash 篡改 fail-closed、23505→409）、`apps/api/src/website/template-compat-matrix.test.ts`（5 项）、`apps/web/src/lib/w3/__tests__/phase30-template-center.test.ts`（1 项）。实跑：API 三文件 21 tests 全过、API 全量 1843 passed/218 skipped；Web 全量 **323 passed**（见 §0）。
- 冻结三哈希复算 MATCH；`tsc` 0、`next build` 0、eslint 0。完整实跑表与改动文件 SHA-256 见 `evidence/W2_TEMPLATE_DUPLICATE_IMPLEMENTATION.md`。
- 结论：`DONE`。§3.1 原为建议清单，现已落地，保留作历史建议。

### 1.2 W2 模板版本兼容矩阵 — **DONE（版本门禁 + 专项矩阵测试齐备）**

> 旧结论（已废弃，仅存历史）：只读核验快照曾记"兼容矩阵测试缺、判 PARTIAL"。后续授权实现已补专项测试，本节改写为 DONE。

- 版本门禁证据：`apps/api/src/website/template-gallery.ts:27,76-77` `SCHEMA_VERSION_UNSUPPORTED`；`template-gallery.test.ts:34-43`；`template.service.ts:34-35,79-80,193-214` version/schema_version 存储与校验；`block-registry.test.ts:81` `BLOCK_SCHEMA_VERSION>=3`。
- 新增专项测试：`apps/api/src/website/template-compat-matrix.test.ts`（5 项：`schema_version ∈ {2,3,4}` × validate/preflight 结果表、边界值 fail-closed、门禁优先于 body/hash、`GALLERY_SCHEMA_VERSION=TEMPLATE_SCHEMA_VERSION` 对齐、canonical hash 键序稳定）。实跑 API 三文件 21 tests 全过。
- 结论：`DONE`。详见 `evidence/W2_TEMPLATE_DUPLICATE_IMPLEMENTATION.md`；§3.2 原为建议，保留作历史。

### 1.3 W3 自由定位 — **IMPLEMENTED_UNVERIFIED（源码+单测齐，浏览器未验）**

- 白名单 token：`registry.ts:1130 POSITION_TOKEN_KEYS=['enabled','x','y']`；`validate.ts:193,317` 拒绝未知 token 与越界（`checkPosition`）。
- 会话与单测：`session.ts:133 updatePosition`；`phase30-visual-editing.test.ts:91-118` 断言"每设备一条可撤销定位编辑 + 拒绝 x=999/css 注入"。
- 画布手柄与吸附：`Canvas.tsx:33 SNAP_CANVAS_PX=8`、`:34 ALIGN_THRESHOLD_PX=8`、`:350-353 position-guide-state/count`、`:441-450 PositionGuideOverlay`。
- 缺口：无本轮浏览器拖拽手柄实测（8px 吸附、跨断点、辅助线视觉落点）。
- 结论：`IMPLEMENTED_UNVERIFIED`。

### 1.4 W3 范围选择 — **IMPLEMENTED_UNVERIFIED（源码+单测齐，浏览器未验）**

- 锚点逻辑：`tree.ts rangeSelectionIds`（visible flatten 区间，排除隐藏分支）；`session.ts:36 import`、`:81 selectionAnchor`、`:1001-1002 select(ids,{additive,range})`、`:1733-1738 range 分支。
- UI 触发：`Canvas.tsx:797 data-w3-selection-anchor`、`:832 `if (e.shiftKey) actions.select([id], { range: true })`。
- 单测：`phase30-visual-editing.test.ts:43-88`（正/反向范围、隐藏分支排除、锚点缺失回落、锚点与 additive 分离、翻页/删除/撤销/reload 清锚点）。
- 缺口：无本轮浏览器 Shift 多选真实交互截图/DOM 断言。
- 结论：`IMPLEMENTED_UNVERIFIED`。

### 1.5 W3 响应式断言 — **IMPLEMENTED_UNVERIFIED**

- `responsive.ts:10-20`（mobile≤640/tablet≤1024/desktop）；`registry.ts:14`（responsive 6 白名单）；`phase27-productization.test.ts:33-50`（desktop 保留源数据/mobile columns=1 align=center hidden=true）、`:80-83`（390→mobile/768→tablet/1440→desktop）。
- 缺口：服务端渲染器响应式一致性（前一报告标 UNVERIFIED）本轮无浏览器三档实测。
- 结论：`IMPLEMENTED_UNVERIFIED`。

### 1.6 W3 a11y / Tab — **IMPLEMENTED_UNVERIFIED（测试缺口明确）**

- 源码：`a11y.ts:72 auditTabOrder`、`:95-137 findings`（无可读名称 / 正 tabindex 插队 / 空锚点 / >40 停靠点）；`TabOrderAudit.tsx:56/67-69 data-tab-stops/scanned`。
- **直接单测缺口**：`grep auditTabOrder` in `*.test.ts(x)` → **0 命中**（无 a11y 纯函数单测）；浏览器离屏扫描亦未跑。
- 结论：`IMPLEMENTED_UNVERIFIED`，且可内部补一个单测文件（§3.3）。

### 1.7 W3 并发保存冲突 — **IMPLEMENTED_UNVERIFIED（单测齐，浏览器未验）**

- `session.ts:9`（409→conflict 提示）、`:1242 baseUpdatedAt`、`:1261 inFlight 阻止重叠保存`、`:813-837 SAVE_CONFIRMED/SAVE_FAIL/conflict`、`:977 force reload`。
- 单测：`phase29-save-consistency.test.ts:74 A5-6/7`、`:83 A5-8/9 原子恢复`、`:134 A5-15 在途阻止二次保存`；`phase28-save-reliability.test.ts:58/111`。
- 缺口：无浏览器端真实 409 冲突（两标签页并发编辑）实测。
- 结论：`IMPLEMENTED_UNVERIFIED`。

### 1.8 不可变 Release — **DONE（源码+单测）**

- `website.service.ts:1106` 仅 `INSERT INTO website_release`（无 UPDATE/DELETE）；`release-view.ts:44-47 ReleasePreview.immutable`；`phase30-release-preview.test.ts:40-70`（release id 从 preview 取、immutable=true、page 快照不可变 version 引用、回滚目标精确匹配、缺 id 不伪造、非对象拒绝）；回滚前 `versions/page.tsx:137 RELEASE_NOT_IMMUTABLE` 校验。
- 结论：`DONE`。

### 1.9 13 步真实浏览器交互证据 — **BLOCKED（本轮）**

- harness 存在：`docs/internal-readiness/phase36-37/C_W3/evidence/w3-phase36-e2e.mjs`；历史报告 `e2e-run/report.json` generatedAt 2026-12-13T16:06Z，13/13 PASS。
- 本轮无可连服务（§0），未重跑 → `BLOCKED`（工具/环境），可用历史证据仅引用。

---

## 2. 全项状态总表（DONE / IMPLEMENTED_UNVERIFIED / PARTIAL / NOT / BLOCKED）

| # | 项 | 状态 | 核心证据 |
|---|---|---|---|
| 1 | 统一内核 single engine + 54 parity | DONE | render.tsx:1649；phase27:26-30（本轮 7/7 PASS） |
| 2 | W2 由 W3 模板派生 | DONE | website.service.ts:687-705；quick/template page :3 |
| 3 | 公开站只读 Release、草稿不公开 | IMPLEMENTED_UNVERIFIED | public-website.service.ts:27/124/145/167；DB gated 测试未跑 |
| 4 | 发布 / 版本 / 回滚 | DONE | website.controller.ts:142-200；versions/page.tsx:123-154；phase30-release-preview |
| 5 | SEO / robots / sitemap / no-store 缓存 | IMPLEMENTED_UNVERIFIED | static-seo.ts:57/76/93；public-website.controller.ts:35；浏览器未抓响应体 |
| 6 | W2 模板复制（一键） | DONE | §1.1，website.controller.ts:383 / template.service.ts:254 + 前端接线 + 测试 |
| 7 | W2 版本兼容矩阵 | DONE | §1.2，template-compat-matrix.test.ts 5 项 |
| 8 | W3 Block registry / 插入 / 删除 / 属性 | DONE | registry.ts:89/1011；tree.ts:154/191；phase30-block-runtime |
| 9 | W3 嵌套拖拽 / MAX_DEPTH=4 | IMPLEMENTED_UNVERIFIED | tree.ts:173/191/230；registry.ts:1094；浏览器未验 |
| 10 | W3 多选 / 编组 / 解组 | IMPLEMENTED_UNVERIFIED | tree.ts:312/367；EditorApp.tsx:143-146 |
| 11 | W3 自由定位 / 吸附 / 辅助线 | IMPLEMENTED_UNVERIFIED | §1.3 |
| 12 | W3 范围选择 | IMPLEMENTED_UNVERIFIED | §1.4 |
| 13 | W3 响应式断点 / Design Tokens | IMPLEMENTED_UNVERIFIED | §1.5 |
| 14 | W3 图层 / 撤销重做 / 键盘 | DONE | LeftPanels.tsx:69/703；session.ts:755/782；EditorApp.tsx:80-150；phase29:113 |
| 15 | W3 实时预览 | IMPLEMENTED_UNVERIFIED | render.tsx mode='preview'；浏览器未验 |
| 16 | W3 a11y / Tab 审计 | IMPLEMENTED_UNVERIFIED | §1.6，单测 0 命中 |
| 17 | W3 自动保存 | IMPLEMENTED_UNVERIFIED | EditorApp.tsx:171-184 1800ms；浏览器未验 |
| 18 | W3 保存失败恢复 / 并发冲突 | IMPLEMENTED_UNVERIFIED | §1.7 |
| 19 | 不可变 Release | DONE | §1.8 |
| 20 | 版本恢复（回滚） | DONE | versions/page.tsx:123-154；phase30-release-preview:56 |
| 21 | 13 步浏览器交互 E2E | BLOCKED | §1.9（本轮无服务） |
| 22 | 多租户隔离负向探针 | IMPLEMENTED_UNVERIFIED | website.service.ts:9/51/201 withTenant；DB 负向未跑 |

**计数**：DONE 10 / IMPLEMENTED_UNVERIFIED 11 / PARTIAL 0 / NOT_IMPLEMENTED 0 / BLOCKED 1 = 22 项。（#6 W2 模板复制、#7 版本兼容矩阵由 PARTIAL 改判 DONE：后续工作流 3 已实现，见 §1.1/§1.2 与 `evidence/W2_TEMPLATE_DUPLICATE_IMPLEMENTATION.md`。原计数 DONE 8 / PARTIAL 2 保留于 history 旧版。）

---

## 3. 可在内部补齐的最小实现范围（不改代码，仅列建议）

> 以下为 team-lead 决策建议；本轮**未修改任何代码**。按"最小"原则给出组件/状态/测试文件路径与函数。

### 3.1 W2 一键复制模板（PARTIAL → DONE）
- 后端：`apps/api/src/website/website.service.ts` 新增 `duplicateTemplate(userId, tenantId, templateId)`——复用 `template.service.ts` 的 `getTemplate` 读 immutable_hash 已校验的 `site_template` + `saveTemplate` 写入路径（新 slug/name，version=1，schema_version 不变）；`website.controller.ts` 增 `@Post('templates/:templateId/duplicate')`（`@ApiOperation operationId`）；DTO 在 `website.dto.ts` 增 `DuplicateTemplateDto{siteId?}` 或仅需 templateId。
- 前端：`apps/web/src/lib/w3/api.ts` 增 `duplicateTemplate(templateId)`；`templates/page.tsx` 在卡片操作区（`:358 detail/:366 apply` 旁）加 `data-template-action="duplicate"` 按钮 + handler。
- 测试：`apps/api/src/website/template.service.test.ts` 加"duplicate 产出新 id/slug 且 blocks 内容一致、不可变 hash 重算、跨租户 404"；`phase30-template-center.test.ts` 加前端调用断言。

### 3.2 模板版本兼容矩阵测试（PARTIAL → DONE）
- `apps/api/src/website/template-gallery.test.ts` 已有 `SCHEMA_VERSION_UNSUPPORTED`（:34-43）；补 `template-compat-matrix.test.ts`：`schema_version ∈ {2,3,4}` × `validateTemplate` / `preflightTemplate` 结果表（2 拒绝、3 通过、4 拒绝或前向兼容策略），并断言 `BLOCK_SCHEMA_VERSION=3` 与 `TEMPLATE_SCHEMA_VERSION` 对齐（现有 `block-registry.test.ts:81 >=3` 可加强为 `===`）。

### 3.3 W3 自由定位（IMPLEMENTED_UNVERIFIED → DONE，最小补测）
- 已有：`phase30-visual-editing.test.ts:91-118` 覆盖 session 层；缺浏览器。最小补：在 `docs/internal-readiness/phase36-37/C_W3/evidence/w3-phase36-e2e.mjs` 增一步：进入编辑器→选中 block→拖定位手柄→断言 `data-w3-position-guide-state="active"` 与 `props.position.<device>` 写回（GET /website/pages/:id）、8px 吸附坐标整倍数；无需改生产组件。

### 3.4 W3 范围选择（IMPLEMENTED_UNVERIFIED → DONE，最小补测）
- 已有 `rangeSelectionIds`（tree.ts）+ `phase30-visual-editing.test.ts:43-88`；缺浏览器。最小补：E2E 增一步：首块点击→末块 Shift+click→断言 `[data-w3-selected="1"]` 数量 = flatten 可见区间数、`data-w3-selection-anchor` 保持首块；成本仅测试脚本，不动组件。

### 3.5 a11y 单测与浏览器扫描（UNVERIFIED → DONE）
- 新增 `apps/web/src/lib/w3/__tests__/phase31-a11y.test.ts`：用 jsdom/happy-dom 构造含无名称按钮/正 tabindex/href="#" 的 DOM，断言 `auditTabOrder` findings（a11y.ts:95-137）与正 tabindex 排序（:85-87）；E2E 在发布面板断言 `data-tab-scanned>0 && data-tab-stops>0`（TabOrderAudit.tsx:68-69）。

### 3.6 浏览器 13 步总验收（BLOCKED → DONE）
- 需 team-lead 授权启动隔离 PG16 + API + Web（非生产，合成 seed），复用 `w3-phase36-e2e.mjs`（已含 13 步）重跑并归档 report.json + 11 截图 SHA256；本任务书允许 qa-lead 执行，w3-lead 提供 seed ID 与 harness 维护。

---

## 4. 边界声明
- 原核验轮为只读；唯一写入本交付目录（`GCOS_FINAL_W3_ACCEPTANCE_REPORT.md` + `evidence/vitest_web.log` + `evidence/vitest_phaseG_retry.log`）；未改任何源码/Migration/配置/DB；未做 Git、未写 I 盘、未连生产。
- W2 模板一键复制 / 兼容矩阵的实现由后续授权工作流 3 完成（见 `evidence/W2_TEMPLATE_DUPLICATE_IMPLEMENTATION.md`，其源码改动、tsc/build/vitest 实跑与冻结哈希复算均在该证据内）；本节 REMEDIATION-002 改写仅更新报告口径与证据指针，**未改源码**。
- 未把 SKIP/InMemory/演示会话/历史浏览器证据冒充本轮验收；`COMMERCIAL_RELEASE = NOT_READY` 不变。
