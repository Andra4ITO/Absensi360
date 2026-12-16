# LAPORAN PERBAIKAN KEAMANAN & INTEGRITAS SQL TAHAP 1 — ABSENSI360

**Tanggal:** 11 Desember 2026  
**Acuan Audit:** `ABSENSI360_TAHAP1_SECURITY_AUDIT.md`  
**Status Akhir:** **`SIAP UNTUK REVIEW MIGRASI`** *(seluruh perbaikan lokal selesai dan teruji pada level JS/statis/simulasi; eksekusi nyata pada engine PostgreSQL/Supabase menunggu persetujuan migrasi karena database uji lokal tidak tersedia dan produksi belum disentuh)*

---

## 1. Daftar File yang Diubah / Dibuat & Backup

### File yang Diperbaiki
1. `supabase/tahap1_wali_kelas.sql` — perbaikan H-1 (`validate_kelas_wali_kelas()`), M-1 (`assign_wali_kelas()`), dan L-1 (`ORDER BY id ASC FOR UPDATE`).
2. `public/js/dashboard-admin.js` — perbaikan M-2 (`showPartialWaliAlert()` + penolakan pesan sukses parsial + tombol coba ulang aman) dan L-2 (`handleUserAction` toggle nonaktif tidak menelan error pelepasan wali kelas).
3. `public/js/db.js` — perbaikan L-2 (probe kolom `wali_kelas_id` secara langsung di fallback `assignWaliKelas()` ketika tabel `kelas` kosong).

### File Verifikasi Baru (Lokal, Belum Dijalankan ke Produksi)
- `supabase/tahap1_wali_kelas_verify.sql` — skrip verifikasi transaksional (`BEGIN; ... ROLLBACK;`) berisi 8 skenario uji PostgreSQL nyata (FK `ON DELETE SET NULL`, `trg_sync_wali_kelas_on_profile`, penolakan Admin nonaktif, penolakan Siswa/Guru, validasi Guru nonaktif, dan aturan 1 guru = 1 kelas).

### Backup yang Dibuat Sebelum Edit
1. `backup/tahap1_wali_kelas.sql.before-security-fix`
2. `backup/dashboard-admin.js.before-security-fix`
3. `backup/db.js.before-security-fix`

*(Seluruh backup lama tetap dipertahankan.)*

---

## 2. Rincian Temuan yang Diperbaiki & Penjelasan Logika Keamanan Baru

### 2.1 [H-1] Perbaikan Trigger `public.validate_kelas_wali_kelas()`
- **Lokasi:** `supabase/tahap1_wali_kelas.sql:30-105`
- **Masalah Sebelumnya:** Trigger menolak setiap perubahan `wali_kelas_id` selain dari `service_role` dan `public.is_admin()`, sehingga ikut memblokir operasi sah `ON DELETE SET NULL` saat penghapusan akun Guru maupun `UPDATE public.kelas SET wali_kelas_id = NULL` oleh `trg_sync_wali_kelas_on_profile` ketika dijalankan via SQL Editor / GoTrue internal.
- **Logika Keamanan Baru:**
  1. **Verifikasi Admin Aktif (`v_is_active_admin`):** Jika `auth.uid()` ada, trigger memeriksa langsung ke `public.profiles` bahwa pemanggil memiliki `role = 'admin'` **dan** `status = 'aktif'` (`L50-58`).
  2. **Pembersihan Backend / Internal DB (`v_is_internal_db`):** Mengizinkan `v_jwt_role = 'service_role'` atau koneksi internal non-JWT (`v_caller_uid IS NULL AND v_jwt_role NOT IN ('anon', 'authenticated') AND session_user IN ('postgres', 'supabase_admin', 'supabase_auth_admin')`) (`L62-67`).
     - *Penting:* Digunakan **`session_user`** (bukan `current_user`), karena fungsi `SECURITY DEFINER` mengubah `current_user` ke pemilik fungsi (`postgres`) untuk semua pemanggil. Dengan menyaring `v_jwt_role NOT IN ('anon', 'authenticated')` dan memakai `session_user`, klien HTTP PostgREST (`authenticator`) maupun SQL Editor role impersonation tidak pernah lolos jalur ini.
  3. **Pembersihan Sah ke `NULL` (`v_is_fk_cleanup` & `v_is_sync_cleanup`):** Ketika `TG_OP = 'UPDATE' AND NEW.wali_kelas_id IS NULL AND OLD.wali_kelas_id IS NOT NULL` (`L70-83`):
     - `v_is_fk_cleanup := true` **hanya** jika baris `OLD.wali_kelas_id` sudah tidak ada di `public.profiles` (terjadi saat cascade FK `ON DELETE SET NULL`).
     - `v_is_sync_cleanup := true` **hanya** jika `pg_trigger_depth() > 1` **dan** profil guru lama di `public.profiles` saat itu berstatus `<> 'aktif'` atau `role <> 'guru'` (jalur trigger `trg_sync_wali_kelas_on_profile`).
     - Dengan demikian, pengguna biasa (Guru/Siswa/Anon) maupun Admin nonaktif **tetap tidak dapat** mengosongkan atau mengganti `wali_kelas_id` secara langsung (`L86-88`).
  4. **Validasi Target Tetap Ketat:** Setiap `NEW.wali_kelas_id IS NOT NULL` tetap wajib berstatus `role = 'guru'` dan `status = 'aktif'` (`L90-101`).

### 2.2 [M-1] Penguatan Otorisasi `public.assign_wali_kelas()`
- **Lokasi:** `supabase/tahap1_wali_kelas.sql:138-167`
- **Logika Keamanan Baru:**
  - Tidak lagi hanya mengandalkan `public.is_admin()` (yang pada `profiles_security_fix.sql` tidak mengecek `status = 'aktif'`).
  - Fungsi kini memeriksa `v_caller_uid := auth.uid()` secara langsung:
    - Jika `v_caller_uid IS NULL`, transaksi langsung ditolak (`L158-160`).
    - Mengambil baris pemanggil `SELECT * INTO v_caller FROM public.profiles WHERE id = v_caller_uid;` dan memastikan `role = 'admin'` **serta** `status = 'aktif'` (`L162-167`).
  - Tetap mempertahankan `SECURITY DEFINER`, `SET search_path = ''`, `REVOKE ALL ... FROM PUBLIC, anon`, `GRANT EXECUTE ... TO authenticated`, validasi guru aktif, serta aturan 1 guru maksimal 1 kelas wali.

### 2.3 [M-2] Penanganan Perubahan Parsial Saat Edit Guru
- **Lokasi:** `public/js/dashboard-admin.js:545, 636-716, 808-839`
- **Perbaikan:**
  - Ketika `window.DB.updateProfile()` berhasil namun `window.DB.assignWaliKelas()` gagal:
    1. Latar belakang data di-refresh (`await refreshAll()`) dan state objek `existing` diperbarui agar UI konsisten dengan kondisi DB terkini (profil dasar tersimpan, penugasan wali belum berubah).
    2. Modal **tidak** ditutup dan **tidak** menampilkan toast sukses keseluruhan.
    3. Menampilkan toast peringatan jujur (`Perubahan profil dasar guru sudah tersimpan, tetapi penugasan wali kelas gagal: ...`) serta banner `#u-wali-partial-alert` di dalam modal yang berisi pesan error dan tombol **`Coba Ulang Penugasan Wali Kelas` (`#u-retry-wali`)**.
    4. Pembaruan profil dasar tidak dibatalkan secara paksa karena kedua operasi bukan transaksi tunggal di backend; Admin dapat memilih kelas lain yang tersedia lalu menekan `#u-retry-wali` atau `Simpan` secara aman.

### 2.4 [L-1 & L-2] Konkurensi Lock, Non-Swallowing Toggle Error, dan Fallback Kelas Kosong
- **L-1 (`supabase/tahap1_wali_kelas.sql:194-200`):** Sebelum memeriksa `v_target` dan `v_prev`, `assign_wali_kelas()` kini mengunci seluruh baris `public.kelas` yang terlibat (`WHERE id = v_target_clean OR wali_kelas_id = p_guru_id`) dalam satu query dengan urutan deterministik `ORDER BY id ASC FOR UPDATE` guna mencegah deadlock saat perpindahan silang paralel.
- **L-2a (`public/js/dashboard-admin.js:1124-1142`):** Saat Admin menonaktifkan Guru yang sebelumnya menjadi wali kelas, error dari `DB.assignWaliKelas(id, null)` tidak lagi ditelan diam-diam. Setelah `refreshAll()`, bila penugasan wali belum ikut terhapus oleh trigger DB (`stillWaliAfterSync`) dan terdapat error (`clearWaliErr`), Admin diberi pesan `warning` yang jelas dan tidak menerima pesan sukses penuh.
- **L-2b (`public/js/db.js:628-646`):** Fallback `DB.assignWaliKelas()` kini memeriksa keberadaan kolom dengan `sb().from('kelas').select('wali_kelas_id').limit(1)`. Jika kolom ada tetapi tabel `kelas` masih kosong (`!kelasList.length`), pelepasan (`null`) selesai aman dan penetapan ke ID kelas mengembalikan pesan akurat (`Daftar kelas masih kosong atau kelas tujuan tidak ditemukan.`), bukan pesan palsu seolah skema belum dimigrasi.

### 2.5 [L-3] Evaluasi Kebijakan Baca `public.kelas` (`p_kelas_read`)
- **Kondisi Saat Ini:** Pada `supabase/complete_missing_tables.sql:179-181`, kebijakan `p_kelas_read` memakai `FOR SELECT USING ( auth.uid() IS NOT NULL )`. Dengan penambahan kolom `kelas.wali_kelas_id`, semua pengguna terautentikasi (termasuk Siswa dan Guru) yang melakukan `SELECT *` terhadap `public.kelas` ikut menerima UUID profil guru wali kelas.
- **Evaluasi Risiko:** **Rendah.** Kolom `wali_kelas_id` hanya berisi UUID internal dan tidak membocorkan NIP, email, kata sandi, foto profil, maupun data pribadi guru (kebijakan `p_profiles_select` pada `profiles_security_fix.sql:38-40` tetap membatasi `SELECT public.profiles` hanya ke pemilik profil atau Admin).
- **Keputusan & Rekomendasi:** Sesuai arahan keamanan, kebijakan `p_kelas_read` **tidak diubah** pada Tahap 1 agar kompatibilitas daftar kelas di Dashboard Guru & Siswa tetap berjalan. Untuk pengerasan jangka panjang (atau Tahap 2/3 bila Siswa perlu melihat nama wali kelasnya), disarankan memproyeksikan kolom eksplisit tanpa `wali_kelas_id` untuk query umum dan menyediakan RPC khusus yang hanya mengembalikan nama wali kelas bagi kelas siswa yang bersangkutan.

---

## 3. Hasil Pengujian

### A. Pemeriksaan yang Benar-Benar Dijalankan & Lulus (Lokal)

1. **Pemeriksaan Sintaks JavaScript (`node --check`)** — seluruh berkas exit code `0`:
   - `public/js/db.js` (`0`)
   - `public/js/dashboard-admin.js` (`0`)
   - `public/js/dashboard-guru.js` (`0`)
   - `public/js/dashboard-siswa.js` (`0`)
   - `public/js/auth.js` (`0`)
   - `public/js/login.js` (`0`)

2. **Pengujian Otomatis Skrip Verifikasi Node.js (`test-tahap1-security-fix.mjs`)** — seluruh asersi **LULUS**:
   - **Audit Statis SQL (`tahap1_wali_kelas.sql` & `tahap1_wali_kelas_verify.sql`):** Memastikan `SECURITY DEFINER`, `SET search_path = ''`, penggunaan `session_user` (bebas ketergantungan `current_user` pada kode SQL aktif), pemeriksaan `pg_trigger_depth() > 1`, `v_is_fk_cleanup`, penyaringan klaim JWT (`v_jwt_role NOT IN ('anon', 'authenticated')`), pengecekan langsung `v_caller.role` & `v_caller.status` dari `auth.uid()`, `ORDER BY id ASC FOR UPDATE`, serta pembatasan `REVOKE ALL ... FROM PUBLIC, anon`.
   - **Unit Test `DB.assignWaliKelas()` (Mock Supabase):** Lulus untuk fallback tabel `kelas` kosong (`null` -> sukses bersih; non-null -> pesan kelas kosong yang akurat; probe error kolom `42703` -> pesan skema belum aktif).
   - **Unit Test Frontend `dashboard-admin.js` (VM DOM Harness):**
     - **M-2:** Simulasi Edit Guru di mana `updateProfile` sukses dan `assignWaliKelas` gagal -> profil dasar tersimpan, modal tetap terbuka, pesan sukses keseluruhan **tidak** tampil, toast peringatan parsial dan banner `#u-wali-partial-alert` dengan `#u-retry-wali` tampil, dan klik coba ulang dengan kelas baru berhasil menetapkan wali kelas serta menutup modal.
     - **L-2:** Simulasi toggle `nonaktif` Guru ketika `assignWaliKelas(id, null)` gagal dan `wali_kelas_id` masih tertaut -> Admin menerima pesan `warning` pembersihan gagal (error tidak ditelan dan tidak tampil sukses penuh).
     - **Regresi Tahap 1 Admin UI:** Tambah Guru Mapel Biasa (`assignWaliKelas` tidak dipanggil), penolakan Guru nonaktif menjadi wali kelas, Tambah Guru Wali Kelas aktif, dan Edit Wali -> Mapel Biasa dengan keutuhan `nis` (NIP) serta `subject_ids`.
   - **Regresi Dashboard Guru (`dashboard-guru.html` & `dashboard-guru.js`):** `#nav-wali-kelas` dan `#section-wali-kelas` default `.hidden`, guard *fail-closed* memeriksa `role`, `status`, dan `is_wali_kelas`, serta tidak ada pembacaan status wali dari `localStorage`.

### B. Pengujian SQL Nyata (Engine PostgreSQL / Supabase) — **BELUM DIJALANKAN**
- **Alasan:** Lingkungan lokal tidak memiliki `psql`, `supabase` CLI, maupun `docker`, sedangkan eksekusi SQL ke database Supabase produksi dilarang pada tahap ini.
- Oleh karena itu, skenario SQL engine nyata berikut **belum diklaim terbukti secara runtime di PostgreSQL**, dan seluruhnya sudah disiapkan di dalam `supabase/tahap1_wali_kelas_verify.sql` (`BEGIN; ... ROLLBACK;`) untuk dijalankan saat review/staging migrasi:
  - Penetapan Guru aktif oleh Admin aktif (`TES 1`).
  - Penolakan Admin nonaktif pada `assign_wali_kelas()` dan `UPDATE public.kelas` langsung (`TES 2` & `2b`).
  - Penolakan Guru nonaktif (`TES 3`).
  - Penolakan Siswa & Guru pada `assign_wali_kelas()` dan `UPDATE public.kelas` langsung termasuk upaya mengosongkan `wali_kelas_id` (`TES 4a–4d`).
  - Penolakan penugasan ganda per guru dan per kelas (`TES 5` & `6`).
  - Pembersihan `wali_kelas_id = NULL` oleh trigger penonaktifan Guru `trg_sync_wali_kelas_on_profile` (`TES 7`).
  - Pembersihan `wali_kelas_id = NULL` oleh FK `ON DELETE SET NULL` saat akun Guru dihapus (`TES 8`).

---

## 4. Temuan yang Belum Terselesaikan

1. **Verifikasi Runtime PostgreSQL:** File `supabase/tahap1_wali_kelas.sql` dan `supabase/tahap1_wali_kelas_verify.sql` belum dijalankan ke database staging/produksi Supabase sehingga pembuktian eksekusi trigger/FK/RPC secara nyata di PostgreSQL masih menunggu izin eksekusi migrasi.
2. **Kebijakan Baca `public.kelas` (L-3):** Sengaja tidak diubah pada Tahap 1 (risiko rendah, terdokumentasi di Bagian 2.5).

---

## 5. Kesimpulan Akhir

**Status:** **`SIAP UNTUK REVIEW MIGRASI`**

Seluruh temuan kritis (`H-1`), sedang (`M-1`, `M-2`), dan rendah (`L-1`, `L-2`) pada kode lokal telah diperbaiki beserta backup dan pengujian otomatis frontend/statis yang lulus. Langkah berikutnya menunggu persetujuan Anda untuk mereview dan menjalankan migrasi `supabase/tahap1_wali_kelas.sql` (serta verifikasi transaksional `supabase/tahap1_wali_kelas_verify.sql` jika menggunakan staging) pada Supabase.
