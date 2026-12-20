# R1.3.3.2 — Global Identity Boundary & Real Commerce Compatibility Closure — Final Report

Task: `GCOS-PHASE38-R1.3.3.2-GLOBAL-IDENTITY-BOUNDARY-AND-REAL-COMMERCE-COMPATIBILITY-CLOSURE-001`

Baseline: `delivery/internal-closure-full-source-20261219` @ `07cd69c2c8a045a14817032e37520845d855778c` (verified remote + local clone; `main` = `aeeb3af`, unchanged).

## 1. Result

All internal identity-boundary gates in this task PASS. Production readiness remains NOT_READY because production secrets, authoritative ledger registration and real external dependencies are outside this task's authorization.

```
TENANT_IDENTITY_GATE:            PASS
BUYER_IDENTITY_GATE:             PASS
PLATFORM_IDENTITY_GATE:          PASS
WORKER_IDENTITY_GATE:            PASS_WITH_GAPS
GLOBAL_RLS_GATE:                 PASS
APPLICATION_COMPATIBILITY_GATE:  PASS
COMMERCE_REGRESSION_GATE:        PASS
INTERNAL_SECURITY_GATE:          PASS
PRODUCTION_READINESS:            NOT_READY
DEPLOYMENT_READINESS:            CONDITIONAL
```

## 2. What changed

1. **Buyer Assertion (new, independent from Tenant Assertion)** — `apps/api/src/db/buyer-assertion.ts` issues `v1|<buyer_ref>|<purpose>|<expiry_ms>|<nonce>.<hmac>`; migration 0077 installs a NOLOGIN-owned secret table, a SECURITY DEFINER verifier and `gcos_trusted_buyer_id()`. All buyer-owned RLS branches now require the signed identity. Raw `app.user_id` is only a transport.
2. **Platform impersonation closed (real P0 found during tests)** — ordinary `gcos_app` could set `app.platform_ops_scope=1` + `app.platform_actor_id` and read buyer disputes. Migration 0077 adds `gcos_trusted_platform_actor_id()` and both dispute policies now use it.
3. **Tenant-only service read compatibility** — the R1.3.3.1 availability gap is fixed without weakening SEC-014: a server-signed tenant assertion with an empty user is a tenant-scoped SERVICE read; user-bound assertions still require real membership. `gcos_trusted_user_id()` remains NULL for service reads.
4. **Ops persistence call sites** — `ops-context.ts`, `postgres-ops-read.store.ts`, `postgres-ops-repositories.ts` now establish signed buyer contexts instead of raw GUC writes.
5. **Migration 0077 + safe Down** — Up/Down/Re-Up verified in isolated PG16; Down never restores the unsafe raw-GUC buyer branch.

Frozen migrations 0072–0076 were not modified. No test was deleted, skipped or weakened. No production migration, deployment, real funds or real identity operation was performed.

## 3. Evidence summary

- Backup: L failed (log inside backup source caused size mismatch, preserved); M Bootstrap PASS + independent Verify PASS (34,819 files / 2,419,248,619 bytes, key hash 55/55, restore sample 35/35).
- PG16 migration drill: 0077 Up → Down (fail-closed) → Re-Up PASS; `gcos_app` cannot read buyer secret, cannot execute verifier, `rolbypassrls=false`.
- Buyer attacks: 14/14 PASS (BUY-001..014), including forged GUC, cross-buyer, expired/forged assertion, connection reuse, rollback, legal buyer, merchant, platform and platform impersonation.
- Service tenant read: 4/4 PASS (SVC-001..004), including SEC-014 non-member rejection.
- Prior security regression on the 0077 database: 33/33 PASS (R1.3.3 + R1.3.3.1 NestJS chain).
- API full: 263 files passed / 29 skipped; 2,288 tests passed / 273 skipped; 0 failed.
- Root typecheck, Web/Worker tests, lint, API build, migration ledger: all EXIT 0.

## 4. Boundaries

No real Provider, real funds, real KYC, production DB cutover, production secret configuration or authoritative migration ledger registration was performed. See `12_PRODUCTION_READINESS.md` and `13_KNOWN_GAPS.md`.
