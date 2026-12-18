-- Protect the shared ERP snapshot from stale or empty device uploads.
-- Intentional production resets must advance productionResetEpoch.

CREATE OR REPLACE FUNCTION public.guard_global_erp_state_stale_snapshot()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_old_reset_epoch numeric := COALESCE(NULLIF(OLD.state ->> 'productionResetEpoch', '')::numeric, 0);
  v_new_reset_epoch numeric := COALESCE(NULLIF(NEW.state ->> 'productionResetEpoch', '')::numeric, 0);
  v_old_updated_at numeric;
  v_new_updated_at numeric;
  v_old_operational_records bigint := 0;
  v_new_operational_records bigint := 0;
  v_collection text;
  v_operational_collections text[] := ARRAY[
    'vouchers',
    'journalEntries',
    'treasuryTransactions',
    'restaurantShifts',
    'parkShifts',
    'parkTicketTransactions',
    'mallPayments',
    'mallGardenRevenues',
    'mallGardenExpenses',
    'employeeCustodies',
    'reservations',
    'orders',
    'salesInvoices',
    'sales_invoices',
    'purchaseInvoices',
    'purchaseOrders',
    'inventoryDocuments',
    'reconciliations',
    'restaurantRefundRecords'
  ];
BEGIN
  IF OLD.id IS DISTINCT FROM 'global_erp_state' THEN
    RETURN NEW;
  END IF;

  -- An explicit production reset is allowed only when the reset epoch advances.
  IF v_new_reset_epoch > v_old_reset_epoch THEN
    RETURN NEW;
  END IF;

  BEGIN
    v_old_updated_at := NULLIF(OLD.state ->> '_updatedAt', '')::numeric;
  EXCEPTION WHEN invalid_text_representation THEN
    v_old_updated_at := NULL;
  END;

  BEGIN
    v_new_updated_at := NULLIF(NEW.state ->> '_updatedAt', '')::numeric;
  EXCEPTION WHEN invalid_text_representation THEN
    v_new_updated_at := NULL;
  END;

  -- Reject snapshots whose own application revision moves backwards.
  IF OLD.state IS DISTINCT FROM NEW.state
     AND v_old_updated_at IS NOT NULL
     AND (v_new_updated_at IS NULL OR v_new_updated_at <= v_old_updated_at) THEN
    RAISE EXCEPTION USING
      ERRCODE = '40001',
      MESSAGE = 'ERP_SYNC_STALE_SNAPSHOT_REJECTED: the incoming ERP snapshot is older than the current cloud revision. Pull and merge the latest cloud data before retrying.';
  END IF;

  -- Count transactional collections without counting static defaults such as seed
  -- treasuries, menu items, or account definitions.
  FOREACH v_collection IN ARRAY v_operational_collections LOOP
    IF jsonb_typeof(OLD.state -> v_collection) = 'array' THEN
      v_old_operational_records := v_old_operational_records
        + jsonb_array_length(OLD.state -> v_collection);
    END IF;

    IF jsonb_typeof(NEW.state -> v_collection) = 'array' THEN
      v_new_operational_records := v_new_operational_records
        + jsonb_array_length(NEW.state -> v_collection);
    END IF;
  END LOOP;

  -- Old desktop builds can still send unconditional UPSERTs. This guard prevents
  -- an empty/stale device from wiping an already-populated production snapshot.
  IF v_old_operational_records > 0 AND v_new_operational_records = 0 THEN
    RAISE EXCEPTION USING
      ERRCODE = '40001',
      MESSAGE = 'ERP_SYNC_EMPTY_SNAPSHOT_REJECTED: the cloud contains operational ERP records but this device is attempting to replace them with an empty snapshot. Sync/download the cloud data first.';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS guard_global_erp_state_stale_snapshot
  ON public.erp_store_state;

CREATE TRIGGER guard_global_erp_state_stale_snapshot
BEFORE UPDATE OF state
ON public.erp_store_state
FOR EACH ROW
WHEN (OLD.id = 'global_erp_state')
EXECUTE FUNCTION public.guard_global_erp_state_stale_snapshot();
