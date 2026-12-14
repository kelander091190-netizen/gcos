#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Generate the authoritative successor Migration Ledger control SQL.

Read-only with respect to all existing files except the explicit successor
output path. It validates the 0001-0022 audit registry against current disk
SHA-256 values and recomputes DOWN step_order as the exact reverse of UP.
"""

from __future__ import annotations

import csv
import hashlib
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parent
ROOT = SCRIPTS.parent
AUDIT_CSV = ROOT / (
    "docs/recovery/post-zip-history/"
    "GCOS_MIGRATION_LEDGER_ROUNDTRIP_INDEPENDENT_AUDIT_001/"
    "REGISTRATION_COMPLETENESS_0001_0022_FINAL.csv"
)
OUT = ROOT / "infrastructure/db/postgres_migration_ledger_control_v2.sql"


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


with AUDIT_CSV.open("r", encoding="utf-8", newline="") as f:
    source_rows = list(csv.DictReader(f))

if len(source_rows) != 48:
    raise SystemExit(f"REGISTRY_ROW_COUNT_INVALID: expected 48, got {len(source_rows)}")

up_steps: dict[str, int] = {}
for row in source_rows:
    if row["direction"] == "UP":
        up_steps[row["migration_id"]] = int(row["step_order"])

if len(up_steps) != 24:
    raise SystemExit(f"UP_MIGRATION_COUNT_INVALID: expected 24, got {len(up_steps)}")

rows: list[tuple[str, str, str, str, str, int]] = []
for row in source_rows:
    mid = row["migration_id"]
    direction = row["direction"]
    rel = row["file_rel"]
    digest = row["expected_sha256"]
    if direction == "UP":
        step = int(row["step_order"])
    elif direction == "DOWN":
        step = 25 - up_steps[mid]
    else:
        raise SystemExit(f"DIRECTION_INVALID: {direction}")

    if sha256(ROOT / rel) != digest:
        raise SystemExit(f"FILE_SHA_MISMATCH: {rel}")
    rows.append((f"{mid}:{direction}", mid, direction, rel, digest, step))

keys = [r[0] for r in rows]
if len(set(keys)) != 48:
    raise SystemExit("DUPLICATE_MIGRATION_KEY")
if len(set((r[1], r[2]) for r in rows)) != 48:
    raise SystemExit("DUPLICATE_MIGRATION_ID_DIRECTION")
for direction in ("UP", "DOWN"):
    steps = [r[5] for r in rows if r[2] == direction]
    if len(set(steps)) != 24 or sorted(steps) != list(range(1, 25)):
        raise SystemExit(f"STEP_ORDER_INVALID: {direction}")

up_order = [r[1] for r in sorted((r for r in rows if r[2] == "UP"), key=lambda r: r[5])]
down_order = [r[1] for r in sorted((r for r in rows if r[2] == "DOWN"), key=lambda r: r[5])]
if down_order != list(reversed(up_order)):
    raise SystemExit("DOWN_NOT_EXACT_REVERSE_OF_UP")

values = sorted(rows, key=lambda r: (0 if r[2] == "UP" else 1, r[5]))
values_sql = "\n".join(
    "        ('{}', '{}', '{}', '{}', '{}', {}),".format(*r)
    if i < len(values) - 1
    else "        ('{}', '{}', '{}', '{}', '{}', {})".format(*r)
    for i, r in enumerate(values)
)

HEADER = """-- GCOS PostgreSQL Migration Ledger Control — SUCCESSOR V2
--
-- FILE CREATION ONLY. NOT EXECUTED. NO DATABASE CONNECTION.
-- AUTHORITATIVE CONTROL SOURCE UNDER DR-MLR-ROUNDTRIP-001 OPTION B.
--
-- The legacy file infrastructure/db/postgres_migration_ledger_control.sql is
-- preserved as HISTORICAL — NOT AUTHORITATIVE. Its SHA-256 and evidence remain
-- unchanged. Do not use legacy gcos_migration_* (non-v2) functions for any new
-- registration, execution, state transition or recovery action.
--
-- Critical rules:
--   1. Current state identity is migration_id; history identity is
--      (migration_id, direction, generation).
--   2. step_order is direction-local execution rank; lower runs first.
--      UP is 1..24; DOWN is 1..24 and is the exact reverse of UP.
--   3. Legal transitions: NONE -> UP, UP -> DOWN, DOWN -> UP.
--      Same-direction replay is refused.
--   4. Any UNKNOWN attempt blocks every new attempt globally.
--   5. attempt_finish accepts only ATTEMPTING. UNKNOWN can be finalized only
--      through attempt_resolve with evidence and evidence SHA-256.
--   6. All functions are INVOKER; PUBLIC EXECUTE is revoked.
--   7. Legacy APPLIED rows are never silently rewritten. Explicit import is
--      available through gcos_migration_import_legacy_applied_v2().

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Single authoritative registry for 0001-0022.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.gcos_migration_registry_v2 (
  migration_key   TEXT        PRIMARY KEY,
  migration_id    TEXT        NOT NULL,
  direction       TEXT        NOT NULL CHECK (direction IN ('UP','DOWN')),
  file_rel        TEXT        NOT NULL,
  expected_sha256 CHAR(64)    NOT NULL CHECK (expected_sha256 ~ '^[0-9a-f]{64}$'),
  step_order      INTEGER     NOT NULL CHECK (step_order > 0),
  enabled         BOOLEAN     NOT NULL DEFAULT TRUE,
  CHECK (migration_key = migration_id || ':' || direction),
  UNIQUE (direction, step_order)
);

-- ---------------------------------------------------------------------------
-- 2. Current direction state. One current row per migration_id.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.gcos_migration_current_v2 (
  migration_id  TEXT        PRIMARY KEY,
  direction     TEXT        NOT NULL CHECK (direction IN ('UP','DOWN')),
  generation    INTEGER     NOT NULL CHECK (generation > 0),
  file_rel      TEXT        NOT NULL,
  file_sha256   CHAR(64)    NOT NULL CHECK (file_sha256 ~ '^[0-9a-f]{64}$'),
  applied_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  evidence_ref  TEXT,
  recorded_by   TEXT        NOT NULL DEFAULT session_user
);

-- ---------------------------------------------------------------------------
-- 3. Immutable history. Every successful direction transition gets a row.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.gcos_migration_applied_v2 (
  migration_id       TEXT        NOT NULL,
  direction          TEXT        NOT NULL CHECK (direction IN ('UP','DOWN')),
  generation         INTEGER     NOT NULL CHECK (generation > 0),
  file_rel           TEXT        NOT NULL,
  file_sha256        CHAR(64)    NOT NULL CHECK (file_sha256 ~ '^[0-9a-f]{64}$'),
  applied_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  transaction_result TEXT        NOT NULL DEFAULT 'COMMITTED'
                                 CHECK (transaction_result = 'COMMITTED'),
  recorded_by        TEXT        NOT NULL DEFAULT session_user,
  evidence_ref       TEXT,
  PRIMARY KEY (migration_id, direction, generation),
  UNIQUE (migration_id, generation)
);

-- ---------------------------------------------------------------------------
-- 4. Attempt audit. Generation binds an attempt to one lifecycle step.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.gcos_migration_attempt_v2 (
  attempt_id              BIGSERIAL   PRIMARY KEY,
  migration_id            TEXT        NOT NULL,
  direction               TEXT        NOT NULL CHECK (direction IN ('UP','DOWN')),
  generation              INTEGER     NOT NULL CHECK (generation > 0),
  file_sha256             CHAR(64)    NOT NULL CHECK (file_sha256 ~ '^[0-9a-f]{64}$'),
  attempt_status          TEXT        NOT NULL DEFAULT 'ATTEMPTING'
                                      CHECK (attempt_status IN
                                        ('ATTEMPTING','SUCCEEDED','FAILED','UNKNOWN')),
  transaction_result      TEXT        NOT NULL DEFAULT 'UNKNOWN'
                                      CHECK (transaction_result IN
                                        ('UNKNOWN','COMMITTED','ROLLED_BACK')),
  started_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at             TIMESTAMPTZ,
  sqlstate                TEXT,
  error_message           TEXT,
  evidence_ref            TEXT,
  operator                TEXT        NOT NULL DEFAULT session_user,
  resolved_by             TEXT,
  resolved_at             TIMESTAMPTZ,
  resolution_evidence_ref TEXT,
  evidence_sha256         CHAR(64),
  CONSTRAINT gcos_migration_attempt_v2_evidence_sha_chk
    CHECK (evidence_sha256 IS NULL OR evidence_sha256 ~ '^[0-9a-f]{64}$')
);

CREATE INDEX IF NOT EXISTS gcos_migration_attempt_v2_lookup_idx
  ON public.gcos_migration_attempt_v2 (migration_id, direction, generation, attempt_id DESC);

-- ---------------------------------------------------------------------------
-- 5. Helpers. INVOKER rights only.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_migration_assert_no_unknown_attempt_v2()
RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $fn$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.gcos_migration_attempt_v2
     WHERE attempt_status = 'UNKNOWN'
  ) THEN
    RAISE EXCEPTION 'MIGRATION_UNKNOWN_GLOBAL_BLOCK: unresolved UNKNOWN attempt blocks all migrations'
      USING ERRCODE = '55000';
  END IF;
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_migration_assert_no_unknown_attempt_v2() FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.gcos_migration_validate_registry_v2(
  p_migration_id TEXT,
  p_direction    TEXT,
  p_file_sha256  TEXT
) RETURNS TEXT
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $fn$
DECLARE
  v_expected_sha CHAR(64);
  v_file_rel     TEXT;
BEGIN
  IF p_file_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'MIGRATION_SHA_INVALID: %/% supplied SHA-256 is not lowercase hex(64)',
      p_migration_id, p_direction USING ERRCODE = '55000';
  END IF;

  SELECT r.expected_sha256, r.file_rel
    INTO v_expected_sha, v_file_rel
    FROM public.gcos_migration_registry_v2 r
   WHERE r.migration_key = p_migration_id || ':' || p_direction
     AND r.enabled;

  IF v_expected_sha IS NULL THEN
    RAISE EXCEPTION 'MIGRATION_NOT_REGISTERED: %/% is not in successor registry',
      p_migration_id, p_direction USING ERRCODE = '55000';
  END IF;

  IF v_expected_sha <> p_file_sha256 THEN
    RAISE EXCEPTION 'MIGRATION_SHA_MISMATCH: %/% expected %, got %',
      p_migration_id, p_direction, v_expected_sha, p_file_sha256
      USING ERRCODE = '55000';
  END IF;

  RETURN v_file_rel;
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_migration_validate_registry_v2(TEXT,TEXT,TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.gcos_migration_target_generation_v2(
  p_migration_id TEXT
) RETURNS INTEGER
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $fn$
DECLARE
  v_generation INTEGER;
BEGIN
  SELECT c.generation + 1 INTO v_generation
    FROM public.gcos_migration_current_v2 c
   WHERE c.migration_id = p_migration_id;

  RETURN COALESCE(v_generation, 1);
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_migration_target_generation_v2(TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.gcos_migration_assert_allowed_v2(
  p_migration_id TEXT,
  p_direction    TEXT,
  p_generation   INTEGER,
  p_file_sha256  TEXT
) RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $fn$
DECLARE
  v_file_rel       TEXT;
  v_current        public.gcos_migration_current_v2%ROWTYPE;
  v_open_attempt   BIGINT;
BEGIN
  PERFORM public.gcos_migration_assert_no_unknown_attempt_v2();
  v_file_rel := public.gcos_migration_validate_registry_v2(
    p_migration_id, p_direction, p_file_sha256);

  SELECT * INTO v_current
    FROM public.gcos_migration_current_v2
   WHERE migration_id = p_migration_id;

  IF FOUND THEN
    IF v_current.direction = p_direction THEN
      RAISE EXCEPTION 'MIGRATION_SAME_DIRECTION_REPLAY: %/% generation % already current',
        p_migration_id, p_direction, v_current.generation USING ERRCODE = '55000';
    END IF;
    IF p_direction = 'DOWN' AND v_current.direction <> 'UP' THEN
      RAISE EXCEPTION 'MIGRATION_DOWN_PRECONDITION_FAILED: % current direction is %',
        p_migration_id, v_current.direction USING ERRCODE = '55000';
    END IF;
    IF v_current.generation >= p_generation THEN
      RAISE EXCEPTION 'MIGRATION_GENERATION_STALE: % target generation % is not newer than %',
        p_migration_id, p_generation, v_current.generation USING ERRCODE = '55000';
    END IF;
  ELSE
    IF p_direction = 'DOWN' THEN
      RAISE EXCEPTION 'MIGRATION_DOWN_PRECONDITION_FAILED: % has no UP current state',
        p_migration_id USING ERRCODE = '55000';
    END IF;
    IF p_generation <> 1 THEN
      RAISE EXCEPTION 'MIGRATION_GENERATION_INVALID: % first generation must be 1',
        p_migration_id USING ERRCODE = '55000';
    END IF;
  END IF;

  IF p_migration_id = '0009_platform_owner_lifecycle' AND p_direction = 'UP'
     AND EXISTS (
       SELECT 1 FROM public.gcos_migration_current_v2
        WHERE migration_id = '0010_platform_owner_audit_identity'
          AND direction = 'UP'
     ) THEN
    RAISE EXCEPTION 'MIGRATION_REPLAY_FORBIDDEN_AFTER_0010: 0009 cannot be replayed after 0010'
      USING ERRCODE = '55000';
  END IF;

  IF p_migration_id = '0010_platform_owner_audit_identity' AND p_direction = 'UP'
     AND NOT EXISTS (
       SELECT 1 FROM public.gcos_migration_current_v2
        WHERE migration_id = '0009_platform_owner_lifecycle'
          AND direction = 'UP'
     ) THEN
    RAISE EXCEPTION 'MIGRATION_PRECONDITION_FAILED: 0010 requires 0009 UP current state'
      USING ERRCODE = '55000';
  END IF;

  SELECT a.attempt_id INTO v_open_attempt
    FROM public.gcos_migration_attempt_v2 a
   WHERE a.migration_id = p_migration_id
     AND a.direction = p_direction
     AND a.generation = p_generation
     AND a.file_sha256 = p_file_sha256
     AND a.attempt_status = 'ATTEMPTING'
   ORDER BY a.attempt_id DESC
   LIMIT 1;

  IF v_open_attempt IS NULL THEN
    RAISE EXCEPTION 'MIGRATION_ATTEMPT_NOT_REGISTERED: %/% generation % has no open attempt',
      p_migration_id, p_direction, p_generation USING ERRCODE = '55000';
  END IF;
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_migration_assert_allowed_v2(TEXT,TEXT,INTEGER,TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.gcos_migration_attempt_begin_v2(
  p_migration_id TEXT,
  p_direction    TEXT,
  p_file_sha256  TEXT,
  p_evidence_ref TEXT DEFAULT NULL
) RETURNS BIGINT
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $fn$
DECLARE
  v_generation INTEGER;
  v_attempt_id BIGINT;
BEGIN
  PERFORM public.gcos_migration_assert_no_unknown_attempt_v2();
  PERFORM public.gcos_migration_validate_registry_v2(
    p_migration_id, p_direction, p_file_sha256);
  v_generation := public.gcos_migration_target_generation_v2(p_migration_id);

  IF EXISTS (
    SELECT 1 FROM public.gcos_migration_current_v2
     WHERE migration_id = p_migration_id AND direction = p_direction
  ) THEN
    RAISE EXCEPTION 'MIGRATION_SAME_DIRECTION_REPLAY: %/% already current',
      p_migration_id, p_direction USING ERRCODE = '55000';
  END IF;

  IF p_direction = 'DOWN' AND NOT EXISTS (
    SELECT 1 FROM public.gcos_migration_current_v2
     WHERE migration_id = p_migration_id AND direction = 'UP'
  ) THEN
    RAISE EXCEPTION 'MIGRATION_DOWN_PRECONDITION_FAILED: % has no UP current state',
      p_migration_id USING ERRCODE = '55000';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.gcos_migration_attempt_v2
     WHERE migration_id = p_migration_id
       AND direction = p_direction
       AND generation = v_generation
       AND attempt_status = 'ATTEMPTING'
  ) THEN
    RAISE EXCEPTION 'MIGRATION_ATTEMPT_ALREADY_OPEN: %/% generation % already open',
      p_migration_id, p_direction, v_generation USING ERRCODE = '55000';
  END IF;

  INSERT INTO public.gcos_migration_attempt_v2
    (migration_id, direction, generation, file_sha256, attempt_status,
     transaction_result, evidence_ref, operator)
  VALUES
    (p_migration_id, p_direction, v_generation, p_file_sha256, 'ATTEMPTING',
     'UNKNOWN', p_evidence_ref, session_user)
  RETURNING attempt_id INTO v_attempt_id;

  RETURN v_attempt_id;
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_migration_attempt_begin_v2(TEXT,TEXT,TEXT,TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.gcos_migration_assert_attempt_allowed_v2(
  p_attempt_id   BIGINT,
  p_file_sha256  TEXT
) RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $fn$
DECLARE
  v_attempt public.gcos_migration_attempt_v2%ROWTYPE;
BEGIN
  SELECT * INTO v_attempt
    FROM public.gcos_migration_attempt_v2
   WHERE attempt_id = p_attempt_id
     AND attempt_status = 'ATTEMPTING'
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MIGRATION_ATTEMPT_NOT_OPEN: attempt % is absent or not ATTEMPTING',
      p_attempt_id USING ERRCODE = '55000';
  END IF;

  IF v_attempt.file_sha256 <> p_file_sha256 THEN
    RAISE EXCEPTION 'MIGRATION_ATTEMPT_SHA_MISMATCH: attempt % SHA differs from supplied SHA',
      p_attempt_id USING ERRCODE = '55000';
  END IF;

  PERFORM public.gcos_migration_assert_allowed_v2(
    v_attempt.migration_id, v_attempt.direction, v_attempt.generation, p_file_sha256);
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_migration_assert_attempt_allowed_v2(BIGINT,TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.gcos_migration_mark_applied_v2(
  p_attempt_id   BIGINT,
  p_file_sha256  TEXT,
  p_evidence_ref TEXT DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $fn$
DECLARE
  v_attempt public.gcos_migration_attempt_v2%ROWTYPE;
  v_file_rel TEXT;
BEGIN
  SELECT * INTO v_attempt
    FROM public.gcos_migration_attempt_v2
   WHERE attempt_id = p_attempt_id
     AND attempt_status = 'ATTEMPTING'
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MIGRATION_ATTEMPT_NOT_OPEN: attempt % is absent or not ATTEMPTING',
      p_attempt_id USING ERRCODE = '55000';
  END IF;

  PERFORM public.gcos_migration_assert_allowed_v2(
    v_attempt.migration_id, v_attempt.direction, v_attempt.generation, p_file_sha256);

  SELECT r.file_rel INTO v_file_rel
    FROM public.gcos_migration_registry_v2 r
   WHERE r.migration_key = v_attempt.migration_id || ':' || v_attempt.direction;

  INSERT INTO public.gcos_migration_applied_v2
    (migration_id, direction, generation, file_rel, file_sha256,
     applied_at, transaction_result, recorded_by, evidence_ref)
  VALUES
    (v_attempt.migration_id, v_attempt.direction, v_attempt.generation,
     v_file_rel, p_file_sha256, now(), 'COMMITTED', session_user,
     COALESCE(p_evidence_ref, v_attempt.evidence_ref));

  INSERT INTO public.gcos_migration_current_v2
    (migration_id, direction, generation, file_rel, file_sha256,
     applied_at, evidence_ref, recorded_by)
  VALUES
    (v_attempt.migration_id, v_attempt.direction, v_attempt.generation,
     v_file_rel, p_file_sha256, now(),
     COALESCE(p_evidence_ref, v_attempt.evidence_ref), session_user)
  ON CONFLICT (migration_id) DO UPDATE
     SET direction = EXCLUDED.direction,
         generation = EXCLUDED.generation,
         file_rel = EXCLUDED.file_rel,
         file_sha256 = EXCLUDED.file_sha256,
         applied_at = EXCLUDED.applied_at,
         evidence_ref = EXCLUDED.evidence_ref,
         recorded_by = EXCLUDED.recorded_by;
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_migration_mark_applied_v2(BIGINT,TEXT,TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.gcos_migration_attempt_finish_v2(
  p_attempt_id    BIGINT,
  p_outcome       TEXT,
  p_sqlstate      TEXT DEFAULT NULL,
  p_error_message TEXT DEFAULT NULL,
  p_evidence_ref  TEXT DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $fn$
DECLARE
  v_attempt        public.gcos_migration_attempt_v2%ROWTYPE;
  v_new_status     TEXT;
  v_new_txn_result TEXT;
BEGIN
  IF p_outcome NOT IN ('SUCCEEDED','FAILED','UNKNOWN') THEN
    RAISE EXCEPTION 'MIGRATION_OUTCOME_INVALID: outcome must be SUCCEEDED, FAILED or UNKNOWN'
      USING ERRCODE = '55000';
  END IF;

  SELECT * INTO v_attempt
    FROM public.gcos_migration_attempt_v2
   WHERE attempt_id = p_attempt_id
     AND attempt_status = 'ATTEMPTING'
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MIGRATION_ATTEMPT_NOT_OPEN: attempt % is absent or not ATTEMPTING',
      p_attempt_id USING ERRCODE = '55000';
  END IF;

  IF p_outcome = 'SUCCEEDED' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.gcos_migration_applied_v2 a
       WHERE a.migration_id = v_attempt.migration_id
         AND a.direction = v_attempt.direction
         AND a.generation = v_attempt.generation
         AND a.file_sha256 = v_attempt.file_sha256
    ) THEN
      RAISE EXCEPTION 'MIGRATION_OUTCOME_INCONSISTENT: attempt % reports success but no APPLIED row exists',
        p_attempt_id USING ERRCODE = '55000';
    END IF;
    v_new_status := 'SUCCEEDED';
    v_new_txn_result := 'COMMITTED';
  ELSIF p_outcome = 'FAILED' THEN
    IF EXISTS (
      SELECT 1 FROM public.gcos_migration_applied_v2 a
       WHERE a.migration_id = v_attempt.migration_id
         AND a.direction = v_attempt.direction
         AND a.generation = v_attempt.generation
         AND a.file_sha256 = v_attempt.file_sha256
    ) THEN
      RAISE EXCEPTION 'MIGRATION_OUTCOME_INCONSISTENT: attempt % reports failure but an APPLIED row exists',
        p_attempt_id USING ERRCODE = '55000';
    END IF;
    v_new_status := 'FAILED';
    v_new_txn_result := 'ROLLED_BACK';
  ELSE
    v_new_status := 'UNKNOWN';
    v_new_txn_result := 'UNKNOWN';
  END IF;

  UPDATE public.gcos_migration_attempt_v2 a
     SET attempt_status = v_new_status,
         transaction_result = v_new_txn_result,
         finished_at = CASE WHEN p_outcome = 'UNKNOWN' THEN NULL ELSE now() END,
         sqlstate = p_sqlstate,
         error_message = p_error_message,
         evidence_ref = COALESCE(p_evidence_ref, a.evidence_ref)
   WHERE a.attempt_id = p_attempt_id;
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_migration_attempt_finish_v2(BIGINT,TEXT,TEXT,TEXT,TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.gcos_migration_attempt_resolve_v2(
  p_attempt_id          BIGINT,
  p_resolved_status     TEXT,
  p_resolution_evidence TEXT,
  p_evidence_sha256     CHAR(64)
) RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $fn$
DECLARE
  v_attempt        public.gcos_migration_attempt_v2%ROWTYPE;
  v_new_txn_result TEXT;
BEGIN
  IF p_resolved_status NOT IN ('SUCCEEDED','FAILED') THEN
    RAISE EXCEPTION 'MIGRATION_RESOLUTION_INVALID: resolved status must be SUCCEEDED or FAILED'
      USING ERRCODE = '55000';
  END IF;

  IF p_resolution_evidence IS NULL OR length(btrim(p_resolution_evidence)) < 8 THEN
    RAISE EXCEPTION 'MIGRATION_RESOLUTION_EVIDENCE_REQUIRED: verifiable evidence reference is mandatory'
      USING ERRCODE = '55000';
  END IF;

  IF p_evidence_sha256 IS NULL OR p_evidence_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'MIGRATION_RESOLUTION_EVIDENCE_SHA_INVALID: evidence SHA-256 must be lowercase hex(64)'
      USING ERRCODE = '55000';
  END IF;

  SELECT * INTO v_attempt
    FROM public.gcos_migration_attempt_v2
   WHERE attempt_id = p_attempt_id
     AND attempt_status = 'UNKNOWN'
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MIGRATION_ATTEMPT_NOT_UNKNOWN: attempt % is absent or not UNKNOWN',
      p_attempt_id USING ERRCODE = '55000';
  END IF;

  IF p_resolved_status = 'SUCCEEDED' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.gcos_migration_applied_v2 a
       WHERE a.migration_id = v_attempt.migration_id
         AND a.direction = v_attempt.direction
         AND a.generation = v_attempt.generation
         AND a.file_sha256 = v_attempt.file_sha256
    ) THEN
      RAISE EXCEPTION 'MIGRATION_RESOLUTION_INCONSISTENT: no APPLIED row supports SUCCEEDED resolution'
        USING ERRCODE = '55000';
    END IF;
    v_new_txn_result := 'COMMITTED';
  ELSE
    IF EXISTS (
      SELECT 1 FROM public.gcos_migration_applied_v2 a
       WHERE a.migration_id = v_attempt.migration_id
         AND a.direction = v_attempt.direction
         AND a.generation = v_attempt.generation
         AND a.file_sha256 = v_attempt.file_sha256
    ) THEN
      RAISE EXCEPTION 'MIGRATION_RESOLUTION_INCONSISTENT: APPLIED row exists; cannot resolve as FAILED'
        USING ERRCODE = '55000';
    END IF;
    v_new_txn_result := 'ROLLED_BACK';
  END IF;

  UPDATE public.gcos_migration_attempt_v2 a
     SET attempt_status = p_resolved_status,
         transaction_result = v_new_txn_result,
         finished_at = now(),
         resolved_by = session_user,
         resolved_at = now(),
         resolution_evidence_ref = p_resolution_evidence,
         evidence_sha256 = p_evidence_sha256
   WHERE a.attempt_id = p_attempt_id;
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_migration_attempt_resolve_v2(BIGINT,TEXT,TEXT,CHAR) FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- 6. Explicit legacy import. Never called automatically; never rewrites old rows.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_migration_import_legacy_applied_v2(
  p_evidence_ref TEXT
) RETURNS INTEGER
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $fn$
DECLARE
  r           RECORD;
  v_count     INTEGER := 0;
  v_file_rel  TEXT;
BEGIN
  IF p_evidence_ref IS NULL OR length(btrim(p_evidence_ref)) < 8 THEN
    RAISE EXCEPTION 'MIGRATION_LEGACY_IMPORT_EVIDENCE_REQUIRED'
      USING ERRCODE = '55000';
  END IF;

  IF to_regclass('public.gcos_migration_applied') IS NULL THEN
    RETURN 0;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.gcos_migration_applied WHERE direction <> 'UP'
  ) THEN
    RAISE EXCEPTION 'MIGRATION_LEGACY_DOWN_STATE_UNEXPECTED: manual recovery required'
      USING ERRCODE = '55000';
  END IF;

  FOR r IN
    SELECT a.migration_id, a.file_sha256, a.file_rel
      FROM public.gcos_migration_applied a
     ORDER BY a.migration_id
  LOOP
    SELECT s.file_rel INTO v_file_rel
      FROM public.gcos_migration_registry_v2 s
     WHERE s.migration_key = r.migration_id || ':UP';

    IF v_file_rel IS NULL THEN
      RAISE EXCEPTION 'MIGRATION_LEGACY_NOT_REGISTERED: %', r.migration_id
        USING ERRCODE = '55000';
    END IF;

    IF r.file_sha256 <> (
      SELECT s.expected_sha256 FROM public.gcos_migration_registry_v2 s
       WHERE s.migration_key = r.migration_id || ':UP'
    ) THEN
      RAISE EXCEPTION 'MIGRATION_LEGACY_SHA_CONFLICT: %', r.migration_id
        USING ERRCODE = '55000';
    END IF;

    INSERT INTO public.gcos_migration_applied_v2
      (migration_id, direction, generation, file_rel, file_sha256,
       applied_at, transaction_result, recorded_by, evidence_ref)
    VALUES
      (r.migration_id, 'UP', 1, v_file_rel, r.file_sha256, now(),
       'COMMITTED', session_user, p_evidence_ref)
    ON CONFLICT (migration_id, direction, generation) DO NOTHING;

    INSERT INTO public.gcos_migration_current_v2
      (migration_id, direction, generation, file_rel, file_sha256,
       applied_at, evidence_ref, recorded_by)
    VALUES
      (r.migration_id, 'UP', 1, v_file_rel, r.file_sha256, now(),
       p_evidence_ref, session_user)
    ON CONFLICT (migration_id) DO NOTHING;

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_migration_import_legacy_applied_v2(TEXT) FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- 7. Single authoritative registry seed: 0001-0022, 48 rows.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_migration_registry_seed_v2() RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $seed$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT *
      FROM (VALUES
VALUES_PLACEHOLDER
      ) AS v(migration_key, migration_id, direction, file_rel, expected_sha256, step_order)
  LOOP
    IF EXISTS (
      SELECT 1 FROM public.gcos_migration_registry_v2 s
       WHERE s.migration_key = r.migration_key
         AND (s.expected_sha256 <> r.expected_sha256
              OR s.file_rel <> r.file_rel
              OR s.step_order <> r.step_order)
    ) THEN
      RAISE EXCEPTION 'MIGRATION_REGISTRY_V2_CONFLICT: % differs from authoritative seed',
        r.migration_key USING ERRCODE = '55000';
    END IF;

    INSERT INTO public.gcos_migration_registry_v2
      (migration_key, migration_id, direction, file_rel, expected_sha256, step_order, enabled)
    VALUES
      (r.migration_key, r.migration_id, r.direction, r.file_rel,
       r.expected_sha256, r.step_order, TRUE)
    ON CONFLICT (migration_key) DO NOTHING;
  END LOOP;
END
$seed$;

REVOKE ALL ON FUNCTION public.gcos_migration_registry_seed_v2() FROM PUBLIC;

SELECT public.gcos_migration_registry_seed_v2();

COMMIT;
"""

sql = HEADER.replace("VALUES_PLACEHOLDER", values_sql)
OUT.write_text(sql, encoding="utf-8")
print(f"OUTPUT={OUT}")
print(f"ROWS={len(rows)} UP={len(up_order)} DOWN={len(down_order)}")
print("DOWN_ORDER=" + ",".join(down_order))
