-- ==============================================================================
-- verify_database.sql
-- Sistem Presensi Digital MUPA — Absensi360
-- ==============================================================================
-- Query verifikasi untuk memeriksa status RLS dan jumlah policy
-- pada 8 tabel publik di database Absensi360.
-- ==============================================================================
-- CATATAN:
-- - Hanya membaca data (SELECT), tidak mengubah database.
-- - Tidak menjalankan query ke Supabase secara otomatis.
-- - Jalankan secara manual di Supabase SQL Editor jika diperlukan.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- QUERY 1: Memeriksa status RLS pada 8 tabel
-- Menggunakan c.relrowsecurity untuk menentukan apakah RLS aktif.
-- ------------------------------------------------------------------------------
SELECT
    t.table_name,
    CASE
        WHEN c.relrowsecurity THEN 'RLS AKTIF'
        ELSE 'RLS TIDAK AKTIF'
    END AS status_rls
FROM information_schema.tables t
JOIN pg_namespace n
    ON n.nspname = t.table_schema
JOIN pg_class c
    ON c.relnamespace = n.oid
   AND c.relname = t.table_name
WHERE t.table_schema = 'public'
  AND c.relkind IN ('r', 'p')
  AND t.table_name IN (
    'kelas',
    'jurusan',
    'mapel',
    'attendance_sessions',
    'attendance_records',
    'parking_tickets',
    'settings',
    'activity_log'
  )
ORDER BY t.table_name;

-- ------------------------------------------------------------------------------
-- QUERY 2: Memeriksa jumlah kebijakan RLS (policy) dari pg_policies
-- pada 8 tabel tersebut.
-- ------------------------------------------------------------------------------
SELECT
    c.relname AS nama_tabel,
    pol.polname AS nama_policy,
    pol.polcmd AS perintah_sql
FROM pg_policy pol
JOIN pg_class c
    ON c.oid = pol.polrelid
JOIN pg_namespace n
    ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN (
    'kelas',
    'jurusan',
    'mapel',
    'attendance_sessions',
    'attendance_records',
    'parking_tickets',
    'settings',
    'activity_log'
  )
ORDER BY c.relname, pol.polname;

-- ------------------------------------------------------------------------------
-- QUERY 3: Memeriksa jumlah data pada 8 tabel dan tabel profiles
-- Menggunakan UNION ALL untuk menggabungkan hasil perhitungan dari setiap tabel.
-- ------------------------------------------------------------------------------
SELECT 'profiles' AS nama_tabel, COUNT(*) AS jumlah_data
FROM public.profiles

UNION ALL

SELECT 'kelas', COUNT(*)
FROM public.kelas

UNION ALL

SELECT 'jurusan', COUNT(*)
FROM public.jurusan

UNION ALL

SELECT 'mapel', COUNT(*)
FROM public.mapel

UNION ALL

SELECT 'attendance_sessions', COUNT(*)
FROM public.attendance_sessions

UNION ALL

SELECT 'attendance_records', COUNT(*)
FROM public.attendance_records

UNION ALL

SELECT 'parking_tickets', COUNT(*)
FROM public.parking_tickets

UNION ALL

SELECT 'settings', COUNT(*)
FROM public.settings

UNION ALL

SELECT 'activity_log', COUNT(*)
FROM public.activity_log

ORDER BY nama_tabel;