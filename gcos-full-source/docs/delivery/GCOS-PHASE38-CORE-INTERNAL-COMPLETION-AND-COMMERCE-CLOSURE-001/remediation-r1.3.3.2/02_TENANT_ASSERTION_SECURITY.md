# R1.3.3.2 — Tenant Assertion Final Verification

The R1.3.3 HMAC Tenant Assertion is retained unchanged in format and key ownership:

`v1|<tenant>|<user>|<expiry_ms>|<nonce>.<hex_hmac_sha256>`

## Final validation results

- Signature, tenant/user binding, TTL, expiry, wrong signature, forged tenant/user, membership, connection reuse, rollback and async/worker isolation: covered by the retained R1.3.3 attack suite.
- On the 0077 database the retained R1.3.3 + R1.3.3.1 suites pass **33/33**.
- SEC-014 remains closed: a valid HMAC for `(T, UB)` where `UB` is not a member of `T` still resolves to NULL and returns 0 rows (SVC-003).

## Service tenant read (compatibility fix)

The R1.3.3.1 gap was availability, not forgery: 53 production `withTenant(pool, { tenantId })` call sites issued a tenant-only assertion, but 0076 required a user and membership, so all such reads failed closed.

Migration 0077 adds a narrow, explicit rule to `gcos_trusted_tenant_id()`: for `gcos_app`, a valid tenant assertion with `v_user` empty is accepted as a **tenant-scoped service read**. It is NOT a merchant identity — `gcos_trusted_user_id()` stays NULL and no user-scoped write can be authorized by it. A user-bound token for a non-member is still rejected, so SEC-014 is not reopened.

Evidence: `evidence/service_tenant_read_r1_3_3_2.log` — SVC-001..004 all PASS. A raw `app.tenant_id` without assertion still reads 0 rows (SVC-002).
