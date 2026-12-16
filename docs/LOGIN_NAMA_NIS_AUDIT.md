# AUDIT DAN PERENCANAAN LOGIN NAMA + NIS/NIP — ABSENSI360

**Proyek:** `C:\Absensi360`  
**Backend:** Supabase Produksi (`pxgpwmseazppgrtnxxfh`)  
**Sifat Pekerjaan:** Read-Only Audit & Perencanaan (tidak ada kode aplikasi, skema database, maupun akun pengguna yang diubah pada tahap ini).

---

## 1. Kondisi Login & Pembuatan Akun Saat Ini

### A. Halaman Login (`public/index.html` & `public/js/login.js`)
- Menggunakan satu form tunggal dengan input `username` (`#username`, placeholder `"admin, atau NIS/NIP Anda"`) dan `password` (`#password`).
- `login.js` memanggil `window.Auth.login(id, pw)` dan mengarahkan pengguna ke `window.Auth.roleHome(res.user.role)`:
  - `admin` → `/dashboard-admin.html`
  - `guru` → `/dashboard-guru.html`
  - `siswa` → `/dashboard-siswa.html`
- Tersedia tautan `/forgot-password.html` (mengirim email pemulihan ke `/reset-password.html`).
- Saat halaman dimuat, `login.js` memeriksa `window.Auth.hasSession()` + `window.Auth.resolveSessionUser()`; bila sesi sudah aktif, pengguna otomatis diarahkan ke dashboard sesuai role.

### B. Klien Supabase & Autentikasi (`public/js/supabase.js` & `public/js/auth.js`)
- **`public/js/supabase.js`**:
  - Menginisialisasi `supabase.createClient(window.MUPA.supabase.url, window.MUPA.supabase.anonKey)` (hanya `anonKey` publik dari `config.js`, tanpa `service_role` key).
  - `identifierToEmail(identifier)` memetakan `"admin"` → `admin@mupa.local` dan NIS/NIP → `<nis>@mupa.local`.
  - `SB.signIn(identifier, password)` memanggil `client.auth.signInWithPassword({ email, password })`.
- **`public/js/auth.js`**:
  - `Auth.resolveSessionUser()` mengambil `authUser = await window.SB.getUser()`, membaca baris profil dari `public.profiles` melalui `window.DB.getProfile(authUser.id)`, menolak dan memaksa logout apabila profil tidak ditemukan atau `profile.status !== 'aktif'`, lalu mengembalikan objek `{ id, uid, email, nama, role, status, nis, kelas, jurusan, subject_ids, photo_url }`.
  - `Auth.requireRole(role)` dan `Auth.requireAuthAsync(role)` menjaga halaman dashboard (`dashboard-admin.html` via `layout.js`, serta `dashboard-guru.js` dan `dashboard-siswa.js`).
  - `Auth.logout()` membersihkan key kompatibilitas lokal, memanggil `window.SB.signOut()`, dan mengarahkan ke `/`.

### C. Pembuatan Akun Siswa & Guru (`public/dashboard-admin.html`, `public/js/dashboard-admin.js`, `public/js/db.js`)
- `public/dashboard-admin.html` memuat kerangka `layout.js` (`data-guard="admin"`) dan `dashboard-admin.js`.
- Pada `public/js/dashboard-admin.js`:
  - `openUserModal(role, existing)` (baris 412–515) membangun modal Tambah/Edit untuk `siswa` (`Nama Lengkap`, `NIS`, `Kelas`, `Jurusan`, `Password Awal`, `Status`) dan `guru` (`Nama Lengkap`, `NIP`, `Mata Pelajaran yang Diajar`, `Password Awal`, `Status`).
  - `saveUser(role, existing)` (baris 518–558) mewajibkan `u-password` minimal 6 karakter saat membuat akun baru, lalu memanggil `window.DB.createUser(payload)`.
- `window.DB.createUser(data)` (`public/js/db.js`, baris 76–99) mengirim `{ action: 'create', email, password, nama, role, nis, kelas, jurusan, subjectIds, status }` ke Edge Function `admin-users`.

### D. Edge Functions yang Tersedia (`supabase/functions/`)
1. **`admin-users/index.ts`**:
   - Memverifikasi JWT pemanggil adalah pengguna dengan `role === 'admin'` dan `status === 'aktif'` di `public.profiles`.
   - Mendukung `action: 'create'` dan `action: 'delete'`.
   - Menolak pembuatan/penghapusan role `admin` dan melindungi `PROTECTED_ADMIN_IDS`.
   - Saat `create`, saat ini **mewajibkan `password` >= 6 karakter** dari request body sebelum memanggil `admin.auth.admin.createUser(...)` dan melakukan `upsert` ke `public.profiles`.
2. **`auth-bridge/index.ts`**:
   - Digunakan hanya jika modul Firebase dimuat di halaman untuk menukar sesi Supabase dengan Firebase Custom Token (`ab360new`). Halaman produksi saat ini tidak memuat Firebase SDK.

### E. Struktur Tabel `public.profiles` dan Relasi Terkait (`supabase/schema.sql`)
- **`public.profiles`** (baris 73–87):
  - `id uuid primary key references auth.users(id) on delete cascade`
  - `role user_role not null default 'siswa'` (`'admin' | 'guru' | 'siswa'`)
  - `nama text not null`
  - `nis text unique` (dipakai untuk NIS siswa maupun NIP guru; terindeks `idx_profiles_nis`)
  - `kelas text`, `jurusan text`, `subject_ids text[] default '{}'`
  - `status user_status not null default 'aktif'` (`'aktif' | 'nonaktif'`)
  - `photo_url text`, `created_at`, `updated_at`
- **Relasi & Proteksi yang Bergantung pada `profiles.id` (`= auth.uid()`):**
  - `public.attendance_sessions.guru_id` → FK ke `profiles(id)` + RLS `p_sesi_guru` (`guru_id = auth.uid()`).
  - `public.attendance_records.siswa_id` → FK ke `profiles(id)` + RLS `p_rec_read` (`siswa_id = auth.uid()`) + RPC `submit_presensi` (memakai `auth.uid()` dan `profiles.kelas`).
  - `public.parking_tickets.siswa_id` → FK ke `profiles(id)` + RLS `p_parkir_self` (`siswa_id = auth.uid()`).
  - `public.activity_log` via RPC `log_activity` (memakai `auth.uid()`).
  - RLS `p_profiles_select`: `id = auth.uid() or public.is_admin()`. Artinya, **pengguna yang belum login (`anon`) tidak dapat membaca tabel `profiles` secara langsung** melalui klien PostgREST.

---

## 2. File yang Perlu Diubah (Saat Tahap Implementasi)

| File | Tujuan Perubahan |
| :--- | :--- |
| **`supabase/functions/identity-login/index.ts`** *(baru)* | Edge Function server-side untuk memverifikasi `role` (`siswa`/`guru`), `Nama Lengkap` + `NIS/NIP`, status `'aktif'`, serta menerbitkan sesi resmi Supabase Auth tanpa mengekspos `service_role` key ke frontend. |
| **`supabase/functions/admin-users/index.ts`** | Pada `action === 'create'`, menghapus kewajiban input `password` dari frontend untuk `siswa`/`guru`; server otomatis membuat password internal acak CSPRNG (≥ 32 karakter) untuk memenuhi syarat internal `auth.admin.createUser()`. Proteksi Admin tetap sama. |
| **`public/index.html`** | Menambahkan tab/pemilih jenis login (`Siswa` / `Guru` / `Admin`):<br>• **Siswa:** input `Nama Lengkap` + `NIS` (tanpa password/PIN).<br>• **Guru:** input `Nama Lengkap` + `NIP` (tanpa password/PIN).<br>• **Admin:** mempertahankan form `Username/Email` + `Password` + `Lupa Password?` apa adanya. |
| **`public/js/login.js`** | Mengelola pergantian mode tab (`siswa` / `guru` / `admin`), validasi input per role, memanggil `Auth.loginByIdentity(role, nama, nis)` untuk Siswa/Guru, dan tetap memanggil `Auth.login(username, password)` untuk Admin. |
| **`public/js/auth.js`** | Menambahkan fungsi `Auth.loginByIdentity(role, nama, nis)` untuk memanggil Edge Function `identity-login`, menerapkan sesi via `window.SB.client.auth.setSession(...)`, dan memvalidasi hasilnya dengan `resolveSessionUser()`. |
| **`public/js/db.js`** | Pada `createUser(data)`, tidak lagi mewajibkan pengiriman field `password` untuk Siswa/Guru. |
| **`public/js/dashboard-admin.js`** | Pada `openUserModal()` dan `saveUser()`: menghapus field input `u-password` dan validasinya pada modal **Tambah Siswa** (`Nama Lengkap`, `NIS`, `Kelas`, `Jurusan`, `Status`) serta **Tambah Guru** (`Nama Lengkap`, `NIP`, `Mata Pelajaran`, `Status`). |

*Catatan: `public/dashboard-admin.html`, `public/dashboard-guru.html`, `public/dashboard-siswa.html`, `public/js/layout.js`, `public/js/dashboard-guru.js`, dan `public/js/dashboard-siswa.js` **tidak perlu diubah** karena tetap menggunakan `Auth.requireRole()` / `Auth.requireAuthAsync()` dengan sesi Supabase asli.*

---

## 3. Perubahan Database yang Diperlukan

### A. Untuk Mekanisme Inti Login Nama + NIS/NIP: **Tidak Perlu Mengubah Tabel `profiles` maupun Relasi**
- Tabel `public.profiles` sudah memiliki seluruh kolom yang diperlukan: `id`, `role`, `nama`, `nis` (`unique`, terindeks `idx_profiles_nis`), `kelas`, `jurusan`, `subject_ids`, dan `status`.
- Tidak perlu menghapus atau mengubah akun lama di `auth.users` maupun `public.profiles`.
- Tidak perlu mengubah RLS pada `profiles`, `attendance_sessions`, `attendance_records`, `parking_tickets`, maupun RPC `submit_presensi`.

### B. Penambahan Opsional yang Sangat Disarankan (Anti-Abuse / Rate Limiting)
- Untuk mencegah spam/enumerasi terhadap endpoint `identity-login`, disarankan menambah 1 tabel khusus server-only (tidak mengubah tabel yang ada):
  - `public.identity_login_attempts` (`attempt_key text primary key`, `failed_count int not null default 0`, `first_failed_at timestamptz`, `locked_until timestamptz`, `updated_at timestamptz not null default now()`).
  - RLS diaktifkan **tanpa policy untuk `anon`/`authenticated`** sehingga hanya dapat diakses `service_role` di dalam Edge Function.
- Disarankan juga memastikan data `profiles.nama` dan `profiles.nis` pada akun Siswa/Guru lama tidak mengandung spasi berlebih atau nilai kosong sebelum peluncuran.

---

## 4. Cara Mempertahankan Sesi Supabase (Tanpa `service_role` Key di Frontend & Tanpa Login Palsu)

Karena `public.profiles` dilindungi RLS dan `auth.uid()` wajib bernilai valid di Postgres/Supabase, cara paling sederhana dan aman untuk login tanpa password adalah melalui **Supabase Edge Function (`identity-login`)** yang menerbitkan sesi resmi Supabase Auth:

1. **Frontend hanya mengirim input publik** (`{ role, nama, nis }`) ke Edge Function `identity-login` menggunakan `window.SB.invokeFunction('identity-login', ...)` (header hanya membawa `anonKey` publik, **bukan** `service_role` key).
2. **Verifikasi Otoritatif di Server (Edge Function menggunakan `SUPABASE_SERVICE_ROLE_KEY` dari server secret):**
   - Pastikan `role` bernilai `'siswa'` atau `'guru'`. Jika `'admin'`, tolak dengan HTTP `403` (*Admin wajib tetap login memakai password*).
   - Cari baris `public.profiles` dengan `nis = trimmedNis` menggunakan klien `service_role`.
   - Pastikan:
     1. Profil ditemukan (`profile != null`).
     2. `profile.role !== 'admin'` dan ID tidak termasuk `PROTECTED_ADMIN_IDS`.
     3. **`profile.role === role`** — menjamin Siswa tidak dapat masuk di tab Guru, dan Guru tidak dapat masuk di tab Siswa.
     4. **`profile.status === 'aktif'`** — akun nonaktif ditolak.
     5. **Verifikasi Nama Lengkap secara eksak setelah normalisasi** (`trim`, ringkas spasi ganda `replace(/\s+/g, ' ')`, case-insensitive `toLowerCase()`). Pencocokan harus sama persis (*exact match*, bukan substring/ILIKE `%...%`).
3. **Penerbitan Token Sesi Resmi Supabase di dalam Server:**
   - Server mengambil `email` asli user dari `admin.auth.admin.getUserById(profile.id)`.
   - Server memanggil `admin.auth.admin.generateLink({ type: 'magiclink', email: authUser.email })` untuk mendapatkan `properties.hashed_token` **hanya di memori server** (tidak pernah dikirim ke browser).
   - Server langsung menukarkan `hashed_token` tersebut menggunakan klien `anon` via `verifyOtp({ token_hash: hashed_token, type: 'magiclink' })`.
   - Supabase Auth (`GoTrue`) mengeluarkan pasangan `session.access_token` dan `session.refresh_token` resmi milik user tersebut — **tanpa mengubah password lama, email, UID, maupun memutus sesi yang sedang berjalan**.
4. **Penyimpanan Sesi Asli di Browser:**
   - Edge Function mengembalikan `{ ok: true, session: { access_token, refresh_token } }` kepada browser.
   - `Auth.loginByIdentity()` memanggil `await window.SB.client.auth.setSession({ access_token, refresh_token })`.
   - Setelah itu `Auth.resolveSessionUser()` berjalan normal via `SB.getUser()` + `DB.getProfile(auth.uid())`. Seluruh halaman terproteksi (`auth.js`, `requireRole()`, `requireAuthAsync()`, `layout.js`), RLS, serta RPC `submit_presensi` bekerja identik seperti login standar.

---

## 5. Risiko Keamanan, Mitigasi, & Rencana Implementasi Aman

### A. Catatan Risiko Login Tanpa Password/PIN (Wajib Diketahui Pemilik Proyek)
- Jika Siswa dan Guru login hanya dengan **Nama Lengkap + NIS/NIP** tanpa faktor rahasia (password maupun PIN), maka siapa pun yang mengetahui atau menyalin Nama Lengkap dan NIS/NIP seorang pengguna dapat masuk ke akun pengguna tersebut.
- Pada konteks aplikasi ini, konsekuensinya antara lain:
  - Pihak lain yang tahu Nama + NIS siswa berpotensi melakukan presensi atas nama siswa tersebut (meski masih dibatasi validasi token QR aktif, durasi QR, dan kelas sesi pada RPC `submit_presensi`) atau mengakses tiket parkir siswa tersebut.
  - Pihak lain yang tahu Nama + NIP guru berpotensi membuka/menutup sesi QR presensi atas nama guru tersebut.
- **Mitigasi minimal yang tetap wajib dipertahankan:**
  1. Jalur **Admin** tetap **mutlak menggunakan password** dan ditolak pada `identity-login`.
  2. Kecocokan **Nama Lengkap + NIS/NIP + Role** harus tepat (tidak boleh masuk hanya dengan NIS/NIP saja, dan tidak ada login lintas role).
  3. Terapkan rate limiting berbasis IP/identitas (`identity_login_attempts`) pada `identity-login` agar percobaan tebakan Nama/NIS otomatis dibatasi (mis. jeda sementara setelah 5–10 kegagalan berturut-turut).
  4. Pesan error dibuat seragam (*"Nama lengkap atau NIS/NIP tidak sesuai."* / *"Nama lengkap, NIP, atau akun tidak valid."*), tanpa membedakan apakah NIS ada namun namanya salah.

### B. Kesiapan Lingkungan & Urutan Implementasi yang Direkomendasikan
1. **Prasyarat Deployment:** Saat audit ini dilakukan, `supabase` CLI belum terpasang di PATH terminal lokal, `service_role` key/access token tidak disimpan di workspace, dan `supabase/.temp/linked-project.json` menunjuk ke `zdxsgytbahvmlpocwnlm` (bukan project produksi `pxgpwmseazppgrtnxxfh`). Oleh karena itu, langkah deployment SQL/Edge Function memerlukan eksekusi melalui Supabase Dashboard atau CLI terautentikasi ke project yang dituju atas persetujuan Anda.
2. **Urutan Implementasi (Setelah Persetujuan):**
   - **Langkah 1 (Backend):** Jalankan SQL opsional tabel rate-limit `public.identity_login_attempts`, perbarui Edge Function `admin-users` (auto-generate password internal acak CSPRNG saat `create`), dan deploy Edge Function baru `identity-login`.
   - **Langkah 2 (Frontend Admin & Login):** Perbarui `public/index.html`, `public/js/login.js`, `public/js/auth.js`, `public/js/db.js`, dan `public/js/dashboard-admin.js` (dengan backup tiap file terlebih dahulu).
   - **Langkah 3 (Verifikasi Terbatas Non-Admin):** Uji pada 1 akun Siswa dan 1 akun Guru:
     - Berhasil login dengan Nama + NIS/NIP yang tepat dan masuk dashboard sesuai role.
     - Gagal jika Nama tidak cocok meski NIS/NIP benar.
     - Siswa ditolak di tab Guru, Guru ditolak di tab Siswa.
     - Akun `nonaktif` ditolak.
     - Akun Admin tetap login menggunakan username `admin` + password, dan ditolak jika dicoba melalui endpoint `identity-login`.
     - Sesi tetap bertahan saat reload halaman (`requireRole`) dan bersih saat logout.
     - Tambah Siswa/Guru dari Dashboard Admin berhasil tanpa input password/PIN.
