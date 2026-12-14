# GCOS 买家 / 商户 / 平台完整业务流程矩阵

- 任务：`GCOS-FULL-PLATFORM-FRONTEND-REDESIGN-AND-BUSINESS-INTEGRATION-001`
- 交付物：3 / 13
- 基线：隔离 PG16 `gcos_phase8_e2e_pg16_rt_001`、虚构演示账号、Mock Payment
- 证据：`docs/internal-readiness/full-redesign/evidence/FR_DEMO_*.evidence.json`

> 说明：本表描述的是**当前正式代码真实存在**的流程。外部 Provider、真实资金、生产邮件、生产部署不在范围内。

---

## A. 买家链

| # | 步骤 | 入口 | 查询 API | 写 API | 权威状态 / 前置 | 成功反馈 | 失败反馈 | 后续状态 |
|---:|---|---|---|---|---|---|---|---|
| 1 | 公开店铺浏览 | `/s/:slug` | `GET /public/stores/:slug` | — | `public_store_index.is_public=true`、租户 active | 在售商品列表 | `ORDER_STORE_NOT_PUBLIC` | 进入商品详情 |
| 2 | 商品列表（类别闸门） | `/s/:slug` | `GET /public/stores/:slug/products` | — | `product_category_policy.status IN (allowed, restricted)` 且 `product.status=active` | 显示商品与价格 | 空列表 / 不展示 | 类别不合规商品 fail-closed |
| 3 | 商品详情 | `/s/:slug/products/:id` | `GET /public/stores/:slug/products/:id` | — | 同上；`has_digital_file` 决定可购买 | 价格来自服务端 | 不可购买提示 | Cart/Quote |
| 4 | 建立买家会话 | `/checkout/:slug/:productId` | `GET /buyer/session` | `POST /buyer/session` | 虚构邮箱；签发 HttpOnly session + CSRF | `buyerRef` / `csrfToken` | `BUYER_SESSION_INVALID` | 可发起准备 |
| 5 | 准备 Quote + Cart | 结算页 | — | `POST /buyer/carts/prepare` | buyer session + CSRF 双提交 + 同源；`regionCode` | `cartId` / `quoteId` / 一次性 `accessToken` | `BUYER_CSRF_INVALID`、`CART_QUOTE_CONFLICT` | 进入确认订单 |
| 6 | Checkout | 结算页 | — | `POST /buyer/checkout` | Bearer Quote 凭证、Idempotency-Key、条款版本、Cart 版本 | `orderNo` / `paymentIntentId` | `PRICE_CHANGED`、`ORDER_FILE_UNSAFE`、`CHECKOUT_*` | 待支付订单 |
| 7 | 模拟支付 | `/pay/:orderNo` | — | `POST /public/orders/:orderNo/pay` | Mock adapter；**不发生真实扣款** | 订单状态 `paid` | `MOCK_PAYMENT_DISABLED` | 生成履约权益 |
| 8 | 履约查询 | `/order/:orderNo` | `POST /public/orders/:orderNo/query` | — | 订单 accessToken 绑定 | 交付状态、下载入口 | 凭证无效 | 买家订单列表 |
| 9 | 订单列表 | `/orders` | `GET /buyer/orders` | — | 买家 trust anchor + 邮箱验证 | 按创建时间倒序 | 需先验证邮箱 | 退款 / 支持 |
| 10 | 退款申请 | `/refunds` | 资格查询 | `POST /buyer/refunds` | 服务端退款资格 + 订单权威凭证 | 退款请求 ID | 资格不足 | 平台审核 |
| 11 | 客服工单 | `/support/new`、`/support/tickets` | 工单列表 | 创建工单 | 买家会话 | 工单号 | 会话缺失 | 平台/商户处理 |

**本轮实测**：`FR_DEMO_buyer.evidence.json` — 11/11 checks PASS，0 console error；真实生成 3 笔 `paid` 订单（`GC-20261207-91AE7A5F`、`GC-20261207-FF0CDAC0`、`GC-20261207-D6DD6AB2`）与 3 条 `delivery_entitlement`。

---

## B. 商户链

| # | 步骤 | 入口 | 查询 / 写 API | 权限与租户边界 | 成功 / 失败 | 状态 |
|---:|---|---|---|---|---|---|
| 1 | 注册并建立工作区 | `/register` | `POST /auth/register` | 新租户 + OWNER membership | 建立 `tenant` / `app_user` / `membership` | 待入驻 |
| 2 | 登录 | `/login` | `POST /auth/login` | 虚构演示账号仅隔离库 | 跳转 `/dashboard` | 已认证 |
| 3 | 经营仪表板 | `/dashboard` | `/merchant/dashboard` 等 | `SessionGuard` + `withTenant` | 统计卡来自本租户真实订单 | 只读 |
| 4 | 店铺设置 | `/dashboard/store` | `/merchant/store` | 租户隔离 | 更新店铺资料 | 持久化 |
| 5 | 店铺装修 | `/dashboard/website` | `/website/*` | W3 单一 kernel | 版本 / 发布 / 回滚 | 受控发布 |
| 6 | 文件管理 | `/dashboard/files` | `/files/*` | 租户隔离 + 扫描状态 | `available/clean` 方可用于交付 | 安全门禁 |
| 7 | 商品创建 / 编辑 / 上架 | `/dashboard/products*` | `/merchant/products*` | 类别闸门 + 租户隔离 | `status=active` 后公开可见类别才可购买 | 受政策约束 |
| 8 | 订单处理 | `/dashboard/orders` | `/merchant/orders*` | 本租户订单；服务端状态 | 显示 3 笔真实 Mock 订单 | `paid` |
| 9 | 数字交付 / 服务履约 | `/dashboard/fulfillment*` | `/fulfillment*` | 履约桥接由 `fact.to` 唯一出口 | 3 条权益可见 | 已履约 |
| 10 | 售后 / 退款 | `/dashboard/refunds`、`/disputes` | `/merchant/refunds*` | 退款资格服务端判定 | 状态可查 | 只读/受控 |
| 11 | 交易与账务 | `/dashboard/transactions` | 财务查询 API | Provider 权威事实与结算资格分离 | 不展示可提现余额 | 只读 |
| 12 | 结算中心 | `/dashboard/settlement` | `/settlement/*` | 七状态；不托管本金 | 状态展示 | 只读 |
| 13 | 经营报表 | `/dashboard/reports` | `/reporting/*` | 快照只读 | 趋势按已支付订单聚合 | 只读 |
| 14 | KYB / 身份资料 | `/dashboard/settings/identity` | `/identity/*` | 敏感资料受控 | 状态与补充资料 | 受控 |
| 15 | Provider 状态 | `/dashboard/settings/provider` | `/provider-status` | 能力待确认，不虚构 | Sandbox 未执行明示 | 只读 |

**本轮实测**：`FR_DEMO_merchant.evidence.json` — 14/14 checks PASS，0 console error。

---

## C. 平台运营链

| # | 步骤 | 入口 | 查询 / 写 API | 权限边界 | 成功 / 失败 |
|---:|---|---|---|---|---|
| 1 | 平台登录 | `/platform/login` | `POST /auth/login` | 独立平台身份，商户身份不自动获得权限 | 跳转 `/platform` |
| 2 | 运营仪表板 | `/platform` | `/platform/dashboard` | 平台角色 | 7 统计卡 + 趋势 + 待办 |
| 3 | 商户治理 | `/platform/merchants*` | `/platform/merchants*` | 跨租户受控接口 | 列表 / 详情 |
| 4 | 店铺与商品治理 | `/platform/stores`、`/products` | 平台治理 API | 跨租户只读/受控写 | 列表 |
| 5 | 订单观察 | `/platform/orders*` | 平台订单查询 | 观察，不改资金状态 | 列表 / 详情 |
| 6 | 退款决策 | `/platform/refunds` | 退款审批 API | step-up 对高风险操作 | 审批状态变化 |
| 7 | 风险处理 | `/platform/risk` | 风险 API | 只读/受控 | 风险记录 |
| 8 | 账务查询 | `/platform/ledger` | Ledger API | 财务事实只读 | 账目列表 |
| 9 | 对账 | `/platform/reconciliation` | 对账 API | 只读 | 对账案例 |
| 10 | 身份个案复核 | `/platform/identity/cases` | 身份复核 API | 受限角色 | 复核状态 |
| 11 | 争议处理 | `/platform/disputes*` | 争议 API | 受控 | 复核详情 |
| 12 | 审计日志 | `/platform/audit` | 审计 API | 平台角色 | 留痕 |
| 13 | 客服工单 | `/platform/tickets*` | Ops API | 状态流转 | 处理记录 |
| 14 | 通知中心 | `/platform/notifications` | Ops API | 平台范围 | 通知列表 |
| 15 | 运营报表 | `/platform/reports` | 报表快照 | 只读 | 聚合数据 |
| 16 | 系统状态 | `/platform/system` | 系统状态 API | 只读 | 运行态势 |
| 17 | 用户 / 角色 / 设置 | `/platform/users`、`/roles`、`/settings` | RBAC API | **演示账号无权限，显示拒绝访问** | 这是正确 RBAC 行为 |

**本轮实测**：`FR_DEMO_platform.evidence.json` — 16/16 checks PASS，0 console error。`P13/P14/P18` 权限拒绝页为预期结果，不作为 UI 缺陷。

---

## D. 冻结语义核对

| 冻结项 | 本轮是否触碰 | 证据 |
|---|---|---|
| PAY-SM 支付状态机 | 否 | 未修改 `payment-state-machine.ts` |
| FeeLine 零费用 | 否 | 未修改费用相关源码 |
| Provider 权威资金事实 / 结算资格分离 | 否 | 仅展示，不写入 |
| GCOS 不托管本金 / 不做 MoR / 不建钱包 | 否 | 页面明示 Mock |
| Real funds / 生产 Provider | 否 | `PROVIDER_MODE=mock`、`MOCK_PAYMENT_ENABLED=true`（仅桌面隔离） |
| V2 migration control table | 否 | 未写 |
| 生产 DB / 生产部署 | 否 | 仅 `gcos_phase8_e2e_pg16_rt_001` |

`BUSINESS_FLOW_MATRIX: PASS`
`COMMERCIAL_RELEASE: NOT_READY`
