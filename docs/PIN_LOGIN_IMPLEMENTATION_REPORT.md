# ABSENSI360 — LAPORAN AUDIT & RANCANGAN IMPLEMENTASI LOGIN NAMA + NIS/NIP + PIN 4 DIGIT

**Tanggal:** 2026-12-05  
**Tahap Saat Ini:** **Tahap A — Audit Autentikasi & Rancangan Keamanan (Selesai; Menunggu Kesiapan Infrastruktur Backend untuk Tahap B)**  
**Backend Target:** Supabase Lama (`pxgpwmseazppgrtnxxfh`)  
**Status Implementasi:** **DITAHAN SEBELUM TAHAP B** sesuai ketentuan keamanan (mekanisme verifikasi PIN server-side dan akses deployment/staging backend belum tersedia pada lingkungan saat ini).

---

## 1. File yang Diperiksa dan Diubah

### A. File yang Diperiksa (Read-Only)
1. `public/js/config.js` — URL target `https://pxgpwmseazppgrtnxxfh.supabase.co`, `anonKey` publik, dan `emailDomain: 'mupa.local'`.
2. `public/js/supabase.js` — pembungkus `@supabase/supabase-js@2` (`signIn`, `identifierToEmail`, `invokeFunction`, `getUser`, `getSession`). Tidak ada `service_role` key.
3. `public/js/auth.js` — alur login (`Auth.login`), resolusi sesi (`resolveSessionUser` mengambil `DB.getProfile(authUser.id)` dan memvalidasi `status === 'aktif'`), guard role (`requireRole`, `requireAuthAsync`), logout atomik, serta `exchangeAuthBridge` opsional.
4. `public/js/db.js` — `getProfile`, `listProfiles`, `createUser` (memanggil Edge Function `admin-users` action `create`), `updateProfile`, `deleteUser`.
5. `public/index.html` & `public/js/login.js` — form login tunggal saat ini (`#username`, `#password`), plus tautan `forgot-password.html`.
6. `public/forgot-password.html` & `public/reset-password.html` — alur reset password via email Supabase Auth.
7. `public/dashboard-admin.html`, `public/js/layout.js`, dan `public/js/dashboard-admin.js` — `openUserModal(role, existing)` dan `saveUser(role, existing)` (saat ini meminta field `u-password` minimal 6 karakter untuk `Tambah Siswa` dan `Tambah Guru`), serta tombol `btn-import-excel` yang belum aktif.
8. `supabase/schema.sql` & `supabase/profiles_security_fix.sql` — struktur tabel `public.profiles`, trigger `protect_profile_fields()` dan `handle_new_user()`, serta kebijakan RLS `p_profiles_select` (`id = auth.uid() OR is_admin()`).
9. `supabase/functions/admin-users/index.ts` & `supabase/functions/auth-bridge/index.ts` — Edge Functions yang tersedia di repositori beserta mekanisme proteksi admin (`PROTECTED_ADMIN_IDS`, cek `callerProfile.role === 'admin'`).
10. Konfigurasi CLI/Lingkungan lokal: `.env.example`, `firebase.json`, `supabase/.temp/linked-project.json` (mengarah ke `zdxsgytbahvmlpocwnlm`, bukan `pxgpwmseazppgrtnxxfh`).

### B. File yang Diubah
- **Tidak ada file aplikasi, HTML, JS, SQL, maupun Edge Function yang diubah pada tahap ini**, karena sesuai ketentuan keamanan:
  > *"Jika mekanisme server-side yang aman belum tersedia, jangan menurunkan keamanan atau membuat workaround tidak aman. Laporkan kebutuhan backend terlebih dahulu."*
- Dokumen laporan baru: `docs/PIN_LOGIN_IMPLEMENTATION_REPORT.md`.

---

## 2. Temuan Audit Teknis & Kendala Infrastruktur

### A. Batas Minimum Password Supabase Auth & Implikasi Keamanan
1. Supabase Auth (`GoTrue`) secara bawaan mensyaratkan panjang password minimal **6 karakter**.
2. Edge Function `supabase/functions/admin-users/index.ts` (baris 117–119) juga menolak pembuatan akun dengan `password.length < 6` (`"Password minimal 6 karakter."`), dan `public/js/dashboard-admin.js` (baris 497, 552) memberlakukan `minlength="6"`.
3. **Konsekuensi:** PIN 4 digit (`0000`–`9999`) **tidak dapat** digunakan langsung sebagai password Supabase Auth, dan **tidak boleh** disiasati dengan padding/konversi statis di frontend (mis. `PIN + "00"` atau `hash(PIN + saltStatis)` lalu memanggil `signInWithPassword`). Workaround di sisi klien akan membuka celah brute-force langsung ke endpoint `/auth/v1/token` hanya dalam 10.000 kemungkinan tanpa rate-limit PIN server dan tanpa verifikasi kesesuaian `Nama Lengkap + NIS/NIP`.

### B. Kondisi Infrastruktur Server-Side Saat Ini (Kebutuhan Backend yang Belum Tersedia)
1. **Belum ada penyimpanan PIN server-side yang terisolasi:** Tabel `public.profiles` tidak memiliki kolom PIN dan belum ada tabel khusus hash PIN maupun tabel pelacakan percobaan login gagal / jeda kunci sementara. Selain itu, `db.js` membaca `profiles` memakai `.select('*')`, sehingga menyimpan hash PIN langsung di `profiles` berisiko membocorkan hash ke klien jika tidak diisolasi ke tabel terpisah.
2. **Belum ada Edge Function verifikasi PIN (`pin-login`) dan pembaruan `admin-users`:** Edge Function yang tersedia saat ini hanya `admin-users` (create/delete akun dengan `password >= 6`) dan `auth-bridge` (custom token Firebase).
3. **Keterbatasan akses deployment & staging pada lingkungan kerja saat ini:**
   - Perintah `supabase` CLI tidak terpasang di PATH terminal lingkungan ini.
   - Tidak ada file `.env`, `SUPABASE_SERVICE_ROLE_KEY`, database URL/password, maupun access token manajemen Supabase.
   - `supabase/.temp/linked-project.json` tertaut ke project ID `zdxsgytbahvmlpocwnlm`, bukan project utama `pxgpwmseazppgrtnxxfh`, dan belum tersedia project Supabase staging terpisah untuk pengujian Tahap D/E.
4. Oleh karena itu, perubahan UI login (`public/index.html`, `public/js/login.js`) maupun form tambah pengguna Admin (`public/js/dashboard-admin.js`) **sengaja belum diterapkan** agar login dan pembuatan akun produksi yang berjalan saat ini tidak rusak.

---

## 3. Rancangan Autentikasi PIN 4 Digit yang Aman

### A. Pemisahan Jalur Login per Role
1. **Admin (`role = 'admin'`):**
   - Dipertahankan 100% memakai alur lama (`username/email` + `password` melalui `SB.signIn` / `signInWithPassword`).
   - Ditolak secara eksplisit pada endpoint PIN login (baik di Edge Function maupun validasi payload). Email, password, UID, role, dan status Admin tidak disentuh.
2. **Siswa (`role = 'siswa'`) dan Guru (`role = 'guru'`):**
   - Form login menerima tab/pilihan peran (`Siswa` / `Guru` / `Admin`):
     - **Siswa:** `Nama Lengkap`, `NIS`, `PIN (4 digit angka)`.
     - **Guru:** `Nama Lengkap`, `NIP`, `PIN (4 digit angka)`.
   - Validasi input frontend & backend: `PIN` wajib tepat 4 digit numerik (`/^\d{4}$/`).

### B. Alur Verifikasi Server-Side & Penerbitan Sesi Supabase Asli
1. Frontend memanggil Edge Function publik `pin-login` melalui `window.SB.invokeFunction('pin-login', { role, nama, nis, pin })` (hanya mengirim `anonKey` publik, tanpa `service_role` key).
2. Di dalam Edge Function `pin-login` (berjalan dengan `SUPABASE_SERVICE_ROLE_KEY` dari server secret):
   - Validasi `role` hanya `'siswa'` atau `'guru'` (`'admin'` ditolak dengan `403`), `nama` tidak kosong, `nis` tidak kosong, dan `/^\d{4}$/.test(pin)`.
   - Cek rate-limit dan jeda lockout pada tabel server-only `public.pin_login_attempts`.
   - Cari profil di `public.profiles` berdasarkan `nis` (`eq('nis', identifier)`). Pastikan:
     - `profile` ada, `profile.role === role`, dan `profile.status === 'aktif'`.
     - `profile.role !== 'admin'` (proteksi ganda + pengecekan `PROTECTED_ADMIN_IDS`).
     - Pencocokan `Nama Lengkap` ter-normalisasi (case-insensitive, spasi beruntun diringkas menjadi 1 spasi) cocok dengan `profile.nama`.
   - Ambil hash PIN pengguna dari tabel server-only `public.user_pin_credentials` (`user_id = profile.id`).
   - Verifikasi `pin` dengan fungsi perbandingan constant-time terhadap hash salted.
   - Bila valid:
     - Reset hitungan kegagalan di `public.pin_login_attempts`.
     - Ambil `email` auth pengguna melalui `admin.auth.admin.getUserById(profile.id)` (tetap memakai UID & email asli pengguna).
     - Hasilkan sesi autentikasi Supabase yang **sah tanpa mengetahui atau mengubah password auth lama pengguna** dengan pola dua langkah di dalam server:
       1. `admin.auth.admin.generateLink({ type: 'magiclink', email })` untuk memperoleh `properties.hashed_token` (token ini **tidak pernah** dikirim ke browser).
       2. Tukarkan langsung di server dengan klien `anon` via `verifyOtp({ token_hash: hashed_token, type: 'magiclink' })` untuk memperoleh objek `session` (`access_token`, `refresh_token`) resmi Supabase Auth.
     - Kembalikan `{ ok: true, session: { access_token, refresh_token } }` ke klien.
3. Di frontend (`auth.js`):
   - Panggil `await window.SB.client.auth.setSession({ access_token, refresh_token })`.
   - Jalankan `await resolveSessionUser()` seperti login standar (memuat profil via `auth.uid()` dan RLS, memvalidasi `role` dan `status`, serta menjalankan `exchangeAuthBridge` bila halaman memuat modul Firebase).
   - Dengan demikian, session persistence, logout (`Auth.logout()`), RLS (`auth.uid()`), dan RPC `submit_presensi` bekerja identik tanpa autentikasi palsu `localStorage`.

### C. Pembuatan Pengguna Baru oleh Admin (`admin-users` + `dashboard-admin.js`)
- Form **Tambah Siswa**: `Nama Lengkap`, `NIS`, `Kelas`, `Jurusan`, `PIN Awal (4 digit angka)`, `Status`.
- Form **Tambah Guru**: `Nama Lengkap`, `NIP`, `Mata Pelajaran yang Diampu`, `PIN Awal (4 digit angka)`, `Status`.
- Frontend memvalidasi `/^\d{4}$/` dan memanggil `DB.createUser(...)` -> Edge Function `admin-users`.
- Di server (`admin-users` action `create`):
  - Memastikan pemanggil adalah Admin aktif dan target bukan `'admin'`.
  - Memvalidasi `pin` (`/^\d{4}$/`).
  - Membuat password acak berentropi tinggi minimal 32 karakter CSPRNG (`crypto.getRandomValues`) khusus untuk memenuhi syarat internal `auth.admin.createUser` (tidak sama dengan PIN dan tidak pernah ditampilkan/disimpan).
  - Menyimpan profil di `public.profiles` dan hash PIN salted di `public.user_pin_credentials`.

---

## 4. Keamanan Hash dan Rate Limiting

### A. Penyimpanan & Hashing PIN
1. **Tabel Terpisah `public.user_pin_credentials` (RLS aktif tanpa policy publik):**
   - Kolom: `user_id uuid primary key references public.profiles(id) on delete cascade`, `pin_hash text not null`, `must_change_pin boolean not null default false`, `updated_at timestamptz not null default now()`.
   - Hanya dapat diakses oleh `service_role` di dalam Edge Function. Klien browser (`anon` dan `authenticated`) tidak punya akses `SELECT`/`INSERT`/`UPDATE`/`DELETE` sama sekali sehingga hash tidak pernah keluar dari server.
2. **Algoritma Hash:**
   - Karena hanya tersedia 10.000 kombinasi PIN 4 digit, hash wajib memakai **KDF lambat dengan salt unik per pengguna (16 byte CSPRNG)** dan **server pepper opsional (Edge Function secret `PIN_PEPPER`)** — misalnya **PBKDF2-HMAC-SHA256 minimal 210.000 iterasi** (didukung native WebCrypto di Deno Edge Runtime tanpa ketergantungan native FFI) atau Argon2id/scrypt yang kompatibel di Deno.
   - Format tersimpan: `pbkdf2_sha256$210000$<salt_hex>$<derived_hex>`.
   - Pencocokan hash dilakukan dengan perbandingan panjang-tetap (*constant-time comparison*) untuk mencegah timing side-channel.

### B. Rate Limiting & Jeda Sementara (Server-Side Lockout)
1. **Tabel Terpisah `public.pin_login_attempts` (RLS aktif tanpa policy publik):**
   - Kolom: `attempt_key text primary key` (mencakup kunci per identitas `id:<role>:<nis>` dan kunci per IP/subnet `ip:<sha256(client_ip)>` agar terlindung baik dari serangan targeted pada 1 NIS maupun PIN spraying ke banyak akun), `failed_count int not null default 0`, `first_failed_at timestamptz`, `locked_until timestamptz`, `updated_at timestamptz not null default now()`.
2. **Aturan Pembatasan:**
   - Batas per identitas (`id:<role>:<nis>`): maksimal **5 kali percobaan gagal** dalam jendela 15 menit -> akun terkunci sementara selama **15 menit** (`locked_until = now() + 15 minutes`). Kegagalan berulang setelah jeda dapat memperpanjang jeda (progressive backoff, mis. 15 menit -> 30 menit).
   - Batas per IP (`ip:<hash>`): maksimal **20 percobaan gagal** dalam 15 menit -> blokir sementara dari IP tersebut (`429 Too Many Requests`).
   - Pesan error kegagalan (nama/NIS/NIP/PIN tidak cocok) dibuat generik (`"Nama, NIS/NIP, atau PIN tidak valid."`) agar tidak membocorkan informasi apakah NIS/NIP terdaftar atau nama yang tepat.
   - Saat terkunci, server mengembalikan HTTP `429` dengan estimasi sisa waktu tunggu sebelum mencoba lagi.

---

## 5. Strategi Migrasi & Perlindungan Akun Lama

1. **Pelestarian Identitas & Sesi Aktif:**
   - Akun lama pada `auth.users` dan `public.profiles` tidak dihapus, tidak diganti UID/email-nya, dan **password Auth lamanya tidak diubah** (tidak ada reset massal). Sesi pengguna yang sedang login tetap berjalan normal hingga logout/kedaluwarsa.
   - Akun Admin (`role = 'admin'` dan `PROTECTED_ADMIN_IDS`) sepenuhnya dikecualikan dari seluruh proses pembuatan, reset, maupun login PIN.
2. **Aktivasi PIN Bertahap untuk Siswa & Guru Lama:**
   - Tambahkan action khusus `set_pin` (hanya Admin aktif, target wajib `role in ('siswa', 'guru')`) pada Edge Function `admin-users` untuk menetapkan PIN awal 4 digit per pengguna secara aman ke `public.user_pin_credentials` (`must_change_pin = true` opsional bila diinginkan fitur ganti PIN di tahap berikutnya), tanpa menyentuh `auth.users`.
   - Sebelum seluruh akun lama memperoleh PIN, halaman login dapat menyediakan opsi terpisah atau tautan *"Masuk dengan Password Lama"* bagi Siswa/Guru yang belum memiliki PIN, atau diaktifkan setelah Admin menyelesaikan distribusi PIN awal bagi seluruh Siswa & Guru terdaftar.

---

## 6. Hasil Pengujian Saat Ini

- **Tahap A (Audit Baca & Pemeriksaan Kesiapan Infrastruktur):**
  - Seluruh file target (`auth.js`, `db.js`, `supabase.js`, `config.js`, `index.html`, `login.js`, `forgot-password.html`, `reset-password.html`, `dashboard-admin.html`, `dashboard-admin.js`, `layout.js`, `schema.sql`, `profiles_security_fix.sql`, `admin-users/index.ts`, `auth-bridge/index.ts`) telah diaudit langsung.
  - Pemeriksaan terminal mengonfirmasi `supabase` CLI belum terpasang di environment ini dan `supabase/.temp/linked-project.json` tertaut ke `zdxsgytbahvmlpocwnlm`, bukan `pxgpwmseazppgrtnxxfh`.
- **Tahap B–E (Implementasi Backend, Form Frontend, Pengujian 1 Akun Staging, Verifikasi Sesi/Logout/Role):**
  - **BELUM DIJALANKAN** karena prasyarat backend dan lingkungan staging belum tersedia.

---

## 7. Hal yang Belum Selesai & Kebutuhan Sebelum Melanjutkan ke Tahap B

Untuk dapat melanjutkan ke **Tahap B–E** secara aman tanpa menurunkan standar keamanan:

1. **Lingkungan Staging Supabase Terpisah & Akses CLI/SQL:**
   - Disediakan project Supabase staging terpisah (atau izin eksplisit menguji di staging) beserta akses untuk menjalankan migrasi SQL dan men-deploy Edge Functions (`supabase` CLI + access token, atau eksekusi manual di Supabase Dashboard atas persetujuan pemilik).
2. **Migrasi SQL Skema PIN (Staging terlebih dahulu):**
   - Pembuatan tabel `public.user_pin_credentials` dan `public.pin_login_attempts` (RLS aktif tanpa policy klien, akses khusus `service_role`).
   - Tidak mengubah tabel/RLS/RPC presensi maupun data yang sudah ada.
3. **Secret Edge Function & Deployment (Staging terlebih dahulu):**
   - Opsional namun sangat disarankan: secret `PIN_PEPPER` di Supabase Edge Functions Secrets.
   - Pembaruan Edge Function `admin-users` (support PIN 4 digit pada `create` dan `set_pin`) serta deployment Edge Function baru `pin-login`.
4. **Satu Akun Uji Non-Admin di Staging (Tahap D & E):**
   - Menunjuk 1 akun uji Siswa/Guru non-Admin di staging untuk menguji:
     - Pembuatan akun baru dengan PIN 4 digit dari Dashboard Admin.
     - Login `Nama + NIS/NIP + PIN 4 digit` berhasil memperoleh sesi Supabase valid (`auth.uid()`, `role`, `status`).
     - Kegagalan saat `Nama` tidak cocok meskipun `NIS/NIP + PIN` benar.
     - Rate-limiting / lockout sementara setelah 5x salah PIN.
     - Penolakan login Admin melalui jalur PIN, serta keberhasilan login Admin jalur lama.
     - Logout dan session persistence setelah reload halaman.
5. **Persetujuan Cutover Produksi:**
   - Seluruh langkah di atas diuji di staging terlebih dahulu dan **tidak akan** di-deploy ke `pxgpwmseazppgrtnxxfh` tanpa persetujuan eksplisit Anda.
