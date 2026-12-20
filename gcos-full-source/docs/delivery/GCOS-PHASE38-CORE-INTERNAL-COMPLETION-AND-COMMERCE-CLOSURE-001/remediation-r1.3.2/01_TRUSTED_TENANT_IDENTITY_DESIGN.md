# R1.3.2 — Trusted Tenant Identity Design

Task: `GCOS-PHASE38-R1.3.2-TRUSTED-TENANT-CONTEXT-AND-MIGRATION-CLOSURE-001`
Baseline: `498af9b08f5a26bef76ee612b6b69677560e4fb8` (delivery branch)

## 1. Scope of the audit

Read-only review of the complete identity context path, not a single-function patch:

- `infrastructure/db/0072_phase38_r1_1_database_quota_reservation.sql` — reserve/confirm/release/release_by_key/expire/meter_and_confirm.
- `infrastructure/db/0073_phase38_r1_3_quota_definer_least_privilege.sql` — `gcos_quota_definer_owner`, quota RLS.
- `infrastructure/db/0074_phase38_r1_3_1_merchant_quota_confirm_release.sql` — the P1-vulnerable confirm/release.
- `infrastructure/db/0067_internal_closure_tenant_context_guard.sql` — existing raw-seal guard.
- `apps/api/src/db/database.module.ts` — `withTenant`, `withAuthenticatedTenant`.
- `apps/api/src/db/tenant-context-boundary.ts` — attempted 0067 helper (not wired into business path).
- `apps/api/src/unified/database-quota.repository.ts`, `business-metering.bridge.ts`, `db-quota-enforcement.service.ts`, `metered-business-executor.ts`.
- `apps/api/src/media/distribution.worker.ts` — worker release-by-key path.
- Merchant API and worker connection pools, transaction and GUC setup.

## 2. Answers to the six mandatory questions

**Q1. Does `session_user` always represent the real merchant database login role?**

No. Every merchant request uses the same shared login role `gcos_app`. `session_user` is always `gcos_app` for merchant traffic; it identifies the application login, not the merchant tenant. `gcos_platform_app` is a separate platform login, and `migadmin` is the migration admin. Therefore `session_user` can distinguish "merchant app vs platform vs admin" but **cannot distinguish merchant A from merchant B**. Any scheme that treats `session_user = gcos_app` as proof of a specific tenant is incorrect.

**Q2. Does the application carry multiple merchants over a shared database account?**

Yes. `DATABASE_POOL` is a single `pg.Pool` authenticated as `gcos_app`, shared by all merchants. Tenant scoping is done entirely with the transaction-local GUC `app.tenant_id` set by `withTenant()` via `set_config($1,$2,true)`. There is no per-tenant DB login and no `SET ROLE` to a tenant-bound role.

**Q3. Where is `app.tenant_id` set?**

- Primary: `apps/api/src/db/database.module.ts`, `withTenant()` → `SELECT set_config($1,$2,true)` with `app.tenant_id`, optionally `app.user_id`. `withAuthenticatedTenant()` requires a server-resolved principal (SessionGuard) and delegates to `withTenant()`.
- Attempted hardened path: `apps/api/src/db/tenant-context-boundary.ts` calls `gcos_internal_set_tenant_context()` from 0067, but this helper is **not** imported by the quota business chain.
- Inside SQL: `0072` `gcos_quota_release_by_key`, `gcos_meter_and_confirm`, and `gcos_quota_reserve` temporarily `set_config('app.tenant_id', p_tenant_id, true)` to satisfy RLS.
- All of these are ordinary PostgreSQL custom GUCs.

**Q4. Can a normal merchant role modify it in the same transaction?**

Yes. PostgreSQL custom GUCs are `USERSET` by default. Any SQL executed as `gcos_app` — including a value derived from a request parameter or an injected statement — can run `SELECT set_config('app.tenant_id','<other>',true)` mid-transaction. 0074's confirm/release trusted exactly this raw GUC (`current_setting('app.tenant_id') = p_tenant_id::text`), so a merchant could set the GUC to tenant B and pass tenant B's `p_tenant_id`, defeating the check. This is the P1 finding.

**Q5. How does a SECURITY DEFINER function distinguish a real authorized tenant from a call parameter?**

On its own it cannot. `SECURITY DEFINER` changes privileges (the function runs as its owner), not identity. In 0074 the owner is `gcos_quota_definer_owner` (NOLOGIN, NOSUPERUSER, NOBYPASSRLS), which correctly removes direct table UPDATE from `gcos_app`, but the function still read the caller-writable GUC for tenant identity. The 0067 "seal" does not fix this: the setter writes the **raw secret** into `app.tenant_ctx_seal`, which the same `gcos_app` session can read with `current_setting()`. The seal is not bound to `tenant_id` or `user_id`, can be copied/reused, and the caller may still overwrite `app.tenant_id` after the setter runs. A definer function can only trust identity that is (a) not writable by the caller, or (b) cryptographically verifiable against material the caller cannot read.

**Q6. Can connection-pool reuse, nested transactions, or async tasks cause tenant context bleed?**

`withTenant()` uses `set_config(..., true)` (transaction-local) and always `COMMIT`/`ROLLBACK` then `client.release()`, so a correctly used context is reverted at transaction end and a pooled connection is clean for the next borrower. However:

- If any path sets `app.tenant_id` with `is_local=false` (session scope) or forgets COMMIT/ROLLBACK, the value persists on the pooled connection.
- Nested helper transactions and manual `BEGIN`/savepoints widen the window.
- Async workers (`file-scan.worker.ts`, media `DistributionWorker`, `QuotaExpiryWorker`) borrow dedicated clients; if a worker sets tenant context and throws before release, the pool can hand a dirty connection to the next task.

These are real risks, but the decisive fact is Q4: even with perfect connection hygiene, a merchant can *intentionally* rebind the GUC. A trustworthy design must fail closed on identity regardless of pooling.

## 3. Architecture limitation (stated explicitly, per task §4.2 / §13)

Under the current **shared `gcos_app` login**:

- `session_user` proves only "a holder of the gcos_app credential", i.e. every merchant and any SQL-injection path reaching that connection. It cannot prove which tenant.
- There is no per-tenant database role and no DB-enforced `SET ROLE`, so PostgreSQL has no independent, caller-unwritable fact from which to derive tenant identity.
- A GUC that `gcos_app` can `SET` — including 0067's `app.tenant_ctx_seal` — cannot be a trust anchor.

Therefore a pure "trusted DB identity mapping" (task §4.2 option 1) is **not available** without adding per-tenant logins / `SET ROLE`, a large architectural change outside R1.3.2's minimal adjustment that would require re-provisioning credentials, pools and every connection string.

**Minimum viable adjustment adopted:** a **server-signed tenant assertion** (§4.2 options "由可信服务端完成的租户上下文签发与校验" + "受限 SECURITY DEFINER 上下文初始化函数"). The trusted application tier resolves the principal from `SessionGuard` (server-side session, not client input) and issues a short-lived HMAC-SHA256 token binding `tenant_id + user_id + expiry + nonce`. A new `SECURITY DEFINER` verifier owned by a dedicated NOLOGIN/NOSUPERUSER/NOBYPASSRLS role holds the verification secret **in a table the application role cannot read**. The quota state-changing functions require verification of the token for `session_user = gcos_app`. `gcos_app` can forge GUCs but cannot forge an HMAC whose key it cannot read.

This is a real, verifiable boundary: the secret never exists in the application role's session, the token is tenant-bound and expires, and no platform privilege is expanded. It does not rely on `session_user` for tenant identity, does not grant `gcos_app` table UPDATE, and does not weaken 0073/0074.

## 4. Chosen design — trusted tenant assertion (0075)

### 4.1 Objects created by migration `0075_phase38_r1_3_2_trusted_tenant_context.sql`

- Role `gcos_tenant_assert_owner` — `NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION`.
- Table `public.gcos_tenant_assert_secret` — singleton `secret BYTEA` (32 random bytes), owner `gcos_tenant_assert_owner`, `REVOKE ALL FROM PUBLIC, gcos_app, gcos_platform_app`. No application role can read it.
- Function `public.gcos_tenant_assert_valid(p_assertion TEXT, p_tenant_id CHAR(26), p_user_id TEXT) RETURNS BOOLEAN` — `SECURITY DEFINER`, owner `gcos_tenant_assert_owner`, `SET search_path = pg_catalog, public`. Verifies:
  1. token well-formed: `v1.<tenant>|<user>|<expiry_ms>|<nonce>.<hex_hmac>`;
  2. HMAC-SHA256 over the payload using the bytea secret from the protected table, compared with a constant-time loop;
  3. token `tenant_id` equals `p_tenant_id`;
  4. token `user_id` equals `p_user_id` when a non-empty user is supplied;
  5. `expiry_ms > now`;
  6. nonce non-empty (freshness marker; single-use replay is deliberately NOT enforced so that legitimate idempotent retries with a freshly issued token are not broken).
  Returns true only if all checks pass; returns false (never raises) for a bad token, so callers map false → SQLSTATE `42501`.
- `CREATE OR REPLACE` on the 0074 bodies of `gcos_quota_confirm(CHAR(26),CHAR(26))`, `gcos_quota_release(CHAR(26),CHAR(26))`, `gcos_quota_release_by_key(CHAR(26),TEXT)`, and `gcos_meter_and_confirm(CHAR(26),TEXT,TEXT,TIMESTAMPTZ)`. For `session_user = gcos_app` they require `gcos_tenant_assert_valid(current_setting('app.tenant_assertion',true), p_tenant_id, current_setting('app.user_id',true))`; if false they raise with a code-bearing message and SQLSTATE `42501`. Platform/admin callers keep the existing `session_user` whitelist path.
- `GRANT EXECUTE` on the verifier to `gcos_quota_definer_owner` only (so the definer functions can call it); `REVOKE ALL ... FROM PUBLIC, gcos_app, gcos_platform_app`.
- Migration assertions (DO block) verify: owner attributes, `SECURITY DEFINER`, fixed `search_path`, no PUBLIC EXECUTE on verifier, no `gcos_app` EXECUTE on verifier, no `gcos_app` table UPDATE on `quota_reservation`/`usage_event`, no `gcos_app` EXECUTE on `gcos_quota_expire_stale`, and that the secret table is unreadable by `gcos_app`.

Keeping the two-argument signatures unchanged means `DatabaseQuotaRepository` and all frozen tests keep their call shape.

### 4.2 Token format

```
v1.<tenant_id>|<user_id>|<expiry_ms>|<nonce>.<hex_hmac_sha256>
```

- `tenant_id`: 26-char Crockford ULID.
- `user_id`: 26-char ULID or empty string.
- `expiry_ms`: UTC epoch milliseconds, default TTL 60s.
- `nonce`: 24+ char random hex (server generated, freshness marker).
- HMAC key: 32 random bytes, installed by migration into the protected table from a psql variable `tenant_assertion_secret` and supplied to the trusted application tier via the server-only env `GCOS_TENANT_ASSERTION_SECRET`. The key never travels in a client request and is never readable by `gcos_app`.

### 4.3 Application changes

- New `apps/api/src/db/tenant-assertion.ts`: server-side issuer `issueTenantAssertion({tenantId,userId}, secret, now)` and `tenantAssertionSecretFromEnv()` (fail-closed on missing/short secret).
- `apps/api/src/db/database.module.ts`: `withTenant()` sets `app.tenant_assertion` when a valid server secret is configured; when absent it is left unset and quota functions fail closed. Non-quota paths are unaffected.
- `apps/api/src/db/tenant-context-boundary.ts`: `withVerifiedAuthenticatedTenant()` documented as the canonical merchant path; it uses the same issuer.
- No changes to `DatabaseQuotaRepository` method signatures.

### 4.4 Invariants preserved

- `gcos_app` has no table UPDATE on `quota_reservation` — unchanged from 0073/0074.
- `gcos_app` has no EXECUTE on `gcos_quota_expire_stale` — unchanged.
- Platform identity remains `session_user`-based for `gcos_platform_app`; no GUC self-assertion for platform.
- Frozen migrations 0072/0073/0074 are not edited; 0075 is additive.
- `0074 Down` restores insecure raw-GUC behavior; marked not usable for business runtime while 0075 is not applied (see `06_MIGRATION_REGISTRATION_AND_ROLLBACK.md`).

## 5. Migration ledger position

0072, 0073, 0074 were delivered as isolated scratch migrations, not in the authoritative ledger. 0075 follows the same policy: applied and drilled in isolated PG16 only; not registered into the frozen production ledger. See `06_MIGRATION_REGISTRATION_AND_ROLLBACK.md`.

## 6. Gate result

`INTERNAL_SECURITY_GATE` for the design: the boundary is implementable and verifiable under the shared-login architecture **only** with the server-signed assertion. Pure DB identity mapping is BLOCKED by the shared login; the minimum viable adjustment is documented above and implemented in 0075. Final gate values are recorded in `00_FINAL_REPORT.md` after real PG16 evidence.
