# GCOS 全站商业运行时与状态机只读审计

TASK_ID: `GCOS-NEXT-PLATFORM-COMPLETION-AND-COMMERCIAL-CLOSURE-001`
性质：**只读审计** — 未修改任何业务源码/配置/Migration，未做 Git、未写 I 盘、未连生产/真实 Provider/真实资金，未运行测试或构建（测试/构建数字引用仓库既有证据报告，均注明来源与日期）。唯一新增文件为本报告。
唯一权威源: `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
审计人: social-runtime-researcher

## 0. 口径
- 三态区分：**源码存在**（源码实读）/ **测试通过**（引用既有报告实测日志，非本次实跑）/ **实际运行**（本次未连生产，无真实 DB/HTTP 证据 → 一律不为生产就绪背书）。
- 状态词：`IMPLEMENTED`（源码+测试证据齐且语义闭合）/ `PARTIALLY_IMPLEMENTED`（源码存在但默认 memory/simulation/缺生产证据）/ `NOT_IMPLEMENTED`（全库 0）/ `BLOCKED_EXTERNAL`（依赖外部真实平台/中间件）/ `BLOCKED_AUTH`（缺授权/决策）。
- 规则：**没有真实 DB/HTTP 证据的一律标 PARTIAL**；Mock/InMemory/INTERNAL_SIMULATION/NOOP 不计为真实生产能力；测试文件存在 ≠ 测试通过。

---

## 1. 商业状态机与约束（逐项）

| 能力 | 状态 | 源码路径:行 | 类/方法/约束 | 证据 | 限制 |
|---|---|---|---|---|---|
| 支付状态机（冻结契约） | IMPLEMENTED（契约层） | `packages/contracts/src/payment-state-machine.ts:1-504` | `reducePayment()`(436)、`canonicalEventKey()`(173)、`stateOf()`→`result.fact.to`(498) | **唯一事实出口 `fact.to`**(102-112)；`seenEventIds` 幂等 + digest 冲突→`needs_review`(443-448)；非法迁移 `REJECTED_ILLEGAL` 不写 seen(258-268)；证据不一致→`unknown_review` + alert + `fulfillment_signal:'NONE'`(307-360) | 契约纯函数；持久化/接线在 API 层；本次未改（冻结） |
| 失败事件不生成权益 | IMPLEMENTED | `payment-state-machine.ts:461-465,489-491`；`payment-intake.service.ts:238-248,90-95` | PROVIDER_FAILED→`failed` signal NONE；REQUIRES_ACTION/BUYER_ACTION→`UNSUPPORTED_EVENT`；`applySettlementIfAuthorized` 仅在 committed 后 | MOCK_ONLY 桥接先 `payment_intent.processing`(is_authoritative:false) 再权威成功（`mock-payment-bridge.service.ts:169-205`）； settlement REJECTED→conflict(212) | 权益最终落 `delivery_entitlement`，仅在 paid 且 settlement 非 REJECTED |
| 唯一履约成功出口（fact.to→结算） | IMPLEMENTED | `payment-intake.service.ts:298-351`；`payment-intake/integration/order-settlement.adapter.ts:10` | `applySettlementIfAuthorized()` 三重门控：`kind==='APPLIED'` && `fulfillment_signal==='CANDIDATE'` && `fact.to==='succeeded'` | 任何非满足→`settlement:'NOT_ATTEMPTED'` + side_effect_status NONE；适配器注释"CANDIDATE only a fact signal, single trusted…" | 依赖 store 原子提交；真实 Provider 路径未接（MOCK_ONLY） |
| Payment intake 幂等/重复回调/内容冲突 | IMPLEMENTED | `payment-intake.service.ts:104-171,212-236`；`in-memory-payment-intake.store.ts:76-79` | `commitIntake()` 事务返回 INSERTED/DUPLICATE/EVENT_ID_CONFLICT/UNKNOWN/ROLLED_BACK | 重复→DUPLICATE_NOOP signal NONE(212-222)；同 ID 异内容→needs_review + alert(225-236)；UNKNOWN→创建 `RECOVER_UNKNOWN` 任务(173-195) | 任务消费端为 run-once worker，非自动定时 |
| 支付 Mock 标识 | IMPLEMENTED | `mock-payment-bridge.service.ts:174-203`；`provider.types.ts:16-22` | `MOCK_PAYMENT_PROVIDER`、`is_authoritative:true/false`、`ProviderMode MOCK|LIVE`、`ProviderEnvironment SANDBOX|LIVE` | is_authoritative 显式随事件载荷；冻结契约要求 `PaymentEvidence.is_authoritative===true` 才比较证据(`:321`) | 无真实资金流；不得包装为 LIVE |
| 延迟/迟到消息处理 | IMPLEMENTED（契约层） | `payment-state-machine.ts:366-371,432-433` | cancelled 迟到成功→needs_review NONE；终态 retrieve 改写→REJECTED | 不履约、不回退 | — |
| Quote 状态与幂等 | IMPLEMENTED | `apps/api/src/quote/quote.service.ts:54,152,183,361-368,545-548`；`quote-error.ts:36-122` | TTL=30min；idempotency key 同键异内容→409 QUOTE_IDEMPOTENCY_CONFLICT；expired/cancelled→notFound | `mapQuoteError` 精确 SQLSTATE 22023/P0002 映射，拒绝宽泛映射 | 需真实 DB 验证（本次无） |
| Checkout attempt 状态 | PARTIALLY_IMPLEMENTED（决策缺口） | `apps/api/src/order/checkout-attempt.ts:88-127` | replay：failed→REPLAY_ERROR、conflict→CONFLICT、abandoned→ABANDON_PENDING(不自动重试)、pending→需显式冻结超时 | pending 无冻结 timeout → `CHECKOUT_PENDING_TIMEOUT_UNFROZEN` fail-closed(100-108)；无 expires_at→ATTEMPT_EXPIRY_MISSING | **D-4 超时值未冻结（BLOCKED_AUTH）** |
| 订单 paid + 权益幂等 | IMPLEMENTED | `apps/api/src/order/order.service.ts:645-737` | `payOrder` 桥接分支仅 BRIDGED 才返回；legacy dev 路径 `SELECT…FOR UPDATE`(657) + CAS `status IN (pending_payment,payment_failed)`(682-688) + `ensureEntitlement` `INSERT…ON CONFLICT(order_id) DO NOTHING`(724-736) | 并发丢失 CAS→ensureEntitlement 幂等收敛(689-692)；已 paid 重放不伪造(668-671) | legacy dev 路径为 dev-only；生产走冻结 bridge |
| 订单取消/支付失败无权益 | IMPLEMENTED | `order.service.ts:740-749`；`order.dto.ts:124,138-151` | cancel 仅 pending_payment→cancelled，无 entitlement/payment/refund 副作用；`has_entitlement` 派生字段 | 下载需 paid + active entitlement + 文件快照一致(871-908) | — |
| Fulfillment（服务订单）状态机 | IMPLEMENTED（源码）/ PARTIAL（运行） | `apps/api/src/fulfillment/fulfillment.state-machine.ts:12-30`；`fulfillment.types.ts` | NOT_STARTED→IN_PROGRESS→DELIVERED→COMPLETED；终态拒绝；任意非终态→BLOCKED/EXCEPTION/CANCELLED | `isAllowedServiceOrderTransition()` 显式白名单 | `FULFILLMENT_PERSISTENCE_MODE` 默认 memory；买家视图返回 BLOCKED_MIGRATION_0043（历史证据）→ PARTIAL |
| Refund 状态机 | IMPLEMENTED（源码）/ PARTIAL（运行） | `apps/api/src/refund/refund.state-machine.ts:9-57` | REQUESTED→UNDER_REVIEW→APPROVED→PROCESSING→SUCCEEDED/FAILED/UNKNOWN；MANUAL_ONLY UNKNOWN 恢复；终态拒绝 | `REFUND_TRANSITIONS` 显式；UNKNOWN 恢复平台专属(22-26,54-56)；不 import PAY-SM（冻结隔离，:5-7） | 真实 Provider 退款未接；PROVIDER_UNAVAILABLE 错误码存在 |
| Dispute 状态机 | IMPLEMENTED（源码）/ PARTIAL（运行） | `apps/api/src/ops/ops.constants.ts:67-95` | `DISPUTE_TRANSITIONS` + `DISPUTE_TERMINAL_STATUSES`；订单绑定 TrustAnchor | 显式白名单 | `OPS_PERSISTENCE_MODE` 默认 memory，六 Port 恒绑内存（历史 Phase31 审计） |
| Ledger 记账 / Reconciliation | IMPLEMENTED（源码+测试文件）/ PARTIAL（运行） | `financial-ledger/domain/financial-event.ts:1-60`；`domain/idempotency.ts:13-40`；`services/consistency-check.service.ts:23`；`services/financial-ledger-posting.service.ts:65-305`；`observation/reconciliation-differences.controller.ts:22` | BigInt 整数 minor + digest(sha256) + idempotencyScope/Key；DUPLICATE_NOOP / EVENT_ID_CONFLICT / NEEDS_REVIEW；BigInt HALF_UP | `financial-event.service.ts:42-46`、`journal-posting.service.ts:36` 幂等分支 | PG 路径需 0024/0052 等迁移；无真实结算回执 |

---

## 2. Outbox / BullMQ / Worker 运行时

| 能力 | 状态 | 证据路径 | 机制 | 限制 |
|---|---|---|---|---|
| 真实常驻 Worker 进程 | IMPLEMENTED（源码存在） | `apps/worker/src/worker.ts:1-174` | `GcosWorker` 三个 BullMQ Worker：m1a1-health / gcos-file-scan（真实 ClamAV+MinIO+PG）/ gcos-notification-relay；concurrency env 默认 1/2/1(118,131,142) | 依赖真实 Redis/PG/MinIO/ClamAV → 实际运行 BLOCKED_EXTERNAL |
| Outbox PG 权威 relay（fenced claim/mark） | IMPLEMENTED（源码）/ PARTIAL（运行） | `apps/worker/src/postgres-outbox-source.ts:18-144`；`worker.ts:97,164`；`infrastructure/db/0031_ops_outbox_persistence.sql:53-134` | `SKIP LOCKED` + generation lease fence + bounded attempts + DEAD_LETTER；0031 SECURITY DEFINER `gcos_ops_outbox_claim/mark` | 投递适配器 `PostgresNoopDelivery.deliver()` 恒返回 `'SENT'`（`:98-101`）——**SENT 不等于真实外发** |
| 投递 sink（email/SMS/HTTP/webhook） | NOT_IMPLEMENTED | `apps/worker/src/notification-relay.ts:7,87,98-101,121-125`；`apps/api/src/ops/adapters/noop-notification.sink.ts:6-14` | `LocalNoopRelay`/`PostgresNoopDelivery` 仅本地标记，明确 NO email/SMS/HTTP/webhook | 真实投递 BLOCKED_EXTERNAL/授权 |
| 重试/退避/死信 | IMPLEMENTED（源码） | `apps/api/src/files/scan-queue.ts:45-51`；`ops.notification.ts:149-258`；`ops.constants.ts:92-95`；`postgres-outbox-source.ts:117-144` | 文件扫描 attempts=3/exponential 5000ms/removeOnComplete/Fail；outbox MAX_ATTEMPTS=3、DEAD_LETTER 终态、relay batch clamp=100、SENT 不可回退 | 无真实 DB 运行验证 |
| 崩溃恢复 / 迟到消息 / 补偿 | PARTIALLY_IMPLEMENTED | `payment-intake.service.ts:173-195,250-276`（`recoverUnknownOperations` 从新权威读补偿）；`payment-worker.ts:74`（tReap）；`recovery-orchestrator.ts:27-32`（T_REAP→TICK→RELAY） | UNKNOWN 既不当成功也不当失败，新建 RECOVER_UNKNOWN 任务；generation fence 防陈旧 worker；run-once 端点触发 | 无自动定时调度（`@nestjs/schedule`/cron 0 命中）；补偿依赖手工/外部触发 worker 端点 |
| InMemory vs PG 持久化路径 | PARTIAL（默认 memory） | `ops/persistence/ops-persistence-mode.ts:17`；`ops/outbox-mode.ts:13`；`providers/webhook-audit-persistence-mode.ts:21`；`unified/unified-persistence-mode.ts:20`；`fulfillment/fulfillment-persistence-mode.ts:16`；`fees/fee-snapshot.port.ts` 相关：`FEE_SNAPSHOT_PERSISTENCE_MODE` 默认 memory；`apps/worker/src/worker.ts:19-30`（`OPS_OUTBOX_PERSISTENCE` 空→memory） | 8 个模式开关默认全 memory，非法值 fail-closed；PG adapter 源码存在可切换 | 未 cutover；health `redis:'skipped'`；无生产切换证据 |

---

## 3. 工程质量

| 项 | 状态 | 证据 | 说明 |
|---|---|---|---|
| TypeScript / ESLint / 构建脚本 | IMPLEMENTED（脚本定义） | 各 package.json：api/worker 有 `typecheck`/`lint`/`build`/`test`；contracts/shared/scan-core/web 有 `typecheck`/`build`/`test` | 构建实测见下条（引用既有报告） |
| 单测 / 集成实测 | IMPLEMENTED（引用报告，非本次实跑） | `docs/internal-readiness/next-security-boundary-commerce-final/DEPENDENCY_SECURITY_REPORT.md:99-115`：`api vitest` EXIT=0，Test Files **201 passed / 20 skipped (221)**，Tests **1811 passed / 215 skipped (2026)**（vitest/4.1.12，2026-12-16）；测试文件实测计数 api 222/worker 6/contracts 6/web 20 | 本次未实跑；报告为他人实测日志 |
| 依赖漏洞（终态） | IMPLEMENTED（修复完成） | 同上报告 `:5-20`：pnpm audit（2026-12-16）**critical 0 / high 0 / moderate 4 / low 0**（`pnpm_audit_post_upgrade.json` SHA256 `c4482b…`）；升级前基线 3/18/31/6（`:18-20` 另一报告）；4 条 moderate 均为需 NestJS 11 升级项，NestJS 11 触发 `security-wiring.test.ts` 失败已回退 | 任务书给的 0/0/4/0 与本报告一致（升级后终态）；日期 2026-12-16。3 条 moderate 运行期可达（file-type×2、@nestjs/core×1，报告 §3），1 条 dev-only |
| 密钥泄漏 / 日志敏感信息 | IMPLEMENTED（静态扫描无命中） | 本次 grep 源码 `(password|secret|api_key|private_key)="…"` 与 `console.log/error` 敏感模式：0 命中（排除 test/example/ENV） | 静态检查，未做动态扫描 |
| 循环依赖 | UNKNOWN | `docs/internal-readiness/*` 无循环依赖专项报告；本次仅静态阅读未做依赖图分析 | 无证据不下结论 |
| 未使用 API / 错误处理 | PARTIALLY_IMPLEMENTED | 错误处理：`AllExceptionsFilter` 统一 err 信封（`common/all-exceptions.filter.ts:17-52`）、`ApiErrorCode` 全集（`api-error.ts:9-223`）；未使用 API 静态扫描未覆盖 | 未使用代码/死代码审计 UNKNOWN |
| 任务队列异常恢复 | PARTIALLY_IMPLEMENTED | 见 §2：`RECOVER_UNKNOWN` 任务 + tReap + run-once 端点；无自动定时、投递 NOOP | 需外部触发，非全自动 |

---

## 4. 最严重 5 个 P0/P1 风险与建议

1. **【P0】真实投递/真实资金链断裂**：Outbox 投递 sink 恒 NOOP（`notification-relay.ts:98-101`、`noop-notification.sink.ts:6-14`），Outbox SENT ≠ 真实送达；支付为 MOCK_ONLY（`mock-payment-bridge.service.ts`），无真实 Provider/Live 资金。**建议**：任何"已通知/已收款"表述必须显式标注 INTERNAL_SIMULATION；上线前接入真实投递端口与 Provider LIVE 并通过授权评审，否则不得宣称生产就绪。
2. **【P0】持久化默认 memory，生产切流未验证**：8 个 mode 开关默认全 memory，六 Ops Port 恒绑内存（历史 Phase31 审计），`health` redis skipped。**建议**：以真实 PG 隔离环境逐项验证 up/down、RLS、fenced claim、audit 同事务后再切 `*_MODE=postgres`，禁止非原子双写冒充原子性。
3. **【P1】D-4 Checkout pending 超时未冻结**：`checkout-attempt.ts:100-108` 缺冻结 timeout → fail-closed `CHECKOUT_PENDING_TIMEOUT_UNFROZEN`，pending 恢复无法自动进行。**建议**：创始人/治理层冻结 D-4 超时值并实现后再开放 pending 恢复，不得由实现者自定。
4. **【P1】补偿/恢复非自动定时**：`RECOVER_UNKNOWN`/tReap/relay 仅 run-once 端点（`recovery-runtime.controller.ts:21`），无 `@nestjs/schedule`/cron，UNKNOWN 与死信长期滞留风险。**建议**：新增受控常驻调度器与告警（PROPOSED），并对 UNKNOWN/DEAD_LETTER 设 SLA 监控。
5. **【P1】3 条 moderate 运行期可达漏洞 + NestJS 升级受阻**：file-type×2、@nestjs/core×1 在 prod 可达（`DEPENDENCY_SECURITY_REPORT.md §3`）；NestJS 11 因 `security-wiring.test.ts:111,118-119` 元数据缺失会失败。**建议**：为 `RateLimitGuard` 补 `Reflect.defineMetadata('design:paramtypes',[Reflector,Object],…)` 或 `@Inject(Reflector)` 后重评升级，逐条闭环 4 条 moderate。

---

## 5. 证据索引与 UNKNOWN

**证据索引**：`packages/contracts/src/payment-state-machine.ts:1-504`（冻结）；`apps/api/src/payment-intake/`（service/bridge/normalizer/store）；`apps/api/src/order/order.service.ts:640-737`、`checkout-attempt.ts:88-127`；`apps/api/src/quote/quote.service.ts`、`quote-error.ts`；`apps/api/src/fulfillment/fulfillment.state-machine.ts`；`apps/api/src/refund/refund.state-machine.ts`；`apps/api/src/ops/ops.constants.ts`；`apps/api/src/financial-ledger/`（domain/services/observation/workers）；`apps/worker/src/worker.ts`、`notification-relay.ts`、`postgres-outbox-source.ts`；`infrastructure/db/0031_ops_outbox_persistence.sql`；`docs/internal-readiness/next-security-boundary-commerce-final/DEPENDENCY_SECURITY_REPORT.md`。

**状态计数**（本报告逐项能力判定）：IMPLEMENTED 16 / PARTIALLY_IMPLEMENTED 8 / NOT_IMPLEMENTED 2 / BLOCKED_EXTERNAL 1（真实投递与生产运行时，与 P0 合并记）/ BLOCKED_AUTH 1（D-4 超时未冻结）；P0 风险 2、P1 风险 3。

**UNKNOWN 清单**：① 目标环境各 mode 实际取值/是否 cutover；② 真实 Redis/PG/MinIO/ClamAV/Provider 连通性（health skipped）；③ 循环依赖（无专项证据）；④ 未使用 API/死代码（未静态扫描）；⑤ 本次未跑测试/构建（数字均引用 2026-12-16 既有报告）；⑥ 真实 DB/HTTP 端到端证据（无 → 全部标 PARTIAL）。

> 一句话：冻结 PAY-SM 的 `fact.to` 唯一出口、幂等/冲突/证据隔离/迟到消息拒绝在源码层闭合，订单 paid+entitlement 有 FOR UPDATE+CAS+ON CONFLICT 幂等保护；但真实投递 NOOP、支付 MOCK_ONLY、持久化默认 memory、补偿非自动、D-4 超时未冻结构成生产就绪的 P0/P1 阻断，所有能力在无真实 DB/HTTP 证据下均按 PARTIAL 处理。
