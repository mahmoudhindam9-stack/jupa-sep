-- ============================================================================
-- 2026-12-15: Reclaim Supabase Database Disk Space & Install Admin Cleanup RPCs
-- ============================================================================
-- 1. Deletes bloated legacy directory-sync rows from `public.shift_audit_logs`
-- 2. Deletes old/unwanted test data prior to 2026-12-04 across operational tables
-- 3. Removes redundant `default` snapshot row in `public.erp_store_state`
-- 4. Installs secure admin-only RPCs for live storage inspection & cleanup
-- ============================================================================

-- STEP 1: Delete unwanted sync bloat & pre-2026-12-04 old test data
DO $$
BEGIN
  IF to_regclass('public.shift_audit_logs') IS NOT NULL THEN
    DELETE FROM public.shift_audit_logs
    WHERE shift_id = 'GLOBAL_USERS_DIRECTORY_SYNC_V1'
       OR shift_number = 'USERS_DIRECTORY_SYNC'
       OR cashier_name = 'UsersDirectorySync'
       OR (metadata IS NOT NULL AND metadata ? 'users')
       OR created_at < '2026-12-04T00:00:00Z';
  END IF;

  IF to_regclass('public.orders') IS NOT NULL THEN
    DELETE FROM public.orders
    WHERE created_at < '2026-12-04T00:00:00Z';
  END IF;

  IF to_regclass('public.inventory_transactions') IS NOT NULL THEN
    DELETE FROM public.inventory_transactions
    WHERE created_at < '2026-12-04T00:00:00Z';
  END IF;

  IF to_regclass('public.journal_entries') IS NOT NULL THEN
    IF to_regclass('public.journal_lines') IS NOT NULL THEN
      DELETE FROM public.journal_lines
      WHERE journal_entry_id IN (
        SELECT id FROM public.journal_entries WHERE created_at < '2026-12-04T00:00:00Z'
      );
    END IF;
    DELETE FROM public.journal_entries
    WHERE created_at < '2026-12-04T00:00:00Z';
  END IF;

  IF to_regclass('public.order_feedback') IS NOT NULL THEN
    DELETE FROM public.order_feedback
    WHERE created_at < '2026-12-04T00:00:00Z';
  END IF;

  IF to_regclass('public.warehouse_transfers') IS NOT NULL THEN
    DELETE FROM public.warehouse_transfers
    WHERE created_at < '2026-12-04T00:00:00Z';
  END IF;

  -- Keep only the latest 10 studio_history snapshots (ordered by published_at / id)
  IF to_regclass('public.studio_history') IS NOT NULL THEN
    DELETE FROM public.studio_history
    WHERE id NOT IN (
      SELECT id FROM public.studio_history
      ORDER BY published_at DESC NULLS LAST, id DESC
      LIMIT 10
    );
  END IF;

  -- Remove redundant duplicate `default` row in erp_store_state
  IF to_regclass('public.erp_store_state') IS NOT NULL THEN
    DELETE FROM public.erp_store_state
    WHERE id = 'default';
  END IF;
END $$;

-- STEP 2: Ensure authenticated admins have DELETE policies for in-app cleanup
DO $$
DECLARE
  tbl text;
  pol text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'shift_audit_logs',
    'orders',
    'inventory_transactions',
    'journal_entries',
    'journal_lines',
    'studio_history',
    'order_feedback',
    'warehouse_transfers'
  ]
  LOOP
    IF to_regclass('public.' || tbl) IS NOT NULL THEN
      EXECUTE format('GRANT DELETE ON TABLE public.%I TO authenticated', tbl);
      pol := tbl || '_admin_cleanup_delete';
      IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = tbl AND policyname = pol
      ) THEN
        EXECUTE format(
          'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (
            EXISTS (
              SELECT 1 FROM public.profiles p
              WHERE p.id = auth.uid()
                AND LOWER(COALESCE(p.role::text, '''')) IN (''admin'', ''super_admin'')
            )
          )',
          pol,
          tbl
        );
      END IF;
    END IF;
  END LOOP;
END $$;

-- STEP 3: Admin RPC — Inspect live database & table sizes
CREATE OR REPLACE FUNCTION public.admin_get_database_storage_stats()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_admin boolean := false;
  v_db_bytes bigint := 0;
  v_tables jsonb := '[]'::jsonb;
  v_shift_bloat_count bigint := 0;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND LOWER(COALESCE(p.role::text, '')) IN ('admin', 'super_admin')
  ) INTO v_is_admin;

  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'Admin privileges required';
  END IF;

  SELECT pg_database_size(current_database()) INTO v_db_bytes;

  IF to_regclass('public.shift_audit_logs') IS NOT NULL THEN
    SELECT COUNT(*)
    INTO v_shift_bloat_count
    FROM public.shift_audit_logs
    WHERE shift_id = 'GLOBAL_USERS_DIRECTORY_SYNC_V1'
       OR shift_number = 'USERS_DIRECTORY_SYNC'
       OR cashier_name = 'UsersDirectorySync'
       OR (metadata IS NOT NULL AND metadata ? 'users');
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'table_name', relname,
        'total_bytes', pg_total_relation_size(relid),
        'table_bytes', pg_relation_size(relid),
        'toast_bytes', COALESCE(pg_total_relation_size(relid) - pg_relation_size(relid) - pg_indexes_size(relid), 0),
        'index_bytes', pg_indexes_size(relid),
        'live_rows', n_live_tup,
        'dead_rows', n_dead_tup
      )
      ORDER BY pg_total_relation_size(relid) DESC
    ),
    '[]'::jsonb
  )
  INTO v_tables
  FROM pg_stat_user_tables
  WHERE schemaname = 'public';

  RETURN jsonb_build_object(
    'database_bytes', v_db_bytes,
    'database_mb', ROUND((v_db_bytes::numeric / 1048576.0), 2),
    'shift_bloat_rows', v_shift_bloat_count,
    'tables', v_tables
  );
END $$;

REVOKE ALL ON FUNCTION public.admin_get_database_storage_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_database_storage_stats() TO authenticated;

-- STEP 4: Admin RPC — Purge old & unwanted rows across operational tables
CREATE OR REPLACE FUNCTION public.admin_purge_old_database_data(
  p_cutoff timestamptz DEFAULT '2026-12-04T00:00:00Z',
  p_purge_all_shift_logs boolean DEFAULT false,
  p_purge_orders boolean DEFAULT true,
  p_purge_inventory_tx boolean DEFAULT true,
  p_purge_journals boolean DEFAULT true,
  p_purge_studio_history boolean DEFAULT true,
  p_purge_order_feedback boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_admin boolean := false;
  v_deleted_shift_logs bigint := 0;
  v_deleted_orders bigint := 0;
  v_deleted_inv_tx bigint := 0;
  v_deleted_journals bigint := 0;
  v_deleted_studio bigint := 0;
  v_deleted_feedback bigint := 0;
  v_deleted_transfers bigint := 0;
  v_deleted_default_state bigint := 0;
  v_db_bytes_after bigint := 0;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND LOWER(COALESCE(p.role::text, '')) IN ('admin', 'super_admin')
  ) INTO v_is_admin;

  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'Admin privileges required';
  END IF;

  IF to_regclass('public.shift_audit_logs') IS NOT NULL THEN
    IF p_purge_all_shift_logs THEN
      SELECT COUNT(*) INTO v_deleted_shift_logs FROM public.shift_audit_logs;
      TRUNCATE TABLE public.shift_audit_logs;
    ELSE
      DELETE FROM public.shift_audit_logs
      WHERE shift_id = 'GLOBAL_USERS_DIRECTORY_SYNC_V1'
         OR shift_number = 'USERS_DIRECTORY_SYNC'
         OR cashier_name = 'UsersDirectorySync'
         OR (metadata IS NOT NULL AND metadata ? 'users')
         OR created_at < p_cutoff;
      GET DIAGNOSTICS v_deleted_shift_logs = ROW_COUNT;
    END IF;
  END IF;

  IF p_purge_orders AND to_regclass('public.orders') IS NOT NULL THEN
    DELETE FROM public.orders WHERE created_at < p_cutoff;
    GET DIAGNOSTICS v_deleted_orders = ROW_COUNT;
  END IF;

  IF p_purge_inventory_tx AND to_regclass('public.inventory_transactions') IS NOT NULL THEN
    DELETE FROM public.inventory_transactions WHERE created_at < p_cutoff;
    GET DIAGNOSTICS v_deleted_inv_tx = ROW_COUNT;
  END IF;

  IF p_purge_inventory_tx AND to_regclass('public.warehouse_transfers') IS NOT NULL THEN
    DELETE FROM public.warehouse_transfers WHERE created_at < p_cutoff;
    GET DIAGNOSTICS v_deleted_transfers = ROW_COUNT;
  END IF;

  IF p_purge_journals AND to_regclass('public.journal_entries') IS NOT NULL THEN
    IF to_regclass('public.journal_lines') IS NOT NULL THEN
      DELETE FROM public.journal_lines
      WHERE journal_entry_id IN (
        SELECT id FROM public.journal_entries WHERE created_at < p_cutoff
      );
    END IF;
    DELETE FROM public.journal_entries WHERE created_at < p_cutoff;
    GET DIAGNOSTICS v_deleted_journals = ROW_COUNT;
  END IF;

  IF p_purge_studio_history AND to_regclass('public.studio_history') IS NOT NULL THEN
    DELETE FROM public.studio_history
    WHERE id NOT IN (
      SELECT id FROM public.studio_history
      ORDER BY published_at DESC NULLS LAST, id DESC
      LIMIT 10
    );
    GET DIAGNOSTICS v_deleted_studio = ROW_COUNT;
  END IF;

  IF p_purge_order_feedback AND to_regclass('public.order_feedback') IS NOT NULL THEN
    DELETE FROM public.order_feedback WHERE created_at < p_cutoff;
    GET DIAGNOSTICS v_deleted_feedback = ROW_COUNT;
  END IF;

  IF to_regclass('public.erp_store_state') IS NOT NULL THEN
    DELETE FROM public.erp_store_state WHERE id = 'default';
    GET DIAGNOSTICS v_deleted_default_state = ROW_COUNT;
  END IF;

  SELECT pg_database_size(current_database()) INTO v_db_bytes_after;

  RETURN jsonb_build_object(
    'deleted_shift_logs', v_deleted_shift_logs,
    'deleted_orders', v_deleted_orders,
    'deleted_inventory_transactions', v_deleted_inv_tx,
    'deleted_warehouse_transfers', v_deleted_transfers,
    'deleted_journal_entries', v_deleted_journals,
    'deleted_studio_history', v_deleted_studio,
    'deleted_order_feedback', v_deleted_feedback,
    'deleted_default_state_row', v_deleted_default_state,
    'total_deleted', (
      v_deleted_shift_logs + v_deleted_orders + v_deleted_inv_tx +
      v_deleted_transfers + v_deleted_journals + v_deleted_studio +
      v_deleted_feedback + v_deleted_default_state
    ),
    'database_mb_after', ROUND((v_db_bytes_after::numeric / 1048576.0), 2)
  );
END $$;

REVOKE ALL ON FUNCTION public.admin_purge_old_database_data(timestamptz, boolean, boolean, boolean, boolean, boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_purge_old_database_data(timestamptz, boolean, boolean, boolean, boolean, boolean, boolean) TO authenticated;

-- STEP 5: Refresh planner statistics (transaction-safe for Supabase migrations)
-- Note: To physically shrink dead tuples on disk immediately, run VACUUM (FULL, ANALYZE)
-- as a standalone command in Supabase SQL Editor.
ANALYZE;
