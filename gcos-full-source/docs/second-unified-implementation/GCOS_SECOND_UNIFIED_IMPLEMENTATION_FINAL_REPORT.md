# GCOS 第二次集中剩余工作统一实施 — 最终报告

TASK ID：`GCOS-SECOND-UNIFIED-REMAINING-IMPLEMENTATION-001`
执行模式：`AUTONOMOUS_CONTINUOUS_EXECUTION`
基线：`docs/unified-implementation/taskbook-gap-analysis/GCOS_ORIGINAL_TASKBOOK_COMPLETION_MATRIX.csv`（237 项）
本轮日期：2026-12-10（GMT+8）
唯一源码基线：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`

---

## 一、判定块

```text
IMPLEMENTATION_COMPLETE:            NO
AUTHORIZED_SCOPE_COMPLETE:          NO
COMMERCIAL_RELEASE_READY:           NO
COMMERCIAL_RELEASE:                 NOT_READY

NEW_VERIFIED_COMPLETE_COUNT:        7
NEW_IMPLEMENTED_NOT_VERIFIED_COUNT: 13
TRACEABILITY_ROWS:                  237
ENGINEERING_GATE:                   PASS
RUNTIME_INTEGRATION:               PASS_ISOLATED_FICTIONAL
PERSISTENCE_READINESS:              PARTIAL
FRONTEND_WIRING:                    PARTIAL
W3_D2_BROWSER_MATRIX:               NOT_RUN
```

这三项完成度必须分开读：

- `IMPLEMENTATION_COMPLETE = NO`：237 项中仍有 110 项 `PARTIALLY_IMPLEMENTED`、2 项 `NOT_IMPLEMENTED`、28 项 `BLOCKED_*`、13 项 `UNVERIFIED`。
- `AUTHORIZED_SCOPE_COMPLETE = NO`：本轮只完成了三个领域切片（订阅 / 用量 / 事故与 SLA）的端到端闭合，A–J 中 B、C、D、F、H、I 未在本轮取得新的运行态证据。
- `COMMERCIAL_RELEASE_READY = NO`：真实资金、真实 Provider、真实身份资料、生产邮件/短信、生产 MFA enforce、Migration 0043、Corridor/Provider 合同、KYC/KYB、法律税务与真实对账均未闭合。

---

## 二、本轮实际交付（可核验）

### 2.1 新增持久化结构：Migration 0044

文件：

- `infrastructure/db/0044_subscription_usage_and_incident.sql`
  SHA-256 `a4424bc005335b14f471cdf8d8d03b359311ce320d016d7841f06188e8b97a24`
- `infrastructure/db/0044_subscription_usage_and_incident.down.sql`

新增 5 张表：`merchant_subscription`、`merchant_subscription_event`、`usage_event`、`ops_incident`、`ops_incident_event`。
租户表 `ENABLE + FORCE ROW LEVEL SECURITY`，策略谓词与 0043 一致
（`tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::CHARACTER(26)`）。
`gcos_app` 仅获 `SELECT/INSERT`（订阅主表额外 `UPDATE`），事件表与用量表**无 UPDATE/DELETE 授权**（只追加）。

执行证据（隔离 PG16 `gcos-mvp05-s2-pg16-test` / 库 `gcos_phase8_e2e_pg16_rt_001`）：

- `psql -v ON_ERROR_STOP=1 -f 0044_up.sql` → `COMMIT`，无错误。
- 结构核验：`relrowsecurity=t / relforcerowsecurity=t` 于 3 张租户表；`gcos_app` 共 12 条表级授权，无 UPDATE/DELETE 越权。
- 当前该库 `public` 表数量：**114**（本轮精确新增 5 张）。

**治理披露（必须保留）**：0044 **未登记** 到 V2 迁移账本
（`gcos_migration_registry_v2` 仅覆盖 0001–0026，0027 及以后一直不在账本内）。
本轮按 0027–0038 的既成做法直接对隔离库执行，**没有伪造账本行**。这是治理缺口，不是"已完成"。

### 2.2 领域文件从"无引用"变为真实接线

上一轮独立审计结论是：`apps/api/src/unified/*.ts` 10 个领域模块**零业务引用**、无 Controller/Repository/PG。
本轮改变如下（可 grep 复核）：

| 领域文件 | 本轮新增引用链 |
| --- | --- |
| `subscription.ts` | `subscription.service.ts` → `subscription.controller.ts` / `postgres-unified.repository.ts` |
| `usage-metering.ts` | `usage.service.ts` → `usage.controller.ts` / `PostgresUsageRepository` |
| `incident.ts` | `incident.service.ts` → `incident.controller.ts` / `PostgresIncidentRepository` |
| `sla.ts` | `incident.service.ts`（SLA 由持久化事件日志派生） |

`unified.module.ts` 已注册进 `apps/api/src/app.module.ts`（`UnifiedModule`）。

### 2.3 新增 10 条真实业务路由（全部有 Guard）

商户侧（`SessionGuard` + `MerchantRoleGuard` + `CsrfGuard`）：

```text
GET  /api/v1/merchant/subscription
POST /api/v1/merchant/subscription
POST /api/v1/merchant/subscription/transitions
GET  /api/v1/merchant/subscription/entitlement
POST /api/v1/merchant/subscription/plan-preview
GET  /api/v1/merchant/subscription/events
POST /api/v1/merchant/usage/events
GET  /api/v1/merchant/usage/quota
GET  /api/v1/merchant/usage/bill
```

平台侧（未修改的冻结 `PlatformGuard` + `@RequirePlatform('platform:audit:read')`）：

```text
GET  /api/v1/platform/ops/incidents
GET  /api/v1/platform/ops/incidents/:id
POST /api/v1/platform/ops/incidents
POST /api/v1/platform/ops/incidents/:id/transitions
```

共 13 条（商户 9 + 平台 4），全部在运行时路由表中被 `RouterExplorer` 实际映射（见 `GCOS_FINAL_EVIDENCE_INDEX.md`）。

### 2.4 前端真实接线（2 个新页面）

- `apps/web/src/app/dashboard/settings/subscription/page.tsx`（商户"订阅与用量"）
- `apps/web/src/app/platform/incidents/page.tsx`（平台"事故与 SLA"）

配套：`apps/web/src/lib/subscription-api.ts`、`platform-api.ts` 新增 `incidents/incident/createIncident/transitionIncident`；
`merchant-shell.tsx`、`platform-shell.tsx` 增加导航入口。两页均调用真实 API，不做前端假数据。

### 2.5 缺陷修复（本轮由测试发现，非人为构造）

`apps/api/src/unified/sla.ts` 原实现：

```ts
const respondedAt = acknowledged ? Date.parse(acknowledged.at) : Number.POSITIVE_INFINITY;
...
: respondedAt > responseDue || current > responseDue ? 'RESPONSE_BREACHED' : 'WITHIN_TARGET'
```

后果：**任何尚未确认的事故在发现瞬间即被判为"响应超时"**，SLA 报表会被系统性污染。
本轮改为：未确认时以时钟是否越过响应门槛判定；已确认时以确认时刻判定；
并且"已关闭"不再掩盖历史违约（`RESOLUTION_BREACHED` 优先于 `CLOSED`）。

---

## 三、工程门禁（真实执行结果）

| 门禁 | 命令 | 结果 |
| --- | --- | --- |
| API 全量单测 | `apps/api: npx vitest run` | **140 files passed / 15 skipped；1044 passed / 179 skipped / 0 failed**（86s） |
| Web 全量单测 | `apps/web: npx vitest run` | **47 files passed / 269 passed / 0 failed** |
| 新增 unified 测试 | `npx vitest run src/unified/` | **35 passed**（离线） |
| PG16 集成 | `UNIFIED_PG_RUNTIME=1 ... vitest run src/unified/unified-postgres.integration.test.ts` | **8 passed** |
| API typecheck | `tsc -p apps/api/tsconfig.json --noEmit` | PASS |
| Web typecheck | `tsc --noEmit -p apps/web/tsconfig.json` | PASS |
| API lint | `pnpm --filter @gcos/api lint` | PASS（exit 0，无告警输出） |
| Prettier | `prettier --check`（本轮新增/改动文件） | PASS |
| API build | `apps/api: npx nest build` | PASS（`dist/app.module.js` 含 `UnifiedModule`） |
| Web build | `NEXT_DIST_DIR=.next_verify npx next build` | **PASS**（两页均出现在产物中）；默认 `.next` 构建被环境 safe-delete 批量删除门禁阻断，属环境限制，详见门禁说明 |

本轮测试增量：**+43 项**（20 项订阅/用量/事故离线 + 15 项既有领域 + 8 项 PG16）。
相对 Phase 24 基线（API 1009 passed / Web 269），API 侧 +35 项通过、+8 项跳过（PG16 默认门控关闭）。

---

## 四、运行态 E2E（真实 HTTP，非 Mock 说明）

API 以 `SUBSCRIPTION_PERSISTENCE_MODE=postgres` 启动（端口 3001，前缀 `/api/v1`），
直接连隔离 PG16；会话通过隔离库 `app_session` / `platform_session` 注入（隔离虚构身份，非真实用户）。

商户链路（`/merchant/subscription`、`/merchant/usage`）：

```text
GET    未建订阅           404 SUBSCRIPTION_NOT_FOUND（同时下发 CSRF 双提交 Cookie）
POST   创建试用           201 TRIALING，effectiveFrom/expiresAt 由服务端计算
GET    当前订阅           200 TRIALING
GET    entitlement=storefront  200 ALLOWED（mode=INTERNAL_SIMULATION）
GET    entitlement=sso    200 NOT_ENTITLED
POST   重复创建           409 SUBSCRIPTION_STATE_CONFLICT
POST   RESUME（非法）     409 "Event RESUME is not allowed from TRIALING"
POST   ACTIVATE           201/200 → ACTIVE，history 追加 TRIALING→ACTIVE
GET    events             200 [CREATE, ACTIVATE]（只追加）
POST   usage record       201 RECORDED
POST   usage 重放同 eventId 201 DUPLICATE_IGNORED
GET    quota(limit=10)    200 WARNING used=9 threshold=0.8
GET    bill               200 chargeStatus=NOT_PRICED monetaryEffect=NONE
```

平台链路（`/platform/ops/incidents`）：

```text
GET    未认证              401
GET    认证后列表          200 []
POST   创建 SEV1          201 DETECTED，sla=WITHIN_TARGET，responseDue=+15min，resolutionDue=+240min
POST   ACKNOWLEDGED       200，owner_ref=平台操作者
POST   RESOLVED（跳级）    409 INCIDENT_STATE_CONFLICT
GET    列表               200 状态为 ACKNOWLEDGED
```

数据库核对（`psql` 直查）：`merchant_subscription` 1 行 state=ACTIVE；`merchant_subscription_event` 2 行（CREATE/ACTIVATE）；
`usage_event` 1 行 quantity=9；`ops_incident` 1 行 ACKNOWLEDGED + `ops_incident_event` 2 行。

**重启验证**：杀掉 API 进程（PID 83256）后以同一配置重启（PID 82544），
`GET /platform/ops/incidents/:id` 返回 `ACKNOWLEDGED` 且事件历史完整；
`GET /merchant/subscription` 返回 `ACTIVE`。→ `RESTART_PERSISTENCE_PASS`（新切片）。

清理：运行态夹具（订阅/事件/用量/事故/两类会话）按精确 ID 删除，
复核 `merchant_subscription=0 / merchant_subscription_event=0 / usage_event=0 / ops_incident=0 / ops_incident_event=0`。
API 进程已停止，隔离库回到执行前业务状态（保留 0044 结构，未回滚——回滚需单独授权）。

---

## 五、安全与边界

未修改、且哈希复核一致：

```text
apps/api/src/auth/session.guard.ts                    ae4ce7cd…7034d7de  MATCH
apps/api/src/platform/platform.guard.ts               1f2cf6c2…bcaa2b81  MATCH
packages/contracts/src/payment-state-machine.ts       b2eb4b06…b09b5d9   MATCH
infrastructure/db/0043_phase20_...sql                 fec919d2…99f61fac  MATCH（仍未执行）
```

未执行：Migration 0028/0042/0043 的 Up/Down、生产 DB、真实 Provider/资金/身份/邮件/短信、生产 MFA enforce、在线 Repository cutover。
未关闭：任何 RLS、任何安全要求。

新增错误码均为 API 侧加法（`apps/api/src/common/api-error.ts`），未改 `@gcos/shared` / `@gcos/contracts` 冻结词汇。

---

## 六、本轮未完成（如实）

1. **W3 D2 浏览器矩阵未运行**：本轮未启动浏览器会话，未产出 4 模板 × 3 断点截图。该项状态 `NOT_RUN`，不得视为通过。
2. **五大前端完整交互未逐项复验**：仅对新增两页做了类型检查、构建产物与 API 真实调用验证；其余 75 页未在本轮重跑浏览器验收。
3. **171（现 179）项 Skip 未恢复**：本轮确认 Skip 主因是环境门控变量（`RUN_DB_TESTS`/`RUN_S3_TESTS`/`RUN_SCAN_TESTS`/`GCOS_MFA_RUNTIME`/`GCOS_RT_INTEGRATION`），但尚未逐项开闸复跑。
4. **A–J 中 B/C/D/F/H/I 无新增运行态证据**：订单支付退款数字交付、文件安全真实扫描、准入与团队、财务治理、W3 单引擎、通知/账号隐私均沿用既有结论。
5. **0044 未登记 V2 账本**、**0043 未执行**（身份绑定链路仍缺表）。
6. **默认持久化模式仍为 memory**：新切片仅在显式 `SUBSCRIPTION_PERSISTENCE_MODE=postgres` 下走 PG；未做在线 cutover。
7. **真实计费未实现**：订阅与用量全部 `INTERNAL_SIMULATION` / `NOT_PRICED` / `monetaryEffect=NONE`。

---

## 七、结论

本轮把"订阅 / 用量 / 事故与 SLA"三个此前只有领域函数、零引用的切片，
做成了**有 Migration、有 Repository、有 Service、有 DTO、有 Guard、有页面、有 PG16 运行态、有重启证据、有测试**的真实能力，
并修掉一个会系统性污染 SLA 报表的领域缺陷。

但这不等于 237 项完工：`NEW_VERIFIED_COMPLETE = 7`，`COMMERCIAL_RELEASE = NOT_READY`。
下一步必须继续推进 A–J 其余包与五大前端复验，并恢复环境门控可执行的 Skip；不得将本报告读作商业发布许可。

---

## 八、16 项汇报要点回答（按任务书要求顺序）

1. **237 项现在什么状态？** VERIFIED_COMPLETE 64 / IMPLEMENTED_NOT_VERIFIED 20 / PARTIALLY_IMPLEMENTED 110 / NOT_IMPLEMENTED 2 / BLOCKED_EXTERNAL 13 / BLOCKED_AUTH 15 / UNVERIFIED 13。本轮新增 VERIFIED_COMPLETE 7 项。
2. **A–J 十包各自结论？** A/E/G/J 有本轮实质增量（且均有 PG16 运行态）；B/C/D/F/H/I 本轮零改动、零新增运行态证据。无一个包达到 `VERIFIED_COMPLETE`。
3. **是否新增真实 API？** 是，13 条，全部有 Guard、DTO 校验、Service、Repository；运行时 289 条路由映射可核。
4. **是否新增真实 PostgreSQL 持久化？** 是，Migration 0044 五张表，隔离库执行并验证；但**未登记 V2 账本**，默认模式仍 memory。
5. **前端是否真实接线？** 新增 2 页真实调用 13 条 API 中的 9 条（商户）+4 条（平台）；其余 77 页未在本轮复验。
6. **测试是否真实执行？** 是：API 1044 passed/179 skipped/0 failed；Web 269 passed/0 failed；新增 43 项（35 离线 + 8 PG16）。
7. **179 项 Skip 是什么？** 绝大多数是环境门控（`RUN_DB_TESTS`/`RUN_S3_TESTS`/`RUN_SCAN_TESTS`/`GCOS_MFA_RUNTIME`/`GCOS_RT_INTEGRATION`），本轮**未恢复**，原因见测试登记表。
8. **六条核心 E2E 是否全通？** 否。本轮新闭合 1 条（订阅/用量/配额/账单数据），其余 5 条 `NOT_RERUN`。
9. **W3 D2 浏览器矩阵？** `NOT_RUN`，无截图、无交互录制，不得视为通过。
10. **五大前端是否浏览器复验？** 否. 仅类型检查、构建产物与 API 调用验证。
11. **安全是否有回退？** 无。三处冻结哈希与 0043 哈希一致；新增 RLS、最小授权、CSRF、Owner-only、平台角色门禁，并实测跨租户写入被 `42501` 拒绝。
12. **是否触碰禁止项？** 否。未执行 0028/0042/0043 Up/Down，未连生产库，未用真实 Provider/资金/身份/邮件/短信，未开 MFA enforce，未关闭 RLS。
13. **发现并修复了什么真实缺陷？** `sla.ts` 未确认事故立即判响应超时，会系统性污染 SLA 报表；已修复并加断言。
14. **代码变更规模？** 新增 22 文件 / 修改 7 文件 / 新增 5 张表 / 13 条路由 / 2 个页面 / 43 项测试。
15. **备份是否完成？** 是：`GCOS_BACKUP_20261210_010957`，51,296 文件 / 8,290,899,535 字节 / CRC PASS / 恢复样本 12/12 PASS / 非破坏性（历史备份零删除）。
16. **三项完成度如何区分？** `IMPLEMENTATION_COMPLETE = NO`（237 项未完工）、`AUTHORIZED_SCOPE_COMPLETE = NO`（授权范围内仍有未做项，如 Skip 恢复与 W3 D2）、`COMMERCIAL_RELEASE_READY = NO`（外部与授权阻塞未闭合）。

---

## 九、本轮停止点声明

本报告的停止点不是"任务完成"，而是"三域闭合 + 证据可复核 + 缺口已登记"。
下一轮应优先恢复 179 项门控 Skip、完成 W3 D2 与五前端浏览器复验、并把 entitlement 接入网关级拦截。
