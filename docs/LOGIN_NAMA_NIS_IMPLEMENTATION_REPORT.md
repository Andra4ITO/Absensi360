# TAHAP 2 — LAPORAN IMPLEMENTASI LOKAL LOGIN NAMA + NIS/NIP ABSENSI360

**Tanggal:** 2026-12-05  
**Proyek:** `C:\Absensi360`  
**Status:** Implementasi kode lokal & pengujian terisolasi **SELESAI** (belum di-deploy ke Supabase produksi sesuai batasan Tahap 2).

---

## 1. Daftar File Backup (Dibuat Sebelum Perubahan)
- `C:\Absensi360\backup\index-before-nama-nis-login.html` (6.792 bytes)
- `C:\Absensi360\backup\login-before-nama-nis-login.js` (2.652 bytes)
- `C:\Absensi360\backup\auth-before-nama-nis-login.js` (10.419 bytes)
- `C:\Absensi360\backup\db-before-nama-nis-login.js` (22.415 bytes)
- `C:\Absensi360\backup\dashboard-admin-before-nama-nis-login.js` (51.126 bytes)
- `C:\Absensi360\backup\admin-users-index-before-nama-nis-login.ts` (10.058 bytes)

---

## 2. Daftar File yang Diubah & Ditambahkan

### A. Backend Supabase (Lokal di Repositori, Belum Di-deploy)
1. **`supabase/functions/identity-login/index.ts`** *(baru)*:
   - Menerima `POST` `{ role, nama, nis }` hanya untuk `role === 'siswa'` atau `role === 'guru'`.
   - Menolak `role === 'admin'` (`403`) serta melindungi `PROTECTED_ADMIN_IDS` dan baris profil `admin`.
   - Melakukan query eksak `.eq('nis', nisInput)` pada `public.profiles` menggunakan klien `service_role` di server.
   - Menormalisasi `nama` hanya pada spasi berlebih (`trim().replace(/\s+/g, ' ')`) dan perbedaan huruf besar/kecil (`toLowerCase()`), serta mewajibkan **kecocokan persis** (tanpa pencarian nama sebagian).
   - Memeriksa kecocokan `profile.role === expectedRole` dan `profile.status === 'aktif'`.
   - Menggunakan pesan error generik (`'Nama lengkap atau NIS/NIP tidak sesuai.'`) untuk NIS tidak terdaftar, nama salah, maupun lintas role agar tidak membocorkan keterdaftaran NIS/NIP.
   - Menerapkan rate limiting server-side (5 percobaan gagal per identitas / 20 per IP dalam 15 menit → kunci sementara `429`): mendukung tabel persisten opsional `public.identity_login_attempts` dan fallback memori isolate secara otomatis.
   - Mengambil `email` pengguna via `admin.auth.admin.getUserById(profile.id)`, menerbitkan tautan magic link via `admin.auth.admin.generateLink({ type: 'magiclink', email })`, lalu langsung menukarkan `linkData.properties.hashed_token` di server melalui `anonClient.auth.verifyOtp({ token_hash, type: 'magiclink' })`.
   - Mengembalikan `{ ok: true, session: { access_token, refresh_token, expires_in, token_type }, user }` yang siap dipakai oleh `supabase.auth.setSession()`. `hashed_token`, `action_link`, `service_role` key, maupun password tidak pernah dikirim ke browser.
2. **`supabase/functions/admin-users/index.ts`**:
   - Menambahkan `generateInternalSecretPassword(24)` menggunakan `crypto.getRandomValues` (48 karakter hex acak kriptografis).
   - Pada `action === 'create'` untuk `siswa` dan `guru`, field `password` dari klien tidak lagi diwajibkan. Bila tidak dikirim, server membangkitkan `internalPassword` acak untuk `admin.auth.admin.createUser(...)` dan tidak pernah mengembalikannya ke browser.
   - Verifikasi caller Admin aktif, larangan pembuatan/penghapusan `admin`, dan proteksi `PROTECTED_ADMIN_IDS` tetap dipertahankan.
3. **`supabase/identity_login_rate_limit.sql`** *(baru, opsional/disarankan — belum dijalankan ke DB)*:
   - Definisi tabel `public.identity_login_attempts` dengan RLS aktif dan tanpa policy untuk `anon`/`authenticated` (khusus `service_role`).

### B. Frontend (Lokal di Repositori)
1. **`public/index.html`**:
   - Menambahkan tab pemilih peran login (`#tab-siswa`, `#tab-guru`, `#tab-admin`):
     - Tab **Siswa**: `Nama Lengkap` (`#nama-lengkap`) + `NIS` (`#nis-nip`) + tombol Masuk.
     - Tab **Guru**: `Nama Lengkap` (`#nama-lengkap`) + `NIP` (`#nis-nip`) + tombol Masuk.
     - Tab **Admin**: `Username / Email` (`#username`) + `Password` (`#password`, tombol `#toggle-password`) + tombol Masuk + tautan `/forgot-password.html` (`#forgot-password-wrap`).
2. **`public/js/login.js`**:
   - Mengelola pergantian tab role secara responsif, validasi input sesuai role, memanggil `Auth.loginByIdentity(activeRole, nama, nis)` untuk Siswa/Guru, dan mempertahankan `Auth.login(id, pw)` untuk Admin serta cek sesi otomatis saat halaman dimuat.
3. **`public/js/auth.js`**:
   - Menambahkan `Auth.loginByIdentity(role, nama, nis)` yang memanggil Edge Function `identity-login`, mengaktifkan sesi resmi Supabase via `window.SB.client.auth.setSession({ access_token, refresh_token })`, mengekstrak profil melalui `resolveSessionUser()`, memvalidasi kesesuaian `user.role === expectedRole`, dan menjalankan `exchangeAuthBridge` jika modul Firebase aktif.
   - Mempertahankan `Auth.login()`, `resolveSessionUser()`, `requireRole()`, `requireAuthAsync()`, `logout()`, dan `hasSession()`.
4. **`public/js/db.js`**:
   - Memperbarui `DB.createUser()` agar tidak lagi mewajibkan pengiriman `password` pada body request `admin-users`.
5. **`public/js/dashboard-admin.js`**:
   - Menghapus input `u-password` pada `openUserModal()` dan menghapus pengambilan/validasi `u-password` pada `saveUser()`.
   - Modal Tambah Siswa kini meminta: `Nama Lengkap`, `NIS`, `Kelas`, `Jurusan`, `Status`.
   - Modal Tambah Guru kini meminta: `Nama Lengkap`, `NIP / Identitas Guru`, `Mata Pelajaran yang Diajar`, `Status`.

---

## 3. Hasil Pengujian Lokal

### A. Pemeriksaan Sintaks JavaScript (`vm.Script`)
- `public/js/login.js`: **SYNTAX_OK**
- `public/js/auth.js`: **SYNTAX_OK**
- `public/js/db.js`: **SYNTAX_OK**
- `public/js/dashboard-admin.js`: **SYNTAX_OK**

### B. Pengujian End-to-End Terisolasi (`verify_nama_nis_login.js` dengan Node.js v24.22.0)
Skrip mengompilasi TypeScript Edge Functions (`identity-login/index.ts` dan `admin-users/index.ts`) menggunakan `stripTypeScriptTypes` dan mengujinya bersama script frontend asli (`config.js`, `supabase.js`, `db.js`, `auth.js`, `login.js`) terhadap mock klien Supabase Admin/Anon & DOM (`exit code 0`):

| No | Skenario Uji | Hasil |
| :-: | :--- | :---: |
| 1 | Siswa dengan Nama (`"  ahmad   FAUZI "`) + NIS (`"2024001"`) cocok dapat login & membentuk sesi Supabase | **PASS** |
| 2 | Guru dengan Nama (`"siti aminah, s.pd."`) + NIP (`"198001"`) cocok dapat login | **PASS** |
| 3 | Nama salah / pencarian nama sebagian (`"Ahmad"`) ditolak | **PASS** |
| 4 | NIS/NIP salah ditolak dengan pesan generik identik (tanpa membocorkan NIS terdaftar) | **PASS** |
| 5 | Role tidak cocok (Siswa di tab Guru, Guru di tab Siswa, serta endpoint Admin) ditolak | **PASS** |
| 6 | Akun berstatus `nonaktif` ditolak | **PASS** |
| 7 | Login Admin tetap memakai jalur lama (`username` + `password`) & `DB.createUser` Siswa/Guru tanpa password dari klien berhasil dengan password internal acak CSPRNG 48-karakter di server | **PASS** |
| 8 | Sesi Supabase tetap terbentuk & bertahan saat reload halaman | **PASS** |
| 9 | `Auth.logout()` membersihkan sesi Supabase dan key lokal, lalu mengarahkan ke `/` | **PASS** |
| 10 | Pemeriksaan role (`Auth.requireRole`) mengizinkan dashboard sesuai role & memblokir lintas dashboard | **PASS** |
| + | Akun Siswa & Guru baru hasil `DB.createUser` langsung dapat login via Nama + NIS/NIP, serta rate limiting `429` aktif setelah 5 percobaan gagal | **PASS** |

*Catatan cakupan pengujian: Pengujian dijalankan terhadap mock runtime Deno/Supabase lokal karena perubahan belum di-deploy ke instance Supabase live/staging dan `deno` CLI tidak terpasang di mesin lokal.*

---

## 4. Hal yang Masih Membutuhkan Konfigurasi Supabase (Saat Siap Staging / Produksi)

Karena Tahap 2 dibatasi pada perubahan kode lokal tanpa menyentuh konfigurasi atau database produksi, langkah berikut **belum dijalankan** dan diperlukan sebelum pengujian live:

1. **Deploy Edge Function Baru `identity-login`:**
   - Wajib di-deploy dengan flag `--no-verify-jwt` (`supabase functions deploy identity-login --no-verify-jwt`), karena `config.js` menggunakan publishable key (`sb_publishable_...`, bukan JWT) dan pengguna belum memiliki session JWT saat login.
   - Pastikan secret server `SUPABASE_URL`, `SUPABASE_ANON_KEY`, dan `SUPABASE_SERVICE_ROLE_KEY` tersedia (otomatis di runtime Supabase Edge Functions).
2. **Deploy Pembaruan Edge Function `admin-users`:**
   - `supabase functions deploy admin-users` agar pembuatan akun Siswa/Guru tanpa input `password` dari browser diterima server.
3. **Jalankan SQL Tabel Rate Limiting (Opsional tapi Sangat Disarankan):**
   - Menjalankan `supabase/identity_login_rate_limit.sql` via SQL Editor setelah persetujuan agar rate limiting `identity-login` bersifat persisten lintas isolate server.
4. **Audit Data Profil Existing (Read-Only Check sebelum Rollout):**
   - Memastikan seluruh siswa/guru yang sudah ada memiliki `profiles.nama` yang akurat (sesuai ejaan yang diketahui siswa/guru) dan `profiles.nis` terisi unik serta tidak `nonaktif` tanpa sengaja.

---

## 5. Risiko Keamanan yang Masih Ada

1. **Login Tanpa Faktor Rahasia (Knowledge-Based Only):**
   - Karena Siswa dan Guru kini masuk hanya dengan **Nama Lengkap + NIS/NIP** tanpa password maupun PIN, siapa pun yang mengetahui Nama Lengkap dan NIS/NIP seorang siswa atau guru dapat login sebagai akun tersebut.
2. **Ketergantungan Kebijakan Rate Limiting pada Edge Isolate jika SQL Opsional Belum Dipasang:**
   - Jika `supabase/identity_login_rate_limit.sql` belum dijalankan, limiter fallback berbasis memori tetap berjalan namun hanya berlaku per instance isolate server (reset bila container restart).
3. **Kesesuaian Data `profiles.nama`:**
   - Karena pencarian menggunakan pencocokan nama persis (hanya menormalisasi spasi berlebih dan huruf besar/kecil), perbedaan gelar, singkatan, atau typo pada `profiles.nama` di database akan membuat pengguna gagal login sampai Admin menyesuaikan nama profil.
4. **Mitigasi yang Aktif:**
   - Jalur **Admin tetap terlindungi 100%** menggunakan username/email + password dan diblokir di `identity-login`.
   - Tidak ada kredensial `service_role` maupun logika autentikasi palsu di frontend; semua sesi dashboard tetap tunduk pada `auth.uid()` dan kebijakan RLS Postgres.
