# W1 / W2 / W3 完整技术契约

权威输入：当前源码 `apps/api/src/website/`、`apps/web/src/app/w/**`、`apps/web/src/lib/website-blocks.ts`，前端交接包 `10_FRONTEND_IMPLEMENTATION_RULES.md`、`09_BUSINESS_WORKFLOW_INTEGRATION.md`，Phase23/Phase24 W3 报告。本任务只读，不重跑 D2 全矩阵。

## 1. 唯一内核

```text
KERNEL: Website / Page / Block / Renderer / Version / Release / Publish
BLOCK_SCHEMA_VERSION: 3
BLOCK_SCHEMAS_SOURCE_COUNT: 54 (apps/api/src/website/block-registry.ts schema(...) 静态计数)
W1 / W2 / W3: 共用唯一内核，不引入第二套引擎
RELEASE: immutable；编辑只改 draft blocks 后生成新 release
```

源码文件：`apps/api/src/website/block-registry.ts`、`website.service.ts`、`website.controller.ts`、`website-w2.controller.ts`、`website-w2.service.test.ts`、`template.service.ts`、`template-gallery.ts`、`public-website.controller.ts`。前端镜像：`apps/web/src/lib/website-blocks.ts`，源码注释称静态测试保持对齐；当前任务未重跑该测试。

## 2. 建站相关路由

| 路由 | 页面组件 | 当前状态 | 说明 |
| --- | --- | --- | --- |
| /dashboard/website | apps/web/src/app/dashboard/website/page.tsx | SOURCE_EXISTS+GAPS | 商户建站入口 |
| /w/{slug} | apps/web/src/app/w/[slug]/page.tsx | SOURCE_EXISTS+GAPS | 公开网站入口 |
| /w/{slug}/{pageSlug} | apps/web/src/app/w/[slug]/[pageSlug]/page.tsx | SOURCE_EXISTS+GAPS | 页面公开渲染/预览相关 |

## 3. 核心 API 与流程

| 流程 | 接口/源码 | 既有证据 | 当前约束 |
| --- | --- | --- | --- |
| 创建网站/页面/草稿 | POST /websites; POST /websites/:id/pages; PATCH /websites/:id/pages/:pageId/draft | Phase23/24 隔离证据 | 必须走统一内核；不得前端伪造 release |
| 发布与公开访问 | POST /websites/:id/publish; GET /public/websites/{slug} | Phase23/24 公开访问证据 | immutable release 不可编辑；草稿与发布视图分离 |
| W3 模板中心 | GET /website/templates/gallery; GET /website/templates/:templateId | Phase24 E2E gallery/detail/public 200 | 公开投影不含内部 ID；导入 DTO templateId 由 URL 注入 |
| W2 独立模板流程 | website-w2.controller.ts / website-w2.service.test.ts | 源码与单测存在；Phase24 未重跑独立流程 | 不得称完整 W2 运行态闭环 |
| 商品卡与购买入口 | W3 product block + public store/product APIs | Phase23 B-01 修正 store_slug | 公开投影只暴露安全字段 |

## 4. 编辑器真实能力与 D2 缺口

当前源码可确认：block registry 集中校验未知类型、文本/URL、安全样式 token、产品/文件真实引用、引用数量/深度/载荷边界；前端必须按 registry 表单渲染。

Phase24 未重跑以下 D2 全矩阵，统一盘点标记 `UNVERIFIED`，不得在后续 UI 验收中自动宣称完成：

- 任意嵌套拖放与 MAX_DEPTH 边界的浏览器交互矩阵。
- 对齐参考线/辅助线。
- 响应式 Token 在真实渲染器中的全量呈现。
- 键盘 Tab 顺序与可访问性顺序。
- W2 独立模板流程的当前运行态重验。

## 5. 安全与数据边界

- 未知 block 类型 fail-closed 显示“不支持的区块”。
- 样式/响应式 props 只用安全预设 token；不得接受 `url()`、`;{}()<>` 等注入形态。
- 产品/文件引用为真实 ID，并进入租户 RLS 校验；客户端价格/金额不是可信业务数据。
- 公开站只返回安全投影；不返回 draft 或内部 tenant/store ID。

## 6. 判定

```text
W1_W2_W3_KERNEL: SINGLE_KERNEL_SOURCE_VERIFIED
BLOCK_REGISTRY: 54_SCHEMAS_STATIC_COUNT
W3_TEMPLATE_CENTER: PHASE24_ISOLATED_RUNTIME_PASS
W3_D2_MATRIX: UNVERIFIED
W2_INDEPENDENT_RUNTIME: UNVERIFIED
```

## 附：当前注册区块类型（54）

`container`, `section`, `grid`, `columns`, `spacer`, `divider`, `tabs`, `header`, `footer`, `hero`, `text`, `heading`, `rich_text`, `image`, `image_gallery`, `video`, `icon`, `badge`, `quote`, `accordion`, `button`, `testimonials`, `announcement`, `announcement_banner`, `navbar`, `breadcrumb`, `menu`, `social_links`, `contact`, `product_card`, `product_list`, `product_grid`, `product_detail`, `product_category`, `service_card`, `service_package`, `price_display`, `purchase_button`, `checkout_entry`, `order_information`, `service_list`, `pricing_table`, `portfolio_gallery`, `portfolio_grid`, `project_showcase`, `artwork_gallery`, `creator_profile`, `commission_information`, `service_introduction`, `feature_grid`, `call_to_action`, `faq`, `statistics`, `logo_wall`
