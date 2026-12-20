# 06 — Commerce and Worker Regression (R1.3.3)

Task: `GCOS-PHASE38-R1.3.3-GLOBAL-TENANT-RLS-TRUST-AND-ISOLATION-CLOSURE-001`

All runs on the isolated R1.3.3 PG16 DB with 0076 applied and the test assertion
secret injected. Logs are in `evidence/`.

## 1. Results summary

| Suite | Result | Log |
|---|---|---|
| Merchant quota R1.3.1 + QuotaExpiryWorker (merchant + expiry) | 59 passed (5 files) | `r1_3_3_commerce_worker_regression.log` |
| Real MediaDistributionWorker E2E | 16 passed | `r1_3_3_media_verbose.log` |
| MediaModule/UnifiedModule NestJS integration | 12 passed | `r1_3_3_media_module_idempotency.log` |
| FILE-006/OPS-006 capacity & abuse protection | 4 passed | `r1_3_3_media_module_idempotency.log` |
| R1.2 quota idempotency + expiry | 6 passed | `r1_3_3_quota_idempotency.log` |
| Protection regression (8 files) | 84 passed | `r1_3_3_protection_regression_84.log` |
| Tenant context + R1.3.2 isolation/attack | 31 passed | `r1_3_3_nestjs_context_regression.log` |
| Global RLS attack SEC-001..024 | 24 passed | `global_rls_attack_r1_3_3.log` |
| Worker unit tests | 22 passed | `r1_3_3_worker_test.log` |

## 2. Notes on SKIP accounting

The idempotency suite is gated by `SUB_RENEW_PG16_TEST_URL`; in the default run it is
`describe.skip` (6 skipped). Per the task rule "SKIP does not count as PASS", it was
re-run explicitly with the isolated PG16 URL and the assertion secret and passed 6/6
(`r1_3_3_quota_idempotency.log`). The first attempt failed only because the URL lacked
a password (SCRAM client password must be a string); this was a harness configuration
error, not a product failure, and was corrected in the recorded passing run.

The API full run reports 273 skipped tests / 29 skipped files; these are the PG/MinIO/
Redis-gated integration suites that require explicit environment variables. The
security-critical subset among them (idempotency, protection regression, media E2E,
context isolation, global attack) was each run explicitly with the correct environment
and passed, as tabulated above. No security assertion was converted to SKIP.

## 3. Conclusion

Switching 0076 to trusted identity did not break merchant quota, media metering, file
metering, worker, or platform flows. All retained R1.3.1/R1.3.2 suites pass with the
same counts as their baseline. `INTERNAL_COMMERCE_GATE: PASS`.
