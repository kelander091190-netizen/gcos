# R1.3.3.2 — Worker Identity & Capability

## Verified

- Workers that run tenant business actions use `withTenant(pool, { tenantId, userId })` or a metered executor with a server-resolved user; the tenant assertion is signed by the trusted application tier.
- Ops/worker database paths no longer write raw buyer GUCs as identity: `applyBuyerAssertionContext()` signs the buyer principal.
- Platform/system worker reads use the privileged role whitelist in `gcos_trusted_platform_actor_id()`; ordinary `gcos_app` cannot forge it (BUY-014).
- No worker uses a superuser or BYPASSRLS connection for a business path; `gcos_app.rolbypassrls=false` in the live catalog.

## Disclosed gap

A dedicated per-worker role/capability matrix (MediaDistributionWorker, QuotaExpiryWorker, file/ClamAV workers, BullMQ handlers) is not newly authored in this task. Existing workers inherit the trusted app-tier identity and are covered by tenant/buyer/platform attack tests. Role-level least-privilege hardening for every worker remains `PARTIAL` and is listed in `13_KNOWN_GAPS.md`; it is not represented as a PASS beyond the verified paths.
