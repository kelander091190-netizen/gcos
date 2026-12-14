# Financial Ledger 源码实施矩阵

| ID | 场景 | 实现位置 | 离线证据 | 运行态状态 |
|---|---|---|---|---|
| FL2-S-001 | Quote 快照关系不成立或 P0=0 且费用>0 | `domain/quote-snapshot.ts`, `domain/refund-policy.ts` | `domain.test.ts` PASS | PG16 待验证 |
| FL2-S-002 | Provider 金额与 T0 不一致 | `services/consistency-check.service.ts` | `posting-services.test.ts` PASS | PG16 待验证 |
| FL2-S-003 | 平台级 NULL tenant 幂等 | `domain/idempotency.ts`, `0024_financial_ledger.sql` | domain + migration static PASS | PG16 待验证 |
| FL2-S-004 | 同键同摘要 | `domain/idempotency.ts`, `financial-ledger-posting.service.ts` | 支付/退款重复投递测试 PASS | PG16 待验证 |
| FL2-S-005 | 同键不同摘要 | `domain/financial-event.ts`, `FinancialEventService` | 首摘要保留测试 PASS | PG16 待验证 |
| FL2-S-006 | v1 零费用，无收入 journal | `domain/policy.ts`, posting service | `OBSERVED_ONLY` 测试 PASS | PG16 待验证 |
| FL2-S-007 | v1 非零费用 | `domain/policy.ts`, `account-mapping.provider.ts` | policy 测试 PASS | PG16 待验证 |
| FL2-S-008 | roundHalfUp 边界 | `domain/money.ts` | `domain.test.ts` PASS | PG16 待验证 |
| FL2-S-009 | 累计退款无漂移 | `domain/refund-policy.ts` | two-step cumulative 测试 PASS | PG16 待验证 |
| FL2-S-010 | AR 已清偿退款不贷记 AR | `domain/refund-policy.ts`, `0024` DEFINER resolver | `domain.test.ts` PASS | PG16 待验证 |
| FL2-S-011 | 退款未确认无 journal | `financial-ledger-posting.service.ts` | `OBSERVED_ONLY` 测试 PASS | PG16 待验证 |
| FL2-S-012 | Rcum > P0 | `domain/refund-policy.ts` | `REVERSAL_LIMIT_EXCEEDED` 测试 PASS | PG16 待验证 |
| FL2-S-013 | 重复/并发退款只冲回一次 | generation fencing + 稳定幂等键 | 重复退款只生成 1 journal PASS | 真实并发 PG16 待验证 |
| FL2-S-014 | journal 失败时 order CAS 回滚 | `ClientSettlementTransaction`, `withTenant` | Fake Pool 回滚测试 PASS | PG16 待验证 |
| FL2-S-015 | UNKNOWN 全部存在 | `LedgerRecoveryService` | classification 测试 PASS | PG16 待验证 |
| FL2-S-016 | UNKNOWN 部分存在 | `LedgerRecoveryService` | Fail-Closed 测试 PASS | PG16 待验证 |
| FL2-S-017 | 收入政策未命中不确认收入 | `domain/policy.ts`, v1 posting service | policy + posting 测试 PASS | PG16 待验证 |
| FL2-S-018 | observation-only 不进 journal_line | `financial-ledger-posting.service.ts`, `0024` | observation/journal 计数测试 PASS | PG16 待验证 |
| FL2-S-019 | MEMO account 入 journal 被拒 | `domain/account.ts`, `domain/journal.ts`, `0024` | domain + migration static PASS | PG16 待验证 |
| FL2-S-020 | 冻结 SHA 未变 | `FROZEN_SHA_COMPARE.log` | 59/59 MATCH | 不适用于运行态 |

---

## 额外实现项

| 项目 | 状态 |
|---|---|
| Quote 冻结快照为唯一金额基数 | PASS（源码） |
| 财务 owner NOLOGIN / NOBYPASSRLS | PASS（0024 源定义） |
| 可信 tenant context 建立与验证 | PASS（withTenant + assert_tenant） |
| 平台 context 显式门禁 | PASS（session_user membership + GUC） |
| 0024 append-only V2 Ledger 注册方案 | 保留给执行授权；本轮未注册 |
| 专用隔离 PG16 E2E 库 | 未创建；历史 DOWN 库未触碰 |
| 真实收入 / 税务 / Provider fee | 未授权；v1 Fail-Closed |
| PAY-EI / PAY-SM 回归 | API 全量测试 PASS |
