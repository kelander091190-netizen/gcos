# Database Persistence Report

GENERATED_AT: 2026-12-09T23:14:15+08:00

## Runtime evidence

- Isolated DB: `gcos_phase8_e2e_pg16_rt_001` on `gcos-mvp05-s2-pg16-test`.
- API started with PostgreSQL modes for OPS/Outbox/AccountLifecycle; no production DB used.
- E2E write/read: orders, mock payment, fulfillment facts, team invitations, tickets, disputes, finance approval and period lock all produced 2xx HTTP results.
- Restart read-back after API process restart: invitations 200, members 200, approval 200, period_state 200, tickets 200, disputes 200.

## RLS and schema snapshot

```text
RLS|buyer_identity_link|false|false
RLS|customer_order|true|true
RLS|ops_dispute|false|false
RLS|ops_ticket|false|false
RLS|product|true|true
ROLE|gcos_app|false
IDENTITY_ENTITY|MISSING
```

## Frozen migration boundary

- Migration 0028 / 0042 / 0043 not executed by this task.
- Migration 0043 Up SHA-256 unchanged: `fec919d2f43b8d409dcdd304412e72b2fa79d71cceb7f3ea8b6e024699f61fac`.
- V2 registry/ledger evidence remains 54/54 file-level PASS; unregistered migrations remain unregistered.

## Final

DATABASE_PERSISTENCE: PASS_WITH_GAPS
