# GCOS Commercial V1 Phase 3 — Source Audit

任务：`GCOS-COMMERCIAL-V1-PHASE3-OPERATIONAL-CLOSURE-001`

审计方式：只读源码核验，不连接数据库，不执行 SQL/Migration，不启动服务。所有页面均通过 `/api/v1/*` 或平台 API client 调用真实后端；未发现纯静态假数据页面。

## A. 商户运营闭环

| 范围 | 状态 | 证据与断点 |
|---|---|---|
| 商户资料与店铺管理 | COMPLETE_USABLE | `apps/web/src/app/dashboard/settings/profile/page.tsx`、`apps/web/src/app/dashboard/store/page.tsx`、`apps/api/src/merchant/merchant.service.ts`、`apps/api/src/store/store.service.ts`。加载/错误/成功/空态/审计具备。P2：未发布与已暂停按钮语义重复。 |
| 商品创建/编辑/上架/下架 | COMPLETE_USABLE | `apps/web/src/app/dashboard/products/page.tsx`、`apps/web/src/components/product-form.tsx`、`apps/api/src/product/product.service.ts`。P1：实体商品允许“立即上架”，但服务端与买家上架规则只接受 digital。 |
| 商品文件与数字交付 | COMPLETE_USABLE | `apps/web/src/app/dashboard/files/page.tsx`、`apps/web/src/lib/file-management.ts`、`apps/api/src/files/file.service.ts`。P2：未关联商品的 clean 文件也显示下载按钮。 |
| 订单列表/详情/状态 | COMPLETE_USABLE | `apps/web/src/app/dashboard/orders/page.tsx`、`apps/web/src/app/dashboard/orders/[orderNo]/page.tsx`、`apps/api/src/order/order.service.ts`。P1：商户无订单处置入口；需确认是否为设计边界。 |
| 买家交付状态和失败提示 | IMPLEMENTED_BUT_GAP | `apps/web/src/app/order/[orderNo]/page.tsx:67-68,100-102`。查询失败时永久 loading；权益撤销后仍提示“未完成支付或交付权益未生成”。 |
| 退款申请/状态/结果 | IMPLEMENTED_BUT_GAP | `apps/web/src/app/dashboard/refunds/page.tsx`、`apps/api/src/refund/refund.service.ts:100-115`。**P0**：标准 mock 订单无 quote/journal，退款申请恒 422。退款详情与 `statusHistory` 未接入。 |
| 交易记录与退款一致性 | IMPLEMENTED_BUT_GAP | `apps/web/src/app/dashboard/transactions/page.tsx:44-46,91`、`apps/api/src/merchant/merchant-operations.service.ts:129-174`。多币种直接相加；退款行财务事件恒空。 |
| KYB 状态/补充/重提/结果 | IMPLEMENTED_BUT_GAP | `apps/api/src/merchant/merchant-operations.service.ts:181-212`、`infrastructure/db/0026_commercial_v1_operations.sql:109-117,217-220`。**P0**：0026 只为迁移时已有租户 seed，新租户无 `merchant_review` 行；商户端无提交/补充/重提 API 与页面；原因码不回传。 |
| 商户设置与运营提示 | IMPLEMENTED_BUT_GAP | `apps/web/src/app/dashboard/settings/page.tsx`、`apps/web/src/app/dashboard/settings/profile/page.tsx`。设置总览不展示 KYB 状态；退款表单无前置凭证提示。 |

## B. 平台运营闭环

| 范围 | 状态 | 证据与断点 |
|---|---|---|
| 商户审核/拒绝/补充/重新审核 | IMPLEMENTED_BUT_GAP | `apps/web/src/app/platform/merchants/[id]/page.tsx`、`apps/api/src/platform/platform-operations.controller.ts:55-92`、`0026:154-259`。P1：KYB list 无 tenant 过滤且 cap 100，>100 商户详情页误报未提交；审计 payload 缺 `reasonCode`。 |
| 商户暂停与恢复 | COMPLETE_USABLE | `apps/web/src/app/platform/merchants/[id]/page.tsx:159-183`、`apps/api/src/platform/platform.controller.ts:47-63`、`0007_platform_admin.sql:340-399`。服务端 step-up + token-hash DEFINER + 审计齐备。 |
| 退款审核/提交/异常状态 | IMPLEMENTED_BUT_GAP | `apps/web/src/app/platform/refunds/page.tsx`、`apps/api/src/refund/platform-refund.controller.ts:74-149`。P1：前端未传 `expectedGeneration`，乐观并发保护失效；无状态历史展示；异常场景下拉不全。 |
| UNKNOWN 退款人工恢复 | IMPLEMENTED_BUT_GAP | `apps/web/src/app/platform/refunds/page.tsx:41-44,94`、`apps/api/src/refund/refund.service.ts:367-396`。P1：服务端只校验 SHA-256 格式，不验证其对应真实权威凭证；任意 64hex 可触发过账与权益撤销。需 Decision Request。 |
| 订单与退款关联查询 | IMPLEMENTED_BUT_GAP | `apps/web/src/app/platform/orders/page.tsx:14-47`、`apps/web/src/lib/platform-api.ts:243-244`。后端详情 API 存在但前端未接入；返回不含退款关联；无空状态。 |
| Ledger 只读投影 | COMPLETE_USABLE | `apps/web/src/app/platform/ledger/page.tsx`、`apps/api/src/platform/platform-operations.service.ts:104-168`、`0026:264-346`。P2：SQL 支持 cursor，但 service/controller 未透传 `after`。 |
| 风险事件查看与处置 | IMPLEMENTED_BUT_GAP | `apps/web/src/app/platform/risk/page.tsx:11-49`。真实派生数据，但无处置或跳转入口。 |
| 审计记录查询与操作追踪 | IMPLEMENTED_BUT_GAP | `apps/web/src/app/platform/audit/page.tsx`、`apps/api/src/platform/platform.service.ts:132-134`、`0007:384-399`。**P0**：统一审计页只读 `platform_audit_log`，KYB 决策写 `financial_audit_log`，退款操作写 `refund_audit`，均不可见。 |
| 平台角色与权限拒绝提示 | IMPLEMENTED_BUT_GAP | `apps/web/src/components/platform-shell.tsx`、`apps/web/src/lib/platform-api.ts:281-303`、`apps/api/src/platform/commercial-platform.guard.ts`。P2：无权限路由仍渲染页面骨架，仅在 API 403 后报错。 |

## C. 阻断汇总

### P0

1. **KYB 新商户不可启动**：需要新增 Migration 或 application-level ensure 函数，当前授权禁止。
2. **普通 Mock 订单退款恒 422**：标准下单链路无 quote/journal；修复会触及支付/结算/财务语义，当前授权禁止。
3. **平台统一审计不可追踪 KYB 与退款操作**：需要新增 DEFINER 只读统一审计函数或等价Migration，当前授权禁止。

### P1

1. 买家订单查询失败永久 loading；退款撤权提示错误。
2. 交易页多币种合计错误；退款证据不展示。
3. 退款详情、状态历史、订单号筛选未接入。
4. 实体商品“立即上架”与发布规则矛盾。
5. 平台退款敏感操作未传 `expectedGeneration`。
6. UNKNOWN 恢复证据引用未权威核验。
7. 平台订单详情前端未接入、无退款关联与空状态。
8. 风险页无处置跳转。
9. KYB 列表无 tenant 精确查询、审计原因码缺失。

## D. 可直接实施的最小修复方案（本授权内）

以下均为源码修改，不新增 Migration，不改冻结语义，不改 Phase 2 权限矩阵：

1. 修复买家订单查询失败态，并按 `entitlement_status` / `refund_state` 分支提示。
2. 交易页按币种分组汇总；退款行展示可获得的证据与 Journal 信息。
3. 退款页接入详情与 `statusHistory`，订单号作为列表筛选。
4. 商品表单禁止实体商品“立即上架”。
5. 平台退款操作传 `expectedGeneration`；补齐异常场景选项。
6. 平台订单页加入详情入口与空状态；在既有数据范围内展示退款关联。
7. 风险页按事件类型跳转到退款、商户、订单详情。
8. 设置总览展示 KYB 状态；退款表单常驻凭证前置提示。
9. 平台无权限路由显示明确拒绝卡片。
10. 补充对应前端/后端测试与 SHA 清单。

## E. 必须先提交 Decision Request 的事项

1. 新租户 KYB 行播种与商户自助提交、补充资料、重新提交。
2. 标准订单退款权威凭证链生成或 fail-closed 退款策略变更。
3. UNKNOWN 恢复的权威证据核验规则。
4. 统一平台审计 DEFINER 函数与 KYB 原因码审计修正。
5. KYB 按 tenant 精确查询函数。
6. 商户订单取消/处置入口及相应状态机与审计。

以上事项不得在 Phase 3 当前授权内擅自实施。
