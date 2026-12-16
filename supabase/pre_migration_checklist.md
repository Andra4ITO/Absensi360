# PRE-MIGRATION SAFETY CHECKLIST — SISTEM PRESENSI DIGITAL MUPA
**Sekolah:** SMKS Muhammadiyah Pakem  
**Target Project Supabase:** `zdxsgytbahvmlpocwnlm`  
**File Skrip Migrasi:** `supabase/migration_and_setup.sql`  
**Dokumen Pendukung:** `supabase/migration_plan.md` & `supabase/final_migration_review.md`  
**Status Skrip:** FINAL DRAFT (READY FOR MIGRATION)  
**Dokumen ini dibuat untuk:** Verifikasi operasional manual oleh Administrator sebelum menekan tombol **RUN** di Supabase SQL Editor.

---

## 1. Hasil Evaluasi 10 Poin Pemeriksaan Pra-Migrasi

| No | Poin Pemeriksaan | Hasil Evaluasi | Detail Teknis |
|---|---|---|---|
| 1 | Kesesuaian `migration_and_setup.sql` dengan `final_migration_review.md` | **SESUAI** | Skrip telah memuat 3 perbaikan final: dynamic catalog constraint rename, helper functions `SECURITY DEFINER`, dan 8 snapshot backup. |
| 2 | Identifikasi seluruh tabel lama yang diarsipkan | **TERIDENTIFIKASI** | `attendance_sessions` & `attendance_records` diarsipkan ke `legacy_*`. Tabel master `majors`, `classes`, `subjects` disalin ke skema baru. |
| 3 | Perhitungan seluruh Foreign Key & Dependency lama | **AMAN** | Relasi lama antara `legacy_attendance_records` dan `legacy_attendance_sessions` tetap dipertahankan internal oleh Postgres. |
| 4 | Risiko jika skrip dijalankan ulang (*Re-run / Idempotency*) | **PERLU PERHATIAN** | Skrip dirancang untuk **EKSEKUSI SEKALI JALAN (One-Time Execution)**. Jika dijalankan ulang, perintah rename akan mencari tabel `legacy_*` yang sudah ada (lihat Bagian 4 dokumen ini). |
| 5 | Risiko benturan nama pada snapshot `backup_*` | **AMAN** | Menggunakan `CREATE TABLE IF NOT EXISTS`. Jika tabel backup sudah ada, Postgres melewatinya tanpa melempar error. |
| 6 | Ketersediaan pembatalan jika transaksi gagal | **TERSEDIA (OTOMATIS)** | Dibungkus dalam blok `BEGIN ... COMMIT`. Seluruh instruksi DDL PostgreSQL otomatis di-`ROLLBACK` bila terjadi kesalahan. |
| 7 | Instruksi pencadangan eksternal Supabase | **TERSEDIA** | Didokumentasikan via Supabase Dashboard (Settings $\rightarrow$ Database $\rightarrow$ Backups) dan Supabase CLI. |
| 8 | Perlindungan akun Auth yang sudah ada | **TERJAMIN AMAN** | Tabel internal `auth.users` tidak pernah diubah, di-truncate, atau dihapus. Trigger hanya memproses user baru (*AFTER INSERT*). |
| 9 | Preservasi tabel `users`, `teachers`, `students`, `teacher_subjects` | **TERJAMIN AMAN** | Keempat tabel ini tidak di-rename, tidak diubah, tidak di-drop, dan dibuatkan salinan snapshot di `backup_*`. |
| 10 | Keberadaan langkah manual sebelum menekan Run | **TERDOKUMENTASI** | Meliputi verifikasi Project ID, pengecekan koneksi, dan inspeksi editor SQL. |

---

## 2. Checklist Operasional Pra-Migrasi

Lakukan centang secara bertahap sebelum mengeksekusi skrip di Supabase:

### Fase A: Pemeriksaan Lingkungan & Kredensial
- [ ] **A.1** Memastikan Anda login ke akun Supabase yang memiliki akses administrator pada project **`zdxsgytbahvmlpocwnlm`**.
- [ ] **A.2** Memeriksa URL project di browser: `https://supabase.com/dashboard/project/zdxsgytbahvmlpocwnlm`.
- [ ] **A.3** Memastikan tidak ada pengujian atau aktivitas presensi langsung yang sedang berjalan di sistem lama.
- [ ] **A.4** Memastikan koneksi internet stabil untuk menghindari *timeout* pengiriman query SQL.

### Fase B: Pencadangan Eksternal (Rekomendasi Sebelum Eksekusi)
- [ ] **B.1** Buka menu **Project Settings** $\rightarrow$ **Database** $\rightarrow$ **Backups**.
- [ ] **B.2** Pastikan fitur backup otomatis aktif, ATAU jika menggunakan CLI, jalankan perintah lokal:
  ```bash
  supabase db dump --project-ref zdxsgytbahvmlpocwnlm -f backup_mupa_pre_migration.sql
  ```
- [ ] **B.3** Memastikan tabel snapshot otomatis di Bagian 1 skrip (`backup_*`) sudah mencakup 8 tabel lama.

### Fase C: Persiapan Script di SQL Editor
- [ ] **C.1** Buka menu **SQL Editor** pada Supabase Dashboard.
- [ ] **C.2** Klik tombol **New query** (buat tab baru yang benar-benar bersih/kosong).
- [ ] **C.3** Beri nama tab query: `Migrasi MUPA V2 Final`.
- [ ] **C.4** Buka file lokal [supabase/migration_and_setup.sql](file:///C:/Absensi360/supabase/migration_and_setup.sql), salin SELURUH isinya (Ctrl+A lalu Ctrl+C).
- [ ] **C.5** Tempel (Paste) ke editor SQL Supabase.
- [ ] **C.6** Periksa bahwa baris pertama adalah `BEGIN;` dan baris penutup sebelum query verifikasi adalah `COMMIT;`.

---

## 3. Urutan Langkah Operasional Eksekusi

1. **Jalankan Skrip:**
   - Tekan tombol hijau **RUN** (atau kombinasi tombol `Ctrl + Enter` / `Cmd + Enter`).
2. **Pantau Status Eksekusi:**
   - Tunggu hingga muncul indikator hijau `Success. No rows returned` atau hasil tabel query verifikasi di Bagian 7.
   - Waktu eksekusi normal: **2 s.d. 8 detik**.
3. **Periksa Hasil Query Verifikasi di Tab Output:**
   Output harus menampilkan ringkasan data sebagai berikut:
   - `jurusan` : **6 baris**
   - `kelas` : **18 baris**
   - `mapel` : **8 baris**
   - `backup_classes` : **18 baris**
   - `legacy_attendance_sessions` : **2 baris**
4. **Verifikasi Fisik Tabel di Table Editor:**
   Buka menu kiri **Table Editor**, pastikan muncul 9 tabel baru:
   `profiles`, `kelas`, `jurusan`, `mapel`, `attendance_sessions`, `attendance_records`, `parking_tickets`, `settings`, `activity_log`.

---

## 4. Analisis Risiko & Mitigasi

### Risiko 1: Skrip Dijalankan Ulang Secara Tidak Sengaja (*Re-run Risk*)
- **Potensi Masalah:**
  Skrip dirancang sebagai migrasi satu arah (*one-time migration*). Jika skrip dijalankan untuk kedua kalinya setelah berhasil, Bagian 2 akan mencoba me-rename tabel `attendance_sessions` yang baru menjadi `legacy_attendance_sessions`. Karena tabel `legacy_attendance_sessions` sudah ada dari eksekusi pertama, Postgres akan menolak dengan error `relation already exists` dan me-rollback transaksi.
- **Mitigasi:**
  Tutup tab SQL Editor setelah migrasi berhasil dijalankan untuk mencegah penekanan tombol Run secara tidak sengaja di kemudian hari.

### Risiko 2: Ketergantungan Data Lama yang Kosong
- **Potensi Masalah:**
  Tabel `users`, `teachers`, `students`, dan `attendance_records` sebelumnya terdeteksi 0 baris via anon key (kemungkinan kosong atau dilindungi RLS).
- **Mitigasi:**
  Skrip TIDAK menghapus tabel-tabel tersebut. Tabel asli tetap ada di database dan tabel snapshot `backup_*` telah dibuat di Bagian 1 sebagai perlindungan ekstra.

### Risiko 3: Gangguan Koneksi Saat Query Dikirim
- **Potensi Masalah:**
  Koneksi terputus saat mengeksekusi script.
- **Mitigasi:**
  Blok `BEGIN ... COMMIT` menjamin sifat atomik (*all-or-nothing*). Jika transaksi tidak mencapai perintah `COMMIT;` di akhir, server PostgreSQL otomatis membatalkan (*abort/rollback*) seluruh perubahan parsial.

---

## 5. Kondisi yang Mengharuskan Migrasi Dibatalkan (*Abort Criteria*)

Hentikan dan batalkan rencana eksekusi jika terjadi salah satu dari kondisi berikut:
1. **Project Ref Tidak Cocok:** URL dashboard bukan `zdxsgytbahvmlpocwnlm` (mencegah salah eksekusi ke project Supabase lain).
2. **Muncul Pesan Error Merah saat Run:**
   Jika muncul pesan error merah di SQL Editor:
   - **JANGAN** menjalankan script pembersih sembarangan.
   - Catat kode error (misal `42P07` atau `PGRST...`).
   - Karena transaksi menggunakan `BEGIN ... COMMIT`, database otomatis kembali ke kondisi semula (*rolled back*).
3. **Tabel Master Lama Hilang Sebelum Eksekusi:**
   Jika di menu Table Editor tabel `classes` atau `majors` tidak terlihat sebelum script dijalankan, hentikan proses dan periksa status database terlebih dahulu.

---

## 6. Prosedur Verifikasi Pasca-Migrasi

Setelah migrasi selesai dieksekusi dan dinyatakan sukses:

- [ ] **V.1 Verifikasi Tabel Baru:**
  Masuk ke menu **Table Editor** $\rightarrow$ buka tabel `jurusan`. Pastikan 6 jurusan (RPL, TKJ, DKV, AKL, MPLB, OTKP) terlihat.
- [ ] **V.2 Verifikasi Tabel Kelas:**
  Buka tabel `kelas`. Pastikan 18 baris kelas berformat `X RPL`, `XI TKJ`, dst. terlihat dengan ID `KLS-001` s.d. `KLS-018`.
- [ ] **V.3 Verifikasi Tabel Mapel:**
  Buka tabel `mapel`. Pastikan 8 mata pelajaran lama (`SUB-001` s.d. `SUB-008`) terlihat.
- [ ] **V.4 Verifikasi Tabel Arsip:**
  Buka tabel `legacy_attendance_sessions`. Pastikan 2 baris sesi uji coba lama tetap ada dan dapat dibaca.
- [ ] **V.5 Verifikasi Tabel Backup:**
  Pastikan tabel `backup_majors`, `backup_classes`, `backup_subjects`, `backup_users`, `backup_teachers`, `backup_students`, `backup_teacher_subjects` muncul di Table Editor.
- [ ] **V.6 Verifikasi RPC Functions:**
  Masuk ke menu **Database** $\rightarrow$ **Functions**. Pastikan fungsi berikut berstatus aktif:
  - `submit_presensi`
  - `log_activity`
  - `get_session_attendees`
  - `is_admin`
  - `is_guru`
  - `current_role`
  - `current_uid`

---

## 7. Langkah Wajib Setelah Verifikasi Selesai

Setelah database siap, dua langkah manual berikut wajib dilakukan agar aplikasi web baru dapat diakses:

1. **Pembuatan Akun Admin Awal:**
   - Menu **Authentication** $\rightarrow$ **Users** $\rightarrow$ **Add user** $\rightarrow$ **Create new user**:
     - Email: `admin@mupa.local`
     - Password: Buat password kuat
     - Centang: **Auto Confirm User**
   - Salin UID yang dihasilkan (format UUID), lalu jalankan query di SQL Editor:
     ```sql
     insert into public.profiles (id, role, nama, status)
     values ('<UID_ADMIN_YANG_DISALIN>', 'admin', 'Kesiswaan MUPA', 'aktif')
     on conflict (id) do update set role = 'admin', status = 'aktif';
     ```
2. **Deploy Edge Function `admin-users`:**
   - Menu **Edge Functions** $\rightarrow$ **Create a function** $\rightarrow$ Nama: `admin-users`.
   - Salin isi file [supabase/functions/admin-users/index.ts](file:///C:/Absensi360/supabase/functions/admin-users/index.ts), tempel ke editor $\rightarrow$ Klik **Deploy**.

