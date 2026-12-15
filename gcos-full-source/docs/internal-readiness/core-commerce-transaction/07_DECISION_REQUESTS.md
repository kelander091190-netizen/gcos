# 07 正式授权决策请求（Decision Requests）
## GCOS-CORE-COMMERCE-TRANSACTION-SYSTEM-COMPLETION — Task #72 授权边界文档（db-lead）

- 性质：**只提请求，不实施**。本文件把 `02_DATABASE_RLS_LEDGER_MAP.md §5` 的 DR 展开为正式授权决策请求。
- 硬约束：不改源码/Migration/DB/配置；不执行任何 Migration Up/Down/ReUp；不切默认；不连生产；不碰真实 Provider/资金/身份资料；不改冻结历史 Migration；不绕过 RLS；不做非原子双写冒充持久化。
- **状态口径**：以下每一项均为 `PENDING — NOT APPROVED / NOT EXECUTED`。任何一项在未获创始人/team-lead 显式书面批准前，不得进入实施，不得标记为已批准或已执行。
- SKIP/INTERNAL_SIMULATION/MOCK_ONLY/OBSERVATION_ONLY 不计真实商业能力；`COMMERCIAL_RELEASE=NOT_READY` 保持。
- 证据等级引用 L1（隔离 PG16 实测）/ L2（源码行号）/ L3（仅文件或历史报告），定义见 02 文档。

---

## DR 汇总表

| 编号 | 主题 | 状态 | 对应边界/模块 | 阻断类型 |
|---|---|---|---|---|
| DR-DB-01 | 0052/0053/0054/0055 权威账本注册 + Phase B + 生产执行 | PENDING | Ledger / Fee / Webhook / Lifecycle | 授权 + 生产 |
| DR-DB-02 | 边界5 fulfillment 默认切 PG + 独立履约 worker | PENDING | 边界5 / Fulfillment | 授权 cutover + 新代码 |
| DR-DB-03 | 边界8 Ops/Outbox 默认切 PG（durable atomic ops） | PENDING | 边界8 / Dispute / Outbox | 授权 cutover |
| DR-DB-04 | 边界7 真实 Ledger reversal posting / journal | PENDING | 边界7 / Refund / Ledger | 真实资金授权 |
| DR-DB-05 | 真实 Provider / 真实资金 / MFA enforce / 生产部署 | PENDING | 边界2/4 + 全局 | 外部 + 授权 |
| DR-DB-06 | 旧 GUC → 双 GUC 收敛（新增 0056+ 设计） | PENDING | RLS 命名一致性 | 新 Migration 授权 |
| DR-DB-07 | 隔离 PG16 门控测试范围与跨租户负向补跑 | PENDING（验证授权） | 全边界 | 隔离验证资源 |

---

## DR-DB-01 — 0052/0053/0054/0055 权威账本注册 + Phase B + 生产执行

- **状态**：`PENDING — NOT APPROVED / NOT EXECUTED`
- **现状证据**：
  - 权威控制源 `infrastructure/db/postgres_migration_ledger_control_v2.sql` SHA 实测 `a1ee16ca…09c62c2` 与 `docs/MIGRATION_LEDGER_AUTHORITY_STATUS.md:14` 声明 MATCH（L1）；seed 仅 0001–0022，Phase B `NOT AUTHORIZED`（`:81`）（L2）。
  - `0052_phase33_fee_rules.sql`、`0053_phase33_subscription_lifecycle.sql`（`:4` FILE CREATION ONLY）、`0054_phase36_webhook_audit.sql`、`0055_phase36_account_lifecycle_dual_guc.sql` 物理文件存在；ledger 控制源/派生视图对 `0054|0055` grep 0 命中（L2）。
  - 隔离 PG16 中 57/57 UP 全部成功（L1，`02_PG16_ISOLATED_VERIFY.log`），但隔离执行 ≠ 账本注册 ≠ 生产执行。
- **影响范围**：Ledger 权威状态、FeeSnapshot/Subscription/WebhookAudit/AccountLifecycle 四域的默认可用表、生产数据库结构。
- **可选方案**：
  - A（保守，当前）：维持 FILE_CREATION_ONLY，四域继续 memory 默认，不注册账本。
  - B（本请求）：显式授权后将 0052–0055 纳入 V2 registry（含 expected_sha256），走 `migration_ledger_executor_v2.py` 受控流程，Phase B 启用，隔离复验通过后另行授权生产执行。
- **前置条件**：创始人书面批准；冻结边界哈希复核 MATCH；四文件 SHA 固定；不得与 PHASE B 未授权状态冲突。
- **若批准的验证计划**：见 `08_PG16_ISOLATION_EVIDENCE_PLAN.md` §3（Up/Down/ReUp、跨租户负向、fail-closed、GRANT 复核）；先隔离、后账本、生产执行另案审批。
- **若未批准（当前 fail-closed 行为）**：四域保持 memory；`FEE_SNAPSHOT_PERSISTENCE_MODE` 即使设 postgres 也仅指向未注册表的只读结构，不写 APPLIED、不注册账本、不生产；`COMMERCIAL_RELEASE=NOT_READY`。

---

## DR-DB-02 — 边界5 fulfillment 默认切 PG + 独立履约 worker

- **状态**：`PENDING — NOT APPROVED / NOT EXECUTED`
- **现状证据**：边界5 在 `order-settlement-ledger.adapter.ts:447` 同一事务内 `UPDATE public.order_fulfillment_bridge` 推进履约事实（L2，test `:272/:317` 回滚断言）；但 `fulfillment.module.ts:24-31` `FULFILLMENT_REPOSITORY` 由 `readFulfillmentPersistenceMode()` 默认 memory，`FULFILLMENT_ORDER_AUTHORITY` 明确 InMemory（`:31`）（L2）；bridge 表 FORCE RLS 隔离实测 t/t（L1）。仓库无独立 worker/task 文件（`apps/api/src/fulfillment/` 仅 service/repository/controller）。
- **影响范围**：履约权威从内存迁移到 PG；订单 Paid→履约任务链路；结算适配器的 bridge 写入语义。
- **可选方案**：
  - A（当前）：保留 bridge 同事务推进为唯一履约事实，fulfillment 仓储 memory。
  - B：授权 `FULFILLMENT_PERSISTENCE_MODE=postgres` 作为默认 + 新建幂等履约 worker（新代码，非改冻结边界）。
- **前置条件**：DR-DB-01 明确 bridge 依赖迁移账本状态；隔离 PG16 全链路 PASS；不得引入非原子双写。
- **若批准的验证计划**：单事务 bridge 写入 + 回滚负向；worker 幂等重放；跨租户负向（tenant A 不可见 B 的 bridge）；重启读取。
- **若未批准（当前 fail-closed 行为）**：结算仍以 bridge 为履约事实（已原子），不创建独立 task，不切默认；对外不宣称"独立履约 worker 已实现"。

---

## DR-DB-03 — 边界8 Ops/Outbox 默认切 PG（durable atomic ops）

- **状态**：`PENDING — NOT APPROVED / NOT EXECUTED`
- **现状证据**：`postgres-ops-store.ts:99-103` 注释及 `:209-266` `createDispute` 在同一 BEGIN/COMMIT 内写业务+audit(`:236`)+outbox(`:260`)，隔离证据 `P6_A_OUTBOX_SAME_TX_PG16_evidence.json` verdict=PASS、`P7_A_OPS_ATOMIC_PG16.evidence.json` result=PASS（L1/L3 辅助）；但 `ops.module.ts:88/92` 默认 `useExisting` InMemory 仓储，`OPS_PERSISTENCE_MODE`/`OPS_OUTBOX_MODE` 默认 memory（`ops-persistence-mode.ts:17`、`outbox-mode.ts:13`）（L2）。`ops_dispute`/`ops_audit_entry`/`ops_outbox_entry` 非 FORCE RLS（L1），outbox 为已批准 documented platform-intent exception。
- **影响范围**：Dispute/Ticket/Notification/Outbox/Audit 六仓储默认持久化；通知投递 NOOP sink 语义；平台作用域安全模型。
- **可选方案**：
  - A（当前）：memory 默认，PG atomic 路径仅隔离验证可达。
  - B：授权 `OPS_PERSISTENCE_MODE=postgres`（可先 shadow 投影）+ `OPS_OUTBOX_MODE=postgres` 作为默认。
- **前置条件**：确认 0031 outbox 平台例外仍成立（无 tenant PII、SECURITY DEFINER claim/mark、gcos_app 无 DELETE）；隔离 atomic PASS 复验。
- **若批准的验证计划**：业务+audit+outbox 同事务提交/回滚；claim/mark lease fencing；dedupe 重放不重复；跨租户/平台作用域负向。
- **若未批准（当前 fail-closed 行为）**：保持 memory + NOOP sink；audit/outbox 为内存态，重启丢失；不宣称 durable。

---

## DR-DB-04 — 边界7 真实 Ledger reversal posting / journal

- **状态**：`PENDING — NOT APPROVED / NOT EXECUTED`
- **现状证据**：`refund.service.ts:754-825` `finalizeSuccess` → ledger.postRefundSucceeded → entitlement.revokeAllForFullRefund；`refund-ledger-integration.service.ts:111-146` 在 MOCK_ONLY_ORDER_BINDING 路径返回 `OBSERVED_ONLY`、journalId=null，缺有效原始 journal 时 POSTING_REJECTED（`:133-139`）（L2）；financial/refund 表 gcos_app 无直接权限，仅 definer（L1）；无真实资金流。
- **影响范围**：退款入账语义、财务 journal/reversal、对账与结算报表；触及真实资金。
- **可选方案**：
  - A（当前）：OBSERVATION_ONLY，退款结果以 order binding 为权威证据，不生成 reversal journal。
  - B：授权真实 reversal posting（需有效原始 journal + 资金授权 + 冻结资金机状态机未改）。
- **前置条件**：真实资金/财务授权；`payment-state-machine.ts` 冻结不破；0024 definer 语义审计通过；对账口径批准。
- **若批准的验证计划**：仅在隔离 PG16 用 synthetic 数据验证 reversal 幂等、累计退款上限、journal 一致性；真实资金另案。
- **若未批准（当前 fail-closed 行为）**：退款始终 OBSERVED_ONLY，即使存在 originalJournalId 也不生成真实资金 reversal；不宣称"退款已入账"。

---

## DR-DB-05 — 真实 Provider / 真实资金 / MFA enforce / 生产部署

- **状态**：`PENDING — NOT APPROVED / NOT EXECUTED`
- **现状证据**：Provider 为 Mock（`identity.module.ts:64` MockIdentityProvider；refund `REFUND_MOCK_ADAPTER`）；MFA `mfa-enforcement-mode.ts:22-31` 默认 shadow（仅 production/preproduction 推导 enforce，且需真实因子）；结算零费用 OBSERVATION_ONLY（settlement adapter `:63-65`）；生产 DB/部署从未在本任务执行。
- **影响范围**：边界2（真实 PaymentIntent）、边界4（真实扣款）、身份安全门禁、生产环境。
- **可选方案**：A（当前）全 Mock/shadow/observation；B 授权逐项接入真实 Provider/KMS/资金/MFA enforce/生产。
- **前置条件**：真实 Provider 合同与密钥、资金法律与财务授权、生产变更窗口、独立安全审计。
- **若批准的验证计划**：逐项灰度；Provider 沙箱→生产分阶段；MFA enforce 前必须真实因子可用；每步回滚预案。
- **若未批准（当前 fail-closed 行为）**：保持 Mock/sandbox/shadow/OBSERVATION_ONLY；任何生产部署或真实资金动作停止并提交 DR。

---

## DR-DB-06 — 旧 GUC → 双 GUC 收敛（新增 0056+ 设计）

- **状态**：`PENDING — NOT APPROVED / NOT EXECUTED`
- **现状证据**：租户侧 `app.tenant_id`+`app.user_id` 统一（L2）；平台侧新式双 GUC `app.platform_ops_scope='1'`+非空 `app.platform_actor_id`（`0052:93-106`，L1 实测 fee_snapshot 策略 fail-closed）与旧单值 `app.platform_context='1'`（`0032:162/175`、`0038:53/61`、`0041:53-61`、`0042:60`）、`app.financial_platform`（0024）并存（L2）。冻结迁移不可改。
- **影响范围**：RLS 策略一致性、平台跨租户路径、所有引用旧 GUC 的函数/迁移。
- **可选方案**：A（当前）容忍命名不统一，靠文档标注；B 授权新增 0056+ 追加迁移，重断言受影响策略到双 GUC（不改冻结历史）。
- **前置条件**：DR-DB-01 编号可用性裁决；完整受影响对象清单；隔离跨租户负向全绿。
- **若批准的验证计划**：0056+ Up/Down/ReUp；单缺 GUC fail-closed、双 GUC 可见/写、legacy context 0 行、跨租户拒绝；与 0055 同款口径。
- **若未批准（当前 fail-closed 行为）**：保留旧 GUC 分支，不新增迁移；在报告中持续标注技术债，不宣称 RLS 命名统一。

---

## DR-DB-07 — 隔离 PG16 门控测试范围与跨租户负向补跑

- **状态**：`PENDING — VERIFICATION AUTHORIZATION REQUESTED`（不实际执行）
- **现状证据**：已有隔离证据：A_DATABASE PG16 PASS=61（57/57 UP、0054 平台双 GUC fail-closed、跨租户负向、rollback）、P6_A outbox PASS、P7_A atomic PASS、order-settlement-transaction 回滚断言；但部分边界仅 L2/gated（边界2/5/6/7 的完整隔离负向、definer-only 表跨租户断言覆盖不足）。
- **影响范围**：只在隔离 scratch DB（`gcos-phaseE-remediation-pg16:55435` 等）运行，不碰生产。
- **可选方案**：A（当前）沿用现有证据，缺口标 SKIP 不计 PASS；B 授权按 `08_PG16_ISOLATION_EVIDENCE_PLAN.md` 补跑门控与负向套件。
- **前置条件**：隔离容器资源；测试 DB 白名单；不得连接生产或真实 Provider。
- **若批准的验证计划**：详见 `08_PG16_ISOLATION_EVIDENCE_PLAN.md`（命令模板、证据命名、definer-only 表负向）。
- **若未批准（当前 fail-closed 行为）**：未覆盖项保持 SKIP/未验证，不计 PASS；不据历史报告宣称当前完成。

---

## 通用纪律声明
- 以上全部 DR 均为 `PENDING`，未获批准前不得实施；不得把 DR 描述为已批准/已执行。
- 任何实施必须保持冻结三文件与历史迁移哈希不变；新增对象只能追加，不改历史。
- 不得非原子双写、不得绕过 RLS、不得写未授权账本、不得连生产。
- 所有隔离验证证据只证明隔离环境行为，不等于生产或账本状态。
