-- ==============================================================================
-- Absensi360 — Skrip Verifikasi SQL (TRANSAKSIONAL: BEGIN ... ROLLBACK)
-- Menguji keamanan & integritas migrasi supabase/tahap1_wali_kelas.sql:
--   1. Admin aktif berhasil menetapkan Guru aktif sebagai wali kelas
--   2. Admin nonaktif ditolak (assign_wali_kelas & UPDATE langsung)
--   3. Guru nonaktif ditolak menjadi wali kelas
--   4. Siswa & Guru ditolak memanggil assign_wali_kelas maupun UPDATE langsung
--   5. Guru yang sudah menjadi wali kelas ditolak di kelas lain (p_pindah=false)
--   6. Kelas yang sudah memiliki wali kelas menolak guru lain
--   7. Penonaktifan Guru membersihkan penugasan wali kelas (trg_sync + H-1)
--   8. Penghapusan akun Guru wali kelas menjalankan ON DELETE SET NULL (H-1)
--
-- PERINGATAN: Jangan jalankan ke database produksi tanpa persetujuan.
-- Jalankan pada database pengujian/staging setelah supabase/tahap1_wali_kelas.sql.
-- Untuk verifikasi isolasi role nyata (SET LOCAL ROLE anon / authenticated / postgres),
-- jalankan juga skrip pendamping: supabase/tahap1_wali_kelas_verify_roles.sql.
-- ==============================================================================

BEGIN;

DO $$
DECLARE
  v_admin_aktif   uuid := '11111111-1111-4111-8111-111111111101';
  v_admin_non     uuid := '11111111-1111-4111-8111-111111111102';
  v_guru_aktif_1  uuid := '11111111-1111-4111-8111-111111111103';
  v_guru_aktif_2  uuid := '11111111-1111-4111-8111-111111111104';
  v_guru_non      uuid := '11111111-1111-4111-8111-111111111105';
  v_siswa_aktif   uuid := '11111111-1111-4111-8111-111111111106';
  v_kelas_1       text := '__TEST_KLS_WALI_1__';
  v_kelas_2       text := '__TEST_KLS_WALI_2__';
  v_res           json;
  v_wali_check    uuid;
BEGIN
  -- Siapkan data uji minimal di dalam transaksi (akan di-ROLLBACK di akhir)
  INSERT INTO auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
  VALUES
    (v_admin_aktif,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'test-admin1@mupa.local',  '{"nama":"Test Admin Aktif","role":"siswa"}'::jsonb, now(), now()),
    (v_admin_non,    '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'test-admin2@mupa.local',  '{"nama":"Test Admin Nonaktif","role":"siswa"}'::jsonb, now(), now()),
    (v_guru_aktif_1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'test-guru1@mupa.local',   '{"nama":"Test Guru 1","role":"guru"}'::jsonb, now(), now()),
    (v_guru_aktif_2, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'test-guru2@mupa.local',   '{"nama":"Test Guru 2","role":"guru"}'::jsonb, now(), now()),
    (v_guru_non,     '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'test-guru3@mupa.local',   '{"nama":"Test Guru Nonaktif","role":"guru"}'::jsonb, now(), now()),
    (v_siswa_aktif,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'test-siswa1@mupa.local',  '{"nama":"Test Siswa","role":"siswa"}'::jsonb, now(), now())
  ON CONFLICT (id) DO NOTHING;

  UPDATE public.profiles SET role = 'admin', status = 'aktif',    nama = 'Test Admin Aktif'    WHERE id = v_admin_aktif;
  UPDATE public.profiles SET role = 'admin', status = 'nonaktif', nama = 'Test Admin Nonaktif' WHERE id = v_admin_non;
  UPDATE public.profiles SET role = 'guru',  status = 'aktif',    nama = 'Test Guru 1'         WHERE id = v_guru_aktif_1;
  UPDATE public.profiles SET role = 'guru',  status = 'aktif',    nama = 'Test Guru 2'         WHERE id = v_guru_aktif_2;
  UPDATE public.profiles SET role = 'guru',  status = 'nonaktif', nama = 'Test Guru Nonaktif'  WHERE id = v_guru_non;
  UPDATE public.profiles SET role = 'siswa', status = 'aktif',    nama = 'Test Siswa'          WHERE id = v_siswa_aktif;

  INSERT INTO public.kelas (id, nama, tingkat, jurusan, rombel)
  VALUES
    (v_kelas_1, 'X TEST 1', 'X', 'RPL', 1),
    (v_kelas_2, 'X TEST 2', 'X', 'RPL', 2);

  -- [TES 1] Admin aktif menetapkan Guru aktif -> BERHASIL
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_aktif, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_admin_aktif::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  v_res := public.assign_wali_kelas(v_guru_aktif_1, v_kelas_1, false);
  IF COALESCE((v_res->>'is_wali_kelas')::boolean, false) IS NOT TRUE THEN
    RAISE EXCEPTION '[TES 1 GAGAL] Admin aktif gagal menetapkan Guru aktif.';
  END IF;

  -- [TES 2] Admin nonaktif ditolak oleh assign_wali_kelas() -> DITOLAK
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_non, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_admin_non::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  BEGIN
    PERFORM public.assign_wali_kelas(v_guru_aktif_2, v_kelas_2, false);
    RAISE EXCEPTION '[TES 2 GAGAL] Admin nonaktif tidak boleh lolos assign_wali_kelas().';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%Admin aktif%' THEN RAISE; END IF;
  END;

  -- [TES 2b] Admin nonaktif ditolak saat UPDATE langsung ke public.kelas -> DITOLAK oleh H-1
  BEGIN
    UPDATE public.kelas SET wali_kelas_id = v_guru_aktif_2 WHERE id = v_kelas_2;
    RAISE EXCEPTION '[TES 2b GAGAL] Admin nonaktif tidak boleh mengubah wali_kelas_id langsung.';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%Admin aktif%' THEN RAISE; END IF;
  END;

  -- [TES 3] Guru nonaktif ditolak menjadi wali kelas -> DITOLAK
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_aktif, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_admin_aktif::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  BEGIN
    PERFORM public.assign_wali_kelas(v_guru_non, v_kelas_2, false);
    RAISE EXCEPTION '[TES 3 GAGAL] Guru nonaktif tidak boleh menjadi wali kelas.';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%nonaktif%' THEN RAISE; END IF;
  END;

  -- [TES 4] Siswa & Guru ditolak memanggil assign_wali_kelas maupun mengosongkan wali_kelas_id langsung
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_siswa_aktif, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_siswa_aktif::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  BEGIN
    PERFORM public.assign_wali_kelas(v_guru_aktif_2, v_kelas_2, false);
    RAISE EXCEPTION '[TES 4a GAGAL] Siswa tidak boleh memanggil assign_wali_kelas().';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%Admin aktif%' THEN RAISE; END IF;
  END;
  BEGIN
    UPDATE public.kelas SET wali_kelas_id = NULL WHERE id = v_kelas_1;
    RAISE EXCEPTION '[TES 4b GAGAL] Siswa tidak boleh mengosongkan wali_kelas_id secara langsung.';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%Admin aktif%' THEN RAISE; END IF;
  END;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_guru_aktif_1, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_guru_aktif_1::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  BEGIN
    PERFORM public.assign_wali_kelas(v_guru_aktif_1, v_kelas_2, true);
    RAISE EXCEPTION '[TES 4c GAGAL] Guru tidak boleh memanggil assign_wali_kelas().';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%Admin aktif%' THEN RAISE; END IF;
  END;
  BEGIN
    UPDATE public.kelas SET wali_kelas_id = v_guru_aktif_1 WHERE id = v_kelas_2;
    RAISE EXCEPTION '[TES 4d GAGAL] Guru tidak boleh mengubah wali_kelas_id secara langsung.';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%Admin aktif%' THEN RAISE; END IF;
  END;

  -- [TES 5] Guru yang sudah menjadi wali kelas ditolak di kelas lain bila p_pindah = false
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_aktif, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_admin_aktif::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  BEGIN
    PERFORM public.assign_wali_kelas(v_guru_aktif_1, v_kelas_2, false);
    RAISE EXCEPTION '[TES 5 GAGAL] Guru tidak boleh mengampu 2 kelas.';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%sudah menjadi wali kelas%' THEN RAISE; END IF;
  END;

  -- [TES 6] Kelas yang sudah terisi menolak guru lain
  BEGIN
    PERFORM public.assign_wali_kelas(v_guru_aktif_2, v_kelas_1, false);
    RAISE EXCEPTION '[TES 6 GAGAL] Kelas tidak boleh punya 2 wali kelas.';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%sudah memiliki wali kelas aktif%' THEN RAISE; END IF;
  END;

  -- [TES 7] Penonaktifan Guru membersihkan wali_kelas_id via trg_sync + H-1 (mode SQL Editor tanpa JWT)
  -- V-1: Gunakan JSON valid '{}' (bukan string kosong '') agar auth.uid()/auth.role() tidak gagal parse JSONB.
  PERFORM set_config('request.jwt.claims', '{}', true);
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claim.role', '', true);
  IF auth.uid() IS NOT NULL OR NULLIF(TRIM(COALESCE(auth.role(), '')), '') IS NOT NULL THEN
    RAISE EXCEPTION '[TES 7 GAGAL] Reset JWT claims {} gagal membersihkan auth.uid()/auth.role().';
  END IF;
  UPDATE public.profiles SET status = 'nonaktif' WHERE id = v_guru_aktif_1;
  SELECT wali_kelas_id INTO v_wali_check FROM public.kelas WHERE id = v_kelas_1;
  IF v_wali_check IS NOT NULL THEN
    RAISE EXCEPTION '[TES 7 GAGAL] Penonaktifan guru gagal membersihkan wali_kelas_id.';
  END IF;

  -- [TES 8] Tetapkan Guru 2 -> hapus akun Guru 2 -> ON DELETE SET NULL berjalan tanpa terhalang trigger H-1
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_aktif, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_admin_aktif::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM public.assign_wali_kelas(v_guru_aktif_2, v_kelas_1, false);

  -- Simulasikan penghapusan oleh GoTrue/SQL Editor tanpa klaim JWT user (JSON valid '{}')
  PERFORM set_config('request.jwt.claims', '{}', true);
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claim.role', '', true);
  IF auth.uid() IS NOT NULL OR NULLIF(TRIM(COALESCE(auth.role(), '')), '') IS NOT NULL THEN
    RAISE EXCEPTION '[TES 8 GAGAL] Reset JWT claims {} gagal membersihkan auth.uid()/auth.role().';
  END IF;
  DELETE FROM auth.users WHERE id = v_guru_aktif_2;

  SELECT wali_kelas_id INTO v_wali_check FROM public.kelas WHERE id = v_kelas_1;
  IF v_wali_check IS NOT NULL THEN
    RAISE EXCEPTION '[TES 8 GAGAL] ON DELETE SET NULL gagal mengosongkan wali_kelas_id.';
  END IF;

  RAISE NOTICE 'ALL_TAHAP1_SQL_VERIFICATION_CHECKS_PASSED';
END;
$$;

ROLLBACK;
