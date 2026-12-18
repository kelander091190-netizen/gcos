# 交付 1 — 实际代码变更清单

## 新增文件（5）
- `apps/api/src/financial-ledger/governance/finance-export.ts`
- `apps/api/src/financial-ledger/governance/finance-export.service.ts`
- `apps/api/src/financial-ledger/governance/finance-export.test.ts`
- `apps/api/src/financial-ledger/governance/finance-export.service.test.ts`
- `apps/api/src/financial-ledger/governance/finance-export.controller.test.ts`

## 修改文件（2）
- `apps/api/src/financial-ledger/governance/finance-governance.controller.ts`（注入导出服务 + 新增导出端点 + BadRequestException）
- `apps/api/src/financial-ledger/governance/finance-governance.module.ts`（导入 FinancialObservationModule + 注册/导出 FinanceExportService）

## 未改动
- 无数据库表/Migration 变更；未执行 0028/0042/0043/0067/0068；未改冻结文件；未改 main。