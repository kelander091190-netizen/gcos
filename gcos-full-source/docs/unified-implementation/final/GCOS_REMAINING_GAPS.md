# Remaining Gaps

GENERATED_AT: 2026-12-09T23:14:15+08:00

## P0

- Migration 0028/0042/0043 remain unexecuted; `public.identity_entity` missing.
- Service fulfillment remains BLOCKED_MIGRATION_0043.
- Refund positive flow requires authoritative binding/settlement evidence; current 422 is correct.
- Buyer Master ID full binding remains 401.
- Real ClamAV/MinIO/Worker environment unavailable.

## P1

- `buyer_identity_link`, `ops_ticket`, `ops_dispute` not FORCE RLS.
- Risk/SLA persistence and API wiring remain schema-gapped.
- Subscription/usage domain modules are not persisted or API-exposed.
- Web AI independent UI deliverable not provided; W3 D2 full browser matrix not rerun.
- Default Repository modes remain unchanged; no online cutover.
- Finance concurrency/unlock audit requires deeper runtime matrix.

## P2

- Build emitted non-blocking autoprefixer warning.
- Web package `start` script does not expand `${WEB_PORT:-3000}` under Windows pnpm; explicit `next start -p 3000` was used for isolated runtime.
