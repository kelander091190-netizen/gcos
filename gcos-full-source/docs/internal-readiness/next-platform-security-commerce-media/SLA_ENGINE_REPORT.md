# SLA Engine Report

Work package: GCOS-NEXT-PLATFORM-SECURITY-COMMERCE-AND-MEDIA-CLOSURE-001 (Group B)
Status: **CODE DONE (unit-level)**; 0062 landed after implementation and the DB role-matrix test now executes against it (12/12 in the permissions suite). Worker SQL not executed against PostgreSQL.

## 1. Rules stay disabled

The seven seeded rules (`REFUND_PROCESSING`, `DISPUTE_PROCESSING`, `AFTERSALES_TASK`, `TICKET_FIRST_RESPONSE`, `FILE_SCAN`, `DISTRIBUTION_PUBLISH`, `OUTBOX_EVENT_DELIVERY`) remain `enabled = false`, `duration_seconds IS NULL`, `decision_status = 'PENDING_BUSINESS_DECISION'`. No duration was invented. `SlaService.createRuleVersion` / `setRuleEnabled` still refuse to enable a rule without an APPROVED duration (`sla.service.ts`). Suggested values live only in `SLA_BUSINESS_DECISION_PROPOSAL.md`.

## 2. What changed

| File | Change |
| --- | --- |
| `apps/api/src/ops/sla-worker.service.ts` | Injects `PLATFORM_DATABASE_POOL`; deterministic 26-char event ids; `ops_audit_entry` rows written in the same transaction (`SLA_WARNED` / `SLA_BREACHED` / `SLA_ESCALATED`, result `SUCCESS`); `audit_failures` metric; health includes `pool.fallback_to_shared_pool` and a rule summary |
| `apps/api/src/ops/sla.service.ts` | Injects `PLATFORM_DATABASE_POOL` |
| `apps/api/src/ops/platform-automation.controller.ts` | Every SLA route uses `SLA_READ` / `SLA_MUTATE` instead of the outbox bits |

### Defect found and fixed

The worker generated event ids as `'BR' || Date.now().toString(36) || 22 hex chars` ≈ 32 chars into a `CHAR(26)` primary key. PostgreSQL rejects an over-length `CHAR(26)` value, so the first real WARN/BREACH transition would have failed. Ids are now `'<KIND>' || upper(substr(md5(instance_id || '<KIND>'), 1, 24))` = 26 chars and deterministic, which also makes a re-run idempotent on the primary key.

## 3. Guarantees

- **Multi-worker safety**: every candidate set is `FOR UPDATE OF i SKIP LOCKED` with `LIMIT batch`; two workers never transition the same instance.
- **Instance idempotency**: `ops_sla_instance` is unique on `(rule_code, business_type, business_ref)`; `startInstance` returns the existing row with `created: false`.
- **Pause / resume**: `resumeInstance` shifts `due_at` by the paused interval and accumulates `paused_total_seconds`; pause is refused unless the rule has `pause_allowed`.
- **Event append-only**: `WARNED` / `BREACHED` / `ESCALATED` rows are inserted in the same statement as the guarded `UPDATE … RETURNING`, inside one platform-context transaction.
- **Audit**: one `ops_audit_entry` row per transitioned instance, same transaction. If the audit insert fails the whole transaction rolls back — the transition is never persisted without its audit row.
- **Health**: `enabled`, `running`, `last_run_at`, `last_error`, `metrics { runs, warned, breached, escalated, audit_failures }`, `counts` by instance status, `rules` by `(enabled, decision_status)`, `pool.fallback_to_shared_pool`.

## 4. Permission bits

- `platform:ops:sla:read` → `slaRules`, `slaSummary`, `slaHealth`, `slaInstances`, `slaInstance`
- `platform:ops:sla:manage` → `slaRuleCreate`, `slaRuleEnable`, `slaRunOnce`, `slaStart`, `slaPause`, `slaResume`, `slaComplete`

Role projection in `ops.constants.ts` (`PLATFORM_AUTOMATION_ROLE_PERMISSIONS`, based on the 0062 target: OWNER 20 / ADMIN 19 / SUPPORT 12 / VIEWER 7 / SRE 6): OWNER, ADMIN and SRE hold both SLA bits; SUPPORT holds `sla:read` only; VIEWER holds none. The authoritative source is `gcos_platform_role_permissions()`; the projection is display-only.

## 5. Verification actually run

- `tsc --noEmit -p tsconfig.json` → exit 0.
- Full `vitest run` in `apps/api` → 199 files passed / 20 skipped; 1758 tests passed / 218 skipped; exit 0.
- Role-matrix test against migration 0062: **executed, passes** (OWNER/ADMIN/SRE hold all four bits; SUPPORT read-only; VIEWER none).
- No PostgreSQL execution of the worker: every seeded rule is disabled, so no instance can legally exist yet. The rewritten SQL (`FOR UPDATE` CTE + audit insert) has not been executed against PG16 by backend-lead.
