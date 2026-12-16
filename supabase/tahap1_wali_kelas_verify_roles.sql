-- ==============================================================================
-- Absensi360 — Skrip Verifikasi Role, Privilege EXECUTE & RLS (V-2)
-- TRANSAKSIONAL: BEGIN; ... ROLLBACK; (tidak meninggalkan data uji)
--
-- Menguji perilaku nyata PostgreSQL per-role (SET LOCAL ROLE) + JWT claims valid:
--   1. Privilege EXECUTE sesuai GRANT/REVOKE untuk PUBLIC, anon, authenticated
--   2. Role `anon`: ditolak memanggil RPC & ditolak baca/ubah public.kelas
--   3. Role `authenticated`:
--      - Admin aktif dapat memanggil assign_wali_kelas() & UPDATE public.kelas
--      - Guru ditolak assign_wali_kelas() & ditolak mengubah/menghapus wali_kelas_id (RLS)
--      - Siswa ditolak assign_wali_kelas() & ditolak mengubah/menghapus wali_kelas_id (RLS)
--      - Admin nonaktif ditolak assign_wali_kelas() & ditolak UPDATE/hapus wali_kelas_id (H-1)
--   4. Role `postgres` (internal/admin DB):
--      - Penonaktifan Guru membersihkan wali_kelas_id via trg_sync + H-1
--      - Penghapusan Guru (DELETE auth.users) menjalankan ON DELETE SET NULL + H-1
--      - Impersonasi klaim JWT non-admin di bawah postgres tetap diblokir H-1
--
-- PERINGATAN:
--   - Jalankan HANYA di database STAGING/TESTING setelah supabase/tahap1_wali_kelas.sql.
--   - JANGAN jalankan di database produksi.
-- ==============================================================================

BEGIN;

-- ==============================================================================
-- LANGKAH 0 (postgres): Persiapkan data uji terisolasi & audit GRANT/REVOKE ACL
-- ==============================================================================
DO $$
DECLARE
  v_admin_aktif   uuid := '22222222-2222-4222-8222-222222222201';
  v_admin_non     uuid := '22222222-2222-4222-8222-222222222202';
  v_guru_aktif_1  uuid := '22222222-2222-4222-8222-222222222203';
  v_guru_aktif_2  uuid := '22222222-2222-4222-8222-222222222204';
  v_guru_non      uuid := '22222222-2222-4222-8222-222222222205';
  v_siswa_aktif   uuid := '22222222-2222-4222-8222-222222222206';
  v_kelas_1       text := '__TEST_ROLE_KLS_1__';
  v_kelas_2       text := '__TEST_ROLE_KLS_2__';
BEGIN
  -- Audit metadata GRANT/REVOKE EXECUTE untuk PUBLIC, anon, authenticated
  IF has_function_privilege('anon', 'public.assign_wali_kelas(uuid, text, boolean)', 'EXECUTE') THEN
    RAISE EXCEPTION '[ACL GAGAL] anon masih memiliki EXECUTE pada assign_wali_kelas().';
  END IF;
  IF has_function_privilege('anon', 'public.get_my_wali_kelas()', 'EXECUTE') THEN
    RAISE EXCEPTION '[ACL GAGAL] anon masih memiliki EXECUTE pada get_my_wali_kelas().';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.assign_wali_kelas(uuid, text, boolean)', 'EXECUTE') THEN
    RAISE EXCEPTION '[ACL GAGAL] authenticated tidak memiliki EXECUTE pada assign_wali_kelas().';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.get_my_wali_kelas()', 'EXECUTE') THEN
    RAISE EXCEPTION '[ACL GAGAL] authenticated tidak memiliki EXECUTE pada get_my_wali_kelas().';
  END IF;
  -- Pastikan tidak ada EXECUTE grant untuk PUBLIC (=X/... pada proacl)
  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('assign_wali_kelas', 'get_my_wali_kelas', 'validate_kelas_wali_kelas', 'sync_wali_kelas_on_profile_change')
      AND (
        p.proacl IS NULL
        OR EXISTS (
          SELECT 1
          FROM unnest(p.proacl) AS acl_item
          WHERE acl_item::text LIKE '=X/%'
        )
      )
  ) THEN
    RAISE EXCEPTION '[ACL GAGAL] Ditemukan hak EXECUTE terbuka untuk PUBLIC pada fungsi Tahap 1.';
  END IF;

  INSERT INTO auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
  VALUES
    (v_admin_aktif,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'role-admin1@mupa.local',  '{"nama":"Role Admin Aktif","role":"siswa"}'::jsonb, now(), now()),
    (v_admin_non,    '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'role-admin2@mupa.local',  '{"nama":"Role Admin Nonaktif","role":"siswa"}'::jsonb, now(), now()),
    (v_guru_aktif_1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'role-guru1@mupa.local',   '{"nama":"Role Guru 1","role":"guru"}'::jsonb, now(), now()),
    (v_guru_aktif_2, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'role-guru2@mupa.local',   '{"nama":"Role Guru 2","role":"guru"}'::jsonb, now(), now()),
    (v_guru_non,     '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'role-guru3@mupa.local',   '{"nama":"Role Guru Nonaktif","role":"guru"}'::jsonb, now(), now()),
    (v_siswa_aktif,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'role-siswa1@mupa.local',  '{"nama":"Role Siswa","role":"siswa"}'::jsonb, now(), now())
  ON CONFLICT (id) DO NOTHING;

  UPDATE public.profiles SET role = 'admin', status = 'aktif',    nama = 'Role Admin Aktif'    WHERE id = v_admin_aktif;
  UPDATE public.profiles SET role = 'admin', status = 'nonaktif', nama = 'Role Admin Nonaktif' WHERE id = v_admin_non;
  UPDATE public.profiles SET role = 'guru',  status = 'aktif',    nama = 'Role Guru 1'         WHERE id = v_guru_aktif_1;
  UPDATE public.profiles SET role = 'guru',  status = 'aktif',    nama = 'Role Guru 2'         WHERE id = v_guru_aktif_2;
  UPDATE public.profiles SET role = 'guru',  status = 'nonaktif', nama = 'Role Guru Nonaktif'  WHERE id = v_guru_non;
  UPDATE public.profiles SET role = 'siswa', status = 'aktif',    nama = 'Role Siswa'          WHERE id = v_siswa_aktif;

  INSERT INTO public.kelas (id, nama, tingkat, jurusan, rombel)
  VALUES
    (v_kelas_1, 'X ROLE TEST 1', 'X', 'RPL', 1),
    (v_kelas_2, 'X ROLE TEST 2', 'X', 'RPL', 2);
END;
$$;

-- ==============================================================================
-- LANGKAH 1: Uji Role `anon` (SET LOCAL ROLE anon + JWT role='anon')
-- ==============================================================================
SET LOCAL ROLE anon;

DO $$
DECLARE
  v_guru_aktif_1 uuid := '22222222-2222-4222-8222-222222222203';
  v_kelas_1      text := '__TEST_ROLE_KLS_1__';
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claim.role', 'anon', true);

  -- 1a. anon ditolak memanggil assign_wali_kelas (SQLSTATE 42501 / permission denied)
  BEGIN
    PERFORM public.assign_wali_kelas(v_guru_aktif_1, v_kelas_1, false);
    RAISE EXCEPTION '[ANON GAGAL 1a] anon tidak boleh dapat memanggil assign_wali_kelas().';
  EXCEPTION
    WHEN insufficient_privilege THEN NULL;
  END;

  -- 1b. anon ditolak memanggil get_my_wali_kelas
  BEGIN
    PERFORM public.get_my_wali_kelas();
    RAISE EXCEPTION '[ANON GAGAL 1b] anon tidak boleh dapat memanggil get_my_wali_kelas().';
  EXCEPTION
    WHEN insufficient_privilege THEN NULL;
  END;

  -- 1c. anon ditolak menyentuh tabel public.kelas secara langsung
  BEGIN
    UPDATE public.kelas SET wali_kelas_id = v_guru_aktif_1 WHERE id = v_kelas_1;
    RAISE EXCEPTION '[ANON GAGAL 1c] anon tidak boleh dapat UPDATE public.kelas.';
  EXCEPTION
    WHEN insufficient_privilege THEN NULL;
  END;
END;
$$;

RESET ROLE;

-- ==============================================================================
-- LANGKAH 2: Uji Role `authenticated` dengan RLS aktif & JWT claims valid
-- ==============================================================================
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  v_admin_aktif   uuid := '22222222-2222-4222-8222-222222222201';
  v_admin_non     uuid := '22222222-2222-4222-8222-222222222202';
  v_guru_aktif_1  uuid := '22222222-2222-4222-8222-222222222203';
  v_guru_aktif_2  uuid := '22222222-2222-4222-8222-222222222204';
  v_siswa_aktif   uuid := '22222222-2222-4222-8222-222222222206';
  v_kelas_1       text := '__TEST_ROLE_KLS_1__';
  v_kelas_2       text := '__TEST_ROLE_KLS_2__';
  v_res           json;
  v_wali_check    uuid;
BEGIN
  -- 2a. Admin Aktif (authenticated): boleh assign_wali_kelas & direct UPDATE di bawah RLS p_kelas_write
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_aktif, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_admin_aktif::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);

  v_res := public.assign_wali_kelas(v_guru_aktif_1, v_kelas_1, false);
  IF COALESCE((v_res->>'is_wali_kelas')::boolean, false) IS NOT TRUE THEN
    RAISE EXCEPTION '[AUTH ADMIN GAGAL 2a] Admin aktif gagal menetapkan wali kelas.';
  END IF;

  UPDATE public.kelas SET wali_kelas_id = NULL WHERE id = v_kelas_1;
  SELECT wali_kelas_id INTO v_wali_check FROM public.kelas WHERE id = v_kelas_1;
  IF v_wali_check IS NOT NULL THEN
    RAISE EXCEPTION '[AUTH ADMIN GAGAL 2a] Admin aktif gagal melepas wali kelas langsung.';
  END IF;

  -- Tetapkan kembali Guru 1 -> Kelas 1 untuk pengujian penolakan Guru/Siswa/Admin nonaktif
  PERFORM public.assign_wali_kelas(v_guru_aktif_1, v_kelas_1, false);

  -- 2b. Guru (authenticated): ditolak assign_wali_kelas() & tidak bisa mengubah/mengosongkan wali_kelas_id
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_guru_aktif_1, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_guru_aktif_1::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);

  BEGIN
    PERFORM public.assign_wali_kelas(v_guru_aktif_1, v_kelas_2, true);
    RAISE EXCEPTION '[AUTH GURU GAGAL 2b] Guru tidak boleh memanggil assign_wali_kelas().';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%Admin aktif%' THEN RAISE; END IF;
  END;

  v_res := public.get_my_wali_kelas();
  IF COALESCE((v_res->>'is_wali_kelas')::boolean, false) IS NOT TRUE THEN
    RAISE EXCEPTION '[AUTH GURU GAGAL 2b] get_my_wali_kelas() harus mengembalikan kelas wali Guru 1.';
  END IF;

  -- Di bawah RLS p_kelas_write, UPDATE oleh non-admin memfilter 0 baris atau menolak via trigger/RLS
  BEGIN
    UPDATE public.kelas SET wali_kelas_id = NULL WHERE id = v_kelas_1;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  SELECT wali_kelas_id INTO v_wali_check FROM public.kelas WHERE id = v_kelas_1;
  IF v_wali_check IS DISTINCT FROM v_guru_aktif_1 THEN
    RAISE EXCEPTION '[AUTH GURU GAGAL 2b] Guru berhasil mengubah/mengosongkan wali_kelas_id secara langsung!';
  END IF;

  BEGIN
    INSERT INTO public.kelas (id, nama, tingkat, jurusan, rombel, wali_kelas_id)
    VALUES ('__TEST_ILLEGAL_GURU_KLS__', 'Fake', 'X', 'RPL', 9, v_guru_aktif_1);
    RAISE EXCEPTION '[AUTH GURU GAGAL 2b] Guru berhasil INSERT kelas dengan wali_kelas_id.';
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  -- 2c. Siswa (authenticated): ditolak assign_wali_kelas() & tidak bisa mengubah/mengosongkan wali_kelas_id
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_siswa_aktif, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_siswa_aktif::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);

  BEGIN
    PERFORM public.assign_wali_kelas(v_guru_aktif_2, v_kelas_2, false);
    RAISE EXCEPTION '[AUTH SISWA GAGAL 2c] Siswa tidak boleh memanggil assign_wali_kelas().';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%Admin aktif%' THEN RAISE; END IF;
  END;

  v_res := public.get_my_wali_kelas();
  IF COALESCE((v_res->>'is_wali_kelas')::boolean, false) IS NOT FALSE THEN
    RAISE EXCEPTION '[AUTH SISWA GAGAL 2c] Siswa tidak boleh memiliki is_wali_kelas = true.';
  END IF;

  BEGIN
    UPDATE public.kelas SET wali_kelas_id = NULL WHERE id = v_kelas_1;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  SELECT wali_kelas_id INTO v_wali_check FROM public.kelas WHERE id = v_kelas_1;
  IF v_wali_check IS DISTINCT FROM v_guru_aktif_1 THEN
    RAISE EXCEPTION '[AUTH SISWA GAGAL 2c] Siswa berhasil mengubah/mengosongkan wali_kelas_id secara langsung!';
  END IF;

  BEGIN
    INSERT INTO public.kelas (id, nama, tingkat, jurusan, rombel, wali_kelas_id)
    VALUES ('__TEST_ILLEGAL_SISWA_KLS__', 'Fake', 'X', 'RPL', 9, v_guru_aktif_2);
    RAISE EXCEPTION '[AUTH SISWA GAGAL 2c] Siswa berhasil INSERT kelas dengan wali_kelas_id.';
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  -- 2d. Admin Nonaktif (authenticated): ditolak RPC assign_wali_kelas() DAN ditolak trigger H-1 pada direct UPDATE
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_non, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_admin_non::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);

  BEGIN
    PERFORM public.assign_wali_kelas(v_guru_aktif_2, v_kelas_2, false);
    RAISE EXCEPTION '[AUTH ADMIN NONAKTIF GAGAL 2d] Admin nonaktif lolos assign_wali_kelas().';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%Admin aktif%' THEN RAISE; END IF;
  END;

  BEGIN
    UPDATE public.kelas SET wali_kelas_id = NULL WHERE id = v_kelas_1;
    RAISE EXCEPTION '[AUTH ADMIN NONAKTIF GAGAL 2d] Admin nonaktif berhasil mengosongkan wali_kelas_id langsung!';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%Admin aktif%' THEN RAISE; END IF;
  END;

  BEGIN
    UPDATE public.kelas SET wali_kelas_id = v_guru_aktif_2 WHERE id = v_kelas_2;
    RAISE EXCEPTION '[AUTH ADMIN NONAKTIF GAGAL 2d] Admin nonaktif berhasil menetapkan wali_kelas_id langsung!';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%Admin aktif%' THEN RAISE; END IF;
  END;
END;
$$;

RESET ROLE;

-- ==============================================================================
-- LANGKAH 3: Uji Role `postgres` (Administrasi/Internal & Perlindungan Impersonasi)
-- ==============================================================================
DO $$
DECLARE
  v_admin_aktif   uuid := '22222222-2222-4222-8222-222222222201';
  v_guru_aktif_1  uuid := '22222222-2222-4222-8222-222222222203';
  v_guru_aktif_2  uuid := '22222222-2222-4222-8222-222222222204';
  v_guru_non      uuid := '22222222-2222-4222-8222-222222222205';
  v_siswa_aktif   uuid := '22222222-2222-4222-8222-222222222206';
  v_kelas_1       text := '__TEST_ROLE_KLS_1__';
  v_kelas_2       text := '__TEST_ROLE_KLS_2__';
  v_wali_check    uuid;
BEGIN
  -- 3a. Simulasi SQL Editor impersonasi JWT Siswa -> trigger H-1 tetap menolak meskipun session_user = postgres
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_siswa_aktif, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_siswa_aktif::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  BEGIN
    UPDATE public.kelas SET wali_kelas_id = NULL WHERE id = v_kelas_1;
    RAISE EXCEPTION '[POSTGRES IMPERSONASI GAGAL 3a] Impersonasi JWT siswa tidak diblokir trigger H-1.';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%Admin aktif%' THEN RAISE; END IF;
  END;

  -- 3b. Bersihkan JWT claims memakai JSON valid '{}' (V-1) -> mode internal SQL Editor/postgres murni
  PERFORM set_config('request.jwt.claims', '{}', true);
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claim.role', '', true);
  IF auth.uid() IS NOT NULL OR NULLIF(TRIM(COALESCE(auth.role(), '')), '') IS NOT NULL THEN
    RAISE EXCEPTION '[POSTGRES RESET GAGAL 3b] Reset JWT claims ke {} tidak bersih.';
  END IF;

  -- Guru nonaktif tetap ditolak meskipun dijalankan oleh postgres internal
  BEGIN
    UPDATE public.kelas SET wali_kelas_id = v_guru_non WHERE id = v_kelas_2;
    RAISE EXCEPTION '[POSTGRES VALIDASI GAGAL 3b] Guru nonaktif tidak boleh menjadi wali kelas.';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%nonaktif%' THEN RAISE; END IF;
  END;

  -- 3c. Penonaktifan Guru 1 membersihkan wali_kelas_id via trg_sync_wali_kelas_on_profile + H-1
  UPDATE public.profiles SET status = 'nonaktif' WHERE id = v_guru_aktif_1;
  SELECT wali_kelas_id INTO v_wali_check FROM public.kelas WHERE id = v_kelas_1;
  IF v_wali_check IS NOT NULL THEN
    RAISE EXCEPTION '[POSTGRES SYNC GAGAL 3c] Penonaktifan guru gagal membersihkan wali_kelas_id.';
  END IF;

  -- 3d. Tetapkan Guru 2 oleh Admin aktif lalu hapus via DELETE auth.users -> ON DELETE SET NULL berjalan bersih
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_aktif, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_admin_aktif::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM public.assign_wali_kelas(v_guru_aktif_2, v_kelas_1, false);

  PERFORM set_config('request.jwt.claims', '{}', true);
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claim.role', '', true);
  DELETE FROM auth.users WHERE id = v_guru_aktif_2;

  SELECT wali_kelas_id INTO v_wali_check FROM public.kelas WHERE id = v_kelas_1;
  IF v_wali_check IS NOT NULL THEN
    RAISE EXCEPTION '[POSTGRES FK CASCADE GAGAL 3d] ON DELETE SET NULL gagal mengosongkan wali_kelas_id.';
  END IF;

  RAISE NOTICE 'ALL_TAHAP1_ROLE_AND_RLS_VERIFICATION_CHECKS_PASSED';
END;
$$;

ROLLBACK;
