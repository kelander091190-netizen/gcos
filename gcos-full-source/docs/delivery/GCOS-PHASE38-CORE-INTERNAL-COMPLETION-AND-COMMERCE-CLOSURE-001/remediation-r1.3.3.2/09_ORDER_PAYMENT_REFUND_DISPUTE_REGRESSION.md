# R1.3.3.2 — Order / Payment / Refund / Dispute Regression

No order, payment, refund or finance module was rewritten. The task verified that the new identity boundary does not break existing capabilities and closes the dispute forgery path.

- Dispute: 14/14 real PG16 tests cover buyer-to-buyer, buyer evidence, merchant tenant branch, platform branch and platform impersonation. All PASS.
- Order/payment/refund: retained API regression PASS; no new raw identity field accepted from a client.
- Finance: no change to the R1.2/R1.3 CSV-formula and approval-concurrency protections; no production fund movement.
- Payment state machine, `fact.to` fulfillment exit, webhook signature semantics and frozen files unchanged.

Real fund charge/refund/settlement, real Provider callbacks and real identity verification remain `BLOCKED_EXTERNAL` and are not represented as internal defects or as completed work.
