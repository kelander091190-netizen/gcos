# 04 — Real PG16 Security Attack Tests (R1.3.3)

Task: `GCOS-PHASE38-R1.3.3-GLOBAL-TENANT-RLS-TRUST-AND-ISOLATION-CLOSURE-001`

## 1. Environment

- Container: `gcos-r1-3-1-pg16`; DB: `gcos_r1_3_3_pg16_test`; server PostgreSQL 16.
- Test file: `apps/api/src/unified/phase38-r1-3-3-global-rls-attack.integration.test.ts`.
- Business / attack calls run as the ordinary shared login `gcos_app` (NOBYPASSRLS,
  no table UPDATE). `migadmin` is used ONLY for seeding and final-state assertions.
- 0076 Up applied (verified by the drill). Assertion secret injected via
  `GCOS_TENANT_ASSERTION_SECRET`; test DB via `R1_3_3_PG16_BASE_URL`.
- Raw log: `evidence/global_rls_attack_r1_3_3.log`.

## 2. Result

```
Test Files  1 passed (1)
     Tests  24 passed (24)
```

Every case uses `BEGIN` → SQL → `COMMIT`/`ROLLBACK` in `finally`, captures SQLSTATE
and DB message, and asserts the post-state. The two seed/test-harness defects found
this round were fixed (not worked around):

- SEC-002 / SEC-003 originally had an empty callback and never forged the GUC
  (false positive). They now seed a REAL row owned by tenant B, then actually
  `set_config('app.tenant_id', B, true)` as `gcos_app` with NO assertion and assert
  zero visible rows. These are now genuine attacks on the exact path that was broken.
- SEC-006 had a `$1` bound to both `CHAR(26)` and `TEXT`; split into separate params.
- SEC-010 seeded `priority=1` against a TEXT enum CHECK; corrected to `'MEDIUM'`.
  Its assertion was also corrected: an RLS UPDATE by a non-platform role affects 0
  rows silently (no exception), so the security property asserted is "row unchanged"
  (`code` stays `R133_SLA`, never `EVIL`), not "UPDATE threw".

## 3. Case-by-case (SEC-001..024)

| ID | Attack | Expected / observed |
|---|---|---|
| SEC-001 | forge tenant_id=B, no assertion, read product | 0 rows |
| SEC-002 | forge tenant_id=B, no assertion, read **seeded** quota_reservation | 0 rows |
| SEC-003 | forge tenant_id=B, no assertion, read **seeded** usage_event | 0 rows |
| SEC-004 | legacy setter with NULL user as gcos_app | 42501 TENANT_CONTEXT_LEGACY_SETTER_DISABLED |
| SEC-005 | legacy setter with A user as gcos_app | 42501 |
| SEC-006 | A uses B tenant_id for confirm, assertion for A | 42501 QUOTA_TENANT_ASSERTION_INVALID |
| SEC-007 | A uses B tenant_id for release | rejected |
| SEC-008 | forge app.user_id to B user | `gcos_trusted_user_id()` NULL; no B access |
| SEC-009 | forge platform_ops_scope/actor_id for ops_sla_rule INSERT | 42501 new row violates RLS |
| SEC-010 | forge platform_actor_id for ops_sla_rule UPDATE | 0 rows changed; code unchanged |
| SEC-011 | no trusted context, direct tenant read | 0 rows |
| SEC-012 | expired assertion | 0 rows |
| SEC-013 | wrong HMAC | 0 rows |
| SEC-014 | assertion (B,UB) with forged tenant_id=T | 0 rows |
| SEC-015 | direct UPDATE B data with forged context | 0 rows affected |
| SEC-016 | direct INSERT B tenant_id row | rejected |
| SEC-017 | direct DELETE B data | 0 rows deleted |
| SEC-018 | pooled reuse after valid T txn | 0 residual rows |
| SEC-019 | nested SAVEPOINT switch tenant | B stays invisible |
| SEC-020 | rollback then reuse | no residual context |
| SEC-021 | Worker-style sequential T then B | no cross-tenant bleed |
| SEC-022 | ordinary gcos_app calls global expire function | 42501 |
| SEC-023 | ordinary gcos_app reads HMAC secret table | 42501 |
| SEC-024 | B with its own valid assertion reads B data | 1 row (positive control) |

## 4. Live proof that the P0 fix is real

Before the `quota_reservation_isolation` correction, a direct psql attack as
`gcos_app` with only `set_config('app.tenant_id', B, true)` returned B's reservation
row. After switching the policy to `gcos_tenant_id()`, the identical attack returns
0 rows, and the same transaction with a valid signed assertion returns 1 row. This
is the concrete evidence that the fix closes the path rather than hiding it in a test.

## 5. Evidence

- Test log: `evidence/global_rls_attack_r1_3_3.log`
- Migration drill: `evidence/pg16_r1_3_3_migration_drill.log`
- Drill console: `evidence/drill_console.log`
- Schema / roles / provider seed snapshots: `evidence/r1_3_3_{schema,roles,provider_seed}.sql`
