# R1.3.3.3 — PLATFORM_DATABASE_POOL 授权核验

## 1. 上一轮独立审计关注点

`postgres-ops-read.store.ts` 的 `findDispute`/`listDisputes` 使用 `PLATFORM_DATABASE_POOL`
（平台角色 `gcos_platform_app`）执行读取。任务书第四节要求确认：普通商户/买家能否触达、
平台是否需认证+MFA、buyerRef 是否可信、是否存在客户端直接提交 buyerRef 获得平台读取的路径。

## 2. 真实调用链核查（源码实测）

### 2.1 谁使用 PLATFORM_DATABASE_POOL

生产代码中注入该池的模块（均在 `src/` 下，非测试）：
- `media/distribution.worker.ts`（媒体分发 Worker）
- `files/file-scan.worker.ts`（文件扫描 Worker）
- `identity/postgres-identity.repository.ts`（身份仓储）
- `media/media-public-tracking.service.ts`、`media/platform-media.controller.ts`（平台媒体）
- `ops/adapters/postgres-outbox-writer.ts`、`ops/audit-unified.controller.ts`（平台审计）
- `ops/persistence/*`（ops 读仓储，通过注入 client）

### 2.2 dispute 读取的真实路径

- **平台 dispute controller**（`platform-ops.controller.ts`）：
  `@UseGuards(PlatformGuard)` + 类级平台会话（`gcos_platform_session` cookie）+ 方法
  `@RequirePlatform(OPS_PERMISSIONS.DISPUTE_READ)`；读的是 `this.disputes.list()/get()`
  （内存 repo），**不是平台池 SQL**。高风险操作另有 `@RequireHighRiskStepUp`（MFA step-up）。
- **买家 dispute controller**（`buyer-ops.controller.ts`）：
  `BuyerSessionGuard`，`listForBuyer(this.actor(req).id)`，actor 来自 `req.buyer`。
- `PostgresOpsReadStore.findDispute`（平台池）由 `OpsTicketService` 与 `ReportingService`
  通过 `OPS_READ_STORE` 端口调用，其 buyer 分支在 `ctx.buyerRef` 时调用
  `applyBuyerAssertionContext`（签名断言），平台分支用 `applyOpsPlatformReadContext`。

### 2.3 0077 平台分支授权

`gcos_trusted_platform_actor_id()` 与 dispute 平台策略用 `session_user = 'gcos_platform_app'`
判断（R1.3.3.2 已修），平台 GUC 仅作 actor 元数据。PG16 实测：
- `raw_platform_policies = 0`（无裸平台 GUC 授权策略）
- 普通 `gcos_app` 设置 `app.platform_ops_scope=1` + `app.platform_actor_id` 无法读取争议
  （R1.3.3.2 BUY-014 攻击测试，14/14 中已覆盖并修复）。

## 3. 风险结论

| 检查项 | 结论 |
|---|---|
| 普通商户能否触达平台池 dispute 读 | 否（无注入路径 + 0077 session_user 授权）|
| 普通买家能否触达平台池 dispute 读 | 否（buyer 路径走签名 assertion + app pool）|
| 平台是否需认证+MFA | 是（PlatformGuard + RequirePlatform + 高风险 step-up）|
| 平台权限细化到资源 | 是（`@RequirePlatform(DISPUTE_READ)` 等）|
| buyerRef 是否由可信服务端推导 | 是（`req.buyer.buyerRef` / persisted actor.id）|
| 客户端提交 buyerRef 能否获平台读 | 否（需平台会话 + 0077 session_user）|
| 平台池是否需绕过 Buyer Assertion | 否（buyer 分支仍用签名 assertion；平台分支用独立平台授权）|

## 4. 证据

- `evidence/platform_pool_authorization_nestjs.log`（5/5 PASS，真实 TestingModule 装配
  `PostgresOpsReadStore`，验证 buyer 写签名 assertion、平台写平台 GUC、无密钥 fail-closed）
- R1.3.3.2 `buyer_assertion_attack_r1_3_3_2.log`（BUY-014 平台冒充修复，14/14）

**PLATFORM_IDENTITY_GATE = PASS**
