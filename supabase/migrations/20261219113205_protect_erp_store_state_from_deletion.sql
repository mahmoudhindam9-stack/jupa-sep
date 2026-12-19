-- Production ERP snapshots are recovery anchors, not disposable cache rows.
-- Block hard-delete of every ERP state row (global, legacy, user-directory, and reset markers).
-- The application now preserves these rows; this guard also protects against old clients.
BEGIN;

CREATE OR REPLACE FUNCTION backup_private.prevent_erp_store_state_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
BEGIN
  RAISE EXCEPTION
    'ERP_STORE_STATE_DELETE_BLOCKED: production ERP snapshots and recovery markers are retained'
    USING ERRCODE = '55000';
END;
$$;

REVOKE ALL ON FUNCTION backup_private.prevent_erp_store_state_delete() FROM PUBLIC;
REVOKE ALL ON FUNCTION backup_private.prevent_erp_store_state_delete() FROM anon;
REVOKE ALL ON FUNCTION backup_private.prevent_erp_store_state_delete() FROM authenticated;

DROP TRIGGER IF EXISTS protect_erp_store_state_delete ON public.erp_store_state;
CREATE TRIGGER protect_erp_store_state_delete
  BEFORE DELETE ON public.erp_store_state
  FOR EACH ROW
  EXECUTE FUNCTION backup_private.prevent_erp_store_state_delete();

COMMIT;
