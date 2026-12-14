# Phase30 最终补正 — 源码变更清单与哈希

以下 SHA-256 取自 E 盘唯一权威工作区，计算时间为本报告生成时。

| 文件 | SHA-256 | 变更性质 |
|---|---|---|
| `apps/web/src/lib/w3/render.tsx` | `8d243bbb5791b12b09b37bd73629ba93c3dc88d77ff71535f417836ba7d7ca9d` | 渲染上下文、金额格式化、链接 target/rel、商品降级、三入口门禁 |
| `apps/web/src/lib/w3/registry.ts` | `08fe7f0e0571aa7924b05c6e7a5d7e72ae4eaa29d9d6f80d2265b86ce9e257d6` | web 端 registry 镜像：新增字段、默认值修正、count 选项 |
| `apps/web/src/lib/w3/api.ts` | `9a95519c9430472c5bb7400873f535c74b85b5e7a92f72dff80bc86494d2ee46` | 公开站商品/图片白名单透传、公开商品详情读取、站点 storeSlug |
| `apps/web/src/lib/w3/types.ts` | — | `SiteDoc.storeSlug` |
| `apps/web/src/lib/w3/session.ts` | — | 载入站点时透传 storeSlug |
| `apps/web/src/components/w3/PublicSite.tsx` | `634bfc1b65ad6b97560d86a56aa8f5b20d18547f53f69ef590412826435315ef` | 商品投影映射、productSource 判定、商业入口注入 |
| `apps/web/src/components/w3/PublicSiteResponsive.tsx` | — | 不再丢失 live 商品数据 |
| `apps/web/src/components/w3/Chrome.tsx` | `f828e0b2958c16f84cdcf027634a170954245830b5779e5650579122a87f99bc` | 预览注入与公开站一致的 productHref / checkoutHref |
| `apps/web/src/components/buyer/CheckoutForm.tsx` | `4433ade128dfea7d75489f520e7c83806f799b0bcd5c476519f5ab7f54173bcf` | 删除前端计算应付金额，改用服务端 Quote 金额 |
| `apps/web/src/app/(buyer)/checkout/[slug]/[productId]/page.tsx` | `6dba8f210c505d192e1f3862764ebffe10fe7967cfd5b315cee519aebefa18a8` | 删除硬编码商品 MAP，改真实公开商品 API |
| `apps/web/src/app/(buyer)/w/[slug]/page.tsx` | — | 透传 products / imageIds |
| `apps/api/src/website/block-registry.ts` | `615dc652d529516687b49c909cfdc7deaf1454cc616f0dae2f55e43651356564` | 服务端权威 registry 同步修正 |
| `apps/api/src/website/website.dto.ts` | — | `WebsiteView.store_slug` |
| `apps/api/src/website/website.service.ts` | `41c2de4b3508a3e85317e15c405da446f998133ffb56cf90fca0546b08f2a6c8` | `getMine`  join 公开店铺 slug |
| `apps/web/src/lib/w3/__tests__/phase30-commerce-integrity.test.ts` | `1df61e1b4b7571d1d5ced4a9c0133ff78c99795db06cbfafe9ef61adc9187b7a` | 新增 38 项专项测试 |
| `scripts/phase30-final-evidence-closure-e2e.mjs` | `63a9a33b3378c1cd389f87e3bfce7ff4a0df369515cd82a391c14c3d8b1cf02f` | 删除 DOM 改写；403 分类纠正；商品链接断言反转；截图去重 |

## 冻结边界核验

| 冻结文件 | SHA-256 | 结果 |
|---|---|---|
| `apps/api/src/auth/session.guard.ts` | `ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de` | 未变 |
| `apps/api/src/platform/platform.guard.ts` | `1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81` | 未变 |
| `packages/contracts/src/payment-state-machine.ts` | `b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9` | 未变 |
| `infrastructure/db/0043_phase20_core_persistence_and_buyer_commerce.sql` | `fec919d2f43b8d409dcdd304412e72b2fa79d71cceb7f3ea8b6e024699f61fac` | 未变 |

未改动任何 Migration 文件；未执行任何授权范围外的数据库操作。
