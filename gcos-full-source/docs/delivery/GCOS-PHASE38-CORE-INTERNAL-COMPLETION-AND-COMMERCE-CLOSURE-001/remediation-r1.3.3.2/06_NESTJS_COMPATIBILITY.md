# R1.3.3.2 — NestJS Compatibility

- Real `TestingModule` assembly is retained from R1.3.3.1; no test was replaced by direct `new Service()`.
- Retained suite on the 0077 database: R1.3.3 global RLS attacks + R1.3.3.1 NestJS call chain = **33/33 PASS** (`evidence/prior_security_regression_r1_3_3_2.log`).
- Full API suite: 263 files passed / 29 skipped, 2,288 tests passed / 273 skipped, 0 failed (`evidence/api_full_test_r1_3_3_2.log`). SKIP is reported separately and not counted as PASS.
- Web: 26 files / 344 tests PASS. Worker: 6 files / 22 tests PASS.
- Shared 81 tests, Contracts 76 tests, Scan-core no test files (exit 0).

No DI token, controller signature or business assertion was weakened to make tests pass. The only production source changes are the buyer assertion issuer and the three ops persistence context call sites.
