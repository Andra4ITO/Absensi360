-- ==============================================================================
-- Absensi360 — Fix Validasi Kelas pada RPC submit_presensi & RLS p_sesi_siswa_read
-- Target:
--   1. Mengutamakan kelas_id sebagai kunci perbandingan kelas (tanpa pernah
--      membandingkan kelas_id dengan nama kelas secara langsung).
--   2. Fallback normalisasi nama kelas yang aman (trim, collapse spasi, uppercase)
--      hanya jika kelas_id tidak tersedia dan tidak ambigu.
--   3. Menolak siswa tanpa kelas, akun non-aktif, atau role selain siswa.
--   4. Idempoten, tanpa reset tabel, tanpa menghapus/mengubah data akun atau presensi.
-- Jalankan file ini di Supabase SQL Editor (Project -> SQL Editor).
-- ==============================================================================

BEGIN;

-- 1. Helper normalisasi nama kelas (trim + rapikan spasi + uppercase)
CREATE OR REPLACE FUNCTION public.normalize_kelas_text(p_val text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT NULLIF(UPPER(REGEXP_REPLACE(TRIM(COALESCE(p_val, '')), '\s+', ' ', 'g')), '');
$$;

-- 2. Helper resolusi (kelas_id, kelas_nama) dari public.kelas tanpa ambigu
CREATE OR REPLACE FUNCTION public.resolve_kelas_info(p_raw text, p_jurusan text DEFAULT NULL)
RETURNS TABLE(kelas_id text, kelas_nama text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_raw          text := NULLIF(TRIM(COALESCE(p_raw, '')), '');
  v_jur          text := NULLIF(TRIM(COALESCE(p_jurusan, '')), '');
  v_norm_raw     text;
  v_norm_comb    text;
  v_id           text;
  v_nama         text;
  v_cnt          integer;
BEGIN
  IF v_raw IS NULL AND v_jur IS NULL THEN
    RETURN QUERY SELECT NULL::text, NULL::text;
    RETURN;
  END IF;

  -- Prioritas 1: kecocokan langsung terhadap public.kelas.id
  IF v_raw IS NOT NULL THEN
    SELECT k.id, k.nama
    INTO v_id, v_nama
    FROM public.kelas k
    WHERE k.id = v_raw
    LIMIT 1;

    IF FOUND THEN
      RETURN QUERY SELECT v_id, v_nama;
      RETURN;
    END IF;
  END IF;

  -- Jika berformat ID kelas namun tidak ditemukan di master, jangan anggap sebagai nama kelas
  IF v_raw IS NOT NULL AND v_raw ~* '^KLS[-_]' THEN
    RETURN QUERY SELECT v_raw, NULL::text;
    RETURN;
  END IF;

  -- Prioritas 2: resolusi eksak melalui nama kelas ternormalisasi (harus tunggal / tidak ambigu)
  v_norm_raw := public.normalize_kelas_text(v_raw);
  IF v_raw IS NOT NULL AND v_raw ~* '^(X|XI|XII)$' AND v_jur IS NOT NULL THEN
    v_norm_comb := public.normalize_kelas_text(v_raw || ' ' || v_jur);
  END IF;

  IF v_norm_raw IS NOT NULL THEN
    SELECT COUNT(*) INTO v_cnt
    FROM public.kelas k
    WHERE public.normalize_kelas_text(k.nama) = v_norm_raw;

    IF v_cnt = 1 THEN
      SELECT k.id, k.nama INTO v_id, v_nama
      FROM public.kelas k
      WHERE public.normalize_kelas_text(k.nama) = v_norm_raw
      LIMIT 1;
      RETURN QUERY SELECT v_id, v_nama;
      RETURN;
    END IF;
  END IF;

  IF v_norm_comb IS NOT NULL THEN
    SELECT COUNT(*) INTO v_cnt
    FROM public.kelas k
    WHERE public.normalize_kelas_text(k.nama) = v_norm_comb;

    IF v_cnt = 1 THEN
      SELECT k.id, k.nama INTO v_id, v_nama
      FROM public.kelas k
      WHERE public.normalize_kelas_text(k.nama) = v_norm_comb
      LIMIT 1;
      RETURN QUERY SELECT v_id, v_nama;
      RETURN;
    END IF;
  END IF;

  -- Fallback: nama kelas non-ID tanpa kecocokan master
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

-- 3. Perbarui RPC submit_presensi(p_token text) dengan validasi kelas berbasis kelas_id + normalisasi aman
CREATE OR REPLACE FUNCTION public.submit_presensi(p_token text)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid               uuid := auth.uid();
  v_profile           public.profiles%ROWTYPE;
  v_sesi              public.attendance_sessions%ROWTYPE;
  v_siswa_kelas_id    text;
  v_siswa_kelas_nama  text;
  v_sesi_kelas_id     text;
  v_sesi_kelas_nama   text;
  v_sesi_label        text;
  v_siswa_norm_nama   text;
  v_sesi_norm_nama    text;
  v_kelas_match       boolean := false;
  v_rec_id            text;
  v_tanggal           date;
  v_jam               time;
  v_duplikat          boolean := false;
  v_resp              json;
BEGIN
  IF v_uid IS NULL THEN
    v_resp := json_build_object('ok', false, 'message', 'Anda belum login.');
    RETURN v_resp;
  END IF;

  -- Baca profil pengguna aktif
  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND THEN
    v_resp := json_build_object('ok', false, 'message', 'Profil tidak ditemukan.');
    RETURN v_resp;
  END IF;
  IF LOWER(TRIM(COALESCE(v_profile.role::text, ''))) <> 'siswa' THEN
    v_resp := json_build_object('ok', false, 'message', 'Hanya siswa yang dapat melakukan presensi.');
    RETURN v_resp;
  END IF;
  IF LOWER(TRIM(COALESCE(v_profile.status::text, ''))) <> 'aktif' THEN
    v_resp := json_build_object('ok', false, 'message', 'Akun Anda tidak aktif.');
    RETURN v_resp;
  END IF;

  -- Kunci baris sesi agar tidak terjadi race condition / presensi ganda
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
    UPDATE public.attendance_sessions
    SET status = 'expired', ditutup_pada = now()
    WHERE id = v_sesi.id AND status = 'aktif';
    v_resp := json_build_object('ok', false, 'message', 'QR sudah kadaluarsa.');
    RETURN v_resp;
  END IF;

  -- Validasi keberadaan kelas sesi dan kelas siswa
  IF NULLIF(TRIM(COALESCE(v_sesi.kelas_id, '')), '') IS NULL
     AND NULLIF(TRIM(COALESCE(v_sesi.kelas_nama, '')), '') IS NULL THEN
    v_resp := json_build_object('ok', false, 'message', 'Kelas sesi tidak valid.');
    RETURN v_resp;
  END IF;

  IF NULLIF(TRIM(COALESCE(v_profile.kelas, '')), '') IS NULL THEN
    v_resp := json_build_object('ok', false, 'message', 'Kelas siswa belum diatur. Hubungi Admin/Kesiswaan.');
    RETURN v_resp;
  END IF;

  -- Resolusi kelas sesi (prioritas kelas_id) dan kelas siswa dari master public.kelas
  IF NULLIF(TRIM(COALESCE(v_sesi.kelas_id, '')), '') IS NOT NULL THEN
    SELECT r.kelas_id, r.kelas_nama
    INTO v_sesi_kelas_id, v_sesi_kelas_nama
    FROM public.resolve_kelas_info(v_sesi.kelas_id, v_sesi.jurusan) r;

    IF v_sesi_kelas_nama IS NULL THEN
      v_sesi_kelas_nama := NULLIF(TRIM(COALESCE(v_sesi.kelas_nama, '')), '');
    END IF;
  ELSE
    SELECT r.kelas_id, r.kelas_nama
    INTO v_sesi_kelas_id, v_sesi_kelas_nama
    FROM public.resolve_kelas_info(v_sesi.kelas_nama, v_sesi.jurusan) r;
  END IF;

  SELECT r.kelas_id, r.kelas_nama
  INTO v_siswa_kelas_id, v_siswa_kelas_nama
  FROM public.resolve_kelas_info(v_profile.kelas, v_profile.jurusan) r;

  v_sesi_label := COALESCE(
    NULLIF(TRIM(COALESCE(v_sesi_kelas_nama, '')), ''),
    NULLIF(TRIM(COALESCE(v_sesi.kelas_nama, '')), ''),
    v_sesi_kelas_id,
    'sesi ini'
  );

  -- Perbandingan ketat:
  --   A. Jika keduanya memiliki kelas_id -> wajib kelas_id sama persis.
  --   B. Jika salah satu tidak memiliki kelas_id -> bandingkan hanya nama kelas ternormalisasi (non-ID).
  IF v_siswa_kelas_id IS NOT NULL AND v_sesi_kelas_id IS NOT NULL THEN
    v_kelas_match := (v_siswa_kelas_id = v_sesi_kelas_id);
  ELSE
    v_siswa_norm_nama := CASE
      WHEN v_siswa_kelas_nama IS NOT NULL AND v_siswa_kelas_nama !~* '^KLS[-_]'
      THEN public.normalize_kelas_text(v_siswa_kelas_nama)
      ELSE NULL
    END;
    v_sesi_norm_nama := CASE
      WHEN v_sesi_kelas_nama IS NOT NULL AND v_sesi_kelas_nama !~* '^KLS[-_]'
      THEN public.normalize_kelas_text(v_sesi_kelas_nama)
      ELSE NULL
    END;

    IF v_siswa_norm_nama IS NOT NULL AND v_sesi_norm_nama IS NOT NULL THEN
      v_kelas_match := (v_siswa_norm_nama = v_sesi_norm_nama);
    ELSE
      v_kelas_match := false;
    END IF;
  END IF;

  IF NOT v_kelas_match THEN
    v_resp := json_build_object(
      'ok', false,
      'message', 'Anda bukan siswa kelas ' || v_sesi_label || '.'
    );
    RETURN v_resp;
  END IF;

  -- Cek duplikasi presensi
  IF EXISTS (
    SELECT 1 FROM public.attendance_records
    WHERE sesi_id = v_sesi.id AND siswa_id = v_uid
  ) THEN
    v_duplikat := true;
    v_resp := json_build_object(
      'ok', false,
      'duplicated', true,
      'message', 'Anda sudah melakukan presensi untuk sesi ini.'
    );
    RETURN v_resp;
  END IF;

  -- Catat presensi
  v_tanggal := (now() AT TIME ZONE 'Asia/Jakarta')::date;
  v_jam     := (now() AT TIME ZONE 'Asia/Jakarta')::time;
  v_rec_id  := 'ATT-' || to_char(now(), 'YYYYMMDDHH24MISSMS') || '-' || substr(md5(random()::text), 1, 4);

  BEGIN
    INSERT INTO public.attendance_records
      (id, sesi_id, siswa_id, siswa_nama, siswa_nis, kelas_id, kelas_nama, jurusan,
       mapel_id, mapel_nama, status, method, tanggal, jam, waktu_scan)
    VALUES
      (v_rec_id, v_sesi.id, v_uid, v_profile.nama, v_profile.nis,
       COALESCE(v_sesi_kelas_id, v_sesi.kelas_id, v_siswa_kelas_id),
       COALESCE(v_sesi_kelas_nama, v_sesi.kelas_nama, v_siswa_kelas_nama),
       COALESCE(v_profile.jurusan, v_sesi.jurusan),
       v_sesi.mapel_id, v_sesi.mapel_nama,
       'hadir', 'qr', v_tanggal, v_jam, now());

    UPDATE public.attendance_sessions
    SET jumlah_hadir = jumlah_hadir + 1
    WHERE id = v_sesi.id AND status = 'aktif';

    v_resp := json_build_object(
      'ok', true,
      'status', 'hadir',
      'message', 'Presensi berhasil tercatat.',
      'record', json_build_object('id', v_rec_id)
    );
    RETURN v_resp;

  EXCEPTION
    WHEN unique_violation THEN
      v_duplikat := true;
      v_resp := json_build_object(
        'ok', false,
        'duplicated', true,
        'message', 'Anda sudah melakukan presensi untuk sesi ini.'
      );
      RETURN v_resp;
  END;
END;
$$;

-- 4. Sinkronkan RLS SELECT siswa pada attendance_sessions agar konsisten dengan kelas_id / normalisasi nama kelas
DROP POLICY IF EXISTS p_sesi_siswa_read ON public.attendance_sessions;
CREATE POLICY p_sesi_siswa_read ON public.attendance_sessions
  FOR SELECT
  USING (
    LOWER(TRIM(COALESCE(public.current_role()::text, ''))) = 'siswa'
    AND EXISTS (
      SELECT 1
      FROM public.profiles pr
      CROSS JOIN LATERAL public.resolve_kelas_info(pr.kelas, pr.jurusan) sk
      CROSS JOIN LATERAL public.resolve_kelas_info(
        COALESCE(NULLIF(TRIM(COALESCE(attendance_sessions.kelas_id, '')), ''), attendance_sessions.kelas_nama),
        attendance_sessions.jurusan
      ) ss
      WHERE pr.id = auth.uid()
        AND LOWER(TRIM(COALESCE(pr.status::text, ''))) = 'aktif'
        AND NULLIF(TRIM(COALESCE(pr.kelas, '')), '') IS NOT NULL
        AND (
          (sk.kelas_id IS NOT NULL AND ss.kelas_id IS NOT NULL AND sk.kelas_id = ss.kelas_id)
          OR (
            (sk.kelas_id IS NULL OR ss.kelas_id IS NULL)
            AND sk.kelas_nama IS NOT NULL AND ss.kelas_nama IS NOT NULL
            AND sk.kelas_nama !~* '^KLS[-_]' AND ss.kelas_nama !~* '^KLS[-_]'
            AND public.normalize_kelas_text(sk.kelas_nama) = public.normalize_kelas_text(ss.kelas_nama)
          )
        )
    )
  );

-- 5. Izin eksekusi fungsi hanya untuk pengguna terautentikasi
REVOKE ALL ON FUNCTION public.normalize_kelas_text(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.resolve_kelas_info(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.submit_presensi(text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.normalize_kelas_text(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_kelas_info(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_presensi(text) TO authenticated;

COMMIT;
