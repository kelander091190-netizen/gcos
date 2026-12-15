# REFUND DISPUTE INTEGRATION — 退款与争议集成

工作包：`GCOS-CORE-COMMERCE-TRANSACTION-SYSTEM-COMPLETION` ｜ 口径：领域/单测为真；运行态写链在 MOCK_ONLY 下**冻结**；`COMMERCIAL_RELEASE = NOT_READY`

---

## 1. 退款（Refund）

### 1.1 已有真实实现（未在本轮改动，默认套件中真实运行）

| 能力 | 位置 | 本轮默认套件证据（`evidence/ev_api_default_suite_final.log`） |
|---|---|---|
| 领域状态机（案件/执行分离、UNKNOWN 仅平台推进） | `apps/api/src/refund/tests/refund-state-machine.test.ts`（4）、`refund-unknown-containment.test.ts`（15） | ✓ passed |
| 退款流程（请求→审核→决策→成功/拒绝；幂等；超额；无权威证据） | `refund-flow.test.ts`（19）、`refund-policy-b.test.ts`（7） | ✓ passed |
| 账本联动（`OBSERVED_ONLY`，`journalId=null`；缺原始 journal 时拒绝 `refund-ledger-integration.service.ts:111-146`） | `refund-ledger-integration.test.ts`（6） | ✓ passed |
| 控制器契约（buyer/merchant/platform 角色） | `refund-controller.test.ts`（4） | ✓ passed |
| 证据身份与历史快照兼容 | `refund-evidence.test.ts`（4）、`refund-legacy-snapshot.test.ts`（6） | ✓ passed |
| 买家只读退款列表（Phase33 已接线） | `fees/buyer-refund-list.contract.test.ts`（3） | ✓ passed |
| 持久化 | `refund.module.ts:49-51` 硬接线 `PostgresRefundRepository` / `PostgresEntitlementRevocationAdapter`；`refund_request` 等表 **FORCE RLS** 且 `gcos_app` 无直连权限（仅 SECURITY DEFINER） | `evidence/db/ev_neg_rls_probes.log` NEG-06 `permission denied for table refund_request` |
| 事务边界 6（案件+额度锁定） | `refund.service.ts:91/152` `withOrderItemLock`；`postgres-refund.repository.ts:379-393`；`0025_refund_lifecycle.sql:245-262` | 源码事实 + 隔离件 gated（本环境 `refund_request` 0 行） |

### 1.2 运行态冻结（本轮实测边界）

- **场景 B（退款全链）未在本轮浏览器 E2E 中执行**：最终独立验证脚本 `tl_round2_verify.cjs` 覆盖 A（购买→支付→下载授权）、D（重放幂等、限流 429、无凭据/错凭据 fail-closed）、E（跨租户 404）以及无 token/移动端；不包含退款写请求。
- 原因：在 MOCK_ONLY 支付路径下，退款写链要求**权威支付/清算证据**（`REFUND_AUTHORITATIVE_EVIDENCE_MISSING` 类 fail-closed）；内部模拟支付产生的 `financial_event` 为 `OBSERVED`、`journal` 0 行，无法提供可核验的权威原始 journal → 写请求以 **422 冻结**（上一阶段实测口径；本轮隔离库 `refund_request` 0 行、E2E 前后均为 0，`evidence/db/ev_round2_db_state_final.txt` 末节 `refund_rows=0`）。
- 执行结果入账同样为 `OBSERVED_ONLY`（`journalId=null`），不产生真实冲正分录（DR-DB-04）。
- 因此：
  - 退款**领域逻辑、状态机、控制器、列表读取**：`ENGINEERING_GATE` 内已验证（单测 + 源码接线）；
  - 退款**运行时写链端到端**：**PARTIAL / FROZEN_422**，不计 PASS；`TRANSACTION_E2E_GATE` 中场景 B 记为 `PARTIAL (BLOCKED_BY_FROZEN_WRITE_PATH)`。

### 1.3 风险与未闭合

| 项 | 状态 |
|---|---|
| 真实退款资金/Provider 退款 | 未授权、真实 Provider DISABLED（DR-DB-05） |
| 真实 Ledger reversal posting | 未授权（DR-DB-04）；当前 `OBSERVED_ONLY` |
| 退款写链 422 冻结的解除 | 需先有权威支付证据来源（真实/沙箱 Provider 或经批准的证据模型）与独立授权；不得以 Mock 凭证冒充解除 |
| 退款跨租户/角色负向 | 领域单测覆盖（`REFUND_FORBIDDEN`/`REFUND_NOT_FOUND`）；隔离库 `gcos_app` 无 `refund_request` 直连权限实测（NEG-06）；运行时浏览器跨租户退款未执行（无退款案件数据） |

---

## 2. 争议（Ops Dispute）

### 2.1 已有真实实现（默认套件）

| 能力 | 位置 | 证据 |
|---|---|---|
| 三态机 `OPEN → EVIDENCE_REQUESTED ↔ RESPONDED → UNDER_REVIEW → RESOLVED_* → CLOSED` | `ops/tests/dispute-state-machine.test.ts`（4）、`dispute-order-binding.test.ts`（6） | ✓ passed |
| 工单/通知/平台管理/特性开关 | `ticket-state-machine.test.ts`（3）、`notification-outbox.test.ts`（4）、`platform-admin.test.ts`（5）、`outbox-platform.test.ts`（8）等 | ✓ passed |
| PG 原子路径（业务+audit+outbox 同事务） | `postgres-ops-store.ts:209-266`；`phase14-ops-atomic-mutation.test.ts`（12）、`ops-atomic.service.test.ts`（6）、`postgres-ops-store.test.ts`（7） | ✓ passed |
| Outbox PG 写入 | `postgres-outbox-writer.test.ts`（3）、`outbox-mode-routing.test.ts`（3） | ✓ passed |
| 争议控制器/路由 | ops 模块控制器为本轮之前既有真实实现 | 未改 |

### 2.2 默认运行模式与缺口（不伪造）

| 项 | 事实 | 判定 |
|---|---|---|
| `OPS_PERSISTENCE_MODE` 默认 | **memory**（`ops.module.ts:88` `InMemoryDisputeRepository`；PG bundle 存在但未切默认） | 重启后内存态丢失；durable 需 DR-DB-03 |
| `OPS_OUTBOX_MODE` | 默认 memory（`ops.module.ts:92`）；`OPS_OUTBOX_MODE=postgres` 可显式开启（本环境未开） | 同上 |
| SLA | 未实现（无 SLA 计时器/升级任务在运行路径） | `NOT_IMPLEMENTED` |
| `/platform/ops/tasks` | 当前源码无此端点（`GET /api/v1/platform/ops/tasks` → 404 `NOT_SUPPORTED` 同族） | 任务工作台端点缺失 |
| 争议表 RLS | `ops_dispute`、`ops_dispute_evidence` `relrowsecurity=false`、0 策略（平台作用域 + SECURITY DEFINER 设计；隔离库 0 行） | FINDING DB-ISO-01（见 `DATABASE_AND_RLS_DESIGN.md §4`） |
| 场景 C（争议全链） | **未在本轮浏览器 E2E 执行**；仅领域单测 + PG 原子路径单测/隔离证据（上一阶段 P6/P7 证据文件，不在本轮日志） | `PARTIAL`，不计 E2E PASS |

---

## 3. 负向与隔离（本轮/默认套件汇总）

| 类 | 规则 | 覆盖 |
|---|---|---|
| 退款超额/无权威证据 | `REFUND_AMOUNT_INVALID` / `REFUND_AUTHORITATIVE_EVIDENCE_MISSING` | `refund-flow.test.ts`、`refund-policy-b.test.ts` |
| 非法跨步/终态再操作 | `REFUND_STATE_CONFLICT` | 同上 |
| 非平台角色推进 UNKNOWN | `REFUND_FORBIDDEN`（`MANUAL_ONLY_TRANSITIONS`） | `refund-state-machine.test.ts`、`phase17-p1-security.test.ts` |
| 跨租户查退款 | `REFUND_NOT_FOUND` | `refund-controller.test.ts`、`buyer-refund-list.contract.test.ts` |
| DB 层 | `gcos_app` 对 `refund_request` 无权限；`financial_event`/`journal*` 仅 definer | `ev_neg_rls_probes.log` NEG-03b/NEG-06 |
| 争议 | `OPS_NOT_FOUND` / `OPS_FORBIDDEN` / `OPS_STATE_CONFLICT` / `OPS_TERMINAL_STATE` | `ops/tests/*` |
| 争议绑定不存在/跨租户 | `OPS_DISPUTE_ORDER_BINDING` 语义 | `dispute-order-binding.test.ts`（6） |

---

## 4. 结论

- 退款与争议的**领域模型、状态机、持久化适配器、控制器与负向单测**真实存在并在默认套件全部通过（退款相关 9 个测试文件 68 例；ops 相关 14 个文件 ≥ 90 例，详见默认套件日志）。
- 但在本轮 MOCK_ONLY 交易闭环中：**退款写链 422 冻结 → 场景 B `PARTIAL`**；**争议默认 memory + SLA 未实现 + 任务端点缺失 + 未做浏览器全链 → 场景 C `PARTIAL`**。两者均不计 PASS，不构成商业就绪。
