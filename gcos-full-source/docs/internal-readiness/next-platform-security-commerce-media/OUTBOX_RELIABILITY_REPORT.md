# Outbox Reliability Report — Worker v3

Work package: GCOS-NEXT-PLATFORM-SECURITY-COMMERCE-AND-MEDIA-CLOSURE-001 (Group B)
Status: **CODE DONE / UNIT-VERIFIED**; migrations 0061–0064 landed after implementation and the worker SQL was reconciled against them. Real-PG multi-worker execution not run by backend-lead.

## 1. What changed

| File | Role |
| --- | --- |
| `apps/api/src/ops/outbox-worker.service.ts` | Worker v3 orchestration (claim → open attempt → deliver → CAS finalize → audit) |
| `apps/api/src/ops/outbox/outbox-v3.ts` | SQL text for the v3 functions + attempt SQL, claim record, pure classifiers |
| `apps/api/src/ops/ops.ports.ts` | `NotificationSinkPort.deliver(entry, ctx?)`, optional `queryResult(key)` |
| `apps/api/src/ops/adapters/noop-notification.sink.ts` | Idempotent NOOP sink with `queryResult` |
| `apps/api/src/ops/platform-automation.controller.ts` | Replay → `OpsReasonDto` + audit result; detail → DB + `delivery_attempts[]` |
| `apps/api/src/ops/outbox-worker.service.test.ts` | 33 unit tests over a fake pool (fault windows below) |
| `apps/api/src/ops/ops-automation.permissions.test.ts` | 12 tests, all executed (DB role matrix read from 0062) |

## 2. Delivery protocol (no DB transaction spans the external call)

1. `SELECT * FROM gcos_ops_outbox_claim_v3(owner, batch, now_ms, lease_ms)` — `FOR UPDATE SKIP LOCKED`, `generation + 1`.
2. Persist the claim in memory: `{ entry_id, owner, generation, lease_until, attempt_no = attempts + 1 }`.
3. **Own transaction**: `INSERT INTO ops_outbox_delivery_attempt (status='IN_PROGRESS', idempotency_key='gcos-outbox:<entryId>', generation, attempt_no)` with `ON CONFLICT (entry_id, attempt_no) DO NOTHING`.
4. **No transaction open**: `await sink.deliver(entry, { idempotencyKey, attemptNo, generation })`; a lease heartbeat calls `renew_v3` every `min(OPS_OUTBOX_HEARTBEAT_MS, lease/3)`.
5. **CAS finalize**:
   - success → `complete_v3(id, owner, generation, now)` then attempt → `SUCCEEDED`
   - failure → `fail_v3(id, owner, generation, err, backoff, max, now)` then attempt → `FAILED` (or `FAILED` + `error_code=DEAD_LETTER`)
   - ambiguous (timeout / ECONNRESET / 5xx …) → `UNKNOWN`; reconciled via `sink.queryResult(key)`:
     delivered → `complete_v3`; not delivered → `fail_v3`; unknown → attempt `UNKNOWN`, **no `fail_v3`**, the lease expires and `claim_v3` re-issues the same idempotency key
   - `OPS_OUTBOX_FENCED` (SQLSTATE 40001) → attempt `FENCED`, entry untouched, audit `FENCED`

A database transaction can never roll back a third-party delivery. The protocol therefore relies on (a) a stable idempotency key, (b) an attempt ledger, (c) `queryResult` reconciliation — never on rollback.

## 3. Fault windows covered by tests

| Window | Expected behaviour | Test |
| --- | --- | --- |
| External success, DB finalize crashes | `db_unavailable`, audit `DB_UNAVAILABLE`, not counted as failure | `external success + DB unavailable on finalize…` |
| External timeout but actually delivered | attempt `UNKNOWN`; no `fail_v3`; reconcile → `complete_v3` | `NEVER treats a transport timeout as a failure`, `reconciles … delivered` |
| External timeout, really not delivered | reconcile → `fail_v3` | `reconciles … not delivered` |
| Sink cannot answer | attempt stays `UNKNOWN`, lease expiry re-issues | `keeps an UNKNOWN attempt when the sink cannot answer` |
| Lease expired, second worker claims | generation bumped, first worker's CAS → `FENCED` | `a lease taken over by a second worker…`, `a late worker result is FENCED…` |
| Late worker result | must not overwrite; attempt `FENCED`; audit `FENCED` | same |
| DB briefly unavailable | `DB_UNAVAILABLE` audit, bucket `db_unavailable` | see above |
| Crash before delivery after replay | entry stays `PENDING`, lease expires, re-claimed with same key | `replay` tests + claim contract |
| Audit write fails | **not swallowed**: `runOnce` throws `OUTBOX_AUDIT_WRITE_FAILED`, `health.audit_failures > 0` | `does not swallow an audit write failure` |

## 4. Audit semantics

`ops_audit_entry.result` now carries the real result: `SUCCESS / FAILURE / DEAD_LETTER / REPLAY / FENCED / DB_UNAVAILABLE / UNKNOWN`. The legacy fixed `'success'` is gone from the worker. Failed audit inserts increment `audit_failures` and fail the run.

## 5. API contract (as consumed by frontend-lead)

- `GET /platform/ops/outbox/health` → `OPS_PERMISSIONS.OUTBOX_READ` (`platform:ops:outbox:read`)
  Top-level real counters: `expired_leases`, `dead_letter`, `fenced_rejections`, `audit_failures`
  (`expired_leases`/`dead_letter` from `ops_outbox_entry`; `fenced_rejections` = `max(FENCED attempts, audit OUTBOX_FENCED)`; `audit_failures` = process counter of failed audit writes — the only possible source, because a failed write leaves no DB row). Nested legacy `backlog.*` / `metrics.*` kept.
- `GET /platform/ops/outbox/:id` → `{ ...entry, delivery_attempts: [{ status, idempotency_key, generation, external_ref, created_at, error }] }` read from `ops_outbox_entry` + `ops_outbox_delivery_attempt` (no longer the in-memory list).
- `POST /platform/ops/outbox/:id/replay` body `OpsReasonDto { reason }` (trimmed, 3–500, blank → 400) → `{ ...entry, audit: { action:'OUTBOX_REPLAY', target, reason, result:'REPLAY', request_id } }`. Guard 403 on missing bit **and** DB-side `42501 OPS_OUTBOX_REPLAY_FORBIDDEN` → mapped to 403.
- Outbox entry status enum is unchanged: **`PENDING | SENT | DEAD_LETTER`**. `PROCESSING` / `FAILED` are not valid values. `GET /platform/ops/outbox?status=` uses `@IsIn(OUTBOX_STATUSES)` under the global `ValidationPipe({ whitelist, transform, forbidNonWhitelisted })`, so an unknown status is a 400.
- `delivery_attempt.status` CHECK values: **`IN_PROGRESS | SUCCEEDED | FAILED | UNKNOWN | FENCED`** (per the 0061 contract given to db-lead).

## 6. Reconciliation against 0061–0064 (landed after implementation)

- Signatures match 0061 exactly (claim/renew/complete/fail/dead_letter/replay_v3).
- `ops_outbox_delivery_attempt.status` CHECK is `IN_PROGRESS | SUCCEEDED | FAILED | UNKNOWN | FENCED` — identical to the API enum.
- `replay_v3` reads `app.platform_ops_scope`, `app.platform_actor_id`, `app.platform_actor_role`, `app.request_id` and writes the `ops_audit_entry` row itself (target = entry id, result REPLAY, with request_id). The worker sets those four GUCs and does NOT insert a duplicate audit row.
- 0062 grants the four bits to OWNER/ADMIN/SRE (4 each), SUPPORT (read only) and none to VIEWER; the permission test now executes against the real file.

## 7. Not verified / open

- No real PG16 execution (single- or multi-worker) was run by backend-lead; all worker tests use a fake pool. Real-DB verification belongs to QA / db-lead.
- `health.fenced_rejections` = `max(FENCED attempts, audit OUTBOX_FENCED rows)`; `health.audit_failures` is a process counter (a failed audit write leaves no DB row by definition).
- `dead_letter_v3` is not called directly by the worker; `fail_v3` decides PENDING vs DEAD_LETTER.
- The notification-centre outbox routes in `platform-ops.controller.ts` now also require `platform:ops:outbox:read/manage` (they share `OPS_PERMISSIONS.OUTBOX_*`); SUPPORT keeps read, VIEWER loses read on those routes.
