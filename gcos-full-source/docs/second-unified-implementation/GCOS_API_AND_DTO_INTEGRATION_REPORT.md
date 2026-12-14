# GCOS 本轮 API 与 DTO 集成报告

范围：`apps/api/src/unified/`（订阅 / 用量 / 事故与 SLA）
运行时：隔离 API（`node dist/main.js`，库 `gcos_phase8_e2e_pg16_rt_001`，`SUBSCRIPTION_PERSISTENCE_MODE=postgres`）

---

## 一、接口清单（13 条，全部有 Guard）

| # | Method | Path | Guard / 权限 | DTO | 成功码 |
| --- | --- | --- | --- | --- | --- |
| 1 | GET | `/merchant/subscription` | Session + MerchantRole(`READ`) + 下发 CSRF | — | 200 |
| 2 | POST | `/merchant/subscription` | Session + `SETTINGS_MANAGE` + OwnerOnly + Csrf | `CreateTrialSubscriptionDto` | 201 |
| 3 | POST | `/merchant/subscription/transitions` | 同上 | `SubscriptionTransitionDto` | 201 |
| 4 | GET | `/merchant/subscription/entitlement` | Session + `READ` | `EntitlementQueryDto` | 200 |
| 5 | POST | `/merchant/subscription/plan-preview` | Session + `READ` + Csrf | `PlanPreviewDto` | 201 |
| 6 | GET | `/merchant/subscription/events` | Session + `READ` | — | 200 |
| 7 | POST | `/merchant/usage/events` | Session + `CREATE` + Csrf | `RecordUsageDto` | 201 |
| 8 | GET | `/merchant/usage/quota` | Session + `READ` + 下发 CSRF | `UsageRangeQueryDto` | 200 |
| 9 | GET | `/merchant/usage/bill` | Session + `READ` | `UsageBillQueryDto` | 200 |
| 10 | GET | `/platform/ops/incidents` | PlatformGuard + `platform:audit:read` | — | 200 |
| 11 | GET | `/platform/ops/incidents/:id` | 同上 | — | 200 |
| 12 | POST | `/platform/ops/incidents` | 同上 + OWNER/ADMIN 角色门禁 | `CreateIncidentDto` | 201 |
| 13 | POST | `/platform/ops/incidents/:id/transitions` | 同上 + OWNER/ADMIN 角色门禁 | `TransitionIncidentDto` | 201 |

> 注解造成的 201：Nest 对 `@Post` 默认返回 201。前端 `subscription-api.ts` 只判断 `res.ok`，不依赖具体 2xx 码。

---

## 二、DTO 与校验（全局 `ValidationPipe{whitelist, transform, forbidNonWhitelisted}`）

`CreateTrialSubscriptionDto`

```text
planId        string, /^[a-z0-9][a-z0-9_.-]{1,63}$/
planVersion   string, /^v[0-9]+(\.[0-9]+){0,3}$/
features      string[]  ≤50 项，每项 ≤64
entitlements  string[]  ≤50 项，每项 ≤64
usageLimits   object（值须为非负整数，服务层二次校验）
allowPause / allowDowngrade  boolean 可选（默认 true / false）
trialDays     int 1..30
reason        string ≤200 可选
```

`SubscriptionTransitionDto`：`event ∈ {ACTIVATE,PAUSE,RESUME,CANCEL,EXPIRE}`；`reason` ≤200 可选。
`EntitlementQueryDto`：`feature` 1..64；`at` ISO8601 可选（默认服务端 now）。
`PlanPreviewDto`：`targetPlanId/targetVersion/features/entitlements/direction ∈ {UPGRADE,DOWNGRADE}`。
`RecordUsageDto`：`eventId` 1..120；`metric` `/^[a-z0-9_.:-]{1,64}$/`；`quantity` 1..1_000_000；`occurredAt` ISO8601。
`UsageRangeQueryDto`：`metric/from/to` 必填，`limit` 数字串（缺失或非整数 → `USAGE_INVALID` 422）。
`CreateIncidentDto`：`title` 2..160 非空白；`severity ∈ SEV1..SEV4`；`detectedAt` 可选。
`TransitionIncidentDto`：`to` 七态枚举；`reason` 2..200 非空白。

**未知字段一律 400**（`forbidNonWhitelisted`），因此客户端不能夹带 `tenantId`/`actorId` 等越权字段。

---

## 三、错误码与语义

| 码 | HTTP | 触发 |
| --- | --- | --- |
| `SUBSCRIPTION_NOT_FOUND` | 404 | 租户无订阅（不合成默认订阅） |
| `SUBSCRIPTION_STATE_CONFLICT` | 409 | 已存在订阅 / 非法迁移 / 落后状态的并发写 |
| `SUBSCRIPTION_INVALID` | 422 | usageLimits 非法等 |
| `USAGE_INVALID` | 422 | 事件参数非法、`from >= to`、缺 `limit` |
| `INCIDENT_NOT_FOUND` | 404 | 事故不存在 |
| `INCIDENT_STATE_CONFLICT` | 409 | 跳级迁移 / 终态再迁移 / 并发写落后 |
| `INCIDENT_FORBIDDEN` | 403 | 非 PLATFORM_OWNER / PLATFORM_ADMIN 的写操作 |
| `TENANT_ACCESS_DENIED` | 403 | 数据库租户上下文非法（`DB_TENANT_CONTEXT_INVALID` 兜底） |

全部为 `apps/api/src/common/api-error.ts` 的**加法扩展**，未修改 `@gcos/shared` 的冻结 `ErrorCode` 词汇。

---

## 四、运行态验证记录（真实 HTTP）

```text
GET  /api/v1/merchant/subscription                    (无 Cookie)            401 AUTH_UNAUTHENTICATED
GET  /api/v1/platform/ops/incidents                   (无 Cookie)            401
GET  /api/v1/merchant/nonexistent                      (对照)                 404
GET  /api/v1/merchant/subscription                     (会话, 未建订阅)        404 SUBSCRIPTION_NOT_FOUND
POST /api/v1/merchant/subscription                     (会话+CSRF)            201 TRIALING
GET  /api/v1/merchant/subscription                                           200 TRIALING
GET  /api/v1/merchant/subscription/entitlement?feature=storefront            200 ALLOWED
GET  /api/v1/merchant/subscription/entitlement?feature=sso                   200 NOT_ENTITLED
POST /api/v1/merchant/subscription (重复)                                     409
POST /api/v1/merchant/subscription/transitions {"event":"RESUME"}             409
POST /api/v1/merchant/subscription/transitions {"event":"ACTIVATE"}           201 ACTIVE
GET  /api/v1/merchant/subscription/events                                     200 [CREATE, ACTIVATE]
POST /api/v1/merchant/usage/events                                            201 RECORDED
POST /api/v1/merchant/usage/events (同 eventId)                                201 DUPLICATE_IGNORED
GET  /api/v1/merchant/usage/quota?...&limit=10                                200 WARNING used=9
GET  /api/v1/merchant/usage/bill                                              200 NOT_PRICED / NONE
GET  /api/v1/platform/ops/incidents                                           200 []
POST /api/v1/platform/ops/incidents (SEV1)                                    201 DETECTED + SLA
POST /api/v1/platform/ops/incidents/:id/transitions ACKNOWLEDGED               201 ACKNOWLEDGED
POST /api/v1/platform/ops/incidents/:id/transitions RESOLVED (跳级)           409
GET  /api/v1/platform/ops/incidents/:id                                       200（重启后仍 ACKNOWLEDGED）
```

CSRF 复现要点：`CsrfGuard` 要求 `Origin` 或 `Referer` **存在且同源**，缺失即 fail-closed（403）。
因此本报告的所有 POST 均带 `Origin: http://127.0.0.1:3001`；这不是放宽安全策略，而是浏览器自动会发的头。

---

## 五、未实现（明确）

- 无平台侧"代商户变更订阅"路由（缺经批准的权限字符串；`platform:billing:*` 不在现有角色权限集内）。
- 无套餐目录/版本管理 API（`Plan` 仅作为快照写在订阅行）。
- 权益判定未接入其他业务网关（其他路由不按 entitlement 拦截）。
- 无计价/账单实体/扣款/发票 API。
- 无配额通知投递（outbox 仍是 NOOP sink）。
