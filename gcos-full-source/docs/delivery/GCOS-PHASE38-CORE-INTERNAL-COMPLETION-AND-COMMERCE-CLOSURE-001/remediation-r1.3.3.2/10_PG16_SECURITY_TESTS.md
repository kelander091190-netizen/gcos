# R1.3.3.2 — Real PG16 Security Tests

Environment: `postgres:16.6` container `gcos-r1-3-1-pg16`, isolated database `gcos_r1_3_3_2_pg16_test`, NOLOGIN/NOSUPERUSER/NOBYPASSRLS verifier owners, ordinary `gcos_app` for all business/attack statements. Admin pool used only for seeding and final-state assertions.

| Suite | Result | Evidence |
|---|---:|---|
| 0077 Up / safe Down / Re-Up drill | PASS | `evidence/pg16_r1_3_3_2_migration_drill.log` |
| Buyer identity BUY-001..014 | 14/14 PASS | `evidence/buyer_assertion_attack_r1_3_3_2.log` |
| Service tenant read SVC-001..004 | 4/4 PASS | `evidence/service_tenant_read_r1_3_3_2.log` |
| Retained R1.3.3 + R1.3.3.1 security suites | 33/33 PASS | `evidence/prior_security_regression_r1_3_3_2.log` |
| Live catalog inventory | 124 RLS / 124 FORCE / 131 policies / 0 raw user / 0 raw platform | `evidence/rls_catalog_query_output_r1_3_3_2.log` |

Every attack case records committed state, visible rows and SQLSTATE on failure; no case is inferred from source text alone. Two real defects were found and fixed during this run: raw buyer GUC identity (pre-existing R1.3.3.1 blocker) and platform GUC impersonation (newly exposed by BUY-014).
