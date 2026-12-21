-- Enforce incremental-only writes to the live global ERP state.
-- Initial empty-cloud bootstrap remains an INSERT. Once the row exists, only the
-- atomic delta RPC (transaction-local marker) or the already scope-checked
-- treasury cleanup flow may update global_erp_state.

CREATE OR REPLACE FUNCTION public.require_incremental_global_erp_state_writes()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_old_cleanup_epoch numeric := COALESCE(NULLIF(OLD.state ->> 'treasuryCleanupEpoch', '')::numeric, 0);
  v_new_cleanup_epoch numeric := COALESCE(NULLIF(NEW.state ->> 'treasuryCleanupEpoch', '')::numeric, 0);
BEGIN
  IF OLD.id IS DISTINCT FROM 'global_erp_state'
     OR NEW.state IS NOT DISTINCT FROM OLD.state THEN
    RETURN NEW;
  END IF;

  -- The production sync path sets this marker only inside the atomic delta RPC.
  IF COALESCE(current_setting('app.erp_sync_delta_apply', true), '') = 'on' THEN
    RETURN NEW;
  END IF;

  -- Retain the existing treasury-only cleanup exception. Earlier safety triggers
  -- independently validate that this epoch changes treasury keys only.
  IF v_new_cleanup_epoch > v_old_cleanup_epoch THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION
    'ERP_SYNC_DELTA_REQUIRED: global_erp_state can only be changed through the atomic incremental-delta RPC. Full snapshot replacement is disabled.'
    USING ERRCODE = '23514';
END;
$function$;

DROP TRIGGER IF EXISTS zz_require_incremental_global_erp_state_writes
  ON public.erp_store_state;

CREATE TRIGGER zz_require_incremental_global_erp_state_writes
BEFORE UPDATE OF state ON public.erp_store_state
FOR EACH ROW
EXECUTE FUNCTION public.require_incremental_global_erp_state_writes();
