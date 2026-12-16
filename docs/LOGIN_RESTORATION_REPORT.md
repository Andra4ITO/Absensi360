# ABSENSI360 — LAPORAN AUDIT & DESAIN PEMULIHAN LOGIN TANPA `admin-users`

**Tanggal:** 2026-12-05  
**Proyek:** `C:\Absensi360`  
**Supabase Project ID:** `pxgpwmseazppgrtnxxfh`  
**Status:** **BERHENTI PADA TAHAP AUDIT & DESAIN (Menunggu Persetujuan Desain/Deployment)** — Tidak ada deployment, tidak ada eksekusi SQL, tidak ada penghapusan/perubahan akun Admin maupun pengguna lama.

---

## 1. Ringkasan Temuan Audit (Tahap 1)

### A. Perbandingan Backup `auth.js` vs `auth.js` Saat Ini
1. **Sebelum integrasi Nama + NIS/NIP (`public/js/auth.js.bak` & `backup/auth-before-nama-nis-login.js`, `backup/login-before-nama-nis-login.js`, `backup/index-before-nama-nis-login.html`):**
   - Halaman login dulunya menggunakan **1 form tunggal (`username/NIS` + `password`)** untuk semua role (`admin`, `guru`, `siswa`).
   - `Auth.login(identifier, password)` memanggil `window.SB.signIn(identifier, password)` → `client.auth.signInWithPassword({ email: '<identifier>@mupa.local', password })`.
   - **`auth.js` lama dan backup TIDAK pernah mendukung login tanpa password (Nama + NIS/NIP saja)** — Guru dan Siswa wajib memasukkan password akun Supabase Auth mereka.
   - Alur login lama juga **tidak pernah memanggil Edge Function `admin-users`** (`admin-users` hanya dipakai oleh Dashboard Admin melalui `DB.createUser()` dan `DB.deleteUser()`).
2. **Kondisi `public/js/auth.js`, `public/js/login.js`, dan `public/index.html` Saat Ini:**
   - **Jalur Admin:** Tetap memanggil `Auth.login(username, password)` → `SB.signIn()` (`signInWithPassword`), tanpa Edge Function dan tanpa perubahan akun Admin.
   - **Jalur Guru & Siswa:** Memanggil `Auth.loginByIdentity(role, nama, nis)` yang memanggil Edge Function **`identity-login`** (bukan `admin-users`), lalu menerapkan session resmi via `window.SB.client.auth.setSession(...)`, memeriksa `resolveSessionUser()`, `requireRole()`, dan `logout()`.
   - Pemeriksaan kode di `public/js/auth.js`, `public/js/login.js`, dan `public/js/supabase.js` memastikan **0 referensi** ke `admin-users` di seluruh alur login.

### B. Hubungan `public.profiles` ↔ `auth.users` & Kredensial Guru/Siswa
- Di `supabase/schema.sql`:
  - `public.profiles.id` bertipe `uuid` yang merupakan `PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE`.
  - Seluruh query dashboard dan RPC (`submit_presensi`, `get_session_attendees`, `log_activity`, `p_profiles_select`, `p_sesi_guru`, `p_rec_read`, `p_parkir_self`) mewajibkan session JWT Supabase Auth dengan `auth.uid()` yang cocok ke baris `public.profiles.id`.
  - Kebijakan RLS `p_profiles_select` (`id = auth.uid() OR public.is_admin()`) **melarang pembacaan `profiles` oleh klien yang belum login (`anon`)**.
- **Status Kredensial Akun Guru/Siswa di `pxgpwmseazppgrtnxxfh`:**
  - Sesuai aturan dilarang menjalankan SQL maupun mengubah database produksi, keberadaan baris `auth.users` dan pasangan `public.profiles` untuk masing-masing akun Guru/Siswa di `pxgpwmseazppgrtnxxfh` **tidak dapat diverifikasi langsung dari lingkungan lokal** (karena workspace hanya memiliki `anonKey` publik).
  - Pada arsitektur proyek (`SETUP_SUPABASE.md`, `supabase/safe_auth_backfill.sql`, `supabase/backend_architecture_report.md`), akun Guru & Siswa yang valid berada di `auth.users` dengan email virtual `<NIS/NIP>@mupa.local` (atau email asli) serta password hash internalnya, dan tertaut ke `public.profiles(id)`.

---

## 2. Mengapa Pemulihan Otomatis Login Nama + NIS/NIP Tanpa Edge Function Tidak Dimungkinkan Secara Aman (Tahap 2)

Mempertahankan **seluruh aturan mutlak** sekaligus:
- Guru login hanya dengan **Nama + NIP** (tanpa password, tanpa asumsi NIP = password, tanpa asumsi password default),
- Siswa login hanya dengan **Nama + NIS** (tanpa password, tanpa asumsi NIS = password, tanpa asumsi password default),
- Tidak mengubah password/UID/data pengguna lama, tidak membuat login palsu berbasis `localStorage`, tidak mematikan RLS, tidak memasukkan `service_role` ke frontend,
- **Namun** menghasilkan sesi resmi **Supabase Auth (`auth.users` / `auth.uid()`)**,

menimbulkan batasan arsitektural mutlak di sisi klien:

1. **Supabase Auth (`signInWithPassword`) mewajibkan password pengguna.** Tanpa meminta password dan tanpa menebak/mereset password, frontend tidak dapat memanggil `signInWithPassword`.
2. **RLS memblokir pembacaan `public.profiles` sebelum login.** Klien anonim di browser tidak dapat memeriksa kecocokan `nama` dan `nis/nip`.
3. **Postgres RPC biasa tidak dapat menerbitkan token GoTrue.** Fungsi SQL/`SECURITY DEFINER` tidak dapat membuat pasangan `access_token` + `refresh_token` Supabase Auth yang valid.
4. **Satu-satunya mekanisme server-side resmi Supabase Auth** yang dapat memverifikasi `Nama + NIS/NIP + role + status` dan menerbitkan sesi resmi untuk akun `auth.users` yang sudah ada (tanpa mengubah password lama maupun memakai `admin-users`) adalah Edge Function **`identity-login`** (memakai `generateLink({ type: 'magiclink' })` + `verifyOtp({ token_hash, type: 'magiclink' })` di server) — yang hingga saat ini **belum di-deploy ke `pxgpwmseazppgrtnxxfh`** sesuai larangan deployment.

Oleh karena itu, sesuai instruksi:
> *"Jika mekanisme autentikasi nama + NIS/NIP yang aman belum tersedia, laporkan kebutuhan kredensial atau perubahan desainnya."*  
> *"Hapus ketergantungan pemanggilan admin-users dari alur login Guru dan Siswa hanya setelah mekanisme penggantinya terbukti aman."*  
> *"Berhenti jika membutuhkan perubahan kredensial atau database yang belum disetujui."*

implementasi perubahan kode lanjutan ditahan agar tidak merusak sistem autentikasi atau mematahkan login Admin yang sudah berjalan.

---

## 3. Daftar Backup & File Terkait
- Backup sejarah `auth.js` / `login.js` / `index.html` yang sudah tersedia di proyek:
  - `public/js/auth.js.bak`
  - `backup/auth-before-nama-nis-login.js`
  - `backup/auth-before-phase2-1-sec.js`
  - `backup/login-before-nama-nis-login.js`
  - `backup/index-before-nama-nis-login.html`
- *Tidak ada file kode aplikasi yang diubah pada tugas ini* karena Tahap 3 ditahan menunggu persetujuan jalur arsitektur di Bagian 5.

---

## 4. Hasil Pengujian & Keterbatasan yang Ditemukan

### A. Hasil Verifikasi Kode Lokal
- `public/js/auth.js`, `public/js/login.js`, dan `public/js/supabase.js` lulus pemeriksaan sintaks `vm.Script` (`SYNTAX_OK`).
- Pemindaian mengonfirmasi **0 pemanggilan `admin-users`** pada `auth.js`, `login.js`, dan `supabase.js`.
- Simulasi lokal sebelumnya (`verify_nama_nis_login.js` & `verify_security_review.js`) membuktikan jalur login `identity-login` bekerja bersama akun Admin lama, `resolveSessionUser()`, `requireRole()`, dan `logout()` di mock runtime.

### B. Keterbatasan yang Ditemukan (Live `pxgpwmseazppgrtnxxfh`)
1. **Endpoint `identity-login` belum aktif di `pxgpwmseazppgrtnxxfh`:** Selama belum di-deploy, tab login **Siswa (Nama + NIS)** dan **Guru (Nama + NIP)** akan gagal menghubungi Edge Function di server live.
2. **Keberadaan pasangan `auth.users` ↔ `profiles` pada data produksi belum bisa diaudit tanpa SQL read-only:** Jika ada akun Guru/Siswa yang baru berada di satu tabel atau belum memiliki email di `auth.users`, `identity-login` (`getUserById`) tidak dapat menerbitkan magic link sebelum datanya diverifikasi.
3. **Jika tanpa Edge Function sama sekali:** Login murni client-side Supabase Auth (`auth.js.bak`) mewajibkan Guru & Siswa memasukkan **password akun Supabase mereka** (tidak bisa hanya Nama + NIS/NIP).

---

## 5. Pilihan Langkah Lanjutan (Membutuhkan Persetujuan Anda)

Mohon pilih salah satu keputusan berikut sebelum saya melanjutkan perubahan atau eksekusi apa pun:

1. **Opsi A — Aktifkan Login Nama + NIS/NIP via Edge Function `identity-login` (Tanpa `admin-users` pada Login):**
   - Menyetujui deployment **`identity-login`** (`--no-verify-jwt`) ke `pxgpwmseazppgrtnxxfh` *(+ opsional SQL `identity_login_rate_limit.sql`)*.
   - Alur login Guru & Siswa tetap memakai **Nama + NIP/NIS saja**, menggunakan akun `auth.users` & `profiles` yang sudah ada, tanpa mengubah password lama maupun akun Admin, dan **0 ketergantungan ke `admin-users` saat login**.
   - Catatan: Juga disarankan menjalankan query read-only di SQL Editor untuk memastikan semua Guru & Siswa punya baris valid di `auth.users` dan `profiles`.
2. **Opsi B — Kembalikan Login Guru & Siswa ke `NIS/NIP + Password` Lama (0 Edge Function untuk Login):**
   - Memulihkan `public/index.html`, `public/js/login.js`, dan `public/js/auth.js` ke arsitektur sebelum Nama+NIS/NIP (`signInWithPassword` untuk Admin, Guru, dan Siswa).
   - **Syarat kredensial:** Setiap Guru dan Siswa harus mengetahui dan memasukkan **password** akun Supabase Auth mereka yang sudah ada (tidak bisa login hanya dengan Nama + NIS/NIP).
