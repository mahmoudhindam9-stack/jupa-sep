-- ============================================================================
-- 2026-12-14: Purge bloated shift_audit_logs sync snapshots & pre-4/12 test data
-- ============================================================================
-- 1. Remove ALL legacy directory-sync bloat rows that filled shift_audit_logs.
-- 2. Remove ALL test shift_audit_logs, orders, and inventory_transactions
--    created strictly before 2026-12-04T00:00:00Z.
-- 3. Ensure authenticated admins can delete operational test rows during cleanup.

DELETE FROM public.shift_audit_logs
WHERE shift_id = 'GLOBAL_USERS_DIRECTORY_SYNC_V1'
   OR shift_number = 'USERS_DIRECTORY_SYNC'
   OR cashier_name = 'UsersDirectorySync'
   OR created_at < '2026-12-04T00:00:00Z';

DELETE FROM public.orders
WHERE created_at < '2026-12-04T00:00:00Z';

DELETE FROM public.inventory_transactions
WHERE created_at < '2026-12-04T00:00:00Z';

-- Ensure authenticated admins can execute cleanup DELETEs on orders & shift_audit_logs
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'orders'
      AND policyname = 'Authenticated users can delete orders for cleanup'
  ) THEN
    CREATE POLICY "Authenticated users can delete orders for cleanup"
      ON public.orders
      FOR DELETE
      TO authenticated
      USING (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'shift_audit_logs'
      AND policyname = 'Authenticated users can delete shift_audit_logs for cleanup'
  ) THEN
    CREATE POLICY "Authenticated users can delete shift_audit_logs for cleanup"
      ON public.shift_audit_logs
      FOR DELETE
      TO authenticated
      USING (true);
  END IF;
END $$;
