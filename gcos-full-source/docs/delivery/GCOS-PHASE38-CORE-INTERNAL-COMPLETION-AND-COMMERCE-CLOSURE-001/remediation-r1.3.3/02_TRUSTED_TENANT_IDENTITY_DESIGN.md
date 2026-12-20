# 02 — Trusted Tenant Identity Design (R1.3.3)

Task: `GCOS-PHASE38-R1.3.3-GLOBAL-TENANT-RLS-TRUST-AND-ISOLATION-CLOSURE-001`

## 1. Problem statement

All merchants connect to PostgreSQL through one shared login, `gcos_app`.
`session_user` is therefore always `gcos_app` and cannot identify a merchant. The
legacy identity source was the transaction-local GUC `app.tenant_id`, which any
holder of `gcos_app` can rewrite with `set_config('app.tenant_id', '<other>', true)`.
Every RLS policy that trusted that raw GUC was a cross-tenant read/write path.

## 2. Trust basis (reuse 0075, do not invent a new secret)

The signed assertion introduced in 0075 is reused as the global identity basis:

```
v1|<tenant_id>|<user_id>|<expiry_ms>|<nonce>.<hex_hmac_sha256>
```

- The 32-byte HMAC key lives only in `gcos_tenant_assert_secret` (readable only by
  the NOLOGIN/NOSUPERUSER/NOBYPASSRLS `gcos_tenant_assert_owner`) and in the server
  environment `GCOS_TENANT_ASSERTION_SECRET`.
- `gcos_app` can overwrite the transport GUC `app.tenant_assertion` but cannot
  forge a valid HMAC because it cannot read the key.
- The verifier `gcos_tenant_assert_valid(TEXT, CHAR(26), TEXT)` is SECURITY DEFINER,
  has a fixed `search_path`, uses constant-time comparison and checks expiry.

## 3. Trusted helpers introduced by 0076

| Helper | Owner | Security | Behaviour |
|---|---|---|---|
| `gcos_trusted_tenant_id()` | `gcos_tenant_assert_owner` | SECURITY DEFINER | For `gcos_app`: requires a valid assertion bound to the current tenant/user **and** a real membership row; otherwise NULL (fail closed). Platform/admin/migration roles keep the raw GUC. |
| `gcos_trusted_user_id()` | `gcos_tenant_assert_owner` | SECURITY DEFINER | Same rule for `app.user_id`; closes user-id forgery. |
| `gcos_r1_3_3_membership_ok(CHAR(26),TEXT)` | `gcos_tenant_ctx_owner` (BYPASSRLS) | SECURITY DEFINER | Membership check that avoids RLS recursion; membership policies themselves call `gcos_tenant_id()`. |

`gcos_tenant_id()` and `gcos_user_id()` are redefined as VOLATILE SECURITY INVOKER
wrappers that delegate to the trusted helpers. All 144 policies that already call
`gcos_tenant_id()` inherit the trusted boundary without being rewritten.

## 4. Recursive-risk handling

`membership` RLS calls `gcos_tenant_id()`. If `gcos_trusted_tenant_id()` queried
`membership` directly under the caller's RLS, evaluation would recurse. The dedicated
`gcos_r1_3_3_membership_ok()` runs as `gcos_tenant_ctx_owner` (NOLOGIN, BYPASSRLS),
which is the established 0067 definer pattern, so no login role gains BYPASSRLS.

## 5. Policy coverage

- 13 inline raw-GUC policies from the audit (file_object, product, scan_result,
  customer_order, order_item, delivery_entitlement, service_profile, service_order,
  service_order_event, merchant_entity_binding, merchant_subscription,
  merchant_subscription_event, usage_event) are re-created with identical names and
  commands, switching the predicate to `gcos_tenant_id()`.
- **`quota_reservation_isolation` — corrected during this round.** The initial 0076
  draft and the audit §3 table omitted this policy. It was still
  `tenant_id = current_setting('app.tenant_id')`, and a live attack proved a bare
  `gcos_app` could read another tenant's reservation. It is now re-created with
  `tenant_id = gcos_tenant_id()` while preserving the `gcos_platform_app` and
  `gcos_quota_definer_owner` bypasses required by the SECURITY DEFINER confirm/release
  functions. This correction is the single most important security fix of this round.
- `ops_sla_rule_platform_write` (0058 residual) is switched from forgeable platform
  GUCs to `current_user = 'gcos_platform_app'`.

## 6. Old mechanism retirement

- `gcos_internal_set_tenant_context()` (0067) is CREATE OR REPLACEd in 0076: for
  `gcos_app` it raises `TENANT_CONTEXT_LEGACY_SETTER_DISABLED` (42501); the NULL-user
  membership bypass and raw-seal reuse are removed. The frozen 0067 file is untouched.
- `gcos_internal_tenant_context_valid()` is made fail-closed for `gcos_app` by
  requiring `gcos_trusted_tenant_id() IS NOT NULL`.

## 7. Fail-closed guarantees

- Missing / malformed / expired / wrong-HMAC assertion → `gcos_tenant_id()` NULL → RLS
  hides every row.
- Valid HMAC for tenant T but GUC tenant set to B → verifier fails → NULL.
- Valid HMAC binding (T,U) where U is not a member of T → membership check fails → NULL.
- `SET LOCAL` (set_config third arg `true`) scopes all GUCs to the transaction; COMMIT /
  ROLLBACK clear them, so pooled connections cannot leak context.

## 8. Known boundary (see 10_KNOWN_GAPS.md)

`ops_dispute` / `ops_dispute_evidence` use `gcos_tenant_id()` for the tenant branch
but a raw `app.user_id` for the buyer branch (`tenant_id IS NULL`). A forged
`app.user_id` can read another buyer's dispute. This is a **buyer identity** boundary,
not tenant isolation; 0075's assertion requires a tenant ULID and cannot represent a
tenant-less buyer. Closing it needs a separate buyer-assertion design and is deliberately
not forced in this round (forcing it would break legitimate buyer dispute queries).
`media_channel_provider_read_all` uses `app.tenant_id != ''` only as a "has context"
gate over a global reference table; it does not expose tenant-private data.
