# 03 真实 HTTP 授权集成测试

## 测试文件

`apps/api/src/unified/phase38-r1-3-4-http-authorization.integration.test.ts`

该测试不使用 mock repository。它在一个真实 NestJS 应用中装配：

- `MerchantOpsController`、`BuyerOpsController`、`PlatformOpsController`
- `SessionGuard`、`BuyerSessionGuard`、`BuyerCsrfGuard`、`PlatformGuard`
- `MfaEnforcementInterceptor`、`StepUpService`、`MfaPolicyService`
- `TicketService`、`DisputeService`、`NotificationCenterService`
- `PostgresOpsReadStore`、Postgres repositories、`OpsAtomicService`
- `DATABASE_POOL` 与 `PLATFORM_DATABASE_POOL`

真实链路：

```text
HTTP Request
 -> Controller
 -> Guard
 -> RequirePlatform / MFA step-up
 -> Service
 -> Repository
 -> Pool
 -> PostgreSQL 16 RLS
```

## 用例

| 编号 | 场景 | 结果 |
|---|---|---|
| HA-01 | 未登录访问平台治理接口 | 401/403 |
| HA-02 | 商户无平台角色访问平台治理接口 | 401/403 |
| HA-03 | 买家访问平台治理接口 | 401/403 |
| HA-04 | 客户端伪造平台角色字段 | 403 |
| HA-05 | 无 MFA step-up 的高风险操作 | 403 |
| HA-06 | 合法平台管理员读取成功，平台池连接数 > 0 | 200 |
| HA-07 | 商户读取自己的工单，普通池连接数 > 0，平台池连接数 = 0 | 200 |
| HA-08 | 商户读取其他商户工单 | 403/404 |
| HA-09 | 买家读取自己的工单，普通池连接数 > 0，平台池连接数 = 0 | 200 |
| HA-10 | 买家读取其他买家工单 | 403/404 |
| HA-11 | 请求体伪造 `tenantId` / `ownerId` | 400 |
| HA-12 | 普通 `gcos_app` 伪造 GUC 无法绕过 0076/0077/0078 | 0 行 |
| HA-13 | 真实 handler 上存在高风险 step-up metadata | `privilege_elevation` |

## 结果

原始日志：`evidence/02_p1_02_http_authorization_13_cases.log`

```text
Test Files  1 passed (1)
Tests       13 passed (13)
```

13 个用例全部真实执行，无 SKIP。
