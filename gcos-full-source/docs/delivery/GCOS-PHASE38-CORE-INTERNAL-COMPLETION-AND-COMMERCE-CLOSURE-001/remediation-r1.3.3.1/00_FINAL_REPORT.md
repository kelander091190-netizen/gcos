# R1.3.3.1 — Identity Closure and Final Remediation — Final Report

Task: `GCOS-PHASE38-R1.3.3.1-IDENTITY-CLOSURE-AND-FINAL-REMEDIATION-001`
Baseline: delivery HEAD `2cec4d91` (verified via git + GitHub API), implementation commit
`e5fe0e6e` present, main `aeeb3af` unchanged.

## 1. What this round did

1. **SEC-014 fixed** — the original test never exercised membership; it is preserved verbatim
   as `SEC-014-legacy` and a real `SEC-014-MEMBER` attack was added (valid HMAC for (T,UB) where
   UB is not a member of T → `gcos_trusted_tenant_id()` NULL, 0 rows, transaction healthy,
   positive control intact). 25/25 attack tests PASS.
2. **Full call graph verified** — 193 production `withTenant` call sites audited; no client
   tenantId/userId used to sign assertions; no business use of the disabled 0067 setter;
   connection/rollback hygiene verified. NestJS real TestingModule chain 8/8 PASS.
3. **RLS counts corrected** — replaced text-search figures with live PG16 catalog truth:
   124 RLS tables (all FORCE), 131 policies, 117 trusted-helper, 3 raw-GUC (global reference +
   buyer branches), 11 other, 129 SECURITY DEFINER functions.
4. **Buyer gap re-confirmed** — real `gcos_app` forgery of `app.user_id` reads another buyer's
   dispute; kept as an independent blocker with a dedicated Buyer Assertion design.
5. **Compatibility checked** — found one tenant-only assertion fail-closed gap (availability,
   not forgery), recorded honestly.
6. **All regressions re-run** — 84/84 protection, 2270 API tests, 22 worker, typecheck/build/
   lint, PG16 Up/Down/Re-Up, sensitive scan.

## 2. Source changes (code)

- `apps/api/src/unified/phase38-r1-3-3-global-rls-attack.integration.test.ts` — SEC-014 fix.
- `apps/api/src/unified/phase38-r1-3-3-1-nestjs-call-chain.integration.test.ts` — new NestJS chain test.

No migration, guard, RLS policy or production business code was changed. Frozen 0072–0076
untouched. No test deleted, skipped or weakened.

## 3. Gates

```
INTERNAL_TENANT_SECURITY_GATE:  PASS
INTERNAL_BUYER_SECURITY_GATE:   BLOCKED
INTERNAL_COMMERCE_GATE:         PASS
APPLICATION_COMPATIBILITY_GATE: CONDITIONAL
PRODUCTION_READINESS:           NOT_READY
DEPLOYMENT_READINESS:           CONDITIONAL
```

Rationale:
- Tenant security PASS: 24 original attacks + SEC-014-MEMBER + NestJS chain all pass; no
  merchant forgery path; zero raw-GUC policies on tenant-private rows.
- Buyer security BLOCKED: real Buyer-to-Buyer forgery re-confirmed; not auto-passed from tenant.
- Commerce PASS: 84/84 protection + full API/worker regression green.
- Application compatibility CONDITIONAL: tenant-only repository read path fails closed on
  0076 (availability), documented with fix design.
- Production NOT_READY: buyer blocker + compatibility gap + production secret not configured.
- Deployment CONDITIONAL: internal delivery acceptable; production gated on the above.

## 4. Evidence index

See `12_SOURCE_CHANGE_MANIFEST.csv`, `13_SHA256_MANIFEST.csv`, `evidence/` (attack logs,
NestJS logs, RLS catalog query + output, PG16 drill, protection regression, API/worker/typecheck/
build/lint/ledger/sensitive scan, backup K bootstrap+verify, preserved J failure).
