-- ==============================================================================
-- Absensi360 — Tahap 1: Penugasan Guru dan Wali Kelas
-- File migrasi lokal (BELUM dijalankan ke Supabase produksi).
--
-- Tujuan:
--   1. Menambahkan kolom relasi public.kelas.wali_kelas_id -> public.profiles(id).
--   2. Menjamin 1 kelas maksimal 1 wali kelas aktif (kolom tunggal + validasi).
--   3. Menjamin 1 guru maksimal 1 kelas wali aktif (partial unique index).
--   4. Validasi server-side bahwa wali kelas harus role='guru' dan status='aktif'.
--   5. Menyediakan RPC SECURITY DEFINER assign_wali_kelas() & get_my_wali_kelas().
--   6. Mempertahankan seluruh data lama (wali_kelas_id default NULL), RLS,
--      presensi QR, GPS, dan akun yang sudah ada.
-- ==============================================================================

BEGIN;

-- 1. Tambah kolom wali_kelas_id pada public.kelas (opsional/nullable untuk data lama)
ALTER TABLE public.kelas
  ADD COLUMN IF NOT EXISTS wali_kelas_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

-- Satu guru maksimal menjadi wali kelas untuk satu kelas aktif
CREATE UNIQUE INDEX IF NOT EXISTS idx_kelas_wali_unique
  ON public.kelas (wali_kelas_id)
  WHERE wali_kelas_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_kelas_wali_lookup
  ON public.kelas (wali_kelas_id);

-- 2. Trigger validasi penugasan wali kelas di public.kelas
CREATE OR REPLACE FUNCTION public.validate_kelas_wali_kelas()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_target          public.profiles%ROWTYPE;
  v_old_target      public.profiles%ROWTYPE;
  v_caller_uid      uuid := auth.uid();
  v_jwt_role        text := LOWER(TRIM(COALESCE(auth.role(), '')));
  v_is_active_admin boolean := false;
  v_is_internal_db  boolean := false;
  v_is_fk_cleanup   boolean := false;
  v_is_sync_cleanup boolean := false;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.wali_kelas_id IS NOT DISTINCT FROM OLD.wali_kelas_id THEN
    RETURN NEW;
  END IF;

  IF v_caller_uid IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = v_caller_uid
        AND LOWER(TRIM(COALESCE(p.role::text, ''))) = 'admin'
        AND LOWER(TRIM(COALESCE(p.status::text, ''))) = 'aktif'
    ) INTO v_is_active_admin;
  END IF;

  -- Operasi internal backend / SQL Editor / GoTrue tanpa sesi JWT klien anon/authenticated.
  -- Menggunakan session_user (bukan current_user) karena fungsi berjalan dengan SECURITY DEFINER.
  v_is_internal_db := (v_jwt_role = 'service_role')
    OR (
      v_caller_uid IS NULL
      AND v_jwt_role NOT IN ('anon', 'authenticated')
      AND session_user IN ('postgres', 'supabase_admin', 'supabase_auth_admin')
    );

  -- H-1: Pembersihan ke NULL yang sah dari FK ON DELETE SET NULL atau trigger penonaktifan guru
  IF TG_OP = 'UPDATE' AND NEW.wali_kelas_id IS NULL AND OLD.wali_kelas_id IS NOT NULL THEN
    SELECT * INTO v_old_target FROM public.profiles WHERE id = OLD.wali_kelas_id;
    IF NOT FOUND THEN
      -- Baris profil guru sudah terhapus -> pembersihan FK ON DELETE SET NULL
      v_is_fk_cleanup := true;
    ELSIF pg_trigger_depth() > 1
       AND (
         LOWER(TRIM(COALESCE(v_old_target.role::text, ''))) <> 'guru'
         OR LOWER(TRIM(COALESCE(v_old_target.status::text, ''))) <> 'aktif'
       ) THEN
      -- Dipicu trigger AFTER UPDATE OF role, status (trg_sync_wali_kelas_on_profile) saat guru nonaktif/ganti role
      v_is_sync_cleanup := true;
    END IF;
  END IF;

  -- Hanya Admin aktif, backend internal, atau pembersihan FK/trigger guru nonaktif yang boleh mengubah wali_kelas_id
  IF NOT (v_is_active_admin OR v_is_internal_db OR v_is_fk_cleanup OR v_is_sync_cleanup) THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Admin aktif yang dapat mengatur wali kelas.';
  END IF;

  IF NEW.wali_kelas_id IS NOT NULL THEN
    SELECT * INTO v_target FROM public.profiles WHERE id = NEW.wali_kelas_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Profil guru tidak ditemukan.';
    END IF;
    IF LOWER(TRIM(COALESCE(v_target.role::text, ''))) <> 'guru' THEN
      RAISE EXCEPTION 'Penugasan ditolak: wali kelas hanya boleh berasal dari akun Guru.';
    END IF;
    IF LOWER(TRIM(COALESCE(v_target.status::text, ''))) <> 'aktif' THEN
      RAISE EXCEPTION 'Penugasan ditolak: guru berstatus nonaktif tidak dapat menjadi wali kelas.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_kelas_wali_kelas ON public.kelas;
CREATE TRIGGER trg_validate_kelas_wali_kelas
  BEFORE INSERT OR UPDATE OF wali_kelas_id ON public.kelas
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_kelas_wali_kelas();

-- 3. Otomatis lepas penugasan wali kelas bila akun guru dinonaktifkan atau berubah role
CREATE OR REPLACE FUNCTION public.sync_wali_kelas_on_profile_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF LOWER(TRIM(COALESCE(NEW.role::text, ''))) <> 'guru'
     OR LOWER(TRIM(COALESCE(NEW.status::text, ''))) <> 'aktif' THEN
    UPDATE public.kelas
    SET wali_kelas_id = NULL
    WHERE wali_kelas_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_wali_kelas_on_profile ON public.profiles;
CREATE TRIGGER trg_sync_wali_kelas_on_profile
  AFTER UPDATE OF role, status ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_wali_kelas_on_profile_change();

-- 4. RPC Admin: Tetapkan / Pindah / Lepas Wali Kelas
CREATE OR REPLACE FUNCTION public.assign_wali_kelas(
  p_guru_id uuid,
  p_kelas_id text DEFAULT NULL,
  p_pindah boolean DEFAULT false
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_uid   uuid := auth.uid();
  v_caller       public.profiles%ROWTYPE;
  v_guru         public.profiles%ROWTYPE;
  v_target       public.kelas%ROWTYPE;
  v_prev         public.kelas%ROWTYPE;
  v_other_nama   text;
  v_target_clean text := NULLIF(TRIM(COALESCE(p_kelas_id, '')), '');
BEGIN
  -- M-1: Verifikasi langsung dari auth.uid() bahwa pemanggil memiliki role='admin' DAN status='aktif'
  IF v_caller_uid IS NULL THEN
    RAISE EXCEPTION 'Akses ditolak: sesi login tidak valid.';
  END IF;

  SELECT * INTO v_caller FROM public.profiles WHERE id = v_caller_uid;
  IF NOT FOUND
     OR LOWER(TRIM(COALESCE(v_caller.role::text, ''))) <> 'admin'
     OR LOWER(TRIM(COALESCE(v_caller.status::text, ''))) <> 'aktif' THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Admin aktif yang dapat mengatur penugasan wali kelas.';
  END IF;

  IF p_guru_id IS NULL THEN
    RAISE EXCEPTION 'ID guru wajib diisi.';
  END IF;

  SELECT * INTO v_guru FROM public.profiles WHERE id = p_guru_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Data guru tidak ditemukan.';
  END IF;
  IF LOWER(TRIM(COALESCE(v_guru.role::text, ''))) <> 'guru' THEN
    RAISE EXCEPTION 'Hanya akun dengan role Guru yang dapat ditugaskan sebagai wali kelas.';
  END IF;

  -- Lepas penugasan (ubah menjadi Guru Mapel Biasa)
  IF v_target_clean IS NULL THEN
    UPDATE public.kelas
    SET wali_kelas_id = NULL
    WHERE wali_kelas_id = p_guru_id;

    RETURN json_build_object('ok', true, 'is_wali_kelas', false, 'kelas', NULL);
  END IF;

  IF LOWER(TRIM(COALESCE(v_guru.status::text, ''))) <> 'aktif' THEN
    RAISE EXCEPTION 'Guru berstatus nonaktif tidak dapat ditugaskan sebagai wali kelas.';
  END IF;

  -- L-1: Kunci semua baris kelas terkait (tujuan dan kelas lama guru) dalam urutan id konsisten untuk mencegah deadlock
  PERFORM 1
  FROM public.kelas
  WHERE id = v_target_clean OR wali_kelas_id = p_guru_id
  ORDER BY id ASC
  FOR UPDATE;

  SELECT * INTO v_target FROM public.kelas WHERE id = v_target_clean;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Kelas yang dipilih tidak ditemukan.';
  END IF;

  -- Cegah 2 wali kelas aktif pada 1 kelas yang sama
  IF v_target.wali_kelas_id IS NOT NULL AND v_target.wali_kelas_id <> p_guru_id THEN
    SELECT nama INTO v_other_nama FROM public.profiles WHERE id = v_target.wali_kelas_id;
    RAISE EXCEPTION 'Kelas % sudah memiliki wali kelas aktif (%). Lepas wali kelas sebelumnya terlebih dahulu.',
      v_target.nama, COALESCE(v_other_nama, 'Guru lain');
  END IF;

  -- Cek apakah guru sudah memegang kelas lain
  SELECT * INTO v_prev
  FROM public.kelas
  WHERE wali_kelas_id = p_guru_id
    AND id <> v_target_clean;

  IF FOUND THEN
    IF NOT COALESCE(p_pindah, false) THEN
      RAISE EXCEPTION 'Guru % sudah menjadi wali kelas di kelas %. Satu guru maksimal mengampu satu kelas.',
        v_guru.nama, v_prev.nama;
    END IF;
    UPDATE public.kelas SET wali_kelas_id = NULL WHERE id = v_prev.id;
  END IF;

  UPDATE public.kelas
  SET wali_kelas_id = p_guru_id
  WHERE id = v_target_clean
  RETURNING * INTO v_target;

  RETURN json_build_object(
    'ok', true,
    'is_wali_kelas', true,
    'kelas', json_build_object(
      'id', v_target.id,
      'nama', v_target.nama,
      'tingkat', v_target.tingkat,
      'jurusan', v_target.jurusan,
      'rombel', v_target.rombel,
      'wali_kelas_id', v_target.wali_kelas_id
    )
  );
END;
$$;

-- 5. RPC Guru: Ambil identitas kelas perwalian milik akun yang sedang login
CREATE OR REPLACE FUNCTION public.get_my_wali_kelas()
RETURNS json
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid     uuid := auth.uid();
  v_profile public.profiles%ROWTYPE;
  v_kelas   public.kelas%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RETURN json_build_object('ok', false, 'is_wali_kelas', false, 'kelas', NULL);
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND
     OR LOWER(TRIM(COALESCE(v_profile.role::text, ''))) <> 'guru'
     OR LOWER(TRIM(COALESCE(v_profile.status::text, ''))) <> 'aktif' THEN
    RETURN json_build_object('ok', true, 'is_wali_kelas', false, 'kelas', NULL);
  END IF;

  SELECT * INTO v_kelas
  FROM public.kelas
  WHERE wali_kelas_id = v_uid
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN json_build_object('ok', true, 'is_wali_kelas', false, 'kelas', NULL);
  END IF;

  RETURN json_build_object(
    'ok', true,
    'is_wali_kelas', true,
    'kelas', json_build_object(
      'id', v_kelas.id,
      'nama', v_kelas.nama,
      'tingkat', v_kelas.tingkat,
      'jurusan', v_kelas.jurusan,
      'rombel', v_kelas.rombel,
      'wali_kelas_id', v_kelas.wali_kelas_id
    )
  );
END;
$$;

-- 6. Pembatasan hak eksekusi fungsi
REVOKE ALL ON FUNCTION public.validate_kelas_wali_kelas() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sync_wali_kelas_on_profile_change() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.assign_wali_kelas(uuid, text, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_my_wali_kelas() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.assign_wali_kelas(uuid, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_wali_kelas() TO authenticated;

COMMIT;
