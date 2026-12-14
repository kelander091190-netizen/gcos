# 证据索引 — GCOS-COMMERCIAL-READINESS-BLOCKER-CLOSURE-001

所有条目均为本机 2026-12-10 实际执行输出，可重放。命令与输出逐条对应。

## E1 全量测试（权威单次）

```bash
cd apps/api
RUN_DB_TESTS=1 GCOS_RT_INTEGRATION=1 REDIS_HOST=127.0.0.1 REDIS_PORT=16379 \
TEST_DATABASE_URL="postgresql://gcos_test_admin:***@127.0.0.1:55432/gcos_mvp05_s2_test" \
APP_DB_PASSWORD="***" npx vitest run --reporter=json
```

```text
total 1227  pass 1126  fail 0  skip 101
failed suites: []
```

同一命令在 ProviderRegistry DI 修复**前**的结果：`total 1227 pass 1126 fail 4 skip 97`，失败套件仅 `buyer/buyer-checkout.runtime.integration.test.ts`，报错 `TypeError: Cannot read properties of undefined (reading 'providerId')`。

## E2 静态门禁

```text
pnpm run typecheck   → apps/api Done, apps/worker Done
pnpm run lint        → apps/api Done, apps/worker Done
npx nest build       → BUILD_EXIT=0
```

## E3 Buyer RT 依赖逐层剥离（真实演进记录）

第 1 层：DI 元数据缺失（已修，见 §1 #1）

```text
× 4  →  TypeError: Cannot read properties of undefined (reading 'providerId')
```

第 2 层：默认基线库缺 0016

```text
× 4  →  relation "buyer_session" does not exist
         ❯ seed src/buyer/buyer-checkout.runtime.integration.test.ts:181
```

第 3 层：克隆库 `gcos_buyer_rt_006`（s2_test + 0016）→ 缺 0019/0020

```text
× 4  →  relation "checkout_attempt" does not exist
         TypeError: Cannot read properties of undefined (reading 'get')
```

第 4 层：再应用 0019 + 0020 → 表齐，进入业务执行

```text
× 4  →  expected 500 to be 200 / 409
         TypeError: Cannot read properties of undefined (reading 'get')   ← 被 AllExceptionsFilter 吞栈
```

已排除的构造依赖（均为显式 `@Inject`，非缺陷）：

```text
BuyerCheckoutService(@Inject(DATABASE_POOL) pool, anchors)
GuestOrderTrustAnchorService(@Inject(DATABASE_POOL) pool)
```

澄清：`public.buyer_order` **表在任何迁移里都不存在**。相关对象是
`0029 → FUNCTION gcos_buyer_order_list`、`0043 → FUNCTION gcos_buyer_order_resolve_internal`。
订单实体实际落在 `customer_order`（36 表基线中已有）。

## E4 验证库结构偏窄（本轮关键发现）

```text
gcos_mvp05_s2_test          public tables = 36
gcos_mvp05_rt_down_test     public tables = 53
全量迁移预期                 ≈ 126
```

缺失核对（两库均为 0 行）：

```text
buyer_session, refund_request, merchant_permission_audit, ops_idempotency_request, checkout_attempt
```

s2_test 实际表清单（36）：

```text
order_item, delivery_entitlement, website_publish, cart, public_website_index,
approved_currency, fee_policy_global, fee_policy_region, tenant, app_session,
platform_audit_log, gcos_migration_applied, gcos_migration_sha_registry,
order_access, gcos_migration_attempt, public_store_index, file_object,
merchant_profile, scan_result, customer_order, cart_item, quote_order_binding,
website_page, store, website_theme, website_version, website_release, quote,
fee_line, quote_access, app_user, product, website, membership, platform_role,
platform_session
```

## E5 外部依赖不可获得

```text
$ docker pull minio/minio:latest
Error response from daemon: pull access denied for minio/minio,
repository does not exist or may require 'docker login'

$ docker images
redis:7-alpine
postgres:16.6
```

## E6 真实进程权限边界矩阵

启动方式（克隆库验证后已 drop）：

```bash
GCOS_DB_PROFILE=development POSTGRES_HOST=127.0.0.1 POSTGRES_PORT=55432 \
POSTGRES_DB=gcos_local_dev_001 APP_DB_USER=gcos_app MOCK_PAYMENT_ENABLED=true \
RATE_LIMIT_KEY_SECRET=<64 hex> node dist/main.js
```

```text
GET  /api/v1/health/live              200
GET  /api/v1/orders                   401  AUTH_UNAUTHENTICATED
GET  /api/v1/platform/ledger          401  AUTH_UNAUTHENTICATED
GET  /api/v1/buyer/session            401  AUTH_UNAUTHENTICATED
GET  /api/v1/files                    401  AUTH_UNAUTHENTICATED
POST /api/v1/buyer/checkout           401  AUTH_UNAUTHENTICATED
POST /api/v1/files/upload-intent      401  AUTH_UNAUTHENTICATED
GET  /api/v1/platform/orders/X/detail 401  AUTH_UNAUTHENTICATED
```

401 响应体（无信息泄漏、带 request_id、retryable 明确）：

```json
{"error":{"code":"AUTH_UNAUTHENTICATED","message":"Authentication required","request_id":"…","retryable":false}}
```

## E7 fail-closed 配置控制（缺配置即拒绝启动）

```text
Error: RATE_LIMIT_KEY_SECRET_REQUIRED
DatabaseConfigError: GCOS_DB_PROFILE must explicitly select a database profile.
DatabaseConfigError: ISOLATED_TEST_PROFILE_NOT_SUPPORTED_BY_RUNTIME_POOL
DatabaseConfigError: APP_DB_USER must be explicitly set for the selected database profile.
DatabaseConfigError: POSTGRES_HOST must be explicitly set for the selected database profile.
DatabaseConfigError: The selected database name is forbidden for this profile.
```

## E8 Cart compareAndSave 回归（任务书点名项）

源码 `apps/api/src/cart/cart.postgres.ts:333-360`：

```text
SELECT id, version FROM public.cart
 WHERE id=$1 AND tenant_id=$2 AND version=$3 FOR UPDATE          -- $3 = expected
UPDATE public.cart SET status=$3, version=$4, updated_at=now()
 WHERE id=$1 AND tenant_id=$2 AND version=$5                     -- $5 = expected, $4 = next
 参数绑定 5 个：cart.id, tenantId, status, next, expected
```

测试覆盖：

```text
cart.postgres.test.ts:262  compareAndSave locks by expectedVersion and updates to the next version
cart.postgres.test.ts:289  compareAndSave returns null on zero-row CAS conflict and never overwrites
cart.postgres.integration.test.ts:211-212  真实库双并发 compareAndSave
```

结果：cart 53 PASS / 0 FAIL / 2 DESIGN_NA。

## E9 关键表与实现的归属核对

| 表/实现 | 归属 | 库中是否存在 |
| --- | --- | --- |
| `buyer_order` | 0043 | 否 |
| `service_profile` / `service_order` / `merchant_entity_binding` | 0043 | 否 |
| `refund_request` 等 6 表 | 0025 | 否（实现 `postgres-refund.repository.ts` 存在） |
| `merchant_permission_audit` | 0037 | 否 |
| `buyer_session` / `buyer_claim_rate` / `buyer_audit_log` | 0016 | 否 |
| `merchant_subscription` / `usage_event` / `ops_incident` | 0044 | 否 |
| `delivery_entitlement` / `order_access` | 早期迁移 | 是（36 表基线内含） |
| `membership` / `product` / `store` / `cart` / `quote` | 早期迁移 | 是 |

## E10 买家侧交付现状（C 组）

```text
GET /buyer/orders/:orderNo/fulfillment      buyer-fulfillment.controller.ts:16（B-03，租户 RLS，只读 delivery_entitlement）
返回字段含 fileId；无一次性下载凭据签发接口
```
