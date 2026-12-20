# 08 — Engineering Regression (R1.3.3)

Task: `GCOS-PHASE38-R1.3.3-GLOBAL-TENANT-RLS-TRUST-AND-ISOLATION-CLOSURE-001`

Status is reported per the task's PASS / FAIL / SKIP / NOT_RUN rule. SKIP is never
counted as PASS.

| Check | Status | Result | Evidence log |
|---|---|---|---|
| API full test suite | PASS | 260 files passed, 2261 tests passed; 29 files / 273 tests SKIP (env-gated integration), 0 fail | `r1_3_3_api_full_test.log` |
| Worker unit tests | PASS | 6 files, 22 tests | `r1_3_3_worker_test.log` |
| API typecheck | PASS | 0 errors | `r1_3_3_typecheck.log` |
| Root typecheck (api/worker/web/scan-core) | PASS | all packages done | `r1_3_3_root_typecheck.log` |
| API build | PASS | nest build ok | `r1_3_3_api_build.log` |
| Worker build | PASS | tsc ok | `r1_3_3_worker_build.log` |
| Lint | PASS | 0 errors; 9 pre-existing web warnings unrelated to this round | `r1_3_3_lint.log` |
| PG16 migration drill Up/Down/Re-Up | PASS | all steps exit 0 | `pg16_r1_3_3_migration_drill.log` |
| PG16 global RLS attack SEC-001..024 | PASS | 24/24 | `global_rls_attack_r1_3_3.log` |
| NestJS context isolation + R1.3.2 attack | PASS | 31/31 | `r1_3_3_nestjs_context_regression.log` |
| Protection regression (8 files) | PASS | 84/84 | `r1_3_3_protection_regression_84.log` |
| Commerce / worker regression | PASS | see 06 | `r1_3_3_commerce_worker_regression.log` |
| Sensitive-information scan | PASS | no production secret hardcoded; only test-only values, all pre-existing convention | `r1_3_3_sensitive_scan_raw.txt` |
| Migration ledger verifier | PASS | 54 files verified OK | (R1.3.2 evidence, unchanged) |
| Web tests | NOT_RUN | no web code changed this round; root typecheck/build cover web | `r1_3_3_root_typecheck.log` |

## 1. Fixes made during engineering regression

- Removed an unused `issueTenantAssertion` import in the new attack test that made
  `tsc --noEmit` fail (TS6133). Re-ran typecheck and build to PASS.
- No product logic was changed to make tests pass; the only product-adjacent change
  was injecting the test assertion secret into `vitest.config.ts` (required for the
  new fail-closed identity model).

## 2. Sensitive-information scan detail

All secret-like matches in the changed files are test-environment values:
- `lead_admin_pw_2026` / `lead_e2e_pw_2026` / `lead_plat_pw_2026` — isolated PG16 test
  container passwords (convention since R1.3.2).
- `f81f4606...` — deterministic test HMAC key, used only in test/CI and the drill;
  production reads `GCOS_TENANT_ASSERTION_SECRET` from the environment.
- `RATE_LIMIT_KEY_SECRET` test value — pre-existing.
No real production credential, token, or private key was found in the changes.
