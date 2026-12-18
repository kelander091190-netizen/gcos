# STEP_UP-002 — Multi-Instance Step-up Ticket Decision Evidence

- Task: `GCOS-FINAL-INTERNAL-GAP-CLOSURE-AND-AUDIT-REMEDIATION-002` / P0-3.1
- Scope: Step-up ticket (`StepUpService`) persistence across API instances
- Baseline HEAD: `bc1244df1530bd5678760e16444b4780bc5cd2fc` (main frozen, no push)
- Status: **DEC-04 / DEC-05 NOT DECIDED — STATUS QUO RETAINED (in-process Map)**
- Date: 2026-12-18

## 1. Why this document exists

The prior internal audit left two architecture decisions OPEN:

- **DEC-04**: whether Step-up tickets must be shareable across multiple API instances / survive a process restart.
- **DEC-05**: if yes, which shared store (Redis vs. a DB table with a uniqueness constraint) is authoritative.

Both require an architecture decision that is outside this execution体's authorization. This task explicitly forbids introducing Redis / DB / new storage without that decision. This document records the facts needed to make it; it does **not** change the storage layer.

## 2. Current implementation call chain (as implemented, with STEP_UP-002 fixes)

```
Issuance
  POST /auth/mfa/step-up/challenge        (apps/api/src/auth/account-security.controller.ts)
  POST /platform/auth/mfa/step-up/challenge (apps/api/src/platform/platform-auth.controller.ts)
        │  StepUpChallengeDto.{operation, code, requestBody?}
        ▼
  StepUpService.challenge(ctx, op, code, requestId, requestBody?)
        ├─ AccountSecurityService.verifyMfaFactor(...)   → real MFA factor check
        ├─ canonicalStepUpBinding(requestBody)           → sha256 body fingerprint (BOUND tickets)
        ├─ tickets.set(sha256(token), StepUpTicket)      → IN-PROCESS Map (per instance, lost on restart)
        └─ AccountSecurityService.auditStepUpEvent(ISSUED) → INSERT auth_security_event (real sink)

Consumption (fail-closed, independent of MFA_ENFORCEMENT_MODE)
  Any handler decorated @RequireHighRiskStepUp(op)
        ▼
  MfaEnforcementInterceptor.intercept(...)
        │  token from x-step-up-token header or body.stepUpToken
        │  ctx = {scope,userId,role,sessionKey,tenantId} server-resolved
        ▼
  StepUpService.consume(token, ctx, op, requestId, req.body)
        ├─ consumed Map check          → replay (single-use ledger)
        ├─ tickets Map check           → invalid / expired
        ├─ context match               → user / role / scope / tenant / session / operation
        ├─ canonicalStepUpBinding(body) vs ticket.boundBodyHash → binding mismatch
        ├─ tickets.delete(hash)        → ATOMIC single-use claim
        ├─ consumed.set(hash, usedAt)
        └─ AccountSecurityService.auditStepUpEvent(CONSUMED) → INSERT auth_security_event
```

Key storage facts:

- `apps/api/src/auth/step-up.service.ts`: `tickets` and `consumed` are `Map` fields on the singleton `StepUpService` instance. They are **process-local memory**. A restart clears both; a second API process has its own empty maps.
- No Redis / DB / shared cache is wired for ticket state. The only DB interaction is the **append-only audit** (`auth_security_event`), which is orthogonal to ticket validity.

## 3. Cross-instance failure evidence (observed, not hypothetical)

Isolated local test (two API processes, same PG16 container, no production services):

- API instance A: port `3137`; instance B: port `3138` (see `api_server2.log`, "listening on port 3138").
- Ticket issued on instance A: `POST /auth/mfa/step-up/challenge` → HTTP 201, token `i5ckxnlb...` (file `map_restart_issue.body`, `map_restart.txt`).
- Same token replayed on instance B: `POST /merchant/settlement/applications` → HTTP 403 `MFA_STEP_UP_INVALID` (file `map_restart_reuse.body`, run log `run_20261217T234016Z.log:111-117`).

```
[PASS] map_restart_reuse code=MFA_STEP_UP_INVALID
[OBSERVE] cross-instance tickets are NOT shared: StepUpService.tickets is a per-process Map;
           second API instance would reject tickets issued by the first. No Redis introduced.
```

The observed behaviour is **fail-closed** (a cross-instance ticket is rejected, never wrongly accepted), so there is no privilege-escalation risk from the current design — but there is an **availability** limitation under horizontal scaling / rolling restart.

Related observations from the same run:

- `set_11_mutated_payload` / `rev_11_mutated_payload`: body mutation after ticket issuance previously reached the business layer (`code=SETTLEMENT_APPLICATION_NOT_SUPPORTED`, i.e. the ticket gate did not bind body). STEP_UP-002 now closes this via `boundBodyHash` for clients that supply `requestBody` at challenge time (unit-proven: `step-up-binding.test.ts`, `MFA_STEP_UP_BINDING_MISMATCH`).
- `audit_probe.log`: `MFA_VERIFY_SUCCESS|46`, `MFA_STEP_UP_FAILED|1` — MFA verify events existed; issuance/consumption ticket events did not. STEP_UP-002 adds `MFA_STEP_UP_TICKET_ISSUED` / `MFA_STEP_UP_TICKET_CONSUMED` through the real `auth_security_event` sink.

## 4. Risks of retaining in-process Map

| Risk | Severity | Notes |
|---|---|---|
| Rolling deploy / restart invalidates in-flight tickets | Medium | User must re-challenge; fail-closed, no security bypass. |
| Multi-instance / load-balanced deployment rejects cross-instance tickets | Medium | Availability only; observed `MFA_STEP_UP_INVALID`. |
| Per-process memory growth | Low | Bounded by `prune()` on challenge creation (expired pending + aged consumed hashes). |
| Single-use under concurrency | Mitigated | STEP_UP-002 atomic `Map.delete` claim + `consumed` ledger; unit-proven exactly 1 of 25 concurrent consumes succeeds. |

Because no shared store exists, **horizontal scaling of the API behind a load balancer is currently unsafe for step-up flows** unless session affinity (sticky routing) guarantees the same process handles challenge and consume. This is an operational constraint, not a code defect, and is fail-closed.

## 5. Candidate solutions (for DEC-04 / DEC-05)

### Option A — Shared Redis (e.g. existing `ioredis` dependency)
- Store `sha256(token) → ticket JSON`; consume via atomic `SET NX` / Lua compare-and-delete; TTL = `GCOS_STEP_UP_TTL_MS`.
- Pros: fast TTL, native atomic single-use, supports horizontal scaling.
- Cons: new shared dependency in the security boundary; needs Redis HA + persistence story; new failure mode (Redis down must fail closed); requires configuration/secrets review. **Not implemented — needs architecture decision.**

### Option B — DB table + uniqueness constraint (append/claim model)
- New table e.g. `step_up_ticket(hash PK, user_id, scope, role, tenant_id, session_key, operation, body_hash, expires_at, used_at)` with RLS and append-only audit. Single-use via `UPDATE ... WHERE used_at IS NULL RETURNING` (atomic claim).
- Pros: durable across restarts, auditable in the same trust store, no new infra component.
- Cons: requires a production migration (forbidden in this task), new table/RLS/grants, added DB write on every high-risk challenge/consume. **Not implemented — needs architecture decision + migration window.**

### Option C — Do not implement (retain in-process Map) — CURRENT
- Keep process-local Map; document sticky-session / single-instance requirement for step-up flows.
- Pros: no new dependency, no migration, smallest attack surface, already fail-closed.
- Cons: availability limitation under scale-out / restart (Section 3).
- This is the retained state until DEC-04/05 are decided.

## 6. Recommendation

1. Keep **Option C** for this baseline. The current behaviour is fail-closed and the cross-instance limitation is an availability concern, not a security bypass.
2. Operators MUST deploy step-up-capable APIs with session affinity, or run a single API instance, until a shared store is approved. Record this as an explicit deployment constraint.
3. Escalate **DEC-04** (must tickets be shared across instances?) and **DEC-05** (Redis vs. DB claim table) to the architecture owner. If "must share" is approved, prefer **Option B** (DB claim table) for consistency with the existing append-only audit trust store, unless latency requirements favour Option A.
4. Do not mark multi-instance support as PASS. It is **NOT IMPLEMENTED / OPEN pending DEC-04/05**.

## 7. Explicit non-decisions and boundaries

- DEC-04 / DEC-05: **OPEN, not decided** by this execution体.
- No Redis, DB migration, or new persistence introduced here.
- No production DB / migration executed; no real Provider / funds / OAuth touched.
- `MFA_ENFORCEMENT_MODE` remains `shadow` for internal/dev by default; the high-risk ticket gate is independent and fail-closed.
- SKIP / NOT_RUN / BLOCKED are not counted as PASS anywhere in this document.

## 8. STEP_UP_003 addendum — security changes without storage changes (2026-12-18)

Historical Sections 1–7 above are retained verbatim and still describe the live storage architecture. STEP_UP_003 added only the following logic in `apps/api/src/auth/`:

- `high-risk-operation.registry.ts`: named sets derived from the binding matrix. `STEP_UP_BODY_BINDING_REQUIRED_OPERATIONS` = 12 operations with at least one `ENFORCED` real handler; `STEP_UP_NO_BODY_ALLOWED_OPERATIONS` = the four all-`NO_REAL_HANDLER` operations (`fee_policy_publish`, `corridor_open`, `permanent_delete`, `key_rotation`). The two sets are asserted to partition all 16 declared operations.
- `step-up.service.ts`: ENFORCED operations must supply `requestBody` at challenge (`MFA_STEP_UP_BINDING_REQUIRED`) and must present a bound ticket plus matching body at consume; SUCCESS audit writes are awaited and any failure denies the operation (`MFA_STEP_UP_AUDIT_FAILED`). DENIED audit failures never downgrade a denial.
- `mfa-enforcement.interceptor.ts`: `consume` is awaited, so an audit failure denies the HTTP request before the business handler runs.
- `common/api-error.ts`: two additive API-local error codes; no frozen contract or guard file was touched.

**No Redis, DB table, migration, session-affinity change, or storage-architecture change was introduced.** The in-process `Map` cross-instance failure evidence in Section 3 remains the current behaviour: multi-instance ticket sharing is **NOT IMPLEMENTED / OPEN pending DEC-04/05**, never PASS. MFA enforcement mode remains `shadow`; the independent high-risk ticket gate stays fail-closed.

Isolation verification design for the OPEN options (to be executed only after DEC-04/05 approval, never in this task):

| Option | Isolation / single-use verification design | Failure posture |
|---|---|---|
| A. Shared Redis | Two API processes share one Lua script `GET + DEL` (or `SET NX` claim) keyed by `sha256(token)` with TTL from `GCOS_STEP_UP_TTL_MS`; 25 concurrent consumes across both processes must yield exactly 1 success; cross-user/tenant/operation claims rejected against stored metadata; injected Redis outage denies issuance and consumption. | Fail closed on Redis error; no fallback to local Map. |
| B. DB claim table | `step_up_ticket(hash PK, user_id, role, scope, tenant_id, session_key, operation, body_hash, expires_at, used_at)` with RLS; atomic `UPDATE ... WHERE used_at IS NULL AND expires_at > now() RETURNING`; same 25-way cross-process race test, replay/cross-user/cross-tenant/expiry assertions; audit row and claim in one reviewed transaction design. | Fail closed on DB/migration errors; append-only audit unchanged. |
| C. Sticky routing (current) | Verify affinity by `sha256(sessionKey)` routing; route challenge and consume to same instance; deliberately route a ticket to another instance and assert `MFA_STEP_UP_INVALID` (never success); restart test asserts all outstanding tickets denied. | Fail closed; availability limitation remains. |

Decision request remains unchanged: DEC-04 (must tickets be shared/restart-survivable?) and DEC-05 (which shared authority) are **OPEN** and require the architecture owner. No SKIP / NOT_RUN / BLOCKED item is counted as PASS.
