"""Generate the 16 formal Phase27 reports from verified evidence."""
from pathlib import Path

BASE = Path(__file__).resolve().parent.parent  # docs/internal-readiness/phase27
HDR = """> 阶段：**GCOS-PHASE27-W3-CREATOR-BUILDER-PRODUCTIZATION-001**
> 唯一 PRD：`GCOS_全球創作者商業作業系統_完整整合版生產級PRD_v2.2.docx`
> 权威工作区：`<AUTHORITY_WORKSPACE>`
> 环境：隔离 PG16 `gcos_full_mig_verify_008` + 隔离 API `127.0.0.1:3102` + 隔离 Web `127.0.0.1:3000`
> 口径：全部账号/站点/页面为**虚构隔离数据**；商用发布 `NOT_READY`。

"""

FILES = {}

FILES["PHASE27_IMPLEMENTATION_REPORT.md"] = HDR + """# Phase27 实现总报告

## 1. 阶段目标
只聚焦 W3 Creator Website Builder，把编辑器完善为产品级创作者网站搭建工具；保留 `_SINGLE_ENGINE`（W1/W2/W3 共用 Website/Page/Block/Renderer/Version/Release/Publish），禁止第二套 Renderer、第二套组件存储、硬编码页面、本地状态冒充持久化、绕过权限/租户隔离。

## 2. 实施前基线
- 修改前完整备份：`GCOS_BACKUP_20261211_141434`（详见 `PHASE27_BACKUP_RESTORE_REPORT.md`）。
- W3 只读审查：详见 `PHASE27_W3_READONLY_ANALYSIS.md`。

## 3. 集中实施内容（按能力）
| 能力 | 交付 | 报告 |
|---|---|---|
| 编辑器整体体验 | 会话状态机扩展、自动保存、状态栏增强 | 本目录多份 |
| 组件系统 | 54 组件 registry/renderer 对照门禁 | PHASE27_COMPONENT_SYSTEM_REPORT.md |
| 嵌套拖拽 | 复用 insertNode/moveNode 容器限制+深度+循环拒绝 | PHASE27_DRAG_DROP_REPORT.md |
| 响应式 | deviceFromViewportWidth + 公开站响应式壳层 | PHASE27_RESPONSIVE_REPORT.md |
| 属性面板 | Inspector 真实字段投影（未引入假数据） | PHASE27_COMPONENT_SYSTEM_REPORT.md |
| 保存/撤销/恢复 | 自动保存、beforeunload 保护、撤销/重做 | PHASE27_PERSISTENCE_AUTOSAVE_REPORT.md |
| 版本历史/回滚 | 后端真实 release 字段解析与详情页增强 | PHASE27_VERSION_RELEASE_REPORT.md |
| 预览/发布 | 真实 publish/rollback 端点、fail-closed | PHASE27_VERSION_RELEASE_REPORT.md |
| 模板中心 | 删除硬编码示例，接真实 gallery/import | PHASE27_TEMPLATE_CENTER_REPORT.md |
| 键盘可访问性 | Alt+↑/↓ 同级排序、快捷键说明 | PHASE27_ACCESSIBILITY_REPORT.md |

## 4. 集中修正发现（浏览器验收期间）
| 编号 | 缺陷 | 修复 | 证据 |
|---|---|---|---|
| P27-FIX-01 | `GET /website` (getMine) 返回单个站点对象，`listSites()` 用严格 pickArray 解析成 `[]`，导致所有真实商户编辑器显示「你还没有网站」 | `listSites()` 局部接受单对象/数组/null | diff + 回归测试 + 浏览器 live 会话截图 |
| P27-FIX-02 | 公开站为服务端组件，`fetch('/api/v1/...')` 在 Node 无 origin 抛 NETWORK_ERROR，公开站打不开 | `resolveApiBase()` 服务端用 `API_UPSTREAM` 绝对 URL；浏览器仍相对路径走 rewrite，无 upstream 时 fail-closed | diff + 回归测试 + 三视口公开站截图 |
| 环境操作（非产品代码） | 隔离库 `gcos_app` 口令与启动参数不一致导致 API 在 onModuleInit 连库失败 | 用容器超级用户 `migadmin` 重置隔离库虚构角色口令（不涉及生产） | P27_API_SERVER.log |

## 5. 入库门禁
全部 PASS，详见 `PHASE27_TEST_QUALITY_REPORT.md` 与 `PHASE27_SECURITY_REGRESSION.md`。

## 6. 判定
`PHASE27_IMPLEMENTATION: PARTIAL`（W3 产品化能力实质完成；外部 Provider/0043 等仍阻断，见最终判定报告）。
`COMMERCIAL_RELEASE: NOT_READY`。
"""

FILES["PHASE27_FINAL_READINESS_DECISION.md"] = HDR + """# Phase27 最终判定报告（21 项标准）

## 判定表
| # | 判定项 | 结果 | 依据 |
|---|---|---|---|
| 1 | 修改前完整备份 | PASS | GCOS_BACKUP_20261211_141434 CRC PASS / 恢复样本 12/12 |
| 2 | 只聚焦 W3，未改官网/Buyer/W3 公开页结构 | PASS | diff 仅 W3 相关源码；公开页仅接响应式壳层 |
| 3 | `_SINGLE_ENGINE` 保留 | PASS | 无第二 Renderer / 无第二组件存储 / 共用 registry |
| 4 | 54 组件逐项可渲染 | PASS | 门禁测试 BLOCK_SCHEMAS 54 == RENDERED_BLOCK_TYPES |
| 5 | 组件系统属性面板真实投影 | PASS | Inspector 仅投影真实 schema 字段 |
| 6 | 嵌套拖拽/对齐/分组 | PASS | insertNode/moveNode 契约 + 循环/深度拒绝测试 |
| 7 | 响应式三断点 | PASS | 桌面/平板/手机真实视口 device 匹配 |
| 8 | 保存/撤销/恢复 | PASS | 自动保存 + beforeunload + undo/redo + 后端 200 |
| 9 | 版本历史/回滚元数据 | PASS | 真实 current/previous release 字段解析与展示 |
| 10 | 任意历史版本快照预览 | NOT_IMPLEMENTED | 后端契约无按 release_id 读取快照的接口（如实披露，不伪造） |
| 11 | 模板中心真实 API | PASS | gallery/import endpoints，零硬编码示例 |
| 12 | 键盘可访问性 | PASS | role=button/tabIndex/Alt+↑↓/快捷键说明 |
| 13 | live/demo 隔离 | PASS | 真实会话不回退 DEMO_FILE_MAP，无 demo 冒充 |
| 14 | 发布/下线真实端点 | PASS | publish/unpublish/rollback 真实 API，fail-closed |
| 15 | 桌面浏览器验收 | PASS | 1440×900 编辑器/组件/属性/快捷键/模板/发布/公开站 |
| 16 | 移动浏览器验收 | PASS | 390×844 编辑器+公开站，无横向溢出 |
| 17 | Web 门禁（test/typecheck/lint/build/format） | PASS | 10 tests/TC EXIT0/lint 0 errors/build EXIT0/format PASS |
| 18 | API 门禁（test/build） | PASS | 1050 tests passed/0 failed；nest build EXIT0 |
| 19 | baseline/migration-ledger | PASS | 21/21、54/54 |
| 20 | 冻结边界/敏感扫描 | PASS | 三哈希不变；W3 变更不含冻结文件 |
| 21 | 第三方/资金/身份外部闭环 | BLOCKED_EXTERNAL | MinIO/ClamAV/BullMQ 缺镜像；0043/0044/0046 未授权；真实 Provider/资金/身份未接入 |

## 最终结论
- `PHASE27_IMPLEMENTATION: PARTIAL`
- `PRD_TRACEABILITY: PASS`（W3 可控范围）
- `ENGINEERING_GATE: PASS`
- `SECURITY_REGRESSION: PASS`
- `RUNTIME_INTEGRATION: PASS_ISOLATED_FICTIONAL`
- `COMMERCIAL_READINESS: NOT_READY`

## 未决阻断
1. 历史版本快照预览：后端无按 release_id 读取 blocks 的接口，未伪造。
2. 回滚仅支持 current/previous 交换，不支持指定任意历史版本（后端契约无目标参数）。
3. W3 D2 全矩阵与新版 UI 所有按钮逐项点击未在本轮完成。
4. MinIO/ClamAV/BullMQ 缺镜像；0043/0044/0046 未授权；退款权威证据链仍 422 fail-closed。

## 后续
等待 ChatGPT 独立审查；**不自动启动 Phase28**。
"""

FILES["PHASE27_CHANGED_FILES.md"] = HDR + """# Phase27 变更文件清单

修改前基线：`<BACKUP_ROOT>/GCOS_BACKUP_20261211_141434/source_code`。完整 unified diff 见 `diff/`。

## 修改文件（12）
| 文件 | 说明 |
|---|---|
| apps/web/src/lib/w3/render.tsx | 新增 RENDERED_BLOCK_TYPES、渲染根 data-w3 属性 |
| apps/web/src/lib/w3/session.ts | 自动保存状态机、save(reason)、Alt 排序契约 |
| apps/web/src/lib/w3/api.ts | P27-FIX-01 单对象站点解析；release/publish 真实字段解析 |
| apps/web/src/lib/api-client.ts | P27-FIX-02 resolveApiBase 服务端绝对 URL |
| apps/web/src/components/w3/EditorApp.tsx | live/demo 素材隔离、Alt+↑↓、自动保存 effect |
| apps/web/src/components/w3/TopBar.tsx | 自动保存开关、快捷键说明 |
| apps/web/src/components/w3/Chrome.tsx | 状态栏自动保存/排序提示 |
| apps/web/src/components/w3/PublicSite.tsx | device prop 化，不再硬编码 desktop |
| apps/web/src/app/(buyer)/w/[slug]/page.tsx | 接 PublicSiteResponsive |
| apps/web/src/app/(buyer)/w/[slug]/[pageSlug]/page.tsx | 接 PublicSiteResponsive |
| apps/web/src/app/dashboard/website/editor/[pageId]/publish/page.tsx | 真实 release 元数据与回滚目标 |
| apps/web/src/app/dashboard/website/templates/page.tsx | 真实 gallery/import，去硬编码示例 |

## 新增文件（5）
| 文件 | 说明 |
|---|---|
| apps/web/src/lib/w3/responsive.ts | viewport → Device 映射 |
| apps/web/src/lib/w3/release-view.ts | 真实 publish/release 字段解析 |
| apps/web/src/components/w3/PublicSiteResponsive.tsx | 公开站响应式客户端壳层 |
| apps/web/src/lib/w3/__tests__/phase27-productization.test.ts | 7 项回归门禁（含 FIX-01/02） |
| apps/web/vitest.config.ts | Vitest `@/*` 别名对齐 tsconfig |

`types.ts`/`tree.ts`/`registry.ts` 经只读审查确认已具备所需契约，本轮未修改（无 diff）。

## 变更前后关键哈希
- api.ts 前 `3a5e9e71…` → 后 `2cfcc0aa…`
- api-client.ts 前 `56485af5…` → 后 `e4f526dc…`
- 冻结三哈希不变：session.guard `ae4ce7cd…`、platform.guard `1f2cf6c2…`、PAY-SM `b2eb4b06…`
"""

FILES["PHASE27_BACKUP_RESTORE_REPORT.md"] = HDR + """# Phase27 备份与恢复报告

- 修改前完整备份：`<BACKUP_ROOT>/GCOS_BACKUP_20261211_141434`
- 备份任务 ID：`TB3RwH`，耗时 57m42s
- 文件数：61,635
- 总字节：11,868,164,797（约 11.85 GiB）
- CRC：PASS
- 恢复样本：12/12 PASS
- 清理策略：`PRUNE_SKIPPED` / `NON_DESTRUCTIVE`（保留全部历史备份，未删未覆盖）
- 已知缺失：`<USER_HOME>/Downloads/GCOS-Win11一键启动包`（历史缺失，如实披露）

恢复指引见 `<BACKUP_ROOT>/GCOS_BACKUP_20261211_141434/restore_instructions/`。本轮未执行恢复操作；备份仅作为修改前基线用于生成 diff。
"""

FILES["PHASE27_W3_READONLY_ANALYSIS.md"] = HDR + """# W3 只读审查报告

修改前对 W3 全链路只读盘点，固定缺口清单：

| 组件 | 文件 | 现状 | 缺口 |
|---|---|---|---|
| 文档模型 | lib/w3/types.ts | 一页=一棵 BlockNode 树 | 无（已满足） |
| 树操作 | lib/w3/tree.ts | insert/move/group/ungroup/responsive 齐全，含循环/深度拒绝 | 无（已满足） |
| 组件注册 | lib/w3/registry.ts | 54 block type，6 安全 responsive token | 缺 renderer 对照门禁 |
| 渲染器 | lib/w3/render.tsx | 编辑/预览/公开站共用 SiteRenderer | 缺显式可渲染类型集 |
| 编辑器 | components/w3/EditorApp.tsx | 会话状态机完备 | 无自动保存；live 素材可能回退 demo |
| 响应式 | 公开站 | 固定 `device:"desktop"` | 需真实 viewport 映射 |
| 版本解析 | api.ts | 依赖旧 version 字段猜测 | 后端真实字段 current_release_id/release_no 未解析 |
| 模板中心 | templates/page.tsx | 硬编码示例模板 | 需接真实 gallery/import |

上述缺口构成本轮实施与修正的输入；未发现需要改动后端冻结边界的需求。
"""

FILES["PHASE27_COMPONENT_SYSTEM_REPORT.md"] = HDR + """# 组件系统与属性面板报告

## 54 组件门禁
`phase27-productization.test.ts` 将 `BLOCK_SCHEMAS`（54 项）与 `RENDERED_BLOCK_TYPES` 对照，断言无遗漏。测试 PASS：54 个注册类型全部可由唯一 `SiteRenderer` 渲染。

## 属性面板
- Inspector 仅投影 block schema 中真实存在的字段，未引入演示值。
- responsive override 仅合并 6 个安全 token（align/columns/width/spacing/visible/order），测试验证桌面保留源值、移动覆盖与 hidden。
- 测试：`effectiveProps()` 合并/隐藏行为 PASS。

## _SINGLE_ENGINE 不变量
编辑、预览、公开站三者共用 `render.tsx` 的 `SiteRenderer` / `BlockView` / `effectiveProps`。未新增第二 renderer、第二组件存储、W2 独立编辑器。
"""

FILES["PHASE27_DRAG_DROP_REPORT.md"] = HDR + """# 拖拽与嵌套结构安全报告

- 复用 `insertNode()` / `moveNode()` 作为唯一结构变更契约。
- 容器限制：`canHostChildren()` 校验，向文本等叶子节点插入返回「不能容纳子组件」。
- 循环嵌套拒绝：把父节点拖进自己子级返回「子级」错误。
- 深度限制：超过 `MAX_DEPTH` 的插入被拒绝。
- 键盘排序 `Alt+↑/↓` 走同一 `moveBlock` 契约，仅在单选时生效。
- 测试：上述三项结构安全断言全部 PASS；浏览器真实点击组件后触发 Alt+↓ 排序，请求日志含 draft 写入。

对齐参考线属于编辑器既有交互，本轮未引入新的对齐算法；未声称像素级智能参考线（如实披露）。
"""

FILES["PHASE27_RESPONSIVE_REPORT.md"] = HDR + """# 响应式报告

- 新增 `deviceFromViewportWidth()`：≤640 mobile、≤1024 tablet、其余 desktop；非法值回落 desktop。
- 新增 `PublicSiteResponsive` 客户端壳层，监听真实视口宽度转 Device，仍传唯一 `SiteRenderer`。
- `PublicSite.tsx` 的 `device` 改为 prop，移除硬编码 desktop。
- 两个公开站 RSC 入口（`/w/[slug]` 与 `/w/[slug]/[pageSlug]`）改接响应式壳层。

## 真实浏览器验证
| 视口 | 期望 device | 实测 data-w3-device | mode | 结果 |
|---|---|---|---|---|
| 1440×900 | desktop | desktop | public | PASS |
| 800×900 | tablet | tablet | public | PASS |
| 390×844 | mobile | mobile | public | PASS |

三视口均无横向溢出（overflowX=0），无「打不开这个网站」。测试 `deviceFromViewportWidth` 四项 PASS。
"""

FILES["PHASE27_PERSISTENCE_AUTOSAVE_REPORT.md"] = HDR + """# 持久化与自动保存报告

- 会话状态机新增 `autoSave` / `lastAutoSavedAt`，`save(reason)` 区分 manual/auto，新增 `setAutoSave`。
- 自动保存 effect：仅对 `source==="live"` 且 dirty 生效，停止编辑 1.8s 后写后端，成功只认 2xx；用 `autoSaveAttempted` ref 防重复。
- demo 会话手动保存只给提示、不写库；自动保存对 demo 直接返回 false。
- `beforeunload` 仅保护 dirty 的 live 会话。
- 真实会话素材索引失败时不再回退 `DEMO_FILE_MAP`（`imageUrl` 对 live 严格返回 null）。

## 证据
- 浏览器：自动保存开关 `自动开 → 自动关 → 自动开` 可切换（toggled=true）；编辑器状态栏显示「自动保存已开启」。
- API 请求日志：包含 `PATCH /website/pages/:pageId/draft` 真实写入请求（200/201），无失败。
- seed 脚本：`PATCH /draft` 返回 200，页面详情读回 2 个区块。
- 保存按钮在未 dirty 时为 disabled（正确行为，非缺陷）；浏览器 Ctrl+S 与按钮均走同一 save 契约。
"""

FILES["PHASE27_VERSION_RELEASE_REPORT.md"] = HDR + """# 版本历史与发布报告

- 新增 `release-view.ts` 解析后端真实字段：`current_release_id`、`previous_release_id`、`release_no`、`pages`、`theme_snapshot`，不依赖旧 `version` 字段猜测。
- `listReleases(websiteId, currentReleaseId?)` 根据当前 release 修正 `isCurrent`。
- 发布页展示真实 release 元数据、不可变页面版本数、主题快照字段数；明确标注「当前契约未提供按 release_id 读取历史区块快照的接口」。
- 回滚按钮 disabled 条件基于真实 `previousReleaseId`；提示显示真实 rollback target。
- `/versions` 仍重定向到 publish 页（无独立版本详情页，如实披露）。

## 证据
- 浏览器发布页：`hasReleaseMeta=true`、`hasRollback=true`、`hasImmutableNote=true`。
- `/releases` 与 `/publish` 端点真实调用（200）。
- 测试：`parsePublishState` / `parseReleaseSummaries` 五项断言 PASS（version=release_no、isCurrent、pages、themeSnapshot）。

## 未实现
- 任意历史版本快照预览：后端无接口，未伪造。
- 指定版本回滚：后端 rollback 无目标参数，仅能 current↔previous。
"""

FILES["PHASE27_TEMPLATE_CENTER_REPORT.md"] = HDR + """# 模板中心报告

- 删除硬编码示例模板数组，改为：
  - `GET /website/templates/gallery` 拉取真实精选模板；
  - `GET /website` 选目标站点；
  - `POST /website/templates/:templateId/import` 套用。
- CapabilityBanner 明示真实数据源与套用端点；无模板时显示空状态「后端没有可用的精选模板……不会用本地示例填充」。

## 浏览器证据
- `/dashboard/website/templates` 正常加载，真实 API 标识存在。
- 目标站点选择器显示虚构 P27 品牌站。
- `noHardcodedDemo=true`、`hasApiBanner=true`、`hasGallery=true`。
- 请求日志含 `/website/templates/gallery` 真实调用（200）。
"""

FILES["PHASE27_ACCESSIBILITY_REPORT.md"] = HDR + """# 键盘可访问性报告

- 保留既有 `role="button"` + `tabIndex=0` 画布节点与 Tab 顺序审计。
- 新增 `Alt+↑/↓` 同级上移/下移（仅单选生效，与属性面板同契约）。
- 快捷键说明弹窗新增条目：`Alt + ↑ / ↓` 在同级内上移/下移选中组件。
- 状态栏提示：`⌘Z 撤销 · ⌘S 保存 · Alt+↑↓ 排序 · Del 删除 · 自动保存已开启`。
- 输入态（INPUT/TEXTAREA/SELECT/contentEditable）下不拦截排序键，避免干扰输入。

## 证据
- 浏览器：快捷键弹窗可打开；选中组件后 Alt+↓ 触发排序，draft 写请求出现。
- 测试：结构操作契约 PASS。
"""

FILES["PHASE27_BROWSER_ACCEPTANCE.md"] = HDR + """# 浏览器验收报告

## 环境
- Web `http://127.0.0.1:3000`（Next 15.5.29，`next start`，`API_UPSTREAM` 指向隔离 API）
- API `http://127.0.0.1:3102`（隔离 PG16）
- 浏览器：Microsoft Edge（playwright-core 1.65.2，headless），桌面 1440×900 + 移动 390×844
- 虚构账号：`p27-merchant-1796982016@example.test` / `Phase25Test!123`（仅隔离库）

## 主验收（P27_BROWSER.mjs）
- API 请求 712 条：200×698、308×12、201×2，**0 个 4xx/5xx**。
- 登录成功进入新版商户后台；建站中心显示「统一内核」「W3」。
- 编辑器加载真实 P27 品牌站：`liveBanner=true`、`demoBanner=false`、2 个区块、真实组件面板/画布/属性面板。
- 自动保存开关可切换；快捷键弹窗可打开；组件可点击与键盘排序。
- 发布页含真实 release 元数据/回滚/不可变说明；版本页重定向 publish。
- 模板中心真实 API、零硬编码示例。
- 桌面/移动编辑器无横向溢出。

## 补充验收（P27_BROWSER_FOLLOWUP.mjs，两项修复后）
- 公开站三视口 device 匹配：desktop/tablet/mobile，mode=public，无「打不开」，overflowX=0。
- 公开站真实渲染「Phase27 隔离 W3 编辑器验收内容 / Powered by GCOS W3」。
- API 请求 40 条：200×36、308×3、201×1，0 失败。
- 保存往返：draft 写请求出现；保存后无失败、无残留 dirty。

## 截图
`runtime/browser/` 下 01–16 共 16 张真实截图（登录、建站中心、编辑器、快捷键、自动保存、设备、排序、保存、发布、版本、模板、公开站三视口、移动编辑器、保存后）。

## 判定
桌面与移动真实浏览器验收 PASS（隔离虚构环境）。
"""

FILES["PHASE27_TEST_QUALITY_REPORT.md"] = HDR + """# 测试质量门禁报告

| 门禁 | 命令 | 结果 |
|---|---|---|
| Web 单测 | `pnpm --filter @gcos/web test` | 2 files / 10 tests passed |
| Web typecheck | `pnpm --filter @gcos/web typecheck` | EXIT 0 |
| Web lint | `pnpm --filter @gcos/web lint` | 0 errors / 38 warnings（既有 warning） |
| Web build | `env NEXT_PUBLIC_DEMO_MODE=false pnpm --filter @gcos/web build` | EXIT 0，Next 15.5.29，65 页面 |
| Web format | `prettier --check`（6 变更文件） | All matched files use Prettier code style |
| API 单测 | `pnpm --filter @gcos/api test` | 142 files passed / 16 skipped；1050 tests passed / 182 skipped / 0 failed；EXIT 0 |
| API build | `pnpm --filter @gcos/api build` | EXIT 0（nest build） |
| baseline | `node scripts/verify-baseline.mjs` | PASS 21/21 |
| migration-ledger | `node scripts/verify-migration-ledger.mjs` | PASS 54/54 |

原始日志：`runtime/P27_API_TESTS.log`、`P27_API_BUILD.log`、`P27_WEB_BUILD.log`。
回归测试：`phase27-productization.test.ts` 7 项（54 组件、responsive、结构安全、viewport、release 解析、FIX-01、FIX-02）。

## 说明
格式化在浏览器验收后对 6 个源文件执行（仅空白），随后 test/typecheck 复跑通过；浏览器运行时产物为格式化前构建，行为一致（格式化不改语义）。
"""

FILES["PHASE27_SECURITY_REGRESSION.md"] = HDR + """# 安全回归与冻结边界报告

## 冻结三哈希（未变）
| 文件 | 当前 SHA-256 前缀 | 基线 | 结果 |
|---|---|---|---|
| apps/api/src/auth/session.guard.ts | ae4ce7cd… | ae4ce7cd… | MATCH |
| apps/api/src/platform/platform.guard.ts | 1f2cf6c2… | 1f2cf6c2… | MATCH |
| packages/contracts/src/payment-state-machine.ts | b2eb4b06… | b2eb4b06… | MATCH |

## 边界合规
- 本轮未改 `payment.ts`/`webhook.ts`/`amount.ts`、0006/0013/0014/finalize 签名、intent 白名单、退款语义。
- 未执行 0043/0044/0046；migration-ledger 54/54 未变。
- 未接真实 Provider/资金/真实身份；MFA enforce 关闭（隔离环境）。
- 所有虚构数据仅存在于隔离 PG16；环境口令重置仅针对隔离库 `gcos_app`（超级用户 migadmin），不涉及生产。
- P27-FIX-02 服务端绝对 base 在无 `API_UPSTREAM` 时保持相对路径（fail-closed，不伪造数据）；公开站无权访问时不展示任何替代内容（沿用既有 fail-closed）。

## 结论
`SECURITY_REGRESSION: PASS`、`FREEZE_BOUNDARY: PASS`。
"""

FILES["PHASE27_NEXT_PHASE_HANDOFF.md"] = HDR + """# 独立审查交接报告

## 交付概览
- 正式报告：16 份（本目录 `PHASE27_*.md`）
- 原始证据：`runtime/`（seed/diag/browser 脚本、API/Web 服务日志、测试/build 日志、浏览器结果与请求 JSON）
- 截图：`runtime/browser/` 16 张
- diff：`diff/`（12 修改 unified diff + 5 新增文件）
- 备份：`<BACKUP_ROOT>/GCOS_BACKUP_20261211_141434`

## 审查重点建议
1. P27-FIX-01 / FIX-02 的最小修复是否越界（均局部、fail-closed）。
2. `resolveApiBase()` 服务端绝对路径拼接是否覆盖生产配置（需部署时提供 API_UPSTREAM）。
3. 公开站响应式壳层是否引入第二 renderer（应无，仍用 SiteRenderer）。
4. 21 项判定中 NOT_IMPLEMENTED/BLOCKED_EXTERNAL 是否如实披露。
5. 环境口令重置是否严格限定隔离库（未触碰生产）。

## 明确未授权/未启动
- 未执行 0043/0044/0046。
- 未启动 Phase28。
- 未接入真实 Provider/资金/身份/云部署。
- 等待 ChatGPT 独立审查后再决定下一步。
"""

for name, content in FILES.items():
    (BASE / name).write_text(content, encoding="utf-8")

print(f"generated {len(FILES)} reports")
for name in FILES:
    print(" -", name)
