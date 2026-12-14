# PG16 Runtime Finding PAY-EI-001

Status: `OPEN — BLOCKING FOR PAY-EI RUNTIME ACCEPTANCE`
Severity: `P0 / functional idempotency defect`
Discovered in: `GCOS-MVP05-PAYMENT-EVENT-PERSISTENCE-PG16-RUNTIME-VALIDATION-001`
Target: isolated PG16 database `gcos_mvp05_rt_down_test`

## Evidence

1. Runtime duplicate delivery test in `PG16_PAY_EI_RUNTIME_TESTS.sql` inserted the same event twice using the adapter's deterministic `l1_key = provider + ':' + external_event_id`.
2. PostgreSQL 16.6 rejected the second insert with SQLSTATE `23505` and constraint name `provider_event_inbox_pkey`:

   ```text
   WARNING:  PAY_EI_L1_RUNTIME_FAIL: real adapter duplicate path hits provider_event_inbox_pkey, not provider_event_inbox_l1_uq
   ```

3. The table also has the intended L1 unique constraint. When `l1_key` is varied while `(provider, external_event_id)` remains the same, PostgreSQL rejects with `provider_event_inbox_l1_uq`; this structural behavior passed.
4. Source evidence:

   ```text
   apps/api/src/payment-intake/payment-event-normalizer.ts:151
     l1Key: `${provider}:${externalEventId}`,

   apps/api/src/payment-intake/payment-intake.service.ts:155
     l1_key: normalized.l1Key,

   apps/api/src/payment-intake/postgres-payment-intake.store.ts:41-49
     PAY_EI_CONSTRAINTS = {
       providerEventL1: 'provider_event_inbox_l1_uq',
       ...
     }

   apps/api/src/payment-intake/postgres-payment-intake.store.ts:680-698
     INSERT INTO public.provider_event_inbox (l1_key, ...)
     ...
     const constraint = classifyPgUniqueViolation(error);
     if (constraint !== PAY_EI_CONSTRAINTS.providerEventL1) throw error;
   ```

## Impact

A real duplicate webhook/event delivery uses the same deterministic `l1_key`, so the first unique violation raised by PostgreSQL is the primary key `provider_event_inbox_pkey`, not `provider_event_inbox_l1_uq`. The adapter classifies `provider_event_inbox_pkey` as `OTHER_23505` and rethrows. Therefore duplicate delivery is not converted to `DUPLICATE`, and a conflicting payload is not converted to `EVENT_ID_CONFLICT`. This breaks the idempotency and DEC-003-1 conflict path at runtime.

Source-level Fake Pool tests did not catch this because they simulated the `provider_event_inbox_l1_uq` constraint directly.

## Constraints observed

- No source repair was applied. Current authorization covers isolated PG16 runtime validation only, not a new source repair task.
- No frozen file was modified.
- No evidence rows were deleted to work around the finding.
- The runtime test continued with independent tests and recorded this as a FAIL finding rather than masking it.

## Required next decision

Approve a targeted repair, most likely one of:
1. Add `provider_event_inbox_pkey` to the provider-event identity classification set and map it to the same duplicate/conflict recovery path; or
2. Change the insert path so the L1 unique constraint is the first enforced identity and make the PK non-conflicting for the adapter.

Until repaired and revalidated, `PAY-EI INTEGRATION STATUS` is `RUNTIME VALIDATION FAILED — IDEMPOTENCY CONSTRAINT CLASSIFICATION MISMATCH`.
