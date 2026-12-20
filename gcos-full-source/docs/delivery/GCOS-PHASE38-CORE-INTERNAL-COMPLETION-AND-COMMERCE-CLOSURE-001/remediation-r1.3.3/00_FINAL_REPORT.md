# 00 — Final Report (R1.3.3)

Task: `GCOS-PHASE38-R1.3.3-GLOBAL-TENANT-RLS-TRUST-AND-ISOLATION-CLOSURE-001`

## 0. Objective (verbatim intent)

Close the path by which an ordinary application database role can use forged custom
GUCs, the legacy tenant-context setter, or pooled-context residue to reach another
tenant's data — across the whole GCOS tenant data boundary, not just the quota module.

## 1. Baseline and gates

- Remote delivery HEAD verified (independent read): `bd2f41152f88d0106c5ea91e4df585b063dd43fb` — matches expected.
- main HEAD: `aeeb3afde795c2aa420bf9b8df99c031f2bffa6c` — unchanged.
- Safety backup: Bootstrap PASS + independent Verify PASS on `I:/GCOS_R1_3_3_SAFETY_20261220I`
  (34741 files / 2417978099 bytes / key 48/48 / restore 35/35 / mismatches 0). Two
  failed attempts preserved, never cleaned. No source was modified before both gates passed.

## 2. What changed

- New migration `0076_phase38_r1_3_3_global_tenant_rls_trust.sql` (+ `.down.sql`):
  trusted tenant/user identity helpers backed by 0075's HMAC assertion, membership
  binding, 13 inline policies + `quota_reservation_isolation` switched to the trusted
  helper, 0067 legacy entry retired, 0058 platform-write policy role-bound, safety
  assertions. Frozen 0072–0075 untouched.
- Application: `vitest.config.ts` injects a deterministic test assertion secret so the
  fail-closed identity model does not break offline tests (production must supply the
  real key). The 3 R1.3.2 identity source files are unchanged from baseline.
- New real-PG16 attack suite `phase38-r1-3-3-global-rls-attack.integration.test.ts`
  (SEC-001..024) and isolated drill script `r1_3_3_pg16_migration_drill.sh`.

## 3. P0 gap found and fixed during this round (material)

The initial audit/0076 draft under-counted raw-GUC policies and a live attack proved
`quota_reservation_isolation` still leaked another tenant's reservation with a bare
forged `app.tenant_id`. The drill's `raw_guc_policy_count=0` was a false negative.
The policy was corrected in 0076 Up/Down, the drill counter fixed to use `pg_get_expr()`,
SEC-002/003 turned from false positives into genuine seeded attacks, and everything
re-run: final state `raw_guc_policy_count=3`, `quota_reservation_trusted=true`,
24/24 attacks PASS. See 03 §5, 04 §4, 10 §1.

## 4. Verification summary

| Area | Result |
|---|---|
| Global RLS attacks SEC-001..024 | 24/24 PASS |
| PG16 migration Up/Down/Re-Up | PASS |
| Context isolation + R1.3.2 attack | 31/31 PASS |
| Protection regression | 84/84 PASS |
| Commerce / worker regression | all PASS (see 06) |
| Quota idempotency | 6/6 PASS |
| API full suite | 2261 passed / 0 failed (273 env-gated SKIP) |
| Worker unit / typecheck / build / lint / sensitive scan | PASS |

## 5. Gate decisions

```
INTERNAL_SECURITY_GATE: PASS
INTERNAL_COMMERCE_GATE: PASS
PRODUCTION_READINESS:   NOT_READY
DEPLOYMENT_READINESS:   CONDITIONAL
```

- `INTERNAL_SECURITY_GATE: PASS` is scoped to this brief's stated objective — the
  **tenant** data access boundary. Every tenant-level forgery path in scope is closed
  and proven by 24/24 real attacks. A **buyer-identity** boundary (`ops_dispute`,
  tenant_id IS NULL, raw `app.user_id`) remains open and is explicitly carved out in
  `10_KNOWN_GAPS.md` §2; it is not tenant data and needs a separate buyer-assertion
  design. If the auditor interprets "whole boundary" to include buyer data, this gate
  should be downgraded to BLOCKED pending that design — the evidence is provided for
  an independent judgement.
- `PRODUCTION_READINESS: NOT_READY` — production HMAC secret not provisioned (F-05);
  buyer-identity gap open; no production migration performed.
- `DEPLOYMENT_READINESS: CONDITIONAL` — isolated drill passes; gated on production
  key provisioning and the buyer-identity decision.

## 6. Deliverables index

See 01–13 and `evidence/`. `12_SOURCE_CHANGE_MANIFEST.csv` and
`13_SHA256_MANIFEST.csv` are generated from the real diff against baseline `bd2f4115`.

## 7. Stop condition

Per the task, after commit + push to the delivery branch and remote HEAD verification,
execution stops. No R1.3.4 is started. Awaiting independent GitHub audit.
