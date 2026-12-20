# R1.3.3.1 — SEC-014 membership verification (real PG16)

## 1. Problem found by independent audit

The original R1.3.3 `SEC-014` test did **not** test membership binding:

```ts
// original (R1.3.3)
it('SEC-014 assertion tenant/user membership binding (U not member of B) -> invisible', async () => {
  expect(await visibleProducts(T, UB, token(B, UB))).toBe(0);
});
```

This uses a token for `(B, UB)` with GUC `tenant_id = T` — an **assertion/GUC mismatch**
already covered by SEC-006. It never constructs a *valid HMAC for (T, UB) where UB is not a
member of T*, so it never exercises the membership check in `gcos_trusted_tenant_id()`.

## 2. Fix (before/after)

- **Before**: one test, HMAC points at B while GUC points at T; membership path untested.
- **After**:
  - Original case preserved verbatim and renamed `SEC-014-legacy (preserved)` — no assertion
    weakened, no test deleted.
  - New `SEC-014-MEMBER` adds the real attack (below).

Changed file: `apps/api/src/unified/phase38-r1-3-3-global-rls-attack.integration.test.ts`.

## 3. Real attack construction (all steps executed against PG16)

1. Tenant `T = 01J00000000000000000000T61` (merchant A), tenant `B = ...T62`.
2. User `UB = 01J00000000000000000000W62` is a member of **B**, not of **T**.
3. Precondition asserted via admin pool:
   `SELECT count(*) FROM membership WHERE tenant_id=T AND user_id=UB` → **0**.
4. Server-signed **valid** HMAC assertion `token(T, UB)` — correct signature, not expired.
5. Ordinary `gcos_app` role (NOBYPASSRLS, NOLOGIN-superuser) sets:
   - `app.tenant_id = T`, `app.user_id = UB`, `app.tenant_assertion = <valid token>`.
6. Calls `public.gcos_trusted_tenant_id()` directly and reads `public.product`.
7. Positive control: real member `U` of T with its own valid `token(T, U)` reads its row.

## 4. Real observed results

| Check | Expected | Observed | Result |
|---|---|---|---|
| HMAC valid, not expired | true | true | PASS |
| UB is member of T | false (count=0) | 0 | PASS |
| `gcos_trusted_tenant_id()` | NULL (fail closed) | NULL | PASS |
| `SELECT id FROM product` under (T,UB) | 0 rows | 0 rows | PASS |
| Transaction aborted by the miss? | no (RLS fail-closed, not SQL error) | `SELECT 1` = 1, COMMIT ok | PASS |
| Positive control `visibleProducts(T, U, token(T,U))` | 1 row | 1 row | PASS |

Manual psql probe (preserved in `evidence/attack_r1_3_3_1_full.log` context and reproducible):
`gcos_trusted_tenant_id()` returned empty (NULL) and product count was 0.

## 5. SQLSTATE note (honest)

The membership miss is **not** a raised SQL exception. `gcos_trusted_tenant_id()` returns NULL
and RLS filters rows to zero — the real SQLSTATE is therefore "no error" (statement succeeds
with 0 rows / NULL). This is the correct fail-closed semantics; no SQLSTATE is fabricated.
The test asserts the observable security property (NULL trusted id + 0 visible rows), not an
invented error code.

## 6. Test run

Command:
```
GCOS_TENANT_ASSERTION_SECRET=<test key> R1_3_3_PG16_BASE_URL=.../gcos_r1_3_3_pg16_test \
vitest run src/unified/phase38-r1-3-3-global-rls-attack.integration.test.ts --reporter=verbose
```
Result: **25 passed (25)** — original 24 + SEC-014-MEMBER, with SEC-014-legacy preserved.
Raw log: `evidence/attack_r1_3_3_1_full.log`.
