# GCOS Commercial V1 Phase 3.1 E — Delivery Index

验收包：`GCOS-COMMERCIAL-V1-PHASE3-1-E-SOURCE-MIGRATION-PG16-ACCEPTANCE-001`  
日期：2026-12-04

## 交付文档

| 文件 | 内容 |
|---|---|
| `FINAL_DELIVERY_REPORT.md` | 最终总报告，含源码、PG16、备份、静态检查与分层结论 |
| `SOURCE_ACCEPTANCE_REPORT.md` | 源码范围、最终门禁、冻结边界与仓库静态债务 |
| `PG16_RUNTIME_ACCEPTANCE_REPORT.md` | 0027 隔离 PG16 运行矩阵与 Up/Down 生命周期 |
| `UNAUTHORIZED_SCOPE_DECLARATION.md` | 已授权范围、未授权范围与商业发布状态 |
| `DELIVERY_INDEX.md` | 本索引 |
| `SHA256_MANIFEST.txt` | 最终交付文件、关键源码、Migration、证据日志的 SHA-256 |

## evidence 目录

| 文件 | 内容 |
|---|---|
| `0027_REGISTRY_EXTENSION_V2.sql` | 0027 V2 Registry 扩展；UP/DOWN SHA 固定 |
| `E0027_PG16_RUNTIME_ACCEPTANCE.sql` | 12 项隔离 PG16 运行时断言 |
| `E0027_PG16_FINAL_EXECUTION.log` | 干净重建、UP、12/12 PASS、Down fail-closed、Down 成功、UP 恢复及 harness 错误对账的完整输出 |
| `FINAL_TYPECHECK.log` | 全仓 typecheck 输出 |
| `FINAL_API_TESTS.log` | API 全量测试输出，520 PASS / 159 skipped |
| `FINAL_WEB_TESTS.log` | Web 全量测试输出，113 PASS |
| `FINAL_BUILD.log` | 全仓 build 输出 |
| `FINAL_MIGRATION_LEDGER.log` | 34 个 Migration 文件 SHA 核验 |
| `FINAL_CHANGED_API_ESLINT.log` | E 阶段变更 API 文件 ESLint 输出，0 error |
| `FINAL_FULL_LINT.log` | 全仓 lint 历史债务，FAIL，不作为 E 新增失败 |
| `FINAL_FULL_FORMAT_CHECK.log` | 全仓格式历史债务，FAIL，不作为 E 新增失败 |
| `FINAL_VERIFY_BASELINE.log` | baseline manifest missing 的真实输出 |

## 关键源文件

- `infrastructure/db/0027_mock_order_binding.sql`
- `infrastructure/db/0027_mock_order_binding.down.sql`
- `apps/api/src/order-binding/*`
- `apps/api/src/financial-ledger/adapters/order-settlement-ledger.adapter.ts`
- `apps/api/src/financial-ledger/ports/settlement-transaction.port.ts`
- `apps/api/src/refund/*`
- `apps/api/src/order/order.dto.ts`
- `apps/api/src/order/order.service.ts`
- `apps/api/src/app.module.ts`
- `apps/web/src/lib/order-api.ts`
- `apps/web/src/lib/auth-api.ts`
- `apps/web/src/lib/platform-api.ts`
- `apps/web/src/app/order/[orderNo]/page.tsx`
- `apps/web/src/app/dashboard/refunds/page.tsx`
- `apps/web/src/app/platform/refunds/page.tsx`

## 结论边界

本索引只列出证据位置，不替代最终报告结论。所有状态必须以 `FINAL_DELIVERY_REPORT.md` 和各专项报告的分层结论为准。
