# RANCANGAN RENCANA MIGRASI DATABASE — SISTEM PRESENSI DIGITAL MUPA (VERSI FINAL)
**Sekolah:** SMKS Muhammadiyah Pakem  
**Target Backend:** Supabase (PostgreSQL + Auth + RLS + Edge Functions)  
**Dokumen:** `supabase/migration_plan.md`  
**Status:** READY FOR MIGRATION (MENUNGGU EKSEKUSI MANUAL OLEH ADMINISTRATOR)

---

## 1. Ringkasan Eksekutif

Berdasarkan audit read-only terhadap database Supabase live (`zdxsgytbahvmlpocwnlm`), ditemukan bahwa database telah memiliki data master aktif (6 jurusan, 18 kelas, dan 8 mata pelajaran) serta 2 catatan sesi presensi uji coba dari iterasi lama. Namun, skema baru MUPA (`profiles`, `kelas`, `jurusan`, `mapel`, `parking_tickets`, `settings`, `activity_log`, dan fungsi RPC) belum diaktifkan.

Rencana migrasi ini telah disempurnakan berdasarkan temuan audit teknis pada `supabase/final_migration_review.md` untuk:
1. **Menjamin Nol Kehilangan Data (Zero Data Loss):** Seluruh data lama disalin ke tabel `backup_*` dan tabel aktif lama diarsipkan utuh ke dalam tabel `legacy_*`.
2. **Mencegah Tabrakan Nama Constraint PostgreSQL:** Menggunakan query dinamis berbasis katalog sistem (`pg_constraint` dan `pg_indexes`) untuk me-rename seluruh constraint PK (`attendance_sessions_pkey`), Unique (`attendance_sessions_token_key`), dan index lama dengan prefix `legacy_`.
3. **Mencegah RLS Recursion:** Menerapkan `SECURITY DEFINER SET search_path = public` pada seluruh fungsi pembantu otorisasi (`is_admin`, `is_guru`, `current_role`).
4. **Menyalin & Mentransformasi Data Master:** Memindahkan 6 jurusan, 18 kelas, dan 8 mapel ke tabel baru agar langsung terbaca oleh dashboard admin baru.
5. **Keamanan Transaksional:** Menggunakan transaksi database (`BEGIN ... COMMIT`) agar setiap perubahan dapat di-rollback otomatis bila terjadi kendala sintaks/koneksi.

---

## 2. Inventarisasi Data & Tabel Database Lama

Hasil audit read-only memastikan kondisi riil database live sebagai berikut:

| Nama Tabel Lama | Jumlah Baris Terdeteksi | Struktur Utama | Status dalam Migrasi |
|---|---|---|---|
| **`majors`** | **6 baris** | `id` (int), `kode` (text), `nama` (text), `status` (text) | Disalin ke `jurusan` baru; tabel lama dipertahankan sebagai arsip |
| **`classes`** | **18 baris** | `id` (int), `nama` (text), `tingkat` (text), `jurusan_id` (int) | Disalin & diformat ke `kelas` baru; tabel lama dipertahankan |
| **`subjects`** | **8 baris** | `id` (text: SUB-001..SUB-008), `kode` (text), `nama` (text) | Disalin ke `mapel` baru dengan ID tetap; tabel lama dipertahankan |
| **`attendance_sessions`** | **2 baris** | `id` (int), `session_id` (text), `guru_nama`, `token`, dsb. | Di-rename dinamis ke `legacy_attendance_sessions` beserta constraint-nya |
| **`attendance_records`** | **0 baris\*** | `id`, `session_id`, `student_id`, `status`, dsb. | Di-rename dinamis ke `legacy_attendance_records` beserta constraint-nya |
| **`users`** | **0 baris\*** | `uid`, `nama`, `role`, `status`, `created_at` | Dibuatkan snapshot `backup_users`; tabel asli dipertahankan utuh |
| **`teachers`** | **0 baris\*** | `id`, `nama`, `status`, `created_at` | Dibuatkan snapshot `backup_teachers`; tabel asli dipertahankan utuh |
| **`students`** | **0 baris\*** | `id`, `nama`, `nis`, `kelas`, `jurusan`, `status` | Dibuatkan snapshot `backup_students`; tabel asli dipertahankan utuh |
| **`teacher_subjects`** | **0 baris\*** | `id`, `subject_id`, `teacher_id` | Dibuatkan snapshot `backup_teacher_subjects`; tabel asli dipertahankan utuh |

*\*Catatan Keamanan: Angka 0 baris pada tabel-tabel bertanda bintang adalah hasil pembacaan via anon key. Ada kemungkinan data disaring oleh RLS (Row Level Security). Oleh karena itu, tabel-tabel ini TIDAK AKAN DIHAPUS, melainkan tetap dipertahankan utuh di database.*

---

## 3. Analisis Kritis: Mengapa Dynamic Rename Diperlukan?

Jika `attendance_sessions` hanya di-rename nama tabelnya saja:
- PostgreSQL tetap mempertahankan nama constraint internal lama: `attendance_sessions_pkey` dan `attendance_sessions_token_key`.
- Ketika tabel baru `attendance_sessions` dibuat dengan `id text PRIMARY KEY` dan `token text NOT NULL UNIQUE`, PostgreSQL default menamakan constraint barunya sama persis dengan yang lama.
- Hal ini memicu error: `ERROR: relation "attendance_sessions_pkey" already exists`.
- **Solusi Final yang Diterapkan:**
  Script migrasi menggunakan blok PL/pgSQL dinamis yang membaca katalog `pg_constraint` dan `pg_indexes` pada tabel lama, lalu me-rename seluruh constraint dan indeks non-legacy dengan prefix `legacy_`. Dengan demikian, tabel baru dapat dibuat dengan constraint bawaan yang bersih tanpa ada benturan nama.

---

## 4. Rencana Cadangan (Backup Strategy)

### Lapis 1: Snapshot In-Database (Data Preservation)
Script SQL migrasi secara otomatis membuat tabel snapshot cadangan mandiri di PostgreSQL sebelum rename dilakukan:
- `public.backup_majors`
- `public.backup_classes`
- `public.backup_subjects`
- `public.backup_attendance_sessions`
- `public.backup_attendance_records`
- `public.backup_users`
- `public.backup_teachers`
- `public.backup_students`
- `public.backup_teacher_subjects`

> [!NOTE]
> **Catatan Teknis Snapshot:** Perintah `CREATE TABLE AS SELECT` menduplikasi data dan struktur kolom dasar (tipe data dan nilai) dari tabel sumber. Metode ini tidak menyalin constraint (PK, FK, CHECK), indeks, trigger, RLS, atau hak akses permission dari tabel sumber. Tabel sumber asli tetap dipertahankan utuh di database sebagai cadangan operasional.

### Lapis 2: Cadangan Eksternal
Pengguna disarankan melakukan ekspor backup database melalui Supabase Dashboard:
- Buka **Project Settings** $\rightarrow$ **Database** $\rightarrow$ **Backups**, ATAU
- Jalankan Supabase CLI: `supabase db dump -f backup_mupa_pre_migration.sql`

---

## 5. Rencana Pengarsipan Dinamis Tabel Lama

Langkah pengarsipan dilakukan dengan urutan dependensi yang aman:
1. Ubah nama tabel anak: `attendance_records` $\rightarrow$ `legacy_attendance_records`.
2. Ubah nama tabel induk: `attendance_sessions` $\rightarrow$ `legacy_attendance_sessions`.
3. Loop katalog `pg_constraint` untuk `legacy_attendance_sessions` dan `legacy_attendance_records` untuk me-rename semua constraint (PK, FK, Unique) menjadi `legacy_<conname>`.
4. Loop katalog `pg_indexes` untuk me-rename seluruh index menjadi `legacy_<indexname>`.
5. *Hasil:* Tidak ada data yang hilang; relasi foreign key lama antar-kedua tabel arsip tetap terjaga secara internal oleh Postgres, dan tidak ada tabrakan nama dengan skema baru.

---

## 6. Pembuatan Skema Baru MUPA

Setelah tabel lama diarsipkan, script akan mengeksekusi struktur skema lengkap:
1. **Ekstensi:** `pgcrypto` untuk hashing dan UUID.
2. **Enum & Helper Functions (Dengan Proteksi Anti-Recursion):**
   - `user_role` (`admin`, `guru`, `siswa`), `user_status` (`aktif`, `nonaktif`).
   - `current_uid()`, `current_role()`, `is_admin()`, `is_guru()` dilengkapi dengan `SECURITY DEFINER SET search_path = public` dan `GRANT EXECUTE TO authenticated` agar evaluasi RLS pada tabel `profiles` tidak memicu loop rekursif.
3. **Tabel Master & Transaksi Baru:**
   - `public.profiles` (PK UUID ref `auth.users`, role, status, nis, kelas, jurusan, subject_ids, photo_url)
   - `public.kelas` (PK text, nama, tingkat, jurusan, rombel)
   - `public.jurusan` (PK text, nama)
   - `public.mapel` (PK text, kode, nama, jurusan)
   - `public.attendance_sessions` (PK text, token unique, guru_id ref profiles, kelas_id, mapel_id, status, durasi, tanggal, expires_at)
   - `public.attendance_records` (PK text, sesi_id ref sessions, siswa_id ref profiles, status, method, waktu_scan, unique sesi_id+siswa_id)
   - `public.parking_tickets` (PK text, nomor_tiket unique, siswa_id ref profiles, plat_nomor, status)
   - `public.settings` (PK text 'school', nama_sekolah, koordinat lat/lng, radius parkir, jam masuk, durasi QR)
   - `public.activity_log` (PK text, actor_id, aksi, detail, timestamp)
4. **Trigger Otomatis:**
   - `trg_profiles_touch` untuk pembaruan kolom `updated_at`.
   - `on_auth_user_created` pada `auth.users` yang memanggil `handle_new_user()` untuk inisialisasi profil dasar saat akun auth dibuat.
5. **Kebijakan Row Level Security (RLS):**
   - Mengamankan seluruh 9 tabel baru sehingga siswa hanya bisa melihat datanya sendiri, guru mengelola sesinya, dan admin memiliki hak penuh.
6. **Fungsi RPC (Security Definer):**
   - `submit_presensi(p_token text)`: Validasi komprehensif token presensi QR, status sesi, jam kedaluwarsa, kecocokan kelas siswa, dan pencegahan presensi ganda.
   - `log_activity(p_aksi text, p_detail text)`: Pencatatan audit trail aktivitas sistem.
   - `get_session_attendees(p_sesi_id text)`: Pengambilan daftar siswa hadir per sesi untuk guru/admin.

---

## 7. Pemetaan & Transformasi Data Master (ETL)

### A. Jurusan (`majors` $\rightarrow$ `jurusan`)
- **Sumber:** `public.majors` (6 baris: RPL, TKJ, DKV, AKL, MPLB, OTKP)
- **Target:** `public.jurusan`
- **Aturan Pemetaan:** `kode = UPPER(TRIM(majors.kode))`, `nama = TRIM(majors.nama)`
- **Pencegahan Duplikat:** `ON CONFLICT (kode) DO UPDATE SET nama = EXCLUDED.nama`

### B. Kelas (`classes` + `majors` $\rightarrow$ `kelas`)
- **Sumber:** `public.classes` (18 baris) digabung dengan `public.majors` melalui `classes.jurusan_id = majors.id`
- **Target:** `public.kelas`
- **Aturan Pemetaan:**
  - `id`: `'KLS-' || LPAD(classes.id::text, 3, '0')` (`KLS-001` s.d. `KLS-018`)
  - `nama`: `TRIM(classes.tingkat) || ' ' || UPPER(TRIM(majors.kode))` (Contoh: `"X RPL"`, `"XI TKJ"`, `"XII DKV"`)
  - `tingkat`: `TRIM(classes.tingkat)` (`"X"`, `"XI"`, `"XII"`)
  - `jurusan`: `UPPER(TRIM(majors.kode))`
  - `rombel`: `1`
- **Pencegahan Duplikat:** `ON CONFLICT (id) DO UPDATE SET nama = EXCLUDED.nama, tingkat = EXCLUDED.tingkat, jurusan = EXCLUDED.jurusan`

### C. Mata Pelajaran (`subjects` $\rightarrow$ `mapel`)
- **Sumber:** `public.subjects` (8 baris: SUB-001 s.d. SUB-008)
- **Target:** `public.mapel`
- **Aturan Pemetaan:** `id = TRIM(subjects.id)`, `kode = UPPER(TRIM(subjects.kode))`, `nama = TRIM(subjects.nama)`
- **Pencegahan Duplikat:** `ON CONFLICT (id) DO UPDATE SET kode = EXCLUDED.kode, nama = EXCLUDED.nama`

---

## 8. Verifikasi Konsistensi Foreign Key & Relasi Baru

Seluruh relasi baru telah diverifikasi:
- `profiles.id` $\rightarrow$ `auth.users(id)` (`ON DELETE CASCADE`)
- `attendance_sessions.guru_id` $\rightarrow$ `public.profiles(id)` (`ON DELETE CASCADE`)
- `attendance_sessions.mapel_id` $\rightarrow$ `public.mapel(id)` (`ON DELETE SET NULL`)
- `attendance_sessions.kelas_id` $\rightarrow$ `public.kelas(id)` (`ON DELETE SET NULL`)
- `attendance_records.sesi_id` $\rightarrow$ `public.attendance_sessions(id)` (`ON DELETE CASCADE`)
- `attendance_records.siswa_id` $\rightarrow$ `public.profiles(id)` (`ON DELETE CASCADE`)
- `parking_tickets.siswa_id` $\rightarrow$ `public.profiles(id)` (`ON DELETE SET NULL`)

---

## 9. Penanganan Transaksi & Batasan Rollback

1. **Cakupan Transaksi:** Seluruh perintah SQL dalam file migrasi dibungkus dalam blok `BEGIN ... COMMIT`. Di PostgreSQL, seluruh instruksi DDL, pembuatan fungsi, penambahan constraint, dan penyalinan data bersifat transaksional.
2. **Batasan Rollback:** Perlu dipahami bahwa perintah `ROLLBACK` hanya membatalkan operasi di dalam sesi database PostgreSQL tersebut. Perubahan di luar database (seperti akun yang dibuat di dashboard Supabase Auth atau file yang di-deploy) tidak termasuk dalam rollback database.

---

## 10. Panduan Langkah Manual Pengguna

1. **Langkah 1: Review Script SQL Final**
   - Buka file [supabase/migration_and_setup.sql](file:///C:/Absensi360/supabase/migration_and_setup.sql).
2. **Langkah 2: Eksekusi di Supabase SQL Editor**
   - Buka https://supabase.com/dashboard $\rightarrow$ Project `zdxsgytbahvmlpocwnlm`.
   - Masuk ke menu **SQL Editor** $\rightarrow$ **New query**.
   - Tempel seluruh isi [supabase/migration_and_setup.sql](file:///C:/Absensi360/supabase/migration_and_setup.sql) $\rightarrow$ Klik **Run**.
   - Output di bagian bawah akan mengonfirmasi baris tabel hasil migrasi.
3. **Langkah 3: Pembuatan Akun Admin Pertama**
   - Menu **Authentication** $\rightarrow$ **Users** $\rightarrow$ **Add user** $\rightarrow$ **Create new user**:
     - Email: `admin@mupa.local`
     - Password: Buat password kuat
     - Centang: **Auto Confirm User**
   - Ambil UID-nya, lalu jalankan query di SQL Editor:
     ```sql
     insert into public.profiles (id, role, nama, status)
     values ('<UID_ADMIN_ANDA>', 'admin', 'Kesiswaan MUPA', 'aktif')
     on conflict (id) do update set role = 'admin', status = 'aktif';
     ```
4. **Langkah 4: Deploy Edge Function `admin-users`**
   - Buka menu **Edge Functions** $\rightarrow$ **Create function** $\rightarrow$ nama: `admin-users`.
   - Tempel isi file [supabase/functions/admin-users/index.ts](file:///C:/Absensi360/supabase/functions/admin-users/index.ts) $\rightarrow$ Klik **Deploy**.
