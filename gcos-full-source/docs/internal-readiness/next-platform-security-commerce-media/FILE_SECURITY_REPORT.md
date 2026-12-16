# File Security Report — download authorization closure

Work package: GCOS-NEXT-PLATFORM-SECURITY-COMMERCE-AND-MEDIA-CLOSURE-001 (Group B)
Status: **AUTHORIZATION MODEL DONE / UNIT-VERIFIED**; 0064 landed after implementation and its five columns + append-only trigger match the writer.

## 1. Principle

`fileId` is not an authorization. `GET /files/:id/download-url` re-evaluates every gate on every call and never trusts the path id.

## 2. Decision pipeline (`apps/api/src/files/file-authorization.ts`)

`authorizeDownload(file, ctx)` is pure and ordered (most specific reason wins; the HTTP response is always a uniform 403 `FILE_ACCESS_DENIED` — the reason is written only to the append-only security event):

| # | Gate | Deny reason |
| --- | --- | --- |
| 1 | file exists inside the caller's tenant | `RESOURCE_NOT_FOUND` |
| 2 | `file.tenant_id === session.tenant_id` | `TENANT_MISMATCH` |
| 3 | actor allowed to download (`role !== 'buyer'`) | `NO_DOWNLOAD_PERMISSION` |
| 4 | purpose ∈ `{product_cover, digital_delivery}`, role not `buyer` | `MERCHANT_BINDING_MISMATCH` |
| 5 | security state: `quarantined+infected` | `INFECTED` |
| 5 | `quarantined+error` | `SCAN_FAILED` |
| 5 | `quarantined+scanning` | `QUARANTINED` |
| 5 | `quarantined+pending` or any non-`available` | `NOT_SCANNED` |
| 5 | clean but no verified `final_object_key/version` | `QUARANTINED` |
| 6 | bound to a non-archived product of the tenant | `NO_DOWNLOAD_PERMISSION` |
| 7 | link lifetime ≤ 15 min (`clampDownloadTtl`) | `LINK_EXPIRED` |

Only `status = 'available' AND scan_status = 'clean' AND final_object_key IS NOT NULL AND final_version_id IS NOT NULL` passes. Unscanned, scanning, failed, infected and quarantined files are all denied.

Every denial writes `file_security_event(event_type='DOWNLOAD_DENIED', reason_code=<one of the 9>, actor_id, actor_role, resource_type='file_object', resource_id=fileId, request_id)` inside the same tenant transaction before the 403 is thrown. Success also returns `expires_at` (ISO-8601) alongside `download_url` / `expires_in`.

`TENANT_MISMATCH` is unreachable through the RLS-scoped query (a cross-tenant row is invisible and is reported as `RESOURCE_NOT_FOUND`). It becomes reachable only if a platform-scoped existence probe is authorised later; the code path already handles it, and cross-tenant ids never leak existence.

## 3. 0064 compatibility

0064 adds `reason_code`, `actor_role`, `resource_type`, `resource_id`, `request_id` (checked against `0064_phase_file_download_authorization.sql`) plus an append-only trigger. `writeFileSecurityEvent` probes `information_schema.columns` once per connection: when the five columns exist they are written as columns; otherwise the same values are persisted inside `detail` JSON on the frozen 0059 schema. No security evidence is lost. `confirmUpload` uses the same writer.

## 4. Upload chain (existing, verified by reading)

`confirmUpload` already enforces: server-side size equality, declared content-type equality, SHA-256 from stored bytes, magic-byte sniffing, extension/type allowlist per purpose, per-purpose size ceiling, and persists failures as `quarantined + BLOCKED:<code>` with a security event; a passing file is quarantined and enqueued for scanning, never made available. `FileScanWorkerService` claims via `gcos_file_scan_claim`, re-verifies size/SHA-256, scans (Mock by default, ClamAV adapter optional), retries up to 3 attempts, then writes `SCAN_CLEAN` / `SCAN_INFECTED` / `SCAN_FAILED`. It now injects `PLATFORM_DATABASE_POOL`.

Not changed: browser MIME and filename are never trusted on their own (magic bytes are authoritative). Real MinIO / ClamAV remain **BLOCKED_EXTERNAL** (not provisioned in this round).

## 5. D-004 recommendation (decision material, not a decision)

| Option | Pros | Cons | Recommendation |
| --- | --- | --- | --- |
| A. Keep in-process `S3Client` + `ClamAvFileScanner` as today | No new infra, tests already pass | Scan runs in API process; no queue isolation; timeout handling per-call | Acceptable for pilot only |
| B. Move scanning to a dedicated worker process (BullMQ already wired) consuming `FILE_SCAN_QUEUE` | Isolation from API event loop, natural retry/backoff, independent scaling | Needs a deployable worker unit + Redis HA | **Recommended target** |
| C. Synchronous scan inside `confirmUpload` | Simplest state machine | Request latency and DoS surface on large files; no retry | Reject |
| D. External managed AV / object-store scanning service | Offloads signatures | New vendor, data-residency review, cost | Defer until volume justifies |

Scan policy proposal for D-004: hard timeout per scan (30 s), max 3 attempts with exponential backoff, quarantine as the default state, `scan_attempts` incremented by the claim function, rescan only through `POST /files/:id/rescan` which creates a new immutable upload attempt and records `SCAN_RETRY`-class evidence, and no path that turns a quarantined file into `available` without a `SCAN_CLEAN` verdict.

## 6. Verification actually run

- `apps/api/src/files/file-authorization.test.ts` — 18 tests: all 9 deny reasons, clean-only rule, TTL clamp, expiry, extended-column insert and 0059 fallback. All pass.
- Full `vitest run` in `apps/api`: 1758 passed / 218 skipped, exit 0. `tsc --noEmit`: exit 0.
- Not executed: real PG16 + MinIO + ClamAV integration (`file.service.test.ts` is gated behind `RUN_DB_TESTS/RUN_S3_TESTS/RUN_SCAN_TESTS` and was skipped). The 0064 columns were not exercised against a live database by backend-lead.
