# 未解决问题 / 后续授权边界

1. **真实 PG16 运行态验证未授权。** 当前仅源码测试与静态断言，不能宣称 DB 行为已验证。
2. **0023 Migration 未登记 Ledger。** 不得直接 SQL 执行、不得绕过 V2 Ledger；登记和执行需单独授权。
3. **DEF-27 / DEF-30 计数影响。** 新增 11 个 DEFINER 函数，冻结验收脚本不得修改；需要独立验收脚本。
4. **Worker 函数跨租户。** `listUnknownOperations` / `listDueTasks` / `reapExpiredTasks` 为内部维护入口，运行态必须验证不暴露给公开 API。
5. **跨租户同 `external_event_id`。** 全局 L1 唯一约束会 Fail-Closed 为 `PROVIDER_EVENT_CONFLICT_ROW_MISSING`；需在 PG16 运行态确认语义。
6. **Down 风险。** 有 append-only 证据时 Down 会拒绝；无证据时的真实 Down 未运行验证。
7. **Provider / 资金边界。** 真实 Provider、真实密钥、真实资金、退款、结算、Live corridor 全部未接入且未授权。
8. **商业发布。** `COMMERCIAL RELEASE: NOT READY` 不变。
