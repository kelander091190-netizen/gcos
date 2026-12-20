# 10 — Known Gaps (R1.3.3)

Task: `GCOS-PHASE38-R1.3.3-GLOBAL-TENANT-RLS-TRUST-AND-ISOLATION-CLOSURE-001`

This document is deliberately candid. It records what was found, what was fixed, and
what remains, so the independent auditor is not misled.

## 1. P0 gap found AND FIXED during this round

- **Finding**: the initial 0076 draft and the R1.3.3 audit §3 table claimed 30 raw-GUC
  policies and a drill state of `raw_guc_policy_count=0`. Real introspection with
  `pg_get_expr()` showed 4 raw-GUC policies remained, and the drill counter was a
  false negative (`polqual::text` encodes string constants as byte arrays, so the
  LIKE pattern never matched). A live psql attack proved `quota_reservation_isolation`
  still let a bare `gcos_app` with only `set_config('app.tenant_id', B, true)` read
  tenant B's reservation — the exact cross-tenant path this task exists to close.
- **Fix**: added `quota_reservation_isolation` to 0076 Up/Down, switched its tenant
  predicate to `gcos_tenant_id()` (keeping the platform/definer-owner bypasses), and
  corrected the drill counter to use `pg_get_expr()`. Re-ran the drill (PASS) and the
  attack suite. Final state: `raw_guc_policy_count=3`, `quota_reservation_trusted=true`.
  SEC-002/003 were also corrected from false positives into genuine attacks.
- **Status**: CLOSED, with evidence in 03 §5, 04 §4 and the drill/attack logs.

## 2. Remaining raw-GUC policies (NOT closed this round)

| Policy | Table | Nature | Status |
|---|---|---|---|
| `ops_dispute_tenant_platform_isolation` | ops_dispute | tenant branch uses `gcos_tenant_id()` (trusted); buyer branch (`tenant_id IS NULL`) uses raw `app.user_id` = `buyer_ref` | OPEN — buyer identity boundary |
| `ops_dispute_evidence_parent_isolation` | ops_dispute_evidence | parent-isolation subquery over ops_dispute, same buyer branch | OPEN — buyer identity boundary |
| `media_channel_provider_read_all` | media_channel_provider | global reference table; `app.tenant_id != ''` used only as a "has context" gate | ACCEPTED — not tenant-private data |

**Buyer identity gap detail**: a live attack confirmed that a `gcos_app` session with
`app.tenant_id=''` and a forged `app.user_id` can read another buyer's dispute row
(`buyer_ref` match). This is a cross-*buyer* read, not cross-*tenant*. 0075's assertion
format requires a tenant ULID and cannot represent a tenant-less buyer, so simply
routing this branch through `gcos_trusted_user_id()` would return NULL for every
legitimate buyer query and break the dispute flow. A correct fix needs a dedicated
buyer assertion (tenant-less principal) plus a verifier and application issuing path —
that is a separate design decision and is deliberately not forced here. Recommended
follow-up task: `GCOS-PHASE38-R1.3.4-BUYER-IDENTITY-TRUST` (not started; not authorized
by the current brief).

Because this is a real GUC-forgery read path (albeit on buyer data, not tenant data),
the auditor should treat `INTERNAL_SECURITY_GATE` as scoped to the tenant-isolation
objective defined in this brief, with this buyer boundary explicitly carved out.

## 3. Production configuration (operator responsibility)

`GCOS_TENANT_ASSERTION_SECRET` must be set in production to the same 32-byte hex key
installed in `gcos_tenant_assert_secret` by 0075. If it is missing or mismatched,
`withTenant()` cannot issue an assertion and every merchant request fails closed
(BLOCKED_AUTH). This round injects a deterministic test key in `vitest.config.ts` only;
it does not provision any production secret. `PRODUCTION_READINESS: NOT_READY` until
the operator configures and verifies the production key.

## 4. Migration ledger

0072–0076 remain unregistered in the frozen ledger (authority only through 0042;
phase B write operations not authorized). See 07. This is an accepted, documented
state, not a silent omission.

## 5. Deployment

No production migration, deployment, provider activation, or real payment was performed.
`DEPLOYMENT_READINESS: CONDITIONAL` — the isolated drill passes, but production key
provisioning and the buyer-identity gap must be resolved first.
