-- GCOS Phase 36-37 — Media native core (0060, Up).
--
-- Context: GCOS-NEXT-UNIFIED-AFTERSALES-SECURITY-AND-MEDIA-NATIVE-INTEGRATION-001
--          (native Media module: channels, assets, distributions, analytics,
--          growth insights, leads, campaigns, tracking links, attribution).
--
-- Numbering: next sequential file after 0057; 0058/0059 are reserved for other
-- workstreams. This file is NOT registered in the migration ledger by itself and
-- changes no existing 0001..0057 object.
--
-- Scope — 15 new tables in schema public:
--   1.  media_channel_provider      global provider catalog (READ-ONLY seed, 3 mock providers)
--   2.  media_channel_account       tenant-owned bound channel accounts (auth_mode = MOCK only)
--   3.  media_asset                 tenant-owned content asset (metadata only, no bytes)
--   4.  media_asset_version         immutable version rows (logical reference to file_object.id)
--   5.  media_campaign              tenant-owned campaign + status
--   6.  media_tracking_link         tenant-owned slug -> destination path
--   7.  media_distribution          publish job + state machine + lease + idempotency
--   8.  media_distribution_attempt  append-only-per-attempt history (attempt rows are finalized once)
--   9.  media_traffic_event         append-only traffic facts (MOCK_ADAPTER / GCOS_STORE / INTERNAL)
--   10. media_analytics_daily       daily rollup (upsert), '' sentinel for "no dimension"
--   11. media_growth_insight        deterministic rule-engine findings
--   12. media_lead                  CRM-lite lead (contact PII only with CONSENTED)
--   13. media_lead_activity         append-only lead timeline
--   14. media_attribution_touch     append-only visitor touches
--   15. media_order_attribution     per-order per-model attribution (amount from customer_order)
--
-- Security model:
--   * Every tenant-owned table (14 of 15) carries tenant_id CHAR(26) NOT NULL and
--     merchant_id CHAR(26) NOT NULL. merchant_id is NOT tenant_id: it is the
--     tenant's ACTIVE merchant_entity_binding.entity_id (0043) -> identity_entity.id;
--     the API resolves it server-side (media.repository.ts resolveMerchantId) and
--     fails closed with MEDIA_MERCHANT_BINDING_REQUIRED when no binding exists.
--   * RLS ENABLE + FORCE on all 15 tables.
--       - tenant tables: policy `<table>_tenant_platform_isolation`
--           USING/WITH CHECK ((tenant_id = public.gcos_tenant_id())
--             OR (current_setting('app.platform_ops_scope', true) = '1'
--                 AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL))
--         Fail-closed: with no GUC the predicate is NULL/FALSE -> 0 rows.
--         The platform branch is only used by the cross-tenant distribution
--         worker inside transactions that set both GUCs transaction-locally.
--       - media_channel_provider: policy `media_channel_provider_read_all`
--         FOR SELECT USING (true) (global catalog, read-only for the app role).
--   * Grants to gcos_app (NOSUPERUSER NOBYPASSRLS):
--       - SELECT, INSERT, UPDATE on mutable tables (NO DELETE anywhere, NO TRUNCATE)
--       - SELECT, INSERT only on append-only tables:
--           media_traffic_event, media_lead_activity, media_attribution_touch
--       - SELECT only on media_channel_provider
--   * No triggers, no functions, no SECURITY DEFINER objects are created here.
--   * Logical (non-FK) references, intentionally:
--       - media_asset_version.file_id -> file_object.id (0003): file_object is
--         owned by the files module and its `purpose` CHECK only allows
--         product_cover/digital_delivery; Media registers imported assets even
--         when no file_object row exists yet (scan_status PENDING_SCAN), so an FK
--         would wrongly reject valid imports. Types match (CHAR(26)).
--       - media_asset.cover_file_id -> file_object.id (validated in service).
--       - media_traffic_event / media_analytics_daily / media_attribution_touch
--         link columns (channel_account_id, asset_id, distribution_id, campaign_id,
--         tracking_link_id) are logical references (nullable, append-only facts
--         stay decoupled from mutable rows).
--       - media_distribution.campaign_id -> media_campaign(id) IS a real FK
--         (nullable, additive extension beyond the taskbook column list so the
--         worker can stamp campaign_id on mock traffic events).
--       - media_order_attribution.order_id / order_no -> customer_order (0006):
--         order_no is the business key; no FK is created and Media NEVER writes
--         to customer_order or any payment table.
--   * Money: BIGINT minor units only; media_order_attribution copies the
--     authoritative customer_order.amount_minor at attribution time.
--
-- Down: 0060_phase_media_native_core.down.sql drops every policy + table created here.
-- Execution: isolated PG16 verification only; production execution requires the
-- normal migration-ledger approval.

BEGIN;

-- ---------------------------------------------------------------------------
-- 0. Preconditions (raise, never silently continue).
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_app') THEN
    RAISE EXCEPTION 'MEDIA_0060_PRECONDITION_FAILED: role gcos_app missing' USING ERRCODE = '55000';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_app' AND (rolsuper OR rolbypassrls)) THEN
    RAISE EXCEPTION 'MEDIA_0060_PRECONDITION_FAILED: gcos_app must be NOSUPERUSER NOBYPASSRLS' USING ERRCODE = '55000';
  END IF;
  IF to_regprocedure('public.gcos_tenant_id()') IS NULL THEN
    RAISE EXCEPTION 'MEDIA_0060_PRECONDITION_FAILED: public.gcos_tenant_id() missing' USING ERRCODE = '55000';
  END IF;
  IF to_regclass('public.tenant') IS NULL
     OR to_regclass('public.customer_order') IS NULL
     OR to_regclass('public.merchant_entity_binding') IS NULL THEN
    RAISE EXCEPTION 'MEDIA_0060_PRECONDITION_FAILED: dependency tables missing' USING ERRCODE = '55000';
  END IF;
END
$$;

-- ---------------------------------------------------------------------------
-- 1. media_channel_provider — GLOBAL catalog (not tenant-owned), read-only.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.media_channel_provider (
  code          TEXT PRIMARY KEY CHECK (code ~ '^[a-z][a-z0-9_]{1,63}$'),
  display_name  TEXT NOT NULL CHECK (length(display_name) BETWEEN 1 AND 120),
  capabilities  JSONB NOT NULL DEFAULT '{}'::jsonb,
  enabled       BOOLEAN NOT NULL DEFAULT true,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Seed BEFORE ENABLE/FORCE RLS so the migration role never needs an INSERT policy.
INSERT INTO public.media_channel_provider (code, display_name, capabilities, enabled) VALUES
  ('mock_social_feed', 'Mock Social Feed',
   '{"image":true,"video":true,"text":true,"max_caption":2200,"schedulable":true}'::jsonb, true),
  ('mock_video_channel', 'Mock Video Channel',
   '{"image":false,"video":true,"text":true,"max_caption":1500,"schedulable":true}'::jsonb, true),
  ('mock_shop_broadcast', 'Mock Shop Broadcast',
   '{"image":true,"video":false,"text":true,"max_caption":500,"schedulable":false}'::jsonb, true)
ON CONFLICT (code) DO NOTHING;

ALTER TABLE public.media_channel_provider ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.media_channel_provider FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS media_channel_provider_read_all ON public.media_channel_provider;
CREATE POLICY media_channel_provider_read_all ON public.media_channel_provider
  FOR SELECT USING (true);

REVOKE ALL ON TABLE public.media_channel_provider FROM PUBLIC;
GRANT SELECT ON TABLE public.media_channel_provider TO gcos_app;

COMMENT ON TABLE public.media_channel_provider IS
  'Global read-only media provider catalog (mock providers only). gcos_app has SELECT only.';

-- ---------------------------------------------------------------------------
-- 2. media_channel_account
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.media_channel_account (
  id                   CHAR(26) PRIMARY KEY,
  tenant_id            CHAR(26) NOT NULL REFERENCES public.tenant(id),
  merchant_id          CHAR(26) NOT NULL,
  provider_code        TEXT NOT NULL REFERENCES public.media_channel_provider(code),
  external_account_ref TEXT,
  display_name         TEXT NOT NULL CHECK (length(display_name) BETWEEN 1 AND 120),
  status               TEXT NOT NULL DEFAULT 'DISCONNECTED'
                         CHECK (status IN ('CONNECTED','DISCONNECTED','AUTH_EXPIRED','INSUFFICIENT_SCOPE','PAUSED','ERROR')),
  auth_mode            TEXT NOT NULL DEFAULT 'MOCK' CHECK (auth_mode = 'MOCK'),
  granted_scopes       TEXT[] NOT NULL DEFAULT '{}',
  token_expires_at     TIMESTAMPTZ,
  last_health_at       TIMESTAMPTZ,
  last_health_status   TEXT,
  last_error           TEXT,
  created_by           TEXT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at           TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS media_channel_account_tenant_idx
  ON public.media_channel_account (tenant_id, deleted_at);
CREATE UNIQUE INDEX IF NOT EXISTS media_channel_account_external_uq
  ON public.media_channel_account (tenant_id, provider_code, external_account_ref)
  WHERE deleted_at IS NULL AND external_account_ref IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 3. media_asset
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.media_asset (
  id              CHAR(26) PRIMARY KEY,
  tenant_id       CHAR(26) NOT NULL REFERENCES public.tenant(id),
  merchant_id     CHAR(26) NOT NULL,
  title           TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  description     TEXT,
  category        TEXT,
  tags            TEXT[] NOT NULL DEFAULT '{}',
  cover_file_id   CHAR(26),
  status          TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','ACTIVE','ARCHIVED','DELETED')),
  review_status   TEXT NOT NULL DEFAULT 'NOT_REQUIRED'
                    CHECK (review_status IN ('NOT_REQUIRED','PENDING','APPROVED','REJECTED')),
  current_version INTEGER NOT NULL DEFAULT 1 CHECK (current_version >= 1),
  source_type     TEXT NOT NULL DEFAULT 'UPLOAD' CHECK (source_type IN ('UPLOAD','IMPORT')),
  created_by      TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  archived_at     TIMESTAMPTZ,
  deleted_at      TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS media_asset_tenant_status_idx
  ON public.media_asset (tenant_id, status);
CREATE INDEX IF NOT EXISTS media_asset_tags_gin_idx
  ON public.media_asset USING GIN (tags);

COMMENT ON COLUMN public.media_asset.cover_file_id IS
  'Logical reference to file_object.id (validated by the service under tenant RLS); no FK by design.';

-- ---------------------------------------------------------------------------
-- 4. media_asset_version
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.media_asset_version (
  id           CHAR(26) PRIMARY KEY,
  asset_id     CHAR(26) NOT NULL REFERENCES public.media_asset(id),
  tenant_id    CHAR(26) NOT NULL REFERENCES public.tenant(id),
  merchant_id  CHAR(26) NOT NULL,
  version_no   INTEGER NOT NULL CHECK (version_no >= 1),
  file_id      CHAR(26) NOT NULL,
  file_name    TEXT NOT NULL CHECK (length(file_name) BETWEEN 1 AND 255),
  content_type TEXT NOT NULL CHECK (length(content_type) BETWEEN 3 AND 127),
  size_bytes   BIGINT NOT NULL CHECK (size_bytes >= 0),
  sha256       TEXT CHECK (sha256 IS NULL OR sha256 ~ '^[0-9a-f]{64}$'),
  scan_status  TEXT NOT NULL DEFAULT 'PENDING_SCAN'
                 CHECK (scan_status IN ('UPLOADED','PENDING_SCAN','SCANNING','CLEAN','INFECTED','SCAN_FAILED','QUARANTINED')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT media_asset_version_asset_version_uq UNIQUE (asset_id, version_no)
);
CREATE INDEX IF NOT EXISTS media_asset_version_tenant_file_idx
  ON public.media_asset_version (tenant_id, file_id);

COMMENT ON COLUMN public.media_asset_version.file_id IS
  'Logical reference to file_object.id (0003). Types match (CHAR(26)) but no FK: file_object.purpose only allows product_cover/digital_delivery and Media imports may be registered without a file_object row (scan_status PENDING_SCAN).';

-- ---------------------------------------------------------------------------
-- 5. media_campaign
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.media_campaign (
  id          CHAR(26) PRIMARY KEY,
  tenant_id   CHAR(26) NOT NULL REFERENCES public.tenant(id),
  merchant_id CHAR(26) NOT NULL,
  name        TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  objective   TEXT,
  status      TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','ACTIVE','PAUSED','ENDED')),
  starts_at   TIMESTAMPTZ,
  ends_at     TIMESTAMPTZ,
  created_by  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT media_campaign_dates_chk CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at)
);
CREATE INDEX IF NOT EXISTS media_campaign_tenant_created_idx
  ON public.media_campaign (tenant_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- 6. media_tracking_link
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.media_tracking_link (
  id                CHAR(26) PRIMARY KEY,
  tenant_id         CHAR(26) NOT NULL REFERENCES public.tenant(id),
  merchant_id       CHAR(26) NOT NULL,
  campaign_id       CHAR(26) REFERENCES public.media_campaign(id),
  slug              TEXT NOT NULL UNIQUE CHECK (slug ~ '^[0-9a-z]{10}$'),
  destination_path  TEXT NOT NULL CHECK (destination_path ~ '^/[^/].{0,298}$' OR destination_path = '/'),
  utm_source        TEXT,
  utm_medium        TEXT,
  utm_campaign      TEXT,
  utm_content       TEXT,
  channel_account_id CHAR(26),
  asset_id          CHAR(26),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS media_tracking_link_tenant_campaign_idx
  ON public.media_tracking_link (tenant_id, campaign_id);

-- ---------------------------------------------------------------------------
-- 7. media_distribution
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.media_distribution (
  id                 CHAR(26) PRIMARY KEY,
  tenant_id          CHAR(26) NOT NULL REFERENCES public.tenant(id),
  merchant_id        CHAR(26) NOT NULL,
  asset_id           CHAR(26) REFERENCES public.media_asset(id),
  channel_account_id CHAR(26) REFERENCES public.media_channel_account(id),
  campaign_id        CHAR(26) REFERENCES public.media_campaign(id),
  idempotency_key    TEXT NOT NULL CHECK (length(idempotency_key) BETWEEN 1 AND 200),
  status             TEXT NOT NULL DEFAULT 'DRAFT'
                       CHECK (status IN ('DRAFT','QUEUED','PROCESSING','RETRY_WAIT','SUCCEEDED','FAILED','CANCELLED','DEAD_LETTER')),
  caption            TEXT,
  schedule_at        TIMESTAMPTZ,
  attempt_count      INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  max_attempts       INTEGER NOT NULL DEFAULT 3 CHECK (max_attempts BETWEEN 1 AND 10),
  next_attempt_at    TIMESTAMPTZ,
  lease_owner        TEXT,
  lease_until        TIMESTAMPTZ,
  result             JSONB,
  error_code         TEXT,
  error_message      TEXT,
  request_id         TEXT,
  platform_post_ref  TEXT,
  created_by         TEXT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  cancelled_at       TIMESTAMPTZ,
  CONSTRAINT media_distribution_tenant_idempotency_uq UNIQUE (tenant_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS media_distribution_tenant_status_next_idx
  ON public.media_distribution (tenant_id, status, next_attempt_at);
CREATE INDEX IF NOT EXISTS media_distribution_tenant_created_idx
  ON public.media_distribution (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS media_distribution_due_idx
  ON public.media_distribution (status, next_attempt_at)
  WHERE status IN ('QUEUED','RETRY_WAIT');
CREATE INDEX IF NOT EXISTS media_distribution_lease_expiry_idx
  ON public.media_distribution (lease_until)
  WHERE status = 'PROCESSING';

COMMENT ON COLUMN public.media_distribution.campaign_id IS
  'Additive extension: nullable campaign dimension so the worker can stamp campaign_id on MOCK_ADAPTER traffic events.';

-- ---------------------------------------------------------------------------
-- 8. media_distribution_attempt
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.media_distribution_attempt (
  id              CHAR(26) PRIMARY KEY,
  distribution_id CHAR(26) NOT NULL REFERENCES public.media_distribution(id),
  tenant_id       CHAR(26) NOT NULL REFERENCES public.tenant(id),
  merchant_id     CHAR(26) NOT NULL,
  attempt_no      INTEGER NOT NULL CHECK (attempt_no >= 1),
  status          TEXT NOT NULL CHECK (status IN ('PROCESSING','SUCCEEDED','FAILED','TIMEOUT')),
  worker_id       TEXT,
  error_code      TEXT,
  error_message   TEXT,
  request_id      TEXT,
  started_at      TIMESTAMPTZ NOT NULL,
  finished_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT media_distribution_attempt_dist_attempt_uq UNIQUE (distribution_id, attempt_no)
);
CREATE INDEX IF NOT EXISTS media_distribution_attempt_tenant_started_idx
  ON public.media_distribution_attempt (tenant_id, started_at DESC);

-- ---------------------------------------------------------------------------
-- 9. media_traffic_event (append-only: SELECT, INSERT only)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.media_traffic_event (
  id                 CHAR(26) PRIMARY KEY,
  tenant_id          CHAR(26) NOT NULL REFERENCES public.tenant(id),
  merchant_id        CHAR(26) NOT NULL,
  event_type         TEXT NOT NULL CHECK (event_type IN ('IMPRESSION','CLICK','VISIT')),
  source_type        TEXT NOT NULL CHECK (source_type IN ('MOCK_ADAPTER','GCOS_STORE','INTERNAL')),
  channel_account_id CHAR(26),
  asset_id           CHAR(26),
  distribution_id    CHAR(26),
  campaign_id        CHAR(26),
  tracking_link_id   CHAR(26),
  visitor_ref        TEXT,
  occurred_at        TIMESTAMPTZ NOT NULL,
  metadata           JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS media_traffic_event_tenant_occurred_idx
  ON public.media_traffic_event (tenant_id, occurred_at);
CREATE INDEX IF NOT EXISTS media_traffic_event_tenant_type_source_idx
  ON public.media_traffic_event (tenant_id, event_type, source_type);
CREATE INDEX IF NOT EXISTS media_traffic_event_tenant_distribution_idx
  ON public.media_traffic_event (tenant_id, distribution_id);

-- ---------------------------------------------------------------------------
-- 10. media_analytics_daily ('' = "no dimension" sentinel so UNIQUE works)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.media_analytics_daily (
  id                 CHAR(26) PRIMARY KEY,
  tenant_id          CHAR(26) NOT NULL REFERENCES public.tenant(id),
  merchant_id        CHAR(26) NOT NULL,
  day                DATE NOT NULL,
  channel_account_id CHAR(26) NOT NULL DEFAULT '',
  asset_id           CHAR(26) NOT NULL DEFAULT '',
  source_type        TEXT NOT NULL,
  impressions        BIGINT NOT NULL DEFAULT 0 CHECK (impressions >= 0),
  clicks             BIGINT NOT NULL DEFAULT 0 CHECK (clicks >= 0),
  visits             BIGINT NOT NULL DEFAULT 0 CHECK (visits >= 0),
  leads              BIGINT NOT NULL DEFAULT 0 CHECK (leads >= 0),
  orders             BIGINT NOT NULL DEFAULT 0 CHECK (orders >= 0),
  revenue_minor      BIGINT NOT NULL DEFAULT 0 CHECK (revenue_minor >= 0),
  currency           CHAR(3) NOT NULL DEFAULT 'CNY' CHECK (currency ~ '^[A-Z]{3}$'),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT media_analytics_daily_key_uq UNIQUE (tenant_id, day, channel_account_id, asset_id, source_type)
);
CREATE INDEX IF NOT EXISTS media_analytics_daily_tenant_day_idx
  ON public.media_analytics_daily (tenant_id, day DESC);

COMMENT ON COLUMN public.media_analytics_daily.channel_account_id IS
  'Empty string is the "no dimension" sentinel. CHAR(26) blank-pads it on storage, but bpchar comparison ignores trailing blanks so it compares equal to '''' and the UNIQUE constraint treats all sentinel rows as the same key.';

-- ---------------------------------------------------------------------------
-- 11. media_growth_insight
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.media_growth_insight (
  id              CHAR(26) PRIMARY KEY,
  tenant_id       CHAR(26) NOT NULL REFERENCES public.tenant(id),
  merchant_id     CHAR(26) NOT NULL,
  insight_type    TEXT NOT NULL,
  severity        TEXT NOT NULL CHECK (severity IN ('INFO','LOW','MEDIUM','HIGH')),
  entity_type     TEXT NOT NULL,
  entity_id       TEXT NOT NULL,
  rule_code       TEXT NOT NULL,
  rule_version    TEXT NOT NULL,
  title           TEXT NOT NULL,
  summary         TEXT NOT NULL,
  evidence        JSONB NOT NULL DEFAULT '{}'::jsonb,
  metric_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  status          TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','ACKNOWLEDGED','ACTIONED','DISMISSED')),
  action_note     TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- At most ONE live (OPEN/ACKNOWLEDGED) insight per rule + entity (idempotent recompute).
CREATE UNIQUE INDEX IF NOT EXISTS media_growth_insight_live_uq
  ON public.media_growth_insight (tenant_id, rule_code, entity_type, entity_id)
  WHERE status IN ('OPEN','ACKNOWLEDGED');
CREATE INDEX IF NOT EXISTS media_growth_insight_tenant_status_idx
  ON public.media_growth_insight (tenant_id, status, created_at DESC);

-- ---------------------------------------------------------------------------
-- 12. media_lead
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.media_lead (
  id                        CHAR(26) PRIMARY KEY,
  tenant_id                 CHAR(26) NOT NULL REFERENCES public.tenant(id),
  merchant_id               CHAR(26) NOT NULL,
  display_name              TEXT,
  contact_email             TEXT,
  contact_phone             TEXT,
  consent_status            TEXT NOT NULL DEFAULT 'UNKNOWN' CHECK (consent_status IN ('CONSENTED','WITHDRAWN','UNKNOWN')),
  consent_source            TEXT,
  consent_at                TIMESTAMPTZ,
  status                    TEXT NOT NULL DEFAULT 'NEW' CHECK (status IN ('NEW','CONTACTED','QUALIFIED','CONVERTED','LOST')),
  source_channel_account_id CHAR(26),
  source_asset_id           CHAR(26),
  source_campaign_id        CHAR(26),
  source_tracking_link_id   CHAR(26),
  first_seen_at             TIMESTAMPTZ NOT NULL,
  last_seen_at              TIMESTAMPTZ NOT NULL,
  converted_order_no        TEXT,
  assigned_to               TEXT,
  retention_until           DATE,
  created_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at                TIMESTAMPTZ,
  -- Contact fields may only be stored when consent_status = 'CONSENTED'.
  CONSTRAINT media_lead_consent_contact_chk
    CHECK (consent_status = 'CONSENTED' OR (contact_email IS NULL AND contact_phone IS NULL))
);
CREATE INDEX IF NOT EXISTS media_lead_tenant_status_idx
  ON public.media_lead (tenant_id, status);
CREATE INDEX IF NOT EXISTS media_lead_tenant_last_seen_idx
  ON public.media_lead (tenant_id, last_seen_at DESC);
CREATE INDEX IF NOT EXISTS media_lead_tenant_order_idx
  ON public.media_lead (tenant_id, converted_order_no)
  WHERE converted_order_no IS NOT NULL;

COMMENT ON COLUMN public.media_lead.retention_until IS
  'NULL unless MEDIA_LEAD_RETENTION_DAYS is configured (pending business decision; no default retention period is invented).';

-- ---------------------------------------------------------------------------
-- 13. media_lead_activity (append-only: SELECT, INSERT only)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.media_lead_activity (
  id            CHAR(26) PRIMARY KEY,
  lead_id       CHAR(26) NOT NULL REFERENCES public.media_lead(id),
  tenant_id     CHAR(26) NOT NULL REFERENCES public.tenant(id),
  merchant_id   CHAR(26) NOT NULL,
  activity_type TEXT NOT NULL CHECK (activity_type IN ('NOTE','STATUS_CHANGE','ASSIGNMENT','CONTACT','CONVERSION')),
  note          TEXT,
  actor_id      TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS media_lead_activity_tenant_lead_idx
  ON public.media_lead_activity (tenant_id, lead_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- 14. media_attribution_touch (append-only: SELECT, INSERT only)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.media_attribution_touch (
  id                 CHAR(26) PRIMARY KEY,
  tenant_id          CHAR(26) NOT NULL REFERENCES public.tenant(id),
  merchant_id        CHAR(26) NOT NULL,
  visitor_ref        TEXT NOT NULL CHECK (length(visitor_ref) BETWEEN 1 AND 80),
  touch_type         TEXT NOT NULL CHECK (touch_type IN ('CLICK','VISIT')),
  channel_account_id CHAR(26),
  asset_id           CHAR(26),
  campaign_id        CHAR(26),
  tracking_link_id   CHAR(26),
  traffic_event_id   CHAR(26),
  occurred_at        TIMESTAMPTZ NOT NULL,
  is_first_touch     BOOLEAN NOT NULL DEFAULT false,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS media_attribution_touch_tenant_visitor_idx
  ON public.media_attribution_touch (tenant_id, visitor_ref, occurred_at);
-- At most one first-touch marker per (tenant, visitor).
CREATE UNIQUE INDEX IF NOT EXISTS media_attribution_touch_first_uq
  ON public.media_attribution_touch (tenant_id, visitor_ref)
  WHERE is_first_touch;

-- ---------------------------------------------------------------------------
-- 15. media_order_attribution
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.media_order_attribution (
  id                       CHAR(26) PRIMARY KEY,
  tenant_id                CHAR(26) NOT NULL REFERENCES public.tenant(id),
  merchant_id              CHAR(26) NOT NULL,
  order_no                 TEXT NOT NULL,
  order_id                 CHAR(26),
  model                    TEXT NOT NULL CHECK (model IN ('FIRST_TOUCH','LAST_TOUCH','LINEAR')),
  attributed_revenue_minor BIGINT NOT NULL CHECK (attributed_revenue_minor >= 0),
  currency                 CHAR(3) NOT NULL DEFAULT 'CNY' CHECK (currency ~ '^[A-Z]{3}$'),
  touch_ids                TEXT[] NOT NULL DEFAULT '{}',
  computed_at              TIMESTAMPTZ NOT NULL,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT media_order_attribution_tenant_order_model_uq UNIQUE (tenant_id, order_no, model)
);
CREATE INDEX IF NOT EXISTS media_order_attribution_tenant_model_computed_idx
  ON public.media_order_attribution (tenant_id, model, computed_at DESC);

COMMENT ON TABLE public.media_order_attribution IS
  'Attribution results per order/model. order_no is the authoritative customer_order business key (no FK); attributed_revenue_minor is copied from customer_order.amount_minor. Media never writes to order/payment tables.';

-- ---------------------------------------------------------------------------
-- 16. RLS (ENABLE + FORCE) and grants for the 14 tenant-owned tables.
--     Policy name convention: <table>_tenant_platform_isolation
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  t TEXT;
  tenant_tables TEXT[] := ARRAY[
    'media_channel_account',
    'media_asset',
    'media_asset_version',
    'media_campaign',
    'media_tracking_link',
    'media_distribution',
    'media_distribution_attempt',
    'media_traffic_event',
    'media_analytics_daily',
    'media_growth_insight',
    'media_lead',
    'media_lead_activity',
    'media_attribution_touch',
    'media_order_attribution'
  ];
BEGIN
  FOREACH t IN ARRAY tenant_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_tenant_platform_isolation', t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I USING (
         (tenant_id = public.gcos_tenant_id())
         OR (current_setting(''app.platform_ops_scope'', true) = ''1''
             AND NULLIF(current_setting(''app.platform_actor_id'', true), '''') IS NOT NULL)
       ) WITH CHECK (
         (tenant_id = public.gcos_tenant_id())
         OR (current_setting(''app.platform_ops_scope'', true) = ''1''
             AND NULLIF(current_setting(''app.platform_actor_id'', true), '''') IS NOT NULL)
       )',
      t || '_tenant_platform_isolation', t
    );
  END LOOP;
END
$$;

-- Least privilege grants — NO DELETE / TRUNCATE anywhere.
REVOKE ALL ON TABLE
  public.media_channel_account,
  public.media_asset,
  public.media_asset_version,
  public.media_campaign,
  public.media_tracking_link,
  public.media_distribution,
  public.media_distribution_attempt,
  public.media_traffic_event,
  public.media_analytics_daily,
  public.media_growth_insight,
  public.media_lead,
  public.media_lead_activity,
  public.media_attribution_touch,
  public.media_order_attribution
FROM PUBLIC;

-- Mutable tables: SELECT, INSERT, UPDATE.
GRANT SELECT, INSERT, UPDATE ON TABLE
  public.media_channel_account,
  public.media_asset,
  public.media_asset_version,
  public.media_campaign,
  public.media_tracking_link,
  public.media_distribution,
  public.media_distribution_attempt,
  public.media_analytics_daily,
  public.media_growth_insight,
  public.media_lead,
  public.media_order_attribution
TO gcos_app;

-- Append-only fact tables: SELECT, INSERT only.
GRANT SELECT, INSERT ON TABLE
  public.media_traffic_event,
  public.media_lead_activity,
  public.media_attribution_touch
TO gcos_app;

-- Defensive: make sure gcos_app never holds DELETE/TRUNCATE from an earlier grant.
REVOKE DELETE, TRUNCATE ON TABLE
  public.media_channel_account,
  public.media_asset,
  public.media_asset_version,
  public.media_campaign,
  public.media_tracking_link,
  public.media_distribution,
  public.media_distribution_attempt,
  public.media_analytics_daily,
  public.media_growth_insight,
  public.media_lead,
  public.media_order_attribution,
  public.media_traffic_event,
  public.media_lead_activity,
  public.media_attribution_touch,
  public.media_channel_provider
FROM gcos_app;

COMMIT;
