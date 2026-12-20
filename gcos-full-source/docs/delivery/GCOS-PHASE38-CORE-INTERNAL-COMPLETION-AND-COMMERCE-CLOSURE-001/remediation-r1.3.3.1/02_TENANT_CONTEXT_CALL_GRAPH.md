# R1.3.3.1 — Tenant context full call graph

## 1. Definitions (source of truth)

| Symbol | File | Role |
|---|---|---|
| `withTenant(pool, {tenantId?,userId?}, fn)` | `apps/api/src/db/database.module.ts` | BEGIN → `set_config(app.tenant_id / app.user_id, true)` → issue tenant assertion (0075) into `app.tenant_assertion` → fn → COMMIT/ROLLBACK → `client.release()` |
| `withAuthenticatedTenant(pool, principal, fn)` | `apps/api/src/db/database.module.ts` | Validates server-resolved principal (ULID) then delegates to `withTenant` |
| `withVerifiedTenant` / `withVerifiedAuthenticatedTenant` | `apps/api/src/db/tenant-context-boundary.ts` | Legacy 0067 setter path + seal + assertion; **no production callers** (tests only) |
| `TENANT_CONTEXT_SET_SQL` | `apps/api/src/db/tenant-context-boundary.ts` | `SELECT public.gcos_internal_set_tenant_context($1,$2)`; only used by `withVerifiedTenant` (tests) |
| `gcos_trusted_tenant_id()` / `gcos_trusted_user_id()` | `infrastructure/db/0076_*.sql` | SECURITY DEFINER trusted identity; gcos_app requires valid HMAC + membership |
| `gcos_r1_3_3_membership_ok()` | `infrastructure/db/0076_*.sql` | SECURITY DEFINER membership check (definer-internal only) |
| `issueTenantAssertion()` | `apps/api/src/db/tenant-assertion.ts` | `v1\|tenant\|user\|expiry\|nonce.HMAC-SHA256(payload, 32-byte key)` |

Cleanup: `SET LOCAL` (`set_config(..., true)`) is transaction-scoped; COMMIT/ROLLBACK reverts
all three GUCs (verified CHAIN-06: tenant/user/assertion become empty/NULL after ROLLBACK).
`client.release()` returns the connection to the pool with no residual context.

## 2. Call-site inventory (production, non-test)

`withTenant(` has **193** production call sites across ~50 service/repository files. They are
grouped by business module; the full per-file list is reproducible with:
```
grep -rn --include="*.ts" "withTenant(" apps/api/src | grep -v "\.test\.ts"
```

| Business module | Representative files (call count) | tenantId source | userId source | Assertion source | DB connection | Context init / cleanup | Current result |
|---|---|---|---|---|---|---|---|
| Auth / guards | `auth/session.guard.ts` (1), `auth/merchant-role.guard.ts` (3), `auth/auth.service.ts` (3) | SessionGuard-derived from session membership (not headers/body) | session user_id | server `withTenant` | Pool → tx client | BEGIN+set_config+assertion / COMMIT+release | PASS |
| Merchant | `merchant/onboarding.service.ts` (10), `merchant/merchant-team.service.ts` (10), `merchant/merchant.service.ts` (4), `merchant/merchant-operations.service.ts` (4) | authenticated principal (`req.auth`) | authenticated principal | server `withTenant` | Pool → tx | same | PASS |
| Product / catalog | `product/product.service.ts` (5), `product/catalog-authorization-boundary` | authenticated `req.auth.tenantId` | req.auth.userId | server | Pool → tx | same | PASS |
| Order / settlement / fulfillment | `order/order.service.ts` (12), `settlement/settlement-center.service.ts` (4), `fulfillment/postgres-fulfillment.repository.ts` (8), `order-binding/postgres-order-binding.repository.ts` (1) | authenticated principal | authenticated principal | server | Pool → tx | same | PASS |
| Cart | `cart/cart.postgres.ts` (6), `cart/cart.module.ts` (1) | authenticated principal | authenticated principal | server | Pool → tx | same | PASS |
| Files | `files/file.service.ts` (10), `files/file-scan.worker.ts` (1) | service principal / `row.tenant_id` (DB-owned) | principal / **none (platform role)** | server | Pool → tx; worker uses `PLATFORM_DATABASE_POOL` (`gcos_platform_app`) | same | PASS (see §3) |
| Website / templates | `website/website.service.ts` (22), `website/template.service.ts` (6), `website/public-website.service.ts` (2) | site tenant / authenticated principal | principal | server | Pool → tx | same | PASS |
| Unified metering / quota | `unified/business-metering.bridge.ts` (2), `unified/metered-business-executor.ts` (1), `unified/db-quota-enforcement.service.ts` (2), `unified/postgres-unified.repository.ts` (7) | authenticated business ctx `ctx.tenantId` | `ctx.userId` (except tenant-only repository reads — see §4) | server | Pool → tx | same | PASS with gap (§4) |
| Buyer | `buyer/buyer-cart-orchestration.service.ts` (2), `buyer/buyer-checkout.service.ts` (2), `buyer/buyer-order.service.ts` (1), etc. | buyer principal (guest/session) | buyer principal | server | Pool → tx | same | PASS (buyer boundary gap separate — see 07) |
| Financial ledger | `financial-ledger/adapters/postgres-ledger.store.ts` (1), `order-settlement-ledger.adapter.ts` (1), `quote-evidence.provider.ts` (1) | authenticated principal | principal | server | Pool → tx | same | PASS |
| Platform ops | `platform/platform-operations.service.ts` (1) | platform-scoped | platform actor | server / platform role | `PLATFORM_DATABASE_POOL` | same | PASS |

## 3. Task-book special checks

1. **Old setter still called after 0076 disabled it?** `gcos_internal_set_tenant_context`
   appears only in `tenant-context-boundary.ts` (production `withVerifiedTenant`, which has
   **zero business callers**) and in the attack tests that assert it is rejected
   (`SEC-004/005`: SQLSTATE 42501 `TENANT_CONTEXT_LEGACY_SETTER_DISABLED`). No business path uses it.
2. **Tenant-only calls (no userId)?** Yes — see §4 (compatibility gap).
3. **Client-supplied tenantId/userId used to sign assertion?** None found. All `withTenant`
   call sites derive identity from `req.auth` / session membership / DB-owned row values.
   `SessionGuard` sources `tenant_id` from session membership (PRD TEN-002); `MerchantRoleGuard`
   sources from `req.auth`, never headers/query/body. `withAuthenticatedTenant` rejects absent
   or malformed principals (CHAIN-05).
4. **Async tasks reuse merchant context?** Worker paths use `PLATFORM_DATABASE_POOL`
   (`gcos_platform_app`) or DB-derived `row.tenant_id`; no merchant assertion reuse.
5. **Pool reuse residual context?** No — SET LOCAL + release; CHAIN-06 and SEC-018/020 verify.
6. **Rollback cleanup?** No residual; CHAIN-06/08 and SEC-020 verify.

## 4. Application compatibility gap found (tenant-only assertion)

`PostgresSubscriptionRepository.get/create()` (`unified/postgres-unified.repository.ts`)
calls `withTenant(this.pool, { tenantId })` with **no userId**. Under 0076,
`gcos_trusted_tenant_id()` requires a non-null user plus membership, so a valid tenant-only
assertion resolves to NULL and all tenant RLS fail closed. Consequence: on a 0076-applied
database, the media metering subscription read returns "No subscription for this tenant".
This was confirmed by running the media E2E suite against the 0076 database (15 failures),
while the same suite passes 16/16 on the pre-0076 database (55434).

This is an **availability/compatibility** issue, not a forgery path: the assertion is still
server-signed and unforgeable; gcos_app cannot manufacture a tenant-only assertion. It is
recorded in `03_APPLICATION_COMPATIBILITY.md` and `10_KNOWN_GAPS.md` and is NOT fixed in this
round because fixing it requires either changing the core 0076 identity semantics (forbidden:
would weaken SEC-014) or reworking repository interfaces (architecture change beyond scope).

## 5. NestJS real TestingModule verification

`phase38-r1-3-3-1-nestjs-call-chain.integration.test.ts` uses `Test.createTestingModule`
with real providers (`DatabaseQuotaRepository`, `DATABASE_POOL`, `PLATFORM_DATABASE_POOL`)
and verifies CHAIN-01..08 (DI tokens, role attributes, assertion issuance, forged GUC,
principal override rejection, rollback cleanup, concurrent A/B, exception path): **8/8 PASS**.
