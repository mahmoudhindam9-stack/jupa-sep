-- Prevent newly created or newly renumbered vouchers from reusing an existing reference.
-- Pre-existing collisions remain unchanged so previously printed vouchers and audit logs
-- continue to match their original paper documents.

CREATE OR REPLACE FUNCTION public.guard_new_global_erp_voucher_reference()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_duplicate_reference text := NULL;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.id IS DISTINCT FROM 'global_erp_state' THEN
      RETURN NEW;
    END IF;

    SELECT lower(btrim(COALESCE(v->>'reference_number', v->>'reference', '')))
      INTO v_duplicate_reference
    FROM jsonb_array_elements(
      CASE WHEN jsonb_typeof(NEW.state->'vouchers') = 'array'
        THEN NEW.state->'vouchers' ELSE '[]'::jsonb END
    ) AS vouchers(v)
    WHERE btrim(COALESCE(v->>'reference_number', v->>'reference', '')) <> ''
    GROUP BY lower(btrim(COALESCE(v->>'reference_number', v->>'reference', '')))
    HAVING COUNT(*) > 1
    LIMIT 1;
  ELSE
    IF OLD.id IS DISTINCT FROM 'global_erp_state'
       OR NEW.state IS NOT DISTINCT FROM OLD.state
       OR NEW.state->'vouchers' IS NOT DISTINCT FROM OLD.state->'vouchers' THEN
      RETURN NEW;
    END IF;

    WITH old_vouchers AS (
      SELECT
        v->>'id' AS id,
        lower(btrim(COALESCE(v->>'reference_number', v->>'reference', ''))) AS reference
      FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(OLD.state->'vouchers') = 'array'
          THEN OLD.state->'vouchers' ELSE '[]'::jsonb END
      ) AS old_rows(v)
    ),
    new_vouchers AS (
      SELECT
        v->>'id' AS id,
        lower(btrim(COALESCE(v->>'reference_number', v->>'reference', ''))) AS reference
      FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(NEW.state->'vouchers') = 'array'
          THEN NEW.state->'vouchers' ELSE '[]'::jsonb END
      ) AS new_rows(v)
    ),
    changed_references AS (
      SELECT n.id, n.reference
      FROM new_vouchers n
      LEFT JOIN old_vouchers o ON o.id = n.id
      WHERE n.reference <> ''
        AND (o.id IS NULL OR o.reference IS DISTINCT FROM n.reference)
    )
    SELECT changed.reference
      INTO v_duplicate_reference
    FROM changed_references changed
    WHERE EXISTS (
      SELECT 1
      FROM new_vouchers other
      WHERE other.reference = changed.reference
        AND other.id IS DISTINCT FROM changed.id
    )
    LIMIT 1;
  END IF;

  IF v_duplicate_reference IS NOT NULL THEN
    RAISE EXCEPTION 'ERP_DUPLICATE_VOUCHER_REFERENCE: %', v_duplicate_reference
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS zz_guard_new_global_erp_voucher_reference
  ON public.erp_store_state;

CREATE TRIGGER zz_guard_new_global_erp_voucher_reference
BEFORE INSERT OR UPDATE OF state ON public.erp_store_state
FOR EACH ROW
EXECUTE FUNCTION public.guard_new_global_erp_voucher_reference();
