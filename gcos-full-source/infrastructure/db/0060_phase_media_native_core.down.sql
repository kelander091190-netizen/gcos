-- GCOS Phase 36-37 — Media native core (0060, Down).
-- Strict reverse of 0060_phase_media_native_core.sql. Isolated PG16 only.
--
-- Drops, in FK-safe order:
--   1. every policy created by the UP (explicit DROP POLICY IF EXISTS, though
--      dropping the table would remove them anyway)
--   2. the 15 tables, children before parents
-- The UP creates NO functions, NO triggers and NO types, so nothing else needs
-- restoring. No object outside 0060 is touched (media_channel_provider seeds are
-- removed together with their table).

BEGIN;

-- 1. Policies (explicit, idempotent).
DROP POLICY IF EXISTS media_channel_provider_read_all ON public.media_channel_provider;

DROP POLICY IF EXISTS media_order_attribution_tenant_platform_isolation ON public.media_order_attribution;
DROP POLICY IF EXISTS media_attribution_touch_tenant_platform_isolation ON public.media_attribution_touch;
DROP POLICY IF EXISTS media_lead_activity_tenant_platform_isolation ON public.media_lead_activity;
DROP POLICY IF EXISTS media_lead_tenant_platform_isolation ON public.media_lead;
DROP POLICY IF EXISTS media_growth_insight_tenant_platform_isolation ON public.media_growth_insight;
DROP POLICY IF EXISTS media_analytics_daily_tenant_platform_isolation ON public.media_analytics_daily;
DROP POLICY IF EXISTS media_traffic_event_tenant_platform_isolation ON public.media_traffic_event;
DROP POLICY IF EXISTS media_distribution_attempt_tenant_platform_isolation ON public.media_distribution_attempt;
DROP POLICY IF EXISTS media_distribution_tenant_platform_isolation ON public.media_distribution;
DROP POLICY IF EXISTS media_tracking_link_tenant_platform_isolation ON public.media_tracking_link;
DROP POLICY IF EXISTS media_campaign_tenant_platform_isolation ON public.media_campaign;
DROP POLICY IF EXISTS media_asset_version_tenant_platform_isolation ON public.media_asset_version;
DROP POLICY IF EXISTS media_asset_tenant_platform_isolation ON public.media_asset;
DROP POLICY IF EXISTS media_channel_account_tenant_platform_isolation ON public.media_channel_account;

-- 2. Tables — children before parents (reverse dependency order).
DROP TABLE IF EXISTS public.media_order_attribution;
DROP TABLE IF EXISTS public.media_attribution_touch;
DROP TABLE IF EXISTS public.media_lead_activity;
DROP TABLE IF EXISTS public.media_lead;
DROP TABLE IF EXISTS public.media_growth_insight;
DROP TABLE IF EXISTS public.media_analytics_daily;
DROP TABLE IF EXISTS public.media_traffic_event;
DROP TABLE IF EXISTS public.media_distribution_attempt;
DROP TABLE IF EXISTS public.media_distribution;
DROP TABLE IF EXISTS public.media_tracking_link;
DROP TABLE IF EXISTS public.media_campaign;
DROP TABLE IF EXISTS public.media_asset_version;
DROP TABLE IF EXISTS public.media_asset;
DROP TABLE IF EXISTS public.media_channel_account;
DROP TABLE IF EXISTS public.media_channel_provider;

COMMIT;
