# 运行态集成证据索引

**任务编号：** `GCOS-MVP05-BUYER-CHECKOUT-RUNTIME-INTEGRATION-001`  
**授权状态：** `FOUNDER AUTHORIZED — CONTINUOUS EXECUTION`

| 证据 | 内容 | 结论 |
|---|---|---|
| `D4_AUTO_RESUME_DISABLED_FOUNDER_DECISION_ARCHIVE.md` | D-4 AUTO-RESUME DISABLED 正式决策归档 | ARCHIVED |
| `RUNTIME_INTEGRATION_PREFLIGHT.md` | 实施前基线、冻结文件、授权/禁止边界 | PASS |
| `MIGRATION_UP.log` | 隔离库 0001–0020 Up 执行 | PASS |
| `MIGRATION_0021_UP.log` | 0021/0022 补登记与 Up | PASS |
| `MIGRATION_STRUCTURE_VERIFY.log` | 0016–0022 账本、结构、约束、RLS、函数与 ACL | 83/83 PASS |
| `DEF30_ACCEPTANCE.log` | DEF-30 安全基线 | 30→30 PASS |
| `MIGRATION_DOWN.log`, `MIGRATION_DOWN_UP.log`, `MIGRATION_DOWN_STRUCTURAL.log` | Down 结构验证历史记录 | 见最终复核日志 |
| `STRUCTURE_AND_SECURITY_RERUN.log` | 修正 0020 owner 后的结构/DEF-30/Down 复核 | PASS |
| `RUNTIME_INTEGRATION_TEST.log` | 真实 PG + Redis + HTTP 运行态测试 | 4/4 PASS |
| `OFFLINE_VERIFICATION.log` | typecheck + Buyer 定向 + 全量离线测试 | PASS |
| `RUNTIME_INTEGRATION_FINAL_REPORT.md` | 最终判定、边界、风险与结论 | SEE REPORT |
| `RUNTIME_INTEGRATION_INDEPENDENT_REVIEW.md` | 独立只读复审 | SEE REPORT |
| `FINAL_SHA256.txt` | 最终交付文件与源码变更 SHA-256 | SEE FILE |

## 关键源码 / Migration 变更

| 文件 | 变更 |
|---|---|
| `apps/api/src/buyer/buyer-checkout.service.ts` | D-7 同事务编排；修正 quote 字段读取、成功 attempt 重放、并发唯一约束恢复 |
| `apps/api/src/buyer/buyer.controller.ts` | `POST /buyer/checkout` 真实 DTO/Bearer/idempotency-key 接线 |
| `apps/api/src/buyer/buyer.dto.ts` | `BuyerCheckoutDto` 边界 |
| `apps/api/src/buyer/buyer.errors.ts` | D-7 错误码与 HTTP 状态映射 |
| `apps/api/src/buyer/buyer.rate-limit.ts` | Buyer Checkout 独立 fail-closed 限流 |
| `apps/api/src/buyer/buyer.module.ts` | `BuyerCheckoutService` provider |
| `apps/api/src/buyer/buyer-session.guard.ts` | 移除临时调试日志 |
| `apps/api/src/db/test-db.config.ts` | 隔离运行态库 allowlist |
| `apps/api/src/buyer/buyer-checkout.runtime.integration.test.ts` | 真实 PG/Redis/HTTP 测试 |
| `apps/api/src/buyer/buyer-wiring.test.ts` | BuyerController 构造函数接线 |
| `apps/api/src/buyer/buyer-migrations.static.test.ts` | 冻结账本控制文件例外登记 |
| `infrastructure/db/0018_quote_line.sql` | quote_line 快照 |
| `infrastructure/db/0019_checkout_attempt.sql` | checkout attempt 幂等与 pending |
| `infrastructure/db/0020_guest_order_trust_anchor.sql` | Trust Anchor + DEF-30 函数；本轮补表 owner |
| `infrastructure/db/0021_order_fulfillment_bridge.sql` | 履约桥接表 |
| `infrastructure/db/0022_bridge_quote_optional.sql` | 公开购买路径 quote_id 可空 |
| `infrastructure/db/postgres_migration_ledger_control.sql` | 0016–0022 账本登记与语法修复 |
