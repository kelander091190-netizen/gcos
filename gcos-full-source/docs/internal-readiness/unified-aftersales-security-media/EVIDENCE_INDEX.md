# EVIDENCE INDEX

本工作包证据根：`docs/internal-readiness/unified-aftersales-security-media/evidence/`

## 1. 原始日志与数据

| 证据 | 相对路径 | SHA256 | 说明 |
| --- | --- | --- | --- |
| 隔离 PG16 迁移与安全矩阵日志 | `evidence/db/unified_0056_0057_verify.log` | `ac6e06252b2bff8869bff11da9cbd8b265f80fc2f15cd0cda17b97d73ee933eb` | `START_UTC=2026-12-16T00:16:04Z`，`END_UTC=2026-12-16T00:17:04Z`，PostgreSQL 16.6，容器 `gcos-phaseE-remediation-pg16`，scratch 库 `gcos_unified_verify_001`（已 DROP），`PASS=86 FAIL=0` |
| API 全量测试日志 | `evidence/api_vitest_full.log` | `09d20d88ac950cf2fc276026bba1d54a6234276b10e2302ca70e2b420db0e917` | 181 files passed / 20 skipped；1351 tests passed / 215 skipped；`VITEST_EXIT=0` |
| API 类型检查日志 | `evidence/api_typecheck.log` | `bcb1a61798abda8d8a3a775a1373725c955f1de0a18ef7e131bc06475bdc0f16` | `TSC_EXIT=0` |
| 依赖审计原始 JSON | `evidence/pnpm_audit_unified.json` | `4571553ae6c33997b0afde6f18025b2a4b98b1ca354ba7b0c720683e3ac088ec` | `pnpm audit --json`，deps=705，critical 3 / high 18 / moderate 31 / low 6 |
| 依赖审计退出码 | `evidence/pnpm_audit_unified.exit` | （随文档生成，见 `SHA256SUMS.txt`） | `AUDIT_EXIT=1` |

## 2. 代码与迁移工件（仓库相对路径）

| 工件 | 路径 | SHA256 |
| --- | --- | --- |
| 0056 Up | `infrastructure/db/0056_phase_unified_tenant_isolation.sql` | `e5c5ff62cda9c7666e9aca89dbd1813329e0209e234dd14896a2ab5c72f15f07` |
| 0056 Down | `infrastructure/db/0056_phase_unified_tenant_isolation.down.sql` | `6077692257cb06695ee8e6f495d16fd85f814ba7d9f664c05ac204166e3081de` |
| 0057 Up | `infrastructure/db/0057_phase_unified_platform_permission_restore.sql` | `cbc483eb2e4fc128a10af6c9da8b579e9e9f8b0ac9b0b52d670ac7dc74431dcf` |
| 0057 Down | `infrastructure/db/0057_phase_unified_platform_permission_restore.down.sql` | `3db712850299ccec027f023d3050db36dbfb8607a619fe84c1bc41df96776786` |
| 隔离验证脚本 | `scripts/unified_0056_0057_db_verify.sh` | `d297e34904b2de8b76b3881afa4241a97d6ea39a083a42a65e09a2bea2b9b36a` |

## 3. 修改/新增代码清单（对照 `BASELINE_AND_REUSE_MATRIX.md` 起始 HEAD `6c6c8d3e…`）

- 迁移：`infrastructure/db/0056_*.sql`（2）、`0057_*.sql`（2）
- 脚本：`scripts/unified_0056_0057_db_verify.sh`
- API 源码：`apps/api/src/order/order.service.ts`、`apps/api/src/ops/ops-task.service.ts`、`apps/api/src/ops/dto/ops-task.dto.ts`、`apps/api/src/ops/platform-ops.controller.ts`、`apps/api/src/ops/ops.dispute.service.ts`、`apps/api/src/ops/ops.ports.ts`、`apps/api/src/ops/persistence/ops-context.ts`（新增）、`postgres-ops-store.ts`、`postgres-ops-repositories.ts`、`postgres-ops-read.store.ts`、`ops-atomic.service.ts`
- 测试：`apps/api/src/ops/ops-task.service.test.ts`（重写扩展）、`apps/api/src/ops/dto/ops-task.dto.test.ts`（新增）、`apps/api/src/ops/ops-task.permissions.test.ts`（新增）、`apps/api/src/ops/persistence/postgres-ops-read.store.test.ts`、`postgres-ops-repositories.test.ts`（未改）、`phase9-api-fault-hook.static.test.ts`、`apps/api/src/order/order-cancel.unit.test.ts`
- 文档：本目录 23 份必需文档 + `DECISION_REQUEST_MIG_LEDGER_0056_0057.md`

## 4. 冻结哈希核对

- 既有 119 个 SQL（排除 0056/0057）：`e288d18af1e249502d86df1dbb426d1ff1d5f0075905e1135fa224e20e754f16`（未变）
- 全部 123 个 SQL：`c24b52fe021718f8277de5fd5b3cdedd0b4dd98d4771e4cb12a3e575126ca47a`

## 5. 复现命令

```bash
# 隔离 PG16 验证（容器需运行 postgres:16.6）
bash scripts/unified_0056_0057_db_verify.sh 2>&1 | tee docs/internal-readiness/unified-aftersales-security-media/evidence/db/unified_0056_0057_verify.log

# API 类型检查与全量单测
cd apps/api && npx tsc --noEmit -p tsconfig.json
cd apps/api && npx vitest run

# 依赖审计
pnpm audit --json > docs/internal-readiness/unified-aftersales-security-media/evidence/pnpm_audit_unified.json
```
