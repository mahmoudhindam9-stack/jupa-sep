-- Route managed profile email mirrors through a narrowly-scoped SECURITY DEFINER RPC.
-- Direct table writes remain revoked from PUBLIC, anon, and authenticated.
BEGIN;

CREATE OR REPLACE FUNCTION public.update_managed_user_profile_email(
  p_user_id uuid,
  p_email text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $update_managed_profile_email$
DECLARE
  v_email text := lower(trim(COALESCE(p_email, '')));
  v_profile jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'NOT_AUTHORIZED: a signed-in Supabase user is required.';
  END IF;

  IF p_user_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023',
      MESSAGE = 'USER_ID_REQUIRED: a valid Supabase Auth UUID is required.';
  END IF;

  IF p_user_id <> auth.uid() AND NOT public.current_user_can_manage_profiles() THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'NOT_AUTHORIZED: you may only update your own email or manage users with the required permission.';
  END IF;

  IF v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]{2,}$'
     OR length(v_email) > 254 THEN
    RAISE EXCEPTION USING ERRCODE = '22023',
      MESSAGE = 'EMAIL_INVALID: enter a valid email address.';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM public.profiles p
     WHERE p.id <> p_user_id
       AND lower(trim(COALESCE(p.email, ''))) = v_email
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23505',
      MESSAGE = 'EMAIL_ALREADY_EXISTS: this email is already linked to another user profile.';
  END IF;

  UPDATE public.profiles AS target
     SET email = v_email,
         updated_at = now()
   WHERE target.id = p_user_id
  RETURNING to_jsonb(target) INTO v_profile;

  IF v_profile IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023',
      MESSAGE = 'PROFILE_NOT_FOUND: the requested user profile does not exist.';
  END IF;

  RETURN v_profile;
END;
$update_managed_profile_email$;

REVOKE ALL ON FUNCTION public.update_managed_user_profile_email(UUID, TEXT)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_managed_user_profile_email(UUID, TEXT)
  TO authenticated;

COMMIT;
