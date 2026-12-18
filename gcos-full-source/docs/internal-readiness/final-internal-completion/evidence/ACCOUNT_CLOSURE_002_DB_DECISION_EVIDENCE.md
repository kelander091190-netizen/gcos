# ACCOUNT_CLOSURE_002 — 卖家侧账户关闭前置检查 DB 决策证据

- 任务：`GCOS-FINAL-INTERNAL-GAP-CLOSURE-AND-AUDIT-REMEDIATION-002` / P0-3.2
- 基线 HEAD：`bc1244df1530bd5678760e16444b4780bc5cd2fc`（只读克隆核对，main 冻结）
- 结论：**无需新增 DB 函数或迁移（0067/0068 不写、不执行），无需生产变更。** 卖家侧六类前置检查全部复用现有表与现有 SECURITY DEFINER 函数，在应用事务内以参数化 SQL + FORCE RLS 完成。本文件仅记录决策依据，仓库 DB 状态保持原样。
- 边界：未改冻结文件（`session.guard.ts` / `platform.guard.ts` / `payment-state-machine.ts` 哈希保持）、未改 `account-lifecycle.ts:118-123` 的 `permanentDeleteAllowed=false` 语义、未连生产、未执行迁移、未实施任何不可逆删除/purge。

## 1. 调用链（真实代码路径）

```
POST /api/v1/merchant/account-lifecycle/verify   (SessionGuard → req.auth 服务端解析)
  → MerchantAccountLifecycleController.verify()   account-lifecycle.controller.ts:106
  → AccountLifecycleFacade.verifyClosure()         account-lifecycle.facade.ts:72
  → PostgresAccountLifecycleStore.verifyClosure()  postgres-account-lifecycle.store.ts:434
      → assertMerchantLifecycleRole('MERCHANT_OWNER')  // RBAC gate，先于 DB
      → assertClosurePrerequisites()                   // 本任务扩展点
          → tx(tenantId, userId, fn)                    // BEGIN; set_config(app.tenant_id,$1,true); set_config(app.user_id,$2,true); fn; COMMIT
      → applyTransition(... 'VERIFIED')               // 仅当前置全部通过
```
- `tenantId/userId/role` 全部来自 `req.auth`（服务端会话），非 body/query/header；平台 legal-hold 端点使用独立 `PlatformGuard` + `assertLegalHoldTarget`，不在本次改动内。

## 2. 前置检查项与对应表/函数（均为只读）

| 维度 | 调用方 | 数据源 | 非终态判定（阻止关闭） | 错误码 |
|---|---|---|---|---|
| 买家订单 | buyer | `public.customer_order`（buyer_email=登录邮箱） | status 不在终态集 | `ACCOUNT_CLOSURE_OPEN_ORDERS` |
| 买家争议 | buyer | `public.ops_dispute`（buyer_ref=userId/email） | status 不在终态集 | `ACCOUNT_CLOSURE_OPEN_DISPUTES` |
| 买家退款 | buyer | `gcos_refund_list_by_buyer($1,$2)` DEFINER | status 不在终态集 | `ACCOUNT_CLOSURE_OPEN_REFUNDS` |
| 卖家订单 | seller | `public.customer_order`（tenant_id=$1） | status 不在终态集 | `ACCOUNT_CLOSURE_SELLER_OPEN_ORDERS` |
| 卖家退款 | seller | `gcos_refund_list_by_tenant($1)` DEFINER | status 不在终态集 | `ACCOUNT_CLOSURE_SELLER_OPEN_REFUNDS` |
| 卖家争议 | seller | `public.ops_dispute`（tenant_id=$1） | status 不在终态集 | `ACCOUNT_CLOSURE_SELLER_OPEN_DISPUTES` |
| 卖家履约 | seller | `public.service_order` + `public.order_fulfillment_bridge` | 非 completed/cancelled / 非 fulfilled | `ACCOUNT_CLOSURE_SELLER_OPEN_FULFILLMENT` |
| 卖家结算 | seller | `public.settlement_application` | status 非 rejected/cancelled | `ACCOUNT_CLOSURE_SELLER_OPEN_SETTLEMENTS` |
| 法律保留 | account | `public.account_lifecycle`（tenant_id=$1 AND user_id=$2） | legal_hold=true 或 retention_basis 非空 | `ACCOUNT_CLOSURE_LEGAL_HOLD` |
| scope 不完整 | caller | 无（DB 前） | tenantId/userId 空 | `ACCOUNT_CLOSURE_SCOPE_INVALID` |

## 3. 表结构与迁移来源（只读核对）

- `customer_order`：`tenant_id CHAR(26)`、`buyer_email TEXT`、`status TEXT CHECK(pending_payment/paid/cancelled/payment_failed)` — 0006_orders_delivery.sql:85-124。
- `ops_dispute`：`tenant_id TEXT NULL`、`buyer_ref TEXT`、`status CHECK(OPEN/EVIDENCE_REQUESTED/RESPONDED/UNDER_REVIEW/RESOLVED_BUYER/RESOLVED_MERCHANT/CANCELLED/CLOSED)` — 0032:16-35。
- `refund_request`：`tenant_id CHAR(26)`、`buyer_ref TEXT`、`status CHECK(REQUESTED/UNDER_REVIEW/APPROVED/REJECTED/PROCESSING/SUCCEEDED/FAILED/UNKNOWN/CANCELLED)` — 0025:206-245。
- `service_order`：`tenant_id CHAR(26)`、`state CHECK(NOT_STARTED/IN_PROGRESS/DELIVERED/COMPLETED/BLOCKED/EXCEPTION/CANCELLED)` — 0043:20-35。
- `order_fulfillment_bridge`：`tenant_id CHAR(26)`、`status CHECK(pending/ready/fulfilled)` — 0021:16-35。
- `settlement_application`：`tenant_id CHAR(26)`、`status CHECK(REQUESTED/REJECTED/CANCELLED)` — 0037:43-59。
- `account_lifecycle`：`legal_hold BOOLEAN`、`retention_basis TEXT` — 0032 建表 / 0055 双 GUC RLS。
- 快照证据：P31_D2_POST_UP_PGDUMP.sql 含上述全部对象；ACL_SNAPSHOT_AFTER_0066.txt 核对 `gcos_app` 表 SELECT 与两函数 EXECUTE 授权。

## 4. 角色权限与 RLS

- 运行角色 `gcos_app`：对 `customer_order` / `ops_dispute` / `service_order` / `order_fulfillment_bridge` / `settlement_application` / `account_lifecycle` 均有 SELECT（ACL 快照核对）。
- `gcos_app` 对 `refund_request` **无 SELECT**（设计如此）；退款统一走 `gcos_refund_list_by_buyer` / `gcos_refund_list_by_tenant`，二者为 `SECURITY DEFINER`，内部 `gcos_refund_assert_tenant(p_tenant_id)` 校验 `gcos_tenant_id() = p_tenant_id` → 跨租户调用直接抛错（fail-closed）。
- RLS：`customer_order`/`service_order`/`order_fulfillment_bridge`/`settlement_application` 为 ENABLE+FORCE 且谓词 `tenant_id = gcos_tenant_id()`；`ops_dispute` 经 0056 统一隔离为 FORCE RLS；`account_lifecycle` 经 0055 双 GUC `(tenant_id=gcos_tenant_id() AND user_id=gcos_user_id()) OR platform-scope`。
- 本任务在同事务用 `SET LOCAL app.tenant_id/app.user_id` 绑定会话主体，与 RLS 叠加形成双层隔离；参数 `$1/$2` 绑定，SQL 文本不拼接身份。

## 5. 攻击面与缓解

- 跨租户读取：tenant_id=$1 + FORCE RLS + DEFINER 二次断言 → 缓解。
- 角色越权：`assertMerchantLifecycleRole` 仅放行 MERCHANT_OWNER，先于 DB；STAFF/FINANCE/phantom ADMIN 被拒绝（已有 `account-closure-owner.test.ts`）。
- 伪造身份/状态：`req.auth` 服务端解析，SQL 不信任客户端状态；只读检查不写业务状态。
- 权限缺失：查询抛错 → tx ROLLBACK → verify 失败（fail-closed），不降级为 NOT_SUPPORTED / PASS。
- scope 为空：DB 前拒绝，避免空 GUC 使 RLS 计数归零误放行。
- 不可逆删除：本路径无任何 DELETE/TRUNCATE；`permanentDeleteAllowed=false`。

## 6. 回滚方案

- 代码回滚：还原 `postgres-account-lifecycle.store.ts` 的 `assertClosurePrerequisites` 至本次改动前版本、删除 `account-closure-seller.test.ts`；无 DB schema/grants/数据变更，无需 DB down 迁移。
- 行为回滚不影响既有数据：所有新增检查为只读，未推进状态、未写审计；回滚后仅恢复原买家侧校验范围。

## 7. 建议与仍 OPEN 项

- DEC-06（删除范围/法务保留期）与冲突 C（多租户主租户选择）仍需决策；本任务不实施 purge、不改变主租户边界，仅以 legal_hold/retention_basis 阻止关闭。
- 隔离 PG16 的 HTTP 验证：本次仅做源码级 Fake-Pool 单测；买家侧真实 HTTP 403 `ACCOUNT_CLOSURE_OPEN_ORDERS` 证据见 `ACCOUNT_CLOSURE_PREREQ_HTTP.md`。卖家侧真实 HTTP 证据可在隔离库具备夹具后由后续任务补做（未连生产）。
- 终态集合采用当前 checklist 已知枚举；若未来新增状态枚举，需同步更新终态集（保留 fail-closed 语义：未知状态视为未结、阻止关闭）。

## 8. 验证记录

- 命令：`cd apps/api && npx vitest run src/identity/account-closure-seller.test.ts src/identity/account-closure-owner.test.ts src/identity/account-lifecycle.safety.test.ts src/identity/account-lifecycle.test.ts src/identity/account-lifecycle.facade.test.ts --reporter=dot`
- 结果：5 files / 32 tests passed；0 failed、0 skipped。
- 未运行生产 DB / 迁移 / 备份同步。
