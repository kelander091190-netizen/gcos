# Security and RLS Final Report

GENERATED_AT: 2026-12-09T23:14:15+08:00

## Passed

- Frozen security files unchanged: session.guard, platform.guard, payment-state-machine.
- Sensitive scan: 14,313 files, 0 hit after excluding 23 scanner-self pattern files.
- API/Web/Worker/build/typecheck/lint/format gates PASS.
- `gcos_app` has `rolbypassrls=false`.
- `product` and `customer_order` have ENABLE + FORCE RLS.
- E2E negative controls preserved: refund 422 and buyer identity 401 were not bypassed.

## Documented gaps

- `buyer_identity_link` is not FORCE RLS.
- `ops_ticket` and `ops_dispute` are not FORCE RLS.
- `public.identity_entity` is missing.
- Production MFA enforce remains unauthorized.
- Real Provider webhook signature/replay, disputes, funds, identity documents and production email are not verified.

## Final

SECURITY_REGRESSION: PASS_WITH_DOCUMENTED_GAPS
TENANT_ISOLATION: PASS_WITH_DOCUMENTED_GAPS
