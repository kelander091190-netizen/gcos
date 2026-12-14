# 工作流 D：财务控制与持久化核查

任务：`GCOS-PHASE21B22-CORE-COMMERCE-AND-PLATFORM-COMPLETION-001` · 日期：2026-12-09


## 结论
`WORKSTREAM_D: PASS_WITH_GAPS`

## 真实实施
- 新增 `apps/api/src/financial-ledger/domain/approval-and-period-lock.ts`：
  - 审批职责分离：requestedBy === reviewerId 一律拒绝（SELF_APPROVAL_FORBIDDEN）；身份缺失/行为非法/理由过短均 fail-closed。
  - 财务期间锁定：会计期间 YYYY-MM 校验；OPEN→LOCKED→CLOSED 单调不可回退；锁定记录 lockedAt/lockedBy；坏时间/坏 actor fail-closed。
  - 纯领域、无 I/O、无资金动作、无 GCOS 钱包/余额语义。
- 结算中心复核：`settlement-center.service.ts` 已有 fail-closed 申请门禁（七域资格策略），本阶段不重复实现、不改资金语义。

## 持久化核查（只读，未执行任何 Migration）
- Fulfillment / MerchantEntityBinding：0043 文件存在，仅 FILE_ONLY_NOT_EXECUTED；未登记 ledger、未写 V2 控制表。
- Ops / Outbox / AccountLifecycle：默认 memory；OPS_OUTBOX_MODE=postgres / OPS_OUTBOX_PERSISTENCE=postgres 的 outbox 路径在隔离库可用，但在线 cutover 需新授权，本阶段未切换。
- Migration 0043 结构依赖：`merchant_entity_binding.entity_id` 引用 `public.identity_entity`，隔离库无该表——即便获得授权也需先解决依赖。

## 修改文件
apps/api/src/financial-ledger/domain/approval-and-period-lock.ts、apps/api/src/financial-ledger/domain/approval-and-period-lock.test.ts

## 执行命令与结果
- `pnpm exec vitest run src/financial-ledger/domain/approval-and-period-lock.test.ts` → 8 passed
- `node scripts/verify-migration-ledger.mjs` → PASS 54 files

## 缺口（如实）
- 审批/期间锁定为纯领域能力，尚未接线到平台审批 HTTP 命令与持久化表（需财务 SOP 授权与运营口径）。
- 0043 保持只读审查、不执行；B-02/B-03 真实资金事实链仍不可声明。
- 未接真实 Provider 退款/拒付/对账，未处理真实资金。
