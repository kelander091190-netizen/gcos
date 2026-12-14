-- Phase 7 rollback. Drops only Phase 7 objects; never touches 0030/0031 or
-- frozen business tables. NON-DESTRUCTIVE warning: any Phase 7 rows are lost.
BEGIN;

DROP POLICY IF EXISTS account_lifecycle_audit_tenant_isolation ON public.account_lifecycle_audit;
DROP POLICY IF EXISTS account_lifecycle_tenant_isolation ON public.account_lifecycle;
ALTER TABLE public.account_lifecycle_audit NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public.account_lifecycle_audit DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_lifecycle NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public.account_lifecycle DISABLE ROW LEVEL SECURITY;

DROP TABLE IF EXISTS public.account_lifecycle_audit;
DROP TABLE IF EXISTS public.account_lifecycle;
DROP TABLE IF EXISTS public.ops_audit_entry;
DROP TABLE IF EXISTS public.ops_notification;
DROP TABLE IF EXISTS public.ops_ticket_reply;
DROP TABLE IF EXISTS public.ops_ticket;
DROP TABLE IF EXISTS public.ops_dispute_evidence;
DROP TABLE IF EXISTS public.ops_dispute;

COMMIT;
