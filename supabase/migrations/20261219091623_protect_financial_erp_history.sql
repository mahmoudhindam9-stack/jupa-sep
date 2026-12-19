-- Protect financial history from scoped cleanup, old clients, and database maintenance.
-- Business transactions are retained; corrections must use explicit reversals/voids.

CREATE OR REPLACE FUNCTION public.prevent_financial_erp_cleanup_epoch_bypass()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_old_cleanup_epoch numeric := COALESCE(NULLIF(OLD.state ->> 'treasuryCleanupEpoch', '')::numeric, 0);
  v_new_cleanup_epoch numeric := COALESCE(NULLIF(NEW.state ->> 'treasuryCleanupEpoch', '')::numeric, 0);
  v_old_reset_epoch numeric := COALESCE(NULLIF(OLD.state ->> 'productionResetEpoch', '')::numeric, 0);
  v_new_reset_epoch numeric := COALESCE(NULLIF(NEW.state ->> 'productionResetEpoch', '')::numeric, 0);
  v_allowed_metadata_keys text[] := ARRAY[
    '_updatedAt',
    'treasuryCleanupEpoch',
    'treasuryCleanupAt',
    'treasuryCleanupNote'
  ];
BEGIN
  IF OLD.id IS DISTINCT FROM 'global_erp_state' THEN
    RETURN NEW;
  END IF;

  IF NEW.state IS NOT DISTINCT FROM OLD.state THEN
    RETURN NEW;
  END IF;

  -- The one-time production Go-Live reset has already completed. Do not let an
  -- old desktop/browser copy advance the reset epoch and wipe current production data.
  IF v_new_reset_epoch > v_old_reset_epoch
     AND COALESCE((OLD.state ->> 'production_golive_reset_2026_12_06')::boolean, false) THEN
    RAISE EXCEPTION USING
      ERRCODE = '40001',
      MESSAGE = 'ERP_PRODUCTION_RESET_ALREADY_COMPLETED: a second production reset is blocked to preserve financial and operational history.';
  END IF;

  -- A treasury cleanup epoch is metadata only. It must never authorize modifying
  -- account definitions, treasuries, vouchers, journal entries, custody, payroll,
  -- treasury movements, business transactions, or deletion tombstones.
  IF v_new_cleanup_epoch > v_old_cleanup_epoch
     AND (NEW.state - v_allowed_metadata_keys) IS DISTINCT FROM (OLD.state - v_allowed_metadata_keys) THEN
    RAISE EXCEPTION USING
      ERRCODE = '40001',
      MESSAGE = 'ERP_TREASURY_CLEANUP_FINANCIAL_MUTATION_BLOCKED: scoped cleanup may update its metadata only; financial and operational records cannot be deleted or hidden.';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS protect_financial_erp_cleanup_epoch_bypass
  ON public.erp_store_state;

CREATE TRIGGER protect_financial_erp_cleanup_epoch_bypass
BEFORE UPDATE OF state
ON public.erp_store_state
FOR EACH ROW
WHEN (OLD.id = 'global_erp_state')
EXECUTE FUNCTION public.prevent_financial_erp_cleanup_epoch_bypass();


-- Prevent physical deletion from the separate journal mirror tables as well.
CREATE OR REPLACE FUNCTION public.prevent_financial_journal_hard_delete()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $function$
BEGIN
  RAISE EXCEPTION USING
    ERRCODE = '55000',
    MESSAGE = 'FINANCIAL_JOURNAL_DELETE_BLOCKED: journal history is retained permanently; record a reversal or void instead of deleting rows.';
END;
$function$;

DO $migration$
BEGIN
  IF to_regclass('public.journal_entries') IS NOT NULL THEN
    EXECUTE 'DROP TRIGGER IF EXISTS protect_journal_entries_from_delete ON public.journal_entries';
    EXECUTE 'CREATE TRIGGER protect_journal_entries_from_delete
      BEFORE DELETE ON public.journal_entries
      FOR EACH ROW EXECUTE FUNCTION public.prevent_financial_journal_hard_delete()';
  END IF;

  IF to_regclass('public.journal_lines') IS NOT NULL THEN
    EXECUTE 'DROP TRIGGER IF EXISTS protect_journal_lines_from_delete ON public.journal_lines';
    EXECUTE 'CREATE TRIGGER protect_journal_lines_from_delete
      BEFORE DELETE ON public.journal_lines
      FOR EACH ROW EXECUTE FUNCTION public.prevent_financial_journal_hard_delete()';
  END IF;
END;
$migration$;


-- Old clients may still call this maintenance RPC with destructive flags set.
-- Ignore requests to purge HR, orders, inventory movements, warehouse transfers,
-- and journal history. Only optional non-financial studio/review history remains
-- eligible for retention cleanup.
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
  v_deleted_studio bigint := 0;
  v_deleted_feedback bigint := 0;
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

  -- Deliberately do not DELETE/TRUNCATE shift_audit_logs, orders,
  -- inventory_transactions, warehouse_transfers, journal_entries, journal_lines,
  -- or any erp_store_state row. These may contain financial/HR history.

  IF p_purge_studio_history AND to_regclass('public.studio_history') IS NOT NULL THEN
    DELETE FROM public.studio_history
    WHERE id NOT IN (
      SELECT id
      FROM public.studio_history
      ORDER BY published_at DESC NULLS LAST, id DESC
      LIMIT 10
    );
    GET DIAGNOSTICS v_deleted_studio = ROW_COUNT;
  END IF;

  IF p_purge_order_feedback AND to_regclass('public.order_feedback') IS NOT NULL THEN
    DELETE FROM public.order_feedback WHERE created_at < p_cutoff;
    GET DIAGNOSTICS v_deleted_feedback = ROW_COUNT;
  END IF;

  SELECT pg_database_size(current_database()) INTO v_db_bytes_after;

  RETURN jsonb_build_object(
    'deleted_shift_logs', 0,
    'deleted_orders', 0,
    'deleted_inventory_transactions', 0,
    'deleted_warehouse_transfers', 0,
    'deleted_journal_entries', 0,
    'deleted_studio_history', v_deleted_studio,
    'deleted_order_feedback', v_deleted_feedback,
    'deleted_default_state_row', 0,
    'financial_history_preserved', true,
    'journal_cleanup_disabled', true,
    'total_deleted', v_deleted_studio + v_deleted_feedback,
    'database_mb_after', ROUND((v_db_bytes_after::numeric / 1048576.0), 2)
  );
END
$function$;
