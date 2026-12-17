# Infrastructure final re-verification — outbox / HTTP permissions / retry / step-up

Work package: GCOS-NEXT-PLATFORM-COMPLETION-AND-COMMERCIAL-CLOSURE-001 (final code pass)
Baseline declared by team-lead: `b162f789` (audit script probe fix only). Local authoritative workspace has **no `.git` metadata** (`git rev-parse HEAD` → NO_GIT_METADATA), so HEAD could not be independently re-read; verification ran against the current on-disk final code (`apps/api/dist` rebuilt from it, `pnpm --filter @gcos/api build` completed, `dist/main.js` timestamp 2026-12-17 20:23).

## 1. Results summary

| Block | Result | Evidence |
| --- | --- | --- |
| A. Outbox v3 PG16 concurrency rerun | **PASS 28 / FAIL 0**, script exit 0 | `evidence/db/OUTBOX_CONCURRENCY_RAW_FINAL.log` |
| B. HTTP permission matrix rerun | 401/401/401/401/401/401/201/200/201 as measured; audit chain verified | `evidence/http/HTTP_PERMISSIONS_FINAL.log` + per-request `.headers/.body/.status` |
| C. retry same-class bug static sweep | **no second array-truthiness bug** | §4 below |
| D. Step-up for the 3 named endpoints | **implemented** (2 new operations + 3 decorators + registry/test alignment) | §5 below |
| E. tsc / full vitest | `tsc` exit 0; `vitest run` exit 0, 201 files passed / 21 skipped (222), 1827 tests passed / 218 skipped (2045) | `/tmp/gcos_tsc_final2.txt`, `/tmp/gcos_vitest_final3.txt` (local console logs) |

## 2. A — Outbox v3 rerun (real PG16)

Command: `cd GCOS_WORKSPACE_20261127 && bash scripts/next_outbox_concurrency_verify.sh`.
Final line: `SUMMARY PASS=28 FAIL=0`, exit 0. The raw log was copied verbatim to `evidence/db/OUTBOX_CONCURRENCY_RAW_FINAL.log`. Scratch DB `gcos_b_outbox_<pid>` with migrations 0001..0066. All nine groups re-verified: dual claim (1/0), lease reclaim (owner/gen workerA|2 → workerB|3), stale complete/fail 40001, B-complete then A-late 40001 with SENT preserved, dangling attempt + idempotency-key reuse, dead-letter→authorized replay with audit row, `gcos_app` replay 42501, repeated replay 22023.

## 3. B — HTTP matrix rerun (real API process)

Final-code build: `pnpm --filter @gcos/api build` completed; API started on port 3110 against `gcos_b_outbox_2892` with `PLATFORM_DATABASE_URL=postgresql://gcos_platform_app:***@127.0.0.1:55435/gcos_b_outbox_2892`; health 200. Script `scripts/next_http_permissions_verify.sh` exit 0, final status file values:
`unauth_outbox=401, unauth_media=401, merchant_outbox=401, merchant_media=401, merchant_replay=401, merchant_forged_guc=401, platform_login=201, platform_outbox=200, platform_replay=201`.

Post-replay DB assertion (`evidence/http/audit_after.txt`):
```
PLATFORM|00MXRG94XFD396683F8B729572|b0a9db50-6568-4e9d-b321-6ba142fc1d95|REPLAY|000000000000000000000000H1|verified via HTTP permission matrix|2026-12-17 12:25:16.727178+00
PENDING|0
```
`request_id` matches the HTTP envelope and the response `audit.request_id`; actor id matches the platform session user id. Merchant session and forged actor GUC headers never reached platform authorization (401 `PLATFORM_UNAUTHENTICATED`); no state change from merchant probes. Note: the merchant boundary returns 401 (separate `gcos_platform_session` cookie), not 403 — reported as measured.

## 4. C — retry same-class static sweep

Search: `grep -rn "retryable:" --include=*.ts apps/api/src` and `grep -rn "? false : true\|? true : false"`.
- `? false : true` / `? true : false`: **0 hits**.
- `apps/api/src/media/distribution.worker.ts:541-552`: `definite.includes(normalized.code)` → boolean `isDefinite`; `retryable: !isDefinite`, `uncertain: !isDefinite`. The old "array is always truthy" pattern is gone. Other worker literals at `:568,877,898,919,1046` are explicit booleans.
- `apps/api/src/media/channel-adapter/mock-channel.adapter.ts:225-229`: `typeof candidate.retryable === 'boolean' ? candidate.retryable : true` — type-guarded boolean, not array truthiness; literals `:146,154,163,168,176,235,242,284,352,362,384,396,405,417,424,432` explicit.
- `apps/api/src/media/distribution.logic.ts:38,88,103,115,127,178,190,193,199,206,213`: typed/explicit booleans; no array-conditional.
- `apps/api/src/media/channel-adapter/channel-adapter.port.ts:76,154`: type declarations only.
- `apps/api/src/common/api-error.ts:237`: envelope default `retryable:false`.
- `apps/api/src/common/all-exceptions.filter.ts:56-63`: `retryable = status >= 500` (number comparison → boolean).
- Remaining hits are `.test.ts` literals/expectations.
Conclusion: no second instance of the array-truthiness bug in production code.

## 5. D — Step-up for the three named endpoints (actually enforced, backend)

Ownership check: all three live under `apps/api/src/**` → in scope; implemented, not merely flagged.

| Endpoint | File:line | Change |
| --- | --- | --- |
| Settlement application request | `apps/api/src/settlement/settlement-center.controller.ts:61` | `@RequireHighRiskStepUp('settlement_request')` on `POST /settlement/applications` (existing `MerchantPermission.SETTLEMENT_REQUEST` + `MerchantOwnerOnly` + CSRF guards retained) |
| Provider account upsert | `apps/api/src/providers/merchant-provider-account.controller.ts:18` | `@RequireHighRiskStepUp('provider_account_upsert')` on `POST /merchant/provider-account` (existing `MerchantOwnerOnly` + `MerchantRoleGuard` retained; `activate()` keeps its pre-existing `provider_live_switch` at `:55`) |
| Platform merchant review decision | `apps/api/src/platform/platform-operations.controller.ts:105` | `@RequireHighRiskStepUp('privilege_elevation')` on `POST /platform/merchant-reviews/:tenantId/decide`, in addition to the existing handler-level `verifyStepUp(actorId, confirmPassword)` at `:117` (password re-verification + MFA step-up ticket) |

Registry/policy updates:
- `apps/api/src/auth/mfa-policy.ts:36-37`: new `HighRiskOperation`s `settlement_request`, `provider_account_upsert`.
- `apps/api/src/auth/high-risk-operation.registry.ts:108` (new ENFORCED binding for `decideMerchantReview` under `privilege_elevation`), `:251` and `:266` (new policies for the two merchant operations; scope MERCHANT, requiredPermission `MERCHANT_OWNER`, tenantScope TENANT).
- Static tests `auth/phase18-step-up.test.ts` and `unified/incident-write-gate.test.ts`: count assertion 13 → **15** (13 baseline + 2 new), description updated; all per-binding "handler contains decorator" assertions kept unchanged and still pass.

Verification: `tsc --noEmit -p tsconfig.json` exit 0; `vitest run src/auth src/settlement src/providers src/platform` → 28 files passed / 5 skipped, 172 tests passed / 58 skipped, exit 0; full `vitest run` → 201 passed / 21 skipped (222), 1827 passed / 218 skipped (2045), exit 0.

## 6. Notes / not verified

- No HTTP probe was executed against the three newly step-up-protected endpoints (step-up ticket issuance flow is a separate runtime dependency); enforcement is the fail-closed interceptor (`MfaEnforcementInterceptor`), already registered globally in `app.module.ts` (not modified).
- `git rev-parse HEAD` returned NO_GIT_METADATA; the baseline identifier `b162f789` is taken from team-lead's task statement, not independently verified from this workspace.
- No production, no I: drive, no git writes, no frozen state machine changes.
