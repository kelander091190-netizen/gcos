-- GCOS Phase31 0048 DOWN — reverse of 0048_phase31_ops_task.sql.
--
-- Strict reverse order: append-only guard trigger, both scope RLS policies,
-- grants, then event table before its parent. The frozen payment worker_task
-- (0023) is NOT referenced or dropped. Only for isolated scratch databases;
-- never run on production or any database holding ops data.

BEGIN;

DROP TRIGGER IF EXISTS ops_task_event_append_only ON public.ops_task_event;

DROP POLICY IF EXISTS ops_task_event_scope_isolation ON public.ops_task_event;
DROP POLICY IF EXISTS ops_task_scope_isolation ON public.ops_task;

REVOKE ALL ON public.ops_task_event FROM gcos_app;
REVOKE ALL ON public.ops_task FROM gcos_app;

DROP TABLE IF EXISTS public.ops_task_event;
DROP TABLE IF EXISTS public.ops_task;

COMMIT;
