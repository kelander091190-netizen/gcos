# GCOS 本轮业务 E2E 最终报告

执行方式：隔离 API（`node dist/main.js`，`/api/v1`，`SUBSCRIPTION_PERSISTENCE_MODE=postgres`）+
隔离 PG16（`gcos_phase8_e2e_pg16_rt_001`）+ 隔离会话（`app_session` / `platform_session` 注入）。
**全部为隔离虚构数据，不是真实用户、不是真实资金、不是真实 Provider。**

---

## 一、六条核心 E2E 状态（相对本任务要求的真实判定）

| # | 链路 | 本轮状态 | 依据 |
| --- | --- | --- | --- |
| 1 | 买家 Cart→Quote→Checkout→Order→履约 | `NOT_RERUN` | 本轮未重跑；履约仍依赖未执行的 0043 |
| 2 | 订单支付→PaymentIntake→Ledger→结算 | `NOT_RERUN` | 本轮未触碰 `payment-intake`/`financial-ledger` |
| 3 | 退款申请→平台审批→Ledger→权益撤销 | `NOT_RERUN` | 冻结的退款语义未改；Phase 24 的 422 冻结证据仍有效 |
| 4 | 商户入驻/KYB→审核→团队→经营 | `NOT_RERUN` | 未改 identity/merchant 代码 |
| 5 | 平台 Ops：争议/工单/通知/Outbox | `NOT_RERUN`（保留既有结论） | 未改 `ops/*` |
| 6 | **订阅→权益→用量→配额→账单数据** | **PASS（新增，本轮闭合）** | 见下第二节完整记录 |

结论：本轮**新增一条真实闭合链路**（#6），其余五条状态不变，不得据此宣布"六条全通"。

---

## 二、链路 #6 完整记录（请求 / 响应 / 状态变化 / DB 记录）

前置：`GET /merchant/subscription`（未建订阅）→ `404 SUBSCRIPTION_NOT_FOUND`，响应同时下发
`gcos_csrf`（可读）与 `gcos_csrf_h`（sha256 摘要，HttpOnly）。

### 2.1 创建订阅

```http
POST /api/v1/merchant/subscription
Cookie: gcos_session=<...>; gcos_csrf=<...>; gcos_csrf_h=<...>
x-csrf-token: <...>
Origin: http://127.0.0.1:3001
Content-Type: application/json

{"planId":"runtime-probe","planVersion":"v1","features":["storefront","analytics"],
 "entitlements":["export_csv"],"usageLimits":{"api_calls":100},"trialDays":14}
```

```json
201 {"ok":true,"data":{"subscription":{"id":"01M9DW5P4DX4R1TYP3527YTEB1",
 "tenantId":"01M95D425KEF6NVGY8B0XCNY21","state":"TRIALING",
 "effectiveFrom":"2026-12-09T17:03:45.803Z","expiresAt":"2026-12-23T17:03:45.803Z",
 "history":[]},"simulation":{"mode":"INTERNAL_SIMULATION","chargeStatus":"NOT_PRICED","monetaryEffect":"NONE"}},
 "request_id":"1926a771-afe4-42ba-87b4-0c3c94a3fb87"}
```

状态变化：无订阅 → `TRIALING`；写入 1 行订阅 + 1 行 `CREATE` 审计。

### 2.2 权益判定

```text
GET .../entitlement?feature=storefront → 200 {"allowed":true,"code":"ALLOWED","mode":"INTERNAL_SIMULATION"}
GET .../entitlement?feature=sso         → 200 {"allowed":false,"code":"NOT_ENTITLED"}
```

### 2.3 冲突与非法迁移（负向）

```text
POST 重复创建 → 409 SUBSCRIPTION_STATE_CONFLICT "Subscription already exists for this tenant"
POST {"event":"RESUME"} → 409 "Event RESUME is not allowed from TRIALING"
POST {"to":"RESOLVED"}（事故跳级）→ 409 "Transition to RESOLVED is not allowed from ACKNOWLEDGED"
```

### 2.4 状态迁移与审计

```text
POST .../transitions {"event":"ACTIVATE","reason":"RUNTIME_E2E"} → 201 state=ACTIVE
GET  .../events → 200
[{"event":"CREATE","fromState":null,"toState":"TRIALING","reason":"TRIAL_START"},
 {"event":"ACTIVATE","fromState":"TRIALING","toState":"ACTIVE","reason":"RUNTIME_E2E"}]
```

### 2.5 用量与配额

```text
POST /merchant/usage/events {"eventId":"runtime-usage-1","metric":"api_calls","quantity":9,...}
  → 201 {"status":"RECORDED"}
POST 同一 eventId → 201 {"status":"DUPLICATE_IGNORED"}
GET  /merchant/usage/quota?metric=api_calls&from=2026-12-01…&to=2026-12-31…&limit=10
  → 200 {"state":"WARNING","used":9,"limit":10,"threshold":0.8}
GET  /merchant/usage/bill?…&metrics=api_calls
  → 200 {"unitsByMetric":{"api_calls":9},"chargeStatus":"NOT_PRICED","monetaryEffect":"NONE"}
```

### 2.6 数据库直查（`psql`，非应用层自证）

```text
merchant_subscription       01M9DW5P4DX4R1TYP3527YTEB1 | runtime-probe | ACTIVE
merchant_subscription_event CREATE   | (null)   | TRIALING | actor=01M95D425KQXSFRZ1KRF7KNGJ1
merchant_subscription_event ACTIVATE | TRIALING | ACTIVE   | actor=01M95D425KQXSFRZ1KRF7KNGJ1
usage_event                 runtime-usage-1 | api_calls | 9
```

### 2.7 平台事故链路（SLA）

```text
GET  /platform/ops/incidents（未认证）→ 401
POST /platform/ops/incidents {"title":"Runtime probe: reconciliation worker stall","severity":"SEV1"}
  → 201 state=DETECTED, sla.responseDueAt=+15min, sla.resolutionDueAt=+240min, sla.state=WITHIN_TARGET
POST .../transitions {"to":"ACKNOWLEDGED","reason":"PAGER_ACK"} → 201 owner_ref=平台操作者
GET  /platform/ops/incidents → 200 列表含 ACKNOWLEDGED
```

DB：`ops_incident` 1 行 `SEV1 / ACKNOWLEDGED`；`ops_incident_event` 2 行（DETECTED / ACKNOWLEDGED）。

### 2.8 重启后复核

```text
kill PID 83256 → restart (PID 82544) → GET /platform/ops/incidents/{id}
  → 200 state=ACKNOWLEDGED，events 两条完整
GET /merchant/subscription → 200 state=ACTIVE
```

### 2.9 清理

按精确 ID 删除后复核五张表计数全部为 0；API 已停止；未污染其他租户。

---

## 三、仍未闭合的 E2E 说明（不得美化）

- 履约链路（服务交付）仍 `BLOCKED_MIGRATION_0043`：`service_order` 等表不存在。
- 真实退款/支付/结算链路本轮**未重跑**；Phase 24 记录的 `退款 422 冻结证据`、`Buyer 身份 401` 结论继续有效。
- ClamAV 真实扫描仍 `BLOCKED`（无真实扫描服务）。
- 通知投递仍是 `NOOP sink` → 只有 `LOCAL_DELIVERED` 标记，**没有真实邮件/短信**。
- 分析/报表类读取未在本轮重跑。
