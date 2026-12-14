# Phase 21B+22 数据库与持久化核查报告

任务：`GCOS-PHASE21B22-CORE-COMMERCE-AND-PLATFORM-COMPLETION-001` · 日期：2026-12-09


## 结论
`DATABASE_CONSISTENCY: PASS_WITH_GAPS`

## 只读核查
- Migration 0043（Fulfillment/MerchantEntityBinding 四表 + 两个 buyer DEFINER reader）：文件存在，仅静态审查；`FILE_ONLY_NOT_EXECUTED`，未登记 ledger、未写 V2 控制表。`merchant_entity_binding.entity_id` 依赖 `public.identity_entity`（隔离库不存在）→ 执行前结构阻塞。
- migration ledger：54/54 文件哈希一致；baseline 21/21。
- 隔离库 `gcos_phase8_e2e_pg16_rt_001`（PG16）为本次运行态目标，非生产。

## 默认持久化模式（未变）
- `FULFILLMENT_PERSISTENCE_MODE` / `MERCHANT_ENTITY_BINDING_PERSISTENCE_MODE`：默认 memory。
- `OPS_PERSISTENCE_MODE=memory`（本次启动显式）、`OPS_OUTBOX_MODE=postgres`、`ACCOUNT_LIFECYCLE_PERSISTENCE_MODE=memory`、`OPS_OUTBOX_PERSISTENCE=postgres`。
- 新团队邀请为进程内 fail-safe（有意标注 INTERNAL_SIMULATION），membership 变更权威落 PostgreSQL（RLS）。

## 未做
- 未执行任何 Migration；未在线 cutover；未写生产 DB；未非原子双写冒充原子性。
- 未做真实 Provider 资金事实链。
