# Step-up defect fixes — capability declaration + env TTL

Work package: `GCOS-PHASE-EVIDENCE-CLOSURE-AND-FINAL-VERIFICATION-001`
Declared HEAD `86b9750189a289ece6a569eb26e77f22946ae837`; local workspace has no `.git` metadata (`NO_GIT_METADATA`). Only `apps/api/src` source touched; no web, no Git, no I:, no production.

## 1. Defect 1 — provider upsert capability declaration

Evidence: `403 MERCHANT_FORBIDDEN` from `auth/merchant-role.guard.ts:33-38` before the interceptor (missing `@RequireMerchantPermission` metadata).

Fix:
- `apps/api/src/providers/merchant-provider-account.controller.ts:7-11` imports `MerchantPermission` (`auth/merchant-permissions.ts`) and `RequireMerchantPermission` (`auth/merchant-role.guard.ts` — the actual export location).
- `:19` `@RequireMerchantPermission(MerchantPermission.SETTINGS_MANAGE)` added on `POST /merchant/provider-account`, alongside `@RequireHighRiskStepUp('provider_account_upsert')` at `:18`. OWNER has all capabilities → behaviour unchanged; STAFF/FINANCE still denied.

Real HTTP (12-scenario derived runner `scripts/next_step_up_provider_http_backend.sh`, scratch DB `gcos_b_outbox_2892`, port 3140): the endpoint now reaches the ticket gate — `prv_01_unauth` 401, `prv_02_insufficient` denied, `prv_03_no_ticket` **403 `MFA_STEP_UP_REQUIRED`**, `prv_06_wrong_user` **403 `MFA_STEP_UP_CONTEXT_MISMATCH`**, `prv_09_replay_first` 201, `prv_10_replay_second` **403 `MFA_STEP_UP_REPLAY`**, `prv_11_mutated_payload` 201 (documented out-of-scope F2 behaviour).
The derived runner reused TOTP tickets issued minutes earlier; `prv_04_valid_ticket`, `prv_05_wrong_op` and `prv_07_wrong_scope` therefore failed with `MFA_STEP_UP_INVALID` (stale ticket), not with capability errors — reported as-is. A focused run with freshly issued tickets passed all probes (below).

## 2. Defect 2 — `GCOS_STEP_UP_TTL_MS` env now effective

- `apps/api/src/auth/step-up.service.ts:41-58`: exported `STEP_UP_TTL_ENV_KEY` and pure `resolveStepUpTtlMs(env, injected?)`; DI override wins, otherwise a positive integer env value is used, invalid/missing → 5-minute default.
- `:80-85`: constructor no longer defaults the injected token to 300000; it calls `resolveStepUpTtlMs(process.env, ttlMs)`.
- New `apps/api/src/auth/step-up-ttl.test.ts` (7 tests): env absent → 300000; `'1'` → 1; invalid (`0`, `-5`, `1.5`, garbage, empty) → 300000; DI override beats env; with env=1ms and a controllable clock, `consume()` immediately after issue throws **`MFA_STEP_UP_EXPIRED`**; ticket still valid within 1ms; DI 60000ms wins over env.

Real HTTP expired scenario (`scripts/next_step_up_provider_focused.sh`, API on port 3142 with `GCOS_STEP_UP_TTL_MS=1`, same isolated DB, session cookie from the same test run): `challenge_exp` 201 → wait 1s → POST provider upsert with that ticket → **403 `MFA_STEP_UP_EXPIRED`**. Focused summary `PASS=3 FAIL=0`; raw request/response files under `evidence/http_ticket_provider/focused/`.

Focused probes also confirmed the first fix end-to-end with fresh tickets: no ticket → `MFA_STEP_UP_REQUIRED`; fresh ticket → controller reached HTTP 201.

## 3. Tests / evidence

- `evidence/http_ticket_provider/DEFECT_FIX_TESTS.log`: `tsc --noEmit` exit 0; `vitest run src/auth src/settlement src/providers src/platform` exit 0 — 29 files passed / 5 skipped (34), 179 passed / 58 skipped (237).
- `evidence/http_ticket_provider/focused/`: raw `.headers/.body/.status` for `no_ticket`, `challenge`, `valid`, `challenge_exp`, `expired`, plus `api_3141.log`/`api_3142.log`.
- `evidence/http_ticket_provider/`: full 12-scenario runner log and per-request files (`prv_*`).
- `scripts/next_step_up_provider_http_backend.sh` (17,190 B, `721b87d3c7424da0`) — derived from security-lead's runner, provider-only, isolated DB/port/evidence directory.
- `scripts/next_step_up_provider_focused.sh` (4,789 B, `5354c650b14a734d`).

Changed source: `merchant-provider-account.controller.ts` 3,009 B `6ce97f235a962e88`; `step-up.service.ts` 7,097 B `8a453687a774b04f`; `step-up-ttl.test.ts` 3,152 B `f1389f0f3e6802ad`.

## 4. Explicitly not changed (per team-lead instruction)

Ticket body-parameter binding (F2), DB audit for ticket issue/consume, atomic/multi-instance ticket store, and a runtime "service unavailable" toggle remain unchanged and are decision material only.
