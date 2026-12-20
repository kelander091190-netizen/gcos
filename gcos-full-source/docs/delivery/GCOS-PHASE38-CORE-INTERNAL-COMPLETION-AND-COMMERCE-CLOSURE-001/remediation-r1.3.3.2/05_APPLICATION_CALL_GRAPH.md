# R1.3.3.2 — Application Call Graph

## Merchant HTTP path

`HTTP Request → SessionGuard → verified principal (tenantId, userId) → withTenant/withAuthenticatedTenant → issueTenantAssertion → set_config(app.tenant_id, app.user_id, app.tenant_assertion, is_local=true) → Repository → transaction → RLS via gcos_trusted_tenant_id()/gcos_trusted_user_id() → result → COMMIT/ROLLBACK → release`

Client-supplied `tenantId`/`userId` fields never reach the assertion issuer; `withAuthenticatedTenant()` rejects missing/malformed principals.

## Buyer HTTP path

`HTTP Request → BuyerSessionGuard → req.buyer.buyerRef → buyerActor() → DisputeService → ops adapter → applyBuyerAssertionContext(client, buyerRef) → issueBuyerAssertion → set_config(app.buyer_ref, app.user_id, app.buyer_assertion) → RLS via gcos_trusted_buyer_id() → result`

The buyer ref is server-derived; `CreateDisputeDto` has no buyer field and the global ValidationPipe forbids non-whitelisted fields.

## Platform path

`privileged session role (gcos_platform_app) → platform actor + scope GUCs → gcos_trusted_platform_actor_id() → RLS platform branch`. Raw GUCs set by `gcos_app` are rejected (BUY-014).

## Worker path

`Queue Message → trusted job identity/capability → business service → withTenant(pool, {tenantId, userId}) or ops adapter → RLS → result`. No worker obtains cross-tenant rights by forging a user GUC. A dedicated worker-role hardening item remains disclosed in `13_KNOWN_GAPS.md`.

## Compatibility

53 production `withTenant(pool, { tenantId })` call sites are tenant-scoped service reads under 0077; they no longer fail closed. User-bound operations still require membership.
