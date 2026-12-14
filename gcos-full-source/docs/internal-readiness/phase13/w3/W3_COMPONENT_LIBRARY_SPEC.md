# W3 Component Library Spec

## 1. 统一注册表
后端 `apps/api/src/website/block-registry.ts` 与前端 `apps/web/src/lib/website-blocks.ts` 镜像同一 `BLOCK_SCHEMAS`。每项包含：type、category、version、defaults、fields、dataBindings、responsive、container（如适用）。服务端是唯一权威，未知类型拒绝。

## 2. 分类
- 布局：section、container、grid、columns、spacer、divider。
- 内容：heading、text、rich_text、image、image_gallery、video、icon、badge、quote、accordion。
- 导航：header、navbar、footer、breadcrumb、tabs、menu、social_links。
- 商业：product_card、product_list、product_detail、product_category、service_card、service_package、price_display、purchase_button、checkout_entry、order_information。
- 创作者：portfolio_gallery、project_showcase、artwork_gallery、creator_profile、commission_information、service_introduction、testimonials、contact。
- 营销：hero、feature_grid、call_to_action、pricing_table、faq、statistics、logo_wall、announcement_banner。

## 3. 安全约束
每个类型有唯一标识、默认属性、版本和字段定义。props 只允许白名单键；`price`、`amount`、`innerHTML`、`on*` 等永不接受。文本、URL、主题 token 均做危险内容检查；URL 仅 https 绝对地址或站内相对路径。深度 ≤ 4、块数 ≤ 100、JSON ≤ 2MB。productId/productIds/fileId/fileIds 由服务端提取并在租户 RLS 下验证归属。price_display/purchase_button/checkout_entry 只能展示真实 GCOS 商品数据和进入既有 Checkout，不允许手工输入价格。

## 4. 扩展流程
新增组件必须同时更新前后端 schema、渲染分支、安全校验和测试；不得在编辑器组件中硬编码专用逻辑。
