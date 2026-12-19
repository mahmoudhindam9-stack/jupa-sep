CREATE OR REPLACE FUNCTION public.keep_archived_treasury_accounts_inactive()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_archived_account_codes text[] := ARRAY[]::text[];
BEGIN
  IF NEW.id IS DISTINCT FROM 'global_erp_state' THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(array_agg(DISTINCT archived.account_code), ARRAY[]::text[])
    INTO v_archived_account_codes
  FROM (
    SELECT NULLIF(treasury_row.value->>'account_code', '') AS account_code
    FROM jsonb_array_elements(COALESCE(NEW.state->'treasuries', '[]'::jsonb)) AS treasury_row(value)
    WHERE COALESCE(treasury_row.value->>'deleted', 'false') = 'true'
  ) AS archived
  WHERE archived.account_code IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM jsonb_array_elements(COALESCE(NEW.state->'treasuries', '[]'::jsonb)) AS active_row(value)
      WHERE active_row.value->>'account_code' = archived.account_code
        AND COALESCE(active_row.value->>'deleted', 'false') <> 'true'
    );

  IF jsonb_typeof(NEW.state->'accounts') = 'array' THEN
    NEW.state := jsonb_set(
      NEW.state,
      '{accounts}',
      (
        SELECT COALESCE(
          jsonb_agg(
            CASE
              WHEN account_row.value->>'code' = ANY(v_archived_account_codes)
                THEN jsonb_set(account_row.value, '{status}', '"inactive"'::jsonb, true)
              ELSE account_row.value
            END
            ORDER BY account_row.ordinality
          ),
          '[]'::jsonb
        )
        FROM jsonb_array_elements(NEW.state->'accounts')
          WITH ORDINALITY AS account_row(value, ordinality)
      ),
      true
    );
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS zz_enforce_archived_treasury_accounts_inactive
  ON public.erp_store_state;

CREATE TRIGGER zz_enforce_archived_treasury_accounts_inactive
BEFORE INSERT OR UPDATE OF state
ON public.erp_store_state
FOR EACH ROW
EXECUTE FUNCTION public.keep_archived_treasury_accounts_inactive();

COMMENT ON FUNCTION public.keep_archived_treasury_accounts_inactive()
IS 'Keeps chart-of-accounts rows linked only to deleted/archived treasuries inactive without deleting ledger balances or historical references.';