> 阶段：**GCOS-PHASE27-W3-CREATOR-BUILDER-PRODUCTIZATION-001**
> 唯一 PRD：`GCOS_全球創作者商業作業系統_完整整合版生產級PRD_v2.2.docx`
> 权威工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
> 环境：隔离 PG16 `gcos_full_mig_verify_008` + 隔离 API `127.0.0.1:3102` + 隔离 Web `127.0.0.1:3000`
> 口径：全部账号/站点/页面为**虚构隔离数据**；商用发布 `NOT_READY`。

# Phase27 变更文件清单

修改前基线：`I:/GCOS/GCOS_BACKUP_20261211_141434/source_code`。完整 unified diff 见 `diff/`。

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
