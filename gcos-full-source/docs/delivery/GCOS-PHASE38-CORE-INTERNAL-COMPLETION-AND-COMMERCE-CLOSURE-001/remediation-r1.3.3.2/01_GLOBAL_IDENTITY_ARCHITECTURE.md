# R1.3.3.2 — Global Identity Architecture

## Identity classes

| Class | Subject | Trust anchor | DB helper |
|---|---|---|---|
| Merchant | Tenant + User | Server-signed Tenant Assertion + membership | `gcos_trusted_tenant_id()` / `gcos_trusted_user_id()` |
| Buyer | Buyer User (`guest_<ULID>`) | Server-signed Buyer Assertion (purpose `ops`) | `gcos_trusted_buyer_id()` |
| Platform | Platform Actor | Privileged session role + dual platform GUCs | `gcos_trusted_platform_actor_id()` |
| Worker | Service identity | Dedicated role / capability, never a forged user GUC | Role whitelist in trusted helpers |
| Anonymous | Public resource | Public policy only, no private row | n/a |

## Lifecycle

1. **Issue** — only after server-side authentication/resolution. Merchant: `withTenant()` / `withAuthenticatedTenant()` via `issueTenantAssertion()`. Buyer: `applyBuyerAssertionContext()` via `issueBuyerAssertion()`; actor comes from `BuyerSessionGuard`, never a DTO. Platform: privileged session role, not a client-asserted flag.
2. **Transport** — `app.tenant_id`, `app.user_id`, `app.buyer_ref`, `app.platform_ops_scope`, `app.platform_actor_id` are USERSET GUCs and are treated as **untrusted transport only**. Assertions travel in `app.tenant_assertion` / `app.buyer_assertion`.
3. **Verify** — SECURITY DEFINER verifiers owned by NOLOGIN/NOSUPERUSER/NOBYPASSRLS roles; fixed `search_path`; HMAC-SHA256, 13-digit expiry, nonce; 32-byte secrets readable only by the verifier owner.
4. **Authorize** — RLS policies call trusted helpers. A raw GUC alone can never satisfy a private-row branch.
5. **Revoke / clean** — 60s TTL; session logout or account disable removes the server-side principal; `SET LOCAL` is always inside `BEGIN`; `COMMIT`/`ROLLBACK` plus `client.release()` prevent pool leakage.

## Explicitly forbidden combinations

- Tenant Assertion used as Buyer Assertion (and vice versa).
- `app.user_id` or `app.buyer_ref` alone used as buyer identity.
- `app.tenant_id` alone used as merchant identity.
- Ordinary `gcos_app` setting platform GUCs to gain platform access (BUY-014 proved and fixed).
- Worker obtaining cross-tenant rights by forging merchant context.

All five boundaries are covered by real PG16 tests in `10_PG16_SECURITY_TESTS.md`.
