# 01 - Global RLS and Identity Audit (R1.3.3)

Task: `GCOS-PHASE38-R1.3.3-GLOBAL-TENANT-RLS-TRUST-AND-ISOLATION-CLOSURE-001`

## 0. Execution gate status
- Remote branch HEAD verified via independent read: `bd2f41152f88d0106c5ea91e4df585b063dd43fb` (matches expected baseline).
- main HEAD: `aeeb3afde795c2aa420bf9b8df99c031f2bffa6c` (unchanged).
- Safety backup: DIRECT bootstrap PASS + independent verify PASS on
  `I:/GCOS_R1_3_3_SAFETY_20261220I` (34741 files / 2417978099 bytes / key 48/48 / restore 35/35 /
  manifest mismatches 0). Evidence: `evidence/backup_bootstrap_r1_3_3_I.log`,
  `evidence/backup_verify_r1_3_3_I.log`. Two failed attempts (G partial, H aborted) were preserved,
  never cleaned or overwritten (`evidence/backup_bootstrap_r1_3_3_attempt{1,2}_*_FAILED.log`).
- All analysis below was performed read-only BEFORE the backup gate PASS; no source was modified
  before both gates passed.

## 1. Scope and method
Read-only static analysis of every migration under `infrastructure/db/` and every application
identity entry point under `apps/api/src/`, plus controlled PG16 introspection on the isolated
drill container. This is not a hit-count report: each trust chain is traced to its real source.

## 2. RLS surface inventory
- 60+ tables `ENABLE ROW LEVEL SECURITY`; 43 `FORCE ROW LEVEL SECURITY` statements.
- 241 `SECURITY DEFINER` definitions across 41 migration files.
- 144 RLS policies reference `public.gcos_tenant_id()` in `USING`/`WITH CHECK`.
- 30 RLS policies inline raw `current_setting('app.tenant_id')` directly (§3).
- GUC usage in migrations: `app.tenant_id` 87, `app.platform_actor_id` 52,
  `app.platform_ops_scope` 49, `app.platform_context` 14, `app.user_id` 12,
  `app.tenant_ctx_seal` 1, `app.tenant_assertion` 1.

## 3. Raw-GUC RLS policies (untrusted - direct `current_setting('app.tenant_id')`)
| Table | Policy | Source migration |
|---|---|---|
| file_object | file_object_isolation | 0003 |
| product | product_isolation | 0004 |
| scan_result | scan_result_isolation | 0005 |
| customer_order | customer_order_isolation | 0006 |
| order_item | order_item_isolation | 0006 |
| delivery_entitlement | entitlement_isolation | 0006 |
| service_profile | service_profile_isolation | 0043 |
| service_order | service_order_isolation | 0043 |
| service_order_event | service_order_event_isolation | 0043 |
| merchant_entity_binding | merchant_entity_binding_isolation | 0043 |
| merchant_subscription | merchant_subscription_isolation | 0044 / 0053 |
| merchant_subscription_event | merchant_subscription_event_isolation | 0044 / 0053 |
| usage_event | usage_event_isolation | 0044 |

All are default `FOR ALL`, `USING (tenant_id = raw_guc)`, `WITH CHECK (tenant_id = raw_guc)`.
An ordinary `gcos_app` can `set_config('app.tenant_id', '<other tenant>', true)` and read/write
another tenant's rows. This is the primary path R1.3.3 must close.

## 4. Identity helper inventory and true trust source
| Helper | Defined | Owner | SecDef | Trust source | Verdict |
|---|---|---|---|---|---|
| `gcos_tenant_id()` | 0001 (frozen) | migadmin | no | raw `app.tenant_id` | UNTRUSTED — 144 policies depend on it |
| `gcos_user_id()` | 0001 (frozen) | migadmin | no | raw `app.user_id` | UNTRUSTED |
| `gcos_internal_set_tenant_context(TEXT,TEXT)` | 0067 (frozen) | gcos_tenant_ctx_owner (BYPASSRLS, NOLOGIN) | yes | tenant/membership check + seal GUC | 2 defects: NULL user skips membership; raw secret written to `app.tenant_ctx_seal` is readable/reusable by gcos_app |
| `gcos_internal_tenant_context_valid()` | 0067 (frozen) | gcos_tenant_ctx_owner | yes | seal GUC == secret | forgeable within a session (seal readable) |
| `gcos_tenant_assert_valid(TEXT,CHAR,TEXT)` | 0075 (frozen) | gcos_tenant_assert_owner (NOLOGIN/NOSUPERUSER/NOBYPASSRLS) | yes | HMAC-SHA256 over server secret, fixed `search_path`, constant-time compare, expiry | TRUSTED — reuse as the global basis |
| `gcos_r1_3_2_require_tenant_assertion(CHAR,TEXT)` | 0075 (frozen) | gcos_quota_definer_owner | yes | calls verifier + `session_user` whitelist | TRUSTED (quota scope only) |

Secrets: `gcos_tenant_assert_secret` (0075) is BYTEA readable only by the assert owner;
`gcos_tenant_context_seal` (0067) secret is written into a GUC the caller can read.

## 5. Platform scope trust chain (0066)
- Platform authorization already migrated from forgeable GUC
  (`app.platform_ops_scope=1 AND app.platform_actor_id set`) to role binding
  `current_user = 'gcos_platform_app'`; 0066 rewrote 37 policies.
- `PLATFORM_DATABASE_POOL` connects ONLY as `gcos_platform_app` (fail-closed, no shared-pool fallback).
- Residual: `ops_sla_rule_platform_write` (0058, FOR ALL INSERT/UPDATE) still uses the old GUC pair.
  0069 only tightened `ops_sla_rule` SELECT. => residual SEC-009/010 surface on writes.

## 6. Application identity chain (verified call chains)
- `withTenant()` (database.module.ts): `BEGIN` → `set_config app.tenant_id/app.user_id` (true =
  transaction-local) → since R1.3.2 issues `app.tenant_assertion` via `issueTenantAssertion()` when
  the secret is configured → `COMMIT`/`ROLLBACK` → `client.release()`. `SET LOCAL` prevents pool leakage.
- `withAuthenticatedTenant()`: requires a server-resolved principal from SessionGuard; never trusts
  request body/header tenantId.
- `withVerifiedTenant()` (tenant-context-boundary.ts): calls 0067 setter → verifier → issues assertion;
  throws if secret missing.
- `issueTenantAssertion()`: binds tenantId + userId + 60s expiry + nonce, HMAC-SHA256 with a 32-byte
  server secret.
- Worker paths: media distribution worker uses `PLATFORM_DATABASE_POOL` (gcos_platform_app);
  file-scan worker uses `withTenant` on the platform pool; outbox worker writes platform GUCs on the
  platform role (role binding already authoritative). Merchant quota expiry is a platform path.
- Test usage: 69 `withTenant` call sites, 8 raw `set_config`, 4 assertion references.

## 7. Six mandated questions (from the task brief)
1. Is `session_user` always the real merchant DB login? No — it is always `gcos_app` for merchants.
2. Do merchants share a DB login? Yes — all merchants use `gcos_app`; `session_user` cannot distinguish them.
3. Where is `app.tenant_id` set? By `withTenant()`/`withVerifiedTenant()` (SET LOCAL) and by the 0067 setter.
4. Can a normal role change it in the same transaction? Yes — `set_config(..., true)` is USERSET.
5. How does a SECURITY DEFINER function distinguish a real authorized tenant from a call parameter?
   Today: 0075 does it correctly via HMAC assertion; 0074-era helpers do not. R1.3.3 generalizes the 0075 model.
6. Can pooling / nested transactions / async tasks cause context bleed? `SET LOCAL` + `client.release()`
   in `finally` bound to COMMIT/ROLLBACK prevent bleed; the attack suite verifies this explicitly.

## 8. Findings and risk levels
- F-01 (P0): `gcos_tenant_id()` trusts a raw caller-writable GUC; 144 policies inherit the forgery path.
- F-02 (P0): 30 policies inline raw GUC, same path, outside `gcos_tenant_id()` coverage.
- F-03 (P1): 0067 setter NULL-user bypass + seal secret exposure; verifier forgeable in-session.
- F-04 (P1): 0058 `ops_sla_rule_platform_write` still trusts forgeable platform GUCs.
- F-05 (P1, production): no global `GCOS_TENANT_ASSERTION_SECRET` in test/CI config; production must
  configure it and the matching DB secret or every merchant request fails closed (BLOCKED_AUTH).
- F-06 (info): `gcos_tenant_ctx_owner` is BYPASSRLS (NOLOGIN) — acceptable for definer validation,
  mirrors the established platform pattern; no login role gets BYPASSRLS.

## 9. Files changed this round
- NEW `infrastructure/db/0076_phase38_r1_3_3_global_tenant_rls_trust.sql` (+ `.down.sql`)
- `apps/api/src/db/database.module.ts`, `tenant-assertion.ts`, `tenant-context-boundary.ts` (global trusted context)
- `apps/api/vitest.config.ts` (inject test secret globally)
- NEW `apps/api/src/unified/phase38-r1-3-3-global-rls-attack.integration.test.ts` (SEC-001..024)
- NEW `scripts/r1_3_3_pg16_migration_drill.sh`
- `docs/delivery/.../remediation-r1.3.3/` (00-14 + evidence)
