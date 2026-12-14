# NEW UI BACKEND MAPPING（新版 UI ↔ 正式后端）

分类依据：Method + Path + 后端 Controller 表；路径相同不等于业务完成。
实际情况：77 条契约路径存在精确路由；其余为声明式依赖，需在前端接线。

| Method | Path | 新版来源 | 后端 Controller | 分类 | 备注 |
| --- | --- | --- | --- | --- | --- |
| POST | `/auth/login` | src\components\marketing\AuthForm.tsx | `auth.controller.ts` | EXACT_MATCH | 路由精确存在；DTO/响应/权限按后续运行态验证 |
| POST | `/auth/register` | src\components\marketing\AuthForm.tsx | `auth.controller.ts` | EXACT_MATCH | 路由精确存在；DTO/响应/权限按后续运行态验证 |
| POST | `/buyer/carts/prepare` | src\components\buyer\CheckoutForm.tsx | `buyer-cart.controller.ts` | EXACT_MATCH | 路由精确存在；DTO/响应/权限按后续运行态验证 |
| POST | `/buyer/carts/recover/{cartId}/claim` | src\app\(buyer)\cart\recover\page.tsx | `buyer-scoped-cart.controller.ts` | EXACT_MATCH | 路由精确存在；DTO/响应/权限按后续运行态验证 |
| GET | `/buyer/carts/recover` | src\app\(buyer)\cart\recover\page.tsx | `buyer-scoped-cart.controller.ts` | EXACT_MATCH | 路由精确存在；DTO/响应/权限按后续运行态验证 |
| POST | `/buyer/checkout` | src\components\buyer\CheckoutForm.tsx | `buyer.controller.ts` | EXACT_MATCH | 路由精确存在；DTO/响应/权限按后续运行态验证 |
| GET | `/files` | src\lib\w3\api.ts | `file.controller.ts` | EXACT_MATCH | 路由精确存在；DTO/响应/权限按后续运行态验证 |
| POST | `/files/upload-intent` | src\lib\w3\api.ts | `file.controller.ts` | EXACT_MATCH | 路由精确存在；DTO/响应/权限按后续运行态验证 |
| POST | `/buyer/ops/disputes` | src\components\buyer\DisputeForm.tsx | `buyer-ops.controller.ts` | EXACT_MATCH | 路由精确存在；DTO/响应/权限按后续运行态验证 |
| POST | `/buyer/ops/tickets/{id}/reply` | src\components\domain\ReplyBox.tsx | `buyer-ops.controller.ts` | EXACT_MATCH | 路由精确存在；DTO/响应/权限按后续运行态验证 |
| POST | `/buyer/ops/tickets` | src\app\(buyer)\support\new\page.tsx | `buyer-ops.controller.ts` | EXACT_MATCH | 路由精确存在；DTO/响应/权限按后续运行态验证 |
| POST | `/merchant/ops/tickets/{id}/reply` | src\components\domain\ReplyBox.tsx | `merchant-ops.controller.ts` | EXACT_MATCH | 路由精确存在；DTO/响应/权限按后续运行态验证 |
| POST | `/public/orders/{orderNo}/pay` | src\components\buyer\PayPanel.tsx | `public-order.controller.ts` | EXACT_MATCH | 路由精确存在；DTO/响应/权限按后续运行态验证 |
| POST | `/platform/auth/login` | src\app\platform\login\page.tsx | `platform-auth.controller.ts` | EXACT_MATCH | 路由精确存在；DTO/响应/权限按后续运行态验证 |
| GET | `/products` | src\lib\w3\api.ts | `product.controller.ts` | EXACT_MATCH | 路由精确存在；DTO/响应/权限按后续运行态验证 |
| PATCH | `/products/{id}` | src\components\domain\ProductForm.tsx | `product.controller.ts` | EXACT_MATCH | 路由精确存在；DTO/响应/权限按后续运行态验证 |
| POST | `/products` | src\components\domain\ProductForm.tsx | `product.controller.ts` | EXACT_MATCH | 路由精确存在；DTO/响应/权限按后续运行态验证 |
| GET | `/public/websites/{slug}` | src\lib\w3\api.ts | `public-website.controller.ts` | EXACT_MATCH | 路由精确存在；DTO/响应/权限按后续运行态验证 |
| GET | `/public/websites/{slug}/images/{fileId}` | src\components\w3\PublicSite.tsx | `public-website.controller.ts` | EXACT_MATCH | 路由精确存在；DTO/响应/权限按后续运行态验证 |
| GET | `/website` | src\lib\w3\api.ts | `website.controller.ts` | EXACT_MATCH | 路由精确存在；DTO/响应/权限按后续运行态验证 |
| DELETE | `/website/pages/{pageId}` | src\lib\w3\api.ts | `website.controller.ts` | EXACT_MATCH | 路由精确存在；DTO/响应/权限按后续运行态验证 |
| PATCH | `/website/pages/{pageId}/draft` | src\lib\w3\api.ts | `website.controller.ts` | EXACT_MATCH | 路由精确存在；DTO/响应/权限按后续运行态验证 |
| GET | `/website/pages/{pageId}` | src\lib\w3\api.ts | `website.controller.ts` | EXACT_MATCH | 路由精确存在；DTO/响应/权限按后续运行态验证 |
| POST | `/website/pages/{pageId}/home` | src\lib\w3\api.ts | `website.controller.ts` | EXACT_MATCH | 路由精确存在；DTO/响应/权限按后续运行态验证 |
| PATCH | `/website/pages/{pageId}` | src\lib\w3\api.ts | `website.controller.ts` | EXACT_MATCH | 路由精确存在；DTO/响应/权限按后续运行态验证 |
| POST | `/website` | src\lib\w3\api.ts | `website.controller.ts` | EXACT_MATCH | 路由精确存在；DTO/响应/权限按后续运行态验证 |
| GET | `/website/templates/gallery` | src\lib\w3\api.ts | `website.controller.ts` | EXACT_MATCH | 路由精确存在；DTO/响应/权限按后续运行态验证 |
| POST | `/website/templates/{templateId}/import` | src\lib\w3\api.ts | `website.controller.ts` | EXACT_MATCH | 路由精确存在；DTO/响应/权限按后续运行态验证 |
| GET | `/website/theme-presets` | src\lib\w3\api.ts | `website.controller.ts` | EXACT_MATCH | 路由精确存在；DTO/响应/权限按后续运行态验证 |
| GET | `/website/{websiteId}/pages` | src\lib\w3\api.ts | `website.controller.ts` | EXACT_MATCH | 路由精确存在；DTO/响应/权限按后续运行态验证 |
| POST | `/website/{websiteId}/pages` | src\lib\w3\api.ts | `website.controller.ts` | EXACT_MATCH | 路由精确存在；DTO/响应/权限按后续运行态验证 |
| POST | `/website/{websiteId}/pages/reorder` | src\lib\w3\api.ts | `website.controller.ts` | EXACT_MATCH | 路由精确存在；DTO/响应/权限按后续运行态验证 |
| GET | `/website/{websiteId}/publish` | src\lib\w3\api.ts | `website.controller.ts` | EXACT_MATCH | 路由精确存在；DTO/响应/权限按后续运行态验证 |
| POST | `/website/{websiteId}/publish` | src\lib\w3\api.ts | `website.controller.ts` | EXACT_MATCH | 路由精确存在；DTO/响应/权限按后续运行态验证 |
| GET | `/website/{websiteId}/releases` | src\lib\w3\api.ts | `website.controller.ts` | EXACT_MATCH | 路由精确存在；DTO/响应/权限按后续运行态验证 |
| POST | `/website/{websiteId}/rollback` | src\lib\w3\api.ts | `website.controller.ts` | EXACT_MATCH | 路由精确存在；DTO/响应/权限按后续运行态验证 |
| GET | `/website/{websiteId}/settings` | src\lib\w3\api.ts | `website.controller.ts` | EXACT_MATCH | 路由精确存在；DTO/响应/权限按后续运行态验证 |
| PATCH | `/website/{websiteId}/settings` | src\lib\w3\api.ts | `website.controller.ts` | EXACT_MATCH | 路由精确存在；DTO/响应/权限按后续运行态验证 |
| POST | `/website/{websiteId}/unpublish` | src\lib\w3\api.ts | `website.controller.ts` | EXACT_MATCH | 路由精确存在；DTO/响应/权限按后续运行态验证 |

判定：`NEW_UI_API_COVERAGE: PARTIAL`（结构映射完成，运行态逐条验证未完成）。
