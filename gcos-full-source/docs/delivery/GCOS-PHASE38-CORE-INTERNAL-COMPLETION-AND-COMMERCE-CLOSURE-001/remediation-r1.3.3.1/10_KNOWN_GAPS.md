# R1.3.3.1 — Known gaps (honest)

## GAP-1 (BLOCKER) — Buyer-to-Buyer identity forgery still open

`ops_dispute` / `ops_dispute_evidence` buyer branch (`tenant_id IS NULL`) still keys on the
caller-writable `app.user_id`. Real attack this round: ordinary `gcos_app` forging
`app.user_id = <other buyer>` read that buyer's dispute and reason. This is a Buyer-to-Buyer
boundary, not merchant tenant isolation. Requires a dedicated signed Buyer Assertion;
explicitly not fixed here (task forbids applying tenant Assertion to buyer identity).
See `07_BUYER_ASSERTION_SECURITY_GAP.md`. `INTERNAL_BUYER_SECURITY_GATE = BLOCKED`.

## GAP-2 (CONDITIONAL) — Tenant-only assertion fails closed on 0076

`PostgresSubscriptionRepository.get/create()` pass only `tenantId` to `withTenant`. Under
0076 a valid tenant-only assertion resolves `gcos_trusted_tenant_id()` to NULL (no user → no
membership), so tenant RLS hides `merchant_subscription`. Media E2E run against the 0076
database produced 15 "No subscription for this tenant" failures; the same suite passes on
the pre-0076 database. This is availability, not forgery (gcos_app cannot sign assertions).
Not fixed: relaxing 0076 would reopen SEC-014; threading userId is an architecture change.
See `03_APPLICATION_COMPATIBILITY.md`. `APPLICATION_COMPATIBILITY_GATE = CONDITIONAL`.

## GAP-3 (accepted) — 3 raw-GUC policies retained

`media_channel_provider_read_all` (global reference) and the two dispute policies' buyer
branches still read raw GUCs. Merchant tenant-private rows are all behind trusted helpers
(117 trusted policies); no merchant forgery path remains. See `04_GLOBAL_RLS_POLICY_INVENTORY.md`.

## GAP-4 (accepted) — migration ledger not registered

0074/0075/0076 are not in the frozen historical ledger (covers ≤0042). Existing convention;
no Phase B ledger update authorized. See `09_MIGRATION_AND_ROLLBACK.md`.

## GAP-5 (accepted) — production secret configuration

Production must set `GCOS_TENANT_ASSERTION_SECRET` to a real 32-byte secret (env only; no
production secret is hardcoded). Tests use a fixed test key. This is a deployment ownership
item, not a code defect.

## What is NOT a gap here

- All 24 original R1.3.3 attacks still pass (25 with SEC-014-MEMBER); no test deleted/weakened.
- Merchant tenant isolation, quota confirm/release, connection hygiene: PASS.
- Buyer security is deliberately NOT marked PASS from tenant security passing.
