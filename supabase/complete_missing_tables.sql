-- ==============================================================================
-- complete_missing_tables.sql (FINAL)
-- Sistem Presensi Digital MUPA â€” Absensi360
-- ==============================================================================
-- Tujuan: membuat 8 tabel yang belum ada di database live, dengan hak akses
-- yang konsisten, aman, dan dapat dijalankan ulang tanpa konflik.
--
-- DATABASE LIVE YANG SUDAH ADA:
--   - public.profiles (tidak disentuh)
--   - ENUM user_role, user_status (tidak disentuh)
--   - current_uid(), current_role(), is_admin(), is_guru(), touch_updated_at()
--   - Akun admin aktif yang sudah digunakan aplikasi
--
-- DILARANG:
--   - Mengubah public.profiles
--   - Mengubah, menghapus, atau membuat ulang ENUM
--   - Mengubah fungsi helper yang sudah ada
--   - Mengubah akun admin atau data Auth
--   - Menonaktifkan RLS
--   - Menggunakan service_role key di frontend
--   - DROP TABLE, TRUNCATE, atau DELETE data
--   - Menjalankan SQL ke database (ini hanya file lokal)
-- ==============================================================================

-- ==============================================================================
-- BAGIAN 1: TABEL (8 tabel, CREATE TABLE IF NOT EXISTS)
-- ==============================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS public.kelas (
  id          text PRIMARY KEY,
  nama        text NOT NULL,
  tingkat     text,
  jurusan     text,
  rombel      int,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.jurusan (
  kode        text PRIMARY KEY,
  nama        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.mapel (
  id          text PRIMARY KEY,
  kode        text,
  nama        text NOT NULL,
  jurusan     text,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.attendance_sessions (
  id             text PRIMARY KEY,
  token          text NOT NULL UNIQUE,
  guru_id        uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
  guru_nama      text,
  mapel_id       text REFERENCES public.mapel(id) ON DELETE SET NULL,
  mapel_nama     text,
  kelas_id       text REFERENCES public.kelas(id) ON DELETE SET NULL,
  kelas_nama     text,
  jurusan        text,
  tanggal        date NOT NULL,
  durasi_menit   int NOT NULL DEFAULT 10,
  expires_at     timestamptz NOT NULL,
  dibuka_pada    timestamptz NOT NULL DEFAULT now(),
  ditutup_pada   timestamptz,
  status         text NOT NULL DEFAULT 'aktif',
  jumlah_hadir   int NOT NULL DEFAULT 0,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.attendance_records (
  id            text PRIMARY KEY,
  sesi_id       text NOT NULL REFERENCES public.attendance_sessions(id) ON DELETE CASCADE,
  siswa_id      uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  siswa_nama    text,
  siswa_nis     text,
  kelas_id      text,
  kelas_nama    text,
  jurusan       text,
  mapel_id      text,
  mapel_nama    text,
  status        text NOT NULL DEFAULT 'hadir' CHECK (status IN ('hadir','izin','sakit','alpa','terlambat')),
  method        text NOT NULL DEFAULT 'qr',
  tanggal       date NOT NULL,
  jam           time,
  waktu_scan    timestamptz NOT NULL DEFAULT now(),
  catatan       text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (sesi_id, siswa_id)
);

CREATE TABLE IF NOT EXISTS public.parking_tickets (
  id            text PRIMARY KEY,
  nomor_tiket   text NOT NULL UNIQUE,
  siswa_id      uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  siswa_nama    text,
  nis           text,
  plat_nomor    text,
  waktu_masuk   timestamptz NOT NULL DEFAULT now(),
  waktu_keluar  timestamptz,
  status        text NOT NULL DEFAULT 'PARKIR' CHECK (status IN ('PARKIR','SUDAH KELUAR')),
  catatan       text,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.settings (
  id                text PRIMARY KEY DEFAULT 'school',
  nama_sekolah      text,
  school_lat        double precision,
  school_lng        double precision,
  parking_radius_m  int DEFAULT 100,
  jam_masuk         time DEFAULT '07:00',
  qr_duration_default int DEFAULT 10,
  updated_at        timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.activity_log (
  id         text PRIMARY KEY,
  actor_id   uuid,
  actor_nama text,
  aksi       text NOT NULL,
  detail     text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ------------------------------------------------------------------------------
-- 3. INDEKS (23 indeks)
-- ------------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_kelas_nama ON public.kelas (nama);
CREATE INDEX IF NOT EXISTS idx_kelas_tingkat ON public.kelas (tingkat);
CREATE INDEX IF NOT EXISTS idx_kelas_jurusan ON public.kelas (jurusan);

CREATE INDEX IF NOT EXISTS idx_jurusan_nama ON public.jurusan (nama);

CREATE INDEX IF NOT EXISTS idx_mapel_nama ON public.mapel (nama);
CREATE INDEX IF NOT EXISTS idx_mapel_kode ON public.mapel (kode);
CREATE INDEX IF NOT EXISTS idx_mapel_jurusan ON public.mapel (jurusan);

CREATE INDEX IF NOT EXISTS idx_sesi_guru ON public.attendance_sessions (guru_id);
CREATE INDEX IF NOT EXISTS idx_sesi_token ON public.attendance_sessions (token);
CREATE INDEX IF NOT EXISTS idx_sesi_tanggal ON public.attendance_sessions (tanggal);
CREATE INDEX IF NOT EXISTS idx_sesi_status ON public.attendance_sessions (status);
CREATE INDEX IF NOT EXISTS idx_sesi_kelas ON public.attendance_sessions (kelas_id);
CREATE INDEX IF NOT EXISTS idx_sesi_mapel ON public.attendance_sessions (mapel_id);
CREATE INDEX IF NOT EXISTS idx_sesi_expires ON public.attendance_sessions (expires_at);
CREATE INDEX IF NOT EXISTS idx_sesi_dibuka ON public.attendance_sessions (dibuka_pada);
CREATE INDEX IF NOT EXISTS idx_sesi_ditutup ON public.attendance_sessions (ditutup_pada);

CREATE INDEX IF NOT EXISTS idx_rec_sesi ON public.attendance_records (sesi_id);
CREATE INDEX IF NOT EXISTS idx_rec_siswa ON public.attendance_records (siswa_id);
CREATE INDEX IF NOT EXISTS idx_rec_tanggal ON public.attendance_records (tanggal);
CREATE INDEX IF NOT EXISTS idx_rec_kelas ON public.attendance_records (kelas_id);

CREATE INDEX IF NOT EXISTS idx_parkir_siswa ON public.parking_tickets (siswa_id);
CREATE INDEX IF NOT EXISTS idx_parkir_status ON public.parking_tickets (status);

CREATE INDEX IF NOT EXISTS idx_log_created ON public.activity_log (created_at DESC);

-- ------------------------------------------------------------------------------
-- 4. ROW LEVEL SECURITY (RLS) â€” TETAP AKTIF
-- ------------------------------------------------------------------------------
ALTER TABLE public.kelas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jurusan ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mapel ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.parking_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_log ENABLE ROW LEVEL SECURITY;






-- ---------- kelas ----------
DROP POLICY IF EXISTS p_kelas_read ON public.kelas;
CREATE POLICY p_kelas_read ON public.kelas
  FOR SELECT USING ( auth.uid() IS NOT NULL );

DROP POLICY IF EXISTS p_kelas_write ON public.kelas;
CREATE POLICY p_kelas_write ON public.kelas
  FOR ALL USING ( public.is_admin() ) WITH CHECK ( public.is_admin() );

-- ---------- jurusan ----------
DROP POLICY IF EXISTS p_jurusan_read ON public.jurusan;
CREATE POLICY p_jurusan_read ON public.jurusan
  FOR SELECT USING ( auth.uid() IS NOT NULL );

DROP POLICY IF EXISTS p_jurusan_write ON public.jurusan;
CREATE POLICY p_jurusan_write ON public.jurusan
  FOR ALL USING ( public.is_admin() ) WITH CHECK ( public.is_admin() );

-- ---------- mapel ----------
DROP POLICY IF EXISTS p_mapel_read ON public.mapel;
CREATE POLICY p_mapel_read ON public.mapel
  FOR SELECT USING ( auth.uid() IS NOT NULL );

DROP POLICY IF EXISTS p_mapel_write ON public.mapel;
CREATE POLICY p_mapel_write ON public.mapel
  FOR ALL USING ( public.is_admin() ) WITH CHECK ( public.is_admin() );


-- ---------- attendance_sessions ----------
-- Guru: hanya mengelola sesi miliknya (baca + tulis)
DROP POLICY IF EXISTS p_sesi_guru ON public.attendance_sessions;
CREATE POLICY p_sesi_guru ON public.attendance_sessions
  FOR ALL
  USING (
    public.current_role() = 'guru'
    AND guru_id = auth.uid()
  )
  WITH CHECK (
    public.current_role() = 'guru'
    AND guru_id = auth.uid()
  );

-- Admin: membaca SEMUA sesi, dan mengelola seluru sessi di database (tidak terbatas role)
DROP POLICY IF EXISTS p_sesi_admin ON public.attendance_sessions;
CREATE POLICY p_sesi_admin ON public.attendance_sessions
  FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Siswa: HANYA membaca sesi yang cocok dengan kelasnya (SELECT saja)
DROP POLICY IF EXISTS p_sesi_siswa_read ON public.attendance_sessions;
CREATE POLICY p_sesi_siswa_read ON public.attendance_sessions
  FOR SELECT
  USING (
    public.current_role() = 'siswa'
    AND EXISTS (
      SELECT 1 FROM public.profiles pr
      WHERE pr.id = auth.uid() AND pr.kelas = attendance_sessions.kelas_nama
    )
  );

-- ---------- attendance_records ----------
-- TANPA policy INSERT/UPDATE/DELETE untuk siapa pun (hanya via RPC submit_presensi)
-- SELECT diperbolehkan untuk siswa (melihat kode sesi & status), admin, dan guru
DROP POLICY IF EXISTS p_rec_read ON public.attendance_records;
CREATE POLICY p_rec_read ON public.attendance_records
  FOR SELECT
  USING (
    siswa_id = auth.uid()
    OR public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.attendance_sessions s
      WHERE s.id = attendance_records.sesi_id AND s.guru_id = auth.uid()
    )
  );

-- ---------- parking_tickets ----------
DROP POLICY IF EXISTS p_parkir_self ON public.parking_tickets;
CREATE POLICY p_parkir_self ON public.parking_tickets
  FOR ALL
  USING ( siswa_id = auth.uid() OR public.is_admin() )
  WITH CHECK ( siswa_id = auth.uid() OR public.is_admin() );

-- ---------- settings ----------
DROP POLICY IF EXISTS p_settings_read ON public.settings;
CREATE POLICY p_settings_read ON public.settings
  FOR SELECT USING ( auth.uid() IS NOT NULL );

DROP POLICY IF EXISTS p_settings_write ON public.settings;
CREATE POLICY p_settings_write ON public.settings
  FOR ALL USING ( public.is_admin() ) WITH CHECK ( public.is_admin() );

-- ---------- activity_log ----------
DROP POLICY IF EXISTS p_log_read ON public.activity_log;
CREATE POLICY p_log_read ON public.activity_log
  FOR SELECT USING ( public.is_admin() );

-- 12. FUNGSI RAPAT (RPC) â€” penulisan aman yang divalidasi di database
-- ------------------------------------------------------------------------------

-- ------------------------------------------------------------------------------
-- 13. HAK AKSES FUNGSI
-- ------------------------------------------------------------------------------
-- submit_presensi â€” dipanggil db.js: sb().rpc('submit_presensi', { p_token: token })
-- Validasi ketat: login, role siswa, status aktif, kelas cocok, sesi aktif & belum kadaluarsa.
-- Muat sesi dengan SELECT FOR UPDATE untuk mencegah race condition duplikasi.
-- Jumlah hadir +1 HANYA jika INSERT ke attendance_records berhasil.
-- response selalu JSON: { ok: boolean, [duplicated], message, [status], [record?] }
CREATE OR REPLACE FUNCTION public.submit_presensi(p_token text)
RETURNS json
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_uid        uuid := auth.uid();
  v_profile  public.profiles%ROWTYPE;
  v_sesi     public.attendance_sessions%ROWTYPE;
  v_rec_id   text;
  v_tanggal  date;
  v_jam      time;
  v_duplikat boolean := false;
  v_resp     json;
BEGIN
  IF v_uid IS NULL THEN
    v_resp := json_build_object('ok', false, 'message', 'Anda belum login.');
    RETURN v_resp;
  END IF;

  -- Baca profil siswa
  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND THEN
    v_resp := json_build_object('ok', false, 'message', 'Profil tidak ditemukan.');
    RETURN v_resp;
  END IF;
  IF v_profile.role <> 'siswa' THEN
    v_resp := json_build_object('ok', false, 'message', 'Hanya siswa yang dapat melakukan presensi.');
    RETURN v_resp;
  END IF;
  IF v_profile.status <> 'aktif' THEN
    v_resp := json_build_object('ok', false, 'message', 'Akun Anda tidak aktif.');
    RETURN v_resp;
  END IF;

  -- Lock sesi agar tidak ada siswa lain yang memproses presensi ganda secara bersamaan
  SELECT * INTO v_sesi FROM public.attendance_sessions WHERE token = p_token FOR UPDATE;

  IF NOT FOUND THEN
    v_resp := json_build_object('ok', false, 'message', 'QR tidak dikenali.');
    RETURN v_resp;
  END IF;

  IF v_sesi.status <> 'aktif' THEN
    v_resp := json_build_object('ok', false, 'message', 'Sesi presensi tidak aktif (' || v_sesi.status || ').');
    RETURN v_resp;
  END IF;

  IF now() > v_sesi.expires_at THEN
    -- Perbarui status sesi ke expired hanya jika sesi masih 'aktif'
    UPDATE public.attendance_sessions
    SET status = 'expired', ditutup_pada = now()
    WHERE id = v_sesi.id AND status = 'aktif';
    v_resp := json_build_object('ok', false, 'message', 'QR sudah kadaluarsa.');
    RETURN v_resp;
  END IF;

  -- Validasi kelas: siswa hanya boleh presensi jika kelas sesuai dengan sesi
  IF v_sesi.kelas_nama IS NULL OR TRIM(v_sesi.kelas_nama) = '' THEN
    v_resp := json_build_object('ok', false, 'message', 'Kelas sesi tidak valid.');
    RETURN v_resp;
  END IF;

  IF v_profile.kelas IS NULL OR TRIM(v_profile.kelas) = '' THEN
    v_resp := json_build_object('ok', false, 'message', 'Kelas siswa tidak valid.');
    RETURN v_resp;
  END IF;

  IF UPPER(TRIM(v_profile.kelas)) <> UPPER(TRIM(v_sesi.kelas_nama)) THEN
    v_resp := json_build_object('ok', false, 'message',
      'Anda bukan siswa kelas ' || v_sesi.kelas_nama || '.');
    RETURN v_resp;
  END IF;

  -- Cek duplikasi sesi: siswa sudah pernah presensi di sesi ini
  IF EXISTS (
    SELECT 1 FROM public.attendance_records
    WHERE sesi_id = v_sesi.id AND siswa_id = v_uid
  ) THEN
    v_duplikat := true;
    v_resp := json_build_object('ok', false, 'duplicated', true,
      'message', 'Anda sudah melakukan presensi untuk sesi ini.');
    RETURN v_resp;
  END IF;

  -- Semua pengecekan selesai â€” lanjutkan target penulisan
  v_tanggal := (now() AT TIME ZONE 'Asia/Jakarta')::date;
  v_jam := (now() AT TIME ZONE 'Asia/Jakarta')::time;
  v_rec_id := 'ATT-' || to_char(now(), 'YYYYMMDDHH24MISSMS') || '-' || substr(md5(random()::text), 1, 4);

  -- Cegah duplikasi di tingkat database: UNIQUE(sesi_id, siswa_id) berfungsi sebagai jaring pengaman
  BEGIN
    INSERT INTO public.attendance_records
      (id, sesi_id, siswa_id, siswa_nama, siswa_nis, kelas_id, kelas_nama, jurusan,
       mapel_id, mapel_nama, status, method, tanggal, jam, waktu_scan)
    VALUES
      (v_rec_id, v_sesi.id, v_uid, v_profile.nama, v_profile.nis, v_sesi.kelas_id, v_sesi.kelas_nama,
       COALESCE(v_profile.jurusan, v_sesi.jurusan), v_sesi.mapel_id, v_sesi.mapel_nama,
       'hadir', 'qr', v_tanggal, v_jam, now());

    -- Lanjutkan: ini hanya akan dieksekusi jika INSERT berhasil
    UPDATE public.attendance_sessions
    SET jumlah_hadir = jumlah_hadir + 1
    WHERE id = v_sesi.id AND status = 'aktif';

    v_resp := json_build_object('ok', true, 'status', 'hadir',
      'message', 'Presensi berhasil tercatat.',
      'record', json_build_object('id', v_rec_id));
    RETURN v_resp;

  EXCEPTION
    WHEN unique_violation THEN
      v_duplikat := true;
      v_resp := json_build_object('ok', false, 'duplicated', true,
        'message', 'Anda sudah melakukan presensi untuk sesi ini.');
      RETURN v_resp;
  END;
END $$;

-- log_activity â€” catat aktivitas (SECURITY DEFINER)
-- actor_id dan actor_nama HARUS berasal dari auth.uid() -> profiles (tidak dapat dimanipulasi klien)
CREATE OR REPLACE FUNCTION public.log_activity(p_aksi text, p_detail text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_uid   uuid := auth.uid();
  v_nama  text;
BEGIN
  IF v_uid IS NULL THEN RETURN; END IF;
  SELECT id, nama INTO v_uid, v_nama FROM public.profiles WHERE id = v_uid;
  IF v_uid IS NULL OR v_nama IS NULL THEN RETURN; END IF;

  -- Batasi panjang parameter agar tidak dapat menyimpan data berlebihan
  IF p_aksi IS NULL OR trim(p_aksi) = '' THEN
    RETURN;
  END IF;
  IF length(p_aksi) > 200 THEN
    p_aksi := left(trim(p_aksi), 200);
  END IF;
  IF length(p_detail) > 2000 THEN
    p_detail := left(trim(p_detail), 2000);
  END IF;

  INSERT INTO public.activity_log (id, actor_id, actor_nama, aksi, detail)
  VALUES ('LOG-' || to_char(now(), 'YYYYMMDDHH24MISSMS') || '-' || substr(md5(random()::text),1,4),
          v_uid, v_nama, p_aksi, p_detail);
END $$;

-- get_session_attendees â€” daftar siswa hadir pada sesi
-- Dipanggil db.js: sb().rpc('get_session_attendees', { p_sesi_id: sesiId })
CREATE OR REPLACE FUNCTION public.get_session_attendees(p_sesi_id text)
RETURNS SETOF public.attendance_records
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_sesi     public.attendance_sessions%ROWTYPE;
  v_uid      uuid := auth.uid();
  v_nama     text;
BEGIN
  -- Baca identitas pengguna â€” wajib ada sebelum akses apapun
  SELECT id, nama INTO v_uid, v_nama FROM public.profiles WHERE id = v_uid;
  IF v_uid IS NULL OR v_nama IS NULL THEN
    RETURN;
  END IF;

  -- Hanya admin atau guru yang punya sesi yang boleh mengambil daftar siswa
  SELECT * INTO v_sesi FROM public.attendance_sessions WHERE id = p_sesi_id;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- Admin: lihat seluruh peserta sesi
  IF public.is_admin() THEN
    RETURN QUERY
      SELECT r.* FROM public.attendance_records r
      WHERE r.sesi_id = p_sesi_id
      ORDER BY r.waktu_scan ASC;
    RETURN;
  END IF;

  -- Guru biasa: hanya jika role guru dan guru_id = auth.uid()
  IF public.current_role() = 'guru' AND v_sesi.guru_id = v_uid THEN
    RETURN QUERY
      SELECT r.* FROM public.attendance_records r
      WHERE r.sesi_id = p_sesi_id
      ORDER BY r.waktu_scan ASC;
    RETURN;
  END IF;

  -- Akses ditolak
  RETURN;
END $$;

-- ------------------------------------------------------------------------------
-- 14. HAK AKSES FUNGSI (GUNCANGAN RPC SAJA)
-- ------------------------------------------------------------------------------
-- Fungsi helper (current_uid, current_role, is_admin, is_guru, touch_updated_at)
-- sudah ada di database live â€” JANGAN disentuh.

-- Revoke EXECUTE dari PUBLIC dan anon (keamanan)
REVOKE EXECUTE ON FUNCTION public.submit_presensi(text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.log_activity(text,text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.get_session_attendees(text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.submit_presensi(text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.log_activity(text,text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.get_session_attendees(text) FROM anon;

-- Grant EXECUTE kepada authenticated (sesuai paket postgres)
GRANT EXECUTE ON FUNCTION public.submit_presensi(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.log_activity(text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_session_attendees(text) TO authenticated;
REVOKE ALL PRIVILEGES ON TABLE
  public.kelas,
  public.jurusan,
  public.mapel,
  public.attendance_sessions,
  public.attendance_records,
  public.parking_tickets,
  public.settings,
  public.activity_log
FROM anon, PUBLIC;

-- ****************************************************************************
-- PART 15. GRANT TABEL (Hak akses minimum sesuai policy)
-- ------------------------------------------------------------------------------
-- Hak akses tabel untuk role authenticated
-- RLS (Row Level Security) akan membatasi siapa yang dapat melakukan operasi tulis
-- bawah adalah grant dasar, dan policy RLS akan membatasi siapa yang dapat
-- melakukan operasi tulis secara nyata

-- Kelas, jurusan, mapel: authenticated boleh SELECT, INSERT, UPDATE, DELETE
GRANT SELECT ON public.kelas TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.kelas TO authenticated;

GRANT SELECT ON public.jurusan TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.jurusan TO authenticated;

GRANT SELECT ON public.mapel TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.mapel TO authenticated;

-- Attendance sessions: authenticated boleh SELECT, INSERT, UPDATE, DELETE
GRANT SELECT ON public.attendance_sessions TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.attendance_sessions TO authenticated;

-- Attendance records: hanya SELECT (penulisan melalui RPC submit_presensi)
GRANT SELECT ON public.attendance_records TO authenticated;

-- Parking tickets: SELECT, INSERT, UPDATE, DELETE untuk authenticated
GRANT SELECT, INSERT, UPDATE, DELETE ON public.parking_tickets TO authenticated;

-- Settings: SELECT, INSERT, UPDATE, DELETE untuk authenticated
GRANT SELECT, INSERT, UPDATE, DELETE ON public.settings TO authenticated;

-- Activity log: SELECT saja (penulisan melalui RPC log_activity)
GRANT SELECT ON public.activity_log TO authenticated;

-- ------------------------------------------------------------------------------
-- 16. KEMBALIKAN INTO TRANSACTION (idempoten)

-- ------------------------------------------------------------------------------

COMMIT;
