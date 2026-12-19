-- GCOS internal-closure - 0069 read-all RLS policy scoping (Down).
-- Strict reverse: restores the exact 0058 / 0060 SELECT USING (true) policies.
-- Isolated PG16 scratch databases only.

BEGIN;

DROP POLICY IF EXISTS ops_sla_rule_read ON public.ops_sla_rule;
CREATE POLICY ops_sla_rule_read ON public.ops_sla_rule
  FOR SELECT USING (true);

DROP POLICY IF EXISTS media_channel_provider_read_all ON public.media_channel_provider;
CREATE POLICY media_channel_provider_read_all ON public.media_channel_provider
  FOR SELECT USING (true);

COMMIT;
