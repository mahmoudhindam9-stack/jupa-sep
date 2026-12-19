-- Retire all historical data-purge RPC behavior.
-- Preserve studio history and order feedback as well as all ERP/financial/HR records.
CREATE OR REPLACE FUNCTION public.admin_purge_old_database_data(
  p_cutoff timestamp with time zone DEFAULT '2026-12-04 00:00:00+00'::timestamp with time zone,
  p_purge_all_shift_logs boolean DEFAULT false,
  p_purge_orders boolean DEFAULT false,
  p_purge_inventory_tx boolean DEFAULT false,
  p_purge_journals boolean DEFAULT false,
  p_purge_studio_history boolean DEFAULT true,
  p_purge_order_feedback boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_is_admin boolean := false;
  v_db_bytes_after bigint := 0;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND LOWER(COALESCE(p.role::text, '')) IN ('admin', 'super_admin')
  ) INTO v_is_admin;

  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'Admin privileges required';
  END IF;

  -- All purge flags are intentionally ignored. This compatibility RPC is read-only.
  SELECT pg_database_size(current_database()) INTO v_db_bytes_after;

  RETURN jsonb_build_object(
    'deleted_shift_logs', 0,
    'deleted_orders', 0,
    'deleted_inventory_transactions', 0,
    'deleted_warehouse_transfers', 0,
    'deleted_journal_entries', 0,
    'deleted_studio_history', 0,
    'deleted_order_feedback', 0,
    'deleted_default_state_row', 0,
    'financial_history_preserved', true,
    'journal_cleanup_disabled', true,
    'cleanup_disabled', true,
    'total_deleted', 0,
    'database_mb_after', ROUND((v_db_bytes_after::numeric / 1048576.0), 2)
  );
END
$function$;
