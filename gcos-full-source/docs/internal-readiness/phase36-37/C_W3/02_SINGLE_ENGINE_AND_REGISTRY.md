# C_W3 02 · 单一引擎与 Schema/Renderer 一致性

> Phase36 W3 产品级收敛 · 证据见 `evidence/e2e-run/report.json`、`evidence/unit-tests-final.log`

## 结论：PASS — 未引入第二套引擎

全工作区核查（源码 + 程序化比对 + 浏览器实测）：

| 项 | 权威文件 | 数量 | 证据 |
|---|---|---|---|
| 前端 Block Registry | `apps/web/src/lib/w3/registry.ts` | 1 | 全 `apps/web/src` 仅 1 处 `export const BLOCK_SCHEMAS` |
| 服务端权威 Registry | `apps/api/src/website/block-registry.ts` | 1 | 全 `apps/api/src` 仅 1 处 |
| Renderer | `apps/web/src/lib/w3/render.tsx` `SiteRenderer` | 1 | 编辑/预览/公开站三场景共用 |
| Page Schema | `draft_blocks` 一棵 BlockNode 树 | 1 | `lib/w3/types.ts` |
| 保存链 | `PATCH /website/pages/:pageId/draft` | 1 | `lib/w3/api.ts:saveDraft` |

- 前端/服务端/renderer 三处 block type 集合程序化比对：`54 = 54 = 54`，无差异。
- 门禁测试 `phase27-productization.test.ts` 断言 54 个注册类型全部在 `RENDERED_BLOCK_TYPES` 中；最终单测 82/82 通过。
- 真实浏览器 E2E step 2：编辑器加载真实后端会话（6 个真实 block），公开站 step 11 以 `data-w3-mode="public"` 同一渲染器渲染 7 类 block，无 demo 回退。

## W2/W1 派生
- `quick/page.tsx` 只调 `templateGallery()` 后跳统一 W3 模板/编辑内核，注释明确"不自建第二套引擎"。
- `retired-old-ui-src/` 是归档文档副本，不在编译范围。

## 缺口
- G3（跨组）：服务端 `block-registry.ts:126` 注释仍引用已不存在的 `apps/web/src/lib/website-blocks.ts`。该文件属 api 源码（非 C 组所有权），已报 team-lead 协调，未改。
