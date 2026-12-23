-- Repair the live ERP sync metadata RPC without composite row assignment.
-- This is a forward-only corrective migration; it does not modify business data.
CREATE OR REPLACE FUNCTION public.get_erp_sync_meta()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_meta jsonb;
  v_updated_at timestamptz;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  SELECT
    jsonb_build_object(
      'revision', COALESCE((s.state -> '_syncMeta' ->> 'revision')::bigint, 0),
      'resetEpoch', COALESCE((s.state ->> 'productionResetEpoch')::numeric, 0),
      'oldestDeltaRevision', COALESCE((s.state -> '_syncMeta' ->> 'oldestDeltaRevision')::bigint, 0)
    ),
    s.updated_at
  INTO v_meta, v_updated_at
  FROM public.erp_store_state AS s
  WHERE s.id = 'global_erp_state';

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'ok', true,
      'exists', false,
      'revision', 0,
      'resetEpoch', 0,
      'oldestDeltaRevision', 0,
      'updatedAt', NULL
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'exists', true,
    'revision', COALESCE((v_meta ->> 'revision')::bigint, 0),
    'resetEpoch', COALESCE((v_meta ->> 'resetEpoch')::numeric, 0),
    'oldestDeltaRevision', COALESCE((v_meta ->> 'oldestDeltaRevision')::bigint, 0),
    'updatedAt', to_jsonb(v_updated_at)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_erp_sync_meta() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_erp_sync_meta() TO authenticated;
