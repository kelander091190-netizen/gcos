# NEW UI API INVENTORY（新版 UI 源码提取，非旧后台清单）

来源：`GCOS_DUAL_ADMIN_FRONTEND_SOURCE_COMPLETE_1796904737294657525.zip`

## 1. 实际调用（API_PATHS 引用）

| Key | Method | Path | operationId | 调用文件 |
| --- | --- | --- | --- | --- |
| `auth.auth_login_post` | POST | `/auth/login` | `login_auth_login` | src\components\marketing\AuthForm.tsx |
| `auth.auth_register_post` | POST | `/auth/register` | `register_auth_register` | src\components\marketing\AuthForm.tsx |
| `buyer.buyer_carts_prepare_post` | POST | `/buyer/carts/prepare` | `prepare_buyer_carts_prepare` | src\components\buyer\CheckoutForm.tsx |
| `buyer.buyer_carts_recover_cartId_claim_post` | POST | `/buyer/carts/recover/:cartId/claim` | `claim_buyer_carts_recover_cartid_claim` | src\app\(buyer)\cart\recover\page.tsx |
| `buyer.buyer_carts_recover_get` | GET | `/buyer/carts/recover` | `recover_buyer_carts_recover` | src\app\(buyer)\cart\recover\page.tsx |
| `buyer.buyer_checkout_post` | POST | `/buyer/checkout` | `checkoutquote_buyer_checkout` | src\components\buyer\CheckoutForm.tsx |
| `files.files_get` | GET | `/files/` | `list_files` | src\lib\w3\api.ts |
| `files.files_upload_intent_post` | POST | `/files/upload-intent` | `uploadintent_files_upload_intent` | src\lib\w3\api.ts |
| `ops.buyer_ops_disputes_post` | POST | `/buyer/ops/disputes` | `createdispute_buyer_ops_disputes` | src\components\buyer\DisputeForm.tsx |
| `ops.buyer_ops_tickets_id_reply_post` | POST | `/buyer/ops/tickets/:id/reply` | `replyticket_buyer_ops_tickets_id_reply` | src\components\domain\ReplyBox.tsx |
| `ops.buyer_ops_tickets_post` | POST | `/buyer/ops/tickets` | `createticket_buyer_ops_tickets` | src\app\(buyer)\support\new\page.tsx |
| `ops.merchant_ops_tickets_id_reply_post` | POST | `/merchant/ops/tickets/:id/reply` | `replyticket_merchant_ops_tickets_id_reply` | src\components\domain\ReplyBox.tsx |
| `order.public_orders_orderNo_pay_post` | POST | `/public/orders/:orderNo/pay` | `pay_public_orders_orderno_pay` | src\components\buyer\PayPanel.tsx |
| `platform.platform_auth_login_post` | POST | `/platform/auth/login` | `login_platform_auth_login` | src\app\platform\login\page.tsx |
| `product.products_get` | GET | `/products/` | `create_products` | src\lib\w3\api.ts |
| `product.products_id_patch` | PATCH | `/products/:id` | `update_products_id` | src\components\domain\ProductForm.tsx |
| `product.products_post` | POST | `/products/` | `create_products` | src\components\domain\ProductForm.tsx |
| `website.public_websites_slug_get` | GET | `/public/websites/:slug` | `get_public_websites_slug` | src\lib\w3\api.ts |
| `website.public_websites_slug_images_fileId_get` | GET | `/public/websites/:slug/images/:fileId` | `image_public_websites_slug_images_fileid` | src\components\w3\PublicSite.tsx |
| `website.website_get` | GET | `/website/` | `create_website` | src\lib\w3\api.ts |
| `website.website_pages_pageId_delete` | DELETE | `/website/pages/:pageId` | `renamepage_website_pages_pageid` | src\lib\w3\api.ts |
| `website.website_pages_pageId_draft_patch` | PATCH | `/website/pages/:pageId/draft` | `savedraft_website_pages_pageid_draft` | src\lib\w3\api.ts |
| `website.website_pages_pageId_get` | GET | `/website/pages/:pageId` | `renamepage_website_pages_pageid` | src\lib\w3\api.ts |
| `website.website_pages_pageId_home_post` | POST | `/website/pages/:pageId/home` | `sethomepage_website_pages_pageid_home` | src\lib\w3\api.ts |
| `website.website_pages_pageId_patch` | PATCH | `/website/pages/:pageId` | `renamepage_website_pages_pageid` | src\lib\w3\api.ts |
| `website.website_post` | POST | `/website/` | `create_website` | src\lib\w3\api.ts |
| `website.website_templates_gallery_get` | GET | `/website/templates/gallery` | `listtemplategallery_website_templates_gallery` | src\lib\w3\api.ts |
| `website.website_templates_templateId_import_post` | POST | `/website/templates/:templateId/import` | `importregisteredtemplate_website_templates_templateid_import` | src\lib\w3\api.ts |
| `website.website_theme_presets_get` | GET | `/website/theme-presets` | `themepresets_website_theme_presets` | src\lib\w3\api.ts |
| `website.website_websiteId_pages_get` | GET | `/website/:websiteId/pages` | `createpage_website_websiteid_pages` | src\lib\w3\api.ts |
| `website.website_websiteId_pages_post` | POST | `/website/:websiteId/pages` | `createpage_website_websiteid_pages` | src\lib\w3\api.ts |
| `website.website_websiteId_pages_reorder_post` | POST | `/website/:websiteId/pages/reorder` | `reorderpages_website_websiteid_pages_reorder` | src\lib\w3\api.ts |
| `website.website_websiteId_publish_get` | GET | `/website/:websiteId/publish` | `publish_website_websiteid_publish` | src\lib\w3\api.ts |
| `website.website_websiteId_publish_post` | POST | `/website/:websiteId/publish` | `publish_website_websiteid_publish` | src\lib\w3\api.ts |
| `website.website_websiteId_releases_get` | GET | `/website/:websiteId/releases` | `listreleases_website_websiteid_releases` | src\lib\w3\api.ts |
| `website.website_websiteId_rollback_post` | POST | `/website/:websiteId/rollback` | `rollback_website_websiteid_rollback` | src\lib\w3\api.ts |
| `website.website_websiteId_settings_get` | GET | `/website/:websiteId/settings` | `updatesettings_website_websiteid_settings` | src\lib\w3\api.ts |
| `website.website_websiteId_settings_patch` | PATCH | `/website/:websiteId/settings` | `updatesettings_website_websiteid_settings` | src\lib\w3\api.ts |
| `website.website_websiteId_unpublish_post` | POST | `/website/:websiteId/unpublish` | `unpublish_website_websiteid_unpublish` | src\lib\w3\api.ts |

## 2. 声明式依赖（apiDeps，尚未实际调用）

| 声明 | 来源文件 |
| --- | --- |
| `GET /files/` | src\lib\console-pages.ts |
| `GET /files/:id` | src\lib\console-pages.ts |
| `GET /files/:id/download-url` | src\lib\console-pages.ts |
| `GET /merchant/identity/binding` | src\lib\console-pages.ts |
| `GET /merchant/identity/cases` | src\lib\console-pages.ts |
| `GET /merchant/kyb/history` | src\lib\console-pages.ts |
| `GET /merchant/kyb/status` | src\lib\console-pages.ts |
| `GET /merchant/ops/disputes` | src\lib\console-pages.ts |
| `GET /merchant/ops/disputes/:id` | src\lib\console-pages.ts |
| `GET /merchant/ops/tickets` | src\lib\console-pages.ts |
| `GET /merchant/ops/tickets/:id` | src\lib\console-pages.ts |
| `GET /merchant/overview` | src\lib\console-pages.ts |
| `GET /merchant/profile` | src\lib\console-pages.ts |
| `GET /merchant/provider-account/` | src\lib\console-pages.ts |
| `GET /merchant/provider-account/binding` | src\lib\console-pages.ts |
| `GET /merchant/provider-account/capabilities` | src\lib\console-pages.ts |
| `GET /merchant/reports/ops/governance` | src\lib\console-pages.ts |
| `GET /merchant/reports/overview` | src\lib\console-pages.ts |
| `GET /merchant/transactions` | src\lib\console-pages.ts |
| `GET /platform/audit` | src\lib\console-pages.ts |
| `GET /platform/dashboard` | src\lib\console-pages.ts |
| `GET /platform/financial-observation` | src\lib\console-pages.ts |
| `GET /platform/ledger` | src\lib\console-pages.ts |
| `GET /platform/ledger/projection` | src\lib\console-pages.ts |
| `GET /platform/ops/audit` | src\lib\console-pages.ts |
| `GET /platform/ops/notifications` | src\lib\console-pages.ts |
| `GET /platform/ops/roles` | src\lib\console-pages.ts |
| `GET /platform/ops/tickets` | src\lib\console-pages.ts |
| `GET /platform/ops/tickets/:id` | src\lib\console-pages.ts |
| `GET /products/ 不可达时显示「数据源不可用」，不使用假商品` | src\app\dashboard\website\editor\page.tsx |
| `PATCH /merchant/profile` | src\lib\console-pages.ts |
| `PATCH /website/pages/:pageId/draft，需 GCOS API 运行` | src\app\dashboard\website\editor\page.tsx |
| `POST /files/:id/confirm` | src\lib\console-pages.ts |
| `POST /files/:id/rescan` | src\lib\console-pages.ts |
| `POST /files/upload-intent` | src\lib\console-pages.ts |
| `POST /files/upload-intent 未定义上传地址字段，无法完成二进制上传` | src\app\dashboard\website\editor\page.tsx |
| `POST /merchant/kyb/resubmit` | src\lib\console-pages.ts |
| `POST /merchant/ops/tickets/:id/reopen` | src\lib\console-pages.ts |
| `POST /merchant/ops/tickets/:id/reply` | src\lib\console-pages.ts |
| `POST /merchant/provider-account/` | src\lib\console-pages.ts |
| `POST /merchant/provider-account/binding/activate` | src\lib\console-pages.ts |
| `POST /platform/ops/tickets/:id/reply` | src\lib\console-pages.ts |
| `POST /website/:id/publish、GET releases、POST rollback` | src\app\dashboard\website\editor\page.tsx |

合计：实际调用 key 39 个；声明依赖 43 条。
