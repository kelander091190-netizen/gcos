-- GCOS Phase 14 rollback for 0040. Non-destructive to business rows.

BEGIN;

DROP FUNCTION IF EXISTS public.gcos_platform_report_aggregates(TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT);

ALTER TABLE public.ops_ticket
  DROP CONSTRAINT IF EXISTS ops_ticket_status_check;
ALTER TABLE public.ops_ticket
  ADD CONSTRAINT ops_ticket_status_check
  CHECK (status IN ('OPEN','ASSIGNED','IN_PROGRESS','RESOLVED','CLOSED','REOPENED'));

ALTER TABLE public.ops_idempotency_request
  DROP CONSTRAINT IF EXISTS ops_idempotency_request_operation_check;
ALTER TABLE public.ops_idempotency_request
  ADD CONSTRAINT ops_idempotency_request_operation_check
  CHECK (operation IN ('DISPUTE_CREATE','TICKET_CREATE'));

COMMIT;
