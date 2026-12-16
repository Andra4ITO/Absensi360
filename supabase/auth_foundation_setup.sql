-- ==============================================================
-- auth_foundation_setup.sql
-- Minimal foundation for Supabase Auth (Absensi360)
-- Creates enums, profiles table, helper functions, triggers, and RLS.
-- ==============================================================

BEGIN;

-- --------------------------------------------------------------
-- 1. ENUM types for role and status
-- --------------------------------------------------------------
CREATE TYPE user_role AS ENUM ('admin','guru','siswa');
CREATE TYPE user_status AS ENUM ('aktif','nonaktif');

-- --------------------------------------------------------------
-- 2. Table public.profiles
-- --------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id          uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role        user_role    NOT NULL DEFAULT 'siswa',
  nama        text         NOT NULL,
  nis         text UNIQUE,
  kelas       text,
  jurusan     text,
  subject_ids text[]       DEFAULT '{}',
  status      user_status  NOT NULL DEFAULT 'aktif',
  photo_url   text,
  created_at  timestamptz  NOT NULL DEFAULT now(),
  updated_at  timestamptz  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles (role);
CREATE INDEX IF NOT EXISTS idx_profiles_nis  ON public.profiles (nis);

-- --------------------------------------------------------------
-- 3. Helper functions
-- --------------------------------------------------------------

-- 3.1 current_uid()
CREATE OR REPLACE FUNCTION public.current_uid()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT auth.uid();
$$;

-- 3.2 current_role()
CREATE OR REPLACE FUNCTION public.current_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role::text FROM public.profiles WHERE id = auth.uid();
$$;

-- 3.3 is_admin() – clean version (no current_user = 'postgres')
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (current_setting('request.jwt.claim.role', true) = 'service_role')
    OR (auth.role() = 'service_role')
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    ),
    FALSE
  );
$$;

-- 3.4 is_guru() (optional helper)
CREATE OR REPLACE FUNCTION public.is_guru()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT role FROM public.profiles WHERE id = auth.uid()) = 'guru',
    FALSE
  );
$$;

-- 3.5 touch_updated_at() – keep updated_at fresh
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- 3.6 protect_profile_fields() – block non‑admin changes to role, status, nis
CREATE OR REPLACE FUNCTION public.protect_profile_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    NEW.role   := OLD.role;
    NEW.status := OLD.status;
    NEW.nis    := OLD.nis;
  END IF;
  RETURN NEW;
END;
$$;

-- 3.7 handle_new_user() – every new Auth user gets a profile with role 'siswa'
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role user_role := 'siswa';
BEGIN
  -- All newly created Auth users receive the default role 'siswa'.
  INSERT INTO public.profiles (
    id, role, nama, nis
  ) VALUES (
    new.id,
    v_role,
    coalesce(new.raw_user_meta_data->>'nama', split_part(new.email,'@',1)),
    nullif(new.raw_user_meta_data->>'nis','')
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

-- 3.8 bootstrap_first_admin() – promote the first user to admin (owner‑only)
-- This function must be executed manually by the project owner via SQL editor.
CREATE OR REPLACE FUNCTION public.bootstrap_first_admin(p_uid uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  admin_cnt int;
BEGIN
  -- Acquire a transaction‑level advisory lock to avoid concurrent bootstraps
  PERFORM pg_advisory_xact_lock(hashtext('bootstrap_first_admin'));

  SELECT COUNT(*) INTO admin_cnt FROM public.profiles WHERE role = 'admin';
  IF admin_cnt > 0 THEN
    RAISE EXCEPTION 'An admin already exists – bootstrap aborted.';
  END IF;

  -- Temporarily disable the protection trigger so the role can be changed safely
  ALTER TABLE public.profiles DISABLE TRIGGER trg_protect_profile_fields;
  UPDATE public.profiles
  SET role = 'admin'
  WHERE id = p_uid;
  ALTER TABLE public.profiles ENABLE TRIGGER trg_protect_profile_fields;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profile % not found – cannot promote to admin.', p_uid;
  END IF;
END;
$$;

-- --------------------------------------------------------------
-- 4. Triggers
-- --------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_profiles_touch ON public.profiles;
CREATE TRIGGER trg_profiles_touch
BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_protect_profile_fields ON public.profiles;
CREATE TRIGGER trg_protect_profile_fields
BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.protect_profile_fields();

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- --------------------------------------------------------------
-- 5. Row Level Security (RLS)
-- --------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- 5.1 SELECT – owner or admin (service_role) can read any row
DROP POLICY IF EXISTS p_profiles_select ON public.profiles;
CREATE POLICY p_profiles_select ON public.profiles
FOR SELECT
USING ( id = auth.uid() OR public.is_admin() );

-- 5.2 UPDATE – normal users may update only their own row (protected fields stay unchanged)
DROP POLICY IF EXISTS p_profiles_update_self ON public.profiles;
CREATE POLICY p_profiles_update_self ON public.profiles
FOR UPDATE
USING ( id = auth.uid() )
WITH CHECK ( id = auth.uid() );

-- 5.3 INSERT – only admin (or service_role) may insert new profiles
DROP POLICY IF EXISTS p_profiles_insert_admin ON public.profiles;
CREATE POLICY p_profiles_insert_admin ON public.profiles
FOR INSERT
WITH CHECK ( public.is_admin() );

-- 5.4 UPDATE – admin may update any profile (trigger still protects role/status/nis)
DROP POLICY IF EXISTS p_profiles_update_admin ON public.profiles;
CREATE POLICY p_profiles_update_admin ON public.profiles
FOR UPDATE
USING ( public.is_admin() )
WITH CHECK ( public.is_admin() );

-- No DELETE policy – deletion is performed manually by the owner if needed.

-- --------------------------------------------------------------
-- Ensure bootstrap_first_admin() is only executable by the database owner (via SQL editor)
REVOKE EXECUTE ON FUNCTION public.bootstrap_first_admin(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.bootstrap_first_admin(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.bootstrap_first_admin(uuid) FROM authenticated;

-- --------------------------------------------------------------
GRANT EXECUTE ON FUNCTION public.current_uid() TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_guru() TO authenticated;

COMMIT;
