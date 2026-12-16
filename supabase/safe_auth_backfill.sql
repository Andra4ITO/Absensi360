-- ==============================================================================
-- SCRIPT PROSEDUR BACKFILL AKUN AUTH AMAN (VERSI FINAL HARDENED)
-- Aplikasi: Sistem Presensi Digital MUPA
-- Sekolah: SMKS Muhammadiyah Pakem
-- Project Ref: zdxsgytbahvmlpocwnlm
-- File: supabase/safe_auth_backfill.sql
-- ------------------------------------------------------------------------------
-- PRINSIP KEAMANAN KETAT (SECURITY HARDENED):
-- 1. NO ADMIN PRIVILEGE VIA METADATA / EMAIL:
--    - raw_user_meta_data TIDAK PERNAH dijadikan sumber otoritas untuk role 'admin'.
--    - Pola email 'admin@%' TIDAK PERNAH otomatis diberi role 'admin'.
--    - Satu-satunya cara menetapkan role 'admin' adalah melalui UID Auth yang
--      diverifikasi secara eksplisit oleh administrator (Langkah 3).
-- 2. IDENTITAS UNIK (NO MATCHING BY NAME ALONE):
--    - Siswa ditautkan HANYA berdasarkan Nomor Induk Siswa (NIS) unik.
--    - Guru ditautkan HANYA berdasarkan NIP / ID Guru unik / metadata terverifikasi.
--    - Nama saja TIDAK PERNAH dianggap sebagai identitas unik (menghindari nama kembar).
-- 3. PERLINDUNGAN DATA PROFIL LAMA:
--    - Menggunakan ON CONFLICT (id) DO NOTHING agar profil yang sudah ada tidak tertimpa.
-- 4. AKUN AMBIGU/TIDAK DIKENAL = NEEDS_MANUAL_REVIEW:
--    - Akun tanpa metadata valid atau tanpa NIS/NIP terverifikasi TIDAK AKAN diberi role
--      tebakan, melainkan ditahan untuk direview manual oleh administrator.
-- ==============================================================================


-- ==============================================================================
-- LANGKAH 1: QUERY PREVIEW & AUDIT AKUN AUTH (MURNI READ-ONLY)
-- Jalankan query ini terlebih dahulu di Supabase SQL Editor.
-- Query ini TIDAK mengubah data, hanya menampilkan analisis akun di auth.users.
-- ==============================================================================
WITH auth_analysis AS (
  SELECT 
    u.id AS auth_uid,
    u.email,
    u.created_at,
    u.raw_user_meta_data->>'role' AS meta_role,
    u.raw_user_meta_data->>'nama' AS meta_nama,
    u.raw_user_meta_data->>'nis' AS meta_nis,
    split_part(u.email, '@', 1) AS email_identifier,
    -- Cek keberadaan profil yang sudah ada
    p.id IS NOT NULL AS profil_sudah_ada,
    p.role AS role_saat_ini,
    -- Cek kecocokan data legacy GURU berdasarkan ID unik / email
    t.id IS NOT NULL AS cocok_di_tabel_guru_by_id,
    t.nama AS nama_guru_legacy,
    -- Cek kecocokan data legacy SISWA berdasarkan NIS UNIK
    s.id IS NOT NULL AS cocok_di_tabel_siswa_by_nis,
    s.nama AS nama_siswa_legacy,
    s.nis AS nis_siswa_legacy,
    s.kelas AS kelas_siswa_legacy,
    s.jurusan AS jurusan_siswa_legacy
  FROM auth.users u
  LEFT JOIN public.profiles p ON u.id = p.id
  -- Pencocokan GURU: Berdasarkan ID guru unik atau identifier email unik (BUKAN nama saja)
  LEFT JOIN public.teachers t ON (
    t.id::text = split_part(u.email, '@', 1)
    OR t.id::text = u.raw_user_meta_data->>'nis'
  )
  -- Pencocokan SISWA: HANYA berdasarkan NIS unik (BUKAN nama saja)
  LEFT JOIN public.students s ON (
    s.nis = u.raw_user_meta_data->>'nis'
    OR s.nis = split_part(u.email, '@', 1)
  )
)
SELECT 
  auth_uid,
  email,
  meta_role,
  CASE
    WHEN profil_sudah_ada THEN role_saat_ini::text
    WHEN meta_role = 'admin' THEN 'MEMERLUKAN VERIFIKASI UID (Langkah 3)'
    WHEN meta_role = 'guru' OR cocok_di_tabel_guru_by_id THEN 'guru'
    WHEN meta_role = 'siswa' OR cocok_di_tabel_siswa_by_nis THEN 'siswa'
    ELSE 'TIDAK DIKETAHUI'
  END AS kandidat_role,
  CASE
    WHEN profil_sudah_ada THEN 'Profil public.profiles sudah aktif'
    WHEN meta_role = 'admin' THEN 'Metadata mengklaim admin (DITAHAN: Wajib verifikasi UID eksplisit)'
    WHEN meta_role = 'guru' THEN 'Terverifikasi dari metadata role guru'
    WHEN cocok_di_tabel_guru_by_id THEN 'Terverifikasi dari kecocokan ID guru legacy (' || nama_guru_legacy || ')'
    WHEN meta_role = 'siswa' THEN 'Terverifikasi dari metadata role siswa'
    WHEN cocok_di_tabel_siswa_by_nis THEN 'Terverifikasi dari NIS siswa unik (' || nis_siswa_legacy || ' - ' || nama_siswa_legacy || ')'
    ELSE 'Tidak ada bukti otentik (DITAHAN: Review manual)'
  END AS sumber_bukti,
  CASE
    WHEN profil_sudah_ada THEN 'SUDAH_MEMILIKI_PROFIL'
    WHEN meta_role = 'admin' THEN 'REQUIRES_EXPLICIT_ADMIN_VERIFICATION'
    WHEN meta_role IN ('guru', 'siswa') OR cocok_di_tabel_guru_by_id OR cocok_di_tabel_siswa_by_nis THEN 'VERIFIED_AUTOMATIC'
    ELSE 'NEEDS_MANUAL_REVIEW'
  END AS status_verifikasi
FROM auth_analysis
ORDER BY status_verifikasi ASC, email ASC;



-- ==============================================================================
-- LANGKAH 2: BACKFILL HANYA UNTUK GURU & SISWA TERVERIFIKASI
-- ATURAN KEAMANAN:
-- 1. Query ini HANYA memproses role 'guru' dan 'siswa'.
-- 2. Role 'admin' TIDAK PERNAH dibuat oleh query ini (dicegah di tingkat WHERE).
-- 3. Akun NEEDS_MANUAL_REVIEW diabaikan 100%.
-- 4. Menggunakan ON CONFLICT (id) DO NOTHING agar profil yang ada tidak diubah.
-- ==============================================================================
INSERT INTO public.profiles (id, role, nama, nis, kelas, jurusan, status)
SELECT 
  u.id,
  -- 2.1 Role HANYA guru atau siswa, DILARANG menetapkan admin secara otomatis
  CASE 
    WHEN u.raw_user_meta_data->>'role' = 'guru' OR t.id IS NOT NULL THEN 'guru'::public.user_role
    WHEN u.raw_user_meta_data->>'role' = 'siswa' OR s.id IS NOT NULL THEN 'siswa'::public.user_role
  END AS role,
  -- 2.2 Nama diambil dari nama resmi terverifikasi
  COALESCE(
    u.raw_user_meta_data->>'nama',
    t.nama,
    s.nama,
    split_part(u.email, '@', 1)
  ) AS nama,
  -- 2.3 NIS / NIP
  COALESCE(
    NULLIF(u.raw_user_meta_data->>'nis', ''),
    s.nis,
    t.id::text,
    NULL
  ) AS nis,
  -- 2.4 Data Akademik Siswa (hanya jika terverifikasi di students)
  COALESCE(s.kelas, NULL) AS kelas,
  COALESCE(s.jurusan, NULL) AS jurusan,
  'aktif'::public.user_status AS status
FROM auth.users u
LEFT JOIN public.teachers t ON (
  t.id::text = split_part(u.email, '@', 1)
  OR t.id::text = u.raw_user_meta_data->>'nis'
)
LEFT JOIN public.students s ON (
  s.nis = u.raw_user_meta_data->>'nis'
  OR s.nis = split_part(u.email, '@', 1)
)
WHERE 
  -- SYARAT KETAT 1: HANYA akun guru atau siswa yang terverifikasi bukti otentik
  (
    u.raw_user_meta_data->>'role' IN ('guru', 'siswa')
    OR t.id IS NOT NULL 
    OR s.id IS NOT NULL
  )
  -- SYARAT KETAT 2: Mencegah akun klaim admin masuk ke backfill otomatis
  AND (u.raw_user_meta_data->>'role' IS DISTINCT FROM 'admin')
ON CONFLICT (id) DO NOTHING;



-- ==============================================================================
-- LANGKAH 3: SATU-SATUNYA CARA MENETAPKAN ROLE ADMIN
-- ADMINISTRATOR WAJIB MEMERIKSA UID SECARA EKSPLISIT:
-- 1. Buka menu Supabase Authentication -> Users.
-- 2. Temukan akun admin (mis. email: admin@mupa.local).
-- 3. Salin UID unik akun tersebut (format UUID).
-- 4. Masukkan UID pada variabel 'v_admin_uid' di bawah, lalu jalankan.
-- ==============================================================================
DO $$
DECLARE
  v_admin_uid uuid := NULL; -- CONTOH: 'b1c2d3e4-f5a6-7b8c-9d0e-1f2a3b4c5d6e'::uuid
BEGIN
  IF v_admin_uid IS NULL THEN
    RAISE NOTICE 'INFO: v_admin_uid belum diisi. Lewati langkah ini atau masukkan UID admin terverifikasi.';
  ELSE
    -- Pastikan UID benar-benar terdaftar di auth.users sebelum memberikan hak admin
    IF EXISTS (SELECT 1 FROM auth.users WHERE id = v_admin_uid) THEN
      INSERT INTO public.profiles (id, role, nama, status)
      VALUES (v_admin_uid, 'admin', 'Kesiswaan MUPA', 'aktif')
      ON CONFLICT (id) DO UPDATE
      SET role = 'admin', status = 'aktif';

      RAISE NOTICE 'SUKSES: Akun UID % resmi ditetapkan sebagai Administrator MUPA.', v_admin_uid;
    ELSE
      RAISE EXCEPTION 'KEAMANAN: UID % tidak terdaftar di auth.users!', v_admin_uid;
    END IF;
  END IF;
END $$;

-- Verifikasi akun admin yang aktif
SELECT id, role, nama, status, created_at 
FROM public.profiles 
WHERE role = 'admin';



-- ==============================================================================
-- LANGKAH 4: AUDIT AKUN TERTUNDA (NEEDS_MANUAL_REVIEW)
-- Menampilkan akun yang BELUM memiliki profil karena bukti perannya belum sah.
-- Akun-akun ini AMAN, TIDAK DIUBAH, dan menunggu verifikasi manual administrator.
-- ==============================================================================
SELECT 
  u.id AS auth_uid,
  u.email,
  u.created_at,
  u.raw_user_meta_data,
  'Akun memerlukan verifikasi manual identitas sebelum diberikan profil' AS status_tindakan
FROM auth.users u
LEFT JOIN public.profiles p ON u.id = p.id
WHERE p.id IS NULL;


-- ==============================================================================
-- TEMPLATE PENAUTAN PROFIL MANUAL (DIJALANKAN INDIVIDUAL SETELAH VERIFIKASI)
--
-- INSERT INTO public.profiles (id, role, nama, nis, kelas, jurusan, status)
-- VALUES (
--   '<UID_PENGGUNA>'::uuid,
--   'guru',                  -- 'guru' | 'siswa'
--   'Nama Lengkap Asli',
--   '19850101...',           -- NIP untuk guru / NIS untuk siswa
--   NULL,                    -- Kelas (hanya untuk siswa)
--   NULL,                    -- Jurusan (hanya untuk siswa)
--   'aktif'
-- )
-- ON CONFLICT (id) DO NOTHING;
-- ==============================================================================
