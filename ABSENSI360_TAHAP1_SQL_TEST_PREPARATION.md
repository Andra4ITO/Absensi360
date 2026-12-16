# PERSIAPAN PENGUJIAN SQL TAHAP 1 WALI KELAS — ABSENSI360

**Tanggal:** 11 Desember 2026  
**Acuan:** `ABSENSI360_TAHAP1_FINAL_REVIEW.md` (Temuan V-1 & V-2)  
**Status Saat Ini:** **Skrip Siap Diuji di PostgreSQL Staging** *(belum dijalankan ke engine PostgreSQL karena PostgreSQL/Supabase lokal tidak tersedia dan database produksi dilarang disentuh)*

---

## 1. File yang Disiapkan & Backup

1. **`supabase/tahap1_wali_kelas_verify.sql`** *(diperbarui — Perbaikan V-1)*
   - Backup sebelum edit: `backup/tahap1_wali_kelas_verify.sql.before-prep`
   - Seluruh `set_config('request.jwt.claims', '', true)` untuk mengosongkan klaim pada `TES 7` dan `TES 8` (`L150`, `L169`) diganti menjadi representasi JSON valid `'{}'`.
   - Menambahkan asersi eksplisit (`L153-155`, `L172-174`) agar `auth.uid()` dan `auth.role()` terverifikasi mengembalikan `NULL`/kosong tanpa error parsing JSON (`22P02`).
2. **`supabase/tahap1_wali_kelas_verify_roles.sql`** *(baru — Perbaikan V-2)*
   - Skrip verifikasi transaksional (`BEGIN; ... ROLLBACK;`) yang menguji langsung dengan `SET LOCAL ROLE anon;`, `SET LOCAL ROLE authenticated;`, `RESET ROLE;`, serta jalur administrasi `postgres`, lengkap dengan konsistensi GUC `request.jwt.claims`, `request.jwt.claim.sub`, dan `request.jwt.claim.role`.
3. **File migrasi utama (`supabase/tahap1_wali_kelas.sql`):** Tidak diubah.

---

## 2. Cakupan Skenario Pengujian

### 2.1 `supabase/tahap1_wali_kelas_verify.sql` (Logika Bisnis, Trigger H-1, & FK)
- **TES 1 (`L57-64`):** Admin aktif menetapkan Guru aktif sebagai wali kelas.
- **TES 2 & 2b (`L66-83`):** Admin nonaktif ditolak oleh `assign_wali_kelas()` dan oleh trigger H-1 pada `UPDATE public.kelas`.
- **TES 3 (`L85-94`):** Guru nonaktif ditolak menjadi wali kelas.
- **TES 4a–4d (`L96-127`):** Siswa dan Guru ditolak pada `assign_wali_kelas()` maupun pengubahan/pengosongan `wali_kelas_id` langsung.
- **TES 5 & 6 (`L129-146`):** Aturan 1 guru maksimal 1 kelas wali dan 1 kelas maksimal 1 wali kelas.
- **TES 7 (`L148-160`):** Reset klaim ke `'{}'`, lalu penonaktifan Guru membersihkan `wali_kelas_id` via `trg_sync_wali_kelas_on_profile` + H-1.
- **TES 8 (`L162-180`):** Reset klaim ke `'{}'`, lalu `DELETE FROM auth.users` menjalankan `ON DELETE SET NULL` tanpa terblokir trigger H-1.

### 2.2 `supabase/tahap1_wali_kelas_verify_roles.sql` (Role PostgreSQL, GRANT/REVOKE, RLS, & JWT)
- **LANGKAH 0 (`L28-93`):** Audit katalog `pg_proc.proacl` dan `has_function_privilege()` untuk memastikan `PUBLIC` dan `anon` tidak memiliki `EXECUTE`, sementara `authenticated` memiliki `EXECUTE` pada `assign_wali_kelas()` dan `get_my_wali_kelas()`. Menyiapkan 6 akun dummy (`22222222-...`) + 2 kelas dummy (`__TEST_ROLE_KLS_1__`, `__TEST_ROLE_KLS_2__`).
- **LANGKAH 1 — Role `anon` (`L98-135`):** `SET LOCAL ROLE anon;` + `request.jwt.claims = '{"role":"anon"}'`. Membuktikan `insufficient_privilege` (`42501`) saat `anon` memanggil `assign_wali_kelas()`, `get_my_wali_kelas()`, maupun `UPDATE public.kelas`.
- **LANGKAH 2 — Role `authenticated` (`L140-272`):** `SET LOCAL ROLE authenticated;` + JWT claims valid:
  - **2a Admin aktif (`L154-171`):** Berhasil memanggil `assign_wali_kelas()` dan melakukan `UPDATE public.kelas` di bawah RLS `p_kelas_write`.
  - **2b Guru (`L173-207`):** Ditolak `assign_wali_kelas()`, dapat membaca status miliknya lewat `get_my_wali_kelas()`, namun tidak dapat mengubah/mengosongkan `wali_kelas_id` lewat `UPDATE` maupun `INSERT` di bawah RLS `p_kelas_write`.
  - **2c Siswa (`L209-242`):** Ditolak `assign_wali_kelas()`, `get_my_wali_kelas()` mengembalikan `is_wali_kelas = false`, dan ditolak mengubah/mengosongkan `wali_kelas_id` via `UPDATE`/`INSERT` di bawah RLS `p_kelas_write`.
  - **2d Admin nonaktif (`L244-268`):** Ditolak `assign_wali_kelas()` (M-1) dan ditolak trigger H-1 pada `UPDATE public.kelas` (baik mengosongkan maupun menetapkan `wali_kelas_id`), membuktikan H-1 melindungi meski `public.is_admin()` lama di `profiles_security_fix.sql` belum memeriksa `status = 'aktif'`.
- **LANGKAH 3 — Role `postgres` (`L277-340`):**
  - **3a (`L288-297`):** Impersonasi klaim JWT Siswa di bawah koneksi `postgres` tetap diblokir trigger H-1.
  - **3b (`L299-313`):** Reset klaim `'{}'` memverifikasi `auth.uid()`/`auth.role()` bersih; Guru nonaktif tetap ditolak meskipun dijalankan internal `postgres`.
  - **3c–3d (`L315-336`):** Penonaktifan Guru dan `DELETE FROM auth.users` (`ON DELETE SET NULL`) berjalan bersih hingga tuntas, lalu seluruh data uji dibatalkan otomatis oleh `ROLLBACK;` (`L342`).

---

## 3. Prasyarat & Pencegahan Koneksi ke Database Produksi

Sebelum menjalankan skrip pengujian pada **database Supabase/PostgreSQL staging yang terpisah**:

1. **Verifikasi target bukan produksi:**
   - Pastikan **Project Ref** Supabase staging berbeda dari Project Ref Supabase produksi aktif pada aplikasi.
   - Cek sebelum eksekusi via SQL atau variabel environment:
     ```sql
     SELECT current_database(), current_user, inet_server_addr(), current_setting('app.settings.jwt_exp', true);
     ```
   - Jangan pernah memakai connection string atau `SUPABASE_DB_URL` milik database produksi. Gunakan variable lingkungan terpisah misalnya `$env:STAGING_DB_URL`.
2. **Prasyarat skema pada staging:**
   - Skema dasar aplikasi sudah terpasang (`supabase/schema.sql`, `supabase/profiles_security_fix.sql`, dan `supabase/complete_missing_tables.sql` — termasuk role Supabase `anon`, `authenticated`, `service_role`, skema `auth.users`, fungsi `auth.uid()`/`auth.role()`, tabel `public.profiles`, dan `public.kelas`).
   - Database staging tidak boleh berisi data sekolah/akun produksi nyata (gunakan instance staging kosong/terpisah).
3. **Catatan khusus untuk `psql` vs Supabase SQL Editor:**
   - Kedua skrip uji menggunakan `BEGIN; ... ROLLBACK;` sehingga perubahan tidak permanen.
   - Jangan menambahkan perintah `COMMIT;` dan hentikan eksekusi jika langkah migrasi sebelumnya gagal.

---

## 4. Perintah Eksekusi Pengujian di Staging (Setelah Disetujui)

> **Catatan:** Perintah di bawah ini **BELUM dijalankan** pada sesi ini karena PostgreSQL/Supabase lokal tidak tersedia dan database produksi dilarang disentuh.

### Opsi A — Menggunakan `psql` ke Database Staging Terpisah
Set `STAGING_DB_URL` terlebih dahulu ke connection string **project staging**:

```powershell
# 1. Pastikan target URL adalah STAGING (cek host & project ref secara manual sebelum menjalankan)
$env:STAGING_DB_URL = "postgresql://postgres:<PASSWORD_STAGING>@db.<PROJECT_REF_STAGING>.supabase.co:5432/postgres?sslmode=require"

# 2. Jalankan migrasi Tahap 1 pada staging
psql "$env:STAGING_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tahap1_wali_kelas.sql

# 3. Jalankan verifikasi logika bisnis, H-1, M-1, & FK cascade (transaksional ROLLBACK)
psql "$env:STAGING_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tahap1_wali_kelas_verify.sql

# 4. Jalankan verifikasi role anon / authenticated / postgres & RLS (transaksional ROLLBACK)
psql "$env:STAGING_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tahap1_wali_kelas_verify_roles.sql
```

### Opsi B — Menggunakan Supabase SQL Editor (Project Staging)
Jalankan secara berurutan di **SQL Editor milik project STAGING**:
1. Tempel & jalankan isi `supabase/tahap1_wali_kelas.sql`.
2. Tempel & jalankan isi `supabase/tahap1_wali_kelas_verify.sql` -> pastikan output notice menampilkan `ALL_TAHAP1_SQL_VERIFICATION_CHECKS_PASSED`.
3. Tempel & jalankan isi `supabase/tahap1_wali_kelas_verify_roles.sql` -> pastikan output notice menampilkan `ALL_TAHAP1_ROLE_AND_RLS_VERIFICATION_CHECKS_PASSED`.

---

## 5. Status Kesiapan

**Status:** **`SIAP DIUJI PADA POSTGRESQL STAGING`** *(secara statis kedua skrip verifikasi sudah lengkap, aman dengan `BEGIN; ... ROLLBACK;`, bebas `request.jwt.claims = ''`, dan tidak mengubah migrasi utama maupun database produksi; pembuktian eksekusi runtime PostgreSQL menunggu dijalankan di project staging).*
