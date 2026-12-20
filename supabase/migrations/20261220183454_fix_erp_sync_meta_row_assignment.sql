-- Correct the composite row assignment in get_erp_sync_meta().
-- The target is public.erp_store_state%ROWTYPE: its column order is
-- id, state, updated_at, updated_by. Keep every business row untouched.
CREATE OR REPLACE FUNCTION public.get_erp_sync_meta()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_row public.erp_store_state%ROWTYPE;
  v_meta jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  SELECT
    id,
    jsonb_build_object(
      'revision', COALESCE((state -> '_syncMeta' ->> 'revision')::bigint, 0),
      'resetEpoch', COALESCE((state ->> 'productionResetEpoch')::numeric, 0),
      'oldestDeltaRevision', COALESCE((state -> '_syncMeta' ->> 'oldestDeltaRevision')::bigint, 0)
    ) AS state,
    updated_at,
    updated_by
  INTO v_row
  FROM public.erp_store_state
  WHERE id = 'global_erp_state';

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

  v_meta := COALESCE(v_row.state, '{}'::jsonb);
  RETURN jsonb_build_object(
    'ok', true,
    'exists', true,
    'revision', COALESCE((v_meta ->> 'revision')::bigint, 0),
    'resetEpoch', COALESCE((v_meta ->> 'resetEpoch')::numeric, 0),
    'oldestDeltaRevision', COALESCE((v_meta ->> 'oldestDeltaRevision')::bigint, 0),
    'updatedAt', to_jsonb(v_row.updated_at)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_erp_sync_meta() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_erp_sync_meta() TO authenticated;
