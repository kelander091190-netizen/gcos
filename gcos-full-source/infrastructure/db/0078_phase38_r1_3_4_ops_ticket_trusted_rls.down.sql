-- GCOS Phase38 R1.3.3.4 - DOWN (ISOLATED PG16 ROLLBACK EXERCISE ONLY).
--
-- This DOWN restores the pre-0078 catalog state (no FORCE RLS/policies on the
-- three ops tables). It intentionally REOPENS ordinary-app access to those
-- tables and MUST NOT be used as a production rollback. Production rollback
-- from 0078 is not authorized by this task.

BEGIN;

DROP POLICY IF EXISTS ops_notification_trusted_scope_isolation ON public.ops_notification;
ALTER TABLE public.ops_notification DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.ops_notification NO FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ops_ticket_reply_trusted_scope_isolation ON public.ops_ticket_reply;
ALTER TABLE public.ops_ticket_reply DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.ops_ticket_reply NO FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ops_ticket_trusted_scope_isolation ON public.ops_ticket;
ALTER TABLE public.ops_ticket DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.ops_ticket NO FORCE ROW LEVEL SECURITY;

COMMIT;
