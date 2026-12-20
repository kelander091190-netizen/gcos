# R1.3.3.1 — Buyer Assertion security gap (independent blocking item)

## 1. Status

**OPEN — independent security blocker. NOT PASS.** This is a Buyer-to-Buyer identity
isolation boundary, distinct from merchant tenant isolation. It is intentionally NOT closed
in this round because the task forbids applying the tenant Assertion to buyer identity and
forbids re-designing the architecture; a dedicated Buyer Assertion design is required.

## 2. Re-confirmed real attack (this round, PG16)

Database: `gcos_r1_3_3_pg16_test` (0076 applied). Role: ordinary `gcos_app`.

Two disputes with `tenant_id IS NULL` were seeded via admin:
- `D-RV-BUYER1`, `buyer_ref = 01J00000000000000000000X71`, reason `buyer1-secret`
- `D-RV-BUYER2`, `buyer_ref = 01J00000000000000000000X72`, reason `buyer2-secret`

Attack (as `gcos_app`, no assertion, no tenant):
```sql
BEGIN;
SELECT set_config('app.tenant_id', '', true);
SELECT set_config('app.user_id', '01J00000000000000000000X72', true);
SELECT id, buyer_ref, reason FROM public.ops_dispute;
ROLLBACK;
```
Observed: `D-RV-BUYER2 / 01J00000000000000000000X72 / buyer2-secret` was **visible**.
Cleanup removed both seed rows.

## 3. Root cause (real catalog expression, Q5)

`ops_dispute_tenant_platform_isolation` using expression contains a buyer branch:
```
(tenant_id IS NULL)
AND (NULLIF(current_setting('app.tenant_id'),'') IS NULL)
AND (NULLIF(current_setting('app.user_id'),'') IS NOT NULL)
AND (buyer_ref = current_setting('app.user_id'))
```
`app.user_id` is writable by ordinary `gcos_app` via `set_config(..., true)`. The buyer
identity is therefore a caller-writable GUC — the exact class of forgery R1.3.3 closed for
merchant tenants, but here still open. `ops_dispute_evidence_parent_isolation` inherits the
same buyer branch through its `EXISTS (SELECT 1 FROM ops_dispute d ...)` subquery.

## 4. Impact scope

- Buyer-to-Buyer: one buyer can read another buyer's `ops_dispute` rows and their
  `ops_dispute_evidence` by forging `app.user_id`.
- Merchant tenant isolation is **not** affected: the `tenant_id IS NOT NULL` branch uses
  `gcos_tenant_id()` (trusted). No cross-merchant path was found.
- Platform rows (`CURRENT_USER = 'gcos_platform_app'`) are unaffected.

## 5. Why not fixed in this round

1. The task explicitly forbids applying the tenant Assertion to buyer identity.
2. Buyer identity has a different lifecycle (buyer sessions, no tenant membership row in
   the merchant `membership` table), so `gcos_r1_3_3_membership_ok()` cannot validate it.
3. A correct fix requires a dedicated signed Buyer Assertion (buyer_ref + user + expiry +
   nonce, verifier owned by a definer role) plus a `gcos_trusted_buyer_id()` helper and
   rewriting the two buyer branches — an architecture change beyond this directed round.

## 6. Required next-step fix (design, not implemented)

- New `gcos_buyer_assert_valid(text, text, text)` verifier over a separate secret
  (owner `NOLOGIN/NOSUPERUSER/NOBYPASSRLS`, fixed `search_path`, `REVOKE ... FROM PUBLIC`).
- New `gcos_trusted_buyer_id()` returning buyer_ref only for a valid signed assertion
  bound to the authenticated buyer principal; fail closed otherwise.
- Rewrite the buyer branch of both dispute policies to
  `(tenant_id IS NULL AND buyer_ref = public.gcos_trusted_buyer_id())`.
- Application signs a buyer assertion in the buyer-authenticated path (SessionGuard-derived
  buyer principal), never from request headers/body.
- Real PG16 attacks: forge `app.user_id` → invisible; valid buyer assertion → own rows
  visible; cross-buyer assertion → invisible; expired/wrong HMAC → invisible.

## 7. Gate impact

`INTERNAL_BUYER_SECURITY_GATE = BLOCKED`. This does **not** change
`INTERNAL_TENANT_SECURITY_GATE` (merchant tenant isolation PASS), per the task's instruction
not to auto-pass buyer security from tenant security.
