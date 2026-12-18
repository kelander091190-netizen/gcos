# Step-up source verification — final HEAD

Work package: `GCOS-PHASE-EVIDENCE-CLOSURE-AND-FINAL-VERIFICATION-001`
Declared test HEAD: `86b9750189a289ece6a569eb26e77f22946ae837` (task statement; local authoritative workspace has **no `.git` metadata**, `git rev-parse HEAD` → `NO_GIT_METADATA`). Verification therefore covers the current on-disk source in `E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`.

## 1. Three decorators — verified in source

| # | File:line | Original source line | Operation / permission |
| --- | --- | --- | --- |
| 1 | `apps/api/src/settlement/settlement-center.controller.ts:61` | `@RequireHighRiskStepUp('settlement_request')` | MERCHANT / `MerchantPermission.SETTLEMENT_REQUEST`, `MerchantOwnerOnly`, `CsrfGuard`, `MerchantRoleGuard` still present at `:62-64` |
| 2 | `apps/api/src/providers/merchant-provider-account.controller.ts:18` | `@RequireHighRiskStepUp('provider_account_upsert')` | MERCHANT / `MerchantOwnerOnly` + `MerchantRoleGuard` at `:21-22`; existing `provider_live_switch` on `activate()` at `:55` untouched |
| 3 | `apps/api/src/platform/platform-operations.controller.ts:105` | `@RequireHighRiskStepUp('merchant_review_decision')` | PLATFORM / `@RequirePlatform('platform:merchant:suspend')` at `:106`; handler-level `verifyStepUp(actorId, dto.confirmPassword)` at `:117` retained |

All three decorators were found verbatim at the stated lines; none was removed or overwritten.

## 2. Operation / registry / policy bindings

- `apps/api/src/auth/mfa-policy.ts:36` `'settlement_request'`, `:37` `'provider_account_upsert'`, `:40` `'merchant_review_decision'` — declared in `HIGH_RISK_OPERATIONS` (16 total), so `HighRiskOperation` type accepts them.
- `apps/api/src/auth/high-risk-operation.registry.ts:245` policy `settlement_request` (MERCHANT, `MERCHANT_OWNER`, TENANT, ENFORCED binding `settlement-center.controller.ts:createApplication`); `:260` policy `provider_account_upsert` (MERCHANT, `MERCHANT_OWNER`, TENANT, ENFORCED binding `merchant-provider-account.controller.ts:upsert`); `:278` policy `merchant_review_decision` (PLATFORM, `platform:merchant:suspend`, CROSS_TENANT, ENFORCED binding `platform-operations.controller.ts:decideMerchantReview`).
- `privilege_elevation` policy at `:95` remains bound only to `ops/platform-ops.controller.ts:userRole` with `platform:role:manage`; the mismatched KYB binding was **removed**.
- `assertedHighRiskOperationCount()` (`registry.ts` tail) cross-checks declared vs mapped operations; static tests `auth/phase18-step-up.test.ts` and `unified/incident-write-gate.test.ts` assert 16 operations and verify that every ENFORCED binding's source file contains the exact `@RequireHighRiskStepUp('<operation>')` string.

## 3. Step-up ticket service / interceptor — fail-closed evidence

- `apps/api/src/auth/step-up.service.ts:121` `consume(ticket, context, operation, requestId)` validates a short-lived, single-use ticket that is bound to `userId`, `role`, `scope`, session key, tenant and operation; tickets are in-memory (process restart invalidates all).
- `apps/api/src/auth/mfa-enforcement.interceptor.ts:117` reads `HIGH_RISK_STEP_UP` metadata from the handler; `:134` throws `MFA_STEP_UP_UNAVAILABLE` when `StepUpService` is absent; `:160` calls `this.stepUp.consume(...)`. Crucially this gate runs **before** `if (this.mode === 'off') return next.handle()` at `:163`, so it is fail-closed in all MFA modes. Missing ticket → `ForbiddenException` from `consume` with `MFA_STEP_UP_REQUIRED`/`MFA_STEP_UP_FAILED`.
- Interceptor is globally registered via `APP_INTERCEPTOR` in `apps/api/src/app.module.ts:79-80` (file not modified in this round).

## 4. KYB semantic correction (implemented in backend)

Initial state confirmed the reported mismatch: `platform-operations.controller.ts` route requires `platform:merchant:suspend`, while its step-up operation was `privilege_elevation` whose registry policy declares `platform:role:manage`. Full chain verified:
`POST /platform/merchant-reviews/:tenantId/decide` → `@RequirePlatform('platform:merchant:suspend')` (`platform.guard.ts` resolves permissions from `gcos_platform_resolve_session`) → global `MfaEnforcementInterceptor` operation-bound ticket check → handler `verifyStepUp(actorId, confirmPassword)` → DB SECURITY DEFINER `gcos_platform_merchant_review_decide` with password step-up, state-machine whitelist, append-only PLATFORM audit.

Correction applied (no permission widening):
- new operation `merchant_review_decision` (`auth/mfa-policy.ts:40`), registry policy with `requiredPermission: 'platform:merchant:suspend'` (`auth/high-risk-operation.registry.ts:278-289`);
- controller decorator changed from `privilege_elevation` to `merchant_review_decision` (`platform/platform-operations.controller.ts:105`);
- KYB binding removed from `privilege_elevation` policy;
- static count assertions updated 15 → 16 in both step-up tests (per-binding decorator assertions unchanged and still pass).

**Frontend coordination required**: `apps/web/src/app/platform/(console)/merchant-reviews/page.tsx` currently posts only `{ decision, reasonCode?, confirmPassword }` (see `:106`, `:220` "当前登录密码（step-up）*") and does **not** obtain/send `x-step-up-token` for operation `merchant_review_decision`. The global interceptor is fail-closed, so the KYB decision endpoint now requires the frontend to call the step-up challenge endpoint and send the ticket. I have **not** modified `apps/web/**` — team-lead authorization is requested before that change. No platform role permissions were widened.

## 5. Final test evidence (with metadata logs)

Generated by `scripts/final_head_evidence.sh`; logs in `docs/internal-readiness/next-platform-completion-commercial-closure/evidence/final_head/`. Each log starts with declared HEAD, local HEAD, exact command, CWD, UTC start time, Node/pnpm/TypeScript/Vitest versions, OS, environment note, raw output, UTC end time, exit code.

| Command | Log | Exit | Counts |
| --- | --- | --- | --- |
| `./node_modules/.bin/tsc --noEmit -p tsconfig.json` | `tsc_noemit.log` | 0 | 0 errors |
| `vitest run src/auth src/settlement src/providers src/platform` | `vitest_stepup_targeted.log` | 0 | 28 files passed / 5 skipped (33); 172 passed / 58 skipped (230) |
| related permission tests (outbox/permissions/file authz) | `vitest_permissions_related.log` | 0 | 4 files passed (4); 45 passed (45) |
| `vitest run` (full API) | `vitest_full.log` | 0 | 201 files passed / 21 skipped (222); 1827 passed / 218 skipped (2045) |
| `pnpm --filter @gcos/api build` | `api_build.log` | 0 | nest build OK |

No Git operations, no I: drive, no production, no frozen state machine changes.
