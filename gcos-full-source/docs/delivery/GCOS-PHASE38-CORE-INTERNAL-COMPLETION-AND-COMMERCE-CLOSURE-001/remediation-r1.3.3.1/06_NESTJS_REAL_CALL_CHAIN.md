# R1.3.3.1 — NestJS real call chain (TestingModule)

## 1. File

`apps/api/src/unified/phase38-r1-3-3-1-nestjs-call-chain.integration.test.ts` (new this round).

Uses `Test.createTestingModule({ providers: [DatabaseQuotaRepository,
{provide: DATABASE_POOL, useValue: appPool}, {provide: PLATFORM_DATABASE_POOL, useValue: platformPool}] }).compile()`
and `moduleRef.init()` — real NestJS DI, not a hand-built object graph.

## 2. Verified chain

`TestingModule DI → DATABASE_POOL (gcos_app) → withTenant() → issueTenantAssertion (0075)
→ set_config GUCs (SET LOCAL) → PG16 RLS → gcos_trusted_tenant_id()/membership_ok (0076)
→ repository visibility / data mutation.`

## 3. Cases (8/8 PASS)

| Case | What it proves | Result |
|---|---|---|
| CHAIN-01 | Real providers resolve via explicit DI tokens; repo has DB + expiry pools | PASS |
| CHAIN-02 | gcos_app connection role, `rolbypassrls = false` | PASS |
| CHAIN-03 | withTenant issues `v1\|` assertion; trusted id = tenant; own row visible | PASS |
| CHAIN-04 | forged tenant GUC + cleared assertion → 0 rows | PASS |
| CHAIN-05 | `withAuthenticatedTenant` rejects null/bad tenant/bad user; good principal works | PASS |
| CHAIN-06 | after ROLLBACK all three GUCs revert (empty/NULL); no leak | PASS |
| CHAIN-07 | concurrent A/B on same pool → each sees only its own row | PASS |
| CHAIN-08 | exception rolls back and releases; next request clean | PASS |

## 4. Logs

`evidence/nestjs_call_chain_r1_3_3_1.log` (8/8) and the post-drill combined run
`evidence/final_pg16_security_tests.log` (33/33).
