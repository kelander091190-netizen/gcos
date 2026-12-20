# R1.3.3.2 — Buyer Assertion Security

## Implementation

- Issuer: `apps/api/src/db/buyer-assertion.ts`, env `GCOS_BUYER_ASSERTION_SECRET`, GUC `app.buyer_assertion`, TTL 60s, purpose `ops`.
- Buyer ref format: `^guest_[0-9A-HJKMNP-TV-Z]{26}$` (server-resolved from `BuyerSessionGuard`).
- Migration 0077: `gcos_buyer_assert_secret` (NOLOGIN owner, revoked from all app roles), `gcos_buyer_assert_valid(TEXT,TEXT,TEXT)` SECURITY DEFINER with constant-time HMAC comparison, `gcos_trusted_buyer_id()` SECURITY DEFINER.
- RLS: `ops_dispute` and `ops_dispute_evidence` buyer branches now require `public.gcos_trusted_buyer_id() IS NOT NULL AND buyer_ref = public.gcos_trusted_buyer_id()`. Merchant and platform branches are preserved.
- Application: `applyBuyerAssertionContext()` is used by `ops-context.ts`, `postgres-ops-read.store.ts` and `postgres-ops-repositories.ts`. Raw `app.user_id` is set only as a legacy transport and is never an identity source.

## Real PG16 attacks — 14/14 PASS

BUY-001 forged raw GUCs → 0 rows; BUY-002 A assertion vs B dispute → 0; BUY-003 A assertion vs B evidence → 0; BUY-004 no assertion → 0; BUY-005 expired → 0; BUY-006 wrong signature → 0; BUY-007 forged buyer id in payload → 0; BUY-008 pooled connection reuse → no leak; BUY-009 rollback residue → 0; BUY-010/011 legal buyer → own rows visible; BUY-012 merchant branch → own dispute visible; BUY-013 platform actor → visible; BUY-014 ordinary `gcos_app` forging platform GUCs → 0.

BUY-014 exposed a real P0 during this task. It was fixed in 0077 by `gcos_trusted_platform_actor_id()`, not by changing the test.

## Revocation and edge cases

60s expiry; logout/account disable removes the server principal; no cross-request GUC residue (BUY-008/009); assertion switching requires a new valid signature; `gcos_app` can neither read the secret nor execute the verifier (migration drill state).
