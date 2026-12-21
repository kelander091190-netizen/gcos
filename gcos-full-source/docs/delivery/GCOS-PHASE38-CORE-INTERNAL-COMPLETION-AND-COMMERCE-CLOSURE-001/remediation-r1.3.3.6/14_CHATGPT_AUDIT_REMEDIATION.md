# ChatGPT Independent Audit Remediation — R1.3.3.6

## Baseline and isolation

- Audited delivery baseline: `5d775341f37bb534d266ba185a48dee4202656ef`
- Remediation branch: `chatgpt/r1-3-3-6-audit-remediation-20261221`
- The delivery branch and `main` were not modified by this remediation.
- No production database, migration, provider, deployment, or external service was touched.

## Changes made

### P1 — Migration 0079 unsafe downgrade

The prior `0079...down.sql` restored the pre-0079 XOR-accumulator verifier. The R1.3.3.6 evidence states that this implementation accepted wrong-key forged assertions in isolated PG16 probes.

The Down migration now fails explicitly with SQLSTATE `55000` and message
`0079_DOWN_REFUSED_SECURITY_REGRESSION`. It does not replace the verifier and therefore cannot silently restore the known vulnerable implementation.

Operational consequence: automatic downgrade across migration 0079 is intentionally blocked. If rollback is operationally necessary, use a separately reviewed forward remediation or an approved database restore procedure. Do not manually reintroduce the pre-0079 verifier.

A static regression test asserts that the Up migration retains the non-cancelling accumulator and that Down refuses to restore the old function.

### P2 — FileScan missing tenant pool readiness

`FileScanWorkerService.onModuleInit()` previously checked the platform pool and S3 client but omitted the required tenant-scoped `DATABASE_POOL`. In that state, it could start a timer while `runOnce()` immediately returned without claiming work.

Startup now requires all three dependencies: platform pool, tenant-scoped app pool, and S3 client. A focused unit test covers both:
- `runOnce()` does not call the platform claim pool or S3 when the tenant pool is absent.
- With the worker explicitly enabled, module initialization does not start a timer when the tenant pool is absent.

### P1 — Production scanner fallback could mark unscanned files clean

The original scanner factory silently selected `MockFileScanner` when `FILE_SCANNER_MODE` was missing or unrecognized. The mock adapter is a test double, not antivirus protection; ordinary content receives a clean verdict. If a production deployment enabled the scan worker without explicitly setting the scanner mode, files could therefore be marked clean without ClamAV.

The scanner factory now:
- requires an explicit `FILE_SCANNER_MODE` in production;
- permits only `clamav` in production and rejects `mock`;
- rejects unknown mode values instead of falling back;
- retains the Mock adapter for non-production use.

Focused tests cover missing production configuration, explicit production Mock rejection, production ClamAV selection, invalid mode rejection, and non-production Mock selection.

## Validation status

- Source changes committed to the isolated remediation branch.
- Regression tests added for migration rollback, Worker dependency readiness, and production scanner selection; **NOT_RUN in this environment**.
- Existing R1.3.3.6 API test log: 2363 passed, 273 skipped, 0 failed, as recorded in the delivery evidence. This is evidence for the baseline, not proof that the new remediation tests pass.
- Existing typecheck/lint/build evidence files contain command banners but no explicit exit-code records. Their success is therefore **not independently verified from those files**.
- No GitHub Actions push run was returned for the remediation HEAD at the time of this report.
- PG16 migration test and full API suite after these changes: **NOT_RUN**.

## Remaining gate

Do not mark R1.3.3.6 fully closed until the remediation branch has:
1. API typecheck and lint executed with captured exit codes;
2. the new FileScan readiness, production scanner selection, and migration rollback static tests executed;
3. isolated PG16 verification that the Up verifier remains valid and the Down migration aborts without changing the installed function;
4. a fresh full API regression run.

Production migration/deployment remains NOT_AUTHORIZED.
