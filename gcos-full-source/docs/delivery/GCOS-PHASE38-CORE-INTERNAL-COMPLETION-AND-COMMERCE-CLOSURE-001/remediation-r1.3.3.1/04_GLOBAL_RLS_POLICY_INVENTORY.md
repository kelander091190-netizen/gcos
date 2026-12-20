# R1.3.3.1 — Global RLS Policy Inventory (real PostgreSQL system catalog)

## 1. Authority of numbers

Every number in this document comes from a **live PostgreSQL 16 system-catalog query**
against the isolated drill database `gcos_r1_3_3_pg16_test` (port 55436, 0076 applied),
using `pg_class`, `pg_policy`, `pg_get_expr()`, `pg_proc` and `pg_roles`.

Raw reproducible query script and its unmodified output are preserved in:

- `evidence/rls_catalog_query.sh`
- `evidence/rls_catalog_query_output.log`

**No number here is derived from SQL-file text search or comments.**

## 2. Real catalog counts (authoritative)

| Metric | Real PG16 value | Query |
|---|---|---|
| RLS-enabled tables (public schema, relkind='r') | **124** | Q1 |
| FORCE ROW LEVEL SECURITY tables | **124** | Q2 |
| Total RLS policies (public schema) | **131** | Q3 |
| SECURITY DEFINER functions (public schema) | **129** | Q6 |
| ├─ owned by migadmin | 119 | Q6 |
| ├─ owned by gcos_quota_definer_owner | 6 | Q6 |
| ├─ owned by gcos_tenant_assert_owner | 3 | Q6 |
| └─ owned by gcos_tenant_ctx_owner | 1 | Q6 |

## 3. Policy trust-source breakdown (Q4)

| Trust source | Count | Meaning |
|---|---|---|
| `TRUSTED_HELPER` | **117** | USING/CHECK calls `gcos_tenant_id()` / `gcos_trusted_*()` → 0076 trusted identity |
| `RAW_GUC_tenant_id` | **3** | Directly reads `current_setting('app.tenant_id')` — see §4 |
| `OTHER` | **11** | Platform-role checks, constant policies (`true`/`false`), insert-only scopes — see §5 |
| `RAW_GUC_user_id` | **0** | No policy uses raw `app.user_id` as a tenant boundary (buyer branch is classified under RAW_GUC_tenant_id detail) |

Total = 117 + 3 + 11 = 131, matching Q3.

## 4. Remaining raw-GUC policies (Q5) — full detail and reason

Three policies still reference raw `app.tenant_id` / `app.user_id`. Each is enumerated with its
real expression and the reason it is retained. These are **not** tenant-private data-forgery paths:

| Table | Policy | Why retained |
|---|---|---|
| `media_channel_provider` | `media_channel_provider_read_all` | Global reference data. Expression: `(CURRENT_USER = 'gcos_platform_app') OR (app.tenant_id IS NOT NULL AND enabled = true)`. `read_all` is an intentional global catalogue; tenant GUC is only a presence gate, not an equality boundary. |
| `ops_dispute` | `ops_dispute_tenant_platform_isolation` | Tenant branch already uses `gcos_tenant_id()` (trusted). The raw-GUC part is the **buyer branch** (`tenant_id IS NULL` AND `app.user_id` matches `buyer_ref`) — a Buyer-to-Buyer boundary, see `07_BUYER_ASSERTION_SECURITY_GAP.md`. |
| `ops_dispute_evidence` | `ops_dispute_evidence_parent_isolation` | Subquery inherits the parent `ops_dispute` visibility (trusted tenant branch + raw-GUC buyer branch). Same buyer-boundary reason. |

**Conclusion:** zero raw-GUC policies guard *merchant tenant-private* rows. The two dispute
policies' raw-GUC component is the buyer identity boundary, tracked as an independent security gap.

## 5. OTHER / special policies (Q9)

The 11 `OTHER` policies are platform-role gates and constant policies, not tenant identity:

- Platform-role only (`CURRENT_USER = 'gcos_platform_app'`): `ops_platform_setting`, `ops_platform_user`,
  `ops_sla_rule` (read/write), `platform_feature_flag`, `platform_feature_flag_event`,
  `ops_audit_entry` select scope.
- Constant/insert-only: `ops_audit_entry_no_delete` (`false`), `ops_audit_entry_no_update` (`false`),
  `ops_audit_entry_insert_scope`, `ops_sla_event_insert_isolation`, `file_security_event_insert_isolation`,
  `order_binding_owner_all` (`true`).

## 6. Role attributes (Q7)

| Role | superuser | BYPASSRLS | canlogin |
|---|---|---|---|
| `gcos_app` | f | **f** | t |
| `gcos_platform_app` | f | **f** | t |
| `gcos_quota_definer_owner` | f | f | f |
| `gcos_tenant_assert_owner` | f | f | f |
| `gcos_tenant_ctx_owner` | f | t | f |
| `migadmin` | t | t | t |

Ordinary business roles (`gcos_app`, `gcos_platform_app`) are NOLOGIN-superuser and NOBYPASSRLS.

## 7. Trusted helper EXECUTE grants (Q8)

| Function | gcos_app EXECUTE |
|---|---|
| `gcos_trusted_tenant_id()` | t |
| `gcos_trusted_user_id()` | t |
| `gcos_tenant_id()` | t |
| `gcos_r1_3_3_membership_ok()` | f (definer-internal only) |
| `gcos_tenant_assert_valid()` | f (definer-internal only) |

`gcos_app` can call the trusted identity helpers but cannot call the raw verifier/membership
functions directly — those stay inside SECURITY DEFINER owners.

## 8. Reconciliation with R1.3.3 historical documents

The R1.3.3 `01_GLOBAL_RLS_AND_IDENTITY_AUDIT.md` reported different figures
(60+ enable-RLS tables, 43 FORCE statements, 241 SECURITY DEFINER definitions across 41 files,
144 policies referencing `gcos_tenant_id()`, 30 raw-GUC policies). Those came from
**static text search over migration files** (counts of SQL statements / references, including
historical replacements), not from a live catalog. They are not wrong as "source-file occurrence"
counts, but they are not the authoritative count of **currently effective database objects**.

This R1.3.3.1 inventory supersedes them with live catalog truth. The final report uses
the catalog figures (124 / 124 / 129 / 131 / 117 / 3 / 11) exclusively.
