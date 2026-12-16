# RENCANA SETUP & PERSIAPAN DATABASE UJI POSTGRESQL 17 LOKAL — ABSENSI360

**Tanggal:** 11 Desember 2026  
**Target Server Lokal:** PostgreSQL 17 (`C:\Program Files\PostgreSQL\17\bin`, port `5433`)  
**Target Database Uji Baru:** `absensi360_test_tahap1` *(BELUM dibuat — menunggu persetujuan & kredensial `postgres` lokal)*  
**Status Eksekusi:** *Read-only planning* (tidak ada database, role, tabel, atau kode yang dibuat maupun diubah)

---

## 1. Hasil Pemeriksaan Koneksi PostgreSQL 17, Database, & Role

### 1.1 Pemeriksaan Koneksi Port `5433`
- **Konfigurasi Server (`C:\Program Files\PostgreSQL\17\data\postgresql.conf:60,64`):**
  - `listen_addresses = '*'`
  - `port = 5433`
- **Kebijakan Autentikasi (`C:\Program Files\PostgreSQL\17\data\pg_hba.conf:113-117`):**
  - Koneksi lokal `127.0.0.1/32` dan `::1/128` mewajibkan metode **`scram-sha-256`**.
- **Hasil Uji Koneksi Tanpa Password (`psql.exe -h 127.0.0.1 -p 5433 -U postgres -d postgres -w`):**
  - Server merespons aktif di `127.0.0.1:5433`, namun menolak login tanpa password:
    `psql: error: connection to server at "127.0.0.1", port 5433 failed: fe_sendauth: no password supplied` (`PSQL_EXIT=2`).
  - Sesuai aturan keamanan (tidak boleh mem-bypass `pg_hba.conf` atau mengubah konfigurasi autentikasi server), tidak dilakukan perubahan `pg_hba.conf`.

### 1.2 Status Daftar Database, Ketersediaan `absensi360_test_tahap1`, & Role PG 17
- **Daftar Database Existing:** **Belum terbaca** secara langsung karena koneksi memerlukan password akun `postgres` lokal (tidak tersedia di environment / `pgpass.conf`).
- **Status Target Database `absensi360_test_tahap1`:** Belum dibuat (`Belum digunakan` oleh tugas ini). **Sebelum membuat DB**, operator/developer wajib mengecek daftar database & role dengan memasukkan password `postgres` lokal:
  ```powershell
  # Jalankan interaktif (akan meminta password user postgres lokal secara aman)
  & "C:\Program Files\PostgreSQL\17\bin\psql.exe" -h 127.0.0.1 -p 5433 -U postgres -d postgres -c "\l" -c "\du+"
  ```
- **Catatan Penting Cluster Role:** Di PostgreSQL, **role (`CREATE ROLE`) bersifat global per-cluster** (berlaku untuk seluruh instance PG 17 port `5433`, bukan terikat di dalam satu database), meskipun tidak memberi hak akses ke database existing tanpa `GRANT`. Sebelum membuat role `anon`, `authenticated`, `service_role`, pastikan melalui `\du+` bahwa role tersebut belum dipakai oleh database lain di PG 17.
- **Database PG 16 (port `5432`) & database existing di PG 17:** Tidak disentuh sama sekali.

---

## 2. Tabel, Tipe, Fungsi, & Policy Prasyarat dari Proyek

Agar migrasi [tahap1_wali_kelas.sql](file:///C:/Absensi360/supabase/tahap1_wali_kelas.sql) serta skrip uji [tahap1_wali_kelas_verify.sql](file:///C:/Absensi360/supabase/tahap1_wali_kelas_verify.sql) dan [tahap1_wali_kelas_verify_roles.sql](file:///C:/Absensi360/supabase/tahap1_wali_kelas_verify_roles.sql) berjalan identik secara relasional dan keamanan, database uji `absensi360_test_tahap1` memerlukan objek berikut:

| Sumber File | Objek yang Diperlukan | Referensi Baris |
| :--- | :--- | :--- |
| **`supabase/schema.sql`** | Extension `pgcrypto`; ENUM `user_role`, `user_status`; Helper `current_uid()`, `current_role()`, `is_admin()`, `is_guru()`, `touch_updated_at()`; Tabel `public.profiles` (`id REFERENCES auth.users(id) ON DELETE CASCADE`, `role`, `nama`, `nis`, `kelas`, `jurusan`, `subject_ids`, `status`, `photo_url`), trigger `trg_profiles_touch`, `trg_protect_profile_fields`, dan `on_auth_user_created` (`AFTER INSERT ON auth.users`); serta tabel awal `kelas`, `jurusan`, `mapel`, `attendance_sessions`, `attendance_records`, `parking_tickets`, `settings`, `activity_log` dan RLS awalnya. | `L20–L68`, `L73–L135`, `L140–L363` |
| **`supabase/profiles_security_fix.sql`** | Penggantian `public.is_admin()` (versi aman tanpa `current_user = 'postgres'`), serta policy RLS `p_profiles_select`, `p_profiles_update_self`, dan `p_profiles_update_admin` pada `public.profiles`. | `L7–L53` |
| **`supabase/complete_missing_tables.sql`** | Penyelarasan 8 tabel (`CREATE TABLE IF NOT EXISTS public.kelas` dst.), indeks, RLS (`p_kelas_read`, `p_kelas_write`, dll.), RPC (`submit_presensi`, `log_activity`, `get_session_attendees`), `REVOKE ALL PRIVILEGES ... FROM anon, PUBLIC`, dan `GRANT ... TO authenticated` (termasuk `public.kelas`). | `L30–L274`, `L286–L541` |

**Celah Prasyarat yang Ditemukan saat Inspeksi Skema:**
- Pada Supabase live, schema `public` memiliki default privilege tabel untuk `authenticated`, sedangkan pada PostgreSQL 17 standar `schema.sql` dan `profiles_security_fix.sql` **tidak menuliskan `GRANT SELECT, UPDATE ON public.profiles TO authenticated;` secara eksplisit**. Tanpa grant tersebut di DB uji lokal, pengujian `SET LOCAL ROLE authenticated` yang mengakses `public.profiles` (termasuk kebijakan self-select/self-update) akan ditolak di level tabel sebelum mencapai RLS/trigger. Oleh sebab itu, *shim* lokal perlu menambahkan grant eksplisit tersebut khusus di dalam database `absensi360_test_tahap1`.

---

## 3. Rancangan Shim Lokal Supabase (`absensi360_local_shim`)

Shim berikut dirancang **hanya untuk database uji lokal `absensi360_test_tahap1`** (tidak disimpan ke migrasi produksi):

### 3.1 Role Supabase Cluster PG 17 (Dibuat Kondisional jika Belum Ada)
```sql
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS;
  END IF;
END
$$;
```
*(Catatan: apabila ingin menguji `session_user = 'authenticator'` secara opsional pada pengujian lanjutan, dapat pula dibuat role `authenticator LOGIN NOINHERIT` dengan `GRANT anon, authenticated, service_role TO authenticator;`; namun untuk `tahap1_wali_kelas_verify_roles.sql`, peran `anon`, `authenticated`, dan `service_role` di atas sudah mencukupi bersama `SET LOCAL ROLE`.)*

### 3.2 Schema `auth`, Tabel Minimal `auth.users`, & Fungsi `auth.uid()` / `auth.role()`
```sql
CREATE SCHEMA IF NOT EXISTS auth;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS auth.users (
  id                 uuid PRIMARY KEY,
  instance_id        uuid,
  aud                varchar(255),
  role               varchar(255),
  email              varchar(255),
  raw_user_meta_data jsonb DEFAULT '{}'::jsonb,
  created_at         timestamptz DEFAULT now(),
  updated_at         timestamptz DEFAULT now()
);

CREATE OR REPLACE FUNCTION auth.jwt()
RETURNS jsonb
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(
    NULLIF(current_setting('request.jwt.claims', true), '')::jsonb,
    '{}'::jsonb
  );
$$;

CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(
    NULLIF(current_setting('request.jwt.claim.sub', true), ''),
    NULLIF(auth.jwt() ->> 'sub', '')
  )::uuid;
$$;

CREATE OR REPLACE FUNCTION auth.role()
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(
    NULLIF(current_setting('request.jwt.claim.role', true), ''),
    NULLIF(auth.jwt() ->> 'role', '')
  );
$$;

GRANT EXECUTE ON FUNCTION auth.jwt(), auth.uid(), auth.role() TO anon, authenticated, service_role;
```

### 3.3 Grant Post-Schema Khusus `absensi360_test_tahap1`
Setelah `schema.sql`, `profiles_security_fix.sql`, dan `complete_missing_tables.sql` dimuat ke `absensi360_test_tahap1`:
```sql
REVOKE ALL PRIVILEGES ON TABLE public.profiles FROM PUBLIC, anon;
GRANT SELECT, UPDATE ON public.profiles TO authenticated;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role;
REVOKE ALL ON FUNCTION public.current_uid(), public.current_role(), public.is_admin(), public.is_guru() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_uid(), public.current_role(), public.is_admin(), public.is_guru() TO authenticated;
```

---

## 4. Urutan Setup Database Uji & Eksekusi Verifikasi (Belum Dijalankan)

Apabila disetujui pada tahap implementasi berikutnya, urutan eksekusi di PostgreSQL 17 (`127.0.0.1:5433`) adalah:

1. **Verifikasi prasyarat & ketersediaan nama DB/role (menggunakan password `postgres` lokal):**
   - Jalankan `\l` dan `\du+` pada `127.0.0.1:5433` untuk memastikan `absensi360_test_tahap1` belum ada dan mengecek apakah `anon`/`authenticated`/`service_role` sudah ada atau belum.
2. **Buat database terisolasi baru:**
   - `CREATE DATABASE absensi360_test_tahap1;`
3. **Pasang Shim Pre-Schema (Langkah 3.1 & 3.2 di atas)** pada database `absensi360_test_tahap1` (koneksi `-d absensi360_test_tahap1`).
4. **Muat Skema Dasar Proyek secara berurutan** pada `-d absensi360_test_tahap1`:
   1. `supabase/schema.sql`
   2. `supabase/profiles_security_fix.sql`
   3. `supabase/complete_missing_tables.sql`
   4. Shim Grant Post-Schema (Langkah 3.3 di atas)
5. **Jalankan Migrasi Tahap 1 yang Diuji:**
   - `supabase/tahap1_wali_kelas.sql` pada `-d absensi360_test_tahap1`
6. **Jalankan Kedua Skrip Verifikasi (Transaksional `BEGIN; ... ROLLBACK;`):**
   1. `supabase/tahap1_wali_kelas_verify.sql` -> harapkan notice `ALL_TAHAP1_SQL_VERIFICATION_CHECKS_PASSED`
   2. `supabase/tahap1_wali_kelas_verify_roles.sql` -> harapkan notice `ALL_TAHAP1_ROLE_AND_RLS_VERIFICATION_CHECKS_PASSED`
7. **Pembersihan Opsional Setelah Pengujian:**
   - Database `absensi360_test_tahap1` dapat dipertahankan untuk uji Tahap 2 atau dihapus (`DROP DATABASE absensi360_test_tahap1;`) bersama role uji bila cluster PG 17 ingin dikembalikan bersih seperti semula.

---

## 5. Status Kesiapan & Langkah yang Menunggu Persetujuan

- **Status Database Target `absensi360_test_tahap1`:** Belum dibuat (database dan role existing di PG 17 maupun PG 16 tidak disentuh).
- **Kendala yang Perlu Diketahui:** Server PostgreSQL 17 pada `127.0.0.1:5433` mewajibkan password `scram-sha-256` untuk user `postgres`, sehingga daftar DB eksisting (`\l`) dan role (`\du+`) perlu diperiksa menggunakan kredensial `postgres` lokal Anda sebelum membuat database uji.
- **Menunggu Persetujuan Anda Untuk:**
  1. Memeriksa `\l` dan `\du+` dengan kredensial `postgres` lokal PG 17 (`5433`).
  2. Membuat database baru `absensi360_test_tahap1` serta menjalankan shim + skema dasar + migrasi + skrip verifikasi pada database uji lokal tersebut.
