# TAHAP 3A — STAGING READINESS AUDIT REPORT (ABSENSI360)

**Tanggal:** 2026-12-05  
**Proyek Lokal:** `C:\Absensi360`  
**Target Staging:** `ab360-staging` *(Project ref belum ditentukan/belum boleh diasumsikan)*  
**Target Produksi (DILARANG DISENTUH):** `pxgpwmseazppgrtnxxfh` (`https://pxgpwmseazppgrtnxxfh.supabase.co`)  
**Sifat Tahap Ini:** **Read-Only Audit**. Tidak ada SQL yang dijalankan, tidak ada `supabase link`, tidak ada deploy Edge Function, dan tidak ada perubahan konfigurasi/akun produksi.

---

## 1. Status Konfigurasi Lokal

### A. Supabase CLI & Perkakas Lokal
- Perintah global `supabase` **tidak terpasang** di PATH terminal lokal (begitu pula `git` dan `deno`).
- `npx` (`Node.js v24.22.0`) tersedia di sistem sehingga Supabase CLI kelak dapat dijalankan lewat `npx supabase@latest` atau diinstal terpisah, maupun deployment dapat dilakukan lewat Supabase Dashboard.
- Tidak ada file `supabase/config.toml` di repositori. Hanya terdapat `supabase/functions/deno.json` (`allowJs: true`, `lib: ["deno.window"]`).

### B. Pemeriksaan `supabase/.temp/` & `linked-project.json`
- `supabase/.temp/linked-project.json` saat ini berisi link ke project **`zdxsgytbahvmlpocwnlm`** (`Andra4ITO's Project`, `organization_id: grfwuhcgtkmfxoqdtuow`).
- `supabase/.temp/project-ref` juga berisi `zdxsgytbahvmlpocwnlm` (`postgres-version: 17.6.1.166`, `cli-latest: v3.2.0`).
- **Temuan Kritis:** Workspace lokal saat ini **tidak** tertaut ke Staging (`ab360-staging`) maupun ke produksi (`pxgpwmseazppgrtnxxfh`), melainkan masih menunjuk ke project lama `zdxsgytbahvmlpocwnlm`. **Wajib** mengganti link (atau menggunakan `--project-ref <STAGING_REF>` secara eksplisit) ke project Staging yang benar sebelum menjalankan perintah deploy apa pun.

### C. Konfigurasi Frontend & File Environment
- `public/js/config.js` secara default menunjuk ke project produksi `pxgpwmseazppgrtnxxfh` (`https://pxgpwmseazppgrtnxxfh.supabase.co`), tetapi sudah menyediakan mekanisme override via `window.__MUPA_ENV__` sebelum `config.js` dimuat (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SCHOOL_LAT`, `SCHOOL_LNG`, `SCHOOL_RADIUS_M`, `GOOGLE_MAPS_API_KEY`).
- File `.env`, `public/env.js`, dan `public/js/env.js` saat ini **tidak ada**.
- `.gitignore` mengecualikan `.env`, `.env.local`, `.env.*.local`, namun **belum mencantumkan** `public/js/env.js` atau `env.js`. Jika kelak dipakai override `env.js` lokal untuk Staging, jangan sampai file tersebut ikut ter-commit ke repositori.
- Pemindaian memastikan tidak ada `service_role` key di seluruh folder `public/`.

---

## 2. Daftar SQL yang Diperlukan & Dependensi

Untuk inisialisasi project Staging baru (`ab360-staging` dalam kondisi kosong), SQL yang diperlukan adalah:

1. **`supabase/schema.sql`** *(Wajib — Fondasi Utama)*:
   - Membuat extension `pgcrypto`, enum `user_role` (`'admin'`, `'guru'`, `'siswa'`) dan `user_status` (`'aktif'`, `'nonaktif'`).
   - Membuat 9 tabel: `profiles`, `kelas`, `jurusan`, `mapel`, `attendance_sessions`, `attendance_records`, `parking_tickets`, `settings` (beserta seed baris `'school'`), dan `activity_log`.
   - Membuat fungsi helper (`current_uid`, `current_role`, `is_admin`, `is_guru`, `touch_updated_at`), trigger (`trg_profiles_touch`, `trg_protect_profile_fields`, `on_auth_user_created` / `handle_new_user`), seluruh RLS policy, dan RPC `SECURITY DEFINER` (`submit_presensi`, `log_activity`, `get_session_attendees`).
   - *Catatan skema master:* Pada `schema.sql`, tabel `jurusan` tidak memiliki kolom `status` dan `mapel` tidak memiliki kolom `kategori`/`status`, namun `public/js/db.js` sudah menangani hal tersebut dengan metadata lokal + auto-seeding saat tabel kosong.
2. **`supabase/profiles_security_fix.sql`** *(Opsional — Penyempurnaan Helper Admin)*:
   - Memperbarui `public.is_admin()` agar tidak lagi menggunakan klausa `current_user = 'postgres'`. Dapat dijalankan setelah `schema.sql` (catatan: script diakhiri `COMMIT;` dan mengatur ulang policy SELECT/UPDATE pada `profiles`).
3. **`supabase/identity_login_rate_limit.sql`** *(Wajib untuk Rate Limiting Persisten `identity-login`)*:
   - Membuat tabel server-only `public.identity_login_attempts` (RLS aktif, tanpa policy untuk `anon`/`authenticated`).
   - Membuat fungsi RPC atomik `public.record_identity_login_failure(...)` dengan `REVOKE ALL` dari `public, anon, authenticated` dan `GRANT EXECUTE` khusus ke `service_role`.
   - **Hasil Pemeriksaan Dependensi:** **AMAN / SELF-CONTAINED**. Tidak memiliki `FOREIGN KEY` maupun ketergantungan pada tabel/fungsi lain (hanya tipe standar Postgres + role bawaan Supabase `service_role`).
4. **`supabase/verify_database.sql`** *(Verifikasi Read-Only Pasca-Migrasi)*:
   - Memeriksa status RLS, daftar policy, dan jumlah data 9 tabel utama. (Tabel `identity_login_attempts` diverifikasi terpisah apakah RLS aktif dan nol policy publik).

*File SQL yang **TIDAK** dipakai pada Staging baru:* `auth_foundation_setup.sql` (subset awal `profiles`), `complete_missing_tables.sql` (khusus DB lama tanpa 8 tabel), `migration_and_setup.sql` (khusus konversi tabel legacy), `safe_auth_backfill.sql` (backfill akun `auth.users` lama), serta `backup_before_migration.dump` (**DILARANG** direstore ke Staging karena berisi data/akun produksi).

---

## 3. Daftar Edge Function yang Perlu Disiapkan di Staging

| Edge Function | Sumber Kode | Opsi Deploy JWT | Peran di Staging |
| :--- | :--- | :---: | :--- |
| **`admin-users`** | `supabase/functions/admin-users/index.ts` | `verify_jwt = true` *(default)* | Membuat & menghapus Siswa/Guru dari Dashboard Admin (menerima Nama + NIS/NIP + data kelas/mapel tanpa password/PIN dari browser; membangkitkan password CSPRNG 48-karakter di server). |
| **`identity-login`** | `supabase/functions/identity-login/index.ts` | **`--no-verify-jwt`** *(WAJIB)* | Verifikasi login Siswa (`Nama + NIS`) dan Guru (`Nama + NIP`), menolak Admin, menjalankan rate limiting, lalu menerbitkan sesi resmi Supabase via `generateLink` + `verifyOtp`. **Wajib `--no-verify-jwt`** karena dipanggil sebelum login menggunakan publishable/anon key. |
| **`auth-bridge`** *(Opsional / Tidak Dipakai untuk Staging Supabase-Only)* | `supabase/functions/auth-bridge/index.ts` | `verify_jwt = true` | Hanya untuk penukaran sesi ke Firebase (`ab360new`). Tidak dipanggil halaman produksi saat ini dan mensyaratkan secret Firebase produksi (`ab360new`). |

---

## 4. Daftar Secrets & Environment Variables yang Diperlukan (Tanpa Nilai)

### A. Supabase Edge Functions Secrets (`ab360-staging`)
1. **Otomatis disediakan oleh Supabase Edge Runtime (JANGAN di-set manual):**
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
2. **Opsional di Edge Function Staging:**
   - `MUPA_EMAIL_DOMAIN` *(opsional pada `admin-users`; default bila kosong adalah `'mupa.local'`)*
3. **Tidak perlu diset untuk uji Staging Supabase-only:**
   - `FIREBASE_SERVICE_ACCOUNT` *(hanya untuk `auth-bridge`; jangan salin service account produksi ke Staging jika tidak menguji bridge terisolasi).*

### B. Variabel Lingkungan Frontend Staging (Untuk Override Lokal via `window.__MUPA_ENV__`)
- `SUPABASE_URL` — URL project Staging (`https://<STAGING_PROJECT_REF>.supabase.co`)
- `SUPABASE_ANON_KEY` — Anon/publishable key **milik Staging saja** (bukan produksi dan **bukan** `service_role` key)
- `SCHOOL_LAT`, `SCHOOL_LNG`, `SCHOOL_RADIUS_M` — koordinat/radius uji geofencing (opsional, ada default di `config.js`)
- `GOOGLE_MAPS_API_KEY` — opsional (bila kosong memakai fallback statis)

### C. Konfigurasi Auth di Supabase Dashboard Staging
- **Authentication → URL Configuration:**
  - `Site URL`: URL origin uji lokal/staging (mis. `http://127.0.0.1:5500` atau `http://localhost:5000`)
  - `Redirect URLs`: tambahkan wildcard origin uji lokal/staging yang digunakan (`http://127.0.0.1:<port>/**`, `http://localhost:<port>/**`)
- **Authentication → Providers → Email:** Pastikan provider Email aktif (agar `createUser(..., { email_confirm: true })`, `generateLink`, dan `verifyOtp` bekerja).

---

## 5. Perlindungan Akun Admin Produksi & Kebijakan Data Staging

1. **DILARANG menyalin data/akun Admin produksi** (`a1620c77-7f9d-4c11-87f5-dc73028a7818`, `dae72987-2e7b-46b6-a861-950dedcd1daa`) maupun data siswa/guru produksi ke Staging.
2. Pada Staging, Admin dibuat sebagai **1 akun Admin Uji baru khusus Staging** (email & password baru khusus Staging, sama sekali terpisah dari kredensial Admin produksi).
3. Di `admin-users/index.ts` dan `identity-login/index.ts`:
   - `PROTECTED_ADMIN_IDS` tetap menjaga UUID produksi secara statis sebagai pengaman tambahan di kode, namun verifikasi otoritas Admin pada `admin-users` memeriksa `profiles.role === 'admin' && profiles.status === 'aktif'` secara dinamis, dan `identity-login` menolak semua `role === 'admin'`.
   - Artinya: akun Admin Uji Staging dapat langsung login via tab **Admin** (`username` + password Staging) dan dapat langsung membuat/menghapus Siswa/Guru uji tanpa perlu menyalin atau memodifikasi akun Admin produksi.

---

## 6. Urutan Persiapan Staging (Saat Disetujui untuk Tahap Eksekusi)

1. **Buat Project Supabase Staging (`ab360-staging`)** di Supabase Dashboard dalam organisasi yang sama, dan catat `<STAGING_PROJECT_REF>`, `SUPABASE_URL`, serta `anon/publishable key` Staging.
2. **Validasi Target Project sebelum CLI/SQL** (lihat Bagian 7).
3. **Jalankan Migrasi SQL di SQL Editor Project Staging (Urutan Ketat):**
   1. `supabase/schema.sql` (enum + 9 tabel + helper + trigger + RLS + seed `settings` + RPC).
   2. *(Opsional)* `supabase/profiles_security_fix.sql` (ketatkan `is_admin()`).
   3. `supabase/identity_login_rate_limit.sql` (tabel `identity_login_attempts` + RPC atomik `record_identity_login_failure`).
   4. Verifikasi dengan `supabase/verify_database.sql` + cek tabel `identity_login_attempts` berstatus RLS aktif & 0 policy klien.
4. **Buat 1 Akun Admin Uji Staging:**
   - Via Authentication → Users → Add User (mis. `admin@mupa.local` + password kuat khusus staging + centang *Auto Confirm User*), lalu jalankan `INSERT INTO public.profiles (id, role, nama, status) VALUES ('<UID_ADMIN_STAGING>', 'admin', 'Admin Staging', 'aktif') ON CONFLICT (id) DO UPDATE SET role = 'admin', status = 'aktif';`.
5. **Deploy Edge Functions ke Staging:**
   - `admin-users` (JWT verification aktif)
   - `identity-login` (**dengan `--no-verify-jwt`**)
6. **Konfigurasi Auth URL & Uji Koneksi Frontend ke Staging (Terisolasi):**
   - Atur `Site URL` & `Redirect URLs` di Dashboard Auth Staging.
   - Uji frontend lokal mengarah ke Staging melalui mekanisme override `window.__MUPA_ENV__` (tanpa mengubah default produksi `pxgpwmseazppgrtnxxfh` di `public/js/config.js`), serta nonaktifkan sementara/bersihkan Service Worker cache `mupa-v1` di browser uji.

---

## 7. Cara Memastikan Target Project Benar Sebelum Deployment

Lakukan seluruh 4 verifikasi berikut sebelum menjalankan SQL atau `functions deploy`:

1. **Verifikasi Identitas Project Negatif (Anti-Produksi):** Pastikan `<TARGET_REF>` **TIDAK SAMA** dengan `pxgpwmseazppgrtnxxfh` (produksi) maupun `zdxsgytbahvmlpocwnlm` (linked lama di `.temp/`).
2. **Gunakan `--project-ref` Eksplisit pada CLI:** Selalu sertakan flag `--project-ref <STAGING_PROJECT_REF>` (bukan mengandalkan state implisit `linked-project.json`), atau jalankan `supabase link --project-ref <STAGING_PROJECT_REF>` lalu baca kembali `supabase/.temp/project-ref` untuk memastikan isinya sama persis dengan ref `ab360-staging`.
3. **Verifikasi Nama Project di Dashboard & CLI:** Di Supabase Dashboard, pastikan banner project atas menampilkan **`ab360-staging`** dan URL REST/Auth yang disalin hanya memuat `<STAGING_PROJECT_REF>.supabase.co`.
4. **Verifikasi Target Frontend Sebelum Uji Browser:** Pastikan `window.MUPA.supabase.url` di DevTools Console mengarah ke `https://<STAGING_PROJECT_REF>.supabase.co` — **bukan** `pxgpwmseazppgrtnxxfh.supabase.co`.

---

## 8. Risiko dan Hal yang Masih Belum Siap

1. **Project Staging (`ab360-staging`) Belum Ada / Belum Tersedia Ref-nya:** Belum dapat menautkan CLI maupun menyiapkan override frontend Staging hingga project dibuat dan ref-nya terkonfirmasi.
2. **`supabase/.temp/linked-project.json` Masih Mengarah ke `zdxsgytbahvmlpocwnlm`:** Berisiko salah target bila perintah CLI dijalankan tanpa `--project-ref` eksplisit atau re-link.
3. **Supabase CLI Belum Terpasang Global:** Perlu menggunakan `npx supabase@latest` (dengan login access token) atau deployment manual lewat Supabase Dashboard.
4. **Risiko Flag JWT pada `identity-login`:** Jika `identity-login` ter-deploy tanpa `--no-verify-jwt`, pemanggilan pre-login menggunakan publishable key (`sb_publishable_...`) akan ditolak `401 Invalid JWT` oleh API Gateway Supabase.
5. **Service Worker Cache (`public/sw.js` `CACHE = 'mupa-v1'`):** Browser uji yang pernah membuka aplikasi dapat melayani JS/HTML lama dari cache; saat pengujian Staging di browser, perlu *Unregister Service Worker / Clear Site Data* atau menonaktifkan cache sementara di DevTools.
6. **`public/js/env.js` Belum Tercantum di `.gitignore`:** Jika kelak dibuat file override frontend lokal `public/js/env.js` untuk mengarahkan ke Staging, file tersebut wajib ditambahkan ke `.gitignore` agar kredensial Staging tidak ikut masuk ke repositori.
