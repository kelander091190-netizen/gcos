# STEP_UP_003 — High-Risk Body Binding & Audit Fail-Closed Evidence

- Task: `GCOS-POST-PUSH-AUDIT-EVIDENCE-CLOSURE-003` / P0 Step-up security remediation
- Date: 2026-12-18
- Workspace: `E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127` (only writable location)
- Baseline: delivery `a66bd83024bcc2dec5a9e9608062dec4178f548a`; `main=aeeb3afd` untouched. No Git operations, push, backup sync, production DB, migration, real Provider/OAuth/funds.
- Frozen files verified by `sha256sum` after all edits: `session.guard.ts` `ae4ce7cd…4d7de`, `platform.guard.ts` `1f2cf6c2…a2b81`, `payment-state-machine.ts` `b2eb4b06…b09b5d9` — all unchanged.

## 1. Modified files and change summaries

| File | Change |
|---|---|
| `apps/api/src/auth/high-risk-operation.registry.ts` | Added named sets `STEP_UP_BODY_BINDING_REQUIRED_OPERATIONS` (operations with ≥1 `ENFORCED` real handler) and `STEP_UP_NO_BODY_ALLOWED_OPERATIONS` (all bindings `NO_REAL_HANDLER`), derived from the existing matrix; `assertedHighRiskOperationCount()` now asserts the two sets partition all 16 operations. |
| `apps/api/src/auth/step-up.service.ts` | Challenge rejects missing body for ENFORCED operations with `MFA_STEP_UP_BINDING_REQUIRED` before MFA verification; consume rejects a bound-required ticket with no `boundBodyHash` or no `actualBody` (legacy UNBOUND tickets are not grandfathered); `emitAudit` now returns `Promise<boolean>`; ISSUED SUCCESS audit is awaited **before** the ticket is published; CONSUMED SUCCESS audit is awaited after the atomic claim and denies with `MFA_STEP_UP_AUDIT_FAILED` on failure; DENIED audit failures are best-effort and never downgrade a denial. `consume` is now `async`. |
| `apps/api/src/auth/mfa-enforcement.interceptor.ts` | `await this.stepUp.consume(...)`, so an audit-write failure denies the HTTP request before the business handler executes. |
| `apps/api/src/common/api-error.ts` | Two additive API-local codes: `MFA_STEP_UP_BINDING_REQUIRED`, `MFA_STEP_UP_AUDIT_FAILED`. Frozen contracts untouched. |
| `apps/api/src/auth/account-security.controller.ts`, `apps/api/src/platform/platform-auth.controller.ts` | DTO comments updated: `requestBody` is required for ENFORCED operations; service enforces it with a structured error. |
| `apps/api/src/auth/step-up-binding.test.ts` | Rewrote the two stale assertions (`:104` unbound consume not.toThrow, `:276` sink-down consume not.toThrow) into fail-closed assertions; added coverage for sets, no-body allowlist, legacy unbound rejection, 25-way concurrency, replay, cross-user, cross-tenant, expiry, ISSUED/CONSUMED audit failure, missing sink, and DENIED-audit failure. |
| `apps/api/src/auth/phase18-step-up.test.ts`, `apps/api/src/auth/step-up-ttl.test.ts` | Existing tests updated to real body-bearing challenge/consume semantics and async consume; added a working audit sink to fakes. |
| `docs/internal-readiness/final-internal-completion/evidence/STEP_UP_002_MULTI_INSTANCE_DECISION_EVIDENCE.md` | Appended Section 8 addendum; historical Sections 1–7 preserved. |

## 2. Operation sets (named in code, not scattered `if`s)

**Body binding REQUIRED — 12 ENFORCED operations:** `provider_live_switch`, `large_refund`, `privilege_elevation`, `bulk_export`, `identity_document_access`, `account_closure`, `legal_hold_release`, `incident_mutation`, `feature_flag_change`, `settlement_request`, `provider_account_upsert`, `merchant_review_decision`.

**No-request-body allowlist — 4 all-`NO_REAL_HANDLER` operations:** `fee_policy_publish`, `corridor_open`, `permanent_delete`, `key_rotation`.

Basis: `high-risk-operation.registry.ts` records an actual HTTP/service boundary for every ENFORCED operation (`@RequireHighRiskStepUp` verified by `phase18-step-up.test.ts`); the four allowlisted operations have no handler to bind against, as documented in their registry notes. Fabricating a body requirement there would create an unreachable gate. A missing/unknown operation still fails closed via policy/registry validation.

## 3. Fail-closed audit design (consistent across issuance and consumption)

1. `emitAudit(event)` returns `true` only when the injected audit sink resolves; a missing sink, synchronous throw, or rejected promise returns `false`. It never rejects.
2. **ISSUED SUCCESS**: audit is written before `tickets.set`; `false` ⇒ no ticket is published and the caller gets `403 MFA_STEP_UP_AUDIT_FAILED`.
3. **CONSUMED SUCCESS**: the atomic `Map.delete` claim happens first (so only one of 25 concurrent consumers can win); audit `false` ⇒ `403 MFA_STEP_UP_AUDIT_FAILED`, the ticket stays in the consumed ledger and a retry gets `MFA_STEP_UP_REPLAY`. Interceptor awaits consume, so the business handler is never reached.
4. **DENIED events**: the boolean is ignored. An audit failure does not turn `MFA_STEP_UP_FAILED`, `MFA_STEP_UP_REQUIRED`, `MFA_STEP_UP_BINDING_REQUIRED`, `MFA_STEP_UP_REPLAY`, etc. into an approval; the original denial is always thrown.
5. Real sink is `AccountSecurityService.auditStepUpEvent` → append-only `auth_security_event` INSERT; no fake/silent `void sink().catch()` remains.

## 4. Local test commands and real results

Command (from `apps/api`, vitest v4.1.12):

```
./node_modules/.bin/vitest run src/auth/phase18-step-up.test.ts src/auth/step-up-binding.test.ts src/auth/step-up-ttl.test.ts src/platform/merchant-review-step-up.consistency.test.ts src/auth/account-security.service.test.ts
```

- First run: 5 files, 41 tests; 2 failed in `step-up-binding.test.ts` (test setup issues: reusing a burned ticket for the tamper case, and mock recording a failed sink write). Both were corrected in the test file, not by weakening production behaviour.
- Final run: **5 files passed / 41 tests passed / 0 failed / 0 skipped**. `phase18-step-up` 8, `step-up-binding` 15, `step-up-ttl` 7, `merchant-review-step-up.consistency` 3, `account-security.service` 8.
- Type check (from `apps/api`): `./node_modules/.bin/tsc --noEmit -p tsconfig.json` → exit 0, no diagnostics.
- Not run: full E2E, production services, migrations, backup sync. No SKIP/NOT_RUN/BLOCKED counted as PASS.

## 5. Multi-instance status and OPEN decisions

- In-process `Map` remains: ticket issued on API instance A and consumed on B returns `MFA_STEP_UP_INVALID` (historical observed evidence in `STEP_UP_002_…EVIDENCE.md` §3). Same-process 25-way concurrency is proven (exactly 1 success / 24 replay); cross-process single-use is **not implemented**.
- DEC-04 (share tickets across instances / survive restart) and DEC-05 (authority: DB unique-constraint claim table vs. shared Redis vs. sticky routing) remain **OPEN**. Isolation verification designs are in the §8 addendum. No storage architecture was changed in this task.
- `MFA_ENFORCEMENT_MODE` stays `shadow`. The independent high-risk ticket gate remains active regardless of that mode.

Decision request: architecture owner to decide DEC-04/05 before any horizontal scaling of step-up flows; until then deploy single-instance or sticky routing and treat cross-instance failures as expected fail-closed behaviour.
