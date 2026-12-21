-- Voucher paper numbers are assigned offline by independent app installations.
-- A reference_number collision must never reject an otherwise valid voucher delta.
-- Vouchers are identified by their immutable device-scoped id/internal_code instead.

DROP TRIGGER IF EXISTS zz_guard_new_global_erp_voucher_reference
  ON public.erp_store_state;

DROP FUNCTION IF EXISTS public.guard_new_global_erp_voucher_reference();
