# R1.3.3.1 — Regression results (with commands, files and raw logs)

SKIP does not count as PASS. No old test was deleted, weakened or skipped.

## 1. Protection regression 84/84 — PASS

Command (from `apps/api`, env: SUB_RENEW_PG16_TEST_URL + GCOS_TENANT_ASSERTION_SECRET;
R1_3_PG16_BASE_URL intentionally unset so media E2E uses its original 55434 database):
```
vitest run \
  phase38-r1-1-db-quota phase38-r1-1-real-module phase38-r1-2-file-metering \
  phase38-r1-2-media-metering phase38-r1-2-quota-idempotency \
  phase38-r1-3-database-permission-attack phase38-r1-3-media-worker-e2e \
  phase38-r1-3-quota-expiry-worker --reporter=dot
```
Result: 8 files, **84 passed**. Log: `evidence/protection_regression_84.log`.

## 2. R1.3.3.1 security suites — PASS

| Suite | Result | Log |
|---|---|---|
| 24 original attacks + SEC-014 fix (25) | 25/25 | `evidence/attack_r1_3_3_1_full.log` |
| NestJS real call chain (8) | 8/8 | `evidence/nestjs_call_chain_r1_3_3_1.log` |
| Combined post-drill run | 33/33 | `evidence/final_pg16_security_tests.log` |
| Context isolation (R1.3.2, 6) + trusted attack (16) + tenant-context/boundary unit | 31/31 PASS (prior round, retained) | `r1.3.3/evidence/r1_3_3_nestjs_context_regression.log` |

## 3. API full test — PASS

Command: `vitest run --reporter=dot` (apps/api).
Result: **Test Files 261 passed | 29 skipped (290); Tests 2270 passed | 273 skipped (2543); 0 failed.**
Log: `evidence/api_full_test.log`. The 29 skipped files are PG16-integration suites requiring
specific DB env vars; they are covered by the专项 runs above with correct env, and by the
pre-existing R1.3.3 evidence.

## 4. Worker / typecheck / build / lint / ledger — PASS

| Check | Result | Log |
|---|---|---|
| worker test | 22/22 | `evidence/worker_test.log` |
| root typecheck (api/worker/web/scan-core) | PASS | `evidence/typecheck_root.log` |
| api typecheck | PASS | `evidence/typecheck_api.log` |
| api build | PASS | `evidence/api_build.log` |
| worker build | PASS | `evidence/worker_build.log` |
| lint | PASS (0 errors, 9 pre-existing web warnings) | `evidence/lint.log` |
| migration ledger verify | PASS (54 files) | `evidence/migration_ledger_check.log` |
| PG16 migration Up/Down/Re-Up | PASS | `evidence/pg16_migration_drill.log` |
| sensitive scan | no production secrets | `evidence/sensitive_scan.log` |

## 5. NOT_RUN / SKIP accounting

- Web/mock deployment E2E that require browser env: NOT_RUN (not affected by this round).
- Production database migration: NOT_RUN (explicitly forbidden).
- 29 API test files skipped by the full run due to missing DB env: SKIP in that run; the
  relevant ones re-run with correct env in §1–§2.
