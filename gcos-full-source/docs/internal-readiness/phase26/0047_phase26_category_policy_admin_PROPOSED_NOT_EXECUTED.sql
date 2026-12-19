-- PROPOSED ONLY — NOT EXECUTED IN PHASE26 (migration execution not authorized).
-- Idempotent default seed + audited platform writer for product_category_policy.
BEGIN;

INSERT INTO public.product_category_policy
  (category_code,status,policy_version,reason,updated_by,updated_at)
VALUES
  ('digital','allowed','P26-DEFAULT-1','Digital goods admission','00000000000000000000000000',now()),
  ('design_service','allowed','P26-DEFAULT-1','Digital service admission','00000000000000000000000000',now()),
  ('physical','review_required','P26-DEFAULT-1','Not admitted without review','00000000000000000000000000',now()),
  ('restricted','restricted','P26-DEFAULT-1','Existing listings only','00000000000000000000000000',now()),
  ('prohibited','prohibited','P26-DEFAULT-1','Never admitted','00000000000000000000000000',now())
ON CONFLICT (category_code) DO NOTHING;

CREATE OR REPLACE FUNCTION public.gcos_category_policy_set(
  p_code TEXT, p_status TEXT, p_policy_version TEXT, p_token_hash TEXT
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_actor UUID; v_role TEXT; v_old TEXT; v_audit_id TEXT;
BEGIN
  PERFORM public.gcos_platform_require(p_token_hash, 'platform:merchant:suspend');
  SELECT user_id INTO v_actor FROM public.gcos_platform_resolve_session(p_token_hash);
  SELECT role INTO v_role FROM public.platform_role WHERE user_id = v_actor AND revoked_at IS NULL;
  IF p_status NOT IN ('allowed','restricted','review_required','prohibited') THEN
    RAISE EXCEPTION 'CATEGORY_POLICY_STATUS_INVALID' USING ERRCODE='22023';
  END IF;
  SELECT status INTO v_old FROM public.product_category_policy WHERE category_code=p_code;
  IF NOT FOUND THEN RAISE EXCEPTION 'CATEGORY_POLICY_NOT_FOUND' USING ERRCODE='P0002'; END IF;
  UPDATE public.product_category_policy
     SET status=p_status, policy_version=p_policy_version, updated_by=v_actor::text, updated_at=now()
   WHERE category_code=p_code;
  v_audit_id := substr(md5(random()::text || clock_timestamp()::text),1,26);
  INSERT INTO public.platform_audit_log
    (id,actor_user_id,actor_role,action_type,target_type,target_id,reason,result,created_at)
  VALUES (v_audit_id,v_actor,v_role,'CATEGORY_POLICY_CHANGE','product_category_policy',p_code,
          p_policy_version, jsonb_build_object('from',v_old,'to',p_status)::text, now());
  RETURN jsonb_build_object('category_code',p_code,'from',v_old,'to',p_status,'audit_id',v_audit_id);
END; $$;

REVOKE ALL ON FUNCTION public.gcos_category_policy_set(TEXT,TEXT,TEXT,TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gcos_category_policy_set(TEXT,TEXT,TEXT,TEXT) TO gcos_app;

COMMIT;
