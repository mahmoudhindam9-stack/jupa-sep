-- =============================================================================
-- Production Go-Live Reset & Real-Time Sync Migration (2026-12-06)
-- 1. Clears all pre-production transactions, open shifts, and current orders
--    while preserving menu_items, menu_categories, inventory, and profiles.
-- 2. Resets dining tables to 'available'.
-- 3. Aligns employee_code on the single current admin profile for HR linking.
-- 4. Enables Realtime publication & admin delete policies for clean cloud sync.
-- =============================================================================
BEGIN;

-- 1. Ensure erp_store_state table exists with full authenticated sync privileges
CREATE TABLE IF NOT EXISTS public.erp_store_state (
  id text PRIMARY KEY,
  state jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid NULL
);

ALTER TABLE IF EXISTS public.erp_store_state ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF to_regclass('public.erp_store_state') IS NOT NULL THEN
    REVOKE ALL ON TABLE public.erp_store_state FROM anon;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.erp_store_state TO authenticated;

    DROP POLICY IF EXISTS "erp_store_state_authenticated_delete" ON public.erp_store_state;
    CREATE POLICY "erp_store_state_authenticated_delete"
      ON public.erp_store_state
      FOR DELETE
      TO authenticated
      USING (
        EXISTS (
          SELECT 1
          FROM public.profiles p
          WHERE p.id = auth.uid()
            AND LOWER(COALESCE(p.role::text, '')) IN ('admin', 'super_admin')
        )
      );
  END IF;

  -- Allow admin/super_admin to delete shift_audit_logs during Go-Live / administrative resets
  IF to_regclass('public.shift_audit_logs') IS NOT NULL THEN
    GRANT DELETE ON TABLE public.shift_audit_logs TO authenticated;
    DROP POLICY IF EXISTS "shift_audit_logs_admin_delete" ON public.shift_audit_logs;
    CREATE POLICY "shift_audit_logs_admin_delete"
      ON public.shift_audit_logs
      FOR DELETE
      TO authenticated
      USING (
        EXISTS (
          SELECT 1
          FROM public.profiles p
          WHERE p.id = auth.uid()
            AND LOWER(COALESCE(p.role::text, '')) IN ('admin', 'super_admin')
        )
      );
  END IF;

  -- Allow admin/super_admin to delete inventory_transactions during Go-Live / administrative resets
  IF to_regclass('public.inventory_transactions') IS NOT NULL THEN
    GRANT DELETE ON TABLE public.inventory_transactions TO authenticated;
    DROP POLICY IF EXISTS "inventory_transactions_admin_delete" ON public.inventory_transactions;
    CREATE POLICY "inventory_transactions_admin_delete"
      ON public.inventory_transactions
      FOR DELETE
      TO authenticated
      USING (
        EXISTS (
          SELECT 1
          FROM public.profiles p
          WHERE p.id = auth.uid()
            AND LOWER(COALESCE(p.role::text, '')) IN ('admin', 'super_admin')
        )
      );
  END IF;
END $$;

-- 2. Ensure Realtime publication includes all core live-sync tables
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'erp_store_state',
    'orders',
    'tables',
    'profiles',
    'shift_audit_logs',
    'menu_items',
    'inventory',
    'inventory_transactions'
  ]
  LOOP
    IF to_regclass('public.' || tbl) IS NOT NULL THEN
      BEGIN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
      EXCEPTION
        WHEN duplicate_object THEN NULL;
        WHEN undefined_object THEN NULL;
      END;
    END IF;
  END LOOP;
END $$;

-- 3. Wipe pre-production orders, shifts, stock movements, and stale ERP snapshots
--    (Preserves menu_items, menu_categories, inventory items, warehouses, and profiles)
DO $$
BEGIN
  IF to_regclass('public.orders') IS NOT NULL THEN
    DELETE FROM public.orders;
  END IF;

  IF to_regclass('public.shift_audit_logs') IS NOT NULL THEN
    DELETE FROM public.shift_audit_logs;
  END IF;

  IF to_regclass('public.inventory_transactions') IS NOT NULL THEN
    DELETE FROM public.inventory_transactions;
  END IF;

  IF to_regclass('public.tables') IS NOT NULL THEN
    UPDATE public.tables SET status = 'available' WHERE status IS DISTINCT FROM 'available';
  END IF;

  IF to_regclass('public.erp_store_state') IS NOT NULL THEN
    DELETE FROM public.erp_store_state
    WHERE id IN ('global_erp_state', 'default', 'users_directory_v1', 'production_golive_reset_2026_12_06');
  END IF;

  -- Align employee_code = '1000' on the single current profile (if missing) to link with Mahmoud Hendam (25,000 EGP)
  IF to_regclass('public.profiles') IS NOT NULL THEN
    IF EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'profiles'
        AND column_name = 'employee_code'
    ) THEN
      UPDATE public.profiles
      SET employee_code = '1000'
      WHERE (employee_code IS NULL OR TRIM(employee_code) = '')
        AND (
          LOWER(COALESCE(email, '')) LIKE '%mahmoud%'
          OR (SELECT COUNT(*) FROM public.profiles) = 1
        );
    END IF;
  END IF;
END $$;

COMMIT;
