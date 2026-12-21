-- Down migration: restore the pre-R1.3.3.6 0075 verifier body verbatim.
-- WARNING: this restores the XOR-accumulator defect; never use on a tenant-
-- facing database. Exists only for migration-chain symmetry.

BEGIN;

CREATE OR REPLACE FUNCTION public.gcos_tenant_assert_valid(
  p_assertion TEXT,
  p_tenant_id CHAR(26),
  p_user_id   TEXT DEFAULT NULL
) RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
DECLARE
  v_dot       INTEGER;
  v_payload   TEXT;
  v_sig       TEXT;
  v_expected  TEXT;
  v_parts     TEXT[];
  v_version   TEXT;
  v_tenant    TEXT;
  v_user      TEXT;
  v_expiry    TEXT;
  v_nonce     TEXT;
  v_secret    BYTEA;
  v_diff      INTEGER := 0;
  v_i         INTEGER;
  v_len_a     INTEGER;
  v_len_b     INTEGER;
BEGIN
  IF p_assertion IS NULL OR length(p_assertion) < 40 OR length(p_assertion) > 4096 THEN
    RETURN false;
  END IF;
  v_dot := strpos(p_assertion, '.');
  IF v_dot < 10 OR v_dot >= length(p_assertion) THEN
    RETURN false;
  END IF;
  v_payload := substr(p_assertion, 1, v_dot - 1);
  v_sig     := substr(p_assertion, v_dot + 1);

  v_parts := string_to_array(v_payload, '|');
  IF array_length(v_parts, 1) IS DISTINCT FROM 5 THEN
    RETURN false;
  END IF;
  v_version := v_parts[1];
  v_tenant  := v_parts[2];
  v_user    := v_parts[3];
  v_expiry  := v_parts[4];
  v_nonce   := v_parts[5];

  IF v_version <> 'v1' THEN
    RETURN false;
  END IF;
  IF v_tenant IS NULL OR v_tenant !~* '^[0-9A-HJKMNP-TV-Z]{26}$' THEN
    RETURN false;
  END IF;
  IF v_tenant IS DISTINCT FROM p_tenant_id::text THEN
    RETURN false;
  END IF;
  IF p_user_id IS NOT NULL AND p_user_id <> '' AND v_user IS DISTINCT FROM p_user_id THEN
    RETURN false;
  END IF;
  IF v_user <> '' AND v_user !~* '^[0-9A-HJKMNP-TV-Z]{26}$' THEN
    RETURN false;
  END IF;
  IF v_expiry IS NULL OR v_expiry !~ '^[0-9]{13}$' THEN
    RETURN false;
  END IF;
  IF v_nonce IS NULL OR length(v_nonce) < 8 THEN
    RETURN false;
  END IF;
  IF v_expiry::BIGINT <= (extract(epoch FROM now())::BIGINT * 1000) THEN
    RETURN false;
  END IF;

  SELECT s.secret INTO v_secret FROM public.gcos_tenant_assert_secret s WHERE s.singleton;
  IF v_secret IS NULL OR octet_length(v_secret) <> 32 THEN
    RETURN false;
  END IF;

  v_expected := encode(hmac(v_payload::bytea, v_secret, 'sha256'), 'hex');
  v_len_a := length(v_expected);
  v_len_b := length(v_sig);
  v_diff := v_len_a # v_len_b;
  FOR v_i IN 1..greatest(v_len_a, v_len_b) LOOP
    v_diff := v_diff # (ascii(substr(v_expected, v_i, 1)) # ascii(substr(v_sig, v_i, 1)));
  END LOOP;
  IF v_diff <> 0 THEN
    RETURN false;
  END IF;

  RETURN true;
END
$fn$;

ALTER FUNCTION public.gcos_tenant_assert_valid(TEXT, CHAR(26), TEXT)
  OWNER TO gcos_tenant_assert_owner;
REVOKE ALL ON FUNCTION public.gcos_tenant_assert_valid(TEXT, CHAR(26), TEXT)
  FROM PUBLIC, gcos_app, gcos_platform_app, gcos_test_app;
GRANT EXECUTE ON FUNCTION public.gcos_tenant_assert_valid(TEXT, CHAR(26), TEXT)
  TO gcos_tenant_assert_owner, gcos_quota_definer_owner;

COMMIT;
