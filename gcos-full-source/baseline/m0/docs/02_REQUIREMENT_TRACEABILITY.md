# GCOS M0-01 · 02 需求追溯矩阵（Requirement Traceability Matrix）

> 基线：GCOS v2.2 完整整合版 PRD。追溯链：Requirement ID → 产品模块 → 使用角色 → 业务规则 → 资料模型 → API → 权限 → 测试案例 → 验收标准 → 开发里程碑。

> 说明：优先级以 PRD §0.3 覆盖矩阵为准。需求标题行的 `[P0]` 文本为 v2.1 继承标签，覆盖后实际实施阶段见「里程碑」列；差异已记录在 `_TRACE_SUMMARY`。

## 1. 汇总统计

| 指标 | 数值 |
| --- | --- |
| 需求总数 | 136 |
| P0（覆盖后 MVP 闭环必需） | 102 |
| P0.5（覆盖矩阵降级项，非独立标题行） | 6 类（STORE-003、CMS 高级、USAGE 详细、CAT-006~007、NOT/SUP 高级） |
| P1 | 34 |
| P2 | 0（覆盖矩阵保留为范围边界，无独立标题行） |
| P0 需求追踪覆盖率 | 100%（102/102，字段无空缺） |
| 未映射需求 | 0 |
| 待确认事项 | 20（外部 12 + 默认 8，见 12_OPEN_DECISIONS.md） |

## 2. 完整追溯矩阵（136 条）

| Req ID | 优先级 | 产品模块 | 使用角色 | 业务规则／需求摘要 | 数据模型 | API operationId | 权限 | 测试案例 | 验收标准 | 里程碑 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| AUTH-001 | P0 | 身份与账户 | 访客、买家、商户成员 | 支持一个统一用户身份，可同时作为买家及多个商户的成员。 | User,Session,MFAFactor,IdentityVerification | `manageAuth_001` | 访客、买家、商户成员；服务端 RBAC+租户 scope | T-AUTH-001 | - 新用户验证邮箱后可登录。  - 重复邮箱不会建立重复身份。 | M1 |
| AUTH-002 | P0 | 身份与账户 | 所有用户 | 使用一次性验证链接或验证码确认邮箱。 | User,Session,MFAFactor,IdentityVerification | `manageAuth_002` | 所有用户；服务端 RBAC+租户 scope | T-AUTH-002 | - 过期／已用令牌不能重复验证。 | M1 |
| AUTH-003 | P0 | 身份与账户 | 所有用户 | 提供登录、刷新、单设备登出、全设备登出和强制撤销。 | User,Session,MFAFactor,IdentityVerification | `manageAuth_003` | 所有用户；服务端 RBAC+租户 scope | T-AUTH-003 | - 被撤销会话不能再访问受保护 API。 | M1 |
| AUTH-004 | P0 | 身份与账户 | 平台管理员、财务、政策审批人；商户 Owner 建议 | 支持 TOTP 或经安全评审的 MFA。 | User,Session,MFAFactor,IdentityVerification | `manageAuth_004` | 平台管理员、财务、政策审批人；商户 Owner 建议；服务端 RBAC+租户 scope | T-AUTH-004 | - 未启用强制 MFA 不能进入敏感后台。 | M1 |
| AUTH-005 | P0 | 身份与账户 | 所有用户 | 通过已验证邮箱重置密码。 | User,Session,MFAFactor,IdentityVerification | `manageAuth_005` | 所有用户；服务端 RBAC+租户 scope | T-AUTH-005 | - 旧密码失效；过期链接不可用。 | M1 |
| AUTH-006 | P0 | 身份与账户 | 所有用户 | 管理姓名、语言、时区和联系邮箱。 | User,Session,MFAFactor,IdentityVerification | `manageAuth_006` | 所有用户；服务端 RBAC+租户 scope | T-AUTH-006 | - 资料变更记录 actor、时间和字段。 | M1 |
| AUTH-007 | P0 | 身份与账户 | 平台风险、客服、用户 | 支持登录锁定、风控冻结、解除和申诉。 | User,Session,MFAFactor,IdentityVerification | `manageAuth_007` | 平台风险、客服、用户；服务端 RBAC+租户 scope | T-AUTH-007 | - 限制用户可见状态说明和申诉入口。 | M1 |
| AUTH-008 | P1 | 身份与账户 | 买家、商户 Owner、隐私管理员 | 提供数据访问、导出及关闭请求。 | User,Session,MFAFactor,IdentityVerification | `manageAuth_008` | 买家、商户 Owner、隐私管理员；服务端 RBAC+租户 scope | T-AUTH-008 | - 导出只含请求人有权访问数据。  07 多租户、组织与团队管理 | M1 |
| TEN-001 | P0 | 多租户与团队 | 商户 Owner、系统 | 一个商户组织对应一个 tenant，作为数据隔离边界。 | Tenant,Membership,Invitation,OrgStatus | `manageTenant_001` | 商户 Owner、系统；服务端 RBAC+租户 scope | T-TEN-001 | - 创建 Tenant 和 Owner 关联在同一事务内完成。 | M1 |
| TEN-002 | P0 | 多租户与团队 | 商户用户 | 每个商户请求从已验证的 session membership 解析 tenant。 | Tenant,Membership,Invitation,OrgStatus | `manageTenant_002` | 商户用户；服务端 RBAC+租户 scope | T-TEN-002 | - 修改 ID、Header 或 URL 不能越权。 | M1 |
| TEN-003 | P0 | 多租户与团队 | Tenant Owner、Admin | 支持邮箱邀请、角色预设、接受、拒绝、撤销和过期。 | Tenant,Membership,Invitation,OrgStatus | `manageTenant_003` | Tenant Owner、Admin；服务端 RBAC+租户 scope | T-TEN-003 | - 重复接受幂等；过期邀请失效。 | M1 |
| TEN-004 | P0 | 多租户与团队 | Owner、授权 Admin | 按允许的角色授予和撤销成员权限。 | Tenant,Membership,Invitation,OrgStatus | `manageTenant_004` | Owner、授权 Admin；服务端 RBAC+租户 scope | T-TEN-004 | - 成员移除后旧 token 不能继续使用原权限。 | M1 |
| TEN-005 | P0 | 多租户与团队 | 平台审核、Owner | 支持 draft、pending_review、active、limited、suspended、closed。 | Tenant,Membership,Invitation,OrgStatus | `manageTenant_005` | 平台审核、Owner；服务端 RBAC+租户 scope | T-TEN-005 | - 前台、API、后台对状态表现一致。 | M1 |
| TEN-006 | P0 | 多租户与团队 | 所有商户用户 | Tenant 数据、缓存、搜索、队列与文件全部绑定 tenant。 | Tenant,Membership,Invitation,OrgStatus | `manageTenant_006` | 所有商户用户；服务端 RBAC+租户 scope | T-TEN-006 | - 跨租户读取、写入、搜索、导出、下载、缓存污染测试通过。 | M1 |
| TEN-007 | P1 | 多租户与团队 | Tenant Owner、平台审核 | 关闭前检查订单、争议、退款、账单、订阅和保留要求。 | Tenant,Membership,Invitation,OrgStatus | `manageTenant_007` | Tenant Owner、平台审核；服务端 RBAC+租户 scope | T-TEN-007 | - 导出不含其他 Tenant；关闭可追踪。  08 商户准入与审核 | M1 |
| ONB-001 | P0 | 商户准入 | 商户 Owner | 收集品牌、业务类型、所在地、主体和联系信息。 | MerchantProfile,OnboardingApplication,KYCReference,CategoryAccess | `manageOnboarding_001` | 商户 Owner；服务端 RBAC+租户 scope | T-ONB-001 | - 可保存草稿；提交执行字段和附件校验。 | M2 |
| ONB-002 | P0 | 商户准入 | 商户、平台 Reviewer | 支持 draft、submitted、under_review、more_info、approved、rejected、suspended、appeal。 | MerchantProfile,OnboardingApplication,KYCReference,CategoryAccess | `manageOnboarding_002` | 商户、平台 Reviewer；服务端 RBAC+租户 scope | T-ONB-002 | - 每次状态变更含 actor、时间、reason、evidence、version。 | M2 |
| ONB-003 | P0 | 商户准入 | 平台 Reviewer、商户 Owner | 单独显示 Provider KYB／Connected Account 状态，不与 GCOS 审核混为一谈。 | MerchantProfile,OnboardingApplication,KYCReference,CategoryAccess | `manageOnboarding_003` | 平台 Reviewer、商户 Owner；服务端 RBAC+租户 scope | T-ONB-003 | - Provider 未 enabled 不得发真实 Payment Intent。 | M2 |
| ONB-004 | P0 | 商户准入 | 商户、平台 Reviewer | 按国家政策及可接受使用政策管理商品类别。 | MerchantProfile,OnboardingApplication,KYCReference,CategoryAccess | `manageOnboarding_004` | 商户、平台 Reviewer；服务端 RBAC+租户 scope | T-ONB-004 | - 禁止类别不能发布／结账。 | M2 |
| ONB-005 | P1 | 商户准入 | 商户、平台审核 | 支持重大资料变更、风险事件触发复审及商户申诉。 | MerchantProfile,OnboardingApplication,KYCReference,CategoryAccess | `manageOnboarding_005` | 商户、平台审核；服务端 RBAC+租户 scope | T-ONB-005 | - 复审原因、证据和决定可追溯。  09 店铺、域名与页面构建器 | M2 |
| STORE-001 | P0 | 店铺与建站 | Tenant Owner、Admin | 建立店铺并设置名称、Logo、品牌色、封面、简介、联系方式、语言和币种。 | Store,StoreDomain,StoreTheme,StorePage,StoreVersion | `manageStore_001` | Tenant Owner、Admin；服务端 RBAC+租户 scope | T-STORE-001 | - 草稿不能公开索引；slug 冲突明确报错。 | M2 |
| STORE-002 | P0 | 店铺与建站 | 商户、买家 | 平台为店铺提供子域名。 | Store,StoreDomain,StoreTheme,StorePage,StoreVersion | `manageStore_002` | 商户、买家；服务端 RBAC+租户 scope | T-STORE-002 | - 一个 hostname 不能绑定多个 active store。 | M2 |
| STORE-003 | P1 | 店铺与建站 | Owner、平台系统 | 允许商户提交自定义域名并证明所有权。 | Store,StoreDomain,StoreTheme,StorePage,StoreVersion | `manageStore_003` | Owner、平台系统；服务端 RBAC+租户 scope | T-STORE-003 | - 未验证域名不能绑定；不能映射错误 Tenant。 | M2 |
| STORE-004 | P0 | 店铺与建站 | 商户 Admin | MVP 使用 schema 驱动固定模板与预定义区块。 | Store,StoreDomain,StoreTheme,StorePage,StoreVersion | `manageStore_004` | 商户 Admin；服务端 RBAC+租户 scope | T-STORE-004 | - 非法 schema 服务端拒绝；可保存／预览／发布。 | M2 |
| STORE-005 | P0 | 店铺与建站 | 商户 Admin、平台运营 | 店铺内容发布生成不可变版本。 | Store,StoreDomain,StoreTheme,StorePage,StoreVersion | `manageStore_005` | 商户 Admin、平台运营；服务端 RBAC+租户 scope | T-STORE-005 | - 可以回滚到最近成功发布版本。 | M2 |
| STORE-006 | P1 | 店铺与建站 | 商户 Admin | 设置 title、description、OG、canonical、sitemap、robots。 | Store,StoreDomain,StoreTheme,StorePage,StoreVersion | `manageStore_006` | 商户 Admin；服务端 RBAC+租户 scope | T-STORE-006 | - metadata 与访问域名一致。 | M2 |
| STORE-007 | P1 | 店铺与建站 | 商户 Admin | 设置安全范围内品牌色、主题、Logo 和 favicon。 | Store,StoreDomain,StoreTheme,StorePage,StoreVersion | `manageStore_007` | 商户 Admin；服务端 RBAC+租户 scope | T-STORE-007 | - 主题配置异常时回退默认主题。 | M2 |
| STORE-008 | P0 | 店铺与建站 | 商户 Owner、平台运营 | 支持商户主动暂停、平台限制和系统维护页。 | Store,StoreDomain,StoreTheme,StorePage,StoreVersion | `manageStore_008` | 商户 Owner、平台运营；服务端 RBAC+租户 scope | T-STORE-008 | - 已有交付访问除非风险冻结，否则继续可用。  10 商品目录、数字商品与委托服务  本节定义可售卖对象。MVP 仅支持数字商品和数字创作／委托服务；实体物流、库存仓储、税务发票自 | M2 |
| CAT-001 | P0 | 商品与目录 | 商户、买家、平台审核 | 支持 digital_product（即刻／延迟交付的数字商品）和 commission_service（定制委托服务）。 | Product,ProductVersion,PriceOption,ProductFile,FormSchema | `manageCatalog_001` | 商户、买家、平台审核；服务端 RBAC+租户 scope | T-CAT-001 | - 两种类型在表单、详情页、订单和履约流程正确分流。 | M2 |
| CAT-002 | P0 | 商品与目录 | 商户 Admin | 创建、保存草稿、预览、提交审核、发布、下架和归档商品。 | Product,ProductVersion,PriceOption,ProductFile,FormSchema | `manageCatalog_002` | 商户 Admin；服务端 RBAC+租户 scope | T-CAT-002 | - 未发布商品不可通过公开 API 或猜测 ID 购买。 | M2 |
| CAT-003 | P0 | 商品与目录 | 商户 Admin、买家 | 设置商品价格、可售国家、语言、报价有效期和购买限制。 | Product,ProductVersion,PriceOption,ProductFile,FormSchema | `manageCatalog_003` | 商户 Admin、买家；服务端 RBAC+租户 scope | T-CAT-003 | - 零价、负价、非法币种、超过限额的价格拒绝。 | M2 |
| CAT-004 | P0 | 商品与目录 | 商户 Admin | 将已扫描的私有文件版本关联到商品交付包。 | Product,ProductVersion,PriceOption,ProductFile,FormSchema | `manageCatalog_004` | 商户 Admin；服务端 RBAC+租户 scope | T-CAT-004 | - 替换文件创建新版本，不改变已付款订单的交付版本，除非按售后补发流程操作。 | M2 |
| CAT-005 | P0 | 商品与目录 | 商户 Admin、买家 | 商户为委托服务配置自定义需求字段。 | Product,ProductVersion,PriceOption,ProductFile,FormSchema | `manageCatalog_005` | 商户 Admin、买家；服务端 RBAC+租户 scope | T-CAT-005 | - 修改表单不会改变历史订单问题和答案。 | M2 |
| CAT-006 | P1 | 商品与目录 | 商户 Admin、买家 | 支持基础套餐、可选加购、交付期限说明和服务范围。 | Product,ProductVersion,PriceOption,ProductFile,FormSchema | `manageCatalog_006` | 商户 Admin、买家；服务端 RBAC+租户 scope | T-CAT-006 | - 加购项变化产生新 Quote，不修改既有订单。 | M2 |
| CAT-007 | P1 | 商品与目录 | 商户 Admin | 数字商品支持总可售数量／每买家限购；委托服务可配置接单名额。 | Product,ProductVersion,PriceOption,ProductFile,FormSchema | `manageCatalog_007` | 商户 Admin；服务端 RBAC+租户 scope | T-CAT-007 | - 并发购买测试不超过库存上限。 | M2 |
| CAT-008 | P1 | 商品与目录 | 商户 Admin、买家 | 支持固定金额或百分比折扣及有效期、使用次数、适用商品。 | Product,ProductVersion,PriceOption,ProductFile,FormSchema | `manageCatalog_008` | 商户 Admin、买家；服务端 RBAC+租户 scope | T-CAT-008 | - 无效、过期、超限、跨币种优惠码拒绝。 | M2 |
| CAT-009 | P0 | 商品与目录 | 商户 Admin、平台审核 | 保存商品版本与发布记录。 | Product,ProductVersion,PriceOption,ProductFile,FormSchema | `manageCatalog_009` | 商户 Admin、平台审核；服务端 RBAC+租户 scope | T-CAT-009 | - 历史订单可追溯下单时所见商品与条款。  11 买家商城、购物车、报价与结账 | M2 |
| BUY-001 | P0 | 买家结账 | 访客、买家 | 买家可在公开店铺浏览首页、商品分类、列表和详情。 | Cart,CartLine,Quote,QuoteLine,FxSnapshot,CheckoutSession | `checkout_001` | 访客、买家；服务端 RBAC+租户 scope | T-BUY-001 | - 匿名访问不能读取草稿或他店商品。 | M3 |
| BUY-002 | P0 | 买家结账 | 买家 | 买家注册后查看订单、提交需求、下载交付和申请售后。 | Cart,CartLine,Quote,QuoteLine,FxSnapshot,CheckoutSession | `checkout_002` | 买家；服务端 RBAC+租户 scope | T-BUY-002 | - 跨买家 IDOR 测试通过。 | M3 |
| BUY-003 | P0 | 买家结账 | 买家 | MVP 每个购物车一次只包含一个商户店铺。 | Cart,CartLine,Quote,QuoteLine,FxSnapshot,CheckoutSession | `checkout_003` | 买家；服务端 RBAC+租户 scope | T-BUY-003 | - 跨商户混合购物车被明确阻止或拆分，不产生混淆订单。 | M3 |
| BUY-004 | P0 | 买家结账 | 买家、系统 | 所有下单前必须由服务端创建 Quote。 | Cart,CartLine,Quote,QuoteLine,FxSnapshot,CheckoutSession | `checkout_004` | 买家、系统；服务端 RBAC+租户 scope | T-BUY-004 | - 篡改客户端价格、税费、折扣和 fee 字段不能改变最终报价。 | M3 |
| BUY-005 | P0 | 买家结账 | 买家、商户 | 依适用国家政策决定主标价与费用分项展示。 | Cart,CartLine,Quote,QuoteLine,FxSnapshot,CheckoutSession | `checkout_005` | 买家、商户；服务端 RBAC+租户 scope | T-BUY-005 | - 页面、移动端、语言和币种切换后总价一致，无临门增加强制费用。 | M3 |
| BUY-006 | P0 | 买家结账 | 买家 | 在支付前确认买家资料、服务条款、退款政策、隐私说明和价格明细。 | Cart,CartLine,Quote,QuoteLine,FxSnapshot,CheckoutSession | `checkout_006` | 买家；服务端 RBAC+租户 scope | T-BUY-006 | - 订单保存同意快照；未勾选必需条款不能下单。 | M3 |
| BUY-007 | P0 | 买家结账 | 买家 | 由有效 Quote 创建 Order。 | Cart,CartLine,Quote,QuoteLine,FxSnapshot,CheckoutSession | `checkout_007` | 买家；服务端 RBAC+租户 scope | T-BUY-007 | - 网络重试不会创建重复订单或重复收费。 | M3 |
| BUY-008 | P0 | 买家结账 | 买家、系统 | 处理 Quote 过期、价格变更、商户暂停、商品下架、库存不足及地区不可售。 | Cart,CartLine,Quote,QuoteLine,FxSnapshot,CheckoutSession | `checkout_008` | 买家、系统；服务端 RBAC+租户 scope | T-BUY-008 | - 所有异常不会生成未解释的订单总价。 | M3 |
| BUY-009 | P0 | 买家结账 | 买家 | 展示订单列表、详情、付款状态、履约进度、交付文件、退款和争议状态。 | Cart,CartLine,Quote,QuoteLine,FxSnapshot,CheckoutSession | `checkout_009` | 买家；服务端 RBAC+租户 scope | T-BUY-009 | - 买家只看到自身可访问订单。 | M3 |
| BUY-010 | P1 | 买家结账 | 访客、买家 | 根据用户选择或可信区域推断显示语言、时区和币种。 | Cart,CartLine,Quote,QuoteLine,FxSnapshot,CheckoutSession | `checkout_010` | 访客、买家；服务端 RBAC+租户 scope | T-BUY-010 | - 页面语言切换不更改订单币种或已锁定报价。  12 订单、履约、交付与售后 | M3 |
| ORD-001 | P0 | 订单与履约 | 买家、商户、平台 | 订单保存买卖双方、Tenant、Store、商品行、金额、币种、地区、条款和政策快照。 | Order,OrderItem,OrderStateHistory,Fulfillment,OrderMessage | `manageOrder_001` | 买家、商户、平台；服务端 RBAC+租户 scope | T-ORD-001 | - 历史订单不随商品、套餐、国家政策变化而变化。 | M4/M6 |
| ORD-002 | P0 | 订单与履约 | 系统、商户、买家 | 分别维护 order_status、payment_status、fulfillment_status、refund_status 和 dispute_status。 | Order,OrderItem,OrderStateHistory,Fulfillment,OrderMessage | `manageOrder_002` | 系统、商户、买家；服务端 RBAC+租户 scope | T-ORD-002 | - 支付成功但订单仍待履约；退款不自动伪造交付状态。 | M4/M6 |
| ORD-003 | P0 | 订单与履约 | 系统、商户、买家 | 订单状态支持 draft、pending_payment、payment_processing、paid、in_fulfillment、delivered、completed、cancelled、expired、partially_refunded、refunded、disputed、late_payment_review。 | Order,OrderItem,OrderStateHistory,Fulfillment,OrderMessage | `manageOrder_003` | 系统、商户、买家；服务端 RBAC+租户 scope | T-ORD-003 | - 非法状态转移返回 409 且留下可审计事件。 | M4/M6 |
| ORD-004 | P0 | 订单与履约 | 商户成员 | 商户查看待处理、已接单、需补充资料、待交付及售后队列。 | Order,OrderItem,OrderStateHistory,Fulfillment,OrderMessage | `manageOrder_004` | 商户成员；服务端 RBAC+租户 scope | T-ORD-004 | - 商户成员权限按 role 控制查看、回复、交付和退款申请。 | M4/M6 |
| ORD-005 | P0 | 订单与履约 | 商户、买家 | 委托订单支持 accepted、in_progress、awaiting_buyer_info、review_requested、revision、ready_for_delivery 等里程碑。 | Order,OrderItem,OrderStateHistory,Fulfillment,OrderMessage | `manageOrder_005` | 商户、买家；服务端 RBAC+租户 scope | T-ORD-005 | - 买家与商户双方看到一致的里程碑，不可越权修改。 | M4/M6 |
| ORD-006 | P0 | 订单与履约 | 商户、买家 | 商户对订单提交一个或多个交付包，买家收到可验证交付通知。 | Order,OrderItem,OrderStateHistory,Fulfillment,OrderMessage | `manageOrder_006` | 商户、买家；服务端 RBAC+租户 scope | T-ORD-006 | - 仅已授权买家下载交付文件；商户无法替换历史交付包。 | M4/M6 |
| ORD-007 | P1 | 订单与履约 | 买家、商户、系统 | 支持买家确认完成与按合同配置的自动完成期限。 | Order,OrderItem,OrderStateHistory,Fulfillment,OrderMessage | `manageOrder_007` | 买家、商户、系统；服务端 RBAC+租户 scope | T-ORD-007 | - 重复任务不重复改变订单或重复入账。 | M4/M6 |
| ORD-008 | P0 | 订单与履约 | 买家、商户、系统 | 处理未付款取消、未履约取消、服务不可提供和支付迟到。 | Order,OrderItem,OrderStateHistory,Fulfillment,OrderMessage | `manageOrder_008` | 买家、商户、系统；服务端 RBAC+租户 scope | T-ORD-008 | - 迟到付款不会无声丢失或自动向错误对象交付。 | M4/M6 |
| ORD-009 | P0 | 订单与履约 | 买家、商户、平台支持 | 买家可提交售后请求及证据，商户可响应，平台按政策升级。 | Order,OrderItem,OrderStateHistory,Fulfillment,OrderMessage | `manageOrder_009` | 买家、商户、平台支持；服务端 RBAC+租户 scope | T-ORD-009 | - 重复申请幂等；超权限审批被拒绝。 | M4/M6 |
| ORD-010 | P1 | 订单与履约 | 买家、商户、平台支持 | 在订单上下文提供结构化消息和争议入口。 | Order,OrderItem,OrderStateHistory,Fulfillment,OrderMessage | `manageOrder_010` | 买家、商户、平台支持；服务端 RBAC+租户 scope | T-ORD-010 | - 不相关商户或买家不能读取订单沟通。  13 费率引擎与四类平台收入  费用引擎是 GCOS 商业模式的核心。所有费率必须可版本化、可追踪、可解释，并且在 Quote 生成时锁定 | M4/M6 |
| FEE-001 | P0 | 费用与费率 | 平台财务、商户、买家 | 独立管理 buyer_platform_fee、merchant_transaction_commission、saas_subscription_fee、resource_usage_fee。 | FeePolicy,FeeLine,FeeSnapshot,RevenueLine | `computeFee_001` | 平台财务、商户、买家；服务端 RBAC+租户 scope | T-FEE-001 | - 四种收费在 UI、数据、对账和报表可以独立追踪。 | M4 |
| FEE-002 | P0 | 费用与费率 | 平台政策管理员、买家 | 依商户套餐或订单类型设置买家服务费。 | FeePolicy,FeeLine,FeeSnapshot,RevenueLine | `computeFee_002` | 平台政策管理员、买家；服务端 RBAC+租户 scope | T-FEE-002 | - 规则冲突时按明确 precedence 处理；无唯一匹配时 fail closed。 | M4 |
| FEE-003 | P0 | 费用与费率 | 平台财务、商户 | 根据商户套餐、商户协议和订单类别计算 GCOS 商户交易费用。 | FeePolicy,FeeLine,FeeSnapshot,RevenueLine | `computeFee_003` | 平台财务、商户；服务端 RBAC+租户 scope | T-FEE-003 | - 无法找到有效商户合约／费率时阻止结账或转平台审批。 | M4 |
| FEE-004 | P0 | 费用与费率 | 所有金额服务 | 使用确定性 Decimal 或最小货币单位进行金额计算。 | FeePolicy,FeeLine,FeeSnapshot,RevenueLine | `computeFee_004` | 所有金额服务；服务端 RBAC+租户 scope | T-FEE-004 | - 相同输入与费率版本产生完全相同结果；边界测试覆盖大额和精度。 | M4 |
| FEE-005 | P0 | 费用与费率 | 平台政策管理员 | 确定国家、付款方式、套餐、订单类型、商品类别和商户合约之间的匹配优先级。 | FeePolicy,FeeLine,FeeSnapshot,RevenueLine | `computeFee_005` | 平台政策管理员；服务端 RBAC+租户 scope | T-FEE-005 | - 可从订单审计到最终命中规则及未命中原因。 | M4 |
| FEE-006 | P0 | 费用与费率 | 平台财务、商户、买家 | 对买家平台服务费与商户抽成分别定义退款处理。 | FeePolicy,FeeLine,FeeSnapshot,RevenueLine | `computeFee_006` | 平台财务、商户、买家；服务端 RBAC+租户 scope | T-FEE-006 | - 重复退款、部分退款和失败退款不会重复冲回收入。 | M4 |
| FEE-007 | P1 | 费用与费率 | 平台财务、政策审批人 | 上线前可模拟给定国家／币种／套餐／商品／订单类型的费用计算。 | FeePolicy,FeeLine,FeeSnapshot,RevenueLine | `computeFee_007` | 平台财务、政策审批人；服务端 RBAC+租户 scope | T-FEE-007 | - 未审批变更不能生效；所有模拟和发布动作有日志。  14 支付、退款、拒付与 Provider Adapter  \| 提示｜重要限制：GCOS 初版使用 Mock Paymen | M4 |
| PAY-001 | P0 | 支付与Provider | 后端支付模块 | 建立与业务无关的 Provider Adapter 契约。 | PaymentIntent,ProviderEvent,RefundRequest,DisputeCase,ProviderCapability | `processPayment_001` | 后端支付模块；服务端 RBAC+租户 scope | T-PAY-001 | - Mock Adapter 可覆盖完整接口；未实现能力返回明确 NOT_SUPPORTED。 | M4/M5/M8 |
| PAY-002 | P0 | 支付与Provider | 开发、QA、平台运营 | 提供仅限开发／测试环境的模拟支付服务。 | PaymentIntent,ProviderEvent,RefundRequest,DisputeCase,ProviderCapability | `processPayment_002` | 开发、QA、平台运营；服务端 RBAC+租户 scope | T-PAY-002 | - 自动化测试可以确定性重现所有支付异常。 | M4/M5/M8 |
| PAY-003 | P0 | 支付与Provider | 平台审核、支付模块 | 在创建真实支付前检查 Tenant 与 Provider account eligibility。 | PaymentIntent,ProviderEvent,RefundRequest,DisputeCase,ProviderCapability | `processPayment_003` | 平台审核、支付模块；服务端 RBAC+租户 scope | T-PAY-003 | - 不符合资格不调用 Provider create payment。 | M4/M5/M8 |
| PAY-004 | P0 | 支付与Provider | 买家、支付模块 | 订单创建时建立本地 Payment Intent，记录外部 Provider intent reference。 | PaymentIntent,ProviderEvent,RefundRequest,DisputeCase,ProviderCapability | `processPayment_004` | 买家、支付模块；服务端 RBAC+租户 scope | T-PAY-004 | - 只能在 Provider 验证的金额和币种匹配后标记成功。 | M4/M5/M8 |
| PAY-005 | P0 | 支付与Provider | 支付模块 | 创建支付操作必须幂等并校验订单报价。 | PaymentIntent,ProviderEvent,RefundRequest,DisputeCase,ProviderCapability | `processPayment_005` | 支付模块；服务端 RBAC+租户 scope | T-PAY-005 | - 重复请求不会造成重复扣款；错金额不触发履约。 | M4/M5/M8 |
| PAY-006 | P0 | 支付与Provider | 支付模块 | 接收 Provider webhook 并安全、幂等地处理。 | PaymentIntent,ProviderEvent,RefundRequest,DisputeCase,ProviderCapability | `processPayment_006` | 支付模块；服务端 RBAC+租户 scope | T-PAY-006 | - 签名无效、重放、重复、乱序和队列重试测试通过。 | M4/M5/M8 |
| PAY-007 | P0 | 支付与Provider | 买家 | 从 Provider 返回后显示处理中／成功／失败结果。 | PaymentIntent,ProviderEvent,RefundRequest,DisputeCase,ProviderCapability | `processPayment_007` | 买家；服务端 RBAC+租户 scope | T-PAY-007 | - 伪造 success query 无法改变订单。 | M4/M5/M8 |
| PAY-008 | P0 | 支付与Provider | 商户授权用户、平台财务 | 在 Provider 能力及权限范围内创建 refund request。 | PaymentIntent,ProviderEvent,RefundRequest,DisputeCase,ProviderCapability | `processPayment_008` | 商户授权用户、平台财务；服务端 RBAC+租户 scope | T-PAY-008 | - 超额、重复、未成功支付的退款请求被拒绝。 | M4/M5/M8 |
| PAY-009 | P1 | 支付与Provider | 平台风险、财务、商户 | 支持 Provider dispute webhook、资料收集、截止日、响应状态及结果。 | PaymentIntent,ProviderEvent,RefundRequest,DisputeCase,ProviderCapability | `processPayment_009` | 平台风险、财务、商户；服务端 RBAC+租户 scope | T-PAY-009 | - 重复争议事件幂等；未处理截止日产生升级告警。 | M4/M5/M8 |
| PAY-010 | P0 | 支付与Provider | 商户、平台财务 | 仅展示 Provider 回报的结算状态、金额、币种、预计／实际日期和 reference。 | PaymentIntent,ProviderEvent,RefundRequest,DisputeCase,ProviderCapability | `processPayment_010` | 商户、平台财务；服务端 RBAC+租户 scope | T-PAY-010 | - UI 不将账务记录描述为银行余额或电子货币。 | M4/M5/M8 |
| PAY-011 | P0 | 支付与Provider | 平台运营、支付管理员 | 按 Provider capability 与国家政策启用／停用付款方式。 | PaymentIntent,ProviderEvent,RefundRequest,DisputeCase,ProviderCapability | `processPayment_011` | 平台运营、支付管理员；服务端 RBAC+租户 scope | T-PAY-011 | - 停用后新订单不创建对应 payment method。 | M4/M5/M8 |
| PAY-012 | P0 | 支付与Provider | 支付模块、平台支持 | 处理 API timeout、用户关闭页面、订单过期后 Provider 成功等场景。 | PaymentIntent,ProviderEvent,RefundRequest,DisputeCase,ProviderCapability | `processPayment_012` | 支付模块、平台支持；服务端 RBAC+租户 scope | T-PAY-012 | - 迟到成功有明确工单和可执行处理步骤。 | M4/M5/M8 |
| PAY-013 | P0 | 支付与Provider | 平台 Owner、法律、财务、技术 | 对每个 Provider 和市场建立书面批准记录。 | PaymentIntent,ProviderEvent,RefundRequest,DisputeCase,ProviderCapability | `processPayment_013` | 平台 Owner、法律、财务、技术；服务端 RBAC+租户 scope | T-PAY-013 | - 发布 pipeline 检查 provider capability allowlist 与批准文档状态。 | M4/M5/M8 |
| PAY-014 | P0 | 支付与Provider | 平台技术管理员 | 对 sandbox、staging、production Provider 凭证分离存储。 | PaymentIntent,ProviderEvent,RefundRequest,DisputeCase,ProviderCapability | `processPayment_014` | 平台技术管理员；服务端 RBAC+租户 scope | T-PAY-014 | - 扫描仓库和构建产物无 secret 泄露。  15 平台账务、结算核对与财务控制  \| 提示｜GCOS 的内部 ledger 是用于记录平台合同费用、Provider 交易事 | M4/M5/M8 |
| FIN-001 | P0 | 财务与对账 | 平台财务、系统 | 记录 Provider payment/refund/dispute/settlement 和 GCOS 自身费用收入的不可变事件及借贷分录。 | LedgerEntry,RevenueRecognition,ReconciliationCase,ReconciliationBatch | `manageFinance_001` | 平台财务、系统；服务端 RBAC+租户 scope | T-FIN-001 | - 可从汇总报表追溯原事件、分录和审计记录。 | M4/M8 |
| FIN-002 | P0 | 财务与对账 | 财务 | 跟踪四类收入的应计、已收、退款、冲回和待核对状态。 | LedgerEntry,RevenueRecognition,ReconciliationCase,ReconciliationBatch | `manageFinance_002` | 财务；服务端 RBAC+租户 scope | T-FIN-002 | - 收入报表可按费用类别、币种、时期和来源追溯。 | M4/M8 |
| FIN-003 | P0 | 财务与对账 | 财务运营 | 按订单／支付 intent／Provider 交易／结算报告执行对账。 | LedgerEntry,RevenueRecognition,ReconciliationCase,ReconciliationBatch | `manageFinance_003` | 财务运营；服务端 RBAC+租户 scope | T-FIN-003 | - 每个 Provider 批次有处理结果和差异清单。 | M4/M8 |
| FIN-004 | P0 | 财务与对账 | Finance Maker、Finance Checker | 高风险退款、调整、费率变更、差异核销和手工分录支持 maker-checker。 | LedgerEntry,RevenueRecognition,ReconciliationCase,ReconciliationBatch | `manageFinance_004` | Finance Maker、Finance Checker；服务端 RBAC+租户 scope | T-FIN-004 | - 自批、重复批准和审批后数据变化均被阻止。 | M4/M8 |
| FIN-005 | P1 | 财务与对账 | 财务、审计 | 导出交易、费用、退款、结算、对账和税务汇总。 | LedgerEntry,RevenueRecognition,ReconciliationCase,ReconciliationBatch | `manageFinance_005` | 财务、审计；服务端 RBAC+租户 scope | T-FIN-005 | - 导出与报表总计一致，可复算。 | M4/M8 |
| FIN-006 | P0 | 财务与对账 | 财务运营、平台风险 | 对 reconciliation case 分配 owner、severity、原因、证据、处理期限和结论。 | LedgerEntry,RevenueRecognition,ReconciliationCase,ReconciliationBatch | `manageFinance_006` | 财务运营、平台风险；服务端 RBAC+租户 scope | T-FIN-006 | - 未解决高风险差异触发告警和发布阻断。  16 SaaS 套餐、订阅与资源计量 | M4/M8 |
| SUB-001 | P0 | SaaS订阅 | 平台产品管理员、商户 | 管理 Free、Starter、Professional、Enterprise 套餐及功能权益。 | Plan,Subscription,SubscriptionInvoice,Entitlement | `manageSubscription_001` | 平台产品管理员、商户；服务端 RBAC+租户 scope | T-SUB-001 | - 套餐升级／降级后权益从明确生效时间应用。 | M1/M4 |
| SUB-002 | P0 | SaaS订阅 | 商户 Owner、财务 | 支持订阅创建、试用（如启用）、active、past_due、paused、cancel_at_period_end、cancelled、expired。 | Plan,Subscription,SubscriptionInvoice,Entitlement | `manageSubscription_002` | 商户 Owner、财务；服务端 RBAC+租户 scope | T-SUB-002 | - 重复 webhook 不重复开票或扣款；账单可下载。 | M1/M4 |
| SUB-003 | P1 | SaaS订阅 | 商户 Owner | 管理升降级、按比例计费、取消和续订。 | Plan,Subscription,SubscriptionInvoice,Entitlement | `manageSubscription_003` | 商户 Owner；服务端 RBAC+租户 scope | T-SUB-003 | - 确认页面显示生效时间和金额差异。 | M1/M4 |
| SUB-004 | P0 | SaaS订阅 | 所有业务模块 | 服务端按 active entitlement 强制执行功能与额度。 | Plan,Subscription,SubscriptionInvoice,Entitlement | `manageSubscription_004` | 所有业务模块；服务端 RBAC+租户 scope | T-SUB-004 | - 绕过 UI 直接调用 API 仍无法使用未购买权益。 | M1/M4 |
| USAGE-001 | P0 | 资源计量 | 平台计量服务 | 记录 storage_bytes、bandwidth_bytes、API usage、seats、active stores 等可计量项（仅启用实际支持项）。 | UsageEvent,UsageQuota,UsageInvoice | `trackUsage_001` | 平台计量服务；服务端 RBAC+租户 scope | T-USAGE-001 | - 原始事件可重算出周期用量。 | M4/P0.5 |
| USAGE-002 | P1 | 资源计量 | 商户、平台财务 | 显示套餐额度、已用量、剩余额度、超额预测和限制状态。 | UsageEvent,UsageQuota,UsageInvoice | `trackUsage_002` | 商户、平台财务；服务端 RBAC+租户 scope | T-USAGE-002 | - 后台和商户端用量数值一致。 | M4/P0.5 |
| USAGE-003 | P1 | 资源计量 | 财务、商户 | 根据已接受的 meter pricing 生成周期账单和明细。 | UsageEvent,UsageQuota,UsageInvoice | `trackUsage_003` | 财务、商户；服务端 RBAC+租户 scope | T-USAGE-003 | - 账单总额可由明细复算并关联对应套餐／价格版本。  17 文件存储、上传与安全下载 | M4/P0.5 |
| FILE-001 | P0 | 文件与交付存储 | 所有文件使用者 | 所有商品源文件、订单交付文件、KYC 附件和支持证据使用私有对象存储。 | ObjectAsset,UploadGrant,ScanResult,DownloadGrant,DeliveryVersion | `manageFile_001` | 所有文件使用者；服务端 RBAC+租户 scope | T-FILE-001 | - 未认证请求无法直接获取对象；跨 Tenant key 测试通过。 | M2/M6 |
| FILE-002 | P0 | 文件与交付存储 | 商户、买家、平台审核 | 由后端签发短效上传 URL 或经验证的上传会话。 | ObjectAsset,UploadGrant,ScanResult,DownloadGrant,DeliveryVersion | `manageFile_002` | 商户、买家、平台审核；服务端 RBAC+租户 scope | T-FILE-002 | - 过期 URL、篡改 key、未授权对象均失败。 | M2/M6 |
| FILE-003 | P0 | 文件与交付存储 | 文件服务、平台安全 | 新上传文件进入 quarantine，安全扫描通过后才能被公开展示或交付。 | ObjectAsset,UploadGrant,ScanResult,DownloadGrant,DeliveryVersion | `manageFile_003` | 文件服务、平台安全；服务端 RBAC+租户 scope | T-FILE-003 | - 未扫描／失败文件不出现在买家交付列表。 | M2/M6 |
| FILE-004 | P0 | 文件与交付存储 | 买家、商户、审核员 | 下载前验证用户、订单／商品／工单权限、付款／争议状态与文件归属。 | ObjectAsset,UploadGrant,ScanResult,DownloadGrant,DeliveryVersion | `manageFile_004` | 买家、商户、审核员；服务端 RBAC+租户 scope | T-FILE-004 | - 猜测 file_id 或替换 URL 参数不能下载他人文件。 | M2/M6 |
| FILE-005 | P0 | 文件与交付存储 | 商户、买家 | 文件不可变版本化；交付包引用具体版本。 | ObjectAsset,UploadGrant,ScanResult,DownloadGrant,DeliveryVersion | `manageFile_005` | 商户、买家；服务端 RBAC+租户 scope | T-FILE-005 | - 已交付文件 hash 可复核；版本替换不改变历史交付。 | M2/M6 |
| FILE-006 | P1 | 文件与交付存储 | 系统、商户 | 按套餐和风险策略限制单文件大小、单日上传量、总存储和下载流量。 | ObjectAsset,UploadGrant,ScanResult,DownloadGrant,DeliveryVersion | `manageFile_006` | 系统、商户；服务端 RBAC+租户 scope | T-FILE-006 | - 超过额度请求被明确拒绝并提示扩容／清理路径。 | M2/M6 |
| FILE-007 | P0 | 文件与交付存储 | 隐私管理员、平台运营 | 管理用户关闭、商户关闭、订单终结和争议保全时的文件生命周期。 | ObjectAsset,UploadGrant,ScanResult,DownloadGrant,DeliveryVersion | `manageFile_007` | 隐私管理员、平台运营；服务端 RBAC+租户 scope | T-FILE-007 | - 每次删除、保全、恢复可审计。  18 通知、邮件与客户支持 | M2/M6 |
| NOT-001 | P0 | 通知 | 买家、商户、平台运营 | 支持 Email 为首要通知渠道，站内通知为可选渠道。 | NotificationTemplate,NotificationLog,NotificationPreference | `manageNotification_001` | 买家、商户、平台运营；服务端 RBAC+租户 scope | T-NOT-001 | - 模板缺失时回退默认语言，不影响核心交易事件。 | M1/M7 |
| NOT-002 | P0 | 通知 | 系统、客服 | 异步发送通知并记录 queued、sent、delivered（若 provider 支持）、bounced、failed、suppressed。 | NotificationTemplate,NotificationLog,NotificationPreference | `manageNotification_002` | 系统、客服；服务端 RBAC+租户 scope | T-NOT-002 | - 邮件服务暂时故障不丢失订单／支付状态事件。 | M1/M7 |
| NOT-003 | P1 | 通知 | 买家、商户成员 | 管理非必要通知渠道和频率。 | NotificationTemplate,NotificationLog,NotificationPreference | `manageNotification_003` | 买家、商户成员；服务端 RBAC+租户 scope | T-NOT-003 | - 退订不阻断必要订单通知。 | M1/M7 |
| SUP-001 | P1 | 客服支持 | 买家、商户、客服 | 支持 buyer／merchant 创建工单，分类、优先级、分派、状态、内部备注和附件。 | SupportTicket,TicketMessage,SupportAccessGrant | `manageSupport_001` | 买家、商户、客服；服务端 RBAC+租户 scope | T-SUP-001 | - 未授权商户不能查看其他租户工单。 | M1/P0.5 |
| SUP-002 | P0 | 客服支持 | 客服、平台风险 | 支持受限的订单／商户查看权限及必要的临时访问。 | SupportTicket,TicketMessage,SupportAccessGrant | `manageSupport_002` | 客服、平台风险；服务端 RBAC+租户 scope | T-SUP-002 | - 客服角色不能批准自己发起的财务操作。 | M1/P0.5 |
| SUP-003 | P1 | 客服支持 | 客服主管、平台运营 | 按 severity、市场和业务时段配置首次响应与解决目标。 | SupportTicket,TicketMessage,SupportAccessGrant | `manageSupport_003` | 客服主管、平台运营；服务端 RBAC+租户 scope | T-SUP-003 | - 队列可识别逾期、待 Provider 和需用户补件。  19 官方 CMS 与平台运营管理后台 | M1/P0.5 |
| CMS-001 | P1 | 内容管理 | 内容编辑、CMS Admin | 管理 GCOS 官方首页、产品页、定价说明、帮助中心、公告、政策和多语言内容。 | CmsPage,CmsBlock,LocalizedContent,Publication | `manageContent_001` | 内容编辑、CMS Admin；服务端 RBAC+租户 scope | T-CMS-001 | - 未发布内容不可由公开 API 读取。 | P0.5/P1 |
| CMS-002 | P1 | 内容管理 | 内容编辑 | 按 zh-CN、zh-TW、en、ja、ko 等 locale 管理官方内容，并支持后续扩展。 | CmsPage,CmsBlock,LocalizedContent,Publication | `manageContent_002` | 内容编辑；服务端 RBAC+租户 scope | T-CMS-002 | - 每个页面显示正确语言和版本。 | P0.5/P1 |
| CMS-003 | P1 | 内容管理 | 平台运营 | 发布服务公告、维护窗口、系统状态链接及紧急通知。 | CmsPage,CmsBlock,LocalizedContent,Publication | `manageContent_003` | 平台运营；服务端 RBAC+租户 scope | T-CMS-003 | - 维护页可在核心业务故障时独立展示。 | P0.5/P1 |
| ADM-001 | P0 | 平台管理 | Platform Owner、各后台角色 | 建立 Platform RBAC：Owner、Security Admin、Finance Maker/Checker、Merchant Reviewer、Policy Manager、Support、Content Editor、Read-only Auditor。 | AdminRole,PolicyVersion,FeatureFlag,AuditEvent | `adminAction_001` | Platform Owner、各后台角色；服务端 RBAC+租户 scope | T-ADM-001 | - 跨角色越权 API 测试通过。 | M1/M7 |
| ADM-002 | P0 | 平台管理 | Merchant Reviewer、Support、Risk | 按权限搜索、查看、审核、限制、暂停和恢复商户／账户。 | AdminRole,PolicyVersion,FeatureFlag,AuditEvent | `adminAction_002` | Merchant Reviewer、Support、Risk；服务端 RBAC+租户 scope | T-ADM-002 | - 商户状态在所有界面和 API 一致。 | M1/M7 |
| ADM-003 | P0 | 平台管理 | Policy Manager、Policy Approver | 创建国家／地区、支付方式、费用类型、展示规则、商品类别和商户准入政策。 | AdminRole,PolicyVersion,FeatureFlag,AuditEvent | `adminAction_003` | Policy Manager、Policy Approver；服务端 RBAC+租户 scope | T-ADM-003 | - 未批准政策不能被 checkout 与真实支付引用。 | M1/M7 |
| ADM-004 | P0 | 平台管理 | Payment Admin、Platform Owner | 以版本化 capability matrix 管理 Provider product、country、currency、account model、fee split、refund、dispute、settlement。 | AdminRole,PolicyVersion,FeatureFlag,AuditEvent | `adminAction_004` | Payment Admin、Platform Owner；服务端 RBAC+租户 scope | T-ADM-004 | - 未经审批的 Provider product 无法在生产启动。 | M1/M7 |
| ADM-005 | P1 | 平台管理 | 平台运营、风险 | 查看商户审核积压、支付异常、对账差异、退款、拒付、文件扫描和系统事故。 | AdminRole,PolicyVersion,FeatureFlag,AuditEvent | `adminAction_005` | 平台运营、风险；服务端 RBAC+租户 scope | T-ADM-005 | - 看板总数可下钻至来源记录。 | M1/M7 |
| ADM-006 | P0 | 平台管理 | Platform Owner、SRE | 按环境、国家、Tenant、Provider 和模块控制 feature flag。 | AdminRole,PolicyVersion,FeatureFlag,AuditEvent | `adminAction_006` | Platform Owner、SRE；服务端 RBAC+租户 scope | T-ADM-006 | - 紧急关闭在目标时间内生效并可验证。 | M1/M7 |
| ADM-007 | P0 | 平台管理 | Auditor、Security Admin | 按 actor、entity、action、time、tenant、request id 搜索审计事件。 | AdminRole,PolicyVersion,FeatureFlag,AuditEvent | `adminAction_007` | Auditor、Security Admin；服务端 RBAC+租户 scope | T-ADM-007 | - 审计覆盖登录、权限、商户审核、费率、账务、文件和配置修改。  20 国家准入、全球化、税务与消费者信息  本章是产品控制框架，不是法律意见或现行国家准入清单。任何市场正式开放前 | M1/M7 |
| GEO-001 | P0 | 全球市场准入 | Policy Manager | 建立 market policy，维度包括商户注册地、买家所在地、商户服务国家、商品类别、币种、支付方式和费用类型。 | Country,CountryPolicy,TaxRule,MarketLaunchRecord,FeeDisclosurePolicy | `managePolicy_001` | Policy Manager；服务端 RBAC+租户 scope | T-GEO-001 | - 任意交易都能追踪其命中的市场政策版本。 | M0/M8 |
| GEO-002 | P1 | 全球市场准入 | 创始人、平台运营 | 产品优先评估新加坡、香港、台湾；随后日本、韩国；再逐个评估东南亚市场。 | Country,CountryPolicy,TaxRule,MarketLaunchRecord,FeeDisclosurePolicy | `managePolicy_002` | 创始人、平台运营；服务端 RBAC+租户 scope | T-GEO-002 | - 管理后台显示 market priority 与 legal/provider readiness，二者不可混为一个状态。 | M0/M8 |
| GEO-003 | P0 | 全球市场准入 | 商户、平台 Reviewer | 判断商户主体所在地、受益所有人／控制信息（仅在有依据时）、业务类别及 Provider eligibility。 | Country,CountryPolicy,TaxRule,MarketLaunchRecord,FeeDisclosurePolicy | `managePolicy_003` | 商户、平台 Reviewer；服务端 RBAC+租户 scope | T-GEO-003 | - 任一必要资格未通过即禁止 live交易。 | M0/M8 |
| GEO-004 | P0 | 全球市场准入 | Policy Manager、商户、买家 | 按市场配置含税价格、强制费用主价、费用分项、付款前提示、报价期限与语言。 | Country,CountryPolicy,TaxRule,MarketLaunchRecord,FeeDisclosurePolicy | `managePolicy_004` | Policy Manager、商户、买家；服务端 RBAC+租户 scope | T-GEO-004 | - 买家从列表到支付每一步看到的价格符合该市场已批准策略。 | M0/M8 |
| GEO-005 | P0 | 全球市场准入 | 财务、税务顾问、商户 | 明确 GCOS SaaS／平台服务收入税务与商户商品／服务税务的职责边界。 | Country,CountryPolicy,TaxRule,MarketLaunchRecord,FeeDisclosurePolicy | `managePolicy_005` | 财务、税务顾问、商户；服务端 RBAC+租户 scope | T-GEO-005 | - 税务状态未知时阻止对应市场 live 或清晰转人工处理。 | M0/M8 |
| GEO-006 | P1 | 全球市场准入 | 访客、买家、商户 | 支持可扩展 locale、currency registry、时区和多语言邮件。 | Country,CountryPolicy,TaxRule,MarketLaunchRecord,FeeDisclosurePolicy | `managePolicy_006` | 访客、买家、商户；服务端 RBAC+租户 scope | T-GEO-006 | - 历史账单和订单语言／币种稳定可追溯。  21 核心数据模型、关系与数据治理  以下为逻辑实体清单，不取代正式 ERD、迁移文件和数据库约束。架构阶段必须补出字段类型、nulla | M0/M8 |
| SEC-001 | P0 | 安全与隐私 | 全体开发、Security Admin | 所有改动经过 threat modeling、code review、自动扫描、测试与变更审批。 | SecurityEvent,PiiClassification,AccessGrant,Incident | `enforceSecurity_001` | 全体开发、Security Admin；服务端 RBAC+租户 scope | T-SEC-001 | - release pipeline 对未豁免严重问题 fail。 | M1/M7 |
| SEC-002 | P0 | 安全与隐私 | 所有用户、系统 | 防止弱认证、IDOR、权限提升和会话劫持。 | SecurityEvent,PiiClassification,AccessGrant,Incident | `enforceSecurity_002` | 所有用户、系统；服务端 RBAC+租户 scope | T-SEC-002 | - 越权、伪造身份、跨租户读取和写入测试全部通过。 | M1/M7 |
| SEC-003 | P0 | 安全与隐私 | 全部服务 | 防止注入、SSRF、恶意上传和 API 滥用。 | SecurityEvent,PiiClassification,AccessGrant,Incident | `enforceSecurity_003` | 全部服务；服务端 RBAC+租户 scope | T-SEC-003 | - 自动化安全测试与渗透测试无未处理严重缺陷。 | M1/M7 |
| SEC-004 | P0 | 安全与隐私 | 系统管理员、平台安全 | 保护凭证、个人资料、商户审核文件和业务秘密。 | SecurityEvent,PiiClassification,AccessGrant,Incident | `enforceSecurity_004` | 系统管理员、平台安全；服务端 RBAC+租户 scope | T-SEC-004 | - 仓库、客户端 bundle、日志及备份抽查无明文密钥。 | M1/M7 |
| SEC-005 | P0 | 安全与隐私 | 安全团队、审计员 | 记录身份、授权、配置、交易、财务、文件及管理员操作。 | SecurityEvent,PiiClassification,AccessGrant,Incident | `enforceSecurity_005` | 安全团队、审计员；服务端 RBAC+租户 scope | T-SEC-005 | - 审计覆盖率通过事件清单抽样验证。 | M1/M7 |
| SEC-006 | P0 | 安全与隐私 | 隐私管理员、用户 | 管理隐私告知、处理目的、最小化、访问／更正／导出／删除请求和数据主体请求期限。 | SecurityEvent,PiiClassification,AccessGrant,Incident | `enforceSecurity_006` | 隐私管理员、用户；服务端 RBAC+租户 scope | T-SEC-006 | - 可从数据目录追踪用户信息位置和保留依据。 | M1/M7 |
| SEC-007 | P1 | 安全与隐私 | 平台风险、商户、系统 | 检测欺诈注册、撞库、盗卡攻击、异常购买、恶意文件、刷量及商户异常活动。 | SecurityEvent,PiiClassification,AccessGrant,Incident | `enforceSecurity_007` | 平台风险、商户、系统；服务端 RBAC+租户 scope | T-SEC-007 | - 风险事件可申诉、复核、解除且保留证据。  24 非功能需求、性能、可用性与可访问性  \| 类别 \| 初始目标／要求 \| 验证方法 \| \| --- \| --- \|  | M1/M7 |
| OPS-001 | P0 | 运维与可观测 | SRE、平台运营 | 监控错误率、延迟、吞吐、数据库连接、队列堆积、存储、CPU、内存、邮件失败和 Provider 故障。 | AlertRule,Incident,BackupRecord,DLQJob | `operate_001` | SRE、平台运营；服务端 RBAC+租户 scope | T-OPS-001 | - 故障能定位到服务、版本、依赖和影响范围。 | M1/M7 |
| OPS-002 | P0 | 运维与可观测 | SRE、财务、风险 | 支付 webhook 验证失败／积压、支付状态未知、退款失败、对账差异、异常管理员操作、扫描失败和队列 DLQ 触发告警。 | AlertRule,Incident,BackupRecord,DLQJob | `operate_002` | SRE、财务、风险；服务端 RBAC+租户 scope | T-OPS-002 | - 演练事件能触发对应值班通知和升级。 | M1/M7 |
| OPS-003 | P0 | 运维与可观测 | Incident Commander、SRE | 定义 SEV-1 至 SEV-4 事故、负责人、通信、止损、恢复和复盘流程。 | AlertRule,Incident,BackupRecord,DLQJob | `operate_003` | Incident Commander、SRE；服务端 RBAC+租户 scope | T-OPS-003 | - 重大事故有复盘和行动项追踪。 | M1/M7 |
| OPS-004 | P0 | 运维与可观测 | SRE、数据库管理员 | 备份数据库、必要对象元数据、配置、基础设施定义和加密密钥恢复材料。 | AlertRule,Incident,BackupRecord,DLQJob | `operate_004` | SRE、数据库管理员；服务端 RBAC+租户 scope | T-OPS-004 | - 抽样可成功恢复数据库和关键文件 metadata。 | M1/M7 |
| OPS-005 | P1 | 运维与可观测 | Platform Owner、SRE | 建立数据库故障、云区域故障、Provider 中断、域名／证书问题和文件存储异常 runbook。 | AlertRule,Incident,BackupRecord,DLQJob | `operate_005` | Platform Owner、SRE；服务端 RBAC+租户 scope | T-OPS-005 | - 故障恢复后无重复支付、订单丢失或未核对金额。 | M1/M7 |
| OPS-006 | P1 | 运维与可观测 | SRE、财务 | 跟踪每商户存储、带宽、队列、数据库和云服务成本。 | AlertRule,Incident,BackupRecord,DLQJob | `operate_006` | SRE、财务；服务端 RBAC+租户 scope | T-OPS-006 | - 成本报告与平台资源计量可以对照解释。  27 分析、报表与平台经营指标 | M1/M7 |
| AN-001 | P1 | 分析与报表 | 产品、平台运营 | 跟踪匿名化或假名化的漏斗事件：store_view、product_view、quote_created、checkout_started、order_created、payment_result、delivery_completed。 | AnalyticsEvent,MerchantReport,PlatformReport | `reportAnalytics_001` | 产品、平台运营；服务端 RBAC+租户 scope | T-AN-001 | - 漏斗指标与后台订单数能够解释差异。 | P1 |
| AN-002 | P1 | 分析与报表 | 商户 Owner、Finance | 展示订单量、销售额、退款、已交付订单、平台费用、订阅费和资源用量。 | AnalyticsEvent,MerchantReport,PlatformReport | `reportAnalytics_002` | 商户 Owner、Finance；服务端 RBAC+租户 scope | T-AN-002 | - 报表支持按日／月、商品和订单状态筛选，可下钻原始记录。 | P1 |
| AN-003 | P1 | 分析与报表 | 平台 Owner、财务、运营 | 汇总注册商户、活跃店铺、订单、支付成功率、费用收入、退款／拒付、用量和市场状态。 | AnalyticsEvent,MerchantReport,PlatformReport | `reportAnalytics_003` | 平台 Owner、财务、运营；服务端 RBAC+租户 scope | T-AN-003 | - 平台经营报表与财务对账口径一致或明确标记差异。  28 QA、测试策略与验收标准  28.1 测试金字塔  \| 测试类型 \| 覆盖范围 \| 要求 \| \| --- \| | P1 |

## 3. P0 覆盖核验（六条核心流程映射）

| 覆盖矩阵项 | 对应需求 ID | P0 数 | 数据模型快照 |
| --- | --- | --- | --- |
| P0-A 商户准入 | AUTH-001, AUTH-002, AUTH-003, AUTH-004, AUTH-005, AUTH-006, AUTH-007, TEN-001, TEN-002, TEN-003, TEN-004, TEN-005, TEN-006, ONB-001, ONB-002, ONB-003, ONB-004 | 17 | 见数据模型 ERD（04） |
| P0-B 建店上架 | STORE-001, STORE-002, STORE-004, STORE-005, STORE-008, CAT-001, CAT-002, CAT-003, CAT-004, CAT-005, CAT-009 | 11 | 见数据模型 ERD（04） |
| P0-C 买家结账 | BUY-001, BUY-002, BUY-003, BUY-004, BUY-005, BUY-006, BUY-007, BUY-008, BUY-009 | 9 | 见数据模型 ERD（04） |
| P0-D 支付与费率 | FEE-001, FEE-002, FEE-003, FEE-004, FEE-005, FEE-006, PAY-001, PAY-002, PAY-003, PAY-004, PAY-005, PAY-006, PAY-007, PAY-008, PAY-010, PAY-011, PAY-012, PAY-013, PAY-014 | 19 | 见数据模型 ERD（04） |
| P0-E 交付履约 | ORD-001, ORD-002, ORD-003, ORD-004, ORD-005, ORD-006, ORD-008, ORD-009, FILE-001, FILE-002, FILE-003, FILE-004, FILE-005, FILE-007 | 14 | 见数据模型 ERD（04） |
| P0-F 退款争议对账 | FIN-001, FIN-002, FIN-003, FIN-004, FIN-006, SEC-001, SEC-002, SEC-003, SEC-004, SEC-005, SEC-006 | 11 | 见数据模型 ERD（04） |

## 4. 差异与未映射登记

- **优先级标签差异**：PRD 标题行沿用 v2.1 的 `[P0]` 文本，但 §0.3 覆盖矩阵把 CMS（3 条）、AN（3 条）、以及 STORE-003/CAT-006/CAT-007/USAGE-002/USAGE-003/SUP-001/SUP-003/NOT-003/GEO-002/OPS-005/OPS-006/AUTH-008/TEN-007/ONB-005/BUY-010/ORD-007/ORD-010/FEE-007/PAY-009/FIN-005/SEC-007 等 34 条实际降为 P1；P0.5 为覆盖矩阵中的范围类别而非独立标题行。本矩阵以覆盖矩阵结果为准，保留全部 ID 不删除。

- **未映射需求**：0。全部 136 条均已映射到模块、角色、规则、数据模型、API 前缀、权限、测试 ID、验收与里程碑。

- **OPEN_DECISION 关联**：DEC-001~012 与创始人默认 DEC-001~008 不阻塞追溯，但阻塞 Live 与费率／市场／币种配置；见 12。
