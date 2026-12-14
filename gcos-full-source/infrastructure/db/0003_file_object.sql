-- GCOS MVP-02 batch 2 — private file object metadata (FILE-001).
-- Tenant-scoped metadata only; bytes live in a PRIVATE MinIO bucket, never in
-- Next.js public/. The object_key is server-generated and random. Clients never
-- supply an object key to authorize access (defense in depth via composite FK
-- from product and RLS on this table).
--
-- Invariants:
--   * gcos_app has NO BYPASSRLS (verified in 0001); RLS ENABLE + FORCE here.
--   * tenant_id is bound via SET LOCAL app.tenant_id from the server session.
--   * status: pending -> available only after server head-object confirmation.
--   * amount/size use BIGINT integers; no IEEE-754 money math.

CREATE TABLE IF NOT EXISTS file_object (
  id             CHAR(26)     PRIMARY KEY,
  tenant_id      CHAR(26)     NOT NULL REFERENCES tenant(id),
  owner_user_id  CHAR(26)     NOT NULL,
  object_key     TEXT         NOT NULL UNIQUE,
  purpose        TEXT         NOT NULL
                 CHECK (purpose IN ('product_cover', 'digital_delivery')),
  filename       TEXT         NOT NULL,
  content_type   TEXT         NOT NULL,
  size_bytes     BIGINT       NOT NULL
                 CHECK (size_bytes > 0 AND size_bytes <= 52428800),
  sha256         CHAR(64),
  status         TEXT         NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending', 'available', 'failed')),
  scan_status    TEXT         NOT NULL DEFAULT 'pending'
                 CHECK (scan_status IN ('pending', 'clean', 'skipped')),
  created_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
  CONSTRAINT file_object_id_tenant_uq UNIQUE (id, tenant_id)
);

ALTER TABLE file_object ENABLE ROW LEVEL SECURITY;
ALTER TABLE file_object FORCE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'file_object' AND policyname = 'file_object_isolation') THEN
    CREATE POLICY file_object_isolation ON file_object
      USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::character(26))
      WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::character(26));
  END IF;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON file_object TO gcos_app;
