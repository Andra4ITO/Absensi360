# LAPORAN KELAYAKAN PENGUJIAN SQL LOKAL POSTGRESQL — ABSENSI360

**Tanggal Pemeriksaan:** 11 Desember 2026  
**Metode Pemeriksaan:** *Read-only* (tidak memasang software, tidak mengubah konfigurasi, tidak menjalankan SQL, tidak mengubah kode proyek, dan tidak menyentuh Supabase produksi)  
**Kesimpulan Utama:** **`LAYAK DILAKUKAN`** — PostgreSQL 16 dan PostgreSQL 17 ternyata **sudah terpasang dan sedang berjalan secara native** di mesin ini, sehingga pengujian SQL Tahap 1 dapat dijalankan langsung tanpa Docker, Java, emulator, maupun project Supabase staging baru.

---

## 1. Kondisi Perangkat & Instalasi PostgreSQL Lokal (Hasil Pemeriksaan Nyata)

### 1.1 Spesifikasi Sistem Terdeteksi
- **OS Terdeteksi (CIM/WMI):** `Microsoft Windows 10 Home Single Language` (`Build 19045`)
- **RAM Fisik Total:** `3971 MB` (~4 GB)
- **RAM Kosong Saat Pemeriksaan:** `414 MB`
- **Ruang Disk Kosong (`C:`):** `369.07 GB`
- **Node.js / npm:** Terpasang (`C:\Program Files\nodejs\node.exe` dan `npm.ps1`)

### 1.2 Status PostgreSQL yang Sudah Terpasang
Meskipun `psql` mengembalikan `NOT_FOUND` saat dipanggil langsung lewat `PATH`, pemeriksaan direktori dan layanan Windows membuktikan **dua versi PostgreSQL native sudah terpasang lengkap di `C:\Program Files\PostgreSQL`**:

1. **PostgreSQL 16 (`postgresql-x64-16`)**
   - Status Service: `Running` (`StartMode: Auto`)
   - Binary: `C:\Program Files\PostgreSQL\16\bin` (memiliki `psql.exe`, `pg_ctl.exe`, `initdb.exe`, `createdb.exe`, `pgAdmin 4`)
   - Data Directory: `C:\Program Files\PostgreSQL\16\data`
   - Port Listening: `5432` (`0.0.0.0:5432` dan `[::]:5432`, PID `4052`)

2. **PostgreSQL 17 (`postgresql-x64-17`)**
   - Status Service: `Running` (`StartMode: Auto`)
   - Binary: `C:\Program Files\PostgreSQL\17\bin` (memiliki `psql.exe`, `pg_ctl.exe`, `initdb.exe`, `createdb.exe`, `pgAdmin 4`)
   - Data Directory: `C:\Program Files\PostgreSQL\17\data`
   - Port Listening: `5433` (`0.0.0.0:5433` dan `[::]:5433`, PID `4580`)

- **Penggunaan Memori Saat Idle:** Seluruh `14` proses `postgres.exe` dari kedua instance tersebut hanya memakai working set masing-masing **`0.6 MB` – `1.4 MB` per proses** (total ~`14.3 MB`). Ini sangat jauh lebih ringan daripada Docker/VM/Java.

---

## 2. Evaluasi Cara Paling Ringan untuk Pengujian SQL Tahap 1

| Opsi | Kebutuhan Tambahan | Beban RAM | Kemampuan Uji Trigger, Function, Transaksi, & Role | Kelayakan |
| :--- | :--- | :--- | :--- | :---: |
| **1. PostgreSQL Native yang Sudah Ada (PG 17 Port `5433` / PG 16 Port `5432`)** | **Tidak perlu instal software baru**; cukup jalankan `psql.exe` via path penuh & siapkan 1 DB uji terisolasi + shim `auth` | Sudah berjalan (~14 MB idle; hanya +beberapa MB saat transaksi uji) | **Penuh:** PL/pgSQL trigger, `pg_trigger_depth()`, `SECURITY DEFINER`, `SET search_path`, `BEGIN/ROLLBACK`, `SET LOCAL ROLE`, RLS `USING`/`WITH CHECK`, `pg_proc.proacl`, `idx_kelas_wali_unique`, dan FK `ON DELETE SET NULL` | **DIREKOMENDASIKAN (Paling Ringan & Akurat)** |
| **2. `@electric-sql/pglite` (WASM di Node.js)** | Perlu unduh/pasang paket npm (~beberapa puluh MB) | ~50–120 MB ekstra | Berjalan dalam mode *single-user* Postgres WASM; tidak identik untuk multi-role session `SET LOCAL ROLE` & ACL `authenticator` | Kurang tepat dibanding PG native yang sudah ada |
| **3. `pg-mem` (Mock JS)** | Perlu pasang paket npm | Rendah | **Tidak mendukung** PL/pgSQL trigger penuh, `pg_trigger_depth()`, maupun RLS/ACL PostgreSQL nyata | **Tidak Layak** |
| **4. Docker / Emulator / VM** | Ditolak sesuai ketentuan & terlalu berat untuk RAM 4 GB | >1 GB | — | **Tidak Layak** |

### Kesimpulan Teknis Cakupan Pengujian di PostgreSQL Lokal
Dengan memakai PostgreSQL 17 (`localhost:5433`) atau PostgreSQL 16 (`localhost:5432`) pada **database uji baru yang terpisah** (misalnya `absensi360_test_tahap1`), skenario berikut **dapat diuji secara nyata di engine PostgreSQL**:
1. Pembuatan kolom `kelas.wali_kelas_id`, partial unique index `idx_kelas_wali_unique`, dan index lookup.
2. Trigger `trg_validate_kelas_wali_kelas` termasuk `pg_trigger_depth() > 1`, `SECURITY DEFINER`, `SET search_path = ''`, dan `v_is_fk_cleanup` (`ON DELETE SET NULL`).
3. Trigger `trg_sync_wali_kelas_on_profile` saat status/role Guru diubah menjadi `nonaktif` / non-`guru`.
4. RPC `assign_wali_kelas()` dan `get_my_wali_kelas()` beserta validasi `role = 'admin' AND status = 'aktif'`, penguncian `ORDER BY id ASC FOR UPDATE`, serta penolakan Guru nonaktif / kelas terisi.
5. Transaksi `BEGIN; ... ROLLBACK;` penuh.
6. Hak akses `REVOKE ALL ... FROM PUBLIC, anon`, `GRANT EXECUTE ... TO authenticated`, `SET LOCAL ROLE anon`, `SET LOCAL ROLE authenticated`, dan kebijakan RLS `USING` / `WITH CHECK`.

---

## 3. Keterbatasan Pengujian Lokal Dibandingkan Supabase Sebenarnya

Agar hasil pengujian lokal tetap objektif dan tidak menimbulkan asumsi palsu, perbedaan berikut wajib dicatat:

1. **Tidak Ada Skema `auth`, `auth.uid()`, dan `auth.role()` Bawaan:**
   - Pada PostgreSQL standar, schema `auth` serta tabel `auth.users` (beserta fungsi `auth.uid()` dan `auth.role()`) berasal dari ekstensi/layanan GoTrue Supabase, tidak tersedia bawaan di PostgreSQL Windows.
   - **Solusi uji lokal:** Pada DB uji lokal terpisah, perlu dibuat *shim* sementara untuk schema `auth`, tabel minimal `auth.users` (sesuai kolom pada `supabase/tahap1_wali_kelas_verify.sql:35` dan trigger `on_auth_user_created` dari `supabase/schema.sql:133-135`), serta fungsi `auth.uid()` dan `auth.role()` yang membaca `request.jwt.claims` / `request.jwt.claim.*` menggunakan pola Supabase.
   - **Catatan keterbatasan:** Perilaku detail parsing `request.jwt.claims` bergantung pada shim lokal dibanding implementasi exact `auth.uid()`/`auth.role()` di project Supabase live (walaupun perbaikan `V-1` yang memakai `'{}'` sudah aman di kedua lingkungan).

2. **Tidak Ada Role Bawaan Supabase & PostgREST (`authenticator`):**
   - PostgreSQL Windows standar hanya memiliki role default `postgres`, belum memiliki `anon`, `authenticated`, `service_role`, `authenticator`, `supabase_admin`, maupun `supabase_auth_admin`.
   - Role `anon`, `authenticated`, dan `service_role` harus dibuat sementara di instance lokal (atau dalam DB/cluster uji) agar `tahap1_wali_kelas_verify_roles.sql` dan `complete_missing_tables.sql` dapat berjalan.
   - Pada Supabase live, klien HTTP masuk melalui PostgREST memakai `session_user = 'authenticator'` lalu berpindah via `SET LOCAL ROLE`. Jika pengujian lokal dijalankan lewat `psql` sebagai `postgres` lalu menjalankan `SET LOCAL ROLE authenticated`, nilai `session_user` tetap `'postgres'` (kecuali Anda sengaja membuat role non-superuser `authenticator` dan login ke `psql` sebagai `authenticator`). Hal ini memengaruhi pengujian cabang `session_user` di `validate_kelas_wali_kelas()` (`supabase/tahap1_wali_kelas.sql:64-67`)—meski saat `v_jwt_role = 'authenticated'` cabang `v_is_internal_db` tetap terblokir dengan benar.

3. **Layanan GoTrue (Supabase Auth) & PostgREST HTTP API Tidak Berjalan:**
   - Menghapus row dari `auth.users` di SQL lokal menguji cascade FK SQL (`auth.users -> profiles -> kelas.wali_kelas_id SET NULL`), tetapi tidak menguji HTTP endpoint GoTrue (`DELETE /admin/users/:id`), penerbitan/verifikasi tanda tangan JWT oleh Supabase Auth, maupun serialisasi HTTP PostgREST dan Edge Function `admin-users/index.ts`.

4. **Policy RLS (`p_kelas_read`, `p_kelas_write`, `p_profiles_*`) Bergantung pada Skrip Dasar:**
   - Engine RLS PostgreSQL lokal bekerja identik 100% dengan Supabase **hanya jika** prasyarat dasar (`user_role`, `user_status`, `public.profiles`, `public.is_admin()`, `trg_protect_profile_fields`, `public.kelas`, serta RLS dari `supabase/profiles_security_fix.sql` dan `supabase/complete_missing_tables.sql`) juga dimuat ke dalam database uji lokal.

---

## 4. Rekomendasi Kelayakan

**Rekomendasi:** **`LAYAK & DIREKOMENDASIKAN`** untuk melakukan pengujian SQL Tahap 1 secara lokal di komputer ini dengan syarat:

1. **Manfaatkan PostgreSQL yang sudah ada** (disarankan **PostgreSQL 17** di `127.0.0.1:5433` via `"C:\Program Files\PostgreSQL\17\bin\psql.exe"`), tanpa menginstal Docker, Java, emulator, atau software baru.
2. **Gunakan database uji khusus yang terisolasi** (misalnya `absensi360_test_tahap1`), jangan mencampur dengan database lain yang mungkin sudah ada di cluster PG 16/17.
3. **Catatan manajemen RAM 4 GB:** Karena *Free RAM* terpantau ketat (`414 MB`) dan **dua** service PostgreSQL (`16` & `17`) sedang sama-sama aktif `Auto`, jika salah satu versi (mis. 16 atau 17) tidak dipakai oleh aplikasi lain di laptop, Anda dapat mempertimbangkan menonaktifkan *auto-start* salah satu service di kemudian hari agar RAM lebih lega—namun jangan mengubah layanan apa pun tanpa mengecek kebutuhan aplikasi lain.
4. **Tetap perlakukan hasil lokal sebagai verifikasi engine PostgreSQL/SQL terisolasi**, sedangkan verifikasi koneksi HTTP PostgREST/GoTrue penuh tetap dilakukan saat review migrasi staging/produksi disetujui.
