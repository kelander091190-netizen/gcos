# 05 — MerchantEntityBinding / 0043 隔离验证

TASK_ID: `GCOS-P36P37-A-DB-05`  |  责任: db-lead  |  日期: 2026-12-13

## 1. 结论
既有 0043 `merchant_entity_binding` 表 + PG adapter 无需改动；在隔离 PG16 完成 FORCE RLS、跨租户负向、幂等 upsert、重启读取验证，全项通过。未改历史迁移。

## 2. 源码 / 迁移（既有，未改）
- Migration: `infrastructure/db/0043_phase20_core_persistence_and_buyer_commerce.sql:89-115`
- PG adapter: `apps/api/src/identity/postgres-merchant-entity-binding.ts`（withTenant；ON CONFLICT(tenant_id) DO UPDATE）
- Mode: `apps/api/src/identity/merchant-entity-binding-persistence-mode.ts`（默认 memory）
- FK 依赖: 0028 `identity_entity`（验证中以 synthetic 行满足）

## 3. 验证证据（`evidence/02_PG16_ISOLATED_VERIFY.log` §12）
- FORCE RLS = t。
- 租户 A 见自身 binding = 1；租户 B 见租户 A binding = 0（跨租户拒绝）。
- 幂等 upsert：同 tenant 重复写（不同 id）仍只 1 行（UNIQUE(tenant_id)）。
- 新会话读回 tenant_id（重启读取证明）。
- 0043 无 Up/Down/ReUp（历史迁移不改）；全链 57 迁移含 0043 应用成功、0 失败。

## 4. 边界 / BLOCKED
- **BLOCKED_AUTH**：不改 0028/0043 历史迁移、不注册账本、不生产执行。
- **BLOCKED_EXTERNAL**：source 固定 `INTERNAL_SIMULATION`；无真实 KYB/Provider 主体资料。
