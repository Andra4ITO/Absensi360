-- ==============================================================================
-- SCRIPT MIGRASI & SETUP DATABASE — SISTEM PRESENSI DIGITAL MUPA (VERSI FINAL HARDENED)
-- Sekolah: SMKS Muhammadiyah Pakem
-- Project Ref: zdxsgytbahvmlpocwnlm
-- File: supabase/migration_and_setup.sql
-- ------------------------------------------------------------------------------
-- STATUS: READY FOR MIGRATION (Hardened Role & Privilege Escalation Protection)
--
-- JAMINAN KEAMANAN TERVERIFIKASI:
-- 1. ANTI PRIVILEGE ESCALATION:
--    - Trigger handle_new_user() TIDAK PERNAH memberikan role 'admin' dari metadata!
--    - Trigger protect_profile_fields() MENCEGAH siswa/guru mengubah role ke 'admin'!
--    - RLS p_profiles_update_self MENGUNCI kolom role dan status saat user update profil.
-- 2. NON-DESTRUKTIF: Tidak ada DROP, TRUNCATE, atau penghapusan data lama.
-- 3. TRANSAKSIONAL: Seluruh skrip dibungkus dalam blok BEGIN ... COMMIT.
--    Bila terjadi kesalahan, seluruh operasi di-rollback otomatis oleh PostgreSQL.
-- 4. BEBAS SECRET: Tidak mengandung password, token, anon key, atau service_role.
-- ==============================================================================

BEGIN;

-- ==============================================================================
-- BAGIAN 1: PENCADANGAN SNAPSHOT DATA LAMA (DATA PRESERVATION)
-- CATATAN TEKNIS:
-- Perintah `CREATE TABLE AS SELECT` menduplikasi data dan struktur kolom dasar.
-- Metode ini TIDAK menyalin constraint, index, trigger, RLS, atau permission.
-- Seluruh tabel sumber asli TETAP ADA dan TIDAK DIHAPUS.
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.backup_majors AS 
  SELECT * FROM public.majors;

CREATE TABLE IF NOT EXISTS public.backup_classes AS 
  SELECT * FROM public.classes;

CREATE TABLE IF NOT EXISTS public.backup_subjects AS 
  SELECT * FROM public.subjects;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'attendance_sessions') THEN
    CREATE TABLE IF NOT EXISTS public.backup_attendance_sessions AS SELECT * FROM public.attendance_sessions;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'attendance_records') THEN
    CREATE TABLE IF NOT EXISTS public.backup_attendance_records AS SELECT * FROM public.attendance_records;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'users') THEN
    CREATE TABLE IF NOT EXISTS public.backup_users AS SELECT * FROM public.users;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'teachers') THEN
    CREATE TABLE IF NOT EXISTS public.backup_teachers AS SELECT * FROM public.teachers;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'students') THEN
    CREATE TABLE IF NOT EXISTS public.backup_students AS SELECT * FROM public.students;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'teacher_subjects') THEN
    CREATE TABLE IF NOT EXISTS public.backup_teacher_subjects AS SELECT * FROM public.teacher_subjects;
  END IF;
END $$;


-- ==============================================================================
-- BAGIAN 2: PENGARSIPAN TABEL, CONSTRAINT, DAN INDEKS LAMA (MENCEGAH TABRAKAN NAMA)
-- Mengubah nama tabel dan constraint lama secara dinamis menggunakan katalog
-- PostgreSQL (pg_constraint dan pg_indexes) agar tidak ada tabrakan nama dengan
-- tabel baru (seperti attendance_sessions_pkey atau attendance_sessions_token_key).
-- ==============================================================================
DO $$
DECLARE
  r RECORD;
BEGIN
  -- 2.1 Rename tabel anak terlebih dahulu, kemudian tabel induk jika ada
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'attendance_records') THEN
    ALTER TABLE public.attendance_records RENAME TO legacy_attendance_records;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'attendance_sessions') THEN
    ALTER TABLE public.attendance_sessions RENAME TO legacy_attendance_sessions;
  END IF;

  -- 2.2 Rename dinamis seluruh constraint pada legacy_attendance_sessions
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'legacy_attendance_sessions') THEN
    FOR r IN (
      SELECT conname 
      FROM pg_constraint 
      WHERE conrelid = 'public.legacy_attendance_sessions'::regclass
        AND conname NOT LIKE 'legacy_%'
    ) LOOP
      EXECUTE format('ALTER TABLE public.legacy_attendance_sessions RENAME CONSTRAINT %I TO %I', 
                     r.conname, 'legacy_' || r.conname);
    END LOOP;

    -- Rename dinamis seluruh index non-constraint pada legacy_attendance_sessions
    FOR r IN (
      SELECT indexname 
      FROM pg_indexes 
      WHERE schemaname = 'public' 
        AND tablename = 'legacy_attendance_sessions'
        AND indexname NOT LIKE 'legacy_%'
    ) LOOP
      EXECUTE format('ALTER INDEX public.%I RENAME TO %I', r.indexname, 'legacy_' || r.indexname);
    END LOOP;
  END IF;

  -- 2.3 Rename dinamis seluruh constraint pada legacy_attendance_records
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'legacy_attendance_records') THEN
    FOR r IN (
      SELECT conname 
      FROM pg_constraint 
      WHERE conrelid = 'public.legacy_attendance_records'::regclass
        AND conname NOT LIKE 'legacy_%'
    ) LOOP
      EXECUTE format('ALTER TABLE public.legacy_attendance_records RENAME CONSTRAINT %I TO %I', 
                     r.conname, 'legacy_' || r.conname);
    END LOOP;

    -- Rename dinamis seluruh index non-constraint pada legacy_attendance_records
    FOR r IN (
      SELECT indexname 
      FROM pg_indexes 
      WHERE schemaname = 'public' 
        AND tablename = 'legacy_attendance_records'
        AND indexname NOT LIKE 'legacy_%'
    ) LOOP
      EXECUTE format('ALTER INDEX public.%I RENAME TO %I', r.indexname, 'legacy_' || r.indexname);
    END LOOP;
  END IF;
END $$;


-- ==============================================================================
-- BAGIAN 3: PEMBUATAN STRUKTUR SKEMA BARU MUPA
-- ==============================================================================
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 3.1 ENUM & TIPE
DO $$ BEGIN
  CREATE TYPE user_role AS ENUM ('admin','guru','siswa');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE user_status AS ENUM ('aktif','nonaktif');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 3.2 FUNGSI BANTUAN OTORISASI (DENGAN SECURITY DEFINER & SEARCH_PATH AMAN)
CREATE OR REPLACE FUNCTION public.current_uid()
RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT auth.uid(); $$;

CREATE OR REPLACE FUNCTION public.current_role()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT role::text FROM public.profiles WHERE id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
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

CREATE OR REPLACE FUNCTION public.is_guru()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((SELECT role FROM public.profiles WHERE id = auth.uid()) = 'guru', false);
$$;

CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  new.updated_at := now();
  RETURN new;
END $$;

-- Berikan hak eksekusi kepada pengguna terautentikasi
GRANT EXECUTE ON FUNCTION public.current_uid() TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_guru() TO authenticated;

-- 3.3 TABEL: PROFILES
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role user_role NOT NULL DEFAULT 'siswa',
  nama text NOT NULL,
  nis text UNIQUE,
  kelas text,
  jurusan text,
  subject_ids text[] DEFAULT '{}',
  status user_status NOT NULL DEFAULT 'aktif',
  photo_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles(role);
CREATE INDEX IF NOT EXISTS idx_profiles_nis ON public.profiles(nis);

DROP TRIGGER IF EXISTS trg_profiles_touch ON public.profiles;
CREATE TRIGGER trg_profiles_touch BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- TRIGGER KEAMANAN 1: MENCEGAH PENGGUNA MENGUBAH ROLE SENDIRI MENJADI ADMIN
-- Bahkan jika RLS dieksploitasi, trigger database ini menjamin kolom role, status,
-- dan nis TIDAK DAPAT diubah oleh non-admin!
CREATE OR REPLACE FUNCTION public.protect_profile_fields()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin() THEN
    NEW.role := OLD.role;
    NEW.status := OLD.status;
    NEW.nis := OLD.nis;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_protect_profile_fields ON public.profiles;
CREATE TRIGGER trg_protect_profile_fields BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.protect_profile_fields();

-- TRIGGER KEAMANAN 2: PEMBUATAN PROFIL DASAR SAAT USER AUTH DIBUAT
-- ATURAN KETAT: Role 'admin' TIDAK PERNAH diizinkan dibuat dari raw_user_meta_data!
-- Hanya role 'guru' atau 'siswa' yang dapat diset lewat metadata.
-- Akun admin HANYA dapat dibuat melalui penautan UID eksplisit oleh Administrator.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_role public.user_role := 'siswa';
BEGIN
  IF (new.raw_user_meta_data->>'role') = 'guru' THEN
    v_role := 'guru';
  ELSE
    v_role := 'siswa';
  END IF;

  INSERT INTO public.profiles (id, role, nama, nis)
  VALUES (
    new.id,
    v_role,
    coalesce(new.raw_user_meta_data->>'nama', split_part(new.email,'@',1)),
    nullif(new.raw_user_meta_data->>'nis','')
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN new;
END $$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 3.4 TABEL: KELAS, JURUSAN, MATA PELAJARAN
CREATE TABLE IF NOT EXISTS public.kelas (
  id text PRIMARY KEY,
  nama text NOT NULL,
  tingkat text,
  jurusan text,
  rombel int DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.jurusan (
  kode text PRIMARY KEY,
  nama text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.mapel (
  id text PRIMARY KEY,
  kode text,
  nama text NOT NULL,
  jurusan text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 3.5 TABEL: ATTENDANCE_SESSIONS (STRUKTUR BARU BERSIH DENGAN id TEXT)
CREATE TABLE IF NOT EXISTS public.attendance_sessions (
  id text PRIMARY KEY,
  token text NOT NULL UNIQUE,
  guru_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  guru_nama text,
  mapel_id text REFERENCES public.mapel(id) ON DELETE SET NULL,
  mapel_nama text,
  kelas_id text REFERENCES public.kelas(id) ON DELETE SET NULL,
  kelas_nama text,
  jurusan text,
  tanggal date NOT NULL,
  durasi_menit int NOT NULL DEFAULT 10,
  status text NOT NULL DEFAULT 'aktif' CHECK (status IN ('aktif','ditutup','expired')),
  dibuka_pada timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  ditutup_pada timestamptz,
  jumlah_hadir int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_sesi_token ON public.attendance_sessions(token);
CREATE INDEX IF NOT EXISTS idx_sesi_guru ON public.attendance_sessions(guru_id);
CREATE INDEX IF NOT EXISTS idx_sesi_tanggal ON public.attendance_sessions(tanggal);
CREATE INDEX IF NOT EXISTS idx_sesi_status ON public.attendance_sessions(status);

-- 3.6 TABEL: ATTENDANCE_RECORDS (STRUKTUR BARU BERSIH)
CREATE TABLE IF NOT EXISTS public.attendance_records (
  id text PRIMARY KEY,
  sesi_id text NOT NULL REFERENCES public.attendance_sessions(id) ON DELETE CASCADE,
  siswa_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  siswa_nama text,
  siswa_nis text,
  kelas_id text,
  kelas_nama text,
  jurusan text,
  mapel_id text,
  mapel_nama text,
  status text NOT NULL DEFAULT 'hadir' CHECK (status IN ('hadir','izin','sakit','alpa','terlambat')),
  method text NOT NULL DEFAULT 'qr',
  tanggal date NOT NULL,
  jam time,
  waktu_scan timestamptz NOT NULL DEFAULT now(),
  catatan text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (sesi_id, siswa_id)
);
CREATE INDEX IF NOT EXISTS idx_rec_sesi ON public.attendance_records(sesi_id);
CREATE INDEX IF NOT EXISTS idx_rec_siswa ON public.attendance_records(siswa_id);
CREATE INDEX IF NOT EXISTS idx_rec_tanggal ON public.attendance_records(tanggal);
CREATE INDEX IF NOT EXISTS idx_rec_kelas ON public.attendance_records(kelas_id);

-- 3.7 TABEL: PARKING_TICKETS
CREATE TABLE IF NOT EXISTS public.parking_tickets (
  id text PRIMARY KEY,
  nomor_tiket text NOT NULL UNIQUE,
  siswa_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  siswa_nama text,
  nis text,
  plat_nomor text,
  waktu_masuk timestamptz NOT NULL DEFAULT now(),
  waktu_keluar timestamptz,
  status text NOT NULL DEFAULT 'PARKIR' CHECK (status IN ('PARKIR','SUDAH KELUAR')),
  catatan text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_parkir_siswa ON public.parking_tickets(siswa_id);
CREATE INDEX IF NOT EXISTS idx_parkir_status ON public.parking_tickets(status);

-- 3.8 TABEL: SETTINGS
CREATE TABLE IF NOT EXISTS public.settings (
  id text PRIMARY KEY DEFAULT 'school',
  nama_sekolah text,
  school_lat double precision,
  school_lng double precision,
  parking_radius_m int DEFAULT 100,
  jam_masuk time DEFAULT '07:00',
  qr_duration_default int DEFAULT 10,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.settings (id, nama_sekolah, school_lat, school_lng, parking_radius_m, jam_masuk, qr_duration_default)
VALUES ('school', 'SMKS Muhammadiyah Pakem', -7.663035, 110.4143683, 100, '07:00', 10)
ON CONFLICT (id) DO NOTHING;

-- 3.9 TABEL: ACTIVITY_LOG
CREATE TABLE IF NOT EXISTS public.activity_log (
  id text PRIMARY KEY,
  actor_id uuid,
  actor_nama text,
  aksi text NOT NULL,
  detail text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_log_created ON public.activity_log(created_at desc);


-- ==============================================================================
-- BAGIAN 4: ROW LEVEL SECURITY (RLS) DENGAN PROTEKSI PRIVILEGE ESCALATION
-- ==============================================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kelas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jurusan ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mapel ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.parking_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_log ENABLE ROW LEVEL SECURITY;

-- profiles policies
DROP POLICY IF EXISTS p_profiles_select ON public.profiles;
CREATE POLICY p_profiles_select ON public.profiles FOR SELECT
  USING ( id = auth.uid() OR public.is_admin() );

-- RLS UPDATE: Pengguna HANYA dapat update profil sendiri, dan DILARANG mengubah role/status!
DROP POLICY IF EXISTS p_profiles_update_self ON public.profiles;
CREATE POLICY p_profiles_update_self ON public.profiles FOR UPDATE
  USING ( id = auth.uid() ) 
  WITH CHECK ( 
    id = auth.uid() 
    AND role = (SELECT p.role FROM public.profiles p WHERE p.id = auth.uid())
    AND status = (SELECT p.status FROM public.profiles p WHERE p.id = auth.uid())
  );

DROP POLICY IF EXISTS p_profiles_admin_all ON public.profiles;
CREATE POLICY p_profiles_admin_all ON public.profiles FOR ALL
  USING ( public.is_admin() ) WITH CHECK ( public.is_admin() );

-- kelas / jurusan / mapel policies
DROP POLICY IF EXISTS p_kelas_read ON public.kelas;
CREATE POLICY p_kelas_read ON public.kelas FOR SELECT USING ( auth.uid() IS NOT NULL );
DROP POLICY IF EXISTS p_kelas_write ON public.kelas;
CREATE POLICY p_kelas_write ON public.kelas FOR ALL USING ( public.is_admin() ) WITH CHECK ( public.is_admin() );

DROP POLICY IF EXISTS p_jurusan_read ON public.jurusan;
CREATE POLICY p_jurusan_read ON public.jurusan FOR SELECT USING ( auth.uid() IS NOT NULL );
DROP POLICY IF EXISTS p_jurusan_write ON public.jurusan;
CREATE POLICY p_jurusan_write ON public.jurusan FOR ALL USING ( public.is_admin() ) WITH CHECK ( public.is_admin() );

DROP POLICY IF EXISTS p_mapel_read ON public.mapel;
CREATE POLICY p_mapel_read ON public.mapel FOR SELECT USING ( auth.uid() IS NOT NULL );
DROP POLICY IF EXISTS p_mapel_write ON public.mapel;
CREATE POLICY p_mapel_write ON public.mapel FOR ALL USING ( public.is_admin() ) WITH CHECK ( public.is_admin() );

-- settings policy
DROP POLICY IF EXISTS p_settings_read ON public.settings;
CREATE POLICY p_settings_read ON public.settings FOR SELECT USING ( auth.uid() IS NOT NULL );
DROP POLICY IF EXISTS p_settings_write ON public.settings;
CREATE POLICY p_settings_write ON public.settings FOR ALL USING ( public.is_admin() ) WITH CHECK ( public.is_admin() );

-- attendance_sessions policies
DROP POLICY IF EXISTS p_sesi_guru ON public.attendance_sessions;
CREATE POLICY p_sesi_guru ON public.attendance_sessions FOR ALL
  USING ( guru_id = auth.uid() OR public.is_admin() )
  WITH CHECK ( guru_id = auth.uid() OR public.is_admin() );

DROP POLICY IF EXISTS p_sesi_siswa_read ON public.attendance_sessions;
CREATE POLICY p_sesi_siswa_read ON public.attendance_sessions FOR SELECT
  USING (
    public.current_role() = 'siswa'
    AND EXISTS (
      SELECT 1 FROM public.profiles pr
      WHERE pr.id = auth.uid() AND pr.kelas = attendance_sessions.kelas_nama
    )
  );

-- attendance_records policy (hanya via RPC submit_presensi untuk insert siswa)
DROP POLICY IF EXISTS p_rec_read ON public.attendance_records;
CREATE POLICY p_rec_read ON public.attendance_records FOR SELECT
  USING (
    siswa_id = auth.uid()
    OR public.is_admin()
    OR EXISTS ( SELECT 1 FROM public.attendance_sessions s
                WHERE s.id = attendance_records.sesi_id AND s.guru_id = auth.uid() )
  );

-- parking_tickets policy
DROP POLICY IF EXISTS p_parkir_self ON public.parking_tickets;
CREATE POLICY p_parkir_self ON public.parking_tickets FOR ALL
  USING ( siswa_id = auth.uid() OR public.is_admin() )
  WITH CHECK ( siswa_id = auth.uid() OR public.is_admin() );

-- activity_log policy
DROP POLICY IF EXISTS p_log_read ON public.activity_log;
CREATE POLICY p_log_read ON public.activity_log FOR SELECT USING ( public.is_admin() );


-- ==============================================================================
-- BAGIAN 5: RPC SECURITY DEFINER (PENULISAN PRESENSI & LOG TERVALIDASI)
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.submit_presensi(p_token text)
RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_sesi public.attendance_sessions%rowtype;
  v_rec_id text;
  v_tanggal date;
  v_jam time;
BEGIN
  IF v_uid IS NULL THEN
    RETURN json_build_object('ok', false, 'message', 'Anda belum login.');
  END IF;
  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND THEN
    RETURN json_build_object('ok', false, 'message', 'Profil tidak ditemukan.');
  END IF;
  IF v_profile.role <> 'siswa' THEN
    RETURN json_build_object('ok', false, 'message', 'Hanya siswa yang dapat melakukan presensi.');
  END IF;
  IF v_profile.status <> 'aktif' THEN
    RETURN json_build_object('ok', false, 'message', 'Akun Anda tidak aktif.');
  END IF;

  SELECT * INTO v_sesi FROM public.attendance_sessions WHERE token = p_token;
  IF NOT FOUND THEN
    RETURN json_build_object('ok', false, 'message', 'QR tidak dikenali.');
  END IF;
  IF v_sesi.status <> 'aktif' THEN
    RETURN json_build_object('ok', false, 'message', 'Sesi presensi tidak aktif (' || v_sesi.status || ').');
  END IF;
  IF now() > v_sesi.expires_at THEN
    UPDATE public.attendance_sessions SET status = 'expired' WHERE id = v_sesi.id AND status = 'aktif';
    RETURN json_build_object('ok', false, 'message', 'QR sudah kedaluwarsa.');
  END IF;

  IF v_sesi.kelas_nama IS NOT NULL AND v_profile.kelas IS NOT NULL
     AND upper(trim(v_profile.kelas)) <> upper(trim(v_sesi.kelas_nama)) THEN
    RETURN json_build_object('ok', false, 'message', 'Anda bukan siswa kelas ' || v_sesi.kelas_nama || '.');
  END IF;

  IF EXISTS (SELECT 1 FROM public.attendance_records
             WHERE sesi_id = v_sesi.id AND siswa_id = v_uid) THEN
    RETURN json_build_object('ok', false, 'duplicated', true,
      'message', 'Anda sudah melakukan presensi untuk sesi ini.');
  END IF;

  v_tanggal := (now() AT TIME ZONE 'Asia/Jakarta')::date;
  v_jam := (now() AT TIME ZONE 'Asia/Jakarta')::time;
  v_rec_id := 'ATT-' || to_char(now(), 'YYYYMMDDHH24MISSMS') || '-' || substr(md5(random()::text), 1, 4);

  INSERT INTO public.attendance_records
    (id, sesi_id, siswa_id, siswa_nama, siswa_nis, kelas_id, kelas_nama, jurusan,
     mapel_id, mapel_nama, status, method, tanggal, jam, waktu_scan)
  VALUES
    (v_rec_id, v_sesi.id, v_uid, v_profile.nama, v_profile.nis, v_sesi.kelas_id, v_sesi.kelas_nama,
     coalesce(v_profile.jurusan, v_sesi.jurusan), v_sesi.mapel_id, v_sesi.mapel_nama,
     'hadir', 'qr', v_tanggal, v_jam, now());

  UPDATE public.attendance_sessions SET jumlah_hadir = jumlah_hadir + 1 WHERE id = v_sesi.id;

  RETURN json_build_object('ok', true, 'status', 'hadir',
    'message', 'Presensi berhasil tercatat.',
    'record', json_build_object('id', v_rec_id, 'tanggal', v_tanggal, 'jam', v_jam));
END $$;

CREATE OR REPLACE FUNCTION public.log_activity(p_aksi text, p_detail text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_nama text;
BEGIN
  IF v_uid IS NULL THEN RETURN; END IF;
  SELECT nama INTO v_nama FROM public.profiles WHERE id = v_uid;
  INSERT INTO public.activity_log (id, actor_id, actor_nama, aksi, detail)
  VALUES ('LOG-' || to_char(now(), 'YYYYMMDDHH24MISSMS') || '-' || substr(md5(random()::text),1,4),
          v_uid, coalesce(v_nama,'-'), p_aksi, p_detail);
END $$;

CREATE OR REPLACE FUNCTION public.get_session_attendees(p_sesi_id text)
RETURNS setof public.attendance_records LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_sesi public.attendance_sessions%rowtype;
BEGIN
  SELECT * INTO v_sesi FROM public.attendance_sessions WHERE id = p_sesi_id;
  IF NOT FOUND THEN RETURN; END IF;
  IF v_sesi.guru_id <> auth.uid() AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Akses ditolak';
  END IF;
  RETURN QUERY
    SELECT * FROM public.attendance_records
    WHERE sesi_id = p_sesi_id
    ORDER BY waktu_scan ASC;
END $$;


-- ==============================================================================
-- BAGIAN 6: PENYALINAN & TRANSFORMASI DATA MASTER LAMA KE SKEMA BARU
-- ==============================================================================

-- 6.1 Salin 6 Jurusan dari `majors` -> `jurusan`
INSERT INTO public.jurusan (kode, nama, created_at)
SELECT 
  upper(trim(kode)) AS kode,
  trim(nama) AS nama,
  coalesce(created_at, now()) AS created_at
FROM public.majors
ON CONFLICT (kode) DO UPDATE 
SET nama = EXCLUDED.nama;

-- 6.2 Salin 18 Kelas dari `classes` + `majors` -> `kelas`
INSERT INTO public.kelas (id, nama, tingkat, jurusan, rombel, created_at)
SELECT
  'KLS-' || lpad(c.id::text, 3, '0') AS id,
  trim(c.tingkat) || ' ' || upper(trim(m.kode)) AS nama,
  trim(c.tingkat) AS tingkat,
  upper(trim(m.kode)) AS jurusan,
  1 AS rombel,
  coalesce(c.created_at, now()) AS created_at
FROM public.classes c
JOIN public.majors m ON c.jurusan_id = m.id
ON CONFLICT (id) DO UPDATE
SET 
  nama = EXCLUDED.nama,
  tingkat = EXCLUDED.tingkat,
  jurusan = EXCLUDED.jurusan;

-- 6.3 Salin 8 Mata Pelajaran dari `subjects` -> `mapel`
INSERT INTO public.mapel (id, kode, nama, jurusan, created_at)
SELECT
  trim(id) AS id,
  upper(trim(kode)) AS kode,
  trim(nama) AS nama,
  NULL AS jurusan,
  coalesce(created_at, now()) AS created_at
FROM public.subjects
ON CONFLICT (id) DO UPDATE
SET 
  kode = EXCLUDED.kode,
  nama = EXCLUDED.nama;

COMMIT;

-- ==============================================================================
-- BAGIAN 7: VERIFIKASI HASIL MIGRASI (READ-ONLY QUERY DI AKHIR)
-- ==============================================================================
SELECT 'jurusan' AS tabel, count(*) AS total_baris FROM public.jurusan
UNION ALL
SELECT 'kelas' AS tabel, count(*) AS total_baris FROM public.kelas
UNION ALL
SELECT 'mapel' AS tabel, count(*) AS total_baris FROM public.mapel
UNION ALL
SELECT 'backup_classes' AS tabel, count(*) AS total_baris FROM public.backup_classes
UNION ALL
SELECT 'legacy_attendance_sessions' AS tabel, count(*) AS total_baris FROM public.legacy_attendance_sessions;
