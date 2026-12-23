-- Atomic, truly incremental ERP synchronization RPCs operating on the EXISTING
-- `public.erp_store_state` table (no second database, no destructive changes, no data reset).
--
-- Guarantees:
-- 1. `get_erp_sync_meta()`: returns ONLY revision metadata (~180 bytes), never full JSONB.
-- 2. `read_erp_sync_deltas()`: slices ONLY the requested page of deltas inside PostgreSQL.
-- 3. `apply_erp_sync_deltas()`: runs in ONE transaction with `FOR UPDATE` row locking so
--    `global_erp_state` updates and `erp_sync_delta_log` appends commit or roll back atomically.
--    Server-side RBAC is checked directly against `public.profiles` (never trusts client flags).
--    Strips credential fields from `users` records as defense-in-depth.
--    Enforces reset-epoch barrier, idempotent `changeId` dedupe, and record-level timestamps.

BEGIN;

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

  SELECT id, updated_at, updated_by,
         jsonb_build_object(
           'revision', COALESCE((state -> '_syncMeta' ->> 'revision')::bigint, 0),
           'resetEpoch', COALESCE((state ->> 'productionResetEpoch')::numeric, 0),
           'oldestDeltaRevision', COALESCE((state -> '_syncMeta' ->> 'oldestDeltaRevision')::bigint, 0)
         ) AS state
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

CREATE OR REPLACE FUNCTION public.read_erp_sync_deltas(
  p_cursor bigint DEFAULT 0,
  p_limit integer DEFAULT 100,
  p_since_epoch numeric DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 200);
  v_cursor bigint := GREATEST(COALESCE(p_cursor, 0), 0);
  v_global_rev bigint := 0;
  v_global_epoch numeric := 0;
  v_global_updated_at timestamptz;
  v_log_exists boolean := false;
  v_oldest_rev bigint := 0;
  v_entries jsonb := '[]'::jsonb;
  v_page jsonb := '[]'::jsonb;
  v_total integer := 0;
  v_has_more boolean := false;
  v_next_cursor bigint := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  SELECT
    COALESCE((state -> '_syncMeta' ->> 'revision')::bigint, 0),
    COALESCE((state ->> 'productionResetEpoch')::numeric, 0),
    updated_at
  INTO v_global_rev, v_global_epoch, v_global_updated_at
  FROM public.erp_store_state
  WHERE id = 'global_erp_state';

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'ok', true,
      'exists', false,
      'requiresBootstrap', false,
      'changes', '[]'::jsonb,
      'nextCursor', 0,
      'hasMore', false,
      'revision', 0,
      'resetEpoch', 0
    );
  END IF;

  IF p_since_epoch IS NOT NULL AND p_since_epoch < v_global_epoch THEN
    RETURN jsonb_build_object(
      'ok', true,
      'exists', true,
      'requiresBootstrap', true,
      'changes', '[]'::jsonb,
      'nextCursor', v_cursor,
      'hasMore', false,
      'revision', v_global_rev,
      'resetEpoch', v_global_epoch,
      'updatedAt', to_jsonb(v_global_updated_at)
    );
  END IF;

  IF v_cursor > 0 AND v_cursor >= v_global_rev THEN
    RETURN jsonb_build_object(
      'ok', true,
      'exists', true,
      'requiresBootstrap', false,
      'changes', '[]'::jsonb,
      'nextCursor', v_global_rev,
      'hasMore', false,
      'revision', v_global_rev,
      'resetEpoch', v_global_epoch,
      'updatedAt', to_jsonb(v_global_updated_at)
    );
  END IF;

  SELECT
    true,
    COALESCE((state ->> 'oldestRevision')::bigint, 0),
    COALESCE(state -> 'entries', '[]'::jsonb)
  INTO v_log_exists, v_oldest_rev, v_entries
  FROM public.erp_store_state
  WHERE id = 'erp_sync_delta_log';

  IF NOT v_log_exists
     OR (v_cursor = 0 AND v_global_rev > 0 AND v_oldest_rev > 1)
     OR (v_cursor > 0 AND v_oldest_rev > 0 AND v_cursor < v_oldest_rev - 1) THEN
    RETURN jsonb_build_object(
      'ok', true,
      'exists', true,
      'requiresBootstrap', true,
      'changes', '[]'::jsonb,
      'nextCursor', v_cursor,
      'hasMore', false,
      'revision', v_global_rev,
      'oldestDeltaRevision', v_oldest_rev,
      'resetEpoch', v_global_epoch,
      'updatedAt', to_jsonb(v_global_updated_at)
    );
  END IF;

  -- Slice and sort strictly inside PostgreSQL so only the requested page leaves the DB
  SELECT COUNT(*)
    INTO v_total
  FROM jsonb_array_elements(v_entries) AS e
  WHERE COALESCE((e ->> 'revision')::bigint, 0) > v_cursor;

  SELECT COALESCE(jsonb_agg(sub.elem ORDER BY sub.rev ASC), '[]'::jsonb)
    INTO v_page
  FROM (
    SELECT e AS elem, COALESCE((e ->> 'revision')::bigint, 0) AS rev
    FROM jsonb_array_elements(v_entries) AS e
    WHERE COALESCE((e ->> 'revision')::bigint, 0) > v_cursor
    ORDER BY rev ASC
    LIMIT v_limit
  ) AS sub;

  v_has_more := v_total > v_limit;
  IF jsonb_array_length(v_page) > 0 THEN
    v_next_cursor := COALESCE((v_page -> (jsonb_array_length(v_page) - 1) ->> 'revision')::bigint, v_cursor);
  ELSE
    v_next_cursor := GREATEST(v_cursor, v_global_rev);
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'exists', true,
    'requiresBootstrap', false,
    'changes', v_page,
    'nextCursor', v_next_cursor,
    'hasMore', v_has_more,
    'revision', v_global_rev,
    'oldestDeltaRevision', v_oldest_rev,
    'resetEpoch', v_global_epoch,
    'updatedAt', to_jsonb(v_global_updated_at)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.apply_erp_sync_deltas(
  p_device_id text,
  p_client_reset_epoch numeric DEFAULT 0,
  p_base_revision bigint DEFAULT NULL,
  p_changes jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_profile_found boolean := false;
  v_is_active boolean := false;
  v_is_admin boolean := false;
  v_permissions jsonb := '{}'::jsonb;
  v_auth_error text := NULL;
  v_now timestamptz := now();
  v_now_iso text := to_char(v_now AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  v_server_ts numeric := floor(extract(epoch FROM v_now) * 1000);
  v_device_id text := regexp_replace(COALESCE(p_device_id, ''), '[^a-zA-Z0-9._:-]', '', 'g');
  v_global_exists boolean := false;
  v_state jsonb := '{}'::jsonb;
  v_cloud_rev bigint := 0;
  v_cloud_epoch numeric := 0;
  v_log_exists boolean := false;
  v_log_entries jsonb := '[]'::jsonb;
  v_recent_ids jsonb := '[]'::jsonb;
  v_seen_ids jsonb := '[]'::jsonb;
  v_accepted_ids jsonb := '[]'::jsonb;
  v_duplicate_ids jsonb := '[]'::jsonb;
  v_rejected jsonb := '[]'::jsonb;
  v_conflicts jsonb := '[]'::jsonb;
  v_new_entries jsonb := '[]'::jsonb;
  v_next_rev bigint;
  v_oldest_rev bigint;
  v_change jsonb;
  v_change_id text;
  v_entity_type text;
  v_entity_id text;
  v_op text;
  v_payload jsonb;
  v_id_field text;
  v_arr jsonb;
  v_new_arr jsonb;
  v_item jsonb;
  v_found boolean;
  v_existing_ts numeric;
  v_incoming_ts numeric;
  v_del_ts numeric;
  v_col_del jsonb;
  v_allowed_arrays text[] := ARRAY[
    'accounts', 'treasuries', 'suppliers', 'employees', 'users', 'permissionTiers',
    'vouchers', 'customVoucherCategories', 'treasuryTransactions', 'journalEntries',
    'deletedJournalEntries', 'employeeCustodies', 'attendance', 'loans', 'payrolls',
    'restaurantShifts', 'restaurantRefundRecords', 'restaurantOperationalTreasuries',
    'orders', 'localOrders', 'localTables', 'sales_invoices', 'salesInvoices',
    'parkShifts', 'parkTicketTransactions', 'parkTicketItems', 'parkCustomers',
    'parkOperationalTreasuries', 'parkGames', 'reservations', 'gateScanLogs',
    'purchaseOrders', 'purchaseInvoices', 'inventoryDocuments', 'inventoryItems',
    'menuRecipes', 'reconciliations', 'warehouses', 'warehouseInventory',
    'warehouseInventoryItems', 'warehouseTransfers', 'warehouseTransactions',
    'mallShops', 'mallPayments', 'mallGardenRevenues', 'mallGardenExpenses',
    'mallTerminatedContractsArchive', 'auditLogs'
  ];
  v_protected_masters text[] := ARRAY[
    'accounts', 'treasuries', 'suppliers', 'employees', 'users', 'permissionTiers', 'userPermissions'
  ];
  v_admin_only_entities text[] := ARRAY[
    'users', 'userPermissions', 'permissionTiers',
    'deletedPermissionTierIds', 'deletedUsernames',
    'production_golive_reset_2026_12_06', 'pre_dec4_cleanup_2026_12_04',
    'treasuryCleanupEpoch', 'treasuryCleanupAt'
  ];
  v_allowed_maps text[] := ARRAY[
    'userPermissions', 'extendedInventoryItems', 'deletedWarehouseIds', 'deletedInventoryItemIds'
  ];
  v_allowed_scalars text[] := ARRAY[
    'restaurantActiveShift', 'parkActiveShift', 'ordersClearedBeforeTs',
    'treasuryCleanupEpoch', 'treasuryCleanupAt',
    'production_golive_reset_2026_12_06', 'pre_dec4_cleanup_2026_12_04'
  ];
  v_allowed_sets text[] := ARRAY[
    'cancelledOrderIds', 'paidCashierIds', 'deletedEmployeeIds',
    'deletedPermissionTierIds', 'deletedUsernames'
  ];
  v_max_log_entries constant integer := 500;
  v_max_recent_ids constant integer := 200;
  v_applied_count integer := 0;
  v_elem jsonb;
  v_updated_at timestamptz;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF v_device_id = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'missing-device-id');
  END IF;

  IF jsonb_typeof(p_changes) IS DISTINCT FROM 'array' OR jsonb_array_length(p_changes) = 0 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'empty-delta-changes');
  END IF;

  IF jsonb_array_length(p_changes) > 250 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'delta-batch-too-large');
  END IF;

  -- Load actor role & explicit permissions directly from `public.profiles`.
  -- Strictly aligned with live `public.is_admin()`: ONLY `admin`, `super_admin`, or
  -- `permissions.super_admin_full_access = true` count as administrators.
  -- Ordinary `manager`, `owner`, and `general_manager` are NOT treated as administrators.
  -- Reads optional `is_active` and `permissions` safely via `to_jsonb(p)`.
  SELECT
    true,
    COALESCE((to_jsonb(p) ->> 'is_active')::boolean, true),
    COALESCE(
      lower(btrim(COALESCE(p.role, ''))) IN ('admin', 'super_admin')
      OR COALESCE((to_jsonb(p) -> 'permissions' ->> 'super_admin_full_access')::boolean, false) = true,
      false
    ),
    CASE
      WHEN jsonb_typeof(to_jsonb(p) -> 'permissions') = 'object'
      THEN to_jsonb(p) -> 'permissions'
      ELSE '{}'::jsonb
    END
  INTO v_profile_found, v_is_active, v_is_admin, v_permissions
  FROM public.profiles AS p
  WHERE p.id = v_user_id;

  IF NOT v_profile_found OR NOT v_is_active THEN
    RAISE EXCEPTION 'AUTH_PROFILE_INACTIVE' USING ERRCODE = '42501';
  END IF;

  -- Do NOT treat non-admins as admins under any circumstance
  IF NOT v_is_active THEN
    v_is_admin := false;
  END IF;

  -- Lock global_erp_state row for the duration of this transaction (atomic CAS + delta log)
  SELECT true, state, updated_at
    INTO v_global_exists, v_state, v_updated_at
  FROM public.erp_store_state
  WHERE id = 'global_erp_state'
  FOR UPDATE;

  IF NOT v_global_exists THEN
    v_state := jsonb_build_object('productionResetEpoch', GREATEST(COALESCE(p_client_reset_epoch, 0), 0));
    v_cloud_rev := 0;
    v_cloud_epoch := 0;
  ELSE
    v_state := COALESCE(v_state, '{}'::jsonb);
    v_cloud_rev := COALESCE((v_state -> '_syncMeta' ->> 'revision')::bigint, 0);
    v_cloud_epoch := COALESCE((v_state ->> 'productionResetEpoch')::numeric, 0);
  END IF;

  -- Reset-epoch barrier prevents stale pre-reset devices from re-uploading old records
  IF v_global_exists AND v_cloud_epoch > 0 AND COALESCE(p_client_reset_epoch, 0) < v_cloud_epoch THEN
    RETURN jsonb_build_object(
      'ok', false,
      'conflict', true,
      'requiresBootstrap', true,
      'reason', 'stale-reset-epoch',
      'revision', v_cloud_rev,
      'resetEpoch', v_cloud_epoch,
      'updatedAt', to_jsonb(v_updated_at),
      'serverTime', v_now_iso
    );
  END IF;

  -- Lock delta log row inside the same transaction
  SELECT true,
         COALESCE(state -> 'entries', '[]'::jsonb),
         COALESCE(state -> 'recentChangeIds', '[]'::jsonb)
    INTO v_log_exists, v_log_entries, v_recent_ids
  FROM public.erp_store_state
  WHERE id = 'erp_sync_delta_log'
  FOR UPDATE;

  v_seen_ids := COALESCE(v_recent_ids, '[]'::jsonb);
  IF jsonb_typeof(v_state -> '_syncMeta' -> 'recentIdempotencyKeys') = 'array' THEN
    SELECT COALESCE(jsonb_agg(DISTINCT val), '[]'::jsonb)
      INTO v_seen_ids
    FROM (
      SELECT jsonb_array_elements_text(v_seen_ids) AS val
      UNION
      SELECT jsonb_array_elements_text(v_state -> '_syncMeta' -> 'recentIdempotencyKeys') AS val
    ) u;
  END IF;

  v_next_rev := v_cloud_rev;
  v_server_ts := GREATEST(v_server_ts, COALESCE((v_state ->> '_updatedAt')::numeric, 0) + 1);

  FOR v_change IN SELECT * FROM jsonb_array_elements(p_changes) LOOP
    v_change_id := regexp_replace(COALESCE(v_change ->> 'changeId', ''), '[^a-zA-Z0-9._:-]', '', 'g');
    v_entity_type := btrim(COALESCE(v_change ->> 'entityType', ''));
    v_entity_id := btrim(COALESCE(v_change ->> 'entityId', ''));
    v_op := btrim(COALESCE(v_change ->> 'operation', ''));
    v_payload := v_change -> 'payload';
    v_auth_error := NULL;

    IF v_change_id = '' THEN
      v_rejected := v_rejected || jsonb_build_object('changeId', '', 'reason', 'missing-change-id');
      CONTINUE;
    END IF;

    IF v_seen_ids ? v_change_id THEN
      v_duplicate_ids := v_duplicate_ids || to_jsonb(v_change_id);
      CONTINUE;
    END IF;

    IF NOT (v_entity_type = ANY(v_allowed_arrays)
            OR v_entity_type = ANY(v_allowed_maps)
            OR v_entity_type = ANY(v_allowed_scalars)
            OR v_entity_type = ANY(v_allowed_sets)) THEN
      v_rejected := v_rejected || jsonb_build_object('changeId', v_change_id, 'reason', 'entity-type-not-allowed');
      CONTINUE;
    END IF;

    IF v_entity_id = '' THEN
      v_rejected := v_rejected || jsonb_build_object('changeId', v_change_id, 'reason', 'missing-entity-id');
      CONTINUE;
    END IF;

    IF v_op NOT IN ('upsert', 'delete', 'set') THEN
      v_rejected := v_rejected || jsonb_build_object('changeId', v_change_id, 'reason', 'invalid-operation');
      CONTINUE;
    END IF;

    IF v_entity_type = 'auditLogs' AND v_op = 'delete' THEN
      v_rejected := v_rejected || jsonb_build_object('changeId', v_change_id, 'reason', 'operation-not-allowed');
      CONTINUE;
    END IF;

    -- Strict server-side authorization on BOTH upsert/set AND delete operations.
    -- Evaluates explicit permission keys directly from `public.profiles` with no manager shortcut.
    IF NOT v_is_admin THEN
      IF v_entity_type = ANY(v_admin_only_entities) THEN
        v_auth_error := 'admin-required-for-identity-or-security-change';
      ELSIF v_op = 'delete' AND (
        v_entity_type = ANY(v_protected_masters)
        OR v_entity_type IN ('journalEntries', 'deletedJournalEntries')
      ) THEN
        v_auth_error := 'admin-required-for-master-deletion';
      ELSIF v_entity_type = 'deletedEmployeeIds' THEN
        v_auth_error := 'admin-required-for-master-deletion';
      ELSIF v_entity_type = 'employees' THEN
        IF NOT (
          COALESCE(v_permissions ->> 'hr', 'false') = 'true'
          OR COALESCE(v_permissions ->> 'hr_manage_payroll_loans', 'false') = 'true'
        ) THEN
          v_auth_error := 'permission-required:hr';
        END IF;
      ELSIF v_entity_type = 'attendance' THEN
        IF NOT (
          COALESCE(v_permissions ->> 'hr', 'false') = 'true'
          OR COALESCE(v_permissions ->> 'hr_view_attendance', 'false') = 'true'
          OR COALESCE(v_permissions ->> 'hr_manage_payroll_loans', 'false') = 'true'
        ) THEN
          v_auth_error := 'permission-required:hr';
        END IF;
      ELSIF v_entity_type IN ('loans', 'payrolls') THEN
        IF NOT (
          COALESCE(v_permissions ->> 'hr', 'false') = 'true'
          OR COALESCE(v_permissions ->> 'hr_manage_payroll_loans', 'false') = 'true'
        ) THEN
          v_auth_error := 'permission-required:hr_manage_payroll_loans';
        END IF;
      ELSIF v_entity_type = 'accounts' THEN
        IF NOT (
          COALESCE(v_permissions ->> 'accounting', 'false') = 'true'
          OR COALESCE(v_permissions ->> 'accounting_post_journal', 'false') = 'true'
          OR COALESCE(v_permissions ->> 'accounting_lock_period', 'false') = 'true'
          OR COALESCE(v_permissions ->> 'journal_approval', 'false') = 'true'
        ) THEN
          v_auth_error := 'permission-required:accounting';
        END IF;
      ELSIF v_entity_type = 'treasuries' THEN
        IF NOT (
          COALESCE(v_permissions ->> 'treasury', 'false') = 'true'
          OR COALESCE(v_permissions ->> 'treasury_open_close', 'false') = 'true'
          OR COALESCE(v_permissions ->> 'treasury_transfer_reconcile', 'false') = 'true'
        ) THEN
          v_auth_error := 'permission-required:treasury';
        END IF;
      ELSIF v_entity_type = 'suppliers' THEN
        IF NOT (
          COALESCE(v_permissions ->> 'purchasing', 'false') = 'true'
          OR COALESCE(v_permissions ->> 'purchasing_add_invoice', 'false') = 'true'
          OR COALESCE(v_permissions ->> 'purchasing_returns', 'false') = 'true'
        ) THEN
          v_auth_error := 'permission-required:purchasing';
        END IF;
      ELSIF v_entity_type IN ('vouchers', 'customVoucherCategories', 'treasuryTransactions', 'employeeCustodies') THEN
        IF v_op = 'delete' THEN
          IF NOT (
            COALESCE(v_permissions ->> 'treasury_transfer_reconcile', 'false') = 'true'
            OR COALESCE(v_permissions ->> 'expense_approval', 'false') = 'true'
            OR COALESCE(v_permissions ->> 'revenue_approval', 'false') = 'true'
          ) THEN
            v_auth_error := 'permission-required:treasury-approval';
          END IF;
        ELSIF NOT (
          COALESCE(v_permissions ->> 'treasury', 'false') = 'true'
          OR COALESCE(v_permissions ->> 'treasury_open_close', 'false') = 'true'
          OR COALESCE(v_permissions ->> 'treasury_transfer_reconcile', 'false') = 'true'
          OR COALESCE(v_permissions ->> 'accounting', 'false') = 'true'
          OR COALESCE(v_permissions ->> 'accounting_post_journal', 'false') = 'true'
          OR COALESCE(v_permissions ->> 'expense_approval', 'false') = 'true'
          OR COALESCE(v_permissions ->> 'revenue_approval', 'false') = 'true'
          OR COALESCE(v_permissions ->> 'mall_garden_finance', 'false') = 'true'
        ) THEN
          v_auth_error := 'permission-required:treasury-or-accounting';
        END IF;
      ELSIF v_entity_type IN ('journalEntries', 'deletedJournalEntries') THEN
        IF NOT (
          COALESCE(v_permissions ->> 'accounting', 'false') = 'true'
          OR COALESCE(v_permissions ->> 'accounting_post_journal', 'false') = 'true'
          OR COALESCE(v_permissions ->> 'journal_approval', 'false') = 'true'
          OR COALESCE(v_permissions ->> 'treasury', 'false') = 'true'
          OR COALESCE(v_permissions ->> 'treasury_open_close', 'false') = 'true'
          OR COALESCE(v_permissions ->> 'treasury_transfer_reconcile', 'false') = 'true'
          OR COALESCE(v_permissions ->> 'mall_garden_finance', 'false') = 'true'
        ) THEN
          v_auth_error := 'permission-required:accounting';
        END IF;
      ELSIF v_entity_type IN ('mallShops', 'mallPayments', 'mallGardenRevenues', 'mallGardenExpenses', 'mallTerminatedContractsArchive') THEN
        IF NOT (
          COALESCE(v_permissions ->> 'mall_manage_shops', 'false') = 'true'
          OR COALESCE(v_permissions ->> 'mall_garden_finance', 'false') = 'true'
          OR COALESCE(v_permissions ->> 'treasury', 'false') = 'true'
          OR COALESCE(v_permissions ->> 'treasury_open_close', 'false') = 'true'
          OR COALESCE(v_permissions ->> 'accounting', 'false') = 'true'
        ) THEN
          v_auth_error := 'permission-required:mall';
        END IF;
      END IF;
    END IF;

    IF v_auth_error IS NOT NULL THEN
      v_rejected := v_rejected || jsonb_build_object('changeId', v_change_id, 'reason', v_auth_error);
      CONTINUE;
    END IF;

    -- Strip sensitive credential fields from `users` payloads
    IF v_entity_type = 'users' AND jsonb_typeof(v_payload) = 'object' THEN
      v_payload := v_payload - 'password' - 'password_hash' - 'hashed_password' - 'access_token' - 'refresh_token';
    END IF;

    -- Apply change by collection kind
    IF v_entity_type = ANY(v_allowed_scalars) THEN
      IF v_op = 'delete' THEN
        v_state := jsonb_set(v_state, ARRAY[v_entity_type], 'null'::jsonb, true);
      ELSE
        v_state := jsonb_set(v_state, ARRAY[v_entity_type], COALESCE(v_payload, 'null'::jsonb), true);
      END IF;

    ELSIF v_entity_type = ANY(v_allowed_sets) THEN
      SELECT COALESCE(jsonb_agg(DISTINCT val ORDER BY val), '[]'::jsonb)
        INTO v_arr
      FROM (
        SELECT jsonb_array_elements_text(
          CASE WHEN jsonb_typeof(v_state -> v_entity_type) = 'array' THEN v_state -> v_entity_type ELSE '[]'::jsonb END
        ) AS val
        UNION
        SELECT jsonb_array_elements_text(
          CASE WHEN jsonb_typeof(v_payload) = 'array' THEN v_payload ELSE '[]'::jsonb END
        ) AS val
      ) s
      WHERE btrim(val) <> '';
      v_state := jsonb_set(v_state, ARRAY[v_entity_type], v_arr, true);

    ELSIF v_entity_type = ANY(v_allowed_maps) THEN
      v_col_del := CASE
        WHEN jsonb_typeof(v_state -> v_entity_type) = 'object' THEN v_state -> v_entity_type
        ELSE '{}'::jsonb
      END;
      IF v_op = 'delete' THEN
        v_col_del := v_col_del - v_entity_id;
      ELSE
        v_col_del := jsonb_set(v_col_del, ARRAY[v_entity_id], COALESCE(v_payload, 'null'::jsonb), true);
      END IF;
      v_state := jsonb_set(v_state, ARRAY[v_entity_type], v_col_del, true);

    ELSE
      -- Array collection keyed by `idField` (`code` for accounts, `id` for all others)
      v_id_field := CASE WHEN v_entity_type = 'accounts' THEN 'code' ELSE 'id' END;
      v_arr := CASE WHEN jsonb_typeof(v_state -> v_entity_type) = 'array' THEN v_state -> v_entity_type ELSE '[]'::jsonb END;
      v_col_del := CASE
        WHEN jsonb_typeof(v_state -> 'deletedEntities' -> v_entity_type) = 'object'
        THEN v_state -> 'deletedEntities' -> v_entity_type
        ELSE '{}'::jsonb
      END;

      IF v_op = 'delete' THEN
        v_del_ts := GREATEST(
          COALESCE((v_col_del ->> v_entity_id)::numeric, 0),
          COALESCE((v_payload ->> 'deletedAt')::numeric, v_server_ts)
        );
        v_col_del := jsonb_set(v_col_del, ARRAY[v_entity_id], to_jsonb(v_del_ts), true);
        v_state := jsonb_set(
          jsonb_set(v_state, ARRAY['deletedEntities'], COALESCE(v_state -> 'deletedEntities', '{}'::jsonb), true),
          ARRAY['deletedEntities', v_entity_type],
          v_col_del,
          true
        );
        SELECT COALESCE(jsonb_agg(item), '[]'::jsonb)
          INTO v_new_arr
        FROM jsonb_array_elements(v_arr) AS item
        WHERE COALESCE(item ->> v_id_field, item ->> 'id', item ->> 'code', item ->> 'username', '') <> v_entity_id;
        v_state := jsonb_set(v_state, ARRAY[v_entity_type], v_new_arr, true);
      ELSE
        -- Prevent stale record from overwriting a newer tombstone or newer revision
        v_del_ts := COALESCE((v_col_del ->> v_entity_id)::numeric, 0);
        v_incoming_ts := COALESCE(
          NULLIF(v_payload ->> 'updated_at_ms', '')::numeric,
          NULLIF(v_payload ->> '_updatedAt', '')::numeric,
          0
        );
        IF v_del_ts > 0 AND v_incoming_ts > 0 AND v_incoming_ts <= v_del_ts THEN
          v_conflicts := v_conflicts || jsonb_build_object(
            'changeId', v_change_id, 'entityType', v_entity_type, 'entityId', v_entity_id, 'reason', 'tombstone-newer'
          );
          CONTINUE;
        END IF;

        v_found := false;
        v_new_arr := '[]'::jsonb;
        FOR v_item IN SELECT * FROM jsonb_array_elements(v_arr) LOOP
          IF COALESCE(v_item ->> v_id_field, v_item ->> 'id', v_item ->> 'code', v_item ->> 'username', '') = v_entity_id THEN
            v_found := true;
            v_existing_ts := COALESCE(
              NULLIF(v_item ->> 'updated_at_ms', '')::numeric,
              NULLIF(v_item ->> '_updatedAt', '')::numeric,
              0
            );
            -- Enforce record-level conflict safety: never let an older or untimestamped payload from a stale revision clobber a newer record
            IF p_base_revision IS NOT NULL AND p_base_revision < v_cloud_rev AND v_existing_ts > 0 AND (v_incoming_ts = 0 OR v_incoming_ts < v_existing_ts) THEN
              v_conflicts := v_conflicts || jsonb_build_object(
                'changeId', v_change_id, 'entityType', v_entity_type, 'entityId', v_entity_id, 'reason', 'record-newer-on-server'
              );
              v_new_arr := v_new_arr || jsonb_build_array(v_item);
            ELSE
              v_new_arr := v_new_arr || jsonb_build_array(v_item || COALESCE(v_payload, '{}'::jsonb));
            END IF;
          ELSE
            v_new_arr := v_new_arr || jsonb_build_array(v_item);
          END IF;
        END LOOP;

        IF NOT v_found AND jsonb_typeof(v_payload) = 'object' THEN
          v_new_arr := v_new_arr || jsonb_build_array(v_payload);
        END IF;
        v_state := jsonb_set(v_state, ARRAY[v_entity_type], v_new_arr, true);
      END IF;
    END IF;

    v_seen_ids := v_seen_ids || to_jsonb(v_change_id);
    v_accepted_ids := v_accepted_ids || to_jsonb(v_change_id);
    v_next_rev := v_next_rev + 1;
    v_applied_count := v_applied_count + 1;
    v_new_entries := v_new_entries || jsonb_build_array(
      jsonb_strip_nulls(jsonb_build_object(
        'revision', v_next_rev,
        'changeId', v_change_id,
        'deviceId', COALESCE(NULLIF(regexp_replace(COALESCE(v_change ->> 'deviceId', ''), '[^a-zA-Z0-9._:-]', '', 'g'), ''), v_device_id),
        'entityType', v_entity_type,
        'entityId', v_entity_id,
        'operation', v_op,
        'payload', v_payload,
        'timestamp', v_now_iso
      ))
    );
  END LOOP;

  -- Nothing new to apply (pure idempotent retry or all rejected/conflicted)
  IF v_applied_count = 0 THEN
    RETURN jsonb_build_object(
      'ok', (jsonb_array_length(v_conflicts) = 0 AND (jsonb_array_length(v_duplicate_ids) > 0 OR jsonb_array_length(v_rejected) = 0)),
      'duplicate', (jsonb_array_length(v_duplicate_ids) > 0),
      'conflict', (jsonb_array_length(v_conflicts) > 0),
      'acceptedChangeIds', '[]'::jsonb,
      'duplicateChangeIds', v_duplicate_ids,
      'conflicts', v_conflicts,
      'rejectedChanges', v_rejected,
      'revision', v_cloud_rev,
      'resetEpoch', v_cloud_epoch,
      'updatedAt', to_jsonb(v_updated_at),
      'serverTime', v_now_iso
    );
  END IF;

  -- Keep bounded ring of delta-log entries and idempotency keys
  SELECT COALESCE(jsonb_agg(sub.elem ORDER BY sub.rev ASC), '[]'::jsonb)
    INTO v_log_entries
  FROM (
    SELECT e AS elem, COALESCE((e ->> 'revision')::bigint, 0) AS rev
    FROM jsonb_array_elements(COALESCE(v_log_entries, '[]'::jsonb) || v_new_entries) AS e
    ORDER BY rev DESC
    LIMIT v_max_log_entries
  ) sub;

  SELECT COALESCE((v_log_entries -> 0 ->> 'revision')::bigint, v_next_rev) INTO v_oldest_rev;

  SELECT COALESCE(jsonb_agg(sub.id), '[]'::jsonb)
    INTO v_recent_ids
  FROM (
    SELECT val AS id, ord
    FROM jsonb_array_elements_text(COALESCE(v_recent_ids, '[]'::jsonb) || v_accepted_ids) WITH ORDINALITY AS t(val, ord)
    ORDER BY ord DESC
    LIMIT v_max_recent_ids
  ) sub;

  v_state := jsonb_set(v_state, ARRAY['productionResetEpoch'], to_jsonb(GREATEST(v_cloud_epoch, COALESCE(p_client_reset_epoch, 0))), true);
  v_state := jsonb_set(v_state, ARRAY['_updatedAt'], to_jsonb(v_server_ts), true);
  v_state := jsonb_set(
    v_state,
    ARRAY['_syncMeta'],
    jsonb_build_object(
      'revision', v_next_rev,
      'serverTime', v_now_iso,
      'lastDeviceId', v_device_id,
      'lastUserId', v_user_id::text,
      'resetEpoch', GREATEST(v_cloud_epoch, COALESCE(p_client_reset_epoch, 0)),
      'oldestDeltaRevision', v_oldest_rev,
      'recentIdempotencyKeys', v_recent_ids
    ),
    true
  );

  -- 1. Persist global_erp_state
  IF v_global_exists THEN
    UPDATE public.erp_store_state
       SET state = v_state,
           updated_at = v_now,
           updated_by = v_user_id::text
     WHERE id = 'global_erp_state';
  ELSE
    INSERT INTO public.erp_store_state (id, state, updated_at, updated_by)
    VALUES ('global_erp_state', v_state, v_now, v_user_id::text);
  END IF;

  -- 2. Persist delta log inside the SAME transaction (if this fails, both roll back atomically!)
  IF v_log_exists THEN
    UPDATE public.erp_store_state
       SET state = jsonb_build_object(
         'oldestRevision', v_oldest_rev,
         'latestRevision', v_next_rev,
         'resetEpoch', GREATEST(v_cloud_epoch, COALESCE(p_client_reset_epoch, 0)),
         'recentChangeIds', v_recent_ids,
         'entries', v_log_entries
       ),
           updated_at = v_now,
           updated_by = v_user_id::text
     WHERE id = 'erp_sync_delta_log';
  ELSE
    INSERT INTO public.erp_store_state (id, state, updated_at, updated_by)
    VALUES (
      'erp_sync_delta_log',
      jsonb_build_object(
        'oldestRevision', v_oldest_rev,
        'latestRevision', v_next_rev,
        'resetEpoch', GREATEST(v_cloud_epoch, COALESCE(p_client_reset_epoch, 0)),
        'recentChangeIds', v_recent_ids,
        'entries', v_log_entries
      ),
      v_now,
      v_user_id::text
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'revision', v_next_rev,
    'resetEpoch', GREATEST(v_cloud_epoch, COALESCE(p_client_reset_epoch, 0)),
    'updatedAt', to_jsonb(v_now),
    'serverTime', v_now_iso,
    'deviceId', v_device_id,
    'acceptedChangeIds', v_accepted_ids,
    'duplicateChangeIds', v_duplicate_ids,
    'conflicts', v_conflicts,
    'rejectedChanges', v_rejected
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_erp_sync_meta() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_erp_sync_meta() TO authenticated;

REVOKE ALL ON FUNCTION public.read_erp_sync_deltas(bigint, integer, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.read_erp_sync_deltas(bigint, integer, numeric) TO authenticated;

REVOKE ALL ON FUNCTION public.apply_erp_sync_deltas(text, numeric, bigint, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_erp_sync_deltas(text, numeric, bigint, jsonb) TO authenticated;

COMMIT;
