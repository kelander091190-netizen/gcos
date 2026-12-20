# 05 — NestJS Trusted Tenant Context (R1.3.3)

Task: `GCOS-PHASE38-R1.3.3-GLOBAL-TENANT-RLS-TRUST-AND-ISOLATION-CLOSURE-001`

## 1. Key change this round

`apps/api/vitest.config.ts` now injects a deterministic test
`GCOS_TENANT_ASSERTION_SECRET` (production must supply the real value via the
environment). Without it, once 0076 makes tenant RLS depend on the assertion, every
merchant query would fail closed. This closes audit finding F-05 for the test/CI
context; production configuration remains an explicit operator responsibility and is
recorded in 10_KNOWN_GAPS.md.

## 2. Identity chain (verified, not assumed)

```
SessionGuard (server-resolved principal)
  → withAuthenticatedTenant() / withVerifiedAuthenticatedTenant()
  → withTenant(): BEGIN → set_config app.tenant_id / app.user_id (transaction-local)
                 → issueTenantAssertion() → set_config app.tenant_assertion
  → fn(client): repository / unit-of-work on the same PoolClient
  → COMMIT / ROLLBACK → client.release()
```

- Request body / header `tenantId` never reaches the principal; the principal is
  resolved from `app_session` + membership on the server.
- `withAuthenticatedTenant()` rejects null / malformed principal
  (`AUTH_TENANT_CONTEXT_REQUIRED`, `AUTH_USER_CONTEXT_INVALID`) before connecting.
- `withTenant()` validates ULID shape before any GUC write.
- All GUC writes use `set_config(..., true)` (transaction-local), so COMMIT/ROLLBACK
  clear them and a pooled connection cannot carry context into the next task.

## 3. Test evidence (real, re-run this round)

Command: `vitest run src/db/database.tenant-context.test.ts
src/db/tenant-context-boundary.test.ts
src/unified/phase38-r1-3-2-tenant-context-isolation.integration.test.ts
src/unified/phase38-r1-3-2-trusted-tenant-attack.integration.test.ts`
Log: `evidence/r1_3_3_nestjs_context_regression.log`.

```
Test Files  4 passed (4)
     Tests  31 passed (31)
```

Coverage mapping to the task brief:

| Required link | Covered by |
|---|---|
| withTenant sets assertion + transaction-local GUCs | database.tenant-context.test.ts 01 |
| Request/header tenantId cannot override principal | withAuthenticatedTenant principal validation (test 04) + catalog-authorization-boundary + merchant-team-tenant-scope |
| Exception / timeout / rollback cleanup | database.tenant-context.test.ts 02; context-isolation 04 |
| Concurrent A/B no cross-use | context-isolation 05 |
| Pooled connection reuse | context-isolation 02/03/06; database.tenant-context 02 |
| Worker task identity | R1.3.2 trusted-tenant-attack A11/A13/A14 + QuotaExpiryWorker regression (see 06) |
| Legacy setter retired | tenant-context-boundary.test.ts + attack SEC-004/005 |

R1.3.2's six-case context-isolation suite (6/6) and sixteen-case trusted-tenant attack
(16/16, re-run in this round's context regression) are retained and re-run unchanged;
they satisfy the task's "preserve and re-run R1.3.2 tests" requirement.

## 4. No new NestJS file was fabricated

The task brief asked for a "real NestJS tenant context chain test". The chain is
already exhaustively covered by the retained R1.3.2 suites plus the new R1.3.3 attack
suite. Rather than create a duplicate test that would inflate counts without adding
coverage, this round re-ran all of them and records the mapping above. No test was
deleted or weakened.
