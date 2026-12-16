# FINAL REVIEW — IMPLEMENTASI TAHAP 1 WALI KELAS ABSENSI360

**Tanggal Review:** 11 Desember 2026  
**Metode Review:** Audit *Read-Only* (inspeksi kode/SQL statis & verifikasi silang laporan sebelumnya; tanpa modifikasi file, tanpa eksekusi SQL, dan tanpa deployment)  
**Keputusan Akhir:** **`BELUM SIAP`** *(perilaku runtime PostgreSQL belum terbukti karena belum dijalankan pada engine PostgreSQL/Supabase nyata, serta ditemukan celah teknis pada skrip verifikasi `supabase/tahap1_wali_kelas_verify.sql`)*

---

## 1. Sumber Dokumen yang Direview

1. `supabase/tahap1_wali_kelas.sql` (baris 1–304)
2. `supabase/tahap1_wali_kelas_verify.sql` (baris 1–177)
3. `supabase/profiles_security_fix.sql` (baris 1–59)
4. `supabase/complete_missing_tables.sql` (baris 1–548)
5. `ABSENSI360_TAHAP1_SECURITY_AUDIT.md` (baris 1–198)
6. `ABSENSI360_TAHAP1_SECURITY_FIX_REPORT.md` (baris 1–118)

---

## 2. Fokus A — Review Trigger `H-1` (`validate_kelas_wali_kelas()`)

**Bukti Utama:** `supabase/tahap1_wali_kelas.sql:30-135`

### 2.1 Penggunaan `session_user` pada Konteks Supabase / PostgreSQL *(Inspeksi Statis)*
- **Lokasi:** `supabase/tahap1_wali_kelas.sql:60-67`
  - `validate_kelas_wali_kelas()` didefinisikan dengan `SECURITY DEFINER SET search_path = ''` (`L33-34`), lalu mengevaluasi:
    ```sql
    v_is_internal_db := (v_jwt_role = 'service_role')
      OR (
        v_caller_uid IS NULL
        AND v_jwt_role NOT IN ('anon', 'authenticated')
        AND session_user IN ('postgres', 'supabase_admin', 'supabase_auth_admin')
      );
    ```
- **Analisis:**
  - Dalam arsitektur PostgREST Supabase, request HTTP klien (`anon`, `authenticated`, `service_role`) selalu tersambung sebagai **`session_user = 'authenticator'`**, lalu PostgREST menjalankan `SET LOCAL ROLE` dan menyuntikkan klaim JWT. Jika fungsi memakai `current_user`, nilai tersebut akan berubah menjadi pemilik fungsi (`postgres`) karena `SECURITY DEFINER`, sehingga berbahaya. Pemakaian **`session_user`** ditambah syarat `v_caller_uid IS NULL AND v_jwt_role NOT IN ('anon', 'authenticated')` menutup jalur tersebut dari koneksi PostgREST biasa maupun impersonasi role SQL Editor (`anon`/`authenticated`).
  - Untuk eksekusi internal DB (`postgres` SQL Editor, `supabase_admin`, maupun GoTrue `supabase_auth_admin`), jalur `v_is_internal_db` mengidentifikasi pemanggil secara tepat selama koneksi langsung tidak membawa klaim JWT klien.
  - **Catatan belum terbukti:** Apabila penghapusan user di Supabase Cloud memakai nama role koneksi internal selain tiga nama di atas (meski `v_is_fk_cleanup` di `L71-74` tetap menjadi jaring pengaman), perilaku pastinya hanya dapat dibuktikan di runtime Supabase PostgreSQL.

### 2.2 Keamanan `SECURITY DEFINER` & `pg_trigger_depth()` Terhadap Jalur Bypass `authenticated` *(Inspeksi Statis)*
- **Lokasi:** `supabase/tahap1_wali_kelas.sql:70-88`
- **Analisis:**
  - `v_is_fk_cleanup := true` (`L72-74`) **hanya** aktif saat `TG_OP = 'UPDATE' AND NEW.wali_kelas_id IS NULL AND OLD.wali_kelas_id IS NOT NULL` **dan** `OLD.wali_kelas_id` sudah `NOT FOUND` di `public.profiles`. Karena `kelas.wali_kelas_id` memiliki FK ketat `REFERENCES public.profiles(id) ON DELETE SET NULL` (`L19`) dan pengguna `authenticated` non-admin tidak memiliki hak `DELETE` pada `public.profiles` / `auth.users`, kondisi `NOT FOUND` hanya dapat terjadi pada cascade penghapusan profil (`ON DELETE SET NULL`).
  - `v_is_sync_cleanup := true` (`L75-82`) mensyaratkan **dua kondisi sekaligus**: `pg_trigger_depth() > 1` **dan** baris `v_old_target` (`OLD.wali_kelas_id`) di `public.profiles` sudah berstatus `<> 'aktif'` atau `role <> 'guru'`. Pengguna `authenticated` Guru/Siswa biasa dihalangi oleh `trg_protect_profile_fields` (`supabase/profiles_security_fix.sql:55-56`) untuk mengubah `role` atau `status` miliknya sendiri, serta tidak ada trigger lain pada `supabase/complete_missing_tables.sql` yang memperbarui `public.kelas`.
  - **Catatan prasyarat eksisting (`profiles_security_fix.sql:22-27`):** `public.is_admin()` pada `profiles_security_fix.sql` belum memeriksa `status = 'aktif'`. Artinya perlindungan terhadap *Admin nonaktif* pada `public.profiles` masih mengikuti skema lama, namun untuk perubahan kolom `public.kelas.wali_kelas_id`, `validate_kelas_wali_kelas()` (`L50-58, L86-88`) secara independen mewajibkan `role = 'admin' AND status = 'aktif'`.

### 2.3 `ON DELETE SET NULL`, Penonaktifan Guru, & Penolakan Pengguna Biasa / Admin Nonaktif
- **Inspeksi Statis:**
  - `ON DELETE SET NULL` (`L19`, `L70-74`), pembersihan saat penonaktifan Guru oleh `trg_sync_wali_kelas_on_profile` (`L114-135` + `L75-82`), dan penolakan Admin nonaktif/Guru/Siswa (`L50-58`, `L86-88`) tersusun konsisten di kode SQL.
  - **Validasi Target:** Penetapan non-null tetap wajib `role = 'guru'` dan `status = 'aktif'` (`L90-101`).
- **Manipulasi Session / JWT Claim *(Inspeksi Statis)*:**
  - Pada arsitektur Supabase PostgREST, `request.jwt.claims` diset per transaksi oleh server PostgREST dari token JWT bertanda tangan, bukan dari input browser. Baik `tahap1_wali_kelas.sql` maupun `complete_missing_tables.sql` tidak mengekspor RPC publik yang memanggil `set_config('request.jwt.*', ...)`, sehingga klien `authenticated`/`anon` tidak dapat memanipulasi `auth.uid()` atau `auth.role()` via API.
- **Status Pembuktian:** **Belum terbukti secara runtime** karena belum dijalankan di PostgreSQL/Supabase (baru diverifikasi melalui inspeksi statis).

---

## 3. Fokus B — Review RPC `assign_wali_kelas()` & `get_my_wali_kelas()`

**Bukti Utama:** `supabase/tahap1_wali_kelas.sql:138-302`

1. **Otorisasi Admin Aktif (`L157-167`):**
   - `assign_wali_kelas()` membaca `v_caller_uid := auth.uid()` secara langsung (`L149`), menolak `v_caller_uid IS NULL` (`L158-160`), lalu memeriksa tabel `public.profiles` agar pemanggil ber-`role = 'admin'` **dan** `status = 'aktif'` (`L162-167`). Tidak bergantung pada `public.is_admin()`.
2. **Hak Eksekusi `EXECUTE` (`L296-302`):**
   - `PUBLIC` dan `anon`: dicabut (`REVOKE ALL ... FROM PUBLIC, anon;` di `L298-299`).
   - `authenticated`: diberikan (`GRANT EXECUTE ... TO authenticated;` di `L301-302`).
   - `service_role`: tidak disebut secara eksplisit dalam `REVOKE`/`GRANT` (`L298-302`). Bila default privilege Supabase memberikan `EXECUTE` ke `service_role`, pemanggilan dengan `service_role` tanpa JWT `sub` tetap gagal aman (*fail-closed*) di `L158-160` (`v_caller_uid IS NULL`).
3. **Penguncian Baris & Risiko Deadlock (`L194-200`, `L207-230`):**
   - Query `PERFORM 1 FROM public.kelas WHERE id = v_target_clean OR wali_kelas_id = p_guru_id ORDER BY id ASC FOR UPDATE;` (`L195-199`) mengunci baris tujuan dan baris kelas lama milik guru dalam urutan deterministik `id ASC`, mencegah deadlock saat dua Admin menukar kelas dua guru secara paralel.
   - **Temuan minor konkurensi (tetap aman di DB):** Baris target guru pada `public.profiles` (`L173`) dibaca tanpa `FOR UPDATE`. Jika dua Admin bersamaan menetapkan guru yang *belum* memegang kelas ke dua kelas berbeda pada milidetik yang sama, transaksi kedua tetap ditahan/ditolak oleh unique index `idx_kelas_wali_unique` (`L22-24`) — integritas 1 guru = 1 kelas tetap terjaga, hanya pesan error yang muncul berasal dari constraint unik PostgreSQL bukan exception kustom `L221`.
4. **Transaksionalitas (`L15, L138-245, L304`):**
   - Seluruh validasi kelas (`L201-211`), validasi guru aktif (`L173-192`), pelepasan kelas lama (`L214-225`), dan penetapan kelas baru (`L227-230`) berjalan atomik dalam satu transaksi PL/pgSQL.

---

## 4. Fokus C — Review Skrip Verifikasi SQL (`supabase/tahap1_wali_kelas_verify.sql`)

**Bukti Utama:** `supabase/tahap1_wali_kelas_verify.sql:1-177`

1. **Cakupan Skenario & Pola Transaksi:**
   - Dibungkus transaksi penuh `BEGIN;` (`L17`) ... `ROLLBACK;` (`L177`).
   - Menguji langsung pemanggilan RPC `public.assign_wali_kelas(...)`, `UPDATE public.kelas`, `UPDATE public.profiles SET status = 'nonaktif'`, dan `DELETE FROM auth.users` (bukan sekadar membaca metadata definisi SQL).
   - Mencakup skenario Admin aktif (`L55-62`), Admin nonaktif (`L64-81`), Guru nonaktif (`L83-92`), Siswa & Guru (`L94-125`), guru ganda/kelas ganda (`L127-144`), penonaktifan Guru (`L146-154`), dan penghapusan Guru `ON DELETE SET NULL` (`L156-171`).
2. **TEMUAN TEKNIS pada Skrip Verifikasi (Belum Dijalankan & Berisiko Gagal di PostgreSQL):**
   - **Temuan V-1 — Pengosongan `request.jwt.claims` dengan String Kosong `''` (`tahap1_wali_kelas_verify.sql:147, 163`):**
     - Baris `147` dan `163` menjalankan `PERFORM set_config('request.jwt.claims', '', true);`.
     - Pada fungsi `auth.role()` / `auth.uid()` di sejumlah versi PostgreSQL Supabase yang melakukan cast langsung `current_setting('request.jwt.claims', true)::jsonb` tanpa `nullif(..., '')`, nilai string kosong `''` (berbeda dengan `NULL` atau `'{}'`) akan memicu error runtime `22P02: invalid input syntax for type json` tepat saat `TES 7` dan `TES 8` memicu trigger `validate_kelas_wali_kelas()`. Seharusnya menggunakan `'{}'` (atau `RESET request.jwt.claims` di luar string kosong) sesuai pola aman.
   - **Temuan V-2 — Tidak Ada Simulasi `SET LOCAL ROLE authenticated` / `anon`:**
     - Seluruh skrip berjalan sebagai `session_user = postgres` (`L56-171`) hanya dengan mengubah GUC `request.jwt.*`, tanpa pernah mengganti role sesi (`SET LOCAL ROLE authenticated` / `SET LOCAL ROLE anon`).
     - Akibatnya: (a) `REVOKE ALL ... FROM PUBLIC, anon` dan `GRANT EXECUTE ... TO authenticated` (`tahap1_wali_kelas.sql:298-302`) **tidak teruji** secara hak akses role karena superuser `postgres` selalu diizinkan mengeksekusi fungsi; (b) `session_user` tetap `'postgres'` bukan `'authenticator'`; dan (c) interaksi nyata RLS `p_kelas_write` (`complete_missing_tables.sql:183-185`) dengan trigger `validate_kelas_wali_kelas()` tidak ikut teruji. (Catatan: bila `SET LOCAL ROLE authenticated` dijalankan untuk `TES 4b`/`4d`, `p_kelas_write` akan memfilter 0 baris pada `UPDATE` alih-alih memicu exception trigger—hal ini perlu dipisahkan antara blok uji RLS `authenticated` vs uji langsung trigger).
3. **Status Eksekusi Nyata PostgreSQL:** **BELUM DIJALANKAN** (karena `psql`, `supabase` CLI, dan `docker` tidak tersedia lokal dan DB produksi tidak boleh disentuh).

---

## 5. Pemisahan Bukti: Terbukti vs Inspeksi Statis vs Belum Terbukti

| Kategori Verifikasi | Hasil | Keterangan & Bukti |
| :--- | :---: | :--- |
| Pemeriksaan sintaks 6 berkas JS (`node --check`) | **TERBUKTI (Lokal)** | Tercatat pada `ABSENSI360_TAHAP1_SECURITY_FIX_REPORT.md:77-83` (tidak dijalankan ulang pada review *read-only* ini). |
| Perilaku frontend M-2, L-2, dan guard `localStorage` Guru | **TERBUKTI (Mock VM)** | Diuji dengan mock DOM/Supabase pada `ABSENSI360_TAHAP1_SECURITY_FIX_REPORT.md:85-92`; bukan database nyata. |
| Keamanan trigger H-1, M-1, L-1, dan `REVOKE`/`GRANT` pada SQL | **INSPEKSI STATIS** | Logika pada `supabase/tahap1_wali_kelas.sql:30-302` konsisten secara pembacaan kode SQL. |
| Eksekusi runtime Trigger H-1, `ON DELETE SET NULL`, `pg_trigger_depth()`, `session_user`, RLS `p_kelas_write`, dan `tahap1_wali_kelas_verify.sql` di PostgreSQL | **BELUM TERBUKTI** | Belum pernah dijalankan pada engine PostgreSQL/Supabase; skrip uji masih mengandung temuan `V-1` dan `V-2`. |

---

## 6. Keputusan Akhir & Tindak Lanjut yang Diperlukan

**Keputusan Akhir:** **`BELUM SIAP`**

Berdasarkan kriteria keputusan (*"BELUM SIAP, jika masih ada masalah keamanan atau perilaku PostgreSQL yang belum terbukti"*), status akhir saat ini adalah **`BELUM SIAP`** bukan karena kelemahan desain pada `supabase/tahap1_wali_kelas.sql` (yang secara inspeksi statis sudah menutup celah H-1, M-1, dan L-1), melainkan karena:
1. **Perilaku runtime PostgreSQL belum terbukti** — belum satu pun dari skenario FK `ON DELETE SET NULL`, `trg_sync_wali_kelas_on_profile` (`pg_trigger_depth()`), `session_user`, `assign_wali_kelas()`, maupun interaksi `p_kelas_write` yang benar-benar dijalankan pada instance PostgreSQL/Supabase.
2. **Skrip uji `supabase/tahap1_wali_kelas_verify.sql` perlu dirapikan terlebih dahulu sebelum dijalankan** (`V-1`: ganti `request.jwt.claims` `''` pada baris `147` dan `163` menjadi `'{}'`; `V-2`: tambahkan blok uji terpisah dengan `SET LOCAL ROLE authenticated` dan `anon` untuk membuktikan `GRANT/REVOKE` serta RLS `p_kelas_write` tanpa mencampur perilaku superuser `postgres`).

**Langkah yang direkomendasikan:**
1. Perbaiki `V-1` (dan opsional `V-2`) pada `supabase/tahap1_wali_kelas_verify.sql` setelah disetujui.
2. Jalankan migrasi `supabase/tahap1_wali_kelas.sql` dan verifikasi `supabase/tahap1_wali_kelas_verify.sql` pada database **staging/testing PostgreSQL Supabase** (atau eksekusi transaksional terkontrol dengan persetujuan eksplisit) hingga muncul `ALL_TAHAP1_SQL_VERIFICATION_CHECKS_PASSED`, baru status dapat dinaikkan menjadi `SIAP UNTUK MIGRASI TERKONTROL`.
