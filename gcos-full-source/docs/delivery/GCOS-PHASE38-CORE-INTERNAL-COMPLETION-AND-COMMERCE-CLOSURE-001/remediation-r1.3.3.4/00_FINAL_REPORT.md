# 00 最终报告 — R1.3.3.4

TASK_ID：`GCOS-PHASE38-R1.3.3.4-PLATFORM-POOL-ISOLATION-AND-WORKER-LEAST-PRIVILEGE-CLOSURE-001`

## 1. 本轮实际修改了哪些源码

- `apps/api/src/ops/persistence/ops-context.ts`
  - 新增 `applyOpsTenantReadContext()`，为普通商户读取生成签名 Tenant Assertion。
- `apps/api/src/ops/persistence/postgres-ops-read.store.ts`
  - 由单平台池改为双池；普通商户/买家读取走 `DATABASE_POOL`，平台治理读取走 `PLATFORM_DATABASE_POOL`。
  - `poolFor()`、`ctxFromFilter()`、`withReadCtx()` 统一池选择与身份上下文。
- `apps/api/src/ops/persistence/ops-context-fail-closed.test.ts`
  - FC-07 改为有效 buyerRef + 非 hex secret，真正进入密钥错误分支。
- `apps/api/src/ops/persistence/postgres-ops-read.store.test.ts`
  - 适配双池构造并断言池选择。
- `apps/api/src/ops/persistence/platform-pool-authorization.test.ts`
  - 以 NestJS TestingModule 验证平台/商户/买家池选择。
- `apps/api/src/unified/phase38-r1-3-4-http-authorization.integration.test.ts`
  - 新增真实 HTTP Controller → Guard → Service → Repository → Pool → RLS 全链路测试。
- `apps/api/src/unified/phase38-r1-3-4-worker-least-privilege.integration.test.ts`
  - 新增 Worker 真实 NestJS 装配与 PG16 权限测试。
- `infrastructure/db/0078_phase38_r1_3_4_ops_ticket_trusted_rls.sql` / `.down.sql`
  - 新增 ops ticket/notification 三表 RLS trusted policy。
- 既有测试夹具修正：
  - `phase38-r1-3-media-worker-e2e.integration.test.ts`
  - `phase38-r1-3-1-media-nestjs-module.integration.test.ts`
  - `phase38-r1-3-1-merchant-quota.integration.test.ts`
  - `phase38-r1-3-3-global-rls-attack.integration.test.ts`

## 2. 保留的原有安全能力

Tenant Assertion HMAC、Buyer Assertion HMAC、TTL、tenant/user 绑定、buyer 身份绑定、membership 校验、全局 RLS、`gcos_app` 无 BYPASSRLS、旧 setter 拒绝、平台身份验证、配额预留/确认/释放、媒体发布计量、文件处理配额、订单/支付/退款/争议/财务隔离均保留，并通过最终全仓测试。

## 3. 平台连接池是否真正隔离

是。普通商户/买家读取现在走 `DATABASE_POOL`，平台治理读取才走 `PLATFORM_DATABASE_POOL`。真实 HTTP 测试中 HA-06 证明平台池被使用，HA-07/HA-09 证明普通池被使用且平台池连接数为 0。

## 4. 普通商户能否访问平台级数据

不能。商户读取被 tenant assertion、membership、0078 RLS 与 Guard 限制；跨租户和平台伪造攻击均被拒绝。

## 5. 买家能否访问其他买家数据

不能。Buyer Assertion 与 0077/0078 RLS 限制 buyerRef；HA-10 与全局 RLS 攻击测试均拒绝。

## 6. 每个 Worker 实际使用什么身份和数据库角色

详见 `04_WORKER_IDENTITY_MATRIX.md`。摘要：Media/FileScan/Outbox/SLA 等平台任务使用 `gcos_platform_app`；QuotaExpiryWorker 与商户侧配额路径使用 `gcos_app` 加可信上下文；Payment/Ledger Recovery 使用服务端任务记录身份；独立 BullMQ GcosWorker 使用服务端配置，不接受客户端身份。

## 7. Worker 是否通过真实 NestJS + PG16 验证

是（NestJS 注册的 Worker）：WP-01 验证容器装配，Quota/Media 已有真实 NestJS + PG16 功能回归。独立 BullMQ 进程不是 NestJS provider，已如实区分；外部 Redis/ClamAV/MinIO 不作为内部 PASS。

## 8. 17 个 Gate 状态

| Gate | 状态 |
|---|---|
| PLATFORM_POOL_ISOLATION | PASS |
| MERCHANT_IDENTITY_BOUNDARY | PASS |
| BUYER_IDENTITY_BOUNDARY | PASS |
| PLATFORM_IDENTITY_BOUNDARY | PASS |
| HTTP_AUTHORIZATION | PASS |
| WORKER_IDENTITY | PASS |
| WORKER_LEAST_PRIVILEGE | PASS |
| WORKER_CROSS_TENANT_SECURITY | PASS |
| GLOBAL_RLS | PASS |
| BUYER_ASSERTION_FAIL_CLOSED | PASS |
| FC07_TEST_VALIDITY | PASS |
| COMMERCE_REGRESSION | PASS |
| ENGINEERING_REGRESSION | PASS_WITH_GAPS |
| EVIDENCE_INTEGRITY | PASS_WITH_GAPS（最终备份 Verify 完成后更新） |
| INTERNAL_SECURITY | PASS |
| PRODUCTION_READINESS | NOT_READY |
| DEPLOYMENT_READINESS | NOT_READY |

## 9. 有多少 PASS、FAIL、SKIP

最终全仓测试：2846 PASS、0 FAIL、273 SKIP。SKIP 不计入 PASS。

## 10. 是否存在未完成的内部功能

无新增内部功能缺口。Web 独立构建受本地 safe-delete guard 阻断，属环境阻塞，不伪装为代码通过。

## 11. 哪些问题属于外部阻塞

真实 ClamAV、MinIO/S3、Redis/BullMQ 长驻运行、真实支付/KYC/身份 Provider、生产迁移与生产密钥配置。

## 12. 哪些问题需要用户授权

生产数据库迁移、生产密钥配置、真实 Provider 接入、部署与发布。

## 13. Git 是否推送成功

见 `15_GIT_DELIVERY.md` 与最终回复。

## 14. 原始日志是否全部进入 Git

见 `15_GIT_DELIVERY.md`；所有 `.log` 需显式 `git add -f`。

## 15. main 是否保持不变

见 `15_GIT_DELIVERY.md`；推送后核对远端 main 仍为 `aeeb3afde795c2aa420bf9b8df99c031f2bffa6c`。

PRODUCTION_READINESS = NOT_READY
