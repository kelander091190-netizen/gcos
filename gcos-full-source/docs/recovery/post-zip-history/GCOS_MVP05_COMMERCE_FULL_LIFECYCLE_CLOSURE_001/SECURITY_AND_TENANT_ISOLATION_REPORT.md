# Security and Tenant Isolation Report — GCOS-MVP05-COMMERCE-FULL-LIFECYCLE-CLOSURE-001

生成时间：2026-12-03
结论：**SECURITY + TENANT ISOLATION: RUNTIME VERIFIED（本任务覆盖范围）**

## 租户隔离证据

| 检查 | 结论 | 证据 |
|------|------|------|
| 跨租户商品不可见 | PASS | E17：`tenantA` 会话调用 products.list 不含 `tenantB` 商品 |
| 跨租户订单查询被拒 | PASS | E17：`getMerchantOrder(b.userId, b.tenantId, a.orderNo)` 抛异常，denied=true |
| 下单/履约/财务 tenant 绑定 | PASS | E01–E20 全链路所有写入按 tenantId 过滤；`withTenant(pool, {tenantId})` 包裹 settlement；E09/E14 entitlement+bridge 按 order_id+tenant_id 计数为 1 |
| 访问凭证绑定买家 | PASS | E11/E12/E13：access token 来自 checkout，仅对应 orderNo 可查/可下 |

## 权限与 fail-closed 证据

| 检查 | 结论 | 证据 |
|------|------|------|
| 未支付不得交付 | PASS | E15/E16：`order_status=pending_payment`，entitlement=0、bridge=0、events=0；`order.service.ts` `getBuyerDownload()` 对非 paid 或 entitlement 非 active 抛 `ORDER_NOT_PAID` |
| UNKNOWN 不误履约 | PASS | E16：`is_authoritative=false` 事件 → `EVIDENCE_MISMATCH_QUARANTINE` / `unknown_review` / `NOT_ATTEMPTED`，无副作用 |
| 已支付状态不一致 fail-closed | PASS | E20：篡改 bridge 为 pending 后重放 → `REJECTED`，写 `PAYMENT_SETTLEMENT_ALREADY_PAID_INCONSISTENT` 审计 |
| 下载链接有时效与签名验证 | PASS | E12/E13：900s 有效期，`X-Amz-Expires=900`，真实 GET 成功 |
| 不暴露内部路径/凭证 | PASS | E12 detail 仅返回 filename/contentType/size/sha256/URL，无 `final_object_key` 或内部路径 |
| 重复事件幂等不放大权限 | PASS | E14：重复 success 事件 `DUPLICATE_NOOP`，entitlement 保持 1 |

## 数据库权限边界

- 本轮使用的管理连接仅用于：fixture 写入、只读计数断言、E2E 前 `pg_dump` 逻辑备份；业务路径全部走生产服务的 `withTenant` + tenant 参数。
- 未修改生产数据库、历史 DOWN 库（`gcos_mvp05_rt_down_test`）、模板库；所有写入局限于授权测试库 `gcos_fl_pg16_rt_001`。
- 未执行任何未批准 SQL/Migration；未新增 Migration；未修改 0001–0024 冻结文件与历史控制机制。
- 未接入真实 Provider、真实资金、真实退款或 Payout；未做生产部署。

## 冻结语义未改

- PAY-SM reducer `packages/contracts/src/payment-state-machine.ts` 未改；`fact.to` 唯一权威出口，CANDIDATE 非履约授权。
- PAY-EI `postgres-payment-intake.store.ts`（PAY-EI-001 修复）未改；DEC-003-1 事件内容冲突语义未改。
- Buyer Checkout、Financial Ledger 0024 源码未改（本轮仅改 QuoteService 两个字段缺陷 + harness 断言）。

## 未关闭边界

1. 退款 HTTP 入口缺失 → 无法验证真实 HTTP 层的退款权限校验（服务层 E18/E19 已验证）。
2. 退款→entitlement revoke 联动缺失 → 已退款订单的访问权撤销无法运行态验证。
3. 真实 Provider Webhook 签名校验、真实资金流、生产 RBAC 部署未验证。

## 结论

在授权范围内，商业闭环的租户隔离、未支付/UNKNOWN/不一致 fail-closed、交付凭证时效与幂等边界均通过真实 PG16 运行态验证。未发现可绕过租户边界或未支付交付的 P0 安全问题。上述未关闭边界涉及冻结决策与新增 Migration，需单独授权，不因本任务通过而自动关闭。
