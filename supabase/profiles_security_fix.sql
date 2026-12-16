-- ------------------------------------------------------------
-- profiles_security_fix.sql
-- Safe replacement of is_admin() and RLS policies for public.profiles
-- ------------------------------------------------------------

-- 1. Replace public.is_admin() with secure version (no current_user check)
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    /* service‑role via JWT claim */
    (current_setting('request.jwt.claim.role', true) = 'service_role')
    OR
    /* service‑role via supabase.auth extension */
    (auth.role() = 'service_role')
    OR
    /* normal user whose profile.role = 'admin' */
    EXISTS (
      SELECT 1
      FROM   public.profiles p
      WHERE  p.id = auth.uid()
        AND  p.role = 'admin'
    ),
    FALSE
  );
$$;

-- 2. Drop existing RLS policies on public.profiles
DROP POLICY IF EXISTS p_profiles_select      ON public.profiles;
DROP POLICY IF EXISTS p_profiles_update_self ON public.profiles;
DROP POLICY IF EXISTS p_profiles_admin_all   ON public.profiles;

-- 3. Re‑create SELECT policy (owner or admin)
CREATE POLICY p_profiles_select ON public.profiles
FOR SELECT
USING ( id = auth.uid() OR public.is_admin() );

-- 4. UPDATE policy for normal users (owner only)
CREATE POLICY p_profiles_update_self ON public.profiles
FOR UPDATE
USING ( id = auth.uid() )
WITH CHECK ( id = auth.uid() );

-- 5. UPDATE policy for admins (or service‑role)
CREATE POLICY p_profiles_update_admin ON public.profiles
FOR UPDATE
USING ( public.is_admin() )
WITH CHECK ( public.is_admin() );

-- 6. Trigger and helper function remain unchanged; they are already present:
--   trg_protect_profile_fields  (BEFORE UPDATE ON public.profiles)
--   public.protect_profile_fields() – checks public.is_admin() before allowing changes to role, status, nis.
-- No modifications are required here.

COMMIT;
