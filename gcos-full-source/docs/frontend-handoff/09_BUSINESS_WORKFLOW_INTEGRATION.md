# 09 核心业务流程与接口调用顺序

每条流程基于当前源码与 Phase24/Phase23 E2E 证据。`BLOCKED` 表示后端或依赖未闭合，前端不得伪造成功态。

## 1. 商户注册、登录与进入后台

`POST /auth/register` → `POST /auth/login` → `GET /auth/me` → 依据 `role/permissions` 渲染 `/dashboard`。
阻塞：邮箱验证与真实邮件投递未授权；MFA enforce 未授权。

## 2. 商户创建店铺

`POST /merchant/stores` → `GET /store` / `PATCH /store`（以实际 controller 路由为准）→ `GET /public/stores/{slug}` 验证公开投影。
阻塞：无。

## 3. 商户使用 W1/W2/W3 创建网站

`POST /websites` → `POST /websites/:id/pages` → `PATCH /websites/:id/pages/:pageId/draft` → `POST /websites/:id/publish` → `GET /public/websites/{slug}`。
阻塞：W2 独立模板流程未在 Phase24 重跑；统一内核必须复用。

## 4. 网站编辑、保存、预览、发布

加载 draft blocks → 本地编辑 → `PATCH draft` → 预览路由 `/w/{slug}/{pageSlug}` → 发布生成 immutable release。
阻塞：任意嵌套拖放、参考线、响应式 Token、键盘顺序 D2 矩阵未在 Phase24 重跑。

## 5. 创建数字商品

`POST /products` → 上传文件 `POST /files/**` → 绑定 `digital_file_id` → `PATCH /products/:id` → 发布 `active`。
阻塞：ClamAV 真实扫描 BLOCKED；前端不得把未扫描文件显示为安全可用。

## 6. 商品绑定网站展示

在 W3 block registry 中选择 product block → 保存 draft → 发布 → `GET /public/websites/{slug}` 与 `GET /public/stores/{slug}/products`。
阻塞：无（Phase23 已验证）。

## 7. 买家浏览商品

`GET /public/stores/{slug}` → `GET /public/stores/{slug}/products` → `GET /public/stores/{slug}/products/{id}`。
阻塞：无。

## 8. 买家 Checkout

`POST /buyer/session`（如需）→ `POST /buyer/carts/prepare` 或 `POST /buyer/checkout` → `GET /buyer/carts/{cartId}` → 提交订单。
阻塞：Buyer Master ID 全链绑定 401；只可展示购物车恢复 PASS。

## 9. Mock 支付

`POST /public/orders/{orderNo}/pay { accessToken }` → 服务端确认 `paid` 与 entitlement。
阻塞：真实 Provider 未接；必须显示 `MOCK_ONLY`。

## 10. 订单生成

`POST /public/orders` 或 `POST /buyer/orders` → 返回 `order_no` 与一次性 access token。
阻塞：内部 order id 不返回；前端不得缓存 token 到 URL/localStorage。

## 11. 数字商品履约

支付事实 → `delivery_entitlement active` → `POST /public/orders/{orderNo}/download-url` → 下载。
阻塞：真实 ClamAV 扫描 BLOCKED；文件安全状态不得自行推断。

## 12. 买家查看订单及履约

`GET /buyer/orders` → `GET /buyer/orders/{orderNo}/fulfillment`。
阻塞：服务履约 `BLOCKED_MIGRATION_0043`；数字权益/桥/退款事实可读。

## 13. 商户查看和管理订单

`GET /orders` → `GET /orders/{orderNo}` → 履约/售后入口。
阻塞：商户显式“完成履约”动作未在 Phase24 重跑。

## 14. 退款申请及处理

`POST /buyer/orders/{orderNo}/refund-requests` → 平台审核 → 状态推进。
阻塞：Phase24 E2E 返回 422 `REFUND_AUTHORITATIVE_EVIDENCE_MISSING`；不得放宽冻结证据。

## 15. 团队邀请和权限管理

`POST /auth/register`（被邀请人）→ `POST /merchant/team/invitations` → `GET /merchant/team/invitations` → `POST /merchant/team/invitations/accept` → `GET /merchant/team/members`。
阻塞：真实邮件未发送；token 仅隔离模拟；角色变更/移除未 E2E。

## 16. 平台商户管理

`POST /platform/auth/login` → `GET /platform/merchants` → `GET /platform/merchants/{id}` → 状态/审核操作。
阻塞：真实 KYC/KYB 与 Provider onboarding 未授权。

## 17. Ops Ticket 处理

`POST /merchant/ops/tickets` → `GET /platform/ops/tickets?limit=20` → 分配/状态/备注。
阻塞：Phase24 只有创建/列表；重启读取空数组；完整状态机未 E2E。

## 18. Dispute 处理

`POST /buyer/ops/disputes`（需 CSRF）→ `GET /platform/ops/disputes?limit=20` → 证据关联/决策。
阻塞：完整状态机与审计未 E2E；不得绕过退款冻结语义。

## 19. 财务观察、审批与 Period Lock

`POST /merchant/finance/approval-requests` → `POST /platform/finance/approvals/{id}/decide` → `GET /platform/finance/approvals/{id}` → `POST /platform/finance/periods/{period}/lock` → `GET /platform/finance/periods/{period}`。
阻塞：并发审批、解锁、锁定后写入限制未完整验证；无 Ledger 写入。

## 20. W3 模板导入、编辑和发布

`GET /website/templates/gallery` → `GET /website/templates/{id}` → 导入到网站 → 编辑 → 发布 → 公开访问。
阻塞：Phase24 只验证 gallery/detail/public；导入/编辑为 Phase23 继承。

## 21. ClamAV 文件安全

上传 → 入队 → Worker 消费 → ClamAV 扫描 → 结果持久化 → 文件状态更新。
阻塞：`BLOCKED_EXTERNAL`，无真实扫描环境，不得用 Mock 冒充。
