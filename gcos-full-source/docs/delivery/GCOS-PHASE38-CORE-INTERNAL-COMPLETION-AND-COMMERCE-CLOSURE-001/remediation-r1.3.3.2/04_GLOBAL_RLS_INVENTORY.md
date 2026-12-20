# R1.3.3.2 — Global RLS Inventory (live PG16 catalog)

Source: isolated PG16 `gcos_r1_3_3_2_pg16_test` after 0077 Re-Up; read from `pg_class`, `pg_policy`, `pg_get_expr()`, `pg_proc`, `pg_roles`. Raw SQL and output: `evidence/rls_catalog_query_output_r1_3_3_2.log`.

| Metric | Value |
|---|---:|
| RLS tables | 124 |
| FORCE RLS tables | 124 |
| Policies | 131 |
| Policies using tenant trusted helpers | 119 |
| Policies using buyer trusted helper | 2 |
| Policies reading raw `app.user_id` | 0 |
| Policies reading raw `app.platform_ops_scope` | 0 |
| SECURITY DEFINER functions | 132 |
| `gcos_app.rolbypassrls` | false |

## Classification of buyer-owned resources

- `ops_dispute`, `ops_dispute_evidence`: buyer branches (`tenant_id IS NULL`) were the only RLS policies keyed on raw `app.user_id`; now use `gcos_trusted_buyer_id()`.
- `order_access`: tenant-only policy via `gcos_tenant_id()` plus a definer token resolver; no raw buyer GUC branch.
- `cart`, `checkout_attempt`, `buyer_session`, `buyer_identity`, `claim_token`, `guest_order_trust_anchor`, `refund_request`, `ops_ticket`: buyer reference is server-derived and passed to definer/resolver functions; no raw-GUC RLS identity branch found in the live catalog.

Public/shared reference tables (e.g. `media_channel_provider`) retain their documented read-all policy; no private row is exposed by it.
