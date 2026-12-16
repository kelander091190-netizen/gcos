# W3_KERNEL_INTEGRITY_REPORT — W1/W2/W3 共用建站内核完整性守卫

- 任务：`GCOS-NEXT-PLATFORM-SECURITY-COMMERCE-AND-MEDIA-CLOSURE-001` 回归守卫 · WP-1（只读核查）
- 负责人：w3-lead
- 性质：**只读核查**，未改任何源码 / 配置 / DB / 迁移，未执行任何 Git 操作、未写 I 盘
- 权威工作区（E）：`E://AI智能//2026-11-27-22-41-29//GCOS_WORKSPACE_20261127`
- 只读参考克隆：`C://Users//Administrator//gcos_git_work//gcos_remediation_clone//gcos-full-source`
- 快照时间：2026-12-16 13:24:21 +08:00（内核复核；并行改动仍在进行，见 §5 说明）
- 证据：`evidence/w3/kernel_files_hashes.tsv`、`evidence/w3/public_surface_adjacent_hashes.tsv`、`evidence/w3/official_hashes.tsv`、`evidence/w3/round_diff_vs_clone.tsv`、`evidence/w3/snapshot_meta.txt`

## 1. 结论摘要

1. **W1/W2/W3 共用 Website / Page / Block / Renderer 内核共 52 个文件，E 盘与交付克隆逐个 SHA-256 比对：52/52 `IDENTICAL`，0 个 DIFF、0 个缺失。**本轮改动未触及任何内核文件。
2. 关联公开面文件（SEO 事实来源、robots/sitemap route handler、官方首页与布局）6 个，**6/6 `IDENTICAL`**。
3. `apps/web/public/official/**` 7 个文件，SHA-256 与历史基线（`docs/dual-admin-acceptance/source_alignment.csv` / `baseline_delta.csv` 记录的 official 哈希）**7/7 MATCH**；文件未缺失、未被替换、大小与 mtime 未变（mtime 仍为 2026-12-08，早于本轮）。
4. **未发现破坏。** 本轮 65 项差异/新增文件（48 CHANGED + 17 ONLY_E，快照 13:22）全部位于 media / ops / files / db / platform outbox / web media 页面 / 配置等非内核区域；无一是 kernel 文件。
5. `apps/web/tsconfig.json`：本守卫**未修改**（未执行任何写操作）。观察到的 mtime 变化（2026-12-16 13:25:36）来自并行 `next build`（输出目录 `.next-87-final-b3/`，13:26 生成）自动追加 include `.next-87-final-b3/types/**/*.ts`，非 w3-lead 所为。当前 E vs 克隆 include 差异为 E 独有 4 条（`.next-79-final`、`.next-79-login-fix`、`.next-79-tasks`、`.next-87-final-b3`）；按纪律该文件**不得提交**，交 team-lead 统一处理。

## 2. W1/W2/W3 共用内核文件清单 + 哈希比对（52）

> 说明：`sha256_E` 取自 E 盘当前文件；clone 列在 `evidence/w3/kernel_files_hashes.tsv` 中逐行记录，全部与 `sha256_E` 相同（`IDENTICAL`）。以下 52 项为**非测试**源码：前端 `lib/w3`（19）+ `components/w3`（9）+ 路由 `app/(buyer)/w`（2）+ `app/(buyer)/s`（2）+ `app/dashboard/website`（9）+ 后端 `apps/api/src/website`（11）。

| 文件路径 | 字节 | SHA-256 | 职责 |
|---|---:|---|---|
| `apps/api/src/website/block-registry.ts` | 36275 | `ef0f9102b6cf0b19e55c1486a3190d50c87026a56266a3a7eb319a4ca545ba71` | 服务端权威Block Schema注册表(validation authority) |
| `apps/api/src/website/public-website.controller.ts` | 2938 | `6934278165d9c95460e4e1725a8bce0f4321e73f6311fcf5583c7dba8d33ea20` | 公开站端点 GET /public/websites/:slug |
| `apps/api/src/website/public-website.dto.ts` | 1947 | `50a69b682424d1aff0e97ddb94696fbb88fcdbaf8793399205762dfbce3ad224` | 公开站DTO |
| `apps/api/src/website/public-website.service.ts` | 14106 | `dae06e1babd0766faecd295d075278a2f107e14e9798160785d5ac987d3857c7` | 公开站投影(只读Release快照,fail-closed) |
| `apps/api/src/website/site-settings.ts` | 11093 | `3b41cab70ed3f48ae8a94b1f8874ec658a3639b9a7371184d40739b1b69228b3` | 站点SEO/主题设置校验 |
| `apps/api/src/website/template-gallery.ts` | 3227 | `2366018fc86ac32111ab963390ec9c7e0903f0a17915f9cf4cd2d5ba859ae1e5` | 精选模板 |
| `apps/api/src/website/template.service.ts` | 10938 | `c894e580d55aaccb37fdb07dd14d26ffcd5ab96ec0c48224acdeaca395b276a6` | 模板服务(导出/导入/详情) |
| `apps/api/src/website/website.controller.ts` | 13226 | `b3b20ee1496d14d8fed30d00dff81a15d01e7beacb4f3f594f11216c8da8895c` | 官网管理路由 |
| `apps/api/src/website/website.dto.ts` | 9221 | `381dd7c71b9e4ba187afb5d15c513b10183841d9e5e46736f8cf71e8b95a48d2` | 官网DTO |
| `apps/api/src/website/website.module.ts` | 760 | `be25c682745b9a9039d6d78aa4d986fa3ee00a63cf412ef923e2445a9304ec00` | WebsiteModule装配 |
| `apps/api/src/website/website.service.ts` | 50564 | `41c2de4b3508a3e85317e15c405da446f998133ffb56cf90fca0546b08f2a6c8` | 官网/页面/发布核心服务 |
| `apps/web/src/app/(buyer)/s/[slug]/page.tsx` | 8703 | `ca97e477ac27adbfd2c4cef7f1c3e58db4dd20f835e00ae468a4822bfc113a25` | 公开店铺页 /s/:slug(公开商品) |
| `apps/web/src/app/(buyer)/s/[slug]/products/[id]/page.tsx` | 5839 | `b3200806099077582c8aa5e177893dc2f0574c70e888d50cb6c56fc924c2283f` | 公开商品详情页 |
| `apps/web/src/app/(buyer)/w/[slug]/[pageSlug]/page.tsx` | 1881 | `64cf95bcea862712e4d4c09a072fa8d88a05b66c6a8b2a80388e95341339b92f` | 公开站子页路由 /w/:slug/:pageSlug |
| `apps/web/src/app/(buyer)/w/[slug]/page.tsx` | 2737 | `278fa0ef676d72adcb6d4fd8f8a58e060a0d3c2dc41a92b15a709d57eac9b7c1` | 公开站首页路由 /w/:slug |
| `apps/web/src/app/dashboard/website/editor/[pageId]/page.tsx` | 613 | `f6fe17e2bf97013263aeeb5debbac1a8cbcd800741ec89918d3f58bce39400fa` | W3编辑器入口(页) |
| `apps/web/src/app/dashboard/website/editor/[pageId]/pages/page.tsx` | 336 | `69799b1d831c50ee282bdfcf4e34adc82d4b2855594d9d310467721a960c0386` | 编辑器-页面管理 |
| `apps/web/src/app/dashboard/website/editor/[pageId]/publish/page.tsx` | 16017 | `902759e391452e3bd2b97e525c3e9bdff62b4f7678697a7970981f21461ee213` | 编辑器-发布 |
| `apps/web/src/app/dashboard/website/editor/[pageId]/versions/page.tsx` | 17310 | `70bd28f96f6820052b1fe9592e7a148f1cb7698434fbbe156887f5e2125c49c6` | 编辑器-版本(含SiteRenderer预览) |
| `apps/web/src/app/dashboard/website/editor/page.tsx` | 11191 | `4274fd5e14934adee0ccde994797b7e6be5137bf038e3097ad514b5b7a8428e7` | 编辑器总览 |
| `apps/web/src/app/dashboard/website/page.tsx` | 6616 | `5e8266f6472d66c9113a87a108b9f295909a1923ec5701e5770f07a6d0984041` | 建站工作台总览 |
| `apps/web/src/app/dashboard/website/quick/page.tsx` | 3277 | `2fa6e79553e4f5784f1fef2ead05ad7b4d71806ae13a3da6c75d309aa1a4adad` | W1 快速建站 |
| `apps/web/src/app/dashboard/website/template/page.tsx` | 3334 | `d88b49d02b45e1c5a322a4d0156f119345df78acc84eb9cd613b36a624ecd45c` | W2 模板建站 |
| `apps/web/src/app/dashboard/website/templates/page.tsx` | 22091 | `1d45f5b0d4246a3335c7c874d75df6a711bfb005e61c008ab70c5f0eb20cf81d` | 模板中心 |
| `apps/web/src/components/w3/Canvas.tsx` | 36435 | `18404b013f040845496fb5c5a4538f6942b10adf8172d0a2ff1024dc21779bb7` | 画布/DnD/拖放提示/自由定位/辅助线 |
| `apps/web/src/components/w3/Chrome.tsx` | 9380 | `f828e0b2958c16f84cdcf027634a170954245830b5779e5650579122a87f99bc` | 区块选中框与工具条 |
| `apps/web/src/components/w3/EditorApp.tsx` | 15730 | `2b9fd1b4c3a387ce18ea6cfa5241626ac910a6aecdd7d15a7adc8645a1a0bf77` | 编辑器主体(快捷键/自动保存1800ms/布局) |
| `apps/web/src/components/w3/Inspector.tsx` | 37126 | `8820ad07a35e6ccf9f125f443bffcb0991a7ccce0b3ee621db252cf85a8f4116` | 属性/响应式面板 |
| `apps/web/src/components/w3/LeftPanels.tsx` | 59394 | `9eb1962eea60779e23a0a51d56f4ac5765a6aba7822c133a88630d52c0d7f9de` | 模板/页面/区块面板 |
| `apps/web/src/components/w3/PublicSite.tsx` | 6940 | `634bfc1b65ad6b97560d86a56aa8f5b20d18547f53f69ef590412826435315ef` | 公开站视图PublicSiteView+demoData(调用SiteRenderer) |
| `apps/web/src/components/w3/PublicSiteResponsive.tsx` | 1260 | `670db6250c0f8726197f39dbc6b44c842509dbc47a333d665571a7220f8411ba` | 视口->Device响应式壳 |
| `apps/web/src/components/w3/TabOrderAudit.tsx` | 5976 | `c9a78f81885bb0c4149b926e070714ab18f20b92d1cf289eedc26087e013afd7` | 离屏Tab顺序审计UI |
| `apps/web/src/components/w3/TopBar.tsx` | 25334 | `1bf98be3e47c3f670dc5fe72c6f00a56e7944d44041c032ff3385bc9d108e0b4` | 顶栏(设备预览/保存/发布/撤销重做) |
| `apps/web/src/lib/w3/a11y.ts` | 4920 | `54f392bd29ec3a36defe160fe8496c820358d12d052105b25a75e2aafdd6da1e` | Tab顺序审计纯函数(auditTabOrder/真实Tab规则) |
| `apps/web/src/lib/w3/api-endpoints.ts` | 783 | `04637b85767780ab98d0c60a82f87cc21f0e53cf7b29226f197a9858b8161216` | W3 API 路径常量 |
| `apps/web/src/lib/w3/api.ts` | 31360 | `24613c66eadbf3c48fe3ae671f9d284f666bf326d124a5de35f910da2cae3b34` | W3 前端API适配层(含 exportTemplate) |
| `apps/web/src/lib/w3/build.ts` | 1259 | `2c878123fc7c33e588b2f44da0150618ed65b0c8f5d8940e312ee9287877c059` | 区块构建辅助(buildBlock) |
| `apps/web/src/lib/w3/demo.ts` | 9344 | `6029abbb679d9a0c7f29c580be5dc553fd536ea502667f9eb4c6979c12b6e15c` | 本地演示会话数据(DEMO_SITE/DEMO_PAGES等) |
| `apps/web/src/lib/w3/display.ts` | 8390 | `75016e9de5092520aff1dac5bfba7a7a64a629857f05b85970b78a5766dbcaa0` | 展示/价格文案辅助 |
| `apps/web/src/lib/w3/inline.ts` | 843 | `cb1a4799f72fa118cdb061c590f45f96a6f580c5104b143b8d3e87326e099b38` | 内联文本编辑字段映射 |
| `apps/web/src/lib/w3/presets.ts` | 11698 | `c462fdad73f6840acad6f3b463527d925cac85b9e82b566709c6c0ca8739965e` | 区块/主题预设 |
| `apps/web/src/lib/w3/quality.ts` | 3547 | `1c9b1941fadce99687e070d76cbed3394e271b2008c1dff42696292e7b3848fa` | 质量检查辅助 |
| `apps/web/src/lib/w3/registry.ts` | 33624 | `08fe7f0e0571aa7924b05c6e7a5d7e72ae4eaa29d9d6f80d2265b86ce9e257d6` | 前端Block Schema注册表(54类型/BLOCK_SCHEMAS/BLOCK_TYPES/MAX_DEPTH) |
| `apps/web/src/lib/w3/release-view.ts` | 8385 | `7e082170ec72b0e4e7f164190aa2292c8208e2d6c3e564f32813cfa081f753f8` | Release/Publish视图解析(不可变快照) |
| `apps/web/src/lib/w3/render.tsx` | 58419 | `2ead4ce4b89ba5ade17be4e632493f5acd012f52047e8f8ef788566b30db7796` | 唯一SiteRenderer(edit/preview/public三态) |
| `apps/web/src/lib/w3/responsive.ts` | 796 | `69bb6577263487719ef724257aa25f405f3d131a7f30d38c4fd3ef514a0f9b1e` | 视口->Device映射与断点 |
| `apps/web/src/lib/w3/session.ts` | 66816 | `5d07d73c25739452292456e2f214bd2468492be1c9f46d45aa3ca2b54ee33d8a` | 编辑器会话状态机(保存/冲突/撤销重做/自动保存) |
| `apps/web/src/lib/w3/template-view.ts` | 10398 | `622d6e2888cd1cc67e164155756ee4e0ba08126d07744f43391c6615f13da914` | 模板详情/导入前预检解析 |
| `apps/web/src/lib/w3/tree.ts` | 16602 | `ee1c0052ddcbe677e439d5bf6cdc60896a502ae6a55c742c47a391155a042ce1` | Block树操作(insert/move/group/remove/update) |
| `apps/web/src/lib/w3/types.ts` | 2879 | `c29f2e49294b1cc6a0ff40539fa2921be1b9f4dfbb733d61dcc2359bb3700fbf` | W3文档/块类型定义(BlockNode/PageDoc) |
| `apps/web/src/lib/w3/useProducts.ts` | 3044 | `1166fcbe147df1fca7d19522828270548362b569acdf9bf30bd537d9aa9b161a` | 商品数据源三态(live/demo/unavailable) |
| `apps/web/src/lib/w3/validate.ts` | 15730 | `da1ebf51c01d3f5be2c51631e208e50c01f59c8c66540884542945981373d1d5` | 客户端文档校验 |

**比对结论**：52/52 IDENTICAL（0 DIFF、0 MISSING）。`evidence/w3/kernel_files_hashes.tsv` 中 `status` 列逐行为 `IDENTICAL`。

## 3. 关联公开面文件（6）— 亦未改动

| 文件路径 | 字节 | SHA-256 | 状态 |
|---|---:|---|---|
| `apps/web/src/lib/seo/static-seo.ts` | 5155 | `91ff0252bc6c2abb579513a17076241b178acc0692a70c59ecca4ab5a38d7c9a` | IDENTICAL |
| `apps/web/src/app/robots.txt/route.ts` | 1001 | `6a7b85f0dff46f3d6c13a7994e3922a6eebe9221e2e7bcc7a5991b91a62bf8c4` | IDENTICAL |
| `apps/web/src/app/sitemap.xml/route.ts` | 1061 | `4a13a5b4c94cf182f0d5922744502e8a648092490b402aa6f4ad2987e376bf87` | IDENTICAL |
| `apps/web/src/app/(marketing)/page.tsx` | 24610 | `6645e66ef4c273811de692b27b367f5bc7ec772d51cb070c67d72e9d5936ab07` | IDENTICAL |
| `apps/web/src/app/(marketing)/layout.tsx` | 394 | `2a06392a9ff27c6a378b466c40e36a1744c9d17fd8bb4dc192affb97817b299c` | IDENTICAL |
| `apps/web/src/app/layout.tsx` | 493 | `356ffff799ce002c36649a2d84d1425b0ab178d1707d2efbafbfd5cee3a494aa` | IDENTICAL |

## 4. `apps/web/public/official/**` 完整性核对

- 目录：`apps/web/public/official/`，共 **7** 个文件（`cms.css`、`index.html`、`logo.svg`、`site-static.css`、`site-static.js`、`style.css`、`v2.css`）。
- **与克隆比对的口径说明（如实）**：交付克隆（`delivery/full-source-20261214`）中**不存在 `apps/web/public/` 目录**（`public/**` 是 E 盘独有、未跟踪的静态资源，见 `BASELINE_LOCK_REPORT.md §2.2`）。因此无法与克隆逐字节比对；改为与历史已记录基线比对：`docs/dual-admin-acceptance/source_alignment.csv` 与 `baseline_delta.csv` 中记录了 `apps/web/public/official/*` 的 SHA-256 且标注 `UNCHANGED_SINCE_OLDEST_BACKUP`。本轮 7 个文件全部与之 **MATCH**。

| 文件 | 字节 | SHA-256（当前 E） | 与历史基线 |
|---|---:|---|---|
| `cms.css` | 30330 | `7fd06bd0aec05c8977777ea37a59560f1b78cda4a605268926d1eba627d5a0e3` | MATCH |
| `index.html` | 85111 | `d418c62c327c5eb5b659f2599259ed15556276bb062ec301b76ef79fc2627844` | MATCH |
| `logo.svg` | 1944 | `20a947b18be037f6063e186cbd29c3e7507a5a859f8da936e194aa67010f3503` | MATCH |
| `site-static.css` | 1040 | `6157f67c07c9594674a66ffcb9e0c08e5ee030038ceba58ce9a4f1667363e819` | MATCH |
| `site-static.js` | 1609 | `da392ae534aa544406bdcc4e4e9aaed8e19020085c8aee1777357a9dffe00a1f` | MATCH |
| `style.css` | 43287 | `44804f4492a7869b1bc019beed4126464afafef2298ec988f3819679b5717bd8` | MATCH |
| `v2.css` | 45035 | `b0c7eeae8464beb3a16358d7d04fb1486ca5b0f2dc6a459ee19ce8e45b128b27` | MATCH |

- mtime：`index.html` 为 2026-12-08 04:11，其余为 2026-12-08 04:01/04:02（`date` 查看为 Dec 8），**早于本轮（2026-12-16）**，佐证未被本轮触碰。
- 本轮**未执行任何对 `public/official/**` 的写/删/替换操作**；`evidence/w3/official_hashes.tsv` 为只读哈希快照。

## 5. 本轮改动隔离性（内核之外）

- `evidence/w3/round_diff_vs_clone.tsv` 记录 E vs 克隆在 `apps/web/src` 与 `apps/api/src` 的全部差异（快照 13:22）：**48 CHANGED + 17 ONLY_E = 65**。
- 按区域分布（全部落在非内核区域）：
  - `apps/api/src/media` 20、`apps/api/src/ops` 14、`apps/web/src/app/dashboard/media` 10、`apps/api/src/files` 6、`apps/web/src/__tests__` 2、`apps/web/src/app/platform` 2、`apps/web/src/lib/media` 2、`apps/api/src/db` 2、`apps/web/src/app/t` 1、`apps/web/src/components/media` 1、`apps/web/src/components/platform` 1、`apps/web/src/config` 1、`apps/web/src/lib/ops` 1、`apps/web/src/lib/platform` 1、`apps/web/src/lib/public` 1。
- **这些区域与 §2 的 52 个内核文件无交集**；`apps/api/src/website` 全目录 25 个文件（含测试）与克隆完全一致。
- **并行进行说明**：本轮为多组并行实施；快照 13:22 之后 `apps/api/src/media` 仍有新增文件（如 `media-public.controller.ts`、`media-public-tracking.service.ts`、`platform-media.controller.ts`、`media-phase2.test.ts`）与 `media.controller.ts` 等改动（媒体域，非内核）。内核 52 项在 13:24:21 复核仍为 0 变化（`changed_since_snapshot=0`）。若后续并行改动触及内核，应重新核验。

## 6. 未执行 / 限制（如实）

- 未执行 `next build`（本 WP 只要求 `tsc --noEmit` 与 vitest；`tsc`/`vitest` 结果见 `PUBLIC_SURFACE_REGRESSION_REPORT.md` §5）。
- 未做浏览器 E2E（非本 WP 要求）。
- 哈希为对 E 盘当前文件的只读计算；克隆为只读参考，未执行任何 git 命令。
- 克隆无 `public/`，official 以历史基线哈希对照（见 §4 口径说明），非"克隆一致"——如实标注。

## 7. 边界声明

- 只读核查；只写本报告与 `evidence/w3/` 证据文件；未改任何源码/配置/DB/Migration；未执行 Git 操作；未写 I 盘；未改 `apps/web/tsconfig.json`；未改 `apps/web/src/app/**` 任何页面。
