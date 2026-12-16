-- ==============================================================================
-- Absensi360 — Fitur Informasi Sekolah & Status Baca Siswa
-- File migrasi lokal (BELUM dijalankan ke Supabase produksi).
--
-- Tujuan:
--   1. Menyediakan tabel public.informasi_sekolah untuk pengumuman Admin
--      dengan sasaran 'semua_siswa' atau 'kelas' tertentu.
--   2. Menyediakan tabel public.informasi_sekolah_reads untuk status dibaca
--      per siswa secara aman dan anti-duplikat.
--   3. Menjamin keamanan RLS + Trigger:
--      - Hanya Admin aktif (role='admin' AND status='aktif') yang dapat
--        membuat, mengubah, dan menghapus informasi.
--      - Siswa aktif hanya dapat membaca informasi terbit yang ditujukan
--        ke seluruh siswa atau kelasnya sendiri.
--      - Siswa hanya dapat mencatat/memperbarui status dibaca miliknya sendiri
--        atas informasi yang memang berhak dibacanya.
--      - Guru dan non-admin tidak mendapat hak menulis/membuat informasi.
-- ==============================================================================

BEGIN;

-- 1. Tabel utama: public.informasi_sekolah
CREATE TABLE IF NOT EXISTS public.informasi_sekolah (
  id                text PRIMARY KEY DEFAULT (
    'INF-' || to_char(now(), 'YYYYMMDDHH24MISSMS') || '-' || substr(md5(random()::text), 1, 4)
  ),
  judul             text NOT NULL CHECK (length(trim(judul)) > 0),
  isi               text NOT NULL CHECK (length(trim(isi)) > 0),
  target_type       text NOT NULL CHECK (target_type IN ('semua_siswa', 'kelas')),
  target_kelas_id   text REFERENCES public.kelas(id) ON DELETE SET NULL,
  target_kelas_nama text,
  created_by        uuid REFERENCES public.profiles(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_by_nama   text,
  is_published      boolean NOT NULL DEFAULT true,
  published_at      timestamptz NOT NULL DEFAULT now(),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_informasi_target_konsisten CHECK (
    (target_type = 'semua_siswa' AND target_kelas_id IS NULL AND target_kelas_nama IS NULL)
    OR
    (target_type = 'kelas' AND (target_kelas_id IS NOT NULL OR NULLIF(trim(coalesce(target_kelas_nama, '')), '') IS NOT NULL))
  )
);

CREATE INDEX IF NOT EXISTS idx_info_sekolah_pub
  ON public.informasi_sekolah (is_published, published_at DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_info_sekolah_target
  ON public.informasi_sekolah (target_type, target_kelas_id);

-- 2. Tabel status baca per siswa: public.informasi_sekolah_reads
CREATE TABLE IF NOT EXISTS public.informasi_sekolah_reads (
  informasi_id text NOT NULL REFERENCES public.informasi_sekolah(id) ON DELETE CASCADE,
  siswa_id     uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  read_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (informasi_id, siswa_id)
);

CREATE INDEX IF NOT EXISTS idx_info_reads_siswa
  ON public.informasi_sekolah_reads (siswa_id, read_at DESC);

-- 3. Helper keamanan & resolusi kelas (self-contained, search_path='')
CREATE OR REPLACE FUNCTION public.is_info_active_admin()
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

CREATE OR REPLACE FUNCTION public.info_norm_kelas(p_val text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT NULLIF(UPPER(REGEXP_REPLACE(TRIM(COALESCE(p_val, '')), '\s+', ' ', 'g')), '');
$$;

CREATE OR REPLACE FUNCTION public.info_resolve_kelas(p_raw text, p_jurusan text DEFAULT NULL)
RETURNS TABLE(kelas_id text, kelas_nama text)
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
  v_cnt       integer;
BEGIN
  IF v_raw IS NULL AND v_jur IS NULL THEN
    RETURN QUERY SELECT NULL::text, NULL::text;
    RETURN;
  END IF;

  IF v_raw IS NOT NULL THEN
    SELECT k.id, k.nama INTO v_id, v_nama
    FROM public.kelas k
    WHERE k.id = v_raw
    LIMIT 1;
    IF FOUND THEN
      RETURN QUERY SELECT v_id, v_nama;
      RETURN;
    END IF;
  END IF;

  IF v_raw IS NOT NULL AND v_raw ~* '^KLS[-_]' THEN
    RETURN QUERY SELECT v_raw, NULL::text;
    RETURN;
  END IF;

  v_norm_raw := public.info_norm_kelas(v_raw);
  IF v_raw IS NOT NULL AND v_raw ~* '^(X|XI|XII)$' AND v_jur IS NOT NULL THEN
    v_norm_comb := public.info_norm_kelas(v_raw || ' ' || v_jur);
  END IF;

  IF v_norm_raw IS NOT NULL THEN
    SELECT COUNT(*) INTO v_cnt
    FROM public.kelas k
    WHERE public.info_norm_kelas(k.nama) = v_norm_raw;
    IF v_cnt = 1 THEN
      SELECT k.id, k.nama INTO v_id, v_nama
      FROM public.kelas k
      WHERE public.info_norm_kelas(k.nama) = v_norm_raw
      LIMIT 1;
      RETURN QUERY SELECT v_id, v_nama;
      RETURN;
    END IF;
  END IF;

  IF v_norm_comb IS NOT NULL THEN
    SELECT COUNT(*) INTO v_cnt
    FROM public.kelas k
    WHERE public.info_norm_kelas(k.nama) = v_norm_comb;
    IF v_cnt = 1 THEN
      SELECT k.id, k.nama INTO v_id, v_nama
      FROM public.kelas k
      WHERE public.info_norm_kelas(k.nama) = v_norm_comb
      LIMIT 1;
      RETURN QUERY SELECT v_id, v_nama;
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
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.siswa_can_read_informasi(
  p_target_type text,
  p_target_kelas_id text,
  p_target_kelas_nama text
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid        uuid := auth.uid();
  v_pr         public.profiles%ROWTYPE;
  v_sk_id      text;
  v_sk_nama    text;
  v_tk_id      text;
  v_tk_nama    text;
BEGIN
  IF v_uid IS NULL THEN
    RETURN false;
  END IF;

  SELECT * INTO v_pr FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND
     OR LOWER(TRIM(COALESCE(v_pr.role::text, ''))) <> 'siswa'
     OR LOWER(TRIM(COALESCE(v_pr.status::text, ''))) <> 'aktif' THEN
    RETURN false;
  END IF;

  IF p_target_type = 'semua_siswa' THEN
    RETURN true;
  END IF;

  IF p_target_type <> 'kelas' THEN
    RETURN false;
  END IF;

  IF NULLIF(TRIM(COALESCE(v_pr.kelas, '')), '') IS NULL THEN
    RETURN false;
  END IF;

  SELECT kelas_id, kelas_nama INTO v_sk_id, v_sk_nama
  FROM public.info_resolve_kelas(v_pr.kelas, v_pr.jurusan);

  SELECT kelas_id, kelas_nama INTO v_tk_id, v_tk_nama
  FROM public.info_resolve_kelas(
    COALESCE(NULLIF(TRIM(COALESCE(p_target_kelas_id, '')), ''), p_target_kelas_nama),
    NULL
  );

  IF v_sk_id IS NOT NULL AND v_tk_id IS NOT NULL THEN
    RETURN v_sk_id = v_tk_id;
  END IF;

  IF v_sk_nama IS NOT NULL AND v_tk_nama IS NOT NULL
     AND v_sk_nama !~* '^KLS[-_]' AND v_tk_nama !~* '^KLS[-_]' THEN
    RETURN public.info_norm_kelas(v_sk_nama) = public.info_norm_kelas(v_tk_nama);
  END IF;

  RETURN false;
END;
$$;

-- 4. Trigger validasi & metadata penulis pada public.informasi_sekolah
CREATE OR REPLACE FUNCTION public.validate_informasi_sekolah()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid   uuid := auth.uid();
  v_admin public.profiles%ROWTYPE;
  v_kelas public.kelas%ROWTYPE;
BEGIN
  IF NOT public.is_info_active_admin() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Admin aktif yang dapat mengelola informasi sekolah.';
  END IF;

  NEW.judul := TRIM(COALESCE(NEW.judul, ''));
  NEW.isi := TRIM(COALESCE(NEW.isi, ''));
  IF NEW.judul = '' THEN
    RAISE EXCEPTION 'Judul informasi wajib diisi.';
  END IF;
  IF NEW.isi = '' THEN
    RAISE EXCEPTION 'Isi informasi wajib diisi.';
  END IF;

  IF NEW.target_type = 'semua_siswa' THEN
    NEW.target_kelas_id := NULL;
    NEW.target_kelas_nama := NULL;
  ELSIF NEW.target_type = 'kelas' THEN
    NEW.target_kelas_id := NULLIF(TRIM(COALESCE(NEW.target_kelas_id, '')), '');
    IF NEW.target_kelas_id IS NULL THEN
      RAISE EXCEPTION 'Kelas tujuan wajib dipilih jika sasaran adalah kelas tertentu.';
    END IF;
    SELECT * INTO v_kelas FROM public.kelas WHERE id = NEW.target_kelas_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Kelas tujuan yang dipilih tidak ditemukan.';
    END IF;
    NEW.target_kelas_nama := v_kelas.nama;
  ELSE
    RAISE EXCEPTION 'Sasaran penerima tidak valid.';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NULLIF(TRIM(COALESCE(NEW.id, '')), '') IS NULL THEN
      NEW.id := 'INF-' || to_char(now(), 'YYYYMMDDHH24MISSMS') || '-' || substr(md5(random()::text), 1, 4);
    END IF;
    IF v_uid IS NOT NULL THEN
      NEW.created_by := v_uid;
      SELECT * INTO v_admin FROM public.profiles WHERE id = v_uid;
      IF FOUND THEN
        NEW.created_by_nama := v_admin.nama;
      END IF;
    END IF;
    IF NEW.published_at IS NULL THEN
      NEW.published_at := now();
    END IF;
    NEW.created_at := COALESCE(NEW.created_at, now());
  ELSE
    NEW.created_by := OLD.created_by;
    NEW.created_by_nama := OLD.created_by_nama;
    NEW.created_at := OLD.created_at;
    IF NEW.published_at IS NULL THEN
      NEW.published_at := OLD.published_at;
    END IF;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_informasi_sekolah ON public.informasi_sekolah;
CREATE TRIGGER trg_validate_informasi_sekolah
  BEFORE INSERT OR UPDATE ON public.informasi_sekolah
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_informasi_sekolah();

-- 5. Row Level Security (RLS)
ALTER TABLE public.informasi_sekolah ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.informasi_sekolah_reads ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_info_admin_all ON public.informasi_sekolah;
CREATE POLICY p_info_admin_all ON public.informasi_sekolah
  FOR ALL
  USING (public.is_info_active_admin())
  WITH CHECK (public.is_info_active_admin());

DROP POLICY IF EXISTS p_info_siswa_read ON public.informasi_sekolah;
CREATE POLICY p_info_siswa_read ON public.informasi_sekolah
  FOR SELECT
  USING (
    is_published = true
    AND public.siswa_can_read_informasi(target_type, target_kelas_id, target_kelas_nama)
  );

DROP POLICY IF EXISTS p_info_reads_siswa_select ON public.informasi_sekolah_reads;
CREATE POLICY p_info_reads_siswa_select ON public.informasi_sekolah_reads
  FOR SELECT
  USING (siswa_id = auth.uid() OR public.is_info_active_admin());

DROP POLICY IF EXISTS p_info_reads_siswa_insert ON public.informasi_sekolah_reads;
CREATE POLICY p_info_reads_siswa_insert ON public.informasi_sekolah_reads
  FOR INSERT
  WITH CHECK (
    siswa_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.informasi_sekolah i
      WHERE i.id = informasi_id
        AND i.is_published = true
        AND public.siswa_can_read_informasi(i.target_type, i.target_kelas_id, i.target_kelas_nama)
    )
  );

DROP POLICY IF EXISTS p_info_reads_siswa_update ON public.informasi_sekolah_reads;
CREATE POLICY p_info_reads_siswa_update ON public.informasi_sekolah_reads
  FOR UPDATE
  USING (siswa_id = auth.uid())
  WITH CHECK (
    siswa_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.informasi_sekolah i
      WHERE i.id = informasi_id
        AND i.is_published = true
        AND public.siswa_can_read_informasi(i.target_type, i.target_kelas_id, i.target_kelas_nama)
    )
  );

DROP POLICY IF EXISTS p_info_reads_admin_delete ON public.informasi_sekolah_reads;
CREATE POLICY p_info_reads_admin_delete ON public.informasi_sekolah_reads
  FOR DELETE
  USING (public.is_info_active_admin());

-- 6. Pembatasan GRANT/REVOKE
REVOKE ALL PRIVILEGES ON TABLE public.informasi_sekolah, public.informasi_sekolah_reads FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.informasi_sekolah TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.informasi_sekolah_reads TO authenticated;

REVOKE ALL ON FUNCTION public.is_info_active_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.info_norm_kelas(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.info_resolve_kelas(text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.siswa_can_read_informasi(text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.validate_informasi_sekolah() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.is_info_active_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.info_norm_kelas(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.info_resolve_kelas(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.siswa_can_read_informasi(text, text, text) TO authenticated;

-- 7. Aktifkan Supabase Realtime pada public.informasi_sekolah (opsional & idempoten)
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.informasi_sekolah;
EXCEPTION WHEN OTHERS THEN
  NULL;
END
$$;

COMMIT;
