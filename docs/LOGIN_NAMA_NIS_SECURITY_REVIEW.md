# TAHAP 2.1 — SECURITY REVIEW LOGIN NAMA + NIS/NIP

**Tanggal:** 2026-12-05  
**Proyek:** `C:\Absensi360`  
**File yang Diaudit:**
- `supabase/functions/identity-login/index.ts`
- `supabase/functions/admin-users/index.ts`
- `supabase/identity_login_rate_limit.sql`
- `public/js/auth.js`
- `public/js/login.js`
- `public/js/db.js`
- `public/js/dashboard-admin.js`

---

## 1. Backup Sebelum Perbaikan Tahap 2.1
- `C:\Absensi360\backup\identity-login-before-phase2-1-sec.ts` (12.926 bytes)
- `C:\Absensi360\backup\admin-users-before-phase2-1-sec.ts` (10.536 bytes)
- `C:\Absensi360\backup\identity_login_rate_limit-before-phase2-1-sec.sql` (709 bytes)
- `C:\Absensi360\backup\auth-before-phase2-1-sec.js` (12.972 bytes)

---

## 2. Temuan & Perbaikan Keamanan yang Diterapkan

Selama review keamanan, ditemukan 5 celah/bug lokal yang langsung diperbaiki sebelum pengujian ulang:

1. **Verifikasi kepemilikan UID sesi setelah `verifyOtp()` (`supabase/functions/identity-login/index.ts`):**
   - *Temuan:* Sebelumnya `identity-login` hanya memeriksa `otpData?.session?.access_token` dan `refresh_token` tanpa memastikan `otpData.user.id === profile.id`.
   - *Perbaikan:* Menambahkan pengecekan wajib `sessionUserId === profile.id` sebelum mengembalikan sesi ke klien.
2. **Race condition pencatatan rate limit & spoofing header IP (`supabase/functions/identity-login/index.ts` & `supabase/identity_login_rate_limit.sql`):**
   - *Temuan:* (a) `recordDbFailure` memakai pola `select` lalu `upsert` yang rentan race condition pada request paralel; (b) `getClientIp` memprioritaskan `x-forwarded-for` di atas `cf-connecting-ip` / `x-real-ip`; (c) `checkDbLimit` hanya memeriksa `locked_until` tanpa mengecek `failed_count >= maxAttempts` dalam jendela waktu aktif.
   - *Perbaikan:* Menambahkan RPC atomik Postgres `public.record_identity_login_failure` (`INSERT ... ON CONFLICT DO UPDATE`, akses dicabut dari `public/anon/authenticated`, hanya `service_role`), memperbarui `identity-login` untuk memanggil RPC tersebut (tetap fallback aman bila SQL belum diterapkan), memprioritaskan `cf-connecting-ip` / `x-real-ip`, serta memeriksa `failed_count >= maxAttempts` pada `checkDbLimit`.
3. **Statelessness klien Supabase di Edge Function (`supabase/functions/admin-users/index.ts`):**
   - *Temuan:* `callerClient` dan `admin` belum menyertakan `{ auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }`.
   - *Perbaikan:* Opsi tersebut ditambahkan agar tidak ada kebocoran state sesi antar request pada isolate Edge Runtime.
4. **Penanganan mismatch role pada `Auth.loginByIdentity` (`public/js/auth.js`):**
   - *Temuan:* (a) Saat `user.role !== expectedRole`, sebelumnya memanggil `logout()` yang langsung me-redirect `window.location.href = '/'` sehingga pesan error pada `login.js` tertelan reload halaman; (b) belum ada guard `window.SB.isReady()`; (c) ada blok duplikat penghapusan `sessionKeys` di `logout()`.
   - *Perbaikan:* Menambahkan guard `window.SB.isReady()`, mengganti pembersihan sesi mismatch di `loginByIdentity` menjadi `await window.SB.signOut()` agar pesan error tampil di `#login-error`, serta merapikan `logout()`.

---

## 3. Matriks Hasil 10 Pemeriksaan Wajib

| No | Pemeriksaan Wajib | Status | Rincian & Bukti |
| :-: | :--- | :---: | :--- |
| 1 | Validasi penggunaan Supabase `generateLink()` & `verifyOtp()` berdasarkan API resmi | **PASS** *(Kontrak & Simulasi)* / **NEEDS LIVE TEST** *(GoTrue Live)* | Menggunakan `admin.auth.admin.generateLink({ type: 'magiclink', email })` → `linkData.properties.hashed_token` → `anonClient.auth.verifyOtp({ token_hash, type: 'magiclink' })` → `otpData.session` sesuai dokumentasi resmi `@supabase/supabase-js` v2. Eksekusi terhadap server GoTrue produksi belum dilakukan karena Edge Function belum di-deploy. |
| 2 | Token yang ditukarkan benar-benar menghasilkan sesi milik pengguna yang dicari | **PASS** | `identity-login` memeriksa `sessionUserId = otpData?.user?.id || otpData?.session?.user?.id` wajib `=== profile.id`. Teruji gagal (HTTP `500`) saat simulasi mengembalikan UID berbeda. |
| 3 | `admin-users` memvalidasi sesi & role Admin dari server, bukan dari body browser | **PASS** | `callerClient.auth.getUser(token)` memverifikasi JWT, lalu `admin.from('profiles').select('role, status').eq('id', userData.user.id)` memastikan caller `role === 'admin'` dan `status === 'aktif'`. Token kosong/kadaluarsa ditolak `401`; Siswa, Guru, dan Admin `nonaktif` ditolak `403`. |
| 4 | Audit perlindungan seluruh akun Admin lama | **PASS** | Akun Admin lama, UID, email, password, role, dan status tidak diubah. Tab Admin pada `index.html`/`login.js` memakai `Auth.login()` jalur lama. Endpoint `identity-login` menolak `role === 'admin'`, `profile.role === 'admin'`, serta `PROTECTED_ADMIN_IDS`. `admin-users` menolak pembuatan maupun penghapusan `admin`. |
| 5 | Penggunaan `PROTECTED_ADMIN_IDS` tidak memblokir atau memodifikasi Admin secara tidak sengaja | **PASS** | Kedua ID pada `PROTECTED_ADMIN_IDS` tetap diizinkan login melalui `Auth.login()` dan tetap diizinkan memanggil `admin-users` untuk membuat/menghapus Siswa & Guru; proteksi hanya memblokir penghapusan Admin utama dan login via `identity-login`. |
| 6 | Rate limiter menggunakan tabel SQL atau memori sementara | **PASS** *(Implementasi)* / **NEEDS LIVE TEST** *(Eksekusi SQL)* | Mendukung keduanya: tabel SQL + RPC atomik (`supabase/identity_login_rate_limit.sql`) untuk persistensi lintas isolate, dengan fallback in-memory per isolate apabila SQL belum dijalankan. Penerapan tabel ke Postgres membutuhkan persetujuan & eksekusi SQL. |
| 7 | Potensi race condition & penyalahgunaan percobaan login | **PASS** *(Mitigasi Kode)* / **NEEDS LIVE TEST** *(Konkuren Live)* | Race condition pada rate limit DB diatasi dengan RPC atomik `INSERT ... ON CONFLICT DO UPDATE`; spoofing `x-forwarded-for` dimitigasi dengan prioritas `cf-connecting-ip`/`x-real-ip`. Risiko inheren autentikasi tanpa rahasia (jika Nama + NIS/NIP diketahui pihak lain) tetap ada dan didokumentasikan. |
| 8 | Service role key hanya tersedia di Edge Function | **PASS** | Pemindaian seluruh file di `public/` mengonfirmasi nol kemunculan `SUPABASE_SERVICE_ROLE_KEY` maupun hardcoded JWT; `service_role` hanya diakses via `Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')` di server Edge Functions. |
| 9 | Akun Siswa/Guru lama tidak perlu dibuat ulang | **PASS** | `identity-login` memakai profil & `auth.users` yang sudah ada (via `getUserById(profile.id)`) tanpa mengubah UID, email, maupun password lama. |
| 10 | Logout, refresh token, dan pemulihan sesi berjalan benar | **PASS** *(Kode & Simulasi)* / **NEEDS LIVE TEST** *(Refresh Live)* | `setSession({ access_token, refresh_token })`, `hasSession()`, `resolveSessionUser()`, `requireRole()`, dan `logout()` lulus simulasi lokal. Rotasi aktual `refresh_token` setelah `access_token` kedaluwarsa di GoTrue live masih membutuhkan uji live. |

---

## 4. Hasil Pengujian Keamanan & Fungsional (Pasca-Perbaikan Terakhir)

Semua pemeriksaan dijalankan setelah suntingan final selesai dan keluar dengan **exit code 0**:

1. **Pemeriksaan Sintaks JavaScript (`vm.Script`):**
   - `public/js/login.js`, `public/js/auth.js`, `public/js/db.js`, `public/js/dashboard-admin.js` → semua **SYNTAX_OK**.
2. **Skrip Pengujian Keamanan (`verify_security_review.js`, Node.js v24.22.0):**
   - `S0`: Zero `service_role` key atau hardcoded JWT di seluruh `public/` → **PASS**.
   - `S1`: Pengguna tanpa token & token tidak valid/kadaluarsa memanggil `admin-users` → ditolak HTTP `401` → **PASS**.
   - `S2 & S3`: Pengguna Siswa, Guru, dan Admin nonaktif mencoba memanggil `admin-users` → ditolak HTTP `403` → **PASS**.
   - `S4`: Kedua `PROTECTED_ADMIN_IDS` sah berhasil membuat akun Siswa/Guru tanpa password, dan dilarang membuat/menghapus `admin` (`403`) → **PASS**.
   - `S5`: `verifyOtp` gagal/kadaluarsa atau mengembalikan UID sesi berbeda (`admin`) ditolak server HTTP `500` → **PASS**.
   - `S6`: Percobaan login berulang (5x gagal → `429`), anti-spoofing `x-forwarded-for`, dan IP spray limit (20x gagal → `429`) lewat RPC atomik → **PASS**.
   - `S7 & S8`: Akun Siswa/Guru lama login tanpa recreate (email/UID/password lama utuh); akun Admin lama ditolak oleh `identity-login` dan kredensialnya utuh → **PASS**.
   - `S9`: `Auth.loginByIdentity` saat lintas role memanggil `SB.signOut()` tanpa redirect paksa sehingga pesan error tampil → **PASS**.
3. **Skrip Pengujian Alur End-to-End (`verify_nama_nis_login.js`):**
   - Seluruh 10 skenario utama + pembuatan akun Siswa/Guru baru tanpa password & login ulang → **PASS**.

---

## 5. Item yang Berstatus `NEEDS LIVE TEST` (Menunggu Persetujuan Deploy / Staging)
1. Uji eksekusi nyata `generateLink` + `verifyOtp` serta rotasi `refresh_token` pada endpoint GoTrue live setelah deploy `identity-login --no-verify-jwt`.
2. Uji eksekusi `public.identity_login_attempts` dan RPC `public.record_identity_login_failure` di Postgres setelah skrip SQL opsional dijalankan oleh Admin.
3. Uji pembuatan pengguna nyata via `admin-users` dari Dashboard Admin terhadap `auth.users` & `public.profiles` live.
