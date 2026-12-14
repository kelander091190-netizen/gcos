# Business E2E Report

GENERATED_AT: 2026-12-09T23:14:15+08:00

## Environment

- API `http://127.0.0.1:3102`, Web `http://127.0.0.1:3000`, isolated PG16 and Redis.
- Mock payment explicitly enabled in development only; no real funds.

## Summary

```json
{
  "total_checks": 31,
  "http_2xx": 28,
  "expected_protected_422": 1,
  "unauthenticated_401": 1,
  "blocked_external": 1
}
```

## Key evidence

- Public W3 site, storefront, products, product detail: 200.
- Order create/mock pay/query and buyer order creation/payment: 201.
- Merchant order, buyer orders, fulfillment view: 200.
- Refund request: 422 `REFUND_AUTHORITATIVE_EVIDENCE_MISSING` — correct fail-closed result.
- Buyer identity links: 401 `AUTH_UNAUTHENTICATED` — still not closed.
- Team invite create/list/accept/member list: 201/200/201/200.
- Ops ticket create/list and dispute create/list: 201/200/201/200.
- Finance approval create/decide/read and period lock/read: 201/200/200/200/200 with unused period `2028-01`.
- W3 gallery/detail/public: 200.
- ClamAV: BLOCKED because no real ClamAV/MinIO/Worker runtime.

## Final

BUSINESS_WORKFLOW: PASS_WITH_GAPS
