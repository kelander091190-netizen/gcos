# GCOS Unified Implementation — Source Baseline

GENERATED_AT: 2026-12-09T22:48:25+08:00

This baseline is the single read-only pre-implementation check required by `GCOS-UNIFIED-REMAINING-IMPLEMENTATION-AND-INTEGRATION-001`. It does not modify PRD status.

## SOURCE_BASELINE

- Workspace: `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
- Git repository: NO (`git` metadata absent; file hashes are the change baseline)
- Scanned files excluding node_modules/.next/dist/build/coverage/.git/.workbuddy/.venvs: 14,372
- `page.tsx` files observed: 78 (includes pages outside the 77-page formal handoff inventory; reconciliation required)
- Controller source files containing `@Controller`: 48
- HTTP decorator occurrences: 297 (raw source count; formal API contract remains 276 operations / 247 paths)

## PRD_MATRIX_BASELINE

- PRD DOCX SHA-256: `771f4cd711d13868645b787e0607fc5b5ad3578b93d7c0a130556557c2c132fd`
- `matrix_136.json` SHA-256: `0a5257998e946a86a915699e7a4ed7c1c3f0ac0fbec9778de28ced2a51c4cd97`
- 136 requirements parsed; statuses: DONE 51 / PARTIAL 53 / NOT_IMPLEMENTED 15 / BLOCKED_EXTERNAL 8 / BLOCKED_AUTH 9.
- Original matrix remains unchanged and is not a target for completion-rate edits.

## MIGRATION_BASELINE

- 0043 Up SHA-256: `fec919d2f43b8d409dcdd304412e72b2fa79d71cceb7f3ea8b6e024699f61fac`
- 0043 Up/Down files exist; 0028 / 0042 / 0043 remain UNEXECUTED / UNREGISTERED in prior evidence.
- `public.identity_entity` remains absent in the isolated database per Phase24 evidence; no manual schema creation is authorized.

## API_BASELINE

- Formal frontend handoff manifest SHA-256: `e5f8c0ec4fef9daf0820d316754ae566d3deb16bd475e16559717afae1df89b3`
- Formal API baseline: 276 operations / 247 unique paths / 43 controllers / OpenAPI 3.0.3.

## DATABASE_BASELINE

- Existing migrations cover auth/tenant, store/product, files, orders/delivery, platform ops, website builder, buyer identity/session, quotes, payment intake, refunds, financial ledger, ops/outbox/lifecycle, provider foundation, merchant RBAC, reporting, W3 templates and idempotency.
- No migration file defines subscription plans, usage quotas, SLA records, incident records, or fee-simulation records. Features requiring those tables remain SCHEMA_GAP unless implemented as explicitly non-authoritative domain logic.

## SECURITY_BASELINE

- `session.guard.ts` SHA-256: `ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de`
- `platform.guard.ts` SHA-256: `1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81`
- `payment-state-machine.ts` SHA-256: `b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9`
- Frozen hashes match the Phase24 baseline. No frozen file has been modified.

## FRONTEND_BASELINE

- Existing formal handoff package present in `docs/frontend-handoff/` with 28-file manifest.
- No separate Web AI delivered frontend workspace was detected in this local workspace before implementation. Final integration will therefore verify contracts against the existing frontend source and record Web AI delivery as NOT_PROVIDED if it remains absent.

## W3_BASELINE

- Single Website/Page/Block/Renderer/Version/Release/Publish engine remains authoritative.
- 54 block schemas are registered in `apps/api/src/website/block-registry.ts`; W3 D2 full browser matrix has not been rerun in this task yet.

## EXTERNAL_BLOCKERS

- Provider contracts/Sandbox/corridor/KYB/tax/legal confirmations remain unavailable.
- Real MinIO/ClamAV/BullMQ scanning environment remains unavailable; file scan result must remain `BLOCKED_EXTERNAL` / `UNVERIFIED`.
- Real provider webhooks, disputes, refunds, identity providers, email/SMS delivery remain unavailable.

## AUTHORIZATION_BLOCKERS

- Migration 0028/0042/0043 Up/Down, online cutover, production DB/deploy, real Provider, real funds, real identity documents, production email/SMS, commercial MFA enforce, and the 9 BLOCKED_AUTH product features remain unauthorized.

## Phase24 evidence baseline

- `PHASE24_FINAL_READINESS_DECISION.md` SHA-256: `37210d5d95674b80f59f89b368e2e6474a9f743c2859e7ca189fe929ad86f601`
- Phase24 source changes observed at 20:48–20:49; docs/frontend-handoff and unified inventory files modified later are read-only deliverables, not business source changes.

## Major conflicts

- No frozen hash mismatch.
- No PRD matrix drift.
- No evidence of unauthorized migration execution performed by this task.
- Raw source counts differ slightly from formal contract counts; formal OpenAPI/API inventory remains authoritative until regenerated and gated.
