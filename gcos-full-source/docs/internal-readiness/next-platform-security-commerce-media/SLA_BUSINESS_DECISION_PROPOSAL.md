# SLA Business Decision Proposal (DRAFT — NOT APPROVED CONFIGURATION)

> This document is **decision material only**. Nothing here is approved, and no
> value below has been written to the database. All seven seeded rules stay
> `enabled = false`, `duration_seconds IS NULL`,
> `decision_status = 'PENDING_BUSINESS_DECISION'` until a business owner signs
> off each row. Every number is a proposal with its rationale and risk.

## Decision needed per rule

For each rule the business must confirm: target duration, warning ratio, whether
pause is allowed and for what reasons, priority, escalation role, whether the
clock is wall-clock (24×7) or business hours, and the consequence of breach.

## Proposals

### 1. REFUND_PROCESSING (`REFUND`, trigger `refund.requested`)
- Proposed duration: **72 h wall-clock**; warn at **75 %** (54 h); pause allowed **yes** (awaiting buyer evidence / bank holiday).
- Priority **HIGH**; escalation `PLATFORM_ADMIN`.
- Rationale: merchant review plus gateway settlement windows; pausing covers "waiting on buyer" without penalising the merchant.
- Risk if too short: disputes opened prematurely. If too long: buyer trust erosion, chargebacks.
- Merchant impact: staffed after-sales desk must act within ~2 business days. Platform impact: admin queue for escalations.

### 2. DISPUTE_PROCESSING (`DISPUTE`, trigger `dispute.opened`)
- Proposed duration: **7 days wall-clock**; warn at **80 %**; pause allowed **no** (the clock must reflect the buyer's wait).
- Priority **HIGH**; escalation `PLATFORM_ADMIN`.
- Rationale: aligns with card-network dispute windows; fixed clock keeps buyer-facing expectations honest.
- Risk: too short forces decisions without merchant response; too long loses evidence freshness.
- Merchant impact: must respond within 5–6 days. Platform impact: dispute backlog visible in the task centre.

### 3. AFTERSALES_TASK (`OPS_TASK`, trigger `task.created`)
- Proposed duration: **48 h wall-clock**; warn at **75 %**; pause allowed **yes** (waiting on merchant/carrier).
- Priority **MEDIUM**; escalation `PLATFORM_SUPPORT`.
- Rationale: internal assignment cadence; pausing reflects blocked-on-third-party work.
- Risk: pause abuse can hide backlog — mitigate by capping cumulative pause at 24 h (needs a rule field; currently no cap is enforced).
- Merchant impact: low. Platform impact: task-centre SLA badges.

### 4. TICKET_FIRST_RESPONSE (`TICKET`, trigger `ticket.created`)
- Proposed duration: **8 business hours** (weekday 09:00–18:00, excluding public holidays); warn at **75 %**; pause allowed **no**.
- Priority **MEDIUM**; escalation `PLATFORM_SUPPORT`.
- Rationale: first response is staffing-bound, so business hours are fairer than wall-clock.
- **Gap**: the engine currently measures wall-clock only (`due_at = started_at + duration`); business-hours calendars are **not implemented**. Choosing this option requires a follow-up work item before enabling the rule.
- Merchant impact: none (platform-facing). Platform impact: support rota sizing.

### 5. FILE_SCAN (`FILE`, trigger `file.uploaded`)
- Proposed duration: **15 min wall-clock**; warn at **80 %**; pause allowed **no**.
- Priority **MEDIUM**; escalation `PLATFORM_SRE`.
- Rationale: scanning is automatic; a long queue is an infrastructure signal, not a human-work signal.
- Risk: a ClamAV outage turns this into mass breaches — breach must page SRE, not blame merchants.
- Merchant impact: uploads stay quarantined (not downloadable) while pending. Platform impact: SRE on-call signal.

### 6. DISTRIBUTION_PUBLISH (`DISTRIBUTION`, trigger `distribution.queued`)
- Proposed duration: **30 min wall-clock**; warn at **80 %**; pause allowed **no**.
- Priority **LOW**; escalation `PLATFORM_SRE`.
- Rationale: async publish pipeline; low priority because retries are automatic.
- Merchant impact: storefront update delay. Platform impact: queue lag monitoring.

### 7. OUTBOX_EVENT_DELIVERY (`OUTBOX`, trigger `outbox.enqueued`)
- Proposed duration: **5 min wall-clock**; warn at **80 %**; pause allowed **no**.
- Priority **LOW**; escalation `PLATFORM_SRE`.
- Rationale: matches the Outbox worker lease/backoff regime (default lease 30 s, max 5 attempts, backoff capped at 300 s); a 5-minute budget tolerates several retries before paging.
- Risk: overly tight if a real transport is added later with longer provider latency; revisit when a real transport replaces the NOOP sink.
- Merchant impact: none directly. Platform impact: pager noise if set below the retry envelope.

## Cross-cutting recommendations

1. **Wall-clock vs business hours**: only `TICKET_FIRST_RESPONSE` argues for business hours; support it last, after a calendar model exists.
2. **Pause caps**: `REFUND_PROCESSING` and `AFTERSALES_TASK` allow pause; add a maximum cumulative pause (proposal: 50 % of duration) before enabling, otherwise pause becomes an unbounded escape hatch.
3. **Breach is a signal, not a penalty**: breach should page the escalation role and appear in the task centre; it must not auto-cancel refunds or auto-close disputes.
4. **Rollout**: enable one rule at a time, lowest risk first — `FILE_SCAN`, `OUTBOX_EVENT_DELIVERY` (infrastructure signals), then `TICKET_FIRST_RESPONSE`, `AFTERSALES_TASK`, `DISTRIBUTION_PUBLISH`, then `REFUND_PROCESSING`, `DISPUTE_PROCESSING` (money-facing).
5. **Approval record**: each approval should be captured as a new rule version created with `decision_status='APPROVED'` and a non-null `duration_seconds`; the existing seeded rows stay untouched as the historical pending record.

## Status

**DRAFT / PENDING_BUSINESS_DECISION.** No code change accompanies this document, and no rule is enabled by it.
