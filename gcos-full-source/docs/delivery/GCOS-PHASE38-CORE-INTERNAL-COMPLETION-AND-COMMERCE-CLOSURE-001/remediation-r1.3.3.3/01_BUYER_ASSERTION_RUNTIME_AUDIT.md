# R1.3.3.3 — Buyer Assertion 全调用链运行时审计

## 1. 完整调用图（源码实测）

```
HTTP Controller
  → Guard (BuyerSessionGuard / PlatformGuard / RequirePlatform)
  → Verified Principal (req.buyer.buyerRef / req.platform)
  → OpsActor { scope: BUYER|MERCHANT|PLATFORM, id }
  → ops-context.applyOpsActorContext()
      └─ BUYER → applyBuyerAssertionContext(client, actor.id)
          → buyerAssertionSecretFromEnv()  [fail-closed]
          → issueBuyerAssertion(buyerRef, key)  [HMAC v1, 60s TTL, purpose=ops]
          → set_config(app.buyer_ref / app.user_id / app.buyer_assertion, is_local=true)
  → Repository (PostgresOpsReadStore / PostgresOpsRepositories)
  → PG16 RLS: gcos_trusted_buyer_id() (0077 SECURITY DEFINER) 校验签名
  → Result
```

## 2. 入口逐项核验（任务书第四节 10 项）

| # | 入口 | 可调用者 | 认证 | buyerRef 来源 | 商户可调 | 平台可调 | 连接池 | DB 角色 | Assertion 必需 | RLS 验证 | 绕过路径 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `buyer-ops.controller` dispute 读 | 买家 | BuyerSessionGuard | `req.buyer.buyerRef` | 否 | 否 | 默认 app pool | `gcos_app` | 是 | `gcos_trusted_buyer_id()` | 无 |
| 2 | `buyer-ops.controller` ticket 读 | 买家 | BuyerSessionGuard | `req.buyer.buyerRef` | 否 | 否 | 默认 app pool | `gcos_app` | 是 | 0077 helper | 无 |
| 3 | `PostgresOpsReadStore` buyer 读 | OpsActor(BUYER) | 由上游 guard 保证 | `ctx.buyerRef`=actor.id | 否 | 否 | 注入 client | `gcos_app` | 是 | 0077 helper | 无 |
| 4 | `PostgresOpsRepositories` buyer 读 | OpsActor(BUYER) | 由上游 guard 保证 | `ctx.buyerRef`=actor.id | 否 | 否 | 注入 client | `gcos_app` | 是 | 0077 helper | 无 |

`applyBuyerAssertionContext` 生产调用点全仓仅 4 处（2 处定义/转发、2 处实际设置），
均在 `src/ops/persistence/` 内，均要求 `buyerRef` 匹配 `^guest_[0-9A-HJKMNP-TV-Z]{26}$`
且经服务端签名——**客户端 body/query/header 无法直接进入**。

## 3. 关键结论

1. **buyerRef 来源可信**：均由 `BuyerSessionGuard` 解析的 `req.buyer.buyerRef` 或
   persisted actor.id 提供，非客户端原始字段。
2. **商户/买家不可触达平台池**：平台 dispute 读走内存 repo + `RequirePlatform`，
   平台池路径由 `OpsTicketService`/`ReportingService` 使用，且 0077 平台分支按
   `session_user = gcos_platform_app` 授权（普通 gcos_app 无法冒充）。
3. **Assertion 不可绕过**：`gcos_trusted_buyer_id()` 是唯一身份来源，裸 `app.user_id`/
   `app.buyer_ref` 仅为 transport，无有效签名时返回 NULL → fail closed（PG16 14/14 攻击测试
   证明）。

## 4. 证据

- `evidence/platform_pool_authorization_nestjs.log`（5/5 PASS，真实 NestJS TestingModule）
- `evidence/buyer_assertion_regression_r1_3_3_3.log`（14/14 PASS，真实 PG16）
- `evidence/ops_context_fail_closed.log`（7/7 PASS）

**BUYER_ASSERTION_RUNTIME_AUDIT：PASS**
