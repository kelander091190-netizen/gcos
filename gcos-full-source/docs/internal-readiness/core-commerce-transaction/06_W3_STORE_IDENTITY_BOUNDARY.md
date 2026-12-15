# 06 — W3 / 店铺公开身份边界核查

- 任务：`GCOS-CORE-COMMERCE-TRANSACTION-SYSTEM-COMPLETION`（P0，ChatGPT 独立审计）· Task #71
- 负责人：w3-lead
- 性质：**只读源码核查**，未修改任何源码 / Migration / DB / 配置
- 基线：`delivery/full-source-20261214` HEAD `cb31952c24cb1d11064865a30fb5cb539fafd9d5`（team-lead 提供口径；本轮只读未提交）
- 权威工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`

## 结论摘要

1. **Store.slug 与 Website.slug 不是同一字段**，分属两个领域、两张表、两条 API 维护，且分别有独立的全局唯一索引；二者通过 `website.store_id` 关联，一个 site 会投影出 `store_slug` 供结算入口使用。二者**允许不同值**，不是同一身份。
2. `/s/{slug}`（公开店铺）数据源 = `public_store_index` + `product`（Category Policy + Product Publish），与 W3 网站发布**无关**；`/w/{slug}`（W3 发布页）数据源 = `public_website_index` + 不可变 Release 快照，需 `website.status='published'` + 有效 `current_release_id`。
3. `demo.ts` 的 `demo-site-studio-koto` / `studio-koto` 是**本地演示会话的机器标识**；全局仅 `/w/[slug]`、`/w/[slug]/[pageSlug]` 在 API 不可达时按该 slug 回落到演示内容，且**显式渲染「演示站点」横幅**（"不代表任何商户的真实网站"）。营销页与平台后台示例商户均已改为 `.invalid` / `your-brand.example` 并带"示例数据"标注，**未发现把模板 demo 当真实商户展示的页面**。
4. 商品公开可见性由 **Category Policy（`product_category_policy` 状态 `allowed`/`restricted`）+ Product Publish（`product.status='active'` && `type='digital'`）+ Store 公开（`public_store_index.is_public`）+ 租户 active** 共同决定，**与 Website 是否发布无关**。

---

## 1. Store.slug 与 Website.slug：字段/领域/表/API 权威

| 维度 | Store.slug | Website.slug | 是否同一字段 |
|---|---|---|---|
| 领域 | 店铺（交易/公开店铺） | W3 建站（站点公开身份） | **否** |
| 物理表 | `store.slug`（`infrastructure/db/0002_store.sql:16`，CHECK `:23-24`，唯一索引 `store_slug_active_uq :32-33`，COMMENT `:49`） | `website.slug`（`infrastructure/db/0011_website_builder.sql:38`，CHECK `:47-48`，唯一索引 `website_slug_active_uq :55-56`） | 两张独立表、各自独立全局唯一约束 |
| 权威 API | `POST /store`（`store.service.ts:15 RESERVED_SLUGS`、`assertSlugAllowed :57-67`、`create :…`），DTO `store.dto.ts:15-17/53-55`；公开 URL `store.controller.ts:52/61/70` → `/s/${data.slug}` | `POST /website` / `PATCH /website/:id`（`website.service.ts:218 createWebsite/223 assertSlugAllowed/271 update/278/287-293`），DTO `website.dto.ts:35-36/65-66/266-267`；公开 URL `/w/${slug}`（`w/[slug]/page.tsx`） | 各自领域服务端校验（同一正则 `^[a-z0-9]+(-[a-z0-9]+)*$`，长度 3-40），互不复用 |
| 关联关系 | 被 `website.store_id` 引用（`0011:36` FK `:45`） | 建站时取租户下第一个 active store：`website.service.ts:224-233 SELECT id FROM store WHERE tenant_id=$1 AND deleted_at IS NULL LIMIT 1`，写入 `website(store_id,…)`（`:238-240`） | 关联键是 `store_id`，**不是 slug** |
| 投影字段 | `public_store_index.slug`（`0006_orders_delivery.sql:37-44`，由 trigger `gcos_sync_public_store_index :51-75` 同步） | `public_website_index.slug`（`0011:253-261`，trigger `:270`、`:286-287` 仅发布索引） | 两个独立公开索引 |
| 交叉暴露 | `WebsiteView.store_slug`（`website.dto.ts:304-314`）注明"该站点绑定的店铺的公开 slug（= public_store_index.slug），仅当 is_public=true 才有值"；`website.service.ts:203-206` 用 `psi.slug AS store_slug` JOIN `public_store_index` | 同左 | 前端用 `store_slug` 生成真实结算路由 `/checkout/{storeSlug}/{productId}`（`website.dto.ts:309-313`、render.tsx:173-181） |

**边界澄清**：slug 不是跨表主键；`website.slug` 决定 `/w/{slug}`，`store.slug` 决定 `/s/{slug}`，二者可不同。风险点：运营/客服若假设两者相同会定位错站点；`store_slug` 随店铺公开状态变化可能为 null（`website.dto.ts:311`），前端必须按"无法结算"降级，不得拼接旧值。

---

## 2. 公开店铺页 `/s/{slug}` 与 W3 发布页 `/w/{slug}`：真实数据源与发布状态

### 2.1 `/s/{slug}` 公开店铺页

- 前端：`apps/web/src/app/(buyer)/s/[slug]/page.tsx:12-13`（`dynamic='force-dynamic'`）、`:28 getPublicStoreProducts(slug)`；三态 `live/empty/error`（文件头注释 `:8-16`），失败显示明确错误态 + request_id（`:33-49`），**不回落示例商品**。金额用服务端 `display_amount`（`amount_status==='OK'`）或 `presentMoney`，不固定除 100（`:18-25`）。
- 后端：`apps/api/src/order/public-order.controller.ts:17 @Controller('public')`、`:24 GET stores/:slug`、`:27 GET stores/:slug/products`、`:41 GET stores/:slug/products/:id`；**无 SessionGuard**（文件头 `:9-14`：买家是 guest，安全依赖公开 slug + 高熵 access token，业务读在 service 层 RLS）。
- 数据源：`order.service.ts:176-241 listPublicProducts` — 先查 `public_store_index`（`:177-178`），校验 `is_public`、租户 active（`:185-190`）、`store.is_public=TRUE AND deleted_at IS NULL`（`:199-203`），再查 `product`（Category Join + status active + type digital，`:211-224`）。
- 发布状态语义：店铺公开 = `store.is_public`（`store.controller.ts:45-52/61/70` 的 publish endpoint），**与 website 发布无关**。

### 2.2 `/w/{slug}` W3 发布页

- 前端：`apps/web/src/app/(buyer)/w/[slug]/page.tsx:12-13`；`:19 api.getPublicWebsite(slug)`；成功且 `pages.length>0` 渲染 `source:'live'`（`:22-38`），商品/图片白名单原样透传、缺字段保持 undefined（`:31-34`）；仅 `slug===DEMO_SITE.slug` 回落 demo（`:41-42`）；其它失败显示 `WEBSITE_NOT_PUBLISHED` + request_id，不展示替代内容（`:45-64`）。子页 `/w/[slug]/[pageSlug]` 同构（该 page.tsx:30-45）。
- 后端：`apps/api/src/website/public-website.controller.ts:17 @Controller('public/websites')`、`:21 GET :slug`、`:45 GET :slug/images/:fileId`。
- 数据源与 fail-closed：`public-website.service.ts:117-166` — 只从 `public_website_index`（slug + ids + `current_release_id` + `is_public`）解析；校验 `is_public && current_release_id`（`:123`）、ULID 格式（`:128`）、`website.status='published'`（`:144`）；**只读 current Release 快照**（`:155-166`），`:24-26` 注释"Draft blocks are never queried"、`:166` 重复"ONLY the immutable release snapshot is read"。`:140` 再取 `store.slug AS store_slug` 供结算。
- 发布状态语义：需 `website.status='published'` + 有效 `current_release_id` + release 归属校验，失败统一 `notPublic()`（`:68` uniform fail-closed）。

**边界澄清**：`/s/{slug}` 不需要 W3 发布；`website` 未发布不影响店铺商品公开。反之 W3 站发布也不自动公开店铺。两条链完全解耦，各自 fail-closed。

---

## 3. `lib/w3/demo.ts` 的 `demo-site-studio-koto` / `studio-koto`：机器标识 vs 真实展示

- 定义：`apps/web/src/lib/w3/demo.ts:16-21 DEMO_SITE = { id:'demo-site-studio-koto', name:'示例站点', slug:'studio-koto', status:'draft' }`；文件头 `:1-9` 明确"本地演示会话数据"、商品带 isDemo 且演示绑定阻断发布、素材本地 SVG 占位、会话顶部常驻"演示会话·未连接后端"、保存/发布不做假成功。
- 使用点（全库仅这些，`grep studio-koto` 仅 demo.ts 本体 `:17/:19`）：
  - `/w/[slug]/page.tsx:4,7,41-42` 与 `/w/[slug]/[pageSlug]/page.tsx:4,7,37-38`：API 不可达时仅当 `slug===DEMO_SITE.slug` 回落 `demoData()`。
  - `PublicSite.tsx:177-188 demoData()`（`source:'demo'`）、`:112/116/131` 判定 demo 数据源；`:140-145` **显式可见横幅**："演示站点 / 未连接建站后端，以下内容是本地演示数据，不代表任何商户的真实网站。"
  - `session.ts:17,1927`（演示会话初始 state）、`useProducts.ts:14,50,84`（demo 商品 + isDemo 角标，render.tsx:541/589）。
- 营销页 / 平台后台示例：`apps/web/src/app/(marketing)/page.tsx` 产品预览用 `your-brand.example`（非 studio-koto），且 `grep studio-koto` 在 marketing 与其他页面 0 命中；`lib/admin-pages.ts:1` 标"示例数据"，rows 用 `example.invalid`（`:40-45` 等），`SimpleTablePageView.tsx:179-180` 显示"示例数据·未连接运行态接口"，`:234` 标"（示例）"；`platform/(console)/merchants/page.tsx:46` 显示"示例数据/真实后端数据"。

**结论**：`studio-koto` 是**演示会话/演示站点的机器标识**，不是真实商户 slug；唯一对外展示路径 `/w/studio-koto` 在无后端时回落 demo 且强制显示"演示站点"横幅。**未发现页面把模板 demo 当真实商户展示**（frontend-lead 任务 #63 已清理信任文案，营销页已无 `studio-koto.gcos.shop`）。

---

## 4. 商品公开可见性决策链（非 Website 发布）

| 判定环节 | 源码 | 规则 |
|---|---|---|
| 店铺公开 | `order.service.ts:177-190`、`public_store_index.is_public` + `gcos_tenant_is_active` | 店铺不公开/租户停用 → `ORDER_STORE_NOT_PUBLIC`（fail-closed） |
| store 自身公开 | `order.service.ts:199-203` | `store.is_public=TRUE AND deleted_at IS NULL` |
| **Category Policy** | `order.service.ts:76-78 PUBLIC_CATEGORY_JOIN` = `JOIN product_category_policy pcp ON pcp.category_code = lower(trim(product.category)) AND pcp.status IN ('allowed','restricted')`；用于 `:219`、`:261` | 类目策略非 allowed/restricted 的商品**不出现在**公开列表/详情 |
| **Product Publish** | `order.service.ts:217 product.status='active' AND product.type='digital'`、`:260 同` | 仅 active 的数字商品可见 |
| 租户隔离 | `withTenant(this.pool,{tenantId})`（`:205`、`:249`） | RLS 强制 tenant 范围 |
| 与 Website 发布的关系 | `listPublicProducts`/`getPublicProduct` 全程未查询 `website`/`public_website_index`/`website_release` | **完全无关**：Website 未发布、无 Release 均不影响公开店铺商品可见性 |

**结论**：可见性 = Store 公开（+租户 active）∩ Category Policy(allowed/restricted) ∩ Product Publish(status=active,type=digital)，与 W3 发布状态解耦。风险点：分类策略表 `product_category_policy` 的 status 若被误设为 denied，商品会静默从公开店铺消失（fail-closed，但需运营可观测）；建议在商品监管页暴露该类目状态以便排查（frontend-lead 范围，列为建议）。

---

## 5. 风险点汇总

| # | 风险 | 证据 | 影响 | 等级 |
|---|---|---|---|---|
| R1 | `website.slug` 与 `store.slug` 独立且可不同，运营/客服易误认为同一身份 | §1 两表两索引 + `store_slug` 投影 `:203-206` | 定位错站点/误改 slug | 中 |
| R2 | `store_slug` 随店铺公开状态变 null（`website.dto.ts:311`） | §1 | 前端若拼接旧值生成错误结算 URL | 中 |
| R3 | `/w/studio-koto` demo 回落路径存在，若去掉横幅或改判定条件会退化为"假商户" | `w/[slug]/page.tsx:41-42`、`PublicSite.tsx:140-145` | 把演示当真实商户 | 低（当前有横幅保护）|
| R4 | 商品可见性依赖 `product_category_policy.status`，无 frontend 可观测面板 | `order.service.ts:76-78` | 类目 denied 导致商品静默消失 | 中 |
| R5 | 公开店铺与 W3 发布解耦，运营可能误以为"发布网站=店铺商品上线" | §2/§4 | 运营预期错误（非代码缺陷） | 低 |

## 6. 后续最小修正建议（本阶段只读，未实施）

1. **文档层澄清（最小、零代码）**：在本报告与运营手册明确 `/s/{slug}`（店铺）与 `/w/{slug}`（网站）是两条独立公开身份，slug 可不同；发布网站 ≠ 商品上线。
2. **保留 demo 横幅与判定**：`/w/[slug]` 的 `slug===DEMO_SITE.slug` 回落与 `PublicSite.tsx:140-145` 横幅必须保留，禁止移除"演示站点"标识；把"演示绑定阻断发布"纳入回归断言。
3. **`store_slug` 降级契约**：确保前端在 `store_slug` 为 null 时按"无法生成结算路径"处理（已有 `website.dto.ts:309-313` 契约），补一条 E2E 断言（backend/qa 范围）。
4. **Category Policy 可观测（frontend-lead 范围，需协调）**：在商品监管页展示每个商品的 `product_category_policy.status`，避免 denied 静默下架难排查。
5. **不改动项**：不合并 store.slug 与 website.slug（会破坏两条公开链与 RLS/索引）；不接官网公共网站独立分支；不碰冻结文件；不为演示数据伪造真实商户身份。

## 7. 边界声明
- 只读核查；本轮唯一写入本报告；未修改源码 / Migration / DB / 配置；未连生产 / 真实 Provider / 资金。
- 基线 HEAD `cb31952c…` 为 team-lead 提供口径，本轮未提交。
- SKIP / Mock / InMemory / INTERNAL_SIMULATION 不计真实能力；`COMMERCIAL_RELEASE = NOT_READY` 不变。
