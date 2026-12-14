# GCOS M0-01 · 01 产品地图（Product Map）

> 需求基线：GCOS v2.2 完整整合版生产级 PRD（唯一主需求基线）。配套：Airwallex Platform Merchant Money Flow Spec v1.0、Growth & Operations Spec、Trust & Safety Copyright SOP、AGENTS.md、Security Coding Checklist、OpenAPI v0.2、Refund Matrix（PRD 附录 E2）、MVP Test Cases。
> 本阶段仅做分析与工程设计；不含网站页面、业务代码、真实支付连接或 API Key。

## 1. 产品定位

GCOS（Global Creator Operating System）是全球创作者数字商品与数字服务的 SaaS 商务系统。它为多租户商户提供建店、商品上架、买家结账、支付与费率、数字交付、退款争议与财务对账能力，并以 SaaS 订阅与资源服务费作为收入的一部分。

| 维度 | v2.2 已确认基线（不可擅自更改） |
| --- | --- |
| 交易关系 | 商户为商品／服务卖方；GCOS 为技术与 SaaS 平台，**不默认承担 MoR** |
| 收入来源 | 买家平台服务费、商户订单抽成、SaaS 订阅、资源服务费；**四类独立，无广告模块** |
| 市场策略 | 亚洲优先；逐国准入；满足条件后扩展全球 |
| 支付状态 | 研发与验收使用 Mock Provider；真实交易需支付服务商书面批准与逐市场审查（B 路径默认 `live_enabled=false`） |
| 首发商品 | 数字商品或数字委托服务二选一（DEC-003 待创始人确认） |
| 币种 | pricing / display / transaction / settlement 四币种分离；FX 用报价快照，不重写历史 |

## 2. 目标用户与角色

| 角色 | 说明 | 关键需求域 |
| --- | --- | --- |
| Guest（访客买家） | 未注册下单，通过邮箱认领订单 | BUY、ORD |
| Buyer（注册买家） | 订单中心、下载、退款、通知 | BUY、ORD、FILE |
| Merchant Owner | 租户所有者，管理店铺、商品、财务、团队 | TEN、STORE、CAT、SUB |
| Merchant Staff | 按 RBAC 处理订单、交付、客服 | ORD、FILE、SUP |
| Merchant Finance | 查看 Provider 来源结算状态（只读为主） | FIN、Payout Center |
| Applicant（商户申请人） | 提交准入资料，查看审核与补件 | ONB |
| Platform Admin | 平台审核、国家费率政策、Provider capability、开关 | ADM、GEO |
| Platform Finance | 不可变账本、对账、差异工单、关账 | FIN |
| Support Agent | 受控访问工单与订单，maker-checker | SUP |
| Trust Reviewer | 侵权投诉分流、复核、裁决（审核与复核分离） | Trust & Safety |
| Security / DevOps | 密钥、环境隔离、监控、恢复、CI 门禁 | SEC、OPS |
| System / Worker | 事件驱动异步处理、Webhook、账单、扫描 | 跨域 |

## 3. 产品模块地图（21 个模块）

| # | 产品模块 | Slug | P0/P1 分布 | 核心能力 |
| --- | --- | --- | --- | --- |
| 1 | 身份与账户 | identity | P0×7 / P1×1 | 注册、验证、会话、MFA、恢复、资料变更、限制申诉 |
| 2 | 多租户与团队 | tenant | P0×6 / P1×1 | Tenant 创建/上下文、邀请、角色、组织状态、隔离、导出关闭 |
| 3 | 商户准入 | onboarding | P0×4 / P1×1 | 资料表单、平台审核、Provider onboarding 独立状态、类别准入 |
| 4 | 店铺与建站 | store | P0×5 / P1×3 | 子域名、两套固定模板、区块编辑、发布回滚、暂停 |
| 5 | 商品与目录 | catalog | P0×6 / P1×3 | 类型分类、草稿发布、价格、数字文件、委托表单、版本审计 |
| 6 | 买家结账 | checkout | P0×9 / P1×1 | 浏览、购物车、报价、费用主价披露、条款、订单、异常 |
| 7 | 订单与履约 | order | P0×8 / P1×2 | 订单快照、状态分离、状态机、队列、履约、交付、取消过期 |
| 8 | 费用与费率 | fee | P0×6 / P1×1 | 四类收入独立、买家费、抽成、精度、命中、冲回、模拟 |
| 9 | 支付与 Provider | payment | P0×13 / P1×1 | Adapter、Mock、资格闸门、Intent、幂等、Webhook、退款、Live Gate、密钥隔离 |
| 10 | 财务与对账 | finance | P0×5 / P1×1 | 不可变账本、收入确认、三方对账、职责分离、差异工单 |
| 11 | SaaS 订阅 | subscription | P0×3 / P1×1 | entitlement、生命周期账单、权限执行 |
| 12 | 资源计量 | usage | P0×1 / P1×2 | 事件计量、额度警告、超额账单（P0.5/P1） |
| 13 | 文件与交付存储 | file | P0×6 / P1×1 | 私有存储、预签名、隔离扫描、安全下载、版本固定、保留 |
| 14 | 通知 | notification | P0×2 / P1×1 | 模板渠道、队列送达日志、偏好退订（P1） |
| 15 | 客服支持 | support | P0×1 / P1×2 | 工单、受控访问、SLA（P1） |
| 16 | 内容管理 | cms | P1×3 | 官方内容、多语言回退、公告（P1，不进 P0） |
| 17 | 平台管理 | admin | P0×6 / P1×1 | 权限、商户账户、国家费率、Capability、看板、开关、审计 |
| 18 | 全球市场准入 | geo | P0×4 / P1×2 | 国家对象、扩张计划、商户资格、价格披露、税务、本地化 |
| 19 | 安全与隐私 | security | P0×6 / P1×1 | SDLC、认证授权、输入输出、密钥、审计监控、隐私权利 |
| 20 | 运维与可观测 | ops | P0×4 / P1×2 | 监控、告警、事故、备份恢复、灾备、容量成本 |
| 21 | 分析与报表 | analytics | P1×3 | 事件分析、商户报表、平台报表（P1，GMV 不得误称营收） |

## 4. 页面／路由信息架构（源自 PRD 第 4 章）

| 应用 | 路由 | 说明 | 优先级 |
| --- | --- | --- | --- |
| 官方站 | `/`、`/features`、`/pricing`、`/docs`、`/help`、`/legal/*` | 介绍、套餐、文档、FAQ、法律文本 | P0 |
| 店铺前台 | `/{store}`、`/products/*`、`/checkout` | 首页、分类、商品详情、购物车、结账 | P0 |
| 买家中心 | `/account/*` | 资料、订单、进度、下载、退款、支持、通知 | P0 |
| 商户工作台 | `/app/overview`、`/app/onboarding/*` | 经营摘要、资料、审核状态、待办 | P0 |
| 商户工作台 | `/app/store/*`、`/app/domains/*` | 主题、模板、页面、域名、SEO、发布 | P0 |
| 商户工作台 | `/app/catalog/*`、`/app/orders/*` | 商品、委托表单、订单、交付、客户、文件 | P0 |
| 商户工作台 | `/app/billing/*`、`/app/team/*`、`/app/settings/*` | 套餐、订阅、资源、账单、权限、安全 | P0 |
| CMS | `/cms/*` | 官方页面区块、多语言、草稿、审批、发布回滚 | P0/P1 |
| Admin | `/admin/overview`、`/admin/merchants/*` | 总览、审核、补件、限制申诉 | P0 |
| Admin | `/admin/policies/*`、`/admin/providers/*` | 国家、费率、Capability、审批版本 | P0 |
| Admin | `/admin/payments/*`、`/admin/finance/*` | 交易事件、退款、争议、对账、账务、导出 | P0 |
| Admin | `/admin/support/*`、`/admin/risk/*`、`/admin/audit/*` | 工单、风险、审计、开关、运维 | P0/P1 |

> 本阶段仅定义信息架构，不建立任何页面。子域名保留词、自定义域名降级规则见 PRD 附录 C。

## 5. 六条 P0 核心流程（MVP 纵向切片）

| 流程 | 对应覆盖矩阵 | 端到端结果 | Gate |
| --- | --- | --- | --- |
| 1 商户准入 | P0-A | 账户、Tenant、Membership、RBAC/MFA、GCOS 审核、Provider onboarding 状态 | M2；Provider 未启用不能付款 |
| 2 建店上架 | P0-B | 每 Tenant 一个 active Store、子域名、两套模板、商品草稿/发布、文件扫描 | M2；版本快照通过 |
| 3 买家结账 | P0-C | 公开商品、单商户购物车、Quote、价格披露、条款、订单、幂等 | M3；无重复订单、无静默改价 |
| 4 支付与费率 | P0-D | Mock 完整路径、费率快照、Live 关闭闸门、退款流程 | M4/M5；资金自动化测试全通过 |
| 5 数字交付 | P0-E | 安全下载、委托三态、订单留言、基本通知 | M6；未批准 Payout action 关闭 |
| 6 退款/争议/财务对账 | P0-F | 退款决策、dispute case、不可变账本、三方对账、差异工单 | M4/M8；退款控制不可延后 |

## 6. 明确非目标（本阶段与 MVP）

- 不建广告库存／广告收入模块；不合并四类收入。
- 不建 GCOS 商户钱包、不代收代付、不用普通平台商户账户收第三方本金。
- B 路径不虚构 Airwallex endpoint／字段；未获书面批准的能力一律 `DISABLED`，`live_enabled=false`。
- P0.5/P1/P2 不擅自提升为 P0：自订域名、高级 CMS、按量计费、优惠码、多商户购物车、SSO、实物物流、复杂 BI 均按覆盖矩阵延后。
- 不擅自决定市场、公司主体、费率与结算币种（见 `12_OPEN_DECISIONS.md`）。

## 7. 统计概览

| 指标 | 数值 |
| --- | --- |
| 需求总数 | 136 |
| P0 | 102 |
| P0.5 | 0（覆盖矩阵将原 P0 标签降级为 P0.5/P1，但需求标题行仍保留原 `[P0]` 文本——见差异说明） |
| P1 | 34 |
| P2 | 0 |
| 产品模块 | 21 |
| 页面／路由组 | 12 |
| P0 核心流程 | 6 |
| 待确认决策 | 12 外部 + 8 默认 = 20（详见 12） |

> 完整逐条追溯见 `02_REQUIREMENT_TRACEABILITY.md`。
