-- GCOS Phase38 R1.3.3.4 (P1-01) - trusted read boundary for ops tickets.
--
-- Frozen migrations 0072-0077 are NOT edited. This additive migration is
-- required because op_ticket / ops_ticket_reply / ops_notification had RLS
-- DISABLED: moving an ordinary merchant/buyer read from the platform pool to
-- DATABASE_POOL would otherwise rely on SQL WHERE filters alone. The task
-- explicitly forbids proving isolation with WHERE filters only.
--
-- Trust basis (already installed by 0076/0077):
--   * gcos_trusted_tenant_id()      - signed tenant assertion (service read
--                                     with empty user is accepted by 0077)
--   * gcos_trusted_buyer_id()       - signed buyer assertion, purpose 'ops'
--   * gcos_trusted_platform_actor_id() - only for the dedicated platform role
--
-- Scope: ISOLATED PG16 scratch databases only. Production migration is NOT
-- authorized by this task. The Down file is a rollback exercise artifact, not
-- a production safety rollback.

BEGIN;

DO $pre$
BEGIN
  IF to_regprocedure('public.gcos_trusted_tenant_id()') IS NULL THEN
    RAISE EXCEPTION 'R1_3_4_0078_PRECONDITION_FAILED: apply 0076 first'
      USING ERRCODE = '55000';
  END IF;
  IF to_regprocedure('public.gcos_trusted_buyer_id()') IS NULL THEN
    RAISE EXCEPTION 'R1_3_4_0078_PRECONDITION_FAILED: apply 0077 first'
      USING ERRCODE = '55000';
  END IF;
  IF to_regprocedure('public.gcos_trusted_platform_actor_id()') IS NULL THEN
    RAISE EXCEPTION 'R1_3_4_0078_PRECONDITION_FAILED: apply 0077 first'
      USING ERRCODE = '55000';
  END IF;
END
$pre$;

-- ---------------------------------------------------------------------------
-- ops_ticket: merchant tenant scope OR buyer-own scope OR platform actor.
-- ---------------------------------------------------------------------------
ALTER TABLE public.ops_ticket ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ops_ticket FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ops_ticket_trusted_scope_isolation ON public.ops_ticket;
CREATE POLICY ops_ticket_trusted_scope_isolation ON public.ops_ticket
  USING (
    public.gcos_trusted_platform_actor_id() IS NOT NULL
    OR (
      owner_scope = 'MERCHANT'
      AND tenant_id IS NOT NULL
      AND tenant_id = public.gcos_trusted_tenant_id()
      AND owner_id = tenant_id
    )
    OR (
      owner_scope = 'BUYER'
      AND tenant_id IS NULL
      AND owner_id = public.gcos_trusted_buyer_id()
    )
  )
  WITH CHECK (
    public.gcos_trusted_platform_actor_id() IS NOT NULL
    OR (
      owner_scope = 'MERCHANT'
      AND tenant_id IS NOT NULL
      AND tenant_id = public.gcos_trusted_tenant_id()
      AND owner_id = tenant_id
    )
    OR (
      owner_scope = 'BUYER'
      AND tenant_id IS NULL
      AND owner_id = public.gcos_trusted_buyer_id()
    )
  );

-- ---------------------------------------------------------------------------
-- ops_ticket_reply: visibility follows the parent ticket. No independent
-- tenant/buyer claim is accepted; a reply never widens its ticket's scope.
-- ---------------------------------------------------------------------------
ALTER TABLE public.ops_ticket_reply ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ops_ticket_reply FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ops_ticket_reply_trusted_scope_isolation ON public.ops_ticket_reply;
CREATE POLICY ops_ticket_reply_trusted_scope_isolation ON public.ops_ticket_reply
  USING (
    public.gcos_trusted_platform_actor_id() IS NOT NULL
    OR EXISTS (
      SELECT 1 FROM public.ops_ticket t
       WHERE t.id = ticket_id
         AND (
           (
             t.owner_scope = 'MERCHANT'
             AND t.tenant_id IS NOT NULL
             AND t.tenant_id = public.gcos_trusted_tenant_id()
             AND t.owner_id = t.tenant_id
           )
           OR (
             t.owner_scope = 'BUYER'
             AND t.tenant_id IS NULL
             AND t.owner_id = public.gcos_trusted_buyer_id()
           )
         )
    )
  )
  WITH CHECK (
    public.gcos_trusted_platform_actor_id() IS NOT NULL
    OR EXISTS (
      SELECT 1 FROM public.ops_ticket t
       WHERE t.id = ticket_id
         AND (
           (
             t.owner_scope = 'MERCHANT'
             AND t.tenant_id IS NOT NULL
             AND t.tenant_id = public.gcos_trusted_tenant_id()
             AND t.owner_id = t.tenant_id
           )
           OR (
             t.owner_scope = 'BUYER'
             AND t.tenant_id IS NULL
             AND t.owner_id = public.gcos_trusted_buyer_id()
           )
         )
    )
  );

-- ---------------------------------------------------------------------------
-- ops_notification: platform inbox remains platform-role-only; merchant and
-- buyer inboxes use the same trusted identity helpers as their read paths.
-- ---------------------------------------------------------------------------
ALTER TABLE public.ops_notification ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ops_notification FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ops_notification_trusted_scope_isolation ON public.ops_notification;
CREATE POLICY ops_notification_trusted_scope_isolation ON public.ops_notification
  USING (
    (scope = 'PLATFORM' AND public.gcos_trusted_platform_actor_id() IS NOT NULL)
    OR (scope = 'MERCHANT' AND principal_id = public.gcos_trusted_tenant_id())
    OR (scope = 'BUYER' AND principal_id = public.gcos_trusted_buyer_id())
  )
  WITH CHECK (
    (scope = 'PLATFORM' AND public.gcos_trusted_platform_actor_id() IS NOT NULL)
    OR (scope = 'MERCHANT' AND principal_id = public.gcos_trusted_tenant_id())
    OR (scope = 'BUYER' AND principal_id = public.gcos_trusted_buyer_id())
  );

COMMIT;
