# W3 GCOS Commerce Integration Spec

## 1. 商品绑定
商品组件只保存 GCOS Product ID 与展示配置。运行时从商品系统读取名称、图片、描述、真实价格、状态和可售状态。编辑器不能输入 price/amount；服务端白名单剔除手工价格字段。绑定商品在草稿保存和发布时按租户 RLS 复核，失效商品给出警告或阻断。

## 2. 服务绑定
服务卡片、服务套餐、服务介绍通过 GCOS 商品/服务记录绑定，不使用手工价格。履约继续由现有 fulfillment 模块处理。

## 3. 购买流程
purchase_button / checkout_entry 连接既有 GCOS Checkout，不创建第二套结算；订单进入现有订单系统；数字交付与服务履约继续使用既有业务系统。W3 不处理支付状态，不自行显示资金事实。

## 4. 数据绑定安全
只允许白名单引用：productId/productIds/fileId/fileIds/category/links/items。禁止任意 SQL、服务端函数、脚本、远程数据源和跨租户资源。每个引用都由服务端按 tenant RLS 解析。

## 5. 边界
复杂 Data Binding 表达式、作品 CMS 数据源、评价系统集成和跨站点数据是后续授权项，当前不实现。
