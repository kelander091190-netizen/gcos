# R1.3.3.1 — Real PG16 attack tests

## 1. Environment

- PostgreSQL **16.6** (Debian 16.6-1.pgdg120+1), container `gcos-r1-3-1-pg16`, port 55436.
- Database `gcos_r1_3_3_pg16_test`, 0076 applied and Re-Up'd by
  `scripts/r1_3_3_pg16_migration_drill.sh` (status=PASS this round).
- Business and attack paths run as ordinary `gcos_app` (NOBYPASSRLS, not superuser).
  `migadmin` pool is used only for seeding and final-state assertions.
- Test secret injected via `GCOS_TENANT_ASSERTION_SECRET`.

## 2. Commands

```
# original 24 + SEC-014 fix (25 total)
vitest run src/unified/phase38-r1-3-3-global-rls-attack.integration.test.ts --reporter=verbose

# NestJS real call chain (8)
vitest run src/unified/phase38-r1-3-3-1-nestjs-call-chain.integration.test.ts --reporter=verbose

# final combined run after migration drill
vitest run <attack> <call-chain> --reporter=dot
```
Raw logs: `evidence/attack_r1_3_3_1_full.log`, `evidence/nestjs_call_chain_r1_3_3_1.log`,
`evidence/final_pg16_security_tests.log`.

## 3. Results

| Suite | Result |
|---|---|
| Original SEC-001..024 (SEC-014 preserved as legacy + SEC-014-MEMBER added) | 25/25 PASS |
| NestJS real call chain CHAIN-01..08 | 8/8 PASS |
| Final combined post-drill run | 33/33 PASS |

## 4. Task-book 16 attack classes → coverage mapping

| # | Required attack | Covering test(s) | Result |
|---|---|---|---|
| 1 | Forge tenant GUC | SEC-001/002/003 | PASS |
| 2 | Forge user GUC | SEC-008 | PASS |
| 3 | Valid signature, wrong membership | SEC-014-MEMBER | PASS |
| 4 | Expired assertion | SEC-012 | PASS |
| 5 | Invalid HMAC | SEC-013 | PASS |
| 6 | Forge platform identity | SEC-009/010 | PASS |
| 7 | Direct cross-tenant SELECT | SEC-001/011 | PASS |
| 8 | Direct cross-tenant INSERT | SEC-016 | PASS |
| 9 | Direct cross-tenant UPDATE | SEC-015 | PASS |
| 10 | Direct cross-tenant DELETE | SEC-017 | PASS |
| 11 | Quota confirm/release cross-tenant | SEC-006/007 | PASS |
| 12 | Connection-pool reuse | SEC-018 | PASS |
| 13 | SAVEPOINT nested tx | SEC-019 | PASS |
| 14 | Rollback then reuse | SEC-020 | PASS |
| 15 | No-context access | SEC-011 | PASS |
| 16 | Merchant calls global expire fn | SEC-022 | PASS |

Additionally SEC-023 (cannot read trusted secret table), SEC-024 (positive control),
SEC-021 (worker sequential tasks), CHAIN-05 (client principal cannot override),
CHAIN-06/08 (rollback/exception cleanup) cover task-book §2 checks.

## 5. Per-attack checks

Each attack asserts, from the real DB response: SQLSTATE (where an exception is raised),
visible rows, reservation state, `usage_event` state (SEC-002/003/006/007), transaction commit
or rollback, and post-attack connection usability (SEC-018/020/CHAIN-06/08).
Fail-closed cases (e.g. SEC-014-MEMBER) produce NULL trusted id + 0 rows with no SQL error —
this is recorded honestly rather than assigned an invented SQLSTATE.
