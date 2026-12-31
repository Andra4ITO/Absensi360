-- ==============================================================================
-- Absensi360 — Fitur Izin Siswa (Izin Sekolah & Izin Pelajaran)
-- File migrasi lokal untuk ditinjau (BELUM dijalankan ke Supabase produksi).
--
-- Prasyarat yang digunakan kembali (urutan migrasi wajib):
--   1. schema.sql / complete_missing_tables.sql (profiles, kelas, mapel, activity_log)
--   2. tahap1_wali_kelas.sql (kolom public.kelas.wali_kelas_id)
--   3. fitur_izin.sql (file ini)
--
-- Tabel baru:
--   1. public.izin_sekolah      (Siswa -> Wali Kelas -> Admin)
--   2. public.izin_pembelajaran (Siswa -> Guru Pengampu -> Admin & Wali Kelas)
--
-- Keamanan:
--   - RLS aktif pada kedua tabel.
--   - Tidak memberikan hak INSERT/UPDATE/DELETE langsung lewat PostgREST
--     untuk pengguna biasa; seluruh mutasi lewat RPC SECURITY DEFINER.
--   - Tidak mengubah tabel profiles, attendance_records, attendance_sessions,
--     kelas, mapel, settings, maupun akun pengguna.
-- ==============================================================================

BEGIN;

-- 0. Pemeriksaan prasyarat wajib sebelum membuat atau mengubah objek apa pun
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'kelas'
      AND column_name = 'wali_kelas_id'
  ) THEN
    RAISE EXCEPTION 'Prasyarat migrasi belum terpenuhi: kolom public.kelas.wali_kelas_id belum tersedia. Jalankan migrasi supabase/tahap1_wali_kelas.sql terlebih dahulu sebelum menjalankan supabase/fitur_izin.sql.';
  END IF;
END
$$;

-- 1. Tabel public.izin_sekolah
CREATE TABLE IF NOT EXISTS public.izin_sekolah (
  id              text PRIMARY KEY DEFAULT (
    'IZS-' || to_char(now(), 'YYYYMMDDHH24MISSMS') || '-' || substr(md5(random()::text), 1, 4)
  ),
  siswa_id        uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  siswa_nama      text NOT NULL,
  siswa_nis       text,
  kelas_id        text REFERENCES public.kelas(id) ON DELETE SET NULL,
  kelas_nama      text,
  jurusan         text,
  wali_kelas_id   uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  wali_kelas_nama text,
  jenis_izin      text NOT NULL CHECK (jenis_izin IN ('tidak_masuk', 'terlambat', 'pulang_awal')),
  tanggal         date NOT NULL,
  jam_perkiraan   text,
  alasan          text NOT NULL CHECK (length(trim(alasan)) > 0),
  bukti_url       text,
  status          text NOT NULL DEFAULT 'menunggu'
                    CHECK (status IN ('menunggu', 'disetujui', 'ditolak', 'dibatalkan')),
  catatan_wali    text,
  decided_by      uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  decided_by_nama text,
  decided_at      timestamptz,
  cancelled_at    timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_izin_sekolah_jam_perkiraan CHECK (
    jenis_izin = 'tidak_masuk' OR NULLIF(trim(coalesce(jam_perkiraan, '')), '') IS NOT NULL
  )
);

CREATE INDEX IF NOT EXISTS idx_izin_sekolah_siswa
  ON public.izin_sekolah (siswa_id, tanggal DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_izin_sekolah_kelas_status
  ON public.izin_sekolah (kelas_id, status, tanggal DESC);

CREATE INDEX IF NOT EXISTS idx_izin_sekolah_tanggal_status
  ON public.izin_sekolah (tanggal DESC, status);

CREATE UNIQUE INDEX IF NOT EXISTS idx_izin_sekolah_pending_uniq
  ON public.izin_sekolah (siswa_id, tanggal, jenis_izin)
  WHERE status = 'menunggu';

-- 2. Tabel public.izin_pembelajaran (Izin Pelajaran)
CREATE TABLE IF NOT EXISTS public.izin_pembelajaran (
  id              text PRIMARY KEY DEFAULT (
    'IZP-' || to_char(now(), 'YYYYMMDDHH24MISSMS') || '-' || substr(md5(random()::text), 1, 4)
  ),
  siswa_id        uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  siswa_nama      text NOT NULL,
  siswa_nis       text,
  kelas_id        text REFERENCES public.kelas(id) ON DELETE SET NULL,
  kelas_nama      text,
  jurusan         text,
  mapel_id        text REFERENCES public.mapel(id) ON DELETE SET NULL,
  mapel_nama      text NOT NULL,
  guru_id         uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  guru_nama       text NOT NULL,
  wali_kelas_id   uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  wali_kelas_nama text,
  tanggal         date NOT NULL,
  jam_pelajaran   text NOT NULL CHECK (length(trim(jam_pelajaran)) > 0),
  alasan          text NOT NULL CHECK (length(trim(alasan)) > 0),
  bukti_url       text,
  status          text NOT NULL DEFAULT 'menunggu'
                    CHECK (status IN ('menunggu', 'disetujui', 'ditolak', 'dibatalkan')),
  catatan_guru    text,
  decided_by      uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  decided_by_nama text,
  decided_at      timestamptz,
  cancelled_at    timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_izin_pembelajaran_siswa
  ON public.izin_pembelajaran (siswa_id, tanggal DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_izin_pembelajaran_guru
  ON public.izin_pembelajaran (guru_id, status, tanggal DESC);

CREATE INDEX IF NOT EXISTS idx_izin_pembelajaran_kelas_status
  ON public.izin_pembelajaran (kelas_id, status, tanggal DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_izin_pembelajaran_pending_uniq
  ON public.izin_pembelajaran (siswa_id, mapel_id, guru_id, tanggal, jam_pelajaran)
  WHERE status = 'menunggu';

-- 3. Helper keamanan & resolusi kelas (self-contained, search_path='')
CREATE OR REPLACE FUNCTION public.izin_norm_text(p_val text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT NULLIF(UPPER(REGEXP_REPLACE(TRIM(COALESCE(p_val, '')), '\s+', ' ', 'g')), '');
$$;

CREATE OR REPLACE FUNCTION public.izin_resolve_kelas(p_raw text, p_jurusan text DEFAULT NULL)
RETURNS TABLE(kelas_id text, kelas_nama text, wali_kelas_id uuid)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_raw       text := NULLIF(TRIM(COALESCE(p_raw, '')), '');
  v_jur       text := NULLIF(TRIM(COALESCE(p_jurusan, '')), '');
  v_norm_raw  text;
  v_norm_comb text;
  v_id        text;
  v_nama      text;
  v_wali      uuid;
  v_cnt       integer;
BEGIN
  IF v_raw IS NULL AND v_jur IS NULL THEN
    RETURN QUERY SELECT NULL::text, NULL::text, NULL::uuid;
    RETURN;
  END IF;

  IF v_raw IS NOT NULL THEN
    SELECT k.id, k.nama, k.wali_kelas_id INTO v_id, v_nama, v_wali
    FROM public.kelas k
    WHERE k.id = v_raw
    LIMIT 1;
    IF FOUND THEN
      RETURN QUERY SELECT v_id, v_nama, v_wali;
      RETURN;
    END IF;
  END IF;

  IF v_raw IS NOT NULL AND v_raw ~* '^KLS[-_]' THEN
    RETURN QUERY SELECT v_raw, NULL::text, NULL::uuid;
    RETURN;
  END IF;

  v_norm_raw := public.izin_norm_text(v_raw);
  IF v_raw IS NOT NULL AND v_raw ~* '^(X|XI|XII)$' AND v_jur IS NOT NULL THEN
    v_norm_comb := public.izin_norm_text(v_raw || ' ' || v_jur);
  END IF;

  IF v_norm_raw IS NOT NULL THEN
    SELECT COUNT(*) INTO v_cnt
    FROM public.kelas k
    WHERE public.izin_norm_text(k.nama) = v_norm_raw;
    IF v_cnt = 1 THEN
      SELECT k.id, k.nama, k.wali_kelas_id INTO v_id, v_nama, v_wali
      FROM public.kelas k
      WHERE public.izin_norm_text(k.nama) = v_norm_raw
      LIMIT 1;
      RETURN QUERY SELECT v_id, v_nama, v_wali;
      RETURN;
    END IF;
  END IF;

  IF v_norm_comb IS NOT NULL THEN
    SELECT COUNT(*) INTO v_cnt
    FROM public.kelas k
    WHERE public.izin_norm_text(k.nama) = v_norm_comb;
    IF v_cnt = 1 THEN
      SELECT k.id, k.nama, k.wali_kelas_id INTO v_id, v_nama, v_wali
      FROM public.kelas k
      WHERE public.izin_norm_text(k.nama) = v_norm_comb
      LIMIT 1;
      RETURN QUERY SELECT v_id, v_nama, v_wali;
      RETURN;
    END IF;
  END IF;

  RETURN QUERY SELECT
    NULL::text,
    COALESCE(
      CASE
        WHEN v_raw IS NOT NULL AND v_raw ~* '^(X|XI|XII)$' AND v_jur IS NOT NULL
        THEN REGEXP_REPLACE(TRIM(v_raw || ' ' || v_jur), '\s+', ' ', 'g')
        ELSE v_raw
      END,
      v_raw
    ),
    NULL::uuid;
END;
$$;

CREATE OR REPLACE FUNCTION public.is_izin_active_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    (LOWER(TRIM(COALESCE(auth.role(), ''))) = 'service_role')
    OR (
      auth.uid() IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = auth.uid()
          AND LOWER(TRIM(COALESCE(p.role::text, ''))) = 'admin'
          AND LOWER(TRIM(COALESCE(p.status::text, ''))) = 'aktif'
      )
    ),
    false
  );
$$;

CREATE OR REPLACE FUNCTION public.is_izin_active_guru()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid()
        AND LOWER(TRIM(COALESCE(p.role::text, ''))) = 'guru'
        AND LOWER(TRIM(COALESCE(p.status::text, ''))) = 'aktif'
    ),
    false
  );
$$;

CREATE OR REPLACE FUNCTION public.is_izin_wali_of_kelas(p_kelas_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    auth.uid() IS NOT NULL
    AND NULLIF(TRIM(COALESCE(p_kelas_id, '')), '') IS NOT NULL
    AND public.is_izin_active_guru()
    AND EXISTS (
      SELECT 1
      FROM public.kelas k
      WHERE k.id = p_kelas_id
        AND k.wali_kelas_id = auth.uid()
    ),
    false
  );
$$;

CREATE OR REPLACE FUNCTION public.izin_touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_izin_sekolah_touch ON public.izin_sekolah;
CREATE TRIGGER trg_izin_sekolah_touch
  BEFORE UPDATE ON public.izin_sekolah
  FOR EACH ROW
  EXECUTE FUNCTION public.izin_touch_updated_at();

DROP TRIGGER IF EXISTS trg_izin_pembelajaran_touch ON public.izin_pembelajaran;
CREATE TRIGGER trg_izin_pembelajaran_touch
  BEFORE UPDATE ON public.izin_pembelajaran
  FOR EACH ROW
  EXECUTE FUNCTION public.izin_touch_updated_at();

-- 4. Row Level Security (RLS)
ALTER TABLE public.izin_sekolah ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.izin_pembelajaran ENABLE ROW LEVEL SECURITY;

-- izin_sekolah SELECT:
--   - Siswa pemilik (siswa_id = auth.uid())
--   - Wali Kelas aktif dari kelas_id pengajuan
--   - Admin aktif
DROP POLICY IF EXISTS p_izs_select ON public.izin_sekolah;
CREATE POLICY p_izs_select ON public.izin_sekolah
  FOR SELECT
  USING (
    siswa_id = auth.uid()
    OR public.is_izin_active_admin()
    OR public.is_izin_wali_of_kelas(kelas_id)
  );

-- izin_pembelajaran SELECT:
--   - Siswa pemilik (siswa_id = auth.uid())
--   - Guru Pengampu aktif yang dituju (guru_id = auth.uid())
--   - Wali Kelas aktif dari kelas siswa (HANYA setelah diputuskan: disetujui / ditolak)
--   - Admin aktif
DROP POLICY IF EXISTS p_izp_select ON public.izin_pembelajaran;
CREATE POLICY p_izp_select ON public.izin_pembelajaran
  FOR SELECT
  USING (
    siswa_id = auth.uid()
    OR public.is_izin_active_admin()
    OR (guru_id = auth.uid() AND public.is_izin_active_guru())
    OR (
      status IN ('disetujui', 'ditolak')
      AND public.is_izin_wali_of_kelas(kelas_id)
    )
  );

-- 5. RPC: Daftar Guru Pengampu beserta penugasan Mapel (untuk form Izin Pelajaran Siswa)
-- Mengembalikan hanya metadata publik non-sensitif guru aktif yang memiliki subject_ids.
CREATE OR REPLACE FUNCTION public.list_guru_mapel_for_izin()
RETURNS json
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_res json;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sesi login tidak valid.';
  END IF;

  SELECT COALESCE(
    json_agg(
      json_build_object(
        'id', p.id,
        'nama', p.nama,
        'subject_ids', COALESCE(p.subject_ids, '{}'::text[])
      )
      ORDER BY p.nama ASC
    ),
    '[]'::json
  ) INTO v_res
  FROM public.profiles p
  WHERE LOWER(TRIM(COALESCE(p.role::text, ''))) = 'guru'
    AND LOWER(TRIM(COALESCE(p.status::text, ''))) = 'aktif'
    AND COALESCE(array_length(p.subject_ids, 1), 0) > 0;

  RETURN v_res;
END;
$$;

-- 6. RPC: Daftar siswa kelas perwalian (untuk Wali Kelas di Dashboard Guru)
CREATE OR REPLACE FUNCTION public.get_wali_kelas_students()
RETURNS json
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid   uuid := auth.uid();
  v_kelas public.kelas%ROWTYPE;
  v_res   json;
BEGIN
  IF NOT public.is_izin_active_guru() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Guru aktif yang diizinkan.';
  END IF;

  SELECT * INTO v_kelas
  FROM public.kelas
  WHERE wali_kelas_id = v_uid
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN '[]'::json;
  END IF;

  SELECT COALESCE(
    json_agg(
      json_build_object(
        'id', p.id,
        'nama', p.nama,
        'nis', p.nis,
        'kelas', p.kelas,
        'jurusan', p.jurusan,
        'status', p.status
      )
      ORDER BY p.nama ASC
    ),
    '[]'::json
  ) INTO v_res
  FROM public.profiles p
  CROSS JOIN LATERAL public.izin_resolve_kelas(p.kelas, p.jurusan) rk
  WHERE LOWER(TRIM(COALESCE(p.role::text, ''))) = 'siswa'
    AND LOWER(TRIM(COALESCE(p.status::text, ''))) = 'aktif'
    AND (
      rk.kelas_id = v_kelas.id
      OR (rk.kelas_id IS NULL AND public.izin_norm_text(rk.kelas_nama) = public.izin_norm_text(v_kelas.nama))
    );

  RETURN v_res;
END;
$$;

-- 7. RPC: Ajukan Izin Sekolah (Siswa -> Wali Kelas)
CREATE OR REPLACE FUNCTION public.ajukan_izin_sekolah(
  p_jenis_izin text,
  p_tanggal date,
  p_jam_perkiraan text DEFAULT NULL,
  p_alasan text DEFAULT NULL,
  p_bukti_url text DEFAULT NULL
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid        uuid := auth.uid();
  v_siswa      public.profiles%ROWTYPE;
  v_jenis      text := LOWER(TRIM(COALESCE(p_jenis_izin, '')));
  v_jam        text := NULLIF(TRIM(COALESCE(p_jam_perkiraan, '')), '');
  v_alasan     text := TRIM(COALESCE(p_alasan, ''));
  v_bukti      text := NULLIF(TRIM(COALESCE(p_bukti_url, '')), '');
  v_kelas_id   text;
  v_kelas_nama text;
  v_wali_id    uuid;
  v_wali_nama  text;
  v_row        public.izin_sekolah%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sesi login tidak valid. Silakan login kembali.';
  END IF;

  SELECT * INTO v_siswa FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND
     OR LOWER(TRIM(COALESCE(v_siswa.role::text, ''))) <> 'siswa'
     OR LOWER(TRIM(COALESCE(v_siswa.status::text, ''))) <> 'aktif' THEN
    RAISE EXCEPTION 'Hanya akun Siswa aktif yang dapat mengajukan izin.';
  END IF;

  IF v_jenis NOT IN ('tidak_masuk', 'terlambat', 'pulang_awal') THEN
    RAISE EXCEPTION 'Jenis izin sekolah tidak valid.';
  END IF;
  IF p_tanggal IS NULL THEN
    RAISE EXCEPTION 'Tanggal izin wajib diisi.';
  END IF;
  IF v_jenis = 'tidak_masuk' THEN
    v_jam := NULL;
  ELSIF v_jam IS NULL THEN
    RAISE EXCEPTION 'Jam perkiraan kedatangan atau kepulangan wajib diisi.';
  END IF;
  IF length(v_alasan) < 3 THEN
    RAISE EXCEPTION 'Alasan izin wajib diisi minimal 3 karakter.';
  END IF;
  IF length(v_alasan) > 1000 THEN
    RAISE EXCEPTION 'Alasan izin maksimal 1000 karakter.';
  END IF;
  IF v_bukti IS NOT NULL THEN
    IF length(v_bukti) > 450000 THEN
      RAISE EXCEPTION 'Ukuran file bukti pendukung terlalu besar.';
    END IF;
    IF v_bukti !~* '^data:image/(jpeg|jpg|png);base64,[A-Za-z0-9+/]+={0,2}$' THEN
      RAISE EXCEPTION 'Format bukti pendukung tidak valid (gunakan gambar JPG, JPEG, atau PNG).';
    END IF;
  END IF;

  SELECT rk.kelas_id, rk.kelas_nama, rk.wali_kelas_id
  INTO v_kelas_id, v_kelas_nama, v_wali_id
  FROM public.izin_resolve_kelas(v_siswa.kelas, v_siswa.jurusan) rk;

  IF v_kelas_id IS NULL THEN
    RAISE EXCEPTION 'Kelas siswa tidak ditemukan di master kelas. Hubungi Admin.';
  END IF;
  IF v_wali_id IS NULL THEN
    RAISE EXCEPTION 'Kelas Anda (%) belum memiliki Wali Kelas aktif. Hubungi Admin.', COALESCE(v_kelas_nama, v_kelas_id);
  END IF;

  SELECT nama INTO v_wali_nama
  FROM public.profiles
  WHERE id = v_wali_id
    AND LOWER(TRIM(COALESCE(role::text, ''))) = 'guru'
    AND LOWER(TRIM(COALESCE(status::text, ''))) = 'aktif';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Wali Kelas untuk kelas Anda sedang nonaktif. Hubungi Admin.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.izin_sekolah
    WHERE siswa_id = v_uid
      AND tanggal = p_tanggal
      AND jenis_izin = v_jenis
      AND status = 'menunggu'
  ) THEN
    RAISE EXCEPTION 'Pengajuan izin sekolah aktif dengan jenis dan tanggal tersebut sudah ada dan masih menunggu persetujuan.';
  END IF;

  BEGIN
    INSERT INTO public.izin_sekolah (
      siswa_id, siswa_nama, siswa_nis,
      kelas_id, kelas_nama, jurusan,
      wali_kelas_id, wali_kelas_nama,
      jenis_izin, tanggal, jam_perkiraan, alasan, bukti_url, status
    ) VALUES (
      v_uid, v_siswa.nama, v_siswa.nis,
      v_kelas_id, COALESCE(v_kelas_nama, v_siswa.kelas), v_siswa.jurusan,
      v_wali_id, v_wali_nama,
      v_jenis, p_tanggal, v_jam, v_alasan, v_bukti, 'menunggu'
    )
    RETURNING * INTO v_row;
  EXCEPTION
    WHEN unique_violation THEN
      RAISE EXCEPTION 'Pengajuan izin sekolah aktif dengan jenis dan tanggal tersebut sudah ada dan masih menunggu persetujuan.';
  END;

  INSERT INTO public.activity_log (id, actor_id, actor_nama, aksi, detail)
  VALUES (
    'LOG-' || to_char(now(), 'YYYYMMDDHH24MISSMS') || '-' || substr(md5(random()::text), 1, 4),
    v_uid, v_siswa.nama, 'ajukan_izin_sekolah',
    'Izin ' || v_jenis || ' tgl ' || p_tanggal::text || ' (' || COALESCE(v_kelas_nama, '-') || ')'
  );

  RETURN row_to_json(v_row);
END;
$$;

-- 8. RPC: Batalkan Izin Sekolah (hanya Siswa pemilik saat masih 'menunggu')
CREATE OR REPLACE FUNCTION public.batalkan_izin_sekolah(p_izin_id text)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.izin_sekolah%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sesi login tidak valid.';
  END IF;

  SELECT * INTO v_row
  FROM public.izin_sekolah
  WHERE id = p_izin_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Data pengajuan izin tidak ditemukan.';
  END IF;
  IF v_row.siswa_id <> v_uid THEN
    RAISE EXCEPTION 'Akses ditolak: Anda hanya dapat membatalkan pengajuan milik sendiri.';
  END IF;
  IF v_row.status <> 'menunggu' THEN
    RAISE EXCEPTION 'Hanya pengajuan berstatus Menunggu Persetujuan yang dapat dibatalkan.';
  END IF;

  UPDATE public.izin_sekolah
  SET status = 'dibatalkan',
      cancelled_at = now()
  WHERE id = p_izin_id
  RETURNING * INTO v_row;

  RETURN row_to_json(v_row);
END;
$$;

-- 9. RPC: Proses Persetujuan / Penolakan Izin Sekolah (HANYA Wali Kelas kelas siswa)
CREATE OR REPLACE FUNCTION public.proses_izin_sekolah(
  p_izin_id text,
  p_keputusan text,
  p_catatan text DEFAULT NULL
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid       uuid := auth.uid();
  v_guru      public.profiles%ROWTYPE;
  v_row       public.izin_sekolah%ROWTYPE;
  v_keputusan text := LOWER(TRIM(COALESCE(p_keputusan, '')));
  v_catatan   text := NULLIF(TRIM(COALESCE(p_catatan, '')), '');
BEGIN
  IF NOT public.is_izin_active_guru() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Guru aktif yang dapat memproses izin.';
  END IF;

  SELECT * INTO v_guru FROM public.profiles WHERE id = v_uid;

  IF v_keputusan NOT IN ('disetujui', 'ditolak') THEN
    RAISE EXCEPTION 'Keputusan harus Disetujui atau Ditolak.';
  END IF;

  SELECT * INTO v_row
  FROM public.izin_sekolah
  WHERE id = p_izin_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pengajuan izin sekolah tidak ditemukan.';
  END IF;

  IF NOT public.is_izin_wali_of_kelas(v_row.kelas_id) THEN
    RAISE EXCEPTION 'Akses ditolak: Anda bukan Wali Kelas aktif untuk kelas siswa ini.';
  END IF;

  IF v_row.status <> 'menunggu' THEN
    RAISE EXCEPTION 'Pengajuan ini sudah diproses (%) dan tidak dapat diubah.', v_row.status;
  END IF;

  IF v_keputusan = 'ditolak' AND v_catatan IS NULL THEN
    RAISE EXCEPTION 'Catatan alasan wajib diisi saat menolak pengajuan izin.';
  END IF;

  UPDATE public.izin_sekolah
  SET status = v_keputusan,
      catatan_wali = v_catatan,
      wali_kelas_id = v_uid,
      wali_kelas_nama = v_guru.nama,
      decided_by = v_uid,
      decided_by_nama = v_guru.nama,
      decided_at = now()
  WHERE id = p_izin_id
  RETURNING * INTO v_row;

  INSERT INTO public.activity_log (id, actor_id, actor_nama, aksi, detail)
  VALUES (
    'LOG-' || to_char(now(), 'YYYYMMDDHH24MISSMS') || '-' || substr(md5(random()::text), 1, 4),
    v_uid, v_guru.nama, 'proses_izin_sekolah',
    v_keputusan || ' izin ' || v_row.siswa_nama || ' (' || v_row.jenis_izin || ' ' || v_row.tanggal::text || ')'
  );

  RETURN row_to_json(v_row);
END;
$$;

-- 10. RPC: Ajukan Izin Pelajaran (Siswa -> Guru Pengampu mapel yang sesuai)
CREATE OR REPLACE FUNCTION public.ajukan_izin_pembelajaran(
  p_mapel_id text,
  p_guru_id uuid,
  p_tanggal date,
  p_jam_pelajaran text,
  p_alasan text,
  p_bukti_url text DEFAULT NULL
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid        uuid := auth.uid();
  v_siswa      public.profiles%ROWTYPE;
  v_guru       public.profiles%ROWTYPE;
  v_mapel      public.mapel%ROWTYPE;
  v_jam        text := TRIM(COALESCE(p_jam_pelajaran, ''));
  v_alasan     text := TRIM(COALESCE(p_alasan, ''));
  v_bukti      text := NULLIF(TRIM(COALESCE(p_bukti_url, '')), '');
  v_kelas_id   text;
  v_kelas_nama text;
  v_wali_id    uuid;
  v_wali_nama  text;
  v_row        public.izin_pembelajaran%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sesi login tidak valid. Silakan login kembali.';
  END IF;

  SELECT * INTO v_siswa FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND
     OR LOWER(TRIM(COALESCE(v_siswa.role::text, ''))) <> 'siswa'
     OR LOWER(TRIM(COALESCE(v_siswa.status::text, ''))) <> 'aktif' THEN
    RAISE EXCEPTION 'Hanya akun Siswa aktif yang dapat mengajukan izin pelajaran.';
  END IF;

  IF NULLIF(TRIM(COALESCE(p_mapel_id, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Mata pelajaran wajib dipilih.';
  END IF;
  IF p_guru_id IS NULL THEN
    RAISE EXCEPTION 'Guru pengampu wajib dipilih.';
  END IF;
  IF p_tanggal IS NULL THEN
    RAISE EXCEPTION 'Tanggal wajib diisi.';
  END IF;
  IF v_jam = '' THEN
    RAISE EXCEPTION 'Jam pelajaran wajib diisi.';
  END IF;
  IF length(v_alasan) < 3 THEN
    RAISE EXCEPTION 'Alasan izin wajib diisi minimal 3 karakter.';
  END IF;
  IF length(v_alasan) > 1000 THEN
    RAISE EXCEPTION 'Alasan izin maksimal 1000 karakter.';
  END IF;
  IF v_bukti IS NOT NULL THEN
    IF length(v_bukti) > 450000 THEN
      RAISE EXCEPTION 'Ukuran file bukti pendukung terlalu besar.';
    END IF;
    IF v_bukti !~* '^data:image/(jpeg|jpg|png);base64,[A-Za-z0-9+/]+={0,2}$' THEN
      RAISE EXCEPTION 'Format bukti pendukung tidak valid (gunakan gambar JPG, JPEG, atau PNG).';
    END IF;
  END IF;

  SELECT * INTO v_mapel FROM public.mapel WHERE id = p_mapel_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Mata pelajaran yang dipilih tidak ditemukan.';
  END IF;

  SELECT * INTO v_guru FROM public.profiles WHERE id = p_guru_id;
  IF NOT FOUND
     OR LOWER(TRIM(COALESCE(v_guru.role::text, ''))) <> 'guru'
     OR LOWER(TRIM(COALESCE(v_guru.status::text, ''))) <> 'aktif' THEN
    RAISE EXCEPTION 'Guru pengampu yang dipilih tidak valid atau nonaktif.';
  END IF;

  -- Validasi ketat penugasan mata pelajaran Guru
  IF NOT (p_mapel_id = ANY(COALESCE(v_guru.subject_ids, '{}'::text[]))) THEN
    RAISE EXCEPTION 'Guru % tidak ditugaskan mengampu mata pelajaran %.', v_guru.nama, v_mapel.nama;
  END IF;

  SELECT rk.kelas_id, rk.kelas_nama, rk.wali_kelas_id
  INTO v_kelas_id, v_kelas_nama, v_wali_id
  FROM public.izin_resolve_kelas(v_siswa.kelas, v_siswa.jurusan) rk;

  IF v_wali_id IS NOT NULL THEN
    SELECT nama INTO v_wali_nama FROM public.profiles WHERE id = v_wali_id;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.izin_pembelajaran
    WHERE siswa_id = v_uid
      AND mapel_id = p_mapel_id
      AND guru_id = p_guru_id
      AND tanggal = p_tanggal
      AND jam_pelajaran = v_jam
      AND status = 'menunggu'
  ) THEN
    RAISE EXCEPTION 'Pengajuan izin pelajaran aktif untuk mata pelajaran, tanggal, dan jam tersebut sudah ada dan masih menunggu persetujuan.';
  END IF;

  BEGIN
    INSERT INTO public.izin_pembelajaran (
      siswa_id, siswa_nama, siswa_nis,
      kelas_id, kelas_nama, jurusan,
      mapel_id, mapel_nama, guru_id, guru_nama,
      wali_kelas_id, wali_kelas_nama,
      tanggal, jam_pelajaran, alasan, bukti_url, status
    ) VALUES (
      v_uid, v_siswa.nama, v_siswa.nis,
      v_kelas_id, COALESCE(v_kelas_nama, v_siswa.kelas), v_siswa.jurusan,
      v_mapel.id, v_mapel.nama, v_guru.id, v_guru.nama,
      v_wali_id, v_wali_nama,
      p_tanggal, v_jam, v_alasan, v_bukti, 'menunggu'
    )
    RETURNING * INTO v_row;
  EXCEPTION
    WHEN unique_violation THEN
      RAISE EXCEPTION 'Pengajuan izin pelajaran aktif untuk mata pelajaran, tanggal, dan jam tersebut sudah ada dan masih menunggu persetujuan.';
  END;

  INSERT INTO public.activity_log (id, actor_id, actor_nama, aksi, detail)
  VALUES (
    'LOG-' || to_char(now(), 'YYYYMMDDHH24MISSMS') || '-' || substr(md5(random()::text), 1, 4),
    v_uid, v_siswa.nama, 'ajukan_izin_pembelajaran',
    'Izin mapel ' || v_mapel.nama || ' (' || v_jam || ') ke ' || v_guru.nama
  );

  RETURN row_to_json(v_row);
END;
$$;

-- 11. RPC: Batalkan Izin Pelajaran (Siswa pemilik saat 'menunggu')
CREATE OR REPLACE FUNCTION public.batalkan_izin_pembelajaran(p_izin_id text)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.izin_pembelajaran%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sesi login tidak valid.';
  END IF;

  SELECT * INTO v_row
  FROM public.izin_pembelajaran
  WHERE id = p_izin_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Data pengajuan izin pelajaran tidak ditemukan.';
  END IF;
  IF v_row.siswa_id <> v_uid THEN
    RAISE EXCEPTION 'Akses ditolak: Anda hanya dapat membatalkan pengajuan milik sendiri.';
  END IF;
  IF v_row.status <> 'menunggu' THEN
    RAISE EXCEPTION 'Hanya pengajuan berstatus Menunggu Persetujuan yang dapat dibatalkan.';
  END IF;

  UPDATE public.izin_pembelajaran
  SET status = 'dibatalkan',
      cancelled_at = now()
  WHERE id = p_izin_id
  RETURNING * INTO v_row;

  RETURN row_to_json(v_row);
END;
$$;

-- 12. RPC: Proses Persetujuan / Penolakan Izin Pelajaran (HANYA Guru Pengampu mapel tersebut)
CREATE OR REPLACE FUNCTION public.proses_izin_pembelajaran(
  p_izin_id text,
  p_keputusan text,
  p_catatan text DEFAULT NULL
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid       uuid := auth.uid();
  v_guru      public.profiles%ROWTYPE;
  v_row       public.izin_pembelajaran%ROWTYPE;
  v_keputusan text := LOWER(TRIM(COALESCE(p_keputusan, '')));
  v_catatan   text := NULLIF(TRIM(COALESCE(p_catatan, '')), '');
BEGIN
  IF NOT public.is_izin_active_guru() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Guru aktif yang dapat memproses izin pelajaran.';
  END IF;

  SELECT * INTO v_guru FROM public.profiles WHERE id = v_uid;

  IF v_keputusan NOT IN ('disetujui', 'ditolak') THEN
    RAISE EXCEPTION 'Keputusan harus Disetujui atau Ditolak.';
  END IF;

  SELECT * INTO v_row
  FROM public.izin_pembelajaran
  WHERE id = p_izin_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pengajuan izin pelajaran tidak ditemukan.';
  END IF;

  IF v_row.guru_id <> v_uid THEN
    RAISE EXCEPTION 'Akses ditolak: Anda bukan Guru pengampu yang dituju pada pengajuan ini.';
  END IF;

  IF v_row.mapel_id IS NOT NULL
     AND NOT (v_row.mapel_id = ANY(COALESCE(v_guru.subject_ids, '{}'::text[]))) THEN
    RAISE EXCEPTION 'Akses ditolak: Anda tidak lagi ditugaskan mengampu mata pelajaran ini.';
  END IF;

  IF v_row.status <> 'menunggu' THEN
    RAISE EXCEPTION 'Pengajuan ini sudah diproses (%) dan tidak dapat diubah.', v_row.status;
  END IF;

  IF v_keputusan = 'ditolak' AND v_catatan IS NULL THEN
    RAISE EXCEPTION 'Catatan alasan wajib diisi saat menolak pengajuan izin pelajaran.';
  END IF;

  UPDATE public.izin_pembelajaran
  SET status = v_keputusan,
      catatan_guru = v_catatan,
      decided_by = v_uid,
      decided_by_nama = v_guru.nama,
      decided_at = now()
  WHERE id = p_izin_id
  RETURNING * INTO v_row;

  INSERT INTO public.activity_log (id, actor_id, actor_nama, aksi, detail)
  VALUES (
    'LOG-' || to_char(now(), 'YYYYMMDDHH24MISSMS') || '-' || substr(md5(random()::text), 1, 4),
    v_uid, v_guru.nama, 'proses_izin_pembelajaran',
    v_keputusan || ' izin pelajaran ' || v_row.siswa_nama || ' (' || v_row.mapel_nama || ')'
  );

  RETURN row_to_json(v_row);
END;
$$;

-- 13. GRANT / REVOKE ketat
REVOKE ALL PRIVILEGES ON TABLE public.izin_sekolah, public.izin_pembelajaran FROM PUBLIC, anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.izin_sekolah, public.izin_pembelajaran FROM authenticated;
GRANT SELECT ON TABLE public.izin_sekolah TO authenticated;
GRANT SELECT ON TABLE public.izin_pembelajaran TO authenticated;

-- Bersihkan signature helper lama (yang masih menerima p_uid) bila sempat ada di DB uji
DROP FUNCTION IF EXISTS public.is_izin_wali_of_kelas(text, uuid);
DROP FUNCTION IF EXISTS public.is_izin_active_guru(uuid);

REVOKE ALL ON FUNCTION public.izin_norm_text(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.izin_resolve_kelas(text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_izin_active_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_izin_active_guru() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_izin_wali_of_kelas(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.izin_touch_updated_at() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.list_guru_mapel_for_izin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_wali_kelas_students() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ajukan_izin_sekolah(text, date, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.batalkan_izin_sekolah(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.proses_izin_sekolah(text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ajukan_izin_pembelajaran(text, uuid, date, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.batalkan_izin_pembelajaran(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.proses_izin_pembelajaran(text, text, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.izin_norm_text(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.izin_resolve_kelas(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_izin_active_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_izin_active_guru() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_izin_wali_of_kelas(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_guru_mapel_for_izin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_wali_kelas_students() TO authenticated;
GRANT EXECUTE ON FUNCTION public.ajukan_izin_sekolah(text, date, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.batalkan_izin_sekolah(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.proses_izin_sekolah(text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ajukan_izin_pembelajaran(text, uuid, date, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.batalkan_izin_pembelajaran(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.proses_izin_pembelajaran(text, text, text) TO authenticated;

-- 14. Aktifkan Supabase Realtime secara idempoten (opsional jika publication tersedia)
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.izin_sekolah;
EXCEPTION WHEN OTHERS THEN
  NULL;
END
$$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.izin_pembelajaran;
EXCEPTION WHEN OTHERS THEN
  NULL;
END
$$;

COMMIT;
