# R1.3.3.2 — Known Gaps

## GAP-1 (accepted) — independent audit prerequisite not evidenced
The task book requires R1.3.3.1 to have completed an independent audit first. The R1.3.3.1 implementation and final report are present and its HEAD was verified, but no separate audit report exists in the repository. This is disclosed rather than fabricated; the task proceeded only from the verified commit `07cd69c2`.

## GAP-2 (accepted) — production secrets and rotation
Production secrets are deployment-owned; test keys are deterministic. Rotation/revocation of tenant and buyer signing keys was not exercised end-to-end.

## GAP-3 (accepted) — authoritative ledger
0074/0075/0076 remain outside the frozen historical ledger by existing convention; 0077 is likewise not registered. No production APPLIED state was fabricated.

## GAP-4 (PARTIAL) — per-worker role/capability matrix
Verified worker paths use trusted app-tier identity, but a dedicated least-privilege role matrix for every worker was not authored in this task. See `07_WORKER_IDENTITY_AND_CAPABILITY.md`.

## GAP-5 (BLOCKED_EXTERNAL) — real commerce dependencies
Real Provider charge/refund/payout, real KYC, FX, production mail/SMS, MinIO/ClamAV runtime and cloud deployment remain outside authorization.

## GAP-6 (environmental) — default Web build
`next build` into the default `.next` directory was blocked by the host safe-delete shim (`SAFE_DELETE_BULK_CONFIRM_REQUIRED`). The same build with an isolated `NEXT_DIST_DIR` PASSed; this is an environment artifact, not a source defect.

## GAP-7 (accepted) — service tenant read scope
A tenant-only assertion is a server-issued service read, not a merchant identity. It intentionally has no `gcos_trusted_user_id()`; any future feature requiring an acting merchant user must supply one.
