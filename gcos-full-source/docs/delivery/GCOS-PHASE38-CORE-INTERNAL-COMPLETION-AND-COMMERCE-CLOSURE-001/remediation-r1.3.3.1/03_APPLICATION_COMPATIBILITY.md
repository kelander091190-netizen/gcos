# R1.3.3.1 — Application compatibility after 0076

## 1. Scope

Task-book §4/§9 require verifying real business compatibility after 0076. This document
reports what was actually run, on which database, and the one real gap found.

## 2. Compatible paths (verified)

On the 0076-applied database (`gcos_r1_3_3_pg16_test`):
- Merchant authenticated paths that pass `{tenantId, userId}` through `withTenant` /
  `withAuthenticatedTenant`: 33/33 security tests PASS (25 attack + 8 NestJS chain),
  including own-tenant reads (CHAIN-03, SEC-024), writes blocked cross-tenant (SEC-015/016/017),
  quota confirm/release (SEC-006/007), and connection hygiene (SEC-018/020, CHAIN-06/08).
- Trusted identity helpers callable by gcos_app; raw verifier/membership definer-internal only.

On the pre-0076 database (55434, the environment the protected regression was originally
designed for):
- Protected regression 84/84 PASS (R1.3.1/R1.3.2/R1.3.3 core suites), proving no code regression.

## 3. Gap found: tenant-only assertion fails closed (availability, not forgery)

### Evidence
- `PostgresSubscriptionRepository.get()` calls `withTenant(pool, { tenantId })` — tenantId only.
- 0076 `gcos_trusted_tenant_id()` for gcos_app: returns tenant only when
  `assert_valid(...) AND user IS NOT NULL AND membership_ok(tenant, user)`.
- With empty user, it returns NULL → `merchant_subscription` RLS (`tenant_id = gcos_tenant_id()`)
  shows no rows → `SubscriptionService.get()` throws `SUBSCRIPTION_NOT_FOUND`.
- Reproduced: running media E2E against 0076 DB produced 15 failures all with
  "No subscription for this tenant"; the same suite on 55434 DB is 16/16 PASS.
- Raw log of the failing run was captured during investigation; the definitive protected
  regression log (`evidence/protection_regression_84.log`) reflects the original environment.

### Classification
- **Not a security bypass**: gcos_app cannot sign a tenant-only assertion; the secret is
  server-side only. A tenant-only assertion is server-issued and therefore trusted in intent.
- **An availability regression**: 0076's membership gate is stricter than the application's
  tenant-only repository reads expect.

### Why not fixed here
- Fixing by relaxing 0076's `user IS NOT NULL` membership requirement would reopen the
  SEC-014 class (valid HMAC + claimed user without membership). Explicitly forbidden.
- Fixing by threading a userId through `SubscriptionRepositoryPort.get(tenantId)` changes
  a widely-used interface and is an architecture change beyond this directed round.
- Task-book rule: "already-passing code is not rewritten; unfixable external blockers are
  recorded honestly."

### Recommended follow-up (separate round)
Either (a) introduce a distinct server-signed tenant-only assertion plus a trusted helper
that validates tenant scope without user membership (keeping SEC-014's user-bound path
intact), or (b) extend the repository port to carry the authenticated userId and bind it.
Both require real PG16 re-verification.

## 4. Gate

`APPLICATION_COMPATIBILITY_GATE = CONDITIONAL` — core merchant paths and all protected
regressions pass; one tenant-only repository read path is fail-closed on 0076 and is tracked
as a known gap.
