-- Permit an explicitly versioned, treasury-only cleanup without weakening normal stale-snapshot guards.
-- The cleanup epoch is separate from productionResetEpoch so this operation is not treated as a full Go-Live reset.

CREATE OR REPLACE FUNCTION public.guard_global_erp_state_stale_snapshot()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_old_reset_epoch numeric := COALESCE(NULLIF(OLD.state ->> 'productionResetEpoch', '')::numeric, 0);
  v_new_reset_epoch numeric := COALESCE(NULLIF(NEW.state ->> 'productionResetEpoch', '')::numeric, 0);
  v_old_cleanup_epoch numeric := COALESCE(NULLIF(OLD.state ->> 'treasuryCleanupEpoch', '')::numeric, 0);
  v_new_cleanup_epoch numeric := COALESCE(NULLIF(NEW.state ->> 'treasuryCleanupEpoch', '')::numeric, 0);
  v_old_updated_at numeric;
  v_new_updated_at numeric;
  v_old_operational_records bigint := 0;
  v_new_operational_records bigint := 0;
  v_collection text;
  v_scoped_cleanup_keys text[] := ARRAY[
    'treasuries',
    'accounts',
    'vouchers',
    'treasuryTransactions',
    'journalEntries',
    'employeeCustodies',
    'payrolls',
    'treasuryCleanupEpoch',
    'treasuryCleanupAt',
    'treasuryCleanupNote'
  ];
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

  -- A full production reset remains allowed only when its own epoch advances.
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

  -- A scoped cleanup may alter only explicitly listed treasury-related collections.
  -- Every other state key must remain byte-for-byte equal to the previous snapshot.
  IF v_new_cleanup_epoch > v_old_cleanup_epoch THEN
    IF (NEW.state - v_scoped_cleanup_keys) IS DISTINCT FROM (OLD.state - v_scoped_cleanup_keys) THEN
      RAISE EXCEPTION USING
        ERRCODE = '23514',
        MESSAGE = 'ERP_TREASURY_CLEANUP_SCOPE_REJECTED: the versioned cleanup attempted to change data outside treasury collections.';
    END IF;
    RETURN NEW;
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

CREATE OR REPLACE FUNCTION backup_private.capture_and_guard_erp_store_state()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'backup_private'
AS $function$
DECLARE
  v_key text;
  v_old_count bigint;
  v_new_count bigint;
  v_old_reset_epoch numeric := 0;
  v_new_reset_epoch numeric := 0;
  v_old_cleanup_epoch numeric := 0;
  v_new_cleanup_epoch numeric := 0;
  v_is_explicit_reset boolean := false;
  v_is_scoped_treasury_cleanup boolean := false;
  v_protected_keys text[] := ARRAY[
    'accounts','users','employees','permissionTiers','userPermissions',
    'treasuries','suppliers','mallShops','warehouseInventory',
    'warehouseInventoryItems','warehouses','warehouseTransfers',
    'parkCustomers','parkOperationalTreasuries','restaurantOperationalTreasuries',
    'attendance','auditLogs','cancelledOrderIds','employeeCustodies',
    'inventoryDocuments','inventoryItems','journalEntries','loans',
    'localOrders','localTables','mallGardenExpenses','mallGardenRevenues',
    'mallPayments','mallTerminatedContractsArchive','menuRecipes','orders',
    'parkGames','parkShifts','parkTicketItems','parkTicketTransactions',
    'payrolls','purchaseInvoices','purchaseOrders','reconciliations',
    'reservations','restaurantRefundRecords','restaurantShifts',
    'sales_invoices','salesInvoices','treasuryTransactions',
    'vouchers','warehouseTransactions','extendedInventoryItems',
    'deletedEntities','deletedInventoryItemIds','deletedWarehouseIds',
    'deletedEmployeeIds','deletedUsernames','deletedPermissionTierIds'
  ];
  v_scoped_cleanup_keys text[] := ARRAY[
    'treasuries',
    'accounts',
    'vouchers',
    'treasuryTransactions',
    'journalEntries',
    'employeeCustodies',
    'payrolls',
    'treasuryCleanupEpoch',
    'treasuryCleanupAt',
    'treasuryCleanupNote'
  ];
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.id = 'global_erp_state' THEN
      RAISE EXCEPTION 'Deleting global_erp_state is blocked: export or archive it first.'
        USING ERRCODE = '23514';
    END IF;
    INSERT INTO backup_private.erp_store_state_history(record_id, operation, row_data)
    VALUES (OLD.id, 'DELETE', to_jsonb(OLD));
    DELETE FROM backup_private.erp_store_state_history
    WHERE id NOT IN (
      SELECT id FROM backup_private.erp_store_state_history ORDER BY id DESC LIMIT 100
    );
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.id = 'global_erp_state' AND NEW.state IS DISTINCT FROM OLD.state THEN
      v_old_reset_epoch := COALESCE(NULLIF(OLD.state ->> 'productionResetEpoch', '')::numeric, 0);
      v_new_reset_epoch := COALESCE(NULLIF(NEW.state ->> 'productionResetEpoch', '')::numeric, 0);
      v_is_explicit_reset := v_new_reset_epoch > v_old_reset_epoch;

      v_old_cleanup_epoch := COALESCE(NULLIF(OLD.state ->> 'treasuryCleanupEpoch', '')::numeric, 0);
      v_new_cleanup_epoch := COALESCE(NULLIF(NEW.state ->> 'treasuryCleanupEpoch', '')::numeric, 0);
      v_is_scoped_treasury_cleanup := v_new_cleanup_epoch > v_old_cleanup_epoch;

      -- A versioned treasury cleanup may change only treasury-related keys.
      -- All other ERP data must remain identical.
      IF v_is_scoped_treasury_cleanup THEN
        IF (NEW.state - v_scoped_cleanup_keys) IS DISTINCT FROM (OLD.state - v_scoped_cleanup_keys) THEN
          RAISE EXCEPTION
            'Blocked scoped treasury cleanup: data outside treasury collections was modified.'
            USING ERRCODE = '23514';
        END IF;
      END IF;

      -- Full reset and scoped treasury cleanup are the only explicit exceptions
      -- to the normal anti-shrink protection.
      IF NOT v_is_explicit_reset AND NOT v_is_scoped_treasury_cleanup THEN
        FOREACH v_key IN ARRAY v_protected_keys LOOP
          v_old_count := CASE
            WHEN jsonb_typeof(OLD.state -> v_key) = 'array' THEN jsonb_array_length(OLD.state -> v_key)
            WHEN jsonb_typeof(OLD.state -> v_key) = 'object' THEN (
              SELECT COUNT(*) FROM jsonb_object_keys(OLD.state -> v_key)
            )
            ELSE 0
          END;
          v_new_count := CASE
            WHEN jsonb_typeof(NEW.state -> v_key) = 'array' THEN jsonb_array_length(NEW.state -> v_key)
            WHEN jsonb_typeof(NEW.state -> v_key) = 'object' THEN (
              SELECT COUNT(*) FROM jsonb_object_keys(NEW.state -> v_key)
            )
            ELSE 0
          END;
          IF v_old_count >= 5 AND v_new_count < CEIL(v_old_count * 0.8) THEN
            RAISE EXCEPTION
              'Blocked possible stale/full-state overwrite: key "%" would shrink from % to %. The new state is at least 20 percent smaller; reload the latest server state and review the change.',
              v_key, v_old_count, v_new_count
              USING ERRCODE = '23514';
          END IF;
        END LOOP;
      END IF;
    END IF;

    INSERT INTO backup_private.erp_store_state_history(record_id, operation, row_data)
    VALUES (OLD.id, 'UPDATE', to_jsonb(OLD));
    DELETE FROM backup_private.erp_store_state_history
    WHERE id NOT IN (
      SELECT id FROM backup_private.erp_store_state_history ORDER BY id DESC LIMIT 100
    );
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$function$;
