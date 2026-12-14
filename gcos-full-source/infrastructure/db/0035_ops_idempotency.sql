-- GCOS Phase 10 — Ops create-request idempotency.
--
-- One row per (scope, principal, tenant_key, operation, idempotency_key).
-- The application claims the row with INSERT ... ON CONFLICT DO NOTHING inside
-- the SAME transaction as the business row, audit entry and outbox entry.
-- A duplicate claim never creates a second business row or logical outbox event.
-- No plaintext request body is stored: only a canonical-request SHA-256 digest.

BEGIN;

CREATE TABLE IF NOT EXISTS public.ops_idempotency_request (
  id               CHAR(26)     PRIMARY KEY,
  scope            TEXT         NOT NULL
                                CHECK (scope IN ('BUYER','MERCHANT','PLATFORM','SYSTEM')),
  principal_id     TEXT         NOT NULL,
  tenant_id        CHAR(26),
  tenant_key       TEXT         NOT NULL,
  operation        TEXT         NOT NULL
                                CHECK (operation IN ('DISPUTE_CREATE','TICKET_CREATE')),
  idempotency_key  VARCHAR(128) NOT NULL,
  request_hash     CHAR(64)     NOT NULL CHECK (request_hash ~ '^[0-9a-f]{64}$'),
  result_ref       TEXT         NOT NULL,
  created_at       TIMESTAMPTZ  NOT NULL DEFAULT now(),
  CONSTRAINT ops_idempotency_request_uq
    UNIQUE (scope, principal_id, tenant_key, operation, idempotency_key)
);

CREATE INDEX IF NOT EXISTS ops_idempotency_request_result_idx
  ON public.ops_idempotency_request (result_ref);

REVOKE ALL ON public.ops_idempotency_request FROM PUBLIC;
GRANT SELECT, INSERT ON public.ops_idempotency_request TO gcos_app;
GRANT SELECT, INSERT ON public.ops_idempotency_request TO gcos_test_app;

COMMENT ON TABLE public.ops_idempotency_request IS
  'Phase 10 Ops create-request idempotency. RLS intentionally not enabled: buyer rows have no tenant_id and the table is never exposed by a list/read API. Tenant isolation is enforced by the composite unique key and server-derived actor/tenant scope. No DELETE/UPDATE grant to gcos_app.';

COMMIT;
